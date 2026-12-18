// The hub: the page of mydomain.net, its API and /wake. No dependencies: Node's own http server.
//
// It listens on 127.0.0.1 only, behind Caddy: nothing from the internet or the tunnel reaches it, so
// the Remote-User / Remote-Groups headers can only be the ones Authelia gave Caddy.

import { createReadStream } from 'node:fs'
import { readFile, stat } from 'node:fs/promises'
import http from 'node:http'
import { extname, join, normalize } from 'node:path'
import { timingSafeEqual } from 'node:crypto'
import { allowedOnDemand, apply, CaddyError, inner } from './caddy.ts'
import { config } from './config.ts'
import { ActionError, Actions, type Notice } from './actions.ts'
import * as kd from './kdesktop.ts'
import { Monitor } from './monitor.ts'
import { cleanupIcons, favicon, fromDataUrl, IconError, iconFromUrl, MAX_PICTURE, readIcon, saveIcon } from './icons.ts'
import { GuideError, guides } from './guides.ts'
import { cleanLayout, loadLayout, LayoutError, saveLayout, type Layout } from './layout.ts'
import { mailAdmin, MailAdminError } from './mailadmin.ts'
import { cleanCategory, loadServices, saveServices, validate, ValidationError, type Service } from './services.ts'

let services: Service[] = await loadServices()
let layout: Layout = await loadLayout()
await kd.loadPairing()
const monitor = new Monitor()
monitor.setPaired(kd.isPaired())
monitor.setServices(services)
monitor.start()
const actions = new Actions(monitor, () => services, notice)

// ── helpers ──────────────────────────────────────────────────────────

class HttpError extends Error {
    status: number
    field?: string
    constructor(status: number, message: string, field?: string) {
        super(message)
        this.status = status
        this.field = field
    }
}

function send(res: http.ServerResponse, status: number, body: unknown) {
    const json = JSON.stringify(body)
    res.writeHead(status, {
        'Content-Type': 'application/json; charset=utf-8',
        'Cache-Control': 'no-store',
        'Content-Length': Buffer.byteLength(json),
    })
    res.end(json)
}

async function readJson(req: http.IncomingMessage, max = 16 * 1024): Promise<unknown> {
    if (!String(req.headers['content-type'] ?? '').startsWith('application/json')) {
        throw new HttpError(415, 'Se espera JSON')
    }
    const chunks: Buffer[] = []
    let size = 0
    for await (const chunk of req) {
        size += (chunk as Buffer).length
        if (size > max) throw new HttpError(413, 'Demasiado grande')
        chunks.push(chunk as Buffer)
    }
    try {
        return JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}')
    } catch {
        throw new HttpError(400, 'JSON no válido')
    }
}

// -- One person uses this: whoever got through Authelia can do everything.
interface Me {
    user: string
    name: string
}

function who(req: http.IncomingMessage): Me | null {
    if (config.dev) return { user: 'dev', name: 'Dev' }
    const user = String(req.headers['remote-user'] ?? '').trim()
    if (!user) return null
    return { user, name: String(req.headers['remote-name'] ?? '').trim() || user }
}

/** Changes only from the page itself: another site can't make the browser send them (Authelia's cookie goes along). */
function sameOrigin(req: http.IncomingMessage) {
    const origin = req.headers.origin
    if (!origin) return
    try {
        if (new URL(origin).host === req.headers.host) return
    } catch {
        // -- falls through
    }
    throw new HttpError(403, 'Origen no permitido')
}

function sameToken(given: string, expected: string): boolean {
    const a = Buffer.from(given)
    const b = Buffer.from(expected)
    return a.length === b.length && timingSafeEqual(a, b)
}

// -- /wake without Authelia: a few wrong tokens per address and it stops listening to that address for a while.
const misses = new Map<string, { count: number; until: number }>()

function clientIp(req: http.IncomingMessage): string {
    const forwarded = String(req.headers['x-forwarded-for'] ?? '').split(',').pop()?.trim()
    return forwarded || req.socket.remoteAddress || '?'
}

function checkWakeToken(req: http.IncomingMessage) {
    if (!config.wakeToken) throw new HttpError(404, 'No disponible')
    const ip = clientIp(req)
    const now = Date.now()
    const entry = misses.get(ip)
    if (entry && entry.until > now && entry.count >= 5) throw new HttpError(429, 'Demasiados intentos')

    const header = String(req.headers[config.wakeHeader.toLowerCase()] ?? '')
    const bearer = String(req.headers.authorization ?? '').replace(/^Bearer\s+/i, '')
    if (sameToken(header || bearer, config.wakeToken)) {
        misses.delete(ip)
        return
    }
    const next = entry && entry.until > now ? { count: entry.count + 1, until: entry.until } : { count: 1, until: now + 10 * 60_000 }
    misses.set(ip, next)
    throw new HttpError(401, 'Token no válido')
}

function publicService(s: Service) {
    return { ...s, up: monitor.state.up[s.id] ?? false }
}

function snapshot() {
    return {
        pc: monitor.state.pc,
        rpi: monitor.state.rpi,
        kdesktop: monitor.state.kdesktop,
        busy: monitor.state.busy,
        services: services.map(publicService),
        layout,
        pcLan: config.pcLan,
    }
}

const pictures = () => [...layout.sections.map((s) => s.image), layout.home.image]

// -- At home? The visitor comes from the house's public address (where the PC's WireGuard comes from, written
// -- every minute by projectai-homeip as root: the hub can't ask WireGuard itself).
let homeIp = { value: '', read: 0 }
async function atHome(req: http.IncomingMessage): Promise<boolean> {
    if (!config.pcLan) return false
    if (Date.now() - homeIp.read > 30_000) {
        const value = (await readFile(config.homeIpFile, 'utf8').catch(() => '')).trim()
        homeIp = { value, read: Date.now() }
    }
    const ip = clientIp(req).replace(/^::ffff:/, '')
    return !!homeIp.value && ip === homeIp.value
}

// -- Pictures for the cards: IGDB through K-Log (its keys stay there), only its search.
async function pictureSearch(q: string) {
    const host = config.domain ? `log.${config.domain}` : ''
    if (!host) throw new HttpError(503, 'Falta DOMAIN')
    // -- node:http, not fetch: K-Log only answers to its own name (Host), and fetch doesn't let that header be set.
    const got = await new Promise<{ status: number; body: string } | null>((resolve) => {
        const req = http.get(`${config.klogUrl}/api/gamesearch?q=${encodeURIComponent(q)}`, { headers: { Host: host }, timeout: 15_000 }, (res) => {
            let body = ''
            res.setEncoding('utf8')
            res.on('data', (c: string) => { if (body.length < 512 * 1024) body += c })
            res.on('end', () => resolve({ status: res.statusCode ?? 0, body }))
            res.on('error', () => resolve(null))
        })
        req.on('timeout', () => req.destroy())
        req.on('error', () => resolve(null))
    })
    if (!got) throw new HttpError(502, 'K-Log no responde')
    let data: unknown = null
    try { data = JSON.parse(got.body) } catch { /* below */ }
    if (got.status !== 200 || !Array.isArray(data)) throw new HttpError(502, (data as { error?: string })?.error || `K-Log respondió ${got.status}`)
    const games = data as { name?: string; year?: number; cover?: string; art?: string }[]
    const img = (id: string, size: string) => `https://images.igdb.com/igdb/image/upload/${size}/${id}.jpg`
    return games.filter((g) => g.cover || g.art).map((g) => ({
        name: g.name ?? '', year: g.year ?? null,
        art: g.art ? { thumb: img(g.art, 't_screenshot_med'), url: img(g.art, 't_screenshot_huge') } : null,
        cover: g.cover ? { thumb: img(g.cover, 't_cover_small'), url: img(g.cover, 't_cover_big') } : null,
    }))
}

// ── services: save only what Caddy accepted ─────────────────────────

async function commit(next: Service[]) {
    try {
        await apply(next)
    } catch (err) {
        if (err instanceof CaddyError) throw new HttpError(502, err.message)
        throw err
    }
    await saveServices(next)
    services = next
    monitor.setServices(services)
    broadcast()
    void cleanupIcons(services, pictures()).catch(() => undefined)
}

/** An image to the page. An SVG can't run anything even if opened on its own (sandbox). */
function sendImage(req: http.IncomingMessage, res: http.ServerResponse, img: { data: Buffer; type: string }, cache: string) {
    res.writeHead(200, {
        'Content-Type': img.type,
        'Content-Length': img.data.length,
        'Cache-Control': cache,
        'X-Content-Type-Options': 'nosniff',
        'Content-Security-Policy': "default-src 'none'; style-src 'unsafe-inline'; sandbox",
    })
    res.end(req.method === 'HEAD' ? undefined : img.data)
}

// ── server-sent events ───────────────────────────────────────────────

const streams = new Set<http.ServerResponse>()

function broadcast() {
    const data = `event: state\ndata: ${JSON.stringify(snapshot())}\n\n`
    for (const res of streams) res.write(data)
}

/** A toast on every open page (how an «open» or «wake and open» ended). */
function notice(n: Notice) {
    console.log(`notice: ${n.title}${n.text ? ` (${n.text})` : ''}`)
    const data = `event: notice\ndata: ${JSON.stringify(n)}\n\n`
    for (const res of streams) res.write(data)
}

monitor.on('change', broadcast)

setInterval(() => {
    for (const res of streams) res.write(': ping\n\n')
}, 25_000).unref()

function events(req: http.IncomingMessage, res: http.ServerResponse) {
    res.writeHead(200, {
        'Content-Type': 'text/event-stream; charset=utf-8',
        'Cache-Control': 'no-store',
        'X-Accel-Buffering': 'no',
    })
    res.write(`retry: 3000\nevent: state\ndata: ${JSON.stringify(snapshot())}\n\n`)
    streams.add(res)
    monitor.watchers = streams.size
    if (streams.size === 1) monitor.kick()
    req.on('close', () => {
        streams.delete(res)
        monitor.watchers = streams.size
    })
}

// ── static files ─────────────────────────────────────────────────────

const TYPES: Record<string, string> = {
    '.html': 'text/html; charset=utf-8',
    '.css': 'text/css; charset=utf-8',
    '.js': 'text/javascript; charset=utf-8',
    '.json': 'application/json; charset=utf-8',
    '.webmanifest': 'application/manifest+json; charset=utf-8',
    '.png': 'image/png',
    '.svg': 'image/svg+xml',
    '.ico': 'image/x-icon',
    '.woff2': 'font/woff2',
}

async function file(req: http.IncomingMessage, res: http.ServerResponse, path: string) {
    const rel = normalize(path === '/' ? '/index.html' : path)
    if (rel.includes('..')) throw new HttpError(404, 'No existe')
    const full = join(config.publicDir, rel)
    const info = await stat(full).catch(() => null)
    if (!info?.isFile()) throw new HttpError(404, 'No existe')
    res.writeHead(200, {
        'Content-Type': TYPES[extname(full)] ?? 'application/octet-stream',
        'Content-Length': info.size,
        // -- Small files: always ask, the browser keeps them while they don't change. The fonts, a year without asking:
        // -- asking on every page (the guides' list ↔ map) showed the fallback type for a moment. A new font, a new name.
        'Cache-Control': rel.replace(/\\/g, '/').startsWith('/fonts/') ? 'public, max-age=31536000, immutable' : 'no-cache',
        'Last-Modified': info.mtime.toUTCString(),
    })
    if (req.method === 'HEAD') return void res.end()
    createReadStream(full).pipe(res)
}

// ── routes ───────────────────────────────────────────────────────────

async function route(req: http.IncomingMessage, res: http.ServerResponse) {
    const url = new URL(req.url ?? '/', 'http://hub')
    const path = url.pathname
    const method = req.method ?? 'GET'

    if (path === '/health') return send(res, 200, { ok: true })

    // -- From K-Desktop's «Encender mediante URL» (or anything with the token), without Authelia.
    if (path === '/wake') {
        if (method !== 'POST' && method !== 'GET') throw new HttpError(405, 'Usa POST')
        checkWakeToken(req)
        if (monitor.state.pc.online) return send(res, 200, { ok: true, already: true })
        await monitor.wake().catch((err) => {
            throw new HttpError(502, (err as Error).message)
        })
        return send(res, 200, { ok: true })
    }

    // -- The game guides: pages, maps and their progress.
    if (path === '/guias' || path === '/guias/') {
        res.writeHead(302, { Location: '/' })
        return void res.end()
    }
    if (path.startsWith('/guias/')) {
        try {
            return await guides(req, res, path, who(req)?.user ?? null)
        } catch (err) {
            if (err instanceof GuideError) throw new HttpError(err.status, err.message)
            throw err
        }
    }

    // -- Caddy, before an on-demand certificate (on_demand_tls ask, from loopback): 200 = go ahead.
    if (method === 'GET' && path === '/tls-ask') {
        const ok = allowedOnDemand(url.searchParams.get('domain') ?? '', services, config.domain)
        return send(res, ok ? 200 : 404, { ok })
    }

    if (path.startsWith('/api/')) {
        const me = who(req)
        if (!me) throw new HttpError(401, 'Sin sesión')

        if (method === 'GET' && path === '/api/state') return send(res, 200, { me, ...snapshot(), home: await atHome(req) })
        if (method === 'GET' && path === '/api/where') return send(res, 200, { home: await atHome(req), pcLan: config.pcLan })
        if (method === 'GET' && path === '/api/pictures') {
            const q = (url.searchParams.get('q') ?? '').trim().slice(0, 100)
            return send(res, 200, { results: q ? await pictureSearch(q) : [] })
        }

        // -- The tiles' icons: custom ones (named by their content: they never change) and each service's favicon.
        const iconFile = path.match(/^\/api\/(icons\/[0-9a-f]{16}\.[a-z]+)$/)
        if (iconFile && (method === 'GET' || method === 'HEAD')) {
            const img = await readIcon(iconFile[1])
            if (!img) throw new HttpError(404, 'No existe')
            return sendImage(req, res, img, 'private, max-age=31536000, immutable')
        }
        const fav = path.match(/^\/api\/favicon\/([a-f0-9]{8})$/)
        if (fav && (method === 'GET' || method === 'HEAD')) {
            const s = services.find((x) => x.id === fav[1])
            const img = s ? await favicon(s, monitor.state.up[s.id] ?? false) : null
            if (!img) throw new HttpError(404, 'Sin icono')
            return sendImage(req, res, img, 'private, max-age=600')
        }
        if (method === 'GET' && path === '/api/events') return events(req, res)

        if (method !== 'GET') sameOrigin(req)

        if (method === 'POST' && path === '/api/wake') {
            await readJson(req)
            if (monitor.state.pc.online) return send(res, 200, { ok: true, already: true })
            await monitor.wake().catch((err) => {
                throw new HttpError(502, (err as Error).message)
            })
            console.log(`wake: pedido por ${me.user}`)
            return send(res, 200, { ok: true })
        }

        // -- Shut down / restart / sleep / lock the PC, through K-Desktop.
        if (method === 'POST' && path === '/api/power') {
            const body = (await readJson(req)) as { action?: unknown }
            const action = String(body.action ?? '')
            if (!['shutdown', 'restart', 'sleep', 'lock'].includes(action)) throw new HttpError(422, 'Acción no válida')
            if (!monitor.state.pc.online) throw new HttpError(409, 'El PC ya está apagado')
            await kd.power(action as kd.PowerAction).catch((err) => {
                throw new HttpError(err instanceof kd.KdError ? 502 : 500, (err as Error).message)
            })
            console.log(`power: ${me.user} pide ${action}`)
            return send(res, 200, { ok: true })
        }

        if (method === 'GET' && path === '/api/wake-link') {
            return send(res, 200, { enabled: !!config.wakeToken, path: '/wake', header: config.wakeHeader, token: config.wakeToken })
        }

        // -- A custom icon: an image from the page (data URL) or downloaded from an address.
        // -- «picture»: a photo for a card or a section (bigger than an icon).
        if (method === 'POST' && path === '/api/icons') {
            const body = (await readJson(req, 6 * 1024 * 1024)) as { data?: unknown; url?: unknown; picture?: unknown }
            const max = body.picture === true ? MAX_PICTURE : undefined
            try {
                const icon = typeof body.data === 'string' ? await saveIcon(fromDataUrl(body.data), max)
                    : typeof body.url === 'string' ? await iconFromUrl(body.url.trim(), max)
                    : null
                if (!icon) throw new HttpError(422, 'Falta la imagen o su dirección')
                return send(res, 200, { icon })
            } catch (err) {
                if (err instanceof IconError) throw new HttpError(422, err.message, 'icon')
                throw err
            }
        }

        if (method === 'POST' && path === '/api/services') {
            const body = await readJson(req)
            const service = validateOr422(body, services)
            await commit([...services, service])
            console.log(`services: ${me.user} añade «${service.name}»`)
            return send(res, 201, publicService(service))
        }

        const one = path.match(/^\/api\/services\/([a-f0-9]{8})$/)
        if (one) {
            const index = services.findIndex((s) => s.id === one[1])
            if (index < 0) throw new HttpError(404, 'Ese servicio ya no existe')
            if (method === 'PUT') {
                // -- What the page doesn't send keeps its value: a KobaNet tab opened before an update doesn't know
                // -- the new options, and would turn them off when saving (it happened with «Subdominios propios»).
                const body = await readJson(req)
                const merged = body && typeof body === 'object' && !Array.isArray(body) ? { ...services[index], ...body } : body
                const service = validateOr422(merged, services, one[1])
                await commit(services.map((s, i) => (i === index ? service : s)))
                console.log(`services: ${me.user} cambia «${service.name}»`)
                return send(res, 200, publicService(service))
            }
            if (method === 'DELETE') {
                const gone = services[index]
                await commit(services.filter((_, i) => i !== index))
                console.log(`services: ${me.user} quita «${gone.name}»`)
                return send(res, 200, { ok: true })
            }
        }

        // -- Open / close a service's program with its K-Desktop commands.
        const act = path.match(/^\/api\/services\/([a-f0-9]{8})\/(open|close)$/)
        if (act && method === 'POST') {
            await readJson(req)
            const s = services.find((x) => x.id === act[1])
            if (!s) throw new HttpError(404, 'Ese servicio ya no existe')
            try {
                const result = act[2] === 'open' ? await actions.open(s) : await actions.close(s)
                console.log(`kdesktop: ${me.user} ${act[2] === 'open' ? 'abre' : 'cierra'} «${s.name}» → ${result.status}`)
                return send(res, 200, result)
            } catch (err) {
                if (err instanceof ActionError) throw new HttpError(err.status, err.message)
                throw err
            }
        }

        // -- Pairing with K-Desktop and its commands.
        if (path === '/api/kdesktop') {
            if (method === 'GET') return send(res, 200, { ...kd.pairingInfo(), online: monitor.state.kdesktop.online })
            if (method === 'POST') {
                const body = (await readJson(req)) as { code?: unknown }
                const code = typeof body.code === 'string' ? body.code.trim() : ''
                if (!/^[A-Za-z0-9-]{4,20}$/.test(code)) throw new HttpError(422, 'Escribe el código que muestra K-Desktop', 'code')
                await kd.pair(code).catch((err) => {
                    throw new HttpError(err instanceof kd.KdError ? 502 : 500, (err as Error).message, 'code')
                })
                monitor.setPaired(true)
                monitor.kick()
                console.log(`kdesktop: ${me.user} empareja el hub`)
                return send(res, 200, kd.pairingInfo())
            }
            if (method === 'DELETE') {
                await kd.unpair()
                monitor.setPaired(false)
                console.log(`kdesktop: ${me.user} desempareja el hub`)
                return send(res, 200, { paired: false })
            }
        }

        if (method === 'GET' && path === '/api/kdesktop/commands') {
            try {
                return send(res, 200, { commands: await kd.catalog() })
            } catch (err) {
                if (err instanceof kd.KdError && err.unpaired) {
                    await kd.unpair()
                    monitor.setPaired(false)
                }
                throw new HttpError(502, (err as Error).message)
            }
        }

        // -- What the hub would put inside the service's Caddy block: the starting point for writing it by hand.
        if (method === 'POST' && path === '/api/services/preview') {
            const body = (await readJson(req)) as Record<string, unknown>
            const id = typeof body.id === 'string' ? body.id : undefined
            const service = validateOr422({ ...body, manual: false }, [], id)
            let text = inner(service).join('\n')
            // -- A subdomain is a site of its own: friendlier names. Under a path they share the main domain's block
            // -- with every other service, so there they keep the id to stay unique.
            if (service.mode === 'subdomain') {
                text = text.replaceAll(`@hub_${service.id}_open`, '@sin_authelia').replaceAll(`@hub_${service.id}_ws`, '@websockets')
            }
            return send(res, 200, { caddy: text })
        }

        // -- The layout of the page: the order of the tiles and each one's category (dragging, renaming or moving a
        // -- category). «items»: [{ id, category }] in the new order; the old «ids» (order only) still works.
        // -- «group» (inside the section) goes along when the page sends it.
        if (method === 'POST' && path === '/api/services/order') {
            const body = (await readJson(req, 64 * 1024)) as { ids?: unknown; items?: unknown }
            type Item = { id: string; category?: string; group?: string }
            const items: Item[] = Array.isArray(body.items)
                ? body.items.map((i) => {
                    const r = (i ?? {}) as { id?: unknown; category?: unknown; group?: unknown }
                    return { id: String(r.id), category: cleanCategory(r.category), group: r.group === undefined ? undefined : cleanCategory(r.group) }
                })
                : Array.isArray(body.ids) ? body.ids.map((id) => ({ id: String(id) })) : []
            const byId = new Map(services.map((s) => [s.id, s]))
            const ordered: Service[] = []
            for (const item of items) {
                const s = byId.get(item.id)
                if (!s || ordered.includes(s)) continue
                ordered.push({
                    ...s,
                    ...(item.category === undefined ? {} : { category: item.category }),
                    ...(item.group === undefined ? {} : { group: item.group }),
                })
            }
            const rest = services.filter((s) => !ordered.some((o) => o.id === s.id))
            const next = [...ordered, ...rest]
            await saveServices(next)
            services = next
            monitor.setServices(services)
            broadcast()
            return send(res, 200, { ok: true })
        }

        // -- Accesos: who can use the mail API (K-Mail phones, browsers with the extension). Through projectai-mailapi's
        // -- admin socket; only these actions, with their bodies passed on as they are (the API checks them).
        const mail = path.match(/^\/api\/mail\/(devices|pair|token|rename|remove|telegram|test)$/)
        if (mail) {
            const isList = mail[1] === 'devices'
            if (isList ? method !== 'GET' : method !== 'POST') throw new HttpError(405, 'Método no permitido')
            try {
                const answer = await mailAdmin(isList ? 'GET' : 'POST', `/${mail[1]}`, isList ? undefined : await readJson(req))
                if (!isList) console.log(`accesos: ${me.user} → ${mail[1]}`)
                return send(res, 200, answer)
            } catch (err) {
                if (err instanceof MailAdminError) throw new HttpError(err.status, err.message)
                throw err
            }
        }

        // -- «Estado» (Ajustes): how the VPS is doing and Orange's mobile data, from projectai-mailapi (the same the
        // -- extension shows). Each part on its own: one failing (the router out of reach) doesn't hide the others.
        if (method === 'GET' && path === '/api/status') {
            const part = (p: string) => mailAdmin('GET', p).then((data) => ({ data }), (err: Error) => ({ error: err.message }))
            const [vps, orange, history] = await Promise.all([part('/vps'), part('/orange'), part('/orange/history')])
            return send(res, 200, { vps, orange, history })
        }

        // -- The sections' look and order, and the pinned cards.
        if (method === 'PUT' && path === '/api/layout') {
            try {
                layout = cleanLayout(await readJson(req, 64 * 1024))
            } catch (err) {
                if (err instanceof LayoutError) throw new HttpError(422, err.message)
                throw err
            }
            await saveLayout(layout)
            broadcast()
            void cleanupIcons(services, pictures()).catch(() => undefined)
            console.log(`layout: ${me.user} cambia las secciones`)
            return send(res, 200, layout)
        }

        if (method === 'POST' && path === '/api/caddy/reload') {
            await commit(services)
            return send(res, 200, { ok: true })
        }

        throw new HttpError(404, 'No existe')
    }

    if (method === 'GET' || method === 'HEAD') return file(req, res, path)
    throw new HttpError(405, 'Método no permitido')
}

function validateOr422(body: unknown, list: Service[], id?: string): Service {
    try {
        return validate(body, list, id)
    } catch (err) {
        if (err instanceof ValidationError) throw new HttpError(422, err.message, err.field)
        throw err
    }
}

const server = http.createServer((req, res) => {
    route(req, res).catch((err) => {
        if (res.headersSent) return void res.end()
        if (err instanceof HttpError) return send(res, err.status, { error: err.message, field: err.field })
        console.error(err)
        send(res, 500, { error: 'Error interno' })
    })
})

server.listen(config.port, config.host, () => {
    console.log(`hub: http://${config.host}:${config.port} · ${services.length} servicios`)
})

// ── first load into Caddy (it may still be starting) ────────────────

async function firstSync(attempt = 1): Promise<void> {
    try {
        await apply(services)
        console.log('caddy: configuración cargada')
    } catch (err) {
        console.warn(`caddy: ${(err as Error).message} (intento ${attempt})`)
        if (err instanceof CaddyError && /no acepta/.test(err.message)) return
        setTimeout(() => void firstSync(attempt + 1), Math.min(30_000, attempt * 3000)).unref()
    }
}
void firstSync()

for (const signal of ['SIGINT', 'SIGTERM'] as const) {
    process.on(signal, () => {
        for (const res of streams) res.end()
        server.close(() => process.exit(0))
        setTimeout(() => process.exit(0), 2000).unref()
    })
}
