# K-Mail: compila el APK firmado y lo deja en app\dist\K-Mail-<versión>.apk (app\README.md).
#   powershell -ExecutionPolicy Bypass -File app\compilar.ps1              compila
#   powershell -ExecutionPolicy Bypass -File app\compilar.ps1 -Publicar    compila y lo sube a https://mail.<dominio>/app
#   powershell -ExecutionPolicy Bypass -File app\compilar.ps1 -SoloPublicar   sube el último compilado, sin compilar
# Publicar usa «ssh VPS» (tu usuario, con doas) y deja el APK en /var/www/k-mail con su version.json.
param([switch]$Publicar, [switch]$SoloPublicar)
$ErrorActionPreference = 'Stop'
Set-Location $PSScriptRoot
$version = (Get-Content package.json -Raw | ConvertFrom-Json).version
$apk = "dist\K-Mail-$version.apk"

if (-not $SoloPublicar) {
	$env:JAVA_HOME = [Environment]::GetEnvironmentVariable('JAVA_HOME', 'User')
	$env:ANDROID_HOME = [Environment]::GetEnvironmentVariable('ANDROID_HOME', 'User')
	if (-not $env:JAVA_HOME -or -not $env:ANDROID_HOME) { throw 'Faltan JAVA_HOME o ANDROID_HOME (app\README.md)' }
	if (-not (Test-Path android\keystore.properties)) { throw 'Falta android\keystore.properties (la firma, en Vaultwarden)' }
	if (-not (Test-Path android\app\google-services.json)) { throw 'Falta android\app\google-services.json (Firebase)' }

	Write-Host '== La página (shared + esbuild) y Capacitor ==' -ForegroundColor Cyan
	npm run sync
	if ($LASTEXITCODE) { throw 'Falló npm run sync' }

	Write-Host '== El APK (Gradle; la primera vez descarga lo que falte) ==' -ForegroundColor Cyan
	Push-Location android
	# -- Lo mismo que gradlew.bat, llamando a Java directamente (gradlew.bat no arranca en algunas consolas)
	& "$env:JAVA_HOME\bin\java.exe" '-Dorg.gradle.appname=gradlew' -classpath gradle\wrapper\gradle-wrapper.jar org.gradle.wrapper.GradleWrapperMain assembleRelease --console=plain
	$code = $LASTEXITCODE
	Pop-Location
	if ($code) { throw 'Falló Gradle' }

	New-Item -ItemType Directory -Force dist | Out-Null
	Copy-Item android\app\build\outputs\apk\release\app-release.apk $apk -Force
	Write-Host "Compilado: $((Resolve-Path $apk).Path)" -ForegroundColor Green
}

if ($Publicar -or $SoloPublicar) {
	if (-not (Test-Path $apk)) { throw "No existe ${apk}: compila primero" }
	Write-Host '== Publicar en el VPS (mail.<dominio>/app) ==' -ForegroundColor Cyan
	$info = @{ version = $version; size = (Get-Item $apk).Length; date = (Get-Date).ToString('o') } | ConvertTo-Json -Compress
	$tmp = Join-Path $env:TEMP 'k-mail-version.json'
	[IO.File]::WriteAllText($tmp, $info, (New-Object Text.UTF8Encoding $false))
	scp -q $apk VPS:/tmp/K-Mail.apk
	if ($LASTEXITCODE) { throw 'No se pudo subir el APK' }
	scp -q $tmp VPS:/tmp/k-mail-version.json
	ssh VPS 'doas install -d -m 755 /var/www/k-mail && doas install -m 644 /tmp/K-Mail.apk /var/www/k-mail/K-Mail.apk && doas install -m 644 /tmp/k-mail-version.json /var/www/k-mail/version.json && rm -f /tmp/K-Mail.apk /tmp/k-mail-version.json'
	if ($LASTEXITCODE) { throw 'No se pudo instalar en /var/www/k-mail' }
	Remove-Item $tmp
	Write-Host "Publicado: K-Mail $version en https://mail.<dominio>/app" -ForegroundColor Green
}
