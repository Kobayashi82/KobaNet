# Instalar ProjectAI en el VPS (Alpine, sin Docker)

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

**En tu DNS**, apunta a la IP del VPS (registros `A`):

- `tudominio.net`
- `auth.tudominio.net`
- `*.tudominio.net` (para los servicios por subdominio)

**Ten a mano:**

- Si quieres usar una llave tuya: el contenido de tu llave **pública** (`~/.ssh/id_ed25519.pub` o la que uses; en
  Windows, `C:\Users\<tú>\.ssh\id_ed25519.pub`). Es una sola línea que empieza por `ssh-ed25519 …`.
- Si vienes de la versión con Docker: tu `wireguard/wg_confs/wg0.conf` antiguo, abierto para copiarlo. Con él se
  conservan las claves y los peers, y el PC y la Raspberry no tienen que cambiar nada.

## 1. Entrar como root y lanzar el instalador

```sh
ssh root@IP_DEL_VPS
```

El repositorio es privado: el VPS necesita permiso para leerlo. Lo mejor es una **deploy key**, una llave SSH que solo
puede leer este repositorio y que también sirve después para actualizar con `git pull`. Dentro del VPS:

```sh
apk add git openssh-client openssh-keygen
ssh-keygen -t ed25519 -N '' -C vps-projectai -f /root/.ssh/github_projectai
cat /root/.ssh/github_projectai.pub
```

En GitHub, en el repositorio: **Settings → Deploy keys → Add deploy key**. Título `VPS`, pega la línea del `cat` y deja
**sin marcar** «Allow write access». Después, otra vez en el VPS:

```sh
cat >> /root/.ssh/config <<'EOF'
Host github.com
    IdentityFile /root/.ssh/github_projectai
    IdentitiesOnly yes
EOF
chmod 600 /root/.ssh/config

git clone git@github.com:Kobayashi82/ProjectAI.git
cd ProjectAI
./install.sh
```

La primera vez pregunta si confías en `github.com`: responde `yes`.

Otras formas: `git clone https://github.com/Kobayashi82/ProjectAI.git` con un *token* de GitHub (solo lectura) como
contraseña (lo pedirá en cada `git pull`), o copiar la carpeta desde tu ordenador con `scp -r ProjectAI root@IP_DEL_VPS:`.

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

Lo que hace después, solo, en este orden:

1. Instala los paquetes.
2. Crea tu usuario con su llave.
3. Cierra el SSH: solo tu usuario, solo con llave, sin root. Antes comprueba que tu usuario tiene llave y contraseña;
   si falta algo, se para sin tocar nada.
4. Activa fail2ban.
5. Monta WireGuard, Authelia, Caddy y el hub, y los arranca. Arrancarán solos cada vez que se encienda el VPS.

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

**En la página** (lápiz arriba a la derecha):

1. **Añadir K-Desktop**, y en K-Desktop, *Ajustes → Web*: acceso desde Internet y dirección pública
   `https://tudominio.net/kdesktop/`.
2. **K-Desktop → Emparejar**, con el código que te da K-Desktop, para poder abrir y cerrar programas.
3. **Encender desde K-Desktop**: los datos para su opción «Encender mediante URL».
4. **Añadir servicio** para cada uno (Jellyfin, ComfyUI…).

## Día a día

```sh
doas sh -c 'cd /root/ProjectAI && git pull && ./install.sh'   # actualizar (no pregunta nada)
doas rc-status                                    # cómo están los servicios
tail -f /var/log/projectai/hub.log                # registros: hub.log, caddy.log, authelia.log
doas fail2ban-client status sshd                  # quién está baneado
doas fail2ban-client set sshd unbanip 1.2.3.4     # desbanear una IP
doas ./scripts/wg-peer.sh portatil 10.0.0.4       # otra máquina en el túnel
doas ./scripts/add-user.sh otro                   # otro usuario de la web
```

El repositorio queda en `/root/ProjectAI` y la deploy key es de root: por eso se actualiza con `doas sh -c '…'`.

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
