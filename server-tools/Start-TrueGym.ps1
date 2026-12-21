# Inicia el servidor TRUE Gym en segundo plano (ventana oculta) y espera a que responda.
#   powershell -ExecutionPolicy Bypass -File "server-tools\Start-TrueGym.ps1"
# - Si hay migraciones pendientes, primero crea y verifica una copia; si falla, NO migra ni arranca.
# - No abre puertos del router, no crea túneles, no cambia el firewall y no impide la suspensión del PC.
param([switch]$Foreground)
. (Join-Path $PSScriptRoot '_TrueGymCommon.ps1')
Remove-Item -LiteralPath (Join-Path $script:TgServer 'paused') -ErrorAction SilentlyContinue

$state = Get-TgState
if ($state -and (Test-TgHealth)) {
  Write-Host "TRUE Gym ya está en marcha (PID $($state.pid))." -ForegroundColor Green
  & (Join-Path $PSScriptRoot 'Status-TrueGym.ps1') -Brief
  exit 0
}

$node = Assert-TgNode
if (-not (Test-Path -LiteralPath (Join-Path $script:TgBackend '.env'))) { Write-Host 'Falta backend\.env (ver docs\backend\RC3_CONNECTION_GUIDE.md).' -ForegroundColor Red; exit 1 }
$tsx = Join-Path $script:TgBackend 'node_modules\tsx\dist\cli.mjs'
if (-not (Test-Path -LiteralPath $tsx)) { Write-Host 'Faltan dependencias: ejecuta "npm ci" en backend.' -ForegroundColor Red; exit 1 }

Push-Location -LiteralPath $script:TgBackend
try {
  Write-Host 'Comprobando migraciones (copia previa automática si hay cambios)...'
  & $node $tsx 'scripts/migrate.ts'
  if ($LASTEXITCODE -ne 0) { Write-Host 'La migración no se completó; el servidor no se inicia.' -ForegroundColor Red; exit $LASTEXITCODE }

  # Credencial opcional solo para la cuenta de Windows que la guardo.
  $groqFile = Join-Path $env:LOCALAPPDATA 'TrueGymTools\groq.dpapi'
  if ((Test-Path -LiteralPath $groqFile) -and !$env:GROQ_API_KEY) {
    try {
      $encoded = [IO.File]::ReadAllText($groqFile).Trim()
      if ($encoded.StartsWith('v1:')) {
        [void][Reflection.Assembly]::Load('System.Security, Version=4.0.0.0, Culture=neutral, PublicKeyToken=b03f5f7f11d50a3a')
        $plain = [Security.Cryptography.ProtectedData]::Unprotect([Convert]::FromBase64String($encoded.Substring(3)),$null,[Security.Cryptography.DataProtectionScope]::CurrentUser)
        try { $env:GROQ_API_KEY = [Text.Encoding]::UTF8.GetString($plain) }
        finally { [Array]::Clear($plain,0,$plain.Length) }
      } else {
        $protected = ConvertTo-SecureString $encoded -ErrorAction Stop
        $env:GROQ_API_KEY = [Net.NetworkCredential]::new('', $protected).Password
      }
      $env:COACH_AI_ENABLED = 'true'
      $env:COACH_AI_MODEL = 'openai/gpt-oss-20b'
    } catch { Write-Warning 'No se pudo leer la clave de Groq. Continua el entrenador local.' }
  }

  if ($Foreground) { & $node $tsx 'src/index.ts'; exit $LASTEXITCODE }

  New-Item -ItemType Directory -Force -Path $script:TgLogs | Out-Null
  $out = Join-Path $script:TgLogs 'server.out.log'
  $err = Join-Path $script:TgLogs 'server.err.log'
  foreach ($f in @($out, $err)) { if ((Test-Path -LiteralPath $f) -and ((Get-Item -LiteralPath $f).Length -gt 5MB)) { Move-Item -LiteralPath $f -Destination "$f.1" -Force } }
  $p = Start-Process -FilePath $node -ArgumentList @("`"$tsx`"", 'src/index.ts') -WorkingDirectory $script:TgBackend -WindowStyle Hidden -RedirectStandardOutput $out -RedirectStandardError $err -PassThru
} finally { Pop-Location }

Write-Host -NoNewline 'Iniciando'
for ($i = 0; $i -lt 40; $i++) {
  Start-Sleep -Milliseconds 750
  if ($p.HasExited) { break }
  if (Test-TgHealth) { break }
  Write-Host -NoNewline '.'
}
Write-Host ''
if ($p.HasExited -or -not (Test-TgHealth)) {
  Write-Host 'El servidor no respondió. Últimas líneas del registro de errores:' -ForegroundColor Red
  if (Test-Path -LiteralPath $err) { Get-Content -LiteralPath $err -Tail 15 }
  exit 1
}
$st = Get-TgState
Write-Host "TRUE Gym en marcha (PID del servidor $(if ($st) { $st.pid } else { $p.Id }))." -ForegroundColor Green
& (Join-Path $PSScriptRoot 'Status-TrueGym.ps1') -Brief
