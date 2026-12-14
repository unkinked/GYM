# Estado de TRUE Gym: direcciones, base de datos, vídeos, dispositivos y última copia (sin secretos).
param([switch]$Brief)
. (Join-Path $PSScriptRoot '_TrueGymCommon.ps1')

$state = Get-TgState
if (-not $state -or -not (Test-TgHealth)) { Write-Host 'TRUE Gym: DETENIDO' -ForegroundColor Yellow; exit 1 }
$s = (Invoke-TgAdmin 'GET' 'status').data
$port = Get-TgPort
Write-Host ''
Write-Host "  TRUE Gym $($s.server.version) en marcha desde $($s.server.startedAt) (PID $($s.server.pid))" -ForegroundColor Green
Write-Host "  Panel:  http://localhost:$port/server   (ábrelo con Open-TrueGymPanel.ps1)"
foreach ($x in $s.surfaces) {
  $mark = if ($x.listening) { 'activa  ' } else { 'NO ACTIVA' }
  Write-Host ("  {0,-7} {1} {2} {3}" -f $x.surface, $mark, $x.url, $(if ($x.note) { "($($x.note))" } else { '' }))
}
if ($Brief) { exit 0 }
Write-Host ("  Base:   {0} entrenamientos, {1} series, {2} repeticiones, esquema v{3}, integridad {4}" -f $s.database.workouts, $s.database.sets, $s.database.reps, $s.database.schemaVersion, $s.database.integrity)
Write-Host ("  Avatar 3D: {0} recursos publicados ({1} animaciones/vídeos), {2} pendientes de revisión, {3} faltan; rutina con animación {4}/{5}" -f $s.media.available, $s.media.animations, $s.media.pendingReview, $s.media.missing, $s.media.coverage.withVideo, $s.media.coverage.exercises)
Write-Host ("  Dispositivos activos: {0}; última sincronización: {1}" -f $s.devices.active, $(if ($s.devices.lastSyncAt) { $s.devices.lastSyncAt } else { 'nunca' }))
$b = $s.backups.last
Write-Host ("  Última copia: {0}" -f $(if ($b) { "$($b.createdAt) (verificada: $($b.verified))" } else { 'ninguna' }))
Write-Host ("  Remoto: {0}" -f $(if ($s.remote.enabled) { "activado $($s.remote.publicUrl)" } else { 'desactivado' }))
Write-Host ''
