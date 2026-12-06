# KobaNet para Android

La página de KobaNet como app: una ventana con la web dentro (como la app de K-Desktop), sin nada que configurar.

- Abre `https://kobayashi82.net/` (`res/values/strings.xml`, `server`).
- **El inicio de sesión** (Authelia) sale dentro de la app y, al entrar, vuelve a KobaNet. Marca la casilla de
  recordar la sesión: así dura un mes (`remember_me` en `config/authelia/configuration.yml`).
- **Dentro de la app** se abren el dominio y sus subdominios (KobaNet, Authelia, los servicios) y las direcciones de
  la red de casa (los servicios del PC en modo Local). Lo demás, en el navegador.
- **Atrás** cierra los paneles y menús de KobaNet, vuelve de un servicio a KobaNet y, sin nada detrás, sale.
- Sin red, o con el VPS sin contestar, sale una pantalla con **Reintentar** (`assets/offline.html`); cuando vuelve la
  red, entra sola.
- Descargas: las de los servicios van a las descargas de Android; las que hace la propia página (exportar servicios)
  se guardan en Descargas.
- **El micrófono**: las páginas del dominio que lo piden (el botón de hablar de Echo) lo tienen; la primera vez Android
  pregunta. La cámara y lo demás, nunca. En la web de KobaNet, el marco de los servicios también lo deja (`allow`).
- La página sabe que va en la app por el `User-Agent` (`KobaNetApp/<versión>`) y `window.KobaNetApp`.

Todo el código está en `src/net/kobayashi82/kobanet/MainActivity.java`.

## Compilar y publicar

Hace falta en el PC el JDK (17 o 21, `JAVA_HOME`) y el SDK de Android (`ANDROID_HOME`) con `platforms\android-34`
y `build-tools\36.0.0`. No usa Gradle: `aapt2 → javac → d8 → zipalign → apksigner`.

```powershell
powershell -ExecutionPolicy Bypass -File android\compilar.ps1              # compila: android\dist\KobaNet-<versión>.apk
powershell -ExecutionPolicy Bypass -File android\compilar.ps1 -Publicar    # y lo sube a https://<dominio>/android
```

Para una versión nueva, sube `$Version` al principio de `compilar.ps1`.

**La firma** (`keystore/kobanet.jks` y `keystore/kobanet.jks.password.txt`) se crea la primera vez y no está en git:
guárdala en **Vaultwarden**. Sin ella no se puede actualizar la app instalada (habría que desinstalarla).

## Descargarla

`https://<dominio>/android/` (sin Authelia; la página es `config/android/index.html`), y en KobaNet: lápiz →
**Accesos** → *Descargar KobaNet para Android*. El bloque de Caddy está en `config/caddy/Caddyfile` e `install.sh`
deja la página; el APK lo sube `compilar.ps1 -Publicar`.
