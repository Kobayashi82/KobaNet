// KobaNet: the tiles install.sh puts on the page for what it installs on the VPS (mail, Vaultwarden, Gitea, drive,
// K-Log, K-Radar), in their sections, as config/tiles/pagina.json says. Once each.
//   node scripts/default-tiles.mjs   (install.sh runs it with projectai.conf's values and the hub up on 127.0.0.1:4000)
// /var/lib/projectai/default-tiles remembers which tiles were made, so one deleted from the page stays deleted; one
// that already exists (the same address) is only written down there. A section is added only when it's missing (with
// its colour, line and picture); one that exists is left as it is.
import { readFileSync, writeFileSync } from 'node:fs'
import { dirname, extname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')
const dir = join(root, 'config', 'tiles')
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
  const data = `data:${MIME[extname(file)]};base64,${readFileSync(join(dir, file)).toString('base64')}`
  return (await call('POST', '/icons', { data, picture })).icon
}

const fill = (url) => url.replace('{DOMAIN}', env.DOMAIN).replace('{GITEA_USER}', env.GITEA_USER ?? '')
const norm = (v) => v.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '')
const page = JSON.parse(readFileSync(join(dir, 'pagina.json'), 'utf8'))
const tiles = page.tiles.filter((t) => env[t.when] === 'yes')

let made = []
try { made = readFileSync(done, 'utf8').split('\n').filter(Boolean) } catch { /* -- the first time */ }

const { services, layout } = await call('GET', '/state')
const added = []
for (const t of tiles) {
  if (made.includes(t.key)) continue
  const url = fill(t.url)
  const host = new URL(url).host
  if (services.some((s) => s.kind === 'link' && s.url.includes(host))) {
    console.log(`  ✓ ${t.name}: ya tenía su tarjeta`)
  } else {
    await call('POST', '/services', {
      name: t.name, nameEn: t.nameEn, kind: 'link', icon: await upload(t.icon, false), image: await upload(t.image, true),
      category: t.category, group: t.group, desc: t.desc, descEn: t.descEn, url, embed: t.embed, localUrl: '',
    })
    added.push(t)
    console.log(`  ✓ ${t.name}: tarjeta en «${t.category}»`)
  }
  made.push(t.key)
}
writeFileSync(done, made.join('\n') + '\n')

// -- The sections of the tiles just made that the page doesn't have yet: after the ones it has, in pagina.json's order.
const have = new Set(layout.sections.map((s) => norm(s.name)))
const needed = page.sections.filter((s) => !have.has(norm(s.name)) && added.some((t) => norm(t.category) === norm(s.name)))
if (needed.length) {
  const sections = [...layout.sections]
  for (const s of needed) sections.push({ ...s, image: await upload(s.image, true) })
  await call('PUT', '/layout', { ...layout, sections })
  console.log(`  ✓ Secciones: ${needed.map((s) => s.name).join(', ')}`)
}
