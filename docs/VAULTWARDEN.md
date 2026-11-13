# Vaultwarden: tus contraseñas

Un servidor compatible con Bitwarden en `https://vault.tudominio.net`. Usas las apps oficiales de Bitwarden
(extensión del navegador, móvil y escritorio), pero con tu servidor.

- **Las contraseñas se cifran en tu dispositivo** con tu contraseña maestra antes de salir: el VPS solo guarda datos
  cifrados.
- **Si el VPS se cae**, las apps tienen una copia local: puedes seguir viendo y copiando contraseñas, pero no guardar
  cambios hasta que vuelva.
- **Nadie puede registrarse:** las cuentas se crean invitando desde el panel de administración, que está detrás de
  Authelia.
- La bóveda tiene su propio login (las apps no pueden pasar por Authelia), y fail2ban banea tras 5 fallos.
- Con el correo propio montado, envía invitaciones y avisos de inicio de sesión desde `vault@tudominio.net`.
- Va en la copia diaria ([COPIAS](COPIAS.md)). **Sin tu contraseña maestra ninguna copia sirve**: apúntala en papel.

## 1. Instalarlo

- **DNS:** lo cubre el comodín `*.tudominio.net` (si no, un `CNAME` `vault` → `tudominio.net`).
- **Instalador:** pregunta 8. No pregunta nada más.
- **En la página:** añádelo como **Enlace** (`https://vault.tudominio.net`), no como servicio.

## 2. Crear tu cuenta

1. Entra en **`https://vault.tudominio.net/admin`** (te pide el login de Authelia).
2. **Users → Invite User**, con tu correo.
3. Abre el enlace del correo de invitación y **crea la cuenta**. La **contraseña maestra**: larga (una frase de 4 o 5
   palabras va bien) y que no uses en otro sitio. **No se puede recuperar**: si la olvidas, se pierde todo.

   Sin correo propio: tras invitar, ve a `https://vault.tudominio.net`, pulsa «Crear cuenta» y usa el correo invitado.
4. **Activa el 2FA:** en la bóveda, *Configuración → Seguridad → Inicio de sesión en dos pasos → Aplicación de
   autenticación*. **Guarda el código de recuperación**: es lo único que te deja entrar si pierdes el móvil.

## 3. Pasar las contraseñas desde KeePassXC

1. En KeePassXC: **Base de datos → Exportar → Archivo XML de KeePass**. Ese archivo lleva tus contraseñas **sin
   cifrar**.
2. En la bóveda: **Herramientas → Importar datos**, formato **KeePass 2 (xml)**. Los grupos pasan a ser carpetas.
3. **Borra el XML** (y vacía la papelera) en cuanto termine.
4. Comprueba que están todas. Los adjuntos de KeePassXC no se importan: súbelos a mano si tienes alguno.

Guarda el `.kdbx` unas semanas por si acaso, pero sin seguir usándolo.

## 4. Las apps

En todas, **antes de iniciar sesión**, elige el servidor: en la pantalla de inicio de sesión, el selector de región →
**Autoalojado** → `https://vault.tudominio.net`.

- **Navegador:** extensión «Bitwarden Password Manager». Desactiva el gestor de contraseñas del propio navegador.
- **Móvil:** «Bitwarden Password Manager», y actívala como servicio de autorrelleno.
- **Windows:** Bitwarden Desktop (bitwarden.com/download).

## Día a día

| Para | Haz |
|---|---|
| Actualizar | `doas apk upgrade` (también se hace solo los sábados) |
| Reiniciar | `doas rc-service vaultwarden restart` |
| Ver su registro | `doas tail -f /var/log/vaultwarden/vaultwarden.log` |
| Cambiar ajustes | `/etc/conf.d/vaultwarden` y reiniciar |
| Probar el correo | `/admin` → *SMTP Email Settings* → *Send test email* |
| Quitar un baneo | `doas fail2ban-client set vaultwarden unbanip <IP>` |

## Si algo falla

| Síntoma | Qué hacer |
|---|---|
| La app dice que el servidor no es compatible | Vaultwarden es más viejo que la app: `doas apk upgrade`. |
| Error de certificado | Falta el DNS de `vault`, o Caddy aún no ha sacado el certificado (espera un minuto). |
| No llega la invitación | Mira el spam y prueba *Send test email* en `/admin`. |
| «Username or password is incorrect» siendo correcta | Distingue mayúsculas. Tras 5 fallos te banea: `doas fail2ban-client status vaultwarden`. |
| No arranca | `doas tail /var/log/vaultwarden/vaultwarden.log`. |
