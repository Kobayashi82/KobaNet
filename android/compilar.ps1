<#
  KobaNet para Android: compila el APK firmado en android\dist\KobaNet-<versión>.apk, sin Gradle (como la app de
  K-Desktop): aapt2 → javac → d8 → zipalign → apksigner. android\README.md
    powershell -ExecutionPolicy Bypass -File android\compilar.ps1                 compila
    powershell -ExecutionPolicy Bypass -File android\compilar.ps1 -Publicar       compila y lo sube a https://<dominio>/android
    powershell -ExecutionPolicy Bypass -File android\compilar.ps1 -SoloPublicar   sube el último compilado, sin compilar
  Hace falta el JDK (17 o 21: JAVA_HOME) y el SDK de Android (ANDROID_HOME) con platforms\android-34 y build-tools\36.0.0.
  La firma (keystore\kobanet.jks y su contraseña en keystore\kobanet.jks.password.txt) se crea la primera vez y git no
  la guarda: guárdala en Vaultwarden. Sin ella no se puede actualizar la app instalada (habría que desinstalarla).
  Versión nueva: sube $Version aquí abajo.
#>
param([switch]$Publicar, [switch]$SoloPublicar)
$ErrorActionPreference = 'Stop'

$Version = '1.0.2'

$root = $PSScriptRoot
$dist = Join-Path $root 'dist'
$build = Join-Path $root 'build'
$apk = Join-Path $dist "KobaNet-$Version.apk"
# -- 1.2.3 → 10203: Android solo instala una actualización con un código mayor.
$parts = $Version.Split('.')
$code = [int]$parts[0] * 10000 + [int]$parts[1] * 100 + [int]$parts[2]

function Run([string]$exe, [string[]]$arguments) {
	& $exe @arguments
	if ($LASTEXITCODE -ne 0) { throw "$exe terminó con código $LASTEXITCODE" }
}

if (-not $SoloPublicar) {
	$jdk = [Environment]::GetEnvironmentVariable('JAVA_HOME', 'User')
	if (-not $jdk) { $jdk = $env:JAVA_HOME }
	if (-not $jdk) { $jdk = Join-Path $env:LOCALAPPDATA 'Programs\jdk-17' }
	$sdk = [Environment]::GetEnvironmentVariable('ANDROID_HOME', 'User')
	if (-not $sdk) { $sdk = $env:ANDROID_HOME }
	if (-not $sdk) { $sdk = Join-Path $env:LOCALAPPDATA 'Android\Sdk' }
	$bt = Join-Path $sdk 'build-tools\36.0.0'
	$platform = Join-Path $sdk 'platforms\android-34\android.jar'
	foreach ($need in @("$jdk\bin\javac.exe", "$bt\aapt2.exe", $platform)) { if (-not (Test-Path $need)) { throw "Falta $need" } }
	$env:JAVA_HOME = $jdk
	$env:PATH = "$jdk\bin;$env:PATH"

	if (Test-Path $build) { Remove-Item -Recurse -Force $build }
	New-Item -ItemType Directory -Force "$build\gen", "$build\classes", "$build\dex", $dist | Out-Null

	Write-Host '== Recursos ==' -ForegroundColor Cyan
	Run "$bt\aapt2.exe" @('compile', '--dir', "$root\res", '-o', "$build\res.zip")
	Run "$bt\aapt2.exe" @('link', '-o', "$build\base.apk", '-I', $platform, '--manifest', "$root\AndroidManifest.xml",
		'-A', "$root\assets", '--java', "$build\gen", '--min-sdk-version', '26', '--target-sdk-version', '34',
		'--version-code', "$code", '--version-name', $Version, "$build\res.zip")

	Write-Host '== Java ==' -ForegroundColor Cyan
	$sources = @(Get-ChildItem -Recurse "$root\src", "$build\gen" -Filter *.java | ForEach-Object { $_.FullName })
	Run 'javac' (@('-encoding', 'UTF-8', '-source', '11', '-target', '11', '-nowarn', '-Xlint:-options',
		'-classpath', $platform, '-d', "$build\classes") + $sources)

	Write-Host '== Dex ==' -ForegroundColor Cyan
	$classes = @(Get-ChildItem -Recurse "$build\classes" -Filter *.class | ForEach-Object { $_.FullName })
	Run "$bt\d8.bat" (@('--release', '--min-api', '26', '--lib', $platform, '--output', "$build\dex") + $classes)

	Write-Host '== Empaquetado ==' -ForegroundColor Cyan
	Copy-Item "$build\base.apk" "$build\unsigned.apk"
	Push-Location "$build\dex"
	try { Run 'jar' @('uf', "$build\unsigned.apk", 'classes.dex') } finally { Pop-Location }
	Run "$bt\zipalign.exe" @('-f', '-p', '4', "$build\unsigned.apk", "$build\aligned.apk")

	Write-Host '== Firma ==' -ForegroundColor Cyan
	$keyDir = Join-Path $root 'keystore'
	$keystore = Join-Path $keyDir 'kobanet.jks'
	$passFile = "$keystore.password.txt"
	if (-not (Test-Path $keystore)) {
		New-Item -ItemType Directory -Force $keyDir | Out-Null
		$password = -join ((48..57) + (65..90) + (97..122) | Get-Random -Count 24 | ForEach-Object { [char]$_ })
		[IO.File]::WriteAllText($passFile, $password, (New-Object Text.UTF8Encoding $false))
		Run 'keytool' @('-genkeypair', '-keystore', $keystore, '-alias', 'kobanet', '-keyalg', 'RSA', '-keysize', '2048',
			'-validity', '10000', '-storepass', $password, '-keypass', $password, '-dname', 'CN=Kobayashi82, O=KobaNet')
		Write-Host "  Firma nueva: $keystore (guárdala en Vaultwarden con $passFile)" -ForegroundColor Yellow
	}
	$password = (Get-Content $passFile -Raw).Trim()
	Run "$bt\apksigner.bat" @('sign', '--ks', $keystore, '--ks-key-alias', 'kobanet', '--ks-pass', "pass:$password",
		'--key-pass', "pass:$password", '--out', $apk, "$build\aligned.apk")
	Run "$bt\apksigner.bat" @('verify', $apk)
	Remove-Item "$apk.idsig" -ErrorAction SilentlyContinue
	Remove-Item -Recurse -Force $build
	Write-Host "Compilado: KobaNet $Version (código $code) -> $apk ($([Math]::Round((Get-Item $apk).Length / 1KB)) KB)" -ForegroundColor Green
}

if ($Publicar -or $SoloPublicar) {
	if (-not (Test-Path $apk)) { throw "No existe ${apk}: compila primero" }
	Write-Host '== Publicar en el VPS (<dominio>/android) ==' -ForegroundColor Cyan
	$info = @{ version = $Version; size = (Get-Item $apk).Length; date = (Get-Date).ToString('o') } | ConvertTo-Json -Compress
	$tmp = Join-Path $env:TEMP 'kobanet-android-version.json'
	[IO.File]::WriteAllText($tmp, $info, (New-Object Text.UTF8Encoding $false))
	$page = Join-Path $root '..\config\android\index.html'
	$icon = Join-Path $root '..\hub\public\icons\icon.svg'
	scp -q $apk VPS:/tmp/KobaNet.apk
	if ($LASTEXITCODE) { throw 'No se pudo subir el APK' }
	scp -q $tmp $page $icon VPS:/tmp/
	if ($LASTEXITCODE) { throw 'No se pudo subir la página' }
	ssh VPS 'doas install -d -m 755 /var/www/kobanet-android && doas install -m 644 /tmp/KobaNet.apk /var/www/kobanet-android/KobaNet.apk && doas install -m 644 /tmp/kobanet-android-version.json /var/www/kobanet-android/version.json && doas install -m 644 /tmp/index.html /tmp/icon.svg /var/www/kobanet-android/ && rm -f /tmp/KobaNet.apk /tmp/kobanet-android-version.json /tmp/index.html /tmp/icon.svg'
	if ($LASTEXITCODE) { throw 'No se pudo instalar en /var/www/kobanet-android' }
	Remove-Item $tmp
	Write-Host "Publicado: KobaNet $Version en https://<dominio>/android" -ForegroundColor Green
}
