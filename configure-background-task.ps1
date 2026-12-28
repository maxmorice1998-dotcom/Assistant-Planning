param(
  [Parameter(Mandatory=$true)][string]$InstallRoot,
  [switch]$WhatIf
)
$ErrorActionPreference='Stop'
$taskName='Assistant Planning - Synchronisation automatique'
$root=[IO.Path]::GetFullPath($InstallRoot).TrimEnd('\')
$exe=Join-Path $root 'SDIS-Collegues.exe'
if(-not(Test-Path -LiteralPath $exe)){throw "Executable absent: $exe"}
$user=[Security.Principal.WindowsIdentity]::GetCurrent()
$sid=[Security.SecurityElement]::Escape($user.User.Value)
$escapedRoot=[Security.SecurityElement]::Escape($root)
$escapedExe=[Security.SecurityElement]::Escape($exe)
# Sans decalage UTC : le Planificateur utilise 07:00 en heure locale, meme apres un changement d'heure.
$now=Get-Date
$nextDaily=$now.Date.AddHours(7)
if($nextDaily -le $now){$nextDaily=$nextDaily.AddDays(1)}
$dailyStart=$nextDaily.ToString("yyyy-MM-dd'T'HH:mm:ss",[Globalization.CultureInfo]::InvariantCulture)
$xml=@"
<?xml version="1.0" encoding="UTF-16"?>
<Task version="1.4" xmlns="http://schemas.microsoft.com/windows/2004/02/mit/task">
  <RegistrationInfo><Description>Synchronisation silencieuse Assistant Planning</Description></RegistrationInfo>
  <Triggers>
    <CalendarTrigger><StartBoundary>$dailyStart</StartBoundary><Enabled>true</Enabled><ScheduleByDay><DaysInterval>1</DaysInterval></ScheduleByDay></CalendarTrigger>
    <LogonTrigger><Enabled>true</Enabled><Delay>PT12S</Delay><UserId>$sid</UserId></LogonTrigger>
    <SessionStateChangeTrigger><StateChange>SessionUnlock</StateChange><Enabled>true</Enabled><Delay>PT12S</Delay><UserId>$sid</UserId></SessionStateChangeTrigger>
    <EventTrigger><Enabled>true</Enabled><Subscription>&lt;QueryList&gt;&lt;Query Id="0" Path="System"&gt;&lt;Select Path="System"&gt;*[System[Provider[@Name="Microsoft-Windows-Power-Troubleshooter"] and EventID=1]]&lt;/Select&gt;&lt;/Query&gt;&lt;/QueryList&gt;</Subscription><Delay>PT12S</Delay></EventTrigger>
  </Triggers>
  <Principals><Principal id="Author"><UserId>$sid</UserId><LogonType>InteractiveToken</LogonType><RunLevel>LeastPrivilege</RunLevel></Principal></Principals>
  <Settings><MultipleInstancesPolicy>IgnoreNew</MultipleInstancesPolicy><DisallowStartIfOnBatteries>false</DisallowStartIfOnBatteries><StopIfGoingOnBatteries>false</StopIfGoingOnBatteries><AllowHardTerminate>true</AllowHardTerminate><StartWhenAvailable>true</StartWhenAvailable><ExecutionTimeLimit>PT30M</ExecutionTimeLimit><Hidden>true</Hidden></Settings>
  <Actions Context="Author"><Exec><Command>$escapedExe</Command><Arguments>--background-sync</Arguments><WorkingDirectory>$escapedRoot</WorkingDirectory></Exec></Actions>
</Task>
"@
if($WhatIf){$xml;exit 0}
Register-ScheduledTask -TaskName $taskName -TaskPath "\" -Xml $xml -Force | Out-Null
