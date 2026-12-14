# OPCIONAL: crea en el Escritorio accesos directos "TRUE Gym - Iniciar", "Detener", "Panel" y "Estado".
# Sólo crea archivos .lnk en tu Escritorio; no cambia nada más.
[CmdletBinding(SupportsShouldProcess = $true)]
param()
$desk = [Environment]::GetFolderPath('Desktop')
$ps = (Get-Command powershell.exe).Source
$sh = New-Object -ComObject WScript.Shell
$items = @(
  @{ Name = 'TRUE Gym - Iniciar'; Script = 'Start-TrueGym.ps1'; Exit = $false },
  @{ Name = 'TRUE Gym - Detener'; Script = 'Stop-TrueGym.ps1'; Exit = $false },
  @{ Name = 'TRUE Gym - Panel';   Script = 'Open-TrueGymPanel.ps1'; Exit = $true },
  @{ Name = 'TRUE Gym - Estado';  Script = 'Status-TrueGym.ps1'; Exit = $false }
)
foreach ($i in $items) {
  $lnk = Join-Path $desk "$($i.Name).lnk"
  if ($PSCmdlet.ShouldProcess($lnk, 'Crear acceso directo')) {
    $s = $sh.CreateShortcut($lnk)
    $s.TargetPath = $ps
    $noExit = if ($i.Exit) { '' } else { '-NoExit ' }
    $s.Arguments = "-NoProfile $noExit-ExecutionPolicy Bypass -File `"$(Join-Path $PSScriptRoot $i.Script)`""
    $s.WorkingDirectory = $PSScriptRoot
    $s.Save()
    Write-Host "Creado: $lnk"
  }
}
