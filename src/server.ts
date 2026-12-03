// K-Log. Solo escucha en 127.0.0.1: en el VPS, detrás de Caddy y Authelia.
// Ajustes por entorno: PORT, KLOG_DATA, KLOG_HOST (dominio público), TMDB_KEY, TMDB_LANGUAGE; en local, data/config.json.
import http from 'node:http'
import { createHash, randomUUID } from 'node:crypto'
import { existsSync, mkdirSync, readFileSync } from 'node:fs'
import { readFile, rename, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { InputError, Store } from './db.ts'
import { refreshImdb } from './imdb.ts'
import { Tmdb } from './tmdb.ts'

const root = join(import.meta.dirname, '..'), data = process.env.KLOG_DATA ?? join(root, 'data'), images = join(data, 'images')
mkdirSync(images, { recursive: true })
const cfgFile = join(data, 'config.json')
const cfg = existsSync(cfgFile) ? JSON.parse(readFileSync(cfgFile, 'utf8')) : {}
const port = Number(process.env.PORT ?? 4030)
const store = new Store(join(data, 'klog.db'))
const tmdb = new Tmdb(process.env.TMDB_KEY ?? cfg.tmdbKey ?? '', process.env.TMDB_LANGUAGE ?? cfg.language ?? 'es-ES')
const hosts = new Set([`127.0.0.1:${port}`, `localhost:${port}`, ...(process.env.KLOG_HOST ? [process.env.KLOG_HOST] : [])])
const FILES: Record<string, [string, string]> = {
    '/': ['index.html', 'text/html; charset=utf-8'], '/app.js': ['app.js', 'text/javascript; charset=utf-8'],
    '/app.css': ['app.css', 'text/css; charset=utf-8'], '/geist.woff2': ['geist.woff2', 'font/woff2'], '/icon.svg': ['icon.svg', 'image/svg+xml'],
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
        if (size > max) throw new InputError('Demasiado grande')
        parts.push(c)
    }
    let v: unknown
    try { v = JSON.parse(Buffer.concat(parts).toString('utf8') || '{}') } catch { throw new InputError('JSON no válido') }
    if (!v || typeof v !== 'object') throw new InputError('JSON no válido')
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
            const r = await fetch(`https://image.tmdb.org/t/p/${key}`, { signal: AbortSignal.timeout(20000) })
            if (!r.ok) throw new Error(`Imagen: ${r.status}`)
            const b = Buffer.from(await r.arrayBuffer())
            // Solo se guardan las de películas de la lista (no las de las búsquedas).
            if (size !== 'w92' && store.db.prepare('SELECT 1 FROM movies WHERE poster=? OR backdrop=?').get('/' + file, '/' + file)) {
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
    if (!Number.isSafeInteger(id) || id <= 0) throw new InputError('Película no válida')
    if (store.has(id)) return
    store.saveMovie(await tmdb.details(id))
    imdbSoon()
}

async function api(req: http.IncomingMessage, url: URL): Promise<unknown> {
    const p = url.pathname.slice(5).split('/'), m = req.method
    if (m === 'GET' && p[0] === 'movies' && p.length === 1) return store.list()
    if (m === 'GET' && p[0] === 'search') {
        const q = (url.searchParams.get('q') ?? '').trim().slice(0, 100)
        return q ? tmdb.search(q) : []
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
        if (m === 'PATCH') { store.setWatchlist(id, (await body(req)).watchlist === true); return { ok: true } }
    }
    if (p[0] === 'viewings' && p.length === 2) {
        if (m === 'PATCH') { store.editViewing(p[1], await body(req)); return { ok: true } }
        if (m === 'DELETE') { store.setDeleted(p[1], true); return { ok: true } }
        if (m === 'POST') { store.setDeleted(p[1], false); return { ok: true } }
    }
    if (m === 'POST' && p[0] === 'export') return store.letterboxd((await body(req)).onlyNew === true)
    if (m === 'POST' && p[0] === 'exported') {
        const u = (await body(req, 8e6)).uids
        if (!Array.isArray(u) || !u.every((x) => typeof x === 'string')) throw new InputError('Lista no válida')
        store.markExported(u)
        return { ok: true }
    }
    if (m === 'GET' && p[0] === 'backup') return store.backup()
    if (m === 'POST' && p[0] === 'restore') {
        const b = await body(req, 64e6)
        // Antes de sustituir nada, una copia de lo que hay.
        await writeFile(join(data, `antes-de-restaurar-${new Date().toISOString().replace(/[:.]/g, '-')}.json`), JSON.stringify(store.backup()))
        return store.restore(b)
    }
    return undefined
}

http.createServer(async (req, res) => {
    const json = (code: number, v: unknown) => void res.writeHead(code, { ...HEADERS, 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' }).end(JSON.stringify(v))
    try {
        // Contra páginas ajenas: solo nuestros nombres y, para cambiar algo, una cabecera que otra web no puede poner.
        if (!hosts.has(req.headers.host ?? '')) return json(421, { error: 'Host no válido' })
        if (req.method !== 'GET' && req.headers['x-klog'] !== '1') return json(403, { error: 'No permitido' })
        const url = new URL(req.url ?? '/', 'http://x')
        if (url.pathname.startsWith('/api/')) {
            const r = await api(req, url)
            return r === undefined ? json(404, { error: 'No existe' }) : json(200, r)
        }
        const img = url.pathname.match(/^\/img\/(w92|w342|w780)\/([A-Za-z0-9_-]+\.(?:jpg|png))$/)
        if (img) {
            const b = await image(img[1], img[2])
            return void res.writeHead(200, { ...HEADERS, 'content-type': img[2].endsWith('png') ? 'image/png' : 'image/jpeg', 'cache-control': 'private, max-age=31536000, immutable' }).end(b)
        }
        const f = FILES[url.pathname]
        if (!f) return json(404, { error: 'No existe' })
        const b = await readFile(join(root, 'public', f[0])), tag = `"${createHash('sha1').update(b).digest('hex')}"`
        if (req.headers['if-none-match'] === tag) return void res.writeHead(304).end()
        res.writeHead(200, { ...HEADERS, 'content-type': f[1], 'cache-control': 'no-cache', etag: tag }).end(b)
    } catch (e) {
        if (!(e instanceof InputError)) console.error(req.method, req.url?.split('?')[0], (e as Error).message)
        if (res.headersSent) return void res.destroy()
        json(e instanceof InputError ? 400 : 502, { error: (e as Error).message })
    }
}).listen(port, '127.0.0.1', () => console.log(`K-Log en http://localhost:${port}`))
setTimeout(imdbIfOld, 5000).unref()
setInterval(imdbIfOld, 6 * 36e5).unref()
