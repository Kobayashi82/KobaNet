---
name: guias
description: Crear o modificar una guía de juego de KobaNet (/guias/: checklist con progreso y, si tiene, su mapa interactivo) con la plantilla compartida guides/static/tracker.js + tracker.css y map.js. Úsalo cuando pidan "una guía como la de Zelda / Death Stranding", una checklist nueva, un mapa nuevo, añadir un juego a una guía existente o cambiar algo común a todas (temporizador, buscador, filtros, barra superior).
---

# Las guías de KobaNet

Las guías vivían en KobaWeb (ya retirado) y ahora las sirve el hub de KobaNet en `https://<dominio>/guias/<guía>/`, detrás de Authelia, y se abren dentro de KobaNet. Todas comparten una plantilla. La página solo aporta **contenido y configuración**; el aspecto y el comportamiento salen de:

- `guides/static/page.css` — colores (los de KobaNet), tipografía (IBM Plex) y fondo de todas las guías.
- `guides/static/tracker.css` — estilos de la plantilla.
- `guides/static/tracker.js` — monta la página entera con `Tracker.init({...})`.

En las páginas, las rutas van siempre bajo `/guias/`: `/guias/static/…`, `/guias/mapdata/<mapa>/`, `/guias/<guía>/mapa/`.

Ejemplos reales: `guides/pages/zelda/index.html` (listas con casillas y contadores, tres juegos) y `guides/pages/death-stranding/index.html` (tarjetas numeradas cargadas de un JSON, dos juegos).

Lo que da la plantilla sin escribir nada: barra superior (su «← Inicio» y el título se ocultan solos dentro de KobaNet), aviso solo si falla el guardado y temporizador (icono que abre un panel; es común a todas las páginas y sigue corriendo al cambiar de una a otra), selector de juego si hay más de uno, tarjeta de progreso, buscador, filtros Todos/Pendientes/Hechos, «Ir a…», contraer/expandir, secciones plegables y guardado en el servidor.

## Crear una página nueva

1. Copia `template.html` (junto a este archivo) a `guides/pages/<guía>/index.html`. Queda en `https://<dominio>/guias/<guía>/`. No uses como ruta `static`, `api` ni `mapdata`.
2. Rellena `store`, `title`, `games` y las secciones.
3. Pruébala con el hub en local (ver «Probar»).
4. Al VPS: copia `guides/pages/<guía>/` a `/opt/projectai/guides/pages/<guía>/` (o `git pull` + `install.sh`). No hace falta reiniciar: el hub lee los archivos al servirlos.
5. La tarjeta la añade el usuario en KobaNet (lápiz → «Añadir» en Juegos): tipo **Enlace**, `https://<dominio>/guias/<guía>/`, **Abrir dentro de KobaNet**, imagen de IGDB. No toques `services.json` a mano.

## Configuración

```js
Tracker.init({
  store: 'mi-clave',            // /guias/api/store/mi-clave -> /var/lib/projectai/guides/mi-clave.json. Minúsculas, números, - y _. Única por página.
  title: 'Mi saga',             // texto junto a «Inicio» y en el título de la pestaña
  langs: ['en', 'es'],          // opcional: idiomas del contenido (el primero es el predeterminado); ver «Idiomas»
  sectionsLabel: 'secciones',   // nombre de las secciones en el resumen («lugares», «capítulos»…)
  searchPlaceholder: '…',       // opcional
  games: [ { id, name, notes, view, sections | panels, … } ],
  tagClass: (tag) => 't-red',   // opcional: color de cada etiqueta
  migrate: async (saved) => saved,          // opcional: adaptar datos guardados de un formato anterior
  extra: (el, api) => {},       // opcional: contenido propio entre los filtros y las secciones
  onChange: (api) => {},        // opcional: tras cada cambio
  onEnter: (texto, api) => true // opcional: Enter en el buscador; devolver true = hecho, se limpia
});
```

### Juegos

Con un solo juego no aparece el selector. Cada juego:

| Campo | Qué es |
|---|---|
| `id` | Clave bajo la que se guarda su progreso. **No la cambies** una vez en uso. No puede ser `closed`, `filter` ni `updated`. |
| `name` | Nombre en el selector y título grande (`heading` para un título distinto). |
| `panels` | Opcional: reparte el juego en paneles (ver abajo). Sustituye a `sections`. |
| `notes` | HTML para el desplegable «Notas y consejos». |
| `view` | `'list'` (por defecto) o `'cards'`. También se puede poner por sección. |
| `wide` | Fuerza página ancha (con tarjetas ya lo es). |
| `sections` | Array de secciones, o función `async` que lo devuelve (p. ej. cargando un JSON). |

### Paneles

Un juego puede tener varios paneles: un segundo selector **debajo del nombre**, cada uno con sus secciones, su progreso y su buscador (p. ej. Animal Crossing: «Museo», «Vecinos», «Recetas»).

```js
{ id: 'acnh', name: 'Animal Crossing', panels: [
  { id: 'museo', name: 'Museo', sections: MUSEO, view: 'cards', sectionsLabel: 'alas' },
  { id: 'vecinos', name: 'Vecinos', sections: VECINOS, notes: '<p>…</p>' },
] }
```

- Cada panel admite `id`, `name`, `sections`, y opcionalmente `view`, `notes`, `wide`, `sectionsLabel`, `extra`.
- Todos los paneles de un juego guardan en el mismo sitio, así que los `id` de sección y los `c` de contador deben ser **únicos en todo el juego**, no solo dentro del panel.
- Con un solo panel (o sin `panels`) no se muestra el selector. Igual con los juegos: con uno solo no hay selector de juego.

### Secciones y elementos

```js
{ id: 'equipo', title: 'Equipo', note: 'Texto opcional', items: [
  'Espada Maestra',                                   // casilla
  { h: 'Escudos' },                                   // subtítulo
  { c: 'fragmentos', label: 'Fragmentos', max: 36 },  // contador con anillo
  { label: 'Metals', num: 104, tags: ['Express'] },   // casilla con número y etiquetas
] }
```

- **Los identificadores salen del texto.** Una casilla se guarda como `<id de sección>:<texto en minúsculas con guiones>`; un contador como `n:<c>`; con `num`, como ese número. Cambiar el texto de una casilla, el `id` de la sección o el `c` de un contador **pierde lo marcado**. Para corregir un texto sin perder progreso, fija el identificador: `{ id: 'equipo:espada-maestra', label: 'Texto nuevo' }`.
- El `c` de los contadores es único por juego, no por sección.
- `map: true` en un contador: lo cuenta el mapa vinculado (ver «Vincular mapa y lista»); en la lista se ve el valor y un enlace al mapa, sin botones.
- `from: ['id-sección', …]` en un contador: cuenta las casillas marcadas de esas secciones (p. ej. «300 acrobacias» sobre las listas de saltos, puentes…). No se cambia a mano.

### Listas completas

Las listas son **completas**: todo lo que tenga nombre (misiones por capítulo o región, secundarias, coleccionables, trofeos…), no solo lo del 100 %. Lo que cuenta para el 100 % o un trofeo se indica en una nota o en un grupo «100 % · …».

Lo que ya está en el mapa no se escribe a mano: `Tracker.fromMap(data, specs)` crea las secciones a partir de los marcadores de `guides/mapdata/<mapa>/map.json` (servido en `/guias/mapdata/<mapa>/map.json`), una casilla por marcador con id `m:<id del marcador>`:

```js
sections: async () => {
  const [shrines, quests] = await Tracker.fromMap('/guias/mapdata/botw/', [
    { id: 'santuarios', title: T('Santuarios', 'Shrines'), cats: ['santuarios'], group: (m, near) => near(m, 'torres')?.n },   // subtítulo por región
    { id: 'secundarias', title: T('Misiones secundarias', 'Side quests'), filter: (m) => m.c === 'secundarias' && !m.t?.length },
  ]);
  return [{ group: T('Mapa', 'Map'), id: 'mapa-g', sections: [shrines, quests] }];
}
```

Cada spec admite `cats` o `filter`, y opcionalmente `label(m, cat)`, `group(m, near)` (subtítulo; `near(m, catId)` da el marcador más cercano de esa categoría), `order` (subtítulos en ese orden), `sort` y `extra(m)` (p. ej. `{ tags }`). El mapa vincula esas categorías con `(m) => LISTADOS.has(m.c) ? 'm:' + m.id : …`.

### Secciones principales (grupos)

Un elemento del array de secciones puede agrupar varias bajo un encabezado plegable con su propio progreso, como los grupos del panel del mapa:

```js
{ group: 'Coleccionables', id: 'colec', note: 'opcional', sections: [ { id: 'skulltulas', … }, { id: 'botellas', … } ] }
```

- Se pueden mezclar secciones sueltas y grupos. Los `id` de las secciones no cambian por estar en un grupo (lo marcado se conserva al agruparlas).
- El plegado del grupo se guarda en `closed` como `<juego>:@<id del grupo>`. «Ir a…» los muestra como `optgroup`; al buscar se ocultan los grupos sin resultados.
- `num` activa lo del buscador de Death Stranding: al escribir dígitos filtra por número y Enter marca el número exacto.
- `done: true` deja la casilla marcada la primera vez que se abre el juego.
- Colores de etiqueta disponibles en `tagClass`: `t-amber`, `t-red`, `t-blue`, `t-cyan`, `t-purple`, `t-teal`, `t-green`.

### Idiomas

Con `langs: ['en', 'es']` aparece un selector EN/ES en la barra superior y cualquier texto (título, nombre de juego o panel, sección, nota, elemento, subtítulo, etiqueta, notas) puede ser un objeto por idioma:

```js
{ id: 'collectibles', title: { en: 'Collectibles', es: 'Coleccionables' }, items: [
  { en: 'A Test of Faith', es: 'Prueba de fe' },                                  // casilla
  { h: { en: 'Legendary fish', es: 'Peces legendarios' } },                       // subtítulo
  { c: 'bones', label: { en: 'Dinosaur bones', es: 'Huesos de dinosaurio' }, max: 30 },
] }
```

- **Usa los nombres oficiales de cada versión del juego**, no traducciones literales: el juego en español a menudo llama a las cosas de otra forma («Gambler» es «Tahúr», «A Test of Faith» es «Prueba de fe»). Búscalos en guías en español del juego.
- Los identificadores salen del **primer idioma** de `langs`: cambiar de idioma no pierde nada, pero corregir un texto de ese idioma sí (fija `id` para evitarlo). Pon `id` explícito a las secciones.
- La interfaz de la plantilla (filtros, temporizador, avisos) también se traduce. Idiomas disponibles: los de `UI` en `guides/static/tracker.js` (`es`, `en`); para otro, añade ahí sus textos.
- El buscador busca en todos los idiomas a la vez.
- El idioma es uno por guía, el mismo en la lista y en el mapa: se guarda en el navegador (`guia-<guía>-lang`) y, además, en el servidor (`lang`), que vale para otros dispositivos mientras el navegador no tenga uno.

### Cosas propias de una página

El estilo es común, pero cada página puede añadir lo suyo sin tocar la plantilla:

- **Contenido propio**: `extra(el, api)` recibe un `<div>` vacío entre los filtros y las secciones cada vez que se carga un juego. También puede ir dentro de un juego (`games[i].extra`).
- **Estilos propios**: un `<style>` en la página, después de los `<link>`. Usa las variables de `page.css` (`--accent`, `--panel`, `--card`, `--line`, `--muted`…), no colores sueltos.
- **`api`**: `game`, `state` (`{checks, counts}` del juego activo), `sections`, `isDone(item)`, `toggle(id)`, `setCheck(id, bool)`, `setCount(id, n)`, `setQuery(texto)`, `refresh()`, `save()`.

Si algo debe cambiar en **todas** las páginas (temporizador, barra, filtros), se cambia en `guides/static/tracker.js` / `tracker.css`, no en cada página.

## Datos guardados

`/var/lib/projectai/guides/<store>.json` en el VPS (entra en la copia diaria):

```json
{ "<juego>": { "checks": { "<id>": true }, "counts": { "n:<c>": 14 } },
  "closed": ["<juego>:<sección>"], "seen": ["<juego>:<panel>"], "filter": "all", "lang": "en", "updated": "…" }
```

Un juego o panel que se abre por primera vez sin nada guardado sale con todas las secciones plegadas; `seen` recuerda cuáles ya se han abierto para no volver a plegarlas.

Si una página existente cambia de `store` o de formato, usa `migrate` para traer lo antiguo en lugar de editar los archivos del VPS (así lo hacen Zelda, desde `ocarina-100`, y Death Stranding, desde `ds-orders`).

## Probar

El progreso real está en el VPS: no se toca. Se prueba con el hub de KobaNet en local, con una copia de los datos del VPS en `hub/.dev` (ver la memoria del proyecto) y los mapas de `guides/mapdata`:

```
cd hub
HUB_DEV=1 HUB_DATA=./.dev HUB_PORT=4100 MAPS_DIR=../guides/mapdata node src/server.ts
```

Y se abre `http://127.0.0.1:4100/guias/<guía>/`. No uses el puerto del hub real (4000) ni pares nada en el VPS.

## Mapas interactivos (otra plantilla)

Para mapas con marcadores (estilo Map Genie) se usa `guides/static/map.js` + `map.css` con Leaflet en `guides/static/leaflet/`. Reutiliza la barra superior de `tracker.js` (`window.KobaUI`: inicio, modos, guardado, idioma y temporizador), así que la página carga también `tracker.js` y `tracker.css`. Ejemplo: `guides/pages/zelda/mapa/index.html`.

```js
KobaMap.init({ store: 'zelda-mapa', title: 'Zelda', langs: ['es', 'en'] /* opcional */,
  modes: [{ id: 'list', name: 'Lista', href: '/guias/zelda/' }, { id: 'map', name: 'Mapa', href: '/guias/zelda/mapa/' }],
  games: [{ id: 'oot', name: 'Ocarina of Time', short: 'OoT' },            // sin data: aviso «todavía no hay mapa»
          { id: 'botw', name: 'Breath of the Wild', short: 'BotW', data: '/guias/mapdata/botw/' }] });
```

- **Modos Lista / Mapa**: pon el mismo `modes` en la checklist (`Tracker.init`) y en el mapa. El cambio de modo lleva `?game=<id>`, así que los `id` de juego deben coincidir en las dos páginas. **El mapa va siempre en `/guias/<guía>/mapa/`**: el hub manda a la guía al último modo usado (Lista o Mapa) antes de pintarla, y cuenta con esa ruta (`hub/src/guides.ts`).
- `map.json` va en el repo, en `guides/mapdata/<mapa>/`. Teselas, iconos y fotos **no**: van empaquetados en un `pack.sqlite` por mapa (`guides/tools/pack_maps.py`), que en el VPS está en `/var/lib/projectai-maps/<mapa>/` y se sube con `scripts/mapas-al-vps.ps1`. El hub sirve todo en `/guias/mapdata/<mapa>/`. El formato de `map.json` está descrito al principio de `guides/static/map.js`.
- Se generan con los importadores de `guides/tools/` (p. ej. `uv run guides/tools/import_zeldadungeon.py`; con `--src <clon> --no-tiles` solo rehace `map.json`). Todo el proceso, en `docs/GUIAS.md`. Las categorías y sus nombres en español e inglés están en el script: para cambiarlos, edita el script y reimporta.
- Lo encontrado se guarda en `/guias/api/store/<store>` como `{ <juego>: { done: { <id>: 1 }, vis, tags } }`.
- Al final del panel hay un botón «Reiniciar progreso» que, tras confirmar, desmarca todo lo encontrado del juego activo (y lo vinculado en la lista).
- Al pulsar Lista/Mapa o Inicio con algo sin guardar, las dos plantillas guardan antes de irse.

### Vincular mapa y lista

Para que marcar algo en el mapa lo marque en la lista y al revés, el mapa declara `links` con una función por juego que da, para cada marcador, el id de su casilla en la lista (o `null` si no está vinculado):

```js
links: { store: 'death-stranding',   // store de la lista
  games: { ds1: (m) => m.c === 'memory_chip' && /#(\d+)/.exec(m.n || '')?.[1] } }   // «Memory Chip #N» = casilla N
```

- La función puede devolver también un contador de la lista (`'n:skulltulas'`): su valor es cuántos marcadores con ese id están encontrados. Ahí manda el mapa, y en la lista el contador lleva `map: true`. Ejemplo con tabla por nombre de marcador y contadores por categoría: `guides/pages/zelda/mapa/index.html` (OoT).
- Para casillas, la lista no necesita nada: manda ella. El mapa lee sus casillas al cargar y al volver a la pestaña, y al marcar un marcador vinculado escribe en la lista (y marca igual los demás marcadores que apunten a la misma casilla).
- La primera vez se juntan los dos lados: lo ya encontrado en el mapa se marca en la lista (`linked: 1` en el juego del mapa recuerda que ya se hizo).
- **Si cambias qué marcadores van a casillas** (p. ej. un contador pasa a casillas con `fromMap`), sube `links.version` (2, 3…): se vuelven a juntar los dos lados (solo añade). Si no, el mapa desmarcaría lo que la lista todavía no tiene.
- El id de casilla es el que guarda la lista: el `num` si lo tiene, o `<sección>:<texto>` (ver «Secciones y elementos»). Comprueba con un script que todos los marcadores casan antes de darlo por bueno.
- Cada juego vincula lo que quiera; un juego sin función en `games` no se vincula.
