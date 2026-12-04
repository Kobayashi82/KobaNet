// K-Mail: el correo del VPS en Android. Habla con la misma API que la extensión (projectai-mailapi,
// https://mail.<dominio>/api/) con un token propio de este móvil, que consigue emparejándose con un código de 6
// cifras (en el VPS: kobanet-token emparejar Móvil). Lo común con la extensión está en shared/ (lo copia
// scripts/share.mjs al compilar). Los avisos llegan por Firebase (push.js).
import { App } from '@capacitor/app'
import { Browser } from '@capacitor/browser'
import { Clipboard } from '@capacitor/clipboard'
import { registerPlugin } from '@capacitor/core'
import { Preferences } from '@capacitor/preferences'
import { ICONS, el, icon } from './shared/dom.js'
import {
	countsInBadge, folderLabel, hasRemoteImages, hostOf, messageFrame, plainText, request, sender, size, sortFolders, when,
} from './shared/correo.js'
import { setupPush } from './push.js'

// -- Lo poco nativo propio: abrir la ficha de K-Mail en los ajustes de Android (MainActivity.java)
const Native = registerPlugin('KMail')

const PAGE = 40
const $ = (id) => document.getElementById(id)
const DEFAULTS = {
	server: 'https://mail.kobayashi82.net',
	token: '',
	device: '',
	markRead: true,
	showCode: true,
	remoteImages: true,
	startView: 'unread',
	lastView: 'unread',
	order: 'Koba, Victor, Outlook, Hotmail, Gmail',
}
let settings = { ...DEFAULTS }
let folders = [], allFolders = [], view = 'unread', rows = [], done = false, loading = false
let trashName = null, junkName = null, trashTotal = 0, current = null, query = ''
let webmailBase = null

// ---------------------------------------------------------------------------------------------------------------------
// Ajustes (en el móvil, con Preferences)
// ---------------------------------------------------------------------------------------------------------------------

async function loadSettings() {
	const { value } = await Preferences.get({ key: 'kmail' })
	try { settings = { ...DEFAULTS, ...(value ? JSON.parse(value) : {}) } } catch { settings = { ...DEFAULTS } }
}

async function saveSettings(changes) {
	Object.assign(settings, changes)
	await Preferences.set({ key: 'kmail', value: JSON.stringify(settings) })
}

const api = (path, method = 'GET', body) => request(settings, path, method, body).catch(async (err) => {
	// -- Token quitado en el VPS (kobanet-token quitar N): a emparejar otra vez
	if (err.status === 401 && settings.token) {
		await saveSettings({ token: '' })
		showPair('Este móvil ya no está emparejado. Pide un código nuevo en el VPS.')
	}
	throw err
})

// ---------------------------------------------------------------------------------------------------------------------
// Pantallas
// ---------------------------------------------------------------------------------------------------------------------

const SCREENS = ['pair', 'list-view', 'msg-view', 'settings']
function screen(id) {
	for (const s of SCREENS) $(s).hidden = s !== id
}
const visible = (id) => !$(id).hidden

let statusTimer
function status(text, error = false) {
	const box = $('status')
	box.textContent = text
	box.className = 'status' + (error ? ' err' : '')
	box.hidden = false
	clearTimeout(statusTimer)
	statusTimer = setTimeout(() => { box.hidden = true }, error ? 4000 : 1800)
}

async function copy(text) {
	await Clipboard.write({ string: text })
	status('Copiado')
}

const openLink = (url) => {
	if (/^https?:/i.test(url)) Browser.open({ url })
	else window.open(url, '_system')
}

// ---------------------------------------------------------------------------------------------------------------------
// Emparejar
// ---------------------------------------------------------------------------------------------------------------------

function showPair(message = '') {
	$('pair-server').value = settings.server
	$('pair-code').value = ''
	$('pair-error').textContent = message
	$('pair-error').hidden = !message
	screen('pair')
}

async function pair() {
	const server = $('pair-server').value.trim().replace(/\/+$/, '')
	const code = $('pair-code').value.replace(/\D/g, '')
	const name = $('pair-name').value.trim() || 'Móvil'
	if (code.length !== 6) {
		$('pair-error').textContent = 'El código tiene 6 cifras.'
		$('pair-error').hidden = false
		return
	}
	$('pair-go').disabled = true
	try {
		let answer
		try {
			answer = await fetch(server + '/api/pair', {
				method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ code, name }),
			})
		} catch {
			throw new Error('No se puede conectar con ' + server)
		}
		const data = await answer.json().catch(() => ({}))
		if (!answer.ok) throw new Error(data.error || 'Error ' + answer.status)
		await saveSettings({ server, token: data.token, device: data.name })
		status('Emparejado')
		await start()
	} catch (err) {
		$('pair-error').textContent = err.message
		$('pair-error').hidden = false
	} finally {
		$('pair-go').disabled = false
	}
}

// ---------------------------------------------------------------------------------------------------------------------
// La lista
// ---------------------------------------------------------------------------------------------------------------------

async function start(open) {
	if (!settings.token) return showPair()
	view = settings.startView === 'last' ? settings.lastView : settings.startView
	screen('list-view')
	try {
		await loadFolders()
	} catch (err) {
		$('list').replaceChildren(el('div', { class: 'empty' }, err.message, el('br'), el('button', { class: 'soft', onclick: () => start() }, 'Reintentar')))
		return
	}
	setupPush(settings, api, openFromNotice).catch((err) => console.warn('push', err))
	if (open) return openFromNotice(open)
	await loadList(true)
}

async function loadFolders() {
	const data = await api('/api/folders')
	webmailBase = data.webmail
	allFolders = data.folders
	folders = sortFolders(data.folders, settings.order)
	const trash = data.folders.find((f) => f.special === 'trash') || data.folders.find((f) => f.name === 'Trash')
	trashName = trash?.name || null
	trashTotal = trash?.total || 0
	junkName = data.folders.find((f) => f.junk)?.name || null
	const known = ['unread', 'all', trashName, junkName, ...folders.map((f) => f.name)]
	if (!known.includes(view)) view = 'unread'
	renderTabs()
}

function renderTabs() {
	const counted = folders.filter((f) => countsInBadge(f, settings)).reduce((n, f) => n + f.unread, 0)
	const tab = (key, label, n, extra = '') => el('button', {
		class: 'tab' + (view === key && !query ? ' on' : '') + extra, onclick: () => selectView(key),
	}, label, n ? el('span', { class: 'n' }, String(n)) : null)
	const inbox = folders.find((f) => f.name === 'INBOX')
	const junk = folders.find((f) => f.junk)
	// -- replaceChildren pone «null» como texto: lo que no va se quita antes (filter)
	$('tabs').replaceChildren(...[
		tab('unread', 'Sin leer', counted),
		tab('all', 'Todo', 0),
		...folders.filter((f) => !f.junk && f.name !== 'INBOX').map((f) => tab(f.name, folderLabel(f.name), f.unread)),
		// -- Bandeja y Spam al final, solo si tienen algo (casi todo llega ya a las carpetas propias); luego la papelera
		inbox && (inbox.total || view === 'INBOX') ? tab('INBOX', 'Bandeja', inbox.unread) : null,
		junk && (junk.total || view === junk.name) ? tab(junk.name, 'Spam', junk.unread) : null,
		trashName ? el('button', { class: 'tab icon-tab' + (view === trashName && !query ? ' on' : ''), onclick: () => selectView(trashName), 'aria-label': 'Papelera' }, icon(ICONS.trash)) : null,
	].filter(Boolean))
	$('tabs').querySelector('.on')?.scrollIntoView({ inline: 'nearest', block: 'nearest' })
}

async function selectView(key) {
	if (query) closeSearch(false)
	view = key
	saveSettings({ lastView: key })
	renderTabs()
	$('scroller').scrollTop = 0
	await loadList(true)
}

async function loadList(reset) {
	if (loading) return
	loading = true
	if (reset) { rows = []; done = false }
	const last = rows[rows.length - 1]
	let path
	if (query) {
		path = `/api/messages?folder=*&limit=${PAGE}&q=${encodeURIComponent(query)}` + (last ? `&before=${last.date}` : '')
	} else if (view === 'unread' || view === 'all') {
		path = `/api/messages?folder=*&limit=${PAGE}` + (view === 'unread' ? '&unseen=1' : '') + (last ? `&before=${last.date}` : '')
	} else {
		path = `/api/messages?folder=${encodeURIComponent(view)}&limit=${PAGE}` + (last ? `&before=${last.uid}` : '')
	}
	try {
		const { messages } = await api(path)
		rows.push(...messages)
		done = messages.length < PAGE
	} catch (err) {
		status(err.message, true)
	} finally {
		loading = false
	}
	renderList()
}

function renderList() {
	const mixed = query || view === 'unread' || view === 'all'
	if (!rows.length) {
		const empty = query ? 'Nada con eso.' : view === 'unread' ? 'Nada sin leer 🎉' : view === trashName ? 'La papelera está vacía.' : view === junkName ? 'No hay spam.' : 'No hay correos aquí.'
		$('list').replaceChildren(el('div', { class: 'empty' }, empty))
	} else {
		$('list').replaceChildren(...rows.map((m) => el('div', { class: 'row' + (m.seen ? '' : ' unread'), onclick: () => openMessage(m.folder, m.uid) },
			el('span', { class: 'dot' }),
			el('span', { class: 'who' }, sender(m.from)),
			el('span', { class: 'when' }, when(m.date)),
			el('span', { class: 'subj' }, mixed ? el('span', { class: 'tag' }, folderLabel(m.folder)) : null, m.subject || '(sin asunto)'),
		)))
	}
	$('more').hidden = done || !rows.length
	const inTrash = !query && !!trashName && view === trashName && rows.length > 0
	$('trash-bar').hidden = !inTrash
	if (inTrash) {
		const n = Math.max(rows.length, trashTotal)
		$('trash-count').textContent = n === 1 ? '1 correo' : `${n} correos`
	}
}

async function refresh() {
	$('refresh').classList.add('spin')
	try {
		await loadFolders()
		await loadList(true)
	} catch (err) {
		status(err.message, true)
	} finally {
		$('refresh').classList.remove('spin')
	}
}

async function emptyTrash() {
	if (!confirm('¿Vaciar la papelera? Se borra todo para siempre.')) return
	try {
		const r = await api('/api/empty-trash', 'POST')
		status(r.count === 1 ? '1 correo borrado' : `${r.count} correos borrados`)
	} catch (err) {
		return status(err.message, true)
	}
	rows = []; done = true; trashTotal = 0
	renderList()
}

// -- Buscar: en todas las carpetas donde llega correo, por remitente o asunto
function openSearch() {
	$('title-row').hidden = true
	$('search-row').hidden = false
	$('search').value = ''
	$('search').focus()
}

function closeSearch(reload = true) {
	query = ''
	$('search-row').hidden = true
	$('title-row').hidden = false
	$('search').blur()
	renderTabs()
	if (reload) loadList(true)
}

// -- Tirar hacia abajo para actualizar
function wirePull() {
	const box = $('scroller'), pull = $('pull')
	let startY = null, dy = 0
	box.addEventListener('touchstart', (e) => { startY = box.scrollTop <= 0 ? e.touches[0].clientY : null; dy = 0 }, { passive: true })
	box.addEventListener('touchmove', (e) => {
		if (startY === null) return
		dy = Math.max(0, Math.min(90, (e.touches[0].clientY - startY) * 0.5))
		pull.style.height = dy + 'px'
		pull.textContent = dy > 60 ? 'Suelta para actualizar' : 'Tira para actualizar'
	}, { passive: true })
	box.addEventListener('touchend', () => {
		if (startY !== null && dy > 60) refresh()
		startY = null
		pull.style.transition = 'height .2s'
		pull.style.height = '0'
		setTimeout(() => { pull.style.transition = '' }, 200)
	})
	// -- Cargar más al llegar abajo
	box.addEventListener('scroll', () => {
		if (!done && !loading && rows.length && box.scrollTop + box.clientHeight > box.scrollHeight - 200) loadList(false)
	}, { passive: true })
}

// ---------------------------------------------------------------------------------------------------------------------
// Un correo
// ---------------------------------------------------------------------------------------------------------------------

async function openMessage(folder, uid) {
	let m
	try {
		m = await api(`/api/message?folder=${encodeURIComponent(folder)}&uid=${uid}` + (settings.markRead ? '' : '&peek=1'))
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
	$('m-folder').textContent = folderLabel(m.folder)
	$('m-subject').textContent = m.subject || '(sin asunto)'
	$('m-from').textContent = m.from.name || m.from.address
	$('m-addr').textContent = m.from.name ? `<${m.from.address}>` : ''
	$('m-date').textContent = when(m.date, true)
	const to = [...m.to, ...m.cc].map((p) => p.address).filter(Boolean)
	$('m-to').textContent = to.length ? '· Para: ' + to.join(', ') : ''

	const extras = []
	if (settings.showCode && m.code) {
		extras.push(el('div', { class: 'code' }, el('span', {}, m.code), el('button', { onclick: () => copy(m.code) }, 'Copiar')))
	}
	if (settings.showCode && m.link) {
		extras.push(el('button', { class: 'link', onclick: () => openLink(m.link.url) },
			'🔗 ' + (m.link.text && m.link.text.length <= 40 ? m.link.text : 'Abrir enlace'), el('small', {}, hostOf(m.link.url))))
	}
	for (const a of m.attachments) extras.push(el('span', { class: 'att' }, `📎 ${a.name} · ${size(a.size)}`))
	$('m-extras').replaceChildren(...extras)
	$('m-webmail').hidden = !m.webmail
	$('m-unread').hidden = !m.seen
	renderBody(m, settings.remoteImages)
	$('m-scroller').scrollTop = 0
	screen('msg-view')
}

function renderBody(m, images) {
	const body = $('m-body')
	$('m-images').hidden = true
	if (m.html) {
		body.className = 'm-body'
		$('m-images').hidden = images || !hasRemoteImages(m.html)
		// -- En el móvil se desplaza la pantalla entera: el marco mide lo que su contenido
		const fit = (frame) => {
			const root = frame.contentDocument?.documentElement
			if (!root) return
			const zoom = parseFloat(root.style.zoom) || 1
			frame.style.height = Math.ceil(root.scrollHeight * zoom) + 8 + 'px'
		}
		body.replaceChildren(messageFrame(m.html, images, {
			onLink: openLink,
			onLoad: (frame) => {
				fit(frame)
				const doc = frame.contentDocument
				new ResizeObserver(() => fit(frame)).observe(doc.body)
				for (const img of doc.images) img.addEventListener('load', () => fit(frame))
			},
		}))
	} else {
		body.className = 'm-body plain'
		body.replaceChildren(plainText(m.text || '(sin texto)', { onLink: openLink }))
	}
}

function backToList() {
	current = null
	$('m-body').replaceChildren()
	screen('list-view')
	renderTabs()
	renderList()
}

async function deleteCurrent() {
	if (!current) return
	const forGood = current.folder === trashName
	if (forGood && !confirm('¿Borrar este correo para siempre?')) return
	try {
		await api(`/api/delete?folder=${encodeURIComponent(current.folder)}&uid=${current.uid}`, 'POST')
	} catch (err) {
		return status(err.message, true)
	}
	rows = rows.filter((r) => !(r.folder === current.folder && r.uid === current.uid))
	trashTotal = Math.max(0, trashTotal + (forGood ? -1 : 1))
	status(forGood ? 'Borrado' : 'A la papelera')
	backToList()
}

async function markUnread() {
	if (!current) return
	try {
		await api(`/api/seen?folder=${encodeURIComponent(current.folder)}&uid=${current.uid}&seen=0`, 'POST')
	} catch (err) {
		return status(err.message, true)
	}
	const row = rows.find((r) => r.folder === current.folder && r.uid === current.uid)
	if (row) row.seen = false
	const f = folders.find((x) => x.name === current.folder)
	if (f) f.unread++
	status('Marcado como no leído')
	backToList()
}

function chooseFolder() {
	if (!current) return
	const targets = allFolders.filter((f) => f.name !== current.folder && f.special !== 'sent' && f.special !== 'drafts')
	const order = sortFolders(targets.filter((f) => !f.quiet), settings.order).concat(targets.filter((f) => f.quiet))
	$('sheet-list').replaceChildren(...order.map((f) => el('button', { onclick: () => moveCurrent(f.name) }, folderLabel(f.name))))
	$('sheet').hidden = false
}

async function moveCurrent(to) {
	$('sheet').hidden = true
	try {
		await api(`/api/move?folder=${encodeURIComponent(current.folder)}&uid=${current.uid}&to=${encodeURIComponent(to)}`, 'POST')
	} catch (err) {
		return status(err.message, true)
	}
	rows = rows.filter((r) => !(r.folder === current.folder && r.uid === current.uid))
	status('Movido a ' + folderLabel(to))
	loadFolders().catch(() => {})
	backToList()
}

// -- Al tocar un aviso: ese correo (la lista detrás, para volver)
async function openFromNotice({ folder, uid }) {
	if (!folder || !uid) return
	if (!visible('list-view') && !visible('msg-view')) screen('list-view')
	loadList(true)
	await openMessage(folder, Number(uid))
}

// ---------------------------------------------------------------------------------------------------------------------
// Ajustes
// ---------------------------------------------------------------------------------------------------------------------

const SWITCHES = ['markRead', 'showCode', 'remoteImages']
async function showSettings() {
	for (const k of SWITCHES) $('s-' + k).checked = !!settings[k]
	$('s-startView').value = settings.startView
	$('s-order').value = settings.order
	$('s-device').textContent = `${settings.device || 'Este móvil'} · ${settings.server.replace(/^https?:\/\//, '')}`
	$('s-push').textContent = ''
	screen('settings')
	try {
		const info = await api('/api/device')
		$('s-push').textContent = info.push ? 'Avisos: activados en el VPS.' : 'Avisos: este móvil aún no los tiene registrados.'
	} catch { /* sin conexión: no se dice nada */ }
	const { version, build } = await App.getInfo().catch(() => ({}))
	$('s-version').textContent = version ? `K-Mail ${version} (${build})` : ''
}

async function leaveSettings() {
	const changes = { startView: $('s-startView').value, order: $('s-order').value.trim() || DEFAULTS.order }
	for (const k of SWITCHES) changes[k] = $('s-' + k).checked
	const reorder = changes.order !== settings.order
	await saveSettings(changes)
	if (reorder) { folders = sortFolders(allFolders, settings.order) }
	screen('list-view')
	renderTabs()
}

async function unpair() {
	if (!confirm('¿Desemparejar este móvil? Dejarán de llegar los avisos aquí.')) return
	await api('/api/push', 'POST', { token: '' }).catch(() => {})
	await saveSettings({ token: '' })
	showPair()
}

// ---------------------------------------------------------------------------------------------------------------------
// Arranque
// ---------------------------------------------------------------------------------------------------------------------

function wire() {
	const setIcon = (id, paths) => $(id).replaceChildren(icon(paths))
	setIcon('search-open', ICONS.search); setIcon('refresh', ICONS.refresh); setIcon('settings-open', ICONS.gear)
	setIcon('search-close', ICONS.back); setIcon('back', ICONS.back); setIcon('settings-back', ICONS.back)
	setIcon('m-unread', ICONS.unread); setIcon('m-move', ICONS.move); setIcon('m-delete', ICONS.trash); setIcon('m-webmail', ICONS.web)

	$('pair-go').onclick = pair
	$('pair-code').addEventListener('keydown', (e) => { if (e.key === 'Enter') pair() })
	$('refresh').onclick = refresh
	$('more').onclick = () => loadList(false)
	$('empty-trash').onclick = emptyTrash
	$('search-open').onclick = openSearch
	$('search-close').onclick = () => closeSearch()
	$('search').addEventListener('keydown', (e) => {
		if (e.key !== 'Enter') return
		query = $('search').value.trim()
		$('search').blur()
		renderTabs()
		loadList(true)
	})
	$('back').onclick = backToList
	$('m-delete').onclick = deleteCurrent
	$('m-unread').onclick = markUnread
	$('m-move').onclick = chooseFolder
	$('m-webmail').onclick = () => current?.webmail && Browser.open({ url: current.webmail })
	$('m-images').onclick = () => current && renderBody(current, true)
	$('sheet').onclick = (e) => { if (e.target === $('sheet')) $('sheet').hidden = true }
	$('settings-open').onclick = showSettings
	$('settings-back').onclick = leaveSettings
	$('s-unpair').onclick = unpair
	$('s-appinfo').onclick = () => Native.openAppSettings().catch((err) => status(err.message, true))
	wirePull()

	// -- Atrás de Android: cierra lo que haya abierto; en la lista, la app pasa a segundo plano (sigue en recientes)
	App.addListener('backButton', () => {
		if (!$('sheet').hidden) $('sheet').hidden = true
		else if (visible('msg-view')) backToList()
		else if (visible('settings')) leaveSettings()
		else if (query || !$('search-row').hidden) closeSearch()
		else App.minimizeApp()
	})
	// -- Al volver a la app: lo nuevo
	App.addListener('resume', () => {
		if (settings.token && visible('list-view')) refresh()
	})
	// -- Un aviso con la app delante: Android no lo pinta, se dice aquí
	document.addEventListener('kmail:new', ({ detail }) => {
		status('📩 ' + (detail.title || 'Correo nuevo'))
		if (visible('list-view')) refresh()
		else loadFolders().catch(() => {})
	})
}

wire()
await loadSettings()
await start()
