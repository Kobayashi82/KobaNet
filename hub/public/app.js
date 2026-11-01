// ProjectAI hub: the machines, waking the PC and the services Caddy routes. State arrives live (server-sent events).

const $ = (s, root = document) => root.querySelector(s)

const ICONS = {
  pc: '<rect x="3" y="4" width="18" height="12" rx="2"/><path d="M8 20h8M12 16v4"/>',
  rpi: '<rect x="6" y="6" width="12" height="12" rx="2"/><path d="M9 2v4M15 2v4M9 18v4M15 18v4M2 9h4M2 15h4M18 9h4M18 15h4"/>',
  power: '<path d="M12 3v9"/><path d="M6.3 6.3a8 8 0 1 0 11.4 0"/>',
  edit: '<path d="M4 20h4L19 9l-4-4L4 16z"/><path d="M13.5 6.5l4 4"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  check: '<path d="M5 12.5l4.5 4.5L19 7"/>',
  x: '<path d="M6 6l12 12M18 6L6 18"/>',
  alert: '<path d="M12 8v5M12 16.5v.5"/>',
  refresh: '<path d="M20 11a8 8 0 1 0-2.3 5.7"/><path d="M20 4v7h-7"/>',
  link: '<path d="M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1"/><path d="M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1-1"/>',
  open: '<path d="M14 4h6v6"/><path d="M20 4l-9 9"/><path d="M18 14v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1h5"/>',
}
const icon = (name) => `<svg class="i" viewBox="0 0 24 24" aria-hidden="true">${ICONS[name]}</svg>`

const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c])

let me = { admin: false }
let state = null
let editing = false

// ── API ─────────────────────────────────────────────────────────────

async function api(path, { method = 'GET', body } = {}) {
  const res = await fetch(path, {
    method,
    redirect: 'manual',
    headers: body === undefined ? {} : { 'Content-Type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
  })
  // -- Authelia's session ended: reloading takes the browser to the login page.
  if (res.type === 'opaqueredirect' || res.status === 401) {
    location.reload()
    throw new Error('Sesión caducada')
  }
  const data = await res.json().catch(() => ({}))
  if (!res.ok) {
    const err = new Error(data.error || `Error ${res.status}`)
    err.field = data.field
    throw err
  }
  return data
}

// ── toasts ──────────────────────────────────────────────────────────

function toast(kind, title, text = '') {
  const el = document.createElement('div')
  el.className = `toast ${kind}`
  const glyph = { ok: 'check', error: 'x', warning: 'alert', info: 'power' }[kind] ?? 'check'
  el.innerHTML = `<div class="toast-icon">${icon(glyph)}</div><div class="toast-text"><b>${esc(title)}</b>${text ? `<span>${esc(text)}</span>` : ''}</div>`
  $('#toasts').append(el)
  setTimeout(() => {
    el.classList.add('out')
    el.addEventListener('animationend', () => el.remove(), { once: true })
  }, kind === 'error' ? 6000 : 3500)
}

// ── sheets ──────────────────────────────────────────────────────────

function openSheet(html) {
  const back = document.createElement('div')
  back.className = 'sheet-back'
  back.innerHTML = `<div class="sheet" role="dialog" aria-modal="true">${html}</div>`
  const close = () => {
    back.classList.add('out')
    back.addEventListener('animationend', () => back.remove(), { once: true })
    document.removeEventListener('keydown', onKey)
  }
  const onKey = (e) => e.key === 'Escape' && close()
  back.addEventListener('click', (e) => e.target === back && close())
  document.addEventListener('keydown', onKey)
  document.body.append(back)
  return { el: $('.sheet', back), close }
}

function confirmSheet({ title, text, ok, danger = false }) {
  return new Promise((resolve) => {
    const { el, close } = openSheet(`
      <h2>${esc(title)}</h2><p>${esc(text)}</p>
      <div class="sheet-buttons">
        <button class="btn" type="button" data-no>Cancelar</button>
        <button class="btn ${danger ? 'danger' : 'primary'}" type="button" data-yes>${esc(ok)}</button>
      </div>`)
    $('[data-no]', el).onclick = () => { close(); resolve(false) }
    $('[data-yes]', el).onclick = () => { close(); resolve(true) }
  })
}

// ── services: where they live ───────────────────────────────────────

function serviceUrl(s) {
  if (s.mode === 'path') return `${location.origin}/${s.slug}/`
  const port = location.port ? `:${location.port}` : ''
  return `${location.protocol}//${s.slug}.${location.hostname}${port}/`
}

function serviceWhere(s) {
  return s.mode === 'path' ? `/${s.slug}` : `${s.slug}.${location.hostname}`
}

const kdesktop = () => state?.services.find((s) => s.kind === 'kdesktop')

/** A colour of its own for each service, from its name. */
function tint(name) {
  let h = 0
  for (const c of name) h = (h * 31 + c.codePointAt(0)) >>> 0
  const palette = ['245,179,36', '255,122,69', '236,72,153', '139,92,246', '59,130,246', '14,165,233', '20,184,166', '34,197,94', '234,88,12', '217,70,239']
  return palette[h % palette.length]
}

function monogram(name) {
  const words = name.replace(/[^\p{L}\p{N} ]/gu, ' ').split(/\s+/).filter(Boolean)
  if (words.length > 1) return (words[0][0] + words[1][0]).toUpperCase()
  const w = words[0] ?? '?'
  return (w[0].toUpperCase() + (w[1] ?? '')).slice(0, 2)
}

// ── render ──────────────────────────────────────────────────────────

function elapsed(since) {
  const s = Math.max(0, Math.round((Date.now() - since) / 1000))
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`
}

function renderPc() {
  const { pc, rpi } = state
  const card = $('#pcCard')
  let pill, kind, sub
  if (pc.waking) {
    pill = 'Encendiendo…'; kind = 'busy'
    sub = `Paquete enviado por la Raspberry · ${elapsed(pc.waking)}`
  } else if (pc.online) {
    pill = 'Encendido'; kind = 'on'; sub = 'Responde por WireGuard'
  } else if (pc.lan === true) {
    pill = 'Sin túnel'; kind = 'warn'; sub = 'Está encendido en casa, pero su WireGuard no responde'
  } else {
    pill = 'Apagado'; kind = 'off'
    sub = !rpi.online ? 'La Raspberry no está conectada: ahora no se puede encender'
      : pc.wakeTimedOut ? 'No respondió al último intento de encenderlo'
        : 'Se puede encender desde aquí'
  }

  const kd = kdesktop()
  let actions = ''
  if (pc.online) {
    if (kd) actions = `<a class="btn primary" href="${esc(serviceUrl(kd))}" target="_blank" rel="noopener">${icon('open')}Abrir K-Desktop</a>`
    else if (me.admin) actions = `<button class="btn" type="button" data-add-kd>${icon('plus')}Añadir K-Desktop</button>`
  } else if (pc.lan !== true) {
    const can = rpi.online && !pc.waking
    actions = `<button class="btn primary" type="button" data-wake ${can ? '' : 'disabled'}>${icon('power')}${pc.waking ? 'Encendiendo…' : 'Encender'}</button>`
  }

  card.className = `card node ${kind}`
  card.innerHTML = `
    <div class="node-head">
      <div class="node-icon">${icon('pc')}</div>
      <div class="node-text"><h3>PC</h3><span class="node-sub">${esc(sub)}</span></div>
      <span class="pill ${kind}">${pill}</span>
    </div>
    ${actions ? `<div class="node-actions">${actions}</div>` : ''}`
}

function renderRpi() {
  const { pc, rpi } = state
  const card = $('#rpiCard')
  let pill, kind, sub
  if (!rpi.configured) {
    pill = 'Sin configurar'; kind = 'off'; sub = 'Falta KWAKE_URL en el .env del VPS'
  } else if (rpi.online) {
    pill = 'Conectada'; kind = 'on'
    sub = pc.lan === true ? 'Ve el PC encendido en casa' : 'Lista para encender el PC'
  } else {
    pill = 'Sin conexión'; kind = 'warn'; sub = 'Sin túnel o k-wake parado: no se puede encender el PC desde fuera'
  }
  card.className = `card node ${kind}`
  card.innerHTML = `
    <div class="node-head">
      <div class="node-icon">${icon('rpi')}</div>
      <div class="node-text"><h3>Raspberry Pi</h3><span class="node-sub">${esc(sub)}</span></div>
      <span class="pill ${kind}">${pill}</span>
    </div>`
}

const tileClass = (s) => ['tile', s.up ? 'up' : 'off', s.target === 'pc' && state.pc.waking ? 'waking' : ''].join(' ')
const tileTint = (s) => (s.up ? tint(s.name) : '140,140,140')

// -- What the tiles are made of (not their state): when it doesn't change, only their state is updated,
// -- so the tiles don't play their entrance again every few seconds.
let tilesKey = ''

function renderServices() {
  const grid = $('#services')
  const list = state.services
  const key = JSON.stringify([editing, !!kdesktop(), list.map((s) => [s.id, s.name, s.kind, s.mode, s.slug])])
  if (key === tilesKey) {
    for (const s of list) {
      const tile = grid.querySelector(`[data-id="${s.id}"]`)
      if (!tile) continue
      tile.className = tileClass(s)
      tile.style.setProperty('--tint', tileTint(s))
    }
    return
  }
  tilesKey = key
  const tiles = list.map((s, n) => {
    const cls = tileClass(s)
    const art = s.kind === 'kdesktop'
      ? '<img class="app" src="icons/kdesktop.png" alt="">'
      : `<span class="mono" style="--tint:${tint(s.name)}">${esc(monogram(s.name))}</span>`
    return `
      <a class="${cls}" style="--n:${n};--tint:${tileTint(s)}" href="${esc(serviceUrl(s))}" target="_blank" rel="noopener" data-id="${s.id}">
        ${editing ? `<span class="tile-badge">${icon('edit')}</span>` : ''}
        <span class="tile-dot"></span>
        <span class="tile-icon">${art}</span>
        <span class="tile-label">${esc(s.name)}</span>
        <span class="tile-where">${esc(serviceWhere(s))}</span>
      </a>`
  })
  if (editing) {
    tiles.push(`<button class="tile add" type="button" data-add style="--n:${list.length}"><span class="tile-icon">${icon('plus')}</span><span class="tile-label">Añadir servicio</span></button>`)
    if (!kdesktop()) {
      tiles.push(`<button class="tile add" type="button" data-add-kd style="--n:${list.length + 1}"><span class="tile-icon"><img class="app" src="icons/kdesktop.png" alt=""></span><span class="tile-label">Añadir K-Desktop</span></button>`)
    }
  }
  grid.innerHTML = tiles.join('')
  $('#empty').hidden = list.length > 0 || editing
  if (!list.length && !editing && me.admin) $('#empty').textContent = 'Todavía no hay servicios. Pulsa el lápiz para añadir uno.'
}

function render() {
  if (!state) return
  renderPc()
  renderRpi()
  renderServices()
  document.body.classList.toggle('editing', editing)
  $('#editTools').hidden = !editing
}

// -- The «Encendiendo… 0:23» counter moves on its own.
setInterval(() => state?.pc.waking && renderPc(), 1000)

// ── state from the server ───────────────────────────────────────────

function applyState(next) {
  const prev = state
  state = next
  if (prev) {
    if (prev.pc.waking && !next.pc.waking && next.pc.online) toast('ok', 'PC encendido', 'Ya responde por WireGuard')
    if (!prev.pc.wakeTimedOut && next.pc.wakeTimedOut) toast('error', 'El PC no ha respondido', '¿Está activado Wake-on-LAN en su tarjeta de red?')
    if (prev.rpi.online && !next.rpi.online) toast('warning', 'Raspberry sin conexión', 'No se podrá encender el PC desde fuera')
  }
  render()
}

function connect() {
  const conn = $('#conn')
  const events = new EventSource('api/events')
  events.addEventListener('state', (e) => {
    conn.className = 'conn-dot live'
    conn.title = 'En directo'
    applyState({ ...JSON.parse(e.data) })
  })
  events.onerror = async () => {
    conn.className = 'conn-dot lost'
    conn.title = 'Reconectando…'
    // -- If it was the session (Authelia), go log in again; otherwise EventSource reconnects by itself.
    try {
      const res = await fetch('api/state', { redirect: 'manual' })
      if (res.type === 'opaqueredirect' || res.status === 401) location.reload()
    } catch {
      // -- offline: keep waiting
    }
  }
}

// ── actions ─────────────────────────────────────────────────────────

async function wake() {
  try {
    const r = await api('api/wake', { method: 'POST', body: {} })
    if (r.already) toast('ok', 'El PC ya está encendido')
    else toast('info', 'Encendiendo el PC', 'La Raspberry ha enviado el paquete mágico')
  } catch (err) {
    toast('error', 'No se pudo encender', err.message)
  }
}

async function offerWake(s) {
  if (!state.rpi.online) {
    toast('warning', `${s.name} está en el PC, que está apagado`, 'Y la Raspberry no está conectada para encenderlo')
    return
  }
  const yes = await confirmSheet({
    title: 'El PC está apagado',
    text: `${s.name} está en el PC. ¿Lo enciendo? Tarda un poco; el servicio se pondrá en verde cuando responda.`,
    ok: 'Encender',
  })
  if (yes) wake()
}

document.addEventListener('click', (e) => {
  const t = e.target.closest('[data-wake], [data-add], [data-add-kd], .services a.tile')
  if (!t) return
  if (t.matches('[data-wake]')) return void wake()
  if (t.matches('[data-add]')) return void editService(null)
  if (t.matches('[data-add-kd]')) return void editService(null, KDESKTOP_DEFAULTS)
  const s = state.services.find((x) => x.id === t.dataset.id)
  if (!s) return
  if (editing) {
    e.preventDefault()
    editService(s)
  } else if (!s.up && s.target === 'pc' && !state.pc.online) {
    e.preventDefault()
    offerWake(s)
  }
})

// ── editor ──────────────────────────────────────────────────────────

const KDESKTOP_DEFAULTS = {
  name: 'K-Desktop', kind: 'kdesktop', target: 'pc', host: '', port: 2502, tls: false,
  mode: 'path', slug: 'kdesktop', strip: false, auth: false, open: [],
}
const NEW_DEFAULTS = {
  name: '', kind: 'web', target: 'pc', host: '', port: '', tls: false,
  mode: 'subdomain', slug: '', strip: false, auth: true, open: [],
}

function seg(name, options, value) {
  return `<div class="seg" data-seg="${name}">${options.map(([v, label]) =>
    `<button type="button" data-value="${v}" class="${v === value ? 'active' : ''}">${label}</button>`).join('')}</div>`
}

function switchRow(name, title, text, checked) {
  return `<label class="switch-row" data-row="${name}"><div><b>${title}</b><small>${text}</small></div>
    <input class="switch" type="checkbox" name="${name}" ${checked ? 'checked' : ''}></label>`
}

function editService(existing, defaults = NEW_DEFAULTS) {
  const s = { ...defaults, ...(existing ?? {}) }
  const host = location.hostname
  const isKd = s.kind === 'kdesktop'
  const index = existing ? state.services.findIndex((x) => x.id === existing.id) : -1

  const { el, close } = openSheet(`
    <h2>${existing ? `Editar ${esc(s.name)}` : isKd ? 'Añadir K-Desktop' : 'Añadir servicio'}</h2>
    ${isKd ? `<div class="note">En K-Desktop: <b>Ajustes → Web</b>, activa el acceso desde Internet y pon como dirección pública
      <b class="kd-url"></b>. Su emparejamiento ya protege el acceso: con Authelia delante, la app de Android no podría entrar.</div>` : ''}
    <form novalidate autocomplete="off">
      <label class="field" data-field="name"><span>Nombre</span><input name="name" maxlength="40" value="${esc(s.name)}" placeholder="Navidrome" required></label>

      <div class="field" data-field="target"><span>Dónde está</span>${seg('target', [['pc', 'PC'], ['rpi', 'Raspberry'], ['host', 'Otro']], s.target)}</div>

      <div class="field-row">
        <label class="field" data-field="host" ${s.target === 'host' ? '' : 'hidden'}><span>Contenedor o dirección</span><input name="host" value="${esc(s.host)}" placeholder="navidrome" spellcheck="false" autocapitalize="off"></label>
        <label class="field port" data-field="port"><span>Puerto</span><input name="port" type="number" min="1" max="65535" inputmode="numeric" value="${esc(s.port)}" placeholder="4533" required></label>
      </div>

      <div class="field" data-field="mode"><span>Cómo se entra</span>${seg('mode', [['subdomain', 'Subdominio'], ['path', 'Ruta']], s.mode)}</div>

      <div class="field" data-field="slug">
        <div class="affix">
          <em data-pre>${esc(host)}/</em><input name="slug" value="${esc(s.slug)}" placeholder="navidrome" spellcheck="false" autocapitalize="off"><em data-post>.${esc(host)}</em>
        </div>
        <small class="hint" data-hint="subdomain">Funciona con cualquier app. Necesita un registro DNS <code>*.${esc(host)}</code> apuntando al VPS (una sola vez).</small>
        <small class="hint" data-hint="path">Solo si la app admite una ruta base (Navidrome: <code>ND_BASEURL</code>, Jellyfin, qBittorrent, K-Desktop…). Si no, sus páginas no cargarán bien: usa subdominio.</small>
      </div>

      ${switchRow('strip', 'Quitar la ruta al pasarla a la app', 'Para apps sin opción de ruta base. Puede que no funcione si la app usa enlaces absolutos.', s.strip)}
      ${switchRow('tls', 'El servicio usa HTTPS', 'Con su propio certificado (Sunshine, por ejemplo). No se comprueba.', s.tls)}
      ${switchRow('auth', 'Pedir Authelia', 'Inicio de sesión antes de entrar.', s.auth)}

      <label class="field" data-field="open" ${s.auth ? '' : 'hidden'}><span>Rutas sin Authelia (opcional)</span>
        <input name="open" value="${esc(s.open.join(', '))}" placeholder="/rest/*" spellcheck="false" autocapitalize="off">
        <small class="hint">Separadas por comas, dentro del servicio. Ej. <code>/rest/*</code> para las apps de móvil de Navidrome.</small>
      </label>

      <p class="form-error" role="alert"></p>
      ${existing && state.services.length > 1 ? `<div class="sheet-move"><button class="btn small" type="button" data-move="-1" ${index === 0 ? 'disabled' : ''}>← Antes</button><button class="btn small" type="button" data-move="1" ${index === state.services.length - 1 ? 'disabled' : ''}>Después →</button></div>` : ''}
      <div class="sheet-buttons">
        <button class="btn" type="button" data-cancel>Cancelar</button>
        <button class="btn primary" type="submit">${existing ? 'Guardar' : 'Añadir'}</button>
      </div>
      ${existing ? '<button class="btn ghost-danger" type="button" data-delete>Quitar servicio</button>' : ''}
    </form>`)

  const form = $('form', el)
  const F = new Proxy({}, { get: (_, key) => form.elements.namedItem(key) })
  const values = { target: s.target, mode: s.mode }

  const sync = () => {
    $('[data-field="host"]', el).hidden = values.target !== 'host'
    const path = values.mode === 'path'
    $('[data-pre]', el).hidden = !path
    $('[data-post]', el).hidden = path
    $('[data-hint="path"]', el).hidden = !path
    $('[data-hint="subdomain"]', el).hidden = path
    $('[data-row="strip"]', el).hidden = !path
    $('[data-field="open"]', el).hidden = !F.auth.checked
    const kdUrl = $('.kd-url', el)
    if (kdUrl) kdUrl.textContent = serviceUrl({ mode: values.mode, slug: F.slug.value.trim() || 'kdesktop' })
  }

  el.querySelectorAll('[data-seg]').forEach((group) => {
    group.addEventListener('click', (e) => {
      const b = e.target.closest('button')
      if (!b) return
      values[group.dataset.seg] = b.dataset.value
      group.querySelectorAll('button').forEach((x) => x.classList.toggle('active', x === b))
      sync()
    })
  })
  F.auth.addEventListener('change', sync)
  F.slug.addEventListener('input', sync)
  // -- A new service: its route follows its name until it's edited by hand.
  if (!existing && !isKd) {
    let touched = false
    F.slug.addEventListener('input', () => { touched = true })
    F.name.addEventListener('input', () => {
      if (touched) return
      F.slug.value = F.name.value.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40)
      sync()
    })
  }
  sync()
  setTimeout(() => (existing ? null : F.name.focus()), 350)

  $('[data-cancel]', el).onclick = close

  const fail = (err) => {
    el.querySelectorAll('.field.error').forEach((f) => f.classList.remove('error'))
    $('.form-error', el).textContent = err.message
    const field = err.field && $(`[data-field="${err.field}"]`, el)
    if (field) {
      field.classList.add('error')
      field.querySelector('input')?.focus()
    }
  }

  form.addEventListener('submit', async (e) => {
    e.preventDefault()
    const submit = $('button[type="submit"]', form)
    submit.disabled = true
    const body = {
      name: F.name.value,
      kind: s.kind,
      target: values.target,
      host: F.host.value,
      port: Number(F.port.value),
      tls: F.tls.checked,
      mode: values.mode,
      slug: F.slug.value,
      strip: F.strip.checked,
      auth: F.auth.checked,
      open: F.open.value,
    }
    try {
      if (existing) await api(`api/services/${existing.id}`, { method: 'PUT', body })
      else await api('api/services', { method: 'POST', body })
      close()
      toast('ok', existing ? 'Guardado' : `${body.name.trim()} añadido`, `Caddy ya lo sirve en ${serviceUrl({ mode: body.mode, slug: body.slug.trim().toLowerCase() })}`)
    } catch (err) {
      fail(err)
    } finally {
      submit.disabled = false
    }
  })

  $('[data-delete]', el)?.addEventListener('click', async () => {
    close()
    const yes = await confirmSheet({ title: `¿Quitar ${s.name}?`, text: 'Caddy dejará de servirlo. El servicio en sí no se toca.', ok: 'Quitar', danger: true })
    if (!yes) return
    try {
      await api(`api/services/${existing.id}`, { method: 'DELETE' })
      toast('ok', `${s.name} quitado`)
    } catch (err) {
      toast('error', 'No se pudo quitar', err.message)
    }
  })

  el.querySelectorAll('[data-move]').forEach((b) => b.addEventListener('click', async () => {
    const ids = state.services.map((x) => x.id)
    const i = ids.indexOf(existing.id)
    const j = i + Number(b.dataset.move)
    if (j < 0 || j >= ids.length) return
    ;[ids[i], ids[j]] = [ids[j], ids[i]]
    close()
    try {
      await api('api/services/order', { method: 'POST', body: { ids } })
    } catch (err) {
      toast('error', 'No se pudo mover', err.message)
    }
  }))
}

// ── edit mode tools ─────────────────────────────────────────────────

async function showWakeLink() {
  let info
  try {
    info = await api('api/wake-link')
  } catch (err) {
    return toast('error', 'No disponible', err.message)
  }
  if (!info.enabled) {
    return openSheet(`<h2>Encender desde K-Desktop</h2><p>Falta <code>WAKE_TOKEN</code> en el <code>.env</code> del VPS. «make init» lo genera; después, «make up».</p>
      <div class="sheet-buttons"><button class="btn" type="button" onclick="this.closest('.sheet-back').click()">Cerrar</button></div>`)
  }
  const url = `${location.origin}${info.path}`
  const { el, close } = openSheet(`
    <h2>Encender desde K-Desktop</h2>
    <p>En K-Desktop: <b>Ajustes → Web → Encender mediante URL</b>. Así la app de Android enciende el PC desde fuera de casa, por la Raspberry.</p>
    <div class="kv">
      <div><span>URL</span><code>${esc(url)}<button type="button" data-copy="${esc(url)}">Copiar</button></code></div>
      <div><span>Método</span><code>POST</code></div>
      <div><span>Cabecera</span><code>${esc(info.header)}<button type="button" data-copy="${esc(info.header)}">Copiar</button></code></div>
      <div><span>Valor</span><code>${esc(info.token)}<button type="button" data-copy="${esc(info.token)}">Copiar</button></code></div>
    </div>
    <div class="sheet-buttons"><button class="btn primary" type="button" data-close>Hecho</button></div>`)
  $('[data-close]', el).onclick = close
  el.querySelectorAll('[data-copy]').forEach((b) => b.addEventListener('click', async () => {
    try {
      await navigator.clipboard.writeText(b.dataset.copy)
      b.textContent = 'Copiado'
      setTimeout(() => (b.textContent = 'Copiar'), 1500)
    } catch {
      toast('warning', 'No se pudo copiar', 'Selecciónalo y cópialo a mano')
    }
  }))
}

async function reloadCaddy() {
  try {
    await api('api/caddy/reload', { method: 'POST', body: {} })
    toast('ok', 'Caddy recargado', 'Con el Caddyfile base y los servicios')
  } catch (err) {
    toast('error', 'Caddy no lo ha aceptado', err.message)
  }
}

// ── start ───────────────────────────────────────────────────────────

function setupChrome() {
  $('#host').textContent = location.hostname
  const top = $('#top')
  const onScroll = () => top.classList.toggle('scrolled', scrollY > 4)
  addEventListener('scroll', onScroll, { passive: true })
  onScroll()

  const toggle = $('#editToggle')
  toggle.innerHTML = icon('edit')
  toggle.hidden = !me.admin
  toggle.onclick = () => {
    editing = !editing
    toggle.setAttribute('aria-pressed', String(editing))
    toggle.title = editing ? 'Terminar' : 'Editar servicios'
    render()
  }
  $('#wakeLinkBtn').innerHTML = `${icon('link')}Encender desde K-Desktop`
  $('#wakeLinkBtn').onclick = showWakeLink
  $('#reloadBtn').innerHTML = `${icon('refresh')}Recargar Caddy`
  $('#reloadBtn').onclick = reloadCaddy
}

async function start() {
  try {
    const first = await api('api/state')
    me = first.me
    applyState({ pc: first.pc, rpi: first.rpi, services: first.services })
  } catch (err) {
    toast('error', 'Sin conexión con el hub', err.message)
  }
  setupChrome()
  connect()
}

start()
