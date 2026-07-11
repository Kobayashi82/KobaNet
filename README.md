<div align="center">

![Infraestructura](https://img.shields.io/badge/Infraestructura-VPS%20Docker-2f855a?style=for-the-badge)
![Red](https://img.shields.io/badge/Red-WireGuard-1f6feb?style=for-the-badge)
![Dashboard](https://img.shields.io/badge/Dashboard-Monitorizacion-8a5cf6?style=for-the-badge)

*Dashboard unificado para multimedia, gaming, servicios de IA*

</div>

<div align="center">
  <img src="/images/ProjectAI_w.png">
</div>

# Project AI

`Project AI` es una plataforma centralizada de servicios alojada en un `VPS` con `Docker`. Proporciona acceso unificado a servicios de IA, streaming multimedia y operaciones remotas.

> [!WARNING]
> Esto es un proyecto personal y puede contener errores o funciones incompletas. Úsalo bajo tu propia responsabilidad.

## Infraestructura

El sistema se construye sobre:

- **Dashboard** para control central y operaciones remotas
- **Caddy** como servidor web y reverse proxy de entrada publica
- **Authelia** para autenticacion y gestion de sesiones
- **WireGuard** para conectar de forma segura `PC` y `RPI` tras `CG-NAT`
- **Docker Compose** para orquestacion de servicios

```
VPS → Caddy ─────────→ WireGuard
      ↓                ↓
      ├→ Authelia      ├→ PC
      ├→ File Browser  │  ├→ File Browser
      ├→ Navidrome     │  ├→ Torrent
      └→ RomM          │  ├→ Jellyfin
                       │  ├→ ACE Step
                       │  ├→ ComfyUI
                       │  ├→ Open WebUI
                       │  └→ Sunshine
                       └→ RPI
                          ├→ File Browser
                          └→ Torrent
```

---

## Instalación

1. **Establecer valores**
```bash
# Modificar variables en initialize.sh
# Modificar variables en docker-compose.yml
# Modificar domain en docker-compose.yml
# Modificar domain en caddy/Caddyfile
# Modificar domain en dashboard/front/vite.config.ts
```

2. **Configurar claves privadas**
```bash
# Colocar clave SSH privada en scripts/keys/privatekey
```

3. **Inicializar configuracion**
```bash
make init

# Genera:
#   - authelia/configuration.yml
#   - authelia/users.yml
#   - dashboard/api/privatekey
```

4. **Iniciar servicios**
```bash
make up
```

5. **Configurar `iptables`
Añadir al archivo `wireguard/wg_confs/wg0.conf` en la sección `[Interface]`

```bash
PostUp = iptables -A FORWARD -i %i -j ACCEPT; iptables -A FORWARD -o %i -j ACCEPT; iptables -t nat -A POSTROUTING -o eth+ -j MASQUERADE; iptables -t nat -A PREROUTING -i eth+ -p udp --dport 51820 -j RETURN; iptables -t nat -A PREROUTING -i eth+ -p tcp --dport 4000 -j REDIRECT --to-ports 4000; iptables -t nat -A PREROUTING -i eth+ -p tcp --dport 4822 -j REDIRECT --to-ports 4822; iptables -t nat -A PREROUTING -i eth+ -p tcp --dport 8081 -j REDIRECT --to-ports 8081; iptables -t nat -A PREROUTING -i eth+ -p tcp --dport 8899 -j DNAT --to-destination 10.0.0.3; iptables -t nat -A PREROUTING -i eth+ -p tcp --dport 8086 -j DNAT --to-destination 10.0.0.3; iptables -t nat -A PREROUTING -i eth+ -p tcp --dport 2023 -j DNAT --to-destination 10.0.0.3:22; iptables -t nat -A PREROUTING -i eth+ -p tcp -j DNAT --to-destination 10.0.0.2; iptables -t nat -A PREROUTING -i eth+ -p udp -j DNAT --to-destination 10.0.0.2; iptables -t nat -A POSTROUTING -d 10.0.0.2 -j MASQUERADE; iptables -t nat -A POSTROUTING -d 10.0.0.3 -j MASQUERADE
PostDown = iptables -D FORWARD -i %i -j ACCEPT; iptables -D FORWARD -o %i -j ACCEPT; iptables -t nat -D POSTROUTING -o eth+ -j MASQUERADE; iptables -t nat -D PREROUTING -i eth+ -p udp --dport 51820 -j RETURN; iptables -t nat -D PREROUTING -i eth+ -p tcp --dport 4000 -j REDIRECT --to-ports 4000; iptables -t nat -D PREROUTING -i eth+ -p tcp --dport 4822 -j REDIRECT --to-ports 4822; iptables -t nat -D PREROUTING -i eth+ -p tcp --dport 8081 -j REDIRECT --to-ports 8081; iptables -t nat -D PREROUTING -i eth+ -p tcp --dport 8899 -j DNAT --to-destination 10.0.0.3; iptables -t nat -D PREROUTING -i eth+ -p tcp --dport 8086 -j DNAT --to-destination 10.0.0.3; iptables -t nat -D PREROUTING -i eth+ -p tcp --dport 2023 -j DNAT --to-destination 10.0.0.3:22; iptables -t nat -D PREROUTING -i eth+ -p tcp -j DNAT --to-destination 10.0.0.2; iptables -t nat -D PREROUTING -i eth+ -p udp -j DNAT --to-destination 10.0.0.2; iptables -t nat -D POSTROUTING -d 10.0.0.2 -j MASQUERADE; iptables -t nat -D POSTROUTING -d 10.0.0.3 -j MASQUERADE
MTU = 1280
```

4. **Reiniciar servicios**
```bash
make restart
```

---

## Nodos y Servicios

| NODO  | DESCRIPCIÓN                                                                        |
|-------|------------------------------------------------------------------------------------|
| `RPI` | *Raspberry Pi 3B+ — ARM Cortex-A53 1.4GHz, 1GB RAM, Raspberry Pi OS*               |
| `PC`  | *Ryzen 7 7800X3D 8-cores, RTX 4070 Super 12GB VRAM, 64GB DDR5 6000MHz, Windows 11* |

| SERVICIO            | NODO | URL                         | PUERTO | DESCRIPCIÓN                                    |
|---------------------|----- |-----------------------------|--------|------------------------------------------------|
| `Caddy`             | VPS  | mydomain.net                | 80/443 | Servidor web y proxy inverso                   |
| `Authelia`          | VPS  | auth.mydomain.net           | 9091   | Autenticación centralizada                     |
| `WireGuard`         | VPS  | mydomain.net (UDP)          | 51820  | Túnel `VPN` cifrado                            |
| `File Browser`      | VPS  | files.vps.mydomain.net      | 8085   | Gestor de archivos                             |
| `Navidrome`         | VPS  | navidrome.mydomain.net      | 4533   | Servidor de música                             |
| `RomM`              | VPS  | romm.mydomain.net           | 8080   | Emulador de consolas retro                     |
| `API`               | VPS  | mydomain.net/api (internal) | 4000   | Backend de la aplicación                       |
| `Front`             | VPS  | mydomain.net                | 80     | Frontend de la aplicación                      |
| `SSH`               | VPS  | mydomain.net                | 22     | Acceso remoto a la terminal                    |
| `SSH (PC)`          | VPS  | mydomain.net                | 2022   | Túnel SSH hacia `PC`                           |
| `SSH (PC - WSL)`    | VPS  | mydomain.net                | 2222   | Túnel SSH hacia `PC`                           |
| `SSH (RPI)`         | VPS  | mydomain.net                | 2023   | Túnel SSH hacia `RPI`                          |

| SERVICIO            | NODO | URL                         | PUERTO | DESCRIPCIÓN                                    |
|---------------------|----- |-----------------------------|--------|------------------------------------------------|
| `Shutdown`          | RPi  | API (internal)              | 22     | Apagado remoto                                 |
| `Reboot`            | RPi  | API (internal)              | 22     | Reinicio remoto                                |
| `File Browser`      | RPi  | files.rpi.mydomain.net      | 8085   | Gestor de archivos                             |
| `Torrent`           | RPi  | torrent.rpi.mydomain.net    | 8899   | Cliente torrent                                |

| SERVICIO            | NODO | URL                         | PUERTO | DESCRIPCIÓN                                    |
|---------------------|----- |-----------------------------|--------|------------------------------------------------|
| `Wake`              | RPi  | API (internal)              | 22     | Encendido remoto                               |
| `Shutdown`          | PC   | API (internal)              | 22     | Apagado remoto                                 |
| `Reboot`            | PC   | API (internal)              | 22     | Reinicio remoto                                |
| `File Browser`      | PC   | files.pc.mydomain.net       | 8085   | Gestor de archivos                             |
| `Jellyfin`          | PC   | jellyfin.mydomain.net       | 8096   | Servidor multimedia                            |
| `Torrent`           | PC   | torrent.mydomain.net        | 8899   | Cliente torrent                                |
| • `Sunshine`        | PC   | sunshine.mydomain.net       | 47990  | Servidor de streaming                          |
| `ACE Step`          | PC   | acestep.mydomain.net        | 7860   | Generación de música                           |
| `ComfyUI`           | PC   | comfyui.mydomain.net        | 8188   | Generación de imágen y vídeo                   |
| • `Open WebUI`      | VPS  | openwebui.mydomain.net      | 8081   | Interfaz para modelos `LLM`                    |
| `Ollama`            | PC   | WireGuard (internal)        | 11434  | Servidor de modelos `LLM`                      |
| `K-Desktop`         | PC   | WireGuard (internal)        | 2501   | Ejecución de comandos remotos                  |

### • Sunshine

| SERVICIO            | PROTOCOL | PUERTO      |
|---------------------|----------|-------------|
| `Portal`            | HTTPS    | 47990       |
| `Emparejamiento`    | HTTPS    | 47984       |
| `Emparejamiento`    | HTTP     | 47989       |
| `Control de Stream` | TCP      | 48010       |
| `Vídeo y Audio`     | UDP      | 47998-48000 |
| `Audio`             | UDP      | 48002       |
| `Micrófono`         | UDP      | 48004       |

### • Open WebUI

| SERVICIO            | PUERTO                                           |
|--------------------|---------------------------------------------------|
| `ComfyUI`           | http://10.0.0.2:8188                             |
| `ComfyUI Model`     | Flux 2 Klein 9B fp8.safetensors                  |
| `ComfyUI Image`     | 512x512                                          |
| `ComfyUI Steps`     | 4                                                |
| `ComfyUI prompt`    | 439                                              |
| `ComfyUI ckpt_name` | 433                                              |
| `ComfyUI width`     | 438                                              |
| `ComfyUI height`    | 438                                              |
| `ComfyUI steps`     | 430                                              |
| `ComfyUI seed`      | 430                                              |

---

## VPS

### Creacion y Acceso

1. **Crear VPS** con tu proveedor preferido y obtener IP
2. **Usar claves SSH** en lugar de autenticacion por contraseña
3. **Cambiar contraseña root** si es necesario: `passwd root`

### Configuracion SSH

**Generar clave SSH:**
```bash
ssh-keygen -t ed25519 -C "identificador"
chmod 700 ~/.ssh
chmod 600 ~/.ssh/authorized_keys
```

**Archivo de configuracion SSH** (`~/.ssh/config`):
```ini
Host [NombreServidor]
  HostName [IPServidor]
  Port 22
  User root
  IdentityFile ~/.ssh/identificador
```

**Hardening SSH** (`/etc/ssh/sshd_config`):
```ini
PermitRootLogin prohibit-password
PubkeyAuthentication yes
PasswordAuthentication no
```

Aplicar cambios:
```bash
systemctl restart ssh
```

### Usuario y Seguridad

**Crear usuario con sudo:**
```bash
adduser [usuario]
usermod -aG sudo [usuario]
```

**Ocultar banner de login:**
```bash
touch ~/.hushlogin
```

**Configurar Fail2ban:**
```bash
sudo apt update
sudo apt install fail2ban -y
sudo systemctl enable fail2ban
sudo systemctl start fail2ban

sudo fail2ban-client status sshd
```

### Docker

```bash
curl -fsSL https://get.docker.com | sudo sh
sudo usermod -aG docker [usuario]
newgrp docker
docker run --rm hello-world && docker rmi hello-world
```

### Herramientas de Compilacion

```bash
sudo apt update
sudo apt install build-essential -y
```

---

## Licencia

Este proyecto esta licenciado bajo la WTFPL - [Do What the Fuck You Want to Public License](http://www.wtfpl.net/about/).

---

<div align="center">

**🤖 Desarrollado por Kobayashi82 🤖**

*"Keep it local. Keep it free"*
