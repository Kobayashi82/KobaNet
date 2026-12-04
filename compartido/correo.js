// KobaNet · compartido: lo del correo que no depende de dónde se muestre. Lo usan la extensión (su módulo Correo) y la
// app K-Mail: las llamadas a la API del VPS (projectai-mailapi, https://mail.<dominio>/api/), los nombres y el orden
// de las carpetas, las fechas y el cuerpo del correo en un marco aislado. El original está en compartido/; las copias
// las pone scripts/compartir.mjs: no las edites allí.
import { el } from './dom.js'

// -- Una llamada a la API con { server, token }. Los errores llegan con el texto del servidor («Token incorrecto.»…)
export async function request(conn, path, method = 'GET', body = undefined) {
	if (!conn.token) throw new Error('Falta el token del VPS.')
	let response
	try {
		response = await fetch(conn.server.replace(/\/+$/, '') + path, {
			method,
			headers: { Authorization: 'Bearer ' + conn.token, ...(body ? { 'Content-Type': 'application/json' } : {}) },
			body: body ? JSON.stringify(body) : undefined,
			cache: 'no-store',
		})
	} catch {
		throw new Error('No se puede conectar con ' + conn.server)
	}
	const data = await response.json().catch(() => ({}))
	if (!response.ok) {
		const err = new Error(data.error || 'Error ' + response.status)
		err.status = response.status
		throw err
	}
	return data
}

const NAMES = { INBOX: 'Bandeja', Junk: 'Spam', Sent: 'Enviados', Drafts: 'Borradores', Trash: 'Papelera', Archive: 'Archivo' }
export const folderLabel = (name) => NAMES[name] || name

// -- Las carpetas donde llega correo (no Enviados, Papelera…), en el orden pedido, luego Bandeja y Spam
export function sortFolders(folders, order) {
	const wanted = String(order || '').split(',').map((x) => x.trim()).filter(Boolean)
	const rank = (f) => {
		const i = wanted.indexOf(f.name)
		if (i >= 0) return i
		if (f.name === 'INBOX') return 1000
		if (f.junk) return 1001
		return 500
	}
	return folders.filter((f) => !f.quiet).sort((a, b) => rank(a) - rank(b) || a.name.localeCompare(b.name))
}

// -- ¿Cuenta en el número de no leídos? (badgeFolders null = todas menos Spam)
export function countsInBadge(folder, settings) {
	return settings.badgeFolders ? settings.badgeFolders.includes(folder.name) : !folder.junk
}

export function sender(person) {
	return (person && (person.name || person.address)) || '(sin remitente)'
}

export function when(seconds, long = false) {
	const d = new Date(seconds * 1000), now = new Date()
	const time = d.toLocaleTimeString('es-ES', { hour: '2-digit', minute: '2-digit' })
	const day = new Date(now); day.setHours(0, 0, 0, 0)
	if (d >= day) return long ? 'hoy, ' + time : time
	const yesterday = new Date(day); yesterday.setDate(day.getDate() - 1)
	if (d >= yesterday) return long ? 'ayer, ' + time : 'ayer'
	const opts = d.getFullYear() === now.getFullYear() ? { day: 'numeric', month: 'short' } : { day: 'numeric', month: 'short', year: 'numeric' }
	return d.toLocaleDateString('es-ES', opts) + (long ? ', ' + time : '')
}

export function size(bytes) {
	return bytes > 1048576 ? (bytes / 1048576).toFixed(1) + ' MB' : Math.max(1, Math.round(bytes / 1024)) + ' KB'
}

export function hostOf(url) {
	try { return new URL(url).hostname } catch { return '' }
}

// -- ¿Trae imágenes de internet? (para ofrecer «Cargar imágenes»)
export const hasRemoteImages = (html) => /<img[^>]+src=["']?https?:|url\(\s*["']?https?:/i.test(html || '')

// -- El correo HTML en un marco aislado: sin scripts (sandbox) y lo de internet solo si se permite (CSP). Los enlaces
// -- se abren fuera. Los correos de 600-700 px de ancho se encogen para caber sin barra horizontal.
// -- options.onLink(url): en la app, para abrir los enlaces en el navegador del sistema.
export function messageFrame(html, images, options = {}) {
	const net = images ? ' https: http:' : ''
	const csp = `default-src 'none'; img-src data:${net}; style-src 'unsafe-inline'${net}; font-src data:${net}; media-src data:${net}`
	const frame = el('iframe', { sandbox: 'allow-popups allow-popups-to-escape-sandbox allow-same-origin', referrerpolicy: 'no-referrer' })
	frame.srcdoc = `<!doctype html><html><head><meta charset="utf-8">` +
		`<meta name="viewport" content="width=device-width, initial-scale=1">` +
		`<meta http-equiv="Content-Security-Policy" content="${csp}"><base target="_blank">` +
		`<style>html{background:#fff;color:#222}body{margin:12px;font:14px/1.45 system-ui,sans-serif;overflow-wrap:break-word}` +
		`img{max-width:100%;height:auto}a{color:#0b57d0}</style></head><body>` +
		html.replace(/<meta[^>]+http-equiv\s*=\s*["']?refresh[^>]*>/gi, '') + '</body></html>'
	frame.addEventListener('load', () => {
		const doc = frame.contentDocument
		if (!doc) return
		const root = doc.documentElement, wide = root.scrollWidth, room = root.clientWidth
		if (wide > room + 1) root.style.zoom = String((room - 2) / wide)
		if (options.onLink) {
			doc.addEventListener('click', (e) => {
				const a = e.target.closest?.('a[href]')
				if (!a || !/^(https?|mailto|tel):/i.test(a.href)) return
				e.preventDefault()
				options.onLink(a.href)
			})
		}
		options.onLoad?.(frame)
	})
	return frame
}

// -- El correo de solo texto, con sus direcciones web como enlaces
export function plainText(text, options = {}) {
	const pre = el('pre')
	let at = 0
	for (const match of text.matchAll(/https?:\/\/[^\s<>"')\]]+/g)) {
		const a = el('a', { href: match[0], target: '_blank' }, match[0])
		if (options.onLink) a.addEventListener('click', (e) => { e.preventDefault(); options.onLink(match[0]) })
		pre.append(text.slice(at, match.index), a)
		at = match.index + match[0].length
	}
	pre.append(text.slice(at))
	return pre
}
