# La Raspberry

La Raspberry es la que enciende el PC cuando no estás en casa. El VPS no puede, porque está fuera de tu red: se lo
pide a la Raspberry por el túnel y ella manda el paquete mágico en la red de casa.

Necesita dos cosas:

1. **WireGuard** conectado al VPS como `10.0.0.3`.
2. **k-wake**, un programa pequeño (carpeta `rpi/` del repo) que solo escucha por el túnel: enciende el PC y dice si
   está encendido en casa, aunque su túnel esté caído.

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

## Día a día

```sh
sudo systemctl status k-wake                                 # cómo está
sudo journalctl -u k-wake -n 20                              # qué ha hecho (cada encendido queda anotado)
sudo nano /etc/k-wake.env && sudo systemctl restart k-wake   # cambiar algo
cd rpi && sudo ./install.sh                                  # actualizar, tras copiar la carpeta nueva (no vuelve a preguntar)
```

Desde fuera de casa, al SSH de la Raspberry se entra por el puerto `2023` del VPS.
