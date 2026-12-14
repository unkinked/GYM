# OPCIONAL — NO SE HA EJECUTADO. Sólo si quieres que TRUE Gym arranque al iniciar sesión en Windows.
# Crea un acceso directo en tu carpeta "Inicio" del usuario (no crea servicios ni tareas programadas,
# no necesita administrador y se deshace con Disable-TrueGymAutostart.ps1).
# El servidor no impide la suspensión ni el apagado del equipo.
[CmdletBinding(SupportsShouldProcess = $true)]
param()
$startup = [Environment]::GetFolderPath('Startup')
$lnk = Join-Path $startup 'TRUE Gym (servidor).lnk'
$target = Join-Path $PSScriptRoot 'Start-TrueGym.ps1'
if ($PSCmdlet.ShouldProcess($lnk, 'Crear acceso directo de inicio de sesión')) {
  $sh = New-Object -ComObject WScript.Shell
  $s = $sh.CreateShortcut($lnk)
  $s.TargetPath = (Get-Command powershell.exe).Source
  $s.Arguments = "-NoProfile -ExecutionPolicy Bypass -WindowStyle Hidden -File `"$target`""
  $s.WorkingDirectory = $PSScriptRoot
  $s.WindowStyle = 7
  $s.Description = 'Inicia el servidor TRUE Gym al iniciar sesión'
  $s.Save()
  Write-Host "Inicio automático activado: $lnk" -ForegroundColor Green
}
