// KobaNet · Correo, en la ventana: la tarjeta del Inicio y la vista completa (pestañas de carpetas, lista y el correo
// abierto). Abrir un correo lo marca como leído si así está en las opciones.
import { ICONS, el, icon, status } from '../../lib.js'
import { api, countsInBadge, folderLabel, getSettings, sender, sortFolders, when } from './core.js'

const PAGE = 40
const $ = (id) => document.getElementById(id)
let settings, folders = [], view, rows = [], done = false, trashName = null, junkName = null, trashTotal = 0, current = null
let goHome = () => {}

const recheck = () => chrome.runtime.sendMessage({ type: 'correo:check' }).catch(() => {})

// ---------------------------------------------------------------------------------------------------------------------
// La tarjeta del Inicio: no leídos por carpeta y los últimos sin leer (con su código)
// ---------------------------------------------------------------------------------------------------------------------

export async function card(open) {
	settings = await getSettings()
	if (!settings.enabled) return null
	const body = el('div', { class: 'card-body' }, el('p', { class: 'muted' }, 'Mirando el correo…'))
	const count = el('span', { class: 'count', hidden: true })
	const box = el('section', { class: 'card', onclick: () => open() },
		el('header', {}, icon(ICONS.mail), el('h2', {}, 'Correo'), count),
		body)
	fillCard(body, count, open)
	return box
}

async function fillCard(body, count, open) {
	if (!settings.token) {
		body.replaceChildren(el('p', { class: 'muted' }, 'Falta el token del VPS: ponlo en las opciones (en el VPS: kobanet-token).'))
		return
	}
	try {
		const data = await api('/api/folders', settings)
		folders = sortFolders(data.folders, settings.order)
		const unread = folders.filter((f) => countsInBadge(f, settings)).reduce((n, f) => n + f.unread, 0)
		count.textContent = String(unread)
		count.hidden = !unread
		const { messages } = await api('/api/messages?folder=*&unseen=1&limit=4', settings)
		const chips = folders.filter((f) => f.unread).map((f) => el('span', { class: 'chip' }, `${folderLabel(f.name)} ${f.unread}`))
		const list = messages.map((m) => {
			const code = el('span', { class: 'mini-code', hidden: true })
			const row = el('div', {
				class: 'mini', onclick: (e) => { e.stopPropagation(); open({ folder: m.folder, uid: m.uid }) },
			}, el('b', {}, sender(m.from)), el('span', { class: 'mini-subj' }, m.subject || '(sin asunto)'), code)
			if (settings.showCode) findCode(m, code)
			return row
		})
		body.replaceChildren(
			chips.length ? el('div', { class: 'chips' }, chips) : el('p', { class: 'muted' }, 'Nada sin leer 🎉'),
			...list,
		)
	} catch (err) {
		body.replaceChildren(el('p', { class: 'error-text' }, err.message))
	}
}

async function findCode(m, holder) {
	try {
		const full = await api(`/api/message?folder=${encodeURIComponent(m.folder)}&uid=${m.uid}&peek=1`, settings)
		if (!full.code) return
		holder.replaceChildren(el('span', {}, full.code), el('button', {
			onclick: async (e) => { e.stopPropagation(); await navigator.clipboard.writeText(full.code); status('Código copiado') },
		}, 'Copiar'))
		holder.hidden = false
	} catch { /* sin código */ }
}

// ---------------------------------------------------------------------------------------------------------------------
// La vista completa
// ---------------------------------------------------------------------------------------------------------------------

export async function show(home, open) {
	goHome = home
	settings = await getSettings()
	$('correo-list').hidden = false
	$('correo-message').hidden = true
	if (!settings.token) {
		$('list').replaceChildren(el('div', { class: 'empty' }, 'Falta el token del VPS.', el('br'),
			el('button', { onclick: () => chrome.runtime.openOptionsPage() }, 'Abrir opciones')))
		return
	}
	const { 'correo.view': last } = await chrome.storage.local.get('correo.view')
	view = last && settings.startView === 'last' ? last : settings.startView
	try {
		await loadFolders()
	} catch (err) {
		$('list').replaceChildren(el('div', { class: 'empty' }, err.message))
		return
	}
	if (open?.uid) {
		loadList(true)
		return openMessage(open.folder, open.uid)
	}
	await loadList(true)
}

function renderTabs() {
	const counted = folders.filter((f) => countsInBadge(f, settings)).reduce((n, f) => n + f.unread, 0)
	const tab = (key, label, n, title) => el('button', {
		class: 'tab' + (view === key ? ' on' : ''), title, onclick: () => selectView(key),
	}, label, n ? el('span', { class: 'n' }, String(n)) : null)
	$('tabs').replaceChildren(
		tab('unread', 'Sin leer', counted, 'Lo que no has leído, de todas las carpetas'),
		tab('all', 'Todo', 0, 'Lo último de todas las carpetas'),
		// -- Bandeja y Spam van en sus iconos (casi todo llega ya a las carpetas propias)
		...folders.filter((f) => !f.junk && f.name !== 'INBOX').map((f) => tab(f.name, folderLabel(f.name), f.unread, f.name)),
	)
	$('tabs').querySelector('.on')?.scrollIntoView({ inline: 'nearest' })
	$('trash').hidden = !trashName
	$('trash').classList.toggle('on', !!trashName && view === trashName)
	// -- Bandeja y Spam: solo si tienen correos (o si estás dentro), con un punto si hay algo sin leer
	const iconFor = (id, folder, label) => {
		const button = $(id)
		button.hidden = !folder || !(folder.total || view === folder.name)
		if (!folder) return
		button.classList.toggle('on', view === folder.name)
		button.classList.toggle('has', !!folder.unread)
		button.title = folder.unread ? `${label} (${folder.unread} sin leer)` : label
	}
	iconFor('inbox', folders.find((f) => f.name === 'INBOX'), 'Bandeja de entrada')
	iconFor('junk', folders.find((f) => f.junk), 'Spam')
}

async function selectView(key) {
	view = key
	chrome.storage.local.set({ 'correo.view': key })
	renderTabs()
	await loadList(true)
}

async function loadFolders() {
	const data = await api('/api/folders', settings)
	folders = sortFolders(data.folders, settings.order)
	const trash = data.folders.find((f) => f.special === 'trash') || data.folders.find((f) => f.name === 'Trash')
	trashName = trash?.name || null
	trashTotal = trash?.total || 0
	junkName = data.folders.find((f) => f.junk)?.name || null
	if (view !== 'unread' && view !== 'all' && view !== trashName && view !== junkName && !folders.some((f) => f.name === view)) view = 'unread'
	renderTabs()
}

async function loadList(reset) {
	if (reset) { rows = []; done = false }
	const last = rows[rows.length - 1]
	let path
	if (view === 'unread' || view === 'all') {
		path = `/api/messages?folder=*&limit=${PAGE}` + (view === 'unread' ? '&unseen=1' : '') + (last ? `&before=${last.date}` : '')
	} else {
		path = `/api/messages?folder=${encodeURIComponent(view)}&limit=${PAGE}` + (last ? `&before=${last.uid}` : '')
	}
	try {
		const { messages } = await api(path, settings)
		rows.push(...messages)
		done = messages.length < PAGE
	} catch (err) {
		status(err.message, true)
	}
	renderList()
}

function renderList() {
	const mixed = view === 'unread' || view === 'all'
	if (!rows.length) {
		const empty = view === 'unread' ? 'Nada sin leer 🎉' : view === trashName ? 'La papelera está vacía.' : view === junkName ? 'No hay spam.' : 'No hay correos aquí.'
		$('list').replaceChildren(el('div', { class: 'empty' }, empty))
	} else {
		$('list').replaceChildren(...rows.map((m) => el('div', { class: 'row' + (m.seen ? '' : ' unread'), onclick: () => openMessage(m.folder, m.uid) },
			el('span', { class: 'dot' }),
			el('span', { class: 'who' }, sender(m.from)),
			el('span', { class: 'when' }, when(m.date)),
			el('button', {
				class: 'icon del', title: m.folder === trashName ? 'Borrar para siempre' : 'A la papelera',
				onclick: (e) => { e.stopPropagation(); deleteMessage(m) },
			}, icon(ICONS.trash)),
			el('span', { class: 'subj' }, mixed ? el('span', { class: 'tag' }, folderLabel(m.folder)) : null, m.subject || '(sin asunto)'),
		)))
	}
	$('more').hidden = done || !rows.length
	// -- En la papelera con algo dentro: «Vaciar papelera»
	const inTrash = !!trashName && view === trashName && rows.length > 0
	$('trash-bar').hidden = !inTrash
	if (inTrash) {
		const n = Math.max(rows.length, trashTotal)
		$('trash-count').textContent = n === 1 ? '1 correo' : `${n} correos`
	}
}

// -- Borrar: a la papelera; en la papelera, para siempre (pregunta antes)
async function deleteMessage(m) {
	const forGood = m.folder === trashName
	if (forGood && !confirm('¿Borrar este correo para siempre?')) return false
	try {
		await api(`/api/delete?folder=${encodeURIComponent(m.folder)}&uid=${m.uid}`, settings, 'POST')
	} catch (err) {
		status(err.message, true)
		return false
	}
	rows = rows.filter((r) => !(r.folder === m.folder && r.uid === m.uid))
	trashTotal = Math.max(0, trashTotal + (forGood ? -1 : 1))
	const f = folders.find((x) => x.name === m.folder)
	if (f && !m.seen && f.unread) f.unread--
	renderTabs()
	renderList()
	status(forGood ? 'Borrado' : 'Movido a la papelera')
	recheck()
	return true
}

async function emptyTrash() {
	try {
		const r = await api('/api/empty-trash', settings, 'POST')
		status(r.count === 1 ? '1 correo borrado' : `${r.count} correos borrados`)
	} catch (err) {
		return status(err.message, true)
	}
	rows = []
	done = true
	trashTotal = 0
	renderList()
}

// ---------------------------------------------------------------------------------------------------------------------
// Un correo
// ---------------------------------------------------------------------------------------------------------------------

async function openMessage(folder, uid) {
	let m
	try {
		m = await api(`/api/message?folder=${encodeURIComponent(folder)}&uid=${uid}` + (settings.markRead ? '' : '&peek=1'), settings)
	} catch (err) {
		return status(err.message, true)
	}
	current = m
	const row = rows.find((r) => r.folder === folder && r.uid === uid)
	if (row && !row.seen && m.seen) {
		row.seen = true
		const f = folders.find((x) => x.name === folder)
		if (f && f.unread) f.unread--
	}
	if (m.seen) recheck()

	$('m-folder').textContent = folderLabel(m.folder)
	$('m-subject').textContent = m.subject || '(sin asunto)'
	$('m-from').textContent = m.from.name || m.from.address
	$('m-addr').textContent = m.from.name ? `<${m.from.address}>` : ''
	$('m-date').textContent = when(m.date, true)
	const to = [...m.to, ...m.cc].map((p) => p.address).filter(Boolean)
	$('m-to').textContent = to.length ? 'Para: ' + to.join(', ') : ''

	const extras = []
	if (settings.showCode && m.code) {
		extras.push(el('div', { class: 'code' }, el('span', {}, m.code), el('button', {
			onclick: async () => { await navigator.clipboard.writeText(m.code); status('Código copiado') },
		}, 'Copiar')))
	}
	if (settings.showCode && m.link) {
		const host = (() => { try { return new URL(m.link.url).hostname } catch { return '' } })()
		extras.push(el('a', { class: 'link', href: m.link.url, target: '_blank', title: m.link.url },
			'🔗 ' + (m.link.text && m.link.text.length <= 40 ? m.link.text : 'Abrir enlace'), el('small', {}, host)))
	}
	for (const a of m.attachments) extras.push(el('span', { class: 'att', title: 'Ábrelo en SnappyMail para descargarlo' }, `📎 ${a.name} · ${size(a.size)}`))
	$('m-extras').replaceChildren(...extras)

	const web = $('m-webmail')
	web.hidden = !(settings.showWebmail && m.webmail)
	if (m.webmail) web.href = m.webmail

	renderBody(m, settings.remoteImages)
	$('correo-list').hidden = true
	$('correo-message').hidden = false
}

function size(bytes) {
	return bytes > 1048576 ? (bytes / 1048576).toFixed(1) + ' MB' : Math.max(1, Math.round(bytes / 1024)) + ' KB'
}

function renderBody(m, images) {
	const body = $('m-body')
	$('m-images').hidden = true
	if (m.html) {
		body.className = 'm-body'
		const remote = /<img[^>]+src=["']?https?:|url\(\s*["']?https?:/i.test(m.html)
		$('m-images').hidden = images || !remote
		// -- El correo va en un marco aislado: sin scripts (sandbox), y lo de internet solo si se permite (CSP).
		// -- Los enlaces se abren en una pestaña nueva.
		const net = images ? ' https: http:' : ''
		const csp = `default-src 'none'; img-src data:${net}; style-src 'unsafe-inline'${net}; font-src data:${net}; media-src data:${net}`
		const frame = el('iframe', { sandbox: 'allow-popups allow-popups-to-escape-sandbox allow-same-origin', referrerpolicy: 'no-referrer' })
		frame.srcdoc = `<!doctype html><html><head><meta charset="utf-8">` +
			`<meta http-equiv="Content-Security-Policy" content="${csp}"><base target="_blank">` +
			`<style>html{background:#fff;color:#222}body{margin:12px;font:14px/1.45 system-ui,sans-serif;overflow-wrap:break-word}` +
			`img{max-width:100%;height:auto}a{color:#0b57d0}</style></head><body>` +
			m.html.replace(/<meta[^>]+http-equiv\s*=\s*["']?refresh[^>]*>/gi, '') + '</body></html>'
		// -- Los correos de 600-700 px de ancho se encogen para caber sin barra horizontal
		frame.addEventListener('load', () => {
			const doc = frame.contentDocument
			if (!doc) return
			const root = doc.documentElement, wide = root.scrollWidth, room = root.clientWidth
			if (wide > room + 1) root.style.zoom = String((room - 2) / wide)
		})
		body.replaceChildren(frame)
	} else {
		body.className = 'm-body plain'
		const pre = el('pre')
		const text = m.text || '(sin texto)'
		let at = 0
		for (const match of text.matchAll(/https?:\/\/[^\s<>"')\]]+/g)) {
			pre.append(text.slice(at, match.index), el('a', { href: match[0], target: '_blank' }, match[0]))
			at = match.index + match[0].length
		}
		pre.append(text.slice(at))
		body.replaceChildren(pre)
	}
}

function backToList() {
	$('correo-message').hidden = true
	$('correo-list').hidden = false
	$('m-body').replaceChildren()
	current = null
	renderTabs()
	renderList()
}

// -- Los botones de la vista (una vez, al cargar la ventana)
export function wire() {
	$('correo-home').onclick = () => goHome()
	$('refresh').onclick = async () => { await loadFolders().catch((e) => status(e.message, true)); await loadList(true); recheck() }
	$('more').onclick = () => loadList(false)
	$('back').onclick = backToList
	$('m-images').onclick = () => current && renderBody(current, true)
	$('trash').onclick = () => selectView(view === trashName ? 'unread' : trashName)
	$('junk').onclick = () => selectView(view === junkName ? 'unread' : junkName)
	$('inbox').onclick = () => selectView(view === 'INBOX' ? 'unread' : 'INBOX')
	$('empty-trash').onclick = emptyTrash
	$('m-delete').onclick = async () => {
		if (!current) return
		const m = rows.find((r) => r.folder === current.folder && r.uid === current.uid) || { ...current, seen: true }
		if (await deleteMessage(m)) backToList()
	}
	$('tabs').addEventListener('wheel', (e) => {
		if (!e.deltaY) return
		e.preventDefault()
		$('tabs').scrollLeft += e.deltaY
	}, { passive: false })
	document.addEventListener('keydown', (e) => {
		if (e.key !== 'Escape' || $('correo').hidden) return
		e.preventDefault()
		if (current) backToList()
		else goHome()
	})
}
