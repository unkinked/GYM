<#
.SYNOPSIS
  Compila, firma y verifica la APK definitiva Release de TRUE Gym Android sin sobrescribir APKs debug.
.DESCRIPTION
  Requiere haber ejecutado setup-release-signing.ps1 y configurar las variables de entorno:
    TRUEGYM_KEYSTORE_PATH, TRUEGYM_KEYSTORE_PASSWORD, TRUEGYM_KEY_ALIAS, TRUEGYM_KEY_PASSWORD
  o crear el archivo gitignored frontend/android/keystore.properties.
#>
$ErrorActionPreference = 'Stop'

$frontendDir = Resolve-Path (Join-Path $PSScriptRoot '..')
$androidDir = Join-Path $frontendDir 'android'
$ksPropsFile = Join-Path $androidDir 'keystore.properties'

$hasEnv = $env:TRUEGYM_KEYSTORE_PATH -and $env:TRUEGYM_KEYSTORE_PASSWORD -and $env:TRUEGYM_KEY_ALIAS -and $env:TRUEGYM_KEY_PASSWORD
if (-not $hasEnv -and -not (Test-Path $ksPropsFile)) {
  throw "No se detectó configuración de firma Release. Ejecuta .\frontend\scripts\setup-release-signing.ps1 y configura TRUEGYM_KEYSTORE_* o frontend\android\keystore.properties."
}

$env:JAVA_HOME = Join-Path $env:LOCALAPPDATA 'TrueGymTools\jdk-21'
$env:ANDROID_HOME = Join-Path $env:LOCALAPPDATA 'Android\Sdk'
$env:PATH = "$($env:JAVA_HOME)\bin;$($env:PATH)"

Push-Location $frontendDir
try {
  Write-Host "1/5 Verificando TypeScript y tests..." -ForegroundColor Cyan
  npm run typecheck
  if ($LASTEXITCODE -ne 0) { throw "Falló typecheck" }
  npm test
  if ($LASTEXITCODE -ne 0) { throw "Fallaron las pruebas" }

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

  $outApk = Join-Path $frontendDir 'TRUE-Gym-1.0-RC3-release.apk'
  Copy-Item $rawApk $outApk -Force

  Write-Host "4/5 Verificando firma con apksigner y manifiesto con aapt2..." -ForegroundColor Cyan
  $buildTools = (Get-ChildItem (Join-Path $env:ANDROID_HOME 'build-tools') | Sort-Object Name -Descending | Select-Object -First 1).FullName
  & (Join-Path $buildTools 'apksigner.bat') verify --print-certs $outApk
  if ($LASTEXITCODE -ne 0) { throw "apksigner rechazó la firma del APK Release" }
  & (Join-Path $buildTools 'aapt2.exe') dump badging $outApk | Select-String -Pattern "package:|minSdkVersion:|targetSdkVersion:"

  Write-Host "5/5 APK definitiva Release lista: $outApk" -ForegroundColor Green
} finally {
  Pop-Location
}
