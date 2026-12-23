<#
.SYNOPSIS
  Firma una APK Release ya compilada con la clave de 2026 y la deja en Descargas.
.DESCRIPTION
  La primera vez crea la clave en %USERPROFILE%\TrueGymKeys\truegym-release-2026.jks.
  La contraseña la escribe el usuario en esta ventana: no se guarda ni aparece en la línea de comandos.
  Guarda la huella pública en frontend\android\firma-release.sha256 y la copia en la guía FIRMA_ANDROID.md.
#>
param([Parameter(Mandatory)][string]$Apk)
$ErrorActionPreference = 'Stop'
. (Join-Path $PSScriptRoot '_android-tools.ps1')

$frontendDir = (Resolve-Path (Join-Path $PSScriptRoot '..')).Path
$buildTools = Get-TgBuildTools
$keytool = Join-Path $env:JAVA_HOME 'bin\keytool.exe'
if (-not (Test-Path -LiteralPath $Apk)) { throw "No existe la APK compilada: $Apk" }

function Read-Password([string]$text) {
  $secure = Read-Host $text -AsSecureString
  (New-Object System.Management.Automation.PSCredential 'x', $secure).GetNetworkCredential().Password
}

try {
  if (-not (Test-Path -LiteralPath $TgKeyPath)) {
    Write-Host 'Vamos a crear la firma nueva de TRUE Gym.' -ForegroundColor Cyan
    Write-Host 'Elige una contraseña de 8 caracteres o más, sin tildes ni ñ, y guárdala en un lugar seguro.'
    Write-Host 'Al escribirla sólo verás asteriscos. Sin ella no podrás publicar actualizaciones de la app.'
    while ($true) {
      $p1 = Read-Password 'Contraseña nueva'
      if ($p1 -notmatch '^[\x20-\x7E]{8,}$') { Write-Host 'Debe tener 8 caracteres o más, sin tildes ni ñ.' -ForegroundColor Yellow; continue }
      if ($p1 -cne (Read-Password 'Repite la contraseña')) { Write-Host 'No coinciden. Inténtalo de nuevo.' -ForegroundColor Yellow; continue }
      break
    }
    $env:TG_KS_PASS = $p1
    New-Item -ItemType Directory -Force -Path (Split-Path $TgKeyPath) | Out-Null
    & $keytool -genkeypair -keystore $TgKeyPath -storetype PKCS12 -alias $TgKeyAlias -keyalg RSA -keysize 4096 -validity 10000 -dname 'CN=TRUE Gym' -storepass:env TG_KS_PASS
    if ($LASTEXITCODE -ne 0) { throw 'No se pudo crear la clave.' }
  } else {
    Write-Host "Clave encontrada: $TgKeyPath" -ForegroundColor Green
    $env:TG_KS_PASS = Read-Password 'Contraseña de la clave'
  }

  $version = Get-TgVersion $frontendDir
  $out = Join-Path $env:USERPROFILE "Downloads\TRUE-Gym-$version-release.apk"
  & (Join-Path $buildTools 'apksigner.bat') sign --ks $TgKeyPath --ks-key-alias $TgKeyAlias --ks-pass env:TG_KS_PASS --out $out $Apk
  if ($LASTEXITCODE -ne 0) { throw 'No se pudo firmar. Revisa la contraseña y vuelve a abrir esta ventana.' }
  if (Test-Path "$out.idsig") { Remove-Item "$out.idsig" }

  $print = Get-TgFingerprint $out
  Set-Content -LiteralPath (Join-Path $frontendDir 'android\firma-release.sha256') -Value $print -Encoding ascii
  $guide = Join-Path $frontendDir '..\docs\frontend\FIRMA_ANDROID.md'
  $utf8 = New-Object System.Text.UTF8Encoding $false
  $text = [IO.File]::ReadAllText($guide) -replace '(?m)^Huella SHA-256: `[^`]*`', "Huella SHA-256: ``$print``"
  [IO.File]::WriteAllText($guide, $text, $utf8)
  [IO.File]::WriteAllText((Join-Path $env:USERPROFILE 'Downloads\FIRMA_ANDROID.md'), $text, $utf8)

  Write-Host ''
  Write-Host "Listo. APK firmada: $out" -ForegroundColor Green
  Write-Host "Clave (guarda una copia en una USB): $TgKeyPath" -ForegroundColor Yellow
  Write-Host 'NO desinstales la app del teléfono hasta que tenga 0 cambios pendientes.' -ForegroundColor Yellow
} finally {
  $env:TG_KS_PASS = $null
}
