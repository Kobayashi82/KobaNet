// KobaNet · Orange, en la ventana: la tarjeta del Inicio (GB que quedan y la barra) y la vista con el detalle.
import { ICONS, el, icon } from '../../lib.js'
import { COLORS, GiB, cycleDays, fmtGB, forecast, getSettings, levelOf, loadDays, previousCycle, sourceText } from './core.js'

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

// -- En la tarjeta, la previsión solo si los datos se acaban antes del reinicio
function runOutLine(data) {
	const f = forecast(data)
	return f?.runOut ? el('p', { class: 'forecast warn small' }, `A este ritmo te quedas sin datos el ${new Date(f.runOut).toLocaleDateString('es-ES', { day: 'numeric', month: 'long' })}`) : null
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
			runOutLine(data),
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
	paintForecast(data)
	$('o-updated').textContent = `Actualizado: ${new Date(checkedAt || data.fetchedAt).toLocaleTimeString('es-ES')} · ${origin(data)}`
	// -- El gráfico: primero con lo último guardado, luego con lo que diga el VPS
	const { 'orange.days': cached = {} } = await chrome.storage.local.get('orange.days')
	renderChart(data, cached, null)
	loadDays().then(({ days, error }) => renderChart(data, days, error))
}

// ---- A este ritmo y el ciclo anterior ----------------------------------

const longDate = (ts) => new Date(ts).toLocaleDateString('es-ES', { day: 'numeric', month: 'long' })

function forecastText(f) {
	return f.runOut
		? `A este ritmo (${fmtGB(f.rate)} al día) te quedas sin datos el ${longDate(f.runOut)}.`
		: `A este ritmo (${fmtGB(f.rate)} al día) acabarás el ciclo con unos ${fmtGB(f.endLeft, 0)} sin gastar.`
}

function paintForecast(data) {
	const f = forecast(data)
	$('o-forecast').hidden = !f
	if (!f) return
	$('o-forecast').textContent = forecastText(f)
	$('o-forecast').classList.toggle('warn', !!f.runOut)
}

function paintPrevious(history, data) {
	const p = previousCycle(history, data)
	$('o-previous').hidden = !p
	if (!p) return
	const parts = []
	if (p.atThisPoint !== null) parts.push(`a estas alturas llevabas ${fmtGB(p.atThisPoint)} (ahora ${fmtGB(p.now)})`)
	if (p.total !== null) parts.push(`en total gastaste ${fmtGB(p.total)}`)
	$('o-previous').textContent = `El ciclo anterior: ${parts.join('; ')}.`
}

// ---- El gráfico: una barra por día del ciclo, roja si ese día se pasó de lo que tocaba, y una marca con lo que tocaba

const NS = 'http://www.w3.org/2000/svg'
function svg(tag, attrs = {}, text) {
	const node = document.createElementNS(NS, tag)
	for (const [k, v] of Object.entries(attrs)) node.setAttribute(k, v)
	if (text) node.textContent = text
	return node
}

const W = 484, TOP = 14, BASE = 96, H = 114
const shortDate = (d) => d.toLocaleDateString('es-ES', { day: 'numeric', month: 'short' })

// -- Una barra con las esquinas de arriba redondeadas, apoyada en la base
function barPath(x, w, y) {
	const r = Math.min(2, w / 2, BASE - y)
	return `M${x},${BASE}V${y + r}Q${x},${y} ${x + r},${y}H${x + w - r}Q${x + w},${y} ${x + w},${y + r}V${BASE}Z`
}

function renderChart(data, history, error) {
	paintPrevious(history, data)
	const days = cycleDays(history, data)
	const known = days.filter((d) => d.used !== null)
	$('o-chart-note').textContent = error ? 'sin conexión con el VPS: lo último que dio' : ''
	const max = Math.max(0.05 * GiB, ...known.flatMap((d) => [d.used, d.budget])) * 1.08
	const y = (v) => BASE - (v / max) * (BASE - TOP)
	const slot = W / days.length
	const bw = Math.max(2, slot - 2)

	const chart = svg('svg', { viewBox: `0 0 ${W} ${H}`, role: 'img',
		'aria-label': `Gastado cada día del ciclo: ${known.length} días con dato` })
	const top = max / 1.08
	chart.append(
		svg('line', { x1: 0, x2: W, y1: y(top), y2: y(top), style: 'stroke:var(--line);stroke-dasharray:2 3' }),
		svg('text', { x: 0, y: y(top) - 4 }, fmtGB(top, 1)),
		svg('line', { x1: 0, x2: W, y1: BASE + 0.5, y2: BASE + 0.5, style: 'stroke:var(--line)' }))

	const tip = el('div', { class: 'tip', hidden: true })
	const slots = days.map((d, i) => {
		const x = i * slot + (slot - bw) / 2
		const band = svg('rect', { class: 'slot', x: i * slot, y: 0, width: slot, height: BASE + 2 })
		chart.append(band)
		if (d.used !== null) {
			const over = d.used > d.budget
			chart.append(svg('path', { d: barPath(x, bw, Math.min(BASE - 1, y(d.used))),
				style: `fill:${over ? COLORS.crit : 'var(--accent)'}${d.approx ? ';opacity:.4' : ''}` }))
			chart.append(svg('line', { x1: x - 1, x2: x + bw + 1, y1: y(d.budget), y2: y(d.budget), style: 'stroke:var(--muted);stroke-width:2;stroke-linecap:round' }))
		}
		return band
	})

	// -- El tooltip: un solo detector para todo el gráfico (el día sale de dónde está el ratón), así pasar por encima
	// de una barra o de su marca no lo quita; se coloca midiendo su ancho para que no se salga por ningún lado
	const wrap = $('o-chart')
	let current = -1
	const hide = () => {
		slots[current]?.classList.remove('on')
		current = -1
		tip.hidden = true
	}
	chart.addEventListener('mousemove', (e) => {
		const box = chart.getBoundingClientRect()
		const i = Math.min(days.length - 1, Math.max(0, Math.floor(((e.clientX - box.left) / box.width) * days.length)))
		if (i === current) return
		slots[current]?.classList.remove('on')
		slots[i].classList.add('on')
		current = i
		const d = days[i]
		tip.replaceChildren(...[el('b', {}, d.date.toLocaleDateString('es-ES', { weekday: 'short', day: 'numeric', month: 'short' })),
			d.future ? ' · aún no ha llegado' : ` · ${d.approx ? '≈ ' : ''}${fmtGB(d.used)} · ${days[i + 1]?.future === false ? 'tocaban' : 'tocan'} ${fmtGB(d.budget)}`,
			d.approx ? el('span', { class: 'muted small' }, 'Aproximado: ese día el VPS no llegó al router') : null].filter(Boolean))
		tip.hidden = false
		const center = ((i + 0.5) / days.length) * box.width
		const width = tip.offsetWidth
		tip.style.left = `${Math.min(wrap.clientWidth - width, Math.max(0, center - width / 2))}px`
	})
	chart.addEventListener('mouseleave', hide)

	// -- Fechas: el primer día, hoy y el último
	const iToday = days.findIndex((d) => !d.future && (days[days.indexOf(d) + 1]?.future ?? true))
	chart.append(svg('text', { x: 0, y: H - 2 }, shortDate(days[0].date)))
	chart.append(svg('text', { x: W, y: H - 2, 'text-anchor': 'end' }, shortDate(days[days.length - 1].date)))
	if (iToday > 2 && iToday < days.length - 3) chart.append(svg('text', { x: (iToday + 0.5) * slot, y: H - 2, 'text-anchor': 'middle' }, 'hoy'))
	$('o-chart').replaceChildren(chart, tip)
}
