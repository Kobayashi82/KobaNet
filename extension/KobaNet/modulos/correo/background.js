// KobaNet · Correo, en segundo plano: los no leídos en el número del icono y una notificación por correo nuevo
// (con botón para copiar el código, si lo trae). Lo arranca background.js.
import { copyFromBackground } from '../../lib.js'
import { api, countsInBadge, folderLabel, getSettings, sender } from './core.js'

export const ALARM = 'correo'
const STATE = 'correo.state'
const BLUE = '#3d9bff'
const RED = '#e5484d'

export async function schedule() {
	const s = await getSettings()
	if (!s.enabled) {
		await chrome.alarms.clear(ALARM)
		await badge('', BLUE, 'KobaNet')
		return
	}
	await chrome.alarms.create(ALARM, { periodInMinutes: Math.max(1, Number(s.interval) || 1), delayInMinutes: 0.1 })
}

let running = null
export function check() {
	running = running || doCheck().finally(() => { running = null })
	return running
}

async function doCheck() {
	const s = await getSettings()
	if (!s.enabled) return
	if (!s.token) return badge('?', '#888', 'KobaNet · Correo: falta el token (opciones)')
	let data
	try {
		data = await api('/api/folders', s)
	} catch (err) {
		return badge('!', RED, 'KobaNet · Correo: ' + err.message)
	}
	const folders = data.folders.filter((f) => !f.quiet)
	const unread = folders.filter((f) => countsInBadge(f, s)).reduce((n, f) => n + f.unread, 0)
	await badge(unread ? (unread > 999 ? '999+' : String(unread)) : '', BLUE, unread ? `KobaNet · ${unread} sin leer` : 'KobaNet')

	// -- Lo nuevo: lo que tiene un número mayor que el último visto en cada carpeta. La primera vez (o una carpeta
	// -- nueva) solo se apunta dónde está: sin avalancha de avisos.
	const last = (await chrome.storage.local.get(STATE))[STATE]?.last
	const next = Object.fromEntries(folders.map((f) => [f.name, f.last]))
	await chrome.storage.local.set({ [STATE]: { last: next, webmail: data.webmail } })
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
		chrome.notifications.create('correo:more', {
			type: 'basic', iconUrl: 'icons/icon128.png', title: 'KobaNet · Correo', message: `Y ${fresh.length - 5} correos nuevos más`,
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
	chrome.notifications.create('correo:' + JSON.stringify({ folder: m.folder, uid: m.uid, code }), {
		type: 'basic',
		iconUrl: 'icons/icon128.png',
		title: `${folderLabel(m.folder)} · ${sender(m.from)}`,
		message: m.subject || '(sin asunto)',
		contextMessage: code ? `Código: ${code}` : '',
		buttons: code ? [{ title: 'Copiar código' }] : [],
		priority: 1,
	})
}

// -- Clic en la notificación: abre ese correo en la ventana (o en SnappyMail si Chrome no deja abrirla)
export async function onNotificationClicked(id) {
	if (id === 'correo:more') return openPopup({ module: 'correo' })
	const { folder, uid } = JSON.parse(id.slice('correo:'.length))
	if (!(await openPopup({ module: 'correo', folder, uid }))) {
		const webmail = (await chrome.storage.local.get(STATE))[STATE]?.webmail
		if (webmail) chrome.tabs.create({ url: `${webmail}#/mailbox/${encodeURIComponent(folder)}/m${uid}` })
	}
}

export async function onNotificationButton(id) {
	const { code } = JSON.parse(id.slice('correo:'.length))
	if (code) await copyFromBackground(code)
}

async function openPopup(open) {
	await chrome.storage.session.set({ open })
	try {
		await chrome.action.openPopup()
		return true
	} catch {
		return false
	}
}
