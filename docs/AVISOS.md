# Avisos y actualizaciones

El VPS te avisa por correo (y, si quieres, por Telegram) cuando algo falla, y se mantiene actualizado solo.

## Qué te avisa

- **Cada 15 minutos revisa** que los servicios estén en marcha, que haya disco y memoria, y que la copia de la noche
  se haya hecho. **Solo te escribe cuando algo cambia**: un problema nuevo o uno que se ha resuelto. Si un problema
  sigue igual, no repite el aviso.
- **Un servicio parado lo intenta arrancar** antes de avisarte. Si arranca, te llega «Servicio rearrancado»; si no,
  «Problema en el VPS».
- **Authelia (el login) y el hub tienen que responder**, no basta con que figuren arrancados: si no contestan, te
  llega «Problema en el VPS», porque sin ellos KobaNet da 502.
- **Cada vez que el VPS arranca** te llega «VPS reiniciado» con el estado de los servicios. Si el reinicio no lo
  pediste tú ni la actualización, dice «sin pedirlo» (por ejemplo, mantenimiento de Clouding).
- **Si la copia de la noche falla**, también te avisa.
- **Si se acaba la memoria**, `earlyoom` mata el proceso que más gasta antes de que el VPS se quede colgado (cuando
  quedan menos del 10 % de memoria y del 10 % de swap). La comprobación de 15 minutos lo vuelve a arrancar y te
  avisa. Qué ha matado: `grep earlyoom /var/log/messages`.

Los correos salen de `vps@tudominio.net` y llegan a tu buzón (o a `NOTIFY_TO` de `/etc/projectai/projectai.conf`).

Lo que ve en cada revisión también se puede mirar cuando quieras en el módulo **VPS** de la extensión del navegador
([CORREO](CORREO.md#6-configurar-el-correo-en-tus-dispositivos)): servicios, disco, memoria y las copias, la del VPS y
la del PC.

> **Límites:** si se cae el correo, el aviso llega por Telegram (si lo tienes) o cuando el correo vuelva. Si se cae
> el VPS entero no puede avisar: te enteras porque el PC deja de bajar las copias ([COPIAS](COPIAS.md)).

## Actualizaciones

- **Los sábados a las 00:00** (la noche del viernes al sábado) actualiza los paquetes de Alpine, reinicia los servicios y te cuenta qué ha cambiado.
- **Si hay kernel nuevo, reinicia el VPS** un minuto después. Vuelve en unos 30 segundos y te llega «VPS
  reiniciado». **Si ese aviso no llega, algo no ha arrancado bien.** Para que no reinicie solo:
  `AUTO_REBOOT=no` en `projectai.conf`.
- Ejecutar `install.sh` también actualiza, y además trae las versiones nuevas de Authelia, el webmail y FileBrowser.
- El salto de versión de Alpine (3.23 → 3.24…) nunca se hace solo: es a mano.
- `doas reboot` no pide contraseña (solo eso, sin opciones).

## Telegram

Los avisos también por Telegram: llegan al momento al móvil y **funcionan aunque el correo esté caído**.

El mensaje por **cada correo nuevo** se puede apagar (si ya te avisa la app K-Mail): página de KobaNet → lápiz →
**Accesos** → *Correo nuevo también por Telegram*. Los avisos del VPS (caídas, arranques, actualizaciones) siguen.

El VPS usa **una cuenta de Telegram solo para esto** (con su propio número) y desde ella te escribe a tu cuenta
personal. Para montarlo (pregunta 10 del instalador, o cuando quieras con `doas projectai-telegram --setup`):

1. En **https://my.telegram.org**, con la cuenta de avisos: *API development tools* → crea una aplicación (cualquier
   nombre). Te da un **api_id** y un **api_hash**.
2. El asistente te pide esos dos datos, tu **@usuario personal**, el número de la cuenta de avisos, el **código** que
   le llega y, si tiene, su contraseña de verificación en dos pasos.
3. Te llega «✅ Avisos del VPS activados».

> **La sesión da acceso completo a esa cuenta**, por eso la cuenta es solo para esto. Sale en *Ajustes →
> Dispositivos* de esa cuenta como «KobaNet VPS» (o «ProjectAI VPS» si se inició antes del cambio de nombre): si
> crees que se ha visto comprometida, ciérrala ahí y vuelve a ejecutar `--setup`.

### Otros que avisan por Telegram

K-Radar y el Buzón (docs/BUZON.md) mandan sus avisos con `projectai-telegram`. Cada uno tiene en `/etc/doas.d/` una
regla que solo le deja ejecutar ese programa, sin argumentos; `install.sh` la pone con `TELEGRAM=yes`.

### Correos nuevos por Telegram

Con correo propio (`MAIL=yes`) y Telegram, cada correo que llega te avisa al momento, sin tener ningún programa de
correo abierto. Dice a qué dirección iba, si ha caído en spam y lo que importa: el código de verificación (se copia
tocándolo), el enlace de confirmar / verificar / restablecer y las primeras líneas útiles del texto:

```
📩 Correo para Koba
De: X <info@x.com>
Asunto: 238184 is your X verification code
🔑 238184

Confirm your email address…

Abrir en el correo
```

Lo que cae en spam empieza por «⚠️ Spam para…». Con el webmail (`WEBMAIL=yes`), «Abrir en el correo» lleva a ese
mismo correo en SnappyMail (si la sesión ha caducado, primero pide entrar).

Lo hace el servicio `projectai-mailwatch`: mira cada 15 segundos la bandeja de entrada, la carpeta de spam y las
carpetas propias (Koba, Gmail…, ver «Separar en carpetas» en CORREO.md) de cada buzón (solo lee, no toca el correo).
En una carpeta propia, el aviso lleva su nombre: «📩 Correo para Gmail». No usa IA: código, enlace y resumen salen con reglas fijas, así que es al momento
y no se inventa nada; si un correo no trae código o enlace claro, el aviso va sin ellos. «Para quién» sale de la
dirección a la que te escribieron (`koba@`, `victor@`…); con copia oculta o listas de correo, es el nombre del buzón.
Los avisos del propio VPS (de `vps@`) no se repiten por Telegram (ya llegan por ahí), pero sí avisan en K-Mail. Tampoco
avisan los correos que solo cambian de carpeta (sacar uno de la papelera no avisa de nuevo) o que ya están leídos.

## Día a día

| Para | Haz |
|---|---|
| Ver qué aviso daría por los últimos correos (sin enviar nada; un número al final = cuántos) | `doas sh -c 'set -a; . /etc/projectai/projectai.conf; projectai-mailwatch --test 10'` |
| Dejar de recibir los correos por Telegram | `doas rc-service projectai-mailwatch stop && doas rc-update del projectai-mailwatch` |
| Mandarte un aviso de prueba | `echo prueba \| doas /usr/local/sbin/projectai-notify "Prueba"` |
| Revisar ahora | `doas /etc/periodic/15min/projectai-check` |
| Actualizar ahora | `doas /etc/periodic/weekly/projectai-upgrade` |
| Ver qué se ha avisado | `grep projectai-notify /var/log/messages` |
| Rehacer la sesión de Telegram o cambiar a quién escribe | `doas projectai-telegram --setup` |
| Quitar Telegram | `TELEGRAM=no` en `projectai.conf`, y cierra la sesión en *Dispositivos* de esa cuenta |

## Si algo falla

| Síntoma | Qué hacer |
|---|---|
| No llega ningún aviso | Manda uno de prueba y mira `grep projectai-notify /var/log/messages`. ¿Está en spam? ¿maddy en marcha? |
| No llega por Telegram | El mismo registro dice por qué. Si es «la sesión no está iniciada»: `doas projectai-telegram --setup`. |
| No avisa de los correos nuevos | `doas rc-service projectai-mailwatch status` y `grep projectai-mailwatch /var/log/messages`. |
| «could not send» en el registro | Borra `/etc/projectai/notify.conf` y vuelve a ejecutar `install.sh` (crea la cuenta de envío otra vez). |
| Tras un reinicio no llega «VPS reiniciado» | Si `ssh VPS` funciona, mira `rc-status`. Si no, entra por la consola de Clouding. |
| El VPS responde al ping pero no a SSH ni a la web | Se ha quedado sin memoria. Reinícialo desde el panel de Clouding y luego mira `grep earlyoom /var/log/messages`. |
