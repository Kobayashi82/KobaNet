// K-Mail: los avisos de correo nuevo, por Firebase (FCM). El VPS (projectai-mailwatch) manda un mensaje
// «notification» de prioridad alta con {folder, uid}: con la app cerrada o quitada de recientes lo pinta Android solo,
// en el canal «correo»; al tocarlo se abre la app y aquí llega pushNotificationActionPerformed → ese correo.
// Con la app delante no se pinta nada: se avisa dentro y se actualiza la lista.
import { PushNotifications } from '@capacitor/push-notifications'

let ready = false

export async function setupPush(settings, api, openMessage) {
	if (ready) return
	ready = true

	await PushNotifications.addListener('registration', async ({ value }) => {
		try {
			await api('/api/push', 'POST', { token: value })
		} catch (err) {
			console.warn('No se pudo registrar el aviso en el VPS', err)
		}
	})
	await PushNotifications.addListener('registrationError', (err) => console.warn('FCM', err))
	await PushNotifications.addListener('pushNotificationActionPerformed', ({ notification }) => {
		openMessage(notification.data || {})
	})
	await PushNotifications.addListener('pushNotificationReceived', (notification) => {
		document.dispatchEvent(new CustomEvent('kmail:new', { detail: notification }))
	})

	// -- Android 13 o más pide permiso; en el Poco F2 Pro (Android 12) ya viene concedido
	let perm = await PushNotifications.checkPermissions()
	if (perm.receive === 'prompt' || perm.receive === 'prompt-with-rationale') perm = await PushNotifications.requestPermissions()
	if (perm.receive !== 'granted') return

	await PushNotifications.createChannel({
		id: 'correo', name: 'Correo nuevo', description: 'Un aviso por cada correo que llega',
		importance: 5, visibility: 0, vibration: true, lights: true, lightColor: '#3d9bff',
	})
	await PushNotifications.register()
}
