# K-Mail: compila el APK firmado y lo deja en app\dist\K-Mail-<versión>.apk (app\README.md).
#   powershell -ExecutionPolicy Bypass -File app\compilar.ps1
$ErrorActionPreference = 'Stop'
Set-Location $PSScriptRoot
$env:JAVA_HOME = [Environment]::GetEnvironmentVariable('JAVA_HOME', 'User')
$env:ANDROID_HOME = [Environment]::GetEnvironmentVariable('ANDROID_HOME', 'User')
if (-not $env:JAVA_HOME -or -not $env:ANDROID_HOME) { throw 'Faltan JAVA_HOME o ANDROID_HOME (app\README.md)' }
if (-not (Test-Path android\keystore.properties)) { throw 'Falta android\keystore.properties (la firma, en Vaultwarden)' }
if (-not (Test-Path android\app\google-services.json)) { throw 'Falta android\app\google-services.json (Firebase)' }

Write-Host '== 1/2 La página (compartido + esbuild) y Capacitor ==' -ForegroundColor Cyan
npm run sync
if ($LASTEXITCODE) { throw 'Falló npm run sync' }

Write-Host '== 2/2 El APK (Gradle; la primera vez descarga lo que falte) ==' -ForegroundColor Cyan
Push-Location android
.\gradlew.bat assembleRelease --console=plain
$code = $LASTEXITCODE
Pop-Location
if ($code) { throw 'Falló Gradle' }

$version = (Get-Content package.json -Raw | ConvertFrom-Json).version
New-Item -ItemType Directory -Force dist | Out-Null
$apk = "dist\K-Mail-$version.apk"
Copy-Item android\app\build\outputs\apk\release\app-release.apk $apk -Force
Write-Host ''
Write-Host "LISTO: $((Resolve-Path $apk).Path)" -ForegroundColor Green
