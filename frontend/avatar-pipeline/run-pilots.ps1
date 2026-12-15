<#
.SYNOPSIS
  Ejecuta el pipeline reproducible de Blender 4.2 + MPFB2 (CC0) para generar el avatar 3D
  de TRUE Gym y los 3 clips piloto (press-inclinado-mancuernas, curl-mancuernas, sentadilla-barra).
#>
param(
  [ValidateSet('all', 'press-inclinado-mancuernas', 'curl-mancuernas', 'sentadilla-barra')]
  [string]$Pilot = 'all',
  [switch]$StillsOnly,
  [string]$OutDir = (Join-Path $PSScriptRoot 'out\avatar-pilots-2026-12-15')
)
$ErrorActionPreference = 'Stop'

$blender = Join-Path $env:LOCALAPPDATA 'TrueGymTools\blender-4.2.9\blender.exe'
if (-not (Test-Path $blender)) {
  throw "No se encontró Blender 4.2.9 en $blender"
}
$script = Join-Path $PSScriptRoot 'build_avatar_pilots.py'
$extra = @('--out', $OutDir, '--pilot', $Pilot)
if ($StillsOnly) { $extra += '--stills-only' }

& $blender --background --python $script -- @extra
if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }
Write-Host "Salida generada en: $OutDir" -ForegroundColor Green
