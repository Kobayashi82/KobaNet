# Instalar KobaNet en el VPS

Desde crear el VPS hasta tenerlo funcionando. Unos 10 minutos.

> ¿Vienes de un VPS que ya tenía KobaNet? Mejor restaurar su copia: [COPIAS](COPIAS.md#restaurar-en-un-vps-nuevo).

## 0. Antes de empezar

**En Clouding, al crear el servidor:**

- **Imagen:** Alpine, la más nueva.
- **Tamaño:** 1 núcleo, 2 GB de RAM y 10 GB de disco. Con menos funciona lo básico, pero no todos los extras.
- **Acceso:** tu **llave SSH**, para que root entre con ella la primera vez.
- **Cortafuegos** del panel, abre:

| Puerto | Para |
|---|---|
| `22/tcp` | SSH del VPS |
| `80/tcp`, `443/tcp`, `443/udp` | La web |
| `51820/udp` | WireGuard |
| `2022/tcp`, `2023/tcp` | SSH al PC y a la Raspberry desde fuera |
| `47984/tcp`, `47989/tcp`, `48010/tcp`, `47998-48000/udp`, `48002/udp`, `48010/udp` | Sunshine / Moonlight |
| `25/tcp`, `587/tcp`, `993/tcp` | Solo con correo |

**En tu DNS** (en Namecheap, *Advanced DNS*), registros `A` a la IP del VPS:

- `tudominio.net`
- `auth.tudominio.net`
- `*.tudominio.net`: los servicios por subdominio, y también `gitea`, `vault` y `drive`.

Si vas a montar el **correo**, sigue antes los pasos 1 a 4 de [CORREO](CORREO.md): el instalador te pedirá la clave de
Brevo.

**Ten a mano** el contenido de tu llave **pública** SSH (`C:\Users\<tú>\.ssh\id_ed25519.pub`, una línea que empieza
por `ssh-ed25519`), si quieres usar la tuya.

## 1. Lanzar el instalador

```sh
ssh root@IP_DEL_VPS
apk add git
git clone https://gitea.kobayashi82.net/Kobayashi82/KobaNet.git
cd KobaNet
./install.sh
```

El repo es privado: `git clone` pide tu usuario y, como contraseña, un token de Gitea. Si no tienes otro Gitea a mano,
cópialo desde el PC con `scp -r "D:\...\Mis Programas\KobaNet" root@IP_DEL_VPS:/root/`.

## 2. Las preguntas

Todas van al principio; después instala solo.

| # | Pregunta | Qué responder |
|---|---|---|
| 1 | Tu **usuario** y su **contraseña** | El usuario con el que entrarás, por ejemplo `kobayashi`. La contraseña es para `doas` (el `sudo` de Alpine); por SSH se entra solo con la llave. |
| 2 | Qué **llave SSH** usará | **1** pegar tu llave pública, **2** la de root (la de Clouding) o **3** generar una nueva. |
| 3 | Tu **dominio** | `tudominio.net`, sin `www` ni `https://`. |
| 4 | **WireGuard** | **1** pegar un `wg0.conf` que ya tengas (pegarlo entero y **Ctrl-D**), **2** su ruta en el VPS o **3** empezar de cero. Con uno existente, el PC y la Raspberry no tienen que cambiar nada. |
| 5 | Contraseña de la **web** | La de `https://tudominio.net`, con el mismo usuario. Puede ser la del paso 1 u otra. |
| 6 | **Correo** | Opcional. Detalle en [CORREO](CORREO.md#5-el-instalador). |
| 7 | **Gitea** | Opcional. Tu usuario, el mismo que en el Gitea de casa ([GITEA](GITEA.md)). |
| 8 | **Vaultwarden** | Opcional. No pregunta nada más ([VAULTWARDEN](VAULTWARDEN.md)). |
| 9 | **FileBrowser** | Opcional. No pregunta nada más ([FILEBROWSER](FILEBROWSER.md)). |
| 10 | **K-Log** | Opcional. No pregunta nada más; sus claves se ponen en su página ([KLOG](KLOG.md)). |
| 11 | **KobaWeb** | Opcional: las guías de juegos con tu progreso. No pregunta nada más ([KOBAWEB](KOBAWEB.md)). |
| 12 | Avisos por **Telegram** | Opcional. Casi al final te pide los datos de la cuenta ([AVISOS](AVISOS.md#telegram)). |

Lo guarda en `/etc/projectai/projectai.conf` y no lo vuelve a preguntar. Después instala los paquetes, cierra el SSH
(solo tu usuario, solo con llave), monta WireGuard, Authelia, Caddy, la página y lo que hayas elegido, y deja
preparadas las copias diarias y los avisos. Al final te enseña un resumen.

## 3. Antes de cerrar la sesión de root

Desde este momento **root ya no puede entrar por SSH**. No cierres la ventana hasta haber entrado en otra.

**Si generaste una llave nueva**, el instalador te la enseña al final. Copia el bloque entero (de
`-----BEGIN OPENSSH PRIVATE KEY-----` a `-----END OPENSSH PRIVATE KEY-----`) y guárdalo en tu ordenador como
`C:\Users\<tú>\.ssh\<usuario>_vps`.

**En otra terminal**, entra con tu usuario y prueba `doas`:

```sh
ssh <usuario>@IP_DEL_VPS        # o: ssh -i ~/.ssh/<usuario>_vps <usuario>@IP_DEL_VPS
doas rc-status
```

Si funciona, ya puedes cerrar la de root. Si generaste la llave, bórrala del VPS:
`doas rm /root/<usuario>_ed25519 /root/<usuario>_ed25519.pub`.

**Ponle contraseña a root** (`passwd`). Por SSH no sirve, pero es la que pide la **consola web de Clouding**, tu
entrada de emergencia si algún día te quedas fuera.

## 4. Después

1. **La web:** abre `https://tudominio.net` y entra con el usuario y la contraseña del paso 5. La primera vez tarda
   unos segundos en sacar los certificados.
2. **WireGuard:** si empezaste de cero, añade cada máquina. Te enseña su configuración (y un QR para el móvil):

   ```sh
   doas ./scripts/wg-peer.sh padre 10.0.0.2
   doas ./scripts/wg-peer.sh raspberry 10.0.0.3
   ```

3. **La Raspberry:** [RASPBERRY](RASPBERRY.md).
4. **La página:** añade K-Desktop y tus servicios ([PAGINA](PAGINA.md)).
5. **Copias en el PC:** crea la tarea que se las baja ([COPIAS](COPIAS.md#el-pc)).

**Otros puertos directos a una máquina** (por ejemplo, el del torrent): añádelos en `FORWARDS_EXTRA` de
`/etc/projectai/projectai.conf`, ábrelos en Clouding y reinicia el túnel:

```sh
doas vi /etc/projectai/projectai.conf    # FORWARDS_EXTRA="tcp 51413 10.0.0.2; udp 51413 10.0.0.2"
doas rc-service projectai-wg restart
```

Si es una web, mejor añadirla como servicio en la página: así va con HTTPS y Authelia.

## Día a día

Para actualizar hace falta una copia de KobaNet en tu usuario, `~/KobaNet` (la de la instalación, en `/root`, puede
quedarse o borrarse). Si no está:

```sh
git clone https://gitea.kobayashi82.net/Kobayashi82/KobaNet.git ~/KobaNet   # una vez
```

```sh
cd ~/KobaNet && git pull && doas ./install.sh   # actualizar
doas rc-status                                  # cómo están los servicios
tail -f /var/log/projectai/hub.log              # registros: hub.log, caddy.log, authelia.log
doas ./scripts/wg-peer.sh portatil 10.0.0.4     # otra máquina en el túnel
doas ./scripts/add-user.sh Otro                 # otro usuario de la web
doas ./scripts/add-user.sh --password Usuario   # cambiar la contraseña de la web
doas fail2ban-client status sshd                # quién está baneado
doas fail2ban-client set sshd unbanip 1.2.3.4   # desbanear una IP
```

## Si algo falla

- **El instalador se para con un mensaje en rojo:** dice qué falta. Corrígelo y vuelve a ejecutarlo; no repite lo
  que ya está hecho.
- **Un servicio no arranca:** `doas rc-service projectai-hub status` (o `-caddy`, `-authelia`, `-wg`) y su registro
  en `/var/log/projectai/`.
- **La web no carga:** comprueba que el DNS ya apunta al VPS (`ping tudominio.net`) y que el 80 y el 443 están
  abiertos en Clouding.
- **Te has quedado fuera por SSH:** entra por la consola web de Clouding como root y revisa
  `/home/<usuario>/.ssh/authorized_keys`, o si fail2ban te ha baneado (`fail2ban-client status sshd`).
