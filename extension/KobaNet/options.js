// KobaNet, opciones: accesos, la conexión con el VPS, correo, Orange y el VPS, en este navegador. Si un servidor o router no
// es el de serie, Chrome pide permiso para él al guardar o al probar.
import { LINKS_KEY, VPS_DEFAULTS, VPS_KEY, el, linkIcon, loadLinks, loadVps } from './lib.js'
import * as correo from './modulos/correo/core.js'
import * as orange from './modulos/orange/core.js'
import * as servidor from './modulos/servidor/core.js'

const $ = (id) => document.getElementById(id)
const CORREO_FIELDS = ['interval', 'startView', 'order']
const CORREO_CHECKS = ['enabled', 'notify', 'markRead', 'showCode', 'showWebmail', 'remoteImages']
const ORANGE_FIELDS = ['source', 'router', 'warn', 'crit', 'interval']
const ORANGE_CHECKS = ['enabled', 'dailyAlert']
let badgeLoaded = false // hasta probar la conexión no se tocan las carpetas guardadas del número

// -- Si ya lo tiene, sí; si no, lo pide (Chrome solo deja pedirlo tras pulsar algo: al abrir las opciones, solo se mira)
async function allow(origin, ask = true) {
	try {
		const origins = [origin + '/*']
		if (await chrome.permissions.contains({ origins })) return true
		return ask && await chrome.permissions.request({ origins })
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

// ---- Conexión con el VPS ------------------------------------------------

function readVps() {
	return { server: $('vps-server').value.trim().replace(/\/+$/, ''), token: $('vps-token').value.trim() }
}

// -- Prueba lo que usa el VPS: el correo, el router (Orange) y el estado del VPS
async function testVps(ask = true) {
	const vps = readVps()
	const box = $('vps-test-result')
	const line = (text, cls = '') => box.append(el('span', { class: cls }, text))
	box.replaceChildren()
	line('Probando…')
	let origin
	try { origin = new URL(vps.server).origin } catch { box.replaceChildren(); return line('El servidor no es una dirección válida.', 'bad') }
	if (!(await allow(origin, ask))) { box.replaceChildren(); return line('Chrome no tiene permiso para ' + vps.server + (ask ? '' : ' (pulsa «Probar»)'), 'bad') }
	const s = { ...(await correo.getSettings()), ...vps, order: $('correo-order').value }
	const [mail, router, state] = await Promise.allSettled([correo.api('/api/folders', s), correo.api('/api/orange', s), correo.api('/api/vps', s)])
	box.replaceChildren()
	if (mail.status === 'fulfilled') {
		const shown = correo.sortFolders(mail.value.folders, s.order)
		const unread = shown.reduce((n, f) => n + f.unread, 0)
		line(`✓ Correo: ${mail.value.account}, ${shown.length} carpetas, ${unread} sin leer`, 'good')
		showFolders(shown, s.badgeFolders)
	} else {
		line('✗ Correo: ' + mail.reason.message, 'bad')
	}
	if (router.status === 'fulfilled') line(`✓ Orange: el VPS llega al router (vía ${router.value.via})`, 'good')
	else line('✗ Orange: ' + router.reason.message, 'bad')
	if (state.status === 'fulfilled') line(`✓ VPS: ${state.value.services.length} servicios, ${state.value.problems.length ? state.value.problems.length + ' problemas' : 'sin problemas'}`, 'good')
	else line('✗ VPS: ' + state.reason.message, 'bad')
	// -- If the token works, it is kept at once: «Probar» green and then closing without «Guardar» left the old one.
	if (mail.status === 'fulfilled' || state.status === 'fulfilled') {
		const saved = await loadVps()
		if (saved.server !== vps.server || saved.token !== vps.token) {
			await chrome.storage.local.set({ [VPS_KEY]: vps })
			chrome.runtime.sendMessage({ type: 'correo:check' }).catch(() => {})
			line('✓ Conexión guardada: la extensión ya usa este token', 'good')
		}
	}
}

// ---- Correo -------------------------------------------------------------

function readCorreo() {
	const out = {}
	for (const k of CORREO_FIELDS) out[k] = $('correo-' + k).value.trim()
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
	const v = readVps(), c = readCorreo(), o = readOrange()
	if (o.warn >= o.crit) return say('En Orange, el aviso amarillo tiene que ser menor que el rojo.')
	// -- Permisos: el VPS si no es el servidor de serie, el router si no es el de serie
	if (v.server !== VPS_DEFAULTS.server) {
		let origin
		try { origin = new URL(v.server).origin } catch { return say('El servidor del VPS no es una dirección válida.') }
		if (!(await allow(origin))) return say('Sin permiso para el servidor del VPS: no se ha guardado.')
	}
	if (o.enabled && o.router !== orange.DEFAULTS.router && !(await allow(`http://${o.router}`))) {
		return say('Sin permiso para esa IP del router: no se ha guardado.')
	}
	await chrome.storage.local.set({ [LINKS_KEY]: readLinks(), [VPS_KEY]: v })
	await correo.setSettings(c)
	await orange.setSettings(o)
	await servidor.setSettings({ enabled: $('servidor-enabled').checked, interval: Number($('servidor-interval').value), iconAlert: $('servidor-iconAlert').checked })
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

const vps = await loadVps()
$('vps-server').value = vps.server
$('vps-token').value = vps.token
$('vps-test').onclick = () => testVps()

const c = await correo.getSettings()
for (const k of CORREO_FIELDS) $('correo-' + k).value = String(c[k])
if (!['unread', 'all', 'last'].includes(c.startView)) $('correo-startView').value = 'unread'
for (const k of CORREO_CHECKS) $('correo-' + k).checked = !!c[k]

const o = await orange.getSettings()
for (const k of ORANGE_FIELDS) $('orange-' + k).value = String(o[k])
for (const k of ORANGE_CHECKS) $('orange-' + k).checked = !!o[k]

const sv = await servidor.getSettings()
$('servidor-enabled').checked = !!sv.enabled
$('servidor-interval').value = String(sv.interval)
$('servidor-iconAlert').checked = !!sv.iconAlert

for (const name of ['correo', 'orange', 'servidor']) {
	toggleModule(name)
	$(name + '-enabled').addEventListener('change', () => toggleModule(name))
}
$('save').onclick = save
if (vps.token) testVps(false)
