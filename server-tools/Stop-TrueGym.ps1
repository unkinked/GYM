# Detiene TRUE Gym de forma ordenada (cierra conexiones y la base de datos).
# Sólo actúa sobre el proceso registrado en backend\data\server\running.json.
param([switch]$Recovery)
. (Join-Path $PSScriptRoot '_TrueGymCommon.ps1')
if (!$Recovery -and (Test-Path $script:TgServer)) {
  New-Item -ItemType File -Force -Path (Join-Path $script:TgServer 'paused') | Out-Null
}

$state = Get-TgState
if (-not $state) { Write-Host 'TRUE Gym no está en marcha.'; if (Test-Path -LiteralPath $script:TgState) { Remove-Item -LiteralPath $script:TgState -Force }; exit 0 }

try { Invoke-TgAdmin 'POST' 'shutdown' | Out-Null; Write-Host 'Parada ordenada solicitada...' } catch { Write-Host "No se pudo pedir la parada ordenada: $($_.Exception.Message)" -ForegroundColor Yellow }
for ($i = 0; $i -lt 20; $i++) {
  if (-not (Get-Process -Id $state.pid -ErrorAction SilentlyContinue)) { break }
  Start-Sleep -Milliseconds 500
}
if (Get-Process -Id $state.pid -ErrorAction SilentlyContinue) {
  # SQLite en modo WAL es seguro ante un cierre forzado; sólo se usa si la parada ordenada no respondió
  Write-Host 'Forzando la parada del proceso del servidor...' -ForegroundColor Yellow
  Stop-Process -Id $state.pid -Force
}
if (Test-Path -LiteralPath $script:TgState) { Remove-Item -LiteralPath $script:TgState -Force }
Write-Host 'TRUE Gym detenido.' -ForegroundColor Green
