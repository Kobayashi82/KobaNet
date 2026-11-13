# Tus archivos en el VPS (copyparty o FileBrowser)

Guía para tener una carpeta propia en `https://drive.tudominio.net`, a la que entras desde el navegador con el login
de Authelia, y para cambiar de programa o rehacerla en otro VPS.

## Cómo funciona

```
Navegador ─► https://drive.tudominio.net ─► Caddy ─► Authelia (tu login) ─► copyparty o FileBrowser 127.0.0.1:8086
                                                                                      │
                                                     /srv/archivos ◄── disco propio de 1 GB (/var/lib/archivos.img)
```

- **Authelia primero.** Sin su login no se llega al programa. Después, el programa sabe quién eres por la cabecera
  `Remote-User` que pone Caddy, así que no pide un segundo login. Caddy sustituye esa cabecera aunque alguien la
  mande falsificada, y el programa solo la cree si viene de `127.0.0.1` (Caddy).
- **Solo tu usuario** (el primero de Authelia) tiene permisos, como administrador. Otro usuario de Authelia vería la
  página vacía.
- **Un disco propio**: `/var/lib/archivos.img`, un fichero de 1 GB formateado en ext4 y montado en `/srv/archivos`.
  Cuando se llena, el programa dice «no hay espacio» y el resto del VPS (correo, contraseñas, Gitea) ni se entera.
  Ocupa su tamaño entero desde el principio.
- **Sin copia de seguridad, a propósito.** Lo que guardes aquí no va en la copia diaria ([COPIAS.md](COPIAS.md)):
  meterlo ocuparía hasta 1 GB por día. Si se pierde el VPS, se pierden estos archivos. Úsalo para lo que tengas
  también en otro sitio, o para pasar cosas entre equipos.

## copyparty o FileBrowser

`DRIVE` en `projectai.conf` (pregunta 9 del instalador): `copyparty`, `filebrowser` o `no`.

| | copyparty | FileBrowser |
|---|---|---|
| Mantenido | **Sí** (versiones cada pocas semanas) | **No**: archivado el 2026-09-01, sin más arreglos de seguridad |
| RAM | ~45 MB | ~20 MB |
| Aspecto | Más técnico, muchas opciones (buscar, subir carpetas enteras, reanudar subidas) | El mismo que el del PC |
| Viene de | `copyparty.pyz` de GitHub, con el Python de Alpine | Un binario de GitHub (con suma SHA-256) |

Los dos usan el mismo disco, el mismo bloque de Caddy y el mismo puerto: **cambiar es cambiar `DRIVE` y volver a
ejecutar `doas ./install.sh`**. Para el que deja de usarse y arranca el otro; los archivos pasan a ser del nuevo.

> **FileBrowser, si lo eliges:** los fallos de seguridad que quedan sin arreglar necesitan haber iniciado sesión en
> él (y aquí antes está Authelia, así que solo llegas tú). El riesgo real es bajo, pero si aparece uno nuevo, nadie
> lo va a arreglar. El de tu PC (2.63.2, sin login) no lo abras a internet.

## 1. DNS (Namecheap)

| Tipo | Host | Valor |
|---|---|---|
| `CNAME Record` | `drive` | `tudominio.net.` |

> En la página de ProjectAI, añádelo como **Enlace** (`https://drive.tudominio.net`), no como servicio: ya tiene su
> bloque en Caddy (`drive` está reservado).

## 2. El instalador

La pregunta 9: **copyparty**, **FileBrowser** o **ninguno**. Después, sin preguntar nada más:

- Crea el disco de `DRIVE_MB` MB (1024 por defecto) si no existe, lo añade a `/etc/fstab` y lo monta.
- Descarga la última versión del programa elegido (copyparty: `/usr/local/lib/copyparty/copyparty.pyz`;
  FileBrowser: `/usr/local/bin/filebrowser`).
- Escribe su configuración: copyparty, `/etc/copyparty.conf` (de `config/copyparty/copyparty.conf`); FileBrowser, en
  su base de datos `/var/lib/filebrowser/filebrowser.db`, con tu usuario de administrador.
- Lo arranca como servicio (`copyparty` o `filebrowser`) y añade el bloque `drive.tudominio.net` a Caddy.

## Uso

- **Subir:** arrastra archivos o carpetas a la página. copyparty reanuda las subidas cortadas.
- **Cerrar sesión:** el botón de salir lleva a la de Authelia.
- copyparty en español: viene configurado (`lang: spa`); el engranaje de arriba cambia idioma y tema.
- Sin miniaturas de vídeo ni de audio (haría falta FFmpeg, que no se instala para no cargar el VPS).

## Día a día

| Para | Haz |
|---|---|
| Ver el estado | `rc-service copyparty status` (o `filebrowser`) |
| Reiniciar | `doas rc-service copyparty restart` |
| Ver su registro | `doas tail -f /var/log/copyparty.log` (o `filebrowser.log`) |
| Cuánto queda | `df -h /srv/archivos` |
| Actualizar | `doas ./install.sh` (descarga la versión nueva si la hay) |

## Cambiar el tamaño del disco

El disco se crea una vez. Para hacerlo **más grande** (por ejemplo, a 2 GB), con el servicio parado:

```sh
doas rc-service copyparty stop
doas umount /srv/archivos
doas dd if=/dev/zero bs=1M count=1024 >> /var/lib/archivos.img   # añade 1 GB
doas e2fsck -f /var/lib/archivos.img
doas resize2fs /var/lib/archivos.img
doas mount /srv/archivos && doas rc-service copyparty start
```

Y pon `DRIVE_MB=2048` en `projectai.conf` (es lo que usará el instalador en un VPS nuevo). Hacerlo más pequeño es
delicado: mejor copiar los archivos fuera, borrar el `.img` y dejar que el instalador lo cree de nuevo.

## Si algo falla

| Síntoma | Causa y solución |
|---|---|
| Error de certificado | Falta el CNAME `drive`, o Caddy aún no ha pedido el certificado (espera un minuto). |
| 502 Bad Gateway | El programa está parado: `doas rc-service copyparty status` y su registro. |
| La página sale vacía y sin permisos | Has entrado con otro usuario de Authelia: solo el primero (el dueño) tiene permisos. |
| «No hay espacio» | El disco está lleno: `df -h /srv/archivos`. Borra o hazlo más grande (arriba). |
| No arranca: «No se pudo montar /srv/archivos» | `doas mount /srv/archivos` muestra el error. ¿Está la línea en `/etc/fstab`? |

## Lo aprendido

- FileBrowser avisa al arrancar de que el proyecto está archivado. Se probó copyparty por eso, pero su aspecto no
  convenció: en este VPS se usa FileBrowser (`DRIVE=filebrowser`), con Authelia delante. Si algún día aparece un
  fallo grave sin arreglar, cambiar a copyparty es una línea;
  el instalador deja elegir entre los dos.
- copyparty, detrás de Caddy, necesita `http-only` (si no, intenta crear sus propios certificados) y `xff-src` +
  `rproxy` para creer a Caddy y ver la IP real.
- El paquete de copyparty de Alpine (en *testing*) era anterior a un arreglo de seguridad: se usa el de GitHub.
