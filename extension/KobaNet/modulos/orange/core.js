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

// ---- Lo gastado cada día del ciclo (el gráfico) -------------------------

// -- La última lectura del router de cada día, que apunta el VPS cada 15 minutos (con la Raspberry o el PC encendidos).
// Se guarda la última que llegó, por si un día el VPS no responde.
export async function loadDays() {
	try {
		const { days } = await api('/api/orange/history', await loadVps())
		await chrome.storage.local.set({ 'orange.days': days })
		return { days, error: null }
	} catch (err) {
		const { 'orange.days': days = {} } = await chrome.storage.local.get('orange.days')
		return { days, error: err.message }
	}
}

// -- Cada día del ciclo: { date, key, used, budget, approx, future }. El router solo da el total del mes y lo de hoy,
// así que de cada lectura sale cuánto llevaba el mes al empezar ese día (total − hoy). Entre dos días con lectura, la
// diferencia es lo gastado en medio: exacto si son seguidos; si faltan días (Raspberry y PC apagados), lo del primero
// es lo que marcaba su última lectura y el resto se reparte a partes iguales entre los que faltan («aproximado»). Hoy
// sale de la lectura de ahora. Lo que tocaba cada día: lo que quedaba al empezarlo entre los días que faltaban.
export function cycleDays(days, data) {
	const end = new Date(data.reset)
	const start = cycleStart(data)
	const today = dayKey(new Date(data.fetchedAt))
	const out = []
	for (const d = new Date(start); d < end; d.setDate(d.getDate() + 1)) {
		const key = dayKey(d)
		out.push({ date: new Date(d), key, used: null, budget: null, approx: false, future: key > today })
	}
	const index = new Map(out.map((d, i) => [d.key, i]))
	const iToday = index.get(today) ?? out.length - 1

	// -- Los puntos fijos: el comienzo del ciclo (0), cada día con lectura y hoy (la lectura de ahora)
	const at = new Map([[0, { i: 0, start: 0, today: null }]])
	for (const [key, e] of Object.entries(days || {})) {
		const i = index.get(key)
		if (i === undefined || i >= iToday || e.at < start.getTime()) continue
		at.set(i, { i, start: Math.max(0, e.month - e.today), today: e.today })
	}
	at.set(iToday, { i: iToday, start: Math.max(0, data.used - data.today), today: data.today })
	const fixed = [...at.values()].sort((a, b) => a.i - b.i)

	for (let n = 0; n < fixed.length - 1; n++) {
		const a = fixed[n], b = fixed[n + 1]
		let total = Math.max(0, b.start - a.start)
		let from = a.i
		if (a.today !== null) {
			out[a.i].used = b.i === a.i + 1 ? total : Math.min(a.today, total)
			total -= out[a.i].used
			from = a.i + 1
		}
		const gap = b.i - from
		for (let i = from; i < b.i; i++) Object.assign(out[i], { used: total / gap, approx: true })
	}
	out[iToday].used = data.today

	let spent = 0
	out.forEach((d, i) => {
		if (d.future || d.used === null) return
		d.budget = Math.max(0, data.limit - spent) / (out.length - i)
		spent += d.used
	})
	return out
}

// -- El primer día del ciclo (un mes antes del reinicio)
export function cycleStart(data) {
	const end = new Date(data.reset)
	return new Date(end.getFullYear(), end.getMonth() - 1, end.getDate())
}

const DAY = 86400000

// -- A este ritmo (lo gastado entre lo que va de ciclo): el día que se acaban los datos, si es antes del reinicio, o
// lo que sobrará. Los dos primeros días no dice nada (un día suelto no es un ritmo).
export function forecast(data) {
	const elapsed = (data.fetchedAt - cycleStart(data).getTime()) / DAY
	if (elapsed < 2 || data.used <= 0) return null
	const rate = data.used / elapsed
	const runOut = data.fetchedAt + (data.left / rate) * DAY
	return { rate, runOut: runOut < data.reset ? runOut : null, endLeft: Math.max(0, data.left - rate * ((data.reset - data.fetchedAt) / DAY)) }
}

// -- El ciclo anterior, con lo que apunta el VPS: cuánto llevaba al empezar el mismo día del ciclo y cuánto gastó en
// total. Sin lecturas de entonces, nada.
export function previousCycle(days, data) {
	const start = cycleStart(data)
	const prevStart = new Date(start.getFullYear(), start.getMonth() - 1, start.getDate())
	const today = new Date(data.fetchedAt)
	today.setHours(0, 0, 0, 0)
	const same = new Date(prevStart)
	same.setDate(same.getDate() + Math.round((today - start) / DAY))
	const lastDay = new Date(start)
	lastDay.setDate(lastDay.getDate() - 1)
	const e = same < start ? days?.[dayKey(same)] : null
	const last = days?.[dayKey(lastDay)]
	const out = {
		atThisPoint: e ? Math.max(0, e.month - e.today) : null,
		total: last ? last.month : null,
		now: Math.max(0, data.used - data.today),
	}
	return out.atThisPoint === null && out.total === null ? null : out
}

export function sourceText(data) {
	if (!data?.source) return ''
	return data.source === 'router' ? 'router' : `VPS, vía ${data.via}`
}
