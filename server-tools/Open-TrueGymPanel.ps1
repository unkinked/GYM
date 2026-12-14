# Abre el panel local en el navegador. La clave de administración viaja en el fragmento (#k=…):
# no se envía al servidor en la URL ni queda en sus registros.
. (Join-Path $PSScriptRoot '_TrueGymCommon.ps1')
if (-not (Test-TgHealth)) {
  Write-Host 'TRUE Gym no está en marcha; iniciándolo...' -ForegroundColor Yellow
  & (Join-Path $PSScriptRoot 'Start-TrueGym.ps1')
  if ($LASTEXITCODE -ne 0) { exit 1 }
}
$key = Get-TgAdminKey
$port = Get-TgPort
Start-Process "http://localhost:$port/server#k=$([uri]::EscapeDataString($key))"
