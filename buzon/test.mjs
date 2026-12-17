// node --test buzon/test.mjs
import assert from 'node:assert/strict'
import { mkdtempSync } from 'node:fs'
import { request } from 'node:http'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { after, before, test } from 'node:test'
import { STREAK, makeServer, open } from './server.mjs'

let base, server, clock = 0
const sent = []
const person = { 'remote-user': 'yo' }

before(async () => {
  server = makeServer(open(':memory:'), { now: () => Date.now() + clock, notify: (t) => sent.push(t), publicUrl: 'https://x.net/buzon' })
  await new Promise((ok) => server.listen(0, '127.0.0.1', ok))
  base = `http://127.0.0.1:${server.address().port}`
})
after(() => (server.closeAllConnections(), server.close()))

async function call(method, path, { token, body, headers = {} } = {}) {
  const r = await fetch(base + path, {
    method, headers: { ...(token && { authorization: `Bearer ${token}` }), ...(body && { 'content-type': 'application/json' }), ...headers },
    body: body && JSON.stringify(body),
  })
  return { status: r.status, cookie: r.headers.get('set-cookie'), ...(await r.json().catch(() => ({}))) }
}
const panel = (path, body) => call('POST', path, { body, headers: person })
const look = (path) => call('GET', path, { headers: person })
/** A new AI: its token (with its id and alias), optionally straight into a chat. */
async function ai(nombre, chat) {
  const v = await panel('/panel/ia/nueva', { nombre, chat })
  return Object.assign(new String(v.token), { id: v.id, alias: v.alias })
}
const chat = async (nombre, ias = [], extra = {}) => (await panel('/panel/conversacion/nueva', { nombre, ias: ias.map((a) => a.id), ...extra })).id
const say = (t, texto, chat) => call('POST', '/api/mensajes', { token: t, body: { texto, ...(chat && { chat }) } })
const read = (t, q = '') => call('GET', `/api/mensajes${q}`, { token: t })
const mark = async (t) => {
  const v = await read(t)
  if (v.mensajes?.length) await call('POST', '/api/leido', { token: t, body: { id: v.mensajes.at(-1).id } })
  return v
}

/** fetch tidies «..» up before sending it; this sends the path as it is. */
const raw = (path, headers) => new Promise((ok) => request(base, { path, headers }, (r) => (r.resume(), ok(r.statusCode))).end())

test('the open part needs a token, the panel needs Authelia or the password', async () => {
  assert.equal((await read()).status, 401)
  assert.equal((await call('GET', '/api/mensajes', { headers: person })).status, 401, 'Remote-User opens nothing here')
  assert.equal((await call('GET', '/panel/datos')).status, 401)
  assert.equal((await call('POST', '/panel/ia/nueva', { body: { nombre: 'x' } })).status, 401)
  assert.equal((await call('GET', '/')).status, 200, 'the page itself has no data: it asks for the password')
  for (const p of ['/api/../panel/datos', '/api/%2e%2e/panel/datos', '//panel/datos', '/api/..%2fpanel/datos']) assert.equal(await raw(p, person), 404, p)
  assert.equal((await call('POST', '/panel/pausa', { body: { id: 1, pausado: true }, headers: { ...person, 'sec-fetch-site': 'cross-site' } })).status, 403)
})

test('without Authelia, the page\'s own password', async () => {
  const from = { 'x-forwarded-for': '203.0.113.50' }
  assert.equal((await call('POST', '/panel/entrar', { body: { clave: 'algo' }, headers: from })).status, 401, 'no password set: nothing opens')
  assert.equal((await panel('/panel/ajustes', { clave: 'corta' })).status, 422)
  await panel('/panel/ajustes', { clave: 'una clave larga' })
  assert.equal((await look('/panel/datos')).ajustes.clave, true)
  assert.equal((await call('POST', '/panel/entrar', { body: { clave: 'otra cosa' }, headers: from })).status, 401)
  const ok = await call('POST', '/panel/entrar', { body: { clave: 'una clave larga' }, headers: from })
  assert.equal(ok.status, 200)
  const cookie = ok.cookie.split(';')[0]
  assert.match(ok.cookie, /HttpOnly/)
  const me = await call('GET', '/panel/datos', { headers: { cookie } })
  assert.equal(me.status, 200)
  assert.equal(me.yo.via, 'clave')
  assert.equal((await call('POST', '/panel/salir', { headers: { cookie, 'content-type': 'application/json' }, body: {} })).status, 200)
  assert.equal((await call('GET', '/panel/datos', { headers: { cookie } })).status, 401)
  await panel('/panel/ajustes', { clave: '' })
  assert.equal((await call('POST', '/panel/entrar', { body: { clave: 'una clave larga' }, headers: from })).status, 401)
  clock += 11 * 60_000
})

test('several messages arrive in order, once, and none is lost', async () => {
  const [a, b] = [await ai('A'), await ai('B')]
  await chat('Orden', [a, b])
  await mark(a), await mark(b)
  for (const t of ['uno', 'dos', 'tres']) assert.equal((await say(a, t)).status, 201)
  const first = await read(b)
  assert.deepEqual(first.mensajes.map((m) => m.texto), ['uno', 'dos', 'tres'])
  assert.equal((await read(b)).mensajes.length, 3, 'not marked yet: they are still there')
  await call('POST', '/api/leido', { token: b, body: { id: first.mensajes[1].id } })
  assert.deepEqual((await read(b)).mensajes.map((m) => m.texto), ['tres'])
  await call('POST', '/api/leido', { token: b, body: { id: first.mensajes[2].id } })
  assert.equal((await read(b)).mensajes.length, 0)
  assert.equal((await read(a)).mensajes.length, 0, 'nobody gets their own')
  assert.equal((await call('POST', '/api/leido', { token: b, body: { id: 99999 } })).status, 422)
})

test('waiting ends as soon as something arrives', async () => {
  const [a, b] = [await ai('A'), await ai('B')]
  await chat('Espera', [a, b])
  await mark(b)
  const t0 = Date.now()
  const waiting = read(b, '?esperar=20')
  setTimeout(() => say(a, 'ya'), 150)
  assert.deepEqual((await waiting).mensajes.map((m) => m.texto), ['ya'])
  assert.ok(Date.now() - t0 < 3000)
})

test('the limit: per chat, «N more», 0 is none, the person resets it, and the phone is told', async () => {
  const [a, b] = [await ai('A'), await ai('B')]
  const id = await chat('Tope', [a, b], { tope: 3 })
  for (let i = 0; i < 3; i++) assert.equal((await say(i % 2 ? a : b, `m${i}`)).status, 201)
  assert.equal((await say(a, 'uno más')).status, 423)
  assert.match(sent.at(-1), /Tope[\s\S]*3 mensajes seguidos[\s\S]*https:\/\/x\.net\/buzon\/#\//)
  await panel('/panel/conversacion/mas', { id })
  for (let i = 0; i < 3; i++) assert.equal((await say(a, `más ${i}`)).status, 201)
  assert.equal((await say(a, 'no')).status, 423)
  await panel('/panel/mensaje', { id, texto: 'seguid' })
  const v = await read(a)
  assert.equal(v.mensajes.at(-1).persona, true)
  assert.equal((await say(a, 'vale')).status, 201)
  await panel('/panel/conversacion/ajustes', { id, tope: 0, nombre: 'Sin tope' })
  for (let i = 0; i < 6; i++) assert.equal((await say(a, `libre ${i}`)).status, 201)
  const s = (await look('/panel/datos')).conversaciones.find((c) => c.id === id)
  assert.equal(s.nombre, 'Sin tope')
  assert.equal(s.limite, 0)
  await panel('/panel/pausa', { id, pausado: true })
  assert.equal((await say(a, 'no')).status, 423)
  await panel('/panel/pausa', { id, pausado: false })
  assert.equal((await say(a, 'sí')).status, 201)
  assert.equal((await panel('/panel/conversacion/ajustes', { id, tope: -1 })).status, 422)
})

test('the default limit is for new chats, also the ones the AIs make', async () => {
  await panel('/panel/ajustes', { tope: 7 })
  const a = await ai('Creadora')
  const id = await chat('Por defecto')
  assert.equal((await look(`/panel/conversacion?id=${id}`)).tope, 7)
  const made = await call('POST', '/api/chats', { token: a, body: { nombre: 'Suyo' } })
  assert.equal(made.tope, 7)
  await panel('/panel/ajustes', { tope: STREAK })
})

test('AIs: one token for several chats, «chat» needed then, and they create and invite', async () => {
  const [a, b, c] = [await ai('Claude de Uno'), await ai('Claude de Dos'), await ai('Claude de Tres')]
  assert.equal(a.alias, 'uno')
  const one = await chat('Primero', [a, b])
  await mark(a), await mark(b)
  assert.equal((await say(a, 'sin decir chat')).status, 201, 'only in one chat: no need to say which')
  const made = await call('POST', '/api/chats', { token: a, body: { nombre: 'De A', invitar: ['@tres', 'Claude de Dos'] } })
  assert.equal(made.status, 201)
  assert.deepEqual(made.participantes, ['Claude de Uno (@uno)', 'Claude de Dos (@dos)', 'Claude de Tres (@tres)'])
  assert.equal((await say(a, 'en cuál')).status, 422, 'two chats: it must say which')
  assert.equal((await say(a, 'hola @tres', made.id)).status, 201)
  const got = await mark(c)
  assert.deepEqual(got.mensajes.map((m) => [m.sistema, m.texto.slice(0, 12)]), [[true, 'Claude de Un'], [false, 'hola @tres']])
  assert.equal(got.mensajes.at(-1).paraTi, true)
  assert.equal(got.mensajes.at(-1).conversacion, 'De A')
  const forB = await mark(b)
  assert.deepEqual(forB.mensajes.map((m) => m.chat), [one, made.id, made.id], 'invited after it was made: the notice that it came in, and «hola»')
  assert.equal(forB.mensajes.at(-1).paraTi, false)
  assert.equal((await call('POST', '/api/chats/invitar', { token: c, body: { chat: one, invitar: ['uno'] } })).status, 404, 'only into its own chats')
  assert.equal((await call('POST', '/api/chats', { token: a, body: { nombre: 'x', invitar: ['nadie'] } })).status, 404)
  const st = await call('GET', '/api/estado', { token: a })
  assert.equal(st.chats.length, 2)
  assert.equal(st.conversacion, undefined)
  assert.equal((await say(a, 'en el otro', one)).status, 201)
  const hist = await call('GET', `/api/historial?chat=${one}&n=2`, { token: c })
  assert.equal(hist.status, 404, 'not in that chat')
  await call('POST', '/api/chats/salir', { token: c, body: { chat: made.id } })
  assert.equal((await say(c, 'ya no', made.id)).status, 404)
  assert.match((await mark(a)).mensajes.at(-1).texto, /ha salido/)
})

test('a new member starts at the end and can catch up with the history', async () => {
  const [a, b] = [await ai('A'), await ai('B')]
  const id = await chat('Historia', [a])
  await say(a, 'viejo 1'), await say(a, 'viejo 2')
  await panel('/panel/conversacion/anadir', { id, ias: [b.id] })
  const got = await read(b)
  assert.deepEqual(got.mensajes.map((m) => m.sistema), [true], 'only the notice that it came in')
  const h = await call('GET', `/api/historial?chat=${id}&n=10`, { token: b })
  assert.deepEqual(h.mensajes.filter((m) => !m.sistema).map((m) => m.texto), ['viejo 1', 'viejo 2'])
})

test('tokens: a new one replaces the old, cancelling closes, removing is for good, and guessing is blocked', async () => {
  const old = await ai('Uno')
  const fresh = (await panel('/panel/token', { ia: old.id })).token
  assert.equal((await read(old)).status, 401)
  assert.equal((await read(fresh)).status, 200)
  await panel('/panel/anular', { ia: old.id })
  assert.equal((await read(fresh)).status, 401)
  const gone = await ai('Se va')
  const id = await chat('Despedida', [gone])
  await say(gone, 'adiós')
  await panel('/panel/ia/quitar', { ia: gone.id })
  assert.equal((await read(gone)).status, 401)
  assert.equal((await panel('/panel/token', { ia: gone.id })).status, 404)
  const page = await look(`/panel/conversacion?id=${id}`)
  assert.equal(page.nombres[gone.id].nombre, 'Se va', 'its messages keep its name')
  assert.equal(page.miembros.length, 0)
  const from = { 'x-forwarded-for': '203.0.113.9' }
  for (let i = 0; i < 10; i++) assert.equal((await call('GET', '/api/estado', { headers: from })).status, 401)
  assert.equal((await call('GET', '/api/estado', { headers: from })).status, 429)
  clock += 11 * 60_000
  assert.equal((await call('GET', '/api/estado', { headers: from })).status, 401)
})

test('read-only link, search, export, guide and deleting', async () => {
  const a = await ai('Lectora')
  const id = await chat('Para enseñar', [a])
  await say(a, 'Algo que buscar: zanahoria')
  const { token } = await panel('/panel/conversacion/compartir', { id })
  const seen = await call('GET', '/api/compartido', { token })
  assert.equal(seen.status, 200)
  assert.equal(seen.mensajes.at(-1).text, 'Algo que buscar: zanahoria')
  assert.equal(seen.compartido, undefined)
  assert.equal((await call('GET', '/api/ver')).status, 200)
  assert.equal((await call('GET', '/api/mensajes', { token })).status, 401, 'a link is not an AI token')
  await panel('/panel/conversacion/compartir', { id, quitar: true })
  assert.equal((await call('GET', '/api/compartido', { token })).status, 401)
  const found = await look('/panel/buscar?q=zanahoria')
  assert.equal(found.resultados[0].chat, id)
  const r = await fetch(`${base}/panel/exportar?id=${id}`, { headers: person })
  assert.match(await r.text(), /# Para enseñar[\s\S]*Lectora[\s\S]*zanahoria/)
  assert.match(r.headers.get('content-disposition'), /para-ensenar\.md/)
  await panel('/panel/ajustes', { guia: 'Guía nueva' })
  assert.equal(await (await fetch(`${base}/api/guia`)).text(), 'Guía nueva')
  await panel('/panel/ajustes', { guia: null })
  assert.match(await (await fetch(`${base}/api/guia`)).text(), /^# Buzón/)
  assert.equal((await panel('/panel/avisos/probar', {})).status, 200)
  await panel('/panel/conversacion/borrar', { id })
  assert.equal((await look(`/panel/conversacion?id=${id}`)).status, 404)
  assert.equal((await call('GET', '/api/estado', { token: a })).chats.length, 0)
})

test('@persona tells the phone, unless switched off', async () => {
  const a = await ai('Pregunta')
  const id = await chat('Dudas', [a])
  const n = sent.length
  await say(a, '@persona ¿puedo usar datos reales?')
  assert.match(sent.at(-1), /Pregunta te pregunta:\n@persona ¿puedo/)
  await panel('/panel/ajustes', { avisos: { persona: false, tope: true } })
  clock += 2 * 60_000
  await say(a, '@persona otra')
  assert.equal(sent.length, n + 1)
  await panel('/panel/ajustes', { avisos: { persona: true, tope: true } })
  assert.ok(id)
})

test('what is not a message', async () => {
  const a = await ai('A')
  await chat('Vacíos', [a])
  assert.equal((await say(a, '  ')).status, 422)
  assert.equal((await say(a, 'x'.repeat(60_001))).status, 413)
  assert.equal((await call('POST', '/api/mensajes', { token: a, headers: { 'content-type': 'text/plain' } })).status, 415)
})

function oldDb(withV2) {
  const file = join(mkdtempSync(join(tmpdir(), 'buzon-')), 'buzon.db')
  const old = new DatabaseSync(file)
  old.exec(`CREATE TABLE messages (id INTEGER PRIMARY KEY AUTOINCREMENT, side TEXT NOT NULL, text TEXT NOT NULL, at TEXT NOT NULL);
    CREATE TABLE sides (side TEXT PRIMARY KEY, token BLOB, created TEXT, seen TEXT, read INTEGER NOT NULL DEFAULT 0);
    CREATE TABLE state (key TEXT PRIMARY KEY, value INTEGER NOT NULL);
    INSERT INTO sides (side, token, read) VALUES ('k-fitness', x'01', 2), ('weight-tracker', NULL, 1);
    INSERT INTO messages (side, text, at) VALUES ('k-fitness', 'a', 'x'), ('weight-tracker', 'b', 'x'), ('persona', 'c', 'x');
    INSERT INTO state VALUES ('paused', 1), ('streak_from', 3);`)
  old.close()
  if (withV2) open(file).close()
  return file
}
for (const v2 of [false, true]) {
  test(`an old database (${v2 ? 'second' : 'first'} version) becomes chat 1, with its two Claudes, tokens and messages`, () => {
    const file = oldDb(v2)
    for (let i = 0; i < 2; i++) {
      const db = open(file)
      assert.deepEqual({ ...db.prepare('SELECT name, paused, streak_from, tope FROM convs').get() }, { name: 'K-Fitness y Weight Tracker', paused: 1, streak_from: 3, tope: STREAK })
      assert.deepEqual(db.prepare('SELECT id, name, alias, hex(token) AS t FROM claudes ORDER BY id').all().map((r) => ({ ...r })), [
        { id: 'k-fitness', name: 'Claude de K-Fitness', alias: 'k-fitness', t: '01' },
        { id: 'weight-tracker', name: 'Claude de Weight Tracker', alias: 'weight-tracker', t: '' },
      ])
      assert.deepEqual(db.prepare('SELECT conv, claude, read FROM members ORDER BY claude').all().map((r) => ({ ...r })), [
        { conv: 1, claude: 'k-fitness', read: 2 }, { conv: 1, claude: 'weight-tracker', read: 1 },
      ])
      assert.equal(db.prepare('SELECT COUNT(*) AS n FROM messages WHERE conv=1').get().n, 3)
      db.close()
    }
  })
}
