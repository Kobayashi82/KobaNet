# Tu correo en el VPS

Para tener `tú@tudominio.net` en tu propio VPS, con webmail. Ejemplo real: `koba@kobayashi82.net`.

```
Recibir:  remitente ──► mail.tudominio.net (tu VPS) ──► tu buzón ──► Thunderbird, móvil o webmail
Enviar:   Thunderbird ──► tu VPS ──► Brevo ──► destinatario
```

- **Recibir** va directo a tu VPS, sin terceros. Si el VPS se cae, los remitentes reintentan durante días: no se
  pierde nada, solo llega tarde.
- **Enviar** pasa por **Brevo** (gratis, unos 300 correos al día), porque Clouding bloquea la salida de correo y porque
  un VPS sin historial acaba en spam.
- Lo que te hace independiente es **el dominio**: si cambias de servidor o de proveedor, cambias el DNS y sigues con
  la misma dirección.

Sigue los pasos en orden. Si solo quieres recibir, sáltate el 3.

## 1. Namecheap: el dominio

En **Domain List → tudominio.net**:

- **Auto-Renew activado** (y *Domain Privacy* también). Si el dominio caduca, pierdes el correo y el acceso a todas
  las cuentas que dependan de esa dirección.
- Si usabas el reenvío gratuito de Namecheap (*Redirect Email*), dejará de funcionar en el paso 4: apunta esas
  direcciones para recrearlas como alias.

## 2. Clouding: el cortafuegos

Abre los puertos TCP `25` (recibir), `587` (tu cliente envía) y `993` (tu cliente lee).

## 3. Brevo: para enviar

1. **Crea la cuenta** en [brevo.com](https://www.brevo.com). Si tu dirección nueva aún no recibe correo, regístrate
   con otra y cámbiala después. Pide datos de «empresa»: tu nombre y «uso personal».
2. **Activa la verificación en dos pasos con app**, no por correo (si el VPS se cae, el código no te llegaría).
3. **Autentica el dominio:** *Configuración → Remitentes, dominio, IP → Dominios → Añadir dominio*:
   - Dominio `tudominio.net`, **sin subdominio de marca** y método **Manual**.
   - Te da 4 registros: copia el **código Brevo** y los dos **DKIM** para el paso 4. El DMARC no hace falta.
   - Cuando estén en el DNS, pulsa **Autenticar dominio**: debe quedar **Autentificado**.
4. **Clave SMTP:** *Configuración → SMTP y API → SMTP → Generar clave SMTP*. Cópiala al momento (solo se ve una vez)
   y apunta también el usuario (`xxxxxxx@smtp-brevo.com`). El instalador te pide los dos.

## 4. Namecheap: los registros DNS

**Advanced DNS.** Primero, abajo del todo, **Mail Settings → Custom MX** (si lo cambias después, Namecheap te borra
el SPF). En *Host* va solo lo de antes del dominio.

| Tipo | Host | Valor |
|---|---|---|
| MX (en *Mail Settings*) | `@` | `mail.tudominio.net`, prioridad `10` |
| A | `mail` | La IP del VPS |
| TXT | `@` | `v=spf1 include:spf.brevo.com -all` (sin Brevo: `v=spf1 -all`) |
| TXT | `_dmarc` | `v=DMARC1; p=reject;` |
| TXT | `@` | El `brevo-code:…` que te dio Brevo |
| CNAME | `brevo1._domainkey` | El que te dio Brevo (`b1.tudominio-net.dkim.brevo.com`) |
| CNAME | `brevo2._domainkey` | El que te dio Brevo (`b2.tudominio-net.dkim.brevo.com`) |

Quedan dos TXT en `@` (el SPF y el de Brevo), y es correcto. Si ya había un SPF, se modifica, no se añade otro.

## 5. El instalador

Es la pregunta 6 de `install.sh` (si ya tenías KobaNet, al volver a ejecutarlo solo pregunta lo que falta):

| Pregunta | Qué responder |
|---|---|
| ¿Montar tu correo aquí? | Sí |
| Tu dirección | Lo de antes de `@tudominio.net`, en minúsculas |
| Contraseña del correo | Una larga: no hay protección contra intentos repetidos en el correo |
| ¿Por dónde se envía? | **1** Brevo · **2** otro relay · **3** ninguno (solo recibir) |
| Usuario y clave SMTP | Los del paso 3 |
| ¿Webmail en `https://mail.tudominio.net`? | Sí, si quieres leerlo desde el navegador |

Al final te enseña los registros DNS que falten. Si el de `mail` aún no apunta al VPS, el correo arranca solo en
cuanto lo haga.

## 6. Configurar el correo en tus dispositivos

**Thunderbird** (*Añadir cuenta de correo → Configurar manualmente*) o cualquier cliente:

| | Entrante | Saliente |
|---|---|---|
| Protocolo | IMAP | SMTP |
| Servidor | `mail.tudominio.net` | `mail.tudominio.net` |
| Puerto | `993` | `587` (Thunderbird propone el 25: cámbialo) |
| Seguridad | SSL/TLS | STARTTLS |
| Usuario | La dirección entera | La dirección entera |

Mejor clientes que se conecten directamente: Thunderbird, FairEmail, el Mail del iPhone o el Outlook clásico. El
Outlook nuevo y la app de Outlook del móvil pasan tu correo por los servidores de Microsoft (y guardan allí tu
contraseña).

**El webmail** (`https://mail.tudominio.net`): entras con tu dirección y su contraseña. Ves lo mismo que en
Thunderbird. Tras 5 contraseñas mal en 10 minutos banea tu IP una hora, también la de casa (ver «Si algo falla»).

`tú+loquesea@tudominio.net` llega al mismo buzón.

## 7. Comprobar

1. **Recibir:** escribe desde Gmail a tu dirección. Llega en segundos.
2. **Enviar:** escribe desde Thunderbird a tu Gmail. En Brevo (*Transaccional → Tiempo real*) sale **Entregado**.
   Los primeros pueden caer en spam: el dominio aún no tiene reputación.
3. **Autenticación:** en Gmail, el correo → **⋮ → Mostrar original**: **SPF, DKIM y DMARC: PASS**. Si pasan los tres,
   todo está bien y lo del spam es solo reputación: márcalo como «No es spam», añádete a contactos y responde desde
   Gmail. Mejora sola con el uso.
4. **Brevo:** ya funcionando, en *Configuración → Seguridad → IP autorizadas*, deja solo la IP del VPS. Así una clave
   robada no sirve desde otro sitio.

## Día a día

```sh
doas -u maddy maddy creds create otro@tudominio.net        # otro buzón: usuario y contraseña…
doas -u maddy maddy imap-acct create otro@tudominio.net    # …y sus carpetas
doas -u maddy maddy creds password tú@tudominio.net        # cambiar una contraseña
doas -u maddy maddy imap-acct remove viejo@tudominio.net   # borrar un buzón (con su correo)…
doas -u maddy maddy creds remove viejo@tudominio.net       # …y su usuario
doas vi /etc/maddy/aliases && doas rc-service maddy reload # alias, una línea así: «contacto@tudominio.net: tú@tudominio.net»
doas grep maddy /var/log/messages | tail                   # su registro
```

**Cambiar de dirección** (no se puede renombrar un buzón): crea el nuevo, pon un alias de la vieja a la nueva y
cambia la dirección donde la uses (Brevo, Vaultwarden, Gitea, `NOTIFY_TO` en `/etc/projectai/projectai.conf`).
Después borra el buzón viejo; el alias se queda para que no se pierda lo que llegue.

**Cambiar la clave de Brevo:** genera otra en Brevo, borra `/etc/maddy/relay.conf` y vuelve a ejecutar
`doas ./install.sh`: como falta, te la pide.

## Si algo falla

| Síntoma | Qué hacer |
|---|---|
| Thunderbird no encuentra el servidor | El saliente debe ser 587 con STARTTLS, no el 25. |
| No llega nada al buzón | Revisa el MX (paso 4), el puerto 25 en Clouding y que maddy esté en marcha (`doas rc-service maddy status`). |
| maddy no arranca | Suele ser el certificado: comprueba que `mail.tudominio.net` apunta al VPS y ejecuta `doas /etc/periodic/daily/maddy-certs`. |
| Enviado pero no llega | Mira en Brevo (*Registros*) si rebotó o está retenido, y la carpeta de spam. |
| DKIM o DMARC en FAIL | Faltan los CNAME `brevo1/brevo2._domainkey`, o el dominio no está «Autentificado» en Brevo. |
| El SPF desapareció de Namecheap | Se añadió antes de cambiar *Mail Settings* a Custom MX. Añádelo otra vez. |
| Webmail en blanco o error 502 | `doas rc-service php-fpm84 restart`. |
| Webmail: «Error de autenticación» con la contraseña buena | Te ha baneado fail2ban: `doas fail2ban-client set snappymail unbanip <tu IP>`. |
