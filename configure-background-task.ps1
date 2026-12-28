param(
  [Parameter(Mandatory=$true)][string]$InstallRoot,
  [ValidateSet('daily','startup','both','manual')][string]$Mode,
  [ValidatePattern('^(?:[01]\d|2[0-3]):[0-5]\d$')][string]$Time,
  [switch]$WhatIf
)
$ErrorActionPreference='Stop'
$taskName='Assistant Planning - Synchronisation automatique'
$root=[IO.Path]::GetFullPath($InstallRoot).TrimEnd('\')
$exe=Join-Path $root 'SDIS-Collegues.exe'
if(-not(Test-Path -LiteralPath $exe -PathType Leaf)){throw "Executable absent: $exe"}
$testDir=$env:SDIS_COLLEAGUES_TEST_DIR
if($testDir -and !([IO.Path]::GetFullPath($testDir).StartsWith($root+'\',[StringComparison]::OrdinalIgnoreCase))){throw 'Dossier de test hors programme.'}
$isDev=(Test-Path -LiteralPath (Join-Path $root 'DEV_ONLY')) -or (Test-Path -LiteralPath (Join-Path $PSScriptRoot 'DEV_ONLY')) -or [bool]$testDir
if($isDev -and !$WhatIf){throw 'Version de test : aucune modification du planificateur Windows.'}
if(!$PSBoundParameters.ContainsKey('Mode') -or !$PSBoundParameters.ContainsKey('Time')){
  $dataDir=if($testDir){$testDir}else{Join-Path ([Environment]::GetFolderPath('LocalApplicationData')) 'SDIS-Bot-Collegues'}
  $settings=Join-Path $dataDir 'colleague-config.json'
  $config=if(Test-Path -LiteralPath $settings){Get-Content -LiteralPath $settings -Raw -Encoding UTF8|ConvertFrom-Json}else{$null}
  if(!$PSBoundParameters.ContainsKey('Mode')){
    $Mode=if($config -and $config.autoSyncMode){[string]$config.autoSyncMode}else{'daily'}
  }
  if(!$PSBoundParameters.ContainsKey('Time')){
    $Time=if($config -and $config.autoSyncTime){[string]$config.autoSyncTime}else{'07:00'}
  }
}
if($Mode -cnotin @('daily','startup','both','manual')){throw 'Mode de planification non valide.'}
if($Time -cnotmatch '^(?:[01]\d|2[0-3]):[0-5]\d$'){throw 'Heure de planification non valide.'}
$user=[Security.Principal.WindowsIdentity]::GetCurrent()
$sid=[Security.SecurityElement]::Escape($user.User.Value)
$escapedRoot=[Security.SecurityElement]::Escape($root)
$escapedExe=[Security.SecurityElement]::Escape($exe)
# Heure locale sans decalage UTC, conservee lors des changements d'heure.
$now=Get-Date
$clock=[TimeSpan]::ParseExact($Time,'hh\:mm',[Globalization.CultureInfo]::InvariantCulture)
$nextDaily=$now.Date.Add($clock)
if($nextDaily -le $now){$nextDaily=$nextDaily.AddDays(1)}
$dailyStart=$nextDaily.ToString("yyyy-MM-dd'T'HH:mm:ss",[Globalization.CultureInfo]::InvariantCulture)
$triggers=@()
$enabled=if($Mode -eq 'manual'){'false'}else{'true'}
$catchUp=if($Mode -in @('daily','both')){'true'}else{'false'}
if($Mode -in @('daily','both','manual')){
  $dailyEnabled=if($Mode -eq 'manual'){'false'}else{'true'}
  $triggers+="<CalendarTrigger><StartBoundary>$dailyStart</StartBoundary><Enabled>$dailyEnabled</Enabled><ScheduleByDay><DaysInterval>1</DaysInterval></ScheduleByDay></CalendarTrigger>"
}
if($Mode -in @('startup','both')){
  $triggers+="<LogonTrigger><Enabled>true</Enabled><Delay>PT12S</Delay><UserId>$sid</UserId></LogonTrigger>"
}
$triggerXml=$triggers -join ''
$xml=@"
<?xml version="1.0" encoding="UTF-16"?>
<Task version="1.4" xmlns="http://schemas.microsoft.com/windows/2004/02/mit/task">
  <RegistrationInfo><Description>Synchronisation silencieuse Assistant Planning</Description></RegistrationInfo>
  <Triggers>$triggerXml</Triggers>
  <Principals><Principal id="Author"><UserId>$sid</UserId><LogonType>InteractiveToken</LogonType><RunLevel>LeastPrivilege</RunLevel></Principal></Principals>
  <Settings><MultipleInstancesPolicy>IgnoreNew</MultipleInstancesPolicy><DisallowStartIfOnBatteries>false</DisallowStartIfOnBatteries><StopIfGoingOnBatteries>false</StopIfGoingOnBatteries><AllowHardTerminate>true</AllowHardTerminate><StartWhenAvailable>$catchUp</StartWhenAvailable><Enabled>$enabled</Enabled><ExecutionTimeLimit>PT30M</ExecutionTimeLimit><Hidden>true</Hidden></Settings>
  <Actions Context="Author"><Exec><Command>$escapedExe</Command><Arguments>--background-sync</Arguments><WorkingDirectory>$escapedRoot</WorkingDirectory></Exec></Actions>
</Task>
"@
if($WhatIf){$xml;return}
# Do not replace a same-name task that belongs to another installation or Windows account.
try{$previous=Get-ScheduledTask -TaskName $taskName -TaskPath '\' -ErrorAction Stop}catch{if($_.FullyQualifiedErrorId -match 'CmdletizationQuery_NotFound' -or $_.Exception.HResult -eq -2147024894){$previous=$null}else{throw 'TASK_ACCESS_UNKNOWN'}}
if($previous){$owner=[string]$previous.Principal.UserId;try{if($owner -ne $user.User.Value){$owner=([Security.Principal.NTAccount]::new($owner)).Translate([Security.Principal.SecurityIdentifier]).Value}}catch{throw 'TASK_FOREIGN'};$acts=@($previous.Actions);if($owner -ne $user.User.Value -or $acts.Count -ne 1 -or [string]$acts[0].Execute -ne $exe -or [string]$acts[0].Arguments -cne '--background-sync' -or [string]$acts[0].WorkingDirectory -ne $root){throw 'TASK_FOREIGN'};if([string]$previous.State -notin @('Ready','Disabled')){throw 'TASK_ACTIVE'}}
Register-ScheduledTask -TaskName $taskName -TaskPath '\' -Xml $xml -Force | Out-Null
