# Avisos por correo y actualizaciones del VPS

Guía de cómo el VPS te avisa por correo cuando algo falla y cómo se mantiene actualizado solo.

## Cómo funciona

```
cada 15 min   projectai-check    ¿servicios en marcha? ¿disco, memoria? ¿copia reciente?
                                  └─ si algo CAMBIA ─► projectai-notify ─► maddy (vps@) ─► tu buzón
cada día 02:00 projectai-backup   └─ si falla ───────► projectai-notify
sábado 03:00   projectai-upgrade  apk upgrade, reinicia servicios ─► te cuenta qué ha cambiado
```

- **Solo escribe cuando algo cambia**: un problema nuevo, uno que se ha resuelto o un servicio que ha tenido que
  rearrancar. Si un problema sigue igual, no repite el correo cada 15 minutos.
- **Un servicio parado se intenta arrancar una vez** antes de avisar. Si arranca, te llega «Servicio rearrancado»;
  si no, «Problema en el VPS».
- **Las actualizaciones no reinician el VPS.** Si hay un kernel nuevo, el correo te pide que lo hagas tú
  (`doas reboot`, vuelve en unos 30 segundos y todo arranca solo).
- Los correos salen de **`vps@tudominio.net`**, una cuenta de maddy que solo sirve para enviar (no tiene buzón), y
  llegan a **`NOTIFY_TO`** (por defecto, tu buzón).

## Qué revisa cada 15 minutos

| Qué | Avisa cuando |
|---|---|
| Servicios: WireGuard, Authelia, Caddy, el hub, SSH, fail2ban, crond y los opcionales que tengas (maddy, PHP del webmail, Gitea, Vaultwarden, FileBrowser) | Está parado y no vuelve a arrancar |
| Disco del VPS | Pasa del 90 % (si se llena, se para todo) |
| Disco de FileBrowser | Pasa del 95 % |
| Memoria | Quedan menos de 150 MB disponibles |
| Copia de seguridad diaria | La última tiene más de 26 horas |

El estado de la última revisión está en `/var/lib/projectai-check/state` (vacío = todo bien).

> **Límite:** si el que se cae es **maddy** (el correo), no puede mandarte el aviso. Lo vuelve a intentar cada
> 15 minutos y te llega en cuanto maddy vuelva (y lo arranca él mismo). Si se cae el VPS entero, tampoco hay
> aviso: para eso te enteras porque el PC deja de bajar las copias (su ventana de aviso, ver [COPIAS.md](COPIAS.md)).

## El instalador

Sin preguntas: lo monta siempre.

- `/usr/local/sbin/projectai-notify` (envía un correo: `echo "texto" | projectai-notify "Asunto"`).
- `/etc/periodic/15min/projectai-check` y `/etc/periodic/weekly/projectai-upgrade` (los ejecuta crond).
- Con el correo propio: la cuenta `vps@tudominio.net` en maddy, con una contraseña aleatoria que guarda en
  `/etc/projectai/notify.conf` (600, root), y `NOTIFY_TO` en `projectai.conf` si estaba vacío. La primera vez manda
  un correo de prueba, «Avisos activados».
- Sin correo propio (`MAIL=no`): los avisos solo van a `/var/log/messages`.
- **Además, `install.sh` actualiza el sistema** (`apk upgrade`) cada vez que lo ejecutas, y al final te dice si hay
  que reiniciar por un kernel nuevo.

## Qué se actualiza y cómo

| Qué | Cómo |
|---|---|
| Paquetes de Alpine (kernel, openssl, Caddy, maddy, Gitea, PHP, Vaultwarden de edge…) | Los sábados (`projectai-upgrade`) y cada vez que ejecutas `install.sh` |
| Authelia, SnappyMail, FileBrowser (de GitHub) | Al ejecutar `install.sh` |
| La versión de Alpine (3.23 → 3.24…) | A mano, nunca solo: hay que cambiar `/etc/apk/repositories` y revisar que todo siga funcionando |

## Día a día

| Para | Haz |
|---|---|
| Revisar ahora | `doas /etc/periodic/15min/projectai-check` |
| Actualizar ahora | `doas /etc/periodic/weekly/projectai-upgrade` (o `doas apk upgrade` sin correo) |
| Mandarte un correo de prueba | `echo prueba \| doas /usr/local/sbin/projectai-notify "Prueba"` |
| Ver qué se ha avisado | `grep -E 'projectai-(notify\|upgrade)' /var/log/messages` |
| Avisar a otra dirección | `NOTIFY_TO=otra@direccion` en `/etc/projectai/projectai.conf` |
| ¿Hace falta reiniciar? | `ls /lib/modules/$(uname -r)`: si no existe, sí (kernel nuevo instalado) |

## Si algo falla

| Síntoma | Causa y solución |
|---|---|
| No llega ningún aviso | `echo prueba \| doas /usr/local/sbin/projectai-notify "Prueba"` y mira `grep projectai-notify /var/log/messages`. ¿maddy en marcha? ¿Spam? |
| «could not send» en el registro | maddy parado o la contraseña de `vps@` no coincide: borra `/etc/projectai/notify.conf` y vuelve a ejecutar `install.sh` (crea otra). |
| Avisa de un problema que ya está resuelto | Llegará «Resuelto» en la siguiente revisión (como mucho 15 minutos). |
| Un servicio se rearranca una y otra vez | Mira su registro: algo lo tumba. Los avisos seguirán llegando cada vez. |

## Lo aprendido

- `apk add` no actualiza lo que ya está instalado: hace falta `apk upgrade`. Y `apk upgrade -q` no lista los
  paquetes, así que no se pueden contar.
- Tras actualizar musl u openssl, los servicios siguen con las versiones viejas en memoria hasta que se reinician.
- Con un kernel nuevo, los módulos del que está en marcha desaparecen de `/lib/modules`: así se sabe que hay que
  reiniciar. Cargar un módulo nuevo (por ejemplo `loop`) fallaría hasta reiniciar.
