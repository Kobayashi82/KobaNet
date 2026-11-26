# KobaNet: a VPS backup right now. Asks the VPS to make one (projectai-backup, the same as every night), waits for it
# to finish and brings it to this PC with vps-backup-pull.ps1 (which also checks its SHA-256). Windows PowerShell 5.1.
# Needs `doas` without a password on the VPS for projectai-backup (docs/COPIAS.md).
#
#   powershell -ExecutionPolicy Bypass -File vps-backup-now.ps1 [-Dest <folder>] [-Server <ssh host>]
param(
    [string]$Dest = 'D:\Programas\Utilidades\Backup\VPS',
    [string]$Server = 'VPS'
)
$ErrorActionPreference = 'Stop'
$remote = '/var/backups/projectai'
$ssh = Join-Path $env:SystemRoot 'System32\OpenSSH\ssh.exe'
$opts = @('-o', 'BatchMode=yes', '-o', 'ConnectTimeout=20')

function Show-Message([string]$msg, [int]$icon) {
    $null = (New-Object -ComObject WScript.Shell).Popup($msg, 0, 'Copia del VPS', $icon)
}

try {
    Write-Host 'Haciendo la copia en el VPS...'
    # ssh returns when the backup has finished; then the newest file is the one just made.
    $out = & $ssh @opts $Server "doas -n /etc/periodic/daily/projectai-backup && ls -1 $remote | grep -E '^vps-[0-9]{8}-[0-9]{4}\.tar\.gz`$' | sort | tail -n 1"
    if ($LASTEXITCODE -ne 0) { throw "El VPS no pudo hacer la copia (salida $LASTEXITCODE). Prueba: ssh $Server `"doas /etc/periodic/daily/projectai-backup`"" }
    $name = @($out | Where-Object { $_ -match '^vps-\d{8}-\d{4}\.tar\.gz$' }) | Select-Object -Last 1
    if (-not $name) { throw 'El VPS hizo la copia pero no la encuentro' }
    Write-Host "Hecha: $name"

    Write-Host 'Descargando...'
    # The pull shows its own warning window when it fails.
    & (Join-Path $PSScriptRoot 'vps-backup-pull.ps1') -Dest $Dest -Server $Server
    if ($LASTEXITCODE -ne 0) { exit 1 }
    if (-not (Test-Path (Join-Path $Dest $name))) { throw "$name no ha llegado a $Dest" }

    Write-Host "Lista: $(Join-Path $Dest $name)"
    Show-Message "Copia del VPS hecha y descargada:`n`n$name" 64
}
catch {
    Write-Host "ERROR: $($_.Exception.Message)"
    Show-Message "Copia del VPS:`n`n$($_.Exception.Message)" 48
    exit 1
}
