// Caddy routes of the services: the base Caddyfile (config/caddy/Caddyfile) with two markers the hub fills in,
// loaded through Caddy's admin API (loopback only). Caddy runs with --resume, so the last config that loaded
// survives a restart of Caddy even if the hub is down.
//
//   # @hub:paths   inside the main domain's block → one «handle» per service under mydomain.net/<slug>/
//   # @hub:sites   at the top level              → one site block per service at <slug>.mydomain.net

import { readFile } from 'node:fs/promises'
import http from 'node:http'
import { config } from './config.ts'
import { hostOf, type Service } from './services.ts'

const PATHS = '# @hub:paths'
const SITES = '# @hub:sites'

const lines = (...parts: (string | string[] | false)[]): string[] =>
    parts.flatMap((p) => (p === false ? [] : Array.isArray(p) ? p : [p]))

const indent = (block: string[], by = '\t'): string[] => block.map((l) => (l ? by + l : l))

function proxy(s: Service, prefix?: string): string[] {
    const scheme = s.tls ? 'https://' : ''
    const inner = lines(
        s.tls && ['transport http {', '\ttls_insecure_skip_verify', '}'],
        prefix !== undefined && `header_up X-Forwarded-Prefix ${prefix}`,
        // -- No buffering: answers that arrive bit by bit (ComfyUI's previews, LLM replies) go out as they come.
        s.stream && 'flush_interval -1',
    )
    const upstream = `reverse_proxy ${scheme}${hostOf(s)}:${s.port}`
    return inner.length ? [`${upstream} {`, ...indent(inner), '}'] : [upstream]
}

/** The headers only Authelia may set (forward_auth copies them after its login). */
const ANONYMOUS = ['Remote-User', 'Remote-Groups', 'Remote-Name', 'Remote-Email'].map((h) => `request_header -${h}`)

/**
 * Authelia in front, except for what skips it: the service's open paths (already relative to what the matcher sees)
 * and, with openWs, WebSocket connections (ComfyUI's live progress).
 */
function guarded(s: Service, proxyLines: string[], openPaths: string[]): string[] {
    // -- What skips Authelia can't carry a Remote-User of its own: anyone could send one, and an app that trusts it
    // (the Buzón, FileBrowser) would take it for someone who has logged in.
    const anon = [...ANONYMOUS, ...proxyLines]
    if (!s.auth) return anon
    const free: string[] = []
    if (openPaths.length) {
        free.push(`@hub_${s.id}_open path ${openPaths.join(' ')}`, `handle @hub_${s.id}_open {`, ...indent(anon), '}')
    }
    if (s.openWs) {
        free.push(`@hub_${s.id}_ws header Upgrade websocket`, `handle @hub_${s.id}_ws {`, ...indent(anon), '}')
    }
    if (!free.length) return ['import authelia', ...proxyLines]
    return [...free, 'handle {', ...indent(['import authelia', ...proxyLines]), '}']
}

/**
 * Opened inside KobaNet (embed): the service mustn't forbid being in KobaNet's frame. Its X-Frame-Options goes (Gitea
 * sends SAMEORIGIN, and gitea.pc.<domain> isn't KobaNet's origin) and a CSP frame-ancestors lets the domain in too.
 * «>» defers it until the service has answered.
 */
const framable = (subdomains = false): string[] => [
    'header {',
    '\t-X-Frame-Options',
    // -- With own subdomains, those too: K-Lab (lab.<domain>) shows each program (comfyui.lab.<domain>) in its tabs.
    `\t>Content-Security-Policy "frame-ancestors [^;]*" "frame-ancestors 'self' https://{$DOMAIN}${subdomains ? ' https://*.{$DOMAIN}' : ''}"`,
    '}',
]
const FRAMABLE = framable()

/** What goes inside a service's block: what the hub makes from its options, or what was written by hand. */
export function inner(s: Service): string[] {
    if (s.manual) return s.caddy.split('\n').map((l) => l.replace(/\s+$/, ''))
    if (s.mode === 'subdomain') {
        return lines(
            'import security_headers',
            (s.embed || s.subdomains) && framable(s.subdomains),
            s.compress && 'encode zstd gzip',
            s.startPath !== '' && `redir / ${s.startPath} 302`,
            guarded(s, proxy(s), s.open),
        )
    }
    const prefix = `/${s.slug}`
    // -- With strip the app sees «/», so its open paths are written as they are; without it they live under /slug.
    const open = s.strip ? s.open : s.open.map((p) => prefix + p)
    return lines(
        // -- An app that starts somewhere else (llama-swap: /ui/): its root sends there.
        s.startPath !== '' && `redir ${prefix}/ ${prefix}${s.startPath} 302`,
        s.embed && FRAMABLE,
        s.compress && 'encode zstd gzip',
        s.strip && `uri strip_prefix ${prefix}`,
        guarded(s, proxy(s, prefix), open),
    )
}

/** mydomain.net/<slug>/: inside the main domain's block. */
function pathBlock(s: Service): string[] {
    const prefix = `/${s.slug}`
    return [
        `# ${s.id}`,
        `redir ${prefix} ${prefix}/ 308`,
        `@hub_${s.id} path ${prefix}/*`,
        `handle @hub_${s.id} {`,
        ...indent(inner(s)),
        '}',
    ]
}

/** <slug>.mydomain.net: a site of its own. */
function siteBlock(s: Service): string[] {
    // -- Not answering: KobaNet's «no responde» page (also for the ones written by hand).
    // -- With subdomains, `*.<slug>` too, in the same block: the same access. Their certificates are asked for on demand
    // -- (a wildcard one would need the DNS challenge); Caddy asks the hub first (`on_demand_tls`, /tls-ask).
    const address = s.subdomains ? `${s.slug}.{$DOMAIN}, *.${s.slug}.{$DOMAIN}` : `${s.slug}.{$DOMAIN}`
    const tls = s.subdomains ? ['tls {', '\ton_demand', '}'] : []
    return [`# ${s.id}`, `${address} {`, ...indent(['import service_down', ...tls, ...inner(s)]), '}']
}

/**
 * Whether Caddy may get a certificate for this name (on demand): only `<label>.<slug>.<domain>` of a service with
 * subdomains. Anything else would let anyone make the VPS ask Let's Encrypt for names at will.
 */
export function allowedOnDemand(name: string, services: Service[], domain: string): boolean {
    const host = name.toLowerCase().replace(/\.$/, '')
    return services.some((s) => {
        if (s.kind === 'link' || s.mode !== 'subdomain' || !s.subdomains) return false
        const suffix = `.${s.slug}.${domain.toLowerCase()}`
        if (!host.endsWith(suffix)) return false
        return /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/.test(host.slice(0, -suffix.length))
    })
}

/** Puts the blocks where the markers are, with the marker's own indentation. */
function fill(base: string, marker: string, blocks: string[][]): string {
    const re = new RegExp(`^([ \\t]*)${marker.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}[^\\n]*$`, 'm')
    const match = base.match(re)
    if (!match) throw new Error(`El Caddyfile no tiene la marca «${marker}»`)
    const pad = match[1]
    const body = blocks.length
        ? blocks.map((b) => b.map((l) => (l ? pad + l : l)).join('\n')).join('\n\n')
        : `${pad}${marker} (sin servicios)`
    return base.replace(re, () => body)
}

export function render(base: string, services: Service[]): string {
    // -- Links are only tiles: nothing for Caddy.
    const routed = services.filter((s) => s.kind !== 'link')
    const paths = routed.filter((s) => s.mode === 'path').map(pathBlock)
    const sites = routed.filter((s) => s.mode === 'subdomain').map(siteBlock)
    return fill(fill(base, PATHS, paths), SITES, sites)
}

export async function renderFromDisk(services: Service[]): Promise<string> {
    return render(await readFile(config.caddyfile, 'utf8'), services)
}

export class CaddyError extends Error {}

/**
 * POST to Caddy's admin API. With node:http and not fetch: Caddy refuses admin requests without an Origin header that
 * matches its admin address («client is not allowed to access from origin ''»), and fetch won't let us set Origin.
 */
function adminPost(path: string, body: string, contentType: string): Promise<{ status: number; text: string }> {
    const url = new URL(path, `${config.caddyAdmin}/`)
    return new Promise((resolve, reject) => {
        const req = http.request(
            {
                hostname: url.hostname,
                port: url.port,
                path: url.pathname,
                method: 'POST',
                headers: {
                    'Content-Type': contentType,
                    'Content-Length': Buffer.byteLength(body),
                    Origin: `${url.protocol}//${url.host}`,
                },
                timeout: 30_000,
            },
            (res) => {
                let text = ''
                res.setEncoding('utf8')
                res.on('data', (chunk) => (text += chunk))
                res.on('end', () => resolve({ status: res.statusCode ?? 0, text }))
            },
        )
        req.on('timeout', () => req.destroy(new Error('sin respuesta en 30 s')))
        req.on('error', reject)
        req.end(body)
    })
}

/** Loads the config into Caddy. If Caddy rejects it, Caddy keeps the one it had and this throws its reason. */
export async function load(caddyfile: string): Promise<void> {
    let res: { status: number; text: string }
    try {
        res = await adminPost('/load', caddyfile, 'text/caddyfile')
    } catch (err) {
        throw new CaddyError(`No se puede hablar con Caddy (${(err as Error).message})`)
    }
    if (res.status < 200 || res.status >= 300) {
        let reason = res.text
        try {
            reason = JSON.parse(res.text).error ?? res.text
        } catch {
            // -- not JSON: keep the text
        }
        throw new CaddyError(`Caddy no acepta la configuración: ${reason.trim()}`)
    }
}

// -- One load at a time, in order: two saves close together never interleave.
let queue: Promise<unknown> = Promise.resolve()

export function apply(services: Service[]): Promise<void> {
    const run = queue.then(async () => load(await renderFromDisk(services)))
    queue = run.catch(() => undefined)
    return run
}
