// K-Log. Solo escucha en 127.0.0.1: en el VPS, detrás de Caddy y Authelia.
// Ajustes por entorno: PORT, KLOG_DATA, KLOG_HOST (dominio público), TMDB_KEY, TMDB_LANGUAGE; en local, data/config.json.
import http from 'node:http'
import { createHash, randomBytes, randomUUID, timingSafeEqual } from 'node:crypto'
import { existsSync, mkdirSync, readFileSync } from 'node:fs'
import { chmod, readFile, rename, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { InputError, Store } from './db.ts'
import { Igdb, IgdbError, type GameData } from './igdb.ts'
import { refreshImdb } from './imdb.ts'
import { changes, push } from './sync.ts'
import { Tmdb } from './tmdb.ts'

const root = join(import.meta.dirname, '..'), data = process.env.KLOG_DATA ?? join(root, 'data'), images = join(data, 'images')
mkdirSync(images, { recursive: true })
const cfgFile = join(data, 'config.json')
const cfg = existsSync(cfgFile) ? JSON.parse(readFileSync(cfgFile, 'utf8')) : {}
const port = Number(process.env.PORT ?? 4030)
const store = new Store(join(data, 'klog.db'))
const tmdb = new Tmdb(process.env.TMDB_KEY ?? cfg.tmdbKey ?? '', process.env.TMDB_LANGUAGE ?? cfg.language ?? 'es-ES')
const igdb = new Igdb(cfg.twitchId ?? '', cfg.twitchSecret ?? '')
const hosts = new Set([`127.0.0.1:${port}`, `localhost:${port}`, ...(process.env.KLOG_HOST ? [process.env.KLOG_HOST] : [])])
const FILES: Record<string, [string, string]> = {
    '/': ['index.html', 'text/html; charset=utf-8'], '/app.js': ['app.js', 'text/javascript; charset=utf-8'],
    '/games.js': ['games.js', 'text/javascript; charset=utf-8'], '/app.css': ['app.css', 'text/css; charset=utf-8'], '/geist.woff2': ['geist.woff2', 'font/woff2'], '/icon.svg': ['icon.svg', 'image/svg+xml'],
}
const HEADERS = {
    'content-security-policy': "default-src 'self'; img-src 'self' data:; style-src 'self' 'unsafe-inline'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'",
    'x-content-type-options': 'nosniff', 'referrer-policy': 'same-origin',
}

async function body(req: http.IncomingMessage, max = 64 * 1024): Promise<any> {
    const parts: Buffer[] = []
    let size = 0
    for await (const c of req) {
        size += c.length
        if (size > max) throw new InputError('Too large')
        parts.push(c)
    }
    let v: unknown
    try { v = JSON.parse(Buffer.concat(parts).toString('utf8') || '{}') } catch { throw new InputError('Invalid JSON') }
    if (!v || typeof v !== 'object') throw new InputError('Invalid JSON')
    return v
}

const inflight = new Map<string, Promise<Buffer>>()
async function image(size: string, file: string): Promise<Buffer> {
    const path = join(images, `${size}-${file}`)
    try { return await readFile(path) } catch { /* todavía no está */ }
    const key = `${size}/${file}`
    let p = inflight.get(key)
    if (!p) {
        p = (async () => {
            const game = size.startsWith('t_')
            const r = await fetch(game ? `https://images.igdb.com/igdb/image/upload/${key}` : `https://image.tmdb.org/t/p/${key}`, { signal: AbortSignal.timeout(20000) })
            if (!r.ok) throw new Error(`Image: ${r.status}`)
            const b = Buffer.from(await r.arrayBuffer())
            // Solo se guardan las de películas de la lista (no las de las búsquedas).
            const ours = game ? store.db.prepare('SELECT 1 FROM games WHERE cover=? OR art=?').get(file.slice(0, -4), file.slice(0, -4))
                : store.db.prepare('SELECT 1 FROM movies WHERE poster=? OR backdrop=?').get('/' + file, '/' + file)
            if (!['w92', 'w154', 't_cover_small'].includes(size) && ours) {
                const tmp = `${path}.${randomUUID()}.part`
                await writeFile(tmp, b)
                await rename(tmp, path)
            }
            return b
        })().finally(() => inflight.delete(key))
        inflight.set(key, p)
    }
    return p
}

let imdbTimer: NodeJS.Timeout | undefined, imdbBusy = false
async function imdb() {
    if (imdbBusy) return
    imdbBusy = true
    try { console.log(`IMDb: ${await refreshImdb(store)} notas`) } catch (e) { console.error('IMDb:', (e as Error).message) } finally { imdbBusy = false }
}
// Tras añadir una película, las notas se piden un rato después (una sola vez aunque se añadan varias).
function imdbSoon() {
    clearTimeout(imdbTimer)
    imdbTimer = setTimeout(imdb, 60000).unref()
}
function imdbIfOld() {
    const at = (store.db.prepare("SELECT value FROM meta WHERE key='imdb_at'").get() as any)?.value
    if (!at || Date.now() - Date.parse(at) > 3 * 864e5) void imdb()
}
async function ensure(id: number): Promise<void> {
    if (!Number.isSafeInteger(id) || id <= 0) throw new InputError('Invalid movie')
    if (store.has(id)) return
    store.saveMovie(await tmdb.details(id))
    imdbSoon()
}

// -- Completa con IGDB los juegos que aún no tienen ficha (los de Backloggd) y los nombres de las plataformas.
let filling = false, fillError = ''
async function fillGames() {
    if (filling || !igdb.ready) return
    filling = true
    fillError = ''
    try {
        const ids = store.games.missing()
        if (ids.length) {
            store.games.setPlatforms(await igdb.platforms())
            // -- Solo si el nombre cuadra; si no, se busca por el nombre.
            const fold = (s: string) => s.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().replace(/[^\p{L}\p{N}]/gu, '')
            const same = (a: string, b: string) => { const x = fold(a), y = fold(b); return x === y || (x.length > 3 && y.length > 3 && (x.includes(y) || y.includes(x))) }
            const got = new Map((await igdb.games(ids)).map((g) => [g.igdb, g])), doubt: number[] = []
            store.tx(() => { for (const id of ids) { const g = got.get(id); if (g && same(g.name, store.games.nameOf(id))) store.games.fill(g); else doubt.push(id) } })
            for (const id of doubt) {
                const name = store.games.nameOf(id), hit = (await igdb.search(name)).find((g) => fold(g.name) === fold(name))
                store.tx(() => { if (hit && !store.games.exists(hit.igdb)) { store.games.rekey(id, hit.igdb); store.games.fill(hit) } else store.games.notFound(id) })
            }
            console.log(`IGDB: ${ids.length} games, ${doubt.length} looked up by name`)
        }
    } catch (e) { fillError = (e as Error).message; console.error('IGDB:', fillError) } finally { filling = false }
}
async function saveConfig(change: Record<string, unknown>) {
    Object.assign(cfg, change)
    const tmp = `${cfgFile}.part`
    await writeFile(tmp, JSON.stringify(cfg, null, 2), { mode: 0o600 })
    await chmod(tmp, 0o600)
    await rename(tmp, cfgFile)
}
const key = (v: unknown) => { if (typeof v !== 'string' || !/^[\w.-]{8,600}$/.test(v.trim())) throw new InputError('Invalid key'); return v.trim() }
const sha = (s: string) => createHash('sha256').update(s).digest()
// -- K-Movies entra con su clave (en el VPS, /sync/ va sin Authelia). Se guarda solo su huella.
function kmoviesAllowed(req: http.IncomingMessage): boolean {
    const m = /^Bearer (\S+)$/.exec(req.headers.authorization ?? ''), want = cfg.syncHash
    return !!m && typeof want === 'string' && timingSafeEqual(sha(m[1]), Buffer.from(want, 'hex'))
}
async function syncApi(req: http.IncomingMessage, url: URL): Promise<unknown> {
    const p = url.pathname, m = req.method
    if (m === 'GET' && p === '/sync/ping') return { ok: true, app: 'k-log' }
    if (m === 'GET' && p === '/sync/changes') {
        const since = Number(url.searchParams.get('since') ?? 0)
        if (!Number.isSafeInteger(since) || since < 0) throw new InputError('Invalid revision')
        return changes(store, since)
    }
    if (m === 'POST' && p === '/sync/push') {
        const r = push(store, await body(req, 32e6))
        imdbSoon()
        return r
    }
    return undefined
}
// -- La vista pública (/public/): solo lectura, sin Authelia. Qué enseña se elige en Settings.
const PUBLIC = { enabled: false, movies: true, games: true, ratings: true }
const pub = (): typeof PUBLIC => ({ ...PUBLIC, ...(cfg.public ?? {}) })
async function settings(b: any): Promise<string | undefined> {
    if (b.public !== undefined) {
        const v = { ...pub() }
        for (const k of Object.keys(PUBLIC) as (keyof typeof PUBLIC)[]) if (typeof b.public?.[k] === 'boolean') v[k] = b.public[k]
        await saveConfig({ public: v })
    }
    // -- Una clave nueva para K-Movies: se enseña una vez y la anterior deja de valer.
    if (b.newSyncKey === true) {
        const k = randomBytes(24).toString('base64url')
        await saveConfig({ syncHash: sha(k).toString('hex') })
        return k
    }
    if (b.tmdbKey !== undefined) {
        const t = new Tmdb(key(b.tmdbKey), tmdb.language)
        try { await t.search('Alien') } catch { throw new InputError('TMDb rejected that key') }
        await saveConfig({ tmdbKey: t.key })
        tmdb.key = t.key
    }
    if (b.twitchId !== undefined || b.twitchSecret !== undefined) {
        const id = key(b.twitchId), secret = key(b.twitchSecret)
        await new Igdb(id, secret).login()
        await saveConfig({ twitchId: id, twitchSecret: secret })
        igdb.set(id, secret)
        void fillGames()
    }
}

const yearOf = (url: URL) => { const y = Number(url.searchParams.get('year')); return Number.isInteger(y) && y > 1870 && y < 2200 ? y : null }
async function api(req: http.IncomingMessage, url: URL): Promise<unknown> {
    const p = url.pathname.slice(5).split('/'), m = req.method
    if (m === 'GET' && p[0] === 'movies' && p.length === 1) return store.list()
    if (m === 'GET' && p[0] === 'search') {
        const q = (url.searchParams.get('q') ?? '').trim().slice(0, 200)
        return q ? tmdb.search(q, yearOf(url)) : []
    }
    if (m === 'POST' && p[0] === 'movies' && p.length === 1) {
        const b = await body(req)
        await ensure(b.tmdb)
        if (b.watchlist === true) { store.setWatchlist(b.tmdb, true); return { ok: true } }
        return { uid: store.addViewing(b.tmdb, b.day, b.rating) }
    }
    if (p[0] === 'movies' && p.length === 2) {
        const id = Number(p[1])
        if (m === 'DELETE') return store.removeMovie(id)
        if (m === 'POST') {
            // -- Cambiarla por otra (se apuntó la que no era); con uids, solo esos (deshacer).
            const b = await body(req)
            await ensure(b.to)
            return store.moveMovie(id, b.to, Array.isArray(b.uids) ? b.uids.filter((u: unknown) => typeof u === 'string') : undefined)
        }
        if (m === 'PATCH') { store.setWatchlist(id, (await body(req)).watchlist === true); return { ok: true } }
    }
    if (p[0] === 'viewings' && p.length === 2) {
        if (m === 'PATCH') { store.editViewing(p[1], await body(req)); return { ok: true } }
        if (m === 'DELETE') { store.setDeleted(p[1], true); return { ok: true } }
        if (m === 'POST') { store.setDeleted(p[1], false); return { ok: true } }
    }
    if (p[0] === 'settings') {
        const syncKey = m === 'PATCH' ? await settings(await body(req)) : undefined
        if (m === 'GET' || m === 'PATCH') return { tmdb: !!tmdb.key, igdb: igdb.ready, missing: store.games.missing().length, filling, fillError,
            public: pub(), kmovies: !!cfg.syncHash, kmoviesAt: (store.db.prepare("SELECT value FROM meta WHERE key='kmovies_at'").get() as any)?.value ?? null, syncKey }
    }
    if (p[0] === 'games' && p.length === 1) {
        if (m === 'GET') return store.games.list()
        if (m === 'POST') {
            const b = await body(req)
            if (!Number.isSafeInteger(b.igdb) || b.igdb <= 0) throw new InputError('Invalid game')
            if (store.games.has(b.igdb)) throw new InputError('That game is already here')
            const [g] = await igdb.games([b.igdb])
            if (!g) throw new InputError('IGDB has no such game')
            store.games.add(g, b.status, b.rating)
            return { ok: true }
        }
    }
    if (m === 'GET' && p[0] === 'gamesearch') {
        const q = (url.searchParams.get('q') ?? '').trim().slice(0, 200)
        return q ? igdb.search(q, yearOf(url)) : []
    }
    if (p[0] === 'games' && p.length === 2) {
        const id = Number(p[1])
        if (m === 'PATCH') { store.games.edit(id, await body(req)); return { ok: true } }
        if (m === 'DELETE') { store.games.setDeleted(id, true); return { ok: true } }
        if (m === 'POST') { store.games.setDeleted(id, false); return { ok: true } }
    }
    if (m === 'POST' && p[0] === 'games' && p[2] === 'change' && p.length === 3) {
        // -- Cambiarlo por otro (se apuntó el que no era); con undo, volver atrás.
        const id = Number(p[1]), b = await body(req)
        if (!Number.isSafeInteger(b.to) || b.to <= 0) throw new InputError('Invalid game')
        if (b.undo === true) {
            const uids = Array.isArray(b.uids) ? b.uids.filter((u: unknown) => typeof u === 'string') : []
            store.tx(() => store.games.unchange(b.to, id, uids, b.created === true))
            return { ok: true }
        }
        const [g] = store.games.has(b.to) ? [{ igdb: b.to, name: store.games.nameOf(b.to) } as GameData] : await igdb.games([b.to])
        if (!g) throw new InputError('IGDB has no such game')
        return store.tx(() => store.games.change(id, g))
    }
    if (m === 'POST' && p[0] === 'games' && p[2] === 'plays') {
        const b = await body(req)
        return store.tx(() => { const uid = store.games.addPlay(Number(p[1]), b); store.games.syncStatus(uid); return { uid } })
    }
    if (p[0] === 'plays' && p.length === 2) {
        if (m === 'PATCH') { const b = await body(req); store.tx(() => { store.games.editPlay(p[1], b); store.games.syncStatus(p[1]) }); return { ok: true } }
        if (m === 'DELETE') { store.games.setPlayDeleted(p[1], true); return { ok: true } }
        if (m === 'POST') { store.games.setPlayDeleted(p[1], false); return { ok: true } }
    }
    if (m === 'POST' && p[0] === 'backloggd') {
        const r = store.games.importBackloggd((await body(req, 32e6)).list)
        void fillGames()
        return r
    }
    if (m === 'POST' && p[0] === 'export') return store.letterboxd((await body(req)).onlyNew === true)
    if (m === 'POST' && p[0] === 'exported') {
        const u = (await body(req, 8e6)).uids
        if (!Array.isArray(u) || !u.every((x) => typeof x === 'string')) throw new InputError('Invalid list')
        store.markExported(u)
        return { ok: true }
    }
    if (m === 'GET' && p[0] === 'backup') return store.backup()
    if (m === 'POST' && p[0] === 'restore') {
        const b = await body(req, 64e6)
        // Antes de sustituir nada, una copia de lo que hay.
        await writeFile(join(data, `before-restore-${new Date().toISOString().replace(/[:.]/g, '-')}.json`), JSON.stringify(store.backup()))
        return store.restore(b)
    }
    return undefined
}

function sendImage(res: http.ServerResponse, b: Buffer, file: string, scope: string) {
    res.writeHead(200, { ...HEADERS, 'content-type': file.endsWith('png') ? 'image/png' : 'image/jpeg', 'cache-control': `${scope}, max-age=31536000, immutable` }).end(b)
}
async function sendFile(req: http.IncomingMessage, res: http.ServerResponse, f: [string, string], extra: Record<string, string> = {}) {
    const b = await readFile(join(root, 'public', f[0])), tag = `"${createHash('sha1').update(b).digest('hex')}"`
    // -- The 304 carries the same headers: a cache keeps the ones it stored otherwise (an old CSP, say, from before
    // -- KobaNet could frame K-Log, and the app's WebView kept blocking it).
    if (req.headers['if-none-match'] === tag) return void res.writeHead(304, { ...HEADERS, ...extra, 'cache-control': 'no-cache', etag: tag }).end()
    res.writeHead(200, { ...HEADERS, ...extra, 'content-type': f[1], 'cache-control': 'no-cache', etag: tag }).end(b)
}
const IMG = /^\/img\/(w92|w154|w342|w780|t_cover_small|t_cover_big|t_720p)\/([A-Za-z0-9_-]+\.(?:jpg|png))$/

/** /public/…: solo GET y solo lo que se ha elegido enseñar (sin notas de texto, ni ajustes, ni claves). */
async function publicView(req: http.IncomingMessage, res: http.ServerResponse, path: string, json: (c: number, v: unknown) => void) {
    const robots = { 'x-robots-tag': 'noindex, nofollow' }
    const v = pub()
    if (!v.enabled) return void res.writeHead(404, { ...HEADERS, ...robots, 'content-type': 'text/plain; charset=utf-8' }).end('This page is not public.')
    if (req.method !== 'GET' && req.method !== 'HEAD') return json(405, { error: 'Read only' })
    if (path === '/api/public') return json(200, v)
    if (path === '/api/movies') {
        if (!v.movies) return json(200, [])
        return json(200, store.list().map((m) => ({ ...m, viewings: m.viewings.map((x) => ({ ...x, rating: v.ratings ? x.rating : null })) })))
    }
    if (path === '/api/games') {
        if (!v.games) return json(200, { platforms: {}, games: [] })
        const g = store.games.list()
        return json(200, { ...g, games: g.games.map((x) => ({ ...x, note: null, rating: v.ratings ? x.rating : null })) })
    }
    const img = path.match(IMG)
    if (img) {
        // -- Solo imágenes de lo que hay en la lista: nadie puede usar esto para descargar otras.
        const id = img[2].slice(0, -4)
        const ours = img[1].startsWith('t_') ? v.games && store.db.prepare('SELECT 1 FROM games WHERE deleted=0 AND (cover=? OR art=?)').get(id, id)
            : v.movies && store.db.prepare('SELECT 1 FROM movies WHERE poster=? OR backdrop=?').get('/' + img[2], '/' + img[2])
        if (!ours) return json(404, { error: 'Not found' })
        return sendImage(res, await image(img[1], img[2]), img[2], 'public')
    }
    const f = FILES[path]
    if (!f) return json(404, { error: 'Not found' })
    return sendFile(req, res, f, robots)
}

http.createServer(async (req, res) => {
    const json = (code: number, v: unknown) => void res.writeHead(code, { ...HEADERS, 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' }).end(JSON.stringify(v))
    try {
        // Contra páginas ajenas: solo nuestros nombres y, para cambiar algo, una cabecera que otra web no puede poner.
        if (!hosts.has(req.headers.host ?? '')) return json(421, { error: 'Invalid host' })
        const url = new URL(req.url ?? '/', 'http://x')
        if (url.pathname.startsWith('/sync/')) {
            if (url.pathname !== '/sync/ping' && !kmoviesAllowed(req)) return json(401, { error: 'Wrong sync key' })
            const r = await syncApi(req, url)
            return r === undefined ? json(404, { error: 'Not found' }) : json(200, r)
        }
        if (url.pathname === '/public') return void res.writeHead(308, { location: '/public/' }).end()
        if (url.pathname.startsWith('/public/')) return await publicView(req, res, url.pathname.slice(7), json)
        if (req.method !== 'GET' && req.headers['x-klog'] !== '1') return json(403, { error: 'Not allowed' })
        if (url.pathname.startsWith('/api/')) {
            const r = await api(req, url)
            return r === undefined ? json(404, { error: 'Not found' }) : json(200, r)
        }
        const img = url.pathname.match(IMG)
        if (img) return sendImage(res, await image(img[1], img[2]), img[2], 'private')
        const f = FILES[url.pathname]
        if (!f) return json(404, { error: 'Not found' })
        await sendFile(req, res, f)
    } catch (e) {
        const known = e instanceof InputError || e instanceof IgdbError
        if (!known) console.error(req.method, req.url?.split('?')[0], (e as Error).message)
        if (res.headersSent) return void res.destroy()
        json(known ? 400 : 502, { error: (e as Error).message })
    }
}).listen(port, '127.0.0.1', () => console.log(`K-Log en http://localhost:${port}`))
// -- Los pósters y portadas de la lista, descargados de antemano: así nadie espera a TMDb o IGDB al verlos.
let warming = false
async function warmImages() {
    if (warming) return
    warming = true
    try {
        const want = [
            ...(store.db.prepare('SELECT poster p FROM movies WHERE poster IS NOT NULL').all() as any[]).map((r) => ['w342', r.p.slice(1)]),
            ...(store.db.prepare('SELECT cover p FROM games WHERE cover IS NOT NULL AND deleted=0').all() as any[]).map((r) => ['t_cover_big', r.p + '.jpg']),
        ].filter(([s, f]) => /^[A-Za-z0-9_-]+\.(jpg|png)$/.test(f) && !existsSync(join(images, `${s}-${f}`)))
        let done = 0
        const next = async (): Promise<void> => {
            const job = want.shift()
            if (!job) return
            try { await image(job[0], job[1]); done++ } catch { /* la próxima vez */ }
            return next()
        }
        await Promise.all([next(), next(), next(), next()])
        if (done) console.log(`Images: ${done} downloaded`)
    } finally { warming = false }
}
setTimeout(() => { imdbIfOld(); void fillGames().then(warmImages) }, 5000).unref()
setInterval(() => void warmImages(), 10 * 60000).unref()
setInterval(imdbIfOld, 6 * 36e5).unref()
