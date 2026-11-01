// The hub: the page of mydomain.net, its API and /wake. No dependencies: Node's own http server.
//
// It listens on 127.0.0.1 inside WireGuard's network namespace, so only Caddy (same namespace) reaches it:
// the Remote-User / Remote-Groups headers can only be the ones Authelia gave Caddy.

import { createReadStream } from 'node:fs'
import { stat } from 'node:fs/promises'
import http from 'node:http'
import { extname, join, normalize } from 'node:path'
import { timingSafeEqual } from 'node:crypto'
import { apply, CaddyError, inner } from './caddy.ts'
import { config } from './config.ts'
import { ActionError, Actions, type Notice } from './actions.ts'
import * as kd from './kdesktop.ts'
import { Monitor } from './monitor.ts'
import { loadServices, saveServices, validate, ValidationError, type Service } from './services.ts'

let services: Service[] = await loadServices()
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

async function readJson(req: http.IncomingMessage): Promise<unknown> {
    if (!String(req.headers['content-type'] ?? '').startsWith('application/json')) {
        throw new HttpError(415, 'Se espera JSON')
    }
    const chunks: Buffer[] = []
    let size = 0
    for await (const chunk of req) {
        size += (chunk as Buffer).length
        if (size > 16 * 1024) throw new HttpError(413, 'Demasiado grande')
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
    }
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
        // -- Small files: always ask, the browser keeps them while they don't change.
        'Cache-Control': 'no-cache',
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

    if (path.startsWith('/api/')) {
        const me = who(req)
        if (!me) throw new HttpError(401, 'Sin sesión')

        if (method === 'GET' && path === '/api/state') return send(res, 200, { me, ...snapshot() })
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

        if (method === 'GET' && path === '/api/wake-link') {
            return send(res, 200, { enabled: !!config.wakeToken, path: '/wake', header: config.wakeHeader, token: config.wakeToken })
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
                const service = validateOr422(await readJson(req), services, one[1])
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

        if (method === 'POST' && path === '/api/services/order') {
            const body = (await readJson(req)) as { ids?: unknown }
            const ids = Array.isArray(body.ids) ? body.ids : []
            const byId = new Map(services.map((s) => [s.id, s]))
            const ordered = ids.map((id) => byId.get(String(id))).filter((s): s is Service => !!s)
            const rest = services.filter((s) => !ordered.includes(s))
            await saveServices([...ordered, ...rest])
            services = [...ordered, ...rest]
            broadcast()
            return send(res, 200, { ok: true })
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
