# Instalar KobaNet en el VPS (Alpine, sin Docker)

Pasos en orden, desde crear el VPS hasta tenerlo todo funcionando. Se tarda unos 10 minutos.

## 0. Antes de entrar

**En Clouding, al crear el servidor:**

- **Imagen:** Alpine, la versión más nueva que haya. El hub necesita Node 22 o más, que viene a partir de Alpine 3.21.
- **Tamaño:** con 0,5 vCore, 1 GB de RAM y 5 GB de disco basta.
- **Acceso:** elige tu **llave SSH**. Así root entra con ella la primera vez. Contraseña no hace falta.
- **Cortafuegos** del panel: abre estos puertos.

| Puerto | Para |
|---|---|
| `22/tcp` | SSH del VPS |
| `80/tcp`, `443/tcp`, `443/udp` | La web (Caddy) |
| `51820/udp` | WireGuard |
| `2022/tcp`, `2023/tcp` | SSH al PC y a la Raspberry |
| `47984/tcp`, `47989/tcp`, `48010/tcp`, `47998-48000/udp`, `48002/udp`, `48010/udp` | Sunshine / Moonlight |
| `25/tcp`, `587/tcp`, `993/tcp` | El correo (solo si lo montas): recibir, enviar desde el cliente e IMAP |

**En tu DNS**, apunta a la IP del VPS (registros `A`):

- `tudominio.net`
- `auth.tudominio.net`
- `*.tudominio.net` (para los servicios por subdominio; también cubre `gitea.tudominio.net`. Sin el comodín, un
  `CNAME` por cada subdominio: `gitea` → `tudominio.net`)

**Si vas a montar el correo**, además (guía completa, con Brevo y el cliente: [CORREO.md](CORREO.md)) (en Namecheap:
*Advanced DNS*; el MX va en *Mail Settings* → *Custom MX*):

| Tipo | Host | Valor |
|---|---|---|
| `A` | `mail` | La IP del VPS |
| `MX` | `@` | `mail.tudominio.net`, prioridad `10` |
| `TXT` | `@` | `v=spf1 include:spf.brevo.com -all` (sin relay: `v=spf1 -all`) |
| `TXT` | `_dmarc` | `v=DMARC1; p=reject;` |

Y si envías por **Brevo**: crea la cuenta (con tu dirección nueva), en *Configuración → Remitentes, dominio, IP →
Dominios* añade `tudominio.net` en modo **manual** (sin subdominio de marca) y pon los registros que te da (el TXT
`brevo-code` y los CNAME `brevo1._domainkey` y `brevo2._domainkey`; su DMARC no, ya tienes el tuyo). En *SMTP y API*
genera una **clave SMTP** y apunta el usuario (`…@smtp-brevo.com`): el instalador te los pide. Cuando funcione, en
*Seguridad → IP autorizadas* deja solo la IP del VPS.

**Ten a mano:**

- Si quieres usar una llave tuya: el contenido de tu llave **pública** (`~/.ssh/id_ed25519.pub` o la que uses; en
  Windows, `C:\Users\<tú>\.ssh\id_ed25519.pub`). Es una sola línea que empieza por `ssh-ed25519 …`.
- Si vienes de la versión con Docker: tu `wireguard/wg_confs/wg0.conf` antiguo, abierto para copiarlo. Con él se
  conservan las claves y los peers, y el PC y la Raspberry no tienen que cambiar nada.

## 1. Entrar como root y lanzar el instalador

```sh
ssh root@IP_DEL_VPS
```

Dentro del VPS:

```sh
apk add git
git clone https://gitea.kobayashi82.net/Kobayashi82/KobaNet.git
cd KobaNet
./install.sh
```

El repo es privado: `git clone` pide el usuario y, como contraseña, un token de Gitea. Si el VPS es nuevo (y por tanto
no hay Gitea en él), cópialo desde el PC con `scp`, como se explica en [COPIAS.md](COPIAS.md).

## 2. Responder las preguntas

Todas van al principio. Después instala solo, sin preguntar nada más.

| # | Pregunta | Qué responder |
|---|---|---|
| 1 | **Nombre** de tu usuario | El que usarás para entrar, por ejemplo `kobayashi`. Será el único que pueda entrar por SSH. |
| 1 | **Contraseña** de ese usuario (dos veces) | Una contraseña para `doas` (el `sudo` de Alpine). Por SSH no sirve: allí solo se entra con la llave. |
| 2 | **Qué llave SSH** usará tu usuario | **1** pegar tu llave pública (la `.pub`), **2** la de root (la que pusiste en Clouding) o **3** generar una nueva. |
| 3 | **Dominio** | `tudominio.net`, sin `www` ni `https://`. |
| 4 | **WireGuard** | **1** pegar tu `wg0.conf` antiguo: lo pegas entero y pulsas **Ctrl-D** en una línea vacía. **2** si ya lo copiaste al VPS, su ruta. **3** si empiezas de cero. |
| 5 | **Contraseña de la web** | La de `https://tudominio.net`, con el mismo nombre de usuario. Puede ser la misma del paso 1 u otra. |
| 6 | **Correo** | **1** sí o **2** no. Si sí: tu dirección (lo de antes de `@tudominio.net`), su contraseña (la del paso 1 u otra) y por dónde se envía: **1** Brevo, **2** otro relay o **3** ninguno (solo recibir). Con relay, su usuario y su clave SMTP. Y si quieres webmail en `https://mail.tudominio.net`. |
| 7 | **Gitea** | **1** sí o **2** no. Si sí: tu usuario de administrador, **el mismo que en el Gitea de casa** (así los espejos quedan en las mismas rutas). La contraseña la genera él. |
| 8 | **Vaultwarden** | **1** sí o **2** no. No pregunta nada más: tu cuenta la creas después desde su panel ([VAULTWARDEN.md](VAULTWARDEN.md)). |
| 9 | **FileBrowser** | **1** sí o **2** no. Tus archivos en `https://drive.tudominio.net`, con Authelia, en un disco propio de 1 GB y sin copia ([FILEBROWSER.md](FILEBROWSER.md)). |
| 10 | **Telegram** | **1** sí o **2** no: los avisos también por Telegram. Casi al final te pide las claves de my.telegram.org, a quién escribir y el inicio de sesión de esa cuenta ([AVISOS.md](AVISOS.md)). |

Lo que hace después, solo, en este orden:

1. Instala los paquetes, actualiza los que ya hubiera (`apk upgrade`) y crea un swap de 1 GB.
2. Crea tu usuario con su llave.
3. Cierra el SSH: solo tu usuario, solo con llave, sin root. Antes comprueba que tu usuario tiene llave y contraseña;
   si falta algo, se para sin tocar nada.
4. Activa fail2ban.
5. Monta WireGuard, Authelia, Caddy y el hub, y los arranca. Arrancarán solos cada vez que se encienda el VPS.
6. Si elegiste correo: monta maddy con tu buzón. Caddy saca el certificado de `mail.tudominio.net` y un script diario
   se lo pasa a maddy. Si el DNS de `mail` aún no apunta al VPS, maddy arranca solo en cuanto haya certificado.
7. Si elegiste Gitea: lo monta en `https://gitea.tudominio.net` con tu administrador, y en el resumen final te
   enseña su contraseña (apúntala; al entrar te pide cambiarla). Después, los espejos: [GITEA.md](GITEA.md).
8. Si elegiste Vaultwarden: lo instala (de Alpine edge) en `https://vault.tudominio.net`, con fail2ban y, si hay
   correo, la cuenta de envío `vault@`. Tu cuenta la creas tú: [VAULTWARDEN.md](VAULTWARDEN.md).
9. Si elegiste FileBrowser: crea su disco de 1 GB y lo monta en `https://drive.tudominio.net`, detrás de
   Authelia ([FILEBROWSER.md](FILEBROWSER.md)).
10. Monta las copias de seguridad diarias ([COPIAS.md](COPIAS.md)), los avisos por correo y la actualización
    de los sábados ([AVISOS.md](AVISOS.md)). Si se ha instalado un kernel nuevo, al final te pide reiniciar.

Al final hace unas comprobaciones y te enseña un resumen.

## 3. Antes de cerrar la sesión de root

Esto es lo importante: root ya no puede entrar por SSH. **No cierres esta ventana** hasta haber entrado en otra.

**Si generaste una llave nueva** (opción 3 del paso 2):

1. El instalador te pregunta si te la muestra. Di que sí y copia **todo** el bloque, desde
   `-----BEGIN OPENSSH PRIVATE KEY-----` hasta `-----END OPENSSH PRIVATE KEY-----`.
2. Guárdala en tu ordenador como `~/.ssh/<usuario>_vps` (en Windows, `C:\Users\<tú>\.ssh\<usuario>_vps`).
3. En Linux o macOS, dale permisos: `chmod 600 ~/.ssh/<usuario>_vps`.

**Abre otra terminal en tu ordenador y entra con tu usuario:**

```sh
ssh <usuario>@IP_DEL_VPS                          # con tu llave de siempre
ssh -i ~/.ssh/<usuario>_vps <usuario>@IP_DEL_VPS  # con la generada
```

Comprueba que `doas` funciona con tu contraseña:

```sh
doas rc-status
```

Si todo va bien, ya puedes cerrar la sesión de root. Si generaste la llave, bórrala del VPS:

```sh
doas rm /root/<usuario>_ed25519 /root/<usuario>_ed25519.pub
```

**Por si acaso, ponle contraseña a root** antes de cerrar (si no se la pusiste al crear el VPS). Por SSH no sirve
(root no puede entrar), pero es la que pide la **consola web de Clouding**, que es tu puerta de emergencia:

```sh
passwd
```

Si no consigues entrar con tu usuario, la sesión de root sigue abierta para arreglarlo. Si ya la cerraste, entra por
la consola web de Clouding como root.

## 4. Después

**La web:** abre `https://tudominio.net`. Te manda a `auth.tudominio.net`, donde entras con el usuario y la contraseña
del paso 5. La primera vez Caddy tarda unos segundos en sacar los certificados.

**WireGuard:**

- **Si pegaste tu `wg0.conf`:** si el PC y la Raspberry se conectaban por el dominio, no cambian nada; en cuanto el
  DNS apunte al VPS nuevo, conectan. Si usaban la IP, cambia su `Endpoint` por la IP nueva.
- **Si empezaste de cero:** añade cada máquina con este comando. Te enseña su configuración y un QR para el móvil.

```sh
doas ./scripts/wg-peer.sh padre 10.0.0.2
doas ./scripts/wg-peer.sh raspberry 10.0.0.3
```

**La Raspberry:** sigue [rpi/README.md](rpi/README.md). Es copiar la carpeta `rpi/`, ejecutar `sudo ./install.sh` y
responder sus preguntas. El token que pide es `KWAKE_TOKEN`, que se ve en el VPS con:

```sh
doas grep KWAKE_TOKEN /etc/projectai/projectai.conf
```

**Puertos directos a una máquina:** el SSH al PC (`2022`), a la Raspberry (`2023`) y Sunshine ya van solos. Si
usabas otros (el `wg0.conf` antiguo mandaba al PC todo lo que no fuera del VPS: torrent, juegos…), añádelos en
`FORWARDS_EXTRA` de `/etc/projectai/projectai.conf`, ábrelos en el cortafuegos de Clouding y reinicia el túnel:

```sh
doas vi /etc/projectai/projectai.conf    # FORWARDS_EXTRA="tcp 8899 10.0.0.3; udp 51413 10.0.0.2"
doas rc-service projectai-wg restart
```

Las webs (como la del torrent de la Raspberry) mejor como servicio en la página: así van con HTTPS y Authelia.

**En la página** (lápiz arriba a la derecha):

1. **Añadir K-Desktop**, y en K-Desktop, *Ajustes → Web*: acceso desde Internet y dirección pública
   `https://tudominio.net/kdesktop/`.
2. **K-Desktop → Emparejar**, con el código que te da K-Desktop, para poder abrir y cerrar programas.
3. **Encender desde K-Desktop**: los datos para su opción «Encender mediante URL».
4. **Añadir servicio** para cada uno (Jellyfin, ComfyUI…).

**El correo** (si lo montaste), en Thunderbird o el móvil, configuración manual:

| | Entrante | Saliente |
|---|---|---|
| Servidor | `mail.tudominio.net` | `mail.tudominio.net` |
| Protocolo y puerto | IMAP, `993` | SMTP, `587` |
| Seguridad | SSL/TLS | STARTTLS |
| Usuario | La dirección entera | La dirección entera |

`tú+loquesea@tudominio.net` llega al mismo buzón. Los primeros correos que envíes pueden caer en spam (el dominio aún
no tiene reputación): márcalos como «No es spam» y responde desde el otro lado.

## Día a día

```sh
doas sh -c 'cd /root/KobaNet && git pull && ./install.sh'   # actualizar (no pregunta nada)
doas rc-status                                    # cómo están los servicios
tail -f /var/log/projectai/hub.log                # registros: hub.log, caddy.log, authelia.log
doas fail2ban-client status sshd                  # quién está baneado
doas fail2ban-client set sshd unbanip 1.2.3.4     # desbanear una IP
doas ./scripts/wg-peer.sh portatil 10.0.0.4       # otra máquina en el túnel
doas ./scripts/add-user.sh Otro                   # otro usuario de la web
doas ./scripts/add-user.sh --password Kobayashi82  # cambiar la contraseña de la web
doas -u maddy maddy creds create otro@tudominio.net && doas -u maddy maddy imap-acct create otro@tudominio.net  # otro buzón
doas -u maddy maddy creds password tú@tudominio.net   # cambiar la contraseña del correo
doas vi /etc/maddy/aliases && doas rc-service maddy reload   # alias: «contacto@tudominio.net: tú@tudominio.net»
tail -f /var/log/gitea/gitea.log                  # registros de Gitea
```

El repositorio queda en `/root/KobaNet`: por eso se actualiza con `doas sh -c '…'`. Si al actualizar falta algún
ajuste nuevo (como `MAIL` la primera vez), lo pregunta.

## Si algo falla

- **El instalador se para con un mensaje en rojo:** dice qué falta o qué no le gusta. Corrígelo y vuelve a ejecutar
  `./install.sh`: no repite lo que ya está hecho.
- **Un servicio no arranca:** `doas rc-service projectai-hub status` (o `-caddy`, `-authelia`, `-wg`) y su registro en
  `/var/log/projectai/`.
- **La web no carga:** comprueba que el DNS ya apunta al VPS (`ping tudominio.net`) y que los puertos 80 y 443 están
  abiertos en el cortafuegos de Clouding.
- **Te has quedado fuera por SSH:** entra por la consola web de Clouding como root (con la contraseña del paso 3).
  Desde allí revisa `/home/<usuario>/.ssh/authorized_keys`, o mira si fail2ban te ha baneado
  (`fail2ban-client status sshd`).
- **El correo no llega o no sale:** `doas grep -E 'maddy|maddy-certs' /var/log/messages`. Si maddy no arranca por el
  certificado, comprueba que `mail.tudominio.net` apunta al VPS y ejecuta `doas /etc/periodic/daily/maddy-certs`. Lo
  enviado por el relay se ve en su panel (en Brevo: *Transaccional → Registros*).
- **Gitea no carga o los espejos fallan:** ver «Si algo falla» en [GITEA.md](GITEA.md).
