# ProjectAI

> Esta es la rama **con-docker**: la misma idea con Docker Compose. La versión principal, instalada en Alpine sin
> Docker con `install.sh`, está en `main`.

Puerta de entrada del VPS: **encender el PC desde cualquier sitio** y **entrar a los servicios** que Caddy reenvía
por WireGuard. Con el aspecto de K-Desktop, siempre en oscuro.

```
                 Internet
                    │
  VPS ──────────────┼──────────────────────────────────────────────
   wireguard  (80, 443, 51820/udp, SSH y Sunshine → nat.sh)
    ├─ caddy     ─ misma red que wireguard: llega a 10.0.0.x directo
    ├─ hub       ─ la página de mydomain.net (127.0.0.1:4000)
    └─ authelia  ─ inicio de sesión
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

## Qué hay en el repositorio

| Carpeta | Qué es |
|---|---|
| `hub/` | La página y su API. Node sin dependencias (ejecuta el TypeScript tal cual). |
| `config/caddy/Caddyfile` | Caddyfile base. El hub rellena las marcas `# @hub:paths` y `# @hub:sites`. |
| `config/authelia/` | Configuración de Authelia (dominio desde `.env`, secretos en `data/`). |
| `config/wireguard/` | Plantilla del servidor y `nat.sh`: los puertos que van directos a una máquina. |
| `rpi/` | `k-wake` para la Raspberry: Python sin dependencias + servicio de systemd. |
| `scripts/` | `init.sh` (primera vez) y `add-user.sh` (usuarios de Authelia). |
| `data/` | Lo que se crea al usar: certificados, usuarios, claves de WireGuard, `services.json`. No va a git. |

## Instalación en el VPS

```bash
make init        # crea .env: pon tu DOMAIN y vuelve a ejecutarlo
make init        # secretos de Authelia, tokens, plantilla de WireGuard y tu usuario
make up
```

En el DNS: `mydomain.net`, `auth.mydomain.net` y, para los servicios por subdominio, **`*.mydomain.net`**, todos
apuntando al VPS. Caddy saca solo el certificado de cada subdominio nuevo la primera vez que se visita.

### Viniendo de la versión anterior

- **WireGuard:** copia tu carpeta `wireguard/` a `data/wireguard/` (claves y peers se conservan). `make init` pone la
  plantilla nueva en `data/wireguard/templates/server.conf` (la anterior queda como `.bak`). Si `wg0.conf` no se
  regenera, bórralo (`data/wireguard/wg_confs/wg0.conf`) y reinicia: se crea otra vez con las mismas claves.
  La línea enorme de `iptables` ya no hace falta: ahora son solo los puertos de `config/wireguard/nat.sh`.
- **Authelia:** copia tu `users.yml` a `data/authelia/users.yml` (los grupos ya no importan). Si quieres
  conservar la base de datos (`db.sqlite3`), pon la `encryption_key` antigua en `data/authelia/secrets/storage`.
- **Caddy:** copia `caddy/data` a `data/caddy/data` para no pedir los certificados otra vez.
- Ya no hacen falta: `api`, `front`, `filebrowser`, `navidrome`, `romm`, `mariadb`, la clave SSH privada del API
  (`scripts/keys/privatekey`: el hub no entra por SSH a ninguna máquina) ni el agente de telemetría.

### Puertos directos (sin Caddy)

En `config/wireguard/nat.sh`, y los mismos en `ports:` del servicio `wireguard`:

| Puerto del VPS | Va a | Para |
|---|---|---|
| `2022/tcp` | PC `:22` | SSH al PC |
| `2023/tcp` | Raspberry `:22` | SSH a la Raspberry |
| `47984, 47989, 48010/tcp` · `47998-48000, 48002, 48010/udp` | PC | Sunshine / Moonlight |

El SSH del propio VPS sigue en el `22`, fuera de Docker.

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
guarda el token en `data/hub/kdesktop.json`. Desde ahí usa la misma API que la web y la app de K-Desktop, directa al
PC por el túnel (`KDESKTOP_URL`, `http://10.0.0.2:2502`): `api/catalog` para la lista de comandos y `api/run` para
ejecutarlos. K-Desktop no cambia nada: los comandos de abrir y cerrar cada programa los creas tú en K-Desktop y en el
editor del servicio eliges cuál es cuál.

- **Abrir programa:** ejecuta el comando y la baldosa dice «Abriendo…» hasta que el puerto del servicio responde.
- **Cerrar programa:** igual, hasta que deja de responder.
- **Encender y abrir:** con el PC apagado, lo enciende por la Raspberry, espera a que K-Desktop responda y entonces
  abre el programa. Si K-Desktop no aparece (por ejemplo, Windows se queda en la pantalla de inicio de sesión), avisa.
- El token nunca llega al navegador. Si se revoca en K-Desktop, el hub lo olvida y pide emparejar otra vez.

## Seguridad

- El hub y la API de administración de Caddy escuchan solo en `127.0.0.1` dentro de la red de WireGuard: nadie más
  llega a ellos, ni desde Internet ni desde el túnel. Por eso las cabeceras `Remote-User`/`Remote-Groups` solo pueden
  venir de Authelia.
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
