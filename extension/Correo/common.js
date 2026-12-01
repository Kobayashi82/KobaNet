// KobaNet Correo: lo que comparten la ventana, las opciones y el servicio de fondo. Los ajustes se guardan en este
// navegador (chrome.storage.local); el token nunca sale de aquí salvo hacia tu servidor.
'use strict'

const DEFAULTS = {
	server: 'https://mail.kobayashi82.net', // donde está la API (https://mail.<dominio>/api/)
	token: '', // el de /etc/maddy/mailapi.conf
	interval: 1, // minutos entre comprobaciones
	order: 'Koba, Victor, Outlook, Hotmail, Gmail', // orden de las carpetas propias; las demás van detrás
	badgeFolders: null, // carpetas que cuentan en el número del icono; null = todas menos Spam
	startView: 'unread', // al abrir: 'unread' (sin leer de todas), 'all' (todo), 'last' (la última vista) o una carpeta
	notify: true, // notificación de Chrome al llegar un correo
	markRead: true, // abrir un correo aquí lo marca como leído (también en SnappyMail)
	showCode: true, // destacar el código y el enlace importante
	showWebmail: true, // botón «Abrir en SnappyMail»
	remoteImages: true, // cargar las imágenes de internet de los correos HTML
}

async function getSettings() {
	const { settings } = await chrome.storage.local.get('settings')
	return { ...DEFAULTS, ...(settings || {}) }
}

async function saveSettings(changes) {
	const current = await getSettings()
	await chrome.storage.local.set({ settings: { ...current, ...changes } })
}

// Una llamada a la API. Los errores llegan con el texto que da el servidor («Token incorrecto.»…)
async function api(path, settings, method = 'GET') {
	const s = settings || (await getSettings())
	if (!s.token) throw new Error('Falta el token: ponlo en las opciones.')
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
const folderLabel = (name) => NAMES[name] || name

// Las carpetas donde llega correo (no Enviados, Papelera…), en el orden de los ajustes, luego Bandeja y Spam
function sortFolders(folders, order) {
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

function countsInBadge(folder, settings) {
	return settings.badgeFolders ? settings.badgeFolders.includes(folder.name) : !folder.junk
}

function sender(person) {
	return (person && (person.name || person.address)) || '(sin remitente)'
}
