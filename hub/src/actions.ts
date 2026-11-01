// Opening and closing a service's program with its K-Desktop commands, including «wake and open»: wake the PC,
// wait for K-Desktop to answer, then run the open command. What is going on lives in monitor.state.busy (the pages
// see it) and the outcome goes out as a notice (a toast on every open page).

import { config } from './config.ts'
import * as kd from './kdesktop.ts'
import type { Monitor, State } from './monitor.ts'
import type { Service } from './services.ts'

export interface Notice {
    kind: 'ok' | 'warning' | 'error' | 'info'
    title: string
    text?: string
}

// -- How long a program has to start answering on its port, or to stop, before we say so.
const OPEN_TIMEOUT = 120_000
const CLOSE_TIMEOUT = 45_000
// -- After waking: the PC boots, Windows signs in and K-Desktop starts.
const WAIT_TIMEOUT = () => config.wakeTimeoutMs + 180_000

export class ActionError extends Error {
    status: number
    constructor(status: number, message: string) {
        super(message)
        this.status = status
    }
}

export class Actions {
    private monitor: Monitor
    private services: () => Service[]
    private notify: (n: Notice) => void
    /** Waits already handed to K-Desktop: a slow check never runs the same command twice. */
    private launching = new Set<string>()

    constructor(monitor: Monitor, services: () => Service[], notify: (n: Notice) => void) {
        this.monitor = monitor
        this.services = services
        this.notify = notify
        monitor.on('checked', (state: State) => this.follow(state))
    }

    private kdReady(state: State) {
        return state.pc.online && state.kdesktop.online
    }

    private unpairedIfSo(err: unknown) {
        if (err instanceof kd.KdError && err.unpaired) {
            void kd.unpair().then(() => this.monitor.setPaired(false))
        }
    }

    /** Opens the program; with the PC off, wakes it and opens it when K-Desktop answers. */
    async open(s: Service): Promise<{ status: string }> {
        if (!s.openCmd) throw new ActionError(400, `${s.name} no tiene comando para abrir`)
        if (!kd.isPaired()) throw new ActionError(409, 'El hub no está emparejado con K-Desktop')
        const state = this.monitor.state
        if (state.busy[s.id]) return { status: state.busy[s.id].action }

        if (this.kdReady(state)) {
            await this.launch(s, 'open')
            return { status: 'opening' }
        }

        // -- PC off (or K-Desktop not up yet): wake it if needed and wait.
        if (!state.pc.online && !state.pc.waking) {
            try {
                await this.monitor.wake()
            } catch (err) {
                throw new ActionError(502, (err as Error).message)
            }
        }
        this.monitor.setBusy(s.id, { action: 'waiting', since: Date.now() })
        this.monitor.kick()
        return { status: 'waiting' }
    }

    async close(s: Service): Promise<{ status: string }> {
        if (!s.closeCmd) throw new ActionError(400, `${s.name} no tiene comando para cerrar`)
        if (!kd.isPaired()) throw new ActionError(409, 'El hub no está emparejado con K-Desktop')
        if (!this.kdReady(this.monitor.state)) throw new ActionError(409, 'K-Desktop no responde: ¿está el PC encendido?')
        // -- Closing wins over a pending open.
        await this.launch(s, 'close')
        return { status: 'closing' }
    }

    /** Runs the command and marks the service as opening/closing until its port says it's done. */
    private async launch(s: Service, what: 'open' | 'close') {
        const id = what === 'open' ? s.openCmd : s.closeCmd
        this.launching.add(s.id)
        try {
            await kd.run(id)
            this.monitor.setBusy(s.id, { action: what === 'open' ? 'opening' : 'closing', since: Date.now() })
            this.monitor.kick()
        } catch (err) {
            this.monitor.setBusy(s.id, null)
            this.unpairedIfSo(err)
            throw new ActionError(502, (err as Error).message)
        } finally {
            this.launching.delete(s.id)
        }
    }

    /** After every check: move each pending action on, or give up on it. */
    private follow(state: State) {
        const now = Date.now()
        for (const [id, busy] of Object.entries(state.busy)) {
            const s = this.services().find((x) => x.id === id)
            if (!s) {
                this.monitor.setBusy(id, null)
                continue
            }
            const up = state.up[id] === true
            const age = now - busy.since

            if (busy.action === 'waiting') {
                if (this.kdReady(state) && !this.launching.has(id)) {
                    if (up) {
                        this.monitor.setBusy(id, null)
                        this.notify({ kind: 'ok', title: `${s.name} ya está en marcha` })
                        continue
                    }
                    this.launch(s, 'open').catch((err) =>
                        this.notify({ kind: 'error', title: `No se pudo abrir ${s.name}`, text: (err as Error).message }),
                    )
                } else if (state.pc.wakeTimedOut || age > WAIT_TIMEOUT()) {
                    this.monitor.setBusy(id, null)
                    this.notify({
                        kind: 'error',
                        title: `No se pudo abrir ${s.name}`,
                        text: state.pc.online
                            ? 'El PC está encendido pero K-Desktop no responde (¿sesión de Windows sin iniciar?)'
                            : 'El PC no se ha encendido',
                    })
                }
            } else if (busy.action === 'opening') {
                if (up) {
                    this.monitor.setBusy(id, null)
                    this.notify({ kind: 'ok', title: `${s.name} abierto` })
                } else if (age > OPEN_TIMEOUT) {
                    this.monitor.setBusy(id, null)
                    this.notify({ kind: 'warning', title: `${s.name} no responde todavía`, text: `El comando se ejecutó, pero el puerto ${s.port} sigue sin contestar` })
                }
            } else if (busy.action === 'closing') {
                if (!up) {
                    this.monitor.setBusy(id, null)
                    this.notify({ kind: 'ok', title: `${s.name} cerrado` })
                } else if (age > CLOSE_TIMEOUT) {
                    this.monitor.setBusy(id, null)
                    this.notify({ kind: 'warning', title: `${s.name} sigue abierto`, text: 'El comando de cerrar se ejecutó, pero el servicio sigue respondiendo' })
                }
            }
        }
    }
}
