// KobaNet · VPS, en segundo plano: pregunta al VPS cada pocos minutos cómo está y lo guarda para la ventana. Sin
// notificaciones (de eso ya avisa el propio VPS, por correo y Telegram: docs/AVISOS.md): solo un punto en el icono,
// rojo si hay problemas (o el VPS no responde desde hace 15 minutos) y amarillo si hay avisos. Lo arranca background.js.
import { COLORS, getSettings, getStatus, issues, levelOf } from './core.js'

const DOWN_AFTER = 15 * 60000 // sin respuesta del VPS durante esto: punto rojo (antes puede ser la red de aquí)

export const ALARM = 'servidor'

export async function schedule() {
	const s = await getSettings()
	if (!s.enabled) {
		await paintIcon(null)
		return chrome.alarms.clear(ALARM)
	}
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
		await chrome.storage.local.set({ 'servidor.data': data, 'servidor.error': null, 'servidor.errorSince': null })
		await paintIcon(s.iconAlert ? levelOf(issues(data)) : null)
	} catch (e) {
		const { 'servidor.errorSince': since } = await chrome.storage.local.get('servidor.errorSince')
		const now = Date.now()
		await chrome.storage.local.set({ 'servidor.error': e?.message || String(e), 'servidor.errorSince': since || now })
		if (s.iconAlert && since && now - since >= DOWN_AFTER) await paintIcon('crit')
	}
}

// -- El icono de siempre con un punto arriba a la derecha (abajo va el número del correo); null, el de siempre
let painted
async function paintIcon(level) {
	const color = level === 'crit' || level === 'warn' ? COLORS[level] : null
	if (color === painted) return
	painted = color
	if (!color) return chrome.action.setIcon({ path: { 16: 'icons/icon16.png', 32: 'icons/icon32.png' } })
	const imageData = {}
	for (const size of [16, 32]) {
		const bitmap = await createImageBitmap(await (await fetch(chrome.runtime.getURL(`icons/icon${size}.png`))).blob())
		const canvas = new OffscreenCanvas(size, size)
		const g = canvas.getContext('2d')
		g.drawImage(bitmap, 0, 0, size, size)
		const r = size * 0.22
		const x = size - r - size * 0.04, y = r + size * 0.04
		g.beginPath()
		g.arc(x, y, r + size * 0.07, 0, 2 * Math.PI)
		g.fillStyle = '#16181c'
		g.fill()
		g.beginPath()
		g.arc(x, y, r, 0, 2 * Math.PI)
		g.fillStyle = color
		g.fill()
		imageData[size] = g.getImageData(0, 0, size, size)
	}
	await chrome.action.setIcon({ imageData })
}
