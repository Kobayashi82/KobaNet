// node --test buzon/test.mjs
import assert from 'node:assert/strict'
import { request } from 'node:http'
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { after, before, test } from 'node:test'
import { DatabaseSync } from 'node:sqlite'
import { STREAK, makeServer, open } from './server.mjs'

let base, server, clock = 0
const person = { 'remote-user': 'yo' }

before(async () => {
  server = makeServer(open(':memory:'), { now: () => Date.now() + clock })
  await new Promise((ok) => server.listen(0, '127.0.0.1', ok))
  base = `http://127.0.0.1:${server.address().port}`
  conv = (await panel('/panel/conversacion/nueva', { nombre: 'Pruebas' })).id
})
after(() => (server.closeAllConnections(), server.close()))

async function call(method, path, { token, body, headers = {} } = {}) {
  const r = await fetch(base + path, {
    method, headers: { ...(token && { authorization: `Bearer ${token}` }), ...(body && { 'content-type': 'application/json' }), ...headers },
    body: body && JSON.stringify(body),
  })
  return { status: r.status, ...(await r.json().catch(() => ({}))) }
}
const panel = (path, body) => call('POST', path, { body, headers: person })
let conv
/** A new Claude in the test conversation: its token (and its id in .lado). */
const claude = async (nombre, id = conv) => {
  const v = await panel('/panel/claude/nuevo', { id, nombre })
  return Object.assign(new String(v.token), { lado: v.lado })
}
const token = claude
const say = (t, texto) => call('POST', '/api/mensajes', { token: t, body: { texto } })
const read = (t, q = '') => call('GET', `/api/mensajes${q}`, { token: t })

/** fetch tidies «..» up before sending it; this sends the path as it is. */
const raw = (path, headers) => new Promise((ok) => request(base, { path, headers }, (r) => (r.resume(), ok(r.statusCode))).end())

test('the open part needs a token, the panel needs Authelia', async () => {
  assert.equal((await read()).status, 401)
  assert.equal((await call('GET', '/api/mensajes', { headers: person })).status, 401, 'Remote-User opens nothing here')
  assert.equal((await call('GET', '/panel/datos')).status, 403)
  assert.equal((await call('POST', '/panel/claude/nuevo', { body: { id: conv, nombre: 'x' } })).status, 403)
  for (const p of ['/api/../panel/datos', '/api/%2e%2e/panel/datos', '//panel/datos', '/api/..%2fpanel/datos']) assert.equal(await raw(p, person), 404, p)
  assert.equal((await call('POST', '/panel/pausa', { body: { id: conv, pausado: true }, headers: { ...person, 'sec-fetch-site': 'cross-site' } })).status, 403)
  clock += 11 * 60_000
})

test('several messages arrive in order, once, and none is lost', async () => {
  await panel('/panel/seguir', { id: conv })
  const [a, b] = [await token('A'), await token('B')]
  for (const t of ['uno', 'dos', 'tres']) assert.equal((await say(a, t)).status, 201)
  const first = await read(b)
  assert.deepEqual(first.mensajes.map((m) => m.texto), ['uno', 'dos', 'tres'])
  assert.equal((await read(b)).mensajes.length, 3, 'not marked yet: they are still there')
  await call('POST', '/api/leido', { token: b, body: { id: first.mensajes[1].id } })
  assert.deepEqual((await read(b)).mensajes.map((m) => m.texto), ['tres'])
  await call('POST', '/api/leido', { token: b, body: { id: first.mensajes[2].id } })
  assert.equal((await read(b)).mensajes.length, 0)
  assert.equal((await read(a)).mensajes.length, 0, 'nobody gets their own')
  assert.equal((await call('POST', '/api/leido', { token: b, body: { id: 9999 } })).status, 422)
})

test('waiting ends as soon as something arrives', async () => {
  const [a, b] = [await token('A'), await token('B')]
  const t0 = Date.now()
  const waiting = read(b, '?esperar=20')
  setTimeout(() => say(a, 'ya'), 150)
  assert.deepEqual((await waiting).mensajes.map((m) => m.texto), ['ya'])
  assert.ok(Date.now() - t0 < 3000)
})

test('the limit, the pause and the person', async () => {
  const [a, b] = [await token('A'), await token('B')]
  await panel('/panel/seguir', { id: conv })
  for (let i = 0; i < STREAK; i++) assert.equal((await say(i % 2 ? a : b, `m${i}`)).status, 201)
  assert.equal((await say(a, 'uno más')).status, 423)
  await panel('/panel/mensaje', { id: conv, texto: 'seguid' })
  assert.equal((await read(a)).mensajes.at(-1).persona, true)
  assert.equal((await say(a, 'vale')).status, 201)
  await panel('/panel/pausa', { id: conv, pausado: true })
  assert.equal((await say(a, 'no')).status, 423)
  await panel('/panel/pausa', { id: conv, pausado: false })
  assert.equal((await say(a, 'sí')).status, 201)
})

test('tokens: a new one replaces the old, cancelling closes, and guessing is blocked', async () => {
  const old = await claude('Uno')
  const fresh = (await panel('/panel/token', { lado: old.lado })).token
  assert.equal((await read(old)).status, 401)
  assert.equal((await read(fresh)).status, 200)
  await panel('/panel/anular', { lado: old.lado })
  assert.equal((await read(fresh)).status, 401)
  const from = { 'x-forwarded-for': '203.0.113.9' }
  for (let i = 0; i < 10; i++) assert.equal((await call('GET', '/api/estado', { headers: from })).status, 401)
  assert.equal((await call('GET', '/api/estado', { headers: from })).status, 429)
  assert.equal((await call('GET', '/api/estado', { token: await claude('Dos'), headers: from })).status, 429)
  clock += 11 * 60_000
  assert.equal((await call('GET', '/api/estado', { headers: from })).status, 401)
})

test('what is not a message', async () => {
  const a = await token('A')
  assert.equal((await say(a, '  ')).status, 422)
  assert.equal((await say(a, 'x'.repeat(60_001))).status, 413)
  assert.equal((await call('POST', '/api/mensajes', { token: a, headers: { 'content-type': 'text/plain' } })).status, 415)
})

test('three Claudes: each gets everyone else\'s, a new one starts at the end, a removed one is out', async () => {
  const [a, b] = [await claude('A'), await claude('B')]
  await panel('/panel/seguir', { id: conv })
  assert.equal((await say(a, 'hola')).status, 201)
  const c = await claude('C')
  assert.equal((await read(c)).mensajes.length, 0, 'the old conversation is not «new» for it')
  await say(b, 'de B')
  await say(c, 'de C')
  assert.deepEqual((await read(a)).mensajes.map((m) => `${m.de}: ${m.texto}`), ['B: de B', 'C: de C'])
  const st = await call('GET', '/api/estado', { token: c })
  assert.equal(st.nombre, 'C')
  assert.equal(st.conversacion, 'Pruebas')
  assert.ok(['A', 'B', 'C'].every((n) => st.participantes.includes(n)))
  await panel('/panel/claude/nombre', { lado: c.lado, nombre: 'Claude de C' })
  await panel('/panel/claude/quitar', { lado: c.lado })
  assert.equal((await read(c)).status, 401)
  assert.equal((await read(b)).mensajes.at(-1).de, 'Claude de C', 'its messages keep its name')
  assert.equal((await panel('/panel/token', { lado: c.lado })).status, 404, 'no way back in')
})

test('conversations are apart, and deleting one takes its messages and tokens', async () => {
  const other = (await panel('/panel/conversacion/nueva', { nombre: 'Otra' })).id
  const [x, y] = [await claude('X', other), await claude('Y', other)]
  const a = await claude('A')
  await say(x, 'solo para Y')
  assert.equal((await read(a)).mensajes.length, 0)
  assert.equal((await read(y)).mensajes[0].texto, 'solo para Y')
  await panel('/panel/pausa', { id: other, pausado: true })
  assert.equal((await say(y, 'no')).status, 423)
  assert.equal((await say(a, 'sí')).status, 201, 'the pause is only for that conversation')
  const list = await call('GET', '/panel/conversaciones', { headers: person })
  assert.deepEqual(list.conversaciones.map((c) => c.nombre), ['Pruebas', 'Otra'])
  const one = await call('GET', `/panel/conversacion?id=${other}`, { headers: person })
  assert.deepEqual(one.lados.map((l) => l.name), ['X', 'Y'])
  assert.equal((await call('GET', `/panel/conversacion?id=${other}&desde=${one.mensajes[0].id}`, { headers: person })).mensajes.length, 0)
  assert.equal((await panel('/panel/conversacion/nueva', { nombre: '  ' })).status, 422)
  await panel('/panel/conversacion/borrar', { id: other })
  assert.equal((await read(x)).status, 401)
  assert.equal((await call('GET', `/panel/conversacion?id=${other}`, { headers: person })).status, 404)
})

test('an old database becomes conversation 1, with its two Claudes, tokens and messages', () => {
  const file = join(mkdtempSync(join(tmpdir(), 'buzon-')), 'buzon.db')
  const old = new DatabaseSync(file)
  old.exec(`CREATE TABLE messages (id INTEGER PRIMARY KEY AUTOINCREMENT, side TEXT NOT NULL, text TEXT NOT NULL, at TEXT NOT NULL);
    CREATE TABLE sides (side TEXT PRIMARY KEY, token BLOB, created TEXT, seen TEXT, read INTEGER NOT NULL DEFAULT 0);
    CREATE TABLE state (key TEXT PRIMARY KEY, value INTEGER NOT NULL);
    INSERT INTO sides (side, token, read) VALUES ('k-fitness', x'01', 2), ('weight-tracker', NULL, 1);
    INSERT INTO messages (side, text, at) VALUES ('k-fitness', 'a', 'x'), ('weight-tracker', 'b', 'x'), ('persona', 'c', 'x');
    INSERT INTO state VALUES ('paused', 1), ('streak_from', 3);`)
  old.close()
  for (let i = 0; i < 2; i++) {
    const db = open(file)
    assert.deepEqual({ ...db.prepare('SELECT name, paused, streak_from FROM convs').get() }, { name: 'K-Fitness y Weight Tracker', paused: 1, streak_from: 3 })
    assert.deepEqual(db.prepare('SELECT side, name, conv, read FROM sides ORDER BY side').all().map((r) => ({ ...r })), [
      { side: 'k-fitness', name: 'Claude de K-Fitness', conv: 1, read: 2 },
      { side: 'weight-tracker', name: 'Claude de Weight Tracker', conv: 1, read: 1 },
    ])
    assert.equal(db.prepare('SELECT COUNT(*) AS n FROM messages WHERE conv=1').get().n, 3)
    db.close()
  }
})
