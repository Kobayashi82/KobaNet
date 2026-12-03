import { test } from 'node:test'
import assert from 'node:assert/strict'
import { Store, checkDay, checkRating, InputError } from '../src/db.ts'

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
