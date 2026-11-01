// Everything the hub reads from its environment (docker-compose.yml passes it from .env).

import { fileURLToPath } from 'node:url'

const env = (key: string, fallback = ''): string => (process.env[key] ?? fallback).trim()

const ports = (text: string): number[] =>
    text.split(',').map((p) => Number(p.trim())).filter((p) => Number.isInteger(p) && p > 0 && p < 65536)

export const config = {
    // -- Only Caddy reaches the hub: it shares WireGuard's network and listens on loopback.
    host: env('HUB_HOST', '127.0.0.1'),
    port: Number(env('HUB_PORT', '4000')),

    dataDir: env('HUB_DATA', '/data'),
    publicDir: fileURLToPath(new URL('../public/', import.meta.url)),

    // -- Caddy: the base Caddyfile (with the @hub markers) and its admin API (loopback only).
    caddyfile: env('CADDYFILE', '/etc/caddy/Caddyfile'),
    caddyAdmin: env('CADDY_ADMIN', 'http://127.0.0.1:2019').replace(/\/+$/, ''),

    // -- WireGuard addresses of the machines.
    pcIp: env('PC_IP', '10.0.0.2'),
    rpiIp: env('RPI_IP', '10.0.0.3'),

    // -- The PC counts as on when one of these ports answers through the tunnel (K-Desktop, SSH).
    pcPorts: ports(env('PC_PORTS', '2502,22')),

    // -- k-wake on the Raspberry: the only way to wake the PC from outside the house.
    kwakeUrl: env('KWAKE_URL').replace(/\/+$/, ''),
    kwakeToken: env('KWAKE_TOKEN'),

    // -- Token of /wake (no Authelia): for «Encender mediante URL» of K-Desktop. Empty = /wake off.
    wakeToken: env('WAKE_TOKEN'),
    wakeHeader: 'X-Wake-Token',
    wakeTimeoutMs: Number(env('WAKE_TIMEOUT', '180')) * 1000,

    // -- Authelia group that may add, change and remove services.
    adminGroup: env('ADMIN_GROUP', 'admins'),

    // -- K-Desktop's web server on the PC, through the tunnel (open and close programs with its commands).
    kdesktopUrl: env('KDESKTOP_URL', `http://${env('PC_IP', '10.0.0.2')}:2502`).replace(/\/+$/, ''),

    // -- Local development: no Authelia in front, every request is an admin.
    dev: env('HUB_DEV') === '1',
}
