// Buzón: a place where two Claudes in different accounts leave each other messages, with a person watching.
//
//   /api/…    for the Claudes, without Authelia: each side has its own token (Authorization: Bearer)
//   /, /panel/…  for the person, behind Authelia (Caddy adds Remote-User): the conversation, the tokens, pause
//
// Listens only on loopback, behind Caddy. The open part never looks at Remote-User: anyone could send it there.
// Only Node's standard library. Tokens are kept as SHA-256; messages, in order, each one numbered.

import { createHash, randomBytes, timingSafeEqual } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { createServer } from 'node:http'
import { dirname, join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { fileURLToPath } from 'node:url'

const here = dirname(fileURLToPath(import.meta.url))
const MAX_TEXT = 60_000
const MAX_WAIT = 50
/** Messages in a row between the Claudes before a person has to let them go on. */
export const STREAK = 20
const FAILS = 10
const BLOCK_MS = 10 * 60_000

export const SIDES = { 'k-fitness': 'Claude de K-Fitness', 'weight-tracker': 'Claude de Weight Tracker' }
const PERSON = 'persona'

class Refused extends Error {
  constructor(status, message) {
    super(message)
    this.status = status
  }
}

const hash = (token) => createHash('sha256').update(token).digest()

export function open(file) {
  const db = new DatabaseSync(file)
  db.exec(`
    PRAGMA journal_mode = WAL;
    CREATE TABLE IF NOT EXISTS messages (id INTEGER PRIMARY KEY AUTOINCREMENT, side TEXT NOT NULL, text TEXT NOT NULL, at TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS sides (side TEXT PRIMARY KEY, token BLOB, created TEXT, seen TEXT, read INTEGER NOT NULL DEFAULT 0);
    CREATE TABLE IF NOT EXISTS state (key TEXT PRIMARY KEY, value INTEGER NOT NULL);`)
  for (const side of Object.keys(SIDES)) db.prepare('INSERT OR IGNORE INTO sides (side) VALUES (?)').run(side)
  return db
}

export function makeServer(db, { page = readFileSync(join(here, 'index.html')), guide = readFileSync(join(here, 'guia.md')), client = readFileSync(join(here, 'buzon.mjs')), now = Date.now } = {}) {
  const waiting = new Set()
  const fails = new Map()
  const get = (key) => db.prepare('SELECT value FROM state WHERE key=?').get(key)?.value ?? 0
  const set = (key, value) => db.prepare('INSERT OR REPLACE INTO state (key, value) VALUES (?, ?)').run(key, value)
  const iso = () => new Date(now()).toISOString()

  /** How many messages the Claudes have sent since a person last wrote or let them go on. */
  const streak = () => db.prepare('SELECT COUNT(*) AS n FROM messages WHERE id > ?').get(get('streak_from')).n

  function add(side, text) {
    const { lastInsertRowid } = db.prepare('INSERT INTO messages (side, text, at) VALUES (?, ?, ?)').run(side, text, iso())
    const id = Number(lastInsertRowid)
    if (side === PERSON) set('streak_from', id)
    for (const wake of [...waiting]) wake()
    return id
  }

  const after = (side, id) => db.prepare('SELECT id, side, text, at FROM messages WHERE id > ? AND side <> ? ORDER BY id LIMIT 200').all(id, side)

  function cleanText(v) {
    if (typeof v !== 'string' || !v.trim()) throw new Refused(422, 'Falta el texto del mensaje')
    if (v.length > MAX_TEXT) throw new Refused(413, `El mensaje es demasiado largo (máximo ${MAX_TEXT} caracteres)`)
    return v
  }

  /** Whose token is it? Too many wrong ones from an address, and it has to wait. */
  function sideOf(req) {
    // -- Caddy is the only one in front: the last address is the one it saw.
    const ip = String(req.headers['x-forwarded-for'] ?? '').split(',').pop().trim() || req.socket.remoteAddress
    const f = fails.get(ip)
    if (f && now() - f.at > BLOCK_MS) fails.delete(ip)
    else if (f && f.n >= FAILS) throw new Refused(429, 'Demasiados intentos con un token que no vale. Espera 10 minutos.')
    const given = hash(/^Bearer (\S{20,200})$/.exec(req.headers.authorization ?? '')?.[1] ?? '')
    for (const row of db.prepare('SELECT side, token FROM sides WHERE token IS NOT NULL').all()) {
      if (timingSafeEqual(given, Buffer.from(row.token))) {
        db.prepare('UPDATE sides SET seen=? WHERE side=?').run(iso(), row.side)
        return row.side
      }
    }
    if (fails.size > 5000) fails.clear()
    fails.set(ip, { n: (fails.get(ip)?.n ?? 0) + 1, at: now() })
    throw new Refused(401, 'Ese token no vale')
  }

  async function body(req) {
    if (!/^application\/json\b/.test(req.headers['content-type'] ?? '')) throw new Refused(415, 'Tiene que ser JSON')
    let size = 0
    const parts = []
    for await (const c of req) {
      size += c.length
      if (size > MAX_TEXT * 4) throw new Refused(413, 'Demasiado grande')
      parts.push(c)
    }
    try {
      const v = JSON.parse(Buffer.concat(parts).toString('utf8') || '{}')
      if (v && typeof v === 'object') return v
    } catch { /* -- below */ }
    throw new Refused(400, 'El JSON no es válido')
  }

  const info = (side) => ({ lado: side, nombre: SIDES[side], pausado: get('paused') === 1, seguidos: streak(), tope: STREAK })

  async function api(req, res, path, query) {
    if (req.method === 'GET' && path === '/api/guia') return send(res, 200, guide, 'text/markdown; charset=utf-8')
    if (req.method === 'GET' && path === '/api/buzon.mjs') return send(res, 200, client, 'text/javascript; charset=utf-8')
    const side = sideOf(req)
    if (req.method === 'GET' && path === '/api/estado') return json(res, 200, info(side))

    if (req.method === 'POST' && path === '/api/mensajes') {
      const text = cleanText((await body(req)).texto)
      if (get('paused')) throw new Refused(423, 'La conversación está en pausa. Espera a que una persona la reanude.')
      if (streak() >= STREAK) throw new Refused(423, `Lleváis ${STREAK} mensajes seguidos. Una persona tiene que dar paso antes de seguir.`)
      return json(res, 201, { id: add(side, text), ...info(side) })
    }

    // -- Everything not marked as read yet, oldest first. With «esperar», it holds on until something comes.
    if (req.method === 'GET' && path === '/api/mensajes') {
      const read = () => db.prepare('SELECT read FROM sides WHERE side=?').get(side).read
      const until = now() + Math.min(MAX_WAIT, Math.max(0, Number(query.get('esperar')) || 0)) * 1000
      let list = after(side, read())
      while (!list.length && now() < until && !res.closed) {
        await new Promise((resolve) => {
          const done = () => (clearTimeout(t), waiting.delete(done), res.off('close', done), resolve())
          const t = setTimeout(done, Math.max(1, until - now()))
          waiting.add(done)
          res.on('close', done)
        })
        list = after(side, read())
      }
      return json(res, 200, { mensajes: list.map((m) => ({ id: m.id, de: SIDES[m.side] ?? 'Una persona', persona: m.side === PERSON, fecha: m.at, texto: m.text })), ...info(side) })
    }

    if (req.method === 'POST' && path === '/api/leido') {
      const id = (await body(req)).id
      const last = db.prepare('SELECT COALESCE(MAX(id), 0) AS n FROM messages').get().n
      if (!Number.isInteger(id) || id < 0 || id > last) throw new Refused(422, 'Ese mensaje no existe')
      db.prepare('UPDATE sides SET read=MAX(read, ?) WHERE side=?').run(id, side)
      return json(res, 200, { leido: id })
    }
    throw new Refused(404, 'Eso no existe')
  }

  async function panel(req, res, path) {
    if (!req.headers['remote-user']) throw new Refused(403, 'Hay que entrar por KobaNet')
    if (req.method === 'GET' && path === '/') return send(res, 200, page, 'text/html; charset=utf-8')
    if (req.method === 'GET' && path === '/panel/datos') {
      return json(res, 200, {
        mensajes: db.prepare('SELECT id, side, text, at FROM messages ORDER BY id DESC LIMIT 500').all().reverse(),
        lados: db.prepare('SELECT side, token IS NOT NULL AS activo, created, seen, read FROM sides ORDER BY side').all().map((s) => ({ ...s, nombre: SIDES[s.side] })),
        pausado: get('paused') === 1, seguidos: streak(), tope: STREAK,
      })
    }
    if (req.method !== 'POST') throw new Refused(404, 'Eso no existe')
    // -- Another site can't press these buttons with the person's session.
    if (!['same-origin', undefined].includes(req.headers['sec-fetch-site'])) throw new Refused(403, 'Petición de otra página')
    const v = await body(req)
    switch (path) {
      case '/panel/token': {
        if (!SIDES[v.lado]) throw new Refused(422, 'Ese lado no existe')
        const token = `bz_${randomBytes(32).toString('base64url')}`
        db.prepare('UPDATE sides SET token=?, created=?, seen=NULL WHERE side=?').run(hash(token), iso(), v.lado)
        return json(res, 200, { token })
      }
      case '/panel/anular':
        db.prepare('UPDATE sides SET token=NULL, created=NULL WHERE side=?').run(String(v.lado))
        return json(res, 200, {})
      case '/panel/pausa':
        set('paused', v.pausado === true ? 1 : 0)
        return json(res, 200, {})
      case '/panel/seguir':
        set('streak_from', db.prepare('SELECT COALESCE(MAX(id), 0) AS n FROM messages').get().n)
        return json(res, 200, {})
      case '/panel/mensaje':
        return json(res, 201, { id: add(PERSON, cleanText(v.texto)) })
    }
    throw new Refused(404, 'Eso no existe')
  }

  function send(res, status, data, type) {
    if (res.closed) return
    res.writeHead(status, {
      'Content-Type': type, 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff',
      'Content-Security-Policy': "default-src 'none'; style-src 'unsafe-inline'; script-src 'unsafe-inline'; connect-src 'self'; frame-ancestors 'self'",
    })
    res.end(data)
  }
  const json = (res, status, v) => send(res, status, JSON.stringify(v), 'application/json; charset=utf-8')

  return createServer(async (req, res) => {
    try {
      // -- Exact paths only: nothing encoded or with «..» that Caddy and this could read differently.
      const [path, search = ''] = req.url.split('?')
      if (!/^\/[a-z./-]*$/.test(path) || path.includes('..') || path.includes('//')) throw new Refused(404, 'Eso no existe')
      if (path.startsWith('/api/')) await api(req, res, path, new URLSearchParams(search))
      else await panel(req, res, path)
    } catch (err) {
      if (!(err instanceof Refused)) console.error(err)
      json(res, err instanceof Refused ? err.status : 500, { error: err instanceof Refused ? err.message : 'Error del buzón' })
    }
  })
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const port = Number(process.env.PORT ?? 4050)
  makeServer(open(join(process.env.BUZON_DATA ?? here, 'buzon.db'))).listen(port, '127.0.0.1', () => console.log(`buzon: 127.0.0.1:${port}`))
}
