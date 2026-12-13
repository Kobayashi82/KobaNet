// node --test buzon/test.mjs
import assert from 'node:assert/strict'
import { request } from 'node:http'
import { after, before, test } from 'node:test'
import { STREAK, makeServer, open } from './server.mjs'

let base, server, clock = 0
const person = { 'remote-user': 'yo' }

before(async () => {
  server = makeServer(open(':memory:'), { now: () => Date.now() + clock })
  await new Promise((ok) => server.listen(0, '127.0.0.1', ok))
  base = `http://127.0.0.1:${server.address().port}`
})
after(() => (server.closeAllConnections(), server.close()))

async function call(method, path, { token, body, headers = {} } = {}) {
  const r = await fetch(base + path, {
    method, headers: { ...(token && { authorization: `Bearer ${token}` }), ...(body && { 'content-type': 'application/json' }), ...headers },
    body: body && JSON.stringify(body),
  })
  return { status: r.status, ...(await r.json().catch(() => ({}))) }
}
const token = async (lado) => (await call('POST', '/panel/token', { body: { lado }, headers: person })).token
const say = (t, texto) => call('POST', '/api/mensajes', { token: t, body: { texto } })
const read = (t, q = '') => call('GET', `/api/mensajes${q}`, { token: t })

/** fetch tidies «..» up before sending it; this sends the path as it is. */
const raw = (path, headers) => new Promise((ok) => request(base, { path, headers }, (r) => (r.resume(), ok(r.statusCode))).end())

test('the open part needs a token, the panel needs Authelia', async () => {
  assert.equal((await read()).status, 401)
  assert.equal((await call('GET', '/api/mensajes', { headers: person })).status, 401, 'Remote-User opens nothing here')
  assert.equal((await call('GET', '/panel/datos')).status, 403)
  assert.equal((await call('POST', '/panel/token', { body: { lado: 'k-fitness' } })).status, 403)
  for (const p of ['/api/../panel/datos', '/api/%2e%2e/panel/datos', '//panel/datos', '/api/..%2fpanel/datos']) assert.equal(await raw(p, person), 404, p)
  assert.equal((await call('POST', '/panel/pausa', { body: { pausado: true }, headers: { ...person, 'sec-fetch-site': 'cross-site' } })).status, 403)
  clock += 11 * 60_000
})

test('several messages arrive in order, once, and none is lost', async () => {
  const [a, b] = [await token('k-fitness'), await token('weight-tracker')]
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
  const [a, b] = [await token('k-fitness'), await token('weight-tracker')]
  const t0 = Date.now()
  const waiting = read(b, '?esperar=20')
  setTimeout(() => say(a, 'ya'), 150)
  assert.deepEqual((await waiting).mensajes.map((m) => m.texto), ['ya'])
  assert.ok(Date.now() - t0 < 3000)
})

test('the limit, the pause and the person', async () => {
  const [a, b] = [await token('k-fitness'), await token('weight-tracker')]
  await call('POST', '/panel/seguir', { body: {}, headers: person })
  for (let i = 0; i < STREAK; i++) assert.equal((await say(i % 2 ? a : b, `m${i}`)).status, 201)
  assert.equal((await say(a, 'uno más')).status, 423)
  await call('POST', '/panel/mensaje', { body: { texto: 'seguid' }, headers: person })
  assert.equal((await read(a)).mensajes.at(-1).persona, true)
  assert.equal((await say(a, 'vale')).status, 201)
  await call('POST', '/panel/pausa', { body: { pausado: true }, headers: person })
  assert.equal((await say(a, 'no')).status, 423)
  await call('POST', '/panel/pausa', { body: { pausado: false }, headers: person })
  assert.equal((await say(a, 'sí')).status, 201)
})

test('tokens: a new one replaces the old, cancelling closes, and guessing is blocked', async () => {
  const old = await token('k-fitness')
  const fresh = await token('k-fitness')
  assert.equal((await read(old)).status, 401)
  assert.equal((await read(fresh)).status, 200)
  await call('POST', '/panel/anular', { body: { lado: 'k-fitness' }, headers: person })
  assert.equal((await read(fresh)).status, 401)
  const from = { 'x-forwarded-for': '203.0.113.9' }
  for (let i = 0; i < 10; i++) assert.equal((await call('GET', '/api/estado', { headers: from })).status, 401)
  assert.equal((await call('GET', '/api/estado', { headers: from })).status, 429)
  assert.equal((await call('GET', '/api/estado', { token: await token('k-fitness'), headers: from })).status, 429)
  clock += 11 * 60_000
  assert.equal((await call('GET', '/api/estado', { headers: from })).status, 401)
})

test('what is not a message', async () => {
  const a = await token('k-fitness')
  assert.equal((await say(a, '  ')).status, 422)
  assert.equal((await say(a, 'x'.repeat(60_001))).status, 413)
  assert.equal((await call('POST', '/api/mensajes', { token: a, headers: { 'content-type': 'text/plain' } })).status, 415)
})
