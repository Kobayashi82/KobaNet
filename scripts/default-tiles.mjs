// KobaNet: the tiles install.sh puts on the page for what it installs itself (K-Log, K-Radar), once each.
//   node scripts/default-tiles.mjs      (install.sh runs it with DOMAIN, KLOG, RADAR and the hub up on 127.0.0.1:4000)
// Each tile is made only the first time: /var/lib/projectai/default-tiles remembers which ones, so a tile deleted from
// the page stays deleted. One that already exists (the same address) is only written down there.
// Their icons and pictures are in config/tiles/ (the ones the tiles have on the live page).
import { readFileSync, writeFileSync } from 'node:fs'
import { dirname, extname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')
const env = process.env
const done = env.TILES_DONE ?? '/var/lib/projectai/default-tiles'
const api = env.HUB_API ?? 'http://127.0.0.1:4000/api'
// -- Loopback, as Caddy would after Authelia; no Origin header (the hub only checks it when there is one).
const headers = { 'remote-user': 'install.sh', 'content-type': 'application/json' }

async function call(method, path, body) {
  const r = await fetch(api + path, { method, headers, body: body ? JSON.stringify(body) : undefined })
  const text = await r.text()
  if (!r.ok) throw new Error(`${method} ${path}: ${r.status} ${text}`)
  return JSON.parse(text)
}

const MIME = { '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg', '.webp': 'image/webp' }
/** A file of config/tiles/ saved in the hub: its name there (icons/<hash>.<ext>), or '' without file. */
async function upload(file, picture) {
  if (!file) return ''
  const path = join(root, 'config', 'tiles', file)
  const data = `data:${MIME[extname(file)]};base64,${readFileSync(path).toString('base64')}`
  return (await call('POST', '/icons', { data, picture })).icon
}

const tiles = [
  env.KLOG === 'yes' && {
    key: 'klog', name: 'K-Log', icon: 'k-log-icono.png', image: 'k-log-imagen.jpg', category: '', group: '',
    desc: 'Películas y juegos', descEn: 'Films and games', url: `https://log.${env.DOMAIN}/`, embed: false,
  },
  env.RADAR === 'yes' && {
    key: 'radar', name: 'K-Radar', icon: 'k-radar-icono.svg', image: 'k-radar-imagen.jpg', category: '', group: '',
    desc: 'Radar de amigos', descEn: 'Friends radar', url: `https://radar.${env.DOMAIN}/admin`, embed: true,
  },
].filter(Boolean)

let made = []
try { made = readFileSync(done, 'utf8').split('\n').filter(Boolean) } catch { /* -- the first time */ }

const { services } = await call('GET', '/state')
for (const t of tiles) {
  if (made.includes(t.key)) continue
  const host = new URL(t.url).host
  if (services.some((s) => s.kind === 'link' && s.url.includes(host))) {
    console.log(`  ✓ ${t.name}: ya tenía su tarjeta`)
  } else {
    await call('POST', '/services', {
      name: t.name, nameEn: '', kind: 'link', icon: await upload(t.icon, false), image: await upload(t.image, true),
      category: t.category, group: t.group, desc: t.desc, descEn: t.descEn, url: t.url, embed: t.embed, localUrl: '',
    })
    console.log(`  ✓ ${t.name}: tarjeta puesta (sin sección: muévela desde la página)`)
  }
  made.push(t.key)
}
writeFileSync(done, made.join('\n') + '\n')
