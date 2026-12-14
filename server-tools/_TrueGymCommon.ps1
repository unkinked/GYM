# Funciones comunes de los scripts de TRUE Gym (se carga con dot-sourcing).
# Rutas resueltas desde la ubicación del script: funcionan con espacios en las carpetas.
$ErrorActionPreference = 'Stop'
$script:TgRoot    = Split-Path -Parent $PSScriptRoot
$script:TgBackend = Join-Path $script:TgRoot 'backend'
$script:TgServer  = Join-Path $script:TgBackend 'data\server'
$script:TgLogs    = Join-Path $script:TgBackend 'data\logs'
$script:TgState   = Join-Path $script:TgServer 'running.json'
$script:TgKeyFile = Join-Path $script:TgServer 'admin.key'

function Get-TgPort {
  $envFile = Join-Path $script:TgBackend '.env'
  if (Test-Path -LiteralPath $envFile) {
    $line = Get-Content -LiteralPath $envFile | Where-Object { $_ -match '^\s*PORT\s*=\s*(\d+)' } | Select-Object -First 1
    if ($line -and $line -match '(\d+)') { return [int]$Matches[1] }
  }
  return 3000
}

function Get-TgState {
  if (-not (Test-Path -LiteralPath $script:TgState)) { return $null }
  try { $s = Get-Content -LiteralPath $script:TgState -Raw | ConvertFrom-Json } catch { return $null }
  $p = Get-Process -Id $s.pid -ErrorAction SilentlyContinue
  if ($null -eq $p -or $p.ProcessName -ne 'node') { return $null }
  return $s
}

function Get-TgAdminKey {
  if (-not (Test-Path -LiteralPath $script:TgKeyFile)) { return $null }
  return (Get-Content -LiteralPath $script:TgKeyFile -Raw).Trim()
}

function Invoke-TgAdmin([string]$Method, [string]$Path) {
  $key = Get-TgAdminKey
  if (-not $key) { throw 'No existe la clave de administración (inicia el servidor una vez).' }
  $port = Get-TgPort
  return Invoke-RestMethod -Method $Method -Uri "http://127.0.0.1:$port/server/api/$Path" -Headers @{ 'X-Admin-Key' = $key } -ContentType 'application/json' -Body $(if ($Method -eq 'GET') { $null } else { '{}' }) -TimeoutSec 30
}

function Test-TgHealth {
  $port = Get-TgPort
  try { $r = Invoke-RestMethod -Uri "http://127.0.0.1:$port/api/v1/health" -TimeoutSec 3; return ($r.data.status -eq 'ok') } catch { return $false }
}

function Assert-TgNode {
  $node = Get-Command node -ErrorAction SilentlyContinue
  if ($null -eq $node) { throw 'Node.js no está instalado (se necesita 22.13 o superior).' }
  return $node.Source
}
