// KobaNet: SnappyMail recuerda si dejaste el panel de carpetas plegado (él siempre arranca abierto).
// Solo cuenta lo que haces con su botón (el de abajo a la izquierda): el plegado automático de las pantallas
// pequeñas no cambia lo que elegiste. Se guarda en este navegador.
(() => {
	const KEY = 'kobanet-left-panel-collapsed'
	const collapsed = () => document.documentElement.classList.contains('rl-left-panel-disabled')
	const read = () => { try { return localStorage.getItem(KEY) === '1' } catch { return false } }
	const save = (on) => { try { localStorage.setItem(KEY, on ? '1' : '0') } catch { /* sin almacenamiento: no se recuerda */ } }

	// Guardar: después del clic en su botón, cuando SnappyMail ya ha cambiado el panel
	document.addEventListener('click', (e) => {
		if (e.target.closest?.('.toggleLeft')) setTimeout(() => save(collapsed()), 0)
	}, true)

	// Al cargar: si lo dejaste plegado, se pliega en cuanto aparece el botón (la app tarda un poco en dibujarse)
	if (!read()) return
	const started = Date.now()
	const timer = setInterval(() => {
		const button = document.querySelector('#rl-left .toggleLeft')
		if (button && button.offsetParent !== null) {
			clearInterval(timer)
			if (!collapsed()) button.click()
		} else if (Date.now() - started > 15000) {
			clearInterval(timer)
		}
	}, 200)
})()
