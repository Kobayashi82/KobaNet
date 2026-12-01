// KobaNet · Orange, en segundo plano: consulta los datos cada pocos minutos, los guarda para la ventana y avisa al
// pasar los umbrales del mes o si hoy se gasta más de lo que toca. Lo arranca background.js. Lo de cada día (el
// gráfico) no lo apunta la extensión: lo apunta el VPS (/api/orange/history), con el navegador abierto o no.
import { fmtDate, fmtGB, getReading, getSettings } from './core.js'

chrome.storage.local.remove('orange.history') // lo que apuntaba la 2.3.0, ya no se usa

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
		await checkAlerts(data, s)
	} catch (e) {
		const error = e?.name === 'TimeoutError' ? 'El router no responde' : (e?.message || String(e))
		await chrome.storage.local.set({ 'orange.error': error, 'orange.checkedAt': Date.now() })
	}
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
