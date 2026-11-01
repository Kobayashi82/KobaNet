// What is on and what is not, checked here once for everyone (not once per open tab), and the wake-up in progress.
// Every change goes to the pages through «change» (server-sent events).

import { EventEmitter } from 'node:events'
import net from 'node:net'
import { config } from './config.ts'
import { hostOf, type Service } from './services.ts'

export interface State {
    pc: {
        /** Answers through WireGuard (K-Desktop or SSH). */
        online: boolean
        /** What the Raspberry sees on the house network: true/false, null when it can't be asked. */
        lan: boolean | null
        /** Wake-up in progress since (ms), or null. */
        waking: number | null
        /** The last wake-up ran out of time without the PC answering. */
        wakeTimedOut: boolean
    }
    rpi: {
        /** Whether k-wake is set up at all (KWAKE_URL). */
        configured: boolean
        /** k-wake answers through WireGuard: waking the PC from outside is possible. */
        online: boolean
    }
    /** Service id → it answers (true), it doesn't (false). */
    up: Record<string, boolean>
}

export function tcpCheck(host: string, port: number, timeoutMs = 1500): Promise<boolean> {
    return new Promise((resolve) => {
        const socket = net.connect({ host, port })
        const done = (ok: boolean) => {
            socket.destroy()
            resolve(ok)
        }
        socket.setTimeout(timeoutMs, () => done(false))
        socket.once('connect', () => done(true))
        socket.once('error', () => done(false))
    })
}

function kwakeHeaders(): Record<string, string> {
    return config.kwakeToken ? { 'X-KWake-Token': config.kwakeToken } : {}
}

async function kwakeStatus(): Promise<{ online: boolean; lan: boolean | null }> {
    if (!config.kwakeUrl) return { online: false, lan: null }
    try {
        const res = await fetch(`${config.kwakeUrl}/status`, { headers: kwakeHeaders(), signal: AbortSignal.timeout(3000) })
        if (!res.ok) return { online: false, lan: null }
        const body = (await res.json()) as { pc?: { lan?: unknown } }
        return { online: true, lan: typeof body.pc?.lan === 'boolean' ? body.pc.lan : null }
    } catch {
        return { online: false, lan: null }
    }
}

// -- The PC is marked off only after this many failed checks in a row (one lost packet is not a switched-off PC).
const OFF_AFTER = 2

export class Monitor extends EventEmitter {
    state: State = {
        pc: { online: false, lan: null, waking: null, wakeTimedOut: false },
        rpi: { configured: !!config.kwakeUrl, online: false },
        up: {},
    }

    private services: Service[] = []
    private pcMisses = 0
    private timer: NodeJS.Timeout | null = null
    private running = false
    private json = ''

    /** Pages listening: with none, checks are spaced out. */
    watchers = 0

    setServices(services: Service[]) {
        this.services = services
        this.kick()
    }

    start() {
        this.kick()
    }

    /** Check now (after a change or a wake-up), then carry on with the usual rhythm. */
    kick() {
        if (this.timer) clearTimeout(this.timer)
        this.timer = null
        void this.tick()
    }

    private interval(): number {
        if (this.state.pc.waking) return 2000
        return this.watchers > 0 ? 5000 : 30000
    }

    private async tick() {
        if (this.running) return
        this.running = true
        try {
            await this.check()
        } catch (err) {
            console.error('monitor:', err)
        } finally {
            this.running = false
            this.timer = setTimeout(() => void this.tick(), this.interval())
        }
    }

    private async check() {
        const [pcAnswers, rpi] = await Promise.all([
            Promise.all(config.pcPorts.map((p) => tcpCheck(config.pcIp, p))).then((r) => r.some(Boolean)),
            kwakeStatus(),
        ])

        const pc = { ...this.state.pc, lan: rpi.lan }
        if (pcAnswers) {
            this.pcMisses = 0
            pc.online = true
        } else if (++this.pcMisses >= OFF_AFTER || pc.waking) {
            pc.online = false
        }
        if (pc.waking && pc.online) pc.waking = null
        if (pc.waking && Date.now() - pc.waking > config.wakeTimeoutMs) {
            pc.waking = null
            pc.wakeTimedOut = true
        }

        // -- Services of a PC that is off are off: no need to wait for every timeout.
        const up: Record<string, boolean> = {}
        await Promise.all(
            this.services.map(async (s) => {
                up[s.id] = s.target === 'pc' && !pc.online ? false : await tcpCheck(hostOf(s), s.port)
            }),
        )

        this.update({ pc, rpi: { configured: !!config.kwakeUrl, online: rpi.online }, up })
    }

    private update(next: State) {
        this.state = next
        const json = JSON.stringify(next)
        if (json === this.json) return
        this.json = json
        this.emit('change', next)
    }

    // ── wake-up ──────────────────────────────────────────────────────

    /** Asks k-wake (on the Raspberry) to send the magic packet. Throws a message for the person when it can't. */
    async wake(): Promise<void> {
        if (!config.kwakeUrl) throw new Error('k-wake no está configurado (KWAKE_URL)')
        let res: Response
        try {
            res = await fetch(`${config.kwakeUrl}/wake`, {
                method: 'POST',
                headers: kwakeHeaders(),
                signal: AbortSignal.timeout(5000),
            })
        } catch {
            throw new Error('La Raspberry no responde por WireGuard')
        }
        if (!res.ok) throw new Error(`k-wake ha respondido ${res.status}`)
        this.update({
            ...this.state,
            pc: { ...this.state.pc, waking: this.state.pc.online ? null : Date.now(), wakeTimedOut: false },
        })
        this.kick()
    }
}
