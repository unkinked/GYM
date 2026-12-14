# Quita el inicio automático de TRUE Gym (borra sólo el acceso directo creado por Enable-TrueGymAutostart.ps1).
$lnk = Join-Path ([Environment]::GetFolderPath('Startup')) 'TRUE Gym (servidor).lnk'
if (Test-Path -LiteralPath $lnk) { Remove-Item -LiteralPath $lnk; Write-Host 'Inicio automático desactivado.' -ForegroundColor Green } else { Write-Host 'El inicio automático no estaba activado.' }
