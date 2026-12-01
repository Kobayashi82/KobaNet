// KobaNet Correo, la ventana: pestañas de carpetas, la lista de correos y el correo abierto. Solo lee; abrir un
// correo lo marca como leído si así está en las opciones.
'use strict'

const $ = (id) => document.getElementById(id)
const PAGE = 40
let settings, folders = [], view, rows = [], done = false, trashName = null, junkName = null, trashTotal = 0
const TRASH_ICON = '<svg viewBox="0 0 24 24"><path d="M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13M10 11v6M14 11v6"/></svg>'

// -- Utilidades de la página
function el(tag, attrs = {}, ...children) {
	const node = document.createElement(tag)
	for (const [k, v] of Object.entries(attrs)) {
		if (k === 'class') node.className = v
		else if (k.startsWith('on')) node.addEventListener(k.slice(2), v)
		else if (v !== undefined && v !== null && v !== false) node.setAttribute(k, v)
	}
	for (const c of children.flat()) if (c !== null && c !== undefined) node.append(c)
	return node
}

let statusTimer
function status(text, error = false) {
	const box = $('status')
	box.textContent = text
	box.className = 'status' + (error ? ' err' : '')
	box.hidden = false
	clearTimeout(statusTimer)
	statusTimer = setTimeout(() => { box.hidden = true }, error ? 5000 : 1800)
}

function when(seconds, long = false) {
	const d = new Date(seconds * 1000), now = new Date()
	const time = d.toLocaleTimeString('es-ES', { hour: '2-digit', minute: '2-digit' })
	const day = new Date(now); day.setHours(0, 0, 0, 0)
	if (d >= day) return long ? 'hoy, ' + time : time
	const yesterday = new Date(day); yesterday.setDate(day.getDate() - 1)
	if (d >= yesterday) return long ? 'ayer, ' + time : 'ayer'
	const opts = d.getFullYear() === now.getFullYear() ? { day: 'numeric', month: 'short' } : { day: 'numeric', month: 'short', year: 'numeric' }
	return d.toLocaleDateString('es-ES', opts) + (long ? ', ' + time : '')
}

function size(bytes) {
	return bytes > 1048576 ? (bytes / 1048576).toFixed(1) + ' MB' : Math.max(1, Math.round(bytes / 1024)) + ' KB'
}

// -- Pestañas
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
// -- Con la rueda del ratón, las pestañas que no caben se desplazan en horizontal
document.addEventListener('DOMContentLoaded', () => {
	$('tabs').addEventListener('wheel', (e) => {
		if (!e.deltaY) return
		e.preventDefault()
		$('tabs').scrollLeft += e.deltaY
	}, { passive: false })
})

async function selectView(key) {
	view = key
	chrome.storage.local.set({ popupView: key })
	renderTabs()
	await loadList(true)
}

// -- La lista
async function loadList(reset) {
	if (reset) { rows = []; done = false }
	let path
	const last = rows[rows.length - 1]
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
		$('list').replaceChildren(...rows.map((m) => {
			const del = el('button', {
				class: 'icon del', title: m.folder === trashName ? 'Borrar para siempre' : 'A la papelera',
				onclick: (e) => { e.stopPropagation(); deleteMessage(m) },
			})
			del.innerHTML = TRASH_ICON
			return el('div', { class: 'row' + (m.seen ? '' : ' unread'), onclick: () => openMessage(m.folder, m.uid) },
				el('span', { class: 'dot' }),
				el('span', { class: 'who' }, sender(m.from)),
				el('span', { class: 'when' }, when(m.date)),
				del,
				el('span', { class: 'subj' }, mixed ? el('span', { class: 'tag' }, folderLabel(m.folder)) : null, m.subject || '(sin asunto)'),
			)
		}))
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

async function emptyTrash() {
	if (!confirm('¿Vaciar la papelera? Los correos se borran para siempre.')) return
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
	chrome.runtime.sendMessage({ type: 'check' }).catch(() => {})
	return true
}

// -- Un correo
let current = null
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
		chrome.runtime.sendMessage({ type: 'check' }).catch(() => {})
	}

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
	$('list-view').hidden = true
	$('message-view').hidden = false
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
			// -- El sitio de verdad es el ancho interior (sin la barra de desplazamiento vertical)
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
	$('message-view').hidden = true
	$('list-view').hidden = false
	$('m-body').replaceChildren()
	current = null
	renderTabs()
	renderList()
}

// -- Arranque
async function start() {
	settings = await getSettings()
	$('options').onclick = () => chrome.runtime.openOptionsPage()
	$('refresh').onclick = async () => { await loadFolders().catch((e) => status(e.message, true)); await loadList(true); chrome.runtime.sendMessage({ type: 'check' }).catch(() => {}) }
	$('more').onclick = () => loadList(false)
	$('trash').onclick = () => selectView(view === trashName ? 'unread' : trashName)
	$('junk').onclick = () => selectView(view === junkName ? 'unread' : junkName)
	$('empty-trash').onclick = emptyTrash
	$('inbox').onclick =() => selectView(view === 'INBOX' ? 'unread' : 'INBOX')
	$('m-delete').onclick = async () => {
		if (!current) return
		const m = rows.find((r) => r.folder === current.folder && r.uid === current.uid) || { ...current, seen: true }
		if (await deleteMessage(m)) backToList()
	}
	$('back').onclick = backToList
	$('m-images').onclick = () => current && renderBody(current, true)
	document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && current) { e.preventDefault(); backToList() } })

	if (!settings.token) {
		$('list').replaceChildren(el('div', { class: 'empty' }, 'Falta el token de la API.', el('br'),
			el('button', { onclick: () => chrome.runtime.openOptionsPage() }, 'Abrir opciones')))
		return
	}
	const { popupView } = await chrome.storage.local.get('popupView')
	view = popupView && settings.startView === 'last' ? popupView : settings.startView
	try {
		await loadFolders()
	} catch (err) {
		$('list').replaceChildren(el('div', { class: 'empty' }, err.message, el('br'),
			el('button', { onclick: () => chrome.runtime.openOptionsPage() }, 'Abrir opciones')))
		return
	}
	// -- Si se abrió desde una notificación, directo a ese correo
	const { open } = await chrome.storage.session.get('open')
	if (open) {
		await chrome.storage.session.remove('open')
		loadList(true)
		return openMessage(open.folder, open.uid)
	}
	await loadList(true)
}

start()
