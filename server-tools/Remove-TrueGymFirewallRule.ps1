# Elimina la regla de firewall de TRUE Gym (requiere PowerShell como administrador).
[CmdletBinding(SupportsShouldProcess = $true)]
param([int]$Port = 3443)
$name = "TRUE Gym LAN (HTTPS $Port)"
$r = Get-NetFirewallRule -DisplayName $name -ErrorAction SilentlyContinue
if (-not $r) { Write-Host 'No existe la regla.'; exit 0 }
if ($PSCmdlet.ShouldProcess($name, 'Eliminar regla de firewall')) { $r | Remove-NetFirewallRule; Write-Host 'Regla eliminada.' -ForegroundColor Green }
