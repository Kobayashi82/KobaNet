// KobaNet · Correo: ajustes y llamadas a la API del VPS (projectai-mailapi, https://mail.<dominio>/api/).
// El token nunca sale de este navegador salvo hacia tu servidor.
import { request } from '../../shared/correo.js'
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

// -- Una llamada a la API (shared/correo.js), con el aviso de las opciones si falta el token
export async function api(path, settings, method = 'GET') {
	const s = settings || (await getSettings())
	if (!s.token) throw new Error('Falta el token del VPS: ponlo en las opciones (se crea en la página de KobaNet → Accesos).')
	return request(s, path, method)
}

export { countsInBadge, folderLabel, sender, sortFolders, when } from '../../shared/correo.js'
