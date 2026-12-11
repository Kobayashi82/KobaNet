'use strict'
const $ = (id) => document.getElementById(id)
const E = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c])
const num = (v) => v.toLocaleString('en-GB', { minimumFractionDigits: 1, maximumFractionDigits: 1 })
const today = () => { const d = new Date(); return new Date(d - d.getTimezoneOffset() * 6e4).toISOString().slice(0, 10) }
const fday = (d) => new Date(d + 'T12:00').toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' })
const dur = (m) => (m >= 60 ? `${Math.floor(m / 60)} h ${m % 60 ? (m % 60) + ' min' : ''}`.trim() : `${m} min`)
const starText = (r) => (r ? `<span class="st" title="My rating">${'★'.repeat(Math.floor(r))}${r % 1 ? '½' : ''}</span>` : '')
const img = (p, size) => (p ? `img/${size}${p}` : '')
const names = (type) => { const d = new Intl.DisplayNames('en-GB', { type }); return (c) => { try { return d.of(c) } catch { return c } } }
const region = names('region'), lang = names('language')
const SOURCES = { letterboxd: 'Letterboxd', player: 'K-Movies', manual: 'K-Movies', web: 'Web', kmovies4: 'K-Movies 4' }

// ── estado (lo de la vista se recuerda en este navegador) ──
let saved = {}
try { saved = JSON.parse(localStorage.getItem('klog') ?? '{}') } catch { /* sin recuerdos */ }
const S = { kind: 'movies', tab: 'seen', gtab: '', sort: 'date', desc: true, gsort: 'last', gdesc: true, ...saved }
// -- «Recently added» se juntó con «Recently played» (usa la fecha de alta si no hay partidas con fecha).
if (S.gsort === 'added') S.gsort = 'last'
// -- Películas y juegos van cada uno por su lado: vista (cuadrícula/diario/stats), tamaños y lo que enseñan los pósters.
// -- Lo guardado cuando eran comunes sirve de punto de partida para los dos.
const per = () => ({ view: saved.view ?? 'grid', sizes: { grid: 4, diary: 4, ...saved.sizes }, show: { imdb: true, tmdb: false, title: true, year: true, runtime: false, mine: true, ...saved.show } })
S.per = { movies: per(), games: per(), ...saved.per }
for (const k of ['movies', 'games']) S.per[k].show ??= per().show
delete S.view; delete S.sizes; delete S.show
for (const k of ['view', 'sizes', 'show']) Object.defineProperty(S, k, { get: () => S.per[S.kind][k], set: (v) => { S.per[S.kind][k] = v } })
const keep = () => { try { localStorage.setItem('klog', JSON.stringify(S)) } catch { /* da igual */ } }
let movies = [], F = {}, current = null, curGame = null, setup = null
// -- La vista pública (/public/): solo lectura; lo que no se puede usar lo esconde app.css (body.pub).
const PUB = location.pathname.startsWith('/public')

async function api(method, path, data) {
	const r = await fetch('api/' + path, { method, headers: { 'x-klog': '1', 'content-type': 'application/json' }, body: data === undefined ? undefined : JSON.stringify(data) })
	// Sesión caducada: Authelia responde con su página.
	if (r.redirected || !(r.headers.get('content-type') ?? '').includes('json')) { if (r.redirected || r.status === 401) location.reload(); throw new Error('No response from the server') }
	const v = await r.json()
	if (!r.ok) throw new Error(v.error ?? 'Something went wrong')
	return v
}
function toast(text, { undo, err } = {}) {
	const el = document.createElement('div')
	el.className = 'toast' + (err ? ' err' : '')
	el.append(text)
	if (undo) {
		const b = document.createElement('button')
		b.className = 'link'
		b.textContent = 'Undo'
		b.onclick = () => { el.remove(); run(undo) }
		el.append(b)
	}
	// Dentro del diálogo abierto: lo de fuera queda tapado y no se puede pulsar.
	;(document.querySelector('dialog[open]') ?? document.body).append($('toasts'))
	$('toasts').append(el)
	setTimeout(() => el.remove(), undo ? 9000 : 5000)
}
// -- Rehacer un diálogo por dentro (innerHTML) borraría los avisos si estaban dentro: se sacan antes y se vuelven a meter.
function refill(d, html) {
	const t = $('toasts'), inside = d.contains(t)
	if (inside) document.body.append(t)
	d.innerHTML = html
	if (inside) d.append(t)
}
async function run(fn) { try { await fn() } catch (e) { toast(e.message, { err: true }) } }
async function load() {
	movies = await api('GET', 'movies')
	for (const m of movies) {
		m.last = m.viewings[0]?.day ?? m.watchlistAt?.slice(0, 10) ?? ''
		m.mine = m.viewings.find((v) => v.rating)?.rating ?? null
		m.text = searchText([m.title, m.originalTitle, m.year, ...m.directors, ...m.cast])
	}
	draw()
	if (current && $('detail').open) { const m = movies.find((x) => x.tmdb === current); m ? detail(m) : $('detail').close() }
}

// ── buscar en lo propio (como K-Movies) ──
// -- Sin tildes, mayúsculas ni signos: «amelie» encuentra «Amélie», «spider man» y «spiderman» encuentran «Spider-Man».
const fold = (s) => String(s ?? '').normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim()
// -- Cada campo en su línea, para que una palabra no empiece en uno y acabe en otro; y una copia sin espacios.
function searchText(fields) { const t = fields.filter((x) => x != null && x !== '').map(fold).join('\n'); return { t, flat: t.replace(/ /g, '') } }
// -- Cada palabra en cualquier sitio y en cualquier orden («kubrick 1980», «nolan batman»); o todo junto sin espacios.
function finds(raw) {
	const q = fold(raw)
	if (!q) return () => true
	const words = q.split(' '), joined = q.replace(/ /g, '')
	return (x) => words.every((w) => x.t.includes(w)) || x.flat.includes(joined)
}

// ── filtros y orden ──
const SORTS = [['date', 'Recently watched'], ['title', 'Title'], ['releaseDate', 'Release date'], ['mine', 'My rating'], ['imdbRating', 'IMDb rating'], ['tmdbRating', 'TMDb rating'], ['runtime', 'Runtime'], ['times', 'Times watched']]
const inRange = (v, a, b) => (a === undefined && b === undefined) || (v != null && (a === undefined || v >= a) && (b === undefined || v <= b))
const onTab = (m) => (S.tab === 'seen' ? m.viewings.length > 0 : m.watchlist)
const valueOf = (m) => (S.sort === 'date' ? m.last : S.sort === 'times' ? m.viewings.length : m[S.sort])
function list() {
	const q = finds($('q').value)
	const has = (k, a) => !F[k] || a.includes(F[k])
	return movies.filter((m) => onTab(m) && q(m.text) && (F.genres ?? []).every((g) => m.genres.includes(g)) &&
		(!F.director || m.directors.includes(F.director)) && (!F.actor || m.cast.includes(F.actor)) && has('country', m.countries) && (!F.language || m.language === F.language) &&
		(!F.seenYear || m.viewings.some((v) => v.day.startsWith(F.seenYear))) && (!F.rewatched || m.viewings.length > 1) &&
		(!F.rated || (F.rated === 'yes') === (m.mine != null)) &&
		inRange(m.year, F.year0, F.year1) && inRange(m.imdbRating, F.imdb0, F.imdb1) && inRange(m.runtime, F.run0, F.run1) && inRange(m.mine, F.mine0, F.mine1))
		.sort((a, b) => {
			const x = valueOf(a), y = valueOf(b)
			if (x == null || x === '') return y == null || y === '' ? 0 : 1
			if (y == null || y === '') return -1
			const r = typeof x === 'string' ? x.localeCompare(y, 'en-GB', { numeric: true }) : x - y
			return (S.desc ? -r : r) || a.title.localeCompare(b.title, 'en-GB')
		})
}
const tally = (a) => { const o = new Map(); for (const k of a) if (k != null && k !== '') o.set(k, (o.get(k) ?? 0) + 1); return [...o] }
const byCount = (a) => tally(a).sort((x, y) => y[1] - x[1] || String(x[0]).localeCompare(String(y[0]), 'en-GB'))
function drawFilters() { if (S.kind === 'games') drawGameFilters(); else drawMovieFilters() }
function drawMovieFilters() {
	const all = movies.filter(onTab)
	const sel = (k, label, opts, name = (x) => x) => `<label>${label}<select data-f="${k}"><option value="">Any</option>${opts.map(([v, n]) => `<option value="${E(v)}"${F[k] === v ? ' selected' : ''}>${E(name(v))}${n ? ` (${n})` : ''}</option>`).join('')}</select></label>`
	const pair = (k, label, step) => `<div class="lab">${label}<div class="pair">${['0', '1'].map((i) => `<input type="number" step="${step}" min="0" data-f="${k + i}" data-num aria-label="${label}, ${i === '0' ? 'from' : 'to'}" placeholder="${i === '0' ? 'From' : 'To'}" value="${F[k + i] ?? ''}">`).join('')}</div></div>`
	const text = (k, label, a) => `<label>${label}<input type="text" list="dl-${k}" data-f="${k}" value="${E(F[k])}" placeholder="Full name"><datalist id="dl-${k}">${byCount(a).slice(0, 400).map(([v]) => `<option value="${E(v)}">`).join('')}</datalist></label>`
	$('filters').innerHTML = `<div class="lab full">Genres<div class="chips">${byCount(all.flatMap((m) => m.genres)).map(([g, n]) => `<button type="button" class="chip${F.genres?.includes(g) ? ' on' : ''}" aria-pressed="${!!F.genres?.includes(g)}" data-genre="${E(g)}">${E(g)} <span class="n">${n}</span></button>`).join('')}</div></div>` +
		text('director', 'Director', all.flatMap((m) => m.directors)) + text('actor', 'Cast', all.flatMap((m) => m.cast)) +
		sel('seenYear', 'Year watched', tally(all.flatMap((m) => [...new Set(m.viewings.map((v) => v.day.slice(0, 4)))])).sort((a, b) => b[0] - a[0])) +
		sel('country', 'Country', byCount(all.flatMap((m) => m.countries)), region) + sel('language', 'Original language', byCount(all.map((m) => m.language)), lang) +
		sel('rated', 'My rating', [['yes'], ['no']], (v) => (v === 'yes' ? 'Rated' : 'Not rated')) + sel('rewatched', 'Rewatches', [['yes']], () => 'Only rewatches') +
		pair('year', 'Release year', 1) + pair('imdb', 'IMDb rating', 0.1) + pair('mine', 'My rating (stars)', 0.5) + pair('run', 'Runtime (minutes)', 1)
}

// ── páginas ──
const countF = () => Object.values(F).filter((v) => (Array.isArray(v) ? v.length : v !== undefined && v !== '')).length
function poster(m, size = 'w342') { return m.poster ? `<img decoding="async" alt="" src="${E(img(m.poster, size))}">` : `<span class="ph">${E(m.title)}</span>` }
// -- Las notas del póster, arriba a la izquierda y una debajo de otra: las marcadas en Ajustes y, ordenando por una, esa.
function rates(m) {
	const w = S.show, on = (k, sort) => (w[k] || S.sort === sort)
	const a = [on('imdb', 'imdbRating') && m.imdbRating && `<span class="imdb" title="IMDb rating"><i>IMDb</i>${num(m.imdbRating)}</span>`,
		on('tmdb', 'tmdbRating') && m.tmdbRating && `<span class="imdb tmdb" title="TMDB rating"><i>TMDB</i>${num(m.tmdbRating)}</span>`].filter(Boolean)
	return a.length ? `<span class="rates">${a.join('')}</span>` : ''
}
function card(m) {
	// -- En el póster las notas (IMDb y/o TMDB) a la izquierda y el año (derecha); debajo el título y, en la última fila, la fecha
	// -- (ordenando por fecha: la última vez que la viste, o cuándo la apuntaste en Pendientes) y mi nota a la derecha.
	const w = S.show, when = S.sort === 'date' && m.last ? fday(m.last) : '', mine = w.mine && m.mine ? `<span class="st" title="My rating">★${String(m.mine)}</span>` : ''
	return `<button class="c" data-id="${m.tmdb}" aria-label="${E(m.title)}"><div class="im">${poster(m)}${rates(m)}${w.year && m.year ? `<span class="pyr" title="Year">${m.year}</span>` : ''}</div>${w.title ? `<div class="t">${E(m.title)}</div>` : ''}${when || mine ? `<div class="s"><span${when ? ` title="${S.tab === 'pending' ? 'Added' : 'Last watched'}"` : ''}>${when}</span>${mine}</div>` : ''}</button>`
}
function diary(L) {
	const ev = L.flatMap((m) => (m.viewings.length ? m.viewings.filter((v) => !F.seenYear || v.day.startsWith(F.seenYear)).map((v) => ({ m, ...v })) : [{ m, day: m.last }])).filter((e) => e.day)
	ev.sort((a, b) => b.day.localeCompare(a.day))
	let month = '', h = ''
	for (const e of ev) {
		if (e.day.slice(0, 7) !== month) { month = e.day.slice(0, 7); h += `<h2 class="mon">${E(new Date(month + '-15T12:00').toLocaleDateString('en-GB', { month: 'long', year: 'numeric' }))}</h2>` }
		h += `<button class="row" data-id="${e.m.tmdb}"><span class="day">${+e.day.slice(8)}</span>${e.m.poster ? `<img decoding="async" alt="" src="${E(img(e.m.poster, 'w342'))}">` : '<span class="noimg"></span>'}<span class="tt">${E(e.m.title)}<small>${[e.m.year, e.m.imdbRating && 'IMDb ' + num(e.m.imdbRating), e.rewatch && 'rewatch'].filter(Boolean).join(' · ')}</small></span>${starText(e.rating)}</button>`
	}
	return h
}
function stats(L) {
	const views = L.flatMap((m) => m.viewings.map((v) => ({ m, v }))).filter((x) => !F.seenYear || x.v.day.startsWith(F.seenYear)), mins = views.reduce((n, x) => n + (x.m.runtime ?? 0), 0), im = L.filter((m) => m.imdbRating)
	const bars = (title, a, f) => { const mx = Math.max(1, ...a.map((x) => x[1])); return a.length ? `<section><h3>${title}</h3>${a.map(([k, v]) => { const tag = f ? 'button' : 'div'; return `<${tag} class="br"${f ? ` data-go="${f}" data-v="${E(k)}"` : ''}><span>${E(f === 'country' ? region(k) : k)}</span><i style="width:${(v / mx) * 100}%"></i><span class="n">${v}</span></${tag}>` }).join('')}</section>` : '' }
	const dec = tally(L.map((m) => m.year && Math.floor(m.year / 10) * 10)).sort((a, b) => a[0] - b[0])
	return `<div class="stats"><div class="totals"><div><b>${L.length}</b><span>movies</span></div><div><b>${views.length}</b><span>watches</span></div><div><b>${Math.round(mins / 60).toLocaleString('en-GB')} h</b><span>watching movies</span></div>${im.length ? `<div><b>${num(im.reduce((n, m) => n + m.imdbRating, 0) / im.length)}</b><span>average IMDb</span></div>` : ''}</div>` +
		bars('Watched per year', tally(views.map((x) => x.v.day.slice(0, 4))).sort((a, b) => a[0] - b[0]), 'seenYear') + bars('Genres', byCount(L.flatMap((m) => m.genres)).slice(0, 10), 'genre') + bars('Director', byCount(L.flatMap((m) => m.directors)).slice(0, 10), 'director') +
		bars('Cast', byCount(L.flatMap((m) => m.cast)).slice(0, 10), 'actor') + bars('Countries', byCount(L.flatMap((m) => m.countries)).slice(0, 10), 'country') + bars('Release decades', dec, 'decade') + '</div>'
}
function size() {
	const n = S.sizes[S.view] ?? 4
	$('size').hidden = S.view === 'stats'
	$('size').value = n
	$('out').style.setProperty('--w', 60 + n * 20 + 'px')
	$('out').style.setProperty('--d', 16 + n * 9 + 'px')
	$('out').classList.toggle('narrow', n < 4)
}
function draw() {
	for (const b of $('kinds').children) b.classList.toggle('on', b.dataset.kind === S.kind)
	for (const b of $('views').children) b.classList.toggle('on', b.dataset.view === S.view)
	$('q').placeholder = S.kind === 'games' ? 'Search title or studio…' : 'Search title, director, cast…'
	if (S.kind === 'games') drawGames()
	else drawMovies()
	size()
}
function drawMovies() {
	$('notice').hidden = true
	$('tabs').innerHTML = [['seen', 'Watched', movies.filter((m) => m.viewings.length).length], ['pending', 'Watchlist', movies.filter((m) => m.watchlist).length]].map(([k, l, n]) => `<button class="chip${S.tab === k ? ' on' : ''}" data-tab="${k}">${l} <span class="n">${n}</span></button>`).join('')
	$('sort').innerHTML = SORTS.map(([k, l]) => `<option value="${k}"${S.sort === k ? ' selected' : ''}>${k === 'date' && S.tab === 'pending' ? 'Recently added' : l}</option>`).join('')
	$('dir').textContent = S.desc ? '↓' : '↑'
	$('dir').title = S.desc ? 'De mayor a menor' : 'De menor a mayor'
	const n = countF(), L = list()
	$('nFilters').textContent = n || ''
	$('toggleFilters').classList.toggle('on', n > 0)
	$('clear').hidden = !n && !$('q').value
	$('count').textContent = `${L.length} ${L.length === 1 ? 'movie' : 'movies'}`
	$('sort').hidden = $('dir').hidden = S.view !== 'grid'
	$('out').innerHTML = !L.length ? `<p class="empty">${n || $('q').value ? (n ? 'No movies match those filters.' : `No movies match “${E($('q').value.trim())}”.`) + lookOut('TMDB') : S.tab === 'pending' ? 'Your watchlist is empty. Use + to add movies you want to see.' : 'No movies yet.'}</p>`
		: S.view === 'grid' ? `<div class="grid${['imdbRating', 'tmdbRating', 'releaseDate'].includes(S.sort) ? ' tags-on' : ''}">${L.map(card).join('')}</div>` : S.view === 'diary' ? diary(L) : stats(L)
	size()
}

// ── estrellas (medias) ──
function starInput(value) {
	const el = document.createElement('div')
	el.className = 'stars'
	el.value = value ?? null
	const paint = (v) => [...el.children].forEach((b, i) => b.classList?.toggle('on', (i + 1) / 2 <= (v ?? 0)))
	for (let i = 1; i <= 10; i++) {
		const b = document.createElement('button')
		b.type = 'button'
		b.innerHTML = '<span>★</span>'
		b.title = String(i / 2)
		b.setAttribute('aria-label', b.title + ' stars')
		b.onclick = () => { el.value = el.value === i / 2 ? null : i / 2; paint(el.value) }
		b.onmouseenter = () => paint(i / 2)
		el.append(b)
	}
	el.onmouseleave = () => paint(el.value)
	paint(el.value)
	return el
}

// ── ficha ──
function detail(m) {
	current = m.tmdb
	curGame = null
	const d = $('detail')
	refill(d, `<button class="x" data-close aria-label="Close">×</button><div class="hero"${m.backdrop ? ` style="background-image:url('${E(img(m.backdrop, 'w780'))}')"` : ''}><div></div></div><div class="dt"><div class="im">${poster(m)}</div><div><h2>${E(m.title)}</h2><div class="n">${[m.year, m.directors.join(', '), m.runtime && dur(m.runtime), m.imdbRating && 'IMDb ' + num(m.imdbRating), m.tmdbRating && 'TMDB ' + num(m.tmdbRating)].filter(Boolean).map(E).join(' · ')}</div>
	<p>${E(m.overview)}</p>${m.cast.length ? `<p class="n">${E(m.cast.slice(0, 6).join(', '))}</p>` : ''}
	${m.viewings.length ? '<h3>My watches</h3>' + m.viewings.map((v) => `<div class="lg"><span class="w">${fday(v.day)}${v.rewatch ? ' · rewatch' : ''} <small>${E(SOURCES[v.source] ?? v.source)}</small></span>${starText(v.rating)}<button class="link" data-edit="${v.uid}">Edit</button>${m.viewings.length > 1 ? `<button class="link danger" data-del="${v.uid}">Delete</button>` : ''}</div>`).join('') : ''}
	<div class="acts"><button class="primary" data-watch>${m.viewings.length ? 'Watched again' : 'Watched it'}</button><button class="ghost" data-pend>${m.watchlist ? 'Remove from watchlist' : 'Add to watchlist'}</button>${m.imdb ? `<a class="ghost" style="color:inherit;text-decoration:none" target="_blank" rel="noreferrer" href="https://www.imdb.com/title/${E(m.imdb)}/">IMDb</a>` : ''}<button class="ghost" data-change>Change movie</button><button class="ghost danger" data-remove>Remove movie</button></div></div></div>`)
	if (!d.open) d.showModal()
}
function box(html) {
	const b = $('box')
	if (b.contains($('toasts'))) document.body.append($('toasts'))
	b.innerHTML = `<button class="x" data-close aria-label="Close">×</button><div class="pad">${html}</div>`
	if (!b.open) b.showModal()
	return b.querySelector('.pad')
}
function askViewing(title, v, save) {
	const p = box(`<h2>${E(title)}</h2><form><div class="fl"><input type="date" required max="${today()}" value="${v.day}" aria-label="Date"><span data-stars></span></div><button class="primary">Save</button></form>`)
	const stars = starInput(v.rating)
	p.querySelector('[data-stars]').replaceWith(stars)
	p.querySelector('form').onsubmit = (e) => {
		e.preventDefault()
		const b = e.submitter
		b.disabled = true
		run(async () => { try { await save({ day: p.querySelector('input').value, rating: stars.value }); $('box').close(); await load() } finally { b.disabled = false } })
	}
}
function confirmBox(title, text, label, fn) {
	const p = box(`<h2>${E(title)}</h2><p>${E(text)}</p><div class="acts"><button class="primary">${E(label)}</button><button class="ghost" data-close>Cancel</button></div>`)
	p.querySelector('.primary').onclick = () => { $('box').close(); run(fn) }
}
$('detail').addEventListener('click', (e) => {
	const m = movies.find((x) => x.tmdb === current), b = e.target.closest('button')
	if (!b || !m) return
	const v = m.viewings.find((x) => x.uid === (b.dataset.edit ?? b.dataset.del))
	if (b.dataset.edit) askViewing(m.title, v, (c) => api('PATCH', 'viewings/' + v.uid, c))
	else if (b.dataset.del) confirmBox('Delete this watch?', `${m.title}, ${fday(v.day)}.`, 'Delete', async () => {
		await api('DELETE', 'viewings/' + v.uid)
		await load()
		toast('Watch deleted', { undo: async () => { await api('POST', 'viewings/' + v.uid); await load() } })
	})
	else if ('watch' in b.dataset) askViewing(m.title, { day: today(), rating: null }, (c) => api('POST', 'movies', { tmdb: m.tmdb, ...c }))
	else if ('pend' in b.dataset) run(async () => { await api('PATCH', 'movies/' + m.tmdb, { watchlist: !m.watchlist }); await load() })
	else if ('change' in b.dataset) changeMovie(m)
	else if ('remove' in b.dataset) confirmBox('Remove this movie?', m.viewings.length > 1 ? `“${m.title}” and its ${m.viewings.length} watches will be removed.` : `“${m.title}” will be removed.`, 'Remove', async () => {
		const r = await api('DELETE', 'movies/' + m.tmdb)
		await load()
		toast('Movie removed', { undo: async () => {
			for (const u of r.uids) await api('POST', 'viewings/' + u)
			if (r.watchlist) await api('PATCH', 'movies/' + m.tmdb, { watchlist: true })
			await load()
		} })
	})
})

// ── añadir ──
// -- El buscador de TMDb / IGDB (como el de K-Movies): título y año aparte, también un enlace o un id, busca al dejar de
// -- escribir, dice si ya lo tienes, y se maneja con el teclado (Intro elige el primero, flechas para moverse).
function finder({ title, hint, credit, path, row, pick, query = $('q').value.trim() }) {
	const p = box(`<h2>${E(title)}</h2><div class="sfind"><input type="search" data-q placeholder="Title" aria-label="Title" autocomplete="off" spellcheck="false"><input type="text" data-y class="yr" inputmode="numeric" maxlength="4" placeholder="Year" aria-label="Year" autocomplete="off"></div><p class="n shint" data-hint>${E(hint)}</p><div class="results" data-res></div><p class="n credit">${E(credit)}</p>`)
	const input = p.querySelector('[data-q]'), year = p.querySelector('[data-y]'), out = p.querySelector('[data-res]'), say = p.querySelector('[data-hint]')
	let t, turn = 0, found = []
	const status = (text, err) => { say.textContent = text; say.classList.toggle('err', !!err) }
	const go = () => {
		clearTimeout(t)
		const n = ++turn, q = input.value.trim(), y = year.value.length === 4 ? year.value : ''
		// -- Con una letra no: salvo que sea un enlace o un id.
		if (q.length < 2) { found = []; out.innerHTML = ''; status(hint); return }
		status('Searching…')
		t = setTimeout(async () => {
			try {
				const r = await api('GET', `${path}?q=${encodeURIComponent(q)}${y ? '&year=' + y : ''}`)
				if (n !== turn) return
				found = r
				out.innerHTML = r.map((x, i) => `<button class="res" data-i="${i}">${row(x)}</button>`).join('')
				status(r.length ? `${r.length} ${r.length === 1 ? 'result' : 'results'}${r.length > 1 ? ' · Enter picks the first one' : ''}` : y ? 'Nothing found, not even without the year.' : 'Nothing found. Try the original title, fewer words, or paste a link.')
			} catch (e) { if (n === turn) { found = []; out.innerHTML = ''; status(e.message, true) } }
		}, 300)
	}
	input.oninput = go
	year.oninput = () => { year.value = year.value.replace(/\D/g, '').slice(0, 4); if (!year.value.length || year.value.length === 4) go() }
	out.onclick = (e) => { const b = e.target.closest('[data-i]'); if (b) pick(found[+b.dataset.i]) }
	const res = () => [...out.querySelectorAll('.res')]
	p.addEventListener('keydown', (e) => {
		const all = res(), i = all.indexOf(document.activeElement), inField = e.target === input || e.target === year
		if (e.key === 'Enter' && inField) { e.preventDefault(); clearTimeout(t); if (found.length && all.length) pick(found[0]) }
		else if (e.key === 'ArrowDown' && (inField || i >= 0)) { e.preventDefault(); all[i + 1]?.focus() }
		else if (e.key === 'ArrowUp' && i >= 0) { e.preventDefault(); (all[i - 1] ?? input).focus() }
	})
	input.value = query
	input.focus()
	input.select()
	go()
}
// -- Lo que ya tienes, en las etiquetas del resultado.
const tags = (a) => (a.length ? `<span class="tags">${a.map((x) => `<span class="tag">${x}</span>`).join('')}</span>` : '')
$('openAdd').onclick = () => (S.kind === 'games' ? addGame() : addMovie())
function addMovie(query) {
	finder({
		title: 'Add movie', path: 'search', query,
		hint: 'Type a title. An IMDb id (tt0133093) or a TMDB or IMDb link also works.',
		credit: 'Data from TMDB. This product uses the TMDB API but is not endorsed or certified by TMDB.',
		row: (m) => {
			const own = movies.find((x) => x.tmdb === m.tmdb), n = own?.viewings.length
			return `${m.poster ? `<img alt="" loading="lazy" src="${E(img(m.poster, 'w154'))}">` : '<span class="noimg"></span>'}<span class="ri"><span class="rt"><b>${E(m.title)}</b>${m.year ? ` <span class="n">${m.year}</span>` : ''}</span>` +
				`${m.originalTitle && m.originalTitle !== m.title ? `<small>${E(m.originalTitle)}</small>` : ''}${m.overview ? `<span class="ov">${E(m.overview)}</span>` : ''}` +
				tags([n && (n > 1 ? `Watched ${n} times` : 'Watched'), own?.watchlist && 'On watchlist'].filter(Boolean)) + '</span>'
		},
		pick,
	})
}
// -- Se apuntó la que no era: sus visionados (con fecha y nota) y Pendientes pasan a la elegida.
function changeMovie(old) {
	finder({
		title: `Change “${old.title}” for…`, path: 'search', query: old.title,
		hint: 'Pick the right movie. Its watches, dates and ratings move to it. An IMDb id or a TMDB or IMDb link also works.',
		credit: 'Data from TMDB. This product uses the TMDB API but is not endorsed or certified by TMDB.',
		row: (m) => {
			const own = movies.find((x) => x.tmdb === m.tmdb), n = own?.viewings.length
			return `${m.poster ? `<img alt="" loading="lazy" src="${E(img(m.poster, 'w154'))}">` : '<span class="noimg"></span>'}<span class="ri"><span class="rt"><b>${E(m.title)}</b>${m.year ? ` <span class="n">${m.year}</span>` : ''}</span>` +
				`${m.originalTitle && m.originalTitle !== m.title ? `<small>${E(m.originalTitle)}</small>` : ''}${m.overview ? `<span class="ov">${E(m.overview)}</span>` : ''}` +
				tags([m.tmdb === old.tmdb && 'This one', m.tmdb !== old.tmdb && n && (n > 1 ? `Watched ${n} times` : 'Watched'), own?.watchlist && 'On watchlist'].filter(Boolean)) + '</span>'
		},
		pick: (m) => {
			if (m.tmdb === old.tmdb) return toast('That is the same movie')
			run(async () => {
				const r = await api('POST', 'movies/' + old.tmdb, { to: m.tmdb })
				$('box').close()
				current = m.tmdb
				await load()
				const now = movies.find((x) => x.tmdb === m.tmdb)
				if (now) detail(now)
				toast(`Changed to “${m.title}”`, { undo: async () => {
					await api('POST', 'movies/' + m.tmdb, { to: old.tmdb, uids: r.uids })
					if (r.watchlist) { await api('PATCH', 'movies/' + old.tmdb, { watchlist: true }); await api('PATCH', 'movies/' + m.tmdb, { watchlist: false }) }
					current = old.tmdb
					await load()
					const back = movies.find((x) => x.tmdb === old.tmdb)
					if (back) detail(back)
				} })
			})
		},
	})
}
function pick(m) {
	const own = movies.find((x) => x.tmdb === m.tmdb)
	if (own) { $('box').close(); return detail(own) }
	const p = box(`<h2>${E(m.title)} <span class="n">${m.year ?? ''}</span></h2><p>${E((m.overview ?? '').slice(0, 260))}</p><div class="acts"><button class="primary" data-a>Watched it</button><button class="ghost" data-b>Add to watchlist</button></div>`)
	p.querySelector('[data-a]').onclick = () => askViewing(m.title, { day: today(), rating: null }, (c) => api('POST', 'movies', { tmdb: m.tmdb, ...c }))
	p.querySelector('[data-b]').onclick = (e) => { e.target.disabled = true; run(async () => { try { await api('POST', 'movies', { tmdb: m.tmdb, watchlist: true }); $('box').close(); await load(); toast('Added to watchlist') } finally { e.target.disabled = false } }) }
}

// ── copias y exportar ──
function download(name, text, type) {
	const a = document.createElement('a')
	a.href = URL.createObjectURL(new Blob([text], { type }))
	a.download = name
	a.click()
	setTimeout(() => URL.revokeObjectURL(a.href), 60000)
}
async function settingsState() { setup = await api('GET', 'settings'); if (S.kind === 'games') draw() }
// -- Mientras el servidor trae fichas de IGDB se mira cada poco; al acabar, los juegos ya con sus portadas.
async function waitFill() {
	for (let i = 0; i < 60; i++) {
		await settingsState()
		if (!setup.filling) break
		await new Promise((r) => setTimeout(r, 2000))
	}
	await loadGames()
	if (setup.fillError) toast('IGDB: ' + setup.fillError, { err: true })
}
function openSettings() {
	const st = (on) => `<span class="${on ? 'okk' : 'miss'}">${on ? 'Set' : 'Missing'}</span>`
	const SHOW = { movies: ['Movie posters show', { imdb: 'IMDb rating', tmdb: 'TMDB rating', title: 'Title', year: 'Year', mine: 'My rating' }], games: ['Game covers show', { imdb: 'IGDB rating', title: 'Title', year: 'Year', mine: 'My rating' }] }
	const p = box(`<h2>Settings</h2>
	<section><h3>Keys</h3><p>They are kept on the server and never shown here again.</p>
	<form class="form" data-form="tmdb"><label class="full"><span>TMDb, for movies ${st(setup?.tmdb)}</span><input type="password" name="tmdbKey" autocomplete="off" required placeholder="${setup?.tmdb ? 'Only to change it' : 'API key or token'}"></label><div class="full"><button class="primary">Save</button></div></form>
	<form class="form" data-form="twitch" style="margin-top:16px"><span class="full lab"><span>Twitch, for games (IGDB) ${st(setup?.igdb)}</span></span><label>Client ID<input name="twitchId" autocomplete="off" required placeholder="${setup?.igdb ? 'Only to change it' : ''}"></label><label>Secret<input type="password" name="twitchSecret" autocomplete="off" required placeholder="${setup?.igdb ? 'Only to change it' : ''}"></label><div class="full"><button class="primary">Save</button></div></form></section>
	<section class="sect"><h3>Public page</h3><p>A read-only copy anyone can open without logging in: <a class="link" target="_blank" rel="noreferrer" href="${E(location.origin)}/public/">${E(location.origin)}/public/</a> (search engines are asked not to index it). Your text notes are never shown.</p>
	${[['enabled', 'Public page on'], ['movies', 'Show movies'], ['games', 'Show games'], ['ratings', 'Show my ratings']].map(([k, l]) => `<label class="check"><input type="checkbox" data-pub="${k}"${setup?.public?.[k] ? ' checked' : ''}>${l}</label>`).join('')}</section>
	<section class="sect"><h3>K-Movies</h3><p>${setup?.kmovies ? (setup.kmoviesAt ? 'Connected. Last sync: ' + E(new Date(setup.kmoviesAt).toLocaleString('en-GB')) + '.' : 'There is a key, but K-Movies has not synced yet.') : 'Not connected.'} In K-Movies, Settings → K-Log: address <b>${E(location.origin)}</b> and a sync key.</p><div class="acts"><button class="ghost" data-synckey>${setup?.kmovies ? 'New sync key…' : 'Create sync key'}</button></div><div data-keyout></div></section>
	${Object.entries(SHOW).map(([kind, [h, o]]) => `<section class="sect"><h3>${h}</h3>${Object.entries(o).map(([k, l]) => `<label class="check"><input type="checkbox" data-kind="${kind}" data-k="${k}"${S.per[kind].show[k] ? ' checked' : ''}>${l}</label>`).join('')}</section>`).join('')}
	<section class="sect"><h3>Import from Backloggd</h3><p>The JSON exported by the Toolkittd extension. Games already here are left alone.</p><div class="acts"><button class="ghost" data-pick="backloggd">Choose the JSON…</button></div></section>
	<section class="sect"><h3>Export to Letterboxd</h3><p>Your movies, as the CSV its importer takes. “Only new” leaves out what you already exported or what came from there.</p><div class="acts"><button class="primary" data-new>Only new</button><button class="ghost" data-all>Everything</button></div></section>
	<section class="sect"><h3>Backup</h3><p>Movies and games in one file. Restoring replaces everything (the current data is saved on the server first).</p><div class="acts"><button class="primary" data-backup>Download backup</button><button class="ghost" data-pick="restore">Restore…</button></div></section>
	<input type="file" accept=".json,application/json" hidden>`)
	for (const f of p.querySelectorAll('form')) f.onsubmit = (e) => {
		e.preventDefault()
		const b = e.submitter
		b.disabled = true
		run(async () => {
			try {
				await api('PATCH', 'settings', Object.fromEntries(new FormData(f)))
				await settingsState()
				openSettings()
				toast('Key saved')
				if (f.dataset.form === 'twitch') void run(waitFill)
			} finally { b.disabled = false }
		})
	}
	const newKey = async () => {
		const r = await api('PATCH', 'settings', { newSyncKey: true })
		setup = r
		const q = openSettings()
		q.querySelector('[data-keyout]').innerHTML = `<label class="lab" style="margin-top:12px">Copy it into K-Movies now: it will not be shown again<input readonly class="keybox" value="${E(r.syncKey)}"></label>`
		const box_ = q.querySelector('.keybox')
		box_.focus()
		box_.select()
		box_.scrollIntoView({ block: 'center' })
	}
	p.querySelector('[data-synckey]').onclick = () => (setup?.kmovies ? confirmBox('Create a new sync key?', 'K-Movies stops syncing until you enter the new key there.', 'Create', newKey) : run(newKey))
	p.onchange = (e) => {
		const k = e.target.dataset.k, pk = e.target.dataset.pub
		if (k) { S.per[e.target.dataset.kind].show[k] = e.target.checked; keep(); draw() }
		if (pk) run(async () => { setup = await api('PATCH', 'settings', { public: { [pk]: e.target.checked } }); toast(pk === 'enabled' ? (e.target.checked ? 'Public page on' : 'Public page off') : 'Saved') })
	}
	const letterboxd = (onlyNew) => run(async () => {
		const r = await api('POST', 'export', { onlyNew })
		if (!r.uids.length) return toast('Nothing new to export')
		download(`letterboxd-${today()}.csv`, r.csv, 'text/csv')
		await api('POST', 'exported', { uids: r.uids })
		toast(`${r.uids.length} watches exported`)
	})
	p.querySelector('[data-new]').onclick = () => letterboxd(true)
	p.querySelector('[data-all]').onclick = () => letterboxd(false)
	p.querySelector('[data-backup]').onclick = () => run(async () => download(`k-log-${today()}.json`, JSON.stringify(await api('GET', 'backup')), 'application/json'))
	const file = p.querySelector('input[type=file]')
	let mode = ''
	for (const b of p.querySelectorAll('[data-pick]')) b.onclick = () => { mode = b.dataset.pick; file.value = ''; file.click() }
	file.onchange = () => run(async () => {
		let data
		try { data = JSON.parse(await file.files[0].text()) } catch { throw new Error('That file is not JSON') }
		if (mode === 'backloggd') {
			const r = await api('POST', 'backloggd', { list: data })
			toast(`${r.added} games imported${r.skipped ? `; ${r.skipped} were already here` : ''}`)
			await loadGames()
			void run(waitFill)
		} else confirmBox('Restore this backup?', `Everything will be replaced by the backup${data.date ? ' from ' + fday(data.date.slice(0, 10)) : ''}.`, 'Restore', async () => {
			const r = await api('POST', 'restore', data)
			await Promise.all([load(), loadGames()])
			toast(`Restored ${r.movies} movies and ${r.games} games`)
		})
	})
	return p
}
$('openSettings').onclick = () => openSettings()

// ── controles ──
let typing
$('q').oninput = () => { clearTimeout(typing); typing = setTimeout(draw, 120) }
// -- Teclado, como en K-Movies: Esc borra (y si ya está vacío, sale); flecha abajo o Intro, al primero de la lista.
$('q').addEventListener('keydown', (e) => {
	if (e.key === 'Escape') { e.preventDefault(); if ($('q').value) { $('q').value = ''; clearTimeout(typing); draw() } else $('q').blur() }
	else if (e.key === 'ArrowDown' || e.key === 'Enter') {
		clearTimeout(typing)
		draw()
		const first = $('out').querySelector('.c, .row')
		if (first) { e.preventDefault(); first.focus(); first.scrollIntoView({ block: 'nearest' }) }
	}
})
// -- «/» lleva a la búsqueda desde cualquier sitio (menos escribiendo en otro campo o con un diálogo abierto).
document.addEventListener('keydown', (e) => {
	if (e.key !== '/' || e.ctrlKey || e.metaKey || e.altKey || document.querySelector('dialog[open]') || e.target.closest?.('input, select, textarea, [contenteditable]')) return
	e.preventDefault()
	$('q').focus()
	$('q').select()
})
// -- Flechas por los pósters o por el diario: arriba y abajo van a la fila de al lado, a lo que quede más cerca en horizontal.
$('out').addEventListener('keydown', (e) => {
	if (!e.key.startsWith('Arrow')) return
	const all = [...$('out').querySelectorAll('.c, .row')], i = all.indexOf(document.activeElement)
	if (i < 0) return
	e.preventDefault()
	let next
	if (e.key === 'ArrowLeft') next = all[i - 1]
	else if (e.key === 'ArrowRight') next = all[i + 1]
	else {
		const down = e.key === 'ArrowDown', r = all[i].getBoundingClientRect(), box = all.map((b) => b.getBoundingClientRect())
		const tops = box.map((b) => b.top).filter((t) => (down ? t > r.top + 4 : t < r.top - 4))
		const row = down ? Math.min(...tops) : Math.max(...tops)
		next = all.filter((b, k) => box[k].top === row).sort((a, b) => Math.abs(a.getBoundingClientRect().left - r.left) - Math.abs(b.getBoundingClientRect().left - r.left))[0]
		if (!next && !down) next = $('q')
	}
	if (next) { next.focus(); if (next !== $('q')) next.scrollIntoView({ block: 'nearest' }) }
})
$('tabs').onclick = (e) => { const b = e.target.closest('button'); if (b) { if (S.kind === 'games') S.gtab = b.dataset.tab; else { S.tab = b.dataset.tab; F = {} } keep(); drawFilters(); draw() } }
// -- Al cambiar entre películas y juegos, cada uno vuelve como se dejó: filtros, búsqueda y por dónde ibas.
const left = {}
$('kinds').onclick = (e) => {
	const b = e.target.closest('button')
	if (!b || S.kind === b.dataset.kind) return
	left[S.kind] = { F, q: $('q').value, y: scrollY }
	S.kind = b.dataset.kind
	const was = left[S.kind] ?? { F: {}, q: '', y: 0 }
	F = was.F; $('q').value = was.q
	keep(); drawFilters(); draw(); scrollTo(0, was.y)
}
$('views').onclick = (e) => { const b = e.target.closest('button'); if (b) { S.view = b.dataset.view; keep(); draw() } }
$('sort').onchange = (e) => { const [k, d] = S.kind === 'games' ? ['gsort', 'gdesc'] : ['sort', 'desc']; S[k] = e.target.value; S[d] = !['title', 'name'].includes(S[k]); keep(); draw() }
$('dir').onclick = () => { const d = S.kind === 'games' ? 'gdesc' : 'desc'; S[d] = !S[d]; keep(); draw() }
$('size').oninput = (e) => { S.sizes[S.view] = +e.target.value; keep(); size() }
$('toggleFilters').onclick = () => { const f = $('filters'); f.hidden = !f.hidden; $('toggleFilters').setAttribute('aria-expanded', String(!f.hidden)); if (!f.hidden) drawFilters() }
$('clear').onclick = () => { F = {}; $('q').value = ''; drawFilters(); draw() }
$('filters').onsubmit = (e) => e.preventDefault()
$('filters').onchange = (e) => {
	const { f } = e.target.dataset
	if (!f) return
	const v = e.target.value.trim()
	F[f] = v === '' ? undefined : 'num' in e.target.dataset ? Number(v) : v
	draw()
}
$('filters').onclick = (e) => {
	const g = e.target.closest('[data-genre]')?.dataset.genre
	if (!g) return
	F.genres = F.genres?.includes(g) ? F.genres.filter((x) => x !== g) : [...(F.genres ?? []), g]
	drawFilters()
	draw()
}
// -- Sin nada propio que encaje: el mismo texto, a buscarlo fuera para añadirlo.
const lookOut = (site) => ($('q').value.trim() ? `<br><button class="link priv" data-lookout>Search ${site} for “${E($('q').value.trim())}”</button>` : '')
$('out').onclick = (e) => {
	if (e.target.closest('[data-lookout]')) return S.kind === 'games' ? addGame() : addMovie()
	const go = e.target.closest('[data-go]'), c = e.target.closest('[data-id]')
	const gc = e.target.closest('[data-g]')
	if (gc) gameDetail(games.find((g) => g.igdb === +gc.dataset.g))
	else if (c) detail(movies.find((m) => m.tmdb === +c.dataset.id))
	else if (go) {
		const { go: k, v } = go.dataset
		if (k === 'status') S.gtab = v
		else if (k === 'mine') F.mine0 = F.mine1 = +v
		else if (k === 'genre') F.genres = [v]
		else if (k === 'decade') { F.year0 = +v; F.year1 = +v + 9 }
		else F[k] = v
		S.view = 'grid'
		keep()
		drawFilters()
		draw()
		scrollTo(0, 0)
	}
}
for (const id of ['detail', 'box']) {
	$(id).addEventListener('click', (e) => { if (e.target === $(id) || e.target.closest('[data-close]')) $(id).close() })
	$(id).addEventListener('close', () => { if ($(id).contains($('toasts'))) (document.querySelector('dialog[open]') ?? document.body).append($('toasts')) })
}
// Al volver a la pestaña, lo que haya cambiado en otro sitio.
let seenAt = Date.now()
document.addEventListener('visibilitychange', () => { if (!document.hidden && Date.now() - seenAt > 60000) { seenAt = Date.now(); run(async () => { await Promise.all([load(), loadGames()]) }) } })
// -- Cuando games.js ya está cargado (los dos van con defer).
document.addEventListener('DOMContentLoaded', () => run(async () => {
	if (PUB) {
		const v = await api('GET', 'public')
		document.body.classList.add('pub')
		document.body.classList.toggle('norate', !v.ratings)
		// -- Si solo se enseña una de las dos, sin selector.
		if (!v.movies || !v.games) { $('kinds').hidden = true; S.kind = v.movies ? 'movies' : 'games' }
	}
	await Promise.all([load(), loadGames()])
	drawFilters()
	if (!PUB) await settingsState()
}))
