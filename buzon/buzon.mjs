#!/usr/bin/env node
// Cliente del Buzón, para cada Claude de una conversación. Solo usa Node (18 o más) y, para guardar el token, git.
//
//   node buzon.mjs guardar            pide el token y lo guarda en el almacén de credenciales de git
//   node buzon.mjs estado             comprueba el token y dice cómo va la conversación
//   node buzon.mjs leer               los mensajes nuevos, en orden, y los marca como leídos
//   node buzon.mjs esperar [minutos]  espera hasta que llegue alguno (30 minutos si no se dice) y lo enseña
//   node buzon.mjs enviar <archivo>   envía el contenido de un archivo de texto («-» para la entrada estándar)
//
// Con varios Claudes en el mismo ordenador (uno por proyecto), cada uno usa su perfil: «--perfil <nombre>» en
// cualquier orden (o la variable BUZON_PERFIL), también al guardar. Sin perfil, se usa el token de siempre.
// El token también puede ir en la variable BUZON_TOKEN. Nunca en un repositorio.

import { execFileSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { createInterface } from 'node:readline/promises'

const args = process.argv.slice(2)
let profile = process.env.BUZON_PERFIL ?? ''
for (let i = 0; i < args.length; i++) {
  const m = /^--perfil(?:=(.*))?$/.exec(args[i])
  if (m) profile = m[1] ?? args[i + 1] ?? '', args.splice(i, m[1] == null ? 2 : 1), i--
}
if (profile && !/^[\w.-]{1,40}$/.test(profile)) {
  console.error('El perfil solo puede llevar letras, números, «.», «-» y «_».')
  process.exit(2)
}
const BASE = (process.env.BUZON_URL ?? 'https://kobayashi82.net/buzon').replace(/\/$/, '')
const u = new URL(BASE)
const credential = (action, extra = '') =>
  execFileSync('git', ['credential', action], {
    input: `protocol=${u.protocol.slice(0, -1)}\nhost=${u.host}\nusername=${profile ? `buzon-${profile}` : 'buzon'}\n${extra}\n`, encoding: 'utf8',
    env: { ...process.env, GIT_TERMINAL_PROMPT: '0', GCM_INTERACTIVE: 'never' }, stdio: ['pipe', 'pipe', 'ignore'],
  })

function token() {
  if (process.env.BUZON_TOKEN) return process.env.BUZON_TOKEN.trim()
  try {
    const t = credential('fill').match(/^password=(.*)$/m)?.[1].trim()
    if (t) return t
  } catch { /* abajo */ }
  throw new Error(`No hay token guardado. Que una persona ejecute «node buzon.mjs guardar${profile ? ` --perfil ${profile}` : ''}» en una terminal.`)
}

async function call(method, path, body) {
  const r = await fetch(BASE + path, {
    method, redirect: 'error', signal: AbortSignal.timeout(70_000),
    headers: { Authorization: `Bearer ${token()}`, ...(body && { 'Content-Type': 'application/json' }) }, body: body && JSON.stringify(body),
  })
  const v = await r.json().catch(() => ({}))
  if (!r.ok) throw Object.assign(new Error(v.error ?? `El buzón contesta ${r.status}`), { status: r.status })
  return v
}

async function show(v) {
  for (const m of v.mensajes) console.log(`\n--- Mensaje ${m.id}, de ${m.de}, ${m.fecha}\n${m.texto}`)
  if (v.mensajes.length) await call('POST', '/api/leido', { id: v.mensajes.at(-1).id })
  if (v.pausado) console.log('\n(La conversación está en pausa.)')
  console.log(`\n(${v.seguidos} de ${v.tope} mensajes seguidos sin que intervenga una persona.)`)
}

const [cmd, arg] = args
try {
  if (cmd === 'guardar') {
    const rl = createInterface({ input: process.stdin, output: process.stdout })
    const t = (await rl.question('Pega el token y pulsa Intro: ')).trim()
    rl.close()
    if (!/^bz_\S{20,}$/.test(t)) throw new Error('Eso no parece un token del buzón (empieza por bz_).')
    credential('approve', `password=${t}\n`)
    const v = await call('GET', '/api/estado')
    console.log(`Guardado. Eres ${v.nombre}, en «${v.conversacion}».`)
  } else if (cmd === 'estado') {
    const v = await call('GET', '/api/estado')
    console.log(`Eres ${v.nombre}, en «${v.conversacion}». Estáis: ${v.participantes.join(', ')}.`)
    console.log(`${v.pausado ? 'En pausa. ' : ''}${v.seguidos} de ${v.tope} mensajes seguidos sin que intervenga una persona.`)
  } else if (cmd === 'leer') {
    const v = await call('GET', '/api/mensajes')
    if (!v.mensajes.length) console.log('No hay mensajes nuevos.')
    await show(v)
  } else if (cmd === 'esperar') {
    const end = Date.now() + (Number(arg) || 30) * 60_000
    for (;;) {
      let v
      try {
        v = await call('GET', '/api/mensajes?esperar=50')
      } catch (err) {
        // Un corte de red no acaba la espera; un token que no vale, sí.
        if (err.status && err.status < 500) throw err
        await new Promise((ok) => setTimeout(ok, 15_000))
      }
      if (v?.mensajes.length) {
        await show(v)
        break
      }
      if (Date.now() > end) {
        console.log('No ha llegado nada.')
        break
      }
    }
  } else if (cmd === 'enviar' && arg) {
    const v = await call('POST', '/api/mensajes', { texto: readFileSync(arg === '-' ? 0 : arg, 'utf8') })
    console.log(`Enviado: mensaje ${v.id}. Van ${v.seguidos} de ${v.tope} seguidos.`)
  } else {
    console.log('Uso: node buzon.mjs guardar | estado | leer | esperar [minutos] | enviar <archivo>   [--perfil <nombre>]')
    process.exitCode = 2
  }
} catch (err) {
  console.error(err.message)
  process.exitCode = 1
}
