# La página de KobaNet

`https://tudominio.net`, después de entrar con tu usuario de Authelia.

## Qué se ve

- **El inicio:** su portada, el **buscador**, los **fijados**, las tarjetas **sin sección** y las **secciones**
  como tarjetas grandes con su imagen.
- **Cada sección es una página** (se entra desde su tarjeta): su portada y sus tarjetas, repartidas en categorías.
  Arriba, junto al nombre, dónde estás: un botón para volver y el camino («› Juegos», o «● Juegos › GTA VI» en una
  página abierta dentro, donde la sección, con su color, lleva a ella).
- **Las tarjetas:** su imagen (o, sin imagen, su icono sobre su propio color), el nombre y una línea. Una tarjeta en
  gris con «Apagado» está caída (el servicio no responde, o está en el PC y el PC está apagado).
- **Arriba a la derecha:**
  - el **PC**, de color según el PC y la Raspberry: **verde** los dos encendidos, **amarillo** el PC encendido y la
    Raspberry no, **rojo** los dos apagados, **normal** el PC apagado y la Raspberry lista para encenderlo (dorado
    mientras se enciende). Su menú: **PC | Raspberry** con su luz (el detalle, pasando el ratón), **K-Desktop** (abre
    su página, por la red de casa o por el dominio como lo demás) y **Encender** (por la Raspberry) o, encendido,
    **Apagar** y **Reiniciar** (por K-Desktop: hace falta el hub emparejado y, en K-Desktop, *Ajustes → Web*,
    permitir apagar desde la web);
  - **Local / Remote** (ver abajo), el **lápiz** y la **rueda** de ajustes.
- **Tus textos en dos idiomas:** en el editor de una tarjeta, su nombre, su descripción, su sección y su categoría
  **en inglés** (los de la sección y la categoría son de ellas: cambiarlos en una tarjeta vale para todas); en el de
  una sección, su nombre, su línea y sus categorías. Con la página en inglés se ven esos (vacíos, los de siempre).
- Si se pierde la conexión con el VPS, sale un aviso rojo arriba hasta que vuelve.

Pulsar una tarjeta abre su web en una pestaña nueva, o **dentro de KobaNet** si tiene marcado «Abrir dentro de
KobaNet» (las guías de juegos, por ejemplo). Si el servicio está cerrado o el PC apagado, sale un menú con lo que se
puede hacer (encender el PC, abrir el programa…). El mismo menú sale con **clic derecho**, o **dejando pulsado** en el
móvil, y desde él se **fija** una tarjeta en el inicio.

**Buscar:** la **lupa** de arriba, **/** o empezar a escribir en cualquier página abre un cuadro con lo que coincide, de
todas las secciones; **↑ ↓** eligen, **Enter** abre y **Esc** cierra.

## Local o remoto

Desde casa, los servicios del PC se abren **por la red de casa** (`http://192.168.1.150:puerto`), sin pasar por el
VPS. KobaNet lo sabe solo: si entras desde la misma IP pública desde la que se conecta el PC por WireGuard, estás en
casa (`projectai-homeip` la apunta cada minuto). El botón **Local / Remote** de arriba dice cuál toca (en **Auto**, el punto: verde
Local, azul Remote); pulsándolo se elige **Auto**, **Local** o **Remote** (en ese navegador).

- La IP del PC en casa es `PC_LAN` en `/etc/projectai/projectai.conf`. Vacía, todo se abre siempre por el dominio.
- Un enlace a una página de un servicio del PC (`jellyfin.tudominio.net/web/`) también se abre desde el PC.
- Para cualquier otro, en el editor: **Dirección desde casa**.
- Lo que se abre **dentro de KobaNet** va siempre por el dominio: una página `https` no puede meter otra `http`.

## Modo edición (el lápiz)

Con el lápiz las tarjetas tiemblan y puedes:

- **Editar** una tarjeta pulsándola (o su lápiz), o **añadir** una con «Añadir».
- **Moverlas** arrastrándolas, también de una categoría a otra. Igual con los fijados y las secciones del inicio.
- En una sección: **renombrar una categoría** pulsando su nombre, **ordenarlas** con sus flechas, quitarlas con la X
  (sus tarjetas se quedan) y crear otras con **Nueva categoría**.
- **Editar una sección** (nombre, línea, color e imagen) con su lápiz o con «Editar sección» en su portada. En el
  inicio: **Nueva sección** e **Imagen de portada**.

Se sale con **Hecho** o con **Esc**.

## Imágenes

En el editor de una tarjeta o de una sección, **Elegir imagen**:

- **Buscar en IGDB** (juegos): usa las claves de K-Log, así que hace falta K-Log con IGDB configurado. Salen sus
  imágenes panorámicas y sus carátulas.
- **Desde el PC** (o pegarla con Ctrl+V) o **desde una dirección**. Se guardan en el VPS; las grandes se reducen a
  1600 px de ancho en JPG (también las de una dirección o de IGDB).
- **Sin imagen:** la tarjeta lleva su icono sobre su propio color; la sección, un mosaico con sus iconos.

## Ajustes (la rueda)

Un solo panel: la lista a la izquierda y lo elegido a la derecha.

- **Estado:** cómo está el VPS (lo que falle, disco, memoria, las copias del VPS y del PC, los servicios) y los datos
  móviles de Orange (lo que queda, lo de hoy, la previsión y un gráfico por días). Es lo mismo que enseña la
  extensión: el hub se lo pide a `projectai-mailapi` por su socket interno. Si algo necesita que lo mires (un
  problema, una copia vieja, el disco casi lleno, los datos casi gastados o a punto de acabarse a este ritmo), la
  rueda lleva un punto ámbar (o rojo); se comprueba cada 5 minutos.
- **Conexión:** Auto, Local o Remote.
- **Accesos:** K-Desktop, los móviles con K-Mail y los navegadores con la extensión (ver [CORREO](CORREO.md)).
- **Encender desde fuera:** los datos para la opción «Encender mediante URL» de K-Desktop.
- **Servicios:** exportar e importar los servicios, y recargar Caddy.
- **Idioma.**

## Añadir un servicio

En el editor eliges **qué es**:

- **Servicio:** una web de una de tus máquinas (el PC, la Raspberry u otra dirección) que KobaNet publica con HTTPS.
  Pones el puerto y cómo se entra:
  - **Subdominio** (`jellyfin.tudominio.net`): funciona con cualquier app. Necesita el DNS comodín `*.tudominio.net`.
    Puede tener varias partes (`gitea.pc.tudominio.net`), pero entonces el comodín no lo cubre: hace falta un registro
    DNS para ese nombre (o `*.pc.tudominio.net`, que vale para todos los que acaben en `.pc`).
  - **Ruta** (`tudominio.net/jellyfin/`): solo con apps que admiten una ruta base (Navidrome, Jellyfin,
    qBittorrent, K-Desktop…). Si la app no la admite, sus páginas no cargan bien: usa subdominio.
- **Enlace:** solo una baldosa que abre una web, con su estado. Es lo que hay que usar para Gitea, Vaultwarden, el
  correo, FileBrowser o webs de fuera: ya tienen su propia configuración en el VPS, y como servicio chocarían con ella
  (por eso `gitea`, `vault`, `mail` y `drive` están reservados).

Cada servicio va detrás de Authelia salvo que lo desactives. Lo que va sin Authelia (un servicio sin login, sus rutas
abiertas y los WebSockets sin Authelia) llega siempre **sin las cabeceras `Remote-User`, `Remote-Groups`,
`Remote-Name` y `Remote-Email`**: solo Authelia puede ponerlas, y así una aplicación que se fía de ellas (el Buzón,
FileBrowser) no se cree a quien se las invente. El **icono** se busca solo (el de la web del servicio),
o puedes subir uno o dar su dirección.

### Servicios con necesidades especiales

En **Opciones avanzadas** del editor:

| Servicio | Qué necesita | Qué marcar |
|---|---|---|
| ComfyUI | Progreso en directo | **WebSockets sin Authelia**, **Sin búfer**, y la ruta `/assets/*` sin Authelia |
| qBittorrent | Abrirse dentro de KobaNet (si no, sale sin paneles) | El bloque de Caddy a mano: ver debajo |
| Navidrome | Que entren sus apps del móvil | La ruta `/rest/*` sin Authelia |
| Sunshine | Usa HTTPS con su propio certificado | **El servicio usa HTTPS** |
| llama-swap, mcpo, kokoro | Su página empieza en otra ruta | **Ruta de inicio**: `/ui/`, `/docs/`, `/web/` |

**qBittorrent dentro de KobaNet.** Su página busca sus ajustes en `window.parent`; dentro del marco, ese padre es
KobaNet (otro dominio), el navegador no la deja y el arranque se corta: se ven los menús, pero no los paneles. En su
editor, con el bloque de Caddy a mano, añade al final de lo que ya propone:

```caddy
@marco {
	path /scripts/color-scheme.js
	not query original=1
}
header @marco Content-Type "text/javascript; charset=utf-8"
header @marco Cache-Control "no-cache"
respond @marco `(() => { let ok; try { ok = !!window.parent.qBittorrent } catch { ok = false } if (!ok) window.parent = window; const x = new XMLHttpRequest(); x.open('GET', document.currentScript.src + '&original=1', false); x.send(); const s = document.createElement('script'); s.textContent = x.responseText; document.head.append(s) })()` 200
```

Se pone a sí mismo de padre antes de cargar su `color-scheme.js`, que es el primero que lo usa. Si ya lo habías abierto dentro
antes de poner esto, el navegador guarda el script viejo hasta 12 horas y Ctrl+F5 en KobaNet no llega al marco. Para
vaciar esa caché una sola vez por navegador, añade también:

```caddy
@cache_vieja {
	path /
	not header Cookie *kn_marco=1*
}
header @cache_vieja Clear-Site-Data "\"cache\""
header @cache_vieja +Set-Cookie "kn_marco=1; Path=/; Max-Age=31536000; Secure; HttpOnly; SameSite=Lax"
```

Para cualquier otra cosa está **Caddy a mano**: escribes tú lo que va en el bloque de Caddy de ese servicio. Si Caddy
no lo acepta, no se guarda y ves el error.

## K-Desktop

1. **Lápiz → menú del PC → Añadir K-Desktop** (arriba a la derecha). Queda en `tudominio.net/kdesktop/`, **sin Authelia** (K-Desktop tiene
   su propio emparejamiento, y con Authelia su app de Android no podría entrar). No es una tarjeta: es el botón de
   arriba.
2. En K-Desktop, **Ajustes → Web**: activa el acceso desde Internet con la dirección `https://tudominio.net/kdesktop/`.
3. **Rueda → Encender desde fuera:** copia esos datos en la opción «Encender mediante URL» de K-Desktop. Así su
   app enciende el PC desde fuera de casa.
4. **Rueda → Accesos → K-Desktop → Emparejar**, con el código de *Ajustes → Web*. Con esto la página puede abrir y
   cerrar programas del PC.

Para **abrir y cerrar un programa** desde su tarjeta, crea en K-Desktop los comandos de abrir y cerrar, y en el editor
del servicio elige cuál es cuál. Entonces el menú de la tarjeta ofrece:

- **Abrir programa** y **Cerrar programa**: la tarjeta dice «Abriendo…» o «Cerrando…» hasta que el servicio responde
  o deja de responder.
- **Encender y abrir**, con el PC apagado: lo enciende, espera a K-Desktop y abre el programa. Si Windows se queda en
  la pantalla de inicio de sesión, te avisa.

## Si algo falla

| Síntoma | Qué hacer |
|---|---|
| Una tarjeta en gris con el servicio funcionando | Comprueba el puerto y la máquina en el editor. Desde el VPS: `curl -I http://10.0.0.2:PUERTO`. |
| El subdominio da error de certificado | Falta el DNS comodín `*.tudominio.net`, o Caddy aún no ha sacado el certificado (espera un minuto). |
| Por ruta, la app carga en blanco o sin estilos | La app no admite ruta base: cámbialo a subdominio. |
| Encender no hace nada | Mira que la Raspberry salga en verde y revisa el Wake-on-LAN del PC ([RASPBERRY](RASPBERRY.md)). |
| «Abrir programa» no aparece | El servicio no tiene comandos de K-Desktop elegidos, o el hub no está emparejado. |
| Desde casa dice «Fuera» | Mira que `PC_LAN` esté en `projectai.conf` y que `/var/lib/projectai-status/home-ip` tenga tu IP pública (`doas projectai-homeip`). |
| «Buscar en IGDB» da error | K-Log no está, o no tiene las claves de IGDB (en sus Ajustes). |
