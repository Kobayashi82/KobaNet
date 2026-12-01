# KobaNet: el router de casa para el VPS, por el túnel (datos de Orange desde fuera), en el PC.
# Lo mismo que router-vps en la Raspberry: lo que llega a 10.0.0.2:9098 (la IP de WireGuard del PC) va al router
# (192.168.1.1:80), y el cortafuegos solo deja entrar al VPS (10.0.0.1). Así el VPS tiene dos caminos al router.
# Se ejecuta como administrador; volver a ejecutarlo lo deja igual. Para quitarlo: -Quitar.
param([switch]$Quitar)

$ErrorActionPreference = 'Stop'
$WG_IP = '10.0.0.2'; $PORT = 9098; $ROUTER = '192.168.1.1'; $VPS = '10.0.0.1'
$RULE = 'KobaNet: router para el VPS'

$admin = ([Security.Principal.WindowsPrincipal][Security.Principal.WindowsIdentity]::GetCurrent()).IsInRole(
    [Security.Principal.WindowsBuiltInRole]::Administrator)
if (-not $admin) { Write-Host 'Ejecútalo como administrador.' -ForegroundColor Red; Read-Host 'Enter para cerrar'; exit 1 }

# -- Lo anterior fuera (si lo había), para que repetirlo no duplique nada
netsh interface portproxy delete v4tov4 listenaddress=$WG_IP listenport=$PORT 2>$null | Out-Null
Get-NetFirewallRule -DisplayName $RULE -ErrorAction SilentlyContinue | Remove-NetFirewallRule

if ($Quitar) {
    Write-Host 'Quitado: ni redirección ni regla del cortafuegos.' -ForegroundColor Yellow
    Read-Host 'Enter para cerrar'; exit 0
}

# -- La redirección (la hace el servicio «Aplicación auxiliar IP», que arranca solo con Windows)
Set-Service iphlpsvc -StartupType Automatic
Start-Service iphlpsvc
netsh interface portproxy add v4tov4 listenaddress=$WG_IP listenport=$PORT connectaddress=$ROUTER connectport=80 | Out-Null
Write-Host "✓ $($WG_IP):$PORT → $($ROUTER):80" -ForegroundColor Green

# -- El cortafuegos: solo el VPS, solo por esa IP y ese puerto
New-NetFirewallRule -DisplayName $RULE -Direction Inbound -Protocol TCP -LocalAddress $WG_IP -LocalPort $PORT `
    -RemoteAddress $VPS -Action Allow -Profile Any | Out-Null
Write-Host "✓ Cortafuegos: entra solo desde $VPS" -ForegroundColor Green

# -- Comprobar que escucha
Start-Sleep -Seconds 1
if (Get-NetTCPConnection -LocalAddress $WG_IP -LocalPort $PORT -State Listen -ErrorAction SilentlyContinue) {
    Write-Host "✓ Escuchando en $($WG_IP):$PORT" -ForegroundColor Green
} else {
    Write-Host "! No escucha todavía en $($WG_IP):$PORT (¿está WireGuard conectado?)" -ForegroundColor Yellow
}
Read-Host 'Enter para cerrar'
