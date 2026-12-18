// The services the page shows and Caddy routes: what they are, how they are checked, and where they are kept.
//
// Nothing a person types reaches Caddy as text except values that passed these checks: slugs of [a-z0-9-] (a
// subdomain may also have dots between its parts), whole numbers, a host name of letters, digits, dots and dashes, and paths without spaces or braces.
// The display name never reaches Caddy.

import { randomBytes } from 'node:crypto'
import { mkdir, readFile, rename, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { config } from './config.ts'

export type Target = 'pc' | 'rpi' | 'host'
export type Mode = 'path' | 'subdomain'
/** «link»: only a tile that opens a web somewhere else (Gitea, Vaultwarden… with their own Caddy block). */
export type Kind = 'web' | 'kdesktop' | 'link'

/** A custom icon of the tile, saved by the hub (icons.ts). '' = automatic (the service's favicon, or the initials). */
export const ICON_RE = /^icons\/[0-9a-f]{16}\.(png|jpg|gif|webp|svg|ico)$/

/** «juegos  » → «juegos»: categories are free text, at most 40 characters, single spaces. */
export function cleanCategory(v: unknown): string {
    return (typeof v === 'string' ? v : '').replace(/[\u0000-\u001f\u007f]/g, '').trim().replace(/\s+/g, ' ').slice(0, 40)
}

export interface Service {
    id: string
    name: string
    kind: Kind
    /** '' or a custom icon (ICON_RE). Never reaches Caddy. */
    icon: string
    /** Section of the page the tile is in ('' = none: on the home page, above the sections). Never reaches Caddy. */
    category: string
    /** Group inside its section ('' = none, shown first). Never reaches Caddy. */
    group: string
    /** A short line under the name. Never reaches Caddy. */
    desc: string
    /** The name and the line in English, for the page in English ('' = the same as in Spanish). */
    nameEn: string
    descEn: string
    /** '' or a picture of the card (ICON_RE, same store as the icons). Never reaches Caddy. */
    image: string
    /** Opened inside KobaNet (a page under the top bar, with «‹» back) instead of in a new tab. */
    embed: boolean
    /** Where it opens from home (the local network). '' = worked out by the page (PC services: PC_LAN and its port). */
    localUrl: string
    /** Only with kind «link»: the address it opens (http or https). Never reaches Caddy. */
    url: string
    target: Target
    /** Only with target «host»: a container of the VPS (its name) or any address the VPS reaches. */
    host: string
    port: number
    /** The service itself speaks HTTPS (its own certificate, not checked). */
    tls: boolean
    mode: Mode
    /** «navidrome» → mydomain.net/navidrome/ or navidrome.mydomain.net. */
    slug: string
    /** Path mode only: remove /slug before passing the request on (for apps without a base path setting). */
    strip: boolean
    /** Ask Authelia first. */
    auth: boolean
    /** With auth: paths of the service that skip Authelia («/rest/*» for Subsonic clients…). */
    open: string[]
    /** The app starts at another path (llama-swap «/ui/», kokoro «/web/»): its root redirects there. '' = no. */
    startPath: string
    /** With auth: WebSocket connections skip Authelia (what ComfyUI needs for its live progress). */
    openWs: boolean
    /** No buffering in Caddy (flush_interval -1): answers that arrive bit by bit. */
    stream: boolean
    /**
     * Subdomain mode: also `*.<slug>.{$DOMAIN}`, with the same block (same Authelia or none), and their certificates
     * on demand. For a service that shows other apps under its own name: K-Lab opens each program's web at
     * `<program>.lab.<domain>`.
     */
    subdomains: boolean
    /** Compress the answers (encode zstd gzip). */
    compress: boolean
    /** The inside of its Caddy block is written by hand (`caddy`), for anything the options don't cover. */
    manual: boolean
    /** With manual: what goes inside `<slug>.{$DOMAIN} { … }` or `handle /<slug>/* { … }`, as written. */
    caddy: string
    /** K-Desktop commands (their ids) that open and close the program. Never reach Caddy. */
    openCmd: string
    closeCmd: string
}

export class ValidationError extends Error {
    field: string
    constructor(field: string, message: string) {
        super(message)
        this.field = field
    }
}

const SLUG = /^[a-z0-9](?:[a-z0-9-]{0,38}[a-z0-9])?$/
// -- A subdomain may have several parts, as any domain name (gitea.pc → gitea.pc.mydomain.net): each one of
// -- [a-z0-9-], not starting or ending with a hyphen, separated by single dots.
const LABEL = '[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?'
const SUBDOMAIN = new RegExp(`^(?=.{1,60}$)${LABEL}(?:\\.${LABEL})*$`)
const HOST = /^[A-Za-z0-9](?:[A-Za-z0-9._-]{0,251}[A-Za-z0-9])?$/
const OPEN_PATH = /^\/[A-Za-z0-9._~\-/]*\*?$/
const COMMAND_ID = /^[A-Za-z0-9_-]{1,64}$/
const START_PATH = /^\/[A-Za-z0-9._~\-/]*$/

/**
 * Checks a hand-written block before it goes to Caddy: its braces have to close inside it (outside quotes and
 * comments), or it could close the block around it and change the rest of the config. Caddy checks the rest.
 */
export function checkRaw(raw: string): string | null {
    if (raw.length > 8000) return 'Demasiado largo (máx. 8000 caracteres)'
    if (/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/.test(raw)) return 'Tiene caracteres de control'
    if (raw.includes('@hub:')) return 'No puede contener «@hub:» (son las marcas del hub)'
    let depth = 0
    let quote = ''
    for (let i = 0; i < raw.length; i++) {
        const c = raw[i]
        if (quote) {
            if (c === '\\' && quote === '"') i++
            else if (c === quote) quote = ''
            continue
        }
        if (c === '"' || c === '`') quote = c
        else if (c === '#' && (i === 0 || /\s/.test(raw[i - 1]))) {
            while (i < raw.length && raw[i] !== '\n') i++
        } else if (c === '{') depth++
        else if (c === '}' && --depth < 0) return 'Hay una «}» de más'
    }
    if (quote) return 'Hay unas comillas sin cerrar'
    if (depth > 0) return depth === 1 ? 'Falta una «}» por cerrar' : `Faltan ${depth} «}» por cerrar`
    return null
}

// -- Paths the hub itself uses, and subdomains that are already something else (the base Caddyfile has them:
// -- a second block with the same name would make Caddy refuse the whole config). For those, a «link».
const RESERVED_PATHS = new Set(['api', 'wake', 'icons', 'health', 'kdesktop', 'extension', 'android', 'guias', 'fonts'])
const RESERVED_SUBDOMAINS = new Set(['www', 'auth', 'mail', 'gitea', 'vault', 'drive', 'log'])

export function hostOf(s: Service): string {
    if (s.target === 'pc') return config.pcIp
    if (s.target === 'rpi') return config.rpiIp
    return s.host
}

const text = (v: unknown): string => (typeof v === 'string' ? v.trim() : '')

/** The fields of the card itself (shared by every kind), checked. */
function cardFields(raw: Record<string, unknown>) {
    const line = (v: unknown) => text(v).replace(/[\u0000-\u001f\u007f]/g, '').replace(/\s+/g, ' ')
    const desc = line(raw.desc)
    if (desc.length > 80) throw new ValidationError('desc', 'Máximo 80 caracteres')
    const nameEn = line(raw.nameEn)
    if (nameEn.length > 40) throw new ValidationError('nameEn', 'Máximo 40 caracteres')
    const descEn = line(raw.descEn)
    if (descEn.length > 80) throw new ValidationError('descEn', 'Máximo 80 caracteres')
    const image = text(raw.image)
    if (image && !ICON_RE.test(image)) throw new ValidationError('image', 'Imagen no válida')
    const localUrl = text(raw.localUrl)
    if (localUrl) {
        let ok = false
        try {
            const u = new URL(localUrl)
            ok = (u.protocol === 'http:' || u.protocol === 'https:') && localUrl.length <= 300 && !/\s/.test(localUrl)
        } catch {
            // -- not a URL
        }
        if (!ok) throw new ValidationError('localUrl', 'Una dirección completa (ej. http://192.168.1.150:8096)')
    }
    return { group: cleanCategory(raw.group), desc, nameEn, descEn, image, embed: bool(raw.embed, false), localUrl: localUrl ? new URL(localUrl).href : '' }
}
const bool = (v: unknown, fallback: boolean): boolean => (typeof v === 'boolean' ? v : fallback)

/** Checks what came from the form and returns a clean service, or throws a ValidationError. */
export function validate(input: unknown, others: Service[], id?: string): Service {
    if (!input || typeof input !== 'object') throw new ValidationError('', 'Datos no válidos')
    const raw = input as Record<string, unknown>

    const name = text(raw.name).replace(/[\u0000-\u001f\u007f]/g, '')
    if (!name) throw new ValidationError('name', 'Ponle un nombre')
    if (name.length > 40) throw new ValidationError('name', 'Máximo 40 caracteres')

    const kind: Kind = raw.kind === 'kdesktop' ? 'kdesktop' : raw.kind === 'link' ? 'link' : 'web'
    const icon = text(raw.icon)
    if (icon && !ICON_RE.test(icon)) throw new ValidationError('icon', 'Icono no válido')
    const category = cleanCategory(raw.category)

    // -- A link: a name and an address, nothing for Caddy.
    if (kind === 'link') {
        const url = text(raw.url)
        let parsed: URL | null = null
        try {
            parsed = new URL(url)
        } catch {
            // -- checked below
        }
        if (!parsed || (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') || url.length > 300 || /\s/.test(url)) {
            throw new ValidationError('url', 'Una dirección completa, con https:// (ej. https://gitea.midominio.net)')
        }
        return {
            id: id && /^[a-f0-9]{8}$/.test(id) ? id : randomBytes(4).toString('hex'),
            name, kind, icon, category, ...cardFields(raw), url: parsed.href,
            target: 'host', host: '', port: 0, tls: false, mode: 'subdomain', slug: '', strip: false, auth: false,
            open: [], startPath: '', openWs: false, stream: false, subdomains: false, compress: false, manual: false,
            caddy: '', openCmd: '', closeCmd: '',
        }
    }

    const target = raw.target
    if (target !== 'pc' && target !== 'rpi' && target !== 'host') throw new ValidationError('target', 'Elige dónde está')
    const host = target === 'host' ? text(raw.host) : ''
    if (target === 'host' && !HOST.test(host)) throw new ValidationError('host', 'Nombre de contenedor o dirección no válidos')

    const port = Number(raw.port)
    if (!Number.isInteger(port) || port < 1 || port > 65535) throw new ValidationError('port', 'Puerto entre 1 y 65535')

    const mode = raw.mode
    if (mode !== 'path' && mode !== 'subdomain') throw new ValidationError('mode', 'Elige ruta o subdominio')

    const slug = text(raw.slug).toLowerCase().replace(/^\/+|\/+$/g, '')
    if (mode === 'path' && !SLUG.test(slug)) throw new ValidationError('slug', 'Solo minúsculas, números y guiones (máx. 40)')
    if (mode === 'subdomain' && !SUBDOMAIN.test(slug)) {
        throw new ValidationError('slug', 'Minúsculas, números y guiones; puntos solo entre partes, como gitea.pc (máx. 60)')
    }
    if (mode === 'path' && RESERVED_PATHS.has(slug)) throw new ValidationError('slug', `/${slug} la usa el propio hub`)
    if (mode === 'subdomain' && RESERVED_SUBDOMAINS.has(slug)) throw new ValidationError('slug', `${slug}. ya está en uso`)
    const clash = others.find((o) => o.id !== id && o.kind !== 'link' && o.mode === mode && o.slug === slug)
    if (clash) throw new ValidationError('slug', `Ya lo usa «${clash.name}»`)

    const auth = bool(raw.auth, true)
    const openList = Array.isArray(raw.open) ? raw.open : text(raw.open).split(/[\s,]+/)
    const open = auth ? [...new Set(openList.map(text).filter(Boolean))] : []
    if (open.length > 10) throw new ValidationError('open', 'Máximo 10 rutas')
    for (const p of open) {
        if (!OPEN_PATH.test(p) || p.length > 100) throw new ValidationError('open', `«${p}» no es una ruta válida (ej. /rest/*)`)
    }

    const command = (field: 'openCmd' | 'closeCmd') => {
        const value = text(raw[field])
        if (value && !COMMAND_ID.test(value)) throw new ValidationError(field, 'Comando de K-Desktop no válido')
        return value
    }
    let startPath = text(raw.startPath)
    if (startPath && !startPath.startsWith('/')) startPath = `/${startPath}`
    if (startPath === '/') startPath = ''
    if (startPath && (!START_PATH.test(startPath) || startPath.length > 100)) {
        throw new ValidationError('startPath', 'Ruta no válida (ej. /ui/)')
    }

    const manual = bool(raw.manual, false)
    const caddy = manual ? (typeof raw.caddy === 'string' ? raw.caddy : '').replace(/\r\n?/g, '\n').replace(/^\n+|\s+$/g, '') : ''
    if (manual) {
        if (!caddy.trim()) throw new ValidationError('caddy', 'Escribe lo que va dentro del bloque de Caddy')
        const problem = checkRaw(caddy)
        if (problem) throw new ValidationError('caddy', problem)
    }

    const openCmd = command('openCmd')
    const closeCmd = command('closeCmd')

    return {
        // -- The id goes into Caddy matcher names: only ever 8 hex digits.
        id: id && /^[a-f0-9]{8}$/.test(id) ? id : randomBytes(4).toString('hex'),
        name,
        kind,
        icon,
        category,
        ...cardFields(raw),
        url: '',
        target,
        host,
        port,
        tls: bool(raw.tls, false),
        mode,
        slug,
        strip: mode === 'path' && bool(raw.strip, false),
        auth,
        open,
        startPath,
        openWs: auth && bool(raw.openWs, false),
        stream: bool(raw.stream, false),
        subdomains: mode === 'subdomain' && bool(raw.subdomains, false),
        compress: bool(raw.compress, false),
        manual,
        caddy,
        openCmd,
        closeCmd,
    }
}

// ── store ────────────────────────────────────────────────────────────

const file = () => join(config.dataDir, 'services.json')

export async function loadServices(): Promise<Service[]> {
    try {
        const data = JSON.parse(await readFile(file(), 'utf8'))
        const list: unknown[] = Array.isArray(data?.services) ? data.services : []
        const services: Service[] = []
        for (const item of list) {
            try {
                services.push(validate(item, services, (item as Service).id))
            } catch (err) {
                console.warn(`services.json: entry skipped (${(err as Error).message})`)
            }
        }
        return services
    } catch (err) {
        if ((err as NodeJS.ErrnoException).code === 'ENOENT') return []
        throw err
    }
}

/** Writes to a temporary file first: a crash halfway never leaves a broken services.json. */
export async function saveServices(services: Service[]): Promise<void> {
    await mkdir(config.dataDir, { recursive: true })
    const tmp = `${file()}.tmp`
    await writeFile(tmp, JSON.stringify({ version: 1, services }, null, 2) + '\n')
    await rename(tmp, file())
}
