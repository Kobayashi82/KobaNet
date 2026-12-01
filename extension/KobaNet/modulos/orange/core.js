// KobaNet · Orange: datos móviles restantes del mes según el router Flybox (antes, la extensión «Orange»).
// getReading() es el único sitio que sabe de dónde salen los datos: el router de casa o, desde fuera, el VPS (que
// llega al router por el túnel, a través de la Raspberry o del PC), con la conexión con el VPS de las opciones.
import { loadSettings, loadVps, saveSettings } from '../../lib.js'
import { api } from '../correo/core.js'

export const KEY = 'orange.settings'
export const DEFAULTS = {
	enabled: true,
	source: 'auto', // 'auto' (el router si responde; si no, el VPS), 'router' o 'vps'
	router: '192.168.1.1',
	warn: 70, // % gastado -> amarillo + aviso
	crit: 90, // % gastado -> rojo + aviso
	dailyAlert: true, // avisar si hoy se gasta más de lo que toca al día
	interval: 1, // minutos entre consultas
}

export const COLORS = { ok: '#22c55e', warn: '#eab308', crit: '#ef4444', off: '#9ca3af' }
export const HISTORY_DAYS = 70 // días que se guardan de lo gastado cada día (algo más de dos ciclos)

// -- «2026-12-01», en hora local
export function dayKey(d) {
	return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}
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

async function getXml(router, path, wait) {
	const r = await fetch(`http://${router}${path}`, { signal: AbortSignal.timeout(wait), cache: 'no-store' })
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

// -- Las cifras del router, en bruto (lo mismo que da el VPS en /api/orange)
async function fromRouter(router, wait) {
	const [month, start] = await Promise.all([
		getXml(router, '/api/monitoring/month_statistics', wait),
		getXml(router, '/api/monitoring/start_date', wait),
	])
	return {
		download: Number(tag(month, 'CurrentMonthDownload')), upload: Number(tag(month, 'CurrentMonthUpload')),
		today: Number(tag(month, 'CurrentDayUsed')), limit: Number(tag(start, 'trafficmaxlimit')),
		startDay: Number(tag(start, 'StartDay')), fetchedAt: Date.now(),
	}
}

// -- Lo que se enseña, a partir de las cifras en bruto
export function statsFrom(raw) {
	const now = new Date(raw.fetchedAt)
	const limit = raw.limit
	const used = raw.download + raw.upload
	const today = raw.today
	const left = Math.max(0, limit - used)
	const pct = limit > 0 ? (used / limit) * 100 : 0
	const reset = nextReset(now, raw.startDay)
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

// -- De dónde salen los datos. En automático, el router (en casa responde al momento) y, si no, el VPS.
export async function getReading(s) {
	if (s.source !== 'vps') {
		try {
			return { ...statsFrom(await fromRouter(s.router, s.source === 'router' ? 5000 : 3000)), source: 'router', via: 'Router', stale: false }
		} catch (err) {
			if (s.source === 'router') throw err
		}
	}
	const raw = await api('/api/orange', await loadVps())
	return { ...statsFrom(raw), source: 'vps', via: raw.via, stale: !!raw.stale }
}

export function sourceText(data) {
	if (!data?.source) return ''
	return data.source === 'router' ? 'router' : `VPS, vía ${data.via}`
}
