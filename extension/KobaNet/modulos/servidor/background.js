// KobaNet · VPS, en segundo plano: pregunta al VPS cada pocos minutos cómo está y lo guarda para la ventana. No avisa
// de nada: de los problemas del VPS ya avisa el propio VPS (correo y Telegram, docs/AVISOS.md). Lo arranca background.js.
import { getSettings, getStatus } from './core.js'

export const ALARM = 'servidor'

export async function schedule() {
	const s = await getSettings()
	if (!s.enabled) return chrome.alarms.clear(ALARM)
	await chrome.alarms.create(ALARM, { periodInMinutes: Math.max(1, Number(s.interval) || 5), delayInMinutes: 0.1 })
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
		const data = await getStatus()
		await chrome.storage.local.set({ 'servidor.data': data, 'servidor.error': null })
	} catch (e) {
		await chrome.storage.local.set({ 'servidor.error': e?.message || String(e) })
	}
}
