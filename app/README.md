# K-Mail

El correo del VPS en Android: leer, buscar, marcar como no leído, mover y borrar, con un aviso al momento por cada
correo nuevo (también con la app cerrada). No redacta ni envía: para eso está SnappyMail.

- **Página**: `www/` (HTML y CSS) y `src/` (JS, se empaqueta con esbuild en `www/app.js`). Lo común con la extensión
  KobaNet está en `../shared/` y se copia a `src/shared/` al compilar (`scripts/share.mjs`).
- **Android**: `android/`, proyecto de Capacitor 9 (paquete `net.kobayashi82.mail`). Lo propio en Java es poco:
  `MainActivity.java` (abrir la ficha de K-Mail en los ajustes de Android).
- **Servidor**: la API del correo del VPS (`projectai-mailapi`) y los avisos de `projectai-mailwatch`
  (ver [docs/CORREO.md](../docs/CORREO.md)).

## Lo que no está en git

| Archivo | Qué es | Dónde guardarlo |
|---|---|---|
| `android/app/google-services.json` | Configuración de Firebase de la app (proyecto `kobanet-correo`) | Se vuelve a descargar de la consola de Firebase |
| `android/keystore/k-mail.jks` + `android/keystore.properties` | La firma del APK y sus contraseñas | **Vaultwarden**. Sin ellos no se puede actualizar la app instalada: habría que desinstalarla |
| `/etc/projectai/fcm.json` (en el VPS) | Clave de la cuenta de servicio de Firebase, para mandar los avisos | Se genera otra en Firebase → Configuración → Cuentas de servicio |

## Compilar

Hace falta en el PC: Node 24, JDK 21 (`winget install Microsoft.OpenJDK.21`) y el SDK de Android con las variables
`JAVA_HOME` y `ANDROID_HOME` de usuario. La primera vez, `npm install` en esta carpeta.

```powershell
powershell -ExecutionPolicy Bypass -File app\compilar.ps1
```

Deja el APK firmado en `app\dist\K-Mail-<versión>.apk`. Para una versión nueva, sube `versionCode` (y `versionName`)
en `android/app/build.gradle` y `version` en `package.json`.

## Instalar en el móvil

1. Pasa el APK al móvil y ábrelo (Android pedirá permitir instalar apps de esa fuente).
2. En la página de KobaNet: lápiz → **Accesos** (la llave) → **Emparejar móvil** → código de 6 cifras (10 minutos,
   una vez). Desde la consola del VPS también: `kobanet-token emparejar Móvil`.
3. En la app: servidor `https://mail.kobayashi82.net`, el código y un nombre → **Emparejar**.
4. **Xiaomi (MIUI)**: Ajustes → Aplicaciones → K-Mail → *Inicio automático* activado y *Ahorro de batería: Sin
   restricciones*. Sin eso, al quitarla de recientes MIUI no deja que lleguen los avisos. (En la app: Ajustes →
   *Abrir los ajustes de K-Mail*.)

Los dispositivos emparejados se ven y se quitan en **Accesos** (o `kobanet-token`, `kobanet-token quitar N`).

## Avisos

`projectai-mailwatch` manda por Firebase (HTTP v1) un mensaje *notification* de prioridad alta por cada correo nuevo a
cada dispositivo emparejado. Android lo pinta solo, en el canal «Correo nuevo», aunque la app esté cerrada; al tocarlo
se abre ese correo. Los tokens que Firebase da por muertos se borran solos. Si no llegan:

| Qué pasa | Qué mirar |
|---|---|
| Nunca llega ninguno | En la app, Ajustes → «Avisos: activados en el VPS». Si no, ábrela una vez con red |
| Llegan solo con la app abierta | Inicio automático y batería sin restricciones (Xiaomi) |
| Dejaron de llegar | `doas grep push /var/log/messages` en el VPS |
