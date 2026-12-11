<div align="center">

# 🏠 KobaNet

**Your VPS as the front door to your home.**

Turn on the PC from anywhere and reach your services (Jellyfin, ComfyUI, K-Desktop…) over HTTPS<br>
with a single login. And if you want, your email, repos, passwords, files and K-Log, on the same VPS.

[Español](README.md) · **English**

![The KobaNet page: the home page with its sections](docs/images/kobanet.jpg)

</div>

> **Name:** it used to be called ProjectAI. Inside it still is (`projectai-hub`, `/etc/projectai`…) so that
> `install.sh` can update existing installs without moving anything.

## How it fits together

```
                         Internet
                            │
  VPS (Alpine) ─────────────┼──────────────────────────────────────────
    Caddy (HTTPS) ── Authelia (login) ── the KobaNet page
    Optional: email · Gitea · Vaultwarden · FileBrowser · K-Log
                            │ WireGuard tunnel
              ┌─────────────┴─────────────┐
         PC 10.0.0.2                 Raspberry 10.0.0.3
         K-Desktop and services      turns on the PC (magic packet)
```

- **Turning on the PC:** the page asks the Raspberry through the tunnel, and it sends the magic packet on the home
  network. It works even if your connection is behind CG-NAT, because the PC and the Raspberry open the tunnel towards
  the VPS.
- **Reaching your services:** you add them from the page and they end up at `service.yourdomain.net` (or
  `yourdomain.net/service/`), behind Authelia. Nothing needs restarting.
- **Shutting down, restarting or opening programs on the PC:** with K-Desktop, also from the page.

## Guides

The guides are in Spanish.

| Guide | What for |
|---|---|
| [VPS](docs/VPS.md) | **Start here:** how the VPS is organised, where everything is and how it connects |
| [INSTALAR](docs/INSTALAR.md) | Setting up the VPS from scratch, step by step |
| [RASPBERRY](docs/RASPBERRY.md) | Preparing the Raspberry to turn on the PC |
| [PAGINA](docs/PAGINA.md) | Using the page: sections, cards, pictures, home or away, K-Desktop |
| [CORREO](docs/CORREO.md) | Your email `you@yourdomain.net` (maddy + Brevo), webmail, the extension, K-Mail and access |
| [GITEA](docs/GITEA.md) | A copy of your repos from the Gitea at home |
| [VAULTWARDEN](docs/VAULTWARDEN.md) | Your passwords, with the Bitwarden apps |
| [FILEBROWSER](docs/FILEBROWSER.md) | A files folder at `drive.yourdomain.net` |
| [KLOG](docs/KLOG.md) | Your films and games at `log.yourdomain.net`, synced with K-Movies |
| [RADAR](docs/RADAR.md) | The K-Radar server (friends radar) at `radar.yourdomain.net` and its app at `/app` (in Spanish) |
| [GUIAS](docs/GUIAS.md) | The game guides and maps, with your progress, inside the page |
| [COPIAS](docs/COPIAS.md) | Daily backups and how to restore on a new VPS |
| [AVISOS](docs/AVISOS.md) | Notices by email and Telegram, and automatic updates |

## Quick install

1. Create an Alpine VPS with your SSH key, open the ports and point the DNS ([INSTALAR](docs/INSTALAR.md), step 0).
2. On the VPS, as root:

   ```sh
   apk add git
   git clone https://gitea.kobayashi82.net/Kobayashi82/KobaNet.git && cd KobaNet
   ./install.sh
   ```

3. Answer the questions at the start; then it installs and starts everything by itself.

To update later: `git pull` and `doas ./install.sh`. It doesn't ask again what it already knows, and doesn't touch
your keys, users or data.

## Security

- Only your user gets in over SSH, with its key. Never root, never with a password. fail2ban bans whoever insists.
- Everything web goes through Authelia, except what has its own login (email, Gitea, Vaultwarden, K-Desktop).
- The hub and Authelia only listen inside the VPS: from the internet or the tunnel they can only be reached through
  Caddy.
- What you type in the page is validated before it reaches Caddy, and if Caddy rejects a change, it keeps the previous
  configuration.

## What's in the repository

| Folder | What it is |
|---|---|
| `install.sh` | The installer. Run it as many times as you like: the second time it updates. |
| `hub/` | The page and its API (Node, no dependencies). |
| `log/` | K-Log: your films and games, synced with K-Movies ([KLOG](docs/KLOG.md)). |
| `radar/` | K-Radar: the friends radar, server and Android app ([its README](radar/README.en.md), [RADAR](docs/RADAR.md)). |
| `app/` | K-Mail, the Android email app ([its README](app/README.md)). |
| `android/` | KobaNet for Android: the page as an app, with the login inside ([its README](android/README.md)). |
| `extension/` | The Chrome extensions: *KobaNet* (access, email, Orange mobile data and VPS status), and *KobaNet (lanzador)*, which only opens the page. |
| `shared/` | Code shared by the extension and K-Mail. |
| `config/` | Configuration templates: Caddy, Authelia, WireGuard, email, Gitea, notices… |
| `openrc/` | The services that start with the VPS. |
| `scripts/` | Web users, new machines on the tunnel, Gitea mirrors, backups and restore. |
| `rpi/` | k-wake, the Raspberry's program. |
| `docs/` | The guides. |

There are two other branches: `con-docker` (the same idea with Docker Compose) and `antiguo` (the previous version).

## Development

```sh
cd hub
npm install      # only TypeScript and its types, to check the code
npm run check    # type check
npm test         # tests of the validation and the generated Caddyfile
```

`hub/public/kd.css` comes from K-Desktop: if it changes there, it's copied here.
