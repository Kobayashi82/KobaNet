# Gitea en el VPS

Una copia de tus repos del Gitea de casa en `https://gitea.tudominio.net`, por si el PC no está disponible.

```
PC: Gitea de casa (localhost:3000) ── espejo, en cada commit y cada 8 h ──► VPS: gitea.tudominio.net
       ↑ tú haces git push aquí                                              (solo copia)
```

- **El de casa es el bueno.** Sigues haciendo `git push` a `localhost:3000` como siempre.
- Cada repo de casa tiene un **espejo de envío** que copia sus ramas y etiquetas al VPS tras cada push (y cada 8 h,
  por si el VPS no estaba disponible).
- **El del VPS es solo una copia:** lo que subas allí directamente se pierde en el siguiente envío.
- Solo se copia el código: ni releases ni issues.
- Nadie puede registrarse, y sin entrar no se ve nada.

## 1. Instalarlo

- **DNS:** lo cubre el comodín `*.tudominio.net`. Si no lo tienes, un `CNAME` `gitea` → `tudominio.net`. Tiene que
  llamarse **`gitea`**.
- **Instalador:** pregunta 7. Pon **el mismo usuario que en el Gitea de casa** (`Kobayashi82`), así los repos quedan
  en las mismas rutas. La contraseña la genera él y te la enseña en el resumen final.
- **En la página:** añádelo como **Enlace** (`https://gitea.tudominio.net`), no como servicio.

## 2. Primera entrada

1. Entra en `https://gitea.tudominio.net` con tu usuario y la contraseña del resumen. Te pide cambiarla.
2. Recomendado: tu avatar → *Configuración → Seguridad* → **autenticación en dos pasos**.
3. *Configuración → Aplicaciones* → **Generar token**, llamado `espejo`, con permisos de **lectura y escritura** en
   *repository*, *organization* y *user*. Cópialo: solo se ve una vez.

## 3. Los espejos (en el PC)

Desde la carpeta de KobaNet en el PC:

```powershell
$env:DOMAIN = "tudominio.net"
$env:VPS_TOKEN = "<el token del paso 2>"
node scripts/gitea-mirrors.mjs
```

Para cada repo del Gitea de casa crea su copia en el VPS (pública o privada, como esté en casa), le pone el espejo y
lanza la primera copia. Los que ya tienen espejo los deja como están, así que se puede volver a ejecutar cuando
quieras. Con `--replace` los rehace todos (por ejemplo, si cambias el token).

Si el token ya está guardado en git (Git Credential Manager) para `gitea.tudominio.net`, no hace falta `VPS_TOKEN`.

**A mano**, para un repo: en el Gitea de casa, el repo → *Configuración → Repositorio → Espejos → Añadir espejo*, con
la dirección `https://gitea.tudominio.net/Kobayashi82/<repo>.git`, tu usuario, el token como contraseña,
«Sincronizar al hacer commit» marcado e intervalo `8h`.

Para comprobarlo: en esa misma página de *Espejos* se ve la fecha del último envío (y el error, si lo hubo), y en
`https://gitea.tudominio.net` tienen que salir los repos.

## 4. También a GitLab (opcional)

El mismo script puede mandar cada repo también a GitLab.com, como tercera copia fuera de casa.

1. En GitLab: *Preferences → Access tokens → Add new token* (tipo **legacy**), con los permisos **`api`** y
   **`write_repository`** y la caducidad más lejana que deje (como mucho un año: cuando caduque, los espejos fallan y
   hay que hacer otro y ejecutar el script con `--replace`).
2. **Grupos:** cada organización de casa va a un grupo de GitLab. Los nombres de grupo son únicos en todo gitlab.com,
   así que suele tocar otro nombre (por ejemplo `42-School-tuusuario`). GitLab no deja crearlos por la API: créalo en
   la web (*New group*) con esa ruta y la misma visibilidad que en casa.
3. Ejecútalo:

```powershell
$env:DOMAIN = "tudominio.net"
$env:GITLAB_TOKEN = "<el token de GitLab>"
$env:GITLAB_GROUPS = "42-School=42-School-tuusuario"
node scripts/gitea-mirrors.mjs
```

Crea los proyectos que falten (con la misma visibilidad que en casa), les pone el espejo y, cuando llega la primera
copia, quita la protección de ramas (un espejo tiene que aceptar `force-push`) y pone la misma rama por defecto. Los
repos `.profile` van a los de perfil de GitLab: `tuusuario/tuusuario` para el tuyo y `<grupo>/gitlab-profile` para
el de cada grupo. Con `--no-vps` o `--no-gitlab` se salta ese destino.

Si el token está guardado en git para `gitlab.com`, no hace falta `GITLAB_TOKEN`.

## Día a día

- **Repo nuevo en casa:** vuelve a ejecutar el script, o añade el espejo a mano.
- **No borres los tokens del VPS que usan los espejos** (`espejo` para la mayoría, y `espejo-2` para KobaNet y
  KobaWeb): sin ellos dejan de funcionar.
- **Si renombras un repo**, renómbralo también en el VPS y rehaz su espejo con la dirección nueva.

## Si algo falla

| Síntoma | Qué hacer |
|---|---|
| No carga o error de certificado | El DNS no es `gitea` o aún no ha llegado. Caddy saca el certificado en cuanto resuelve. |
| Pide el login de Authelia | Lo añadiste como servicio en la página: bórralo y ponlo como enlace. |
| Espejo con `authentication failed` | El token se borró o no tiene permisos: genera otro y ejecuta el script con `--replace`. |
| Espejo con `403` | Al token le falta el permiso *user* u *organization* de escritura. |
| No arranca | `doas rc-service gitea status` y `/var/log/gitea/gitea.log`. |
