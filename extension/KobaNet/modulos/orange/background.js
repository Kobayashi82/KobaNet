// KobaNet · Orange, en segundo plano: consulta los datos cada pocos minutos, los guarda para la ventana y avisa al
// pasar los umbrales del mes o si hoy se gasta más de lo que toca. Lo arranca background.js. También apunta lo gastado
// cada día (para el gráfico de la vista): el router solo da el total del mes y el de hoy, no los días anteriores.
import { HISTORY_DAYS, dayKey as isoDay, fmtDate, fmtGB, getReading, getSettings } from './core.js'

export const ALARM = 'orange'

export async function schedule() {
	const s = await getSettings()
	if (!s.enabled) return chrome.alarms.clear(ALARM)
	await chrome.alarms.create(ALARM, { periodInMinutes: Math.max(1, Number(s.interval) || 1), delayInMinutes: 0.1 })
}

let running = null
export function refresh() {
	if (!running) running = doRefresh().finally(() => { running = null })
	return running
}

async function doRefresh() {
	const s = await getSettings()
	if (!s.enabled) return
	try {
		const data = await getReading(s)
		await chrome.storage.local.set({ 'orange.data': data, 'orange.error': null, 'orange.checkedAt': Date.now() })
		await remember(data)
		await checkAlerts(data, s)
	} catch (e) {
		const error = e?.name === 'TimeoutError' ? 'El router no responde' : (e?.message || String(e))
		await chrome.storage.local.set({ 'orange.error': error, 'orange.checkedAt': Date.now() })
	}
}

// -- Lo de hoy, con lo que tocaba: la última lectura del día manda (si el router aún no ha puesto el día a cero justo
// después de medianoche, la siguiente lectura lo corrige). Un dato antiguo del VPS no cuenta.
async function remember(data) {
	if (data.stale) return
	const { 'orange.history': history = {} } = await chrome.storage.local.get('orange.history')
	history[isoDay(new Date(data.fetchedAt))] = { used: data.today, budget: data.dayBudget }
	for (const old of Object.keys(history).sort().slice(0, -HISTORY_DAYS)) delete history[old]
	await chrome.storage.local.set({ 'orange.history': history })
}

// ---- Avisos -------------------------------------------------------------

function notify(id, title, message) {
	chrome.notifications.create(`orange:${id}-${Date.now()}`, { type: 'basic', iconUrl: 'icons/icon128.png', title, message, priority: 2 })
}

function dayKey(d = new Date()) {
	return `${d.getFullYear()}-${d.getMonth() + 1}-${d.getDate()}`
}

async function checkAlerts(data, s) {
	let alerts = (await chrome.storage.local.get('orange.alerts'))['orange.alerts']
	if (!alerts || alerts.cycle !== data.reset) alerts = { cycle: data.reset, levels: [], day: null }

	// Umbrales del mes: se avisa una vez por ciclo y solo del más alto alcanzado.
	const crossed = [s.warn, s.crit, 100].filter((t) => data.pct >= t && !alerts.levels.includes(t))
	if (crossed.length) {
		const top = Math.max(...crossed)
		if (top >= 100) {
			notify('limit', 'Orange: límite alcanzado',
				`Has gastado los ${fmtGB(data.limit, 0)} del mes. El ciclo se reinicia el ${fmtDate(data.reset)}.`)
		} else {
			notify('level', `Orange: llevas el ${Math.floor(data.pct)} % gastado`,
				`Quedan ${fmtGB(data.left)} hasta el ${fmtDate(data.reset)} (${data.daysLeft} días), unos ${fmtGB(data.perDay)} al día.`)
		}
		alerts.levels.push(...crossed)
	}

	// Ritmo diario: una vez al día si hoy se supera lo que toca.
	const key = dayKey()
	if (s.dailyAlert && data.today > data.dayBudget && alerts.day !== key) {
		notify('day', 'Orange: hoy vas por encima del ritmo',
			`Llevas ${fmtGB(data.today)} hoy y te tocan ${fmtGB(data.dayBudget)} al día para llegar al ${fmtDate(data.reset)}.`)
		alerts.day = key
	}
	await chrome.storage.local.set({ 'orange.alerts': alerts })
}

// -- Clic en un aviso de Orange: abre la ventana en Orange
export async function onNotificationClicked() {
	await chrome.storage.session.set({ open: { module: 'orange' } })
	try { await chrome.action.openPopup() } catch { /* Chrome no deja: no pasa nada */ }
}
