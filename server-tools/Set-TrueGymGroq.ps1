$ErrorActionPreference = 'Stop'
$folder = Join-Path $env:LOCALAPPDATA 'TrueGymTools'
$file = Join-Path $folder 'groq.dpapi'
$model = 'openai/gpt-oss-20b'
Write-Host 'TRUE Gym RC6 - Groq'
Write-Host 'Comprueba la clave en api.groq.com sin enviar datos de entrenamiento.'
Write-Host 'Si es valida se guardara protegida por Windows y se reiniciara TRUE Gym.'
Write-Host 'Para cancelar deja la clave vacia. El texto pegado queda oculto.'
$secret = Read-Host 'Clave API de Groq' -AsSecureString
if (!$secret -or !$secret.Length) { return }
$temp = $null
$stage = 'lectura de la clave'
try {
  $value = ([Net.NetworkCredential]::new('', $secret).Password).Trim()
  if ($value -cnotmatch '^gsk_[A-Za-z0-9_-]+$') { Write-Host 'Formato incorrecto. Pega solo la clave de Groq.'; return }
  $stage = 'comprobacion con Node'
  $node = (Get-Command node.exe -CommandType Application -ErrorAction Stop | Select-Object -First 1).Source
  $check = $value | & $node (Join-Path $PSScriptRoot 'verify-groq.mjs') $model
  if ($LASTEXITCODE -ne 0 -or $check -ne 'OK') {
    if ($LASTEXITCODE -eq 5) { Write-Host "Modelo no disponible: $model" }
    elseif ($check) { Write-Host $check }
    Write-Host "No se guardo la clave. Codigo de verificacion: $LASTEXITCODE"
    return
  }
  Write-Host 'Groq acepto la clave y ofrece el modelo.'
  $stage = 'cifrado con Windows'
  [void][Reflection.Assembly]::Load('System.Security, Version=4.0.0.0, Culture=neutral, PublicKeyToken=b03f5f7f11d50a3a')
  $plain = [Text.Encoding]::UTF8.GetBytes($value)
  try {
    $cipher = [Security.Cryptography.ProtectedData]::Protect($plain,$null,[Security.Cryptography.DataProtectionScope]::CurrentUser)
    $encrypted = 'v1:' + [Convert]::ToBase64String($cipher)
  } finally { [Array]::Clear($plain,0,$plain.Length) }
  $stage = 'guardado local'
  [void][IO.Directory]::CreateDirectory($folder)
  $temp = Join-Path $folder ([guid]::NewGuid().ToString() + '.tmp')
  [IO.File]::WriteAllText($temp, $encrypted, [Text.Encoding]::ASCII)
  $stage = 'verificacion del archivo cifrado'
  $saved = [Convert]::FromBase64String([IO.File]::ReadAllText($temp).Substring(3))
  $plain = [Security.Cryptography.ProtectedData]::Unprotect($saved,$null,[Security.Cryptography.DataProtectionScope]::CurrentUser)
  try {
    if ([Text.Encoding]::UTF8.GetString($plain) -cne $value) { throw 'Error de lectura' }
  } finally { [Array]::Clear($plain,0,$plain.Length) }
  $stage = 'instalacion del archivo'
  if ([IO.File]::Exists($file)) { [IO.File]::Replace($temp,$file,$null) }
  else { [IO.File]::Move($temp,$file) }
} catch {
  Write-Host ("Fallo en {0}. Tipo {1}, linea {2}." -f $stage,$_.Exception.GetType().Name,$_.InvocationInfo.ScriptLineNumber)
  return
} finally {
  if ($temp -and [IO.File]::Exists($temp)) { [IO.File]::Delete($temp) }
  $value = $null
  $secret.Dispose()
}
Write-Host 'Clave guardada. Reiniciando TRUE Gym...'
& powershell.exe -NoProfile -ExecutionPolicy Bypass -File (Join-Path $PSScriptRoot 'Restart-TrueGym.ps1')
if ($LASTEXITCODE -ne 0) { Write-Host 'No se pudo confirmar el reinicio.'; return }
Write-Host 'En la app, abre Preguntar al entrenador y consulta la disponibilidad de Groq.'
