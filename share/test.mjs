// node --test share/test.mjs
import assert from 'node:assert/strict'
import { after, before, test } from 'node:test'
import { makeServer, newFamily, open } from './server.mjs'

let base, server, db, clock = 0
before(async () => {
  db = open(':memory:')
  server = makeServer(db, { now: () => Date.now() + clock })
  await new Promise((ok) => server.listen(0, '127.0.0.1', ok))
  base = `http://127.0.0.1:${server.address().port}`
})
after(() => (server.closeAllConnections(), server.close()))

const A = 'aaaaaaaaaaaa'
const B = 'bbbbbbbbbbbb'
const card = (id, km = 1, more = {}) => ({ app: 'weight-tracker-coop', v: 1, id, name: 'Prueba', totalKm: km, ...more })
async function call(method, path, body, headers = {}) {
  const r = await fetch(base + path, { method, headers: { 'content-type': 'application/json', ...headers }, body: body && JSON.stringify(body) })
  return { status: r.status, ...(await r.json()) }
}

test('cards come and go, and unknown fields travel whole', async () => {
  const f = newFamily(db, 'prueba')
  assert.match(f, /^([a-z2-9]{4}-){4}[a-z2-9]{4}$/)
  assert.deepEqual((await call('GET', `/v1/${f}`)).members, {})
  const mine = card(A, 2.5, { share: { v: 1, exercise: [{ kind: 'walk', km: 2.5 }] } })
  assert.equal((await call('PUT', `/v1/${f}/${A}`, mine)).status, 200)
  const { members } = await call('PUT', `/v1/${f}/${B}`, card(B))
  assert.deepEqual(members[A], mine)
  assert.deepEqual(Object.keys(members).sort(), [A, B])
  assert.deepEqual(Object.keys((await call('DELETE', `/v1/${f}/${A}`)).members), [B])
})

test('two at the same time: neither is lost', async () => {
  const f = newFamily(db, 'a la vez')
  const ids = Array.from({ length: 12 }, (_, i) => i.toString(16).repeat(12))
  await Promise.all(ids.map((id) => call('PUT', `/v1/${f}/${id}`, card(id))))
  assert.equal(Object.keys((await call('GET', `/v1/${f}`)).members).length, 12)
  clock += 1000
  await call('PUT', `/v1/${f}/${'c'.repeat(16)}`, card('c'.repeat(16)))
  assert.equal(Object.keys((await call('GET', `/v1/${f}`)).members).length, 12, 'the thirteenth takes the place of the oldest')
})

test('families are apart and have to exist', async () => {
  const [f, g] = [newFamily(db, 'una'), newFamily(db, 'otra')]
  await call('PUT', `/v1/${f}/${A}`, card(A))
  assert.deepEqual((await call('GET', `/v1/${g}`)).members, {})
  const from = { 'x-forwarded-for': '203.0.113.7' }
  for (let i = 0; i < 10; i++) assert.equal((await call('GET', `/v1/no-existe-esta-${i}`, undefined, from)).status, 404)
  assert.equal((await call('GET', `/v1/${f}`, undefined, from)).status, 429)
  clock += 11 * 60_000
  assert.equal((await call('GET', `/v1/${f}`, undefined, from)).status, 200)
})

test('waiting ends when someone moves', async () => {
  const f = newFamily(db, 'en directo')
  const { rev } = await call('PUT', `/v1/${f}/${A}`, card(A, 1))
  const t0 = Date.now()
  const waiting = call('GET', `/v1/${f}?since=${rev}&wait=20`)
  setTimeout(() => call('PUT', `/v1/${f}/${B}`, card(B, 3)), 150)
  const got = await waiting
  assert.equal(got.members[B].totalKm, 3)
  assert.ok(got.rev > rev && Date.now() - t0 < 3000)
})

test('what is not a card', async () => {
  const f = newFamily(db, 'mal')
  assert.equal((await call('PUT', `/v1/${f}/${A}`, card(B))).status, 400, 'someone else’s id')
  assert.equal((await call('PUT', `/v1/${f}/${A}`, { app: 'otra', id: A })).status, 400)
  assert.equal((await call('PUT', `/v1/${f}/${A}`, card(A, 1, { x: 'x'.repeat(300_000) }))).status, 413)
  assert.equal((await call('POST', `/v1/${f}/${A}`, card(A))).status, 405)
  assert.equal((await call('GET', '/v1/corto')).status, 404)
})
