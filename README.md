# KobaNet

Puerta de entrada del VPS: **encender el PC desde cualquier sitio** y **entrar a los servicios** que Caddy reenvía
por WireGuard. Con el aspecto de KobaWeb, siempre en oscuro.

> **Nombre:** el proyecto se llama KobaNet (antes ProjectAI). Por dentro todo sigue como `projectai`: los servicios
> (`projectai-hub`…), las carpetas (`/etc/projectai`, `/opt/projectai`, `/var/lib/projectai`…) y el usuario del
> sistema. Así `install.sh` sigue actualizando las instalaciones que ya existen sin mover nada.

```
                 Internet
                    │  22 (SSH, solo tu llave) · 80/443 · 51820/udp · 2022/2023 y Sunshine → nat.sh
  VPS (Alpine, sin Docker) ─────────────────────────────────────────
   projectai-wg        wg0 10.0.0.1
   projectai-caddy     HTTPS; llega a 10.0.0.x por wg0
   projectai-hub       la página (127.0.0.1:4000)
   projectai-authelia  inicio de sesión (127.0.0.1:9091)
   maddy               tu correo (opcional): recibe en 25, IMAPS 993, envía por 587 → relay
   gitea               copia de tus repos (opcional), espejo del Gitea de casa (127.0.0.1:3000)
   sshd + fail2ban
                    │ túnel WireGuard
        ┌───────────┴────────────┐
   PC 10.0.0.2                RPi 10.0.0.3
   K-Desktop + servicios      k-wake ── paquete mágico ──► PC (red de casa)
```

- **Encender:** el hub le pide a `k-wake` (en la Raspberry, por el túnel) que mande el paquete mágico en la red de
  casa. El CG-NAT no importa: el túnel lo abre la Raspberry hacia el VPS.
- **Apagar, reiniciar, suspender:** desde K-Desktop (su web o su app).
- **Servicios:** se añaden desde la página (nombre, dónde está, puerto, ruta o subdominio). El hub genera las rutas
  de Caddy y las carga al momento, sin reiniciar nada.

> Todo se instala en Alpine como servicios de OpenRC con `install.sh`, sin Docker. Hay otras dos ramas: `con-docker`,
> la misma idea con Docker Compose, y `antiguo`, la versión anterior del proyecto.

## Qué hay en el repositorio

| Carpeta | Qué es |
|---|---|
| `install.sh` | Instala, configura y arranca todo. Repetible: volver a ejecutarlo actualiza. |
| `projectai.conf.example` | La configuración (dominio, tu usuario, IPs, tokens). Acaba en `/etc/projectai/projectai.conf`. |
| `hub/` | La página y su API. Node sin dependencias (ejecuta el TypeScript tal cual). |
| `config/caddy/Caddyfile` | Caddyfile base. El hub rellena las marcas `# @hub:paths` y `# @hub:sites`. |
| `config/authelia/` | Configuración de Authelia (dominio desde `projectai.conf`, secretos en `/var/lib/authelia/secrets`). |
| `config/wireguard/nat.sh` | Los puertos que van directos a una máquina (SSH al PC y a la RPi, Sunshine). |
| `config/ssh/`, `config/fail2ban/` | SSH solo con llave y sin root; baneo de quien insiste. |
| `config/maddy/` | El correo: `maddy.conf` (plantilla con `@DOMAIN@`) y `maddy-certs` (le pasa el certificado de Caddy). |
| `config/gitea/app.ini` | Gitea (plantilla con `@DOMAIN@` y los secretos, que genera `install.sh`). |
| `openrc/` | Los cuatro servicios: `projectai-wg`, `-authelia`, `-caddy`, `-hub`. |
| `scripts/` | `add-user.sh` (usuarios de Authelia), `wg-peer.sh` (máquinas nuevas en el túnel) y `gitea-mirrors.mjs` (los espejos, desde el PC). |
| `rpi/` | `k-wake` para la Raspberry: Python sin dependencias + servicio de systemd. |

## Instalación en el VPS

> **Paso a paso detallado (qué hacer en Clouding, qué responder, qué comprobar antes de cerrar la sesión de root):
> [INSTALAR.md](INSTALAR.md).** El correo (Namecheap, Brevo, el instalador y el cliente): **[CORREO.md](CORREO.md).** Gitea y sus espejos:
> **[GITEA.md](GITEA.md).** Las copias de seguridad diarias y cómo restaurar en un VPS nuevo: **[COPIAS.md](COPIAS.md).**
> Tus contraseñas con Vaultwarden: **[VAULTWARDEN.md](VAULTWARDEN.md).** Tus archivos con FileBrowser: **[FILEBROWSER.md](FILEBROWSER.md).**
> Avisos por correo y Telegram, y actualizaciones automáticas: **[AVISOS.md](AVISOS.md).**

1. **Crea el VPS** con Alpine y tu llave SSH (en Clouding, «Seleccionar llave SSH»). Abre en su cortafuegos:
   `22/tcp`, `80/tcp`, `443/tcp+udp`, `51820/udp`, `2022/tcp`, `2023/tcp` y los de Sunshine (tabla de abajo); con
   correo, también `25/tcp`, `587/tcp` y `993/tcp`.
2. **DNS:** `mydomain.net`, `auth.mydomain.net` y **`*.mydomain.net`** apuntando al VPS. Con correo: `mail` (A), MX,
   SPF, DMARC y los DKIM del relay (detalle en [INSTALAR.md](INSTALAR.md)). Con Gitea: `gitea` (lo cubre el `*`; si no
   lo tienes, un CNAME).
3. **Entra y ejecuta el instalador:**

```bash
ssh root@mydomain.net                     # la primera vez, con la llave que pusiste al crearlo
apk add git
git clone https://gitea.kobayashi82.net/Kobayashi82/KobaNet.git && cd KobaNet   # privado; en un VPS nuevo, scp desde el PC
./install.sh                              # pregunta lo que falta, instala, configura y arranca todo
```

La primera vez lo pregunta todo al principio y después instala sin preguntar nada más:

1. **Tu usuario** (nombre y contraseña). La contraseña es para `doas`; por SSH se entra solo con la llave.
2. **Tu llave SSH:** pegar una llave pública (el contenido del `.pub` de tu ordenador), usar la de root (la que pusiste
   al crear el VPS) o generar una nueva. Si la genera, al final te dice dónde está la privada
   (`/root/<usuario>_ed25519`), te la muestra para copiarla y te recuerda borrarla del VPS cuando ya entres con ella.
3. **Tu dominio.**
4. **WireGuard:** pegar el contenido de tu `wg0.conf` antiguo (y Ctrl-D), dar la ruta de un fichero del VPS, o empezar
   con claves nuevas. Con el antiguo se conservan claves y peers: el PC y la Raspberry no cambian nada.
5. **La contraseña de la web** (Authelia, mismo usuario): la misma que la del paso 1 u otra.
6. **Tu correo** (opcional): la dirección, su contraseña y el relay para enviar (Brevo, otro o ninguno), con su
   usuario y clave SMTP. La clave no se guarda en `projectai.conf` (lo leen los servicios): solo en
   `/etc/maddy/relay.conf` (640 root:maddy).
7. **Gitea** (opcional): sí o no, y tu usuario de administrador (el mismo que en el Gitea de casa). La contraseña la
   genera y te la enseña al final; Gitea te pide cambiarla al entrar.

Lo guarda en `/etc/projectai/projectai.conf` (el resto de ajustes ya traen valores y se pueden cambiar ahí) y no lo
vuelve a preguntar: al ejecutarlo otra vez solo pregunta lo que falte. Si ya tienes tu usuario con su llave, ejecútalo
con `doas ./install.sh` y se salta esos pasos.

**Lo que hace, en orden:**

1. Paquetes: `openssh`, `doas`, `fail2ban`, `iptables`, `wireguard-tools`, `caddy`, `nodejs`… y Authelia (binario
   oficial de GitHub, serie 4.39, con su suma SHA-256 si la publica).
2. **SSH:** solo `ADMIN_USER`, solo con llave, sin contraseñas y sin root. Antes de aplicarlo comprueba que tu usuario
   tiene llave y contraseña; si no, se para y no toca nada. La sesión abierta no se corta, pero **comprueba en otra
   ventana que entras** (`ssh tu_usuario@mydomain.net`) antes de cerrarla.
3. **fail2ban:** 5 fallos de SSH en 10 minutos → 1 hora de baneo, el doble cada vez que repite (hasta una semana).
   Ajustable en `projectai.conf`. Ver baneos: `doas fail2ban-client status sshd`.
4. **WireGuard** (`wg0`, 10.0.0.1, MTU 1280) con `nat.sh` en `PostUp`/`PostDown`.
5. **Authelia** solo en `127.0.0.1`, con sus secretos y tu usuario web (su contraseña es aparte de la del sistema).
6. **Caddy** y el **hub**, y arranca los cuatro servicios para que se inicien solos al encender.
7. **El correo** (si lo elegiste): maddy con tu buzón. Caddy saca el certificado de `mail.mydomain.net` y
   `/etc/periodic/daily/maddy-certs` se lo copia a maddy (y lo arranca si estaba esperándolo). Clouding bloquea los
   puertos 25 y 587 de salida: se envía por el relay en el 2525.
8. **Gitea** (si lo elegiste) en `https://gitea.mydomain.net`, sin Authelia delante (git no puede pasar su login;
   Gitea tiene el suyo y nadie puede registrarse). Los espejos se añaden desde el PC: [GITEA.md](GITEA.md).

Para actualizar: `git pull && doas ./install.sh`. No toca claves, usuarios, secretos, servicios ni certificados.

### Viniendo de la versión con Docker

Copia al VPS nuevo antes de ejecutar `install.sh`:

- **WireGuard:** tu `wireguard/wg_confs/wg0.conf` antiguo: lo pegas cuando `install.sh` lo pide (o das su ruta). Se conservan la clave del
  servidor y los peers (el PC y la Raspberry no cambian nada); se sustituyen sus `PostUp`/`PostDown`. Si los peers se
  conectaban a una IP en vez de al dominio, cambia su `Endpoint`.
- **Authelia:** tu `users.yml` a `/var/lib/authelia/users.yml` (así no pregunta usuario web). Para conservar la base de datos (`db.sqlite3`), pon la
  `encryption_key` antigua en `/var/lib/authelia/secrets/storage`.
- **El hub:** `services.json` y `kdesktop.json` a `/var/lib/projectai/` (dueño `projectai`).
- Caddy saca certificados nuevos solo.

### Máquinas nuevas en el túnel

```bash
doas ./scripts/wg-peer.sh portatil 10.0.0.4
```

Crea sus claves, la añade a `wg0` (también en caliente) y te enseña su configuración, también como QR.

### Puertos directos (sin Caddy)

En `config/wireguard/nat.sh`:

| Puerto del VPS | Va a | Para |
|---|---|---|
| `2022/tcp` | PC `:22` | SSH al PC |
| `2023/tcp` | Raspberry `:22` | SSH a la Raspberry |
| `47984, 47989, 48010/tcp` · `47998-48000, 48002, 48010/udp` | PC | Sunshine / Moonlight |

El SSH del propio VPS es el `22`. Para añadir más (por ejemplo el puerto de entrada del torrent del PC), sin tocar
`nat.sh`: `FORWARDS_EXTRA="tcp 51413 10.0.0.2; udp 51413 10.0.0.2"` en `/etc/projectai/projectai.conf` y
`doas rc-service projectai-wg restart`.

### Día a día

```bash
doas rc-service projectai-hub restart     # tras editar /etc/projectai/Caddyfile (o «Recargar Caddy» en la página)
doas rc-status                            # cómo están los servicios
tail -f /var/log/projectai/hub.log        # registros: hub.log, caddy.log, authelia.log
doas ./scripts/add-user.sh Otro           # otro usuario de Authelia
doas ./scripts/add-user.sh --password Kobayashi82   # cambiar su contraseña
```

## La Raspberry: k-wake

Lo que hay que poner en la Raspberry, paso a paso: **[rpi/README.md](rpi/README.md)**. En resumen: WireGuard conectado
como `10.0.0.3`, copiar la carpeta `rpi/` y `sudo ./install.sh`. Pregunta lo que necesita y propone lo que puede
averiguar solo: su IP de WireGuard, la MAC del PC si está encendido y el broadcast de la red de casa.

`k-wake` escucha solo en su dirección de WireGuard (`10.0.0.3:9099`):

- `POST /wake`: manda el paquete mágico a la red de casa (al broadcast y a `255.255.255.255`, puertos 9 y 7).
- `GET /status`: si el PC responde en la red de casa. Así la página distingue «apagado» de «encendido pero sin túnel».

Las dos piden la cabecera `X-KWake-Token`.

## La página

- **Equipos:** una línea fina arriba. El PC (encendido, apagado, encendiéndose o sin túnel) con su botón de encender,
  y la Raspberry (si está conectada, se puede encender el PC desde fuera). Pasando el ratón se ve el detalle.
- **Servicios:** una baldosa por servicio, en verde cuando responde. Si el servicio está en el PC y el PC está apagado,
  al pulsarla ofrece encenderlo.
- **Menú de cada baldosa:** clic derecho en el ordenador (un menú junto al ratón) o dejar pulsado en el móvil (sube
  desde abajo). Tiene *Abrir la web*, *Abrir programa* / *Cerrar programa* si el servicio tiene comandos de K-Desktop,
  *Encender y abrir* con el PC apagado (ver más abajo). Editar, solo desde el lápiz de arriba a la derecha. Pulsar un servicio cerrado también
  lo abre.
- **Lápiz:** añadir, cambiar, ordenar y quitar servicios; «Añadir K-Desktop»;
  «Encender desde K-Desktop» (los datos para su opción «Encender mediante URL») y «Recargar Caddy».

El estado lo comprueba el hub una vez para todos (cada 5 s con la página abierta, cada 30 s sin ella) y lo manda en
directo a las páginas abiertas.

### Ruta o subdominio

- **Subdominio** (`navidrome.mydomain.net`): funciona con cualquier app.
- **Ruta** (`mydomain.net/navidrome/`): solo con apps que tienen opción de ruta base, porque si no sus enlaces
  (`/assets/…`) caen fuera de la ruta. Navidrome (`ND_BASEURL=/navidrome`), Jellyfin, qBittorrent y K-Desktop la
  tienen; ComfyUI, Open WebUI o la web de Sunshine, no. El hub pasa `X-Forwarded-Prefix` con la ruta. Para apps sin
  ruta base existe «Quitar la ruta al pasarla a la app», pero solo funciona si la app usa enlaces relativos.

Cada servicio puede pedir Authelia o no, con rutas sin Authelia (`/rest/*` para las apps de móvil de Navidrome), y
puede ir a un servicio HTTPS con su propio certificado (Sunshine).

### Servicios con necesidades especiales

En **Opciones avanzadas** del editor:

| Servicio | Qué necesita | Cómo se pone |
|---|---|---|
| ComfyUI | Progreso en directo y recursos sin la sesión | Rutas sin Authelia `/assets/*`, **WebSockets sin Authelia**, **Sin búfer** (y **Comprimir** si quieres) |
| llama-swap, mcpo, kokoro | Empiezan en otra ruta | **Ruta de inicio** `/ui/`, `/docs/`, `/web/` |
| Sunshine | HTTPS con su propio certificado | **El servicio usa HTTPS** |
| Navidrome | Apps de móvil sin la sesión | Rutas sin Authelia `/rest/*` |
| Open WebUI | Saber quién eres (Remote-User…) | Nada: con Authelia, Caddy ya le pasa esas cabeceras |

Para cualquier otra cosa, **Caddy a mano**: aparece un cuadro con lo que va dentro del bloque de Caddy de ese servicio
(`servicio.mydomain.net { … }` o `handle /servicio/* { … }`), relleno con lo que el hub generaría, y lo editas a tu
gusto. Se añade tal cual. Antes de mandarlo se comprueba que sus llaves cierran; lo demás lo valida Caddy, y si no lo
acepta no se guarda y ves su error en el formulario. La baldosa, su estado y los comandos de K-Desktop siguen igual.

### K-Desktop

«Añadir K-Desktop» lo deja en `mydomain.net/kdesktop/` (puerto 2502 del PC), **sin Authelia**: K-Desktop tiene su
propio emparejamiento, y con Authelia delante su app de Android no podría entrar. En K-Desktop, **Ajustes → Web**:

1. Acceso desde Internet activado y dirección pública `https://mydomain.net/kdesktop/`.
2. **Encender mediante URL:** `https://mydomain.net/wake`, método `POST`, cabecera `X-Wake-Token` con el valor de
   `WAKE_TOKEN`. Los datos exactos, con botón de copiar, están en la página (lápiz → «Encender desde K-Desktop»).

Con eso, la app de Android de K-Desktop enciende el PC desde fuera de casa: llama a `/wake`, el hub se lo pide a la
Raspberry y la Raspberry manda el paquete. `/wake` no pasa por Authelia, solo comprueba el token. Tras 5 tokens malos
desde la misma dirección deja de atenderla durante 10 minutos.

### Abrir y cerrar programas con K-Desktop

El hub se empareja con K-Desktop como un dispositivo más (lápiz → **K-Desktop** → el código de *Ajustes → Web*) y
guarda el token en `/var/lib/projectai/kdesktop.json`. Desde ahí usa la misma API que la web y la app de K-Desktop, directa al
PC por el túnel (`KDESKTOP_URL`, `http://10.0.0.2:2502`): `api/catalog` para la lista de comandos y `api/run` para
ejecutarlos. K-Desktop no cambia nada: los comandos de abrir y cerrar cada programa los creas tú en K-Desktop y en el
editor del servicio eliges cuál es cuál.

- **Abrir programa:** ejecuta el comando y la baldosa dice «Abriendo…» hasta que el puerto del servicio responde.
- **Cerrar programa:** igual, hasta que deja de responder.
- **Encender y abrir:** con el PC apagado, lo enciende por la Raspberry, espera a que K-Desktop responda y entonces
  abre el programa. Si K-Desktop no aparece (por ejemplo, Windows se queda en la pantalla de inicio de sesión), avisa.
- El token nunca llega al navegador. Si se revoca en K-Desktop, el hub lo olvida y pide emparejar otra vez.

## Seguridad

- SSH solo con la llave de tu usuario (ni contraseñas ni root) y fail2ban baneando a quien insiste.
- El hub, Authelia y la API de administración de Caddy escuchan solo en `127.0.0.1`: nadie llega a ellos ni desde
  Internet ni desde el túnel, y las cabeceras `Remote-User` del hub solo pueden venir de Authelia. Lo que sí podría
  usarlos es otro programa del propio VPS: por eso en él solo vive esto.
- Cada servicio corre con su propio usuario (`projectai`, `authelia`, `caddy`); los tokens y secretos son legibles
  solo por root o por su servicio.
- Lo que se escribe en el formulario solo llega a Caddy si pasa la validación: rutas y subdominios de `[a-z0-9-]`,
  puertos numéricos, nombres de host sin espacios ni llaves. El nombre visible nunca llega a Caddy.
- Si Caddy rechaza la configuración nueva, conserva la que tenía y el servicio no se guarda.
- Los cambios desde la página exigen JSON y el mismo origen: otra web no puede hacerlos con tu sesión.

## Desarrollo

```bash
cd hub
npm install            # solo TypeScript y los tipos, para comprobar
npm run check          # tsc
npm test               # validación y Caddyfile generado
npm run dev            # sin Authelia; necesita algo en 127.0.0.1:2019 para /load
```

`hub/public/kd.css` es el de K-Desktop (`src/KDesktop.Core/Web/kd.css`): si cambia allí, se copia aquí.
