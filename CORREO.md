# Correo propio en el VPS (maddy + Brevo)

Guía para montar `tú@tudominio.net` desde cero: qué preparar en **Namecheap**, **Clouding** y **Brevo**, qué
responder al **instalador** y cómo configurar el **cliente de correo**. Ejemplo real: `kobayashi82@kobayashi82.net`.

**Cómo funciona:**

```
Recibir:  remitente ──► MX: mail.tudominio.net (VPS, maddy :25) ──► tu buzón ──► Thunderbird/móvil (IMAPS :993)
Enviar:   Thunderbird ──► maddy :587 (tu usuario) ──► Brevo :2525 ──► destinatario
```

- **Recibir** va directo a tu VPS, sin terceros. Si el VPS se cae, los remitentes reintentan durante días: no se
  pierde nada, solo llega tarde.
- **Enviar** pasa por **Brevo** porque Clouding bloquea los puertos **25 y 587 de salida** (el 2525 está abierto) y
  porque una IP de VPS sin historial acaba en spam (sobre todo en Outlook). Brevo ve lo que envías, no lo que recibes.
- La independencia la da **el dominio**: si algún día cambias de servidor o de proveedor, cambias el MX y sigues con la
  misma dirección.

**Orden:** 1 → 2 → 3 → 4 → 5 → 6 → 7. Brevo (paso 3) antes del instalador, porque el instalador pide su clave.
Si se hace sin relay (solo recibir), sáltate el paso 3.

---

## 1. Namecheap: el dominio

En **Domain List → tudominio.net**:

- **Auto-Renew: activado.** Si el dominio caduca, pierdes el correo y con él el acceso a todas las cuentas que
  dependan de esa dirección. Al activarlo pregunta si renovar también *Domain Privacy*: **Yes** (es gratis y oculta
  tus datos en el WHOIS).
- Comprueba que la tarjeta o el saldo de la cuenta estén al día para la renovación.
- El reenvío de correo gratis de Namecheap (*Redirect Email*) **deja de funcionar** al poner tu MX (paso 4). Si usas
  alguna dirección con él, apúntala para recrearla luego como alias en maddy.

## 2. Clouding: cortafuegos

En el panel del servidor → **Firewall**, reglas de entrada TCP:

| Puerto | Para |
|---|---|
| `25` | Recibir correo de otros servidores |
| `587` | Tu cliente envía a maddy (STARTTLS) |
| `993` | Tu cliente lee el buzón (IMAP con SSL/TLS) |

Más los de ProjectAI (80, 443… ver [INSTALAR.md](INSTALAR.md)). Si tienes reglas «Allow all TCP/UDP», ya está abierto.

No hace falta pedir a Clouding que abra el 25 de salida ni que ponga el PTR (DNS inverso): con Brevo no se usan.
Una consecuencia sin importancia: la IP sale en la lista **SpamRats RATS-NoPtr** (solo dice que no tiene PTR).

## 3. Brevo: el relay para enviar

1. **Crea la cuenta** en [brevo.com](https://www.brevo.com) con tu dirección nueva (`tú@tudominio.net`). El correo de
   verificación te llegará cuando el paso 5 esté hecho; si aún no lo está, regístrate con otra y cámbiala después.
   Pide datos de «empresa»: pon tu nombre, tu web y «uso personal».
2. **Verificación en dos pasos con app** (*Configuración → Seguridad → Autenticación de dos factores*), no por correo:
   si el VPS se cae, un código por correo no te llegaría.
3. **Autentica el dominio**: *Configuración* (rueda abajo a la izquierda) → **Remitentes, dominio, IP** → pestaña
   **Dominios** → **Añadir dominio**:
   - Dominio: `tudominio.net` (sin `mail.`, sin `www`).
   - **Subdominio con marca: vacío** (es para enlaces de campañas). Nunca `mail`: ese es tu servidor.
   - Método: **Manual** (el automático entra en Namecheap y puede pisarte el SPF y el DMARC).
   - Te muestra 4 registros: **código Brevo**, **DKIM 1**, **DKIM 2** y **DMARC**. Los tres primeros van en Namecheap
     (paso 4); el DMARC **no** (ya tienes el tuyo, más estricto, y Brevo lo da por bueno).
   - Cuando estén en el DNS: **Autenticar dominio** → debe quedar **Autentificado** («Sin marca» es normal).
4. **Clave SMTP**: *Configuración → SMTP y API* → pestaña **SMTP** → **Generar clave SMTP**, nombre `maddy-vps`.
   **Cópiala al momento** (solo se ve una vez) y apunta el usuario de **Iniciar sesión** (`xxxxxxx@smtp-brevo.com`).
   Allí pone puerto 587: da igual, el instalador usa el **2525**.
5. **Después de la primera prueba** (paso 7): *Configuración → Seguridad → IP autorizadas* → **Autorizar direcciones
   IP** → la IP del VPS, y **Activar** el bloqueo para claves SMTP y API. Así la clave robada no sirve desde otra IP.

El plan gratuito da unos 300 correos al día. Lo enviado se ve en **Transaccional → Registros** (o *Tiempo real*): el
ojo de cada fila muestra su historial (Enviado → Entregado, Diferido, Rebotado…).

## 4. Namecheap: los registros DNS

**Domain List → tudominio.net → Manage → Advanced DNS.** Cada registro se guarda con el **✔ verde**. En *Host* se pone
solo la parte de antes del dominio (Namecheap añade `.tudominio.net`).

**Primero, *Mail Settings* (abajo del todo) → Custom MX.** Hazlo antes de añadir el SPF: al cambiar ese desplegable,
Namecheap borra el SPF de su reenvío, y si ya habías puesto el tuyo se lo lleva también.

| Dónde | Tipo | Host | Valor | Para qué |
|---|---|---|---|---|
| Mail Settings (Custom MX) | MX | `@` | `mail.tudominio.net` · prioridad `10` | Dónde se entrega tu correo |
| Host Records | A | `mail` | IP del VPS | El nombre del servidor de correo |
| Host Records | TXT | `@` | `v=spf1 include:spf.brevo.com -all` | Solo Brevo envía en tu nombre (sin relay: `v=spf1 -all`) |
| Host Records | TXT | `_dmarc` | `v=DMARC1; p=reject;` | Rechazar lo que suplante tu dominio |
| Host Records | TXT | `@` | `brevo-code:…` (cópialo entero de Brevo) | Brevo comprueba que el dominio es tuyo |
| Host Records | CNAME | `brevo1._domainkey` | `b1.tudominio-net.dkim.brevo.com` | Firma DKIM de Brevo con tu dominio |
| Host Records | CNAME | `brevo2._domainkey` | `b2.tudominio-net.dkim.brevo.com` | La segunda clave DKIM |

- Quedan **dos TXT en `@`** (el SPF y el `brevo-code`): es correcto, no se pisan. El SPF es uno solo: si había otro,
  **se modifica**, no se añade un segundo.
- Los valores exactos de `brevo-code` y de los CNAME son los que muestre Brevo; los de la tabla son el formato.
- Comprobar desde PowerShell (preguntando a los DNS de Namecheap, sin esperar a la caché):

```powershell
Resolve-DnsName -Type MX  tudominio.net         -Server dns1.registrar-servers.com
Resolve-DnsName -Type A   mail.tudominio.net    -Server dns1.registrar-servers.com
Resolve-DnsName -Type TXT tudominio.net         -Server dns1.registrar-servers.com
Resolve-DnsName -Type TXT _dmarc.tudominio.net  -Server dns1.registrar-servers.com
```

## 5. El instalador

En el VPS, `doas ./install.sh` (ver [INSTALAR.md](INSTALAR.md)). El correo es la **pregunta 6/8**. Si ProjectAI ya
estaba instalado, al volver a ejecutarlo solo pregunta esto.

| Pregunta | Qué responder |
|---|---|
| ¿Montar tu correo aquí? | **1** (Sí) |
| Tu dirección (lo que va antes de `@tudominio.net`) | Por ejemplo `kobayashi82`. En minúsculas. |
| ¿Qué contraseña para el correo? | La de tu usuario del VPS u otra. Larga: maddy no registra los intentos fallidos, así que fail2ban no lo protege. |
| ¿Por dónde se envía? | **1** Brevo (puerto 2525) · **2** otro relay (`servidor:puerto`) · **3** ninguno, solo recibir |
| Usuario SMTP del relay | El `xxxxxxx@smtp-brevo.com` del paso 3 |
| Clave SMTP del relay (dos veces) | La clave del paso 3 (no se ve al pegarla) |
| ¿Webmail en https://mail.tudominio.net? | **1** (Sí) para leer y escribir desde el navegador (SnappyMail, ver «El webmail» más abajo) |

Lo guarda así:

- `/etc/projectai/projectai.conf`: `MAIL=yes`, `MAIL_RELAY=smtp-relay.brevo.com:2525`, `MAIL_RELAY_USER=…`, `WEBMAIL=yes`.
- La **clave**, solo en `/etc/maddy/relay.conf` (640 root:maddy). No está en git ni en `projectai.conf`.

Después monta maddy, crea el buzón, hace que Caddy saque el certificado de `mail.tudominio.net` y lo copia a maddy
(`/etc/periodic/daily/maddy-certs`, cada día). Si el registro `A` de `mail` aún no apunta al VPS, avisa y maddy
arranca solo en cuanto haya certificado. Al final enseña los registros DNS que faltan.

## 6. El cliente de correo

### Thunderbird (PC)

**☰ → Configuración de la cuenta → Acciones de cuenta → Añadir cuenta de correo**: tu nombre (el que verán los
demás), la dirección y la contraseña → **Configurar manualmente**:

| | Entrante | Saliente |
|---|---|---|
| Protocolo | IMAP | SMTP |
| Servidor | `mail.tudominio.net` | `mail.tudominio.net` |
| Puerto | `993` | `587` |
| Seguridad | SSL/TLS | STARTTLS |
| Autenticación | Contraseña normal | Contraseña normal |
| Usuario | `tú@tudominio.net` | `tú@tudominio.net` |

Thunderbird propone el **25** para el saliente: cámbialo a **587**.

- **Que se abra con Windows, minimizado:** `Win+R` → `shell:startup` → copia ahí un acceso directo de Thunderbird →
  *Propiedades* → *Ejecutar:* **Minimizada**. Thunderbird no lo trae en sus ajustes.
- **A la bandeja:** *Configuración → General*, la opción de minimizar a la bandeja del sistema.
- Cerrado no pierde nada: el correo se queda en el servidor hasta que lo abras.

### Otros clientes

Los mismos datos. Mejor clientes que se conecten **directamente** a tu servidor: Thunderbird (también en Android),
FairEmail, el Mail del iPhone, el Outlook **clásico** de Office. El **Outlook nuevo** de Windows y la app de Outlook del
móvil sincronizan las cuentas IMAP a través de los servidores de Microsoft: si Outlook está caído, tampoco ves tu
correo, y tu contraseña queda guardada en Microsoft.

### El webmail (SnappyMail)

Con `WEBMAIL=yes`, **`https://mail.tudominio.net`** es un webmail: entras con tu usuario del correo (solo `tú` o la
dirección entera) y su contraseña, desde cualquier navegador, sin instalar nada. Lee y envía por el mismo IMAP y SMTP
que Thunderbird, así que ves lo mismo en los dos.

- **Sin Authelia:** tiene su propio login. Los intentos fallidos van a syslog y **fail2ban banea** tras 5 fallos (la
  jaula `snappymail`). Esto protege también tu contraseña del correo, que maddy no vigila.
- **Sin panel de administración** en la web (`/?admin` da 403). Sus ajustes son ficheros que pone el instalador:
  `config/snappymail/application.ini` (título, idioma, contactos…) y `config/snappymail/domain.json` (servidores IMAP y
  SMTP). Tras cambiarlos, vuelve a ejecutar `install.sh`.
- **Cómo está montado:** el código de SnappyMail (de sus releases de GitHub, Alpine no lo tiene) en
  `/usr/share/webapps/snappymail`, solo lectura; sus datos (contactos, ajustes de cada usuario) en
  `/var/lib/snappymail`, que va en la copia diaria. Lo ejecuta PHP-FPM (`php-fpm84`) con su propio usuario
  `snappymail`; los procesos se cierran tras un minuto sin uso (unos 70 MB mientras lo usas, casi nada después).
- Caddy solo deja pasar su `index.php` y los ficheros estáticos: el código interno de la app da 404 desde fuera.
- **Actualizar:** `install.sh` descarga la última versión de la serie 3 (`SNAPPYMAIL_SERIES` al principio del script)
  si hay una nueva.
- Recordar la sesión: en el login, «Recordarme».
- La primera vez pide la **identidad**: el nombre es lo que verán los demás como remitente; la etiqueta (*Label*)
  solo sirve para distinguir varias identidades, se deja vacía. Pon el mismo nombre en Thunderbird.
- **Otras cuentas (Gmail, Outlook) en el webmail: no montado, a propósito.** SnappyMail solo conoce tu dominio (el
  instalador borra sus ejemplos). Gmail funcionaría con una *contraseña de aplicación* y un
  `domains/gmail.com.json` (imap.gmail.com:993 SSL, smtp.gmail.com:587 STARTTLS); Outlook.com/Hotmail no: Microsoft
  quitó el acceso IMAP con contraseña en 2024 (solo OAuth, que SnappyMail no trae). Lo práctico: **reenviar** desde
  Gmail/Outlook a tu dirección.
- **Cuidado con fail2ban:** 5 contraseñas mal en 10 minutos banean tu IP una hora (el doble cada vez), también desde
  casa. Desbanear: `doas fail2ban-client set snappymail unbanip <IP>`. Para probar una contraseña sin ese riesgo:
  `curl.exe --url "imaps://mail.tudominio.net/" --user "tú@tudominio.net"` (lista las carpetas si es buena).

## 7. Comprobar

1. **Recibir:** desde Gmail u Outlook, escribe a `tú@tudominio.net`. Debe aparecer en Thunderbird en segundos.
   `tú+prueba@tudominio.net` llega al mismo buzón.
2. **Enviar:** desde Thunderbird, escribe a tu Gmail. En Brevo (*Transaccional → Tiempo real*) sale **Enviado** y luego
   **Entregado**. Los primeros pueden tardar unos minutos y caer en **spam**: el dominio aún no tiene reputación.
3. **Autenticación:** en Gmail, el correo → **⋮ → Mostrar original**. Arriba: **SPF, DKIM y DMARC: PASS**, con DKIM
   de `tudominio.net`. Si los tres pasan, todo está bien configurado y lo del spam es solo reputación.
4. **Reputación:** en Gmail, **No es spam**; añade tu dirección a los contactos de Gmail y Outlook (en Outlook también
   a *Remitentes y dominios seguros*: `tudominio.net`); y **responde** desde Gmail para crear una conversación de ida y
   vuelta. Con el uso normal mejora sola.
5. **Brevo:** ahora sí, restringe la clave a la IP del VPS (paso 3.5).

## Día a día

```sh
doas -u maddy maddy creds create otro@tudominio.net        # otro buzón: su usuario y contraseña…
doas -u maddy maddy imap-acct create otro@tudominio.net    # …y sus carpetas
doas -u maddy maddy creds password tú@tudominio.net        # cambiar una contraseña
doas -u maddy maddy creds list                             # los usuarios
doas -u maddy maddy imap-msgs list tú@tudominio.net INBOX  # los mensajes de un buzón
doas vi /etc/maddy/aliases                                 # alias: «contacto@tudominio.net: tú@tudominio.net»
doas rc-service maddy reload                               # tras cambiar los alias
doas grep -E 'maddy|maddy-certs' /var/log/messages | tail  # su registro (solo errores y arranques)
```

- **Cambiar la clave de Brevo:** genera otra en Brevo, borra la línea `auth plain` de `/etc/maddy/relay.conf` (o el
  fichero entero) y vuelve a ejecutar `doas ./install.sh`: como falta la clave, la pregunta.
- **El certificado** lo renueva Caddy solo; `maddy-certs` lo copia cada día. A mano: `doas /etc/periodic/daily/maddy-certs`.
- **Cola de salida:** `/var/lib/maddy/remote_queue/`. Vacía = maddy ya lo ha entregado al relay.

## Si algo falla

| Síntoma | Causa y arreglo |
|---|---|
| Thunderbird: «no se puede encontrar un servidor» | El saliente está en el 25 o maddy no escucha en el 587. Pon 587 + STARTTLS; comprueba `ss -tln` en el VPS. |
| No llega nada al buzón | MX mal (paso 4), puerto 25 cerrado en Clouding, o maddy parado (`doas rc-service maddy status`). |
| maddy no arranca | `cd /var/lib/maddy && doas -u maddy maddy run` muestra el error de configuración (el de «bind: permission denied» es normal ahí: sin el servicio no puede usar puertos bajos). |
| maddy: «failed to load …pem» | Falta el certificado: el registro `A` de `mail` no apunta al VPS, o Caddy no tiene el bloque `mail.` (`/etc/projectai/Caddyfile`). |
| Enviado pero no llega | Mira Brevo (*Registros*, el ojo): rebote, diferido o cuenta en revisión. Y la carpeta de spam. |
| Rechazo «Sending outside … is not enabled» | No hay relay (`MAIL_RELAY=none`) o falta la clave en `relay.conf`. |
| El SPF desaparece en Namecheap | Se añadió antes de pasar *Mail Settings* a Custom MX. Vuelve a añadirlo. |
| DKIM o DMARC en FAIL | Los CNAME `brevo1/brevo2._domainkey` no están, o el dominio no está **Autentificado** en Brevo. |
| Webmail: página en blanco o error 502 | PHP-FPM parado: `doas rc-service php-fpm84 status`. Errores de PHP: `doas tail /var/log/php84/snappymail.log`. |
| Webmail: «Error de autenticación» con la contraseña buena | Prueba la misma en Thunderbird. Si es fail2ban: `doas fail2ban-client status snappymail` y `… set snappymail unbanip <IP>`. |
| Webmail: salen gmail.com, hotmail… como dominios | Falta `/var/lib/snappymail/_data_/_default_/domains/disabled`: vuelve a ejecutar `install.sh` (lo crea y borra los ejemplos). |

**Lecciones de la primera vez:**

- `doas` borra las variables de entorno: `DOMAIN=x doas caddy validate …` no funciona; usa
  `doas env DOMAIN=x caddy validate …`.
- En maddy, la opción del saludo SMTP del relay es `hostname` (no `hello`), y `starttls yes` sustituye a
  `attempt_starttls`/`require_tls`.
- La herramienta `maddy` carga toda la configuración: si el certificado no existe, falla hasta para `creds list`.
- SnappyMail, en su primer arranque, copia dominios de ejemplo (uno «default» que acepta cualquier dominio) salvo que
  exista `domains/disabled`. Y en Caddy, `path /a/*/b/*` no cruza barras en el `*` del medio: para bloquear carpetas
  enteras hace falta `path_regexp`.
