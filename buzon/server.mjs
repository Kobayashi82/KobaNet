// Buzón: a place where Claudes in different accounts leave each other messages, with a person watching.
//
//   /api/…       for the Claudes, without Authelia: each Claude has its own token (Authorization: Bearer)
//   /, /panel/…  for the person, behind Authelia (Caddy adds Remote-User): conversations, Claudes, tokens, pause
//
// There can be several conversations (one per project, say), each with as many Claudes as needed. A token belongs to
// one Claude in one conversation, so the API needs nothing else: each Claude only sees its own conversation.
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
const MAX_NAME = 60
const MAX_WAIT = 50
/** Messages in a row between the Claudes before a person has to let them go on. */
export const STREAK = 20
const FAILS = 10
const BLOCK_MS = 10 * 60_000
const PERSON = 'persona'
/** The two Claudes the Buzón was born with, before names lived in the database. */
const FIRST = { 'k-fitness': 'Claude de K-Fitness', 'weight-tracker': 'Claude de Weight Tracker' }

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
    CREATE TABLE IF NOT EXISTS state (key TEXT PRIMARY KEY, value INTEGER NOT NULL);
    CREATE TABLE IF NOT EXISTS convs (id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT NOT NULL, created TEXT NOT NULL,
      paused INTEGER NOT NULL DEFAULT 0, streak_from INTEGER NOT NULL DEFAULT 0);`)
  // -- Older databases: one conversation, two fixed sides. Everything they had goes into conversation 1.
  const cols = (t) => db.prepare(`PRAGMA table_info(${t})`).all().map((c) => c.name)
  if (!cols('messages').includes('conv')) db.exec('ALTER TABLE messages ADD COLUMN conv INTEGER NOT NULL DEFAULT 1')
  if (!cols('sides').includes('conv')) {
    db.exec(`ALTER TABLE sides ADD COLUMN conv INTEGER NOT NULL DEFAULT 1;
      ALTER TABLE sides ADD COLUMN name TEXT NOT NULL DEFAULT '';
      ALTER TABLE sides ADD COLUMN removed INTEGER NOT NULL DEFAULT 0;
      ALTER TABLE sides ADD COLUMN pos INTEGER NOT NULL DEFAULT 0;`)
    for (const [side, name] of Object.entries(FIRST)) db.prepare("UPDATE sides SET name=? WHERE side=? AND name=''").run(name, side)
    if (db.prepare('SELECT COUNT(*) AS n FROM sides').get().n) {
      const old = (k) => db.prepare('SELECT value FROM state WHERE key=?').get(k)?.value ?? 0
      db.prepare("INSERT OR IGNORE INTO convs (id, name, created, paused, streak_from) VALUES (1, 'K-Fitness y Weight Tracker', ?, ?, ?)")
        .run(new Date().toISOString(), old('paused'), old('streak_from'))
    }
  }
  db.exec('CREATE INDEX IF NOT EXISTS messages_conv ON messages (conv, id); CREATE INDEX IF NOT EXISTS sides_conv ON sides (conv)')
  return db
}

export function makeServer(db, { page = readFileSync(join(here, 'index.html')), guide = readFileSync(join(here, 'guia.md')), client = readFileSync(join(here, 'buzon.mjs')), now = Date.now } = {}) {
  const waiting = new Map() // conv → Set of wake functions
  const fails = new Map()
  const iso = () => new Date(now()).toISOString()
  const q = (sql) => db.prepare(sql)

  const conv = (id) => {
    const c = q('SELECT * FROM convs WHERE id=?').get(Number(id))
    if (!c) throw new Refused(404, 'Esa conversación no existe')
    return c
  }
  const side = (id, any = false) => {
    const s = q('SELECT * FROM sides WHERE side=?').get(String(id))
    if (!s || (s.removed && !any)) throw new Refused(404, 'Ese Claude no existe')
    return s
  }
  const lastId = (c) => q('SELECT COALESCE(MAX(id), 0) AS n FROM messages WHERE conv=?').get(c).n
  /** How many messages the Claudes have sent since a person last wrote or let them go on. */
  const streak = (c) => q('SELECT COUNT(*) AS n FROM messages WHERE conv=? AND id > ?').get(c.id, c.streak_from).n
  const members = (c) => q('SELECT * FROM sides WHERE conv=? AND removed=0 ORDER BY pos, rowid').all(c)
  const names = (c) => new Map(q('SELECT side, name FROM sides WHERE conv=?').all(c).map((s) => [s.side, s.name]))

  function cleanText(v) {
    if (typeof v !== 'string' || !v.trim()) throw new Refused(422, 'Falta el texto del mensaje')
    if (v.length > MAX_TEXT) throw new Refused(413, `El mensaje es demasiado largo (máximo ${MAX_TEXT} caracteres)`)
    return v
  }
  function cleanName(v, what = 'el nombre') {
    const s = typeof v === 'string' ? v.replace(/\s+/g, ' ').trim() : ''
    if (!s) throw new Refused(422, `Falta ${what}`)
    if (s.length > MAX_NAME) throw new Refused(422, `El nombre es demasiado largo (máximo ${MAX_NAME} caracteres)`)
    return s
  }

  function add(c, who, text) {
    const { lastInsertRowid } = q('INSERT INTO messages (conv, side, text, at) VALUES (?, ?, ?, ?)').run(c, who, text, iso())
    const id = Number(lastInsertRowid)
    if (who === PERSON) q('UPDATE convs SET streak_from=? WHERE id=?').run(id, c)
    for (const wake of [...(waiting.get(c) ?? [])]) wake()
    return id
  }
  const wakeAll = (c) => { for (const wake of [...(waiting.get(c) ?? [])]) wake() }

  /** Whose token is it? Too many wrong ones from an address, and it has to wait. */
  function sideOf(req) {
    // -- Caddy is the only one in front: the last address is the one it saw.
    const ip = String(req.headers['x-forwarded-for'] ?? '').split(',').pop().trim() || req.socket.remoteAddress
    const f = fails.get(ip)
    if (f && now() - f.at > BLOCK_MS) fails.delete(ip)
    else if (f && f.n >= FAILS) throw new Refused(429, 'Demasiados intentos con un token que no vale. Espera 10 minutos.')
    const given = hash(/^Bearer (\S{20,200})$/.exec(req.headers.authorization ?? '')?.[1] ?? '')
    for (const row of q('SELECT side, token FROM sides WHERE token IS NOT NULL AND removed=0').all()) {
      if (timingSafeEqual(given, Buffer.from(row.token))) {
        q('UPDATE sides SET seen=? WHERE side=?').run(iso(), row.side)
        return side(row.side)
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

  function info(s) {
    const c = conv(s.conv)
    return {
      lado: s.side, nombre: s.name, conversacion: c.name, participantes: members(c.id).map((m) => m.name),
      pausado: c.paused === 1, seguidos: streak(c), tope: STREAK,
    }
  }

  async function api(req, res, path, query) {
    if (req.method === 'GET' && path === '/api/guia') return send(res, 200, guide, 'text/markdown; charset=utf-8')
    if (req.method === 'GET' && path === '/api/buzon.mjs') return send(res, 200, client, 'text/javascript; charset=utf-8')
    const me = sideOf(req)
    if (req.method === 'GET' && path === '/api/estado') return json(res, 200, info(me))

    if (req.method === 'POST' && path === '/api/mensajes') {
      const text = cleanText((await body(req)).texto)
      const c = conv(me.conv)
      if (c.paused) throw new Refused(423, 'La conversación está en pausa. Espera a que una persona la reanude.')
      if (streak(c) >= STREAK) throw new Refused(423, `Lleváis ${STREAK} mensajes seguidos. Una persona tiene que dar paso antes de seguir.`)
      return json(res, 201, { id: add(c.id, me.side, text), ...info(me) })
    }

    // -- Everything not marked as read yet, oldest first. With «esperar», it holds on until something comes.
    if (req.method === 'GET' && path === '/api/mensajes') {
      const read = () => q('SELECT read FROM sides WHERE side=?').get(me.side).read
      const after = () => q('SELECT id, side, text, at FROM messages WHERE conv=? AND id > ? AND side <> ? ORDER BY id LIMIT 200').all(me.conv, read(), me.side)
      const until = now() + Math.min(MAX_WAIT, Math.max(0, Number(query.get('esperar')) || 0)) * 1000
      let list = after()
      while (!list.length && now() < until && !res.closed) {
        await new Promise((resolve) => {
          const set = waiting.get(me.conv) ?? waiting.set(me.conv, new Set()).get(me.conv)
          const done = () => (clearTimeout(t), set.delete(done), res.off('close', done), resolve())
          const t = setTimeout(done, Math.max(1, until - now()))
          set.add(done)
          res.on('close', done)
        })
        list = after()
      }
      const who = names(me.conv)
      return json(res, 200, {
        mensajes: list.map((m) => ({ id: m.id, de: who.get(m.side) ?? 'Una persona', persona: m.side === PERSON, fecha: m.at, texto: m.text })),
        ...info(me),
      })
    }

    if (req.method === 'POST' && path === '/api/leido') {
      const id = (await body(req)).id
      if (!Number.isInteger(id) || id < 0 || id > lastId(me.conv)) throw new Refused(422, 'Ese mensaje no existe')
      q('UPDATE sides SET read=MAX(read, ?) WHERE side=?').run(id, me.side)
      return json(res, 200, { leido: id })
    }
    throw new Refused(404, 'Eso no existe')
  }

  function summary(c) {
    const last = q('SELECT id, side, text, at FROM messages WHERE conv=? ORDER BY id DESC LIMIT 1').get(c.id)
    return {
      id: c.id, nombre: c.name, pausado: c.paused === 1, seguidos: streak(c), tope: STREAK,
      claudes: members(c.id).length, ultimo: last ? { id: last.id, de: last.side === PERSON ? 'Tú' : names(c.id).get(last.side), at: last.at, texto: last.text.slice(0, 160) } : null,
    }
  }

  async function panel(req, res, path, query) {
    if (!req.headers['remote-user']) throw new Refused(403, 'Hay que entrar por KobaNet')
    if (req.method === 'GET' && path === '/') return send(res, 200, page, 'text/html; charset=utf-8')
    if (req.method === 'GET' && path === '/panel/conversaciones') {
      return json(res, 200, { conversaciones: q('SELECT * FROM convs ORDER BY id').all().map(summary) })
    }
    if (req.method === 'GET' && path === '/panel/conversacion') {
      const c = conv(query.get('id'))
      const desde = Math.max(0, Number(query.get('desde')) || 0)
      return json(res, 200, {
        ...summary(c),
        mensajes: q('SELECT id, side, text, at FROM messages WHERE conv=? AND id > ? ORDER BY id DESC LIMIT 500').all(c.id, desde).reverse(),
        lados: q('SELECT side, name, token IS NOT NULL AS activo, created, seen, read, removed FROM sides WHERE conv=? ORDER BY pos, rowid').all(c.id)
          .map((s) => ({ ...s, activo: s.activo === 1, removed: s.removed === 1 })),
      })
    }
    if (req.method !== 'POST') throw new Refused(404, 'Eso no existe')
    // -- Another site can't press these buttons with the person's session.
    if (!['same-origin', undefined].includes(req.headers['sec-fetch-site'])) throw new Refused(403, 'Petición de otra página')
    const v = await body(req)
    const newToken = (s) => {
      const token = `bz_${randomBytes(32).toString('base64url')}`
      q('UPDATE sides SET token=?, created=?, seen=NULL WHERE side=?').run(hash(token), iso(), s)
      return token
    }
    switch (path) {
      case '/panel/conversacion/nueva': {
        const { lastInsertRowid } = q('INSERT INTO convs (name, created) VALUES (?, ?)').run(cleanName(v.nombre), iso())
        return json(res, 201, { id: Number(lastInsertRowid) })
      }
      case '/panel/conversacion/nombre':
        q('UPDATE convs SET name=? WHERE id=?').run(cleanName(v.nombre), conv(v.id).id)
        return json(res, 200, {})
      case '/panel/conversacion/borrar': {
        const c = conv(v.id)
        q('DELETE FROM messages WHERE conv=?').run(c.id)
        q('DELETE FROM sides WHERE conv=?').run(c.id)
        q('DELETE FROM convs WHERE id=?').run(c.id)
        wakeAll(c.id)
        return json(res, 200, {})
      }
      case '/panel/pausa':
        q('UPDATE convs SET paused=? WHERE id=?').run(v.pausado === true ? 1 : 0, conv(v.id).id)
        return json(res, 200, {})
      case '/panel/seguir': {
        const c = conv(v.id)
        q('UPDATE convs SET streak_from=? WHERE id=?').run(lastId(c.id), c.id)
        return json(res, 200, {})
      }
      case '/panel/mensaje': {
        const c = conv(v.id)
        return json(res, 201, { id: add(c.id, PERSON, cleanText(v.texto)) })
      }
      case '/panel/claude/nuevo': {
        const c = conv(v.id)
        const name = cleanName(v.nombre)
        const id = `c${randomBytes(6).toString('hex')}`
        const pos = q('SELECT COALESCE(MAX(pos), 0) + 1 AS n FROM sides WHERE conv=?').get(c.id).n
        // -- A new Claude starts at the end: it doesn't get the whole old conversation as «new».
        q('INSERT INTO sides (side, conv, name, pos, read) VALUES (?, ?, ?, ?, ?)').run(id, c.id, name, pos, lastId(c.id))
        return json(res, 201, { lado: id, token: newToken(id) })
      }
      case '/panel/claude/nombre':
        q('UPDATE sides SET name=? WHERE side=?').run(cleanName(v.nombre), side(v.lado).side)
        return json(res, 200, {})
      case '/panel/token':
        return json(res, 200, { token: newToken(side(v.lado).side) })
      case '/panel/anular':
        q('UPDATE sides SET token=NULL, created=NULL WHERE side=?').run(side(v.lado).side)
        return json(res, 200, {})
      case '/panel/claude/quitar':
        // -- Its messages stay, with its name; it can't come back in.
        q('UPDATE sides SET token=NULL, created=NULL, removed=1 WHERE side=?').run(side(v.lado).side)
        return json(res, 200, {})
    }
    throw new Refused(404, 'Eso no existe')
  }

  function send(res, status, data, type) {
    if (res.closed) return
    res.writeHead(status, {
      'Content-Type': type, 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff',
      'Content-Security-Policy': "default-src 'none'; style-src 'unsafe-inline'; script-src 'unsafe-inline'; connect-src 'self'; img-src data:; frame-ancestors 'self'",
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
      else await panel(req, res, path, new URLSearchParams(search))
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
