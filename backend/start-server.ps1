# TRUE Gym - arranque del servidor local en Windows con un solo comando:
#   powershell -ExecutionPolicy Bypass -File .\start-server.ps1
# (o desde backend:  npm run serve)
#
# Qué hace, en orden:
#   1. Comprueba Node.js >= 22.13 y que exista backend\.env (no lo crea con secretos inventados).
#   2. Instala dependencias sólo si falta node_modules.
#   3. Si hay migraciones pendientes: crea y verifica una copia de seguridad (BD + fotos) y después migra.
#      Si la copia no supera la verificación de integridad, NO migra y se detiene.
#   4. Inicia el servidor en primer plano (Ctrl+C para detenerlo).
# No abre puertos del router, no crea túneles públicos ni registra servicios o tareas del sistema.

$ErrorActionPreference = 'Stop'
Set-Location -Path $PSScriptRoot

$node = Get-Command node -ErrorAction SilentlyContinue
if ($null -eq $node) { Write-Host 'Node.js no está instalado. Instala Node 22.13 o superior desde https://nodejs.org' -ForegroundColor Red; exit 1 }
$ver = (& node -p "process.versions.node").Trim()
$parts = $ver.Split('.') | ForEach-Object { [int]$_ }
if ($parts[0] -lt 22 -or ($parts[0] -eq 22 -and $parts[1] -lt 13)) { Write-Host "Node $ver es antiguo: se necesita 22.13 o superior (node:sqlite)." -ForegroundColor Red; exit 1 }

if (-not (Test-Path '.env')) {
  Write-Host 'Falta backend\.env. Copia .env.example a .env y genera JWT_SECRET con:' -ForegroundColor Yellow
  Write-Host '  node -e "console.log(require(''crypto'').randomBytes(48).toString(''base64url''))"'
  exit 1
}

if (-not (Test-Path 'node_modules')) {
  Write-Host 'Instalando dependencias (npm ci)...'
  & npm ci
  if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }
}

Write-Host 'Comprobando migraciones (copia de seguridad previa automática si hay cambios de esquema)...'
& npx tsx scripts/migrate.ts
if ($LASTEXITCODE -ne 0) { Write-Host 'La migración no se completó. La base no se ha modificado si la copia previa falló. Revisa el mensaje anterior.' -ForegroundColor Red; exit $LASTEXITCODE }

Write-Host 'Iniciando TRUE Gym (Ctrl+C para detener)...' -ForegroundColor Green
& npx tsx src/index.ts
exit $LASTEXITCODE
