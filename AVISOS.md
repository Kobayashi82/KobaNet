# Avisos (correo y Telegram) y actualizaciones del VPS

Guía de cómo el VPS te avisa por correo y por Telegram cuando algo falla, y cómo se mantiene actualizado solo.

## Cómo funciona

```
cada 15 min   projectai-check    ¿servicios en marcha? ¿disco, memoria? ¿copia reciente?
                                  └─ si algo CAMBIA ─► projectai-notify ─┬─► maddy (vps@) ─► tu buzón
                                                                         └─► Telegram (tu cuenta de avisos) ─► tu móvil
cada día 02:00 projectai-backup   └─ si falla ───────► projectai-notify
sábado 03:00   projectai-upgrade  apk upgrade, reinicia servicios ─► te cuenta qué ha cambiado
                                  └─ kernel nuevo ─► reinicia el VPS
al arrancar    projectai-boot     ─► «VPS reiniciado» con el estado de los servicios
```

- **Solo escribe cuando algo cambia**: un problema nuevo, uno que se ha resuelto o un servicio que ha tenido que
  rearrancar. Si un problema sigue igual, no repite el correo cada 15 minutos.
- **Un servicio parado se intenta arrancar una vez** antes de avisar. Si arranca, te llega «Servicio rearrancado»;
  si no, «Problema en el VPS».
- **Kernel nuevo: reinicio automático.** Si la actualización del sábado trae kernel nuevo, te manda el correo de lo
  actualizado y reinicia el VPS un minuto después (vuelve en unos 30 segundos y todo arranca solo). Al arrancar te
  llega **«VPS reiniciado»** con el estado de los servicios. **Si ese segundo correo no llega, algo no ha arrancado
  bien.** Con `AUTO_REBOOT=no` en `projectai.conf` solo te pide que reinicies tú.
- **Cualquier otro reinicio también avisa**: «El VPS se ha reiniciado sin pedirlo» (mantenimiento de Clouding, un
  corte, o un `doas reboot` tuyo).
- **`doas reboot` no pide contraseña** (solo eso, sin argumentos; `reboot -f`, `poweroff` o cualquier otra cosa
  siguen pidiéndola).
- Los correos salen de **`vps@tudominio.net`**, una cuenta de maddy que solo sirve para enviar (no tiene buzón), y
  llegan a **`NOTIFY_TO`** (por defecto, tu buzón).
- **Con `TELEGRAM=yes`, cada aviso va también por Telegram**, desde una cuenta de Telegram tuya para esto (con su
  número) a tu cuenta personal. Llega al momento al móvil y va por otro camino: **funciona aunque el correo esté
  caído**. Basta con que llegue por uno de los dos.

## Qué revisa cada 15 minutos

| Qué | Avisa cuando |
|---|---|
| Servicios: WireGuard, Authelia, Caddy, el hub, SSH, fail2ban, crond y los opcionales que tengas (maddy, PHP del webmail, Gitea, Vaultwarden, FileBrowser) | Está parado y no vuelve a arrancar |
| Disco del VPS | Pasa del 90 % (si se llena, se para todo) |
| Disco de FileBrowser | Pasa del 95 % |
| Memoria | Quedan menos de 150 MB disponibles |
| Copia de seguridad diaria | La última tiene más de 26 horas |

El estado de la última revisión está en `/var/lib/projectai-check/state` (vacío = todo bien).

> **Límites:** si se cae **maddy**, el correo no puede salir, pero Telegram sí (si lo tienes); sin Telegram, lo
> reintenta cada 15 minutos y llega cuando maddy vuelve (que la revisión intenta arrancar). Si se cae el VPS entero
> no hay aviso de ningún tipo: te enteras porque el PC deja de bajar las copias (su ventana, [COPIAS.md](COPIAS.md)),
> y al volver te llega «El VPS se ha reiniciado sin pedirlo».

## Telegram

El VPS inicia sesión con **una cuenta de Telegram tuya solo para avisos** (con su propio número), como si fuera otra
app de Telegram, y desde ella te escribe a tu cuenta personal. Usa Telethon (`py3-telethon` de Alpine).

**Montarlo** (pregunta 10 del instalador, o en cualquier momento `doas projectai-telegram --setup`):

1. En **https://my.telegram.org**, con la cuenta de avisos: *API development tools* → crea una aplicación (título y
   nombre corto cualquiera). Te da un **api_id** (número) y un **api_hash** (cadena larga).
2. El asistente pide: el `api_id`, el `api_hash` (no se ve al escribirlo), tu **@usuario personal** (a quien
   escribe), el número de la cuenta de avisos (`+34…`), el **código** que le llega a esa cuenta y, si la tiene, su
   contraseña de verificación en dos pasos.
3. Al terminar te llega «✅ Avisos del VPS activados» al móvil.

**Dónde queda:** `/etc/projectai/telegram.conf` (claves y destinatario) y `/etc/projectai/telegram.session` (la
sesión iniciada), los dos 600 root, y van en la copia diaria.

> **La sesión da acceso completo a esa cuenta de Telegram.** Por eso la cuenta es solo para esto. Aparece en
> *Ajustes → Dispositivos* de esa cuenta como «KobaNet VPS» (o «ProjectAI VPS», si la sesión se inició antes del cambio de nombre): si algún día crees que se ha visto comprometida,
> ciérrala desde ahí y vuelve a ejecutar `--setup`. Las copias no van cifradas: tenlo en cuenta si las sacas del PC.

- Telegram a veces limita cuentas nuevas que usan su API (sobre todo con números virtuales). Si pasara, el correo
  sigue funcionando y el registro dice por qué falló Telegram.
- Con números, el destinatario tiene que estar en los contactos de la cuenta de avisos; con @usuario, no.

## El instalador

Sin preguntas: lo monta siempre.

- `/usr/local/sbin/projectai-notify` (envía un aviso por correo y Telegram: `echo "texto" | projectai-notify "Asunto"`).
- Con `TELEGRAM=yes`: `py3-telethon`, `/usr/local/sbin/projectai-telegram`, y si aún no hay sesión, su asistente.
- `/etc/periodic/15min/projectai-check` y `/etc/periodic/weekly/projectai-upgrade` (los ejecuta crond).
- `/usr/local/sbin/projectai-boot` y su servicio `projectai-boot` (de `openrc/projectai-boot`): el aviso al arrancar.
  Se activa pero no se arranca al instalar (arrancarlo es lo que manda el correo).
- En `/etc/doas.d/projectai.conf`, la excepción para `doas reboot` sin contraseña.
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
| Mandarte un aviso de prueba (correo y Telegram) | `echo prueba \| doas /usr/local/sbin/projectai-notify "Prueba"` |
| Volver a iniciar la sesión de Telegram, o cambiar a quién escribe | `doas projectai-telegram --setup` (enter deja lo que ya había) |
| ¿Está lista la sesión de Telegram? | `doas projectai-telegram --check && echo sí` |
| Quitar Telegram | `TELEGRAM=no` en `projectai.conf` (y cierra la sesión en *Dispositivos* de esa cuenta) |
| Ver qué se ha avisado | `grep -E 'projectai-(notify\|upgrade)' /var/log/messages` |
| Avisar a otra dirección | `NOTIFY_TO=otra@direccion` en `/etc/projectai/projectai.conf` |
| ¿Hace falta reiniciar? | `ls /lib/modules/$(uname -r)`: si no existe, sí (kernel nuevo instalado) |
| Reiniciar | `doas reboot` (sin contraseña) |
| Que el sábado no reinicie solo | `AUTO_REBOOT=no` en `/etc/projectai/projectai.conf` |

## Si algo falla

| Síntoma | Causa y solución |
|---|---|
| No llega ningún aviso | `echo prueba \| doas /usr/local/sbin/projectai-notify "Prueba"` y mira `grep projectai-notify /var/log/messages`. ¿maddy en marcha? ¿Spam? |
| No llega por Telegram | `grep projectai-notify /var/log/messages` dice por qué. «la sesión no está iniciada»: `doas projectai-telegram --setup`. Cuenta limitada por Telegram: mira la app de esa cuenta. |
| «could not send» en el registro | maddy parado o la contraseña de `vps@` no coincide: borra `/etc/projectai/notify.conf` y vuelve a ejecutar `install.sh` (crea otra). |
| Avisa de un problema que ya está resuelto | Llegará «Resuelto» en la siguiente revisión (como mucho 15 minutos). |
| Un servicio se rearranca una y otra vez | Mira su registro: algo lo tumba. Los avisos seguirán llegando cada vez. |
| Tras un reinicio no llega «VPS reiniciado» | ¿Vuelve a responder `ssh VPS`? Si sí: `rc-status` (algo parado) y `grep projectai /var/log/messages`. Si no: consola de Clouding. |

## Lo aprendido

- `apk add` no actualiza lo que ya está instalado: hace falta `apk upgrade`. Y `apk upgrade -q` no lista los
  paquetes, así que no se pueden contar.
- Tras actualizar musl u openssl, los servicios siguen con las versiones viejas en memoria hasta que se reinician.
- Con un kernel nuevo, los módulos del que está en marcha desaparecen de `/lib/modules`: así se sabe que hay que
  reiniciar. Cargar un módulo nuevo (por ejemplo `loop`) fallaría hasta reiniciar.
