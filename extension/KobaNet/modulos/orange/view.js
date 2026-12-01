// KobaNet · Orange, en la ventana: la tarjeta del Inicio (GB que quedan y la barra) y la vista con el detalle.
import { ICONS, el, icon } from '../../lib.js'
import { COLORS, fmtGB, getSettings, levelOf, sourceText } from './core.js'

const $ = (id) => document.getElementById(id)
const read = () => chrome.storage.local.get(['orange.data', 'orange.error', 'orange.checkedAt'])
const refreshNow = () => chrome.runtime.sendMessage({ type: 'orange:refresh' }).catch(() => {})
const pct = (p) => `${p.toLocaleString('es-ES', { minimumFractionDigits: 1, maximumFractionDigits: 1 })} %`
const days = (n) => `${n} ${n === 1 ? 'día' : 'días'}`
// -- De dónde viene y, si es antiguo (la Raspberry y el PC apagados), de cuándo
function age(data) {
	const ago = Math.round((Date.now() - data.fetchedAt) / 60000)
	return data.stale && ago >= 1 ? `dato de hace ${ago < 60 ? ago + ' min' : Math.round(ago / 60) + ' h'}` : ''
}
const origin = (data) => [sourceText(data), age(data)].filter(Boolean).join(' · ')

function colorOf(data, error, s) {
	return error || !data ? COLORS.off : COLORS[levelOf(data.pct, s)]
}

// -- La tarjeta del Inicio
export async function card(open) {
	const s = await getSettings()
	if (!s.enabled) return null
	const body = el('div', { class: 'card-body' })
	const box = el('section', { class: 'card', onclick: () => open() },
		el('header', {}, icon(ICONS.signal), el('h2', {}, 'Orange')), body)
	const paint = async () => {
		const { 'orange.data': data, 'orange.error': error } = await read()
		if (!data) {
			body.replaceChildren(el('p', { class: error ? 'error-text' : 'muted' }, error || 'Consultando el router…'))
			return
		}
		const color = colorOf(data, error, s)
		body.replaceChildren(...[
			el('div', { class: 'gb' }, el('b', { style: `color:${color}` }, fmtGB(data.left)), el('span', { class: 'muted' }, ' ')),
			el('div', { class: 'meter' }, el('div', { style: `width:${Math.min(100, data.pct)}%;background:${color}` })),
			el('p', { class: 'muted split' },
				el('span', {}, `${fmtGB(data.used)} de ${fmtGB(data.limit, 0)}`),
				el('span', {}, `hoy ${fmtGB(data.today)} · ${days(data.daysLeft)}`)),
			age(data) ? el('p', { class: 'muted small' }, age(data)) : null, // en el Inicio, de dónde viene no: solo si es antiguo
			error ? el('p', { class: 'error-text small' }, `${error} (último dato)`) : null,
		].filter(Boolean))
	}
	await paint()
	refreshNow().then(paint)
	return box
}

// -- La vista con el detalle (como la antigua ventana de Orange)
export async function show(home) {
	$('orange-home').onclick = () => home()
	$('orange-refresh').onclick = async () => {
		$('orange-refresh').classList.add('spin')
		await refreshNow()
		$('orange-refresh').classList.remove('spin')
		render()
	}
	await render()
	refreshNow().then(render)
}

async function render() {
	const [{ 'orange.data': data, 'orange.error': error, 'orange.checkedAt': checkedAt }, s] = await Promise.all([read(), getSettings()])
	$('o-error').hidden = !error
	if (error) {
		$('o-error').textContent = data
			? `${error}. Mostrando el último dato (${new Date(data.fetchedAt).toLocaleString('es-ES')}).`
			: error
	}
	$('o-empty').hidden = !!data || !!error
	$('o-main').hidden = !data
	if (!data) return
	const color = colorOf(data, error, s)
	$('orange').style.setProperty('--level', color)
	$('o-left').textContent = fmtGB(data.left)
	$('o-fill').style.width = `${Math.min(100, data.pct)}%`
	$('o-used').textContent = `${fmtGB(data.used)} de ${fmtGB(data.limit, 0)}`
	$('o-pct').textContent = pct(data.pct)
	$('o-today').textContent = fmtGB(data.today)
	$('o-today').classList.toggle('over', data.today > data.dayBudget)
	$('o-budget').textContent = fmtGB(data.dayBudget)
	$('o-perday').textContent = fmtGB(data.perDay)
	$('o-reset').textContent = days(data.daysLeft)
	$('o-updated').textContent = `Actualizado: ${new Date(checkedAt || data.fetchedAt).toLocaleTimeString('es-ES')} · ${origin(data)}`
}
