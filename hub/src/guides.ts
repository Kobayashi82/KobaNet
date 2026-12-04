// The game guides (guides/ of this repo) at /guias/: their pages and assets, the maps (one SQLite pack per map, built
// by guides/tools/pack_maps.py) and the progress of each guide (a JSON per key in <data>/guides).
//
//   /guias/<page>/…              guides/pages/<page>/… (HTML marked «framed» when it's inside KobaNet)
//   /guias/static/…              guides/static/… (their CSS, JS and Leaflet)
//   /guias/mapdata/<map>/map.json   guides/mapdata/<map>/map.json (the markers, in git)
//   /guias/mapdata/<map>/<path>  <MAPS_DIR>/<map>/pack.sqlite (tiles, photos, icons)
//   /guias/api/store/<key>       GET / PUT the progress

import { createReadStream } from 'node:fs'
import { mkdir, readFile, rename, stat, writeFile } from 'node:fs/promises'
import type http from 'node:http'
import { extname, join, normalize, sep } from 'node:path'
import { DatabaseSync, type StatementSync } from 'node:sqlite'
import { config } from './config.ts'

const TYPES: Record<string, string> = {
    '.html': 'text/html; charset=utf-8',
    '.css': 'text/css; charset=utf-8',
    '.js': 'text/javascript; charset=utf-8',
    '.json': 'application/json; charset=utf-8',
    '.png': 'image/png',
    '.jpg': 'image/jpeg',
    '.jpeg': 'image/jpeg',
    '.webp': 'image/webp',
    '.svg': 'image/svg+xml',
    '.gif': 'image/gif',
    '.ico': 'image/x-icon',
    '.woff2': 'font/woff2',
    '.woff': 'font/woff',
}

const STORE_KEY = /^[a-z0-9][a-z0-9_-]{0,63}$/
const MAX_STORE = 1024 * 1024
const MAP_ID = /^[a-z0-9][a-z0-9_-]{0,40}$/
// -- One line at the start of every page: inside another page (KobaNet) it's marked, and its «← Inicio» hides.
// -- And KobaNet's background from the very first moment (before its CSS arrives, the browser would paint its own grey).
const FONTS = ['plex-sans', 'plex-mono-500', 'plex-mono-600'].map((f) => `<link rel="preload" href="/fonts/${f}.woff2" as="font" type="font/woff2" crossorigin>`).join('')
// -- And its type asked for first of all (with the background, before its CSS), so it never shows the fallback.
// -- A guide opened from outside (KobaNet, a bookmark) goes to the mode last used, List or Map, before anything is
// -- drawn: the same rule as followMode() in tracker.js, which did it once the page was already on screen (a flash of
// -- the list). Its key: kw-mode-/guias/<guide>/; the map is always /guias/<guide>/mapa/.
const MODE = `(function(){try{var m=location.pathname.match(/^\\/guias\\/([^\\/]+)\\/(mapa\\/)?$/);if(!m)return;`
    + `var base='/guias/'+m[1]+'/',last=localStorage.getItem('kw-mode-'+base),cur=m[2]?'map':'list';`
    + `var nav=((performance.getEntriesByType&&performance.getEntriesByType('navigation')[0])||{}).type||'navigate';`
    + `var ref='';try{ref=document.referrer?new URL(document.referrer).pathname:''}catch(e){}`
    + `if(nav==='navigate'&&ref!==base&&ref!==base+'mapa/'&&(last==='map'||last==='list')&&last!==cur)`
    + `{document.documentElement.style.visibility='hidden';location.replace(base+(last==='map'?'mapa/':'')+location.search+location.hash)}}catch(e){}})();`
const FRAMED = Buffer.from(FONTS + `<style>html{background:#0b0f14}</style><script>if(window.top!==window.self)document.documentElement.classList.add('framed');${MODE}</script>`)

export class GuideError extends Error {
    status: number
    constructor(status: number, message: string) {
        super(message)
        this.status = status
    }
}

/** A path inside a folder, or null if it would leave it. */
function inside(root: string, rel: string): string | null {
    const clean = normalize(decodeURIComponent(rel)).replace(/^([/\\])+/, '')
    if (clean.split(/[/\\]/).includes('..')) return null
    const full = join(root, clean)
    return full === root || full.startsWith(root.endsWith(sep) ? root : root + sep) ? full : null
}

async function sendFile(req: http.IncomingMessage, res: http.ServerResponse, full: string, cache: string, page = false) {
    let info = await stat(full).catch(() => null)
    if (info?.isDirectory()) {
        if (!req.url?.split('?')[0].endsWith('/')) {
            res.writeHead(301, { Location: `${req.url?.split('?')[0]}/` })
            return void res.end()
        }
        full = join(full, 'index.html')
        info = await stat(full).catch(() => null)
    }
    if (!info?.isFile()) throw new GuideError(404, 'No existe')
    const type = TYPES[extname(full).toLowerCase()] ?? 'application/octet-stream'
    if (page && type.startsWith('text/html')) {
        let body = await readFile(full)
        const i = body.indexOf('<head>')
        body = i >= 0 ? Buffer.concat([body.subarray(0, i + 6), FRAMED, body.subarray(i + 6)]) : Buffer.concat([FRAMED, body])
        res.writeHead(200, { 'Content-Type': type, 'Content-Length': body.length, 'Cache-Control': 'no-cache' })
        return void res.end(req.method === 'HEAD' ? undefined : body)
    }
    const modified = info.mtime.toUTCString()
    if (req.headers['if-modified-since'] === modified) {
        res.writeHead(304, { 'Cache-Control': cache })
        return void res.end()
    }
    res.writeHead(200, { 'Content-Type': type, 'Content-Length': info.size, 'Cache-Control': cache, 'Last-Modified': modified })
    if (req.method === 'HEAD') return void res.end()
    createReadStream(full).pipe(res)
}

// ── the maps' packs ─────────────────────────────────────────────────

const packs = new Map<string, { db: DatabaseSync; get: StatementSync; mtime: number; checked: number } | null>()

async function packOf(map: string) {
    const known = packs.get(map)
    // -- Looked at again every few seconds: a pack uploaded again (another mtime) is opened again.
    if (known && Date.now() - known.checked < 5000) return known
    const file = join(config.mapsDir, map, 'pack.sqlite')
    const info = await stat(file).catch(() => null)
    if (known && info && known.mtime === info.mtimeMs) {
        known.checked = Date.now()
        return known
    }
    known?.db.close()
    if (!info) {
        packs.set(map, null)
        return null
    }
    const db = new DatabaseSync(file, { readOnly: true })
    const entry = { db, get: db.prepare('SELECT data FROM files WHERE path = ?'), mtime: info.mtimeMs, checked: Date.now() }
    packs.set(map, entry)
    return entry
}

async function mapFile(req: http.IncomingMessage, res: http.ServerResponse, map: string, rel: string) {
    if (!MAP_ID.test(map)) throw new GuideError(404, 'No existe')
    if (rel === 'map.json') {
        const full = inside(join(config.guidesDir, 'mapdata'), `${map}/map.json`)
        if (!full) throw new GuideError(404, 'No existe')
        return sendFile(req, res, full, 'no-cache')
    }
    const pack = await packOf(map)
    const row = pack?.get.get(decodeURIComponent(rel)) as { data?: Uint8Array } | undefined
    if (!row?.data) throw new GuideError(404, pack ? 'No existe' : 'Falta el paquete de este mapa')
    const data = Buffer.from(row.data)
    // -- Tiles, photos and icons never change (only when a map is imported again): a year in the browser.
    res.writeHead(200, {
        'Content-Type': TYPES[extname(rel).toLowerCase()] ?? 'application/octet-stream',
        'Content-Length': data.length,
        'Cache-Control': 'private, max-age=31536000, immutable',
        'X-Content-Type-Options': 'nosniff',
    })
    res.end(req.method === 'HEAD' ? undefined : data)
}

// ── progress ────────────────────────────────────────────────────────

const storeDir = () => join(config.dataDir, 'guides')

async function storeRead(key: string): Promise<string> {
    return readFile(join(storeDir(), `${key}.json`), 'utf8').catch(() => '{}')
}

async function storeWrite(key: string, body: string) {
    JSON.parse(body) // -- only JSON is kept
    await mkdir(storeDir(), { recursive: true })
    const file = join(storeDir(), `${key}.json`)
    const tmp = `${file}.tmp`
    await writeFile(tmp, body)
    await rename(tmp, file)
}

async function readBody(req: http.IncomingMessage): Promise<string> {
    const chunks: Buffer[] = []
    let size = 0
    for await (const chunk of req) {
        size += (chunk as Buffer).length
        if (size > MAX_STORE) throw new GuideError(413, 'Demasiados datos (máx. 1 MB)')
        chunks.push(chunk as Buffer)
    }
    return Buffer.concat(chunks).toString('utf8')
}

// ── routes ──────────────────────────────────────────────────────────

/** Answers anything under /guias/. `user`: who is asking (only for saving progress). */
export async function guides(req: http.IncomingMessage, res: http.ServerResponse, path: string, user: string | null) {
    const method = req.method ?? 'GET'
    const rest = path.slice('/guias/'.length)

    const store = rest.match(/^api\/store\/([^/]+)$/)
    if (store) {
        if (!STORE_KEY.test(store[1])) throw new GuideError(400, 'Clave no válida')
        if (method === 'GET') {
            const body = await storeRead(store[1])
            res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' })
            return void res.end(body)
        }
        if (method === 'PUT' || method === 'POST') {
            if (!user) throw new GuideError(401, 'Sin sesión')
            const origin = req.headers.origin
            if (origin && new URL(origin).host !== req.headers.host) throw new GuideError(403, 'Origen no permitido')
            try {
                await storeWrite(store[1], await readBody(req))
            } catch (err) {
                if (err instanceof SyntaxError) throw new GuideError(400, 'JSON no válido')
                throw err
            }
            res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' })
            return void res.end('{"ok":true}')
        }
        throw new GuideError(405, 'Método no permitido')
    }

    if (method !== 'GET' && method !== 'HEAD') throw new GuideError(405, 'Método no permitido')

    const map = rest.match(/^mapdata\/([^/]+)\/(.+)$/)
    if (map) return mapFile(req, res, map[1], map[2])

    if (rest.startsWith('static/')) {
        const full = inside(join(config.guidesDir, 'static'), rest.slice('static/'.length))
        if (!full) throw new GuideError(404, 'No existe')
        return sendFile(req, res, full, 'no-cache')
    }

    const full = inside(join(config.guidesDir, 'pages'), rest)
    if (!full || !rest) throw new GuideError(404, 'No existe')
    return sendFile(req, res, full, 'no-cache', true)
}
