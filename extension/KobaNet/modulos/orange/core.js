// KobaNet · Orange: datos móviles restantes del mes según el router Flybox (antes, la extensión «Orange»).
// getReading() es el único sitio que sabe de dónde salen los datos: hoy, el router de casa; más adelante, también el
// VPS (que los recibirá de la Raspberry o del PC) para verlos desde fuera.
import { loadSettings, saveSettings } from '../../lib.js'

export const KEY = 'orange.settings'
export const DEFAULTS = {
	enabled: true,
	router: '192.168.1.1',
	warn: 70, // % gastado -> amarillo + aviso
	crit: 90, // % gastado -> rojo + aviso
	dailyAlert: true, // avisar si hoy se gasta más de lo que toca al día
	interval: 1, // minutos entre consultas
}

export const COLORS = { ok: '#22c55e', warn: '#eab308', crit: '#ef4444', off: '#9ca3af' }
export const GiB = 1024 ** 3

export const getSettings = () => loadSettings(KEY, DEFAULTS)
export const setSettings = (changes) => saveSettings(KEY, DEFAULTS, changes)

export function fmtGB(bytes, decimals = 2) {
	return (bytes / GiB).toLocaleString('es-ES', { minimumFractionDigits: decimals, maximumFractionDigits: decimals }) + ' GB'
}

export function fmtDate(ts) {
	return new Date(ts).toLocaleDateString('es-ES', { day: '2-digit', month: '2-digit', year: 'numeric' })
}

export function levelOf(pct, s) {
	if (pct >= s.crit) return 'crit'
	if (pct >= s.warn) return 'warn'
	return 'ok'
}

// ---- Lectura del router -------------------------------------------------

function tag(xml, name) {
	const m = xml.match(new RegExp(`<${name}>([^<]*)</${name}>`))
	if (!m) throw new Error(`Respuesta del router sin <${name}>`)
	return m[1]
}

async function getXml(router, path) {
	const r = await fetch(`http://${router}${path}`, { signal: AbortSignal.timeout(5000), cache: 'no-store' })
	if (!r.ok) throw new Error(`El router respondió HTTP ${r.status}`)
	const text = await r.text()
	const err = text.match(/<error>\s*<code>(\d+)<\/code>/)
	if (err) throw new Error(`El router devolvió el error ${err[1]}`)
	return text
}

// Fecha del próximo reinicio del ciclo (día StartDay a las 00:00).
function nextReset(now, startDay) {
	let month = now.getMonth()
	if (now.getDate() >= startDay) month++
	const first = new Date(now.getFullYear(), month, 1)
	const dim = new Date(first.getFullYear(), first.getMonth() + 1, 0).getDate()
	return new Date(first.getFullYear(), first.getMonth(), Math.min(startDay, dim))
}

export async function fetchStats(router) {
	const [month, start] = await Promise.all([
		getXml(router, '/api/monitoring/month_statistics'),
		getXml(router, '/api/monitoring/start_date'),
	])
	const now = new Date()
	const limit = Number(tag(start, 'trafficmaxlimit'))
	const used = Number(tag(month, 'CurrentMonthDownload')) + Number(tag(month, 'CurrentMonthUpload'))
	const today = Number(tag(month, 'CurrentDayUsed'))
	const left = Math.max(0, limit - used)
	const pct = limit > 0 ? (used / limit) * 100 : 0
	const reset = nextReset(now, Number(tag(start, 'StartDay')))
	const daysLeft = Math.max(1, Math.ceil((reset - now) / 86400000))
	return {
		limit, used, left, today, pct,
		reset: reset.getTime(),
		daysLeft,
		perDay: left / daysLeft, // lo que queda repartido entre los días restantes
		dayBudget: (left + today) / daysLeft, // lo que tocaba gastar hoy al empezar el día
		fetchedAt: now.getTime(),
	}
}

// -- De dónde salen los datos (de momento, solo el router de casa)
export async function getReading(s) {
	return { ...(await fetchStats(s.router)), source: 'router' }
}
