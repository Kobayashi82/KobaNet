// KobaNet, la ventana: el Inicio (accesos y una tarjeta por módulo) y la vista de cada módulo. Un módulo nuevo:
// importar su view.js y añadirlo a MODULES (con su <section> en popup.html).
import { ICONS, el, icon, linkIcon, loadLinks } from './lib.js'
import * as correo from './modulos/correo/view.js'
import * as orange from './modulos/orange/view.js'
import * as servidor from './modulos/servidor/view.js'

const $ = (id) => document.getElementById(id)
const MODULES = { correo, orange, servidor }

// -- Los iconos de los botones (data-icon="trash"…)
for (const b of document.querySelectorAll('[data-icon]')) b.append(icon(ICONS[b.dataset.icon]))

function showView(id) {
	for (const v of document.querySelectorAll('.view')) v.hidden = v.id !== id
}

async function home() {
	showView('home')
	chrome.storage.local.set({ 'popup.view': 'home' })
	await renderHome()
}

async function openModule(name, open) {
	showView(name)
	chrome.storage.local.set({ 'popup.view': name })
	await MODULES[name].show(home, open)
}

// -- Accesos: abren su web en una pestaña nueva (icono propio, o el favicon que Chrome tenga guardado)
async function renderLinks() {
	const links = await loadLinks()
	$('links').replaceChildren(...links.map((link) => {
		const img = el('img', { alt: '', src: linkIcon(link.url) })
		img.addEventListener('error', () => img.replaceWith(el('span', { class: 'initial' }, (link.name || '?')[0].toUpperCase())), { once: true })
		return el('a', { class: 'link-tile', href: link.url, target: '_blank', title: link.url }, img, el('span', {}, link.name))
	}))
}

async function renderHome() {
	await renderLinks()
	const cards = []
	for (const [name, m] of Object.entries(MODULES)) {
		const box = await m.card((open) => openModule(name, open))
		if (box) cards.push(box)
	}
	$('cards').replaceChildren(...(cards.length ? cards : [el('p', { class: 'muted' }, 'No hay módulos activos (opciones).')]))
}

$('home-options').onclick = () => chrome.runtime.openOptionsPage()
$('home-refresh').onclick = async () => {
	await Promise.all([
		chrome.runtime.sendMessage({ type: 'correo:check' }).catch(() => {}),
		chrome.runtime.sendMessage({ type: 'orange:refresh' }).catch(() => {}),
		chrome.runtime.sendMessage({ type: 'servidor:refresh' }).catch(() => {}),
	])
	renderHome()
}
correo.wire()

// -- Arranque: desde una notificación, directo a lo suyo; si no, el Inicio
const { open } = await chrome.storage.session.get('open')
if (open?.module && MODULES[open.module]) {
	await chrome.storage.session.remove('open')
	openModule(open.module, open)
} else {
	home()
}
