# Uploads the guides' maps (guides\mapdata\<map>\pack.sqlite, made by guides\tools\pack_maps.py) to the VPS, into
# /var/lib/projectai-maps/<map>/pack.sqlite. Only the ones that changed (same SHA-256 on both sides: skipped).
#
#   .\scripts\mapas-al-vps.ps1                 every map
#   .\scripts\mapas-al-vps.ps1 atom gta6       only those
#   .\scripts\mapas-al-vps.ps1 -Server VPS     another ssh name (default: VPS, from ~/.ssh/config)
#
# Asks for doas's password on the VPS once per map (unless doas lets you in without it).

[CmdletBinding(PositionalBinding = $false)]
param(
    [string]$Server = 'VPS',
    [Parameter(ValueFromRemainingArguments = $true)][string[]]$Maps
)
$ErrorActionPreference = 'Stop'
$dir = Join-Path (Split-Path $PSScriptRoot -Parent) 'guides\mapdata'
$packs = Get-ChildItem $dir -Directory | Where-Object { Test-Path (Join-Path $_.FullName 'pack.sqlite') }
if ($Maps) { $packs = $packs | Where-Object { $Maps -contains $_.Name } }
if (-not $packs) { Write-Host 'No hay paquetes: primero  python guides\tools\pack_maps.py'; exit 1 }
# -- Your folder on the VPS: the packs go there first (scp without a path puts them there too).
$remoteHome = "$(ssh $Server 'echo $HOME')".Trim()
if (-not $remoteHome) { throw "No se pudo entrar en $Server por SSH" }

foreach ($m in $packs) {
    $name = $m.Name
    $file = Join-Path $m.FullName 'pack.sqlite'
    $mb = [math]::Round((Get-Item $file).Length / 1MB)
    $local = (Get-FileHash $file -Algorithm SHA256).Hash.ToLower()
    $remote = (ssh $Server "sha256sum /var/lib/projectai-maps/$name/pack.sqlite 2>/dev/null | cut -d' ' -f1")
    if ($remote -eq $local) { Write-Host "  $name ($mb MB): ya está"; continue }
    Write-Host "  $name ($mb MB): subiendo..."
    # -- To the user's home first (not /tmp: it may be in RAM), then into place with a rename: the hub never reads
    # -- half a file.
    scp -q $file "${Server}:kobanet-$name.sqlite"
    ssh -t $Server "doas sh -c 'install -d -o projectai -g projectai -m 755 /var/lib/projectai-maps /var/lib/projectai-maps/$name && mv $remoteHome/kobanet-$name.sqlite /var/lib/projectai-maps/$name/pack.sqlite.new && chown projectai:projectai /var/lib/projectai-maps/$name/pack.sqlite.new && chmod 644 /var/lib/projectai-maps/$name/pack.sqlite.new && mv /var/lib/projectai-maps/$name/pack.sqlite.new /var/lib/projectai-maps/$name/pack.sqlite'"
    if ($LASTEXITCODE -ne 0) { throw "No se pudo colocar $name en el VPS" }
}
Write-Host 'Listo.'
