# Vaultwarden en el VPS (tus contraseñas)

Guía para montar **Vaultwarden**, un servidor compatible con Bitwarden, en `https://vault.tudominio.net`, pasar las
contraseñas desde KeePassXC y volver a hacerlo si cambias de VPS.

## Cómo funciona

```
Navegador (extensión Bitwarden) ─┐
Móvil (app Bitwarden)            ├─► https://vault.tudominio.net ─► Caddy ─► Vaultwarden 127.0.0.1:8222
PC (app de escritorio)           ┘          /admin ─► Authelia primero
```

- Usas las **apps oficiales de Bitwarden** (extensión, móvil, escritorio). Solo tienes que decirles que tu servidor
  es `https://vault.tudominio.net` en vez del de Bitwarden.
- **Las contraseñas van cifradas en tu dispositivo** con tu contraseña maestra antes de salir. El VPS solo guarda
  datos cifrados: ni quien entrara en él podría leerlas.
- **Si el VPS se cae**, las apps guardan una copia local cifrada: puedes seguir leyendo y copiando contraseñas. Lo
  que no puedes es guardar cambios hasta que vuelva.
- **Nadie puede registrarse.** Las cuentas se crean invitando desde el panel de administración.
- **Sin Authelia en la bóveda**: las apps no saben pasar por su inicio de sesión. Vaultwarden tiene el suyo, y
  fail2ban banea a quien falle 5 veces. **El panel `/admin` sí va detrás de Authelia**, y por eso no pide otra
  contraseña propia.
- **Correo**: Vaultwarden envía invitaciones, avisos de «inicio de sesión desde un dispositivo nuevo» y códigos de
  2FA por correo a través de maddy, con la cuenta `vault@tudominio.net`, que solo sirve para enviar (no tiene buzón).
  Sin el correo propio montado, funciona igual pero sin correos.
- **Copias**: la base de datos, su clave y la configuración van en la copia diaria ([COPIAS.md](COPIAS.md)).
  **Sin la contraseña maestra, ninguna copia sirve de nada**: apúntala en papel y guárdala en un sitio seguro.

## Por qué viene de Alpine edge

Desde las versiones 2026.8 de las apps de Bitwarden hace falta Vaultwarden **1.37.2 o más nuevo**, y Alpine 3.23
estable trae la 1.36.0. El instalador añade edge como repositorio **etiquetado**:

```
@edge-community https://dl-cdn.alpinelinux.org/alpine/edge/community
```

Un repositorio etiquetado solo se usa para lo que se le pide explícitamente (`vaultwarden@edge-community`). El resto
del sistema sigue en la versión estable, y `apk upgrade` actualiza Vaultwarden desde edge y lo demás desde estable.
Las librerías que usa (openssl, sqlite…) son las de la estable.

## 1. Clouding

Nada nuevo: va por el 443. Usa unos 50 MB de RAM.

## 2. DNS (Namecheap)

Si tienes el comodín `*` apuntando al VPS, no hace falta nada. Si no, en *Advanced DNS*:

| Tipo | Host | Valor |
|---|---|---|
| `CNAME Record` | `vault` | `tudominio.net.` |

> **En la página de ProjectAI, añádelo como «Enlace», no como «Servicio».** Ya tiene su bloque en Caddy: como
> servicio, el hub crearía otro con el mismo nombre (el formulario ya no deja: `vault` está reservado). Como enlace
> (*Añadir servicio → Qué es: Enlace*, dirección `https://vault.tudominio.net`) solo sale su baldosa, con su estado.

## 3. El instalador

La pregunta 8 de `install.sh`: **¿Montar Vaultwarden aquí?** Con «Sí» (`VAULTWARDEN=yes` en `projectai.conf`):

- Añade el repositorio etiquetado de edge e instala `vaultwarden`, `vaultwarden-web-vault` y `vaultwarden-openrc`.
- Con el correo propio, crea en maddy la cuenta de envío `vault@tudominio.net` con una contraseña aleatoria.
- Escribe `/etc/conf.d/vaultwarden` (de `config/vaultwarden/vaultwarden.conf`, 600 root: tiene la contraseña SMTP).
  Si vuelves a ejecutar el instalador, conserva esa contraseña.
- Instala el filtro y la jaula de fail2ban (`projectai-vaultwarden`).
- Añade el bloque `vault.tudominio.net` a Caddy y arranca el servicio `vaultwarden`.

No pregunta nada más: tu cuenta la creas luego desde el panel.

## 4. Crear tu cuenta

1. Entra en **`https://vault.tudominio.net/admin`**. Te pide el login de Authelia (el de la página de ProjectAI).
2. **Users → Invite User**: escribe tu correo (`tú@tudominio.net`).
3. Te llega un correo de Vaultwarden con la invitación. Pulsa el enlace y **crea la cuenta**:
   - El correo, el que has invitado.
   - **La contraseña maestra**: larga (una frase de 4–5 palabras va bien) y que no uses en ningún otro sitio. **No se
     puede recuperar**: si la olvidas, se pierde todo lo guardado. Apúntala en papel.
4. Sin correo propio: después de invitar, ve a `https://vault.tudominio.net`, pulsa «Crear cuenta» y usa el correo
   invitado (sin invitación no deja).

## 5. Activar 2FA

En la web de la bóveda: **Configuración → Seguridad → Inicio de sesión en dos pasos → Aplicación de autenticación**.
Escanea el QR con tu app de códigos (Aegis, Google Authenticator, la de Microsoft…).

**Guarda el código de recuperación** que te enseña: es lo único que te deja entrar si pierdes el móvil.

## 6. Pasar las contraseñas desde KeePassXC

1. En KeePassXC: **Base de datos → Exportar → Archivo XML de KeePass…** y guárdalo, por ejemplo en el escritorio.
   Ese fichero lleva todas tus contraseñas **sin cifrar**.
2. En la web de la bóveda: **Herramientas → Importar datos**. Formato: **KeePass 2 (xml)**. Elige el fichero e
   importa. Los grupos de KeePassXC pasan a ser carpetas.
3. **Borra el XML** en cuanto termine, y vacía la papelera.
4. Mira que estén todas (el número de elementos) y prueba un par.

Los campos que Bitwarden no tiene (atributos personalizados) pasan como «campos personalizados». Los adjuntos de
KeePassXC no se importan: si tienes alguno, súbelo a mano en el elemento.

> Guarda el `.kdbx` de KeePassXC unas semanas como red de seguridad, sin seguir usándolo (si usas los dos, acaban
> distintos). Para volver algún día: Bitwarden exporta a `.json` sin cifrar y KeePassXC lo importa
> (*Base de datos → Importar → Bitwarden*).

## 7. Las apps

En todas, **antes de iniciar sesión**, elige el servidor: en la pantalla de inicio de sesión, «Acceder a:» o el
selector de región → **Autoalojado** (*self-hosted*) → URL del servidor: `https://vault.tudominio.net`.

| Dónde | App |
|---|---|
| Navegador | Extensión «Bitwarden Password Manager» (Chrome, Edge, Firefox…) |
| Android / iPhone | «Bitwarden Password Manager» de la tienda |
| Windows | Bitwarden Desktop (bitwarden.com/download) |

En el móvil, actívala como **servicio de autorrelleno** del sistema. En el navegador, desactiva el gestor de
contraseñas propio del navegador para que no se peleen.

## Día a día

| Para | Haz |
|---|---|
| Ver el estado | `rc-service vaultwarden status` |
| Reiniciar | `doas rc-service vaultwarden restart` |
| Ver su registro | `doas tail -f /var/log/vaultwarden/vaultwarden.log` |
| Volver a comprimir su web (tras `apk upgrade`; si no, se hace sola esa noche) | `doas /etc/periodic/daily/vaultwarden-precompress` |
| Quién está baneado | `doas fail2ban-client status vaultwarden` |
| Quitar un baneo | `doas fail2ban-client set vaultwarden unbanip <IP>` |
| Actualizar | `doas apk upgrade` (Vaultwarden viene de edge, lo demás de estable) |
| Cambiar ajustes | `/etc/conf.d/vaultwarden` y reiniciar (todas las opciones: `/var/lib/vaultwarden/.env.template`) |
| Probar el correo | `/admin` → *SMTP Email Settings* → *Send test email* |

## Si algo falla

| Síntoma | Causa y solución |
|---|---|
| La app dice que el servidor no es compatible | Vaultwarden más viejo que la app: `doas apk upgrade`. Mira `vaultwarden --version`. |
| `/admin` da error de certificado | Falta el CNAME `vault` en Namecheap, o Caddy no ha pedido aún el certificado (espera un minuto). |
| No llega la invitación | Mira la carpeta de spam. `/admin` → *Send test email*. Mira `grep maddy /var/log/messages`. |
| «Username or password is incorrect» siendo correcta | La contraseña maestra distingue mayúsculas. Tras 5 fallos, fail2ban te banea: `fail2ban-client status vaultwarden`. |
| No arranca | `doas tail /var/log/vaultwarden/vaultwarden.log`. ¿Otro servicio en el 8222? `netstat -tln`. |

## Lo aprendido

- Alpine estable iba por detrás de las apps de Bitwarden (1.36.0 cuando hacía falta 1.37.2): por eso viene de edge.
- Algunas imágenes dejan `/etc/apk/repositories` sin salto de línea al final: añadir una línea con `>>` la pega a la
  anterior y rompe `apk`. El instalador comprueba el salto antes (`add_repo`).
- `maddy creds password` acepta la contraseña por la entrada estándar aunque avise de que no hay terminal: cuidado al
  probarlo, porque la cambia de verdad.
- La web de la bóveda son unos 35 MB de JavaScript y WebAssembly (casi todo, el SDK de cifrado de Bitwarden). Sin
  comprimir tardaba ~15 s en enseñar el login; comprimida en cada visita, el único núcleo del VPS era el cuello de
  botella. Ahora `vaultwarden-precompress` los comprime una vez (`.zst`/`.gz`) y Caddy sirve esos, con caché de una
  semana: la primera carga son ~8 MB, las siguientes salen de la caché del navegador. Las apps y la extensión no
  descargan nada de esto: traen su propio código.
