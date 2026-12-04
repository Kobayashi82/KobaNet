// Sincronización con K-Movies. K-Movies pide lo que ha cambiado aquí desde su última vez (por número de revisión) y
// manda lo suyo. Gana el cambio más reciente (updatedAt, ISO en UTC): un cambio que ya estaba no se vuelve a aplicar,
// así que lo que vuelve rebotado no hace nada.
import { checkDay, checkRating, InputError, type MovieData, type Store } from './db.ts'

const ISO = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d{1,3})?Z$/
const iso = (v: unknown) => { if (typeof v !== 'string' || !ISO.test(v)) throw new InputError('Invalid timestamp'); return v }
const id = (v: unknown) => { if (!Number.isSafeInteger(v) || (v as number) <= 0) throw new InputError('Invalid TMDb id'); return v as number }
const uid = (v: unknown) => { if (typeof v !== 'string' || !/^[\w-]{8,64}$/.test(v)) throw new InputError('Invalid uid'); return v }
const str = (v: unknown, max = 5000) => (typeof v === 'string' && v ? v.slice(0, max) : null)
const num = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? v : null)
const list = (v: unknown) => (Array.isArray(v) ? v.filter((x) => typeof x === 'string').slice(0, 50).map((x) => x.slice(0, 200)) : [])
const SOURCES = new Set(['manual', 'player', 'letterboxd', 'kmovies4', 'web'])

function meta(m: any): MovieData {
    return {
        tmdb: id(m.tmdb), imdb: str(m.imdb, 20), title: str(m.title, 500) ?? `TMDb ${m.tmdb}`, originalTitle: str(m.originalTitle, 500), year: num(m.year),
        releaseDate: str(m.releaseDate, 10), runtime: num(m.runtime), overview: str(m.overview), genres: list(m.genres), countries: list(m.countries),
        language: str(m.language, 10), directors: list(m.directors), cast: list(m.cast), poster: str(m.poster, 200), backdrop: str(m.backdrop, 200), tmdbRating: num(m.tmdbRating),
    }
}

export function changes(s: Store, since: number) {
    const rev = Number((s.db.prepare("SELECT value FROM meta WHERE key='rev'").get() as any)?.value ?? 0)
    return {
        rev,
        movies: (s.db.prepare('SELECT tmdb, watchlist, watchlist_at, updated_at FROM movies WHERE rev > ?').all(since) as any[])
            .map((m) => ({ tmdb: m.tmdb, watchlist: m.watchlist === 1, watchlistAt: m.watchlist_at, updatedAt: m.updated_at })),
        viewings: (s.db.prepare('SELECT uid, tmdb, day, rating, source, deleted, updated_at FROM viewings WHERE rev > ?').all(since) as any[])
            .map((v) => ({ uid: v.uid, tmdb: v.tmdb, day: v.day, rating: v.rating, source: v.source, deleted: v.deleted === 1, updatedAt: v.updated_at })),
    }
}

/** Aplica lo que manda K-Movies; nada si algo está mal. */
export function push(s: Store, b: any): { applied: number } {
    if (!Array.isArray(b?.movies ?? []) || !Array.isArray(b?.viewings ?? [])) throw new InputError('Invalid sync data')
    let applied = 0
    s.tx(() => {
        const created = new Set<number>()
        for (const m of b.movies ?? []) {
            const tmdb = id(m.tmdb)
            if (!s.has(tmdb)) {
                // -- Quitada de Pendientes en K-Movies y aquí no está: nada que hacer.
                if (!m.meta && m.watchlist === false) continue
                if (!m.meta) throw new InputError(`Movie ${tmdb} comes without its data`)
                s.saveMovie({ ...meta(m.meta), tmdb })
                created.add(tmdb)
            }
            if (typeof m.watchlist !== 'boolean') continue
            const at = iso(m.updatedAt), row = s.db.prepare('SELECT watchlist, updated_at FROM movies WHERE tmdb=?').get(tmdb) as any
            if (!created.has(tmdb) && at <= row.updated_at) continue
            if ((row.watchlist === 1) === m.watchlist && !created.has(tmdb)) {
                s.db.prepare('UPDATE movies SET updated_at=? WHERE tmdb=?').run(at, tmdb)
                continue
            }
            s.db.prepare('UPDATE movies SET watchlist=?, watchlist_at=?, rev=?, updated_at=? WHERE tmdb=?')
                .run(m.watchlist ? 1 : 0, m.watchlist ? (typeof m.watchlistAt === 'string' ? m.watchlistAt.slice(0, 30) : at) : null, s.rev(), at, tmdb)
            applied++
        }
        for (const v of b.viewings ?? []) {
            const u = uid(v.uid), at = iso(v.updatedAt)
            const old = s.db.prepare('SELECT updated_at FROM viewings WHERE uid=?').get(u) as any
            if (old && at <= old.updated_at) continue
            if (v.deleted === true) {
                if (old) { s.db.prepare('UPDATE viewings SET deleted=1, rev=?, updated_at=? WHERE uid=?').run(s.rev(), at, u); applied++ }
                continue
            }
            const tmdb = id(v.tmdb), day = checkDay(v.day), rating = checkRating(v.rating)
            if (!s.has(tmdb)) throw new InputError(`Movie ${tmdb} comes without its data`)
            if (old) s.db.prepare('UPDATE viewings SET tmdb=?, day=?, rating=?, deleted=0, rev=?, updated_at=? WHERE uid=?').run(tmdb, day, rating, s.rev(), at, u)
            else {
                const source = SOURCES.has(v.source) ? v.source : 'manual'
                s.db.prepare('INSERT INTO viewings (uid,tmdb,day,rating,source,exported_at,rev,created_at,updated_at) VALUES (?,?,?,?,?,?,?,?,?)')
                    .run(u, tmdb, day, rating, source, source === 'letterboxd' ? at : null, s.rev(), at, at)
            }
            applied++
        }
        s.db.prepare("INSERT INTO meta VALUES ('kmovies_at',?) ON CONFLICT(key) DO UPDATE SET value=excluded.value").run(new Date().toISOString())
    })
    return { applied }
}
