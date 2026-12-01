# KobaNet: brings the VPS backups (/var/backups/projectai, made every night by projectai-backup) to this PC.
# Downloads the ones it doesn't have yet, checks their SHA-256, keeps the last $Keep and warns (a window) when
# something fails or the newest backup is too old. Windows PowerShell 5.1; a scheduled task runs it (docs/COPIAS.md).
# Each run also leaves its result on the VPS (~/.kobanet/copia-pc.json), for the KobaNet extension's VPS module.
#
#   powershell -ExecutionPolicy Bypass -File vps-backup-pull.ps1 [-Dest <folder>] [-Server <ssh host>] [-Keep 30]
param(
    [string]$Dest = 'D:\Programas\Utilidades\Backup\VPS',
    [string]$Server = 'VPS',
    [int]$Keep = 30,
    [int]$MaxAgeDays = 2
)
$ErrorActionPreference = 'Stop'
$remote = '/var/backups/projectai'
$ssh = Join-Path $env:SystemRoot 'System32\OpenSSH\ssh.exe'
$scp = Join-Path $env:SystemRoot 'System32\OpenSSH\scp.exe'
$opts = @('-o', 'BatchMode=yes', '-o', 'ConnectTimeout=20')
$log = Join-Path $Dest 'copias.log'

function Write-Log([string]$msg) {
    $line = '{0}  {1}' -f (Get-Date -Format 'yyyy-MM-dd HH:mm:ss'), $msg
    Write-Host $line
    Add-Content -Path $log -Value $line -Encoding UTF8
}

function Show-Warning([string]$msg) {
    $null = (New-Object -ComObject WScript.Shell).Popup($msg, 0, 'Copia del VPS', 48)
}

# -- The result, on the VPS (if it can't be left there, nothing happens: the extension will see it getting old)
function Send-Result([bool]$ok, [string]$err) {
    try {
        $all = @(Get-ChildItem -Path $Dest -Filter 'vps-*.tar.gz' -ErrorAction SilentlyContinue | Sort-Object Name -Descending)
        $stamp = if ($all.Count) { Get-Stamp $all[0].Name } else { $null }
        $epoch = { param($d) [int64](($d.ToUniversalTime() - [datetime]'1970-01-01').TotalMilliseconds) }
        $json = @{
            at = & $epoch (Get-Date); ok = $ok; error = $(if ($err) { $err } else { $null }); count = $all.Count
            newest = $(if ($all.Count) { $all[0].Name } else { $null })
            newestAt = $(if ($stamp) { & $epoch $stamp } else { $null })
        } | ConvertTo-Json -Compress
        # -- Accents as \uXXXX: PowerShell 5.1 sends text to ssh in ASCII
        $json = [regex]::Replace($json, '[^\x00-\x7F]', { param($m) '\u{0:x4}' -f [int][char]$m.Value })
        $json | & $ssh @opts $Server 'umask 022; mkdir -p ~/.kobanet && chmod 755 ~/.kobanet && cat > ~/.kobanet/copia-pc.json.new && mv ~/.kobanet/copia-pc.json.new ~/.kobanet/copia-pc.json' | Out-Null
    } catch { }
}

function Get-Stamp([string]$name) {
    if ($name -match '^vps-(\d{8}-\d{4})\.tar\.gz$') {
        return [datetime]::ParseExact($Matches[1], 'yyyyMMdd-HHmm', $null)
    }
    return $null
}

try {
    New-Item -ItemType Directory -Force -Path $Dest | Out-Null

    $list = & $ssh @opts $Server "ls -1 $remote"
    if ($LASTEXITCODE -ne 0) { throw "No puedo leer $remote en el VPS (ssh $Server, salida $LASTEXITCODE)" }
    $names = @($list | Where-Object { $_ -match '^vps-\d{8}-\d{4}\.tar\.gz$' } | Sort-Object)

    foreach ($name in $names) {
        $local = Join-Path $Dest $name
        if (Test-Path $local) { continue }
        $sum = (& $ssh @opts $Server "cat $remote/$name.sha256") -split '\s+' | Select-Object -First 1
        if ($LASTEXITCODE -ne 0 -or -not $sum) { throw "No puedo leer $name.sha256 en el VPS" }
        $part = "$local.part"
        & $scp @opts -q "${Server}:$remote/$name" $part
        if ($LASTEXITCODE -ne 0) { throw "No se pudo descargar $name" }
        $hash = (Get-FileHash -Path $part -Algorithm SHA256).Hash.ToLower()
        if ($hash -ne $sum.ToLower()) {
            Remove-Item -Force $part
            throw "La suma SHA-256 de $name no coincide (descarga corrupta)"
        }
        Move-Item -Force $part $local
        Set-Content -Path "$local.sha256" -Value "$sum  $name" -Encoding ASCII
        Write-Log ('Descargada {0} ({1:N1} MB)' -f $name, ((Get-Item $local).Length / 1MB))
    }

    # Only the last $Keep.
    Get-ChildItem -Path $Dest -Filter 'vps-*.tar.gz' | Sort-Object Name -Descending | Select-Object -Skip $Keep |
        ForEach-Object {
            Remove-Item -Force $_.FullName, "$($_.FullName).sha256" -ErrorAction SilentlyContinue
            Write-Log "Borrada la antigua $($_.Name)"
        }

    # The VPS has to be making them: the newest one can't be too old.
    $newest = Get-ChildItem -Path $Dest -Filter 'vps-*.tar.gz' | Sort-Object Name -Descending | Select-Object -First 1
    $stamp = if ($newest) { Get-Stamp $newest.Name } else { $null }
    if (-not $stamp) { throw 'No hay ninguna copia del VPS todavia' }
    $age = (Get-Date) - $stamp
    if ($age.TotalDays -gt $MaxAgeDays) {
        throw ('La copia mas nueva es de hace {0:N0} dias ({1}): el VPS no esta haciendo copias' -f $age.TotalDays, $newest.Name)
    }
    Write-Log "OK, la mas nueva: $($newest.Name)"
    Send-Result $true $null
}
catch {
    Write-Log "ERROR: $($_.Exception.Message)"
    Send-Result $false $_.Exception.Message
    Show-Warning "Copia de seguridad del VPS:`n`n$($_.Exception.Message)`n`nRegistro: $log"
    exit 1
}
