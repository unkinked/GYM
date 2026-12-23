<#
.SYNOPSIS
  Compila, firma y verifica la APK definitiva Release de TRUE Gym Android sin sobrescribir APKs debug.
.DESCRIPTION
  Requiere haber ejecutado setup-release-signing.ps1 y configurar las variables de entorno:
    TRUEGYM_KEYSTORE_PATH, TRUEGYM_KEYSTORE_PASSWORD, TRUEGYM_KEY_ALIAS, TRUEGYM_KEY_PASSWORD
  o crear el archivo gitignored frontend/android/keystore.properties.
  Si no hay ninguna de las dos y existe %USERPROFILE%\TrueGymKeys\truegym-release-2026.jks, pide la contraseña
  (sólo se usa en esta ejecución; no se guarda).
.PARAMETER SinPruebas
  Omite las pruebas automáticas (ya ejecutadas al preparar la versión).
#>
param([switch]$SinPruebas)
$ErrorActionPreference = 'Stop'
. (Join-Path $PSScriptRoot '_android-tools.ps1')

$frontendDir = Resolve-Path (Join-Path $PSScriptRoot '..')
$androidDir = Join-Path $frontendDir 'android'
$ksPropsFile = Join-Path $androidDir 'keystore.properties'

$hasEnv = $env:TRUEGYM_KEYSTORE_PATH -and $env:TRUEGYM_KEYSTORE_PASSWORD -and $env:TRUEGYM_KEY_ALIAS -and $env:TRUEGYM_KEY_PASSWORD
$defaultKey = $TgKeyPath
if (-not $hasEnv -and -not (Test-Path $ksPropsFile) -and (Test-Path $defaultKey)) {
  Write-Host "Clave de firma encontrada: $defaultKey" -ForegroundColor Green
  $secure = Read-Host 'Contraseña de la clave de firma (no se guarda)' -AsSecureString
  $plain = (New-Object System.Management.Automation.PSCredential 'x', $secure).GetNetworkCredential().Password
  if (-not $plain) { throw 'Falta la contraseña de la clave de firma.' }
  $env:TRUEGYM_KEYSTORE_PATH = $defaultKey
  $env:TRUEGYM_KEY_ALIAS = $TgKeyAlias
  $env:TRUEGYM_KEYSTORE_PASSWORD = $plain
  $env:TRUEGYM_KEY_PASSWORD = $plain
  $hasEnv = $true
}
if (-not $hasEnv -and -not (Test-Path $ksPropsFile)) {
  throw "No se detectó configuración de firma Release. Copia la clave en $TgKeyPath (ver docs\frontend\FIRMA_ANDROID.md)."
}

Push-Location $frontendDir
try {
  if (-not (Test-Path (Join-Path $frontendDir 'node_modules'))) {
    Write-Host "Instalando dependencias (sólo la primera vez)..." -ForegroundColor Cyan
    npm ci
    if ($LASTEXITCODE -ne 0) { throw "Falló npm ci" }
  }
  Write-Host "1/5 Verificando TypeScript y tests..." -ForegroundColor Cyan
  npm run typecheck
  if ($LASTEXITCODE -ne 0) { throw "Falló typecheck" }
  if (-not $SinPruebas) {
    npm test
    if ($LASTEXITCODE -ne 0) { throw "Fallaron las pruebas" }
  }

  Write-Host "2/5 Compilando frontend de producción y sincronizando Capacitor..." -ForegroundColor Cyan
  npm run build
  if ($LASTEXITCODE -ne 0) { throw "Falló build" }
  npx cap sync android
  if ($LASTEXITCODE -ne 0) { throw "Falló cap sync android" }

  Write-Host "3/5 Compilando APK Release firmada con Gradle..." -ForegroundColor Cyan
  Push-Location $androidDir
  try {
    .\gradlew.bat assembleRelease --no-daemon
    if ($LASTEXITCODE -ne 0) { throw "Falló Gradle assembleRelease" }
  } finally {
    Pop-Location
  }

  $rawApk = Join-Path $androidDir 'app\build\outputs\apk\release\app-release.apk'
  if (-not (Test-Path $rawApk)) {
    throw "No se generó app-release.apk en $rawApk. Verifica que las credenciales de firma estén completas."
  }

  $version = Get-TgVersion $frontendDir
  $outApk = Join-Path $frontendDir "TRUE-Gym-$version-release.apk"
  Copy-Item $rawApk $outApk -Force

  Write-Host "4/5 Verificando firma con apksigner y manifiesto con aapt2..." -ForegroundColor Cyan
  $buildTools = Get-TgBuildTools
  $print = Get-TgFingerprint $outApk
  $expectedFile = Join-Path $androidDir 'firma-release.sha256'
  if (Test-Path $expectedFile) {
    $expected = (Get-Content $expectedFile -Raw).Trim()
    if ($print -ne $expected) {
      Remove-Item $outApk
      throw "La APK se firmó con otra clave (huella $print). Se esperaba $expected. Ver docs\frontend\FIRMA_ANDROID.md."
    }
  }
  Write-Host "Huella de la firma: $print"
  & (Join-Path $buildTools 'aapt2.exe') dump badging $outApk | Select-String -Pattern "package:|minSdkVersion:|targetSdkVersion:"

  $downloads = Join-Path $env:USERPROFILE 'Downloads'
  if (Test-Path $downloads) { Copy-Item $outApk $downloads -Force; $outApk = Join-Path $downloads (Split-Path $outApk -Leaf) }
  Write-Host "5/5 APK definitiva Release lista: $outApk" -ForegroundColor Green
} finally {
  Pop-Location
}
