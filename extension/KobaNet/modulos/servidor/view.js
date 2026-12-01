// KobaNet · VPS, en la ventana: la tarjeta del Inicio (si todo va bien, disco, memoria y las dos copias) y la vista con
// el detalle (lo que está mal, disco y memoria, servicios y copias).
import { ICONS, el, icon } from '../../lib.js'
import { COLORS, ago, fillColor, fmtBytes, getSettings, issues, levelOf, pctOf, serviceName, uptimeText } from './core.js'

const $ = (id) => document.getElementById(id)
const read = () => chrome.storage.local.get(['servidor.data', 'servidor.error'])
const refreshNow = () => chrome.runtime.sendMessage({ type: 'servidor:refresh' }).catch(() => {})
const SUMMARY = { ok: 'Todo bien', warn: 'Avisos', crit: 'Problemas' }

const dot = (color) => el('i', { class: 'dot', style: `background:${color}` })

// -- Lo que está mal, una línea cada cosa (con su punto y su texto: el color nunca va solo)
function issueList(list) {
	return el('ul', { class: 'issues' }, list.map((i) => el('li', {}, dot(COLORS[i.level]), el('span', {}, i.text))))
}

function stat(label, value, sub) {
	return el('div', { class: 'stat' }, el('span', { class: 'muted small' }, label), el('b', {}, value), sub ? el('span', { class: 'muted small' }, sub) : null)
}

// -- La tarjeta del Inicio
export async function card(open) {
	const s = await getSettings()
	if (!s.enabled) return null
	const pill = el('span', { class: 'state' })
	const body = el('div', { class: 'card-body' })
	const box = el('section', { class: 'card', onclick: () => open() },
		el('header', {}, icon(ICONS.server), el('h2', {}, 'VPS'), pill), body)
	const paint = async () => {
		const { 'servidor.data': d, 'servidor.error': error } = await read()
		if (!d) {
			pill.replaceChildren()
			body.replaceChildren(el('p', { class: error ? 'error-text' : 'muted' }, error || 'Preguntando al VPS…'))
			return
		}
		const list = issues(d)
		const level = error ? 'off' : levelOf(list)
		pill.replaceChildren(dot(COLORS[level]), error ? 'Sin conexión' : SUMMARY[level])
		const disk = pctOf(d.disk.used, d.disk.total)
		const pc = d.pcCopy
		body.replaceChildren(...[
			error ? el('p', { class: 'error-text small' }, `${error} (último dato, ${ago(d.fetchedAt)})`) : null,
			list.length ? issueList(list) : null,
			el('div', { class: 'stats' },
				stat('Disco', `${disk} %`, `${fmtBytes(d.disk.free)} libres`),
				stat('Memoria', fmtBytes(d.mem.available), 'disponible'),
				stat('Copia VPS', d.backup ? ago(d.backup.at) : '—', d.backup ? `${d.backup.count} copias` : 'ninguna'),
				stat('Copia PC', pc ? ago(pc.at) : '—', pc ? (pc.ok ? 'bajada' : 'falló') : 'sin datos')),
		].filter(Boolean))
	}
	await paint()
	refreshNow().then(paint)
	return box
}

// -- La vista con el detalle
export async function show(home) {
	$('servidor-home').onclick = () => home()
	$('servidor-refresh').onclick = async () => {
		$('servidor-refresh').classList.add('spin')
		await refreshNow()
		$('servidor-refresh').classList.remove('spin')
		render()
	}
	await render()
	refreshNow().then(render)
}

// -- Una barra: disco, memoria…
function meter(label, used, total, extra) {
	const pct = pctOf(used, total)
	return el('div', { class: 'res' },
		el('p', { class: 'split' }, el('span', {}, label), el('span', { class: 'muted' }, `${fmtBytes(used)} de ${fmtBytes(total)} · ${pct} %`)),
		el('div', { class: 'meter' }, el('div', { style: `width:${Math.min(100, pct)}%;background:${fillColor(pct)}` })),
		extra ? el('p', { class: 'muted small' }, extra) : null)
}

async function render() {
	const { 'servidor.data': d, 'servidor.error': error } = await read()
	$('s-error').hidden = !error
	if (error) $('s-error').textContent = d ? `${error}. Mostrando el último dato (${ago(d.fetchedAt)}).` : error
	$('s-empty').hidden = !!d || !!error
	$('s-main').hidden = !d
	if (!d) return
	const list = issues(d)
	$('s-issues').replaceChildren(list.length
		? issueList(list)
		: el('p', { class: 'all-ok' }, dot(COLORS.ok), 'Todo bien: servicios en marcha, sitio en disco y copias al día'))

	const mem = d.mem
	$('s-res').replaceChildren(...[
		meter('Disco', d.disk.used, d.disk.total, `${fmtBytes(d.disk.free)} libres`),
		d.files ? meter('Archivos (FileBrowser)', d.files.used, d.files.total) : null,
		meter('Memoria', mem.total - mem.available, mem.total, `${fmtBytes(mem.available)} disponible · swap ${fmtBytes(mem.swapUsed)} de ${fmtBytes(mem.swapTotal)}`),
		el('p', { class: 'muted small' },
			`Encendido desde hace ${uptimeText(d.uptime)} · carga ${d.load.map((n) => n.toLocaleString('es-ES', { minimumFractionDigits: 2 })).join(' ')}`),
	].filter(Boolean))

	$('s-services').replaceChildren(...d.services.map((s) => el('span', { class: 'svc' + (s.ok ? '' : ' down'), title: s.name },
		dot(s.ok ? COLORS.ok : COLORS.crit), serviceName(s.name), s.ok ? null : el('span', {}, '(parado)'))))

	const b = d.backup
	const pc = d.pcCopy
	$('s-copies').replaceChildren(
		el('dt', {}, 'En el VPS'),
		el('dd', {}, b ? `${ago(b.at)} · ${b.count} copias, ${fmtBytes(b.bytes)}` : 'ninguna'),
		el('dt', {}, 'En el PC'),
		el('dd', { class: pc && !pc.ok ? 'over' : '' }, !pc ? 'sin datos'
			: pc.ok ? `bajada ${ago(pc.at)} · ${pc.count} copias` : `falló ${ago(pc.at)}`),
		...(pc && !pc.ok && pc.error ? [el('dd', { class: 'wide error-text small' }, pc.error)] : []))

	$('s-updated').textContent = `Actualizado: ${new Date(d.fetchedAt).toLocaleTimeString('es-ES')}`
		+ (d.checkedAt ? ` · servicios comprobados ${ago(d.checkedAt)}` : '')
}
