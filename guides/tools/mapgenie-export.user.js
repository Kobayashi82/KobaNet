// ==UserScript==
// @name         KobaWeb · Exportar marcadores de Map Genie
// @namespace    kobaweb
// @version      1.0
// @description  Botón para guardar los marcadores del mapa abierto; luego: uv run tools/import_mapgenie.py <juego>
// @match        https://mapgenie.io/*/maps/*
// @match        https://rdr2map.com/*
// @grant        none
// @run-at       document-idle
// ==/UserScript==
// Otros juegos de Map Genie con dominio propio: añade aquí su @match (p. ej. https://<juego>map.com/*).

(function () {
    'use strict';

    const btn = document.createElement('button');
    btn.style.cssText = 'position:fixed;left:16px;bottom:16px;z-index:99999;padding:9px 14px;border:0;border-radius:8px;' +
        'background:#ffc83d;color:#1c1400;font:600 13px system-ui,sans-serif;cursor:pointer;box-shadow:0 4px 14px rgba(0,0,0,.4)';
    document.body.appendChild(btn);

    const data = () => window.mapData;
    const count = () => (data() && Array.isArray(data().locations) ? data().locations.length : 0);

    function refresh() {
        const n = count();
        btn.disabled = !n;
        btn.style.opacity = n ? '1' : '.6';
        btn.textContent = n ? `⬇ Exportar para KobaWeb (${n} marcadores)` : '⏳ Esperando marcadores…';
    }
    refresh();
    const timer = setInterval(() => { refresh(); if (count()) clearInterval(timer); }, 1000);

    btn.onclick = () => {
        const d = data();
        if (!count()) return;
        const payload = {
            source: location.href,
            exported: new Date().toISOString(),
            map: d.map,
            groups: d.groups,
            categories: d.categories,
            locations: d.locations,
        };
        const a = document.createElement('a');
        a.href = URL.createObjectURL(new Blob([JSON.stringify(payload)], { type: 'application/json' }));
        a.download = `mapgenie-${d.map.id}-${d.map.slug}.json`;
        a.click();
        setTimeout(() => URL.revokeObjectURL(a.href), 2000);
        btn.textContent = `✔ Guardado mapgenie-${d.map.id}-${d.map.slug}.json`;
        setTimeout(refresh, 3000);
    };
})();
