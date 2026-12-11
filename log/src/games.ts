// Juegos: cada juego tiene su estado y su nota, y una o varias partidas (con su resultado, fechas, plataforma y horas).
import { randomUUID } from 'node:crypto'
import { checkDay, checkRating, InputError, type Store } from './db.ts'
import type { GameData } from './igdb.ts'

export const STATUSES = ['playing', 'done', 'endless', 'shelved', 'dropped', 'played', 'backlog', 'wish'] as const
// -- En las partidas no caben Pendiente ni Deseado: aún no se ha jugado.
const RESULTS = STATUSES.slice(0, 6) as readonly string[]
const PLATFORMS: [number, string][] = [[3, 'Linux'], [4, 'Nintendo 64'], [5, 'Wii'], [6, 'PC (Microsoft Windows)'], [7, 'PlayStation'], [8, 'PlayStation 2'], [9, 'PlayStation 3'],
    [11, 'Xbox'], [12, 'Xbox 360'], [13, 'DOS'], [18, 'Nintendo Entertainment System'], [19, 'Super Nintendo Entertainment System'], [20, 'Nintendo DS'], [21, 'Nintendo GameCube'],
    [24, 'Game Boy Advance'], [29, 'Sega Mega Drive/Genesis'], [33, 'Game Boy'], [34, 'Android'], [37, 'Nintendo 3DS'], [38, 'PlayStation Portable'], [41, 'Wii U'],
    [48, 'PlayStation 4'], [49, 'Xbox One'], [130, 'Nintendo Switch'], [167, 'PlayStation 5'], [169, 'Xbox Series X|S'], [508, 'Nintendo Switch 2']]
export const GAME_TABLES = ['games', 'plays', 'platforms'] as const

const now = () => new Date().toISOString()
const day = (v: unknown) => (v === null || v === undefined || v === '' ? null : checkDay(v))
const text = (v: unknown, max: number) => { if (v === null || v === undefined || v === '') return null; if (typeof v !== 'string' || v.length > max) throw new InputError('Invalid text'); return v }
const int = (v: unknown) => { if (v === null || v === undefined || v === '') return null; if (!Number.isSafeInteger(v) || (v as number) <= 0) throw new InputError('Invalid number'); return v as number }
const hours = (v: unknown) => { if (v === null || v === undefined || v === '') return null; if (typeof v !== 'number' || !(v >= 0 && v < 100000)) throw new InputError('Invalid hours'); return v }
export function checkStatus(v: unknown): string { if (!(STATUSES as readonly unknown[]).includes(v)) throw new InputError('Invalid status'); return v as string }
const result = (v: unknown) => { if (!RESULTS.includes(v as string)) throw new InputError('Invalid result'); return v as string }

export class Games {
    s: Store
    constructor(s: Store) {
        this.s = s
        s.db.exec(`
CREATE TABLE IF NOT EXISTS platforms (id INTEGER PRIMARY KEY, name TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS games (
    igdb INTEGER PRIMARY KEY, name TEXT NOT NULL, slug TEXT, release_date TEXT, year INTEGER, summary TEXT, genres TEXT NOT NULL DEFAULT '[]',
    platforms TEXT NOT NULL DEFAULT '[]', companies TEXT NOT NULL DEFAULT '[]', cover TEXT, art TEXT, igdb_rating REAL, fetched INTEGER NOT NULL DEFAULT 0,
    status TEXT NOT NULL, rating REAL, note TEXT, deleted INTEGER NOT NULL DEFAULT 0, added_at TEXT NOT NULL, rev INTEGER NOT NULL DEFAULT 0, updated_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS plays (
    uid TEXT PRIMARY KEY, igdb INTEGER NOT NULL REFERENCES games(igdb), result TEXT NOT NULL, platform INTEGER, played_on INTEGER, started TEXT, finished TEXT,
    hours REAL, full INTEGER NOT NULL DEFAULT 0, deleted INTEGER NOT NULL DEFAULT 0, rev INTEGER NOT NULL DEFAULT 0, created_at TEXT NOT NULL, updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS plays_igdb ON plays(igdb);`)
        const st = s.db.prepare('INSERT OR IGNORE INTO platforms VALUES (?,?)')
        s.tx(() => { for (const p of PLATFORMS) st.run(...p) })
    }
    #row(igdb: number): any {
        const g = this.s.db.prepare('SELECT * FROM games WHERE igdb=?').get(igdb)
        if (!g) throw new InputError('Game not found')
        return g
    }
    has(igdb: number): boolean { return !!this.s.db.prepare('SELECT 1 FROM games WHERE igdb=? AND deleted=0').get(igdb) }
    /** Añade un juego (o recupera uno que se quitó). */
    add(g: GameData, status: unknown, rating: unknown, addedAt = now()): void {
        const st = checkStatus(status), r = checkRating(rating)
        this.s.db.prepare(`INSERT INTO games (igdb,name,status,rating,added_at,rev,updated_at) VALUES (?,?,?,?,?,?,?)
            ON CONFLICT(igdb) DO UPDATE SET status=excluded.status, rating=excluded.rating, added_at=excluded.added_at, deleted=0, rev=excluded.rev, updated_at=excluded.updated_at`)
            .run(g.igdb, g.name, st, r, addedAt, this.s.rev(), now())
        if (g.slug) this.fill(g)
    }
    /** Pone los datos de IGDB. */
    fill(g: GameData): void {
        this.s.db.prepare(`UPDATE games SET name=?,slug=?,release_date=?,year=?,summary=?,genres=?,platforms=?,companies=?,cover=?,art=?,igdb_rating=?,fetched=1 WHERE igdb=?`)
            .run(g.name, g.slug, g.releaseDate, g.year, g.summary, JSON.stringify(g.genres), JSON.stringify(g.platforms), JSON.stringify(g.companies), g.cover, g.art, g.igdbRating, g.igdb)
    }
    exists(igdb: number): boolean { return !!this.s.db.prepare('SELECT 1 FROM games WHERE igdb=?').get(igdb) }
    nameOf(igdb: number): string { return this.#row(igdb).name }
    notFound(igdb: number): void { this.s.db.prepare('UPDATE games SET fetched=2 WHERE igdb=?').run(igdb) }
    /** Cambia el id de un juego (con sus partidas): para los de Backloggd cuyo id no era el de IGDB. Dentro de una transacción. */
    rekey(from: number, to: number): void {
        this.s.db.exec('PRAGMA defer_foreign_keys=ON')
        this.s.db.prepare('UPDATE plays SET igdb=? WHERE igdb=?').run(to, from)
        this.s.db.prepare('UPDATE games SET igdb=? WHERE igdb=?').run(to, from)
    }
    missing(): number[] { return (this.s.db.prepare('SELECT igdb FROM games WHERE fetched=0 AND deleted=0').all() as any[]).map((g) => g.igdb) }
    setPlatforms(list: { id: number; name: string }[]): void {
        const st = this.s.db.prepare('INSERT INTO platforms VALUES (?,?) ON CONFLICT(id) DO UPDATE SET name=excluded.name')
        this.s.tx(() => { for (const p of list) st.run(p.id, p.name) })
    }
    edit(igdb: number, c: any): void {
        const g = this.#row(igdb)
        // -- La fecha de alta llega como día; si es el mismo, se queda la hora que tenía (ordena los del mismo día).
        const added = c.addedAt === undefined ? g.added_at : checkDay(c.addedAt) === g.added_at.slice(0, 10) ? g.added_at : c.addedAt + 'T12:00:00.000Z'
        if (added.slice(0, 10) > now().slice(0, 10)) throw new InputError('The date is in the future')
        this.s.db.prepare('UPDATE games SET status=?, rating=?, note=?, added_at=?, rev=?, updated_at=? WHERE igdb=?').run(
            c.status === undefined ? g.status : checkStatus(c.status), c.rating === undefined ? g.rating : checkRating(c.rating),
            c.note === undefined ? g.note : text(c.note, 20000), added, this.s.rev(), now(), igdb)
    }
    setDeleted(igdb: number, deleted: boolean): void {
        this.#row(igdb)
        this.s.db.prepare('UPDATE games SET deleted=?, rev=?, updated_at=? WHERE igdb=?').run(deleted ? 1 : 0, this.s.rev(), now(), igdb)
    }
    #fields(c: any) {
        const f = { result: result(c.result), platform: int(c.platform), playedOn: int(c.playedOn), started: day(c.started), finished: day(c.finished), hours: hours(c.hours), full: c.full === true ? 1 : 0 }
        if (f.started && f.finished && f.started > f.finished) throw new InputError('The finish date is before the start date')
        return f
    }
    addPlay(igdb: number, c: any, createdAt = now()): string {
        this.#row(igdb)
        const f = this.#fields(c), uid = randomUUID()
        this.s.db.prepare('INSERT INTO plays (uid,igdb,result,platform,played_on,started,finished,hours,full,rev,created_at,updated_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?)')
            .run(uid, igdb, f.result, f.platform, f.playedOn, f.started, f.finished, f.hours, f.full, this.s.rev(), createdAt, now())
        return uid
    }
    /** Si es la última partida, su resultado pasa a ser el estado del juego. */
    syncStatus(uid: string): void {
        const p = this.s.db.prepare('SELECT igdb, result FROM plays WHERE uid=?').get(uid) as any
        const last = this.s.db.prepare("SELECT uid FROM plays WHERE igdb=? AND deleted=0 ORDER BY COALESCE(finished, started, substr(created_at,1,10)) DESC, created_at DESC LIMIT 1").get(p.igdb) as any
        if (last?.uid === uid) this.edit(p.igdb, { status: p.result })
    }
    editPlay(uid: string, c: any): void {
        const p = this.s.db.prepare('SELECT * FROM plays WHERE uid=? AND deleted=0').get(uid) as any
        if (!p) throw new InputError('Playthrough not found')
        const f = this.#fields({ result: p.result, platform: p.platform, playedOn: p.played_on, started: p.started, finished: p.finished, hours: p.hours, full: !!p.full, ...c })
        this.s.db.prepare('UPDATE plays SET result=?,platform=?,played_on=?,started=?,finished=?,hours=?,full=?,rev=?,updated_at=? WHERE uid=?')
            .run(f.result, f.platform, f.playedOn, f.started, f.finished, f.hours, f.full, this.s.rev(), now(), uid)
    }
    setPlayDeleted(uid: string, deleted: boolean): void {
        if (!this.s.db.prepare('UPDATE plays SET deleted=?, rev=?, updated_at=? WHERE uid=?').run(deleted ? 1 : 0, this.s.rev(), now(), uid).changes) throw new InputError('Playthrough not found')
    }
    /** Se apuntó el juego que no era: las partidas pasan al bueno y el malo se quita. Si el bueno no estaba, se queda con el
     *  estado, la nota, las notas y la fecha de alta del malo; si ya estaba, conserva lo suyo. Dentro de una transacción. */
    change(from: number, g: GameData): { uids: string[]; created: boolean } {
        const old = this.#row(from), to = g.igdb
        if (old.deleted) throw new InputError('Game not found')
        if (from === to) throw new InputError('It is the same game')
        const created = !this.has(to)
        if (created) {
            this.add(g, old.status, old.rating, old.added_at)
            if (old.note) this.edit(to, { note: old.note })
        }
        const uids = (this.s.db.prepare('SELECT uid FROM plays WHERE igdb=? AND deleted=0').all(from) as { uid: string }[]).map((p) => p.uid)
        const st = this.s.db.prepare('UPDATE plays SET igdb=?, rev=?, updated_at=? WHERE uid=?')
        for (const u of uids) st.run(to, this.s.rev(), now(), u)
        this.setDeleted(from, true)
        return { uids, created }
    }
    /** Deshace change(): el malo vuelve con sus partidas; el bueno se quita si lo creó el cambio. */
    unchange(from: number, to: number, uids: string[], created: boolean): void {
        this.#row(from)
        this.#row(to)
        this.setDeleted(from, false)
        const st = this.s.db.prepare('UPDATE plays SET igdb=?, rev=?, updated_at=? WHERE uid=? AND igdb=?')
        for (const u of uids) st.run(from, this.s.rev(), now(), u, to)
        if (created) this.setDeleted(to, true)
    }
    list() {
        const by = new Map<number, any[]>()
        for (const p of this.s.db.prepare('SELECT * FROM plays WHERE deleted=0 ORDER BY COALESCE(finished, started, substr(created_at,1,10)) DESC, created_at DESC').all() as any[]) {
            const a = by.get(p.igdb) ?? []
            a.push({ uid: p.uid, result: p.result, platform: p.platform, playedOn: p.played_on, started: p.started, finished: p.finished, hours: p.hours, full: p.full === 1 })
            by.set(p.igdb, a)
        }
        return {
            platforms: Object.fromEntries((this.s.db.prepare('SELECT * FROM platforms').all() as any[]).map((p) => [p.id, p.name])),
            games: (this.s.db.prepare('SELECT * FROM games WHERE deleted=0').all() as any[]).map((g) => ({
                igdb: g.igdb, name: g.name, slug: g.slug, releaseDate: g.release_date, year: g.year, summary: g.summary, genres: JSON.parse(g.genres), platforms: JSON.parse(g.platforms),
                companies: JSON.parse(g.companies), cover: g.cover, art: g.art, igdbRating: g.igdb_rating, fetched: g.fetched, status: g.status, rating: g.rating, note: g.note,
                addedAt: g.added_at, plays: by.get(g.igdb) ?? [],
            })),
        }
    }
    /** El JSON de Toolkittd (Backloggd). Lo que ya está aquí (o se quitó aquí) no se toca. */
    importBackloggd(list: unknown): { added: number; skipped: number } {
        if (!Array.isArray(list) || !list.every((x) => x?.game_log && typeof x.name === 'string' && /^\d+$/.test(String(x.id)))) throw new InputError('Not a Backloggd export (the Toolkittd JSON)')
        const RES: Record<string, string> = { completed: 'done', retired: 'endless', shelved: 'shelved', abandoned: 'dropped', played: 'played' }
        const when = (v: unknown) => { const d = new Date(`${v} 12:00 UTC`); return Number.isNaN(d.getTime()) ? now() : d.toISOString() }
        const iso = (v: unknown) => { try { return day(v) } catch { return null } }
        const stars = (v: unknown) => (typeof v === 'number' && v >= 1 && v <= 10 ? Math.round(v) / 2 : null)
        let added = 0, skipped = 0
        this.s.tx(() => {
            for (const x of list as any[]) {
                const igdb = Number(x.id), log = x.game_log, plays = Object.values(x.playthroughs ?? {}) as any[]
                if (this.s.db.prepare('SELECT 1 FROM games WHERE igdb=?').get(igdb)) { skipped++; continue }
                const played = RES[log.status] ?? 'played'
                const status = log.is_playing ? 'playing' : log.is_play ? played : log.is_backlog ? 'backlog' : log.is_wishlist ? 'wish' : played
                const created = plays.map((p) => when(p.created_at)).sort()[0] ?? now()
                this.add({ igdb, name: x.name } as GameData, status, stars(log.rating), created)
                const notes = plays.map((p) => p.review).filter(Boolean).join('\n\n').slice(0, 20000)
                if (notes) this.edit(igdb, { note: notes })
                for (const p of plays) {
                    // -- Backloggd guarda el resultado por juego, no por partida.
                    const a = iso(p.start_date), b = iso(p.finish_date), h = (Number(p.hours_played) || 0) + (Number(p.mins_played) || 0) / 60
                    this.addPlay(igdb, { result: RESULTS.includes(status) ? status : 'played', platform: p.platform || null, playedOn: p.played_platform && p.played_platform !== p.platform ? p.played_platform : null,
                        started: a && b && a > b ? null : a, finished: b, hours: h || null, full: p.is_master === true }, when(p.created_at))
                }
                added++
            }
        })
        return { added, skipped }
    }
}
