// The tiles' icons, kept on the VPS so a service that's down still shows its own:
// - custom ones (uploaded or taken from a URL), in <data>/icons/<16 hex>.<ext>, named by their content;
// - the automatic ones (each service's favicon), in <data>/favicons/<service id>.<ext>, refreshed every 12 h while the
//   service answers and kept as they were while it doesn't.

import { createHash } from 'node:crypto'
import { mkdir, readdir, readFile, rename, stat, unlink, writeFile } from 'node:fs/promises'
import http from 'node:http'
import https from 'node:https'
import { join } from 'node:path'
import { config } from './config.ts'
import { hostOf, ICON_RE, type Service } from './services.ts'

const ICONS = () => join(config.dataDir, 'icons')
const FAVICONS = () => join(config.dataDir, 'favicons')

const MAX = 1024 * 1024
const FRESH_MS = 12 * 3600_000
// -- A service that has no favicon (or didn't answer) isn't asked again for a while.
const RETRY_MS = 15 * 60_000

export const TYPES: Record<string, string> = {
    png: 'image/png',
    jpg: 'image/jpeg',
    gif: 'image/gif',
    webp: 'image/webp',
    svg: 'image/svg+xml',
    ico: 'image/x-icon',
}

export class IconError extends Error {}

/** What kind of image these bytes are (by their first bytes, never by what a server or a file name claims). */
export function sniff(data: Buffer): string | null {
    if (data.length < 8) return null
    if (data.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return 'png'
    if (data[0] === 0xff && data[1] === 0xd8 && data[2] === 0xff) return 'jpg'
    if (data.subarray(0, 4).toString('latin1') === 'GIF8') return 'gif'
    if (data.subarray(0, 4).toString('latin1') === 'RIFF' && data.subarray(8, 12).toString('latin1') === 'WEBP') return 'webp'
    if (data[0] === 0 && data[1] === 0 && data[2] === 1 && data[3] === 0) return 'ico'
    const head = data.subarray(0, 1024).toString('utf8').replace(/^﻿/, '').trimStart()
    if ((head.startsWith('<?xml') || head.startsWith('<svg') || head.startsWith('<!--')) && /<svg[\s>]/i.test(head)) return 'svg'
    return null
}

// ── getting things from the network ─────────────────────────────────

interface Got {
    status: number
    url: string
    type: string
    body: Buffer
}

/**
 * GET with node:http/https (not fetch): services of the PC with their own certificate (Sunshine) must be reachable,
 * so certificates aren't checked here. Follows up to 4 redirects; never more than MAX bytes; 8 s in all.
 */
function get(url: string, redirects = 4, max = MAX): Promise<Got> {
    return new Promise((resolve, reject) => {
        let u: URL
        try {
            u = new URL(url)
        } catch {
            return reject(new IconError('Dirección no válida'))
        }
        if (u.protocol !== 'http:' && u.protocol !== 'https:') return reject(new IconError('Solo http o https'))
        const lib = u.protocol === 'https:' ? https : http
        const req = lib.get(u, {
            rejectUnauthorized: false,
            timeout: 8000,
            headers: { 'User-Agent': 'Mozilla/5.0 (KobaNet hub)', Accept: 'text/html,image/*,*/*;q=0.8' },
        }, (res) => {
            const status = res.statusCode ?? 0
            if (status >= 300 && status < 400 && res.headers.location && redirects > 0) {
                res.resume()
                return resolve(get(new URL(res.headers.location, u).href, redirects - 1, max))
            }
            const chunks: Buffer[] = []
            let size = 0
            res.on('data', (c: Buffer) => {
                size += c.length
                if (size > max) {
                    req.destroy(new IconError(`Demasiado grande (máx. ${Math.round(max / 1024 / 1024)} MB)`))
                    return
                }
                chunks.push(c)
            })
            res.on('end', () => resolve({ status, url: u.href, type: String(res.headers['content-type'] ?? ''), body: Buffer.concat(chunks) }))
            res.on('error', reject)
        })
        req.on('timeout', () => req.destroy(new IconError('No responde')))
        req.on('error', reject)
    })
}

// ── custom icons ────────────────────────────────────────────────────

async function writeAtomic(path: string, data: Buffer) {
    const tmp = `${path}.tmp`
    await writeFile(tmp, data)
    await rename(tmp, path)
}

/** Saves an image and returns its name («icons/xxxxxxxxxxxxxxxx.png»). The same image twice is the same file. */
/** The pictures of the cards and sections: photos, bigger than an icon. */
export const MAX_PICTURE = 4 * 1024 * 1024

export async function saveIcon(data: Buffer, max = MAX): Promise<string> {
    if (data.length > max) throw new IconError(`Demasiado grande (máx. ${Math.round(max / 1024 / 1024)} MB)`)
    const ext = sniff(data)
    if (!ext) throw new IconError('Eso no es una imagen (PNG, JPG, GIF, WebP, SVG o ICO)')
    const name = `${createHash('sha256').update(data).digest('hex').slice(0, 16)}.${ext}`
    await mkdir(ICONS(), { recursive: true })
    const path = join(ICONS(), name)
    if (!(await stat(path).catch(() => null))) await writeAtomic(path, data)
    return `icons/${name}`
}

/** «data:image/png;base64,…» from the page (what it read from a file, already made 128×128 unless it's SVG). */
export function fromDataUrl(text: string): Buffer {
    const m = /^data:image\/[a-z0-9.+-]+;base64,([A-Za-z0-9+/=]+)$/i.exec(text)
    if (!m) throw new IconError('Imagen no válida')
    return Buffer.from(m[1], 'base64')
}

export async function iconFromUrl(url: string, max = MAX): Promise<string> {
    const got = await get(url, 4, max).catch((err) => {
        throw new IconError(err instanceof IconError ? err.message : `No se pudo descargar (${(err as Error).message})`)
    })
    if (got.status >= 400) throw new IconError(`La dirección responde ${got.status}`)
    return saveIcon(got.body, max)
}

export async function readIcon(name: string): Promise<{ data: Buffer; type: string } | null> {
    if (!ICON_RE.test(name)) return null
    const data = await readFile(join(config.dataDir, name)).catch(() => null)
    return data ? { data, type: TYPES[name.split('.').pop()!] } : null
}

/**
 * Removes the custom icons and pictures nothing uses any more (not the ones from the last hour: they may be about to
 * be saved). `extra`: other pictures in use (the sections').
 */
export async function cleanupIcons(services: Service[], extra: string[] = []) {
    const used = new Set([...services.flatMap((s) => [s.icon, s.image]), ...extra].filter(Boolean).map((n) => n.replace(/^icons\//, '')))
    const files = await readdir(ICONS()).catch(() => [] as string[])
    for (const f of files) {
        if (used.has(f)) continue
        const info = await stat(join(ICONS(), f)).catch(() => null)
        if (info && Date.now() - info.mtimeMs > 3600_000) await unlink(join(ICONS(), f)).catch(() => undefined)
    }
    // -- And the favicons of services that are gone.
    const ids = new Set(services.map((s) => s.id))
    for (const f of await readdir(FAVICONS()).catch(() => [] as string[])) {
        if (!ids.has(f.split('.')[0])) await unlink(join(FAVICONS(), f)).catch(() => undefined)
    }
}

// ── automatic icons: each service's favicon ─────────────────────────

/** Where a service's favicon is looked for: its own address (a link's, or the service through the tunnel). */
export function originOf(s: Service): string | null {
    if (s.kind === 'link') {
        try {
            return new URL(s.url).origin
        } catch {
            return null
        }
    }
    const host = hostOf(s)
    return host ? `${s.tls ? 'https' : 'http'}://${host.includes(':') ? `[${host}]` : host}:${s.port}` : null
}

interface Meta {
    origin: string
    ext: string
    checked: number
    found: number
}

const inflight = new Map<string, Promise<void>>()

async function readMeta(id: string): Promise<Meta | null> {
    try {
        return JSON.parse(await readFile(join(FAVICONS(), `${id}.json`), 'utf8')) as Meta
    } catch {
        return null
    }
}

/** The <link rel="icon"> of a page, biggest first; apple-touch-icon counts as 180 px and an SVG as 512 (it looks
 *  sharp at any size), the same choice KobaWeb makes. */
function iconLinks(html: string, base: string): string[] {
    const found: { size: number; href: string }[] = []
    // -- Quoted values may hold a «>» (an SVG written inside the href).
    for (const tag of html.match(/<link\b(?:"[^"]*"|'[^']*'|[^>"'])*>/gi) ?? []) {
        const attr = (name: string) => new RegExp(`\\b${name}\\s*=\\s*("([^"]*)"|'([^']*)'|([^\\s>]+))`, 'i').exec(tag)
        const rel = attr('rel')
        const href = attr('href')
        if (!rel || !href) continue
        const relText = (rel[2] ?? rel[3] ?? rel[4] ?? '').toLowerCase()
        if (!/\bicon\b|apple-touch-icon/.test(relText) || /mask-icon/.test(relText)) continue
        const sizes = /(\d+)x\d+/.exec((attr('sizes')?.[2] ?? attr('sizes')?.[3] ?? '') || '')
        const hrefText = href[2] ?? href[3] ?? href[4] ?? ''
        const type = attr('type')
        const svg = /\.svg(\?|#|$)/i.test(hrefText) || /svg/i.test(type?.[2] ?? type?.[3] ?? type?.[4] ?? '')
        const size = svg ? 512 : sizes ? Number(sizes[1]) : relText.includes('apple-touch-icon') ? 180 : 32
        try {
            found.push({ size, href: new URL(hrefText, base).href })
        } catch {
            // -- a broken href: skipped
        }
    }
    return found.sort((a, b) => b.size - a.size).map((f) => f.href)
}

/** An icon written inside the page itself: «data:image/svg+xml,<svg …>» or «data:image/png;base64,…». */
function dataIcon(url: string): Buffer | null {
    const m = /^data:image\/[^,]*?(;base64)?,([\s\S]*)$/i.exec(url)
    if (!m) return null
    const text = decodeURIComponent(m[2])
    const data = Buffer.from(text, m[1] ? 'base64' : 'utf8')
    return data.length <= MAX ? data : null
}

async function findFavicon(origin: string): Promise<{ data: Buffer; ext: string } | null> {
    const candidates: string[] = []
    try {
        const page = await get(`${origin}/`)
        if (/html/i.test(page.type) || page.body.subarray(0, 512).toString('utf8').toLowerCase().includes('<html')) {
            candidates.push(...iconLinks(page.body.toString('utf8'), page.url))
        }
    } catch {
        // -- the page itself didn't answer: /favicon.ico may still
    }
    candidates.push(`${origin}/favicon.ico`)
    for (const url of [...new Set(candidates)].slice(0, 6)) {
        try {
            if (/^data:/i.test(url)) {
                const data = dataIcon(url)
                const ext = data && sniff(data)
                if (data && ext) return { data, ext }
                continue
            }
            const got = await get(url)
            const ext = got.status < 400 ? sniff(got.body) : null
            if (ext) return { data: got.body, ext }
        } catch {
            // -- next one
        }
    }
    return null
}

async function refresh(s: Service, origin: string, meta: Meta | null) {
    const found = await findFavicon(origin)
    await mkdir(FAVICONS(), { recursive: true })
    const now = Date.now()
    if (found) {
        // -- A different kind of image than before: the old file goes.
        if (meta && meta.ext && meta.ext !== found.ext) await unlink(join(FAVICONS(), `${s.id}.${meta.ext}`)).catch(() => undefined)
        await writeAtomic(join(FAVICONS(), `${s.id}.${found.ext}`), found.data)
        await writeFile(join(FAVICONS(), `${s.id}.json`), JSON.stringify({ origin, ext: found.ext, checked: now, found: now } satisfies Meta))
    } else {
        // -- Nothing now: whatever was saved stays (a service that's down keeps its icon), only the check is noted.
        const same = meta && meta.origin === origin
        await writeFile(join(FAVICONS(), `${s.id}.json`),
            JSON.stringify({ origin, ext: same ? meta.ext : '', checked: now, found: same ? meta.found : 0 } satisfies Meta))
    }
}

/**
 * A service's favicon: the saved one, refreshed first when it's old (and the service answers). With nothing saved,
 * null: the page shows the initials.
 */
export async function favicon(s: Service, up: boolean): Promise<{ data: Buffer; type: string } | null> {
    const origin = originOf(s)
    if (!origin) return null
    let meta = await readMeta(s.id)
    // -- The service now lives somewhere else: what was saved is someone else's icon.
    if (meta && meta.origin !== origin) meta = null
    const age = meta ? Date.now() - meta.checked : Infinity
    const due = !meta || (meta.ext ? age > FRESH_MS : age > RETRY_MS)
    // -- Never looked for (a service just added, whose state isn't known yet): looked for now, whether it answers or
    // -- not; if it doesn't, it's tried again once it does.
    if (due && (up || !meta)) {
        let job = inflight.get(s.id)
        if (!job) {
            job = refresh(s, origin, meta).catch(() => undefined).finally(() => inflight.delete(s.id))
            inflight.set(s.id, job)
        }
        await job
        meta = await readMeta(s.id)
    }
    if (!meta?.ext) return null
    const data = await readFile(join(FAVICONS(), `${s.id}.${meta.ext}`)).catch(() => null)
    return data ? { data, type: TYPES[meta.ext] } : null
}
