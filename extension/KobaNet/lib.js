// KobaNet: lo que comparten la ventana, las opciones y el servicio de fondo. Cada módulo guarda lo suyo en
// chrome.storage.local con su prefijo («correo.settings», «orange.data»…), en este navegador.

// -- Ajustes de un módulo: los de serie más lo guardado
export async function loadSettings(key, defaults) {
	const stored = (await chrome.storage.local.get(key))[key]
	return { ...defaults, ...(stored || {}) }
}

export async function saveSettings(key, defaults, changes) {
	const current = await loadSettings(key, defaults)
	await chrome.storage.local.set({ [key]: { ...current, ...changes } })
}

// -- La conexión con el VPS (la API de la extensión, https://mail.<dominio>/api/): la usan el Correo y Orange
export const VPS_KEY = 'vps.settings'
export const VPS_DEFAULTS = { server: 'https://mail.kobayashi82.net', token: '' }

export async function loadVps() {
	const { [VPS_KEY]: vps, 'correo.settings': old } = await chrome.storage.local.get([VPS_KEY, 'correo.settings'])
	if (vps) return { ...VPS_DEFAULTS, ...vps }
	// -- Antes el servidor y el token estaban en el apartado del correo: se toman de ahí
	return { server: old?.server || VPS_DEFAULTS.server, token: old?.token || '' }
}

// -- Accesos del Inicio (KobaNet, KobaWeb… y los que añadas en las opciones)
export const LINKS_KEY = 'links'
export const DEFAULT_LINKS = [
	{ name: 'KobaNet', url: 'https://kobayashi82.net/' },
	{ name: 'Mail', url: 'https://mail.kobayashi82.net/' },
]
// -- Iconos que trae la extensión, según la web (no según la fila): el resto, el favicon que Chrome tenga guardado
const BUILTIN_ICONS = {
	'https://kobayashi82.net': 'icons/icon48.png',
	'http://localhost:8080': 'icons/kobaweb.png',
	'https://mail.kobayashi82.net': 'icons/kmail.png', // -- K-Mail's (Chrome may keep the webmail's old one for long)
}

export function linkIcon(url) {
	try {
		const builtin = BUILTIN_ICONS[new URL(url).origin]
		if (builtin) return builtin
	} catch { /* dirección rara: el favicon (o la inicial) */ }
	return `chrome-extension://${chrome.runtime.id}/_favicon/?pageUrl=${encodeURIComponent(url)}&size=32`
}

export async function loadLinks() {
	const { links } = await chrome.storage.local.get(LINKS_KEY)
	// -- (las guardadas antes llevaban «icon» pegado a la fila: ya no se usa)
	return (Array.isArray(links) ? links : DEFAULT_LINKS).map(({ name, url }) => ({ name, url }))
}

// -- Construir la página y los iconos: en shared/dom.js (lo comparte con la app K-Mail)
export { ICONS, el, icon } from './shared/dom.js'

let statusTimer
export function status(text, error = false) {
	const box = document.getElementById('status')
	if (!box) return
	box.textContent = text
	box.className = 'status' + (error ? ' err' : '')
	box.hidden = false
	clearTimeout(statusTimer)
	statusTimer = setTimeout(() => { box.hidden = true }, error ? 5000 : 1800)
}

// -- El portapapeles desde el servicio de fondo (no tiene): una página oculta lo hace
export async function copyFromBackground(text) {
	if (!(await chrome.offscreen.hasDocument())) {
		await chrome.offscreen.createDocument({ url: 'offscreen.html', reasons: ['CLIPBOARD'], justification: 'Copiar un código' })
	}
	await chrome.runtime.sendMessage({ type: 'copy', text })
}
