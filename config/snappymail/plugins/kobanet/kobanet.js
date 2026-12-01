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

// KobaNet: con el panel plegado, las carpetas propias (Koba, Gmail…) se ven por su inicial (style.css la dibuja).
// Aquí se apunta en data-initial, y el nombre entero en el tooltip. También su orden (ORDER; las que no estén ahí van
// detrás, por orden alfabético) y si «solo no leídos» está activo (data-on, para la R del panel plegado).
// Se repasa cuando cambia la lista de carpetas.
;(() => {
	const ORDER = ['Koba', 'Victor', 'Outlook', 'Hotmail', 'Gmail']
	const mark = () => {
		document.querySelectorAll('#rl-left .b-folders-user a').forEach(a => {
			const name = a.textContent.trim()
			const initial = [...name][0]?.toUpperCase() || ''
			if (a.dataset.initial !== initial) a.dataset.initial = initial
			if (name && a.title !== name) a.title = name
			const li = a.parentElement
			const at = ORDER.indexOf(name)
			const order = String(at < 0 ? 100 : at + 1)
			if (li?.parentElement?.classList.contains('b-folders-user') && li.style.order !== order) li.style.order = order
		})
		const unseen = document.querySelector('#rl-left .e-checkbox')
		if (unseen) {
			const on = unseen.querySelector('i')?.textContent === '☑' ? '1' : '0'
			if (unseen.dataset.on !== on) unseen.dataset.on = on
			if (!unseen.title) unseen.title = unseen.querySelector('span')?.textContent.trim() || 'Solo no leídos'
		}
	}
	let queued = false
	new MutationObserver(() => {
		if (!queued) { queued = true; setTimeout(() => { queued = false; mark() }, 100) }
	}).observe(document.documentElement, { childList: true, characterData: true, subtree: true })
})()

// KobaNet: arriba a la derecha, la cuenta principal sale con el nombre de su identidad («Koba») y no con el email.
// SnappyMail solo deja poner nombre a las cuentas adicionales; la principal siempre muestra su dirección.
// Si la identidad no tiene nombre, se queda el email. Al cambiar de cuenta o editar la identidad, se vuelve a mirar.
// Cada pantalla (correo, ajustes) tiene su propio menú de cuenta: se arreglan todos, también los que aparecen después.
// El «;» del principio hace falta: sin él, este bloque se pegaría al anterior como si fuera una llamada.
;(() => {
	let busy = false, asked = 0
	const fix = () => {
		const main = window.rl?.app?.Remote && rl.settings.get('mainEmail')
		if (!main) return
		// Solo los que muestran el email de la principal (una adicional ya trae su nombre)
		// (el botón de arriba y, en su desplegable, la lista de cuentas)
		const places = [...document.querySelectorAll('.accountPlace, a.email-title')]
			.filter(p => p.title === main && p.textContent.trim() === main)
		// Sin nombre en la identidad, como mucho una consulta cada 10 s (no una por cada cambio de la página)
		if (!places.length || busy || Date.now() - asked < 10000) return
		busy = true
		asked = Date.now()
		rl.app.Remote.request('AccountsAndIdentities', (error, data) => {
			busy = false
			const own = !error && (data?.Result?.Identities || []).find(i => i.email === main && i.name?.trim())
			if (!own) return
			asked = 0
			places.filter(p => p.title === main).forEach(p => { p.textContent = own.name.trim() })
		})
	}

	let queued = false
	new MutationObserver(() => {
		if (!queued) { queued = true; setTimeout(() => { queued = false; fix() }, 100) }
	}).observe(document.documentElement, { childList: true, characterData: true, subtree: true, attributes: true, attributeFilter: ['title'] })
})()
