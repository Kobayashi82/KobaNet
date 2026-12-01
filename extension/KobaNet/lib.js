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
	{ name: 'KobaWeb', url: 'http://localhost:8080/' },
]
// -- Iconos que trae la extensión, según la web (no según la fila): el resto, el favicon que Chrome tenga guardado
const BUILTIN_ICONS = {
	'https://kobayashi82.net': 'icons/icon48.png',
	'http://localhost:8080': 'icons/kobaweb.png',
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

// -- Para construir la página sin innerHTML (lo que viene de fuera siempre como texto)
export function el(tag, attrs = {}, ...children) {
	const node = document.createElement(tag)
	for (const [k, v] of Object.entries(attrs)) {
		if (k === 'class') node.className = v
		else if (k.startsWith('on')) node.addEventListener(k.slice(2), v)
		else if (v !== undefined && v !== null && v !== false) node.setAttribute(k, v)
	}
	for (const c of children.flat()) if (c !== null && c !== undefined) node.append(c)
	return node
}

// -- Un SVG de los iconos de la casa (trazo, del color del texto)
export function icon(paths) {
	const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg')
	svg.setAttribute('viewBox', '0 0 24 24')
	svg.innerHTML = paths
	return svg
}

export const ICONS = {
	back: '<path d="M15 18l-6-6 6-6"/>',
	refresh: '<path d="M20 12a8 8 0 1 1-2.34-5.66M20 4v5h-5"/>',
	gear: '<circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z"/>',
	trash: '<path d="M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13M10 11v6M14 11v6"/>',
	junk: '<path d="M10.3 3.9 2.4 17.5A2 2 0 0 0 4.1 20.5h15.8a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0zM12 9v4M12 17h.01"/>',
	inbox: '<path d="M22 13h-6l-2 3h-4l-2-3H2M5.5 5.1 2 13v6a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2v-6l-3.5-7.9A2 2 0 0 0 16.7 4H7.3a2 2 0 0 0-1.8 1.1zM12 6v6M9.5 9.5 12 12l2.5-2.5"/>',
	mail: '<rect x="3" y="5" width="18" height="14" rx="2"/><path d="m3 7 9 6 9-6"/>',
	signal: '<path d="M4 20v-3M9 20v-7M14 20V9M19 20V4"/>',
	server: '<rect x="3" y="4" width="18" height="7" rx="2"/><rect x="3" y="13" width="18" height="7" rx="2"/><path d="M7 7.5h.01M7 16.5h.01"/>',
}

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
