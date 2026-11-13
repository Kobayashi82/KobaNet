# Copias de seguridad del VPS

Guía de cómo se hacen las copias del VPS, dónde quedan y cómo **volver a tenerlo todo** en un VPS nuevo.

## Cómo funciona

```
VPS (cada noche, 02:00)                              PC (cada día a las 12:00 y al iniciar sesión)
projectai-backup                                     tarea «ProjectAI\Copia del VPS»
  → /var/backups/projectai/vps-AAAAMMDD-HHMM.tar.gz    ── ssh VPS ──►  D:\Programas\Utilidades\Backup\VPS
    (+ .sha256; se quedan las 3 últimas)                 (comprueba la suma; se quedan las 30 últimas)
```

- **El PC va a buscarlas**, el VPS no las envía. Si alguien entrara en el VPS, no podría borrar ni estropear las
  copias que ya están en el PC.
- Si el PC estaba apagado, la tarea se ejecuta al encenderlo y se baja **todas** las que le falten (el VPS guarda 3
  días). Las que ya tiene no las vuelve a bajar.
- Si la copia de la noche falla en el VPS, te llega un correo ([AVISOS.md](AVISOS.md)).
- Si algo falla, o la copia más nueva tiene más de 2 días (el VPS ha dejado de hacerlas), sale una **ventana de
  aviso** en el PC. Todo queda apuntado en `D:\Programas\Utilidades\Backup\VPS\copias.log`.
- Ocupan muy poco (unos 250 KB ahora; crecen con el correo y las contraseñas).

## Qué guarda

Todo lo que `install.sh` no puede volver a crear:

| Qué | Dónde |
|---|---|
| Configuración de ProjectAI y sus tokens, Caddyfile, claves de los avisos (correo y la sesión de Telegram) | `/etc/projectai` |
| Claves y peers de WireGuard | `/etc/wireguard` |
| Claves de SSH del servidor (así el PC no avisa de «huella cambiada») y tu llave | `/etc/ssh`, `~/.ssh` |
| fail2ban | `/etc/fail2ban/jail.d` |
| Usuarios y secretos de Authelia, servicios de la página | `/var/lib/authelia`, `/var/lib/projectai` |
| Correo: configuración, clave del relay, usuarios y **todos los mensajes** | `/etc/maddy`, `/var/lib/maddy` |
| Gitea: configuración y base de datos (usuarios, tokens) | `/etc/gitea`, `/var/lib/gitea/db` |
| Webmail: contactos y ajustes de cada usuario | `/var/lib/snappymail` |
| Vaultwarden: base de datos, su clave y su configuración | `/var/lib/vaultwarden`, `/etc/conf.d/vaultwarden` |
| FileBrowser: su configuración y usuarios (si se usa) | `/var/lib/filebrowser` |

Y además, dentro de cada copia, `BACKUP-INFO.txt` (fecha, versión de Alpine, qué lleva) y `BACKUP-PACKAGES.txt` (los
paquetes instalados).

**Lo que no guarda:**
- Los repos de Gitea: son espejos del Gitea de casa. En un VPS nuevo se vuelven a llenar solos con el siguiente push
  (o «Sincronizar ahora» en cada espejo).
- Los certificados de Caddy: los vuelve a pedir solo.
- **Tus archivos de `drive`** (`/srv/archivos`, el disco `/var/lib/archivos.img`): elegido así, ocuparían hasta 1 GB
  por copia ([FILEBROWSER.md](FILEBROWSER.md)).
- La contraseña de tu usuario (la de `doas`): al restaurar te la pide.
- Las reglas temporales de `doas` (`/etc/doas.d`): las crea `install.sh`.

Las bases de datos SQLite se copian con `sqlite3 .backup`: la copia es buena aunque los servicios estén funcionando.

> **Las copias no van cifradas.** Llevan la clave del relay, los secretos de Authelia y tus correos. Están en tu PC,
> que es tuyo; si algún día las subes a otro sitio, cífralas antes (7-Zip con contraseña, por ejemplo). Las de
> Vaultwarden sí van cifradas por dentro con tu contraseña maestra.

## Lo que instala `install.sh` en el VPS

No pregunta nada: las copias se montan siempre.

- `sqlite` (para copiar las bases de datos).
- `/etc/periodic/daily/projectai-backup` (de `config/backup/projectai-backup`): crond lo ejecuta cada día a las 02:00.
- `/var/backups/projectai`, de root y del grupo de tu usuario: tú puedes leer las copias por SSH sin `doas`.

En `projectai.conf`:

| Clave | Por defecto | Qué es |
|---|---|---|
| `BACKUP_KEEP` | `3` | Cuántas copias se quedan en el VPS |
| `SWAP_MB` | `1024` | Tamaño de `/swapfile` (no es de las copias, pero va en el mismo paso: `0` = sin swap) |

## El PC

El script es `scripts/vps-backup-pull.ps1`, y lo ejecuta la tarea programada **ProjectAI\Copia del VPS**
(Programador de tareas): cada día a las 12:00 y 5 minutos después de iniciar sesión, con la ventana oculta. Usa el
`Host VPS` de `C:\Users\<tú>\.ssh\config` (la llave sin frase, para que no pregunte nada).

Para crear la tarea otra vez (PowerShell normal, sin administrador):

```powershell
$script = 'D:\Programas\Utilidades\Backup\Mis Programas\ProjectAI\scripts\vps-backup-pull.ps1'
$action = New-ScheduledTaskAction -Execute 'powershell.exe' -Argument "-NoProfile -ExecutionPolicy Bypass -WindowStyle Hidden -File `"$script`""
$daily = New-ScheduledTaskTrigger -Daily -At '12:00'
$logon = New-ScheduledTaskTrigger -AtLogOn -User "$env:USERDOMAIN\$env:USERNAME"; $logon.Delay = 'PT5M'
$settings = New-ScheduledTaskSettingsSet -StartWhenAvailable -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries -ExecutionTimeLimit (New-TimeSpan -Minutes 30) -MultipleInstances IgnoreNew
$principal = New-ScheduledTaskPrincipal -UserId "$env:USERDOMAIN\$env:USERNAME" -LogonType Interactive -RunLevel Limited
Register-ScheduledTask -TaskPath '\ProjectAI\' -TaskName 'Copia del VPS' -Action $action -Trigger $daily, $logon -Settings $settings -Principal $principal
```

Opciones del script: `-Dest <carpeta>` (por defecto `D:\Programas\Utilidades\Backup\VPS`), `-Server <host ssh>`
(`VPS`), `-Keep <n>` (`30`), `-MaxAgeDays <n>` (`2`).

## Día a día

| Para | Haz |
|---|---|
| Hacer una copia ahora (VPS) | `doas /etc/periodic/daily/projectai-backup` |
| Traerla ahora al PC | `Start-ScheduledTask -TaskPath '\ProjectAI\' -TaskName 'Copia del VPS'` |
| Ver qué ha pasado (PC) | `D:\Programas\Utilidades\Backup\VPS\copias.log` |
| Ver qué ha pasado (VPS) | `grep projectai-backup /var/log/messages` |
| Mirar qué hay dentro de una copia | `tar -tzvf vps-….tar.gz` (en Windows también vale `tar`, o 7-Zip) |
| Sacar un solo fichero | `tar -xzf vps-….tar.gz ./etc/projectai/projectai.conf` |

## Restaurar en un VPS nuevo

1. **Crea el VPS** (Alpine), con tu llave SSH para root, igual que la primera vez ([INSTALAR.md](INSTALAR.md)).
2. **Apunta el DNS a la IP nueva** en Namecheap (el registro `A` de `@` y el de `mail`; los CNAME siguen solos).
3. **Sube el repo y la copia** (desde el PC):
   ```
   scp -r "D:\Programas\Utilidades\Backup\Mis Programas\ProjectAI" root@<IP nueva>:/root/
   scp D:\Programas\Utilidades\Backup\VPS\vps-<la más nueva>.tar.gz* root@<IP nueva>:/root/
   ```
   Si copias el repo desde Windows, quítale los finales de línea de Windows en el VPS:
   `find /root/ProjectAI -type f \( -name '*.sh' -o -path '*/config/*' -o -path '*/openrc/*' \) -exec sed -i 's/\r$//' {} +`
4. **Restaura** (en el VPS, como root):
   ```
   sh /root/ProjectAI/scripts/restore-backup.sh /root/vps-<fecha>.tar.gz
   ```
   Te enseña de cuándo es la copia y pide confirmación. Luego desempaqueta, ejecuta `install.sh` (que solo te pide
   la contraseña de tu usuario: todo lo demás ya viene en la copia), vuelve a desempaquetar con los usuarios de los
   servicios ya creados y lo arranca todo.
5. **Antes de cerrar la sesión de root**, comprueba en otra ventana que entras: `ssh VPS` (cambia la IP en
   `~/.ssh/config` si usabas la IP).
6. **Lo que vive fuera del VPS:**
   - Brevo: la clave SMTP está restringida a la IP del VPS → añade la nueva IP en Brevo, en la lista de IP autorizadas.
   - Clouding: el cortafuegos, como en INSTALAR.md.
   - Gitea: los repos se llenan con el siguiente push de cada espejo del Gitea de casa.
   - La Raspberry y el PC: nada, WireGuard tiene las mismas claves (si usaban la IP en vez del dominio, cámbiala).

> Probado: la copia se hace, el PC la baja y las bases de datos de dentro pasan `pragma integrity_check`. La
> restauración completa en un VPS nuevo aún no se ha probado de verdad: la primera vez, ve con calma y mira cada paso.

## Si algo falla

| Síntoma | Causa y solución |
|---|---|
| Ventana «No puedo leer /var/backups/projectai» | El PC no llega al VPS (sin internet, VPS caído) o la llave pide frase. Prueba `ssh VPS` a mano. |
| Ventana «La copia más nueva es de hace N días» | El VPS no está haciendo copias: `rc-service crond status` y `grep projectai-backup /var/log/messages`. |
| «sqlite3 is missing» en el registro del VPS | `doas apk add sqlite` (o vuelve a ejecutar `install.sh`). |
| «La suma SHA-256 no coincide» | Descarga cortada: la próxima vez lo intenta de nuevo. Si se repite, mira el disco del PC. |
| La tarea no se ejecuta | Programador de tareas → ProjectAI → Copia del VPS → Historial. Solo se ejecuta con tu sesión iniciada. |

## Lo aprendido

- La imagen de Clouding trae un `/swapfile` de **128 MB** que no está activado. `install.sh` lo vuelve a crear con el
  tamaño de `SWAP_MB` si no coincide.
- En la copia no van las reglas de `doas`: si una regla temporal sin contraseña se colara en la copia, volvería al
  restaurar.
- PowerShell 5.1 lee los `.ps1` sin BOM como ANSI: el script del PC no lleva tildes para que no se rompan los textos.
