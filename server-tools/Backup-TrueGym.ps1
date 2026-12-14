# Crea y verifica una copia de seguridad (base + fotos + inventario multimedia, sin duplicar vídeos).
#   Backup-TrueGym.ps1            crea copia
#   Backup-TrueGym.ps1 -List      lista copias
#   Backup-TrueGym.ps1 -Verify    verifica la última
param([switch]$List, [switch]$Verify)
. (Join-Path $PSScriptRoot '_TrueGymCommon.ps1')
$node = Assert-TgNode
$tsx = Join-Path $script:TgBackend 'node_modules\tsx\dist\cli.mjs'
Push-Location -LiteralPath $script:TgBackend
try {
  if ($List) { & $node $tsx 'scripts/backup.ts' '--list'; exit $LASTEXITCODE }
  if ($Verify) { & $node $tsx 'scripts/backup.ts' '--verify'; exit $LASTEXITCODE }
  # Funciona con el servidor en marcha (VACUUM INTO es consistente con WAL) o detenido
  & $node $tsx 'scripts/backup.ts' '--label' 'manual'
  if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }
  & $node $tsx 'scripts/backup.ts' '--verify'
  exit $LASTEXITCODE
} finally { Pop-Location }
