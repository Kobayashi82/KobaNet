// KobaNet Correo, opciones: se guardan en este navegador. Si cambias el servidor, Chrome pide permiso para él.
'use strict'

const $ = (id) => document.getElementById(id)
const CHECKS = ['notify', 'markRead', 'showCode', 'showWebmail', 'remoteImages']
let badgeFolders = null // null = todavía no se han cargado las carpetas: se respeta lo guardado

function form() {
	const out = {
		server: $('server').value.trim().replace(/\/+$/, ''),
		token: $('token').value.trim(),
		interval: Number($('interval').value),
		startView: $('startView').value,
		order: $('order').value,
	}
	for (const id of CHECKS) out[id] = $(id).checked
	if (badgeFolders) out.badgeFolders = [...document.querySelectorAll('#badge-folders input:checked')].map((i) => i.value)
	return out
}

// -- Permiso para el servidor (el de serie ya viene en la extensión; uno distinto se pide al guardar o probar)
async function allow(server) {
	try {
		return await chrome.permissions.request({ origins: [new URL(server).origin + '/*'] })
	} catch {
		return false
	}
}

function showFolders(list, chosen) {
	badgeFolders = true
	const box = $('badge-folders')
	box.replaceChildren(...list.map((f) => {
		const input = Object.assign(document.createElement('input'), { type: 'checkbox', value: f.name })
		input.checked = chosen ? chosen.includes(f.name) : !f.junk
		const label = document.createElement('label')
		label.className = 'check'
		label.append(input, ' ' + folderLabel(f.name))
		return label
	}))
}

async function test() {
	const s = { ...(await getSettings()), ...form() }
	const result = $('test-result')
	result.className = ''
	result.textContent = 'Probando…'
	if (!(await allow(s.server))) {
		result.className = 'bad'
		result.textContent = 'Chrome no tiene permiso para ' + s.server
		return
	}
	try {
		const data = await api('/api/folders', s)
		const shown = sortFolders(data.folders, s.order)
		const unread = shown.reduce((n, f) => n + f.unread, 0)
		result.className = 'good'
		result.textContent = `✓ ${data.account}: ${shown.length} carpetas, ${unread} sin leer`
		showFolders(shown, s.badgeFolders)
	} catch (err) {
		result.className = 'bad'
		result.textContent = err.message
	}
}

async function save() {
	const s = form()
	if (!(await allow(s.server))) {
		$('saved').textContent = 'Sin permiso para ese servidor: no se ha guardado.'
		return
	}
	await saveSettings(s)
	chrome.runtime.sendMessage({ type: 'check' }).catch(() => {})
	$('saved').textContent = 'Guardado ✓'
	setTimeout(() => { $('saved').textContent = '' }, 2000)
}

async function start() {
	const s = await getSettings()
	$('server').value = s.server
	$('token').value = s.token
	$('interval').value = String(s.interval)
	$('startView').value = s.startView === 'unread' || s.startView === 'all' || s.startView === 'last' ? s.startView : 'unread'
	$('order').value = s.order
	for (const id of CHECKS) $(id).checked = !!s[id]
	$('test').onclick = test
	$('save').onclick = save
	if (s.token) test()
}

start()
