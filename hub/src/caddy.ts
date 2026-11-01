// Caddy routes of the services: the base Caddyfile (config/caddy/Caddyfile) with two markers the hub fills in,
// loaded through Caddy's admin API (loopback only). Caddy runs with --resume, so the last config that loaded
// survives a restart of Caddy even if the hub is down.
//
//   # @hub:paths   inside the main domain's block → one «handle» per service under mydomain.net/<slug>/
//   # @hub:sites   at the top level              → one site block per service at <slug>.mydomain.net

import { readFile } from 'node:fs/promises'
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
    )
    const upstream = `reverse_proxy ${scheme}${hostOf(s)}:${s.port}`
    return inner.length ? [`${upstream} {`, ...indent(inner), '}'] : [upstream]
}

/** Authelia in front, except for the service's open paths (already relative to what the matcher sees). */
function guarded(s: Service, proxyLines: string[], openPaths: string[]): string[] {
    if (!s.auth) return proxyLines
    if (!openPaths.length) return ['import authelia', ...proxyLines]
    return [
        `@hub_${s.id}_open path ${openPaths.join(' ')}`,
        `handle @hub_${s.id}_open {`,
        ...indent(proxyLines),
        '}',
        'handle {',
        ...indent(['import authelia', ...proxyLines]),
        '}',
    ]
}

function pathBlock(s: Service): string[] {
    const prefix = `/${s.slug}`
    // -- With strip the app sees «/», so its open paths are written as they are; without it they live under /slug.
    const open = s.strip ? s.open : s.open.map((p) => prefix + p)
    return [
        `# ${s.id}`,
        `redir ${prefix} ${prefix}/ 308`,
        `@hub_${s.id} path ${prefix}/*`,
        `handle @hub_${s.id} {`,
        ...indent(lines(s.strip && `uri strip_prefix ${prefix}`, guarded(s, proxy(s, prefix), open))),
        '}',
    ]
}

function siteBlock(s: Service): string[] {
    return [
        `# ${s.id}`,
        `${s.slug}.{$DOMAIN} {`,
        ...indent(['import security_headers', ...guarded(s, proxy(s), s.open)]),
        '}',
    ]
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
    const paths = services.filter((s) => s.mode === 'path').map(pathBlock)
    const sites = services.filter((s) => s.mode === 'subdomain').map(siteBlock)
    return fill(fill(base, PATHS, paths), SITES, sites)
}

export async function renderFromDisk(services: Service[]): Promise<string> {
    return render(await readFile(config.caddyfile, 'utf8'), services)
}

export class CaddyError extends Error {}

/** Loads the config into Caddy. If Caddy rejects it, Caddy keeps the one it had and this throws its reason. */
export async function load(caddyfile: string): Promise<void> {
    let res: Response
    try {
        res = await fetch(`${config.caddyAdmin}/load`, {
            method: 'POST',
            headers: { 'Content-Type': 'text/caddyfile' },
            body: caddyfile,
            signal: AbortSignal.timeout(30_000),
        })
    } catch (err) {
        throw new CaddyError(`No se puede hablar con Caddy (${(err as Error).message})`)
    }
    if (!res.ok) {
        const body = await res.text()
        let reason = body
        try {
            reason = JSON.parse(body).error ?? body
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
