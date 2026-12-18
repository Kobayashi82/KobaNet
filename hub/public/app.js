// KobaNet hub: the machines, waking the PC and the services Caddy routes. State arrives live (server-sent events).

import { EN } from './i18n.js'
import { loadStatus, orangeNotice, statusLevel, statusPanel } from './estado.js'

const $ = (s, root = document) => root.querySelector(s)

const ICONS = {
  activity: '<path d="M3 12h4l3-8 4 16 3-8h4"/>',
  search: '<circle cx="11" cy="11" r="6.5"/><path d="m20 20-4-4"/>',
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
  image: '<rect x="3" y="4" width="18" height="16" rx="2.5"/><circle cx="9" cy="10" r="1.8"/><path d="M21 16l-5-5-9 9"/>',
  pin: '<path d="M9 4h6l-1 6 4 3v1H6v-1l4-3z"/><path d="M12 14v6"/>',
  moon: '<path d="M20 14.5A8 8 0 0 1 9.5 4a8 8 0 1 0 10.5 10.5z"/>',
  lock: '<rect x="5" y="11" width="14" height="9" rx="2"/><path d="M8 11V8a4 4 0 0 1 8 0v3"/>',
  blank: '',
  server: '<rect x="4" y="4" width="16" height="7" rx="2"/><rect x="4" y="13" width="16" height="7" rx="2"/><path d="M8 7.5h.01M8 16.5h.01"/>',
  globe: '<circle cx="12" cy="12" r="9"/><path d="M3 12h18M12 3a14 14 0 0 1 0 18M12 3a14 14 0 0 0 0 18"/>',
  gear: '<circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z"/>',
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

/** A text of yours in the page's language: the English one when the page is in English and it has one. */
const L = (es, en) => (lang === 'en' && en ? en : es)
const nameOf = (s) => L(s.name, s.nameEn)
const descOf = (s) => L(s.desc, s.descEn)
const secLabel = (sec) => L(sec.name, sec.nameEn)
const secSub = (sec) => L(sec.sub, sec.subEn)
const grpLabel = (sec, g) => L(g, sec?.groupsEn?.[g])

let me = {}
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

// ── layers: the browser's «back» closes what's open on top ─────────

// -- While a sheet, a menu or the search box is open there's one extra entry in the history (the guard): «back» (the
// -- phone's button too) takes it out and closes the top one. Closed by other means, the guard goes away by itself.
const layers = []
let guard = false
let skipPop = 0
let pendingHref = ''
function addLayer(close) {
  layers.push(close)
  if (!guard) { guard = true; history.pushState({ knGuard: 1 }, '') }
}
function removeLayer(close) {
  const i = layers.indexOf(close)
  if (i >= 0) layers.splice(i, 1)
  // -- Later: a menu that closes to open a sheet keeps the same guard.
  setTimeout(() => {
    if (layers.length || !guard) return
    guard = false
    skipPop++
    history.back()
  })
}
addEventListener('popstate', () => {
  if (skipPop) {
    skipPop--
    if (pendingHref) { const h = pendingHref; pendingHref = ''; location.hash = h }
    return
  }
  if (!guard) return
  guard = false
  layers.at(-1)?.()
  if (layers.length) { guard = true; history.pushState({ knGuard: 1 }, '') }
})
/** Goes to a page of KobaNet (#/…) from inside a layer: the guard becomes that page, so «back» doesn't undo it. */
function navigate(href) {
  if (guard) {
    for (const close of [...layers].reverse()) close()
    layers.length = 0
    guard = false
    history.replaceState(null, '', href)
    onRoute()
  } else if (skipPop) pendingHref = href
  else location.hash = href
}
document.addEventListener('click', (e) => {
  if (!(guard || skipPop) || e.defaultPrevented || e.button) return
  const a = e.target.closest?.('a[href^="#"]')
  if (!a || a.target === '_blank') return
  e.preventDefault()
  navigate(a.getAttribute('href'))
}, true)

// ── sheets ──────────────────────────────────────────────────────────

/**
 * A sheet. Clicking outside closes it, but only when the click also started outside (selecting text inside and
 * letting go outside doesn't). With `keepOpen` (the editors, where something is being written) only its buttons or
 * Escape close it, as KobaWeb's.
 */
function openSheet(html, { keepOpen = false, wide = false } = {}) {
  const back = document.createElement('div')
  back.className = 'sheet-back'
  // -- An X in the top right corner closes it too (as Cancelar / Cerrar). It stays in the panel's corner: what
  // -- scrolls is the content under it. «wide»: the settings and the editor, in two columns.
  back.innerHTML = `<div class="sheet${wide ? ' kn-wide' : ''}" role="dialog" aria-modal="true"><button class="sheet-x" type="button" aria-label="${t('Cerrar')}" title="${t('Cerrar')}">${icon('x')}</button><div class="sheet-body">${html}</div></div>`
  let closed = false
  const close = () => {
    if (closed) return
    closed = true
    back.classList.add('out')
    back.addEventListener('animationend', () => back.remove(), { once: true })
    document.removeEventListener('keydown', onKey)
    removeLayer(close)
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
  addLayer(close)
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

// ── where things open: from home, the PC's services by the local network ──

// -- 'auto' (the hub says whether this visit comes from home), or forced in this browser: 'home' / 'away'.
const WHERE_KEY = 'kobanet-where'
let whereMode = (() => { try { return ['home', 'away'].includes(localStorage.getItem(WHERE_KEY)) ? localStorage.getItem(WHERE_KEY) : 'auto' } catch { return 'auto' } })()
let detectedHome = false
const atHome = () => !!state?.pcLan && (whereMode === 'home' || (whereMode === 'auto' && detectedHome))

function setWhere(mode) {
  whereMode = mode
  try { localStorage.setItem(WHERE_KEY, mode) } catch { /* no storage */ }
  viewKey = ''
  render()
  const note = $('[data-where-note]')
  if (note) note.innerHTML = whereNote()
}

/** In the settings, under Auto / Local / Remote: what's in use now, and where Auto thinks you are. */
function whereNote() {
  const now = atHome() ? t('Local') : t('Remote')
  const seen = detectedHome ? t('Ahora entras desde casa: en Auto, Local.') : t('Ahora entras desde fuera: en Auto, Remote.')
  return `<b>${t('En uso: {0}', now)}</b>${whereMode === 'auto' ? '' : ` (${t('elegido a mano')})`}. ${seen}
    ${t('Auto lo decide por tu IP: es la de casa si coincide con la del PC.')}`
}

/** Its address on the house's network: its own (localUrl), the PC's service by PC_LAN and its port, or a link to one. */
function localUrl(s) {
  if (s.localUrl) return s.localUrl
  const lan = state?.pcLan
  if (!lan) return ''
  const pcWeb = (x) => x.kind !== 'link' && x.target === 'pc' && x.port
  const at = (x, rest = '') => `${x.tls ? 'https' : 'http'}://${lan}:${x.port}${rest || x.startPath || '/'}`
  if (pcWeb(s)) return at(s)
  if (s.kind === 'link') {
    // -- A link to a page of a PC service (kobaweb.mydomain.net/atomfall): that page, from the PC.
    try {
      const u = new URL(s.url)
      const base = location.hostname.replace(/^www\./, '')
      if (u.hostname.endsWith(`.${base}`)) {
        const slug = u.hostname.slice(0, -(base.length + 1))
        const svc = state.services.find((x) => pcWeb(x) && x.mode === 'subdomain' && x.slug === slug)
        if (svc) return at(svc, `${u.pathname}${u.search}`)
      }
    } catch { /* not a URL */ }
  }
  return ''
}
const openUrl = (s) => (atHome() && localUrl(s)) || serviceUrl(s)

async function checkWhere() {
  try {
    const r = await api('api/where')
    if (r.home !== detectedHome) {
      detectedHome = r.home
      viewKey = ''
      render()
      const note = $('[data-where-note]')
      if (note) note.innerHTML = whereNote()
    }
  } catch { /* next time */ }
}
// -- Asked again whenever the network may have changed (Wi-Fi ↔ mobile data): the phone's network changes, the page
// -- comes back to the front, the live link with the VPS reconnects (see connect); and every 30 s while it's shown.
setInterval(() => document.visibilityState === 'visible' && checkWhere(), 30_000)
addEventListener('focus', checkWhere)
addEventListener('online', checkWhere)
addEventListener('pageshow', checkWhere)
document.addEventListener('visibilitychange', () => document.visibilityState === 'visible' && checkWhere())
navigator.connection?.addEventListener?.('change', () => setTimeout(checkWhere, 1500))

// ── sections, groups, the route ─────────────────────────────────────

const ACCENTS = { cyan: '#3cc6d6', violet: '#b36be0', orange: '#f0784a', gold: '#e0b04a', green: '#4ade80', pink: '#ec6fa9', blue: '#5b9dff', red: '#ef5b5b' }
const ACCENT_ORDER = Object.keys(ACCENTS)

const norm = (v) => String(v ?? '').trim().replace(/\s+/g, ' ').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '')
/** The services' sections, in order of first appearance; «juegos» and «Juegos» are one (the first way it was written). */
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

/** The sections: those of the layout in its order (even empty), then any other category of the services. */
function sections() {
  const list = (state.layout?.sections ?? []).map((x) => ({ ...x }))
  for (const c of categories()) if (!list.some((x) => norm(x.name) === norm(c))) list.push({ name: c, sub: '', image: '', accent: '', nameEn: '', subEn: '', groupsEn: {} })
  return list.map((x, i) => ({ ...x, color: ACCENTS[x.accent] || ACCENTS[ACCENT_ORDER[i % ACCENT_ORDER.length]] }))
}
const sectionNamed = (name) => sections().find((x) => norm(x.name) === norm(name))
/** What shows as a card: everything but K-Desktop (it has its own button at the top). */
const isCard = (s) => s.kind !== 'kdesktop'
const inSection = (name) => state.services.filter((s) => isCard(s) && norm(catOf(s)) === norm(name))
const groupOf = (s) => String(s.group ?? '').trim().replace(/\s+/g, ' ')
/** The groups of a list, in order of first appearance ('' first); plus the new empty ones made on this page. */
function groupsOf(list, sec) {
  const m = new Map([['', '']])
  for (const s of list) if (groupOf(s) && !m.has(norm(groupOf(s)))) m.set(norm(groupOf(s)), groupOf(s))
  for (const g of newGroups.get(norm(sec)) ?? []) if (!m.has(norm(g))) m.set(norm(g), g)
  return [...m.values()]
}
// -- Groups just created (no card yet): only on this page until a card goes in.
const newGroups = new Map()

/** #/ the home page · #/s/<section> a section · #/s/<section>/<id> a page opened inside KobaNet. */
function route(hash = location.hash) {
  const [k, a, b] = hash.replace(/^#\/?/, '').split('/')
  if (k === 's' && a) {
    const sec = sectionNamed(decodeURIComponent(a))
    if (sec) return { sec, id: b && /^[a-f0-9]{8}$/.test(b) ? b : '' }
  }
  return { home: true }
}
const secHref = (name) => `#/s/${encodeURIComponent(name)}`
// -- Where each page was scrolled when a page opened inside KobaNet was opened from it: coming back from that page
// -- («‹», the browser's back) leaves you where you were; going anywhere else starts at the top.
const scrolls = new Map()
let lastHash = location.hash
function onRoute() {
  const was = route(lastHash)
  const now = route()
  if (!was.id && now.id) scrolls.set(lastHash, scrollY)
  const back = was.id && !now.id ? scrolls.get(location.hash) : undefined
  lastHash = location.hash
  viewKey = ''
  render()
  scrollTo(0, back ?? 0)
  // -- Pictures and fonts can still grow the page: once more when it has settled.
  if (back) requestAnimationFrame(() => scrollTo(0, back))
}
addEventListener('hashchange', onRoute)

// ── icons and pictures ──────────────────────────────────────────────

/** What the automatic icon depends on: when it changes, the page asks for it again. */
const favKey = (s) => (s.kind === 'link' ? s.url : `${s.target}|${s.host}|${s.port}|${s.tls}`)
const iconSrc = (s) => (s.icon ? `api/${s.icon}` : s.kind === 'kdesktop' ? 'icons/kdesktop.png' : s.id ? `api/favicon/${s.id}?v=${encodeURIComponent(favKey(s))}` : '')

/**
 * The initials underneath and, on top, the image: the custom one, or the service's favicon (saved on the VPS, so it's
 * there while the service is down). If there's no image, the initials stay.
 */
function iconHTML(s) {
  const mono = `<span class="mono">${esc(monogram(s.name || '?'))}</span>`
  if (s.icon) return `${mono}<img class="fav custom" src="api/${esc(s.icon)}" alt="">`
  if (s.kind === 'kdesktop') return '<img class="app" src="icons/kdesktop.png" alt="">'
  if (!s.id) return mono
  return `${mono}<img class="fav" src="${esc(iconSrc(s))}" alt="">`
}

// -- Dark, colourless favicons (black logos) would vanish on the dark cards: inverted. Custom icons that fill their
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
  // -- The blurred light behind the icon: the same image (an inverted logo lights white).
  const glow = img.closest('.kn-art')?.querySelector('.kn-glow')
  if (glow) glow.classList.toggle('inv', look === 'inv')
}
/** Images already seen show at once (no flicker when the cards are drawn again). */
function armFavicons(root = document) {
  for (const img of root.querySelectorAll('img.fav')) if (img.complete && img.naturalWidth) favShow(img)
}
document.addEventListener('load', (e) => e.target.classList?.contains('fav') && favShow(e.target), true)
document.addEventListener('error', (e) => e.target.classList?.contains('fav') && e.target.remove(), true)
document.addEventListener('error', (e) => e.target.classList?.contains('kn-glow') && e.target.remove(), true)

// -- A favicon that didn't come (the service was just added, or was down): asked for again once, when the service
// -- answers, without drawing the cards again.
const favRetried = new Set()
function retryFavicon(s, card) {
  if (!s.up || s.icon || !s.id || s.kind === 'kdesktop' || favRetried.has(s.id)) return
  const box = card.querySelector('.kn-ico')
  if (!box || box.classList.contains('has-img') || box.querySelector('img.fav')) return
  favRetried.add(s.id)
  box.insertAdjacentHTML('beforeend', `<img class="fav" src="api/favicon/${s.id}?v=${encodeURIComponent(favKey(s))}&r=${Date.now()}" alt="">`)
}

/** A section without a picture: a tilted wall of its services' icons, in its colour. */
function collageHTML(name, color) {
  const srcs = inSection(name).map(iconSrc).filter(Boolean)
  if (!srcs.length) return `<div class="kn-collage" style="--acc:${color}"></div>`
  let cells = ''
  for (let i = 0; i < 36; i++) cells += `<i><img src="${esc(srcs[i % srcs.length])}" alt="" loading="lazy" onerror="this.remove()"></i>`
  return `<div class="kn-collage" style="--acc:${color}"><div>${cells}</div></div>`
}
const pictureHTML = (image, cls = 'kn-pic') => `<div class="${cls}" style="background-image:url('api/${esc(image)}')"></div>`

// ── status of the machines (the chips of the home page and the K-Desktop button) ──

function elapsed(since) {
  const s = Math.max(0, Math.round((Date.now() - since) / 1000))
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`
}

function pcStatus() {
  const { pc, rpi } = state
  if (pc.waking) return { kind: 'busy', text: t('Encendiendo… {0}', elapsed(pc.waking)), detail: t('La Raspberry ha enviado el paquete mágico') }
  if (pc.online && state.kdesktop?.paired && !state.kdesktop.online) return { kind: 'warn', text: t('Encendido · sin K-Desktop'), detail: t('Responde por WireGuard, pero K-Desktop no (¿sesión de Windows sin iniciar?)') }
  if (pc.online) return { kind: 'on', text: t('Encendido'), detail: state.kdesktop?.online ? t('Responde por WireGuard · K-Desktop listo') : t('Responde por WireGuard') }
  if (pc.lan === true) return { kind: 'warn', text: t('Sin túnel'), detail: t('Está encendido en casa, pero su WireGuard no responde') }
  if (!rpi.online) return { kind: 'down', text: t('Apagado'), detail: t('La Raspberry no está conectada: ahora no se puede encender') }
  if (pc.wakeTimedOut) return { kind: 'warn', text: t('Apagado · no respondió'), detail: t('No respondió al último intento de encenderlo. ¿Wake-on-LAN activado?') }
  return { kind: 'down', text: t('Apagado'), detail: t('Se puede encender desde aquí') }
}
const canWake = () => !state.pc.online && state.pc.lan !== true && state.rpi.online && !state.pc.waking

function rpiStatus() {
  const { pc, rpi } = state
  if (!rpi.configured) return { kind: 'off', text: t('Sin configurar'), detail: t('Falta KWAKE_URL en /etc/projectai/projectai.conf') }
  if (rpi.online) return { kind: 'on', text: t('Conectada'), detail: pc.lan === true ? t('Ve el PC encendido en casa') : t('Lista para encender el PC') }
  return { kind: 'down', text: t('Sin conexión'), detail: t('Sin túnel o k-wake parado: no se puede encender el PC desde fuera') }
}

/**
 * The PC's icon in the bar, in the colour of the PC and the Raspberry together: green both on, yellow the PC on but the
 * Raspberry not, red both off, plain the PC off with the Raspberry ready to wake it; amber while it wakes.
 */
function pcLook() {
  const { pc, rpi } = state
  if (pc.waking) return 'busy'
  if (pc.online) return rpi.online ? 'ok' : 'warn'
  return rpi.online ? '' : 'bad'
}

function renderStatus() {
  const pc = $('#pcBtn')
  if (!pc) return
  const st = pcStatus(), rs = rpiStatus()
  // -- A dot inside its screen: green Local, blue Remote (how the PC's services open now; chosen in Ajustes → Conexión).
  const where = state.pcLan ? (atHome() ? 'home' : 'away') : ''
  pc.className = `kn-mach ${pcLook()}${where ? ` at-${where}` : ''}`
  pc.title = `PC: ${st.text} · Raspberry: ${rs.text}${where ? ` · ${where === 'home' ? t('Local') : t('Remote')}${whereMode === 'auto' ? ` (${t('Auto')})` : ''}` : ''}`
}

const LIGHT = { on: '#4ade80', warn: '#fbbf24', down: '#ef6b6b', off: '#596372', busy: '#f5b335' }

/**
 * The PC's menu: PC | Raspberry with a light each (their state in words in the tooltip), K-Desktop (its page; editing,
 * its editor) and wake / shut down / restart.
 */
function pcMenu() {
  const st = pcStatus(), rs = rpiStatus()
  const kd = kdesktop()
  const paired = !!state.kdesktop?.paired
  const head = `<div class="kn-pchead">
      <span title="${esc(`${st.text}. ${st.detail}`)}"><i style="--c:${LIGHT[st.kind] ?? LIGHT.off}"></i>PC</span>
      <em></em>
      <span title="${esc(`${rs.text}. ${rs.detail}`)}"><i style="--c:${LIGHT[rs.kind] ?? LIGHT.off}"></i>Raspberry</span>
    </div>`
  const items = []
  if (kd) {
    items.push(editing
      ? { go: () => editService(kd), img: iconSrc(kd), label: t('Editar K-Desktop') }
      : { go: () => window.open(openUrl(kd), '_blank', 'noopener'), img: iconSrc(kd), label: 'K-Desktop', sub: whereLine(kd) })
  } else if (editing) {
    items.push({ go: () => editService(null, KDESKTOP_DEFAULTS), icon: 'plus', label: t('Añadir K-Desktop') })
  }
  if (items.length) items.push({ sep: true })
  if (state.pc.waking) {
    items.push({ go: () => {}, icon: 'power', label: st.text, disabled: true })
  } else if (state.pc.online) {
    const why = paired ? '' : t('Falta emparejar el hub con K-Desktop')
    items.push({ go: () => power('shutdown'), icon: 'power', label: t('Apagar'), cls: 'danger', disabled: !paired, sub: why })
    items.push({ go: () => power('restart'), icon: 'refresh', label: t('Reiniciar'), disabled: !paired })
  } else {
    items.push({ go: wake, icon: 'power', label: t('Encender'), cls: 'accent', disabled: !canWake(), sub: canWake() ? '' : st.detail })
  }
  const r = $('#pcBtn').getBoundingClientRect()
  popMenu(r.right, r.bottom + 8, head, items, { alignRight: true, anchor: '#pcBtn' })
}

async function power(action) {
  const yes = await confirmSheet({
    title: action === 'shutdown' ? t('¿Apagar el PC?') : t('¿Reiniciar el PC?'),
    text: t('Lo que tengas abierto en el PC se cerrará.'),
    ok: action === 'shutdown' ? t('Apagar') : t('Reiniciar'), danger: true,
  })
  if (!yes) return
  try {
    await api('api/power', { method: 'POST', body: { action } })
    toast('info', action === 'shutdown' ? t('Apagando el PC') : t('Reiniciando el PC'))
  } catch (err) {
    toast('error', t('No se pudo'), err.message)
  }
}

// ── cards ───────────────────────────────────────────────────────────

const busyOf = (s) => state.busy?.[s.id] ?? null
const hasProgram = (s) => !!(s.openCmd || s.closeCmd)
const cardClass = (s) => ['kn-card', s.up ? 'up' : 'down', busyOf(s) || (s.target === 'pc' && state.pc.waking) ? 'waking' : '', s.image ? 'photo' : ''].join(' ')

/** Under the name only while its program is busy (opening, closing, waiting for the PC). */
function busyText(s) {
  const busy = busyOf(s)
  if (!busy) return ''
  if (busy.action === 'opening') return t('Abriendo…')
  if (busy.action === 'closing') return t('Cerrando…')
  return state.pc.online ? t('Esperando a K-Desktop…') : t('Encendiendo el PC…')
}

/** The small line of a card without picture: where it opens (from home, the local address). */
function whereLine(s) {
  try {
    const u = new URL(openUrl(s))
    return u.host + (u.pathname === '/' ? '' : u.pathname)
  } catch {
    return serviceWhere(s)
  }
}

const cardHref = (s) => (s.embed ? `${secHref(catOf(s) || '-')}/${s.id}` : openUrl(s))

function cardHTML(s, n) {
  const art = s.image
    ? `<img class="kn-photo" src="api/${esc(s.image)}" alt="" loading="lazy">`
    : `<img class="kn-glow" src="${esc(iconSrc(s))}" alt=""><span class="kn-dots"></span><span class="tile-icon kn-ico" style="--h:${hue(s.name)}">${iconHTML(s)}</span>`
  const busy = busyText(s)
  const line = s.image ? '' : `<em class="kn-line">${esc(busy || (s.up ? whereLine(s) : t('Apagado')))}</em>`
  const ext = s.embed ? '' : ' target="_blank" rel="noopener"'
  return `<div class="kn-cw" data-drag data-id="${s.id}" style="--n:${n}">
    <a class="${cardClass(s)}" href="${esc(cardHref(s))}"${ext} data-id="${s.id}" title="${esc(s.embed ? s.name : whereLine(s))}" draggable="false" style="--acc:${sectionNamed(catOf(s))?.color ?? 'var(--kn-amber)'}">
      <span class="kn-art">${art}</span>
      <span class="kn-tx"><b>${esc(nameOf(s))}</b>${descOf(s) ? `<small>${esc(descOf(s))}</small>` : ''}${line}</span>
    </a>
    <button class="kn-pen" type="button" data-edit="${s.id}" aria-label="${t('Editar')}" title="${t('Editar')}">${icon('edit')}</button>
  </div>`
}

// ── the page ────────────────────────────────────────────────────────

// -- What the view is made of (not the services' state): when it doesn't change, only their state is updated,
// -- so the cards don't play their entrance again every few seconds.
let viewKey = ''

function heroHomeHTML() {
  const img = state.layout?.home?.image
  return `<section class="kn-hero home">
    ${img ? pictureHTML(img, 'kn-hero-img') : '<div class="kn-hero-img plain"></div>'}
    <div class="kn-hero-in">
      <h1 class="kn-title"><img src="icons/icon.svg" alt=""><span class="kn-tw"><span class="kn-t1">Koba</span><span class="kn-t2">Net</span></span></h1>
      <p class="kn-tag">${esc(location.hostname.replace(/^www[.]/, ""))}</p>
      <button class="kn-hero-edit" type="button" data-home-image>${icon('image')}${t('Imagen de portada')}</button>
    </div>
  </section>`
}

function sectionCardHTML(sec, n) {
  const count = inSection(sec.name).length
  const art = sec.image ? pictureHTML(sec.image, 'kn-pic') : collageHTML(sec.name, sec.color)
  return `<div class="kn-sw" data-drag data-sec="${esc(sec.name)}" style="--n:${n}">
    <a class="kn-sec" href="${secHref(sec.name)}" style="--acc:${sec.color}" draggable="false">
      <span class="kn-sec-art">${art}</span>
      <span class="kn-sec-tx"><b>${esc(secLabel(sec))}<small>${count}</small></b><span>${esc(secSub(sec)) || '&nbsp;'}</span></span>
    </a>
    <button class="kn-pen" type="button" data-sec-edit="${esc(sec.name)}" aria-label="${t('Editar sección')}" title="${t('Editar sección')}">${icon('edit')}</button>
  </div>`
}

/** How many sections go in a row on the home page (2, 3 or 4: Editar → «Secciones por fila»). */
const homeColumns = () => ([2, 3, 4].includes(state.layout?.home?.columns) ? state.layout.home.columns : 2)
function setColumns(n) {
  if (n === homeColumns()) return
  const L = fullLayout()
  L.home.columns = n
  return saveLayoutData(L)
}

const label = (text, count, extra = '') => `<div class="kn-lbl"><span class="kn-lbl-name">${esc(text)}</span>${count === '' ? '' : `<em>${count}</em>`}<i></i>${extra}</div>`

function homeHTML() {
  let body = ''
  let n = 0
  const byId = new Map(state.services.map((s) => [s.id, s]))
  const pins = (state.layout?.pinned ?? []).map((id) => byId.get(id)).filter((s) => s && isCard(s))
  if (pins.length) {
    body += `<section class="kn-block">${label(t('Fijados'), pins.length)}<div class="kn-pins" data-zone="pins">${pins.map((s) => `
      <div class="kn-pw" data-drag data-id="${s.id}">
        <a class="kn-pin ${s.up ? 'up' : 'down'}" href="${esc(cardHref(s))}"${s.embed ? '' : ' target="_blank" rel="noopener"'} data-id="${s.id}" draggable="false" style="--acc:${sectionNamed(catOf(s))?.color ?? 'var(--kw-accent)'}">
          <span class="tile-icon kn-pin-ico" style="--h:${hue(s.name)}">${iconHTML(s)}</span><span class="kn-pin-name">${esc(nameOf(s))}</span><i></i></a>
        <button class="kn-unpin" type="button" data-unpin="${s.id}" aria-label="${t('Quitar de fijados')}" title="${t('Quitar de fijados')}">${icon('x')}</button>
      </div>`).join('')}</div></section>`
  }
  // -- Cards with no section: on the home page, with no title.
  const loose = state.services.filter((s) => isCard(s) && !catOf(s))
  if (loose.length || editing) {
    body += `<section class="kn-block kn-grp" data-cat="" data-group=""><div class="kn-cards" data-zone="cards">${loose.map((s) => cardHTML(s, n++)).join('')}${editing ? addCardHTML('', '') : ''}</div></section>`
  }
  const secs = sections()
  const cols = homeColumns()
  body += `<section class="kn-block"><div class="kn-sections cols-${cols}" data-zone="sections">${secs.map((s) => sectionCardHTML(s, n++)).join('')}</div>
    ${editing ? `<div class="kn-sec-tools"><button class="kn-new" type="button" data-new-section>${icon('plus')}${t('Nueva sección')}</button>
      <div class="kn-cols" role="group" aria-label="${t('Secciones por fila')}"><span>${t('Secciones por fila')}</span>${[2, 3, 4].map((c) =>
        `<button type="button" data-cols="${c}" class="${c === cols ? 'on' : ''}" aria-pressed="${c === cols}">${c}</button>`).join('')}</div></div>` : ''}</section>`
  if (!secs.length && !loose.length && !editing) body += `<p class="kn-empty">${t('Todavía no hay servicios. Pulsa el lápiz para añadir uno.')}</p>`
  return heroHomeHTML() + `<main class="kn-main">${body}</main>`
}

const addCardHTML = (cat, group) => `<div class="kn-cw add"><button class="kn-card kn-add" type="button" data-add data-cat="${esc(cat)}" data-group="${esc(group)}">${icon('plus')}<span>${t('Añadir')}</span></button></div>`

function sectionHTML(sec) {
  const list = inSection(sec.name)
  const groups = groupsOf(list, sec.name)
  let n = 0
  const named = groups.filter(Boolean)
  const blocks = groups.map((g) => {
    const items = list.filter((s) => norm(groupOf(s)) === norm(g))
    if (!g && !items.length && named.length && !editing) return ''
    const gi = named.indexOf(g)
    const tools = editing && g ? `<span class="kn-lbl-tools">
        <button type="button" data-grp-move="-1" title="${t('Subir')}" aria-label="${t('Subir')}"${gi === 0 ? ' disabled' : ''}>${icon('up')}</button>
        <button type="button" data-grp-move="1" title="${t('Bajar')}" aria-label="${t('Bajar')}"${gi === named.length - 1 ? ' disabled' : ''}>${icon('down')}</button>
        <button type="button" data-grp-del title="${t('Quitar categoría')}" aria-label="${t('Quitar categoría')}">${icon('x')}</button></span>` : ''
    const head = g
      ? `<div class="kn-lbl"><span class="kn-lbl-name"${editing ? ` contenteditable="plaintext-only" spellcheck="false" title="${t('Clic para renombrar')}"` : ''}>${esc(editing ? g : grpLabel(sec, g))}</span><em>${items.length}</em><i></i>${tools}</div>`
      : ''
    return `<section class="kn-block kn-grp" data-cat="${esc(sec.name)}" data-group="${esc(g)}">${head}
      <div class="kn-cards" data-zone="cards">${items.map((s) => cardHTML(s, n++)).join('')}${editing ? addCardHTML(sec.name, g) : ''}</div></section>`
  }).join('')
  const art = sec.image ? pictureHTML(sec.image, 'kn-hero-img') : `<div class="kn-hero-img">${collageHTML(sec.name, sec.color)}</div>`
  return `<section class="kn-hero kn-page" style="--acc:${sec.color}">${art}
      <div class="kn-hero-in"><h1>${esc(secLabel(sec))}</h1>${secSub(sec) ? `<p class="kn-sub">${esc(secSub(sec))}</p>` : ''}
        <button class="kn-hero-edit" type="button" data-sec-edit="${esc(sec.name)}">${icon('edit')}${t('Editar sección')}</button></div>
    </section>
    <main class="kn-main" style="--acc:${sec.color}">${blocks || `<p class="kn-empty">${t('Esta sección está vacía. Pulsa el lápiz para añadir algo.')}</p>`}
      ${editing ? `<button class="kn-new" type="button" data-new-group>${icon('plus')}${t('Nueva categoría')}</button>` : ''}</main>`
}

/**
 * What opens inside KobaNet. From home, its own home address if it has one with HTTPS (K-Lab: home.<domain>, which the
 * DNS sends to the PC): straight from the house's network, without the VPS. An http:// one can't go inside an https
 * page, so those keep the remote address.
 */
const frameUrl = (s) => (atHome() && /^https:\/\//.test(s.localUrl ?? '') ? s.localUrl : serviceUrl(s))

function frameHTML(s) {
  return `<iframe class="kn-frame" src="${esc(frameUrl(s))}" title="${esc(nameOf(s))}" allow="clipboard-read; clipboard-write; fullscreen; microphone; autoplay; local-network-access; local-network"></iframe>`
}

/**
 * Where you are, next to the name: the path (the section as a pill with its colour; the page open inside KobaNet
 * after a chevron). When it doesn't fit, a round «back» button and the page's name instead. Nothing on the home page.
 */
function renderCrumb(r, s) {
  const el = $('#crumb')
  let html = ''
  if (r.sec) {
    const back = s ? secHref(r.sec.name) : '#/'
    // -- Where you can go back to is a pill (the section, with its colour); where you are, plain text after a chevron.
    const chev = '<svg class="kn-chev" viewBox="0 0 24 24" aria-hidden="true"><path d="m9 6 6 6-6 6"/></svg>'
    const path = s
      ? `<a class="kn-seg" href="${secHref(r.sec.name)}"><i></i>${esc(secLabel(r.sec))}</a>${chev}<span class="kn-page">${esc(nameOf(s))}</span>`
      : `${chev}<span class="kn-page">${esc(secLabel(r.sec))}</span>`
    html = `<a class="kn-back" href="${back}" title="${t('Volver')}" aria-label="${t('Volver')}"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="m15 6-6 6 6 6"/></svg></a>${path}`
    el.style.setProperty('--acc', r.sec.color)
  }
  el.hidden = !html
  if (el.dataset.html !== html) {
    el.innerHTML = html
    el.dataset.html = html
  }
  fitCrumb()
}

/** The whole path if it fits; if not (or the page's name would be cut), only «back» and the name. */
function fitCrumb() {
  const el = $('#crumb')
  if (el.hidden) return
  el.classList.remove('tight')
  const page = $('.kn-page', el)
  el.classList.toggle('tight', el.scrollWidth > el.clientWidth + 1 || (!!page && page.scrollWidth > page.clientWidth + 1))
}
addEventListener('resize', fitCrumb)
document.fonts?.ready.then(fitCrumb)

function renderView() {
  // -- Mid-drag the cards are being moved by hand: a state update waits until it ends.
  if (drag?.started) return
  const r = route()
  const framed = r.sec && r.id ? state.services.find((x) => x.id === r.id) : null
  renderCrumb(r, framed)
  document.body.classList.toggle('framed', !!framed)
  const view = $('#view')
  const key = JSON.stringify([location.hash, editing, atHome(), lang, state.layout, newGroups.get(norm(r.sec?.name ?? '')) ?? [],
    state.services.map((s) => [s.id, s.name, s.kind, s.mode, s.slug, s.url, s.icon, s.image, s.desc, s.embed, s.localUrl, catOf(s), s.group, favKey(s), hasProgram(s)])])
  if (key === viewKey) {
    // -- Only the state of what's on screen.
    for (const s of state.services) {
      for (const card of view.querySelectorAll(`a.kn-card[data-id="${s.id}"]`)) {
        card.className = cardClass(s) + (card.classList.contains('first') ? ' first' : '')
        const line = card.querySelector('.kn-line')
        const text = busyText(s) || (s.up ? whereLine(s) : t('Apagado'))
        if (line && line.textContent !== text) line.textContent = text
        retryFavicon(s, card)
      }
      for (const pin of view.querySelectorAll(`a.kn-pin[data-id="${s.id}"]`)) pin.className = `kn-pin ${s.up ? 'up' : 'down'}`
    }
    renderStatus()
    return
  }
  viewKey = key
  favRetried.clear()
  if (framed) {
    const frame = view.querySelector('iframe.kn-frame')
    // -- The same page already open: not loaded again (a state update mustn't reload it).
    if (!frame || frame.getAttribute('src') !== frameUrl(framed)) view.innerHTML = frameHTML(framed)
  } else {
    view.innerHTML = r.sec ? sectionHTML(r.sec) : homeHTML()
  }
  armFavicons(view)
  renderStatus()
}

// ── the top bar ─────────────────────────────────────────────────────

const kdesktop = () => state?.services.find((s) => s.kind === 'kdesktop')

/**
 * The bar's right side: the PC (its menu: wake / shut down…) and the Raspberry with a dot of their state, K-Desktop
 * (opens its page: local or remote as the rest), Local / Remote, edit and settings.
 */
function renderTop() {
  const box = $('#machines')
  // -- Only the PC: the Raspberry and K-Desktop are in its menu.
  const html = `<button class="kn-mach" id="pcBtn" type="button" aria-haspopup="menu" aria-label="PC">${icon('pc')}</button>`
  if (box.dataset.html !== html) {
    box.innerHTML = html
    box.dataset.html = html
  }
  // -- Local / Remote / Auto: in the settings («Conexión»).
  $('#findBtn').hidden = editing
  $('#editToggle').hidden = editing
  $('#editDone').hidden = !editing
  renderStatus()
  fitCrumb()
}

// ── layout: order, sections, groups, dragging ───────────────────────

/** Saves the order, sections and groups of the cards as they are in `next` (shown at once, then confirmed). */
async function saveOrder(next, okText = '') {
  const prev = state.services
  state = { ...state, services: next }
  render()
  try {
    await api('api/services/order', { method: 'POST', body: { items: next.map((s) => ({ id: s.id, category: s.category ?? '', group: s.group ?? '' })) } })
    if (okText) toast('ok', okText)
  } catch (err) {
    state = { ...state, services: prev }
    render()
    toast('error', t('No se pudo guardar'), err.message)
  }
}

/** Saves the layout (sections, pinned, home picture): shown at once, then confirmed by the server. */
async function saveLayoutData(next, okText = '') {
  const prev = state.layout
  state = { ...state, layout: next }
  render()
  try {
    await api('api/layout', { method: 'PUT', body: next })
    if (okText) toast('ok', okText)
    return true
  } catch (err) {
    state = { ...state, layout: prev }
    render()
    toast('error', t('No se pudo guardar'), err.message)
    return false
  }
}
/** The layout with every section listed (in the order on screen), ready to change and save. */
// -- Only the English names of categories that still exist: a category emptied or renamed doesn't leave its own behind.
const liveGroupsEn = (name, groupsEn = {}) => {
  const live = groupsOf(inSection(name), name).filter(Boolean).map(norm)
  return Object.fromEntries(Object.entries(groupsEn).filter(([g, en]) => en && live.includes(norm(g))))
}
const fullLayout = () => ({
  sections: sections().map(({ name, sub, image, accent, nameEn, subEn, groupsEn }) => ({ name, sub, image, accent, nameEn: nameEn ?? '', subEn: subEn ?? '', groupsEn: liveGroupsEn(name, groupsEn) })),
  pinned: [...(state.layout?.pinned ?? [])],
  home: { image: state.layout?.home?.image ?? '', columns: homeColumns() },
})

function togglePin(id, on) {
  const L = fullLayout()
  L.pinned = on ? [...L.pinned.filter((x) => x !== id), id] : L.pinned.filter((x) => x !== id)
  return saveLayoutData(L)
}

/** A group up or down inside its section: its cards are reordered in blocks. */
function moveGroup(sec, group, dir) {
  const list = inSection(sec)
  const groups = groupsOf(list, sec).filter(Boolean)
  const i = groups.findIndex((g) => norm(g) === norm(group)), j = i + dir
  if (i < 0 || j < 0 || j >= groups.length) return
  ;[groups[i], groups[j]] = [groups[j], groups[i]]
  const order = ['', ...groups]
  const sorted = order.flatMap((g) => list.filter((s) => norm(groupOf(s)) === norm(g)))
  // -- Saved in place: the cards of the other sections keep theirs.
  const ids = new Set(sorted.map((s) => s.id))
  let k = 0
  saveOrder(state.services.map((s) => (ids.has(s.id) ? sorted[k++] : s)))
  const fresh = newGroups.get(norm(sec))
  if (fresh) newGroups.set(norm(sec), groups.filter((g) => fresh.some((f) => norm(f) === norm(g))))
}

function renameGroup(sec, old, name) {
  name = String(name).trim().replace(/\s+/g, ' ').slice(0, 40)
  if (!name || name === old) return render()
  const fresh = newGroups.get(norm(sec))
  if (fresh?.some((g) => g === old)) newGroups.set(norm(sec), fresh.map((g) => (g === old ? name : g)))
  const list = inSection(sec)
  // -- The same name as another one (but for upper case): they merge.
  name = groupsOf(list, sec).find((g) => g !== old && norm(g) === norm(name)) ?? name
  if (!list.some((s) => groupOf(s) === old)) return (viewKey = '', render())
  // -- Its name in English goes with it (read before: once moved, the old one no longer exists).
  const en = sectionNamed(sec)?.groupsEn?.[old]
  saveOrder(state.services.map((s) => (norm(catOf(s)) === norm(sec) && groupOf(s) === old ? { ...s, group: name } : s)), t('Categoría renombrada'))
  const lay = fullLayout()
  const entry = lay.sections.find((x) => norm(x.name) === norm(sec))
  if (entry && en) {
    entry.groupsEn = { ...entry.groupsEn, [name]: en }
    saveLayoutData(lay)
  }
}

async function removeGroup(sec, group) {
  const list = inSection(sec).filter((s) => groupOf(s) === group)
  const fresh = newGroups.get(norm(sec))
  if (fresh) newGroups.set(norm(sec), fresh.filter((g) => g !== group))
  if (!list.length) return (viewKey = '', render())
  const yes = await confirmSheet({ title: t('¿Quitar la categoría {0}?', group), text: t('Sus {0} tarjetas se quedan en la sección, sin categoría.', list.length), ok: t('Quitar') })
  if (!yes) return
  saveOrder(state.services.map((s) => (norm(catOf(s)) === norm(sec) && groupOf(s) === group ? { ...s, group: '' } : s)))
}

function newGroup(sec) {
  const { el, close } = openSheet(`
    <h2>${t('Nueva categoría')}</h2>
    <form novalidate autocomplete="off"><label class="field"><span>${t('Nombre')}</span><input name="name" maxlength="40" placeholder="${t('Guías')}" required></label>
    <div class="sheet-buttons"><button class="btn" type="button" data-cancel>${t('Cancelar')}</button><button class="btn primary" type="submit">${t('Crear')}</button></div></form>`)
  const form = $('form', el)
  setTimeout(() => form.elements.namedItem('name').focus(), 200)
  $('[data-cancel]', el).onclick = close
  form.onsubmit = (e) => {
    e.preventDefault()
    const name = form.elements.namedItem('name').value.trim().replace(/\s+/g, ' ').slice(0, 40)
    if (!name) return
    newGroups.set(norm(sec), [...(newGroups.get(norm(sec)) ?? []), name])
    close()
    viewKey = ''
    render()
  }
}

// -- Dragging: cards (between groups and sections on screen), pinned cards and sections, each in its own kind of zone.
let drag = null
let dragEndedAt = 0

function dragStart(x, y) {
  const { item } = drag
  const r = item.getBoundingClientRect()
  const ghost = item.cloneNode(true)
  ghost.className = `${item.className} kn-ghost`
  ghost.style.width = `${r.width}px`
  ghost.style.height = `${r.height}px`
  document.body.append(ghost)
  drag = { ...drag, started: true, ghost, dx: x - r.left, dy: y - r.top, zone: item.closest('[data-zone]').dataset.zone }
  item.classList.add('kn-dragging')
  document.body.classList.add('is-dragging')
  navigator.vibrate?.(10)
  dragMove(x, y)
}

function dragMove(x, y) {
  const { ghost, item, zone } = drag
  ghost.style.transform = `translate(${x - drag.dx}px, ${y - drag.dy}px) scale(1.04)`
  const under = document.elementFromPoint(x, y)
  const box = under?.closest(`[data-zone="${zone}"]`) ?? under?.closest('.kn-grp')?.querySelector(`[data-zone="${zone}"]`)
  if (box) {
    // -- Before the first item after the pointer (reading order), or at the end (before its «Añadir»).
    const items = [...box.querySelectorAll(':scope > [data-drag]:not(.kn-dragging)')]
    const before = items.find((c) => {
      const r = c.getBoundingClientRect()
      return y < r.top || (y <= r.bottom && x < r.left + r.width / 2)
    }) ?? box.querySelector(':scope > .add')
    if (item.parentElement !== box || item.nextElementSibling !== before) box.insertBefore(item, before)
  }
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
  d.item.classList.remove('kn-dragging')
  document.body.classList.remove('is-dragging')
  viewKey = ''
  if (cancelled) return render()
  const view = $('#view')
  if (d.zone === 'pins') {
    const L = fullLayout()
    L.pinned = [...view.querySelectorAll('[data-zone="pins"] [data-drag]')].map((e) => e.dataset.id)
    return saveLayoutData(L)
  }
  if (d.zone === 'sections') {
    const order = [...view.querySelectorAll('[data-zone="sections"] [data-drag]')].map((e) => e.dataset.sec)
    const L = fullLayout()
    L.sections = order.map((n) => L.sections.find((x) => x.name === n)).filter(Boolean)
    return saveLayoutData(L)
  }
  // -- Cards: the ones on screen take the places they had in the list, in their new order, section and group.
  const placed = [...view.querySelectorAll('[data-zone="cards"] [data-drag]')].map((e) => {
    const grp = e.closest('.kn-grp')
    return { id: e.dataset.id, category: grp.dataset.cat, group: grp.dataset.group }
  })
  const byId = new Map(state.services.map((s) => [s.id, s]))
  const ids = new Set(placed.map((p) => p.id))
  const moved = placed.map((p) => ({ ...byId.get(p.id), category: p.category, group: p.group }))
  let k = 0
  const next = state.services.map((s) => (ids.has(s.id) ? moved[k++] : s))
  const sig = (arr) => arr.map((s) => `${s.id}|${catOf(s)}|${groupOf(s)}`).join()
  if (sig(next) === sig(state.services)) return render()
  saveOrder(next)
}

// -- Mouse: dragging starts after a few pixels. Finger: hold a moment, then drag (a quick swipe still scrolls).
document.addEventListener('pointerdown', (e) => {
  if (!editing || e.pointerType === 'touch' || e.button !== 0) return
  if (e.target.closest('button, [contenteditable]')) return
  const item = e.target.closest('#view [data-drag]')
  if (!item) return
  drag = { item, x0: e.clientX, y0: e.clientY, started: false }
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
  if (e.target.closest('button, [contenteditable]')) return
  const item = e.target.closest('#view [data-drag]')
  if (!item) return
  const p = e.touches[0]
  drag = { item, x0: p.clientX, y0: p.clientY, started: false, timer: setTimeout(() => drag && dragStart(drag.x0, drag.y0), 300) }
}, { passive: true })
document.addEventListener('touchmove', (e) => {
  if (!drag) return
  const p = e.touches[0]
  if (!drag.started) {
    // -- It moved before the hold: it's a scroll, not a drag.
    if (Math.hypot(p.clientX - drag.x0, p.clientY - drag.y0) > 10) { clearTimeout(drag.timer); drag = null }
    return
  }
  e.preventDefault()
  dragMove(p.clientX, p.clientY)
}, { passive: false })
document.addEventListener('touchend', () => dragEnd())
document.addEventListener('touchcancel', () => dragEnd(true))
// -- The browser's own dragging (of a link or its image) would steal the pointer: never on the cards.
document.addEventListener('dragstart', (e) => e.target.closest?.('#view') && e.preventDefault())
addEventListener('keydown', (e) => e.key === 'Escape' && drag?.started && dragEnd(true))

// -- Groups in edit mode: renamed by clicking their name, moved with their arrows.
document.addEventListener('keydown', (e) => {
  const el = e.target.closest?.('#view .kn-lbl-name[contenteditable]')
  if (!el) return
  if (e.key === 'Enter') { e.preventDefault(); el.blur() }
  if (e.key === 'Escape') { el.textContent = el.closest('.kn-grp').dataset.group; el.blur() }
})
document.addEventListener('focusout', (e) => {
  const el = e.target.closest?.('#view .kn-lbl-name[contenteditable]')
  if (!el || !editing) return
  const grp = el.closest('.kn-grp')
  renameGroup(grp.dataset.cat, grp.dataset.group, el.textContent)
})

function render() {
  if (!state) return
  document.body.classList.toggle('editing', editing)
  renderTop()
  renderView()
}

// -- The «Encendiendo… 0:23» counter moves on its own.
setInterval(() => state?.pc.waking && renderStatus(), 1000)

// ── state from the server ───────────────────────────────────────────

function applyState(next) {
  const prev = state
  state = { ...next, layout: next.layout ?? prev?.layout ?? { sections: [], pinned: [] } }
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
  let opened = false
  // -- Connected again (after the network changed, perhaps): maybe it's not where it was.
  events.onopen = () => { if (opened) checkWhere(); opened = true }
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

// ── the menu of a card: right click on a computer, long press on a phone ──

/** What can be done with a service right now. */
function menuItems(s) {
  const pcOff = s.target === 'pc' && !state.pc.online
  const paired = !!state.kdesktop?.paired
  const items = []
  if (s.up || !pcOff) {
    items.push({ go: 'web', icon: 'open', label: s.embed ? t('Abrir aquí') : t('Abrir la web'), sub: whereLine(s) })
    if (s.embed) items.push({ go: 'tab', icon: 'open', label: window.KobaNetApp?.openOutside ? t('Abrir en el navegador') : t('Abrir en una pestaña'), sub: serviceWhere(s) })
  }
  if (s.openCmd && !s.up) {
    if (!paired) items.push({ go: 'open', icon: 'play', label: t('Abrir programa'), sub: t('Falta emparejar el hub con K-Desktop'), disabled: true })
    else if (pcOff) items.push({ go: 'open', icon: 'power', label: t('Encender y abrir'), sub: state.rpi.online ? t('Enciende el PC y abre el programa') : t('La Raspberry no está conectada'), cls: 'accent', disabled: !state.rpi.online })
    else items.push({ go: 'open', icon: 'play', label: t('Abrir programa'), sub: t('Con su comando de K-Desktop'), cls: 'accent' })
  }
  if (s.closeCmd && s.up) {
    items.push({ go: 'close', icon: 'stop', label: t('Cerrar programa'), sub: paired ? t('Con su comando de K-Desktop') : t('Falta emparejar el hub con K-Desktop'), cls: 'danger', disabled: !paired })
  }
  if (pcOff && !s.openCmd) items.push({ go: 'wake', icon: 'power', label: t('Encender el PC'), sub: state.rpi.online ? '' : t('La Raspberry no está conectada'), cls: 'accent', disabled: !state.rpi.online })
  const pinned = (state.layout?.pinned ?? []).includes(s.id)
  items.push({ go: 'pin', icon: 'pin', label: pinned ? t('Quitar de fijados') : t('Fijar en el inicio') })
  return items
}

function doMenu(s, go) {
  if (go === 'web') {
    if (s.embed) navigate(cardHref(s))
    else window.open(openUrl(s), '_blank', 'noopener')
  } else if (go === 'tab') {
    // -- In KobaNet for Android a «tab» is the phone's browser (Chrome): the app has only one page.
    if (window.KobaNetApp?.openOutside) window.KobaNetApp.openOutside(serviceUrl(s))
    else window.open(serviceUrl(s), '_blank', 'noopener')
  }
  else if (go === 'wake') wake()
  else if (go === 'pin') togglePin(s.id, !(state.layout?.pinned ?? []).includes(s.id))
  else program(s, go)
}

const stateText = (s) => (busyOf(s) ? busyText(s) : s.up ? t('En marcha') : s.target === 'pc' && !state.pc.online ? t('El PC está apagado') : t('Cerrado'))

/** Phone: the menu comes up from the bottom. */
function menuSheet(s) {
  const rows = menuItems(s).map((i) => `<button class="row row-button ${i.cls ?? ''}" type="button" data-go="${i.go}" ${i.disabled ? 'disabled' : ''}>
      <span class="row-icon">${icon(i.icon)}</span>
      <span class="row-label">${esc(i.label)}${i.sub ? `<span class="row-sub">${esc(i.sub)}</span>` : ''}</span></button>`)
  const { el, close } = openSheet(`
    <h2>${esc(nameOf(s))}</h2>
    <p>${esc(stateText(s))}</p>
    <div class="group">${rows.join('')}</div>
    <div class="sheet-buttons"><button class="btn" type="button" data-cancel>${t('Cerrar')}</button></div>`)
  $('[data-cancel]', el).onclick = close
  el.querySelectorAll('[data-go]').forEach((b) => b.addEventListener('click', () => {
    close()
    doMenu(s, b.dataset.go)
  }))
}

/**
 * A small menu at a point (or under a button, «anchor»: clicking it again closes it): head and items
 * { go(), icon, label, sub?, cls, disabled }.
 */
let closeCtx = null
let ctxAnchor = null
function popMenu(x, y, head, items, { alignRight = false, anchor = null } = {}) {
  closeCtx?.()
  const menu = document.createElement('div')
  menu.className = 'ctx'
  menu.setAttribute('role', 'menu')
  // -- An item: { sep } a line; { img } a picture instead of an icon; { dot } a coloured dot; { on } the chosen one.
  const lead = (i) => (i.img ? `<img class="ctx-img" src="${esc(i.img)}" alt="">` : i.dot ? `<i class="ctx-dot" style="--c:${i.dot}"></i>` : icon(i.icon))
  menu.innerHTML = (head ? `<div class="ctx-head">${head}</div>` : '') +
    items.map((i, n) => i.sep ? '<div class="ctx-sep"></div>' : `<button class="ctx-item ${i.cls ?? ''}${i.on ? ' on' : ''}" type="button" role="menuitem" data-n="${n}" ${i.disabled ? 'disabled' : ''}>
      ${lead(i)}<span>${esc(i.label)}${i.sub ? `<small>${esc(i.sub)}</small>` : ''}</span>${i.on ? icon('check') : ''}</button>`).join('')
  ctxAnchor = anchor
  document.body.append(menu)
  const { width, height } = menu.getBoundingClientRect()
  const left = alignRight ? x - width : x
  menu.style.left = `${Math.max(8, Math.min(left, innerWidth - width - 8))}px`
  menu.style.top = `${Math.max(8, Math.min(y, innerHeight - height - 8))}px`
  let closed = false
  const close = () => {
    if (closed) return
    closed = true
    removeLayer(close)
    menu.remove()
    document.removeEventListener('pointerdown', outside, true)
    document.removeEventListener('keydown', key)
    removeEventListener('scroll', close, true)
    removeEventListener('resize', close)
    removeEventListener('blur', close)
    closeCtx = null
    ctxAnchor = null
  }
  const outside = (e) => !menu.contains(e.target) && !(anchor && e.target.closest(anchor)) && close()
  const key = (e) => e.key === 'Escape' && close()
  document.addEventListener('pointerdown', outside, true)
  document.addEventListener('keydown', key)
  addEventListener('scroll', close, true)
  addEventListener('resize', close)
  addEventListener('blur', close)
  closeCtx = close
  addLayer(close)
  menu.querySelectorAll('[data-n]').forEach((b) => b.addEventListener('click', () => {
    close()
    items[Number(b.dataset.n)].go()
  }))
  menu.querySelector('.ctx-item:not([disabled])')?.focus()
}

function menuAt(s, x, y) {
  popMenu(x, y, `<b>${esc(nameOf(s))}</b><span>${esc(stateText(s))}</span>`, menuItems(s).map((i) => ({ ...i, go: () => doMenu(s, i.go) })))
}

// -- Long press on a phone (iOS doesn't send «contextmenu» for it): 500 ms without moving.
let press = null
// -- When a long press opened the menu: the «contextmenu» and the click that come right after are ignored.
let pressOpened = 0
const justPressed = () => Date.now() - pressOpened < 900
const cardAt = (target) => target.closest('#view a.kn-card[data-id], #view a.kn-pin[data-id], .kn-find a.kn-find-it[data-id]')

document.addEventListener('pointerdown', (e) => {
  if (e.pointerType === 'mouse' || editing) return
  const card = cardAt(e.target)
  if (!card) return
  press = {
    x: e.clientX, y: e.clientY,
    timer: setTimeout(() => {
      const s = state.services.find((x) => x.id === card.dataset.id)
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
  const card = cardAt(e.target)
  if (!card) return
  // -- Editing: holding a card is for dragging it, not for the browser's link menu (Android).
  if (editing) return void e.preventDefault()
  e.preventDefault()
  const s = state.services.find((x) => x.id === card.dataset.id)
  if (!s || justPressed()) return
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
  if (editing) closeFinder()
  if (!editing) newGroups.clear()
  viewKey = ''
  render()
}

// ── search: the magnifier at the top, «/» or typing anywhere; a box over the page with what matches, in every
// ── section; ↑↓ choose, Enter opens, Esc closes ──

let findSel = 0

function finderHits(q) {
  q = norm(q)
  if (!q) return []
  const secName = (s) => (catOf(s) ? secLabel(sectionNamed(catOf(s)) ?? { name: catOf(s) }) : '')
  const hits = state.services.filter((s) => isCard(s) && [s.name, s.nameEn, s.desc, s.descEn, serviceWhere(s), catOf(s), secName(s), s.group].some((v) => norm(v).includes(q)))
  // -- Those whose name starts with it first.
  const rank = (s) => (norm(nameOf(s)).startsWith(q) ? 0 : norm(nameOf(s)).includes(q) ? 1 : 2)
  return hits.sort((a, b) => rank(a) - rank(b)).slice(0, 8).map((s) => ({ s, sec: secName(s) }))
}

function drawFinder() {
  const box = $('.kn-find')
  if (!box) return
  const q = $('input', box).value
  const hits = finderHits(q)
  findSel = Math.min(findSel, Math.max(hits.length - 1, 0))
  $('.kn-find-list', box).innerHTML = !q.trim()
    ? `<p class="kn-find-hint">${t('Escribe para buscar en todas las secciones')}<span><kbd>↑</kbd><kbd>↓</kbd> ${t('elegir')} · <kbd>↵</kbd> ${t('abrir')} · <kbd>Esc</kbd> ${t('cerrar')}</span></p>`
    : !hits.length
      ? `<p class="kn-find-hint">${t('Nada coincide con «{0}».', esc(q.trim()))}</p>`
      : hits.map(({ s, sec }, i) => `<a class="kn-find-it${i === findSel ? ' on' : ''}${s.up ? '' : ' down'}" href="${esc(cardHref(s))}"${s.embed ? '' : ' target="_blank" rel="noopener"'} data-id="${s.id}" draggable="false">
          <span class="tile-icon kn-find-ico" style="--h:${hue(s.name)}">${iconHTML(s)}</span>
          <span class="kn-find-tx"><b>${esc(nameOf(s))}</b><small>${esc([descOf(s), sec].filter(Boolean).join(' · '))}</small></span>
          ${s.up ? '' : `<em>${t('Apagado')}</em>`}</a>`).join('')
  armFavicons(box)
}

function openFinder() {
  if ($('.kn-find')) return void $('.kn-find input').focus()
  findSel = 0
  const box = document.createElement('div')
  box.className = 'kn-find'
  box.innerHTML = `<div class="kn-find-box" role="dialog" aria-label="${t('Buscar')}">
      <label class="kn-find-in">${icon('search')}<input placeholder="${t('Buscar servicios')}" autocomplete="off" spellcheck="false" aria-label="${t('Buscar servicios')}"></label>
      <div class="kn-find-list"></div>
    </div>`
  document.body.append(box)
  $('#findBtn').classList.add('on')
  const input = $('input', box)
  input.addEventListener('input', () => { findSel = 0; drawFinder() })
  input.addEventListener('keydown', (e) => {
    const items = box.querySelectorAll('.kn-find-it')
    if (e.key === 'Escape') { e.preventDefault(); return closeFinder() }
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault()
      if (!items.length) return
      findSel = (findSel + (e.key === 'ArrowDown' ? 1 : -1) + items.length) % items.length
      items.forEach((x, i) => x.classList.toggle('on', i === findSel))
      items[findSel].scrollIntoView({ block: 'nearest' })
    }
    if (e.key === 'Enter' && items[findSel]) { e.preventDefault(); items[findSel].click() }
  })
  // -- A click outside the box only closes it: the whole click stays on the shade (closing on «pointerdown» would let
  // -- the click that follows land on the card underneath). A result chosen: it opens (or its menu) and the box goes.
  let downOutside = false
  box.addEventListener('pointerdown', (e) => { downOutside = e.target === box })
  box.addEventListener('click', (e) => {
    if (e.target === box) {
      if (downOutside) closeFinder()
    } else if (e.target.closest('.kn-find-it')) setTimeout(closeFinder)
    downOutside = false
  })
  addLayer(closeFinder)
  drawFinder()
  input.focus()
}

function closeFinder() {
  const box = $('.kn-find')
  if (!box) return
  box.remove()
  $('#findBtn')?.classList.remove('on')
  removeLayer(closeFinder)
}

document.addEventListener('keydown', (e) => {
  const a = document.activeElement
  if (editing || e.ctrlKey || e.metaKey || e.altKey || /^(INPUT|TEXTAREA|SELECT)$/.test(a?.tagName) || a?.isContentEditable) return
  if (document.querySelector('.sheet-back, .ctx, .kn-find')) return
  if (e.key === '/') { e.preventDefault(); return void openFinder() }
  // -- Any other letter: the box opens and it goes there.
  if (e.key.length === 1 && e.key !== ' ') openFinder()
})

// -- Each card's light follows the pointer.
document.addEventListener('pointermove', (e) => {
  const c = e.target.closest?.('#view .kn-card, #view .kn-sec')
  if (!c || e.pointerType === 'touch') return
  const r = c.getBoundingClientRect()
  c.style.setProperty('--mx', `${e.clientX - r.left}px`)
  c.style.setProperty('--my', `${e.clientY - r.top}px`)
})

document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape' && editing && !document.querySelector('.sheet-back, .ctx') && !e.target.closest?.('[contenteditable]')) setEditing(false)
})

document.addEventListener('click', (e) => {
  // -- The click that ends a long press or a drag doesn't open the link.
  if ((justPressed() || Date.now() - dragEndedAt < 400) && cardAt(e.target)) return void e.preventDefault()
  if ((Date.now() - dragEndedAt < 400) && e.target.closest('#view a.kn-sec')) return void e.preventDefault()
  const b = e.target.closest('[data-wake], [data-add], [data-add-kd], [data-edit], [data-unpin], [data-sec-edit], [data-new-section], [data-new-group], [data-grp-move], [data-grp-del], [data-home-image], [data-cols], #pcBtn')
  if (b) {
    e.preventDefault()
    if (b.matches('[data-wake]')) return void wake()
    // -- Their menus: a second click on the same button closes it.
    if (b.matches('#pcBtn')) return void (ctxAnchor === '#pcBtn' ? closeCtx() : pcMenu())
    if (b.matches('[data-add]')) return void editService(null, { ...NEW_DEFAULTS, category: b.dataset.cat ?? '', group: b.dataset.group ?? '' })
    if (b.matches('[data-add-kd]')) return void editService(null, KDESKTOP_DEFAULTS)
    if (b.matches('[data-edit]')) return void editService(state.services.find((x) => x.id === b.dataset.edit))
    if (b.matches('[data-unpin]')) return void togglePin(b.dataset.unpin, false)
    if (b.matches('[data-sec-edit]')) return void editSection(b.dataset.secEdit)
    if (b.matches('[data-new-section]')) return void editSection(null)
    if (b.matches('[data-new-group]')) return void newGroup(route().sec?.name ?? '')
    if (b.matches('[data-home-image]')) return void homeImage()
    if (b.matches('[data-cols]')) return void setColumns(Number(b.dataset.cols))
    const grp = b.closest('.kn-grp')
    if (b.matches('[data-grp-move]')) return void moveGroup(grp.dataset.cat, grp.dataset.group, Number(b.dataset.grpMove))
    if (b.matches('[data-grp-del]')) return void removeGroup(grp.dataset.cat, grp.dataset.group)
    return
  }
  const card = cardAt(e.target)
  if (!card) return
  const s = state.services.find((x) => x.id === card.dataset.id)
  if (!s) return
  if (editing) {
    e.preventDefault()
    return void editService(s)
  }
  const busy = busyOf(s)
  if (busy) {
    e.preventDefault()
    return void toast('info', s.name, busyText(s))
  }
  if (s.up) return // -- the link opens the web (or the page inside KobaNet)
  // -- Closed or on a PC that is off: the menu, with what can be done.
  if (s.openCmd || (s.target === 'pc' && !state.pc.online)) {
    e.preventDefault()
    const mouse = e.pointerType ? e.pointerType === 'mouse' : matchMedia('(hover: hover)').matches
    // -- Opened with Enter (from the search): next to the card, not at the corner.
    const r = card.getBoundingClientRect()
    if (mouse) menuAt(s, e.clientX || r.left + 40, e.clientY || r.top + r.height / 2)
    else menuSheet(s)
  }
})

// ── pictures: a card's or a section's (IGDB through K-Log, a file or an address) ──

/** A picture → at most 1600 px wide, JPEG (a photo); keeps it small. */
const PHOTO_W = 1600
function photoData(img) {
  const k = Math.min(1, PHOTO_W / img.width)
  const c = document.createElement('canvas')
  c.width = Math.round(img.width * k)
  c.height = Math.round(img.height * k)
  c.getContext('2d').drawImage(img, 0, 0, c.width, c.height)
  return c.toDataURL('image/jpeg', 0.86)
}
const photoToDataUrl = async (file) => {
  const img = await createImageBitmap(file).catch(() => { throw new Error(t('Formato de imagen no soportado')) })
  return photoData(img)
}
/**
 * A picture saved from an address (or IGDB) made as one from the PC, when it's bigger than that: the hub downloads it,
 * the page shrinks it and saves the small one (the big one, unused, goes by itself).
 */
async function shrinkSaved(name) {
  if (/\.(svg|ico|gif)$/i.test(name)) return name
  try {
    const blob = await (await fetch(`api/${name}`)).blob()
    const img = await createImageBitmap(blob)
    if (img.width <= PHOTO_W && blob.size <= 400 * 1024) return name
    const data = photoData(img)
    if (data.length * 0.75 >= blob.size) return name
    const { icon: small } = await api('api/icons', { method: 'POST', body: { data, picture: true } })
    return small
  } catch {
    return name // -- couldn't: the one downloaded stays
  }
}

/** The picture chooser. Resolves with the saved picture («icons/…»), '' to remove it, or null (cancelled). */
function pickPicture(start = '') {
  return new Promise((resolve) => {
    let done = false
    const finish = (v) => { if (!done) { done = true; resolve(v) } }
    const { el, close } = openSheet(`
      <h2>${t('Imagen')}</h2>
      <div class="kn-pic-ways">
        <button class="kn-pic-drop" type="button" data-upload>${icon('upload')}<b>${t('Desde el PC')}</b><small>${t('Elige un archivo, arrástralo aquí o pégalo (Ctrl+V)')}</small></button>
        <div class="kn-pic-url"><span class="kn-pic-way">${icon('link')}<b>${t('Desde una dirección')}</b></span>
          <div class="icon-url"><input name="url" placeholder="https://…/imagen.jpg" spellcheck="false" autocapitalize="off" inputmode="url" data-url>
            <button class="btn small" type="button" data-url-use>${t('Usar')}</button></div></div>
      </div>
      <input type="file" accept="image/*" data-file hidden>
      <div class="kn-pic-igdb"><span class="kn-pic-way">${icon('image')}<b>${t('Buscar en IGDB')}</b><small>${t('Juegos: imágenes panorámicas y carátulas')}</small></span>
        <form class="kn-pic-search" data-search><input name="q" value="${esc(start)}" placeholder="${t('Nombre del juego')}" autocomplete="off" spellcheck="false">
          <button class="btn small primary" type="submit">${t('Buscar')}</button></form>
        <div class="kn-pics" data-results></div></div>
      <p class="form-error" role="alert"></p>
      <div class="sheet-buttons">
        <button class="btn-text danger" type="button" data-none>${t('Sin imagen')}</button><span class="grow"></span>
        <button class="btn" type="button" data-cancel-pic>${t('Cancelar')}</button>
      </div>`, { wide: true })
    new MutationObserver((_, obs) => { if (!el.isConnected) { obs.disconnect(); finish(null) } }).observe(document.body, { childList: true })
    const err = $('.form-error', el)
    const save = async (body) => {
      el.classList.add('busy')
      err.textContent = ''
      try {
        const { icon: saved } = await api('api/icons', { method: 'POST', body: { ...body, picture: true } })
        finish(body.url ? await shrinkSaved(saved) : saved)
        close()
      } catch (e) {
        err.textContent = e.message
      } finally {
        el.classList.remove('busy')
      }
    }
    const results = $('[data-results]', el)
    const search = async () => {
      const q = $('[data-search] input', el).value.trim()
      if (!q) return
      results.innerHTML = `<p class="muted">${t('Buscando…')}</p>`
      try {
        const { results: list } = await api(`api/pictures?q=${encodeURIComponent(q)}`)
        const tiles = list.flatMap((g) => [g.art && { ...g.art, cls: 'art', g }, g.cover && { ...g.cover, cls: 'cover', g }].filter(Boolean))
        results.innerHTML = tiles.length
          ? tiles.map((p) => `<button type="button" class="kn-pic-opt ${p.cls}" data-pic="${esc(p.url)}" title="${esc(p.g.name)}${p.g.year ? ` (${p.g.year})` : ''}"><img src="${esc(p.thumb)}" alt="" loading="lazy"><span>${esc(p.g.name)}</span></button>`).join('')
          : `<p class="muted">${t('Nada en IGDB con ese nombre.')}</p>`
      } catch (e) {
        results.innerHTML = `<p class="muted">${esc(e.message)}</p>`
      }
    }
    $('[data-search]', el).onsubmit = (e) => { e.preventDefault(); search() }
    results.addEventListener('click', (e) => {
      const b = e.target.closest('[data-pic]')
      if (b) save({ url: b.dataset.pic })
    })
    $('[data-url-use]', el).onclick = () => {
      const u = $('[data-url]', el).value.trim()
      if (u) save({ url: /^https?:\/\//i.test(u) ? u : `https://${u}` })
    }
    $('[data-none]', el).onclick = () => { finish(''); close() }
    $('[data-upload]', el).onclick = () => $('[data-file]', el).click()
    const useFile = async (file) => {
      if (!file?.type.startsWith('image/')) return void (err.textContent = t('Eso no es una imagen'))
      try {
        await save({ data: await photoToDataUrl(file) })
      } catch (e) {
        err.textContent = e.message
      }
    }
    $('[data-file]', el).onchange = (e) => { const f = e.target.files[0]; e.target.value = ''; if (f) useFile(f) }
    $('[data-cancel-pic]', el).onclick = () => { finish(null); close() }
    // -- A file dropped anywhere on the panel.
    el.addEventListener('dragover', (e) => { e.preventDefault(); $('.kn-pic-drop', el).classList.add('over') })
    el.addEventListener('dragleave', (e) => { if (!el.contains(e.relatedTarget)) $('.kn-pic-drop', el).classList.remove('over') })
    el.addEventListener('drop', (e) => {
      e.preventDefault()
      $('.kn-pic-drop', el).classList.remove('over')
      const f = e.dataTransfer?.files?.[0]
      if (f) useFile(f)
    })
    el.addEventListener('paste', (e) => {
      const item = [...(e.clipboardData?.items ?? [])].find((i) => i.type.startsWith('image/'))
      if (item) { e.preventDefault(); useFile(item.getAsFile()) }
    })
    if (start) search()
  })
}

async function homeImage() {
  const pic = await pickPicture('')
  if (pic === null) return
  const L = fullLayout()
  L.home = { image: pic }
  saveLayoutData(L)
}

// ── a section: its name, line, colour and picture ───────────────────

function editSection(name) {
  const old = name ? sectionNamed(name) : null
  let image = old?.image ?? ''
  let accent = old?.accent || ''
  const count = old ? inSection(old.name).length : 0
  // -- Its categories, to give each one its name in English.
  const groups = old ? groupsOf(inSection(old.name), old.name).filter(Boolean) : []
  const { el, close } = openSheet(`
    <h2>${old ? t('Editar {0}', esc(old.name)) : t('Nueva sección')}</h2>
    <form novalidate autocomplete="off">
      <div class="field-row">
        <label class="field" data-field="name"><span>Nombre</span><input name="name" maxlength="40" value="${esc(old?.name ?? '')}" placeholder="${t('Juegos')}" required></label>
        <label class="field"><span>Name</span><input name="nameEn" maxlength="40" value="${esc(old?.nameEn ?? '')}" placeholder="${t('Igual')}"></label>
      </div>
      <div class="field-row">
        <label class="field"><span>Descripción</span><input name="sub" maxlength="80" value="${esc(old?.sub ?? '')}" placeholder="${t('Guías, mapas y herramientas')}"></label>
        <label class="field"><span>Description</span><input name="subEn" maxlength="80" value="${esc(old?.subEn ?? '')}" placeholder="${t('Igual')}"></label>
      </div>
      ${groups.length ? `<div class="field"><span>Categorías · Categories</span><div class="kn-grp-en">${groups.map((g) => `
        <div class="kn-grp-row"><input data-grp="${esc(g)}" maxlength="40" value="${esc(g)}" placeholder="${esc(g)}" aria-label="Categoría"><input data-grp-en="${esc(g)}" maxlength="40" value="${esc(old?.groupsEn?.[g] ?? '')}" placeholder="${t('Igual')}" aria-label="Category"></div>`).join('')}</div></div>` : ''}
      <div class="field"><span>${t('Color')}</span><div class="kn-swatches">${ACCENT_ORDER.map((a) => `<button type="button" data-accent="${a}" style="--c:${ACCENTS[a]}" title="${a}"></button>`).join('')}</div></div>
      <div class="field"><span>${t('Imagen')}</span>
        <div class="kn-pic-field"><div class="kn-pic-prev" data-prev></div>
          <div><button class="btn small" type="button" data-pick>${icon('image')}${t('Elegir imagen')}</button>
          <small class="hint">${t('Sin imagen, se usa un mosaico con los iconos de la sección.')}</small></div></div></div>
      <p class="form-error" role="alert"></p>
      <div class="sheet-buttons">
        ${old ? `<button class="btn-text danger" type="button" data-delete>${t('Quitar sección')}</button><span class="grow"></span>` : ''}
        <button class="btn" type="button" data-cancel>${t('Cancelar')}</button>
        <button class="btn primary" type="submit">${old ? t('Guardar') : t('Crear')}</button>
      </div>
    </form>`, { keepOpen: true })
  const form = $('form', el)
  const color = () => ACCENTS[accent] || old?.color || ACCENTS[ACCENT_ORDER[sections().length % ACCENT_ORDER.length]]
  const paint = () => {
    el.querySelectorAll('[data-accent]').forEach((b) => b.classList.toggle('on', ACCENTS[b.dataset.accent] === color()))
    $('[data-prev]', el).innerHTML = image ? pictureHTML(image, 'kn-pic') : collageHTML(form.elements.namedItem('name').value || old?.name || '', color())
  }
  paint()
  if (!old) setTimeout(() => form.elements.namedItem('name').focus(), 250)
  el.addEventListener('click', (e) => {
    const a = e.target.closest('[data-accent]')
    if (a) { accent = a.dataset.accent; paint() }
  })
  $('[data-pick]', el).onclick = async () => {
    const pic = await pickPicture(form.elements.namedItem('name').value)
    if (pic !== null) { image = pic; paint() }
  }
  $('[data-cancel]', el).onclick = close
  form.onsubmit = async (e) => {
    e.preventDefault()
    const newName = form.elements.namedItem('name').value.trim().replace(/\s+/g, ' ').slice(0, 40)
    if (!newName) return void ($('.form-error', el).textContent = t('Ponle un nombre'))
    const clash = sections().find((x) => norm(x.name) === norm(newName) && (!old || norm(x.name) !== norm(old.name)))
    if (clash) return void ($('.form-error', el).textContent = t('Ya hay una sección «{0}»', clash.name))
    const L = fullLayout()
    // -- Its categories, maybe renamed (empty: as they were; the same name as another one: they merge).
    const ren = new Map()
    for (const input of el.querySelectorAll('[data-grp]')) {
      const g = input.dataset.grp
      let to = input.value.trim().replace(/\s+/g, ' ').slice(0, 40) || g
      to = [...ren.values()].find((x) => norm(x) === norm(to)) ?? to
      ren.set(g, to)
    }
    const groupsEn = {}
    for (const input of el.querySelectorAll('[data-grp-en]')) {
      const to = ren.get(input.dataset.grpEn) ?? input.dataset.grpEn
      if (input.value.trim() && !groupsEn[to]) groupsEn[to] = input.value.trim()
    }
    const entry = {
      name: newName, sub: form.elements.namedItem('sub').value.trim(), image, accent: accent || ACCENT_ORDER.find((k) => ACCENTS[k] === color()) || '',
      nameEn: form.elements.namedItem('nameEn').value.trim(), subEn: form.elements.namedItem('subEn').value.trim(), groupsEn,
    }
    if (old) L.sections = L.sections.map((x) => (norm(x.name) === norm(old.name) ? entry : x))
    else L.sections.push(entry)
    close()
    // -- Renamed (it or its categories): its cards move with it (first the layout, so the section keeps its place and look).
    const renamed = old && newName !== old.name
    const grpRenamed = [...ren].some(([a, b]) => a !== b)
    if (await saveLayoutData(L, old ? t('Sección guardada') : t('Sección creada')) && (renamed || grpRenamed)) {
      const fresh = newGroups.get(norm(old.name))
      if (fresh) {
        newGroups.delete(norm(old.name))
        newGroups.set(norm(newName), [...new Set(fresh.map((g) => ren.get(g) ?? g))])
      }
      saveOrder(state.services.map((s) => (norm(catOf(s)) === norm(old.name) ? { ...s, category: newName, group: ren.get(groupOf(s)) ?? s.group } : s)))
      if (renamed && route().sec) navigate(secHref(newName))
    }
  }
  $('[data-delete]', el)?.addEventListener('click', async () => {
    close()
    const yes = await confirmSheet({
      title: t('¿Quitar la sección {0}?', old.name),
      text: count ? t('Sus {0} tarjetas pasan al inicio, sin sección. No se borra ninguna.', count) : t('Está vacía.'),
      ok: t('Quitar'), danger: true,
    })
    if (!yes) return
    const L = fullLayout()
    L.sections = L.sections.filter((x) => norm(x.name) !== norm(old.name))
    if (await saveLayoutData(L, t('Sección quitada')) && count) {
      saveOrder(state.services.map((s) => (norm(catOf(s)) === norm(old.name) ? { ...s, category: '', group: '' } : s)))
    }
    if (route().sec) navigate('#/')
  })
}

// ── settings (the gear): what used to be the edit mode's tools ─────

/** Settings: one panel, the list on the left and the chosen section on the right (on a phone, tabs on top). */
const SETTINGS = [
  ['where', 'link', 'Conexión', 'Local, remoto o automático'],
  ['access', 'key', 'Accesos', 'K-Desktop, móviles y navegadores'],
  ['wake', 'power', 'Encender desde fuera', 'Para K-Desktop'],
  ['services', 'server', 'Servicios', 'Copia y Caddy'],
  ['lang', 'globe', 'Idioma', 'Español · English'],
  ['status', 'activity', 'Estado', 'VPS y datos de Orange'],
]
let settingsOpen = 'where'

function settingsSheet(start = settingsOpen) {
  const items = SETTINGS.filter(([id]) => id !== 'where' || state.pcLan)
  if (!items.some(([id]) => id === start)) start = items[0][0]
  const { el, close } = openSheet(`
    <h2>${t('Ajustes')}</h2>
    <div class="kn-set">
      <nav class="kn-set-nav">${items.map(([id, ic, name, sub]) => `
        <button type="button" data-set="${id}">${icon(ic)}<span>${t(name)}<small>${t(sub)}</small></span></button>`).join('')}</nav>
      <div class="kn-set-body" data-set-body></div>
    </div>`, { wide: true })
  const body = $('[data-set-body]', el)

  const show = (id) => {
    settingsOpen = id
    el.querySelectorAll('[data-set]').forEach((b) => b.classList.toggle('on', b.dataset.set === id))
    if (id === 'status') return void statusPanel(body, { api, t, lang, onLevel: gearLevel })
    if (id === 'access') return void accessPanel(body)
    if (id === 'wake') return void wakePanel(body)
    if (id === 'where') {
      body.innerHTML = `
        <h3>${t('Conexión')}</h3>
        <p>${t('Desde casa, los servicios del PC se abren por la red de casa ({0}), sin pasar por el VPS. Fuera, por {1}.', esc(state.pcLan), esc(location.hostname))}</p>
        <div class="field"><span>${t('Abrir los servicios del PC')}</span>${seg('where', [['auto', t('Auto')], ['home', t('Local')], ['away', t('Remote')]], whereMode)}</div>
        <div class="note" data-where-note>${whereNote()}</div>`
      return
    }
    if (id === 'services') {
      body.innerHTML = `
        <h3>${t('Servicios')}</h3>
        <div class="group">
          <button class="row row-button" type="button" data-do="export"><span class="row-icon">${icon('download')}</span><span class="row-label">${t('Exportar servicios')}<span class="row-sub">${t('Un archivo JSON con todos')}</span></span></button>
          <button class="row row-button" type="button" data-do="import"><span class="row-icon">${icon('upload')}</span><span class="row-label">${t('Importar servicios')}<span class="row-sub">${t('Los que ya existen se sobrescriben')}</span></span></button>
          <button class="row row-button" type="button" data-do="caddy"><span class="row-icon">${icon('refresh')}</span><span class="row-label">${t('Recargar Caddy')}<span class="row-sub">${t('Con el Caddyfile base y los servicios')}</span></span></button>
        </div>`
      return
    }
    if (id === 'lang') {
      body.innerHTML = `<h3>${t('Idioma')}</h3><div class="field"><span>${t('Idioma de la página')}</span>${seg('lang', [['es', 'Español'], ['en', 'English']], lang)}</div>`
    }
  }

  el.addEventListener('click', (e) => {
    const nav = e.target.closest('[data-set]')
    if (nav) return show(nav.dataset.set)
    const act = e.target.closest('[data-do]')
    if (act) return void ({ export: exportServices, import: importServices, caddy: reloadCaddy })[act.dataset.do]()
    const s = e.target.closest('[data-seg] button')
    if (s) {
      const group = s.closest('[data-seg]')
      group.querySelectorAll('button').forEach((x) => x.classList.toggle('active', x === s))
      if (group.dataset.seg === 'where') setWhere(s.dataset.value)
      if (group.dataset.seg === 'lang') { setLang(s.dataset.value); close(); settingsSheet('lang') }
    }
  })
  show(start)
}


// ── editor ──────────────────────────────────────────────────────────

const KDESKTOP_DEFAULTS = {
  name: 'K-Desktop', kind: 'kdesktop', target: 'pc', host: '', port: 2502, tls: false,
  mode: 'path', slug: 'kdesktop', strip: false, auth: false, open: [],
  startPath: '', openWs: false, stream: false, subdomains: false, compress: false, manual: false, caddy: '', icon: '', category: '',
  group: '', desc: '', image: '', embed: false, localUrl: '',
}
const NEW_DEFAULTS = {
  name: '', kind: 'web', url: '', target: 'pc', host: '', port: '', tls: false,
  mode: 'subdomain', slug: '', strip: false, auth: true, open: [], openCmd: '', closeCmd: '', icon: '', category: '',
  startPath: '', openWs: false, stream: false, subdomains: false, compress: false, manual: false,
  group: '', desc: '', image: '', embed: false, localUrl: '',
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
    note.textContent = t('Empareja el hub con K-Desktop (Ajustes → Accesos) para elegir sus comandos.')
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
      <div class="kn-ed-cols"><div class="kn-ed-col">
      <div class="field-row">
        <label class="field" data-field="name">${isKd ? `<span>${t('Nombre')}</span>` : '<span>Nombre</span>'}<input name="name" maxlength="40" value="${esc(s.name)}" placeholder="Navidrome" required></label>
        ${isKd ? '' : `<label class="field" data-field="nameEn"><span>Name</span><input name="nameEn" maxlength="40" value="${esc(s.nameEn ?? '')}" placeholder="${t('Igual')}"></label>`}
      </div>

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

      ${isKd ? '' : `
      <div class="field-row">
        <label class="field" data-field="desc"><span>Descripción</span>
          <input name="desc" maxlength="80" value="${esc(s.desc ?? '')}" placeholder="${t('Opcional: una línea bajo el nombre')}"></label>
        <label class="field" data-field="descEn"><span>Description</span>
          <input name="descEn" maxlength="80" value="${esc(s.descEn ?? '')}" placeholder="${t('Igual')}"></label>
      </div>

      <div class="field-row">
        <label class="field" data-field="category"><span>Sección</span>
          <input name="category" maxlength="40" value="${esc(s.category ?? '')}" placeholder="${t('Ninguna: en el inicio')}" autocomplete="off"></label>
        <label class="field" data-field="categoryEn"><span>Section</span>
          <input name="categoryEn" maxlength="40" value="${esc(sectionNamed(s.category ?? '')?.nameEn ?? '')}" placeholder="${t('Igual')}" autocomplete="off"></label>
      </div>
      <div class="field-row">
        <label class="field" data-field="group"><span>Categoría</span>
          <input name="group" maxlength="40" value="${esc(s.group ?? '')}" placeholder="${t('Opcional')}" autocomplete="off"></label>
        <label class="field" data-field="groupEn"><span>Category</span>
          <input name="groupEn" maxlength="40" value="${esc(sectionNamed(s.category ?? '')?.groupsEn?.[groupOf(s)] ?? '')}" placeholder="${t('Igual')}" autocomplete="off"></label>
      </div>

      <div class="field" data-field="image"><span>${t('Imagen de la tarjeta')}</span>
        <div class="kn-pic-field"><div class="kn-pic-prev wide" data-image-prev></div>
          <div><button class="btn small" type="button" data-image-pick>${icon('image')}${t('Elegir imagen')}</button>
          <small class="hint">${t('Sin imagen, la tarjeta lleva su icono sobre su propio color.')}</small></div></div></div>

      ${switchRow('embed', t('Abrir dentro de KobaNet'), t('Como una página más, con «‹» para volver (las guías de juegos, por ejemplo). Si no, en una pestaña nueva.'), s.embed)}
      ${switchRow('pinned', t('Fijar en el inicio'), t('Arriba del todo, en «Fijados».'), !!existing && (state.layout?.pinned ?? []).includes(existing.id))}`}

      </div><div class="kn-ed-col">
      ${isKd ? '' : `<div class="field" data-field="kind"><span>${t('Qué es')}</span>${seg('kind', [['web', t('Servicio')], ['link', t('Enlace')]], s.kind === 'link' ? 'link' : 'web')}
        <small class="hint" data-hint="link">${t('Solo una baldosa que abre esa web. No toca Caddy: para lo que ya tiene su propio bloque (Gitea, Vaultwarden…) o webs de fuera.')}</small></div>`}

      <label class="field" data-field="url" ${s.kind === 'link' ? '' : 'hidden'}><span>${t('Dirección')}</span>
        <input name="url" value="${esc(s.url ?? '')}" placeholder="https://gitea.${esc(host)}" spellcheck="false" autocapitalize="off" inputmode="url"></label>

      ${state.pcLan ? `<label class="field" data-field="localUrl"><span>${t('Dirección desde casa (opcional)')}</span>
        <input name="localUrl" value="${esc(s.localUrl ?? '')}" placeholder="${esc(localUrl({ ...s, localUrl: '' }) || `http://${state.pcLan}:8080`)}" spellcheck="false" autocapitalize="off" inputmode="url">
        <small class="hint">${t('Vacía: la de su puerto en el PC ({0}), si es del PC.', esc(state.pcLan))} ${t('Con https://, también se abre así dentro de KobaNet.')}</small></label>` : ''}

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

      <details class="adv" data-group="access" data-fold="access">
        <summary><span>${t('Conexión y acceso')}</span><em data-access-sum></em></summary>
        ${switchRow('tls', t('El servicio usa HTTPS'), t('Con su propio certificado (Sunshine, por ejemplo). No se comprueba.'), s.tls)}
        ${switchRow('auth', t('Pedir Authelia'), t('Inicio de sesión antes de entrar.'), s.auth)}
        <label class="field" data-field="open" ${s.auth ? '' : 'hidden'}><span>${t('Rutas sin Authelia (opcional)')}</span>
          <input name="open" value="${esc(s.open.join(', '))}" placeholder="/rest/*" spellcheck="false" autocapitalize="off">
          <small class="hint">${t('Separadas por comas, dentro del servicio. Ej. <code>/rest/*</code> para las apps de móvil de Navidrome.')}</small>
        </label>
      </details>

      <details class="adv" data-fold="adv">
        <summary><span>${t('Opciones avanzadas')}</span></summary>
        <label class="field" data-field="startPath"><span>${t('Ruta de inicio (opcional)')}</span>
          <input name="startPath" value="${esc(s.startPath ?? '')}" placeholder="/ui/" spellcheck="false" autocapitalize="off">
          <small class="hint">${t('Si la app no empieza en «/»: su raíz te lleva ahí (llama-swap <code>/ui/</code>, mcpo <code>/docs/</code>, kokoro <code>/web/</code>).')}</small>
        </label>
        ${switchRow('openWs', t('WebSockets sin Authelia'), t('Para apps que abren conexiones en directo sin la sesión (ComfyUI y su progreso).'), s.openWs)}
        ${switchRow('stream', t('Sin búfer'), t('Las respuestas salen según llegan (<code>flush_interval -1</code>): ComfyUI, chats de IA.'), s.stream)}
        ${switchRow('subdomains', t('Subdominios propios'), t('También <code>*.{0}.dominio</code>, con el mismo acceso: K-Lab abre ahí la web de cada programa. Necesita el registro DNS <code>*.{0}</code>.', esc(s.slug || 'nombre')), s.subdomains)}
        ${switchRow('compress', t('Comprimir'), t('Respuestas comprimidas (<code>encode zstd gzip</code>).'), s.compress)}
        ${switchRow('manual', t('Caddy a mano'), t('Escribes tú lo que va dentro de su bloque de Caddy, para lo que estas opciones no cubren. Empieza con lo que el hub pondría.'), s.manual)}
        <label class="field" data-field="caddy" ${s.manual ? '' : 'hidden'}>
          <span>${t('Bloque de Caddy')}</span>
          <textarea name="caddy" rows="12" spellcheck="false" autocapitalize="off" autocomplete="off">${esc(s.caddy ?? '')}</textarea>
          <small class="hint" data-caddy-hint></small>
        </label>
      </details>

      ${isKd ? '' : `
      <details class="adv" data-group="prog" data-fold="prog">
        <summary><span>${t('Programa en el PC')}</span></summary>
        <p class="hint" data-prog-note></p>
        <label class="field" data-field="openCmd"><span>${t('Comando para abrir')}</span><select name="openCmd"><option value="">${t('— Ninguno —')}</option></select></label>
        <label class="field" data-field="closeCmd"><span>${t('Comando para cerrar')}</span><select name="closeCmd"><option value="">${t('— Ninguno —')}</option></select></label>
      </details>`}
      </div>

      </div></div>
      <p class="form-error" role="alert"></p>
      <div class="sheet-buttons">
        ${existing ? `<button class="btn-text danger" type="button" data-delete>${t('Quitar servicio')}</button><span class="grow"></span>` : ''}
        <button class="btn" type="button" data-cancel>${t('Cancelar')}</button>
        <button class="btn primary" type="submit">${existing ? t('Guardar') : t('Añadir')}</button>
      </div>
    </form>`, { keepOpen: true, wide: true })

  // -- The folding groups stay as you last left them (closed the first time), in this browser.
  const FOLDS = 'kn-editor-open'
  let unfolded = []
  try { unfolded = JSON.parse(localStorage.getItem(FOLDS)) || [] } catch { /* none */ }
  for (const d of el.querySelectorAll('details[data-fold]')) {
    d.open = unfolded.includes(d.dataset.fold)
    d.addEventListener('toggle', () => {
      // -- Unfolded by an error (a field to fix inside), not by you: not remembered.
      if (d.dataset.byError) return void delete d.dataset.byError
      const now = new Set(unfolded)
      d.open ? now.add(d.dataset.fold) : now.delete(d.dataset.fold)
      unfolded = [...now]
      try { localStorage.setItem(FOLDS, JSON.stringify(unfolded)) } catch { /* no storage */ }
    })
  }

  const form = $('form', el)
  const F = new Proxy({}, { get: (_, key) => form.elements.namedItem(key) })
  const values = { kind: s.kind, target: s.target, mode: s.mode }
  // -- The card's picture ('' = none: its icon on its colour).
  let dlgImage = s.image ?? ''
  const imagePreview = () => {
    const box = $('[data-image-prev]', el)
    if (box) box.innerHTML = dlgImage ? pictureHTML(dlgImage, 'kn-pic') : `<span class="muted">${t('Sin imagen')}</span>`
  }
  if (!isKd) {
    combo(F.category, sections().map((x) => x.name))
    // -- The categories offered are those of the section chosen (the same list, refilled when it changes).
    const grpOpts = []
    const fillGroups = () => grpOpts.splice(0, grpOpts.length, ...groupsOf(inSection(F.category.value), F.category.value).filter(Boolean))
    fillGroups()
    combo(F.group, grpOpts)
    // -- Their names in English are the section's: an existing one brings its own (until written by hand here).
    let catEnTouched = false, grpEnTouched = false
    F.categoryEn.addEventListener('input', () => { catEnTouched = true })
    F.groupEn.addEventListener('input', () => { grpEnTouched = true })
    const fillGroupEn = () => {
      if (!grpEnTouched) F.groupEn.value = sectionNamed(F.category.value)?.groupsEn?.[groupsOf(inSection(F.category.value), F.category.value).find((g) => g && norm(g) === norm(F.group.value)) ?? F.group.value.trim()] ?? ''
    }
    F.category.addEventListener('input', () => {
      if (!catEnTouched) F.categoryEn.value = sectionNamed(F.category.value)?.nameEn ?? ''
      fillGroups()
      fillGroupEn()
    })
    F.group.addEventListener('input', fillGroupEn)
    imagePreview()
    $('[data-image-pick]', el).onclick = async () => {
      const pic = await pickPicture(F.name.value.trim())
      if (pic !== null) { dlgImage = pic; imagePreview() }
    }
  }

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
    $('[data-row="subdomains"]', el).hidden = path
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
    subdomains: F.subdomains.checked,
    compress: F.compress.checked,
    manual: F.manual.checked,
    caddy: F.caddy.value,
    icon: dlgIcon,
    // -- «juegos» when «Juegos» already exists: the existing one.
    category: F.category ? sections().map((x) => x.name).find((c) => norm(c) === norm(F.category.value)) ?? F.category.value : (s.category ?? ''),
    group: F.group ? groupsOf(inSection(F.category.value), F.category.value).find((g) => g && norm(g) === norm(F.group.value)) ?? F.group.value : (s.group ?? ''),
    desc: F.desc?.value ?? s.desc ?? '',
    nameEn: F.nameEn?.value ?? s.nameEn ?? '',
    descEn: F.descEn?.value ?? s.descEn ?? '',
    image: isKd ? '' : dlgImage,
    embed: F.embed?.checked ?? false,
    localUrl: F.localUrl?.value ?? s.localUrl ?? '',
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
      const fold = field.closest('details')
      if (fold && !fold.open) { fold.dataset.byError = '1'; fold.open = true } // -- inside a folded group: unfold it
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
      const saved = existing ? await api(`api/services/${existing.id}`, { method: 'PUT', body }) : await api('api/services', { method: 'POST', body })
      close()
      // -- What's the layout's, not the service's: pinned or not, and the English names of its section and category.
      if (F.pinned && saved?.id) {
        const L = fullLayout()
        let changed = false
        const was = L.pinned.includes(saved.id)
        if (F.pinned.checked !== was) {
          L.pinned = F.pinned.checked ? [...L.pinned, saved.id] : L.pinned.filter((x) => x !== saved.id)
          changed = true
        }
        const cat = body.category.trim(), grp = body.group.trim().replace(/\s+/g, ' ')
        if (cat) {
          let entry = L.sections.find((x) => norm(x.name) === norm(cat))
          if (!entry) L.sections.push(entry = { name: cat, sub: '', image: '', accent: '', nameEn: '', subEn: '', groupsEn: {} })
          const catEn = F.categoryEn.value.trim(), grpEn = F.groupEn.value.trim()
          if ((entry.nameEn ?? '') !== catEn) { entry.nameEn = catEn; changed = true }
          if (grp && (entry.groupsEn?.[grp] ?? '') !== grpEn) {
            entry.groupsEn = { ...entry.groupsEn, [grp]: grpEn }
            if (!grpEn) delete entry.groupsEn[grp]
            changed = true
          }
        }
        if (changed) saveLayoutData(L)
      }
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

/** The settings' «Encender desde fuera»: what K-Desktop needs for its «Encender mediante URL». Drawn into `el`. */
async function wakePanel(el) {
  el.innerHTML = `<h3>${t('Encender desde fuera')}</h3><p class="muted">${t('Cargando…')}</p>`
  let info
  try {
    info = await api('api/wake-link')
  } catch (err) {
    el.innerHTML = `<h3>${t('Encender desde fuera')}</h3><div class="note">${esc(err.message)}</div>`
    return
  }
  if (!info.enabled) {
    el.innerHTML = `<h3>${t('Encender desde fuera')}</h3><p>${t('Falta <code>WAKE_TOKEN</code> en <code>/etc/projectai/projectai.conf</code>. <code>install.sh</code> lo genera si está vacío.')}</p>`
    return
  }
  const url = `${location.origin}${info.path}`
  el.innerHTML = `
    <h3>${t('Encender desde fuera')}</h3>
    <p>${t('En K-Desktop: <b>Ajustes → Web → Encender mediante URL</b>. Así la app de Android enciende el PC desde fuera de casa, por la Raspberry.')}</p>
    <div class="kv">
      <div><span>URL</span><code>${esc(url)}<button type="button" data-copy="${esc(url)}">${t('Copiar')}</button></code></div>
      <div><span>${t('Método')}</span><code>POST</code></div>
      <div><span>${t('Cabecera')}</span><code>${esc(info.header)}<button type="button" data-copy="${esc(info.header)}">${t('Copiar')}</button></code></div>
      <div><span>${t('Valor')}</span><code>${esc(info.token)}<button type="button" data-copy="${esc(info.token)}">${t('Copiar')}</button></code></div>
    </div>`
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
const androidUrl = () => `https://${extHost()}/android/`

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

/** The settings' «Accesos»: K-Desktop, the K-Mail phones and the browsers with the extension. Drawn into `el`. */
async function accessPanel(el) {
  el.innerHTML = (`
    <h3>${t('Accesos')}</h3>
    <p>${t('Lo que está conectado con tu VPS: K-Desktop en el PC, los móviles con K-Mail y los navegadores con la extensión KobaNet. Cada uno tiene su propio acceso: quitar uno no afecta a los demás.')}</p>
    <div class="acc" data-acc-body><p class="muted">${t('Cargando…')}</p></div>`)
  const body = $('[data-acc-body]', el)
  let data = null
  let kd = null
  let flow = null // -- what is open below a section: { kind: 'pair', ... } / { kind: 'token', ... } / { kind: 'name', ... }
  let poll = null
  const stopPoll = () => { clearInterval(poll); poll = null }
  // -- The sheet closes in many ways (X, Escape, outside): stop polling when it leaves the page.
  // -- It stops when the panel goes (another section of the settings, or the settings closed).
  new MutationObserver((_, obs) => { if (!body.isConnected) { stopPoll(); obs.disconnect() } }).observe(document.body, { childList: true, subtree: true })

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
      <a class="acc-dl" href="${esc(androidUrl())}" target="_blank" rel="noopener">${icon('download')}<span>${t('Descargar KobaNet para Android')}<small>${esc(extHost())}/android</small></span></a>
      <a class="acc-dl" href="${esc(appUrl())}" target="_blank" rel="noopener">${icon('download')}<span>${t('Descargar K-Mail para Android')}<small>${esc(mailHost())}/app</small></span></a>
      <a class="acc-dl" href="${esc(extUrl())}" target="_blank" rel="noopener">${icon('download')}<span>${t('Descargar la extensión de Chrome')}<small>${esc(extHost())}/extension</small></span></a>`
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
  'startPath', 'openWs', 'stream', 'subdomains', 'compress', 'manual', 'caddy', 'openCmd', 'closeCmd', 'group', 'desc', 'nameEn', 'descEn', 'image', 'embed', 'localUrl']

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
  $('#findBtn').onclick = () => ($('.kn-find') ? closeFinder() : openFinder())
  $('#editToggle').onclick = () => setEditing(true)
  $('#editDone').onclick = () => setEditing(false)
  $('#settingsBtn').onclick = () => settingsSheet()
  applyTexts()
}

/** The fixed texts of the page (index.html and the top bar), in the current language. */
function applyTexts() {
  document.documentElement.lang = lang
  $('#findBtn').innerHTML = icon('search')
  $('#findBtn').title = t('Buscar')
  $('#findBtn').setAttribute('aria-label', t('Buscar'))
  $('#editToggle').innerHTML = icon('edit')
  $('#editToggle').title = t('Editar')
  $('#editToggle').setAttribute('aria-label', t('Editar'))
  $('#editDone').innerHTML = `${icon('check')}<span>${t('Hecho')}</span>`
  $('#settingsBtn').innerHTML = icon('gear')
  $('#settingsBtn').title = t('Ajustes')
  $('#settingsBtn').setAttribute('aria-label', t('Ajustes'))
  $('#conn').lastChild.textContent = t('Sin conexión con el VPS · reintentando…')
}

function setLang(l) {
  if (l === lang || !['es', 'en'].includes(l)) return
  lang = l
  try { localStorage.setItem(LANG_KEY, l) } catch { /* no storage */ }
  applyTexts()
  viewKey = '' // -- the cards are drawn again, with their texts
  render()
}

async function start() {
  setupChrome()
  try {
    const first = await api('api/state')
    me = first.me
    detectedHome = !!first.home
    applyState({ pc: first.pc, rpi: first.rpi, kdesktop: first.kdesktop, busy: first.busy, services: first.services, layout: first.layout, pcLan: first.pcLan })
  } catch (err) {
    toast('error', t('Sin conexión con el hub'), err.message)
  }
  connect()
  watchStatus()
}

// -- A dot on the gear when something needs a look (the VPS or Orange: see «Estado»), asked every 5 minutes.
function gearLevel(level) {
  const b = $('#settingsBtn')
  b.classList.toggle('st-warn', level === 'warn')
  b.classList.toggle('st-crit', level === 'crit')
  b.title = level === 'ok' ? t('Ajustes') : `${t('Ajustes')} · ${t('Hay algo que mirar en Estado')}`
}
// -- Orange's data: a notice on the page that can be closed; closed, it only comes back when it gets worse (or in the
// -- next cycle). What was closed is remembered on this device.
const ORANGE_SEEN = 'kn-orange-seen'
function orangeBanner(st) {
  const n = orangeNotice(st, { t, lang })
  let seen = null
  try { seen = JSON.parse(localStorage.getItem(ORANGE_SEEN) || 'null') } catch { /* -- nothing closed yet */ }
  const show = n && !(seen && seen.cycle === n.cycle && seen.stage >= n.stage)
  let el = $('#orangeNotice')
  if (!show) return void el?.remove()
  if (!el) {
    el = document.createElement('div')
    el.id = 'orangeNotice'
    el.setAttribute('role', 'status')
    document.body.append(el)
  }
  el.className = `kn-notice ${n.level}`
  el.innerHTML = `<span class="kn-notice-ic">${icon('alert')}</span><span class="kn-notice-tx"><b>Orange</b>${esc(n.text)}</span>
    <button class="btn small" type="button" data-notice-see>${t('Ver')}</button>
    <button class="kn-notice-x" type="button" data-notice-close aria-label="${t('Cerrar')}">${icon('x')}</button>`
  const close = () => {
    localStorage.setItem(ORANGE_SEEN, JSON.stringify({ cycle: n.cycle, stage: n.stage }))
    el.remove()
  }
  $('[data-notice-close]', el).onclick = close
  $('[data-notice-see]', el).onclick = () => { close(); settingsSheet('status') }
}

function watchStatus() {
  const check = () => loadStatus(api, true).then((st) => { gearLevel(statusLevel(st)); orangeBanner(st) }, () => undefined)
  check()
  setInterval(() => document.visibilityState === 'visible' && check(), 5 * 60000)
}

start()
