# K-Radar

El servidor de K-Radar (la app para ver a tus amigos en un radar y recibir un aviso cuando están cerca) y la descarga
de su app de Android. El programa está en su propio repo, **K-Radar** (`server/` y `app/`); aquí solo lo que lo rodea
en el VPS.

| Qué | Dónde |
|---|---|
| API (sin Authelia: la app lleva su propio token) | `https://radar.<dominio>/` → `127.0.0.1:4020` |
| La app para descargar, y sus actualizaciones | `https://radar.<dominio>/app/` → `/var/www/k-radar` |
| Enlaces de invitación (abren la app si está instalada; si no, la página de descarga con el código) | `https://radar.<dominio>/i/<código>`; la verificación de Android en `/.well-known/assetlinks.json` (lo escribe `app\compilar.ps1 -Publicar` con la huella de la firma) |
| Programa | `/opt/k-radar` (con su `.venv`), servicio `k-radar` (`openrc/k-radar`), usuario `kradar` |
| Datos | `/var/lib/k-radar/k-radar.db` (SQLite) |
| Ajustes | `/etc/k-radar/k-radar.conf` (`KRADAR_*`; entre ellos el secreto de registro) |
| Registro | `/var/log/k-radar.log` (sin coordenadas) |
| Avisos a los móviles (push) | ntfy en `127.0.0.1:4025`, publicado en `https://radar.<dominio>/push/`; `/etc/ntfy/server.yml` (`config/ntfy/`), usuarios en `/var/lib/ntfy/user.db` |

Se activa con `RADAR=yes` en `projectai.conf`. DNS: un registro para `radar` (o el comodín `*`).

## Qué pone cada uno

- **`install.sh`** (con `RADAR=yes`): `uv`, el usuario `kradar`, las carpetas, el servicio, el bloque de Caddy, la
  página de descarga (`config/k-radar/`) y, la primera vez, `/etc/k-radar/k-radar.conf` con un secreto de registro
  aleatorio.
- **K-Radar, `server\desplegar.ps1`** (desde el PC): pasa los tests, sube el código a `/opt/k-radar`, instala sus
  paquetes con `uv sync` y reinicia el servicio.
- **K-Radar, `app\compilar.ps1 -Publicar`** (desde el PC): compila el APK y deja `K-Radar.apk` y `version.json` en
  `/var/www/k-radar`. La app instalada mira `version.json` al abrirse (como mucho cada 6 h, o con «Buscar» en Ajustes)
  y, si hay una versión mayor, ofrece **Actualizar**: la descarga y Android pide confirmar.

## ntfy

Cada móvil mantiene una conexión abierta con ntfy (dentro del servicio de la app) y escucha su propio tema, `kr-…`
(aleatorio, lo da `/register`). Por ahí le llegan «manda tu posición ahora», «alguien tiene el radar abierto» y los
avisos de cercanía. Todo cerrado por defecto (`deny-all`), sin web ni registro; dos usuarios:

| Usuario | Permiso | Su token |
|---|---|---|
| `kradar-server` | escribir en `kr-*` | `KRADAR_NTFY_TOKEN` en `/etc/k-radar/k-radar.conf` |
| `kradar-app` | leer `kr-*` | `KRADAR_NTFY_APP_TOKEN`: K-Radar se lo da a cada móvil registrado (`GET /push`) |

Los temas no se pueden adivinar, y un móvil solo conoce el suyo. `doas ntfy user list` enseña los permisos.

## El primer móvil

Nadie puede registrarse sin un código de invitación de alguien que ya esté dentro. El primero entra con el secreto de
registro, escrito en el campo del código:

```sh
doas sed -n 's/^KRADAR_REGISTER_SECRET=//p' /etc/k-radar/k-radar.conf
```

Para cambiarlo, edita ese archivo y `doas rc-service k-radar restart`. Vacío: solo se entra con invitación.

## Administración

`https://radar.tudominio.net/admin`, con tu usuario de Authelia: todos los usuarios de K-Radar (revocar una cuenta,
cambiarle el nombre), todos los grupos (sacar a alguien, borrarlo) y los códigos de invitación pendientes (anularlos).
Lo demás de `radar.` sigue sin Authelia (la app usa su propio token).

## El GPS del coche

K-Radar puede enseñarle a su dueño un GPS TK-Star (el del coche) como una persona más, y avisarle por la app y por
Telegram si el coche se mueve sin él (K-Radar.md, fase 8). Se activa añadiendo a mano a `/etc/k-radar/k-radar.conf`
(no lo pregunta `install.sh`: son los datos del GPS) y reiniciando con `doas rc-service k-radar restart`:

```sh
KRADAR_TKSTAR_USER=…      # el usuario (número del dispositivo) de la app TKSTAR
KRADAR_TKSTAR_PASS=…
KRADAR_TKSTAR_OWNER=1     # id del dueño en K-Radar: doas sqlite3 /var/lib/k-radar/k-radar.db 'select id, name from users'
```

El aviso por Telegram usa `KRADAR_TELEGRAM_CMD` (lo pone `install.sh`) y la regla `/etc/doas.d/k-radar.conf`, que deja
a `kradar` ejecutar `projectai-telegram` y nada más. Lo que lee del GPS sale en `/var/log/k-radar.log` («car fix …»).

## Copias

`projectai-backup` guarda `/etc/k-radar`, `/var/lib/k-radar` (la base de datos con `.backup`, coherente aunque el
servicio esté en marcha) y los usuarios de ntfy (`/var/lib/ntfy/user.db`). La base solo tiene usuarios, parejas y la última posición de cada uno: no hay historial.

## Si algo falla

| Qué pasa | Qué mirar |
|---|---|
| `radar.<dominio>` da 502 | `doas rc-service k-radar status` y `doas tail /var/log/k-radar.log` |
| No arranca: «K-Radar no está en /opt/k-radar» | Falta subirlo: `server\desplegar.ps1` en el repo K-Radar |
| La app no ve la versión nueva | `https://radar.<dominio>/app/version.json`: su `code` tiene que ser mayor que el instalado |
| Android no instala la actualización | El APK tiene que estar firmado con la misma clave (K-Radar `app\keystore\`, en Vaultwarden) |
