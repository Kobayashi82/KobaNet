# Copias de seguridad

Cada noche el VPS hace una copia de todo lo que no se puede volver a instalar, y el PC se la baja.

```
VPS, cada noche a las 02:00                         PC, cada día a las 12:00 y al iniciar sesión
/var/backups/projectai/vps-AAAAMMDD-HHMM.tar.gz  ──►  D:\Programas\Utilidades\Backup\VPS
(se quedan las 3 últimas)                             (se quedan las 30 últimas)
```

- **El PC va a buscarlas**: si alguien entrara en el VPS, no podría tocar las copias que ya están en el PC.
- Si el PC estaba apagado, al encenderlo se baja las que le falten.
- Si algo falla, o la copia más nueva tiene más de 2 días, sale una **ventana de aviso** en el PC. El historial queda
  en `D:\Programas\Utilidades\Backup\VPS\copias.log`.
- Cada vez que el PC se las baja, deja el resultado en el VPS (`~/.kobanet/copia-pc.json`), y el módulo **VPS** de la
  extensión enseña cuándo fue la última y si falló.
- Ocupan lo que sumen los **adjuntos de Vaultwarden** (unos 75 MB en noviembre de 2026) más 1–2 MB del resto;
  crecen con los adjuntos y con el correo. Las 30 del PC ocupan unas 30 veces eso.

## Qué guarda

Toda la configuración y los datos: el túnel, los usuarios y secretos de la web, los servicios de la página, el
correo con todos sus mensajes, la base de datos de Gitea, la de Vaultwarden, la de K-Log con sus claves, la de K-Radar con su secreto de registro, los ajustes del webmail y de FileBrowser,
y las claves SSH del servidor (así el PC no avisa de que «ha cambiado la huella»).

**No guarda:**

- Los repos de Gitea: se vuelven a llenar solos con el siguiente envío del Gitea de casa.
- Los certificados: Caddy los pide de nuevo.
- **Tus archivos de FileBrowser**, a propósito ([FILEBROWSER](FILEBROWSER.md)).
- La contraseña de tu usuario: al restaurar te la pide.

> **Las copias no van cifradas**: llevan tus correos y las claves de los servicios. Si algún día las sacas del PC,
> cífralas antes (7-Zip con contraseña, por ejemplo). Las contraseñas de Vaultwarden sí van cifradas con tu
> contraseña maestra.

## El PC

La tarea programada **KobaNet\Copia del VPS** ejecuta `scripts/vps-backup-pull.ps1` sin ventana (`conhost --headless`; con `-WindowStyle Hidden` la consola
se ve un instante). Entra en
el VPS con el `Host VPS` de `C:\Users\<tú>\.ssh\config`, con una llave sin frase para que no pregunte nada.

Para crearla otra vez (PowerShell normal, sin administrador):

```powershell
$script = 'D:\Programas\Utilidades\Backup\Mis Programas\KobaNet\scripts\vps-backup-pull.ps1'
$action = New-ScheduledTaskAction -Execute 'conhost.exe' -Argument "--headless powershell.exe -NoProfile -ExecutionPolicy Bypass -File `"$script`""
$daily = New-ScheduledTaskTrigger -Daily -At '12:00'
$logon = New-ScheduledTaskTrigger -AtLogOn -User "$env:USERDOMAIN\$env:USERNAME"; $logon.Delay = 'PT5M'
$settings = New-ScheduledTaskSettingsSet -StartWhenAvailable -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries -ExecutionTimeLimit (New-TimeSpan -Minutes 30) -MultipleInstances IgnoreNew
$principal = New-ScheduledTaskPrincipal -UserId "$env:USERDOMAIN\$env:USERNAME" -LogonType Interactive -RunLevel Limited
Register-ScheduledTask -TaskPath '\KobaNet\' -TaskName 'Copia del VPS' -Action $action -Trigger $daily, $logon -Settings $settings -Principal $principal
```

## Día a día

| Para | Haz |
|---|---|
| Hacer una copia ahora y bajarla al PC, todo junto | `scripts\vps-backup-now.ps1` (PowerShell normal, sin administrador; avisa con una ventana al acabar) |
| Hacer una copia ahora (en el VPS) | `doas /etc/periodic/daily/projectai-backup` |
| Bajarla ahora al PC | `Start-ScheduledTask -TaskPath '\KobaNet\' -TaskName 'Copia del VPS'` |
| Ver qué hay dentro de una copia | `tar -tzvf vps-….tar.gz` (en Windows también vale `tar`, o 7-Zip) |
| Sacar un solo archivo | `tar -xzf vps-….tar.gz ./etc/projectai/projectai.conf` |

## Restaurar en un VPS nuevo

1. **Crea el VPS** como la primera vez ([INSTALAR](INSTALAR.md#0-antes-de-empezar)).
2. **Apunta el DNS a la IP nueva** (los registros `A` de `@` y de `mail`).
3. **Sube el repo y la copia más nueva** desde el PC:

   ```powershell
   scp -r "D:\Programas\Utilidades\Backup\Mis Programas\KobaNet" root@<IP nueva>:/root/
   scp D:\Programas\Utilidades\Backup\VPS\vps-<la más nueva>.tar.gz* root@<IP nueva>:/root/
   ```

4. **En el VPS, como root**, quita los finales de línea de Windows del repo y restaura:

   ```sh
   find /root/KobaNet -type f \( -name '*.sh' -o -path '*/config/*' -o -path '*/openrc/*' \) -exec sed -i 's/\r$//' {} +
   sh /root/KobaNet/scripts/restore-backup.sh /root/vps-<fecha>.tar.gz
   ```

   Te enseña de cuándo es la copia y pide confirmación. Después lo reinstala todo con los datos de la copia (solo te
   pide la contraseña de tu usuario) y lo arranca.

   Para el día a día, clona después KobaNet en tu usuario (`~/KobaNet`, [INSTALAR](INSTALAR.md), *Día a día*).
5. **Antes de cerrar la sesión de root**, comprueba en otra ventana que entras con `ssh VPS` (cambia la IP en
   `~/.ssh/config` si la usabas).
6. **Fuera del VPS:** añade la IP nueva en Brevo (*IP autorizadas*) y abre el cortafuegos de Clouding. El PC y la
   Raspberry no cambian nada, salvo que se conectaran por IP en vez de por el dominio.

> La restauración completa aún no se ha probado en un VPS nuevo de verdad: la primera vez, ve paso a paso.

## Si algo falla

| Síntoma | Qué hacer |
|---|---|
| Ventana «El VPS no pudo hacer la copia» (`vps-backup-now.ps1`) | Necesita `doas` sin contraseña para `projectai-backup`. Prueba `ssh VPS "doas -n /etc/periodic/daily/projectai-backup"`. |
| Ventana «No puedo leer /var/backups/projectai» | El PC no llega al VPS, o la llave pide frase. Prueba `ssh VPS` a mano. |
| Ventana «La copia más nueva es de hace N días» | El VPS no está haciendo copias: `grep projectai-backup /var/log/messages`. |
| «La suma SHA-256 no coincide» | Descarga cortada: se reintenta en la siguiente. Si se repite, revisa el disco del PC. |
| La tarea no se ejecuta | Programador de tareas → KobaNet → Copia del VPS → Historial. Solo funciona con tu sesión iniciada. |
