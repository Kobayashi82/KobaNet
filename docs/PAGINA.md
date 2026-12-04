# La página de KobaNet

`https://tudominio.net`, después de entrar con tu usuario de Authelia.

## Qué se ve

- **El inicio:** una portada con la fecha, el **PC** y la **Raspberry** (verde encendido o conectado, rojo apagado o
  desconectado, amarillo si hay algo raro, dorado mientras se enciende; con el PC apagado sale **Encender**), el
  **buscador**, los **fijados**, las tarjetas **sin sección** y las **secciones** como tarjetas grandes con su imagen.
- **Cada sección es una página** (se entra desde su tarjeta): su portada y sus tarjetas, repartidas en categorías.
  Arriba a la izquierda, «‹» para volver.
- **Las tarjetas:** su imagen (o, sin imagen, su icono sobre su propio color), el nombre y una línea. Una tarjeta en
  gris con «Apagado» está caída (el servicio no responde, o está en el PC y el PC está apagado).
- **Arriba a la derecha:** el botón de **K-Desktop** (abrirlo, abrir y cerrar programas, encender el PC),
  **En casa / Fuera**, el **lápiz** y la **rueda** de ajustes.
- Si se pierde la conexión con el VPS, sale un aviso rojo arriba hasta que vuelve.

Pulsar una tarjeta abre su web en una pestaña nueva, o **dentro de KobaNet** si tiene marcado «Abrir dentro de
KobaNet» (las guías de KobaWeb, por ejemplo). Si el servicio está cerrado o el PC apagado, sale un menú con lo que se
puede hacer (encender el PC, abrir el programa…). El mismo menú sale con **clic derecho**, o **dejando pulsado** en el
móvil, y desde él se **fija** una tarjeta en el inicio.

Escribir en cualquier parte del inicio ya busca; **Enter** abre el primer resultado y **Esc** borra.

## En casa o fuera

Desde casa, los servicios del PC se abren **por la red de casa** (`http://192.168.1.150:puerto`), sin pasar por el
VPS. KobaNet lo sabe solo: si entras desde la misma IP pública desde la que se conecta el PC por WireGuard, estás en
casa (`projectai-homeip` la apunta cada minuto). La pastilla **En casa / Fuera** de arriba lo dice, y pulsándola se
cambia a mano en ese navegador; en **Ajustes** se vuelve a **Automático**.

- La IP del PC en casa es `PC_LAN` en `/etc/projectai/projectai.conf`. Vacía, todo se abre siempre por el dominio.
- Un enlace a una página de un servicio del PC (`kobaweb.tudominio.net/atomfall`) también se abre desde el PC.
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
- **Subir imagen** (o pegarla con Ctrl+V), o **pegar su dirección**.
- **Sin imagen:** la tarjeta lleva su icono sobre su propio color; la sección, un mosaico con sus iconos.

## Ajustes (la rueda)

**Accesos** (K-Desktop, los móviles con K-Mail y los navegadores con la extensión, ver [CORREO](CORREO.md)),
**Encender desde K-Desktop** (los datos para su opción de encender por URL), **Recargar Caddy**, **Exportar** e
**Importar** los servicios, **Abrir los servicios del PC** (automático, en casa o fuera) y el **idioma**.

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

Cada servicio va detrás de Authelia salvo que lo desactives. El **icono** se busca solo (el de la web del servicio),
o puedes subir uno o dar su dirección.

### Servicios con necesidades especiales

En **Opciones avanzadas** del editor:

| Servicio | Qué necesita | Qué marcar |
|---|---|---|
| ComfyUI | Progreso en directo | **WebSockets sin Authelia**, **Sin búfer**, y la ruta `/assets/*` sin Authelia |
| Navidrome | Que entren sus apps del móvil | La ruta `/rest/*` sin Authelia |
| Sunshine | Usa HTTPS con su propio certificado | **El servicio usa HTTPS** |
| llama-swap, mcpo, kokoro | Su página empieza en otra ruta | **Ruta de inicio**: `/ui/`, `/docs/`, `/web/` |

Para cualquier otra cosa está **Caddy a mano**: escribes tú lo que va en el bloque de Caddy de ese servicio. Si Caddy
no lo acepta, no se guarda y ves el error.

## K-Desktop

1. **Lápiz → K-Desktop** (arriba a la derecha). Queda en `tudominio.net/kdesktop/`, **sin Authelia** (K-Desktop tiene
   su propio emparejamiento, y con Authelia su app de Android no podría entrar). No es una tarjeta: es el botón de
   arriba.
2. En K-Desktop, **Ajustes → Web**: activa el acceso desde Internet con la dirección `https://tudominio.net/kdesktop/`.
3. **Rueda → Encender desde K-Desktop:** copia esos datos en la opción «Encender mediante URL» de K-Desktop. Así su
   app enciende el PC desde fuera de casa.
4. **Rueda → Accesos → K-Desktop → Emparejar**, con el código de *Ajustes → Web*. Con esto la página puede abrir y
   cerrar programas del PC.

Para **abrir y cerrar un programa** desde su tarjeta, crea en K-Desktop los comandos de abrir y cerrar, y en el editor
del servicio elige cuál es cuál. Entonces el menú de la tarjeta (y el botón de K-Desktop) ofrece:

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
