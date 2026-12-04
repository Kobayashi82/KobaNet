# FileBrowser: tus archivos

Una carpeta tuya en `https://drive.tudominio.net`, desde el navegador y con tu login de Authelia (no pide otro).

- **Disco propio de 1 GB:** si se llena, FileBrowser dice «no hay espacio» y el resto del VPS ni se entera. Es un
  archivo (`/var/lib/archivos.img`) que en el disco del VPS solo ocupa lo que hay dentro: crece al subir y, al borrar,
  devuelve ese sitio en el momento (está montado con `discard`).
- **Sin copia de seguridad, a propósito:** ocuparía hasta 1 GB por día. Si se pierde el VPS, se pierden estos
  archivos. Úsalo para pasar cosas entre equipos o para lo que también tengas en otro sitio.
- **El proyecto está abandonado** desde septiembre de 2026: no habrá más arreglos. Los fallos conocidos necesitan
  haber entrado en FileBrowser, y aquí antes está Authelia, así que el riesgo es bajo.

## 1. Instalarlo

- **DNS:** lo cubre el comodín `*.tudominio.net` (si no, un `CNAME` `drive` → `tudominio.net`).
- **Instalador:** pregunta 9. No pregunta nada más.
- **En la página:** añádelo como **Enlace** (`https://drive.tudominio.net`), no como servicio.

## Uso

- **Subir:** arrastra archivos o carpetas a la página, o usa el botón de subir.
- **Compartir:** el enlace que crea también pasa por Authelia, así que solo te sirve a ti en otro equipo, no para
  mandárselo a otra persona.

## Día a día

| Para | Haz |
|---|---|
| Cuánto espacio queda | `df -h /srv/archivos` |
| Reiniciar | `doas rc-service filebrowser restart` |
| Ver su registro | `doas tail -f /var/log/filebrowser.log` |

**Hacer el disco más grande** (por ejemplo, 1 GB más):

```sh
doas rc-service filebrowser stop
doas umount /srv/archivos
doas truncate -s +1G /var/lib/archivos.img
doas e2fsck -f /var/lib/archivos.img
doas resize2fs /var/lib/archivos.img
doas mount /srv/archivos && doas rc-service filebrowser start
```

Y pon el tamaño nuevo en `FILEBROWSER_MB` de `projectai.conf` (por ejemplo `2048`), para que un VPS nuevo lo cree
igual.

## Si algo falla

| Síntoma | Qué hacer |
|---|---|
| Error de certificado | Falta el DNS de `drive`, o Caddy aún no ha sacado el certificado (espera un minuto). |
| 502 Bad Gateway | FileBrowser está parado: `doas rc-service filebrowser restart` y mira su registro. |
| «No hay espacio» | El disco está lleno: borra algo o hazlo más grande. |
| No arranca: «No se pudo montar /srv/archivos» | `doas mount /srv/archivos` muestra el error. |
