param([switch]$CheckOnly)
. (Join-Path $PSScriptRoot '_TrueGymCommon.ps1')
$log = Join-Path $script:TgLogs 'watch.log'
$paused = Join-Path $script:TgServer 'paused'
function Write-TgEvent([string]$message) {
  if ((Test-Path $log) -and (Get-Item $log).Length -gt 1MB) {
    Move-Item -LiteralPath $log -Destination "$log.1" -Force
  }
  Add-Content -LiteralPath $log -Value "$(Get-Date -Format s) $message"
}
# Igual que el servidor: sin REMOTE_ENABLED=true en backend\.env, el acceso remoto esta apagado.
function Test-TgRemoteEnabled {
  $value = $env:REMOTE_ENABLED
  $envFile = Join-Path $script:TgBackend '.env'
  if (!$value -and (Test-Path -LiteralPath $envFile)) {
    foreach ($line in Get-Content -LiteralPath $envFile) {
      if ($line -match '^\s*REMOTE_ENABLED\s*=\s*["'']?(\w+)') { $value = $Matches[1] }
    }
  }
  return $value -eq 'true'
}
function Test-TgListeners {
  if (!(Test-TgHealth)) { return $false }
  if (!(Test-TgRemoteEnabled)) { return $true }
  try {
    $response = Invoke-RestMethod 'http://127.0.0.1:3001/api/v1/health' -TimeoutSec 4
    return $response.data.status -eq 'ok'
  } catch { return $false }
}
if (Test-Path $paused) { return }
if (!(Test-TgListeners)) {
  if ($CheckOnly) { throw 'Servidor sin respuesta' }
  $server = Get-TgState
  if ($server) {
    foreach ($attempt in 1..2) {
      Start-Sleep 10
      if ((Test-TgListeners) -or (Test-Path $paused)) { return }
    }
    $proc = Get-CimInstance Win32_Process -Filter "ProcessId=$($server.pid)"
    if (!$proc -or !$proc.CommandLine.Contains($script:TgBackend) -or
        $proc.CommandLine -notmatch 'src[\\/]index\.ts' -or (Get-TgState).pid -ne $server.pid) {
      Write-TgEvent 'PID sin verificar. Se omite la parada.'
      return
    }
    Write-TgEvent 'Tres fallos locales. Reinicio.'
    & "$PSScriptRoot\Stop-TrueGym.ps1" -Recovery
  }
  if ((Test-Path $paused) -or (Test-TgHealth)) { return }
  Write-TgEvent 'Inicio del servidor'
  & "$PSScriptRoot\Start-TrueGym.ps1"
  if (!(Test-TgListeners)) { Write-TgEvent 'Inicio fallido'; exit 1 }
}
# Acceso remoto apagado por el usuario: no tocar Tailscale ni Funnel.
if (!(Test-TgRemoteEnabled)) { Write-TgEvent 'Local OK. Remoto desactivado'; return }
# No reiniciar SQLite por una caida de Internet.
$ts = Join-Path $env:ProgramFiles 'Tailscale\tailscale.exe'
$info = & $ts status --json | ConvertFrom-Json
if ($info.BackendState -ne 'Running') {
  Write-TgEvent 'Tailscale sin conexion'
  if (!$CheckOnly -and $info.BackendState -eq 'Stopped') { & $ts up --timeout=10s }
  return
}
$route = & $ts funnel status --json | ConvertFrom-Json
if (!$route.AllowFunnel -and !$route.Web -and !$route.TCP) {
  Write-TgEvent 'Funnel ausente'
  if (!$CheckOnly -and $LASTEXITCODE -eq 0 -and $null -ne $route) {
    & $ts funnel --bg http://127.0.0.1:3001
  }
}
try {
  $url = 'https://' + $info.Self.DNSName.TrimEnd('.') + '/api/v1/health'
  if ((Invoke-RestMethod $url -TimeoutSec 8).data.status -ne 'ok') { throw }
  Write-TgEvent 'Local y remoto OK'
} catch { Write-TgEvent 'Remoto sin respuesta. Local OK' }
