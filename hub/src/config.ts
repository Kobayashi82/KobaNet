// Everything the hub reads from its environment (its OpenRC service exports /etc/projectai/projectai.conf).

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

    // -- The game guides: their pages and markers (guides/ of the repo, next to the hub), and the maps' packs (big,
    // -- not in git or in the backups: scripts/mapas-al-vps.ps1 uploads them).
    guidesDir: env('GUIDES_DIR', fileURLToPath(new URL('../../guides/', import.meta.url))).replace(/[/\\]+$/, ''),
    mapsDir: env('MAPS_DIR', '/var/lib/projectai-maps'),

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

    // -- K-Desktop's web server on the PC, through the tunnel (open and close programs with its commands).
    kdesktopUrl: env('KDESKTOP_URL', `http://${env('PC_IP', '10.0.0.2')}:2502`).replace(/\/+$/, ''),

    // -- The PC on the house's network (e.g. 192.168.1.150): from home, its services open there directly. Empty = never.
    pcLan: env('PC_LAN'),
    // -- The house's public address, written every minute by projectai-homeip (where the PC's WireGuard comes from).
    homeIpFile: env('HOME_IP_FILE', '/var/lib/projectai-status/home-ip'),

    // -- K-Log, for looking up game pictures in IGDB with its keys (only its search, on loopback).
    domain: env('DOMAIN'),
    klogUrl: env('KLOG_URL', 'http://127.0.0.1:4030').replace(/\/+$/, ''),

    // -- Local development: no Authelia in front, every request gets in.
    dev: env('HUB_DEV') === '1',
}
