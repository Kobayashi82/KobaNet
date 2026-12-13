<div align="center">

# 🏠 KobaNet

**Tu VPS como puerta de entrada a casa.**

Encender el PC desde cualquier sitio y entrar a tus servicios (Jellyfin, ComfyUI, K-Desktop…) con HTTPS<br>
y un solo inicio de sesión. Y si quieres, tu correo, tus repos, tus contraseñas, tus archivos y K-Log, en el mismo VPS.

**Español** · [English](README.en.md)

![La página de KobaNet: el inicio con sus secciones](docs/images/kobanet.jpg)

</div>

> **Nombre:** antes se llamaba ProjectAI. Por dentro sigue así (`projectai-hub`, `/etc/projectai`…) para que
> `install.sh` pueda actualizar las instalaciones que ya existen sin mover nada.

## Cómo encaja

```
                         Internet
                            │
  VPS (Alpine) ─────────────┼──────────────────────────────────────────
    Caddy (HTTPS) ── Authelia (inicio de sesión) ── la página de KobaNet
    Opcional: correo · Gitea · Vaultwarden · FileBrowser · K-Log
                            │ túnel WireGuard
              ┌─────────────┴─────────────┐
         PC 10.0.0.2                 Raspberry 10.0.0.3
         K-Desktop y servicios       enciende el PC (paquete mágico)
```

- **Encender el PC:** la página se lo pide a la Raspberry por el túnel, y ella manda el paquete mágico en la red de
  casa. Funciona aunque tu conexión tenga CG-NAT, porque el túnel lo abren el PC y la Raspberry hacia el VPS.
- **Entrar a los servicios:** los añades desde la página y quedan en `servicio.tudominio.net` (o
  `tudominio.net/servicio/`), detrás de Authelia. No hay que reiniciar nada.
- **Apagar, reiniciar o abrir programas en el PC:** con K-Desktop, también desde la página.

## Guías

| Guía | Para qué |
|---|---|
| [VPS](docs/VPS.md) | **Empieza aquí:** cómo está organizado el VPS, dónde está cada cosa y cómo se conecta |
| [INSTALAR](docs/INSTALAR.md) | Montar el VPS desde cero, paso a paso |
| [RASPBERRY](docs/RASPBERRY.md) | Preparar la Raspberry para que encienda el PC |
| [PAGINA](docs/PAGINA.md) | Usar la página: secciones, tarjetas, imágenes, en casa o fuera, K-Desktop |
| [CORREO](docs/CORREO.md) | Tu correo `tú@tudominio.net` (maddy + Brevo), el webmail, la extensión, K-Mail y los accesos |
| [GITEA](docs/GITEA.md) | Una copia de tus repos del Gitea de casa |
| [VAULTWARDEN](docs/VAULTWARDEN.md) | Tus contraseñas, con las apps de Bitwarden |
| [FILEBROWSER](docs/FILEBROWSER.md) | Una carpeta de archivos en `drive.tudominio.net` |
| [BUZON](docs/BUZON.md) | Mensajes entre dos Claudes de cuentas distintas, para coordinar dos proyectos |
| [SHARE](docs/SHARE.md) | Punto de encuentro de K-Fitness y Weight Tracker |
| [KLOG](docs/KLOG.md) | Tus películas y juegos en `log.tudominio.net`, sincronizado con K-Movies |
| [RADAR](docs/RADAR.md) | El servidor de K-Radar (radar de amigos) en `radar.tudominio.net` y su app en `/app` |
| [GUIAS](docs/GUIAS.md) | Las guías y mapas de juegos, con tu progreso, dentro de la página |
| [COPIAS](docs/COPIAS.md) | Las copias de seguridad diarias y cómo restaurar en un VPS nuevo |
| [AVISOS](docs/AVISOS.md) | Avisos por correo y Telegram, y actualizaciones automáticas |

## Instalación rápida

1. Crea un VPS con Alpine y tu llave SSH, abre los puertos y apunta el DNS ([INSTALAR](docs/INSTALAR.md), paso 0).
2. En el VPS, como root:

   ```sh
   apk add git
   git clone https://gitea.kobayashi82.net/Kobayashi82/KobaNet.git && cd KobaNet
   ./install.sh
   ```

3. Responde las preguntas del principio; después instala y arranca todo solo.

Para actualizar más adelante: `git pull` y `doas ./install.sh`. No vuelve a preguntar lo que ya sabe ni toca tus
claves, usuarios o datos.

## Seguridad

- Por SSH solo entra tu usuario, con su llave. Nunca root ni con contraseña. fail2ban banea a quien insiste.
- Todo lo web pasa por Authelia, salvo lo que tiene su propio login (correo, Gitea, Vaultwarden, K-Desktop).
- El hub y Authelia solo escuchan dentro del VPS: desde Internet o desde el túnel solo se llega a ellos a través de
  Caddy.
- Lo que escribes en la página se valida antes de llegar a Caddy, y si Caddy no acepta un cambio, se queda con la
  configuración anterior.

## Qué hay en el repositorio

| Carpeta | Qué es |
|---|---|
| `install.sh` | El instalador. Se puede ejecutar las veces que quieras: la segunda vez actualiza. |
| `hub/` | La página y su API (Node, sin dependencias). |
| `buzon/` | Buzón: mensajes entre dos Claudes ([BUZON](docs/BUZON.md)). |
| `share/` | Fitness share: donde se encuentran K-Fitness y Weight Tracker ([SHARE](docs/SHARE.md)). |
| `log/` | K-Log: tus películas y juegos, sincronizado con K-Movies ([KLOG](docs/KLOG.md)). |
| `radar/` | K-Radar: el radar de amigos, servidor y app de Android ([su README](radar/README.md), [RADAR](docs/RADAR.md)). |
| `app/` | K-Mail, la app de Android del correo ([su README](app/README.md)). |
| `android/` | KobaNet para Android: la página como app, con el inicio de sesión dentro ([su README](android/README.md)). |
| `extension/` | Las extensiones de Chrome: *KobaNet* (accesos, correo, datos de Orange y estado del VPS), y *KobaNet (lanzador)*, que solo abre la página. |
| `shared/` | Código que comparten la extensión y K-Mail. |
| `config/` | Plantillas de configuración: Caddy, Authelia, WireGuard, correo, Gitea, avisos… |
| `openrc/` | Los servicios que arrancan con el VPS. |
| `scripts/` | Usuarios de la web, máquinas nuevas en el túnel, espejos de Gitea, copias y restauración. |
| `rpi/` | k-wake, el programa de la Raspberry. |
| `docs/` | Las guías. |

Hay otras dos ramas: `con-docker` (la misma idea con Docker Compose) y `antiguo` (la versión anterior).

## Desarrollo

```sh
cd hub
npm install      # solo TypeScript y sus tipos, para comprobar el código
npm run check    # comprobar tipos
npm test         # pruebas de la validación y del Caddyfile generado
```

`hub/public/kd.css` viene de K-Desktop: si cambia allí, se copia aquí.
