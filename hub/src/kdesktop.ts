// K-Desktop's web API, called by the hub (never by the browser): the hub pairs once like a phone and keeps the token
// in data/kdesktop.json. Then it reads the commands (api/catalog) and runs them (api/run) through the tunnel.
// K-Desktop itself is not changed: this is the same API its web app and Android app use.

import { chmod, mkdir, readFile, rm, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { config } from './config.ts'

interface Pairing {
    token: string
    device: string
    machine: string
    pairedAt: string
}

export interface KdCommand {
    id: string
    name: string
    summary: string | null
}

export class KdError extends Error {
    /** K-Desktop said the token is no good any more (revoked in its settings). */
    unpaired: boolean
    constructor(message: string, unpaired = false) {
        super(message)
        this.unpaired = unpaired
    }
}

const file = () => join(config.dataDir, 'kdesktop.json')

let pairing: Pairing | null = null

export async function loadPairing(): Promise<void> {
    try {
        const data = JSON.parse(await readFile(file(), 'utf8'))
        pairing = typeof data?.token === 'string' && data.token ? data : null
    } catch {
        pairing = null
    }
}

export function pairingInfo() {
    return pairing ? { paired: true, device: pairing.device, machine: pairing.machine, pairedAt: pairing.pairedAt } : { paired: false }
}

export const isPaired = () => pairing !== null

async function call(method: string, path: string, body?: unknown, auth = true, timeoutMs = 8000): Promise<Response> {
    const headers: Record<string, string> = { 'X-KD': '1' }
    if (auth && pairing) headers.Authorization = `Bearer ${pairing.token}`
    if (body !== undefined) headers['Content-Type'] = 'application/json'
    try {
        return await fetch(`${config.kdesktopUrl}${path}`, {
            method,
            headers,
            body: body === undefined ? undefined : JSON.stringify(body),
            signal: AbortSignal.timeout(timeoutMs),
        })
    } catch {
        throw new KdError('K-Desktop no responde (¿PC apagado o K-Desktop cerrado?)')
    }
}

async function json<T>(res: Response): Promise<T> {
    if (res.status === 401) throw new KdError('K-Desktop ya no reconoce al hub: vuelve a emparejarlo', true)
    const data = (await res.json().catch(() => ({}))) as T & { error?: string }
    if (!res.ok) throw new KdError(`K-Desktop: ${data.error ?? res.status}`)
    return data
}

/** K-Desktop answers (its open endpoint, no token needed). */
export async function ping(): Promise<{ machine: string } | null> {
    try {
        const res = await call('GET', '/api/ping', undefined, false, 2500)
        return res.ok ? ((await res.json()) as { machine: string }) : null
    } catch {
        return null
    }
}

/** Exchanges the code K-Desktop shows (Ajustes → Web) for a token. */
export async function pair(code: string): Promise<void> {
    const res = await call('POST', '/api/pair', { code, name: 'KobaNet (hub del VPS)' }, false, 10_000)
    if (res.status === 403) throw new KdError('Código incorrecto o caducado')
    const data = await json<{ token?: string; device?: { name?: string } }>(res)
    if (!data.token) throw new KdError('K-Desktop no ha devuelto el token')
    const machine = (await ping())?.machine ?? 'PC'
    pairing = { token: data.token, device: data.device?.name ?? 'KobaNet', machine, pairedAt: new Date().toISOString() }
    await mkdir(config.dataDir, { recursive: true })
    await writeFile(file(), JSON.stringify(pairing, null, 2) + '\n', { mode: 0o600 })
    await chmod(file(), 0o600)
}

/** Forgets the token here and, if K-Desktop answers, revokes the device there too. */
export async function unpair(): Promise<void> {
    if (pairing) await call('POST', '/api/logout', {}, true, 4000).catch(() => undefined)
    pairing = null
    await rm(file(), { force: true })
}

export async function catalog(): Promise<KdCommand[]> {
    if (!pairing) throw new KdError('El hub no está emparejado con K-Desktop')
    const data = await json<{ commands?: { id: string; name: string; summary?: string | null }[] }>(await call('GET', '/api/catalog'))
    return (data.commands ?? []).map((c) => ({ id: c.id, name: c.name, summary: c.summary ?? null }))
}

export type PowerAction = 'shutdown' | 'restart' | 'sleep' | 'lock'

/** Shut down, restart, sleep or lock the PC (K-Desktop's «Energía» from the web: needs «Permitir apagar» on there). */
export async function power(action: PowerAction): Promise<void> {
    if (!pairing) throw new KdError('El hub no está emparejado con K-Desktop')
    const res = await call('POST', '/api/power', { action })
    if (res.status === 403) throw new KdError('K-Desktop no deja apagar desde la web: actívalo en sus Ajustes → Web')
    await json(res)
}

export interface RunResult {
    /** ok, warning, running (still going after 8 s), error */
    status: string
    messages: string[]
}

export async function run(id: string): Promise<RunResult> {
    if (!pairing) throw new KdError('El hub no está emparejado con K-Desktop')
    const res = await call('POST', '/api/run', { id }, true, 15_000)
    if (res.status === 404) throw new KdError('Ese comando ya no existe en K-Desktop (o está desactivado)')
    const data = await json<{ status?: string; messages?: string[] }>(res)
    const result = { status: data.status ?? 'ok', messages: data.messages ?? [] }
    if (result.status === 'error') throw new KdError(result.messages.join(' · ') || 'El comando ha fallado en K-Desktop')
    return result
}
