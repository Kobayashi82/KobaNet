// KobaNet · VPS: cómo está el VPS, desde su API (/api/vps, con la conexión con el VPS de las opciones). Los servicios,
// los problemas y la copia los da el chequeo del VPS (cada 15 minutos); el disco y la memoria se leen al momento. Y la
// copia del PC: la tarea «Copia del VPS» deja su resultado en el VPS cada vez que se ejecuta (docs/COPIAS.md).
// (El módulo se llama «servidor» por dentro: «vps.settings» ya es la conexión con el VPS.)
import { loadSettings, loadVps, saveSettings } from '../../lib.js'
import { api } from '../correo/core.js'
import { COLORS } from '../orange/core.js'

export { COLORS }
export const KEY = 'servidor.settings'
export const DEFAULTS = {
	enabled: true,
	interval: 5, // minutos entre consultas
	iconAlert: true, // punto en el icono: rojo con problemas, amarillo con avisos
}

export const getSettings = () => loadSettings(KEY, DEFAULTS)
export const setSettings = (changes) => saveSettings(KEY, DEFAULTS, changes)
export const getStatus = async () => api('/api/vps', await loadVps())

const MIN = 60000
const HOUR = 60 * MIN
const CHECK_MAX_AGE = 40 * MIN // el chequeo va cada 15 minutos
const PC_MAX_AGE = 48 * HOUR // como -MaxAgeDays de vps-backup-pull.ps1

// -- Los servicios con un nombre que se entienda (el de verdad va en el título)
const NAMES = {
	'projectai-wg': 'Túnel', 'projectai-authelia': 'Authelia', 'projectai-caddy': 'Caddy', 'projectai-hub': 'Página',
	sshd: 'SSH', fail2ban: 'fail2ban', crond: 'cron', earlyoom: 'earlyoom', maddy: 'Correo',
	'projectai-mailapi': 'API extensión', 'projectai-mailwatch': 'Avisos Telegram', 'php-fpm84': 'Webmail',
	gitea: 'Gitea', vaultwarden: 'Vaultwarden', filebrowser: 'FileBrowser',
}
export const serviceName = (name) => NAMES[name] || name

export function fmtBytes(bytes, decimals = 1) {
	const gb = bytes >= 1024 ** 3
	const n = bytes / 1024 ** (gb ? 3 : 2)
	return n.toLocaleString('es-ES', { minimumFractionDigits: gb ? decimals : 0, maximumFractionDigits: gb ? decimals : 0 }) + (gb ? ' GB' : ' MB')
}

export const pctOf = (part, total) => (total > 0 ? Math.round((part / total) * 100) : 0)

// -- «hace 5 min», «hace 3 h», «hace 2 días»
export function ago(ts) {
	const m = Math.max(0, Math.round((Date.now() - ts) / MIN))
	if (m < 1) return 'ahora'
	if (m < 60) return `hace ${m} min`
	const h = Math.round(m / 60)
	if (h < 48) return `hace ${h} h`
	return `hace ${Math.round(h / 24)} días`
}

export function uptimeText(seconds) {
	const d = Math.floor(seconds / 86400)
	const h = Math.floor((seconds % 86400) / 3600)
	if (d) return `${d} ${d === 1 ? 'día' : 'días'}${h ? ` y ${h} h` : ''}`
	return `${h} h ${Math.floor((seconds % 3600) / 60)} min`
}

// -- Lo que está mal: lo que vio el chequeo (rojo) y lo que se ve desde aquí (amarillo, salvo un servicio parado)
export function issues(d) {
	const out = d.problems.map((text) => ({ level: 'crit', text }))
	for (const s of d.services) {
		if (!s.running && !d.problems.some((p) => p.includes(s.name))) out.push({ level: 'crit', text: `${serviceName(s.name)} (${s.name}) está parado` })
	}
	if (!d.checkedAt) out.push({ level: 'warn', text: 'Aún no hay datos del chequeo del VPS (va cada 15 minutos).' })
	else if (Date.now() - d.checkedAt > CHECK_MAX_AGE) out.push({ level: 'warn', text: `El último chequeo del VPS es de ${ago(d.checkedAt)} (va cada 15 minutos).` })
	const pc = d.pcCopy
	if (!pc) out.push({ level: 'warn', text: 'El PC aún no ha dejado el resultado de su copia (tarea «Copia del VPS»).' })
	else if (!pc.ok) out.push({ level: 'warn', text: `La copia del PC falló ${ago(pc.at)}: ${pc.error || 'sin detalle'}` })
	else if (pc.newestAt && Date.now() - pc.newestAt > PC_MAX_AGE) out.push({ level: 'warn', text: `La copia más nueva que tiene el PC es de ${ago(pc.newestAt)}.` })
	return out
}

export function levelOf(list) {
	if (list.some((i) => i.level === 'crit')) return 'crit'
	return list.length ? 'warn' : 'ok'
}

// -- Color de una barra de disco o memoria: azul normal; amarillo y rojo al llenarse
export function fillColor(pct) {
	if (pct >= 90) return COLORS.crit
	if (pct >= 80) return COLORS.warn
	return 'var(--accent)'
}
