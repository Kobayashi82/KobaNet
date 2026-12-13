// Fitness share: the meeting point of K-Fitness and Weight Tracker (docs/SHARE.md). Each person's program leaves its
// card here and picks up the others' of the same family. It speaks Weight Tracker's co-op API, so that program can use
// it as it is, with «<code>@fitness.share.<domain>» as its family code:
//
//   GET    /v1/<code>                    everyone's cards -> { members, rev }
//   GET    /v1/<code>?since=<rev>&wait=50   the same, but it waits until something is newer than <rev>
//   PUT    /v1/<code>/<member>           leaves this person's card -> { members, rev }
//   DELETE /v1/<code>/<member>           leaves the family -> { members, rev }
//
// Unlike the original, families have to be made here first:   node server.mjs family "<name>"
// Only a code's SHA-256 is kept. A card is stored whole and never looked into; health data comes already encrypted.
// Listens only on loopback, behind Caddy. Only Node's standard library.

import { createHash, randomBytes } from 'node:crypto'
import { createServer } from 'node:http'
import { dirname, join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { fileURLToPath } from 'node:url'

const here = dirname(fileURLToPath(import.meta.url))
const APP = 'weight-tracker-coop'
const MAX_BODY = 300_000
const MAX_MEMBERS = 12
const MAX_WAIT = 50
const CARD_DAYS = 180
const FAILS = 10
const BLOCK_MS = 10 * 60_000
/** Cards a family can leave per minute: enough for twelve people walking at once. */
const PUTS = 240

class Refused extends Error {
  constructor(status, message) {
    super(message)
    this.status = status
  }
}

const hash = (code) => createHash('sha256').update(code).digest('hex')

export function open(file) {
  const db = new DatabaseSync(file)
  db.exec(`
    PRAGMA journal_mode = WAL;
    PRAGMA foreign_keys = ON;
    PRAGMA busy_timeout = 3000;
    PRAGMA secure_delete = ON;
    CREATE TABLE IF NOT EXISTS families (id TEXT PRIMARY KEY, name TEXT NOT NULL, created TEXT NOT NULL, rev INTEGER NOT NULL DEFAULT 0);
    CREATE TABLE IF NOT EXISTS cards (
      family TEXT NOT NULL REFERENCES families(id) ON DELETE CASCADE, member TEXT NOT NULL, card TEXT NOT NULL, at INTEGER NOT NULL,
      PRIMARY KEY (family, member));`)
  return db
}

/** A new family: its code is shown once. Same shape as the ones Weight Tracker makes. */
export function newFamily(db, name) {
  const letters = 'abcdefghjkmnpqrstuvwxyz23456789'
  let code = ''
  while (code.length < 20) for (const b of randomBytes(32)) if (b < 248 && code.length < 20) code += letters[b % letters.length]
  code = code.match(/.{4}/g).join('-')
  db.prepare('INSERT INTO families (id, name, created) VALUES (?, ?, ?)').run(hash(code), name, new Date().toISOString())
  return code
}

export function makeServer(db, { now = Date.now } = {}) {
  const waiting = new Map()
  const fails = new Map()
  const puts = new Map()

  function familyOf(req, code) {
    // -- Caddy is the only one in front: the last address is the one it saw.
    const ip = String(req.headers['x-forwarded-for'] ?? '').split(',').pop().trim() || req.socket.remoteAddress
    const f = fails.get(ip)
    if (f && now() - f.at > BLOCK_MS) fails.delete(ip)
    else if (f && f.n >= FAILS) throw new Refused(429, 'too many wrong family codes: wait 10 minutes')
    const id = hash(code)
    if (db.prepare('SELECT 1 FROM families WHERE id=?').get(id)) return id
    if (fails.size > 5000) fails.clear()
    fails.set(ip, { n: (fails.get(ip)?.n ?? 0) + 1, at: now() })
    throw new Refused(404, 'that family does not exist on this server')
  }

  const rev = (family) => db.prepare('SELECT rev FROM families WHERE id=?').get(family)?.rev ?? 0
  function view(family) {
    const members = {}
    for (const r of db.prepare('SELECT member, card FROM cards WHERE family=? AND at>?').all(family, now() - CARD_DAYS * 86_400_000)) members[r.member] = JSON.parse(r.card)
    return { members, rev: rev(family) }
  }
  function changed(family) {
    db.prepare('UPDATE families SET rev=rev+1 WHERE id=?').run(family)
    for (const wake of [...(waiting.get(family) ?? [])]) wake()
  }

  async function body(req) {
    let size = 0
    const parts = []
    for await (const c of req) {
      size += c.length
      if (size > MAX_BODY) throw new Refused(413, 'card too big')
      parts.push(c)
    }
    try {
      return JSON.parse(Buffer.concat(parts).toString('utf8'))
    } catch {
      throw new Refused(400, 'not JSON')
    }
  }

  function limit(family) {
    const p = puts.get(family)
    if (!p || now() - p.at > 60_000) puts.set(family, { n: 1, at: now() })
    else if (++p.n > PUTS) throw new Refused(429, 'too many updates: wait a minute')
  }

  async function handle(req, res) {
    const [path, search = ''] = req.url.split('?')
    if (path === '/' && req.method === 'GET') return json(res, 200, { ok: true, app: APP })
    const m = path.match(/^\/v1\/([A-Za-z0-9-]{12,64})(?:\/([a-f0-9]{8,32}))?$/)
    if (!m) throw new Refused(404, 'not found')
    const [, code, member] = m
    const family = familyOf(req, code)

    if (req.method === 'GET' && !member) {
      const q = new URLSearchParams(search)
      if (q.has('since')) {
        const until = now() + Math.min(MAX_WAIT, Math.max(0, Number(q.get('wait')) || 0)) * 1000
        while (rev(family) === Number(q.get('since')) && now() < until && !res.closed) {
          await new Promise((resolve) => {
            const set = waiting.get(family) ?? waiting.set(family, new Set()).get(family)
            const done = () => (clearTimeout(t), set.delete(done), set.size || waiting.delete(family), res.off('close', done), resolve())
            const t = setTimeout(done, Math.max(1, until - now()))
            set.add(done)
            res.on('close', done)
          })
        }
      }
      return json(res, 200, view(family))
    }

    if (req.method === 'PUT' && member) {
      limit(family)
      const card = await body(req)
      if (!card || card.app !== APP || card.id !== member) throw new Refused(400, 'not a progress card')
      db.prepare('INSERT OR REPLACE INTO cards (family, member, card, at) VALUES (?, ?, ?, ?)').run(family, member, JSON.stringify(card), now())
      // -- A full family: the one not seen for longest makes room.
      db.prepare('DELETE FROM cards WHERE family=?1 AND member NOT IN (SELECT member FROM cards WHERE family=?1 ORDER BY at DESC LIMIT ?2)').run(family, MAX_MEMBERS)
      changed(family)
      return json(res, 200, view(family))
    }

    if (req.method === 'DELETE' && member) {
      if (db.prepare('DELETE FROM cards WHERE family=? AND member=?').run(family, member).changes) changed(family)
      return json(res, 200, view(family))
    }
    throw new Refused(405, 'method not allowed')
  }

  function json(res, status, v) {
    if (res.closed) return
    res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' })
    res.end(JSON.stringify(v))
  }

  return createServer(async (req, res) => {
    try {
      await handle(req, res)
    } catch (err) {
      // -- The path carries the family code: it never goes to the log.
      if (!(err instanceof Refused)) console.error(err.stack)
      json(res, err instanceof Refused ? err.status : 500, { error: err instanceof Refused ? err.message : 'server error' })
    }
  })
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const db = open(join(process.env.SHARE_DATA ?? here, 'share.db'))
  const [cmd, name] = process.argv.slice(2)
  if (cmd === 'family' && name) {
    console.log(newFamily(db, name))
  } else if (cmd === 'families') {
    for (const f of db.prepare('SELECT f.id, f.name, f.created, COUNT(c.member) AS n FROM families f LEFT JOIN cards c ON c.family=f.id GROUP BY f.id ORDER BY f.created').all()) {
      console.log(`${f.id.slice(0, 8)}  ${f.created.slice(0, 10)}  ${f.n} personas  ${f.name}`)
    }
  } else if (cmd === 'delete' && /^[a-f0-9]{8,64}$/.test(name ?? '')) {
    console.log(`borradas: ${db.prepare("DELETE FROM families WHERE id LIKE ? || '%'").run(name).changes}`)
  } else if (cmd) {
    console.log('Uso: node server.mjs [family "<nombre>" | families | delete <id>]')
    process.exitCode = 2
  } else {
    const port = Number(process.env.PORT ?? 4060)
    makeServer(db).listen(port, '127.0.0.1', () => console.log(`share: 127.0.0.1:${port}`))
  }
}
