// KobaNet · Correo: ajustes y llamadas a la API del VPS (projectai-mailapi, https://mail.<dominio>/api/).
// El token nunca sale de este navegador salvo hacia tu servidor.
import { loadSettings, loadVps, saveSettings } from '../../lib.js'

export const KEY = 'correo.settings'
export const DEFAULTS = {
	enabled: true,
	interval: 1, // minutos entre comprobaciones
	order: 'Koba, Victor, Outlook, Hotmail, Gmail', // orden de las carpetas propias; las demás van detrás
	badgeFolders: null, // carpetas que cuentan en el número del icono; null = todas menos Spam
	startView: 'unread', // al entrar: 'unread', 'all', 'last' o una carpeta
	notify: true, // notificación de Chrome al llegar un correo
	markRead: true, // abrir un correo lo marca como leído (también en SnappyMail)
	showCode: true, // destacar el código y el enlace importante
	showWebmail: true, // botón «Abrir en SnappyMail»
	remoteImages: true, // cargar las imágenes de internet de los correos HTML
}

// -- Con el servidor y el token de la conexión con el VPS (apartado propio en las opciones)
export async function getSettings() {
	const [s, vps] = await Promise.all([loadSettings(KEY, DEFAULTS), loadVps()])
	return { ...s, server: vps.server, token: vps.token }
}
export const setSettings = (changes) => saveSettings(KEY, DEFAULTS, changes)

// -- Una llamada a la API. Los errores llegan con el texto del servidor («Token incorrecto.»…)
export async function api(path, settings, method = 'GET') {
	const s = settings || (await getSettings())
	if (!s.token) throw new Error('Falta el token del VPS: ponlo en las opciones (en el VPS: kobanet-token).')
	let response
	try {
		response = await fetch(s.server.replace(/\/+$/, '') + path, {
			method,
			headers: { Authorization: 'Bearer ' + s.token },
			cache: 'no-store',
		})
	} catch {
		throw new Error('No se puede conectar con ' + s.server)
	}
	const body = await response.json().catch(() => ({}))
	if (!response.ok) throw new Error(body.error || 'Error ' + response.status)
	return body
}

const NAMES = { INBOX: 'Bandeja', Junk: 'Spam', Sent: 'Enviados', Drafts: 'Borradores', Trash: 'Papelera', Archive: 'Archivo' }
export const folderLabel = (name) => NAMES[name] || name

// -- Las carpetas donde llega correo (no Enviados, Papelera…), en el orden de los ajustes, luego Bandeja y Spam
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
