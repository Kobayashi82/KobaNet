/* KobaWeb — plantilla de seguimiento: checklists con progreso, selector de juego,
   buscador, filtros, secciones plegables, temporizador e idiomas.

   Uso (ver .claude/skills/kobaweb-tracker/SKILL.md):
     <link rel="stylesheet" href="/guias/static/page.css">
     <link rel="stylesheet" href="/guias/static/tracker.css">
     <script src="/guias/static/tracker.js"></script>
     <script>Tracker.init({ store: 'mi-clave', title: 'Mi página', games: [...] });</script>
*/
(() => {
'use strict';

const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];
const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const norm = (s) => String(s ?? '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '');
const slug = (s) => norm(s).replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 60);
const pad = (n) => String(n).padStart(2, '0');
const local = (k, v) => { try { if (v === undefined) return localStorage.getItem(k); localStorage.setItem(k, v); } catch { /* sin almacenamiento */ } return null; };

const I = {
  search: '<svg class="i" viewBox="0 0 24 24"><circle cx="11" cy="11" r="6.5"/><path d="m20 20-4-4"/></svg>',
  x: '<svg class="i" viewBox="0 0 24 24"><path d="M7 7l10 10M17 7 7 17"/></svg>',
  chev: '<svg class="i chev" viewBox="0 0 24 24"><path d="m6 9 6 6 6-6"/></svg>',
  check: '<svg viewBox="0 0 24 24"><path d="M5 12.5 10 17 19 7"/></svg>',
  clock: '<svg class="i" viewBox="0 0 24 24"><circle cx="12" cy="13" r="8"/><path d="M12 9v4l2.5 2.5M9.5 2.5h5"/></svg>',
  play: '<path d="M7 5v14l11-7z" fill="currentColor" stroke="none"/>',
  pause: '<path d="M8 5v14M16 5v14"/>',
  reset: '<svg class="i" viewBox="0 0 24 24"><path d="M3 12a9 9 0 1 0 3-6.7L3 8"/><path d="M3 3v5h5"/></svg>',
  fold: '<svg class="i" viewBox="0 0 24 24"><path d="m7 4 5 5 5-5M7 20l5-5 5 5"/></svg>',
  unfold: '<svg class="i" viewBox="0 0 24 24"><path d="m7 9 5-5 5 5M7 15l5 5 5-5"/></svg>',
};

/* ==========================================================================
   Textos de la plantilla (los del contenido los pone cada página)
   ========================================================================== */
const UI = {
  es: {
    locale: 'es-ES', home: '← Inicio', timer: 'Temporizador', down: 'Cuenta atrás', up: 'Cronómetro',
    playTitle: 'Iniciar / pausar (Espacio)', play: 'Iniciar o pausar', reset: 'Reiniciar', custom: 'Tiempo personalizado',
    spaceHint: 'Espacio inicia y pausa', search: 'Buscar', searchPh: 'Buscar…', numPh: 'Número o texto · Enter marca el número exacto',
    clear: 'Borrar búsqueda', all: 'Todos', todo: 'Pendientes', done: 'Hechos', jump: 'Ir a…', jumpAria: 'Ir a una sección',
    notes: 'Notas y consejos', empty: 'Nada coincide con el filtro.', fold: 'Contraer todo', unfold: 'Expandir todo',
    sections: 'secciones', minus: 'Restar', plus: 'Sumar', lang: 'Idioma',
    modeList: 'Lista', modeMap: 'Mapa', fromMap: 'Se cuenta en el mapa: marca allí lo que encuentres',
    saving: 'Guardando…', saved: 'Guardado', offline: 'Sin conexión · reintentando…', loadErr: 'No se pudo cargar del servidor',
    meta: (left, d, n, noun) => `quedan ${left} · ${d} de ${n} ${noun} al completo`,
  },
  en: {
    locale: 'en-GB', home: '← Home', timer: 'Timer', down: 'Countdown', up: 'Stopwatch',
    playTitle: 'Start / pause (Space)', play: 'Start or pause', reset: 'Reset', custom: 'Custom time',
    spaceHint: 'Space starts and pauses', search: 'Search', searchPh: 'Search…', numPh: 'Number or text · Enter checks the exact number',
    clear: 'Clear search', all: 'All', todo: 'To do', done: 'Done', jump: 'Go to…', jumpAria: 'Go to a section',
    notes: 'Notes and tips', empty: 'Nothing matches the filter.', fold: 'Collapse all', unfold: 'Expand all',
    sections: 'sections', minus: 'Decrease', plus: 'Increase', lang: 'Language',
    modeList: 'List', modeMap: 'Map', fromMap: 'Counted on the map: mark what you find there',
    saving: 'Saving…', saved: 'Saved', offline: 'Offline · retrying…', loadErr: 'Could not load from the server',
    meta: (left, d, n, noun) => `${left} left · ${d} of ${n} ${noun} complete`,
  },
};
/* Idioma de la página: el selector EN/ES de cada página cambia a la vez la interfaz y los datos,
   y solo en esa página (cada una lo recuerda por separado). Sin selector, la página va en español. */
let lang = 'es';
const t = (k) => (UI[lang] || UI.es)[k] ?? UI.es[k];
/* Un texto puede ser 'cadena' o { en: '…', es: '…' }: se muestra el del idioma activo */
const isMulti = (v) => v != null && typeof v === 'object' && !Array.isArray(v);
const L = (v) => isMulti(v) ? (v[lang] ?? Object.values(v)[0]) : v;
const allText = (v) => isMulti(v) ? Object.values(v).join(' ') : (v ?? '');

/* Pone los textos de la plantilla: data-t (texto), data-tt (title + aria-label), data-ta (aria-label), data-tp (placeholder) */
function translateUI(root = document) {
  for (const el of $$('[data-t]', root)) el.textContent = t(el.dataset.t);
  for (const el of $$('[data-tt]', root)) { el.title = t(el.dataset.tt); el.setAttribute('aria-label', t(el.dataset.tt)); }
  for (const el of $$('[data-ta]', root)) el.setAttribute('aria-label', t(el.dataset.ta));
  for (const el of $$('[data-tp]', root)) el.placeholder = t(el.dataset.tp);
  for (const a of $$('#modes a')) {   // los nombres de Lista/Mapa también cambian de idioma
    const m = curModes.find((x) => x.id === a.dataset.mode);
    if (m) { a.title = modeName(m); a.querySelector('span').textContent = modeName(m); }
  }
  document.documentElement.lang = lang;
}

/* ==========================================================================
   Temporizador (común a todas las páginas: sigue corriendo al cambiar de una a otra)
   ========================================================================== */
/* La barra superior se encoge por pasos si no cabe (fit-1, fit-2, fit-4…fit-6 en tracker.css): primero el título, luego los nombres
   largos de los juegos, los textos de Lista/Mapa, el de «Inicio» (queda la flecha) y los espacios. Se recalcula al cambiar el ancho o el contenido. */
function fitTopbar(bar) {
  const steps = ['fit-1', 'fit-2', 'fit-4', 'fit-5', 'fit-6', 'fit-7'];
  // Se mide sin transiciones (fitting): si no, a mitad de una animación de tamaño mide mal y alterna sin parar
  const fit = () => {
    bar.classList.add('fitting');
    bar.classList.remove(...steps);
    for (const s of steps) { if (bar.scrollWidth <= bar.clientWidth + 1) break; bar.classList.add(s); }
    void bar.offsetWidth;   // aplicar el estado final todavía sin transiciones
    bar.classList.remove('fitting');
  };
  let raf = 0;
  const soon = () => { cancelAnimationFrame(raf); raf = requestAnimationFrame(fit); };
  const ro = new ResizeObserver(soon);
  ro.observe(bar);
  // El temporizador cambia su texto varias veces por segundo: eso no obliga a volver a medir; solo si cambia de ancho
  // (al ponerlo en marcha o pararlo), que lo avisa este ResizeObserver
  if ($('.tb-timer', bar)) ro.observe($('.tb-timer', bar));
  new MutationObserver((recs) => { if (recs.some((r) => !r.target.parentElement?.closest?.('.tb-timer') && !r.target.closest?.('.tb-timer'))) soon(); })
    .observe(bar, { childList: true, subtree: true, characterData: true });
  document.fonts?.ready.then(soon);
  fit();
}

function initTimer(getTitle) {
  if ($('.topbar')) fitTopbar($('.topbar'));   // lo llaman las listas y los mapas justo después de montar la barra
  const T = Object.assign({ mode: 'down', duration: 600000, acc: 0, start: null },
    JSON.parse(local('kw-timer') || local('ds-timer') || '{}'));
  let ended = false, actx = null;
  const bar = $('.topbar'), pop = $('#tPop'), openBtn = $('#tOpen');
  const saveT = () => local('kw-timer', JSON.stringify(T));
  const elapsed = () => T.acc + (T.start ? Date.now() - T.start : 0);
  const fmt = (ms) => {
    ms = Math.max(0, ms);
    const s = Math.floor(ms / 1000), h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60);
    return h ? `${h}:${pad(m)}:${pad(s % 60)}` : `${pad(m)}:${pad(s % 60)}`;
  };

  function draw() {
    const e = elapsed(), down = T.mode === 'down', left = T.duration - e;
    const main = down ? fmt(left > 0 ? left + 999 : 0) : fmt(e);
    if (down && left <= 0 && (T.start || T.acc >= T.duration)) {
      if (!ended) { ended = true; T.acc = T.duration; T.start = null; saveT(); alarm(); sync(); }
    } else ended = false;
    $('#tMain').textContent = main;
    $('#tSub').textContent = down ? '' : '.' + Math.floor((e % 1000) / 100);
    // en la barra: la cuenta solo aparece si el temporizador está en uso
    $('#tMini').textContent = T.start || ended || T.acc > 0 ? main : '';
    $('#tBar').style.width = down && (T.start || T.acc > 0) ? `${Math.min(100, (e / T.duration) * 100)}%` : '0';
    bar.classList.toggle('running', !!T.start);
    bar.classList.toggle('ended', ended);
    const base = getTitle();
    document.title = T.start || ended ? `${ended ? '⏰ ' : ''}${main} · ${base}` : base;
  }
  function sync() {
    $('#tPlayIcon').innerHTML = T.start ? I.pause : I.play;
    $$('#tMode button').forEach((b) => b.classList.toggle('on', b.dataset.mode === T.mode));
    $('#tPresets').hidden = T.mode !== 'down';
  }
  function play() {
    if (T.start) { T.acc = elapsed(); T.start = null; }
    else {
      if (T.mode === 'down' && T.acc >= T.duration) T.acc = 0;
      T.start = Date.now();
      try { actx = actx || new (window.AudioContext || window.webkitAudioContext)(); actx.resume(); } catch { /* sin audio */ }
    }
    saveT(); sync(); draw();
  }
  function reset() { T.acc = 0; T.start = null; ended = false; saveT(); sync(); draw(); }
  function setDuration(ms) {
    T.duration = Math.max(1000, Math.min(ms, 24 * 3600000));
    if (T.acc >= T.duration && !T.start) T.acc = 0;
    ended = false; saveT(); draw();
  }
  /* Alarma: tres pitidos con Web Audio + vibración */
  function alarm() {
    navigator.vibrate?.([300, 150, 300, 150, 300]);
    if (!actx) return;
    const t0 = actx.currentTime;
    for (let i = 0; i < 3; i++) {
      for (const [f, dt] of [[880, 0], [1320, .16]]) {
        const o = actx.createOscillator(), g = actx.createGain();
        o.type = 'sine'; o.frequency.value = f;
        const tt = t0 + i * .7 + dt;
        g.gain.setValueAtTime(0, tt); g.gain.linearRampToValueAtTime(.25, tt + .02); g.gain.exponentialRampToValueAtTime(.001, tt + .3);
        o.connect(g).connect(actx.destination); o.start(tt); o.stop(tt + .32);
      }
    }
  }

  const setOpen = (on) => { pop.hidden = !on; openBtn.setAttribute('aria-expanded', on); };
  openBtn.addEventListener('click', () => setOpen(pop.hidden));
  document.addEventListener('pointerdown', (e) => { if (!pop.hidden && !e.target.closest('.tb-timer')) setOpen(false); });
  $('#tPlay').addEventListener('click', play);
  $('#tReset').addEventListener('click', reset);
  $('#tMode').addEventListener('click', (e) => {
    const b = e.target.closest('[data-mode]');
    if (b && b.dataset.mode !== T.mode) { T.mode = b.dataset.mode; reset(); }
  });
  $('#tPresets').addEventListener('click', (e) => {
    const c = e.target.closest('.chip');
    if (!c) return;
    if (c.dataset.min) { T.acc = 0; T.start = null; setDuration(+c.dataset.min * 60000); sync(); }
    else setDuration(T.duration + +c.dataset.add * 60000);
  });
  $('#tCustom').addEventListener('keydown', (e) => {
    if (e.key !== 'Enter') return;
    const v = e.target.value.trim();
    if (!/^\d+(:\d{1,2}){0,2}$/.test(v)) return;
    // "mm:ss", "h:mm:ss" o solo minutos
    const p = v.split(':').map(Number);
    const ms = p.length === 1 ? p[0] * 60000 : p.length === 2 ? (p[0] * 60 + p[1]) * 1000 : (p[0] * 3600 + p[1] * 60 + p[2]) * 1000;
    T.acc = 0; T.start = null; setDuration(ms); sync();
    e.target.value = ''; e.target.blur();
  });
  // Espacio: iniciar/pausar (si no se está escribiendo); Esc cierra el panel
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && !pop.hidden) { setOpen(false); openBtn.focus(); return; }
    const a = document.activeElement;
    if (e.code !== 'Space' || /^(INPUT|SELECT|TEXTAREA)$/.test(a?.tagName) || a?.closest?.('button, a, summary, label')) return;
    e.preventDefault(); play();
  });

  sync(); draw();
  setInterval(draw, 100);
  return { draw };
}

/* ==========================================================================
   Página
   ========================================================================== */
async function init(cfg) {
  const games = cfg.games;
  const STORE = '/guias/api/store/' + cfg.store;
  const multi = games.length > 1;
  const langs = (cfg.langs || []).filter((l) => UI[l]);
  /* Los identificadores salen siempre del primer idioma: cambiar de idioma no pierde nada */
  const first = (v) => isMulti(v) ? (v[langs[0]] ?? Object.values(v)[0]) : v;
  let saved = {};                 // lo del servidor: { <juego>: {checks, counts}, closed, filter, lang }
  let game = null;                // juego activo
  let items = new Map();          // id -> elemento del juego activo
  let filter = 'all', query = '';
  const closed = new Set();       // "<juego>:<sección>"
const guideLang = `guia-${location.pathname.split('/').filter(Boolean)[1] || 'x'}-lang`;   // la lista y el mapa de una guía, el mismo idioma
  lang = local(guideLang) || local(`tk-${cfg.store}-lang`) || langs[0] || 'es';
  if (langs.length && !langs.includes(lang)) lang = langs[0];

  /* ---------- armazón ---------- */
  document.body.insertAdjacentHTML('afterbegin', `
    ${topbarHTML({ langs, modes: cfg.modes, mode: 'list',
      middle: multi ? `<div class="seg tb-games" id="games">${games.map((g) => `<button data-game="${esc(g.id)}"></button>`).join('')}</div>` : '' })}
    <main class="page" id="page">
      <div id="headBox">
        <h1 id="h1"></h1>
        <div class="games panels" id="panels" hidden></div>
      </div>
      <div class="hero">
        <div class="overall">
          <div class="pct" id="pct">0<small>%</small></div>
          <div class="overall-meta" id="meta"></div>
        </div>
        <div class="bar overall-bar"><i id="overallBar"></i></div>
      </div>
      <div class="tools">
        <label class="search">${I.search}
          <input id="q" autocomplete="off" spellcheck="false" data-ta="search">
          <button type="button" class="search-clear" id="qClear" data-tt="clear" hidden>${I.x}</button>
        </label>
        <div class="seg" id="filter">
          <button data-f="all" data-t="all"></button><button data-f="todo" data-t="todo"></button><button data-f="done" data-t="done"></button>
        </div>
        <select class="jump" id="jump" data-ta="jumpAria"></select>
        <button class="tbtn icon" id="foldAll"></button>
      </div>
      <div class="extra" id="extra"></div>
      <details class="notes" id="notes" hidden><summary data-t="notes"></summary><div class="nb selectable" id="notesBody"></div></details>
      <div id="sections"></div>
      <div class="empty" id="empty" data-t="empty" hidden></div>
    </main>`);
  translateUI();

  const baseTitle = document.title;
  const pageTitle = () => {
    if (!game) return baseTitle;
    const name = L(game.name), title = L(cfg.title);
    return !title || name.startsWith(title) ? name : `${name} · ${title}`;
  };
  const timer = initTimer(pageTitle);
  const st = () => saved[game.id];
  const secKey = (sec) => game.id + ':' + sec.id;

  /* ---------- contenido de un juego ---------- */
  /* Elementos: texto = casilla · {h} = subtítulo · {c, label, max} = contador (map: true lo cuenta el mapa; from: [secciones] cuenta sus casillas)
     · {label, id?, num?, tags?, img?, detail?, done?} = casilla con extras (img: imagen pequeña al lado; detail: [datos] en una segunda línea). Cualquier texto puede ser { en, es }. */
  /* Secciones principales: { group: 'Coleccionables', id?, note?, sections: [...] } agrupa secciones
     bajo un encabezado plegable con su propio progreso (como los grupos del panel del mapa). */
  function normalize(list) {
    const out = [];
    for (const s of list) {
      if (!s.sections) { out.push(normSec(s, null)); continue; }
      const grp = { id: String(s.id ?? slug(first(s.group ?? s.title))), title: s.group ?? s.title, note: s.note };
      for (const c of s.sections) out.push(normSec(c, grp));
    }
    return out;
  }
  function normSec(s, grp) {
    {
      const id = String(s.id ?? slug(first(s.title)));
      return {
        ...s, id, grp,
        items: s.items.map((it) => {
          if (typeof it === 'string' || isMulti(it) && !('label' in it) && !('h' in it) && !('c' in it)) {
            return { kind: 'check', id: `${id}:${slug(first(it))}`, label: it };
          }
          if (it.h) return { kind: 'sub', label: it.h };
          if (it.c) return { ...it, kind: 'count', id: `n:${it.c}` };
          return { ...it, kind: 'check', id: String(it.id ?? it.num ?? `${id}:${slug(first(it.label))}`) };
        }),
      };
    }
  }

  function ring(v, max) {
    const C = 2 * Math.PI * 8, off = C * (1 - Math.min(v / max, 1));
    return `<svg class="ring" viewBox="0 0 20 20"><circle class="bg" cx="10" cy="10" r="8"/><circle class="fg" cx="10" cy="10" r="8" stroke-dasharray="${C}" stroke-dashoffset="${off}"/></svg>`;
  }
  const tagsHTML = (it) => it.tags?.length
    ? `<span class="tags">${it.tags.map((tg) => `<span class="tag ${esc(cfg.tagClass?.(first(tg)) || '')}">${esc(L(tg))}</span>`).join('')}</span>` : '';

  /* detail: [texto, …] = segunda línea, más pequeña, con cada dato en su bloque (p. ej. lugar · meses · horas · precio) */
  const detailHTML = (it) => (it.detail?.length ? `<span class="detail">${it.detail.filter(Boolean).map((d) => `<span>${esc(L(d))}</span>`).join('')}</span>` : '');
  const imgHTML = (it) => (it.img ? `<img class="item-img" src="${esc(it.img)}" alt="" loading="lazy" decoding="async">` : '');
  function itemHTML(it, cards) {
    const id = esc(it.id), label = esc(L(it.label));
    if (it.kind === 'count' && (it.map || it.from)) {
      const m = it.from ? null : curModes.find((x) => x.id === 'map');
      return `
      <div class="counter from-map" data-id="${id}" data-max="${it.max}">
        <span class="ring-wrap"></span>
        <span class="label">${label}${detailHTML(it)}</span>
        ${m ? `<a class="map-link" href="${esc(m.href)}?game=${encodeURIComponent(game.id)}" title="${esc(t('fromMap'))}">${MODE_ICONS.map}<span>${esc(modeName(m))}</span></a>` : ''}
        <span class="cval"></span><span class="max">/ ${it.max}</span>
      </div>`;
    }
    if (it.kind === 'count') return `
      <div class="counter" data-id="${id}" data-max="${it.max}">
        <span class="ring-wrap"></span>
        <span class="label">${label}${detailHTML(it)}</span>
        <span class="stepper">
          <button type="button" data-step="-1" aria-label="${esc(t('minus'))}">−</button>
          <input type="number" min="0" max="${it.max}" inputmode="numeric" aria-label="${label}">
          <button type="button" data-step="1" aria-label="${esc(t('plus'))}">+</button>
        </span>
        <span class="max">/ ${it.max}</span>
      </div>`;
    if (cards) return `
      <button class="order" data-id="${id}" aria-pressed="false">
        ${it.num != null ? `<span class="num">${esc(it.num)}</span>` : ''}
        ${imgHTML(it)}<span class="name">${label}${detailHTML(it)}</span>${tagsHTML(it)}
        <span class="check">${I.check}</span>
      </button>`;
    return `<label class="item" data-id="${id}"><input type="checkbox"><span class="box"></span>${imgHTML(it)}<span class="label">${label}${detailHTML(it)}</span>${tagsHTML(it)}</label>`;
  }

  /* Los elementos van en grupos (uno por subtítulo) para poder ocultar un subtítulo sin resultados */
  function sectionHTML(s, i) {
    const cards = viewOf(s) === 'cards';
    const groups = [];
    for (const it of s.items) {
      if (it.kind === 'sub' || !groups.length) groups.push({ sub: it.kind === 'sub' ? L(it.label) : '', list: [], counts: [] });
      if (it.kind === 'sub') continue;
      const g = groups[groups.length - 1];
      (cards && it.kind === 'count' ? g.counts : g.list).push(itemHTML(it, cards));
    }
    const isClosed = closed.has(secKey(s));
    return `
      <section class="sec${isClosed ? ' closed' : ''}" data-sec="${esc(s.id)}">
        <button class="sec-head" aria-expanded="${!isClosed}">
          <span class="sec-num">${pad(i + 1)}</span>
          <span class="sec-title">${esc(L(s.title))}</span>
          <span class="sec-right"><span class="sec-count"></span><span class="bar sec-bar"><i></i></span>${I.chev}</span>
        </button>
        <div class="sec-body"><div class="sec-inner">
          ${s.note ? `<p class="sec-note">${esc(L(s.note))}</p>` : ''}
          ${groups.map((g) => `<div class="grp">${g.sub ? `<div class="sub">${esc(g.sub)}</div>` : ''}${g.counts.join('')}${
            cards ? (g.list.length ? `<div class="grid">${g.list.join('')}</div>` : '') : g.list.join('')}</div>`).join('')}
        </div></div>
      </section>`;
  }

  function sectionsHTML(secs) {
    let html = '', cur = null;
    const close = () => { if (cur) html += '</div></div></div>'; };
    secs.forEach((s, i) => {
      if (s.grp !== cur) {
        close();
        cur = s.grp;
        if (cur) {
          const c = closed.has(grpKey(cur));
          html += `<div class="sgrp${c ? ' closed' : ''}" data-grp="${esc(cur.id)}">
            <button class="sgrp-head" aria-expanded="${!c}">${I.chev}<span class="sgrp-title">${esc(L(cur.title))}</span>
              <span class="sec-right"><span class="sgrp-count"></span><span class="bar sgrp-bar"><i></i></span></span></button>
            <div class="sgrp-body"><div class="sgrp-inner">${cur.note ? `<p class="sgrp-note">${esc(L(cur.note))}</p>` : ''}`;
        }
      }
      html += sectionHTML(s, i);
    });
    close();
    return html;
  }
  const grpKey = (g) => game.id + ':@' + g.id;

  /* Un juego puede repartirse en paneles (p. ej. Museo / Vecinos): cada uno con sus secciones.
     Sin `panels`, el juego entero es un único panel y no se muestra selector. */
  const viewOf = (s) => s.view || game._panel.view || game.view;
  async function loadGame(id, animate = false, panelId) {
    const g = games.find((x) => x.id === id) || games[0];
    g._panels ||= (g.panels?.length ? g.panels : [{ id: '', name: '' }]).map((p) => ({ ...p, id: String(p.id ?? slug(first(p.name))) }));
    const pKey = `tk-${cfg.store}-panel-${g.id}`;
    const p = g._panels.find((x) => x.id === (panelId ?? local(pKey))) || g._panels[0];
    if (!p._secs) { const src = p.sections ?? g.sections; p._secs = normalize(typeof src === 'function' ? await src() : src); }
    g._panel = p; g._secs = p._secs;
    game = g;
    local(`tk-${cfg.store}-game`, g.id);
    local(pKey, p.id);
    if (!saved[g.id] || typeof saved[g.id] !== 'object' || Array.isArray(saved[g.id])) {
      // primera vez: se parte de lo que el contenido trae marcado (done: true)
      saved[g.id] = { checks: {}, counts: {} };
      for (const s of g._secs) for (const it of s.items) if (it.kind === 'check' && it.done) saved[g.id].checks[it.id] = true;
    }
    st().checks ||= {}; st().counts ||= {};
    /* La primera vez que se abre un juego (o panel) sin nada guardado, sus secciones salen plegadas */
    saved.seen ||= [];
    const seenKey = g.id + ':' + p.id;
    if (!saved.seen.includes(seenKey)) {
      const pristine = !Object.keys(st().checks).length && !Object.keys(st().counts).length
        && !g._secs.some((s) => closed.has(g.id + ':' + s.id));
      if (pristine) for (const s of g._secs) closed.add(g.id + ':' + s.id);
      saved.seen.push(seenKey);
    }

    const heading = L(g.heading || g.name);
    $('#page').classList.toggle('wide', !!(p.wide ?? g.wide ?? g._secs.some((s) => viewOf(s) === 'cards')));
    $('#h1').textContent = heading;
    $('.tb-title').textContent = L(cfg.title || '');
    $('.tb-title').hidden = heading === L(cfg.title);   // sin repetir el nombre arriba
    setModeLinks(g.id);
    $$('#games button').forEach((b) => {
      const x = games.find((y) => y.id === b.dataset.game);
      b.innerHTML = `<span class="g-full">${esc(L(x.name))}</span><span class="g-short">${esc(L(x.short || x.name))}</span>`;
      b.classList.toggle('on', b.dataset.game === g.id);
    });
    $('#panels').hidden = g._panels.length < 2;
    $('#panels').innerHTML = g._panels.map((x) => `<button data-panel="${esc(x.id)}"${x === p ? ' class="on"' : ''}>${esc(L(x.name))}</button>`).join('');
    $('#q').placeholder = L(p.searchPlaceholder || g.searchPlaceholder || cfg.searchPlaceholder)
      || t(g._secs.some((s) => s.items.some((it) => it.num != null)) ? 'numPh' : 'searchPh');
    const notes = L(p.notes ?? g.notes);
    $('#notes').hidden = !notes;
    $('#notesBody').innerHTML = notes || '';
    $('#sections').innerHTML = sectionsHTML(g._secs);
    let jump = `<option value="">${esc(t('jump'))}</option>`, jg = null;
    for (const s of g._secs) {
      if (s.grp !== jg) { if (jg) jump += '</optgroup>'; jg = s.grp; if (jg) jump += `<optgroup label="${esc(L(jg.title))}">`; }
      jump += `<option value="${esc(s.id)}">${esc(L(s.title))}</option>`;
    }
    $('#jump').innerHTML = jump + (jg ? '</optgroup>' : '');

    items = new Map();
    for (const el of $$('#sections [data-id]')) items.set(el.dataset.id, el);
    for (const s of g._secs) for (const it of s.items) {
      if (it.kind === 'sub') continue;
      // se busca en todos los idiomas: "Gambler" encuentra "Tahúr"
      it.text = norm(`${allText(it.label)} ${allText(s.title)} ${(it.tags || []).map(allText).join(' ')} ${(it.detail || []).filter(Boolean).map(allText).join(' ')}`);
      it.el = items.get(it.id);
    }
    if (animate) for (const el of [panelId == null ? $('#headBox') : $('.hero'), $('#sections')]) { el.classList.remove('swap'); void el.offsetWidth; el.classList.add('swap'); }
    $('#extra').innerHTML = '';
    sync();
    applyFilter();
    (p.extra || g.extra || cfg.extra)?.($('#extra'), api);
    timer.draw();
  }

  /* ---------- idioma ---------- */
  function setLang(l) {
    if (l === lang || !langs.includes(l)) return;
    lang = l;
    local(`tk-${cfg.store}-lang`, l);
    local(guideLang, l);
    saved.lang = l;
    $$('#lang button').forEach((b) => b.classList.toggle('on', b.dataset.lang === l));
    translateUI();
    setSave(saveKey, saveErr, saveDate);
    loadGame(game.id, false, game._panel.id);
    queueSave();
  }

  /* ---------- estado -> pantalla ---------- */
  /* Contador con from: [ids de sección]: cuenta las casillas marcadas de esas secciones (no se cambia a mano) */
  const cval = (it) => {
    if (!it.from) return st().counts[it.id] || 0;
    let n = 0;
    for (const s of game._secs) if (it.from.includes(s.id)) for (const x of s.items) if (x.kind === 'check' && st().checks[x.id]) n++;
    return n;
  };
  const isDone = (it) => it.kind === 'count' ? cval(it) >= it.max : !!st().checks[it.id];

  function paint(it) {
    const el = it.el;
    if (!el) return;
    if (it.kind === 'count') {
      const v = Math.min(cval(it), it.max), inp = $('input', el);
      if (inp && document.activeElement !== inp) inp.value = v;
      if (it.map || it.from) $('.cval', el).textContent = v;
      $('.ring-wrap', el).innerHTML = ring(v, it.max);
      el.classList.toggle('full', v >= it.max);
    } else {
      const on = !!st().checks[it.id];
      el.classList.toggle('done', on);
      if (el.matches('.order')) el.setAttribute('aria-pressed', on); else $('input', el).checked = on;
    }
  }
  function sync() {
    for (const s of game._secs) for (const it of s.items) if (it.kind !== 'sub') paint(it);
    progress();
  }

  function progress() {
    let total = 0, part = 0, whole = 0, secDone = 0;
    const gp = new Map();   // grupo -> {n, p, w}
    for (const s of game._secs) {
      let n = 0, p = 0, w = 0;
      for (const it of s.items) {
        if (it.kind === 'sub') continue;
        n++;
        p += it.kind === 'count' ? Math.min(cval(it) / it.max, 1) : (st().checks[it.id] ? 1 : 0);
        if (isDone(it)) w++;
      }
      total += n; part += p; whole += w;
      if (n && w === n) secDone++;
      if (s.grp) { const a = gp.get(s.grp) || { n: 0, p: 0, w: 0 }; a.n += n; a.p += p; a.w += w; gp.set(s.grp, a); }
      const el = $(`.sec[data-sec="${CSS.escape(s.id)}"]`);
      $('.sec-count', el).textContent = `${w} / ${n}`;
      $('.sec-bar i', el).style.width = `${n ? (p / n) * 100 : 0}%`;
      el.classList.toggle('done', n > 0 && w === n);
    }
    for (const [g, a] of gp) {
      const el = $(`.sgrp[data-grp="${CSS.escape(g.id)}"]`);
      if (!el) continue;
      $('.sgrp-count', el).textContent = `${a.w} / ${a.n}`;
      $('.sgrp-bar i', el).style.width = `${a.n ? (a.p / a.n) * 100 : 0}%`;
      el.classList.toggle('done', a.n > 0 && a.w === a.n);
    }
    const frac = total ? part / total : 0;
    $('#pct').innerHTML = `${Math.floor(frac * 100)}<small>%</small>`;
    $('#overallBar').style.width = `${frac * 100}%`;
    const noun = L(game._panel.sectionsLabel || game.sectionsLabel || cfg.sectionsLabel) || t('sections');
    $('#meta').innerHTML = `<b>${whole} <small>/ ${total}</small></b>${esc(t('meta')(total - whole, secDone, game._secs.length, noun))}`;
    const allClosed = game._secs.every((s) => closed.has(secKey(s)));
    const fb = $('#foldAll'), label = t(allClosed ? 'unfold' : 'fold');
    if (fb.title !== label) { fb.title = label; fb.setAttribute('aria-label', label); fb.innerHTML = allClosed ? I.unfold : I.fold; }
  }

  /* ---------- buscador y filtros ---------- */
  function applyFilter() {
    const q = norm(query.trim()), isNum = /^\d+$/.test(q);
    const active = !!q || filter !== 'all';
    let shown = 0;
    for (const s of game._secs) {
      let secShown = 0;
      for (const it of s.items) {
        if (it.kind === 'sub' || !it.el) continue;
        let vis = true;
        if (filter !== 'all' && isDone(it) !== (filter === 'done')) vis = false;
        if (vis && q) vis = isNum && it.num != null ? String(it.num).startsWith(q) : it.text.includes(q);
        it.el.hidden = !vis;
        it.el.classList.toggle('hit', vis && isNum && String(it.num) === q);
        if (vis) secShown++;
      }
      const el = $(`.sec[data-sec="${CSS.escape(s.id)}"]`);
      el.hidden = active && !secShown;
      for (const g of $$('.grp', el)) g.hidden = active && !$('[data-id]:not([hidden])', g);
      shown += secShown;
    }
    for (const g of $$('.sgrp')) g.hidden = active && !$('.sec:not([hidden])', g);
    $('#sections').classList.toggle('searching', !!q);
    $('#empty').hidden = shown > 0 || !active;
    $$('#filter button').forEach((b) => b.classList.toggle('on', b.dataset.f === filter));
    $('#qClear').hidden = !query;
  }
  let refilterTimer = 0;
  const refilterSoon = () => { if (filter !== 'all') { clearTimeout(refilterTimer); refilterTimer = setTimeout(applyFilter, 350); } };

  /* ---------- cambios ---------- */
  const find = (id) => { for (const s of game._secs) for (const it of s.items) if (it.id === id && it.kind !== 'sub') return it; return null; };

  function setCheck(id, on) {
    const it = find(String(id));
    if (!it || it.kind !== 'check') return;
    if (on) st().checks[it.id] = true; else delete st().checks[it.id];
    paint(it);
    for (const s of game._secs) for (const x of s.items) if (x.from) paint(x);
    if (it.el?.matches('.order')) { it.el.classList.remove('pop'); void it.el.offsetWidth; it.el.classList.add('pop'); }
    progress(); refilterSoon(); queueSave();
    cfg.onChange?.(api);
  }
  const toggle = (id) => setCheck(id, !st().checks[String(id)]);
  function setCount(id, v) {
    const it = find(String(id));
    if (!it || it.kind !== 'count') return;
    st().counts[it.id] = Math.max(0, Math.min(it.max, Math.round(+v || 0)));
    paint(it); progress(); refilterSoon(); queueSave();
    cfg.onChange?.(api);
  }

  /* ---------- guardado en el servidor ---------- */
  let saveTimer = 0, retryTimer = 0, dirty = false;
  let saveKey = '', saveErr = false, saveDate = null;   // se recuerda para traducirlo al cambiar de idioma
  function setSave(key, err = false, date = null) {
    saveKey = key; saveErr = err; saveDate = date;
    const s = $('#save');
    s.textContent = !key ? '' : t(key) + (date ? ' · ' + new Date(date).toLocaleString(t('locale'), { dateStyle: 'short', timeStyle: 'short' }) : '');
    s.classList.toggle('err', err);
  }
  function queueSave() { dirty = true; setSave('saving'); clearTimeout(saveTimer); saveTimer = setTimeout(saveNow, 400); }
  async function saveNow() {
    clearTimeout(retryTimer);
    saved.closed = [...closed];
    saved.filter = filter;
    try {
      const r = await fetch(STORE, { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ ...saved, updated: new Date().toISOString() }) });
      if (!r.ok) throw new Error(r.status);
      dirty = false; setSave('saved');
    } catch {
      setSave('offline', true);
      retryTimer = setTimeout(saveNow, 5000);
    }
  }
  window.addEventListener('beforeunload', (e) => { if (dirty) e.preventDefault(); });

  /* Al volver a la pestaña (o con «Atrás») se trae lo guardado, por si otra página lo cambió
     (p. ej. el mapa, que marca aquí lo que tiene vinculado con la lista: ver `links` en map.js) */
  async function reloadSaved() {
    if (dirty || !game || document.hidden) return;
    try {
      const r = await fetch(STORE);
      if (!r.ok) return;
      let fresh = await r.json();
      if (!fresh || typeof fresh !== 'object' || Array.isArray(fresh)) return;
      fresh = (await cfg.migrate?.(fresh)) || fresh;
      if (dirty) return;   // se marcó algo mientras llegaba
      for (const g of games) {
        const v = fresh[g.id];
        if (v && typeof v === 'object' && !Array.isArray(v)) saved[g.id] = { ...v, checks: v.checks || {}, counts: v.counts || {} };
      }
      sync(); applyFilter();
    } catch { /* sin conexión: se queda lo que hay */ }
  }
  document.addEventListener('visibilitychange', reloadSaved);
  window.addEventListener('pageshow', (e) => { if (e.persisted) reloadSaved(); });
  // Al cambiar a Mapa (o a Inicio) con algo sin guardar, se guarda antes de irse en vez de preguntar
  document.addEventListener('click', async (e) => {
    const a = e.target.closest('#modes a[href], .topbar .back');
    if (!a || !dirty || e.button || e.ctrlKey || e.metaKey || e.shiftKey) return;
    e.preventDefault();
    clearTimeout(saveTimer);
    await saveNow();
    location.href = a.href;
  });

  /* Al plegar una sección (o grupo) cuyo principio ya pasó por arriba (su cabecera estaba pegada a la barra),
     se vuelve a ella: si no, encoge fuera de la pantalla y parece que no ha pasado nada */
  function keepInView(el, closing) {
    const bar = $('.topbar')?.getBoundingClientRect().bottom || 0;
    if (closing && el.getBoundingClientRect().top < bar) el.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }

  /* ---------- eventos ---------- */
  const root = $('#sections');
  root.addEventListener('change', (e) => {
    const tg = e.target, el = tg.closest('[data-id]');
    if (!el) return;
    if (tg.type === 'checkbox') setCheck(el.dataset.id, tg.checked);
    if (tg.type === 'number') setCount(el.dataset.id, tg.value);
  });
  root.addEventListener('keydown', (e) => { if (e.target.type === 'number' && e.key === 'Enter') e.target.blur(); });
  root.addEventListener('click', (e) => {
    const step = e.target.closest('[data-step]');
    if (step) { const id = step.closest('.counter').dataset.id; return setCount(id, (st().counts[id] || 0) + +step.dataset.step); }
    const card = e.target.closest('.order');
    if (card) return toggle(card.dataset.id);
    const gh = e.target.closest('.sgrp-head');
    if (gh) {
      const el = gh.parentElement, k = game.id + ':@' + el.dataset.grp;
      const close = el.classList.toggle('closed');
      gh.setAttribute('aria-expanded', !close);
      if (close) closed.add(k); else closed.delete(k);
      keepInView(el, close);
      return queueSave();
    }
    const head = e.target.closest('.sec-head');
    if (head) {
      const sec = head.parentElement, k = game.id + ':' + sec.dataset.sec;
      const close = sec.classList.toggle('closed');
      head.setAttribute('aria-expanded', !close);
      if (close) closed.add(k); else closed.delete(k);
      keepInView(sec, close);
      progress(); queueSave();
    }
  });
  $('#lang')?.addEventListener('click', (e) => { const b = e.target.closest('[data-lang]'); if (b) setLang(b.dataset.lang); });
  $('#games')?.addEventListener('click', (e) => {
    const b = e.target.closest('[data-game]');
    if (!b || b.dataset.game === game.id) return;
    query = ''; $('#q').value = '';
    loadGame(b.dataset.game, true);
  });
  $('#panels').addEventListener('click', (e) => {
    const b = e.target.closest('[data-panel]');
    if (!b || b.dataset.panel === game._panel.id) return;
    query = ''; $('#q').value = '';
    loadGame(game.id, true, b.dataset.panel);
  });
  $('#filter').addEventListener('click', (e) => {
    const b = e.target.closest('[data-f]');
    if (!b) return;
    filter = b.dataset.f; applyFilter(); queueSave();
  });
  const q = $('#q');
  const setQuery = (v) => { q.value = v; query = v; applyFilter(); };
  q.addEventListener('input', () => setQuery(q.value));
  q.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') { setQuery(''); q.blur(); }
    if (e.key !== 'Enter') return;
    // Enter con un número exacto lo marca; una página puede sustituirlo con cfg.onEnter
    if (cfg.onEnter?.(q.value.trim(), api) === true) return setQuery('');
    const v = q.value.trim();
    const it = /^\d+$/.test(v) && game._secs.flatMap((s) => s.items).find((x) => x.kind === 'check' && String(x.num) === v);
    if (it) { toggle(it.id); setQuery(''); }
  });
  $('#qClear').addEventListener('click', (e) => { e.preventDefault(); setQuery(''); q.focus(); });
  $('#jump').addEventListener('change', (e) => {
    const id = e.target.value;
    e.target.value = '';
    const sec = id && $(`.sec[data-sec="${CSS.escape(id)}"]`);
    if (!sec) return;
    if (sec.hidden) { filter = 'all'; setQuery(''); }
    const grp = sec.closest('.sgrp');
    if (grp?.classList.contains('closed')) $('.sgrp-head', grp).click();
    if (sec.classList.contains('closed')) $('.sec-head', sec).click();
    sec.scrollIntoView({ behavior: 'smooth', block: 'start' });
  });
  $('#foldAll').addEventListener('click', () => {
    const keys = game._secs.map(secKey);
    const close = !keys.every((k) => closed.has(k));
    keys.forEach((k) => close ? closed.add(k) : closed.delete(k));
    $$('.sec').forEach((el) => { el.classList.toggle('closed', close); $('.sec-head', el).setAttribute('aria-expanded', !close); });
    for (const el of $$('.sgrp')) {
      const k = game.id + ':@' + el.dataset.grp;
      if (close) closed.add(k); else closed.delete(k);
      el.classList.toggle('closed', close); $('.sgrp-head', el).setAttribute('aria-expanded', !close);
    }
    progress(); queueSave();
  });

  /* Lo que una página puede usar en sus propios añadidos (extra, onChange, onEnter) */
  const api = {
    get game() { return game; },
    get panel() { return game._panel; },
    get state() { return st(); },
    get sections() { return game._secs; },
    get lang() { return lang; },
    text: L,
    isDone, toggle, setCheck, setCount,
    refresh: () => { sync(); applyFilter(); },
    setQuery, save: queueSave,
  };

  /* ---------- arranque ---------- */
  try {
    const r = await fetch(STORE);
    if (!r.ok) throw new Error(r.status);
    saved = await r.json();
    if (!saved || typeof saved !== 'object' || Array.isArray(saved)) saved = {};
    saved = (await cfg.migrate?.(saved)) || saved;   // p. ej. traer datos de un formato anterior
    if (Array.isArray(saved.closed)) saved.closed.forEach((k) => closed.add(k));
    if (['all', 'todo', 'done'].includes(saved.filter)) filter = saved.filter;
    if (!local(guideLang) && langs.includes(saved.lang) && saved.lang !== lang) { lang = saved.lang; local(`tk-${cfg.store}-lang`, lang); translateUI(); }
    if (saved.updated) setSave('saved', false, saved.updated);
  } catch {
    setSave('loadErr', true);
  }
  $$('#lang button').forEach((b) => b.classList.toggle('on', b.dataset.lang === lang));
  await loadGame(gameFromURL() || local(`tk-${cfg.store}-game`));
  return api;
}

/* ==========================================================================
   Barra superior común: inicio, título, modos, [contenido propio], guardado, idioma y temporizador.
   La usan las checklists y los mapas (map.js), así que todas las páginas tienen la misma barra.
   ========================================================================== */
function topbarHTML({ langs = [], modes, mode, middle = '', end = '' } = {}) {
  if (modes) followMode(modes, mode);
  return `
    <header class="topbar">
      <a class="back" href="/" data-t="home"></a>
      <span class="tb-title"></span>
      ${modes ? modesHTML(modes, mode) : ''}
      ${middle}
      <span class="grow"></span>
      <span class="save" id="save"></span>
      ${langs.length > 1 ? `<div class="seg lang" id="lang" data-ta="lang">${langs.map((l) => `<button data-lang="${l}" lang="${l}">${l.toUpperCase()}</button>`).join('')}</div>` : ''}
      <div class="tb-timer">
        <button class="t-open" id="tOpen" data-tt="timer" aria-expanded="false">${I.clock}<span class="t-mini" id="tMini"></span></button>
        <div class="t-pop" id="tPop" hidden>
          <div class="seg" id="tMode"><button data-mode="down" data-t="down"></button><button data-mode="up" data-t="up"></button></div>
          <div class="t-display"><span class="t-main" id="tMain">10:00</span><span class="t-sub" id="tSub"></span></div>
          <div class="t-ctrl">
            <span class="t-ghost"></span>
            <button class="t-btn play" id="tPlay" data-tt="playTitle"><svg class="i" id="tPlayIcon" viewBox="0 0 24 24"></svg></button>
            <button class="t-btn" id="tReset" data-tt="reset">${I.reset}</button>
          </div>
          <div class="t-presets" id="tPresets">
            ${[5, 10, 15, 20, 30].map((m) => `<button class="chip" data-min="${m}">${m}</button>`).join('')}
            <button class="chip" data-add="1">+1</button><button class="chip" data-add="-1">−1</button>
            <input class="t-custom" id="tCustom" placeholder="mm:ss" data-ta="custom">
          </div>
          <p class="t-hint" data-t="spaceHint"></p>
        </div>
      </div>
      ${end}
      <div class="t-bar" id="tBar"></div>
    </header>`;
}

/* ==========================================================================
   Modos (Lista / Mapa): enlaces entre páginas que conservan el juego elegido.
   cfg.modes = [{ id: 'list', name: 'Lista', href: '/guias/zelda/' }, { id: 'map', name: 'Mapa', href: '/guias/zelda/mapa/' }]
   Lo usan tracker.js y map.js (window.KobaModes).
   ========================================================================== */
const MODE_ICONS = {
  list: '<svg class="i" viewBox="0 0 24 24"><path d="M9 6h11M9 12h11M9 18h11"/><path d="m3.5 6 1.2 1.2L7 5M3.5 12l1.2 1.2L7 11M3.5 18l1.2 1.2L7 17"/></svg>',
  map: '<svg class="i" viewBox="0 0 24 24"><path d="m3 6.5 6-2.5 6 2.5 6-2.5v13.5l-6 2.5-6-2.5-6 2.5z"/><path d="M9 4v13.5M15 6.5V20"/></svg>',
};
// Nombre de un modo en el idioma de la página: { es, en }, o los de serie para Lista/Mapa
let curModes = [];
function modeName(m) {
  if (isMulti(m.name)) return m.name[lang] ?? Object.values(m.name)[0];
  if (m.id === 'list' && /^(lista|list)$/i.test(m.name || 'lista')) return t('modeList');
  if (m.id === 'map' && /^(mapa|map)$/i.test(m.name || 'mapa')) return t('modeMap');
  return m.name;
}
function modesHTML(modes, current) {
  curModes = modes;
  return `<nav class="seg modes" id="modes">${modes.map((m) => `<a href="${esc(m.href)}" data-mode="${esc(m.id)}" class="${m.id === current ? 'on' : ''}"${m.id === current ? ' aria-current="page"' : ''} title="${esc(modeName(m))}">${MODE_ICONS[m.id] || ''}<span>${esc(modeName(m))}</span></a>`).join('')}</nav>`;
}
/* Último modo usado (Lista o Mapa) de cada página con modos, en este navegador. Al entrar desde fuera
   (portada, marcador, dirección escrita) se va al último usado; al cambiar con los botones, atrás/adelante
   o recargar, no se redirige: solo se apunta el modo en el que se está. */
function followMode(modes, current) {
  const key = `kw-mode-${modes[0].href}`;
  const nav = performance.getEntriesByType?.('navigation')[0]?.type || 'navigate';
  let fromGroup = false;
  try { fromGroup = !!document.referrer && modes.some((m) => new URL(document.referrer).pathname === new URL(m.href, location.href).pathname); } catch { /* referrer raro */ }
  const last = modes.find((m) => m.id === local(key));
  if (nav === 'navigate' && !fromGroup && last && last.id !== current) {
    location.replace(new URL(last.href, location.href).pathname + location.search + location.hash);
    return;
  }
  local(key, current);
}

function setModeLinks(gameId) {
  if (!$('#modes')) return;   // página sin modos: la dirección no se toca
  for (const a of $$('#modes a')) {
    const u = new URL(a.getAttribute('href'), location.href);
    u.searchParams.set('game', gameId);
    a.href = u.pathname + u.search;
  }
  // la dirección actual también recuerda el juego (recargar o compartir el enlace lo conserva)
  const here = new URL(location.href);
  if (here.searchParams.get('game') !== gameId) { here.searchParams.set('game', gameId); history.replaceState(null, '', here.pathname + here.search + here.hash); }
}
const gameFromURL = () => new URL(location.href).searchParams.get('game');
/* Piezas comunes para otras plantillas (map.js) */
window.KobaUI = {
  topbarHTML, initTimer, translateUI, setModeLinks, gameFromURL, UI,
  get lang() { return lang; },
  setLang(l) { if (UI[l]) { lang = l; translateUI(); } },
};

/* Secciones sacadas de los marcadores de un mapa (mapdata/<juego>/map.json): una casilla por marcador, con id
   «m:<id del marcador>», así el mapa las vincula una a una (en su links: (m) => LISTADOS.has(m.c) ? 'm:' + m.id : …).
   fromMap('/guias/mapdata/botw/', [{ id, title, note?, cats: ['santuarios'] | filter: (m) => bool,
     label?: (m, cat) => texto, group?: (m, near) => texto (subtítulo; near(m, catId) = marcador de esa categoría más cercano),
     sort?: (a, b) => n, order?: [subtítulos en orden], extra?: (m) => { tags, … } }])  →  promesa de secciones (para games[i].sections, que puede ser async). */
const mapCache = {};
const first = (v) => isMulti(v) ? (v.en ?? Object.values(v)[0]) : v;
async function fromMap(data, specs) {
  const url = data.replace(/\/?$/, '/') + 'map.json';
  const d = await (mapCache[url] ??= fetch(url).then((r) => r.json()));
  const cats = new Map(d.cats.map((c) => [c.id, c]));
  const near = (m, catId) => {
    let best = null, bd = Infinity;
    for (const o of d.markers) {
      if (o.c !== catId) continue;
      const dd = (o.p[0] - m.p[0]) ** 2 + (o.p[1] - m.p[1]) ** 2;
      if (dd < bd) { bd = dd; best = o; }
    }
    return best;
  };
  const name = (m) => m.n || cats.get(m.c)?.en || cats.get(m.c)?.name || m.id;
  return specs.map((s) => {
    const ok = s.filter || ((m) => s.cats.includes(m.c));
    const ms = d.markers.filter(ok);
    const label = (m) => (s.label ? s.label(m, cats.get(m.c)) : name(m));
    const groups = new Map();
    for (const m of ms) {
      const g = s.group ? s.group(m, near) : '';
      const k = typeof g === 'object' && g ? JSON.stringify(g) : String(g ?? '');
      if (!groups.has(k)) groups.set(k, { h: g, list: [] });
      groups.get(k).list.push(m);
    }
    const byLabel = (a, b) => String(first(label(a))).localeCompare(String(first(label(b))), undefined, { numeric: true });
    const hd = (k) => String(first(groups.get(k).h) ?? '');
    const pos = (k) => { const i = s.order ? s.order.indexOf(hd(k)) : -1; return i < 0 ? Infinity : i; };
    const keys = [...groups.keys()].sort((a, b) => pos(a) - pos(b) || hd(a).localeCompare(hd(b)));
    const items = [];
    for (const k of keys) {
      const g = groups.get(k);
      if (g.h) items.push({ h: g.h });
      for (const m of g.list.sort(s.sort || byLabel)) items.push({ id: 'm:' + m.id, label: label(m), ...(s.extra ? s.extra(m) : {}) });
    }
    const { cats: _c, filter: _f, label: _l, group: _g, sort: _s, order: _o, extra: _e, ...rest } = s;
    return { ...rest, items };
  });
}

window.Tracker = { init, fromMap };
})();
