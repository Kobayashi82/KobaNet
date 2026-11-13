# Gitea en el VPS (espejo del de casa)

Guía para montar en el VPS una **copia de tus repos** del Gitea de casa, y volver a hacerlo si cambias de VPS.

## Cómo funciona

```
PC (casa)                                         VPS
Gitea  http://localhost:3000   ── push mirror ──►  Gitea  https://gitea.tudominio.net
  ↑ tú haces git push aquí        (en cada commit       (copia: no se toca a mano)
                                   y cada 8 h)
```

- **El Gitea de casa es el bueno.** Tú sigues haciendo `git push` a `localhost:3000` como siempre.
- Cada repo de casa tiene un **espejo de envío** (*push mirror*): después de cada push, Gitea copia ramas y etiquetas
  al del VPS. Por si el VPS no estaba disponible, lo repite cada 8 h.
- **El del VPS es solo una copia.** Si haces push allí directamente, el siguiente espejo lo sobrescribe.
- **Lo que no se copia:** releases y sus archivos, issues, wiki. Solo el código (ramas y etiquetas).
- Un repo puede tener varios espejos a la vez: el del VPS convive con otros, como uno a GitLab.
- **Sin Authelia delante:** `git` no puede pasar su inicio de sesión. Gitea tiene el suyo: nadie puede registrarse y
  sin entrar no se ve nada (ni la lista de repos).

## 1. Clouding

Nada nuevo: va por el 443, que ya está abierto. Ocupa unos 120 MB más tus repos (los míos: unos 750 MB). Con 10 GB de
disco sobra. 1 core y 2 GB de RAM van bien: Gitea usa unos 165 MB en reposo.

## 2. DNS (Namecheap)

Si tienes el comodín `*` apuntando al VPS, no hace falta nada. Si no, en *Advanced DNS*:

| Tipo | Host | Valor |
|---|---|---|
| `CNAME Record` | `gitea` | `tudominio.net.` |

El nombre tiene que ser **`gitea`**: el instalador configura `gitea.tudominio.net` en Caddy y en Gitea. Con otro
nombre, Caddy no lo reconoce y el navegador da `ERR_SSL_PROTOCOL_ERROR`.

> **En la página de ProjectAI, añádelo como «Enlace», no como «Servicio».** Ya tiene su bloque en Caddy: como
> servicio, el hub crearía otro con el mismo nombre (el formulario ya no deja: `gitea` está reservado). Como enlace
> (*Añadir servicio → Qué es: Enlace*, dirección `https://gitea.tudominio.net`) solo sale su baldosa, con su estado.

## 3. El instalador

`doas ./install.sh`. Gitea es la **pregunta 7/7**:

| Pregunta | Qué responder |
|---|---|
| ¿Montar Gitea aquí? | **1** sí. |
| Tu usuario en Gitea | **El mismo que en el Gitea de casa** (`Kobayashi82`). Así los repos quedan en las mismas rutas (`Kobayashi82/K-Desktop`). |

La contraseña la genera él. Te la enseña en el resumen final (`entra como … con la contraseña …`): apúntala.

Si Gitea ya estaba instalado, conserva los secretos de `/etc/gitea/app.ini` y la base de datos, y no pregunta el
usuario.

## 4. Primera entrada

1. Abre `https://gitea.tudominio.net` y entra con tu usuario y la contraseña del resumen. Te pide cambiarla.
2. Recomendado: tu avatar → *Configuración → Seguridad* → **autenticación en dos pasos**.
3. Tu avatar → *Configuración → Aplicaciones* → **Generar token**:
   - Nombre: `espejo`
   - Permisos: **repository: lectura y escritura**, **organization: lectura y escritura**, **user: lectura y escritura**
     (el script crea los repos y las organizaciones que falten).
   - Cópialo: solo se ve una vez.

## 5. Los espejos (en el PC)

Con el script, desde la carpeta del repo de ProjectAI en el PC (necesita Node):

```powershell
$env:DOMAIN = "tudominio.net"
$env:VPS_TOKEN = "<el token del paso 4>"
node scripts/gitea-mirrors.mjs
```

Para cada repo del Gitea de casa:

1. Crea en el VPS su organización, si no existe.
2. Crea el repo en el VPS, privado.
3. Le añade el espejo, que sincroniza en cada commit y cada 8 h.
4. Lanza la primera copia.

Los repos que ya tienen espejo los deja como están, así que se puede ejecutar cuando quieras. Con `--replace` los
rehace todos, por ejemplo si cambias el token.

Para entrar en el Gitea de casa usa la credencial que git tiene guardada para `localhost:3000`. Si no hay ninguna,
pon también `$env:HOME_TOKEN`, un token del Gitea de casa con *repository: escritura* y *user: lectura*.

**A mano**, para un repo: en el Gitea de casa, el repo → *Configuración → Repositorio → Espejos* → *Añadir espejo*:

| Campo | Valor |
|---|---|
| Dirección | `https://gitea.tudominio.net/Kobayashi82/<repo>.git` |
| Usuario | `Kobayashi82` |
| Contraseña | El token del VPS |
| Sincronizar al hacer commit | ✔ |
| Intervalo | `8h` |

Si el repo aún no existe en el VPS, el primer envío lo crea, privado. En los de una organización, la organización
tiene que existir antes.

## 6. Comprobar

- En el Gitea de casa, el repo → *Configuración → Repositorio → Espejos*: la fecha del último envío, y el error si lo
  hubo. Ahí está también el botón para sincronizar a mano.
- En `https://gitea.tudominio.net` tienen que salir los repos con sus commits.

## Día a día

- **Repo nuevo en casa:** vuelve a ejecutar `node scripts/gitea-mirrors.mjs` (con `DOMAIN` y `VPS_TOKEN`), o añade el
  espejo a mano.
- **No borres el token `espejo`** del VPS: los espejos lo usan, y sin él dejan de funcionar todos.
- **Cambiar el token:** genera uno nuevo y ejecuta el script con `--replace`. Después borra el viejo.
- **Espacio:** `doas du -sh /var/lib/gitea/git` y `df -h /`.
- **Registros:** `tail -f /var/log/gitea/gitea.log`.

## Si algo falla

| Síntoma | Causa y solución |
|---|---|
| `ERR_SSL_PROTOCOL_ERROR` o no carga | El DNS no es `gitea` o aún no ha propagado (`Resolve-DnsName gitea.tudominio.net`). Caddy saca el certificado solo en cuanto resuelve. Si sigue: `grep gitea /var/log/projectai/caddy.log`. |
| Pide el login de Authelia | Lo añadiste como servicio desde la página: bórralo de ahí. |
| Espejo con `authentication failed` / 401 | Token borrado, caducado o sin permisos: genera otro y ejecuta el script con `--replace`. |
| Espejo con `reference already exists` | Dos espejos al mismo destino empujando a la vez. Deja solo uno y sincroniza otra vez. |
| Espejo con `403` creando el repo | El token no tiene *user: escritura* (repos tuyos) u *organization: escritura* (repos de una organización). |
| No arranca | `doas rc-service gitea status` y `/var/log/gitea/`. |

## Lo aprendido

- El usuario `gitea` de Alpine tiene `www-data` como grupo, el mismo que Caddy. Por eso `app.ini`, que tiene los
  secretos, es `600 gitea:www-data` y las carpetas son `750`: Caddy no puede leerlos.
- La herramienta `gitea admin` hay que ejecutarla como el usuario `gitea` y desde `/var/lib/gitea`:
  `doas -u gitea sh -c 'cd /var/lib/gitea && gitea admin … --config /etc/gitea/app.ini'`.
- Los espejos de envío solo copian git. Si quieres copia de las releases, hay que hacerla aparte.
