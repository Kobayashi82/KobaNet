import { test } from 'node:test'
import assert from 'node:assert/strict'
import { Store, checkDay, checkRating, InputError } from '../src/db.ts'
import { changes, push } from '../src/sync.ts'

const movie = (tmdb: number, title = 'Uno, "dos"') => ({ tmdb, imdb: 'tt1', title, originalTitle: null, year: 2020, releaseDate: null, runtime: 90, overview: null,
    genres: ['Drama'], countries: [], language: 'es', directors: [], cast: [], poster: null, backdrop: null, tmdbRating: null })

test('visionados, repetición y Pendientes', () => {
    const s = new Store(':memory:')
    s.saveMovie(movie(1))
    s.setWatchlist(1, true)
    assert.equal(s.list()[0].watchlist, true)
    s.addViewing(1, '2024-05-01', 4)
    s.addViewing(1, '2023-01-01', null)
    const m = s.list()[0]
    assert.equal(m.watchlist, false)
    assert.deepEqual(m.viewings.map((v) => [v.day, v.rewatch]), [['2024-05-01', true], ['2023-01-01', false]])
})
test('borrar es reversible y sube la revisión', () => {
    const s = new Store(':memory:')
    s.saveMovie(movie(1))
    const u = s.addViewing(1, '2024-05-01', null)
    const rev = () => Number((s.db.prepare('SELECT rev FROM viewings WHERE uid=?').get(u) as any).rev), a = rev()
    s.setDeleted(u, true)
    assert.equal(s.list().length, 0)
    assert.ok(rev() > a)
    s.setDeleted(u, false)
    assert.equal(s.list().length, 1)
})
test('editar conserva lo que no se cambia; valida', () => {
    const s = new Store(':memory:')
    s.saveMovie(movie(1))
    const u = s.addViewing(1, '2024-05-01', 3)
    s.editViewing(u, { day: '2024-06-01' })
    assert.deepEqual([s.list()[0].viewings[0].day, s.list()[0].viewings[0].rating], ['2024-06-01', 3])
    s.editViewing(u, { rating: null })
    assert.equal(s.list()[0].viewings[0].rating, null)
    for (const d of ['2024-02-30', 'x', null]) assert.throws(() => checkDay(d), InputError)
    for (const r of [0.3, 6, '4']) assert.throws(() => checkRating(r), InputError)
})
test('Letterboxd: formato y solo lo nuevo', () => {
    const s = new Store(':memory:')
    s.saveMovie(movie(1))
    s.addViewing(1, '2024-05-01', 3.5, 'letterboxd', true)
    s.addViewing(1, '2024-06-01', null)
    const all = s.letterboxd(false)
    assert.equal(all.uids.length, 2)
    assert.match(all.csv, /1,tt1,"Uno, ""dos""",2020,2024-05-01,3.5,false/)
    const n = s.letterboxd(true)
    assert.equal(n.uids.length, 1)
    assert.match(n.csv, /2024-06-01,,true/)
    s.markExported(n.uids)
    assert.equal(s.letterboxd(true).uids.length, 0)
})
test('copia y restauración; una dañada no cambia nada', () => {
    const s = new Store(':memory:')
    s.saveMovie(movie(1))
    s.addViewing(1, '2024-05-01', 4)
    const b = JSON.parse(JSON.stringify(s.backup()))
    s.saveMovie(movie(2))
    s.addViewing(2, '2024-05-02', null)
    s.restore(b)
    assert.equal(s.list().length, 1)
    const bad = structuredClone(b)
    bad.viewings[0].tmdb = 99
    assert.throws(() => s.restore(bad), InputError)
    assert.equal(s.list().length, 1)
})

const game = (igdb: number) => ({ igdb, name: 'G' + igdb, slug: 'g', releaseDate: null, year: 2020, summary: null, genres: [], platforms: [6], companies: [], cover: null, art: null, igdbRating: null })
test('juegos: la última partida manda en el estado', () => {
    const s = new Store(':memory:'), g = s.games
    g.add(game(1), 'backlog', null)
    const a = g.addPlay(1, { result: 'dropped', finished: '2023-01-01', platform: 130, playedOn: 6 })
    g.syncStatus(a)
    assert.equal(g.list().games[0].status, 'dropped')
    const b = g.addPlay(1, { result: 'done', finished: '2026-01-01', hours: 20.5, full: true })
    g.syncStatus(b)
    assert.equal(g.list().games[0].status, 'done')
    g.editPlay(a, { result: 'shelved' })
    g.syncStatus(a)
    assert.equal(g.list().games[0].status, 'done')
    assert.throws(() => g.addPlay(1, { result: 'wish' }), InputError)
    assert.throws(() => g.addPlay(1, { result: 'done', started: '2026-02-01', finished: '2026-01-01' }), InputError)
})
test('Backloggd: estados, notas y sin duplicar', () => {
    const s = new Store(':memory:'), g = s.games
    const x = (id: string, log: object, plays: object[]) => ({ id, name: 'J' + id, game_log: { status: 'completed', rating: 7, is_play: true, is_playing: false, is_backlog: false, is_wishlist: false, ...log }, playthroughs: Object.fromEntries(plays.map((p, i) => [i, p])) })
    const data = [x('1', { status: 'retired' }, [{ created_at: 'Aug 30 2026', platform: 130, played_platform: 6 }]), x('2', { is_play: false, is_playing: true, rating: 0 }, [])]
    assert.deepEqual(g.importBackloggd(data), { added: 2, skipped: 0 })
    assert.deepEqual(g.importBackloggd(data), { added: 0, skipped: 2 })
    const [a, b] = g.list().games
    assert.deepEqual([a.status, a.rating, a.addedAt.slice(0, 10), a.plays[0].platform, a.plays[0].playedOn], ['endless', 3.5, '2026-08-30', 130, 6])
    assert.deepEqual([b.status, b.rating], ['playing', null])
    assert.throws(() => g.importBackloggd([{ a: 1 }]), InputError)
})
test('la copia incluye los juegos; una antigua no los toca', () => {
    const s = new Store(':memory:')
    s.games.add(game(1), 'done', 5)
    s.games.addPlay(1, { result: 'done' })
    const b = JSON.parse(JSON.stringify(s.backup()))
    s.games.add(game(2), 'wish', null)
    s.restore({ app: 'k-log', version: 1, movies: [], viewings: [] })
    assert.equal(s.games.list().games.length, 2)
    s.restore(b)
    assert.equal(s.games.list().games.length, 1)
    assert.equal(s.games.list().games[0].plays.length, 1)
})

test('sync: gana lo más reciente y lo rebotado no hace nada', () => {
    const s = new Store(':memory:')
    s.saveMovie(movie(1))
    const u = s.addViewing(1, '2024-05-01', 3)
    const r0 = changes(s, 0).rev
    const meta = { tmdb: 2, title: 'Dos', genres: ['Drama'] }
    const late = '2099-01-01T00:00:00.000Z', early = '2000-01-01T00:00:00.000Z'
    push(s, { movies: [{ tmdb: 2, meta, watchlist: true, updatedAt: early }], viewings: [{ uid: 'kmov-0001', tmdb: 1, day: '2024-06-01', rating: 4, source: 'player', updatedAt: early }] })
    assert.equal(s.list().find((m) => m.tmdb === 2)?.watchlist, true)
    assert.equal(s.list().find((m) => m.tmdb === 1)?.viewings.length, 2)
    // -- Más antiguo que lo de aquí: no cambia.
    push(s, { viewings: [{ uid: u, tmdb: 1, day: '2024-05-01', rating: 1, updatedAt: early }] })
    assert.equal(s.list().find((m) => m.tmdb === 1)?.viewings.find((v) => v.uid === u)?.rating, 3)
    push(s, { viewings: [{ uid: u, deleted: true, updatedAt: late }] })
    assert.equal(s.list().find((m) => m.tmdb === 1)?.viewings.length, 1)
    const c = changes(s, r0)
    assert.ok(c.viewings.some((v) => v.uid === u && v.deleted) && c.viewings.some((v) => v.uid === 'kmov-0001'))
    // -- Lo mismo otra vez: nada.
    const before = changes(s, 0).rev
    push(s, { viewings: [{ uid: u, deleted: true, updatedAt: late }] })
    assert.equal(changes(s, 0).rev, before)
    // -- Quitada de Pendientes en K-Movies: aquí deja de estar; si aquí no está, no pasa nada.
    push(s, { movies: [{ tmdb: 2, watchlist: false, watchlistAt: null, updatedAt: late }, { tmdb: 77, watchlist: false, updatedAt: late }] })
    assert.equal(s.list().find((m) => m.tmdb === 2), undefined)
    assert.throws(() => push(s, { viewings: [{ uid: 'kmov-0002', tmdb: 99, day: '2024-01-01', updatedAt: late }] }), InputError)
    assert.throws(() => push(s, { viewings: [{ uid: 'x', tmdb: 1, day: '2024-01-01', updatedAt: late }] }), InputError)
})
test('cambiar una película por otra mueve visionados y Pendientes, con los mismos uids, y se deshace', () => {
    const s = new Store(':memory:')
    s.saveMovie(movie(1)); s.saveMovie(movie(2)); s.saveMovie(movie(3))
    const a = s.addViewing(1, '2024-05-01', 4), b = s.addViewing(1, '2024-06-01', null)
    const before = changes(s, 0).rev
    const r = s.moveMovie(1, 2)
    assert.deepEqual(r.uids.sort(), [a, b].sort())
    assert.deepEqual(s.list().map((m) => [m.tmdb, m.viewings.length]), [[2, 2]])
    assert.deepEqual(changes(s, before).viewings.map((v) => [v.uid, v.tmdb]).sort(), [[a, 2], [b, 2]].sort())
    s.moveMovie(2, 1, r.uids)
    assert.deepEqual(s.list().map((m) => [m.tmdb, m.viewings.length]), [[1, 2]])
    s.setWatchlist(3, true)
    assert.deepEqual(s.moveMovie(3, 2), { uids: [], watchlist: true })
    assert.deepEqual(s.list().map((m) => [m.tmdb, m.watchlist]).sort(), [[1, false], [2, true]])
    assert.throws(() => s.moveMovie(1, 1), InputError)
    assert.throws(() => s.moveMovie(1, 99), InputError)
})
test('cambiar un juego por otro: partidas al bueno, el malo se quita; deshacer lo deja como estaba', () => {
    const s = new Store(':memory:'), G = s.games
    const game = (igdb: number, name: string) => ({ igdb, name }) as any
    G.add(game(1, 'Malo'), 'done', 4)
    G.edit(1, { note: 'nota' })
    const p = G.addPlay(1, { result: 'done', finished: '2024-01-02', hours: 10 })
    const r = s.tx(() => G.change(1, game(2, 'Bueno')))
    assert.deepEqual(r, { uids: [p], created: true })
    let l = G.list().games
    assert.deepEqual(l.map((g) => [g.igdb, g.status, g.rating, g.note, g.plays.length]), [[2, 'done', 4, 'nota', 1]])
    s.tx(() => G.unchange(1, 2, r.uids, r.created))
    l = G.list().games
    assert.deepEqual(l.map((g) => [g.igdb, g.plays.length]), [[1, 1]])
    // -- Si el bueno ya estaba, conserva lo suyo y recibe las partidas.
    G.add(game(3, 'Otro'), 'backlog', null)
    assert.deepEqual(s.tx(() => G.change(1, game(3, 'Otro'))).created, false)
    l = G.list().games
    assert.deepEqual(l.map((g) => [g.igdb, g.status, g.plays.length]), [[3, 'backlog', 1]])
    assert.throws(() => G.change(3, game(3, 'Otro')), InputError)
})
test('la fecha de alta de un juego se cambia; el mismo día conserva la hora; no en el futuro', () => {
    const s = new Store(':memory:'), G = s.games
    G.add({ igdb: 1, name: 'Uno' } as any, 'done', null, '2024-03-05T08:30:00.000Z')
    G.edit(1, { addedAt: '2024-03-05' })
    assert.equal(G.list().games[0].addedAt, '2024-03-05T08:30:00.000Z')
    G.edit(1, { addedAt: '2023-01-02' })
    assert.equal(G.list().games[0].addedAt, '2023-01-02T12:00:00.000Z')
    assert.throws(() => G.edit(1, { addedAt: '2999-01-01' }), InputError)
    assert.throws(() => G.edit(1, { addedAt: 'ayer' }), InputError)
})
