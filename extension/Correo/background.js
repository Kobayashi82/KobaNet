// KobaNet Correo, servicio de fondo: cada pocos minutos pregunta a la API, pone los no leídos en el icono y avisa de
// los correos nuevos con una notificación de Chrome (con botón para copiar el código, si lo trae).
'use strict'
importScripts('common.js')

const BLUE = '#3d9bff'
const RED = '#e5484d'

async function schedule() {
	const s = await getSettings()
	await chrome.alarms.create('check', { periodInMinutes: Math.max(1, Number(s.interval) || 1), delayInMinutes: 0.1 })
}

chrome.runtime.onInstalled.addListener(schedule)
chrome.runtime.onStartup.addListener(schedule)
chrome.alarms.onAlarm.addListener((alarm) => alarm.name === 'check' && check())
chrome.storage.onChanged.addListener((changes, area) => {
	if (area === 'local' && changes.settings) schedule()
})
// La ventana pide una comprobación al leer un correo (para que baje el número del icono)
chrome.runtime.onMessage.addListener((msg, _from, reply) => {
	if (msg?.type !== 'check') return
	check().then(() => reply(true))
	return true
})

let running = null
function check() {
	running = running || doCheck().finally(() => { running = null })
	return running
}

async function doCheck() {
	const s = await getSettings()
	if (!s.token) {
		await badge('?', '#888', 'KobaNet Correo: falta el token (opciones)')
		return
	}
	let data
	try {
		data = await api('/api/folders', s)
	} catch (err) {
		await badge('!', RED, 'KobaNet Correo: ' + err.message)
		return
	}
	const folders = data.folders.filter((f) => !f.quiet)
	const unread = folders.filter((f) => countsInBadge(f, s)).reduce((n, f) => n + f.unread, 0)
	await badge(unread ? (unread > 999 ? '999+' : String(unread)) : '', BLUE,
		unread ? `KobaNet Correo: ${unread} sin leer` : 'KobaNet Correo')

	// -- Lo nuevo: lo que tiene un número mayor que el último visto en cada carpeta. La primera vez (o una carpeta
	// -- nueva) solo se apunta dónde está: sin avalancha de avisos.
	const { state } = await chrome.storage.local.get('state')
	const last = state?.last
	const next = Object.fromEntries(folders.map((f) => [f.name, f.last]))
	await chrome.storage.local.set({ state: { last: next, webmail: data.webmail } })
	if (!last || !s.notify) return
	const fresh = []
	for (const f of folders) {
		const prev = last[f.name]
		if (prev === undefined || f.last <= prev) continue
		try {
			const r = await api(`/api/messages?folder=${encodeURIComponent(f.name)}&after=${prev}&unseen=1&limit=10`, s)
			fresh.push(...r.messages)
		} catch { /* en la próxima vuelta */ }
	}
	for (const m of fresh.slice(0, 5)) await notify(m, s)
	if (fresh.length > 5) {
		chrome.notifications.create('more', {
			type: 'basic', iconUrl: 'icons/icon128.png', title: 'KobaNet Correo',
			message: `Y ${fresh.length - 5} correos nuevos más`,
		})
	}
}

async function badge(text, color, title) {
	await chrome.action.setBadgeBackgroundColor({ color })
	await chrome.action.setBadgeText({ text })
	await chrome.action.setTitle({ title })
}

async function notify(m, s) {
	let code = null
	if (s.showCode) {
		try {
			code = (await api(`/api/message?folder=${encodeURIComponent(m.folder)}&uid=${m.uid}&peek=1`, s)).code
		} catch { /* sin código */ }
	}
	const id = JSON.stringify({ folder: m.folder, uid: m.uid, code })
	chrome.notifications.create(id, {
		type: 'basic',
		iconUrl: 'icons/icon128.png',
		title: `${folderLabel(m.folder)} · ${sender(m.from)}`,
		message: m.subject || '(sin asunto)',
		contextMessage: code ? `Código: ${code}` : '',
		buttons: code ? [{ title: 'Copiar código' }] : [],
		priority: 1,
	})
}

// -- Clic en la notificación: abre ese correo en la ventana de la extensión (o en SnappyMail si Chrome no deja)
chrome.notifications.onClicked.addListener(async (id) => {
	chrome.notifications.clear(id)
	if (id === 'more') return openPopup()
	const { folder, uid } = JSON.parse(id)
	await chrome.storage.session.set({ open: { folder, uid } })
	if (!(await openPopup())) {
		const { state } = await chrome.storage.local.get('state')
		if (state?.webmail) chrome.tabs.create({ url: `${state.webmail}#/mailbox/${encodeURIComponent(folder)}/m${uid}` })
	}
})

async function openPopup() {
	try {
		await chrome.action.openPopup()
		return true
	} catch {
		return false
	}
}

// -- «Copiar código»: el servicio de fondo no tiene portapapeles, lo hace una página oculta (offscreen.html)
chrome.notifications.onButtonClicked.addListener(async (id) => {
	const { code } = JSON.parse(id)
	if (!code) return
	if (!(await chrome.offscreen.hasDocument())) {
		await chrome.offscreen.createDocument({
			url: 'offscreen.html', reasons: ['CLIPBOARD'], justification: 'Copiar el código del correo',
		})
	}
	await chrome.runtime.sendMessage({ type: 'copy', text: code })
	chrome.notifications.clear(id)
})
