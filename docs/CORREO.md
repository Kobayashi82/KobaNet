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
| Tu buzón | El usuario con el que entras, en minúsculas. Mejor uno que no des a nadie (ver abajo) |
| Tus direcciones públicas | Las que das a la gente, separadas por espacios (`tú otro`). Llegan a tu buzón |
| Contraseña del correo | Una larga: no hay protección contra intentos repetidos en el correo |
| ¿Por dónde se envía? | **1** Brevo · **2** otro relay · **3** ninguno (solo recibir) |
| Usuario y clave SMTP | Los del paso 3 |
| ¿Webmail en `https://mail.tudominio.net`? | Sí, si quieres leerlo desde el navegador |

Al final te enseña los registros DNS que falten. Si el de `mail` aún no apunta al VPS, el correo arranca solo en
cuanto lo haga.

**Por qué un buzón que no das a nadie:** maddy no deja banear a quien prueba contraseñas en el IMAP (993) ni en el
envío (587). Si el usuario con el que se entra es secreto y tus direcciones públicas son alias suyos, a quien conozca
tu dirección le falta también el usuario. Recibes en todas, y puedes enviar como cualquiera de ellas.

## 6. Configurar el correo en tus dispositivos

**Thunderbird** (*Añadir cuenta de correo → Configurar manualmente*) o cualquier cliente:

| | Entrante | Saliente |
|---|---|---|
| Protocolo | IMAP | SMTP |
| Servidor | `mail.tudominio.net` | `mail.tudominio.net` |
| Puerto | `993` | `587` (Thunderbird propone el 25: cámbialo) |
| Seguridad | SSL/TLS | STARTTLS |
| Usuario | Tu buzón, entero (`buzón@tudominio.net`) | El mismo |

Para enviar con una dirección pública, añádela como identidad en el cliente (en Thunderbird, *Administrar
identidades*) y úsala en el «De».

Mejor clientes que se conecten directamente: Thunderbird, FairEmail, el Mail del iPhone o el Outlook clásico. El
Outlook nuevo y la app de Outlook del móvil pasan tu correo por los servidores de Microsoft (y guardan allí tu
contraseña).

**El webmail** (`https://mail.tudominio.net`): entras con tu buzón y su contraseña. Ves lo mismo que en
Thunderbird. En *Ajustes → Cuentas → Identidades*, añade una por cada dirección pública y **arrastra la principal
al primer puesto**: es la que usa al escribir (al responder elige la del correo). La identidad del buzón no se puede
quitar; déjala abajo para no enviar con ella sin querer. Tras 5 contraseñas mal en 10 minutos banea tu IP una hora, también la de casa (ver «Si algo falla»).

`tú+loquesea@tudominio.net` llega al mismo buzón.

**Separar en carpetas:** lo que llega a cada dirección, o lo reenviado desde otra cuenta (Outlook, Gmail…), puede
ir a su propia carpeta en vez de a la bandeja de entrada. Se apunta en `/etc/maddy/carpetas`, una línea por regla:

```
tu.cuenta@gmail.com: Gmail        # reenviado desde esa cuenta
contacto@tudominio.net: Contacto  # enviado a esa dirección tuya
```

Lo reenviado gana: Gmail reenvía a una dirección tuya, pero acaba en *Gmail*. Lo que no coincide con nada se queda
en la bandeja de entrada. Una carpeta nueva hay que crearla antes (`doas -u maddy maddy imap-mboxes create
buzón@tudominio.net Contacto`, o vuelve a ejecutar `doas ./install.sh`); el archivo se lee con cada correo, sin
reiniciar. Los avisos de Telegram también miran esas carpetas. Si la carpeta no sale en el webmail, suscríbete en
*Ajustes → Carpetas*.

**La extensión del navegador** (*KobaNet*, carpeta `extension/KobaNet` del repositorio; su módulo *Correo*, la
tarjeta del Inicio y la vista completa): tu correo de un vistazo, para leer (no para escribir). Pone en su icono los correos sin leer, avisa con una notificación de Chrome
(con botón para copiar el código, si lo trae) y abre cada correo con el código y el enlace importante destacados, y
un botón para abrirlo en el webmail. Cada correo tiene su botón de borrar (a la papelera; en la papelera, para
siempre) y el icono de la papelera, junto al de actualizar, muestra lo que hay en ella. Habla con `https://mail.tudominio.net/api/`, que solo responde con su token.

1. Descárgala de `https://tudominio.net/extension` (un .zip; la página explica los pasos) y descomprímela en una
   carpeta fija, o usa la carpeta `extension/KobaNet` del repositorio. Chrome → `chrome://extensions` → activa
   **Modo de desarrollador** → **Cargar descomprimida** → elige esa carpeta. Para actualizarla, sustituye lo que hay en
   la carpeta y pulsa recargar en `chrome://extensions` (el token y los ajustes se quedan).
2. Crea su token: en la página de KobaNet, **lápiz → Accesos (la llave) → Nuevo token**. Se ve solo esa vez.
3. En las opciones de la extensión (⚙ en su ventana, o clic derecho en su icono → *Opciones*), apartado
   *Conexión con el VPS* (la usan el Correo, Orange y el VPS): pega el token, **Probar conexión** y **Guardar**. En el
   apartado *Correo* eliges cada cuánto mira, qué carpetas cuentan en el número, el orden de las carpetas, si abrir un
   correo lo marca como leído y si carga las imágenes de internet.

La misma extensión tiene el módulo **VPS**: cómo está el VPS (lo que vio su revisión de cada 15 minutos, con el
disco y la memoria al momento) y si las copias están al día, la del VPS y la que se baja el PC ([COPIAS](COPIAS.md)).
No avisa con notificaciones: de eso ya se encarga el VPS ([AVISOS](AVISOS.md)); solo pone un punto en el icono de la
extensión, rojo si algo falla (o el VPS no responde en 15 minutos) y amarillo si hay avisos. Y **Orange** dibuja lo
gastado cada día del ciclo, con lo que apunta el VPS ([RASPBERRY](RASPBERRY.md)), dice a qué ritmo vas (y, si es el
caso, qué día te quedarías sin datos) y lo compara con el ciclo anterior.

Si usas otro dominio, cambia el servidor en las opciones: Chrome pide permiso para él.

**La app K-Mail** (Android, carpeta `app` del repositorio, [su README](../app/README.md)): lo mismo en el móvil, con un
aviso al momento por cada correo nuevo aunque la app esté cerrada. Se descarga desde el móvil en
`https://mail.tudominio.net/app`. Los avisos salen del VPS por Firebase: hace falta un proyecto de Firebase con la app
Android `net.kobayashi82.mail` y su clave de cuenta de servicio en el VPS como `/etc/projectai/fcm.json` (de root, grupo
maddy, permisos 640; `install.sh` los corrige si ya existe). Sin ella todo funciona menos los avisos.

**Los accesos** (quién puede usar `https://mail.tudominio.net/api/`): en la página de KobaNet, en modo edición
(lápiz), el botón de la llave: **Accesos**. Ahí también está K-Desktop. Cada móvil y cada navegador tiene su propio
token: quitar uno no afecta a los demás.

- **Emparejar un móvil:** *Emparejar móvil* → nombre → sale un código de 6 cifras (10 minutos, un solo uso) que se
  escribe en K-Mail. El panel avisa cuando el móvil lo ha usado. Con la campana se le manda un aviso de prueba.
- **Un navegador nuevo:** *Nuevo token* → nombre → el token se ve solo esa vez: pégalo en las opciones de la extensión.
- **Quitar:** la papelera de cada fila (pide confirmación). Ese móvil o navegador deja de entrar al momento.
- **Correo nuevo también por Telegram:** con él activado, cada correo llega también como mensaje de Telegram (con el
  código y el enlace). Apagado, solo el aviso de K-Mail. Los demás avisos del VPS ([AVISOS](AVISOS.md)) no cambian.

Lo mismo desde la consola del VPS: `kobanet-token` (la lista), `kobanet-token emparejar Móvil` (un código) y
`kobanet-token quitar N`.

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
doas -u maddy maddy imap-acct create otro@tudominio.net    # …sus carpetas…
doas -u maddy maddy imap-acct appendlimit -v 33554432 otro@tudominio.net  # …y límite de 32 MB (sin él, eM Client no mueve ni borra)
doas -u maddy maddy creds password tú@tudominio.net        # cambiar una contraseña
doas -u maddy maddy imap-acct remove viejo@tudominio.net   # borrar un buzón (con su correo)…
doas -u maddy maddy creds remove viejo@tudominio.net       # …y su usuario
doas vi /etc/maddy/aliases && doas rc-service maddy reload # alias, una línea así: «contacto@tudominio.net: buzón@tudominio.net»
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
| eM Client: «No está permitido subir a esta carpeta» al borrar o mover | El buzón no tiene límite de subida: `doas -u maddy maddy imap-acct appendlimit -v 33554432 tú@tudominio.net` y reinicia eM Client. |
| No llega nada al buzón | Revisa el MX (paso 4), el puerto 25 en Clouding y que maddy esté en marcha (`doas rc-service maddy status`). |
| maddy no arranca | Suele ser el certificado: comprueba que `mail.tudominio.net` apunta al VPS y ejecuta `doas /etc/periodic/daily/maddy-certs`. |
| Enviado pero no llega | Mira en Brevo (*Registros*) si rebotó o está retenido, y la carpeta de spam. |
| DKIM o DMARC en FAIL | Faltan los CNAME `brevo1/brevo2._domainkey`, o el dominio no está «Autentificado» en Brevo. |
| El SPF desapareció de Namecheap | Se añadió antes de cambiar *Mail Settings* a Custom MX. Añádelo otra vez. |
| Webmail en blanco o error 502 | `doas rc-service php-fpm84 restart`. |
| K-Mail: no llegan los avisos | En *Accesos*, la fila del móvil debe decir «Avisos activos»: si no, abre la app una vez con conexión. Prueba la campana. En un Xiaomi: *Inicio automático* y batería *Sin restricciones*. Errores: `doas grep push /var/log/messages`. |
| Accesos: «No responde la API del correo» | `doas rc-service projectai-mailapi restart` (crea la carpeta de su socket, `/run/projectai-mailapi`). |
| Webmail: «Error de autenticación» con la contraseña buena | Te ha baneado fail2ban: `doas fail2ban-client set snappymail unbanip <tu IP>`. |

## Anexo: la zona DNS de kobayashi82.net

Copia de *Advanced DNS* en Namecheap (13-12-2026), por si hay que rehacerla. Namecheap no exporta la zona: si
cambia algo, actualiza esta tabla. TTL `Automatic` en todos.

| Tipo | Host | Valor |
|---|---|---|
| MX (en *Mail Settings → Custom MX*) | `@` | `mail.kobayashi82.net.`, prioridad `10` |
| A | `@` | `187.33.158.32` (el VPS) |
| A | `mail` | `187.33.158.32` |
| A | `cloud1` | `217.71.206.20` |
| TXT | `@` | `v=spf1 include:spf.brevo.com -all` |
| TXT | `@` | `brevo-code:2aab8c36c00afe27e9496459e8b635bd` |
| TXT | `_dmarc` | `v=DMARC1; p=reject;` |
| CNAME | `brevo1._domainkey` | `b1.kobayashi82-net.dkim.brevo.com.` |
| CNAME | `brevo2._domainkey` | `b2.kobayashi82-net.dkim.brevo.com.` |
| CNAME | `acemusic`, `acestep`, `anyone`, `auth`, `comfyui`, `drive`, `echo`, `files`, `fitness`, `gitea`, `gitea.pc`, `gpu-swap`, `jellyfin`, `kdesktop`, `kobaweb`, `log`, `mission-control`, `moonlight`, `msfs`, `openwebui`, `radar`, `radio`, `sunshine`, `torrent`, `vault`, `www` | `kobayashi82.net.` (uno por cada host) |

No hay comodín `*`: cada servicio nuevo necesita su CNAME.
