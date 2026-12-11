// Base de datos. Pensada para sincronizar con K-Movies: cada visionado tiene un uid que no se reutiliza, los borrados
// se quedan como marca (deleted) y todo cambio lleva un número de revisión creciente (rev).
import { DatabaseSync } from 'node:sqlite'
import { randomUUID } from 'node:crypto'
import { GAME_TABLES, Games, checkStatus } from './games.ts'

export interface MovieData {
    tmdb: number; imdb: string | null; title: string; originalTitle: string | null; year: number | null
    releaseDate: string | null; runtime: number | null; overview: string | null; genres: string[]; countries: string[]
    language: string | null; directors: string[]; cast: string[]; poster: string | null; backdrop: string | null
    tmdbRating: number | null
}
export interface Viewing { uid: string; day: string; rating: number | null; source: string; rewatch: boolean }
export class InputError extends Error {}

const SCHEMA = `
CREATE TABLE IF NOT EXISTS meta (key TEXT PRIMARY KEY, value TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS movies (
    tmdb INTEGER PRIMARY KEY, imdb TEXT, title TEXT NOT NULL, original_title TEXT, year INTEGER, release_date TEXT,
    runtime INTEGER, overview TEXT, genres TEXT NOT NULL DEFAULT '[]', countries TEXT NOT NULL DEFAULT '[]', language TEXT,
    directors TEXT NOT NULL DEFAULT '[]', cast_names TEXT NOT NULL DEFAULT '[]', poster TEXT, backdrop TEXT,
    tmdb_rating REAL, imdb_rating REAL, imdb_votes INTEGER,
    watchlist INTEGER NOT NULL DEFAULT 0, watchlist_at TEXT, rev INTEGER NOT NULL DEFAULT 0, updated_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS viewings (
    uid TEXT PRIMARY KEY, tmdb INTEGER NOT NULL REFERENCES movies(tmdb), day TEXT NOT NULL, rating REAL,
    source TEXT NOT NULL DEFAULT 'web', exported_at TEXT, deleted INTEGER NOT NULL DEFAULT 0,
    rev INTEGER NOT NULL DEFAULT 0, created_at TEXT NOT NULL, updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS viewings_tmdb ON viewings(tmdb);
`
const now = () => new Date().toISOString()

export function checkDay(v: unknown): string {
    if (typeof v !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(v)) throw new InputError('Invalid date')
    const d = new Date(v + 'T12:00:00Z')
    if (Number.isNaN(d.getTime()) || d.toISOString().slice(0, 10) !== v) throw new InputError('Invalid date')
    return v
}
export function checkRating(v: unknown): number | null {
    if (v === null || v === undefined || v === 0) return null
    if (typeof v !== 'number' || v < 0.5 || v > 5 || !Number.isInteger(v * 2)) throw new InputError('Ratings go from 0.5 to 5')
    return v
}

export class Store {
    db: DatabaseSync
    games: Games
    constructor(path: string) {
        this.db = new DatabaseSync(path)
        this.db.exec('PRAGMA journal_mode=WAL; PRAGMA foreign_keys=ON; PRAGMA busy_timeout=5000')
        this.db.exec(SCHEMA)
        this.games = new Games(this)
    }
    tx<T>(fn: () => T): T {
        this.db.exec('BEGIN IMMEDIATE')
        try { const r = fn(); this.db.exec('COMMIT'); return r } catch (e) { this.db.exec('ROLLBACK'); throw e }
    }
    rev(): number {
        this.db.exec("INSERT INTO meta VALUES ('rev','1') ON CONFLICT(key) DO UPDATE SET value = CAST(value AS INTEGER) + 1")
        return Number((this.db.prepare("SELECT value FROM meta WHERE key='rev'").get() as { value: string }).value)
    }
    has(tmdb: number): boolean { return !!this.db.prepare('SELECT 1 FROM movies WHERE tmdb=?').get(tmdb) }
    saveMovie(m: MovieData): void {
        this.db.prepare(`INSERT INTO movies (tmdb,imdb,title,original_title,year,release_date,runtime,overview,genres,countries,
            language,directors,cast_names,poster,backdrop,tmdb_rating,rev,updated_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)
            ON CONFLICT(tmdb) DO NOTHING`)
            .run(m.tmdb, m.imdb, m.title, m.originalTitle, m.year, m.releaseDate, m.runtime, m.overview, JSON.stringify(m.genres),
                JSON.stringify(m.countries), m.language, JSON.stringify(m.directors), JSON.stringify(m.cast), m.poster, m.backdrop,
                m.tmdbRating, this.rev(), now())
    }
    #mustHave(tmdb: number) { if (!this.has(tmdb)) throw new InputError('Movie not found') }
    setWatchlist(tmdb: number, on: boolean): void {
        this.#mustHave(tmdb)
        this.db.prepare('UPDATE movies SET watchlist=?, watchlist_at=?, rev=?, updated_at=? WHERE tmdb=?')
            .run(on ? 1 : 0, on ? now() : null, this.rev(), now(), tmdb)
    }
    addViewing(tmdb: number, day: unknown, rating: unknown, source = 'web', exported = false): string {
        this.#mustHave(tmdb)
        const d = checkDay(day), r = checkRating(rating), uid = randomUUID(), t = now()
        this.db.prepare('INSERT INTO viewings (uid,tmdb,day,rating,source,exported_at,rev,created_at,updated_at) VALUES (?,?,?,?,?,?,?,?,?)')
            .run(uid, tmdb, d, r, source, exported ? t : null, this.rev(), t, t)
        // Verla la saca de Pendientes.
        if ((this.db.prepare('SELECT watchlist w FROM movies WHERE tmdb=?').get(tmdb) as { w: number }).w) this.setWatchlist(tmdb, false)
        return uid
    }
    editViewing(uid: string, change: { day?: unknown; rating?: unknown }): void {
        const v = this.db.prepare('SELECT day, rating FROM viewings WHERE uid=? AND deleted=0').get(uid) as { day: string; rating: number | null } | undefined
        if (!v) throw new InputError('Watch not found')
        this.db.prepare('UPDATE viewings SET day=?, rating=?, rev=?, updated_at=? WHERE uid=?').run(
            change.day === undefined ? v.day : checkDay(change.day),
            change.rating === undefined ? v.rating : checkRating(change.rating), this.rev(), now(), uid)
    }
    setDeleted(uid: string, deleted: boolean): void {
        const r = this.db.prepare('UPDATE viewings SET deleted=?, rev=?, updated_at=? WHERE uid=?').run(deleted ? 1 : 0, this.rev(), now(), uid)
        if (!r.changes) throw new InputError('Watch not found')
    }
    /** Quita la película entera; devuelve lo necesario para deshacerlo. */
    removeMovie(tmdb: number): { uids: string[]; watchlist: boolean } {
        this.#mustHave(tmdb)
        return this.tx(() => {
            const uids = (this.db.prepare('SELECT uid FROM viewings WHERE tmdb=? AND deleted=0').all(tmdb) as { uid: string }[]).map((v) => v.uid)
            const w = (this.db.prepare('SELECT watchlist w FROM movies WHERE tmdb=?').get(tmdb) as { w: number }).w === 1
            for (const u of uids) this.setDeleted(u, true)
            if (w) this.setWatchlist(tmdb, false)
            return { uids, watchlist: w }
        })
    }
    /** Pasa los visionados (todos, o solo esos uids) y Pendientes de una película a otra, para cuando se apuntó la que no
     *  era. Los uids no cambian, así K-Movies mueve los suyos igual. Devuelve lo necesario para deshacerlo. */
    moveMovie(from: number, to: number, only?: string[]): { uids: string[]; watchlist: boolean } {
        this.#mustHave(from)
        this.#mustHave(to)
        if (from === to) throw new InputError('It is the same movie')
        return this.tx(() => {
            let uids = (this.db.prepare('SELECT uid FROM viewings WHERE tmdb=? AND deleted=0').all(from) as { uid: string }[]).map((v) => v.uid)
            if (only) uids = uids.filter((u) => only.includes(u))
            const st = this.db.prepare('UPDATE viewings SET tmdb=?, rev=?, updated_at=? WHERE uid=?')
            for (const u of uids) st.run(to, this.rev(), now(), u)
            const w = !only && (this.db.prepare('SELECT watchlist w FROM movies WHERE tmdb=?').get(from) as { w: number }).w === 1
            if (w) { this.setWatchlist(from, false); this.setWatchlist(to, true) }
            return { uids, watchlist: w }
        })
    }
    list() {
        const by = new Map<number, Viewing[]>()
        for (const v of this.db.prepare('SELECT uid,tmdb,day,rating,source FROM viewings WHERE deleted=0 ORDER BY day, created_at, uid').all() as any[]) {
            const a = by.get(v.tmdb) ?? []
            a.push({ uid: v.uid, day: v.day, rating: v.rating, source: v.source, rewatch: a.length > 0 })
            by.set(v.tmdb, a)
        }
        return (this.db.prepare('SELECT * FROM movies').all() as any[])
            .filter((m) => m.watchlist || by.has(m.tmdb))
            .map((m) => ({
                tmdb: m.tmdb, imdb: m.imdb, title: m.title, originalTitle: m.original_title, year: m.year, releaseDate: m.release_date,
                runtime: m.runtime, overview: m.overview, genres: JSON.parse(m.genres), countries: JSON.parse(m.countries), language: m.language,
                directors: JSON.parse(m.directors), cast: JSON.parse(m.cast_names), poster: m.poster, backdrop: m.backdrop,
                tmdbRating: m.tmdb_rating, imdbRating: m.imdb_rating, watchlist: m.watchlist === 1, watchlistAt: m.watchlist_at,
                viewings: (by.get(m.tmdb) ?? []).reverse(),
            }))
    }
    letterboxd(onlyNew: boolean): { csv: string; uids: string[] } {
        const esc = (v: unknown) => { const s = v == null ? '' : String(v); return /[",\n\r]/.test(s) ? `"${s.replaceAll('"', '""')}"` : s }
        const seen = new Set<number>(), uids: string[] = [], out = ['tmdbID,imdbID,Title,Year,WatchedDate,Rating,Rewatch']
        for (const v of this.db.prepare(`SELECT v.*, m.imdb, m.title, m.year FROM viewings v JOIN movies m USING(tmdb)
            WHERE v.deleted=0 ORDER BY v.day, v.created_at, v.uid`).all() as any[]) {
            const again = seen.has(v.tmdb)
            seen.add(v.tmdb)
            if (onlyNew && v.exported_at) continue
            uids.push(v.uid)
            out.push([v.tmdb, v.imdb, v.title, v.year, v.day, v.rating, again].map(esc).join(','))
        }
        return { csv: out.join('\r\n') + '\r\n', uids }
    }
    markExported(uids: string[]): void {
        this.tx(() => { const s = this.db.prepare('UPDATE viewings SET exported_at=? WHERE uid=?'); for (const u of uids) s.run(now(), u) })
    }
    backup() {
        return { app: 'k-log', version: 2, date: now(), meta: this.db.prepare('SELECT * FROM meta').all(),
            movies: this.db.prepare('SELECT * FROM movies').all(), viewings: this.db.prepare('SELECT * FROM viewings').all(),
            ...Object.fromEntries(GAME_TABLES.map((t) => [t, this.db.prepare(`SELECT * FROM ${t}`).all()])) }
    }
    /** Sustituye todo por la copia (o no cambia nada si la copia está mal). */
    restore(b: any): { movies: number; games: number } {
        if (b?.app !== 'k-log' || ![1, 2].includes(b.version) || !Array.isArray(b.movies) || !Array.isArray(b.viewings) ||
            (b.version === 2 && !GAME_TABLES.every((t) => Array.isArray(b[t])))) throw new InputError('Not a K-Log backup')
        const rev = Number((this.db.prepare("SELECT value FROM meta WHERE key='rev'").get() as any)?.value ?? 0)
        const insert = (table: string, rows: any[]) => {
            const cols = (this.db.prepare(`PRAGMA table_info(${table})`).all() as any[]).map((c) => c.name as string)
            const st = this.db.prepare(`INSERT INTO ${table} (${cols.join(',')}) VALUES (${cols.map(() => '?').join(',')})`)
            for (const r of rows) st.run(...cols.map((c) => r[c] ?? null))
        }
        try {
            this.tx(() => {
                for (const v of b.viewings) { checkDay(v.day); checkRating(v.rating) }
                for (const m of b.movies) for (const k of ['genres', 'countries', 'directors', 'cast_names']) if (!Array.isArray(JSON.parse(m[k]))) throw new Error(k)
                // Las copias de antes de los juegos no los tocan.
                if (b.version === 2) {
                    for (const g of b.games) { checkStatus(g.status); checkRating(g.rating); for (const k of ['genres', 'platforms', 'companies']) if (!Array.isArray(JSON.parse(g[k]))) throw new Error(k) }
                    for (const p of b.plays) checkStatus(p.result)
                    this.db.exec('DELETE FROM plays; DELETE FROM games; DELETE FROM platforms')
                    for (const t of GAME_TABLES) insert(t, b[t])
                }
                this.db.exec('DELETE FROM viewings; DELETE FROM movies')
                insert('movies', b.movies)
                insert('viewings', b.viewings)
                // La revisión nunca retrocede.
                const old = Number(b.meta?.find?.((x: any) => x.key === 'rev')?.value) || 0
                this.db.prepare("INSERT INTO meta VALUES ('rev',?) ON CONFLICT(key) DO UPDATE SET value=excluded.value").run(String(Math.max(rev, old)))
                const r = this.rev()
                this.db.prepare('UPDATE movies SET rev=?').run(r)
                for (const t of ['viewings', 'games', 'plays']) this.db.prepare(`UPDATE ${t} SET rev=?`).run(r)
            })
        } catch (e) { throw new InputError('The backup is damaged: ' + (e as Error).message) }
        return { movies: b.movies.length, games: b.games?.length ?? 0 }
    }
}
