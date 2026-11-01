# La Raspberry

La Raspberry es la que enciende el PC cuando no estás en casa. El VPS no puede: está fuera de tu red. Así que se lo
pide a la Raspberry por el túnel, y ella manda el paquete mágico en la red de casa.

En la Raspberry solo hacen falta dos cosas:

1. **WireGuard** conectado al VPS como `10.0.0.3`. Probablemente ya lo tienes.
2. **k-wake**: un programa pequeño (Python, sin dependencias) que escucha solo por el túnel y hace dos cosas:
   - `POST /wake`: manda el paquete mágico al PC.
   - `GET /status`: dice si el PC responde en casa, aunque su WireGuard esté caído.

## 1. WireGuard

Comprueba que está conectada al VPS:

```sh
sudo wg show          # «latest handshake» de hace menos de 2 minutos
ping -c 3 10.0.0.1    # el VPS responde
```

- **Si copiaste al VPS tu carpeta `wireguard/` antigua:** no cambia nada. Solo si la Raspberry se conectaba a la IP del VPS
  antiguo (y no al dominio), cambia el `Endpoint` de `/etc/wireguard/wg0.conf` por la IP nueva y reinicia:
  `sudo systemctl restart wg-quick@wg0`.
- **Si el VPS empezó con claves nuevas:** el contenedor ya le creó un peer (`raspberry` en `WG_PEERS`). Míralo en el VPS:

  ```sh
  docker exec wireguard /app/show-peer raspberry   # en el VPS (linuxserver: su configuración y QR)
  ```

  Copia lo que te enseña en `/etc/wireguard/wg0.conf` de la Raspberry, y en la Raspberry:

  ```sh
  sudo apt install wireguard
  sudo systemctl enable --now wg-quick@wg0
  ```

Tiene que llevar `PersistentKeepalive = 25` en su `[Peer]`; si no está, añádelo. Por el CG-NAT, el VPS no puede abrir la
conexión hacia la Raspberry: es ella la que la mantiene abierta.

## 2. k-wake

Copia la carpeta `rpi/` del repositorio a la Raspberry, con `git clone` o desde tu ordenador con
`scp -r rpi usuario@raspberry:`. Después, en la Raspberry:

```sh
cd rpi
sudo ./install.sh
```

Pregunta lo que necesita. Donde puede, propone el valor y basta con pulsar Intro:

| Pregunta | Qué poner | Lo propone solo |
|---|---|---|
| IP de WireGuard de la Raspberry | `10.0.0.3` | Sí, mirando `wg0` |
| `KWAKE_TOKEN` | El del VPS: `grep KWAKE_TOKEN .env`. Pega solo el valor. | — |
| IP del PC en casa | Por ejemplo `192.168.1.50`. Fíjala en el router (reserva DHCP) para que no cambie. | — |
| MAC del PC | La de la tarjeta con Wake-on-LAN | Sí, si el PC está encendido en ese momento |
| Broadcast de la red de casa | Por ejemplo `192.168.1.255` | Sí |

Lo guarda en `/etc/k-wake.env`, instala k-wake como servicio (arranca solo al encender la Raspberry) y comprueba que
responde. Si la Raspberry tiene `ufw` activo, abre el puerto `9099` solo desde el túnel.

Si el PC está apagado mientras instalas, la MAC no se puede leer de la red. Búscala en el PC con `ipconfig /all`
(«Dirección física» de la tarjeta por cable), o en el alias `wake` que usabas antes en la Raspberry.

## 3. Comprobar

- En la página del VPS, la Raspberry sale **Conectada**.
- Con el PC apagado, pulsa **Encender**. El PC pasa a «Encendiendo…» y luego a «Encendido».

Si no se enciende, el problema suele estar en el PC, no en la Raspberry:

- En la BIOS, Wake-on-LAN activado.
- En Windows, en las propiedades de la tarjeta de red: «Activar con Magic Packet» activado.
- En Windows, «Inicio rápido» desactivado (Opciones de energía). Con él activado, muchas tarjetas no despiertan desde
  apagado.

Como antes ya encendías el PC desde la Raspberry, esto seguramente ya lo tienes.

## Lo que ya no hace falta en la Raspberry

El sistema antiguo entraba por SSH desde el VPS para encender (el alias `wake`) y para apagar o reiniciar la
Raspberry. El hub nuevo no entra por SSH a ninguna máquina, así que puedes quitar:

- La llave pública del VPS antiguo de `~/.ssh/authorized_keys`.
- Las reglas de `sudo` sin contraseña para `shutdown` y `reboot`, si las pusiste para eso.

El SSH de la Raspberry sigue sirviendo para ti: desde fuera entras por el puerto `2023` del VPS.

## Día a día

```sh
sudo systemctl status k-wake                         # cómo está
sudo journalctl -u k-wake -n 20                      # qué ha hecho (cada encendido queda anotado)
sudo nano /etc/k-wake.env && sudo systemctl restart k-wake   # cambiar algo
cd rpi && git pull && sudo ./install.sh              # actualizar (no vuelve a preguntar)
```
