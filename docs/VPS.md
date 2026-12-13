# Cómo está organizado el VPS

Un mapa de lo que hay en el VPS, dónde está cada cosa y cómo se conectan. Para instalarlo desde cero,
[INSTALAR](INSTALAR.md); para cada servicio, su guía.

## La idea en una frase

Un solo servidor pequeño (Alpine Linux, 1 núcleo, 2 GB de RAM, 10 GB de disco, en Clouding) donde **Caddy es la única
puerta web**: todo lo demás escucha solo dentro del propio VPS (`127.0.0.1`) y Caddy lo publica en su subdominio, con
HTTPS y, si toca, con Authelia delante. Lo único que no pasa por Caddy es el correo (maddy), SSH y WireGuard.

```
                         Internet
                            │
        ┌───────────────────┼────────────────────────────┬──────────────┬─────────────┐
        │ 80 / 443          │ 25 · 587 · 993             │ 22           │ 51820 (UDP) │
        ▼                   ▼                            ▼              ▼
  ┌───────────┐       ┌──────────┐                 ┌──────────┐   ┌─────────────┐
  │   Caddy   │       │  maddy   │                 │   sshd   │   │  WireGuard  │
  │ (HTTPS)   │       │ (correo) │                 │ (tu ssh) │   │ 10.0.0.1    │
  └─────┬─────┘       └──────────┘                 └──────────┘   └──────┬──────┘
        │ según el subdominio                                            │ túnel
        ▼                                                                ▼
  kobayashi82.net ──► Authelia ──► hub (página KobaNet)          PC 10.0.0.2
  auth.…          ──► Authelia (el inicio de sesión)              Raspberry 10.0.0.3
  mail.…          ──► SnappyMail · /api → API del correo · /app   móvil 10.0.0.4
  gitea.…         ──► Gitea
  vault.…         ──► Vaultwarden (su /admin, con Authelia)
  drive.…         ──► Authelia ──► FileBrowser
  log.…           ──► Authelia ──► K-Log (salvo /public y /sync)
  radar.…         ──► API de K-Radar (su propio token) · /app
  …y los servicios que añades en la página (los del PC y la Raspberry, por el túnel)
```

## Las piezas

Cada pieza es un **servicio de OpenRC** (el sistema de arranque de Alpine: `rc-service NOMBRE start|stop|restart|status`).
Los que se llaman `projectai-…` son nuestros; el nombre viene de cuando el proyecto se llamaba ProjectAI.

| Qué | Servicio | Escucha en | Usuario | Se ve en |
|---|---|---|---|---|
| **Caddy**: la puerta web, los certificados HTTPS | `projectai-caddy` | 80, 443 | caddy | — |
| **Authelia**: el inicio de sesión de la página y lo privado | `projectai-authelia` | 127.0.0.1:9091 | authelia | auth.kobayashi82.net |
| **Hub**: la página KobaNet (servicios, encender el PC, Accesos) | `projectai-hub` | 127.0.0.1:4000 | projectai | kobayashi82.net |
| **WireGuard**: el túnel con el PC, la Raspberry y el móvil | `projectai-wg` | 51820/UDP | — | — |
| **maddy**: el servidor de correo (recibe, guarda, envía por Brevo) | `maddy` | 25, 587, 993 | maddy | — |
| **API del correo**: para la extensión y K-Mail | `projectai-mailapi` | 127.0.0.1:4010 | maddy | mail.…/api |
| **Avisos de correo**: Telegram y K-Mail por cada correo nuevo | `projectai-mailwatch` | — | root | — |
| **SnappyMail**: el webmail (PHP) | `php-fpm84` | un socket | snappymail | mail.kobayashi82.net |
| **Gitea**: los repositorios (espejo del Gitea del PC) | `gitea` | 127.0.0.1:3000 | gitea | gitea.kobayashi82.net |
| **Vaultwarden**: las contraseñas | `vaultwarden` | 127.0.0.1:8222 | vaultwarden | vault.kobayashi82.net |
| **FileBrowser**: los archivos (disco de 1 GB aparte) | `filebrowser` | 127.0.0.1:8086 | filebrowser | drive.kobayashi82.net |
| **K-Log**: películas y juegos | `klog` | 127.0.0.1:4030 | klog | log.kobayashi82.net |
| **Buzón**: mensajes entre dos Claudes ([BUZON](BUZON.md)) | `buzon` | 127.0.0.1:4050 | buzon | kobayashi82.net/buzon/ |
| **Fitness share**: K-Fitness y Weight Tracker ([SHARE](SHARE.md)) | `fitness-share` | 127.0.0.1:4060 | fitshare | fitness.share.kobayashi82.net |
| **K-Radar**: el radar de amigos ([RADAR](RADAR.md)) | `k-radar` | 127.0.0.1:4020 | kradar | radar.kobayashi82.net |
| **ntfy**: los avisos a los móviles de K-Radar | `ntfy` | 127.0.0.1:4025 | ntfy | radar.kobayashi82.net/push |
| **Aviso al arrancar** (correo + Telegram tras cada reinicio) | `projectai-boot` | — | root | — |
| Defensa: **fail2ban** (banea IPs que fallan contraseñas) | `fail2ban` | — | root | — |
| Tareas programadas | `crond` | — | root | — |
| Memoria: **earlyoom** (cierra lo más gordo antes de que se cuelgue todo) | `earlyoom` | — | root | — |
| Reloj: **ntpd** (mantiene el reloj en hora: Authelia no arranca si va desfasado) | `ntpd` | — | root | — |

Cada servicio corre con **su propio usuario**: si uno tuviera un fallo de seguridad, solo podría tocar lo suyo.

## Dónde está cada cosa

| Carpeta | Qué hay |
|---|---|
| `/etc/projectai/` | **La configuración general.** `projectai.conf` (las respuestas del instalador: dominio, qué está activado…), `Caddyfile` (la base de Caddy), `authelia.yml`, y secretos: `notify.conf`, `telegram.*`, `fcm.json` (Firebase). Los `Caddyfile.antes-de-…` y `.bak-…` son copias de antes de cada cambio a mano. |
| `/etc/maddy/` | El correo: `maddy.conf`, `aliases`, `carpetas` (qué dirección va a qué carpeta), `relay.conf` (la clave de Brevo) y `mailapi.conf` (qué buzón enseña la API del correo). |
| `/opt/projectai/hub/` | El programa del hub (la página KobaNet): `src/` (el servidor) y `public/` (la página). |
| `/opt/klog/` | El programa de K-Log. |
| `/opt/k-radar/` | El programa de K-Radar (lo sube `radar\server\desplegar.ps1`); sus ajustes en `/etc/k-radar/`. |
| `/usr/local/sbin/projectai-*` | **Nuestros programas**: la API del correo, los avisos de correo, enviar avisos (`projectai-notify`, `projectai-telegram`), el reparto en carpetas… |
| `/usr/local/lib/projectai/` | Código compartido en Python: encontrar códigos y enlaces en un correo, enviar avisos por Firebase. |
| `/usr/local/bin/kobanet-token` | Los accesos del correo desde la consola (lo mismo que *Accesos* en la página). |
| `/var/lib/…` | **Los datos**, cada servicio en la suya: `maddy` (todos los correos), `projectai` (los servicios de la página, sus iconos), `projectai-mailapi` (móviles y navegadores con acceso), `gitea`, `vaultwarden`, `klog`, `authelia`, `snappymail`… |
| `/var/www/k-mail/` | La descarga de K-Mail (`mail.…/app`). |
| `/var/www/kobanet-extension/` | La descarga de la extensión de Chrome (`tudominio.net/extension`). |
| `/var/log/projectai/` | Los registros de nuestros servicios (hub, Caddy, Authelia, API del correo…). El resto, en `/var/log/messages`. |
| `/var/backups/projectai/` | Las copias diarias (las 3 últimas; el PC se baja una cada día). |
| `/etc/periodic/` | Las **tareas automáticas** (abajo). |
| `/etc/init.d/` | Cómo se arranca cada servicio (los scripts de OpenRC). |

## Las tareas automáticas

| Cuándo | Qué | Hace |
|---|---|---|
| Cada 15 min | `projectai-check` | Revisa servicios, disco, memoria y copias; arranca lo que esté parado; avisa por correo y Telegram solo si algo cambia ([AVISOS](AVISOS.md)). |
| Cada día, 02:00 | `projectai-backup` | La copia: configuración y bases de datos a `/var/backups/projectai` ([COPIAS](COPIAS.md)). |
| Cada día | `maddy-certs` | Pasa a maddy el certificado que Caddy renueva solo. |
| Sábados, 00:00 | `projectai-upgrade` | Actualiza Alpine y reinicia lo actualizado; si hay núcleo nuevo, reinicia el VPS. |
| Cada 15 s (servicio) | `projectai-mailwatch` | Mira si ha llegado correo y avisa. |
| Cada 15 min (servicio) | API del correo | Lee los datos del router de casa (Orange) por el túnel. |

## Cómo funciona una visita a la página

1. Abres `https://kobayashi82.net`. Llega a **Caddy** por el 443.
2. Caddy pregunta a **Authelia** si tienes sesión. Si no, te manda a `auth.kobayashi82.net` (tu usuario y contraseña).
3. Con sesión, Caddy pasa la petición al **hub** (`127.0.0.1:4000`) diciéndole quién eres.
4. El hub te da la página. Cuando añades un servicio en ella, el hub **reescribe la configuración de Caddy** (la base
   de `/etc/projectai/Caddyfile` más tus servicios, guardados en `/var/lib/projectai/services.json`) y se la carga en
   caliente, sin cortar nada.
5. Si el servicio está en el PC o la Raspberry, Caddy lo alcanza por **WireGuard** (`10.0.0.2`, `10.0.0.3`).

Por eso el `Caddyfile` es especial: lo que añades a mano va en la base, y el hub lo junta con lo suyo. Tras tocarlo:
*Recargar Caddy* en la página (modo edición) o `doas rc-service projectai-hub restart`.

## Cómo llega un correo

1. Alguien te escribe. Su servidor busca el **MX** de kobayashi82.net (Namecheap) → `mail.kobayashi82.net` → el VPS, puerto 25.
2. **maddy** lo recibe, comprueba que es para una dirección tuya (o un alias) y **lo reparte**: `projectai-mailfolders`
   mira a qué dirección iba y lo guarda en su carpeta (Koba, Victor, Gmail, Outlook…) según `/etc/maddy/carpetas`.
3. Queda en `/var/lib/maddy` (una base de datos con las carpetas y un archivo por correo).
4. **projectai-mailwatch** lo ve en unos segundos y avisa a **K-Mail** (por Firebase) y, si lo tienes activado en
   *Accesos*, también por **Telegram**.
5. Lo lees con quien quieras; todos miran la misma bandeja:
   - el **webmail** (SnappyMail, por IMAP),
   - la **extensión** del navegador y **K-Mail**, por la **API del correo** (`mail.…/api`, cada uno con su token),
   - cualquier programa de correo, por IMAP (993).
6. Para **enviar**, tu programa entrega a maddy por el 587, y maddy lo pasa a **Brevo**, que es quien lo saca a
   internet (Clouding bloquea el envío directo por el 25).

## La seguridad, en capas

- **Cortafuegos de Clouding**: solo abiertos los puertos de la tabla de arriba (y los de Sunshine).
- **SSH** solo con clave (sin contraseña), y `doas` para lo de administrador.
- **Authelia** delante de todo lo privado (la página, FileBrowser, K-Log, el /admin de Vaultwarden).
- Lo que tiene **login propio** (webmail, Gitea, Vaultwarden) va sin Authelia, con **fail2ban** vigilando sus fallos.
- Las **API** (correo, K-Log) piden su token; los tokens se guardan solo como huella (hash), nunca tal cual.
- Cada servicio, **su usuario**, y escuchando solo en `127.0.0.1`.

## El repositorio y el VPS

El repositorio **KobaNet** (en el PC, con espejo en el Gitea del VPS) es la receta: `install.sh` monta todo esto en un
Alpine vacío haciendo unas preguntas, y se puede volver a ejecutar sin miedo: solo pregunta lo que falta y no borra
datos. Las guías de `docs/` explican cada parte. Lo que no está en el repositorio son los **secretos y los datos**
(contraseñas, claves, correos, bases de datos): esos están en la copia diaria.

Cuando cambiamos algo, lo hacemos primero en el repositorio y luego lo copiamos al VPS (o se vuelve a ejecutar
`install.sh`). Los cambios a mano en el VPS dejan copia (`.antes-de-…`) por si hay que volver atrás.

## Para mirar cómo está

```sh
rc-status                                  # todos los servicios y si están en marcha
doas rc-service NOMBRE restart             # reiniciar uno
doas tail -f /var/log/projectai/hub.log    # el registro de uno de los nuestros
doas grep NOMBRE /var/log/messages | tail  # el de los demás (maddy, projectai-mailwatch…)
df -h / ; free -m                          # disco y memoria
doas wg show                               # quién está conectado al túnel
ls /var/backups/projectai                  # las copias
```

La extensión del navegador (módulo **VPS**) y los avisos de Telegram te dicen lo mismo sin entrar.
