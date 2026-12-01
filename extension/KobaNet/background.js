// KobaNet, servicio de fondo: arranca la parte de segundo plano de cada módulo (sus comprobaciones periódicas y sus
// notificaciones). El número del icono es solo el del correo. Un módulo nuevo: importarlo y añadirlo a MODULES.
import * as correo from './modulos/correo/background.js'
import * as orange from './modulos/orange/background.js'
import * as servidor from './modulos/servidor/background.js'

const MODULES = {
	correo: { schedule: correo.schedule, run: correo.check, alarm: correo.ALARM },
	orange: { schedule: orange.schedule, run: orange.refresh, alarm: orange.ALARM },
	servidor: { schedule: servidor.schedule, run: servidor.refresh, alarm: servidor.ALARM },
}

async function scheduleAll() {
	for (const m of Object.values(MODULES)) await m.schedule()
}

chrome.runtime.onInstalled.addListener(scheduleAll)
chrome.runtime.onStartup.addListener(scheduleAll)
chrome.alarms.onAlarm.addListener((alarm) => {
	for (const m of Object.values(MODULES)) if (alarm.name === m.alarm) m.run()
})

// -- Al cambiar ajustes en las opciones: volver a programar y comprobar ya
chrome.storage.onChanged.addListener((changes, area) => {
	if (area !== 'local') return
	if (changes['correo.settings'] || changes['vps.settings']) correo.schedule().then(correo.check)
	if (changes['orange.settings'] || changes['vps.settings']) orange.schedule().then(orange.refresh)
	if (changes['servidor.settings'] || changes['vps.settings']) servidor.schedule().then(servidor.refresh)
})

// -- La ventana pide comprobaciones: «correo:check», «orange:refresh», «servidor:refresh»
chrome.runtime.onMessage.addListener((msg, _from, reply) => {
	const job = { 'correo:check': correo.check, 'orange:refresh': orange.refresh, 'servidor:refresh': servidor.refresh }[msg?.type]
	if (!job) return
	job().then(() => reply(true))
	return true
})

// -- Notificaciones: cada una lleva el nombre de su módulo delante («correo:…», «orange:…»)
chrome.notifications.onClicked.addListener((id) => {
	chrome.notifications.clear(id)
	if (id.startsWith('correo:')) correo.onNotificationClicked(id)
	else if (id.startsWith('orange:')) orange.onNotificationClicked(id)
})
chrome.notifications.onButtonClicked.addListener(async (id) => {
	if (id.startsWith('correo:')) await correo.onNotificationButton(id)
	chrome.notifications.clear(id)
})
