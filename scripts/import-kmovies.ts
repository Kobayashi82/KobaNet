// Primera carga desde K-Movies (solo lee su base de datos). Se puede repetir: lo que ya está no se duplica.
//   node scripts/import-kmovies.ts [ruta de kmovies.db]
import { DatabaseSync } from 'node:sqlite'
import { existsSync, mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { Store } from '../src/db.ts'

const data = process.env.KLOG_DATA ?? join(import.meta.dirname, '..', 'data')
mkdirSync(data, { recursive: true })
const km = new DatabaseSync(process.argv[2] ?? join(process.env.LOCALAPPDATA ?? '', 'kmovies', 'kmovies.db'), { readOnly: true })
const store = new Store(join(data, 'klog.db'))
const setting = (k: string) => (km.prepare('SELECT value FROM settings WHERE key=?').get(k) as any)?.value as string | undefined
let movies = 0, viewings = 0, skipped = 0
store.tx(() => {
    const people = km.prepare('SELECT q.name FROM item_people p JOIN people q ON q.id=p.person_id WHERE p.item_id=? AND p.role=? ORDER BY p.ord LIMIT 15')
    const hist = km.prepare(`SELECT id, rating, source, CASE WHEN length(watched_at) > 10 THEN date(watched_at,'localtime') ELSE watched_at END day,
        exported_at IS NOT NULL AS exported FROM history WHERE item_id=? ORDER BY day, id`)
    for (const i of km.prepare(`SELECT * FROM items WHERE kind='movie' AND (watchlist=1 OR EXISTS (SELECT 1 FROM history h WHERE h.item_id=items.id))`).all() as any[]) {
        if (!i.tmdb_id) { skipped++; continue }
        const names = (role: string) => (people.all(i.id, role) as any[]).map((p) => p.name)
        if (!store.has(i.tmdb_id)) {
            store.saveMovie({ tmdb: i.tmdb_id, imdb: i.imdb_id, title: i.title, originalTitle: i.original_title, year: i.year, releaseDate: i.release_date,
                runtime: i.runtime, overview: i.overview, genres: JSON.parse(i.genres), countries: JSON.parse(i.countries), language: i.original_language,
                directors: names('director'), cast: names('cast'), poster: i.poster_url, backdrop: i.backdrop_url, tmdbRating: i.tmdb_rating })
            store.db.prepare('UPDATE movies SET imdb_rating=?, imdb_votes=? WHERE tmdb=?').run(i.imdb_rating, i.imdb_votes, i.tmdb_id)
            if (i.watchlist) store.setWatchlist(i.tmdb_id, true)
            movies++
        }
        // Por día: si K-Movies tiene dos el mismo día y aquí hay una, entra una (también cuentan las borradas aquí).
        const have = new Map<string, number>()
        for (const v of store.db.prepare('SELECT day FROM viewings WHERE tmdb=?').all(i.tmdb_id) as any[]) have.set(v.day, (have.get(v.day) ?? 0) + 1)
        for (const h of hist.all(i.id) as any[]) {
            const n = have.get(h.day) ?? 0
            if (n) { have.set(h.day, n - 1); continue }
            store.addViewing(i.tmdb_id, h.day, h.rating, h.source, !!h.exported || h.source === 'letterboxd')
            viewings++
        }
    }
})
const cfg = join(data, 'config.json')
if (!existsSync(cfg)) writeFileSync(cfg, JSON.stringify({ tmdbKey: setting('tmdbKey') ?? '', language: setting('metadataLanguage') ?? 'es-ES' }, null, 2))
console.log(`Películas nuevas: ${movies}. Visionados nuevos: ${viewings}. Sin identificar: ${skipped}.`)
