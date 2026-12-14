# PREPARADO — NO SE HA EJECUTADO. Requiere tu autorización expresa y una consola de PowerShell "como administrador".
#
# Regla mínima de entrada para que el teléfono llegue al servidor por la red de casa:
#   - sólo el programa node.exe que ejecuta TRUE Gym
#   - sólo TCP 3443 (HTTPS LAN)
#   - sólo perfil de red Privado
#   - sólo direcciones de la subred local (LocalSubnet)
# No desactiva el firewall, no abre otros puertos y no toca el router.
#   Ver:     Add-TrueGymFirewallRule.ps1 -WhatIf
#   Aplicar: Add-TrueGymFirewallRule.ps1
#   Quitar:  Remove-TrueGymFirewallRule.ps1
[CmdletBinding(SupportsShouldProcess = $true)]
param([int]$Port = 3443)
$ErrorActionPreference = 'Stop'
$name = "TRUE Gym LAN (HTTPS $Port)"
$node = (Get-Command node -ErrorAction Stop).Source
$isAdmin = ([Security.Principal.WindowsPrincipal][Security.Principal.WindowsIdentity]::GetCurrent()).IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)

Write-Host "Regla:     $name"
Write-Host "Programa:  $node"
Write-Host "Puerto:    TCP $Port (entrada)"
Write-Host 'Perfil:    Privado'
Write-Host 'Origen:    LocalSubnet (sólo la red local)'
if (Get-NetFirewallRule -DisplayName $name -ErrorAction SilentlyContinue) { Write-Host 'La regla ya existe; no se cambia nada.' -ForegroundColor Green; exit 0 }
if (-not $isAdmin -and -not $WhatIfPreference) { Write-Host 'Hace falta abrir PowerShell como administrador para crear la regla.' -ForegroundColor Yellow; exit 1 }
if ($PSCmdlet.ShouldProcess($name, 'Crear regla de firewall de entrada')) {
  New-NetFirewallRule -DisplayName $name -Description 'TRUE Gym: acceso del teléfono por la red de casa (HTTPS). Creada a petición del usuario.' `
    -Direction Inbound -Action Allow -Protocol TCP -LocalPort $Port -Program $node -Profile Private -RemoteAddress LocalSubnet -Enabled True | Out-Null
  Write-Host 'Regla creada.' -ForegroundColor Green
}
