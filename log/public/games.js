'use strict'
// Juegos: lo mismo que app.js hace con las películas (comparten la barra, los filtros, los diálogos y los avisos).
let games = [], platformNames = {}
const STATUS = { playing: ['Playing', '#5aa9ff'], done: ['Completed', '#5fd38d'], endless: ['Retired', '#b99cff'], shelved: ['Shelved', '#f5b324'], dropped: ['Abandoned', '#ff7b7b'], played: ['Played', '#b8b3aa'], backlog: ['Backlog', '#4fd0d0'], wish: ['Wishlist', '#ff9ecb'] }
const RESULTS = ['playing', 'done', 'endless', 'shelved', 'dropped', 'played']
const GSORTS = [['last', 'Recently played'], ['name', 'Title'], ['releaseDate', 'Release date'], ['rating', 'My rating'], ['igdbRating', 'IGDB rating'], ['hours', 'Hours']]
const cover = (g, size = 't_cover_big') => (g.cover ? `img/${size}/${g.cover}.jpg` : '')
const plat = (id) => platformNames[id] ?? `Platform ${id}`
const dot = (s) => `<i class="dot" style="background:${STATUS[s][1]}"></i>`
const hrsTxt = (h) => h.toLocaleString('en-GB', { maximumFractionDigits: 1 }) + ' h'
const gcover = (g) => (g.cover ? `<img decoding="async" alt="" src="${E(cover(g))}">` : `<span class="ph">${E(g.name)}</span>`)

async function loadGames() {
	const r = await api('GET', 'games')
	platformNames = r.platforms
	games = r.games
	for (const g of games) {
		g.hours = g.plays.reduce((n, p) => n + (p.hours ?? 0), 0) || null
		// -- La última partida con fecha; si no hay ninguna (las de Backloggd vienen sin fechas), el día que se apuntó.
		g.played = g.plays.map((p) => p.finished ?? p.started).filter(Boolean).sort().at(-1) ?? ''
		g.last = g.played || (g.addedAt ?? '').slice(0, 10)
		g.lastKey = g.last + '|' + (g.addedAt ?? '')
		g.plats = [...new Set(g.plays.flatMap((p) => [p.platform, p.playedOn]).filter(Boolean))]
		g.text = searchText([g.name, g.year, ...g.companies, ...g.plats.map(plat)])
	}
	if (S.kind === 'games') draw()
	if (curGame && $('detail').open) { const g = games.find((x) => x.igdb === curGame); g ? gameDetail(g) : $('detail').close() }
}

// ── lista ──
const gameValue = (g) => (S.gsort === 'last' ? g.lastKey : g[S.gsort])
function gameList() {
	const q = finds($('q').value)
	return games.filter((g) => (!S.gtab || g.status === S.gtab) && q(g.text) && (F.genres ?? []).every((x) => g.genres.includes(x)) &&
		(!F.platform || g.plats.includes(+F.platform)) && (!F.full || g.plays.some((p) => p.full)) && (!F.rated || (F.rated === 'yes') === (g.rating != null)) &&
		inRange(g.year, F.year0, F.year1) && inRange(g.rating, F.mine0, F.mine1) && inRange(g.igdbRating, F.igdb0, F.igdb1) && inRange(g.hours, F.h0, F.h1))
		.sort((a, b) => {
			const x = gameValue(a), y = gameValue(b)
			if (x == null || x === '') return y == null || y === '' ? 0 : 1
			if (y == null || y === '') return -1
			const r = typeof x === 'string' ? x.localeCompare(y, 'en-GB', { numeric: true }) : x - y
			return (S.gdesc ? -r : r) || a.name.localeCompare(b.name, 'en-GB')
		})
}
function drawGameFilters() {
	const sel = (k, label, opts, name = (x) => x) => `<label>${label}<select data-f="${k}"><option value="">Any</option>${opts.map(([v, n]) => `<option value="${E(v)}"${String(F[k]) === String(v) ? ' selected' : ''}>${E(name(v))}${n ? ` (${n})` : ''}</option>`).join('')}</select></label>`
	const pair = (k, label, step) => `<div class="lab">${label}<div class="pair">${['0', '1'].map((i) => `<input type="number" step="${step}" min="0" data-f="${k + i}" data-num aria-label="${label}, ${i === '0' ? 'from' : 'to'}" placeholder="${i === '0' ? 'From' : 'To'}" value="${F[k + i] ?? ''}">`).join('')}</div></div>`
	$('filters').innerHTML = `<div class="lab full">Genres<div class="chips">${byCount(games.flatMap((g) => g.genres)).map(([g, n]) => `<button type="button" class="chip${F.genres?.includes(g) ? ' on' : ''}" aria-pressed="${!!F.genres?.includes(g)}" data-genre="${E(g)}">${E(g)} <span class="n">${n}</span></button>`).join('') || '<span class="n">They come with the IGDB data.</span>'}</div></div>` +
		sel('platform', 'Platform', byCount(games.flatMap((g) => g.plats)), plat) + sel('rated', 'My rating', [['yes'], ['no']], (v) => (v === 'yes' ? 'Rated' : 'Not rated')) +
		sel('full', '100%', [['yes']], () => 'Only 100%') + pair('year', 'Release year', 1) + pair('mine', 'My rating (stars)', 0.5) + pair('igdb', 'IGDB rating (0–100)', 1) + pair('h', 'Hours', 1)
}
function gameCard(g) {
	// -- Como las películas: nota de IGDB y año en la portada; debajo el estado (o, ordenando por fecha, la de la última partida o la de alta) y mi nota.
	const w = S.show, st = STATUS[g.status], when = S.gsort === 'last' && g.last ? fday(g.last) : ''
	return `<button class="c" data-g="${g.igdb}" aria-label="${E(g.name)}"><div class="im">${gcover(g)}${w.imdb && g.igdbRating ? `<span class="imdb igdb" title="IGDB rating"><i>IGDB</i>${num(g.igdbRating / 10)}</span>` : ''}${w.year && g.year ? `<span class="pyr" title="Year">${g.year}</span>` : ''}<i class="sdot" title="${st[0]}" style="background:${st[1]}"></i></div>${w.title ? `<div class="t">${E(g.name)}</div>` : ''}<div class="s"><span${when ? ` title="${g.played ? 'Last played' : 'Added'}"` : ''}>${when || st[0]}</span>${w.mine && g.rating ? `<span class="st">★${String(g.rating)}</span>` : ''}</div></button>`
}
function gameDiary(L) {
	const ev = L.flatMap((g) => g.plays.filter((p) => p.finished || p.started).map((p) => ({ g, p, day: p.finished ?? p.started })))
	if (!ev.length) return '<p class="empty">Playthroughs with a date show up here. The ones from Backloggd came without dates: you can add one by editing the playthrough.</p>'
	ev.sort((a, b) => b.day.localeCompare(a.day))
	let month = '', h = ''
	for (const e of ev) {
		if (e.day.slice(0, 7) !== month) { month = e.day.slice(0, 7); h += `<h2 class="mon">${E(new Date(month + '-15T12:00').toLocaleDateString('en-GB', { month: 'long', year: 'numeric' }))}</h2>` }
		h += `<button class="row" data-g="${e.g.igdb}"><span class="day">${+e.day.slice(8)}</span>${e.g.cover ? `<img decoding="async" alt="" src="${E(cover(e.g))}">` : '<span class="noimg"></span>'}<span class="tt">${E(e.g.name)}<small>${[STATUS[e.p.result][0], e.p.platform && plat(e.p.platform), e.p.hours && hrsTxt(e.p.hours), !e.p.finished && 'started'].filter(Boolean).map(E).join(' · ')}</small></span>${starText(e.g.rating)}</button>`
	}
	return h
}
function gameStats(L) {
	const bars = (title, a, go, label = (x) => x) => { const mx = Math.max(1, ...a.map((x) => x[1])); return a.length ? `<section><h3>${title}</h3>${a.map(([k, v]) => `<button class="br" data-go="${go}" data-v="${E(k)}"><span>${E(label(k))}</span><i style="width:${(v / mx) * 100}%"></i><span class="n">${v}</span></button>`).join('')}</section>` : '' }
	const h = L.reduce((n, g) => n + (g.hours ?? 0), 0), rated = L.filter((g) => g.rating)
	return `<div class="stats"><div class="totals"><div><b>${L.length}</b><span>games</span></div><div><b>${L.filter((g) => g.status === 'done').length}</b><span>completed</span></div>${h ? `<div><b>${Math.round(h).toLocaleString('en-GB')} h</b><span>played</span></div>` : ''}${rated.length ? `<div><b>${num(rated.reduce((n, g) => n + g.rating, 0) / rated.length)}</b><span>my average rating</span></div>` : ''}</div>` +
		bars('By status', Object.keys(STATUS).map((k) => [k, L.filter((g) => g.status === k).length]).filter((x) => x[1]), 'status', (k) => STATUS[k][0]) +
		bars('My ratings', tally(L.map((g) => g.rating)).sort((a, b) => b[0] - a[0]), 'mine', (r) => '★'.repeat(Math.floor(r)) + (r % 1 ? '½' : '')) +
		bars('Platforms', byCount(L.flatMap((g) => g.plats)).slice(0, 10), 'platform', plat) + bars('Genres', byCount(L.flatMap((g) => g.genres)).slice(0, 10), 'genre') +
		bars('Release decades', tally(L.map((g) => g.year && Math.floor(g.year / 10) * 10)).sort((a, b) => a[0] - b[0]), 'decade') + '</div>'
}
function drawGames() {
	$('tabs').innerHTML = [['', 'All', null], ...Object.entries(STATUS).map(([k, v]) => [k, v[0], v[1]])].map(([k, l, c]) => `<button class="chip${S.gtab === k ? ' on' : ''}" data-tab="${k}">${c ? `<i class="dot" style="background:${c}"></i>` : ''}${l} <span class="n">${k ? games.filter((g) => g.status === k).length : games.length}</span></button>`).join('')
	const waiting = games.filter((g) => g.fetched === 0).length, lost = games.filter((g) => g.fetched === 2).length
	$('notice').hidden = !setup || (!waiting && !lost)
	if (setup) $('notice').innerHTML = waiting ? (setup.filling ? `Getting covers and data for ${waiting} games from IGDB…` : setup.igdb ? `IGDB data missing for ${waiting} games${setup.fillError ? ': ' + E(setup.fillError) : ''}.` : `Covers and data missing for ${waiting} games: add your Twitch key in <button class="link" data-settings>Settings</button>.`)
		: `${lost} ${lost === 1 ? 'game is' : 'games are'} not on IGDB under that name.`
	$('sort').innerHTML = GSORTS.map(([k, l]) => `<option value="${k}"${S.gsort === k ? ' selected' : ''}>${l}</option>`).join('')
	$('dir').textContent = S.gdesc ? '↓' : '↑'
	$('dir').title = S.gdesc ? 'De mayor a menor' : 'De menor a mayor'
	const n = countF(), L = gameList()
	$('nFilters').textContent = n || ''
	$('toggleFilters').classList.toggle('on', n > 0)
	$('clear').hidden = !n && !$('q').value
	$('count').textContent = `${L.length} ${L.length === 1 ? 'game' : 'games'}`
	$('sort').hidden = $('dir').hidden = S.view !== 'grid'
	$('out').innerHTML = !L.length ? `<p class="empty">${n || $('q').value || S.gtab ? (n || S.gtab ? 'No games match those filters.' : `No games match “${E($('q').value.trim())}”.`) + lookOut('IGDB') : 'No games yet. Add them with + or import them from Backloggd in Settings.'}</p>`
		: S.view === 'grid' ? `<div class="grid${['igdbRating', 'releaseDate'].includes(S.gsort) ? ' tags-on' : ''}">${L.map(gameCard).join('')}</div>` : S.view === 'diary' ? gameDiary(L) : gameStats(L)
}
$('notice').onclick = (e) => { if (e.target.closest('[data-settings]')) openSettings() }

// ── ficha ──
function playText(p) {
	const when = p.started && p.finished ? `${fday(p.started)} – ${fday(p.finished)}` : p.finished ? fday(p.finished) : p.started ? 'since ' + fday(p.started) : ''
	return [p.platform && plat(p.platform), p.playedOn && 'played on ' + plat(p.playedOn), when, p.hours && hrsTxt(p.hours)].filter(Boolean).join(' · ')
}
function gameDetail(g) {
	curGame = g.igdb
	current = null
	const d = $('detail')
	refill(d, `<button class="x" data-close aria-label="Close">×</button><div class="hero"${g.art ? ` style="background-image:url('img/t_720p/${E(g.art)}.jpg')"` : ''}><div></div></div><div class="dt"><div class="im">${gcover(g)}</div><div><h2>${E(g.name)}</h2><div class="n">${[g.year, g.companies.slice(0, 2).join(', '), g.igdbRating && 'IGDB ' + num(g.igdbRating / 10), g.hours && hrsTxt(g.hours)].filter(Boolean).map(E).join(' · ')}</div>
	${g.summary ? `<p>${E(g.summary)}</p>` : ''}${g.genres.length ? `<p class="n">${E(g.genres.join(', '))}</p>` : ''}
	<h3>Status</h3><div class="chips">${Object.entries(STATUS).map(([k, v]) => `<button class="chip${g.status === k ? ' on' : ''}" aria-pressed="${g.status === k}" data-status="${k}">${dot(k)}${v[0]}</button>`).join('')}</div>
	<h3 class="mine">My rating</h3><span data-stars></span>
	<h3>Playthroughs</h3>${g.plays.length ? g.plays.map((p) => `<div class="lg"><span class="w">${dot(p.result)} ${STATUS[p.result][0]}${p.full ? ' · 100%' : ''} <small>${E(playText(p))}</small></span><button class="link" data-pedit="${p.uid}">Edit</button>${g.plays.length > 1 ? `<button class="link danger" data-pdel="${p.uid}">Delete</button>` : ''}</div>`).join('') : '<p class="n">None yet.</p>'}
	<div class="dates">${g.plays.length || RESULTS.includes(g.status) ? `<div><h3>Last played</h3><input type="date" data-played max="${today()}" value="${E(g.plays[0]?.finished ?? '')}" aria-label="Last played"></div>` : ''}<div><h3>Added</h3><input type="date" data-added required max="${today()}" value="${E((g.addedAt ?? '').slice(0, 10))}" aria-label="Date added"></div></div>
	<h3 class="priv">Notes</h3><textarea data-note rows="3" maxlength="20000" placeholder="Anything you want to note" aria-label="Notes">${E(g.note)}</textarea>
	<div class="acts"><button class="primary" data-play>Add playthrough</button>${g.slug ? `<a class="ghost" style="color:inherit;text-decoration:none" target="_blank" rel="noreferrer" href="https://www.igdb.com/games/${E(g.slug)}">IGDB</a>` : ''}<button class="ghost" data-gchange>Change game</button><button class="ghost danger" data-gremove>Remove game</button></div></div></div>`)
	const stars = starInput(g.rating)
	stars.classList.add('mine')
	d.querySelector('[data-stars]').replaceWith(stars)
	stars.addEventListener('click', (e) => { if (e.target.closest('button')) run(async () => { await api('PATCH', 'games/' + g.igdb, { rating: stars.value }); await loadGames() }) })
	// -- Atajo: la fecha de fin de la partida más reciente; sin partidas, crea una con el estado del juego.
	const played = d.querySelector('[data-played]')
	if (played) played.onchange = (e) => run(async () => {
		const day = e.target.value || null, p = g.plays[0]
		if (p) await api('PATCH', 'plays/' + p.uid, { finished: day })
		else if (day) await api('POST', `games/${g.igdb}/plays`, { result: g.status, finished: day, platform: g.platforms.includes(6) ? 6 : g.platforms[0] ?? null })
		toast('Date saved')
		await loadGames()
	})
	d.querySelector('[data-added]').onchange = (e) => { if (e.target.value) run(async () => { await api('PATCH', 'games/' + g.igdb, { addedAt: e.target.value }); toast('Date saved'); await loadGames() }) }
	d.querySelector('[data-note]').onchange = (e) => run(async () => { await api('PATCH', 'games/' + g.igdb, { note: e.target.value }); toast('Notes saved'); await loadGames() })
	if (!d.open) d.showModal()
}
function platformOptions(g, value, none) {
	const mine = g.platforms.filter((id) => platformNames[id]), rest = Object.keys(platformNames).map(Number).filter((id) => !mine.includes(id)).sort((a, b) => plat(a).localeCompare(plat(b), 'en-GB'))
	const o = (id) => `<option value="${id}"${id === value ? ' selected' : ''}>${E(plat(id))}</option>`
	return `<option value="">${none}</option>${mine.length ? `<optgroup label="This game's">${mine.map(o).join('')}</optgroup>` : ''}<optgroup label="All">${rest.map(o).join('')}</optgroup>`
}
function playForm(g, p) {
	const v = p ?? { result: RESULTS.includes(g.status) ? g.status : 'done', platform: g.plays[0]?.platform ?? (g.platforms.includes(6) ? 6 : g.platforms[0] ?? null), playedOn: null, started: '', finished: today(), hours: null, full: false }
	const box_ = box(`<h2>${E(g.name)}</h2><form class="form">
		<label>Result<select name="result">${RESULTS.map((k) => `<option value="${k}"${v.result === k ? ' selected' : ''}>${STATUS[k][0]}</option>`).join('')}</select></label>
		<label>Hours<input type="number" name="hours" min="0" step="0.5" value="${v.hours ?? ''}"></label>
		<label>Platform<select name="platform">${platformOptions(g, v.platform, 'Not set')}</select></label>
		<label>Played on (if different)<select name="playedOn">${platformOptions(g, v.playedOn, 'Same')}</select></label>
		<label>Started<input type="date" name="started" max="${today()}" value="${v.started ?? ''}"></label>
		<label>Finished or last played<input type="date" name="finished" max="${today()}" value="${v.finished ?? ''}"></label>
		<label class="check full"><input type="checkbox" name="full"${v.full ? ' checked' : ''}>100%</label>
		<div class="full"><button class="primary">Save</button></div></form>`)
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
	else if (b.dataset.pdel) confirmBox('Delete this playthrough?', `${g.name}: ${STATUS[p.result][0].toLowerCase()}.`, 'Delete', async () => {
		await api('DELETE', 'plays/' + p.uid)
		await loadGames()
		toast('Playthrough deleted', { undo: async () => { await api('POST', 'plays/' + p.uid); await loadGames() } })
	})
	else if ('play' in b.dataset) playForm(g, null)
	else if ('gchange' in b.dataset) changeGame(g)
	else if ('gremove' in b.dataset) confirmBox('Remove this game?', g.plays.length > 1 ? `“${g.name}” and its ${g.plays.length} playthroughs will be removed.` : `“${g.name}” will be removed.`, 'Remove', async () => {
		await api('DELETE', 'games/' + g.igdb)
		$('detail').close()
		await loadGames()
		toast('Game removed', { undo: async () => { await api('POST', 'games/' + g.igdb); await loadGames() } })
	})
})

// ── añadir ──
function addGame(query) {
	finder({
		title: 'Add game', path: 'gamesearch', query,
		hint: 'Type a title. An IGDB link also works.',
		credit: 'Data from IGDB.com',
		row: (g) => {
			const own = games.find((x) => x.igdb === g.igdb), ps = g.platforms.slice(0, 4).map(plat)
			return `${g.cover ? `<img alt="" loading="lazy" src="img/t_cover_small/${E(g.cover)}.jpg">` : '<span class="noimg"></span>'}<span class="ri"><span class="rt"><b>${E(g.name)}</b>${g.year ? ` <span class="n">${g.year}</span>` : ''}</span>` +
				`<small>${[g.companies[0], ps.join(', ') + (g.platforms.length > 4 ? '…' : '')].filter(Boolean).map(E).join(' · ')}</small>${g.summary ? `<span class="ov">${E(g.summary)}</span>` : ''}` +
				tags(own ? [dot(own.status) + STATUS[own.status][0]] : []) + '</span>'
		},
		pick: pickGame,
	})
}
// -- Se apuntó el que no era: sus partidas pasan al elegido; si no lo tenías, también el estado, la nota y las notas.
function changeGame(old) {
	finder({
		title: `Change “${old.name}” for…`, path: 'gamesearch', query: old.name,
		hint: 'Pick the right game. Its playthroughs move to it; if you didn’t have it yet, also the status, rating and notes. An IGDB link also works.',
		credit: 'Data from IGDB.com',
		row: (g) => {
			const own = g.igdb !== old.igdb && games.find((x) => x.igdb === g.igdb), ps = g.platforms.slice(0, 4).map(plat)
			return `${g.cover ? `<img alt="" loading="lazy" src="img/t_cover_small/${E(g.cover)}.jpg">` : '<span class="noimg"></span>'}<span class="ri"><span class="rt"><b>${E(g.name)}</b>${g.year ? ` <span class="n">${g.year}</span>` : ''}</span>` +
				`<small>${[g.companies[0], ps.join(', ') + (g.platforms.length > 4 ? '…' : '')].filter(Boolean).map(E).join(' · ')}</small>${g.summary ? `<span class="ov">${E(g.summary)}</span>` : ''}` +
				tags(g.igdb === old.igdb ? ['This one'] : own ? [dot(own.status) + STATUS[own.status][0]] : []) + '</span>'
		},
		pick: (g) => {
			if (g.igdb === old.igdb) return toast('That is the same game')
			run(async () => {
				const r = await api('POST', `games/${old.igdb}/change`, { to: g.igdb })
				$('box').close()
				curGame = g.igdb
				await loadGames()
				const now = games.find((x) => x.igdb === g.igdb)
				if (now) gameDetail(now)
				toast(`Changed to “${g.name}”`, { undo: async () => {
					await api('POST', `games/${g.igdb}/change`, { to: old.igdb, undo: true, uids: r.uids, created: r.created })
					curGame = old.igdb
					await loadGames()
					const back = games.find((x) => x.igdb === old.igdb)
					if (back) gameDetail(back)
				} })
			})
		},
	})
}
function pickGame(g) {
	const own = games.find((x) => x.igdb === g.igdb)
	if (own) { $('box').close(); return gameDetail(own) }
	let status = 'done'
	const p = box(`<h2>${E(g.name)} <span class="n">${g.year ?? ''}</span></h2><div class="chips" data-st>${Object.entries(STATUS).map(([k, v]) => `<button type="button" class="chip${k === status ? ' on' : ''}" data-s="${k}">${dot(k)}${v[0]}</button>`).join('')}</div>
		<div class="fl"><span data-stars></span><label class="lab" data-when>Finished or last played <input type="date" max="${today()}" value="${today()}"></label></div><button class="primary" data-save>Add</button>`)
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
				toast(`${g.name}: added`)
			} finally { e.target.disabled = false }
		})
	}
}
