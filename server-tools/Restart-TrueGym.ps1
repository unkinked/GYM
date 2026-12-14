# Reinicia TRUE Gym (parada ordenada + arranque).
& (Join-Path $PSScriptRoot 'Stop-TrueGym.ps1')
& (Join-Path $PSScriptRoot 'Start-TrueGym.ps1')
exit $LASTEXITCODE
