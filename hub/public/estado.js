// «Estado» (Ajustes): how the VPS is doing and Orange's mobile data. The hub asks projectai-mailapi (GET /api/status),
// so this is the same the KobaNet extension shows, worked out the same way (extension/KobaNet/modulos/orange and
// servidor): what's wrong, disk and memory, the two copies, the services; GB left, today, the cycle and its chart.

const MIN = 60000, HOUR = 60 * MIN, DAY = 24 * HOUR
const GiB = 1024 ** 3
const CHECK_MAX_AGE = 40 * MIN // the VPS check runs every 15 minutes
const PC_MAX_AGE = 48 * HOUR // as -MaxAgeDays of vps-backup-pull.ps1
const ORANGE_WARN = 70, ORANGE_CRIT = 90 // % used (the extension's defaults)
export const COLORS = { ok: '#4ade80', warn: '#fbbf24', crit: '#ef6b6b', off: '#8b96a5' }

let T = (s) => s
let LANG = 'es'
const loc = () => (LANG === 'en' ? 'en-GB' : 'es-ES')
const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]))

// ── figures ─────────────────────────────────────────────────────────

const num = (n, d) => n.toLocaleString(loc(), { minimumFractionDigits: d, maximumFractionDigits: d })
function fmtBytes(bytes, decimals = 1) {
  const gb = bytes >= GiB
  return num(bytes / 1024 ** (gb ? 3 : 2), gb ? decimals : 0) + (gb ? ' GB' : ' MB')
}
const fmtGB = (bytes, d = 2) => `${num(bytes / GiB, d)} GB`
const pctOf = (part, total) => (total > 0 ? Math.round((part / total) * 100) : 0)
function ago(ts) {
  const m = Math.max(0, Math.round((Date.now() - ts) / MIN))
  if (m < 1) return T('ahora')
  if (m < 60) return T('hace {0} min', m)
  const h = Math.round(m / 60)
  if (h < 48) return T('hace {0} h', h)
  return T('hace {0} días', Math.round(h / 24))
}
function uptimeText(s) {
  const d = Math.floor(s / 86400), h = Math.floor((s % 86400) / 3600)
  if (d) return `${d} ${d === 1 ? T('día') : T('días')}${h ? ` ${T('y')} ${h} h` : ''}`
  return `${h} h ${Math.floor((s % 3600) / 60)} min`
}
const longDate = (ts) => new Date(ts).toLocaleDateString(loc(), { day: 'numeric', month: 'long' })
const dayKey = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`

// ── VPS ─────────────────────────────────────────────────────────────

const NAMES = {
  'projectai-wg': 'Túnel', 'projectai-authelia': 'Authelia', 'projectai-caddy': 'Caddy', 'projectai-hub': 'KobaNet',
  sshd: 'SSH', fail2ban: 'fail2ban', crond: 'cron', earlyoom: 'earlyoom', maddy: 'Correo',
  'projectai-mailapi': 'API del correo', 'projectai-mailwatch': 'Avisos del correo', 'php-fpm84': 'Webmail',
  gitea: 'Gitea', vaultwarden: 'Vaultwarden', filebrowser: 'FileBrowser', klog: 'K-Log',
}
const serviceName = (n) => T(NAMES[n] || n)

function vpsIssues(d) {
  const out = d.problems.map((text) => ({ level: 'crit', text }))
  for (const s of d.services) {
    if (!s.running && !d.problems.some((p) => p.includes(s.name))) out.push({ level: 'crit', text: T('{0} ({1}) está parado', serviceName(s.name), s.name) })
  }
  if (!d.checkedAt) out.push({ level: 'warn', text: T('Aún no hay datos del chequeo del VPS (va cada 15 minutos).') })
  else if (Date.now() - d.checkedAt > CHECK_MAX_AGE) out.push({ level: 'warn', text: T('El último chequeo del VPS es de {0}.', ago(d.checkedAt)) })
  const pc = d.pcCopy
  if (!pc) out.push({ level: 'warn', text: T('El PC aún no ha dejado el resultado de su copia (tarea «Copia del VPS»).') })
  else if (!pc.ok) out.push({ level: 'warn', text: T('La copia del PC falló {0}: {1}', ago(pc.at), pc.error || '—') })
  else if (pc.newestAt && Date.now() - pc.newestAt > PC_MAX_AGE) out.push({ level: 'warn', text: T('La copia más nueva que tiene el PC es de {0}.', ago(pc.newestAt)) })
  const disk = pctOf(d.disk.used, d.disk.total)
  if (disk >= 90) out.push({ level: disk >= 95 ? 'crit' : 'warn', text: T('El disco está al {0} %.', disk) })
  return out
}
const levelOfList = (list) => (list.some((i) => i.level === 'crit') ? 'crit' : list.length ? 'warn' : 'ok')
const fillColor = (pct) => (pct >= 90 ? COLORS.crit : pct >= 80 ? COLORS.warn : 'var(--kn-blue, #3d9bff)')

// ── Orange ──────────────────────────────────────────────────────────

function nextReset(now, startDay) {
  let month = now.getMonth()
  if (now.getDate() >= startDay) month++
  const first = new Date(now.getFullYear(), month, 1)
  const dim = new Date(first.getFullYear(), first.getMonth() + 1, 0).getDate()
  return new Date(first.getFullYear(), first.getMonth(), Math.min(startDay, dim))
}
function statsFrom(raw) {
  const now = new Date(raw.fetchedAt)
  const used = raw.download + raw.upload
  const left = Math.max(0, raw.limit - used)
  const reset = nextReset(now, raw.startDay)
  const daysLeft = Math.max(1, Math.ceil((reset - now) / DAY))
  return {
    limit: raw.limit, used, left, today: raw.today, pct: raw.limit > 0 ? (used / raw.limit) * 100 : 0,
    reset: reset.getTime(), daysLeft, perDay: left / daysLeft, dayBudget: (left + raw.today) / daysLeft,
    fetchedAt: raw.fetchedAt, stale: !!raw.stale, via: raw.via,
  }
}
function cycleStart(data) {
  const end = new Date(data.reset)
  return new Date(end.getFullYear(), end.getMonth() - 1, end.getDate())
}
function forecast(data) {
  const elapsed = (data.fetchedAt - cycleStart(data).getTime()) / DAY
  if (elapsed < 2 || data.used <= 0) return null
  const rate = data.used / elapsed
  const runOut = data.fetchedAt + (data.left / rate) * DAY
  return { rate, runOut: runOut < data.reset ? runOut : null, endLeft: Math.max(0, data.left - rate * ((data.reset - data.fetchedAt) / DAY)) }
}
// -- Each day of the cycle (as the extension: the router only gives the month's total and today's).
function cycleDays(days, data) {
  const end = new Date(data.reset), start = cycleStart(data)
  const today = dayKey(new Date(data.fetchedAt))
  const out = []
  for (const d = new Date(start); d < end; d.setDate(d.getDate() + 1)) {
    const key = dayKey(d)
    out.push({ date: new Date(d), key, used: null, budget: null, approx: false, future: key > today })
  }
  const index = new Map(out.map((d, i) => [d.key, i]))
  const iToday = index.get(today) ?? out.length - 1
  const at = new Map([[0, { i: 0, start: 0, today: null }]])
  for (const [key, e] of Object.entries(days || {})) {
    const i = index.get(key)
    if (i === undefined || i >= iToday || e.at < start.getTime()) continue
    at.set(i, { i, start: Math.max(0, e.month - e.today), today: e.today })
  }
  at.set(iToday, { i: iToday, start: Math.max(0, data.used - data.today), today: data.today })
  const fixed = [...at.values()].sort((a, b) => a.i - b.i)
  for (let n = 0; n < fixed.length - 1; n++) {
    const a = fixed[n], b = fixed[n + 1]
    let total = Math.max(0, b.start - a.start)
    let from = a.i
    if (a.today !== null) {
      out[a.i].used = b.i === a.i + 1 ? total : Math.min(a.today, total)
      total -= out[a.i].used
      from = a.i + 1
    }
    const gap = b.i - from
    for (let i = from; i < b.i; i++) Object.assign(out[i], { used: total / gap, approx: true })
  }
  out[iToday].used = data.today
  let spent = 0
  out.forEach((d, i) => {
    if (d.future || d.used === null) return
    d.budget = Math.max(0, data.limit - spent) / (out.length - i)
    spent += d.used
  })
  return out
}
const orangeLevel = (o) => (o.pct >= ORANGE_CRIT ? 'crit' : o.pct >= ORANGE_WARN ? 'warn' : 'ok')

// ── the whole: what's wrong (for the dot on the gear) ───────────────

let last = null
let lastAt = 0
export async function loadStatus(api, force = false) {
  if (!force && last && Date.now() - lastAt < 60000) return last
  last = await api('api/status')
  lastAt = Date.now()
  return last
}

/** 'ok', 'warn' or 'crit': the VPS (its problems, copies, disk). Orange doesn't count here: it has its own notice. */
export function statusLevel(st) {
  return st?.vps?.data ? levelOfList(vpsIssues(st.vps.data)) : 'ok'
}

/**
 * Orange's notice on the page, or null. Its «stage» only grows within a cycle: 1 going to run out before the reset or
 * 70 % used, 2 at 80 %, 3 at 90 %, 4 nothing left. Closed, it comes back only at a higher stage (or the next cycle).
 */
export function orangeNotice(st, { t, lang }) {
  T = t
  LANG = lang
  if (!st?.orange?.data) return null
  const o = statsFrom(st.orange.data)
  const f = forecast(o)
  const stage = o.left <= 0 ? 4 : o.pct >= 90 ? 3 : o.pct >= 80 ? 2 : o.pct >= ORANGE_WARN || f?.runOut ? 1 : 0
  if (!stage) return null
  const text = stage === 4
    ? T('Te has quedado sin datos de Orange hasta el {0}.', longDate(o.reset))
    : T('Llevas el {0} % de los datos de Orange: quedan {1} hasta el {2}.', num(o.pct, 0), fmtGB(o.left, 0), longDate(o.reset)) +
      (f?.runOut ? ' ' + T('A este ritmo ({0} al día) te quedas sin datos el {1}.', fmtGB(f.rate), longDate(f.runOut)) : '')
  return { stage, cycle: o.reset, level: stage >= 3 ? 'crit' : 'warn', text }
}

// ── the panel ───────────────────────────────────────────────────────

const dot = (color) => `<i class="kn-st-dot" style="--c:${color}"></i>`
const stat = (label, value, sub) => `<div class="kn-st-stat"><span>${esc(label)}</span><b>${esc(value)}</b>${sub ? `<small>${esc(sub)}</small>` : ''}</div>`
function meter(label, used, total, extra, color) {
  const pct = pctOf(used, total)
  return `<div class="kn-st-res"><p><span>${esc(label)}</span><em>${fmtBytes(used)} ${T('de')} ${fmtBytes(total)} · ${pct} %</em></p>
    <div class="kn-st-meter"><div style="width:${Math.min(100, pct)}%;background:${color ?? fillColor(pct)}"></div></div>${extra ? `<small>${esc(extra)}</small>` : ''}</div>`
}

function vpsHTML(part) {
  if (!part?.data) return `<p class="kn-st-err">${esc(part?.error || T('Sin datos'))}</p>`
  const d = part.data
  const list = vpsIssues(d)
  const level = levelOfList(list)
  const head = { ok: T('Todo bien'), warn: T('Avisos'), crit: T('Problemas') }[level]
  const b = d.backup, pc = d.pcCopy, mem = d.mem
  return `<div class="kn-st-head">${dot(COLORS[level])}<b>${head}</b><small>${T('comprobado {0}', d.checkedAt ? ago(d.checkedAt) : '—')}</small></div>
    ${list.length ? `<ul class="kn-st-issues">${list.map((i) => `<li>${dot(COLORS[i.level])}<span>${esc(i.text)}</span></li>`).join('')}</ul>` : ''}
    <div class="kn-st-stats">
      ${stat(T('Disco'), `${pctOf(d.disk.used, d.disk.total)} %`, T('{0} libres', fmtBytes(d.disk.free)))}
      ${stat(T('Memoria'), fmtBytes(mem.available), T('disponible'))}
      ${stat(T('Copia VPS'), b ? ago(b.at) : '—', b ? T('{0} copias', b.count) : T('ninguna'))}
      ${stat(T('Copia PC'), pc ? ago(pc.at) : '—', pc ? (pc.ok ? T('bajada') : T('falló')) : T('sin datos'))}
    </div>
    ${meter(T('Disco'), d.disk.used, d.disk.total, T('{0} libres', fmtBytes(d.disk.free)))}
    ${d.files ? meter(T('Archivos (Drive)'), d.files.used, d.files.total) : ''}
    ${meter(T('Memoria'), mem.total - mem.available, mem.total, `${T('{0} disponible', fmtBytes(mem.available))} · swap ${fmtBytes(mem.swapUsed)} ${T('de')} ${fmtBytes(mem.swapTotal)}`)}
    <p class="kn-st-note">${T('Encendido desde hace {0}', uptimeText(d.uptime))} · ${T('carga')} ${d.load.map((n) => num(n, 2)).join(' ')}${b ? ` · ${T('copias en el VPS')}: ${b.count}, ${fmtBytes(b.bytes ?? 0)}` : ''}</p>
    <div class="kn-st-svcs">${d.services.map((s) => `<span class="${s.ok ? '' : 'down'}" title="${esc(s.name)}">${dot(s.ok ? COLORS.ok : COLORS.crit)}${esc(serviceName(s.name))}</span>`).join('')}</div>`
}

function orangeHTML(part, hist) {
  if (!part?.data) return `<p class="kn-st-err">${esc(part?.error || T('Sin datos'))}</p>`
  const o = statsFrom(part.data)
  const level = orangeLevel(o)
  const f = forecast(o)
  const staleAgo = o.stale ? ` · ${T('dato de {0}', ago(o.fetchedAt))}` : ''
  return `<div class="kn-st-big"><b style="color:${COLORS[level]}">${fmtGB(o.left)}</b><span>${T('quedan')}</span></div>
    <div class="kn-st-meter big"><div style="width:${Math.min(100, o.pct)}%;background:${COLORS[level]}"></div></div>
    <p class="kn-st-split"><span>${fmtGB(o.used)} ${T('de')} ${fmtGB(o.limit, 0)} · ${num(o.pct, 1)} %</span><span>${T('se renueva en {0}', `${o.daysLeft} ${o.daysLeft === 1 ? T('día') : T('días')}`)}</span></p>
    <div class="kn-st-stats three">
      ${stat(T('Hoy'), fmtGB(o.today), T('tocan {0}', fmtGB(o.dayBudget)))}
      ${stat(T('Al día'), fmtGB(o.perDay), T('hasta el reinicio'))}
      ${stat(T('Reinicio'), longDate(o.reset), '')}
    </div>
    ${f ? `<p class="kn-st-note${f.runOut ? ' warn' : ''}">${f.runOut
      ? T('A este ritmo ({0} al día) te quedas sin datos el {1}.', fmtGB(f.rate), longDate(f.runOut))
      : T('A este ritmo ({0} al día) acabarás el ciclo con unos {1} sin gastar.', fmtGB(f.rate), fmtGB(f.endLeft, 0))}</p>` : ''}
    <div class="kn-st-chart" data-chart></div>
    <p class="kn-st-note">${T('Vía {0}', esc(o.via || '—'))}${staleAgo}${hist?.error ? ` · ${T('sin historial')}` : ''}</p>`
}

// -- One bar per day of the cycle: red when that day went over what it had, a mark with what it had.
function chartSVG(o, days) {
  const W = 560, TOP = 14, BASE = 96, H = 114
  const known = days.filter((d) => d.used !== null)
  const max = Math.max(0.05 * GiB, ...known.flatMap((d) => [d.used, d.budget])) * 1.08
  const y = (v) => BASE - (v / max) * (BASE - TOP)
  const slot = W / days.length, bw = Math.max(2, slot - 2)
  const bar = (x, w, top) => {
    const r = Math.min(2, w / 2, BASE - top)
    return `M${x},${BASE}V${top + r}Q${x},${top} ${x + r},${top}H${x + w - r}Q${x + w},${top} ${x + w},${top + r}V${BASE}Z`
  }
  const short = (d) => d.toLocaleDateString(loc(), { day: 'numeric', month: 'short' })
  let g = `<line x1="0" x2="${W}" y1="${BASE + 0.5}" y2="${BASE + 0.5}" class="ax"/>
    <line x1="0" x2="${W}" y1="${y(max / 1.08)}" y2="${y(max / 1.08)}" class="ax dash"/><text x="0" y="${y(max / 1.08) - 4}">${fmtGB(max / 1.08, 1)}</text>`
  days.forEach((d, i) => {
    const x = i * slot + (slot - bw) / 2
    const tip = d.future ? `${short(d.date)} · ${T('aún no ha llegado')}` : `${short(d.date)} · ${d.approx ? '≈ ' : ''}${fmtGB(d.used ?? 0)} · ${T('tocaban')} ${fmtGB(d.budget ?? 0)}`
    g += `<g><title>${esc(tip)}</title><rect x="${i * slot}" y="0" width="${slot}" height="${BASE + 2}" class="slot"/>`
    if (d.used !== null) {
      const over = d.used > d.budget
      g += `<path d="${bar(x, bw, Math.min(BASE - 1, y(d.used)))}" style="fill:${over ? COLORS.crit : '#3d9bff'}${d.approx ? ';opacity:.4' : ''}"/>
        <line x1="${x - 1}" x2="${x + bw + 1}" y1="${y(d.budget)}" y2="${y(d.budget)}" class="mark"/>`
    }
    g += '</g>'
  })
  g += `<text x="0" y="${H - 2}">${short(days[0].date)}</text><text x="${W}" y="${H - 2}" text-anchor="end">${short(days[days.length - 1].date)}</text>`
  return `<svg viewBox="0 0 ${W} ${H}" role="img" aria-label="${esc(T('Gastado cada día del ciclo'))}">${g}</svg>`
}

/** Draws «Estado» into `el`: first what was last read (if any), then fresh. */
export async function statusPanel(el, { api, t, lang, onLevel }) {
  T = t
  LANG = lang
  const draw = (st) => {
    el.innerHTML = `<h3>${T('Estado')}</h3>
      <div class="kn-st">
        <section class="kn-st-box"><header>${T('VPS')}</header>${vpsHTML(st.vps)}</section>
        <section class="kn-st-box"><header>Orange <small>${T('datos móviles')}</small></header>${orangeHTML(st.orange, st.history)}</section>
      </div>
      <button class="btn small" type="button" data-st-refresh>${T('Actualizar')}</button>`
    if (st.orange?.data) {
      const o = statsFrom(st.orange.data)
      const box = el.querySelector('[data-chart]')
      if (box) box.innerHTML = chartSVG(o, cycleDays(st.history?.data?.days ?? {}, o))
    }
    el.querySelector('[data-st-refresh]').onclick = () => load(true)
    onLevel?.(statusLevel(st))
  }
  const load = async (force) => {
    try {
      draw(await loadStatus(api, force))
    } catch (err) {
      el.innerHTML = `<h3>${T('Estado')}</h3><p class="kn-st-err">${esc(err.message)}</p>`
    }
  }
  if (last) draw(last)
  else el.innerHTML = `<h3>${T('Estado')}</h3><p class="kn-st-note">${T('Preguntando al VPS…')}</p>`
  await load(!!last)
}
