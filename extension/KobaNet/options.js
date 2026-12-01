// KobaNet, opciones: accesos, correo y Orange, en este navegador. Si un servidor o router no es el de serie, Chrome
// pide permiso para él al guardar o al probar.
import { LINKS_KEY, el, linkIcon, loadLinks } from './lib.js'
import * as correo from './modulos/correo/core.js'
import * as orange from './modulos/orange/core.js'

const $ = (id) => document.getElementById(id)
const CORREO_FIELDS = ['server', 'token', 'interval', 'startView', 'order']
const CORREO_CHECKS = ['enabled', 'notify', 'markRead', 'showCode', 'showWebmail', 'remoteImages']
const ORANGE_FIELDS = ['source', 'router', 'warn', 'crit', 'interval']
const ORANGE_CHECKS = ['enabled', 'dailyAlert']
let badgeLoaded = false // hasta probar la conexión no se tocan las carpetas guardadas del número

async function allow(origin) {
	try {
		return await chrome.permissions.request({ origins: [origin + '/*'] })
	} catch {
		return false
	}
}

// ---- Accesos ------------------------------------------------------------

// -- Una fila: su icono (el que tendrá en el Inicio, según la dirección), nombre, dirección, ↑ ↓ y quitar
function linkRow(link = { name: '', url: '' }) {
	const img = el('img', { class: 'l-icon', alt: '' })
	const url = el('input', { type: 'url', class: 'l-url', placeholder: 'https://…', value: link.url, spellcheck: 'false' })
	const paintIcon = () => {
		img.style.visibility = ''
		img.src = url.value.trim() ? linkIcon(url.value.trim()) : 'icons/icon16.png'
	}
	img.addEventListener('error', () => { img.style.visibility = 'hidden' }) // sin favicon: en el Inicio, la inicial
	url.addEventListener('change', paintIcon)
	paintIcon()
	const row = el('div', { class: 'link-row' },
		img,
		el('input', { type: 'text', class: 'l-name', placeholder: 'Nombre', value: link.name }),
		url,
		el('button', { type: 'button', class: 'small', title: 'Subir', onclick: () => row.previousElementSibling?.before(row) }, '↑'),
		el('button', { type: 'button', class: 'small', title: 'Bajar', onclick: () => row.nextElementSibling?.after(row) }, '↓'),
		el('button', { type: 'button', class: 'small', title: 'Quitar', onclick: () => row.remove() }, '✕'))
	return row
}

function readLinks() {
	return [...document.querySelectorAll('.link-row')].map((row) => ({
		name: row.querySelector('.l-name').value.trim(),
		url: row.querySelector('.l-url').value.trim(),
	})).filter((l) => l.name && l.url)
}

// ---- Correo -------------------------------------------------------------

function readCorreo() {
	const out = {}
	for (const k of CORREO_FIELDS) out[k] = $('correo-' + k).value.trim()
	out.server = out.server.replace(/\/+$/, '')
	out.interval = Number(out.interval)
	for (const k of CORREO_CHECKS) out[k] = $('correo-' + k).checked
	if (badgeLoaded) out.badgeFolders = [...document.querySelectorAll('#correo-badge-folders input:checked')].map((i) => i.value)
	return out
}

function showFolders(list, chosen) {
	badgeLoaded = true
	$('correo-badge-folders').replaceChildren(...list.map((f) => {
		const input = el('input', { type: 'checkbox', value: f.name })
		input.checked = chosen ? chosen.includes(f.name) : !f.junk
		return el('label', { class: 'check' }, input, ' ' + correo.folderLabel(f.name))
	}))
}

async function testCorreo() {
	const s = { ...(await correo.getSettings()), ...readCorreo() }
	const result = $('correo-test-result')
	result.className = ''
	result.textContent = 'Probando…'
	if (!(await allow(new URL(s.server).origin))) {
		result.className = 'bad'
		result.textContent = 'Chrome no tiene permiso para ' + s.server
		return
	}
	try {
		const data = await correo.api('/api/folders', s)
		const shown = correo.sortFolders(data.folders, s.order)
		const unread = shown.reduce((n, f) => n + f.unread, 0)
		result.className = 'good'
		result.textContent = `✓ ${data.account}: ${shown.length} carpetas, ${unread} sin leer`
		showFolders(shown, s.badgeFolders)
	} catch (err) {
		result.className = 'bad'
		result.textContent = err.message
	}
}

// ---- Orange -------------------------------------------------------------

function readOrange() {
	const out = {}
	for (const k of ORANGE_FIELDS) out[k] = $('orange-' + k).value.trim()
	for (const k of ['warn', 'crit', 'interval']) out[k] = Number(out[k])
	for (const k of ORANGE_CHECKS) out[k] = $('orange-' + k).checked
	return out
}

// ---- Guardar ------------------------------------------------------------

function toggleModule(name) {
	document.querySelector(`.module[data-module="${name}"]`).classList.toggle('off', !$(name + '-enabled').checked)
}

async function save() {
	const c = readCorreo(), o = readOrange()
	if (o.warn >= o.crit) return say('En Orange, el aviso amarillo tiene que ser menor que el rojo.')
	// -- Permisos: el correo si no es el servidor de serie, Orange si no es el router de serie
	if (c.enabled && c.server !== correo.DEFAULTS.server && !(await allow(new URL(c.server).origin))) {
		return say('Sin permiso para el servidor del correo: no se ha guardado.')
	}
	if (o.enabled && o.router !== orange.DEFAULTS.router && !(await allow(`http://${o.router}`))) {
		return say('Sin permiso para esa IP del router: no se ha guardado.')
	}
	await chrome.storage.local.set({ [LINKS_KEY]: readLinks() })
	await correo.setSettings(c)
	await orange.setSettings(o)
	say('Guardado ✓')
}

let sayTimer
function say(text) {
	$('saved').textContent = text
	clearTimeout(sayTimer)
	sayTimer = setTimeout(() => { $('saved').textContent = '' }, 3000)
}

// ---- Arranque -----------------------------------------------------------

const links = await loadLinks()
$('links').replaceChildren(...links.map(linkRow))
$('link-add').onclick = () => $('links').append(linkRow())

const c = await correo.getSettings()
for (const k of CORREO_FIELDS) $('correo-' + k).value = String(c[k])
if (!['unread', 'all', 'last'].includes(c.startView)) $('correo-startView').value = 'unread'
for (const k of CORREO_CHECKS) $('correo-' + k).checked = !!c[k]
$('correo-test').onclick = testCorreo

const o = await orange.getSettings()
for (const k of ORANGE_FIELDS) $('orange-' + k).value = String(o[k])
for (const k of ORANGE_CHECKS) $('orange-' + k).checked = !!o[k]

for (const name of ['correo', 'orange']) {
	toggleModule(name)
	$(name + '-enabled').addEventListener('change', () => toggleModule(name))
}
$('save').onclick = save
if (c.enabled && c.token) testCorreo()
