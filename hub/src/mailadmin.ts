// The «Accesos» panel (edit mode, key button): the hub asks projectai-mailapi through its admin socket (a folder only maddy and the hub's
// user can enter; it is never published). What it manages: the K-Mail phones and the browsers (KobaNet extension)
// that can use the mail API, whether new mail also goes by Telegram, and a test notice to a phone. See docs/CORREO.md.

import http from 'node:http'

const SOCKET = process.env.MAILAPI_ADMIN ?? '/run/projectai-mailapi/admin.sock'

export class MailAdminError extends Error {
    status: number
    constructor(status: number, message: string) {
        super(message)
        this.status = status
    }
}

/** One call to the admin socket: its JSON answer, or MailAdminError with its message. */
export function mailAdmin(method: 'GET' | 'POST', path: string, body?: unknown): Promise<unknown> {
    const data = body === undefined ? undefined : Buffer.from(JSON.stringify(body))
    return new Promise((resolve, reject) => {
        const req = http.request({
            socketPath: SOCKET,
            path,
            method,
            timeout: 30_000,
            headers: data ? { 'Content-Type': 'application/json', 'Content-Length': data.length } : {},
        }, (res) => {
            const chunks: Buffer[] = []
            res.on('data', (c: Buffer) => chunks.push(c))
            res.on('end', () => {
                let parsed: { error?: string } = {}
                try {
                    parsed = JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}')
                } catch {
                    // -- falls through with an empty answer
                }
                if ((res.statusCode ?? 500) >= 400) reject(new MailAdminError(res.statusCode ?? 500, parsed.error ?? 'Error del correo'))
                else resolve(parsed)
            })
        })
        req.on('timeout', () => req.destroy(new Error('timeout')))
        req.on('error', (err: NodeJS.ErrnoException) => {
            const missing = err.code === 'ENOENT' || err.code === 'ECONNREFUSED' || err.code === 'EACCES'
            reject(new MailAdminError(502, missing
                ? 'No responde la API del correo (projectai-mailapi). ¿Está instalado el correo y arrancado el servicio?'
                : `API del correo: ${err.message}`))
        })
        if (data) req.write(data)
        req.end()
    })
}
