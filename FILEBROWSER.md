# FileBrowser en el VPS (tus archivos)

Guía para tener una carpeta propia en `https://drive.tudominio.net`, a la que entras desde el navegador con el login
de Authelia, y para volver a montarla en otro VPS.

## Cómo funciona

```
Navegador ─► https://drive.tudominio.net ─► Caddy ─► Authelia (tu login) ─► FileBrowser 127.0.0.1:8086
                                                                                   │
                                                  /srv/archivos ◄── disco propio de 1 GB (/var/lib/archivos.img)
```

- **Authelia primero.** Sin su login no se llega a FileBrowser. Después, FileBrowser sabe quién eres por la cabecera
  `Remote-User` que pone Caddy (`auth.method=proxy`), así que no pide un segundo login. Caddy sustituye esa cabecera
  aunque alguien la mande falsificada, y FileBrowser solo escucha en `127.0.0.1`.
- **Tu usuario** (el primero de Authelia) es administrador. Si entrara otro usuario de Authelia, FileBrowser le
  crearía uno sin permisos de administrador.
- **Un disco propio**: `/var/lib/archivos.img`, un fichero de 1 GB formateado en ext4 y montado en `/srv/archivos`.
  Cuando se llena, FileBrowser dice «no hay espacio» y el resto del VPS (correo, contraseñas, Gitea) ni se entera.
  Ocupa su tamaño entero desde el principio.
- **Sin copia de seguridad, a propósito.** Lo que guardes aquí no va en la copia diaria ([COPIAS.md](COPIAS.md)):
  meterlo ocuparía hasta 1 GB por día. Si se pierde el VPS, se pierden estos archivos. Úsalo para lo que tengas
  también en otro sitio, o para pasar cosas entre equipos. Su configuración y usuarios sí van en la copia.
- Usa unos 20 MB de RAM.

## FileBrowser está archivado

El proyecto se archivó el **2026-09-01**: no habrá más versiones ni arreglos de seguridad. El instalador lo avisa.

- Los fallos conocidos que quedan sin arreglar necesitan **haber iniciado sesión** en FileBrowser, y aquí antes está
  Authelia: solo llegas tú. El riesgo real es bajo.
- Si apareciera un fallo grave nuevo, nadie lo arreglaría. Alternativas mantenidas: **copyparty** (se probó; su aspecto
  no convenció) y **FileBrowser Quantum** (un fork activo, pero pide más memoria).
- El FileBrowser del PC (2.63.2, sin login) no lo abras a internet.

## 1. DNS (Namecheap)

| Tipo | Host | Valor |
|---|---|---|
| `CNAME Record` | `drive` | `tudominio.net.` |

> En la página de ProjectAI, añádelo como **Enlace** (`https://drive.tudominio.net`), no como servicio: ya tiene su
> bloque en Caddy (`drive` está reservado).

## 2. El instalador

La pregunta 9: **¿Montar FileBrowser aquí?** Con «Sí» (`FILEBROWSER=yes` en `projectai.conf`), sin preguntar nada más:

- Crea el disco de `FILEBROWSER_MB` MB (1024 por defecto) si no existe, lo añade a `/etc/fstab` y lo monta.
- Descarga la última versión de FileBrowser de GitHub (`/usr/local/bin/filebrowser`) y comprueba su suma SHA-256.
- Escribe su configuración en su base de datos (`/var/lib/filebrowser/filebrowser.db`): escucha en
  `127.0.0.1:8086`, raíz `/srv/archivos`, login por `Remote-User`, sin ejecución de comandos, y tu usuario de
  administrador.
- Lo arranca como servicio (`filebrowser`, de `openrc/filebrowser`) y añade el bloque `drive.tudominio.net` a Caddy.

## Uso

- **Subir:** arrastra archivos o carpetas a la página, o el botón de subir.
- **Cerrar sesión:** el botón de salir lleva a la de Authelia.
- **Compartir:** el botón de compartir crea un enlace. Ojo: ese enlace también pasa por Authelia, así que solo sirve
  para ti en otro equipo, no para mandárselo a otra persona.

## Día a día

| Para | Haz |
|---|---|
| Ver el estado | `rc-service filebrowser status` |
| Reiniciar | `doas rc-service filebrowser restart` |
| Ver su registro | `doas tail -f /var/log/filebrowser.log` |
| Cuánto queda | `df -h /srv/archivos` |
| Cambiar un ajuste a mano | `doas rc-service filebrowser stop`, luego `doas -u filebrowser filebrowser --database /var/lib/filebrowser/filebrowser.db config set …`, y arrancarlo (con él en marcha la base de datos está bloqueada) |

## Cambiar el tamaño del disco

El disco se crea una vez. Para hacerlo **más grande** (por ejemplo, a 2 GB), con el servicio parado:

```sh
doas rc-service filebrowser stop
doas umount /srv/archivos
doas dd if=/dev/zero bs=1M count=1024 >> /var/lib/archivos.img   # añade 1 GB
doas e2fsck -f /var/lib/archivos.img
doas resize2fs /var/lib/archivos.img
doas mount /srv/archivos && doas rc-service filebrowser start
```

Y pon `FILEBROWSER_MB=2048` en `projectai.conf` (es lo que usará el instalador en un VPS nuevo). Hacerlo más pequeño
es delicado: mejor copiar los archivos fuera, borrar el `.img` y dejar que el instalador lo cree de nuevo.

## Si algo falla

| Síntoma | Causa y solución |
|---|---|
| Error de certificado | Falta el CNAME `drive`, o Caddy aún no ha pedido el certificado (espera un minuto). |
| 502 Bad Gateway | FileBrowser está parado: `doas rc-service filebrowser status` y su registro. |
| «No hay espacio» | El disco está lleno: `df -h /srv/archivos`. Borra o hazlo más grande (arriba). |
| No arranca: «No se pudo montar /srv/archivos» | `doas mount /srv/archivos` muestra el error. ¿Está la línea en `/etc/fstab`? |
| `config set` se queda colgado | FileBrowser está en marcha y tiene la base de datos bloqueada: páralo antes. |

## Lo aprendido

- FileBrowser avisa al arrancar de que el proyecto está archivado. Se probó copyparty como alternativa mantenida
  (funciona bien detrás de Authelia con `idp-h-usr: remote-user`, `xff-src`, `rproxy` y `http-only`), pero su aspecto
  no convenció y se quitó.
- La base de datos de FileBrowser (BoltDB) no se puede abrir desde la línea de comandos mientras el servicio está en
  marcha: el instalador lo para antes de configurarlo.
- Un disco en un fichero (`loop`) es la forma sencilla de poner un límite real de espacio a una carpeta.
