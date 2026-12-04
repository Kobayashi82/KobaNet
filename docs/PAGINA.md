# La página de KobaNet

`https://tudominio.net`, después de entrar con tu usuario de Authelia.

## Qué se ve

- **Arriba a la izquierda, el PC y la Raspberry**, con un punto de color: verde si está encendido o conectado, rojo
  si está apagado o desconectado, amarillo si hay algo raro (por ejemplo, el PC encendido pero sin K-Desktop) y
  dorado parpadeante mientras se enciende. Pasando el ratón se ve el detalle. Con el PC apagado aparece el botón
  **Encender**.
- **Las baldosas**, una por servicio. Las que no tienen categoría van arriba; después, cada categoría con su título.
  Una baldosa con **borde rojo** está caída (el servicio no responde, o está en el PC y el PC está apagado).
- **El buscador.** Escribir en cualquier parte de la página ya busca; **Enter** abre el primer resultado y **Esc**
  borra.
- Si se pierde la conexión con el VPS, sale un aviso rojo encima del título hasta que vuelve.

Pulsar una baldosa abre su web. Si el servicio está cerrado o el PC apagado, en vez de eso sale un menú con lo que se
puede hacer (encender el PC, abrir el programa…). El mismo menú sale con **clic derecho**, o **dejando pulsado** en el
móvil.

## Modo edición (el lápiz)

Con el lápiz de arriba a la derecha las baldosas tiemblan y puedes:

- **Editar** un servicio pulsando su baldosa, o **añadir** uno con «Añadir servicio».
- **Moverlos** arrastrándolos, también de una categoría a otra.
- **Renombrar una categoría** pulsando su nombre, y **ordenarlas** con sus flechas. Las categorías se crean al
  escribir una nueva en el editor de un servicio.
- Usar las herramientas de la esquina: **Accesos** (la llave: K-Desktop, los móviles con K-Mail y los navegadores con
  la extensión, ver [CORREO](CORREO.md)), **Encender desde K-Desktop** (los datos para su opción de encender por URL)
  y **Recargar Caddy**.

Se sale con «Hecho», con **Esc** o pulsando fuera de las baldosas.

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

1. **Lápiz → Añadir K-Desktop.** Queda en `tudominio.net/kdesktop/`, **sin Authelia** (K-Desktop tiene su propio
   emparejamiento, y con Authelia su app de Android no podría entrar).
2. En K-Desktop, **Ajustes → Web**: activa el acceso desde Internet con la dirección `https://tudominio.net/kdesktop/`.
3. **Lápiz → Encender desde K-Desktop:** copia esos datos en la opción «Encender mediante URL» de K-Desktop. Así su
   app enciende el PC desde fuera de casa.
4. **Lápiz → Accesos (la llave) → K-Desktop → Emparejar**, con el código de *Ajustes → Web*. Con esto la página puede abrir y cerrar
   programas del PC.

Para **abrir y cerrar un programa** desde su baldosa, crea en K-Desktop los comandos de abrir y cerrar, y en el editor
del servicio elige cuál es cuál. Entonces el menú de la baldosa ofrece:

- **Abrir programa** y **Cerrar programa**: la baldosa dice «Abriendo…» o «Cerrando…» hasta que el servicio responde
  o deja de responder.
- **Encender y abrir**, con el PC apagado: lo enciende, espera a K-Desktop y abre el programa. Si Windows se queda en
  la pantalla de inicio de sesión, te avisa.

## Si algo falla

| Síntoma | Qué hacer |
|---|---|
| Una baldosa en rojo con el servicio funcionando | Comprueba el puerto y la máquina en el editor. Desde el VPS: `curl -I http://10.0.0.2:PUERTO`. |
| El subdominio da error de certificado | Falta el DNS comodín `*.tudominio.net`, o Caddy aún no ha sacado el certificado (espera un minuto). |
| Por ruta, la app carga en blanco o sin estilos | La app no admite ruta base: cámbialo a subdominio. |
| Encender no hace nada | Mira que la Raspberry salga en verde y revisa el Wake-on-LAN del PC ([RASPBERRY](RASPBERRY.md)). |
| «Abrir programa» no aparece | El servicio no tiene comandos de K-Desktop elegidos, o el hub no está emparejado. |
