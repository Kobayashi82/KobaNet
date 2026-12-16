# La Raspberry

La Raspberry es la que enciende el PC cuando no estás en casa. El VPS no puede, porque está fuera de tu red: se lo
pide a la Raspberry por el túnel y ella manda el paquete mágico en la red de casa.

También le deja al VPS llegar al router de casa, para ver los datos móviles de Orange desde fuera (ver «El router
para el VPS»).

Necesita dos cosas:

1. **WireGuard** conectado al VPS como `10.0.0.3`.
2. **k-wake**, un programa pequeño (carpeta `rpi/` del repo) que solo escucha por el túnel: enciende el PC y dice si
   está encendido en casa, aunque su túnel esté caído.

Su IP en casa es fija, `192.168.1.78` (puesta en la Raspberry, no reservada en el router): en el PC, `ssh raspberry`
apunta ahí. Para cambiarla: `sudo nmcli con mod Orange ipv4.addresses 192.168.1.X/24 && sudo nmcli con up Orange`
(«Orange» es el nombre de la wifi; `nmcli con show` los lista). Para volver a la que dé el router:
`sudo nmcli con mod Orange ipv4.method auto ipv4.addresses "" ipv4.gateway "" ipv4.dns ""`.

## 1. WireGuard

Comprueba que está conectada:

```sh
sudo wg show          # «latest handshake» de hace menos de 2 minutos
ping -c 3 10.0.0.1    # el VPS responde
```

Si no lo está, crea su configuración **en el VPS**:

```sh
doas ./scripts/wg-peer.sh raspberry 10.0.0.3
```

Copia lo que te enseña en `/etc/wireguard/wg0.conf` de la Raspberry, y en ella:

```sh
sudo apt install wireguard
sudo systemctl enable --now wg-quick@wg0
```

Si cambias de VPS y la Raspberry se conectaba por IP (no por el dominio), cambia el `Endpoint` de su `wg0.conf` y
reinicia: `sudo systemctl restart wg-quick@wg0`.

## 2. k-wake

Copia la carpeta `rpi/` a la Raspberry (desde el PC: `scp -r rpi usuario@raspberry:`) y en ella:

```sh
cd rpi
sudo ./install.sh
```

Pregunta lo que necesita, y donde puede propone el valor (basta con Intro):

| Pregunta | Qué poner |
|---|---|
| IP de WireGuard de la Raspberry | `10.0.0.3` (la propone) |
| `KWAKE_TOKEN` | El del VPS: `doas grep KWAKE_TOKEN /etc/projectai/projectai.conf`. Solo el valor. |
| IP del PC en casa | Por ejemplo `192.168.1.50`. Fíjala en el router para que no cambie. |
| MAC del PC | La de la tarjeta de red con Wake-on-LAN (la propone si el PC está encendido) |
| Broadcast de la red de casa | Por ejemplo `192.168.1.255` (la propone) |

Lo instala como servicio, que arranca solo con la Raspberry. Si el PC está apagado mientras instalas, busca su MAC en
el PC con `ipconfig /all` («Dirección física» de la tarjeta por cable).

## 3. Comprobar

En la página, la Raspberry sale en **verde**. Con el PC apagado, pulsa **Encender**: pasa a dorado parpadeante y
luego a verde.

Si no se enciende, casi siempre es el PC:

- En la BIOS: Wake-on-LAN activado.
- En Windows, propiedades de la tarjeta de red: «Activar con Magic Packet».
- En Windows, Opciones de energía: «Inicio rápido» **desactivado** (con él, muchas tarjetas no despiertan).

## El router para el VPS

Para ver los datos móviles de Orange desde fuera de casa (módulo Orange de la extensión KobaNet), el VPS tiene que
llegar al router, y el router está en casa. El instalador de `rpi/` deja un servicio, `router-vps`, que pasa al
router lo que llega a `10.0.0.3:9098`, y solo si viene del VPS (`10.0.0.1`). El PC hace lo mismo en `10.0.0.2:9098`
(como administrador: `scripts\pc-router-vps.ps1`), así que con uno de los dos encendido basta. La API del VPS
(`/api/orange`) prueba primero la Raspberry y luego el PC; con los dos apagados da el último dato que tenga.

Además, el VPS lee el router cada 15 minutos por su cuenta y guarda la última lectura de cada día
(`/var/lib/projectai-orange/history.json`): con eso la extensión dibuja lo gastado cada día, con el navegador abierto o
no. Los días en que la Raspberry y el PC estuvieron apagados se rellenan con el total del mes, repartido a partes
iguales, y salen como «aproximado».

Comprobar desde el VPS (el router solo contesta si se le pregunta por su propia dirección, de ahí el `Host`):

```sh
curl -s -H "Host: 192.168.1.1" http://10.0.0.3:9098/api/monitoring/start_date   # por la Raspberry
curl -s -H "Host: 192.168.1.1" http://10.0.0.2:9098/api/monitoring/start_date   # por el PC
```

## Si se queda sin red

La Raspberry va solo por WiFi. El 2026-12-16 perdió la red durante horas (encendida, con el ventilador en marcha) y hubo
que reiniciarla a mano; no se supo la causa porque Raspberry Pi OS guarda los registros solo en memoria. El instalador
deja dos cosas para eso:

- `wifi-vigilante`: cada minuto hace ping al router. A los 3 minutos sin respuesta reinicia la conexión WiFi (y otra vez
  a los 6), y a los 10 reinicia la Raspberry, solo si lleva más de 15 minutos encendida, para no entrar en bucle.
- Los registros se guardan en la tarjeta (máximo 50 MB), así que tras un reinicio se puede ver qué pasó antes.

```sh
journalctl -t wifi-vigilante                 # lo que ha hecho el vigilante
journalctl -b -1 -n 100                      # lo último del arranque anterior
```

Con cable de red sería más fiable que con WiFi.

## Día a día

```sh
sudo systemctl status k-wake                                 # cómo está
sudo journalctl -u k-wake -n 20                              # qué ha hecho (cada encendido queda anotado)
sudo nano /etc/k-wake.env && sudo systemctl restart k-wake   # cambiar algo
cd rpi && sudo ./install.sh                                  # actualizar, tras copiar la carpeta nueva (no vuelve a preguntar)
sudo systemctl status router-vps                             # el router para el VPS
```

Desde fuera de casa, al SSH de la Raspberry se entra por el puerto `2023` del VPS.

## Claude de emergencia

Para cuando el VPS se cae o el PC está apagado: un chat de Claude en la Raspberry, que se maneja desde la app del móvil
(Remote Control). Se entra con **Raspberry Pi Connect**, que no depende del VPS. Si lo que falla es el internet de casa, no sirve.

| En la consola de la Raspberry | |
|---|---|
| `claude-remoto` | Lo abre. En la app sale como «Raspberry», y ya se puede cerrar la consola |
| `claude-remoto cerrar` | Lo cierra, al acabar |
| `claude-remoto estado` | Si está abierto, y la memoria libre |
| `claude-remoto cuenta` | Iniciar sesión o cambiar de cuenta de Claude |
| `encender-pc` | Enciende el PC sin pasar por el VPS |

La cuenta de Claude tiene que ser la misma que en la app del móvil.

**Instalarlo** (Raspberry Pi OS de 64 bits, con k-wake ya puesto; en una Pi 3 B+ de 1 GB quedan unos 600 MB disponibles con el
chat abierto):

```sh
sudo apt update && sudo apt install tmux
curl -fsSL https://claude.ai/install.sh | bash
sudo install -m 755 rpi/claude-remoto rpi/encender-pc /usr/local/bin/
mkdir -p ~/emergencia
claude-remoto cuenta
claude-remoto && claude-remoto ver
```

La primera vez pregunta si confía en la carpeta y si activa el Remote Control: `y` a las dos, y se sale con Ctrl+B y luego D.
En `~/emergencia/CLAUDE.md` va lo que Claude tiene que saber: cómo entrar al VPS y al PC por SSH y qué mirar si algo falla.
La Raspberry necesita en `~/.ssh/config` la entrada `VPS`, con su clave.
