'use strict'
// Juegos: lo mismo que app.js hace con las películas (comparten la barra, los filtros, los diálogos y los avisos).
let games = [], platformNames = {}
const STATUS = { playing: ['Jugando', '#5aa9ff'], done: ['Pasado', '#5fd38d'], endless: ['Sin final', '#b99cff'], shelved: ['Aparcado', '#f5b324'], dropped: ['Abandonado', '#ff7b7b'], played: ['Probado', '#b8b3aa'], backlog: ['Pendiente', '#4fd0d0'], wish: ['Deseado', '#ff9ecb'] }
const RESULTS = ['playing', 'done', 'endless', 'shelved', 'dropped', 'played']
const GSORTS = [['added', 'Añadidos hace poco'], ['last', 'Jugados hace poco'], ['name', 'Título'], ['releaseDate', 'Lanzamiento'], ['rating', 'Mi nota'], ['igdbRating', 'Nota IGDB'], ['hours', 'Horas']]
const cover = (g, size = 't_cover_big') => (g.cover ? `img/${size}/${g.cover}.jpg` : '')
const plat = (id) => platformNames[id] ?? `Plataforma ${id}`
const dot = (s) => `<i class="dot" style="background:${STATUS[s][1]}"></i>`
const hrsTxt = (h) => h.toLocaleString('es', { maximumFractionDigits: 1 }) + ' h'
const fold = (s) => s.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase()
const gcover = (g) => (g.cover ? `<img loading="lazy" alt="" src="${E(cover(g))}">` : `<span class="ph">${E(g.name)}</span>`)

async function loadGames() {
	const r = await api('GET', 'games')
	platformNames = r.platforms
	games = r.games
	for (const g of games) {
		g.hours = g.plays.reduce((n, p) => n + (p.hours ?? 0), 0) || null
		g.last = g.plays.map((p) => p.finished ?? p.started).filter(Boolean).sort().at(-1) ?? ''
		g.plats = [...new Set(g.plays.flatMap((p) => [p.platform, p.playedOn]).filter(Boolean))]
		g.text = fold([g.name, ...g.companies].join('\n'))
	}
	if (S.kind === 'games') draw()
	if (curGame && $('detail').open) { const g = games.find((x) => x.igdb === curGame); g ? gameDetail(g) : $('detail').close() }
}

// ── lista ──
const gameValue = (g) => (S.gsort === 'added' ? g.addedAt : S.gsort === 'last' ? g.last : g[S.gsort])
function gameList() {
	const q = fold($('q').value.trim())
	return games.filter((g) => (!S.gtab || g.status === S.gtab) && (!q || g.text.includes(q)) && (F.genres ?? []).every((x) => g.genres.includes(x)) &&
		(!F.platform || g.plats.includes(+F.platform)) && (!F.full || g.plays.some((p) => p.full)) && (!F.rated || (F.rated === 'yes') === (g.rating != null)) &&
		inRange(g.year, F.year0, F.year1) && inRange(g.rating, F.mine0, F.mine1) && inRange(g.igdbRating, F.igdb0, F.igdb1) && inRange(g.hours, F.h0, F.h1))
		.sort((a, b) => {
			const x = gameValue(a), y = gameValue(b)
			if (x == null || x === '') return y == null || y === '' ? 0 : 1
			if (y == null || y === '') return -1
			const r = typeof x === 'string' ? x.localeCompare(y, 'es', { numeric: true }) : x - y
			return (S.gdesc ? -r : r) || a.name.localeCompare(b.name, 'es')
		})
}
function drawGameFilters() {
	const sel = (k, label, opts, name = (x) => x) => `<label>${label}<select data-f="${k}"><option value="">Todos</option>${opts.map(([v, n]) => `<option value="${E(v)}"${String(F[k]) === String(v) ? ' selected' : ''}>${E(name(v))}${n ? ` (${n})` : ''}</option>`).join('')}</select></label>`
	const pair = (k, label, step) => `<div class="lab">${label}<div class="pair">${['0', '1'].map((i) => `<input type="number" step="${step}" min="0" data-f="${k + i}" data-num aria-label="${label}, ${i === '0' ? 'desde' : 'hasta'}" placeholder="${i === '0' ? 'Desde' : 'Hasta'}" value="${F[k + i] ?? ''}">`).join('')}</div></div>`
	$('filters').innerHTML = `<div class="lab full">Géneros<div class="chips">${byCount(games.flatMap((g) => g.genres)).map(([g, n]) => `<button type="button" class="chip${F.genres?.includes(g) ? ' on' : ''}" aria-pressed="${!!F.genres?.includes(g)}" data-genre="${E(g)}">${E(g)} <span class="n">${n}</span></button>`).join('') || '<span class="n">Llegan con los datos de IGDB.</span>'}</div></div>` +
		sel('platform', 'Plataforma', byCount(games.flatMap((g) => g.plats)), plat) + sel('rated', 'Mi nota', [['yes'], ['no']], (v) => (v === 'yes' ? 'Con nota' : 'Sin nota')) +
		sel('full', 'Al 100 %', [['yes']], () => 'Solo al 100 %') + pair('year', 'Año de lanzamiento', 1) + pair('mine', 'Mi nota, en estrellas', 0.5) + pair('igdb', 'Nota IGDB (0–100)', 1) + pair('h', 'Horas', 1)
}
function gameCard(g) {
	const w = S.show, st = STATUS[g.status]
	return `<button class="c" data-g="${g.igdb}" aria-label="${E(g.name)}"><div class="im">${gcover(g)}${w.imdb && g.igdbRating ? `<span class="imdb igdb" title="Nota de IGDB"><i>IGDB</i>${num(g.igdbRating / 10)}</span>` : ''}<i class="sdot" title="${st[0]}" style="background:${st[1]}"></i></div>${w.title ? `<div class="t">${E(g.name)}</div>` : ''}<div class="s"><span>${st[0]}${w.year && g.year ? ' · ' + g.year : ''}</span>${w.mine && g.rating ? `<span class="st">★${String(g.rating).replace('.', ',')}</span>` : ''}</div></button>`
}
function gameDiary(L) {
	const ev = L.flatMap((g) => g.plays.filter((p) => p.finished || p.started).map((p) => ({ g, p, day: p.finished ?? p.started })))
	if (!ev.length) return '<p class="empty">Aquí salen las partidas con fecha. Las que vinieron de Backloggd no la traen: se la puedes poner al editar la partida.</p>'
	ev.sort((a, b) => b.day.localeCompare(a.day))
	let month = '', h = ''
	for (const e of ev) {
		if (e.day.slice(0, 7) !== month) { month = e.day.slice(0, 7); h += `<h2 class="mon">${E(new Date(month + '-15T12:00').toLocaleDateString('es', { month: 'long', year: 'numeric' }))}</h2>` }
		h += `<button class="row" data-g="${e.g.igdb}"><span class="day">${+e.day.slice(8)}</span>${e.g.cover ? `<img loading="lazy" alt="" src="${E(cover(e.g))}">` : '<span class="noimg"></span>'}<span class="tt">${E(e.g.name)}<small>${[STATUS[e.p.result][0], e.p.platform && plat(e.p.platform), e.p.hours && hrsTxt(e.p.hours), !e.p.finished && 'empezado'].filter(Boolean).map(E).join(' · ')}</small></span>${starText(e.g.rating)}</button>`
	}
	return h
}
function gameStats(L) {
	const bars = (title, a, go, label = (x) => x) => { const mx = Math.max(1, ...a.map((x) => x[1])); return a.length ? `<section><h3>${title}</h3>${a.map(([k, v]) => `<button class="br" data-go="${go}" data-v="${E(k)}"><span>${E(label(k))}</span><i style="width:${(v / mx) * 100}%"></i><span class="n">${v}</span></button>`).join('')}</section>` : '' }
	const h = L.reduce((n, g) => n + (g.hours ?? 0), 0), rated = L.filter((g) => g.rating)
	return `<div class="stats"><div class="totals"><div><b>${L.length}</b><span>juegos</span></div><div><b>${L.filter((g) => g.status === 'done').length}</b><span>pasados</span></div>${h ? `<div><b>${Math.round(h).toLocaleString('es')} h</b><span>jugadas</span></div>` : ''}${rated.length ? `<div><b>${num(rated.reduce((n, g) => n + g.rating, 0) / rated.length)}</b><span>mi nota media</span></div>` : ''}</div>` +
		bars('Por estado', Object.keys(STATUS).map((k) => [k, L.filter((g) => g.status === k).length]).filter((x) => x[1]), 'status', (k) => STATUS[k][0]) +
		bars('Mis notas', tally(L.map((g) => g.rating)).sort((a, b) => b[0] - a[0]), 'mine', (r) => '★'.repeat(Math.floor(r)) + (r % 1 ? '½' : '')) +
		bars('Plataformas', byCount(L.flatMap((g) => g.plats)).slice(0, 10), 'platform', plat) + bars('Géneros', byCount(L.flatMap((g) => g.genres)).slice(0, 10), 'genre') +
		bars('Décadas de lanzamiento', tally(L.map((g) => g.year && Math.floor(g.year / 10) * 10)).sort((a, b) => a[0] - b[0]), 'decade') + '</div>'
}
function drawGames() {
	$('tabs').innerHTML = [['', 'Todos', null], ...Object.entries(STATUS).map(([k, v]) => [k, v[0], v[1]])].map(([k, l, c]) => `<button class="chip${S.gtab === k ? ' on' : ''}" data-tab="${k}">${c ? `<i class="dot" style="background:${c}"></i>` : ''}${l} <span class="n">${k ? games.filter((g) => g.status === k).length : games.length}</span></button>`).join('')
	const waiting = games.filter((g) => g.fetched === 0).length, lost = games.filter((g) => g.fetched === 2).length
	$('notice').hidden = !setup || (!waiting && !lost)
	if (setup) $('notice').innerHTML = waiting ? (setup.filling ? `Trayendo de IGDB las portadas y los datos de ${waiting} juegos…` : setup.igdb ? `Faltan los datos de IGDB de ${waiting} juegos${setup.fillError ? ': ' + E(setup.fillError) : ''}.` : `Faltan las portadas y los datos de ${waiting} juegos: pon la clave de Twitch en <button class="link" data-settings>Ajustes</button>.`)
		: `${lost} ${lost === 1 ? 'juego no está' : 'juegos no están'} en IGDB con ese nombre.`
	$('sort').innerHTML = GSORTS.map(([k, l]) => `<option value="${k}"${S.gsort === k ? ' selected' : ''}>${l}</option>`).join('')
	$('dir').textContent = S.gdesc ? '↓' : '↑'
	$('dir').title = S.gdesc ? 'De mayor a menor' : 'De menor a mayor'
	const n = countF(), L = gameList()
	$('nFilters').textContent = n || ''
	$('toggleFilters').classList.toggle('on', n > 0)
	$('clear').hidden = !n && !$('q').value
	$('count').textContent = `${L.length} ${L.length === 1 ? 'juego' : 'juegos'}`
	$('sort').hidden = $('dir').hidden = S.view !== 'grid'
	$('out').innerHTML = !L.length ? `<p class="empty">${n || $('q').value || S.gtab ? 'Ningún juego con esos filtros.' : 'Todavía no hay juegos. Añádelos con + o impórtalos de Backloggd en Ajustes.'}</p>`
		: S.view === 'grid' ? `<div class="grid">${L.map(gameCard).join('')}</div>` : S.view === 'diary' ? gameDiary(L) : gameStats(L)
}
$('notice').onclick = (e) => { if (e.target.closest('[data-settings]')) openSettings() }

// ── ficha ──
function playText(p) {
	const when = p.started && p.finished ? `${fday(p.started)} – ${fday(p.finished)}` : p.finished ? fday(p.finished) : p.started ? 'desde ' + fday(p.started) : ''
	return [p.platform && plat(p.platform), p.playedOn && 'jugado en ' + plat(p.playedOn), when, p.hours && hrsTxt(p.hours)].filter(Boolean).join(' · ')
}
function gameDetail(g) {
	curGame = g.igdb
	current = null
	const d = $('detail')
	d.innerHTML = `<button class="x" data-close aria-label="Cerrar">×</button><div class="hero"${g.art ? ` style="background-image:url('img/t_720p/${E(g.art)}.jpg')"` : ''}><div></div></div><div class="dt"><div class="im">${gcover(g)}</div><div><h2>${E(g.name)}</h2><div class="n">${[g.year, g.companies.slice(0, 2).join(', '), g.igdbRating && 'IGDB ' + num(g.igdbRating / 10), g.hours && hrsTxt(g.hours)].filter(Boolean).map(E).join(' · ')}</div>
	${g.summary ? `<p>${E(g.summary)}</p>` : ''}${g.genres.length ? `<p class="n">${E(g.genres.join(', '))}</p>` : ''}
	<h3>Estado</h3><div class="chips">${Object.entries(STATUS).map(([k, v]) => `<button class="chip${g.status === k ? ' on' : ''}" aria-pressed="${g.status === k}" data-status="${k}">${dot(k)}${v[0]}</button>`).join('')}</div>
	<h3>Mi nota</h3><span data-stars></span>
	<h3>Partidas</h3>${g.plays.length ? g.plays.map((p) => `<div class="lg"><span class="w">${dot(p.result)} ${STATUS[p.result][0]}${p.full ? ' · 100 %' : ''} <small>${E(playText(p))}</small></span><button class="link" data-pedit="${p.uid}">Editar</button><button class="link danger" data-pdel="${p.uid}">Borrar</button></div>`).join('') : '<p class="n">Ninguna todavía.</p>'}
	<h3>Notas</h3><textarea data-note rows="3" maxlength="20000" placeholder="Lo que quieras apuntar" aria-label="Notas">${E(g.note)}</textarea>
	<div class="acts"><button class="primary" data-play>Añadir partida</button>${g.slug ? `<a class="ghost" style="color:inherit;text-decoration:none" target="_blank" rel="noreferrer" href="https://www.igdb.com/games/${E(g.slug)}">IGDB</a>` : ''}<button class="ghost danger" data-gremove>Quitar juego</button></div></div></div>`
	const stars = starInput(g.rating)
	d.querySelector('[data-stars]').replaceWith(stars)
	stars.addEventListener('click', (e) => { if (e.target.closest('button')) run(async () => { await api('PATCH', 'games/' + g.igdb, { rating: stars.value }); await loadGames() }) })
	d.querySelector('[data-note]').onchange = (e) => run(async () => { await api('PATCH', 'games/' + g.igdb, { note: e.target.value }); toast('Notas guardadas'); await loadGames() })
	if (!d.open) d.showModal()
}
function platformOptions(g, value, none) {
	const mine = g.platforms.filter((id) => platformNames[id]), rest = Object.keys(platformNames).map(Number).filter((id) => !mine.includes(id)).sort((a, b) => plat(a).localeCompare(plat(b), 'es'))
	const o = (id) => `<option value="${id}"${id === value ? ' selected' : ''}>${E(plat(id))}</option>`
	return `<option value="">${none}</option>${mine.length ? `<optgroup label="De este juego">${mine.map(o).join('')}</optgroup>` : ''}<optgroup label="Todas">${rest.map(o).join('')}</optgroup>`
}
function playForm(g, p) {
	const v = p ?? { result: RESULTS.includes(g.status) ? g.status : 'done', platform: g.plays[0]?.platform ?? (g.platforms.includes(6) ? 6 : g.platforms[0] ?? null), playedOn: null, started: '', finished: today(), hours: null, full: false }
	const box_ = box(`<h2>${E(g.name)}</h2><form class="form">
		<label>Resultado<select name="result">${RESULTS.map((k) => `<option value="${k}"${v.result === k ? ' selected' : ''}>${STATUS[k][0]}</option>`).join('')}</select></label>
		<label>Horas<input type="number" name="hours" min="0" step="0.5" value="${v.hours ?? ''}"></label>
		<label>Plataforma<select name="platform">${platformOptions(g, v.platform, 'Sin decir')}</select></label>
		<label>Jugado en (si fue otra)<select name="playedOn">${platformOptions(g, v.playedOn, 'La misma')}</select></label>
		<label>Empezado<input type="date" name="started" max="${today()}" value="${v.started ?? ''}"></label>
		<label>Terminado o última vez<input type="date" name="finished" max="${today()}" value="${v.finished ?? ''}"></label>
		<label class="check full"><input type="checkbox" name="full"${v.full ? ' checked' : ''}>Al 100 %</label>
		<div class="full"><button class="primary">Guardar</button></div></form>`)
	const f = box_.querySelector('form')
	f.onsubmit = (e) => {
		e.preventDefault()
		const b = e.submitter, x = new FormData(f), n = (k) => (x.get(k) ? Number(x.get(k)) : null), s = (k) => x.get(k) || null
		const data = { result: x.get('result'), platform: n('platform'), playedOn: n('playedOn'), started: s('started'), finished: s('finished'), hours: n('hours'), full: x.get('full') === 'on' }
		b.disabled = true
		run(async () => { try { await (p ? api('PATCH', 'plays/' + p.uid, data) : api('POST', `games/${g.igdb}/plays`, data)); $('box').close(); await loadGames() } finally { b.disabled = false } })
	}
}
$('detail').addEventListener('click', (e) => {
	const g = games.find((x) => x.igdb === curGame), b = e.target.closest('button')
	if (!g || !b) return
	const p = g.plays.find((x) => x.uid === (b.dataset.pedit ?? b.dataset.pdel))
	if (b.dataset.status) run(async () => { await api('PATCH', 'games/' + g.igdb, { status: b.dataset.status }); await loadGames() })
	else if (b.dataset.pedit) playForm(g, p)
	else if (b.dataset.pdel) confirmBox('¿Borrar esta partida?', `${g.name}: ${STATUS[p.result][0].toLowerCase()}.`, 'Borrar', async () => {
		await api('DELETE', 'plays/' + p.uid)
		await loadGames()
		toast('Partida borrada', { undo: async () => { await api('POST', 'plays/' + p.uid); await loadGames() } })
	})
	else if ('play' in b.dataset) playForm(g, null)
	else if ('gremove' in b.dataset) confirmBox('¿Quitar el juego?', `Se quita «${g.name}» con sus partidas.`, 'Quitar', async () => {
		await api('DELETE', 'games/' + g.igdb)
		$('detail').close()
		await loadGames()
		toast('Juego quitado', { undo: async () => { await api('POST', 'games/' + g.igdb); await loadGames() } })
	})
})

// ── añadir ──
function addGame() {
	const p = box('<h2>Añadir juego</h2><input type="search" placeholder="Título" aria-label="Título" style="width:100%" autocomplete="off"><div data-res style="margin-top:10px;min-height:120px"></div><p class="n" style="font-size:12px;margin:10px 0 0">Datos de IGDB.com</p>')
	const input = p.querySelector('input'), out = p.querySelector('[data-res]')
	let t, turn = 0
	input.focus()
	input.oninput = () => {
		clearTimeout(t)
		const n = ++turn
		t = setTimeout(() => run(async () => {
			const r = await api('GET', 'gamesearch?q=' + encodeURIComponent(input.value))
			if (n !== turn) return
			out.innerHTML = r.map((g) => { const own = games.find((x) => x.igdb === g.igdb); return `<button class="res" data-n="${g.igdb}">${g.cover ? `<img alt="" src="img/t_cover_small/${E(g.cover)}.jpg">` : '<span class="noimg"></span>'}<span>${E(g.name)}<small>${[g.year, g.companies[0], own && STATUS[own.status][0]].filter(Boolean).map(E).join(' · ')}</small></span></button>` }).join('') || (input.value.trim() ? '<p>No hay resultados.</p>' : '')
			for (const b of out.querySelectorAll('button')) b.onclick = () => pickGame(r.find((g) => g.igdb === +b.dataset.n))
		}), 350)
	}
}
function pickGame(g) {
	const own = games.find((x) => x.igdb === g.igdb)
	if (own) { $('box').close(); return gameDetail(own) }
	let status = 'done'
	const p = box(`<h2>${E(g.name)} <span class="n">${g.year ?? ''}</span></h2><div class="chips" data-st>${Object.entries(STATUS).map(([k, v]) => `<button type="button" class="chip${k === status ? ' on' : ''}" data-s="${k}">${dot(k)}${v[0]}</button>`).join('')}</div>
		<div class="fl"><span data-stars></span><label class="lab" data-when>Terminado o última vez <input type="date" max="${today()}" value="${today()}"></label></div><button class="primary" data-save>Añadir</button>`)
	const stars = starInput(null), when = p.querySelector('[data-when]')
	p.querySelector('[data-stars]').replaceWith(stars)
	p.querySelector('[data-st]').onclick = (e) => {
		const b = e.target.closest('[data-s]')
		if (!b) return
		status = b.dataset.s
		for (const x of p.querySelectorAll('[data-s]')) x.classList.toggle('on', x === b)
		when.hidden = !RESULTS.includes(status)
	}
	p.querySelector('[data-save]').onclick = (e) => {
		e.target.disabled = true
		run(async () => {
			try {
				await api('POST', 'games', { igdb: g.igdb, status, rating: stars.value })
				const day = when.querySelector('input').value
				if (RESULTS.includes(status)) await api('POST', `games/${g.igdb}/plays`, { result: status, finished: day || null, platform: g.platforms.includes(6) ? 6 : g.platforms[0] ?? null })
				$('box').close()
				await loadGames()
				gameDetail(games.find((x) => x.igdb === g.igdb))
			} finally { e.target.disabled = false }
		})
	}
}
