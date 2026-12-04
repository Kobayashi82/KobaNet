/* KobaWeb — plantilla de mapa interactivo: teselas, marcadores por categorías,
   buscador, progreso de lo encontrado y guardado en el servidor.
   Usa la barra superior de tracker.js (inicio, modos Lista/Mapa, guardado, idioma y temporizador).

   Uso:
     <link rel="stylesheet" href="/guias/static/page.css">
     <link rel="stylesheet" href="/guias/static/tracker.css">
     <link rel="stylesheet" href="/guias/static/leaflet/leaflet.css">
     <link rel="stylesheet" href="/guias/static/map.css">
     <script src="/guias/static/tracker.js"></script>
     <script src="/guias/static/leaflet/leaflet.js"></script>
     <script src="/guias/static/map.js"></script>
     <script>KobaMap.init({
       store: 'mi-mapa', title: 'Saga',
       langs: ['es', 'en'],                 // opcional
       modes: [{ id: 'list', name: 'Lista', href: '/saga/' }, { id: 'map', name: 'Mapa', href: '/saga/mapa/' }],
       games: [{ id: 'botw', name: 'BotW', short: 'BotW', data: '/guias/mapdata/botw/' },
               { id: 'oot', name: 'Ocarina of Time', short: 'OoT' }],   // sin data: aviso «no hay mapa»
     });</script>

   Cada juego lee <data>map.json (lo generan los scripts de tools/: import_zeldadungeon.py, import_mapgenie.py):
     { name, source: {name, url, wiki?}, map: {size, coords, tile, maxZoom, minZoom?, box?: [w, h], center},
       layers: [{id, name, en?, tiles, ext?: 'jpg'|'png', markers?: id de la capa cuyos marcadores muestra,
                 map?: geometría propia, como la de arriba (cada mapa de un juego puede medir distinto)}],
       defaultLayer, groups: [{id, name, en?}],
       cats: [{id, name, en?, group, on, icon, w, h, ay?, z}],          // ay: altura del ancla (chinchetas: h)
       markers: [{id, c, l, p: [lat, lng], n?, k?, loc?, e?, path?, t?, i?: [icono, w, h], w?,
                  d?: descripción en markdown, img?: [archivos en <data>media/]}],
       labels: [{l, p, n, z: [min, max]}] }
   Con varias capas (layers) aparece un desplegable de mapa en el panel (p. ej. Niño/Adulto en OoT).
*/
(() => {
'use strict';

const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];
const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const norm = (s) => String(s ?? '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '');
const local = (k, v) => { try { if (v === undefined) return localStorage.getItem(k); localStorage.setItem(k, v); } catch { /* sin almacenamiento */ } return null; };
const localJSON = (k, def) => { try { return JSON.parse(local(k)) ?? def; } catch { return def; } };

const I = {
  search: '<svg class="i" viewBox="0 0 24 24"><circle cx="11" cy="11" r="6.5"/><path d="m20 20-4-4"/></svg>',
  x: '<svg class="i" viewBox="0 0 24 24"><path d="M7 7l10 10M17 7 7 17"/></svg>',
  chev: '<svg class="i chev" viewBox="0 0 24 24"><path d="m6 9 6 6 6-6"/></svg>',
  panel: '<svg class="i" viewBox="0 0 24 24"><rect x="3.5" y="4.5" width="17" height="15" rx="2.5"/><path d="M9.5 4.5v15"/></svg>',
  check: '<svg class="i" viewBox="0 0 24 24"><path d="M5 12.5 10 17 19 7"/></svg>',
  ext: '<svg class="i" viewBox="0 0 24 24"><path d="M14 4h6v6M20 4l-9 9M18 14v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1h5"/></svg>',
  reset: '<svg class="i" viewBox="0 0 24 24"><path d="M4 12a8 8 0 1 0 2.4-5.7"/><path d="M4 4v4.5h4.5"/></svg>',
  nomap: '<svg viewBox="0 0 24 24"><path d="m3 6.5 6-2.5 6 2.5 6-2.5v13.5l-6 2.5-6-2.5-6 2.5z"/><path d="M9 4v13.5M15 6.5V20"/></svg>',
};

/* Textos del mapa (los de la barra superior los pone tracker.js) */
const TXT = {
  es: {
    searchPh: 'Buscar… ( / )', clear: 'Borrar búsqueda', hideDone: 'Ocultar los encontrados', labels: 'Nombres de lugar',
    total: (d, a) => `de ${a} en total`, totalMap: (d, a) => `de ${a} en este mapa`, none: 'Nada coincide.', all: 'Todas', noneBtn: 'Ninguna',
    only: 'Doble clic: mostrar solo esta categoría',
    reset: 'Reiniciar progreso', resetQ: (n, g) => n === 1 ? `¿Desmarcar lo único encontrado en ${g}?` : `¿Desmarcar los ${n} encontrados de ${g}?`, resetLinked: 'Lo vinculado con la lista también se desmarca allí.',
    resetYes: 'Desmarcar todo', resetNo: 'Cancelar', resetNone: 'No hay nada marcado en este juego.',
    credit: 'Mapa y datos', mark: 'Marcar encontrado', found: 'Encontrado', height: 'altura', panel: 'Mostrar u ocultar el panel',
    loading: 'Cargando mapa…', loadErr: (u) => `No se pudo cargar ${u}`,
    noMap: (n) => `Todavía no hay mapa de ${n}`, noMapSub: 'No hay datos abiertos de este juego. Mientras tanto, la lista sigue disponible.', toList: 'Ir a la lista',
    tags: { 'Master Mode': 'Modo Experto', DLC: 'DLC' },
  },
  en: {
    searchPh: 'Search… ( / )', clear: 'Clear search', hideDone: 'Hide found', labels: 'Place names',
    total: (d, a) => `of ${a} in total`, totalMap: (d, a) => `of ${a} on this map`, none: 'Nothing matches.', all: 'All', noneBtn: 'None',
    only: 'Double-click: show only this category',
    reset: 'Reset progress', resetQ: (n, g) => n === 1 ? `Unmark the only one found in ${g}?` : `Unmark the ${n} found in ${g}?`, resetLinked: 'Anything linked to the list is unmarked there too.',
    resetYes: 'Unmark all', resetNo: 'Cancel', resetNone: 'Nothing is marked in this game.',
    credit: 'Map and data', mark: 'Mark as found', found: 'Found', height: 'height', panel: 'Show or hide the panel',
    loading: 'Loading map…', loadErr: (u) => `Could not load ${u}`,
    noMap: (n) => `No map for ${n} yet`, noMapSub: 'There is no open data for this game yet. The list is still available.', toList: 'Go to the list',
    tags: { 'Master Mode': 'Master Mode', DLC: 'DLC' },
  },
};
const TAGS_OFF = ['Master Mode'];   // ocultas al empezar

function init(cfg) {
  const UIK = window.KobaUI;
  const STORE = `/guias/api/store/${cfg.store}`;
  const games = cfg.games;
  const langs = (cfg.langs || []).filter((l) => TXT[l] && UIK.UI[l]);
const guideLang = `guia-${location.pathname.split('/').filter(Boolean)[1] || 'x'}-lang`;   // la lista y el mapa de una guía, el mismo idioma
  let lang = [local(guideLang), local(`km-${cfg.store}-lang`)].find((l) => langs.includes(l)) || langs[0] || 'es';
  const T = (k) => (TXT[lang] || TXT.es)[k];
  const nm = (o) => (lang !== 'es' && o.en) || o.name;   // nombre de categoría, grupo o capa en el idioma activo
  let saved = {};
  let G = null;            // juego activo: { cfg, data?, cats, byId, layer }
  let map = null, tiles = null;
  const shown = new Map(); // id -> L.Marker visibles ahora mismo
  const cache = new Map(); // id -> L.Marker creados
  let labelLayer = null, pathLine = null;
  let forced = null;       // id del resultado de búsqueda elegido: se ve aunque su categoría esté oculta

  document.body.classList.add('map-page');
  const gamesSeg = games.length > 1
    ? `<div class="seg tb-games" id="games">${games.map((g) => `<button data-game="${esc(g.id)}"><span class="g-full">${esc(g.name)}</span><span class="g-short">${esc(g.short || g.name)}</span></button>`).join('')}</div>`
    : '';
  document.body.insertAdjacentHTML('afterbegin', `
    ${UIK.topbarHTML({ langs, modes: cfg.modes, mode: 'map', middle: gamesSeg })}
    <div class="mwrap" id="mwrap">
      <button class="icon-btn mopen" id="panelOpen"></button>
      <aside class="mpanel" id="panel">
        <div class="seg layers" id="layers" hidden></div>
        <div class="msrow">
          <label class="msearch">${I.search}<input id="q" type="search" autocomplete="off"><button id="qx" hidden>${I.x}</button></label>
          <button class="icon-btn" id="panelBtn"></button>
        </div>
        <ul class="mresults" id="results" hidden></ul>
        <div class="mopts" id="opts"></div>
        <div class="mtotal" id="total"></div>
        <div id="cats"></div>
        <div class="mreset" id="reset"></div>
        <p class="mcredit" id="credit"></p>
      </aside>
      <div class="mmap" id="map"></div>
      <div class="mnomap" id="nomap" hidden></div>
    </div>`);
  $('#panelBtn').innerHTML = $('#panelOpen').innerHTML = I.panel;
  $('.tb-title').textContent = cfg.title;

  function applyLang() {
    if (UIK.lang !== lang) UIK.setLang(lang); else UIK.translateUI();
    $$('#lang button').forEach((b) => b.classList.toggle('on', b.dataset.lang === lang));
    $('#q').placeholder = T('searchPh');
    $('#qx').setAttribute('aria-label', T('clear'));
    for (const b of [$('#panelBtn'), $('#panelOpen')]) { b.title = T('panel'); b.setAttribute('aria-label', T('panel')); }
    drawReset();
  }
  applyLang();

  const pageTitle = () => (G ? `${G.cfg.name} · ${cfg.title}` : cfg.title);
  const timer = UIK.initTimer(pageTitle);

  /* ---------- panel ---------- */
  const narrow = () => matchMedia('(max-width: 760px)').matches;
  const wrap = $('#mwrap');
  if (narrow() || local('km-panel') === '0') wrap.classList.add('closed');
  // Ocultar: botón junto al buscador. Con el panel oculto, otro igual sobre el mapa para volver a abrirlo.
  $('#panelBtn').onclick = $('#panelOpen').onclick = () => {
    wrap.classList.toggle('closed');
    if (!narrow()) local('km-panel', wrap.classList.contains('closed') ? '0' : '1');
    setTimeout(() => map?.invalidateSize(), 260);
  };

  // La ventana de un marcador se cierra al pulsar fuera del mapa (buscador, panel, barra…)
  document.addEventListener('pointerdown', (e) => {
    if (map?._popup?.isOpen() && !e.target.closest('#map, .mlight')) map.closePopup();
  });

  /* ---------- guardado ---------- */
  let saveTimer = 0, retryTimer = 0, dirty = false, saveState = '';
  const uiT = (k) => (UIK.UI[lang] || UIK.UI.es)[k];
  function setSave(key, err = false) {
    saveState = key;
    const s = $('#save');
    s.textContent = !key ? '' : key.startsWith('!') ? key.slice(1) : uiT(key);
    s.classList.toggle('err', err);
  }
  function queueSave() { dirty = true; setSave('saving'); clearTimeout(saveTimer); saveTimer = setTimeout(saveNow, 500); }
  async function saveNow() {
    clearTimeout(retryTimer);
    try {
      const r = await fetch(STORE, { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ ...saved, updated: new Date().toISOString() }) });
      if (!r.ok) throw new Error(r.status);
      dirty = false; setSave('saved');
    } catch {
      setSave('offline', true);
      retryTimer = setTimeout(saveNow, 5000);
    }
  }
  window.addEventListener('beforeunload', (e) => { if (dirty || Object.keys(pend).length) e.preventDefault(); });

  const gs = () => (saved[G.cfg.id] ||= { done: {}, vis: {}, tags: {} });

  /* ---------- vínculo con la lista ----------
     cfg.links = { store: '<store de la lista>', games: { <juego>: (marcador) => id en la lista | null } }
     · id de casilla («canciones:cancion-de-zelda», «5»…): el marcador está encontrado si la casilla está marcada
       (manda la lista). Al marcarlo aquí se marca allí, y también los demás marcadores con la misma casilla.
       La primera vez se juntan los dos lados: lo encontrado en el mapa se marca en la lista. Al cambiar qué
       marcadores van a casillas, sube cfg.links.version (1 por defecto) y se vuelven a juntar (solo añade).
     · id de contador («n:skulltulas»): el contador de la lista es cuántos de esos marcadores están encontrados
       (manda el mapa; en la lista, el contador lleva map: true y no se cambia a mano). */
  const LINK_STORE = cfg.links?.store ? `/guias/api/store/${cfg.links.store}` : null;
  const linkFn = () => (LINK_STORE && G?.data && cfg.links.games?.[G.cfg.id]) || null;
  const linkOf = (m, f = linkFn()) => { const id = f && f(m); return id == null || id === false || id === '' ? null : String(id); };
  const isCounter = (l) => l.startsWith('n:');
  const pend = {};          // juego -> { casilla: true/false, contador: número } pendiente de escribir en la lista
  let linkBusy = false, linkTimer = 0;
  async function readList() {
    const r = await fetch(LINK_STORE);
    if (!r.ok) throw new Error(r.status);
    const s = await r.json();
    return s && typeof s === 'object' && !Array.isArray(s) ? s : {};
  }
  function linkWrite(gid, changes) { Object.assign(pend[gid] ||= {}, changes); flushLinks(); }
  async function flushLinks() {
    if (linkBusy) return;
    linkBusy = true;
    clearTimeout(linkTimer);
    try {
      while (Object.keys(pend).length) {
        const snap = JSON.parse(JSON.stringify(pend));
        const s = await readList();   // se lee justo antes para no pisar lo demás de la lista
        for (const [gid, ch] of Object.entries(snap)) {
          if (!s[gid] || typeof s[gid] !== 'object' || Array.isArray(s[gid])) s[gid] = { checks: {}, counts: {} };
          const checks = (s[gid].checks ||= {}), counts = (s[gid].counts ||= {});
          for (const [id, v] of Object.entries(ch)) {
            if (isCounter(id)) counts[id] = v;
            else if (v) checks[id] = true; else delete checks[id];
          }
        }
        const r = await fetch(LINK_STORE, { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ ...s, updated: new Date().toISOString() }) });
        if (!r.ok) throw new Error(r.status);
        for (const [gid, ch] of Object.entries(snap)) {
          for (const [id, v] of Object.entries(ch)) if (pend[gid]?.[id] === v) delete pend[gid][id];
          if (pend[gid] && !Object.keys(pend[gid]).length) delete pend[gid];
        }
      }
      if (!dirty && saveState === 'offline') setSave('saved');
    } catch {
      setSave('offline', true);
      linkTimer = setTimeout(flushLinks, 5000);
    }
    linkBusy = false;
  }
  // Cuántos marcadores encontrados cuentan para cada contador vinculado
  function linkCounts(f = linkFn()) {
    const n = {};
    for (const m of G.data.markers) {
      const l = linkOf(m, f);
      if (l && isCounter(l)) n[l] = (n[l] || 0) + (gs().done[m.id] ? (m.w || 1) : 0);
    }
    return n;
  }
  // Pone los marcadores vinculados del juego activo como estén en la lista (y los contadores de la lista
  // como estén en el mapa). Devuelve si cambió algo en el mapa.
  async function syncLinks() {
    const f = linkFn();
    if (!f) return false;
    const gid = G.cfg.id;
    let s;
    try { s = await readList(); } catch { return false; }
    if (G?.cfg.id !== gid || !G.data) return false;
    const checks = { ...(s[gid]?.checks || {}) }, counts = s[gid]?.counts || {};
    for (const [id, v] of Object.entries(pend[gid] || {})) if (!isCounter(id)) { if (v) checks[id] = true; else delete checks[id]; }
    const st = gs(), out = {};
    let changed = false;
    if ((st.linked || 0) < (cfg.links.version || 1)) {   // primera vez (o vínculos nuevos, links.version): lo ya encontrado en el mapa pasa a la lista
      for (const m of G.data.markers) {
        const l = linkOf(m, f);
        if (l && !isCounter(l) && st.done[m.id] && !checks[l]) out[l] = checks[l] = true;
      }
      st.linked = cfg.links.version || 1; changed = true;
    }
    for (const m of G.data.markers) {
      const l = linkOf(m, f);
      if (!l || isCounter(l) || !!checks[l] === !!st.done[m.id]) continue;
      if (checks[l]) st.done[m.id] = 1; else delete st.done[m.id];
      changed = true;
    }
    for (const [id, n] of Object.entries(linkCounts(f))) if ((counts[id] || 0) !== n && pend[gid]?.[id] === undefined) out[id] = n;
    if (Object.keys(out).length) linkWrite(gid, out);
    if (changed) queueSave();
    return changed;
  }
  // Al volver a la pestaña (o con «Atrás»), lo que se haya marcado en la lista
  async function relink() {
    if (document.hidden || !G?.data || !linkFn() || Object.keys(pend).length) return;
    if (!(await syncLinks())) return;
    for (const [id, mk] of cache) mk.getElement()?.classList.toggle('done', isDone(G.byId.get(id)));
    updateCounts(); render(); refreshPopup();
  }
  document.addEventListener('visibilitychange', relink);
  window.addEventListener('pageshow', (e) => { if (e.persisted) relink(); });
  // Al cambiar a Lista (o a Inicio) con algo sin guardar, se guarda antes de irse en vez de preguntar
  document.addEventListener('click', async (e) => {
    const a = e.target.closest('#modes a[href], .topbar .back');
    if (!a || (!dirty && !Object.keys(pend).length) || e.button || e.ctrlKey || e.metaKey || e.shiftKey) return;
    e.preventDefault();
    clearTimeout(saveTimer);
    if (dirty) await saveNow();
    for (let i = 0; i < 40 && (linkBusy || Object.keys(pend).length); i++) {
      if (!linkBusy) flushLinks();
      await new Promise((r) => setTimeout(r, 100));
    }
    location.href = a.href;
  });

  /* ---------- reiniciar el progreso del juego activo (pregunta antes) ---------- */
  let resetAsk = false;
  function drawReset() {
    const el = $('#reset');
    if (!el) return;
    if (!G?.data) { el.innerHTML = ''; return; }
    const n = Object.keys(gs().done).filter((id) => G.byId.has(id)).length;
    if (!resetAsk || !n) {
      resetAsk = false;
      el.innerHTML = `<button class="mbtn ghost" id="resetBtn"${n ? '' : ` disabled title="${esc(T('resetNone'))}"`}>${I.reset}${esc(T('reset'))}</button>`;
      return;
    }
    el.innerHTML = `<div class="mreset-ask" role="alertdialog" aria-labelledby="resetQ"><p id="resetQ">${esc(T('resetQ')(n, G.cfg.name))}${
      linkFn() ? ` <span>${esc(T('resetLinked'))}</span>` : ''}</p>
      <div><button class="mbtn danger" id="resetYes">${esc(T('resetYes'))}</button><button class="mbtn ghost" id="resetNo">${esc(T('resetNo'))}</button></div></div>`;
    $('#resetNo').focus();
  }
  function resetGame() {
    const st = gs(), f = linkFn(), out = {};
    for (const id of Object.keys(st.done)) {
      const m = G.byId.get(id);
      const l = m && linkOf(m, f);
      if (l && !isCounter(l)) out[l] = false;
      delete st.done[id];
    }
    if (f) { for (const l of Object.keys(linkCounts(f))) out[l] = 0; linkWrite(G.cfg.id, out); }
    for (const mk of cache.values()) mk.getElement()?.classList.remove('done');
    queueSave(); updateCounts(); render(); refreshPopup();
  }
  $('#reset').addEventListener('click', (e) => {
    const b = e.target.closest('button');
    if (!b) return;
    if (b.id === 'resetBtn') resetAsk = true;
    else if (b.id === 'resetYes') { resetAsk = false; resetGame(); }
    else if (b.id === 'resetNo') resetAsk = false;
    drawReset();
  });
  $('#reset').addEventListener('keydown', (e) => { if (e.key === 'Escape' && resetAsk) { resetAsk = false; drawReset(); } });
  const isDone = (m) => !!gs().done[m.id];
  /* Categorías visibles: con varios mapas (Trosky/Kuttenberg, Niño/Adulto…) cada uno recuerda las suyas (visL[mapa]).
     Un mapa sin nada guardado parte de lo que había antes para todo el juego (vis). */
  const visOf = () => {
    const st = gs();
    if (!G.data || G.data.layers.length < 2) return st.vis;
    const k = markerLayer();
    return ((st.visL ||= {})[k] ||= { ...st.vis });
  };
  const catOn = (c) => visOf()[c.id] ?? false;   // al empezar, todo desmarcado; luego, lo que elija el usuario
  const tagOn = (t) => gs().tags[t] ?? !TAGS_OFF.includes(t);
  const tagsOk = (m) => !m.t || m.t.every(tagOn);
  const hideDone = () => !!gs().hideDone;
  const showLabels = () => gs().labels ?? true;
  const tagName = (t) => T('tags')[t] || t;

  /* ---------- carga de un juego ---------- */
  function dropMap() {
    for (const mk of cache.values()) mk.remove();
    cache.clear(); shown.clear();
    if (map) { map.remove(); map = null; }
    tiles = null; labelLayer = null; pathLine = null;
  }

  async function loadGame(id) {
    const gc = games.find((g) => g.id === id) || games[0];
    saved.game = gc.id;
    for (const b of $$('#games button')) b.classList.toggle('on', b.dataset.game === gc.id);
    UIK.setModeLinks(gc.id);
    forced = null;
    $('#q').value = ''; search();

    if (!gc.data) {   // juego sin mapa: aviso en su lugar
      dropMap();
      G = { cfg: gc, data: null };
      wrap.classList.add('empty');
      const list = $('#modes a[data-mode="list"]');
      $('#nomap').innerHTML = `<div>${I.nomap}<h2>${esc(T('noMap')(gc.name))}</h2><p>${esc(T('noMapSub'))}</p>
        ${list ? `<a class="mbtn" href="${esc(list.getAttribute('href'))}">${esc(T('toList'))}</a>` : ''}</div>`;
      $('#nomap').hidden = false;
      timer.draw();
      return;
    }
    wrap.classList.remove('empty');
    $('#nomap').hidden = true;

    const base = gc.data.endsWith('/') ? gc.data : gc.data + '/';
    setSave('!' + T('loading'));
    let data;
    try {
      const r = await fetch(base + 'map.json');
      if (!r.ok) throw new Error(r.status);
      data = await r.json();
    } catch {
      setSave('!' + T('loadErr')(base + 'map.json'), true);
      return;
    }
    if (saved.game !== gc.id) return;   // se cambió de juego mientras cargaba
    G = { cfg: gc, base, data, cats: new Map(data.cats.map((c) => [c.id, c])), byId: new Map(data.markers.map((m) => [m.id, m])) };
    const sl = (saved.layer || {})[gc.id];
    G.layer = data.layers.some((l) => l.id === sl) ? sl : (data.defaultLayer || data.layers[0].id);
    await syncLinks();
    if (saved.game !== gc.id) return;
    buildMap();
    buildPanel();
    setSave(saved.updated ? 'saved' : '');
    timer.draw();
  }

  // Geometría de una capa: la suya (cada mapa de un juego puede medir distinto) o la común
  const geo = (id = G.layer) => G.data.layers.find((l) => l.id === id)?.map || G.data.map;
  const geoKey = (id) => JSON.stringify(geo(id));
  // Posición y zoom: con varios mapas, cada uno los suyos (si aún no tiene, parte de la última vista del juego)
  const viewKey = () => `km-${cfg.store}-${G.cfg.id}-view` + (G.data.layers.length > 1 ? `-${markerLayer()}` : '');
  const savedView = () => localJSON(viewKey(), null) || (G.data.layers.some((l) => l.map) ? null : localJSON(`km-${cfg.store}-${G.cfg.id}-view`, null));

  function buildMap() {
    const m = geo();
    dropMap();
    G.geoKey = geoKey(G.layer);
    const scale = m.tile / m.coords, off = m.tile / 2;
    const crs = L.Util.extend({}, L.CRS.Simple, { transformation: new L.Transformation(scale, off, -scale, off) });
    const [bw, bh] = m.box || [m.size, m.size];   // box: parte con mapa (si no es todo el cuadrado)
    const bounds = L.latLngBounds(crs.pointToLatLng(L.point(0, bh), m.maxZoom), crs.pointToLatLng(L.point(bw, 0), m.maxZoom));
    map = L.map('map', {
      crs, minZoom: m.minZoom || 0, maxZoom: m.maxZoom + 1, zoomSnap: 0.5, zoomDelta: 0.5, wheelPxPerZoomLevel: 90,
      maxBounds: bounds.pad(0.4), attributionControl: false, zoomControl: !narrow(),
    });
    const view = savedView();
    map.setView(view ? view.c : m.center, Math.min(view ? view.z : m.maxZoom - 2, m.maxZoom + 1));
    G.bounds = bounds;
    setLayer(G.layer, true);
    map.on('moveend', () => { render(); local(viewKey(), JSON.stringify({ c: map.getCenter(), z: map.getZoom() })); });
    map.on('popupclose', () => { pathLine?.remove(); pathLine = null; });
  }

  function setLayer(id, first = false) {
    G.layer = id;
    (saved.layer ||= {})[G.cfg.id] = id;
    for (const b of $$('#layers button')) b.classList.toggle('on', b.dataset.layer === id);
    const sel = $('#layers select');
    if (sel) sel.value = id;
    if (!first) queueSave();
    if (!first && geoKey(id) !== G.geoKey) { buildMap(); buildPanel(); return; }   // otro mapa con otra geometría: se rehace (con su vista y su panel)
    const lay = G.data.layers.find((l) => l.id === id), m = geo(id);
    tiles?.remove();
    // Una sola capa de teselas. (Se probó una segunda, borrosa, debajo para tapar huecos al hacer zoom,
    // pero dejaba restos del mapa a otras escalas al acercar y alejar.) keepBuffer: margen de precarga.
    tiles = L.tileLayer(`${G.base}${lay.tiles}/{z}/{x}_{y}.${lay.ext || 'jpg'}`, {
      tileSize: m.tile, minZoom: 0, minNativeZoom: m.minZoom || 0, maxZoom: m.maxZoom + 1, maxNativeZoom: m.maxZoom,
      bounds: G.bounds, noWrap: true, keepBuffer: 4,
    }).addTo(map);
    map.closePopup();
    if (!first) {
      const v = savedView();
      if (v) map.setView(v.c, Math.min(v.z, m.maxZoom + 1), { animate: false });
      buildPanel();   // sus categorías visibles
    }
    render();
  }

  /* ---------- marcadores ---------- */
  // Altura del ancla del icono: el centro, o la punta en los de tipo chincheta (cat.ay)
  function anchorY(m) {
    const c = G.cats.get(m.c);
    if (m.i) return m.i[2] / 2;
    return c.ay ?? (c.h || 12) / 2;
  }

  function iconFor(m) {
    const c = G.cats.get(m.c);
    const [url, w, h] = m.i || [c.icon, c.w, c.h];
    if (!url) return L.divIcon({ className: 'mk-dot', iconSize: [12, 12] });
    const ay = anchorY(m);
    return L.icon({ iconUrl: G.base + 'icons/' + url, iconSize: [w, h], iconAnchor: [w / 2, ay], popupAnchor: [0, -ay] });
  }

  function markerFor(m) {
    let mk = cache.get(m.id);
    if (mk) return mk;
    mk = L.marker(m.p, { icon: iconFor(m), title: m.n || nm(G.cats.get(m.c)), riseOnHover: true, keyboard: false });
    mk.on('click', () => openPopup(m));
    mk.on('contextmenu', (e) => { L.DomEvent.preventDefault(e.originalEvent); toggleDone(m); });
    mk.on('add', () => mk.getElement()?.classList.toggle('done', isDone(m)));
    cache.set(m.id, mk);
    return mk;
  }

  // Capa cuyos marcadores se ven: un estilo extra de un mapa (layer.markers) muestra los de ese mapa
  const markerLayer = (id = G.layer) => G.data.layers.find((l) => l.id === id)?.markers || id;

  function visible(m, z, view) {
    if (m.l !== markerLayer()) return false;
    if (m.id === forced) return true;
    const c = G.cats.get(m.c);
    if (!catOn(c) || !tagsOk(m)) return false;
    if (hideDone() && isDone(m)) return false;
    if (z < Math.min(c.z, geo().maxZoom - 1) - 0.01) return false;
    return view.contains(m.p);
  }

  function render() {
    if (!map || !G?.data) return;
    const z = map.getZoom(), view = map.getBounds().pad(0.25);
    const want = new Set();
    for (const m of G.data.markers) if (visible(m, z, view)) want.add(m.id);
    for (const [id, mk] of shown) if (!want.has(id)) { mk.remove(); shown.delete(id); }
    for (const id of want) if (!shown.has(id)) { const mk = markerFor(G.byId.get(id)).addTo(map); shown.set(id, mk); }
    renderLabels(z, view);
  }

  function renderLabels(z, view) {
    labelLayer?.remove();
    labelLayer = L.layerGroup();
    if (showLabels()) {
      for (const lb of G.data.labels) {
        if (lb.l !== markerLayer() || z < lb.z[0] || z > lb.z[1] + 0.99 || !view.contains(lb.p)) continue;
        L.marker(lb.p, { interactive: false, keyboard: false, icon: L.divIcon({ className: `mlabel z${lb.z[0]}`, html: `<span>${esc(lb.n)}</span>`, iconSize: null }) }).addTo(labelLayer);
      }
    }
    labelLayer.addTo(map);
  }

  /* ---------- ventana del marcador ---------- */
  let popupFor = null;
  function popupHTML(m) {
    const c = G.cats.get(m.c), done = isDone(m), cname = nm(c);
    const title = m.n || cname;
    const sub = [m.n && m.n !== cname ? cname : '', m.loc, m.w > 1 ? `×${m.w}` : '', ...(m.t || []).map(tagName)].filter(Boolean);
    const lay = G.data.layers.length > 1 ? nm(G.data.layers.find((l) => l.id === m.l) || {}) : '';
    const meta = [lay, m.e != null ? `${T('height')} ${m.e}` : '', `${Math.round(m.p[1])}, ${Math.round(m.p[0])}`].filter(Boolean).join(' · ');
    const wiki = m.k && G.data.source?.wiki ? `<a class="mbtn ghost" href="${esc(G.data.source.wiki + encodeURIComponent(m.k.replace(/ /g, '_')).replace(/%23/g, '#'))}" target="_blank" rel="noopener">Wiki ${I.ext}</a>` : '';
    // Imágenes: la primera grande arriba (como en Map Genie), el resto en miniatura; clic = pantalla completa
    const src = (f) => esc(G.base + 'media/' + f);
    const imgs = m.img ? `<div class="mimgs">
        <button class="mimg-main" data-light="0"><img src="${src(m.img[0])}" alt=""></button>
        ${m.img.length > 1 ? `<div class="mthumbs">${m.img.map((f, i) => `<button data-light="${i}"><img src="${src(f)}" alt="" loading="lazy"></button>`).join('')}</div>` : ''}
      </div>` : '';
    return `<div class="mpop${done ? ' is-done' : ''}${m.img ? ' has-img' : ''}">
      ${imgs}
      <b>${esc(title)}</b>
      ${sub.length ? `<span class="msub">${sub.map(esc).join(' · ')}</span>` : ''}
      <span class="mmeta">${esc(meta)}</span>
      ${m.d ? `<div class="mdesc">${md(m.d)}</div>` : ''}
      <div class="mpop-btns"><button class="mbtn" data-done="${esc(m.id)}">${I.check}${esc(done ? T('found') : T('mark'))}</button>${wiki}</div>
    </div>`;
  }

  function openPopup(m) {
    pathLine?.remove(); pathLine = null;
    popupFor = m;
    const wide = Math.min(m.img ? 420 : m.d ? 340 : 280, innerWidth - 60);
    L.popup({ offset: [0, -anchorY(m)], maxWidth: wide, minWidth: m.img ? wide : 50, autoPanPadding: [40, 40] })
      .setLatLng(m.p).setContent(popupHTML(m)).openOn(map);
    if (m.path) pathLine = L.polyline(m.path, { color: '#f5b335', weight: 2.5, dashArray: '6 6', opacity: 0.9, interactive: false }).addTo(map);
  }
  const refreshPopup = () => { const pop = map?._popup; if (pop && pop.isOpen() && popupFor) pop.setContent(popupHTML(popupFor)); };

  /* Descripción en markdown sencillo: **negrita**, *cursiva*, [enlace](url), listas «- » y saltos de línea.
     Los enlaces a otro marcador (…?locationIds=N) llevan a ese marcador dentro del mapa. */
  function md(src) {
    const inline = (s) => esc(s)
      .replace(/\*\*(.+?)\*\*/g, '<b>$1</b>')
      .replace(/(^|[^*])\*([^*\s][^*]*?)\*/g, '$1<i>$2</i>')
      .replace(/(^|[\s(])_([^_\s][^_]*?)_(?=$|[\s.,;:!?)])/g, '$1<i>$2</i>')
      .replace(/\[([^\]]+)\]\(([^)\s]+)\)/g, (all, text, url) => {
        const id = /[?&]locationIds=(\d+)/.exec(url)?.[1];
        if (id && G.byId.has(id)) return `<a href="#" data-goto="${id}">${text}</a>`;
        return /^https?:/.test(url) ? `<a href="${url}" target="_blank" rel="noopener">${text}</a>` : text;
      });
    return src.trim().split(/\n{2,}/).map((block) => {
      const lines = block.split('\n');
      if (lines.every((l) => /^\s*[-*] /.test(l))) return `<ul>${lines.map((l) => `<li>${inline(l.replace(/^\s*[-*] /, ''))}</li>`).join('')}</ul>`;
      return `<p>${lines.map(inline).join('<br>')}</p>`;
    }).join('');
  }

  /* Visor de imágenes a pantalla completa: flechas o ←/→ para pasar, clic fuera o Esc para cerrar */
  let light = null;
  function openLight(list, i) {
    light?.el.remove();
    const el = document.createElement('div');
    el.className = 'mlight';
    el.innerHTML = `<img alt="">${list.length > 1 ? '<button class="ml-prev" aria-label="Anterior">‹</button><button class="ml-next" aria-label="Siguiente">›</button><span class="ml-n"></span>' : ''}<button class="ml-x" aria-label="Cerrar">${I.x}</button>`;
    document.body.appendChild(el);
    light = { el, list, i };
    showLight(0);
    el.addEventListener('click', (e) => {
      if (e.target.closest('.ml-prev')) showLight(-1);
      else if (e.target.closest('.ml-next')) showLight(1);
      else if (e.target.tagName !== 'IMG') closeLight();
    });
  }
  function showLight(d) {
    const n = light.list.length;
    light.i = (light.i + d + n) % n;
    light.el.querySelector('img').src = light.list[light.i];
    const c = light.el.querySelector('.ml-n');
    if (c) c.textContent = `${light.i + 1} / ${n}`;
  }
  function closeLight() { light?.el.remove(); light = null; }
  document.addEventListener('keydown', (e) => {
    if (!light) return;
    if (e.key === 'Escape') closeLight();
    else if (e.key === 'ArrowLeft') showLight(-1);
    else if (e.key === 'ArrowRight') showLight(1);
    else return;
    e.preventDefault(); e.stopPropagation();
  }, true);

  document.addEventListener('click', (e) => {
    const li = e.target.closest('[data-light]');
    if (li && popupFor?.img) { openLight(popupFor.img.map((f) => G.base + 'media/' + f), +li.dataset.light); return; }
    const g = e.target.closest('[data-goto]');
    if (g && G?.data) { e.preventDefault(); const t = G.byId.get(g.dataset.goto); if (t) goTo(t); return; }
    const b = e.target.closest('[data-done]');
    if (!b || !G?.data) return;
    toggleDone(G.byId.get(b.dataset.done));
    refreshPopup();
  });

  function toggleDone(m) {
    const st = gs();
    if (st.done[m.id]) delete st.done[m.id]; else st.done[m.id] = 1;
    cache.get(m.id)?.getElement()?.classList.toggle('done', !!st.done[m.id]);
    const l = linkOf(m);
    if (l && isCounter(l)) linkWrite(G.cfg.id, { [l]: linkCounts()[l] || 0 });
    else if (l) {   // vinculado con la lista: se marca allí y en los demás marcadores de la misma casilla
      const on = !!st.done[m.id], f = linkFn();
      for (const o of G.data.markers) {
        if (o === m || linkOf(o, f) !== l) continue;
        if (on) st.done[o.id] = 1; else delete st.done[o.id];
        cache.get(o.id)?.getElement()?.classList.toggle('done', on);
      }
      linkWrite(G.cfg.id, { [l]: on });
    }
    if (hideDone() && st.done[m.id]) map.closePopup();
    queueSave();
    updateCounts();
    render();
  }

  /* ---------- panel: capas, opciones, categorías ---------- */
  // Grupos del panel: al empezar, todos plegados; se recuerdan los que el usuario abre
  // Cada juego, y con varios mapas cada mapa, recuerda sus grupos abiertos (si no tiene, parte de los de antes, comunes)
  const openKey = () => `km-${cfg.store}-${G.cfg.id}-open` + (G.data.layers.length > 1 ? `-${markerLayer()}` : '');
  const openGroups = () => new Set(localJSON(openKey(), null) || localJSON(`km-${cfg.store}-open`, []));

  function buildPanel() {
    if (!G?.data) return;
    const d = G.data;
    const lb = $('#layers');
    lb.hidden = d.layers.length < 2;
    // Siempre desplegable: con botones, los nombres largos no caben en el panel
    lb.classList.add('many');
    lb.innerHTML = `<select aria-label="Mapa">${d.layers.map((l) => `<option value="${esc(l.id)}"${l.id === G.layer ? ' selected' : ''}>${esc(nm(l))}</option>`).join('')}</select>`;

    const tags = [...new Set(d.markers.flatMap((m) => m.t || []))];
    $('#opts').innerHTML = `
      <label class="mcheck"><input type="checkbox" data-opt="hideDone" ${hideDone() ? 'checked' : ''}><span>${esc(T('hideDone'))}</span></label>
      ${d.labels.length ? `<label class="mcheck"><input type="checkbox" data-opt="labels" ${showLabels() ? 'checked' : ''}><span>${esc(T('labels'))}</span></label>` : ''}
      ${tags.map((t) => `<label class="mcheck"><input type="checkbox" data-tag="${esc(t)}" ${tagOn(t) ? 'checked' : ''}><span>${esc(tagName(t))}</span></label>`).join('')}`;

    const open = openGroups();
    $('#cats').innerHTML = d.groups.map((g) => {
      const cats = d.cats.filter((c) => c.group === g.id);
      return `<section class="mgroup${open.has(g.id) ? '' : ' closed'}" data-group="${esc(g.id)}">
        <div class="mghead">
          <button class="mgtoggle" data-gt="${esc(g.id)}">${I.chev}<span>${esc(nm(g))}</span></button>
          <button class="mgall" data-gall="${esc(g.id)}"></button>
        </div>
        <div class="mglist">${cats.map((c) => `
          <label class="mcat" data-cat="${esc(c.id)}" title="${esc(T('only'))}">
            <input type="checkbox" data-c="${esc(c.id)}" ${catOn(c) ? 'checked' : ''}>
            <span class="mic">${c.icon ? `<img src="${esc(G.base + 'icons/' + c.icon)}" alt="" loading="lazy">` : '<i class="mk-dot"></i>'}</span>
            <span class="mname">${esc(nm(c))}</span>
            <span class="mcount"></span>
            <i class="mbar"><i></i></i>
          </label>`).join('')}</div>
      </section>`;
    }).join('');
    const srcLink = (s) => `<a href="${esc(s.url)}" target="_blank" rel="noopener">${esc(s.name)}</a>`;
    $('#credit').innerHTML = d.source ? `${esc(T('credit'))}: ${srcLink(d.source)}${d.source.extra ? ` · ${srcLink(d.source.extra)}` : ''}` : '';
    updateCounts();
  }

  /* Con varios mapas (Trosky/Kuttenberg, Niño/Adulto…), el panel cuenta solo los marcadores del mapa elegido
     y oculta las categorías que no tienen nada en él */
  function updateCounts() {
    drawReset();
    const tot = new Map(), dn = new Map();
    let all = 0, allDone = 0;
    const several = G.data.layers.length > 1, lay = markerLayer();
    for (const m of G.data.markers) {
      if (!tagsOk(m) || (several && m.l !== lay)) continue;
      const w = m.w || 1;
      tot.set(m.c, (tot.get(m.c) || 0) + w);
      if (isDone(m)) dn.set(m.c, (dn.get(m.c) || 0) + w);
    }
    for (const c of G.data.cats) {
      const el = $(`.mcat[data-cat="${CSS.escape(c.id)}"]`);
      if (!el) continue;
      const t = tot.get(c.id) || 0, d = dn.get(c.id) || 0;
      el.querySelector('.mcount').textContent = d ? `${d}/${t}` : t;
      el.querySelector('.mbar i').style.width = t ? `${(d / t) * 100}%` : '0';
      el.classList.toggle('complete', t > 0 && d >= t);
      el.hidden = several && !t;
      all += t; allDone += d;   // el total es de todo el mapa, aunque haya categorías ocultas
    }
    for (const g of G.data.groups) {
      const cats = G.data.cats.filter((c) => c.group === g.id);
      const sec = $(`.mgroup[data-group="${CSS.escape(g.id)}"]`);
      if (sec) sec.hidden = several && cats.every((c) => !tot.get(c.id));
      const b = $(`[data-gall="${CSS.escape(g.id)}"]`);
      if (b) b.textContent = cats.every(catOn) ? T('noneBtn') : T('all');
    }
    const pct = all ? Math.floor((allDone / all) * 100) : 0;
    $('#total').innerHTML = `<div><b>${allDone}</b> <small>${esc(T(several ? 'totalMap' : 'total')(allDone, all))}</small><span>${pct}%</span></div><i class="mbar"><i style="width:${pct}%"></i></i>`;
  }

  const panel = $('#panel');
  const changed = () => { queueSave(); updateCounts(); render(); };
  panel.addEventListener('change', (e) => {
    const t = e.target;
    if (t.matches('#layers select')) { setLayer(t.value); t.blur(); return; }
    if (t.dataset.c) visOf()[t.dataset.c] = t.checked;
    else if (t.dataset.tag) gs().tags[t.dataset.tag] = t.checked;
    else if (t.dataset.opt === 'hideDone') gs().hideDone = t.checked;
    else if (t.dataset.opt === 'labels') gs().labels = t.checked;
    else return;
    changed();
  });
  panel.addEventListener('dblclick', (e) => {
    const row = e.target.closest('.mcat');
    if (!row) return;
    e.preventDefault();
    const vis = visOf();
    for (const c of G.data.cats) vis[c.id] = c.id === row.dataset.cat;
    for (const cb of $$('input[data-c]', panel)) cb.checked = cb.dataset.c === row.dataset.cat;
    changed();
  });
  panel.addEventListener('click', (e) => {
    const lay = e.target.closest('[data-layer]');
    if (lay) return setLayer(lay.dataset.layer);
    const gt = e.target.closest('[data-gt]');
    if (gt) {
      const sec = gt.closest('.mgroup');
      sec.classList.toggle('closed');
      const open = openGroups();
      if (sec.classList.contains('closed')) open.delete(gt.dataset.gt); else open.add(gt.dataset.gt);
      local(openKey(), JSON.stringify([...open]));
      return;
    }
    const ga = e.target.closest('[data-gall]');
    if (ga) {
      const cats = G.data.cats.filter((c) => c.group === ga.dataset.gall);
      const val = !cats.every(catOn);
      const vis = visOf();
      for (const c of cats) vis[c.id] = val;
      for (const cb of $$('input[data-c]', ga.closest('.mgroup'))) cb.checked = val;
      changed();
    }
  });

  /* ---------- buscador ---------- */
  const q = $('#q'), results = $('#results');
  let hits = [];
  function search() {
    const query = norm(q.value.trim());
    $('#qx').hidden = !query;
    if (!query || !G?.data) { results.hidden = true; hits = []; return; }
    const words = query.split(/\s+/);
    hits = [];
    for (const m of G.data.markers) {
      if (!tagsOk(m)) continue;
      const c = G.cats.get(m.c);
      const hay = norm(`${m.n || ''} ${c.name} ${c.en || ''} ${m.loc || ''} ${m.k || ''}`);
      if (words.every((w) => hay.includes(w))) hits.push(m);
      if (hits.length >= 80) break;
    }
    const layName = (id) => G.data.layers.length > 1 ? nm(G.data.layers.find((l) => l.id === id) || {}) : '';
    results.hidden = false;
    results.innerHTML = hits.length ? hits.map((m, i) => {
      const c = G.cats.get(m.c);
      const icon = m.i?.[0] || c.icon;
      return `<li><button data-hit="${i}" class="${isDone(m) ? 'done' : ''}">
        <span class="mic">${icon ? `<img src="${esc(G.base + 'icons/' + icon)}" alt="">` : '<i class="mk-dot"></i>'}</span>
        <span><b>${esc(m.n || nm(c))}</b><small>${esc([m.n ? nm(c) : '', m.loc, layName(m.l)].filter(Boolean).join(' · '))}</small></span>
      </button></li>`;
    }).join('') : `<li class="none">${esc(T('none'))}</li>`;
  }
  function goTo(m) {
    forced = m.id;
    if (m.l !== markerLayer()) setLayer(m.l);
    map.setView(m.p, Math.max(map.getZoom(), geo().maxZoom - 1));
    render();
    openPopup(m);
    if (narrow()) wrap.classList.add('closed');
  }
  q.addEventListener('input', search);
  q.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && hits[0]) goTo(hits[0]);
    if (e.key === 'Escape') { q.value = ''; search(); q.blur(); }
  });
  $('#qx').onclick = () => { q.value = ''; forced = null; search(); render(); q.focus(); };
  results.addEventListener('click', (e) => { const b = e.target.closest('[data-hit]'); if (b) goTo(hits[+b.dataset.hit]); });
  document.addEventListener('keydown', (e) => {
    const a = document.activeElement;
    if (e.key === '/' && G?.data && !/^(INPUT|SELECT|TEXTAREA)$/.test(a?.tagName) && !e.ctrlKey && !e.metaKey) {
      e.preventDefault(); wrap.classList.remove('closed'); q.focus();
    }
  });

  /* ---------- juegos e idioma ---------- */
  $('#games')?.addEventListener('click', (e) => {
    const b = e.target.closest('[data-game]');
    if (b && b.dataset.game !== G?.cfg.id) { loadGame(b.dataset.game); queueSave(); }
  });
  $('#lang')?.addEventListener('click', (e) => {
    const b = e.target.closest('[data-lang]');
    if (!b || b.dataset.lang === lang) return;
    lang = b.dataset.lang;
    local(`km-${cfg.store}-lang`, lang);
    local(guideLang, lang);
    saved.lang = lang;
    applyLang();
    setSave(saveState);
    if (G?.data) { buildPanel(); search(); refreshPopup(); for (const [id, mk] of cache) mk.options.title = G.byId.get(id).n || nm(G.cats.get(G.byId.get(id).c)); }
    else if (G) loadGame(G.cfg.id);
    queueSave();
  });

  /* ---------- arranque ---------- */
  (async () => {
    try {
      const r = await fetch(STORE);
      if (r.ok) saved = (await r.json()) || {};
    } catch {
      setSave('loadErr', true);
    }
    if (typeof saved !== 'object' || Array.isArray(saved)) saved = {};
    if (!local(guideLang) && langs.includes(saved.lang) && saved.lang !== lang) { lang = saved.lang; local(`km-${cfg.store}-lang`, lang); applyLang(); }
    await loadGame(UIK.gameFromURL() || saved.game || games[0].id);
  })();
}

window.KobaMap = { init };
})();
