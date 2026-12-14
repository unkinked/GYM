<#
.SYNOPSIS
  Genera UNA SOLA VEZ el keystore definitivo de firma Release para TRUE Gym Android
  fuera del repositorio (%USERPROFILE%\TrueGymKeys\truegym-release.jks).
.DESCRIPTION
  Conforme a shared/RC3_CONTRACT.md §9:
  - RSA 4096 bits, validez 10.000 días (~27 años), alias 'truegym'.
  - El usuario elige su propia contraseña de forma interactiva (nunca se guarda en el repositorio).
  - Muestra la huella SHA-256 del certificado para registro y respaldo.
#>
$ErrorActionPreference = 'Stop'

$jdkHome = Join-Path $env:LOCALAPPDATA 'TrueGymTools\jdk-21'
$keytool = Join-Path $jdkHome 'bin\keytool.exe'
if (-not (Test-Path $keytool)) {
  throw "No se encontró keytool.exe en $keytool. Verifica la instalación de JDK 21."
}

$keyDir = Join-Path $env:USERPROFILE 'TrueGymKeys'
$keystorePath = Join-Path $keyDir 'truegym-release.jks'
$alias = 'truegym'

if (-not (Test-Path $keyDir)) {
  New-Item -ItemType Directory -Path $keyDir -Force | Out-Null
}

if (Test-Path $keystorePath) {
  Write-Host "Ya existe un keystore definitivo en: $keystorePath" -ForegroundColor Yellow
  Write-Host "NO se sobrescribirá para proteger la compatibilidad de futuras actualizaciones." -ForegroundColor Yellow
  Write-Host "Si deseas consultar su huella SHA-256 ejecuta:"
  Write-Host "  & `"$keytool`" -list -v -keystore `"$keystorePath`" -alias $alias"
  exit 0
}

Write-Host "=== TRUE Gym — Generación de Keystore Definitivo (Release) ===" -ForegroundColor Green
Write-Host "Destino (fuera del repositorio): $keystorePath"
Write-Host "Alias: $alias | Algoritmo: RSA 4096 | Validez: 10000 días"
Write-Host "Elige una contraseña segura y guarda una copia del archivo .jks en un medio externo." -ForegroundColor Cyan
Write-Host ""

& $keytool -genkeypair -v `
  -keystore $keystorePath `
  -alias $alias `
  -keyalg RSA `
  -keysize 4096 `
  -validity 10000

if ($LASTEXITCODE -ne 0) {
  throw "keytool terminó con código $LASTEXITCODE"
}

Write-Host ""
Write-Host "Keystore definitivo creado correctamente en: $keystorePath" -ForegroundColor Green
Write-Host "Para compilar tu APK Release definitiva, define las variables de entorno en tu sesión:" -ForegroundColor Cyan
Write-Host "  `$env:TRUEGYM_KEYSTORE_PATH = `"$keystorePath`""
Write-Host "  `$env:TRUEGYM_KEY_ALIAS = `"$alias`""
Write-Host "  `$env:TRUEGYM_KEYSTORE_PASSWORD = '<tu-contraseña>'"
Write-Host "  `$env:TRUEGYM_KEY_PASSWORD = '<tu-contraseña>'"
Write-Host "  .\frontend\scripts\build-release-apk.ps1"
Write-Host ""
Write-Host "IMPORTANTE: Haz una copia de seguridad externa de $keystorePath. Si se pierde, Android exigirá desinstalar para futuras actualizaciones." -ForegroundColor Yellow
