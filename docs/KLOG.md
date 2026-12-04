# K-Log

Tu registro de **películas y juegos**, en `https://log.tudominio.net`: lo que has visto y jugado, con notas, diario,
resumen y filtros. Las películas se sincronizan con **K-Movies** en los dos sentidos (historial y Pendientes).

- Detrás de **Authelia**, como la página. Sin Authelia solo van `/sync/` (por donde entra K-Movies, con su clave) y
  `/public/` (la vista pública, si la enciendes).
- El programa está en la carpeta [`log/`](../log) de este repo; se instala en `/opt/klog` y sus datos van en `/var/lib/klog`.
- Gasta unos 60 MB de RAM. Los pósters y portadas se guardan en `/var/lib/klog/images` (unos 30–80 MB; no van en la
  copia: se vuelven a descargar).

## 1. Antes de instalar

**DNS:** en Namecheap, un `CNAME` `log` → `tudominio.net` (si no tienes el comodín `*`).

## 2. El instalador

Pregunta **10**: «¿Montar K-Log aquí?». No pregunta nada más. Las claves se ponen después, desde la propia página.

## 3. Después, en la página

En **⚙ Settings**:

| Qué | Para qué | Dónde se saca |
|---|---|---|
| **TMDb** | Añadir películas | [themoviedb.org/settings/api](https://www.themoviedb.org/settings/api) (la misma que en K-Movies) |
| **Twitch** (ID de cliente y secreto) | Los juegos (IGDB) | [dev.twitch.tv/console/apps](https://dev.twitch.tv/console/apps): aplicación nueva, tipo **Confidencial**, URL de redirección `http://localhost` (hace falta tener la verificación en dos pasos en Twitch) |
| **K-Movies** → *Create sync key* | La sincronización | Se enseña una vez: cópiala a K-Movies |

Y desde ahí mismo: importar los juegos de **Backloggd** (el JSON de la extensión Toolkittd), exportar las películas a
**Letterboxd** y descargar o restaurar una copia.

## 4. La vista pública

Para enseñárselo a alguien sin darle tu login: **Settings → Public page**. Queda en `https://log.tudominio.net/public/`,
de solo lectura (ni añadir, ni editar, ni los ajustes), sin tus notas de texto y con lo que elijas: películas, juegos
y tus notas de estrellas. Se pide a los buscadores que no la indexen. Apagada, esa dirección responde «no es pública».

## 5. Conectar K-Movies

En K-Movies, **Ajustes → K-Log**: dirección `https://log.tudominio.net` y la clave. **Conectar y sincronizar**.

- La primera vez guarda antes una copia de tu biblioteca (`kmovies-before-klog.db`, en la carpeta de datos de
  K-Movies) y enlaza cada visionado con el mismo de la web (misma película y mismo día): no se duplica nada.
- Después, mientras K-Movies está abierto, lo que cambias en él llega a la web al momento (también si lo cierras
  justo después) y lo de la web llega a K-Movies en menos de 30 s. Si cambias lo mismo en los dos sitios, gana lo
  último.

## 6. Copias

La copia diaria del VPS ([COPIAS](COPIAS.md)) lleva `klog.db` y `config.json` (con las claves). Además, en la página:
**Settings → Backup** descarga todo en un archivo, y **Restore** lo vuelve a poner (antes guarda una copia de lo que
había en `/var/lib/klog/before-restore-….json`).

## 7. Día a día

| Qué | Cómo |
|---|---|
| Estado | `rc-service klog status` |
| Reiniciar | `doas rc-service klog restart` |
| Registro | `doas tail -f /var/log/klog.log` |
| Actualizar el programa | Lo de abajo (solo K-Log), o el instalador entero ([INSTALAR](INSTALAR.md), *Día a día*), que también lo actualiza |

**Actualizar solo K-Log.** Haz push de KobaNet en el Gitea de casa; el espejo lo copia al del VPS al momento
([GITEA](GITEA.md)). Después, en el VPS (usa tu copia de KobaNet, `~/KobaNet` como en [INSTALAR](INSTALAR.md), *Día a día*;
hace lo mismo que `install.sh` y no toca `/var/lib/klog`):

```sh
cd ~/KobaNet && git pull -q
doas sh -c "rm -rf /opt/klog.new && install -d -m 755 /opt/klog.new \
  && cp -R log/src log/public log/package.json /opt/klog.new/ && chown -R root:root /opt/klog.new \
  && chmod -R a+rX,go-w /opt/klog.new && rm -rf /opt/klog && mv /opt/klog.new /opt/klog && rc-service klog restart"
```

Luego recarga la página con Ctrl+F5 para que el navegador coja el JavaScript nuevo.

## 8. Problemas

| Síntoma | Qué pasa |
|---|---|
| K-Movies dice «K-Log no acepta esa clave» | Se creó una clave nueva en la página: pon la nueva en K-Movies. |
| K-Movies dice «En esa dirección no hay un K-Log» | La dirección está mal, o Caddy no deja pasar `/sync/` sin Authelia (mira `/etc/projectai/Caddyfile`). |
| Los juegos salen sin portada | Falta la clave de Twitch, o Twitch la ha caducado: ponla otra vez en Settings. |
| El instalador no puede descargar K-Log | El repo no está en el Gitea del VPS o es privado (ver el punto 1). |
