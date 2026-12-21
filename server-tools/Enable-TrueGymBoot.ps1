param([Parameter(Mandatory)][string]$Account)
$ErrorActionPreference = 'Stop'
$report = Join-Path $PSScriptRoot '..\backend\data\logs\boot.log'
Set-Content $report 'Inicio'
try {
  $hp = Get-CimInstance -Namespace root/hp/instrumentedBIOS -ClassName HP_BIOSEnumeration |
    Where-Object Name -match 'After Power Loss|AC Power Recovery'
  foreach ($item in $hp) {
    Add-Content $report "$($item.Name) = $($item.CurrentValue) [$($item.PossibleValues -join ',')]"
  }
} catch { Add-Content $report 'BIOS no disponible' }
try {
  $name = 'TRUE Gym Watch'
  $watch = Join-Path $PSScriptRoot 'Watch-TrueGym.ps1'
  $action = New-ScheduledTaskAction -Execute "$PSHOME\powershell.exe" -Argument "-NoProfile -WindowStyle Hidden -ExecutionPolicy Bypass -File `"$watch`""
  $settings = New-ScheduledTaskSettingsSet -StartWhenAvailable -MultipleInstances IgnoreNew -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries -ExecutionTimeLimit (New-TimeSpan -Minutes 5)
  $cred = Get-Credential -UserName $Account -Message 'TRUE Gym: contrasena de Windows para iniciar el servidor al encender el PC. No uses el PIN.'
  if (!$cred -or $cred.UserName -ne $Account) { throw 'Cuenta incorrecta' }
  $boot = New-ScheduledTaskTrigger -AtStartup
  $timer = New-ScheduledTaskTrigger -Once -At (Get-Date).AddMinutes(1) -RepetitionInterval (New-TimeSpan -Minutes 1)
  Register-ScheduledTask -TaskName $name -Action $action -Settings $settings -Trigger @($boot,$timer) -User $Account -Password $cred.GetNetworkCredential().Password -RunLevel Limited -Force | Out-Null
  $cred = $null
  Start-ScheduledTask -TaskName $name
  Add-Content $report 'Tarea configurada'
} catch {
  Add-Content $report "Error de tarea $($_.Exception.HResult)"
  Write-Host $_.Exception.Message
  Read-Host 'Pulsa Enter para salir'
}
