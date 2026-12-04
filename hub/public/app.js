// KobaNet hub: the machines, waking the PC and the services Caddy routes. State arrives live (server-sent events).

import { EN } from './i18n.js'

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
  play: '<path d="M7 5l12 7-12 7z"/>',
  stop: '<rect x="6" y="6" width="12" height="12" rx="2"/>',
  up: '<path d="M6 15l6-6 6 6"/>',
  down: '<path d="M6 9l6 6 6-6"/>',
  upload: '<path d="M12 16V4"/><path d="M7 9l5-5 5 5"/><path d="M4 16v3a1 1 0 0 0 1 1h14a1 1 0 0 0 1-1v-3"/>',
  download: '<path d="M12 4v12"/><path d="M7 11l5 5 5-5"/><path d="M4 16v3a1 1 0 0 0 1 1h14a1 1 0 0 0 1-1v-3"/>',
  wand: '<path d="M4 20L16 8"/><path d="M15 4v3M18.5 5.5l-2 2M20 9h-3"/>',
  key: '<circle cx="8" cy="15" r="4"/><path d="M10.8 12.2 20 3M17 6l3 3M14.5 8.5l2 2"/>',
  phone: '<rect x="7" y="2.5" width="10" height="19" rx="2.5"/><path d="M11 18.5h2"/>',
  browser: '<rect x="3" y="4" width="18" height="16" rx="2.5"/><path d="M3 9h18M6.5 6.5h.01M9 6.5h.01"/>',
  bell: '<path d="M6 16V11a6 6 0 0 1 12 0v5l1.5 2h-15z"/><path d="M10 20.5a2 2 0 0 0 4 0"/>',
  trash: '<path d="M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13"/>',
  open: '<path d="M14 4h6v6"/><path d="M20 4l-9 9"/><path d="M18 14v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1h5"/>',
}
const icon = (name) => `<svg class="i" viewBox="0 0 24 24" aria-hidden="true">${ICONS[name]}</svg>`

const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c])

// -- The language (ES / EN, remembered in this browser). The texts are written in Spanish; t() gives the English one
// -- from i18n.js when the page is in English ({0}, {1}… are filled with the arguments).
const LANG_KEY = 'kobanet-lang'
let lang = (() => { try { return localStorage.getItem(LANG_KEY) === 'en' ? 'en' : 'es' } catch { return 'es' } })()
function t(text, ...args) {
  const s = (lang === 'en' && EN[text]) || text
  return s.replace(/\{(\d)\}/g, (_, i) => args[i] ?? '')
}

let me = {}
let state = null
let editing = false

// -- Collapsed categories (by name), remembered in this browser.
const COLLAPSED_KEY = 'kobanet-collapsed'
const collapsed = new Set((() => { try { return JSON.parse(localStorage.getItem(COLLAPSED_KEY)) || [] } catch { return [] } })())
function saveCollapsed() {
  try { localStorage.setItem(COLLAPSED_KEY, JSON.stringify([...collapsed])) } catch { /* no storage */ }
}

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
    throw new Error(t('Sesión caducada'))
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

/**
 * A sheet. Clicking outside closes it, but only when the click also started outside (selecting text inside and
 * letting go outside doesn't). With `keepOpen` (the editors, where something is being written) only its buttons or
 * Escape close it, as KobaWeb's.
 */
function openSheet(html, { keepOpen = false } = {}) {
  const back = document.createElement('div')
  back.className = 'sheet-back'
  // -- An X in the top right corner closes it too (as Cancelar / Cerrar). It stays in the panel's corner: what
  // -- scrolls is the content under it.
  back.innerHTML = `<div class="sheet" role="dialog" aria-modal="true"><button class="sheet-x" type="button" aria-label="${t('Cerrar')}" title="${t('Cerrar')}">${icon('x')}</button><div class="sheet-body">${html}</div></div>`
  const close = () => {
    back.classList.add('out')
    back.addEventListener('animationend', () => back.remove(), { once: true })
    document.removeEventListener('keydown', onKey)
  }
  const onKey = (e) => e.key === 'Escape' && close()
  let downOutside = false
  back.addEventListener('pointerdown', (e) => { downOutside = e.target === back })
  back.addEventListener('click', (e) => {
    if (!keepOpen && downOutside && e.target === back) close()
    downOutside = false
  })
  document.addEventListener('keydown', onKey)
  $('.sheet-x', back).addEventListener('click', close)
  document.body.append(back)
  return { el: $('.sheet', back), close }
}

/**
 * A text box with its own list of suggestions, in the page's style (a <datalist> is drawn by the browser, and only
 * shows the options that match what's already written). Opening it shows them all; typing filters them; anything
 * else can be written too.
 */
function combo(input, options) {
  const box = document.createElement('div')
  box.className = 'combo'
  input.replaceWith(box)
  const toggle = document.createElement('button')
  toggle.type = 'button'
  toggle.className = 'combo-toggle'
  toggle.tabIndex = -1
  toggle.setAttribute('aria-label', t('Ver las opciones'))
  toggle.innerHTML = icon('down')
  const list = document.createElement('ul')
  list.className = 'combo-list'
  list.setAttribute('role', 'listbox')
  list.hidden = true
  box.append(input, toggle, list)
  input.setAttribute('role', 'combobox')
  input.setAttribute('aria-expanded', 'false')
  let shown = []
  let active = -1

  const hide = () => {
    list.hidden = true
    input.setAttribute('aria-expanded', 'false')
    active = -1
  }
  const mark = () => {
    list.querySelectorAll('li').forEach((li, i) => li.classList.toggle('active', i === active))
    list.children[active]?.scrollIntoView({ block: 'nearest' })
  }
  const show = (all) => {
    const q = norm(input.value)
    shown = all || !q || options.some((o) => norm(o) === q) ? options : options.filter((o) => norm(o).includes(q))
    if (!shown.length) return hide()
    list.innerHTML = shown.map((o, i) => `<li role="option" data-i="${i}"${norm(o) === q ? ' class="on"' : ''}>${esc(o)}</li>`).join('')
    list.hidden = false
    input.setAttribute('aria-expanded', 'true')
    active = -1
    // -- Upwards when it doesn't fit below, inside the sheet that scrolls.
    const area = (box.closest('.sheet') ?? document.documentElement).getBoundingClientRect()
    const r = box.getBoundingClientRect()
    const below = Math.min(area.bottom, innerHeight) - r.bottom
    box.classList.toggle('up', below < Math.min(list.scrollHeight, 220) + 12 && r.top - Math.max(area.top, 0) > below)
  }
  const pick = (i) => {
    input.value = shown[i]
    input.dispatchEvent(new Event('input', { bubbles: true }))
    hide()
  }

  input.addEventListener('focus', () => show(true))
  input.addEventListener('input', (e) => e.isTrusted && show(false))
  input.addEventListener('blur', () => setTimeout(hide, 120))
  input.addEventListener('keydown', (e) => {
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault()
      if (list.hidden) return show(true)
      active = (active + (e.key === 'ArrowDown' ? 1 : -1) + shown.length) % shown.length
      mark()
    } else if (e.key === 'Enter' && !list.hidden && active >= 0) {
      e.preventDefault()
      pick(active)
    } else if (e.key === 'Escape' && !list.hidden) {
      e.stopPropagation() // -- closes the list, not the sheet
      hide()
    }
  })
  toggle.addEventListener('mousedown', (e) => {
    e.preventDefault()
    if (!list.hidden) return hide()
    input.focus()
    show(true)
  })
  list.addEventListener('mousedown', (e) => {
    const li = e.target.closest('li')
    if (!li) return
    e.preventDefault()
    pick(Number(li.dataset.i))
  })
}

function confirmSheet({ title, text, ok, danger = false }) {
  return new Promise((resolve) => {
    const { el, close } = openSheet(`
      <h2>${esc(title)}</h2><p>${esc(text)}</p>
      <div class="sheet-buttons">
        <button class="btn" type="button" data-no>${t('Cancelar')}</button>
        <button class="btn ${danger ? 'danger' : 'primary'}" type="button" data-yes>${esc(ok)}</button>
      </div>`)
    $('[data-no]', el).onclick = () => { close(); resolve(false) }
    $('[data-yes]', el).onclick = () => { close(); resolve(true) }
  })
}

// ── services: where they live ───────────────────────────────────────

function serviceUrl(s) {
  if (s.kind === 'link') return s.url
  if (s.mode === 'path') return `${location.origin}/${s.slug}/`
  const port = location.port ? `:${location.port}` : ''
  return `${location.protocol}//${s.slug}.${location.hostname}${port}/`
}

function serviceWhere(s) {
  if (s.kind === 'link') {
    try {
      const u = new URL(s.url)
      return u.host + (u.pathname === '/' ? '' : u.pathname)
    } catch {
      return s.url
    }
  }
  return s.mode === 'path' ? `/${s.slug}` : `${s.slug}.${location.hostname}`
}

const kdesktop = () => state?.services.find((s) => s.kind === 'kdesktop')

/** A soft hue of its own for the initials' plate, from the name (as in KobaWeb). */
function hue(name) {
  let h = 0
  for (const c of String(name)) h = (h * 31 + c.codePointAt(0)) % 360
  return h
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

function statusItem(el, { kind, iconName, title, text, detail, action = '' }) {
  // -- A small pill: a dot of its colour and the name; its state and the details in the tooltip.
  el.className = `st ${kind}`
  el.title = `${title}: ${text}. ${detail}`
  const html = `<span class="st-dot"></span><b>${title}</b>${action}`
  if (el.innerHTML !== html) el.innerHTML = html
}

function renderPc() {
  const { pc, rpi } = state
  let kind, text, detail
  if (pc.waking) {
    kind = 'busy'; text = t('Encendiendo… {0}', elapsed(pc.waking)); detail = t('La Raspberry ha enviado el paquete mágico')
  } else if (pc.online && state.kdesktop?.paired && !state.kdesktop.online) {
    kind = 'warn'; text = t('Encendido · sin K-Desktop'); detail = t('Responde por WireGuard, pero K-Desktop no (¿sesión de Windows sin iniciar?)')
  } else if (pc.online) {
    kind = 'on'; text = t('Encendido'); detail = state.kdesktop?.online ? t('Responde por WireGuard · K-Desktop listo') : t('Responde por WireGuard')
  } else if (pc.lan === true) {
    kind = 'warn'; text = t('Sin túnel'); detail = t('Está encendido en casa, pero su WireGuard no responde')
  } else if (!rpi.online) {
    kind = 'down'; text = t('Apagado'); detail = t('La Raspberry no está conectada: ahora no se puede encender')
  } else if (pc.wakeTimedOut) {
    kind = 'warn'; text = t('Apagado · no respondió'); detail = t('No respondió al último intento de encenderlo. ¿Wake-on-LAN activado?')
  } else {
    kind = 'down'; text = t('Apagado'); detail = t('Se puede encender desde aquí')
  }
  // -- «Encender» only while it can be done (off, the Raspberry connected, not already waking it).
  const action = !pc.online && pc.lan !== true && rpi.online && !pc.waking
    ? `<button class="st-act" type="button" data-wake>${icon('power')}${t('Encender')}</button>`
    : ''
  statusItem($('#pcSt'), { kind, iconName: 'pc', title: 'PC', text, detail, action })
}

function renderRpi() {
  const { pc, rpi } = state
  let kind, text, detail
  if (!rpi.configured) {
    kind = 'off'; text = t('Sin configurar'); detail = t('Falta KWAKE_URL en /etc/projectai/projectai.conf')
  } else if (rpi.online) {
    kind = 'on'; text = t('Conectada'); detail = pc.lan === true ? t('Ve el PC encendido en casa') : t('Lista para encender el PC')
  } else {
    kind = 'down'; text = t('Sin conexión'); detail = t('Sin túnel o k-wake parado: no se puede encender el PC desde fuera')
  }
  statusItem($('#rpiSt'), { kind, iconName: 'rpi', title: 'Raspberry', text, detail })
}

const busyOf = (s) => state.busy?.[s.id] ?? null
// -- Down (not available, for whatever reason: the service, or the PC it lives on): red border.
const tileClass = (s) => ['tile', s.up ? 'up' : 'down', busyOf(s) || (s.target === 'pc' && state.pc.waking) ? 'waking' : ''].join(' ')
const hasProgram = (s) => !!(s.openCmd || s.closeCmd)

/** Under the name only while its program is busy (opening, closing, waiting for the PC). */
function busyText(s) {
  const busy = busyOf(s)
  if (!busy) return ''
  if (busy.action === 'opening') return t('Abriendo…')
  if (busy.action === 'closing') return t('Cerrando…')
  return state.pc.online ? t('Esperando a K-Desktop…') : t('Encendiendo el PC…')
}
const tileWhere = (s) => busyText(s) || serviceWhere(s)

// ── icons ───────────────────────────────────────────────────────────

/** What the automatic icon depends on: when it changes, the page asks for it again. */
const favKey = (s) => (s.kind === 'link' ? s.url : `${s.target}|${s.host}|${s.port}|${s.tls}`)

/**
 * The initials underneath and, on top, the image: the custom one, or the service's favicon (saved on the VPS, so it's
 * there while the service is down). If there's no image, the initials stay.
 */
function iconHTML(s) {
  const mono = `<span class="mono">${esc(monogram(s.name || '?'))}</span>`
  if (s.icon) return `${mono}<img class="fav custom" src="api/${esc(s.icon)}" alt="">`
  if (s.kind === 'kdesktop') return '<img class="app" src="icons/kdesktop.png" alt="">'
  if (!s.id) return mono
  return `${mono}<img class="fav" src="api/favicon/${s.id}?v=${encodeURIComponent(favKey(s))}" alt="">`
}

// -- Dark, colourless favicons (black logos) would vanish on the dark tiles: inverted. Custom icons that fill their
// -- whole square (app-style, with their own background) are shown edge to edge. Measured once per image.
const favLook = new Map()
function measure(img, size) {
  const c = document.createElement('canvas')
  c.width = c.height = size
  const ctx = c.getContext('2d', { willReadFrequently: true })
  ctx.drawImage(img, 0, 0, size, size)
  return ctx.getImageData(0, 0, size, size).data
}
function lookOf(img) {
  try {
    if (img.classList.contains('custom')) {
      const d = measure(img, 24)
      let opaque = 0
      for (let i = 3; i < d.length; i += 4) if (d[i] > 200) opaque++
      return opaque / (24 * 24) > 0.85 ? 'full' : ''
    }
    const d = measure(img, 16)
    let lum = 0, sat = 0, n = 0
    for (let i = 0; i < d.length; i += 4) {
      if (d[i + 3] < 128) continue
      const r = d[i] / 255, g = d[i + 1] / 255, b = d[i + 2] / 255
      lum += 0.2126 * r + 0.7152 * g + 0.0722 * b
      sat += Math.max(r, g, b) - Math.min(r, g, b)
      n++
    }
    return n && lum / n < 0.3 && sat / n < 0.2 ? 'inv' : ''
  } catch {
    return ''
  }
}
function favShow(img) {
  if (!favLook.has(img.src)) favLook.set(img.src, lookOf(img))
  const look = favLook.get(img.src)
  img.classList.toggle('inv', look === 'inv')
  img.parentElement?.classList.toggle('full', look === 'full')
  img.parentElement?.classList.add('has-img')
}
/** Images already seen show at once (no flicker when the tiles are drawn again). */
function armFavicons(root = document) {
  for (const img of root.querySelectorAll('img.fav')) if (img.complete && img.naturalWidth) favShow(img)
}
document.addEventListener('load', (e) => e.target.classList?.contains('fav') && favShow(e.target), true)
document.addEventListener('error', (e) => e.target.classList?.contains('fav') && e.target.remove(), true)

// ── categories ──────────────────────────────────────────────────────

const norm = (v) => String(v ?? '').trim().replace(/\s+/g, ' ').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '')
/** In order of first appearance; «juegos» and «Juegos» are one (the first way it was written). */
function categories(list = state.services) {
  const m = new Map()
  for (const s of list) {
    const c = String(s.category ?? '').trim().replace(/\s+/g, ' ')
    if (c && !m.has(norm(c))) m.set(norm(c), c)
  }
  return [...m.values()]
}
function catOf(s, cats = categories()) {
  const c = String(s.category ?? '').trim()
  return c ? cats.find((x) => norm(x) === norm(c)) ?? c : ''
}

// -- What the tiles are made of (not their state): when it doesn't change, only their state is updated,
// -- so the tiles don't play their entrance again every few seconds.
let tilesKey = ''
// -- What is typed in the search box.
let query = ''

function tileHTML(s, n) {
  const art = iconHTML(s)
  const busy = busyText(s)
  return `
      <div class="tile-wrap" style="--n:${n}" data-id="${s.id}">
        <a class="${tileClass(s)}" href="${esc(serviceUrl(s))}" target="_blank" rel="noopener" data-id="${s.id}" title="${esc(serviceWhere(s))}" draggable="false">
          <span class="tile-icon" style="--h:${hue(s.name)}">${art}</span>
          <span class="tile-label">${esc(s.name)}</span>
          <span class="tile-busy"${busy ? '' : ' hidden'}>${esc(busy)}</span>
        </a>
      </div>`
}

// -- A favicon that didn't come (the service was just added, or was down): asked for again once, when the service
// -- answers, without drawing the tiles again.
const favRetried = new Set()
function retryFavicon(s, tile) {
  if (!s.up || s.icon || !s.id || s.kind === 'kdesktop' || favRetried.has(s.id)) return
  const box = tile.querySelector('.tile-icon')
  if (!box || box.classList.contains('has-img') || box.querySelector('img.fav')) return
  favRetried.add(s.id)
  box.insertAdjacentHTML('beforeend', `<img class="fav" src="api/favicon/${s.id}?v=${encodeURIComponent(favKey(s))}&r=${Date.now()}" alt="">`)
}

function renderServices() {
  // -- Mid-drag the tiles are being moved by hand: a state update waits until it ends.
  if (drag?.started) return
  const root = $('#services')
  const all = state.services
  const cats = categories(all)
  // -- The search (not while editing: the order is saved from what's on screen, it has to be every tile).
  const q = editing ? '' : norm(query)
  const list = q ? all.filter((s) => [s.name, serviceWhere(s), s.category].some((v) => norm(v).includes(q))) : all
  const key = JSON.stringify([editing, q, !!kdesktop(), list.map((s) => [s.id, s.name, s.kind, s.mode, s.slug, s.url, s.icon, catOf(s, cats), favKey(s), hasProgram(s)])])
  if (key === tilesKey) {
    for (const s of list) {
      const tile = root.querySelector(`a.tile[data-id="${s.id}"]`)
      if (!tile) continue
      tile.className = tileClass(s) + (tile.classList.contains('first') ? ' first' : '')
      const busy = busyText(s)
      const line = tile.querySelector('.tile-busy')
      if (line.textContent !== busy) line.textContent = busy
      line.hidden = !busy
      retryFavicon(s, tile)
    }
    return
  }
  tilesKey = key
  favRetried.clear()
  let n = 0
  const sections = []
  // -- First the services without a category, at the top and with no title; then each category, as in KobaWeb.
  for (const cat of ['', ...cats]) {
    const items = list.filter((s) => catOf(s, cats) === cat)
    if (!items.length && !(editing && cat === '')) continue
    const ci = cats.indexOf(cat)
    // -- Foldable outside edit mode and without a search (a search shows everything that matches).
    const fold = !!cat && !editing && !q
    const closed = fold && collapsed.has(cat)
    let head = ''
    if (fold) {
      head = `<h2 class="cat-title foldable" data-fold role="button" tabindex="0" aria-expanded="${!closed}"><span class="cat-name">${esc(cat)}</span><span class="cat-count">${items.length}</span><span class="cat-chev">${icon('down')}</span></h2>`
    } else if (cat) {
      const move = editing && cats.length > 1 ? `<span class="cat-move">
          <button type="button" data-cat-move="-1" aria-label="${t('Subir categoría')}" title="${t('Subir categoría')}"${ci === 0 ? ' disabled' : ''}>${icon('up')}</button>
          <button type="button" data-cat-move="1" aria-label="${t('Bajar categoría')}" title="${t('Bajar categoría')}"${ci === cats.length - 1 ? ' disabled' : ''}>${icon('down')}</button>
        </span>` : ''
      head = `<h2 class="cat-title"><span class="cat-name"${editing ? ` contenteditable="plaintext-only" spellcheck="false" title="${t('Clic para renombrar')}"` : ''}>${esc(cat)}</span><span class="cat-count">${items.length}</span>${move}</h2>`
    } else if (editing && cats.length) {
      head = `<h2 class="cat-title muted"><span>${t('Sin categoría')}</span></h2>`
    }
    const tiles = items.map((s) => tileHTML(s, n++))
    if (editing) {
      tiles.push(`<button class="tile add" type="button" data-add data-cat="${esc(cat)}" style="--n:${n++}"><span class="tile-icon">${icon('plus')}</span><span class="tile-label">${t('Añadir servicio')}</span></button>`)
      if (cat === '' && !kdesktop()) {
        tiles.push(`<button class="tile add" type="button" data-add-kd style="--n:${n++}"><span class="tile-icon"><img class="app" src="icons/kdesktop.png" alt=""></span><span class="tile-label">${t('Añadir K-Desktop')}</span></button>`)
      }
    }
    sections.push(`<section class="cat${closed ? ' closed' : ''}" data-cat="${esc(cat)}">${head}<div class="cat-body"><div class="grid services">${tiles.join('')}</div></div></section>`)
  }
  root.innerHTML = sections.join('')
  // -- With a search, the first result is the one Enter opens.
  if (q) root.querySelector('a.tile[data-id]')?.classList.add('first')
  armFavicons(root)
  const empty = $('#empty')
  empty.hidden = list.length > 0 || editing
  if (!empty.hidden) empty.textContent = q ? t('Nada coincide con «{0}».', query.trim()) : t('Todavía no hay servicios. Pulsa el lápiz para añadir uno.')
}

// ── layout: order, categories, dragging ─────────────────────────────

/** Saves the order and categories of the tiles as they are in `next` (shown at once, then confirmed by the server). */
async function saveLayout(next, okText = '') {
  const prev = state.services
  state = { ...state, services: next }
  render()
  try {
    await api('api/services/order', { method: 'POST', body: { items: next.map((s) => ({ id: s.id, category: s.category ?? '' })) } })
    if (okText) toast('ok', okText)
  } catch (err) {
    state = { ...state, services: prev }
    render()
    toast('error', t('No se pudo guardar'), err.message)
  }
}

/** A category up or down: the tiles are reordered in blocks (no category first, then each category in the new order). */
function moveCategory(cat, dir) {
  const cats = categories()
  const i = cats.indexOf(cat), j = i + dir
  if (i < 0 || j < 0 || j >= cats.length) return
  ;[cats[i], cats[j]] = [cats[j], cats[i]]
  const list = state.services
  saveLayout([...list.filter((s) => !catOf(s)), ...cats.flatMap((c) => list.filter((s) => catOf(s) === c))])
}

function renameCategory(old, name) {
  name = String(name).trim().replace(/\s+/g, ' ').slice(0, 40)
  if (!name || name === old) return render()
  // -- The same name as another one (but for upper case): they merge.
  name = categories().find((c) => c !== old && norm(c) === norm(name)) ?? name
  if (collapsed.delete(old)) { collapsed.add(name); saveCollapsed() }
  saveLayout(state.services.map((s) => (catOf(s) === old ? { ...s, category: name } : s)), t('Categoría renombrada'))
}

/** Folds or unfolds a category in place (no re-render) and remembers it. */
function toggleFold(sec) {
  const cat = sec.dataset.cat
  const closed = !sec.classList.contains('closed')
  if (closed) collapsed.add(cat)
  else collapsed.delete(cat)
  saveCollapsed()
  // -- Clipped only while it moves, so the tiles' hover shadow isn't cut the rest of the time.
  sec.classList.add('folding')
  clearTimeout(sec._fold)
  sec._fold = setTimeout(() => sec.classList.remove('folding'), 350)
  sec.classList.toggle('closed', closed)
  sec.querySelector('.cat-title').setAttribute('aria-expanded', String(!closed))
}

/** The order and category each tile has on the screen right now. */
function placedOnScreen() {
  return [...document.querySelectorAll('#services .tile-wrap[data-id]')].map((w) => ({ id: w.dataset.id, category: w.closest('.cat')?.dataset.cat ?? '' }))
}

let drag = null
let dragEndedAt = 0

function dragStart(x, y) {
  const { wrap } = drag
  const r = wrap.getBoundingClientRect()
  const ghost = wrap.cloneNode(true)
  ghost.className = 'tile-wrap drag-ghost'
  ghost.style.width = `${r.width}px`
  ghost.style.height = `${r.height}px`
  document.body.append(ghost)
  drag = { ...drag, started: true, ghost, dx: x - r.left, dy: y - r.top, home: wrap.parentElement, spacer: null }
  wrap.classList.add('dragging')
  document.body.classList.add('is-dragging')
  navigator.vibrate?.(10)
  dragMove(x, y)
}

function dragMove(x, y) {
  const { ghost, wrap } = drag
  ghost.style.transform = `translate(${x - drag.dx}px, ${y - drag.dy}px) scale(1.06)`
  const under = document.elementFromPoint(x, y)
  const section = under?.closest('#services .cat')
  if (!section) return
  const grid = section.querySelector('.grid')
  // -- Where it goes: before the first tile of that category that comes after the pointer (reading order), or at
  // -- its end (before its «Añadir»). The tile being dragged doesn't count.
  const items = [...grid.querySelectorAll('.tile-wrap[data-id]:not(.dragging)')]
  const before = items.find((c) => {
    const r = c.getBoundingClientRect()
    return y < r.top || (y <= r.bottom && x < r.left + r.width / 2)
  }) ?? grid.querySelector('.tile.add')
  if (wrap.parentElement !== grid || wrap.nextElementSibling !== before) {
    // -- Out of its own category, it leaves a gap there of its size: that category doesn't shrink, so nothing below
    // -- moves under the pointer (that's what made it jump). Back home, the gap goes.
    if (grid !== drag.home && !drag.spacer) {
      drag.spacer = document.createElement('div')
      drag.spacer.className = 'tile-wrap drag-spacer'
      drag.home.insertBefore(drag.spacer, wrap)
    } else if (grid === drag.home && drag.spacer) {
      drag.spacer.remove()
      drag.spacer = null
    }
    grid.insertBefore(wrap, before)
  }
  // -- Near the top or the bottom of the window: it scrolls.
  const edge = 70
  if (y < edge) scrollBy(0, -12)
  else if (y > innerHeight - edge) scrollBy(0, 12)
}

function dragEnd(cancelled = false) {
  const d = drag
  drag = null
  if (!d) return
  clearTimeout(d.timer)
  if (!d.started) return
  dragEndedAt = Date.now()
  d.ghost.remove()
  d.spacer?.remove()
  d.wrap.classList.remove('dragging')
  document.body.classList.remove('is-dragging')
  // -- The tiles were moved by hand: drawn again from the state (with the new layout, or as they were).
  tilesKey = ''
  if (cancelled) return render()
  const placed = placedOnScreen()
  const sig = (arr) => arr.map((p) => `${p.id}|${p.category}`).join()
  if (sig(placed) === sig(state.services.map((s) => ({ id: s.id, category: catOf(s) })))) return render()
  const byId = new Map(state.services.map((s) => [s.id, s]))
  saveLayout(placed.map((p) => ({ ...byId.get(p.id), category: p.category })).filter((s) => s.id))
}

// -- Mouse: dragging starts after a few pixels. Finger: hold a moment, then drag (a quick swipe still scrolls).
document.addEventListener('pointerdown', (e) => {
  if (!editing || e.pointerType === 'touch' || e.button !== 0) return
  const wrap = e.target.closest('#services .tile-wrap[data-id]')
  if (!wrap) return
  drag = { wrap, x0: e.clientX, y0: e.clientY, started: false }
})
document.addEventListener('pointermove', (e) => {
  if (!drag || e.pointerType === 'touch') return
  if (!drag.started) {
    if (Math.hypot(e.clientX - drag.x0, e.clientY - drag.y0) > 6) dragStart(e.clientX, e.clientY)
  } else {
    dragMove(e.clientX, e.clientY)
  }
})
document.addEventListener('pointerup', (e) => e.pointerType !== 'touch' && dragEnd())
document.addEventListener('touchstart', (e) => {
  if (!editing || e.touches.length !== 1) return
  const wrap = e.target.closest('#services .tile-wrap[data-id]')
  if (!wrap) return
  const t = e.touches[0]
  drag = { wrap, x0: t.clientX, y0: t.clientY, started: false, timer: setTimeout(() => drag && dragStart(drag.x0, drag.y0), 300) }
}, { passive: true })
document.addEventListener('touchmove', (e) => {
  if (!drag) return
  const t = e.touches[0]
  if (!drag.started) {
    // -- It moved before the hold: it's a scroll, not a drag.
    if (Math.hypot(t.clientX - drag.x0, t.clientY - drag.y0) > 10) { clearTimeout(drag.timer); drag = null }
    return
  }
  e.preventDefault()
  dragMove(t.clientX, t.clientY)
}, { passive: false })
document.addEventListener('touchend', () => dragEnd())
document.addEventListener('touchcancel', () => dragEnd(true))
// -- The browser's own dragging (of a link or its icon image) would steal the pointer: never on the tiles.
document.addEventListener('dragstart', (e) => e.target.closest?.('#services') && e.preventDefault())
addEventListener('keydown', (e) => e.key === 'Escape' && drag?.started && dragEnd(true))

// -- Categories in edit mode: renamed by clicking their name, moved with their arrows.
document.addEventListener('keydown', (e) => {
  const el = e.target.closest?.('#services .cat-name[contenteditable]')
  if (!el) return
  if (e.key === 'Enter') { e.preventDefault(); el.blur() }
  if (e.key === 'Escape') { el.textContent = el.closest('.cat').dataset.cat; el.blur() }
})
document.addEventListener('focusout', (e) => {
  const el = e.target.closest?.('#services .cat-name[contenteditable]')
  if (el && editing) renameCategory(el.closest('.cat').dataset.cat, el.textContent)
})
document.addEventListener('click', (e) => {
  const b = e.target.closest('#services [data-cat-move]')
  if (b) moveCategory(b.closest('.cat').dataset.cat, Number(b.dataset.catMove))
  const f = e.target.closest('#services [data-fold]')
  if (f && !editing) toggleFold(f.closest('.cat'))
})
document.addEventListener('keydown', (e) => {
  if ((e.key === 'Enter' || e.key === ' ') && e.target.matches?.('#services [data-fold]')) {
    e.preventDefault()
    toggleFold(e.target.closest('.cat'))
  }
})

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
    if (prev.pc.waking && !next.pc.waking && next.pc.online) toast('ok', t('PC encendido'), t('Ya responde por WireGuard'))
    if (!prev.pc.wakeTimedOut && next.pc.wakeTimedOut) toast('error', t('El PC no ha respondido'), t('¿Está activado Wake-on-LAN en su tarjeta de red?'))
    if (prev.rpi.online && !next.rpi.online) toast('warning', t('Raspberry sin conexión'), t('No se podrá encender el PC desde fuera'))
  }
  render()
}

function connect() {
  const conn = $('#conn')
  const events = new EventSource('api/events')
  events.addEventListener('state', (e) => {
    conn.hidden = true
    applyState({ ...JSON.parse(e.data) })
  })
  events.addEventListener('notice', (e) => {
    const n = JSON.parse(e.data)
    toast(n.kind, n.title, n.text)
  })
  events.onerror = async () => {
    conn.hidden = false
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
    if (r.already) toast('ok', t('El PC ya está encendido'))
    else toast('info', t('Encendiendo el PC'), t('La Raspberry ha enviado el paquete mágico'))
  } catch (err) {
    toast('error', t('No se pudo encender'), err.message)
  }
}

// ── a service's program (K-Desktop commands) ────────────────────────

async function program(s, what) {
  try {
    const r = await api(`api/services/${s.id}/${what}`, { method: 'POST', body: {} })
    if (r.status === 'waiting') toast('info', state.pc.online ? t('Esperando a K-Desktop') : t('Encendiendo el PC'), t('Abriré {0} en cuanto K-Desktop responda', s.name))
    else if (r.status === 'opening') toast('info', t('Abriendo {0}', s.name), t('Se pondrá en verde cuando responda'))
    else if (r.status === 'closing') toast('info', t('Cerrando {0}', s.name))
  } catch (err) {
    toast('error', what === 'open' ? t('No se pudo abrir {0}', s.name) : t('No se pudo cerrar {0}', s.name), err.message)
  }
}

// ── the menu of a tile: right click on a computer, long press on a phone ──

/** What can be done with a service right now. */
function menuItems(s) {
  const pcOff = s.target === 'pc' && !state.pc.online
  const canWake = state.rpi.online
  const paired = !!state.kdesktop?.paired
  const items = []
  if (s.up || !pcOff) items.push({ go: 'web', icon: 'open', label: t('Abrir la web'), sub: serviceWhere(s) })
  if (s.openCmd && !s.up) {
    if (!paired) items.push({ go: 'open', icon: 'play', label: t('Abrir programa'), sub: t('Falta emparejar el hub con K-Desktop'), disabled: true })
    else if (pcOff) items.push({ go: 'open', icon: 'power', label: t('Encender y abrir'), sub: canWake ? t('Enciende el PC y abre el programa') : t('La Raspberry no está conectada'), cls: 'accent', disabled: !canWake })
    else items.push({ go: 'open', icon: 'play', label: t('Abrir programa'), sub: t('Con su comando de K-Desktop'), cls: 'accent' })
  }
  if (s.closeCmd && s.up) {
    items.push({ go: 'close', icon: 'stop', label: t('Cerrar programa'), sub: paired ? t('Con su comando de K-Desktop') : t('Falta emparejar el hub con K-Desktop'), cls: 'danger', disabled: !paired })
  }
  if (pcOff && !s.openCmd) items.push({ go: 'wake', icon: 'power', label: t('Encender el PC'), sub: canWake ? '' : t('La Raspberry no está conectada'), cls: 'accent', disabled: !canWake })
  return items
}

function doMenu(s, go) {
  if (go === 'web') window.open(serviceUrl(s), '_blank', 'noopener')
  else if (go === 'wake') wake()
  else program(s, go)
}

const stateText = (s) => (busyOf(s) ? tileWhere(s) : s.up ? t('En marcha') : s.target === 'pc' && !state.pc.online ? t('El PC está apagado') : t('Cerrado'))

/** Phone: the menu comes up from the bottom. */
function menuSheet(s) {
  const rows = menuItems(s).map((i) => `<button class="row row-button ${i.cls ?? ''}" type="button" data-go="${i.go}" ${i.disabled ? 'disabled' : ''}>
      <span class="row-icon">${icon(i.icon)}</span>
      <span class="row-label">${esc(i.label)}${i.sub ? `<span class="row-sub">${esc(i.sub)}</span>` : ''}</span></button>`)
  const { el, close } = openSheet(`
    <h2>${esc(s.name)}</h2>
    <p>${esc(stateText(s))}</p>
    <div class="group">${rows.join('')}</div>
    <div class="sheet-buttons"><button class="btn" type="button" data-cancel>${t('Cerrar')}</button></div>`)
  $('[data-cancel]', el).onclick = close
  el.querySelectorAll('[data-go]').forEach((b) => b.addEventListener('click', () => {
    close()
    doMenu(s, b.dataset.go)
  }))
}

/** Computer: a small menu where the pointer is. */
let closeCtx = null

function menuAt(s, x, y) {
  closeCtx?.()
  const menu = document.createElement('div')
  menu.className = 'ctx'
  menu.setAttribute('role', 'menu')
  menu.innerHTML = `<div class="ctx-head"><b>${esc(s.name)}</b><span>${esc(stateText(s))}</span></div>` +
    menuItems(s).map((i) => `<button class="ctx-item ${i.cls ?? ''}" type="button" role="menuitem" data-go="${i.go}" ${i.disabled ? 'disabled' : ''}>
      ${icon(i.icon)}<span>${esc(i.label)}</span></button>`).join('')
  document.body.append(menu)
  // -- Next to the pointer, but always inside the window.
  const { width, height } = menu.getBoundingClientRect()
  menu.style.left = `${Math.max(8, Math.min(x, innerWidth - width - 8))}px`
  menu.style.top = `${Math.max(8, Math.min(y, innerHeight - height - 8))}px`

  const close = () => {
    menu.remove()
    document.removeEventListener('pointerdown', outside, true)
    document.removeEventListener('keydown', key)
    removeEventListener('scroll', close, true)
    removeEventListener('resize', close)
    removeEventListener('blur', close)
    closeCtx = null
  }
  const outside = (e) => !menu.contains(e.target) && close()
  const key = (e) => e.key === 'Escape' && close()
  document.addEventListener('pointerdown', outside, true)
  document.addEventListener('keydown', key)
  addEventListener('scroll', close, true)
  addEventListener('resize', close)
  addEventListener('blur', close)
  closeCtx = close
  menu.querySelectorAll('[data-go]').forEach((b) => b.addEventListener('click', () => {
    close()
    doMenu(s, b.dataset.go)
  }))
  menu.querySelector('.ctx-item:not([disabled])')?.focus()
}

// -- Long press on a phone (iOS doesn't send «contextmenu» for it): 500 ms without moving.
let press = null
// -- When a long press opened the menu: the «contextmenu» and the click that come right after are ignored.
let pressOpened = 0
const justPressed = () => Date.now() - pressOpened < 900

document.addEventListener('pointerdown', (e) => {
  if (e.pointerType === 'mouse' || editing) return
  const tile = e.target.closest('.services a.tile[data-id]')
  if (!tile) return
  press = {
    x: e.clientX, y: e.clientY,
    timer: setTimeout(() => {
      const s = state.services.find((x) => x.id === tile.dataset.id)
      if (!s) return
      pressOpened = Date.now()
      press = null
      navigator.vibrate?.(12)
      menuSheet(s)
    }, 500),
  }
})
const cancelPress = () => {
  if (press) clearTimeout(press.timer)
  press = null
}
document.addEventListener('pointerup', cancelPress)
document.addEventListener('pointercancel', cancelPress)
document.addEventListener('pointermove', (e) => {
  if (press && Math.hypot(e.clientX - press.x, e.clientY - press.y) > 10) cancelPress()
})

document.addEventListener('contextmenu', (e) => {
  const tile = e.target.closest('.services a.tile[data-id]')
  if (!tile) return
  // -- Editing: holding a tile is for dragging it, not for the browser's link menu (Android).
  if (editing) return void e.preventDefault()
  e.preventDefault()
  const s = state.services.find((x) => x.id === tile.dataset.id)
  if (!s || justPressed()) return // -- the long press already opened it
  // -- Android sends «contextmenu» on a long press too: a sheet there (once), the small menu with a mouse.
  if (e.pointerType === 'touch' || e.pointerType === 'pen' || e.sourceCapabilities?.firesTouchEvents) {
    cancelPress()
    pressOpened = Date.now()
    menuSheet(s)
  } else {
    menuAt(s, e.clientX, e.clientY)
  }
})

function setEditing(on) {
  if (editing === on) return
  editing = on
  const toggle = $('#editToggle')
  toggle.setAttribute('aria-pressed', String(editing))
  toggle.setAttribute('aria-label', editing ? t('Terminar') : t('Editar servicios'))
  toggle.title = editing ? t('Terminar') : t('Editar')
  // -- Editing shows every tile (the order is saved from the screen): the search is cleared and put away.
  if (editing) setQuery('')
  $('#finder').hidden = editing
  render()
}

// ── search (as in KobaWeb: typing anywhere searches, Enter opens the first one, Escape clears) ──

function setQuery(v) {
  $('#search').value = v
  query = v
  $('#searchClear').hidden = !v
  if (state) renderServices()
}
$('#search').addEventListener('input', (e) => setQuery(e.target.value))
$('#search').addEventListener('keydown', (e) => {
  if (e.key === 'Enter') {
    const first = $('#services a.tile[data-id]')
    if (first) { e.preventDefault(); first.click() }
  }
  if (e.key === 'Escape') { setQuery(''); e.target.blur() }
})
$('#searchClear').addEventListener('click', (e) => { e.preventDefault(); setQuery(''); $('#search').focus() })
document.addEventListener('keydown', (e) => {
  const a = document.activeElement
  if (editing || e.ctrlKey || e.metaKey || e.altKey || /^(INPUT|TEXTAREA|SELECT)$/.test(a?.tagName) || a?.isContentEditable) return
  if (document.querySelector('.sheet-back, .ctx')) return
  if (e.key.length === 1 && e.key !== ' ') $('#search').focus()
})

// -- Each tile's light follows the pointer.
document.addEventListener('pointermove', (e) => {
  const t = e.target.closest?.('.services .tile')
  if (!t || e.pointerType === 'touch') return
  const r = t.getBoundingClientRect()
  t.style.setProperty('--mx', `${e.clientX - r.left}px`)
  t.style.setProperty('--my', `${e.clientY - r.top}px`)
})

// -- Edit mode ends with a click anywhere that isn't the services, their tools, an open sheet or menu, or Escape.
document.addEventListener('click', (e) => {
  if (editing && e.target.isConnected && !e.target.closest('#services, #editTools, #editToggle, #langSw, .sheet-back, .ctx, .toasts')) setEditing(false)
})
document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape' && editing && !document.querySelector('.sheet-back, .ctx')) setEditing(false)
})

document.addEventListener('click', (e) => {
  // -- The click that ends a long press doesn't open the link.
  // -- The click that ends a long press or a drag doesn't open the link.
  if ((justPressed() || Date.now() - dragEndedAt < 400) && e.target.closest('.services a.tile')) return void e.preventDefault()
  const t = e.target.closest('[data-wake], [data-add], [data-add-kd], .services a.tile')
  if (!t) return
  if (t.matches('[data-wake]')) return void wake()
  if (t.matches('[data-add]')) return void editService(null, { ...NEW_DEFAULTS, category: t.dataset.cat ?? '' })
  if (t.matches('[data-add-kd]')) return void editService(null, KDESKTOP_DEFAULTS)
  const s = state.services.find((x) => x.id === t.dataset.id)
  if (!s) return
  if (editing) {
    e.preventDefault()
    return void editService(s)
  }
  const busy = busyOf(s)
  if (busy) {
    e.preventDefault()
    return void toast('info', s.name, tileWhere(s))
  }
  if (s.up) return // -- the link opens the web
  // -- Closed or on a PC that is off: the menu, with what can be done.
  if (s.openCmd || (s.target === 'pc' && !state.pc.online)) {
    e.preventDefault()
    const mouse = e.pointerType ? e.pointerType === 'mouse' : matchMedia('(hover: hover)').matches
    if (mouse) menuAt(s, e.clientX, e.clientY)
    else menuSheet(s)
  }
})

// ── editor ──────────────────────────────────────────────────────────

const KDESKTOP_DEFAULTS = {
  name: 'K-Desktop', kind: 'kdesktop', target: 'pc', host: '', port: 2502, tls: false,
  mode: 'path', slug: 'kdesktop', strip: false, auth: false, open: [],
  startPath: '', openWs: false, stream: false, compress: false, manual: false, caddy: '', icon: '', category: '',
}
const NEW_DEFAULTS = {
  name: '', kind: 'web', url: '', target: 'pc', host: '', port: '', tls: false,
  mode: 'subdomain', slug: '', strip: false, auth: true, open: [], openCmd: '', closeCmd: '', icon: '', category: '',
  startPath: '', openWs: false, stream: false, compress: false, manual: false,
}

function seg(name, options, value) {
  return `<div class="seg" data-seg="${name}">${options.map(([v, label]) =>
    `<button type="button" data-value="${v}" class="${v === value ? 'active' : ''}">${label}</button>`).join('')}</div>`
}

function switchRow(name, title, text, checked) {
  return `<label class="switch-row" data-row="${name}"><div><b>${title}</b><small>${text}</small></div>
    <input class="switch" type="checkbox" name="${name}" ${checked ? 'checked' : ''}></label>`
}

/** Fills the two command lists from K-Desktop; what was saved stays selectable even if the list can't be read. */
async function fillCommands(el, s) {
  const note = $('[data-prog-note]', el)
  const selects = [['openCmd', s.openCmd], ['closeCmd', s.closeCmd]].map(([name, value]) => [$(`select[name="${name}"]`, el), value])
  const fill = (commands, missing) => {
    for (const [select, value] of selects) {
      const options = [`<option value="">${t('— Ninguno —')}</option>`, ...commands.map((c) => `<option value="${esc(c.id)}">${esc(c.name)}</option>`)]
      if (value && !commands.some((c) => c.id === value)) options.push(`<option value="${esc(value)}">${esc(missing)}</option>`)
      select.innerHTML = options.join('')
      select.value = value || ''
    }
  }
  fill([], t('Comando guardado'))
  if (!state.kdesktop?.paired) {
    note.textContent = t('Empareja el hub con K-Desktop (botón «K-Desktop» en modo edición) para elegir sus comandos.')
    selects.forEach(([select]) => (select.disabled = true))
    return
  }
  note.textContent = t('Cargando los comandos de K-Desktop…')
  try {
    const { commands } = await api('api/kdesktop/commands')
    fill(commands, t('Comando que ya no existe en K-Desktop'))
    note.textContent = t('Créalos en K-Desktop (abrir el programa, cerrarlo) y elígelos aquí. Opcional.')
  } catch (err) {
    note.textContent = t('No se pueden leer los comandos ahora ({0}). Se conservan los que ya tenía.', err.message)
  }
}

function editService(existing, defaults = NEW_DEFAULTS) {
  const s = { ...defaults, ...(existing ?? {}) }
  const host = location.hostname
  const isKd = s.kind === 'kdesktop'
  // -- '' = automatic (the service's favicon, or the initials); 'icons/…' = a custom one already saved on the VPS.
  let dlgIcon = s.icon ?? ''

  const { el, close } = openSheet(`
    <h2>${existing ? t('Editar {0}', esc(s.name)) : isKd ? t('Añadir K-Desktop') : t('Añadir servicio')}</h2>
    ${isKd ? `<div class="note">${t('En K-Desktop: <b>Ajustes → Web</b>, activa el acceso desde Internet y pon como dirección pública <b class="kd-url"></b>. Su emparejamiento ya protege el acceso: con Authelia delante, la app de Android no podría entrar.')}</div>` : ''}
    <form novalidate autocomplete="off">
      <label class="field" data-field="name"><span>${t('Nombre')}</span><input name="name" maxlength="40" value="${esc(s.name)}" placeholder="Navidrome" required></label>

      <div class="field" data-field="icon"><span>${t('Icono')}</span>
        <div class="icon-pick">
          <span class="tile-icon icon-preview" data-icon-preview></span>
          <div class="icon-modes">
            <div class="chips">
              <button type="button" class="chip" data-icon-mode="auto">${icon('wand')}${t('Automático')}</button>
              <button type="button" class="chip" data-icon-mode="upload">${icon('upload')}${t('Subir imagen')}</button>
              <button type="button" class="chip" data-icon-mode="url">${icon('link')}${t('Desde URL')}</button>
            </div>
            <small class="hint" data-icon-hint></small>
          </div>
        </div>
        <div class="icon-url" data-icon-url hidden>
          <input name="iconUrl" placeholder="https://…/logo.png" spellcheck="false" autocapitalize="off" inputmode="url">
          <button class="btn small" type="button" data-icon-url-use>${t('Usar')}</button>
        </div>
        <input type="file" accept="image/*" data-icon-file hidden>
      </div>

      <label class="field" data-field="category"><span>${t('Categoría')}</span>
        <input name="category" maxlength="40" value="${esc(s.category ?? '')}" placeholder="${t('Opcional: elige una o escribe una nueva')}" autocomplete="off">
      </label>

      ${isKd ? '' : `<div class="field" data-field="kind"><span>${t('Qué es')}</span>${seg('kind', [['web', t('Servicio')], ['link', t('Enlace')]], s.kind === 'link' ? 'link' : 'web')}
        <small class="hint" data-hint="link">${t('Solo una baldosa que abre esa web. No toca Caddy: para lo que ya tiene su propio bloque (Gitea, Vaultwarden…) o webs de fuera.')}</small></div>`}

      <label class="field" data-field="url" ${s.kind === 'link' ? '' : 'hidden'}><span>${t('Dirección')}</span>
        <input name="url" value="${esc(s.url ?? '')}" placeholder="https://gitea.${esc(host)}" spellcheck="false" autocapitalize="off" inputmode="url"></label>

      <div data-web>
      <div class="field" data-field="target"><span>${t('Dónde está')}</span>${seg('target', [['pc', 'PC'], ['rpi', 'Raspberry'], ['host', t('Otro')]], s.target)}</div>

      <div class="field-row">
        <label class="field" data-field="host" ${s.target === 'host' ? '' : 'hidden'}><span>${t('Contenedor o dirección')}</span><input name="host" value="${esc(s.host)}" placeholder="navidrome" spellcheck="false" autocapitalize="off"></label>
        <label class="field port" data-field="port"><span>${t('Puerto')}</span><input name="port" type="number" min="1" max="65535" inputmode="numeric" value="${esc(s.port)}" placeholder="4533" required></label>
      </div>

      <div class="field" data-field="mode"><span>${t('Cómo se entra')}</span>${seg('mode', [['subdomain', t('Subdominio')], ['path', t('Ruta')]], s.mode)}</div>

      <div class="field" data-field="slug">
        <div class="affix">
          <em data-pre>${esc(host)}/</em><input name="slug" value="${esc(s.slug)}" placeholder="navidrome" spellcheck="false" autocapitalize="off"><em data-post>.${esc(host)}</em>
        </div>
        <small class="hint" data-hint="deep" hidden></small>
        <small class="hint" data-hint="path">${t('Solo si la app admite una ruta base; si no, usa subdominio.')}</small>
      </div>

      ${switchRow('strip', t('Quitar la ruta al pasarla a la app'), t('Para apps sin opción de ruta base. Puede que no funcione si la app usa enlaces absolutos.'), s.strip)}

      <details class="adv" data-group="access">
        <summary><span>${t('Conexión y acceso')}</span><em data-access-sum></em></summary>
        ${switchRow('tls', t('El servicio usa HTTPS'), t('Con su propio certificado (Sunshine, por ejemplo). No se comprueba.'), s.tls)}
        ${switchRow('auth', t('Pedir Authelia'), t('Inicio de sesión antes de entrar.'), s.auth)}
        <label class="field" data-field="open" ${s.auth ? '' : 'hidden'}><span>${t('Rutas sin Authelia (opcional)')}</span>
          <input name="open" value="${esc(s.open.join(', '))}" placeholder="/rest/*" spellcheck="false" autocapitalize="off">
          <small class="hint">${t('Separadas por comas, dentro del servicio. Ej. <code>/rest/*</code> para las apps de móvil de Navidrome.')}</small>
        </label>
      </details>

      <details class="adv" ${s.startPath || s.openWs || s.stream || s.compress || s.manual ? 'open' : ''}>
        <summary><span>${t('Opciones avanzadas')}</span></summary>
        <label class="field" data-field="startPath"><span>${t('Ruta de inicio (opcional)')}</span>
          <input name="startPath" value="${esc(s.startPath ?? '')}" placeholder="/ui/" spellcheck="false" autocapitalize="off">
          <small class="hint">${t('Si la app no empieza en «/»: su raíz te lleva ahí (llama-swap <code>/ui/</code>, mcpo <code>/docs/</code>, kokoro <code>/web/</code>).')}</small>
        </label>
        ${switchRow('openWs', t('WebSockets sin Authelia'), t('Para apps que abren conexiones en directo sin la sesión (ComfyUI y su progreso).'), s.openWs)}
        ${switchRow('stream', t('Sin búfer'), t('Las respuestas salen según llegan (<code>flush_interval -1</code>): ComfyUI, chats de IA.'), s.stream)}
        ${switchRow('compress', t('Comprimir'), t('Respuestas comprimidas (<code>encode zstd gzip</code>).'), s.compress)}
        ${switchRow('manual', t('Caddy a mano'), t('Escribes tú lo que va dentro de su bloque de Caddy, para lo que estas opciones no cubren. Empieza con lo que el hub pondría.'), s.manual)}
        <label class="field" data-field="caddy" ${s.manual ? '' : 'hidden'}>
          <span>${t('Bloque de Caddy')}</span>
          <textarea name="caddy" rows="12" spellcheck="false" autocapitalize="off" autocomplete="off">${esc(s.caddy ?? '')}</textarea>
          <small class="hint" data-caddy-hint></small>
        </label>
      </details>

      ${isKd ? '' : `
      <details class="adv" data-group="prog" ${s.openCmd || s.closeCmd ? 'open' : ''}>
        <summary><span>${t('Programa en el PC')}</span></summary>
        <p class="hint" data-prog-note></p>
        <label class="field" data-field="openCmd"><span>${t('Comando para abrir')}</span><select name="openCmd"><option value="">${t('— Ninguno —')}</option></select></label>
        <label class="field" data-field="closeCmd"><span>${t('Comando para cerrar')}</span><select name="closeCmd"><option value="">${t('— Ninguno —')}</option></select></label>
      </details>`}
      </div>

      <p class="form-error" role="alert"></p>
      <div class="sheet-buttons">
        ${existing ? `<button class="btn-text danger" type="button" data-delete>${t('Quitar servicio')}</button><span class="grow"></span>` : ''}
        <button class="btn" type="button" data-cancel>${t('Cancelar')}</button>
        <button class="btn primary" type="submit">${existing ? t('Guardar') : t('Añadir')}</button>
      </div>
    </form>`, { keepOpen: true })

  const form = $('form', el)
  const F = new Proxy({}, { get: (_, key) => form.elements.namedItem(key) })
  combo(F.category, categories())
  const values = { kind: s.kind, target: s.target, mode: s.mode }

  const sync = () => {
    const link = values.kind === 'link'
    $('[data-web]', el).hidden = link
    $('[data-field="url"]', el).hidden = !link
    const linkHint = $('[data-hint="link"]', el)
    if (linkHint) linkHint.hidden = !link
    $('[data-field="host"]', el).hidden = values.target !== 'host'
    const path = values.mode === 'path'
    $('[data-pre]', el).hidden = !path
    $('[data-post]', el).hidden = path
    $('[data-hint="path"]', el).hidden = !path
    // -- A subdomain with several parts (gitea.pc): the DNS wildcard covers only one level, so it needs its own record.
    const sub = F.slug.value.trim().toLowerCase()
    const deep = sub.includes('.')
    const deepHint = $('[data-hint="deep"]', el)
    deepHint.hidden = path || !deep
    if (deep) {
      const parent = sub.slice(sub.indexOf('.') + 1)
      deepHint.innerHTML = t('Necesita su propio registro DNS: <code>{0}</code> o <code>*.{1}</code>.', esc(sub), esc(parent))
    }
    // -- The access group, folded, says in its title what's on.
    const accessSum = $('[data-access-sum]', el)
    if (accessSum) accessSum.textContent = F.manual.checked ? t('Caddy a mano') : [F.auth.checked ? 'Authelia' : t('Sin Authelia'), F.tls.checked ? 'HTTPS' : ''].filter(Boolean).join(' · ')
    $('[data-row="strip"]', el).hidden = !path
    // -- Written by hand: the options that build the block don't apply (the port still tells whether it's up).
    const manual = F.manual.checked
    $('[data-field="open"]', el).hidden = manual || !F.auth.checked
    $('[data-row="openWs"]', el).hidden = manual || !F.auth.checked
    for (const name of ['tls', 'auth', 'openWs', 'stream', 'compress']) if (manual) $(`[data-row="${name}"]`, el).hidden = true
    if (!manual) for (const name of ['tls', 'auth', 'stream', 'compress']) $(`[data-row="${name}"]`, el).hidden = false
    $('[data-row="strip"]', el).hidden = manual || !path
    $('[data-field="startPath"]', el).hidden = manual
    $('[data-field="caddy"]', el).hidden = !manual
    $('[data-group="access"]', el).hidden = manual
    const where = path ? `handle /${F.slug.value.trim() || t('ruta')}/* { … }` : `${F.slug.value.trim() || t('subdominio')}.${location.hostname} { … }`
    $('[data-caddy-hint]', el).innerHTML = path
      ? t('Va tal cual dentro de <code>{0}</code>. <code>import authelia</code> pide la sesión. Si Caddy no lo acepta, no se guarda y verás por qué.', esc(where))
      : t('Va tal cual dentro de <code>{0}</code>. <code>import authelia</code> pide la sesión; <code>import security_headers</code>, las cabeceras de seguridad. Si Caddy no lo acepta, no se guarda y verás por qué.', esc(where))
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
  F.tls.addEventListener('change', sync)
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
  if (!isKd) fillCommands(el, s)

  // ── its icon ──
  const iconPreview = () => {
    const box = $('[data-icon-preview]', el)
    const draft = { ...s, id: existing?.id, name: F.name.value.trim() || s.name || '?', icon: dlgIcon, kind: values.kind, url: F.url.value }
    box.className = 'tile-icon icon-preview'
    box.style.setProperty('--h', hue(draft.name))
    box.innerHTML = iconHTML(draft)
    armFavicons(box)
    const urlOpen = !$('[data-icon-url]', el).hidden
    const mode = urlOpen ? 'url' : dlgIcon ? 'upload' : 'auto'
    el.querySelectorAll('[data-icon-mode]').forEach((c) => c.classList.toggle('on', c.dataset.iconMode === mode))
    $('[data-icon-hint]', el).innerHTML = dlgIcon
      ? `${t('Icono propio, guardado en el VPS.')} <button type="button" class="link" data-icon-mode="auto">${t('Quitar y usar el automático')}</button>`
      : isKd && values.kind !== 'link' ? t('El de K-Desktop.')
      : existing ? t('El de la web del servicio, guardado en el VPS (sigue ahí aunque el servicio esté caído). Si no tiene, las iniciales.')
      : t('El de la web del servicio: se busca al guardar. Si no tiene, las iniciales.')
  }
  const useIcon = async (payload) => {
    const pick = $('.icon-pick', el)
    pick.classList.add('busy')
    try {
      dlgIcon = (await api('api/icons', { method: 'POST', body: payload })).icon
      $('[data-icon-url]', el).hidden = true
      $('.form-error', el).textContent = ''
    } catch (err) {
      fail(err)
    } finally {
      pick.classList.remove('busy')
      iconPreview()
    }
  }
  /** A bitmap → 128×128 PNG (small, and the same size as every icon); an SVG as it is. */
  const imageToDataUrl = (file) => new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onerror = () => reject(new Error(t('No se pudo leer el archivo')))
    reader.onload = () => {
      if (file.type === 'image/svg+xml') return resolve(reader.result)
      const img = new Image()
      img.onerror = () => reject(new Error(t('Formato de imagen no soportado')))
      img.onload = () => {
        const n = 128, c = document.createElement('canvas')
        c.width = c.height = n
        const k = Math.min(n / img.width, n / img.height)
        c.getContext('2d').drawImage(img, (n - img.width * k) / 2, (n - img.height * k) / 2, img.width * k, img.height * k)
        resolve(c.toDataURL('image/png'))
      }
      img.src = reader.result
    }
    reader.readAsDataURL(file)
  })
  const useFile = async (file) => {
    if (!file?.type.startsWith('image/')) return fail(new Error(t('Eso no es una imagen')))
    try {
      await useIcon({ data: await imageToDataUrl(file) })
    } catch (err) {
      fail(err)
    }
  }
  el.addEventListener('click', (e) => {
    const chip = e.target.closest('[data-icon-mode]')
    if (!chip) return
    const mode = chip.dataset.iconMode
    if (mode === 'auto') {
      dlgIcon = ''
      $('[data-icon-url]', el).hidden = true
    } else if (mode === 'upload') {
      $('[data-icon-url]', el).hidden = true
      $('[data-icon-file]', el).click()
    } else {
      $('[data-icon-url]', el).hidden = false
      setTimeout(() => F.iconUrl.focus(), 50)
    }
    iconPreview()
  })
  $('[data-icon-file]', el).addEventListener('change', (e) => {
    const f = e.target.files[0]
    e.target.value = ''
    if (f) useFile(f)
  })
  const fromUrl = () => {
    const u = F.iconUrl.value.trim()
    if (u) useIcon({ url: /^https?:\/\//i.test(u) ? u : `https://${u}` })
  }
  $('[data-icon-url-use]', el).addEventListener('click', fromUrl)
  F.iconUrl.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') { e.preventDefault(); fromUrl() }
  })
  // -- An image pasted (Ctrl+V) while the editor is open: that's the icon.
  el.addEventListener('paste', (e) => {
    const item = [...(e.clipboardData?.items ?? [])].find((i) => i.type.startsWith('image/'))
    if (item) { e.preventDefault(); useFile(item.getAsFile()) }
  })
  let previewTimer = 0
  const schedulePreview = () => { clearTimeout(previewTimer); previewTimer = setTimeout(iconPreview, 300) }
  F.name.addEventListener('input', schedulePreview)
  F.url.addEventListener('input', schedulePreview)
  el.querySelectorAll('[data-seg="kind"] button').forEach((b) => b.addEventListener('click', iconPreview))
  iconPreview()

  $('[data-cancel]', el).onclick = close

  // -- What the form says, for saving and for the starting point of a hand-written block.
  const formBody = () => ({
    id: existing?.id,
    name: F.name.value,
    kind: values.kind,
    url: F.url.value,
    target: values.target,
    host: F.host.value,
    port: Number(F.port.value),
    tls: F.tls.checked,
    mode: values.mode,
    slug: F.slug.value,
    strip: F.strip.checked,
    auth: F.auth.checked,
    open: F.open.value,
    startPath: F.startPath.value,
    openWs: F.openWs.checked,
    stream: F.stream.checked,
    compress: F.compress.checked,
    manual: F.manual.checked,
    caddy: F.caddy.value,
    icon: dlgIcon,
    // -- «juegos» when «Juegos» already exists: the existing one.
    category: categories().find((c) => norm(c) === norm(F.category.value)) ?? F.category.value,
    openCmd: F.openCmd?.value ?? '',
    closeCmd: F.closeCmd?.value ?? '',
  })

  // -- Switching to «a mano» starts from what the hub would write with the options set so far.
  F.manual.addEventListener('change', async () => {
    sync()
    if (!F.manual.checked || F.caddy.value.trim()) return
    try {
      const { caddy } = await api('api/services/preview', { method: 'POST', body: formBody() })
      F.caddy.value = caddy
      $('.form-error', el).textContent = ''
    } catch (err) {
      fail(new Error(t('Para empezar desde lo que generaría el hub, completa antes lo de arriba: {0}', err.message)))
    }
  })

  const fail = (err) => {
    el.querySelectorAll('.field.error').forEach((f) => f.classList.remove('error'))
    $('.form-error', el).textContent = err.message
    const field = err.field && $(`[data-field="${err.field}"]`, el)
    if (field) {
      field.closest('details')?.setAttribute('open', '') // -- inside a folded group: unfold it
      field.classList.add('error')
      field.querySelector('input')?.focus()
    }
  }

  form.addEventListener('submit', async (e) => {
    e.preventDefault()
    const submit = $('button[type="submit"]', form)
    submit.disabled = true
    const body = formBody()
    try {
      if (existing) await api(`api/services/${existing.id}`, { method: 'PUT', body })
      else await api('api/services', { method: 'POST', body })
      close()
      toast('ok', existing ? t('Guardado') : t('{0} añadido', body.name.trim()), body.kind === 'link'
        ? t('Abre {0}', body.url.trim())
        : t('Caddy ya lo sirve en {0}', serviceUrl({ mode: body.mode, slug: body.slug.trim().toLowerCase() })))
    } catch (err) {
      fail(err)
    } finally {
      submit.disabled = false
    }
  })

  $('[data-delete]', el)?.addEventListener('click', async () => {
    close()
    const text = s.kind === 'link' ? t('Solo se quita la baldosa: la web no se toca.') : t('Caddy dejará de servirlo. El servicio en sí no se toca.')
    const yes = await confirmSheet({ title: t('¿Quitar {0}?', s.name), text, ok: t('Quitar'), danger: true })
    if (!yes) return
    try {
      await api(`api/services/${existing.id}`, { method: 'DELETE' })
      toast('ok', t('{0} quitado', s.name))
    } catch (err) {
      toast('error', t('No se pudo quitar'), err.message)
    }
  })

}

// ── edit mode tools ─────────────────────────────────────────────────

async function showWakeLink() {
  let info
  try {
    info = await api('api/wake-link')
  } catch (err) {
    return toast('error', t('No disponible'), err.message)
  }
  if (!info.enabled) {
    return openSheet(`<h2>${t('Encender desde K-Desktop')}</h2><p>${t('Falta <code>WAKE_TOKEN</code> en <code>/etc/projectai/projectai.conf</code>. <code>install.sh</code> lo genera si está vacío.')}</p>
      <div class="sheet-buttons"><button class="btn" type="button" onclick="this.closest('.sheet-back').click()">${t('Cerrar')}</button></div>`)
  }
  const url = `${location.origin}${info.path}`
  const { el, close } = openSheet(`
    <h2>${t('Encender desde K-Desktop')}</h2>
    <p>${t('En K-Desktop: <b>Ajustes → Web → Encender mediante URL</b>. Así la app de Android enciende el PC desde fuera de casa, por la Raspberry.')}</p>
    <div class="kv">
      <div><span>URL</span><code>${esc(url)}<button type="button" data-copy="${esc(url)}">${t('Copiar')}</button></code></div>
      <div><span>${t('Método')}</span><code>POST</code></div>
      <div><span>${t('Cabecera')}</span><code>${esc(info.header)}<button type="button" data-copy="${esc(info.header)}">${t('Copiar')}</button></code></div>
      <div><span>${t('Valor')}</span><code>${esc(info.token)}<button type="button" data-copy="${esc(info.token)}">${t('Copiar')}</button></code></div>
    </div>
    <div class="sheet-buttons"><button class="btn primary" type="button" data-close>${t('Hecho')}</button></div>`)
  $('[data-close]', el).onclick = close
  el.querySelectorAll('[data-copy]').forEach((b) => b.addEventListener('click', async () => {
    try {
      await navigator.clipboard.writeText(b.dataset.copy)
      b.textContent = t('Copiado')
      setTimeout(() => (b.textContent = t('Copiar')), 1500)
    } catch {
      toast('warning', t('No se pudo copiar'), t('Selecciónalo y cópialo a mano'))
    }
  }))
}

// ── Accesos: who can use the mail API (projectai-mailapi) ───────────
// -- The K-Mail phones (paired with a 6-digit code) and the browsers with the KobaNet extension (a token shown
// -- once), the extension's old token (mailapi.conf) and a test notice to a phone. Through the hub's /api/mail/*.

const mailHost = () => `mail.${location.hostname.replace(/^www\./, '')}`
const appUrl = () => `https://${mailHost()}/app`
const extHost = () => location.hostname.replace(/^www\./, '')
const extUrl = () => `https://${extHost()}/extension/`

function ago(seconds) {
  if (!seconds) return t('nunca')
  const s = Math.max(0, Date.now() / 1000 - seconds)
  if (s < 90) return t('ahora')
  if (s < 3600) return t('hace {0} min', Math.round(s / 60))
  if (s < 86400) return t('hace {0} h', Math.round(s / 3600))
  if (s < 86400 * 30) return t('hace {0} días', Math.round(s / 86400))
  return new Date(seconds * 1000).toLocaleDateString(lang === 'en' ? 'en-GB' : 'es-ES')
}

async function copyText(button, text) {
  try {
    await navigator.clipboard.writeText(text)
    button.textContent = t('Copiado')
    setTimeout(() => (button.textContent = t('Copiar')), 1500)
  } catch {
    toast('warning', t('No se pudo copiar'), t('Selecciónalo y cópialo a mano'))
  }
}

async function accessSheet() {
  const { el, close } = openSheet(`
    <h2>${t('Accesos')}</h2>
    <p>${t('Lo que está conectado con tu VPS: K-Desktop en el PC, los móviles con K-Mail y los navegadores con la extensión KobaNet. Cada uno tiene su propio acceso: quitar uno no afecta a los demás.')}</p>
    <div class="acc" data-acc-body><p class="muted">${t('Cargando…')}</p></div>`)
  const body = $('[data-acc-body]', el)
  let data = null
  let kd = null
  let flow = null // -- what is open below a section: { kind: 'pair', ... } / { kind: 'token', ... } / { kind: 'name', ... }
  let poll = null
  const stopPoll = () => { clearInterval(poll); poll = null }
  // -- The sheet closes in many ways (X, Escape, outside): stop polling when it leaves the page.
  new MutationObserver((_, obs) => { if (!el.isConnected) { stopPoll(); obs.disconnect() } }).observe(document.body, { childList: true })

  // -- K-Desktop (the hub's own pairing) and the mail API's devices: each one can fail without the other.
  async function load() {
    const [k, m] = await Promise.all([
      api('api/kdesktop').catch((err) => ({ error: err.message })),
      api('api/mail/devices').catch((err) => ({ error: err.message })),
    ])
    kd = k
    data = m
    draw()
  }

  function kdSection() {
    const head = (button) => `<header><h3>${t('K-Desktop · PC')}</h3>${button}</header>`
    if (kd.error) return `<section class="acc-sec">${head('')}<div class="note">${esc(kd.error)}</div></section>`
    if (kd.paired) {
      const since = new Date(kd.pairedAt).toLocaleDateString(lang === 'en' ? 'en-GB' : 'es-ES')
      return `<section class="acc-sec">${head('')}
        <div class="acc-row">
          <span class="acc-ico">${icon('pc')}</span>
          <div class="acc-main"><b>${esc(kd.machine)}</b>
            <small>${kd.online ? `<span class="acc-ok">${t('Responde')}</span>` : `<span class="acc-warn">${t('No responde ahora')}</span>`}<i>·</i>
            <span>${t('Como «{0}»', esc(kd.device))}</span><i>·</i><span>${t('Desde {0}', since)}</span></small></div>
          <div class="acc-actions"><button class="tool danger" type="button" data-acc-kd-unpair title="${t('Desemparejar')}" aria-label="${t('Desemparejar')}">${icon('trash')}</button></div>
        </div></section>`
    }
    const open = flow?.kind === 'kd'
    return `<section class="acc-sec">${head(open ? '' : `<button class="btn small" type="button" data-acc-add="kd">${icon('plus')}${t('Emparejar')}</button>`)}
      ${open ? `<div class="acc-flow">
        <p>${t('Así la página puede abrir y cerrar programas del PC. En K-Desktop: <b>Ajustes → Web</b>, crea un código para emparejar un dispositivo y escríbelo aquí.')}</p>
        ${state.pc.online ? '' : `<div class="note">${t('El PC está apagado: enciéndelo primero.')}</div>`}
        <form class="acc-new" data-acc-kd-form><input name="code" maxlength="20" placeholder="XXXX-XXXX" autocapitalize="characters" spellcheck="false" aria-label="${t('Código')}">
          <button class="btn small primary" type="submit">${t('Emparejar')}</button>
          <button class="btn small" type="button" data-acc-cancel>${t('Cancelar')}</button></form></div>`
        : `<p class="acc-empty">${t('Sin emparejar: la página no puede abrir programas del PC.')}</p>`}
    </section>`
  }

  const row = (d) => {
    const isApp = d.kind === 'app'
    const sub = d.pending
      ? `<span class="acc-wait">${t('Esperando el código…')}</span>`
      : [isApp ? (d.push ? `<span class="acc-ok">${icon('bell')}${t('Avisos activos')}</span>` : `<span class="acc-warn">${t('Sin avisos todavía')}</span>`) : '',
        `<span>${t('Usado {0}', ago(d.seen))}</span>`, `<span>${t('Alta {0}', new Date(d.created * 1000).toLocaleDateString(lang === 'en' ? 'en-GB' : 'es-ES'))}</span>`]
        .filter(Boolean).join('<i>·</i>')
    const renaming = flow?.kind === 'name' && flow.id === d.id
    return `<div class="acc-row${d.pending ? ' pending' : ''}" data-acc-id="${d.id}">
      <span class="acc-ico">${icon(isApp ? 'phone' : 'browser')}</span>
      <div class="acc-main">
        ${renaming
          ? `<form class="acc-rename" data-acc-rename><input name="name" maxlength="60" value="${esc(d.name)}" aria-label="${t('Nombre')}"><button class="btn small primary" type="submit">${t('Guardar')}</button></form>`
          : `<b>${esc(d.name)}</b>`}
        <small>${sub}</small>
      </div>
      <div class="acc-actions">
        ${isApp && !d.pending && d.push ? `<button class="tool" type="button" data-acc-test title="${t('Enviar un aviso de prueba')}" aria-label="${t('Enviar un aviso de prueba')}">${icon('bell')}</button>` : ''}
        ${!d.pending ? `<button class="tool" type="button" data-acc-name title="${t('Cambiar el nombre')}" aria-label="${t('Cambiar el nombre')}">${icon('edit')}</button>` : ''}
        <button class="tool danger" type="button" data-acc-remove title="${d.pending ? t('Cancelar') : t('Quitar acceso')}" aria-label="${d.pending ? t('Cancelar') : t('Quitar acceso')}">${icon(d.pending ? 'x' : 'trash')}</button>
      </div>
    </div>`
  }

  function pairBox() {
    const left = Math.max(0, flow.until - Date.now() / 1000)
    const mm = Math.floor(left / 60), ss = String(Math.floor(left % 60)).padStart(2, '0')
    return `<div class="acc-flow">
      <p>${t('En el móvil, abre K-Mail y escribe este código. Si aún no tienes la app, descárgala desde el móvil en <a href="{0}" target="_blank" rel="noopener">{1}</a>.', esc(appUrl()), esc(mailHost() + '/app'))}</p>
      <div class="acc-code">${flow.code.slice(0, 3)}<span></span>${flow.code.slice(3)}</div>
      <small class="acc-left" data-acc-left>${left ? t('Caduca en {0}', `${mm}:${ss}`) : t('Caducado: crea otro')}</small>
    </div>`
  }

  function tokenBox() {
    return `<div class="acc-flow">
      <p>${t('Pégalo en la extensión KobaNet: <b>Opciones → Conexión con el VPS → Token</b>. Solo se muestra ahora: si lo pierdes, crea otro y quita este.')}</p>
      <p>${t('Si aún no tienes la extensión, descárgala en <a href="{0}" target="_blank" rel="noopener">{1}</a>.', esc(extUrl()), esc(extHost() + '/extension'))}</p>
      <div class="kv"><div><span>${t('Servidor')}</span><code>https://${esc(mailHost())}<button type="button" data-acc-copy="https://${esc(mailHost())}">${t('Copiar')}</button></code></div>
      <div><span>${t('Token')}</span><code>${esc(flow.token)}<button type="button" data-acc-copy="${esc(flow.token)}">${t('Copiar')}</button></code></div></div>
      <button class="btn small" type="button" data-acc-done>${t('Hecho')}</button>
    </div>`
  }

  function newForm(kind) {
    const label = kind === 'pair' ? t('Nombre del móvil') : t('Nombre del navegador')
    const value = kind === 'pair' ? t('Móvil') : t('Navegador')
    return `<form class="acc-new" data-acc-new="${kind}"><input name="name" maxlength="60" value="${esc(value)}" aria-label="${label}">
      <button class="btn small primary" type="submit">${kind === 'pair' ? t('Crear código') : t('Crear token')}</button>
      <button class="btn small" type="button" data-acc-cancel>${t('Cancelar')}</button></form>`
  }

  function draw() {
    if (data.error) {
      body.innerHTML = kdSection() + `<section class="acc-sec"><header><h3>${t('Correo')}</h3></header><div class="note">${esc(data.error)}</div></section>`
      return wire()
    }
    const apps = data.devices.filter((d) => d.kind === 'app')
    const browsers = data.devices.filter((d) => d.kind !== 'app')
    const section = (kind, title, hint, list, addLabel) => `
      <section class="acc-sec">
        <header><h3>${title}</h3>
          ${flow?.kind === kind ? '' : `<button class="btn small" type="button" data-acc-add="${kind}">${icon('plus')}${addLabel}</button>`}</header>
        ${flow?.kind === kind && flow.step === 'name' ? newForm(kind) : ''}
        ${flow?.kind === kind && flow.code ? pairBox() : ''}
        ${flow?.kind === kind && flow.token ? tokenBox() : ''}
        ${list.length ? list.map(row).join('') : `<p class="acc-empty">${hint}</p>`}
      </section>`
    body.innerHTML = `
      ${kdSection()}
      ${data.pushReady ? '' : `<div class="note">${t('Los avisos de K-Mail no pueden salir: falta la clave de Firebase en el VPS (<code>/etc/projectai/fcm.json</code>, de root y grupo maddy).')}</div>`}
      ${section('pair', t('Móviles · K-Mail'), t('Ningún móvil emparejado.'), apps, t('Emparejar móvil'))}
      ${section('token', t('Navegadores · extensión KobaNet'), t('Ningún navegador con token propio.'), browsers, t('Nuevo token'))}
      ${data.telegramReady ? `<label class="switch-row acc-switch">
        <div><b>${t('Correo nuevo también por Telegram')}</b><small>${t('Además del aviso de K-Mail, un mensaje de Telegram por cada correo, con el código y el enlace. Los demás avisos del VPS siguen llegando igual.')}</small></div>
        <input type="checkbox" class="switch" data-acc-telegram ${data.telegram ? 'checked' : ''}></label>` : ''}
      <a class="acc-dl" href="${esc(appUrl())}" target="_blank" rel="noopener">${icon('download')}<span>${t('Descargar K-Mail para Android')}<small>${esc(mailHost())}/app</small></span></a>
      <a class="acc-dl" href="${esc(extUrl())}" target="_blank" rel="noopener">${icon('download')}<span>${t('Descargar la extensión KobaNet para Chrome')}<small>${esc(extHost())}/extension</small></span></a>`
    wire()
  }

  function wire() {
    body.querySelectorAll('[data-acc-add]').forEach((b) => (b.onclick = () => { stopPoll(); flow = { kind: b.dataset.accAdd, step: 'name' }; draw(); $('[data-acc-new] input', body)?.select() }))
    body.querySelectorAll('[data-acc-cancel]').forEach((b) => (b.onclick = () => { flow = null; draw() }))
    body.querySelectorAll('[data-acc-done]').forEach((b) => (b.onclick = () => { flow = null; draw() }))
    body.querySelectorAll('[data-acc-copy]').forEach((b) => b.addEventListener('click', () => copyText(b, b.dataset.accCopy)))
    const create = $('[data-acc-new]', body)
    if (create) create.onsubmit = async (e) => {
      e.preventDefault()
      const kind = create.dataset.accNew
      const name = create.elements.namedItem('name').value
      try {
        const r = await api(`api/mail/${kind}`, { method: 'POST', body: { name } })
        flow = kind === 'pair' ? { kind, code: r.code, until: r.until, id: r.id } : { kind, token: r.token, id: r.id }
        await load()
        if (kind === 'pair') watchPairing()
      } catch (err) {
        toast('error', t('No se pudo crear'), err.message)
      }
    }
    const rename = $('[data-acc-rename]', body)
    if (rename) {
      rename.elements.namedItem('name').select()
      rename.onsubmit = async (e) => {
        e.preventDefault()
        try {
          await api('api/mail/rename', { method: 'POST', body: { id: flow.id, name: rename.elements.namedItem('name').value } })
        } catch (err) {
          toast('error', t('No se pudo cambiar'), err.message)
        }
        flow = null
        load()
      }
      rename.elements.namedItem('name').addEventListener('keydown', (e) => { if (e.key === 'Escape') { e.stopPropagation(); flow = null; draw() } })
    }
    body.querySelectorAll('.acc-row[data-acc-id]').forEach((r) => {
      const id = Number(r.dataset.accId)
      const d = data.devices.find((x) => x.id === id)
      const name = $('[data-acc-name]', r)
      if (name) name.onclick = () => { stopPoll(); flow = { kind: 'name', id }; draw() }
      const test = $('[data-acc-test]', r)
      if (test) test.onclick = async () => {
        test.disabled = true
        try {
          await api('api/mail/test', { method: 'POST', body: { id } })
          toast('ok', t('Aviso enviado'), t('Debería llegar a «{0}» en unos segundos', d.name))
        } catch (err) {
          toast('error', t('No se pudo enviar'), err.message)
        } finally {
          test.disabled = false
        }
      }
      // -- Quitar: a second click confirms (the button turns red with «¿Seguro?»)
      const remove = $('[data-acc-remove]', r)
      remove.onclick = async () => {
        if (!d.pending && !remove.classList.contains('confirm')) {
          remove.classList.add('confirm')
          remove.innerHTML = `<span>${t('¿Quitar?')}</span>`
          setTimeout(() => { if (remove.isConnected) { remove.classList.remove('confirm'); remove.innerHTML = icon('trash') } }, 3500)
          return
        }
        try {
          await api('api/mail/remove', { method: 'POST', body: { id } })
          if (flow?.id === id) { flow = null; stopPoll() }
          if (!d.pending) toast('ok', t('Acceso quitado'), t('«{0}» ya no puede entrar', d.name))
        } catch (err) {
          toast('error', t('No se pudo quitar'), err.message)
        }
        load()
      }
    })
    const kdForm = $('[data-acc-kd-form]', body)
    if (kdForm) {
      kdForm.elements.namedItem('code').focus()
      kdForm.onsubmit = async (e) => {
        e.preventDefault()
        const submit = $('button[type="submit"]', kdForm)
        submit.disabled = true
        try {
          const r = await api('api/kdesktop', { method: 'POST', body: { code: kdForm.elements.namedItem('code').value } })
          toast('ok', t('Emparejado con K-Desktop'), r.machine)
          flow = null
          load()
        } catch (err) {
          toast('error', t('No se pudo emparejar'), err.message)
          submit.disabled = false
        }
      }
    }
    const kdUnpair = $('[data-acc-kd-unpair]', body)
    if (kdUnpair) kdUnpair.onclick = async () => {
      if (!kdUnpair.classList.contains('confirm')) {
        kdUnpair.classList.add('confirm')
        kdUnpair.innerHTML = `<span>${t('¿Desemparejar?')}</span>`
        setTimeout(() => { if (kdUnpair.isConnected) { kdUnpair.classList.remove('confirm'); kdUnpair.innerHTML = icon('trash') } }, 3500)
        return
      }
      try {
        await api('api/kdesktop', { method: 'DELETE' })
        toast('ok', t('Hub desemparejado'), t('También se quita de los dispositivos de K-Desktop si respondía'))
      } catch (err) {
        toast('error', t('No se pudo desemparejar'), err.message)
      }
      load()
    }
    const telegram = $('[data-acc-telegram]', body)
    if (telegram) telegram.onchange = async () => {
      try {
        await api('api/mail/telegram', { method: 'POST', body: { enabled: telegram.checked } })
        toast('ok', telegram.checked ? t('Correo por Telegram activado') : t('Correo por Telegram desactivado'), telegram.checked ? '' : t('Solo llegará el aviso de K-Mail'))
      } catch (err) {
        telegram.checked = !telegram.checked
        toast('error', t('No se pudo cambiar'), err.message)
      }
    }
  }

  // -- While a code is shown: the countdown, and every 3 s whether the phone used it
  function watchPairing() {
    stopPoll()
    let tick = 0
    poll = setInterval(async () => {
      if (!flow?.code) return stopPoll()
      const left = $('[data-acc-left]', body)
      const secs = Math.max(0, flow.until - Date.now() / 1000)
      if (left) left.textContent = secs ? t('Caduca en {0}', `${Math.floor(secs / 60)}:${String(Math.floor(secs % 60)).padStart(2, '0')}`) : t('Caducado: crea otro')
      if (++tick % 3) return
      try {
        const next = await api('api/mail/devices')
        const mine = next.devices.find((d) => d.id === flow.id)
        if (mine && !mine.pending) {
          toast('ok', t('Móvil emparejado'), mine.name)
          flow = null
          stopPoll()
          data = next
          draw()
        } else if (!mine || !secs) {
          stopPoll()
          flow = null
          data = next
          draw()
        }
      } catch { /* the next tick tries again */ }
    }, 1000)
  }

  load()
}

// -- Export / import the services (a JSON file), as KobaWeb's Exportar / Importar.
const EXPORT_KEYS = ['id', 'name', 'kind', 'icon', 'category', 'url', 'target', 'host', 'port', 'tls', 'mode', 'slug', 'strip', 'auth', 'open',
  'startPath', 'openWs', 'stream', 'compress', 'manual', 'caddy', 'openCmd', 'closeCmd']

function exportServices() {
  const services = state.services.map((s) => Object.fromEntries(EXPORT_KEYS.map((k) => [k, s[k]])))
  const json = JSON.stringify({ kobanet: 1, exported: new Date().toISOString(), services }, null, 2)
  const a = document.createElement('a')
  a.href = URL.createObjectURL(new Blob([json], { type: 'application/json' }))
  a.download = `kobanet-servicios-${new Date().toISOString().slice(0, 10)}.json`
  a.click()
  setTimeout(() => URL.revokeObjectURL(a.href), 1000)
  toast('ok', t('Servicios exportados'), t('{0} servicios', services.length))
}

/** The ones with an id that exists are overwritten; the rest are added. Each goes through the server's checks. */
function importServices() {
  const input = document.createElement('input')
  input.type = 'file'
  input.accept = 'application/json,.json'
  input.onchange = async () => {
    const file = input.files[0]
    if (!file) return
    let list
    try {
      const data = JSON.parse(await file.text())
      list = Array.isArray(data) ? data : data?.services
      if (!Array.isArray(list) || !list.length) throw new Error()
    } catch {
      return toast('error', t('No se pudo importar'), t('El archivo no es una copia de los servicios de KobaNet'))
    }
    const ids = new Set(state.services.map((s) => s.id))
    const known = list.filter((s) => ids.has(s?.id)).length
    const yes = await confirmSheet({
      title: t('¿Importar {0} servicios?', list.length),
      text: t('{0} nuevos y {1} que ya existen (se sobrescriben). Los demás no se tocan.', list.length - known, known),
      ok: t('Importar'),
    })
    if (!yes) return
    let done = 0
    const errors = []
    for (const s of list) {
      try {
        if (ids.has(s?.id)) await api(`api/services/${s.id}`, { method: 'PUT', body: s })
        else await api('api/services', { method: 'POST', body: { ...s, id: undefined } })
        done++
      } catch (err) {
        errors.push(`${s?.name ?? '?'}: ${err.message}`)
      }
    }
    if (errors.length) toast('error', t('{0} importados, {1} con error', done, errors.length), errors.slice(0, 3).join(' · '))
    else toast('ok', t('{0} servicios importados', done))
  }
  input.click()
}

async function reloadCaddy() {
  try {
    await api('api/caddy/reload', { method: 'POST', body: {} })
    toast('ok', t('Caddy recargado'), t('Con el Caddyfile base y los servicios'))
  } catch (err) {
    toast('error', t('Caddy no lo ha aceptado'), err.message)
  }
}

// ── start ───────────────────────────────────────────────────────────

function setupChrome() {
  const top = $('#top')
  const onScroll = () => top.classList.toggle('scrolled', scrollY > 4)
  addEventListener('scroll', onScroll, { passive: true })
  onScroll()

  const toggle = $('#editToggle')
  toggle.hidden = false
  toggle.onclick = () => setEditing(!editing)
  $('#wakeLinkBtn').onclick = showWakeLink
  $('#reloadBtn').onclick = reloadCaddy
  $('#exportBtn').onclick = exportServices
  $('#importBtn').onclick = importServices
  $('#accessBtn').onclick = accessSheet
  // -- ES / EN, as in KobaWeb.
  $('#langSw').addEventListener('click', (e) => {
    const b = e.target.closest('[data-lang]')
    if (b) setLang(b.dataset.lang)
  })
  applyTexts()
}

/** The fixed texts of the page (index.html and the header buttons), in the current language. */
function applyTexts() {
  document.documentElement.lang = lang
  document.querySelectorAll('#langSw [data-lang]').forEach((b) => b.classList.toggle('on', b.dataset.lang === lang))
  $('#langSw').title = t('Idioma')
  $('#editToggle').innerHTML = `${icon('edit')}<span>${t('Hecho')}</span>`
  $('#editToggle').setAttribute('aria-label', editing ? t('Terminar') : t('Editar servicios'))
  $('#editToggle').title = editing ? t('Terminar') : t('Editar')
  $('#accessBtn').innerHTML = `${icon('key')}<span>${t('Accesos')}</span>`
  $('#accessBtn').title = t('Accesos: K-Desktop, móviles y navegadores')
  $('#wakeLinkBtn').innerHTML = `${icon('power')}<span>${t('Encender desde K-Desktop')}</span>`
  $('#wakeLinkBtn').title = t('Encender desde K-Desktop')
  $('#reloadBtn').innerHTML = `${icon('refresh')}<span>${t('Recargar Caddy')}</span>`
  $('#reloadBtn').title = t('Recargar Caddy')
  $('#exportBtn').innerHTML = `${icon('download')}<span>${t('Exportar')}</span>`
  $('#exportBtn').title = t('Exportar servicios')
  $('#importBtn').innerHTML = `${icon('upload')}<span>${t('Importar')}</span>`
  $('#importBtn').title = t('Importar servicios')
  for (const b of ['exportBtn', 'importBtn', 'accessBtn', 'wakeLinkBtn', 'reloadBtn']) $(`#${b}`).setAttribute('aria-label', $(`#${b}`).title)
  $('#conn').lastChild.textContent = t('Sin conexión con el VPS · reintentando…')
  $('#search').placeholder = t('Buscar')
  $('#search').setAttribute('aria-label', t('Buscar servicios'))
  $('.finder-hint').innerHTML = `${t('abrir')} <kbd>↵</kbd>`
  $('#searchClear').title = t('Borrar búsqueda')
  $('#searchClear').setAttribute('aria-label', t('Borrar búsqueda'))
}

function setLang(l) {
  if (l === lang || !['es', 'en'].includes(l)) return
  lang = l
  try { localStorage.setItem(LANG_KEY, l) } catch { /* no storage */ }
  applyTexts()
  tilesKey = '' // -- the tiles are drawn again, with their texts
  render()
}

async function start() {
  try {
    const first = await api('api/state')
    me = first.me
    applyState({ pc: first.pc, rpi: first.rpi, services: first.services })
  } catch (err) {
    toast('error', t('Sin conexión con el hub'), err.message)
  }
  setupChrome()
  connect()
}

start()
