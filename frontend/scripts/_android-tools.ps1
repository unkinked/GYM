# Rutas comunes para compilar y firmar la app Android.
$TgKeyPath = Join-Path $env:USERPROFILE 'TrueGymKeys\truegym-release-2026.jks'
$TgKeyAlias = 'truegym'

$home2 = Join-Path $env:USERPROFILE 'TrueGymTools'
if (Test-Path (Join-Path $home2 'jdk-21')) {
  $env:JAVA_HOME = Join-Path $home2 'jdk-21'
  $env:ANDROID_HOME = Join-Path $home2 'Android\Sdk'
} else {
  $env:JAVA_HOME = Join-Path $env:LOCALAPPDATA 'TrueGymTools\jdk-21'
  $env:ANDROID_HOME = Join-Path $env:LOCALAPPDATA 'Android\Sdk'
}
foreach ($need in $env:JAVA_HOME, $env:ANDROID_HOME) {
  if (-not (Test-Path $need)) { throw "Faltan las herramientas de Android: $need" }
}
$env:PATH = "$($env:JAVA_HOME)\bin;$($env:PATH)"

function Get-TgBuildTools {
  (Get-ChildItem (Join-Path $env:ANDROID_HOME 'build-tools') | Sort-Object { [version]($_.Name -replace '[^\d.].*$') } -Descending | Select-Object -First 1).FullName
}
function Get-TgVersion([string]$frontendDir) {
  [regex]::Match((Get-Content (Join-Path $frontendDir 'android\app\build.gradle') -Raw), 'versionName "([^"]+)"').Groups[1].Value
}
function Get-TgFingerprint([string]$apk) {
  $text = & (Join-Path (Get-TgBuildTools) 'apksigner.bat') verify --print-certs $apk | Out-String
  if ($LASTEXITCODE -ne 0) { throw 'La firma de la APK no es válida.' }
  $m = [regex]::Match($text, 'certificate SHA-256 digest: ([0-9a-f]{64})')
  if (-not $m.Success) { throw 'No se pudo leer la huella de la firma.' }
  $m.Groups[1].Value
}
