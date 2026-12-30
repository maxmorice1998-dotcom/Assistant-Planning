
param(
 [Parameter(Mandatory=$true)][string]$Package,
 [Parameter(Mandatory=$true)][string]$ExpectedVersion,
 [Parameter(Mandatory=$true)][string]$ExpectedSha256,
 [Parameter(Mandatory=$true)][long]$ExpectedSize,
 [string]$FixtureRoot,[switch]$FixtureNativeHealth
)
$ErrorActionPreference='Stop'
[Console]::OutputEncoding=[Text.UTF8Encoding]::new($false)
Add-Type -AssemblyName System.IO.Compression.FileSystem
Add-Type -AssemblyName System.IO.Compression
$fixture=[bool]$FixtureRoot
$nonce=[guid]::NewGuid().ToString('N')
function Full([string]$p){if(!$p){throw 'PATH_INVALID'};[IO.Path]::GetFullPath($p).TrimEnd('\')}
function Equal([string]$a,[string]$b){[string]::Equals((Full $a),(Full $b),[StringComparison]::OrdinalIgnoreCase)}
function ReadJson([string]$p){Get-Content -LiteralPath $p -Raw -Encoding UTF8|ConvertFrom-Json}
function WriteJson([string]$p,$value){[IO.File]::WriteAllText($p,($value|ConvertTo-Json -Depth 10 -Compress),[Text.UTF8Encoding]::new($false))}
function PlainParents([string]$p){$q=Full $p;while($q){if((Test-Path -LiteralPath $q) -and ((Get-Item -LiteralPath $q -Force).Attributes -band [IO.FileAttributes]::ReparsePoint)){throw 'REPARSE_POINT'};$parent=Split-Path $q -Parent;if(!$parent -or $parent -eq $q){break};$q=$parent}}
function TreeFiles([string]$p){
 PlainParents $p
 if(!(Test-Path -LiteralPath $p -PathType Container)){throw 'PATH_INVALID'}
 $stack=[Collections.Generic.Stack[string]]::new();$stack.Push((Full $p))
 while($stack.Count){foreach($e in Get-ChildItem -LiteralPath $stack.Pop() -Force -ErrorAction Stop){
  if($e.Attributes -band [IO.FileAttributes]::ReparsePoint){throw 'REPARSE_POINT'}
  if($e.PSIsContainer){$stack.Push($e.FullName)}else{Write-Output $e}
 }}
}
function RemoveOwnedTree([string]$p,[string]$expected){if(!(Equal $p $expected)){throw 'PATH_INVALID'};if(!(Test-Path -LiteralPath $p)){return};$null=@(TreeFiles $p);[IO.Directory]::Delete($p,$true)}
function Progress([string]$stage){Write-Output ('AP_STAGE|'+$stage)}
function Measure-Step([string]$label,[scriptblock]$action){$watch=[Diagnostics.Stopwatch]::StartNew();try{& $action}finally{if($fixture){Write-Output ('AP_TIMING|'+$label+'|'+$watch.ElapsedMilliseconds)}}}
function Status([bool]$ok,[string]$code,[bool]$manual=$false){[pscustomobject]@{ok=$ok;code=$code;manual=$manual}|ConvertTo-Json -Compress}
if($fixture){
 $dev=Full $PSScriptRoot;$FixtureRoot=Full $FixtureRoot
 if(!(Test-Path -LiteralPath (Join-Path $dev 'DEV_ONLY')) -or $FixtureRoot -notmatch ('^'+[regex]::Escape($dev)+'\\\.(?:fresh-install-fixture|uninstall-fixture)-[0-9a-f]{32}$') -or !(Test-Path -LiteralPath (Join-Path $FixtureRoot 'FIXTURE_ONLY'))){throw 'FIXTURE_ONLY'}
 $local=$FixtureRoot;$work=$FixtureRoot;$sid='S-1-5-21-FAKE';$winPath=Join-Path $FixtureRoot 'windows-state.json'
}else{
 if($FixtureNativeHealth -or $env:SDIS_COLLEAGUES_TEST_DIR -or (Test-Path -LiteralPath (Join-Path $PSScriptRoot 'DEV_ONLY'))){throw 'FIXTURE_ONLY'}
 $local=[Environment]::GetFolderPath('LocalApplicationData');if(!$local){throw 'PATH_INVALID'};$local=Full $local
 $work=Full $PSScriptRoot
 $temp=Full ([IO.Path]::GetTempPath())
 if($work -notmatch ('^'+[regex]::Escape($temp)+'\\assistant-planning-fresh-[0-9a-f]{32}$')){throw 'PATH_INVALID'}
 $sid=[Security.Principal.WindowsIdentity]::GetCurrent().User.Value
}
$app=Join-Path $local 'Assistant Planning';$data=Join-Path $local 'SDIS-Bot-Collegues';$stage=Join-Path $local ('.apfresh-'+$nonce);$exe=Join-Path $app 'SDIS-Collegues.exe'
$Package=Full $Package
if(!(Equal $Package (Join-Path $work 'AssistantPlanning-app.zip'))){throw 'PATH_INVALID'}
PlainParents $local;PlainParents $work;PlainParents $Package;PlainParents $app;PlainParents $data
$taskName='Assistant Planning - Synchronisation automatique'
$registryKey='HKCU:\Software\Microsoft\Windows\CurrentVersion\Uninstall\AssistantPlanning-UDSP14'
$entry=@{APUninstallSchema='1';DisplayName='Assistant Planning';DisplayVersion=$ExpectedVersion;Publisher='UDSP 14';InstallLocation=$app;DisplayIcon=('"' +$exe+'",0');UninstallString=('"'+$exe+'" --uninstall');NoModify=1;NoRepair=1}
$locks=@();$links=@();$taskCreated=$false;$registryCreated=$false;$moved=$false;$ownedStage=$false;$pinnedInventory=''
function State{ReadJson $winPath}
function SaveState($s){WriteJson $winPath $s}
function TaskSafe(){try{Get-ScheduledTask -TaskName $taskName -TaskPath '\' -ErrorAction Stop}catch{if($_.FullyQualifiedErrorId -match 'CmdletizationQuery_NotFound' -or $_.Exception.HResult -eq -2147024894){return $null};throw 'TASK_ACCESS_UNKNOWN'}}
function OwnTask($t){
 if(!$t){return $false};$p=[string]$t.Principal.UserId;try{if($p -ne $sid -and !$fixture){$p=([Security.Principal.NTAccount]::new($p)).Translate([Security.Principal.SecurityIdentifier]).Value}}catch{return $false}
 $a=@($t.Actions);return $p -eq $sid -and $a.Count -eq 1 -and (Equal ([string]$a[0].Execute) $exe) -and [string]$a[0].Arguments -ceq '--background-sync' -and (Equal ([string]$a[0].WorkingDirectory) $app)
}
function ShortcutPaths{
 if($fixture){return @('Desktop','Programs')|ForEach-Object {Join-Path $local ($_+'\Assistant Planning.lnk')}}
 $d=[Environment]::GetFolderPath('DesktopDirectory');$p=[Environment]::GetFolderPath('Programs')
 if(!$d -or !$p){throw 'SHORTCUT_ACCESS_UNKNOWN'}
 return @((Join-Path $d 'Assistant Planning.lnk'),(Join-Path $p 'Assistant Planning.lnk'))
}
function ClearExternal{
 if($fixture){$s=State;if($s.task){throw 'TASK_EXISTS'};if($s.registry){throw 'REGISTRY_EXISTS'};if(@($s.links|Where-Object {$_}).Count){throw 'SHORTCUT_EXISTS'}}
 else{
  if(TaskSafe){throw 'TASK_EXISTS'};if(Test-Path -LiteralPath $registryKey){throw 'REGISTRY_EXISTS'}
  foreach($p in ShortcutPaths){PlainParents (Split-Path $p -Parent);if(Test-Path -LiteralPath $p){throw 'SHORTCUT_EXISTS'}}
 }
}
function Data-check([bool]$ownLocks=$false){
 PlainParents $data
 if(!(Test-Path -LiteralPath $data)){return}
 if(!(Test-Path -LiteralPath $data -PathType Container)){throw 'DATA_UNVERIFIED'}
 $names=@('sync-worker.lock','support-send.lock','support-data.lock','diagnostic-send.lock','sync-error-mail.lock','.dendreo-write.lock')
 if(!$ownLocks){$names+=@('sync.lock','update.lock')}
 foreach($n in $names){if(Test-Path -LiteralPath (Join-Path $data $n)){throw 'OPERATION_ACTIVE'}}
 $cfg=Join-Path $data 'colleague-config.json'
 if(!(Test-Path -LiteralPath $cfg)){
  $others=@(Get-ChildItem -LiteralPath $data -Force|Where-Object {!($ownLocks -and $_.Name -in @('sync.lock','update.lock'))})
  if($others.Count){throw 'DATA_UNVERIFIED'}
 }else{
  PlainParents $cfg
  try{$c=ReadJson $cfg;if(!$c -or !($c -is [pscustomobject])){throw 'invalid'}}catch{throw 'DATA_UNVERIFIED'}
  $mode=if($c.autoSyncMode){[string]$c.autoSyncMode}else{'daily'};$time=if($c.autoSyncTime){[string]$c.autoSyncTime}else{'07:00'}
  if($mode -cnotin @('daily','startup','both','manual') -or $time -notmatch '^(?:[01]\d|2[0-3]):[0-5]\d$' -or ($c.syncMode -and [string]$c.syncMode -cnotin @('google-only','dendreo-only','google-dendreo'))){throw 'DATA_UNVERIFIED'}
 }
 $journal=Join-Path $data 'update-recovery.json'
 if(Test-Path -LiteralPath $journal){PlainParents $journal;try{$j=ReadJson $journal;if($j.schema -ne 2 -or $j.stage -notin @('completed','recovered','failed-before-replace') -or !(Equal ([string]$j.install) $app)){throw 'unverified'}}catch{throw 'RECOVERY_REQUIRED'}}
}
function Lock-Both{
 if(!(Test-Path -LiteralPath $data)){[IO.Directory]::CreateDirectory($data)|Out-Null}
 foreach($n in @('sync.lock','update.lock')){
  $path=Join-Path $data $n;$bytes=[Text.UTF8Encoding]::new($false).GetBytes((@{pid=$PID;type='fresh-install';nonce=$nonce;date=(Get-Date).ToUniversalTime().ToString('o')}|ConvertTo-Json -Compress))
  try{$f=[IO.File]::Open($path,[IO.FileMode]::CreateNew,[IO.FileAccess]::Write,[IO.FileShare]::Read)}catch{throw 'OPERATION_ACTIVE'}
  try{$f.Write($bytes,0,$bytes.Length);$f.Flush($true)}finally{$f.Dispose()}
  $script:locks+=,$path
 }
}
function Unlock{
 foreach($p in $locks){try{$m=ReadJson $p;if($m.pid -eq $PID -and $m.nonce -eq $nonce -and $m.type -eq 'fresh-install'){[IO.File]::Delete($p)}}catch{}}
}
function OwnLocks{
 foreach($p in $locks){try{$m=ReadJson $p;if($m.pid -ne $PID -or $m.nonce -cne $nonce -or $m.type -cne 'fresh-install'){throw 'bad'}}catch{throw 'OPERATION_ACTIVE'}}
 if($locks.Count -ne 2){throw 'OPERATION_ACTIVE'}
}
function Path-Check([string]$name){
 if(!$name -or $name.Length -gt 240 -or $name -match '[^\x20-\x7e]|[\\:*?"<>|]' -or $name.StartsWith('/') -or $name.EndsWith('/')){throw 'PACKAGE_PATH'}
 $parts=$name.Split('/')
 foreach($part in $parts){
  if(!$part -or $part -in @('.','..') -or $part.StartsWith(' ') -or $part.EndsWith(' ') -or $part.EndsWith('.') -or $part -match '^(?i:CON|PRN|AUX|NUL|COM[0-9]|LPT[0-9]|CLOCK\$|CONIN\$|CONOUT\$) *(?:\.|$)' -or $part -match '^[^/]+~[0-9]+(?:\.[^.]*)?$' -or $part -match '^(?i:\.git|\.svn|\.hg|secrets|profiles|logs|diagnostics|backups|DEV_ONLY|FIXTURE_ONLY|SDIS-Bot-Collegues|\.health-probe-readonly|\.assistant-planning-.*|\.env(?:\..*)?)$'){throw 'PACKAGE_PATH'}
 }
 if($parts[-1] -match '^(?i:colleague-config|alert|dendreo-config|token|credentials|client_secret.*|google-calendar|google-oauth-diagnostic|last-real-sync|update-recovery.*|update-progress|update-result|update-failed.*|simulation-status|planning-dashboard|mail-status|sync-progress|sync-history|sync-error-mail|connection-status|dendreo-reconnexion-attempt|support-preferences|support-last-report|support-queue|support-status)\.json(?:\.previous)?$|(?i)\.(?:dpapi|log|pfx|p12|pem|key|tmp|bak|jsonl|lock)$'){throw 'PACKAGE_PRIVATE_PATH'}
}
function Expand-Checked{
 if($ExpectedVersion -notmatch '^1\.0\.\d+$' -or $ExpectedSha256 -notmatch '^[a-fA-F0-9]{64}$' -or $ExpectedSize -le 0 -or $ExpectedSize -gt 1GB){throw 'MANIFEST_INVALID'}
 if(!(Test-Path -LiteralPath $Package -PathType Leaf) -or (Get-Item -LiteralPath $Package).Length -ne $ExpectedSize -or (Get-FileHash -LiteralPath $Package -Algorithm SHA256).Hash -ne $ExpectedSha256){throw 'PACKAGE_INTEGRITY'}
 if(Test-Path -LiteralPath $stage){throw 'PATH_INVALID'}
 $zip=[IO.Compression.ZipFile]::OpenRead($Package)
 try{
  $map=@{};$total=0L
  if($zip.Entries.Count -lt 1 -or $zip.Entries.Count -gt 20000){throw 'PACKAGE_TOO_LARGE'}
  foreach($e in $zip.Entries){
   $n=[string]$e.FullName;Path-Check $n
   $attrs=[long]$e.ExternalAttributes -band 0xffffffffL;$type=($attrs -shr 16) -band 0xf000
   if(($type -ne 0 -and $type -ne 0x8000) -or (($attrs -band 0x418) -ne 0)){throw 'PACKAGE_PATH'}
   $dest=Full (Join-Path $stage ($n.Replace('/','\')))
   if(!$dest.StartsWith($stage+'\',[StringComparison]::OrdinalIgnoreCase) -or $map.ContainsKey($n)){throw 'PACKAGE_PATH'}
   if($dest.Length -gt 250 -or (Join-Path $app ($n.Replace('/','\'))).Length -gt 250){throw 'PACKAGE_PATH_TOO_LONG'}
   $map[$n]=$true;$total+=$e.Length;if($total -gt 3GB){throw 'PACKAGE_TOO_LARGE'}
  }
  foreach($n in $map.Keys){$parent=$n;while($parent.Contains('/')){$parent=$parent.Substring(0,$parent.LastIndexOf('/'));if($map.ContainsKey($parent)){throw 'PACKAGE_PATH'}}}
  $drive=[IO.DriveInfo]::new([IO.Path]::GetPathRoot($stage));if($drive.AvailableFreeSpace -lt ($total+128MB)){throw 'DISK_SPACE'}
  [IO.Directory]::CreateDirectory($stage)|Out-Null;$script:ownedStage=$true
  foreach($e in $zip.Entries){
   $target=Join-Path $stage $e.FullName.Replace('/','\');[IO.Directory]::CreateDirectory((Split-Path $target -Parent))|Out-Null
   $input=$e.Open();try{$output=[IO.File]::Open($target,[IO.FileMode]::CreateNew,[IO.FileAccess]::Write,[IO.FileShare]::None);try{$input.CopyTo($output);$output.Flush()}finally{$output.Dispose()}}finally{$input.Dispose()}
   if((Get-Item -LiteralPath $target).Length -ne $e.Length){throw 'PACKAGE_INTEGRITY'}
  }
 }finally{$zip.Dispose()}
}
function StreamHash([string]$p){
 $h=[Security.Cryptography.SHA256]::Create()
 $s=[IO.FileStream]::new($p,[IO.FileMode]::Open,[IO.FileAccess]::Read,[IO.FileShare]::Read,1MB,[IO.FileOptions]::SequentialScan)
 try{[BitConverter]::ToString($h.ComputeHash($s)).Replace('-','')}finally{$s.Dispose();$h.Dispose()}
}
function Verify-Inventory([string]$dir){
 $required=@('SDIS-Collegues.exe','SDIS-Collegues-Bridge.exe','AssistantPlanning-UpdateLauncher.exe','app-version.json','ui-backend.js','update-client.js','update-config.json','update-helper.ps1','recover-update.ps1','configure-background-task.ps1','register-uninstall.ps1','uninstall-assistant.ps1','uninstall-inventory.json','runtime\node\node.exe')
 foreach($n in $required){if(!(Test-Path -LiteralPath (Join-Path $dir $n) -PathType Leaf)){throw 'PACKAGE_INCOMPLETE'}}
 if(!(Test-Path -LiteralPath (Join-Path $dir 'runtime\browser') -PathType Container)){throw 'PACKAGE_INCOMPLETE'}
 $inventoryPath=Join-Path $dir 'uninstall-inventory.json';$inventoryHash=(Get-FileHash -LiteralPath $inventoryPath -Algorithm SHA256).Hash
 if(!$script:pinnedInventory){$script:pinnedInventory=$inventoryHash}elseif($script:pinnedInventory -ne $inventoryHash){throw 'PACKAGE_INTEGRITY'}
 $info=ReadJson (Join-Path $dir 'app-version.json');$inv=ReadJson $inventoryPath
 if($info.version -cne $ExpectedVersion -or $inv.version -cne $ExpectedVersion -or $inv.schema -ne 1){throw 'VERSION_MISMATCH'}
 $map=@{};foreach($r in @($inv.files)){
  $p=[string]$r.path;Path-Check $p
  if($p -eq 'uninstall-inventory.json' -or $map.ContainsKey($p) -or [string]$r.sha256 -notmatch '^[a-fA-F0-9]{64}$' -or [long]$r.size -lt 0){throw 'PACKAGE_INTEGRITY'};$map[$p]=$r
 }
 foreach($file in @(TreeFiles $dir)){
  $n=$file.FullName.Substring((Full $dir).Length+1).Replace('\','/')
  if($n -ceq 'uninstall-inventory.json'){continue}
  $r=$map[$n];if(!$r -or $n -cne [string]$r.path -or $file.Length -ne [long]$r.size -or (StreamHash $file.FullName) -ne [string]$r.sha256){throw 'PACKAGE_INTEGRITY'}
  $map.Remove($n)
 }
 if($map.Count){throw 'PACKAGE_INTEGRITY'}
 if(!$fixture -or $FixtureNativeHealth){$v=(Get-Item -LiteralPath (Join-Path $dir 'SDIS-Collegues.exe')).VersionInfo.FileVersion;if($v -ne ($ExpectedVersion+'.0')){throw 'VERSION_MISMATCH'}}
}
function Health([string]$dir,[string]$name){
 if($fixture -and !$FixtureNativeHealth){$s=State;if($s.healthFail -eq $name){throw 'HEALTH_FAILED'};return}
 $token=[guid]::NewGuid().ToString('N');$probe=Join-Path $dir '.health-probe-readonly';if(Test-Path -LiteralPath $probe){throw 'PACKAGE_PATH'}
 $psi=[Diagnostics.ProcessStartInfo]::new((Join-Path $dir 'SDIS-Collegues.exe'),('--update-health '+$ExpectedVersion+' '+$token));$psi.WorkingDirectory=$dir;$psi.UseShellExecute=$false;$psi.CreateNoWindow=$true;$psi.WindowStyle=[Diagnostics.ProcessWindowStyle]::Hidden;$psi.RedirectStandardOutput=$true;$psi.RedirectStandardError=$true
 $p=[Diagnostics.Process]::Start($psi)
 try{$out=$p.StandardOutput.ReadToEndAsync();$err=$p.StandardError.ReadToEndAsync();if(!$p.WaitForExit(45000)){try{$p.Kill();$p.WaitForExit(5000)|Out-Null}catch{};throw 'HEALTH_TIMEOUT'};if($p.ExitCode -ne 0 -or $out.Result.Trim() -ne ('AP_HEALTH_OK '+$ExpectedVersion+' '+$token)){throw 'HEALTH_FAILED'}}
 finally{$p.Dispose();if(Test-Path -LiteralPath $probe){RemoveOwnedTree $probe (Join-Path $dir '.health-probe-readonly')}}
}
function Add-Integrations{
 # All original Windows objects must be absent; no overwrite.
 ClearExternal
 if($fixture){
  $s=State;$s.links=@(@{TargetPath=$exe;Arguments=''})
  SaveState $s
  if($s.failStage -eq 'shortcuts'){throw 'INTEGRATION_FAILED'}
  $s.task=@{State='Ready';Principal=@{UserId=$sid};Actions=@(@{Execute=$exe;Arguments='--background-sync';WorkingDirectory=$app})};SaveState $s
  if($s.failStage -eq 'task'){throw 'INTEGRATION_FAILED'}
  $s.registry=$entry;SaveState $s
  if($s.failStage -eq 'registry'){throw 'INTEGRATION_FAILED'}
  return
 }
 foreach($p in ShortcutPaths){
  $dir=Split-Path $p -Parent;PlainParents $dir;if(!(Test-Path -LiteralPath $dir -PathType Container)){throw 'SHORTCUT_ACCESS_UNKNOWN'}
  $temp=Join-Path $dir ('.apfresh-'+$nonce+'.lnk')
  if((Test-Path -LiteralPath $p) -or (Test-Path -LiteralPath $temp)){throw 'SHORTCUT_EXISTS'}
  $shell=New-Object -ComObject WScript.Shell;$link=$shell.CreateShortcut($temp);$link.TargetPath=$exe;$link.WorkingDirectory=$app;$link.IconLocation=$exe+',0';$link.Description='Assistant Planning';$link.Save()
  try{$hash=(Get-FileHash -LiteralPath $temp -Algorithm SHA256).Hash;[IO.File]::Move($temp,$p);$script:links+=,@{path=$p;sha=$hash}}finally{if(Test-Path -LiteralPath $temp){[IO.File]::Delete($temp)}}
 }
 $xml=& (Join-Path $app 'configure-background-task.ps1') -InstallRoot $app -WhatIf
 if(!$xml -or (TaskSafe)){throw 'TASK_EXISTS'}
 Register-ScheduledTask -TaskName $taskName -TaskPath '\' -Xml ([string]$xml) -ErrorAction Stop|Out-Null
 $script:taskCreated=$true;if(!(OwnTask (TaskSafe))){throw 'TASK_UNVERIFIED'}
 if(Test-Path -LiteralPath $registryKey){throw 'REGISTRY_EXISTS'}
 New-Item -Path $registryKey -ErrorAction Stop|Out-Null;$script:registryCreated=$true
 foreach($k in $entry.Keys){$v=$entry[$k];$type=if($v -is [int]){'DWord'}else{'String'};New-ItemProperty -LiteralPath $registryKey -Name $k -Value $v -PropertyType $type -ErrorAction Stop|Out-Null}
 $actual=Get-ItemProperty -LiteralPath $registryKey -ErrorAction Stop
 if(@($entry.Keys|Where-Object {$actual.$_ -ne $entry[$_]}).Count){throw 'REGISTRY_UNVERIFIED'}
}
function Undo-Integrations{
 if($fixture){
  $s=State
  if($s.task -and !(OwnTask $s.task)){throw 'RECOVERY_REQUIRED'}
  foreach($l in @($s.links|Where-Object {$_})){if(!(Equal ([string]$l.TargetPath) $exe) -or $l.Arguments){throw 'RECOVERY_REQUIRED'}}
  if($s.registry -and (!(Equal ([string]$s.registry.InstallLocation) $app) -or [string]$s.registry.UninstallString -cne $entry.UninstallString)){throw 'RECOVERY_REQUIRED'}
  $s.task=$null;$s.links=@();$s.registry=$null;SaveState $s;return
 }
 if($registryCreated){
  if(!(Test-Path -LiteralPath $registryKey)){throw 'RECOVERY_REQUIRED'}
  if(@(Get-ChildItem -LiteralPath $registryKey).Count){throw 'RECOVERY_REQUIRED'}
  $r=Get-ItemProperty -LiteralPath $registryKey;$provider=@('PSPath','PSParentPath','PSChildName','PSDrive','PSProvider')
  foreach($n in $r.PSObject.Properties.Name){if($n -notin $provider -and (!$entry.ContainsKey($n) -or $r.$n -ne $entry[$n])){throw 'RECOVERY_REQUIRED'}}
  Remove-Item -LiteralPath $registryKey -ErrorAction Stop
 }
 if($taskCreated){$t=TaskSafe;if(!(OwnTask $t) -or $t.State -notin @('Ready','Disabled')){throw 'RECOVERY_REQUIRED'};Unregister-ScheduledTask -TaskName $taskName -TaskPath '\' -Confirm:$false -ErrorAction Stop}
 foreach($l in $links){PlainParents $l.path;if(!(Test-Path -LiteralPath $l.path -PathType Leaf) -or (Get-FileHash -LiteralPath $l.path -Algorithm SHA256).Hash -ne $l.sha){throw 'RECOVERY_REQUIRED'};[IO.File]::Delete($l.path)}
 ClearExternal
}
try{
 Progress 'Vérification du poste'
 if(Test-Path -LiteralPath $app){throw 'INSTALL_EXISTS'}
 Data-check;ClearExternal;Lock-Both;OwnLocks;Data-check $true;ClearExternal
 if(Test-Path -LiteralPath $app){throw 'INSTALL_EXISTS'}
 Progress 'Extraction du paquet vérifié'
 Measure-Step 'package-pin-extract' {Expand-Checked};Measure-Step 'inventory-stage' {Verify-Inventory $stage}
 Progress 'Contrôle du logiciel'
 Measure-Step 'health-stage' {Health $stage 'stage'};Measure-Step 'inventory-stage-after-health' {Verify-Inventory $stage}
 OwnLocks;Data-check $true;ClearExternal
 if(Test-Path -LiteralPath $app){throw 'INSTALL_EXISTS'}
 PlainParents $app;Measure-Step 'atomic-move' {[IO.Directory]::Move($stage,$app)};$ownedStage=$false;$moved=$true
 Progress 'Validation après installation'
 Measure-Step 'inventory-installed' {Verify-Inventory $app};Measure-Step 'health-installed' {Health $app 'installed'};Measure-Step 'inventory-installed-after-health' {Verify-Inventory $app}
 OwnLocks;Data-check $true
 Progress 'Raccourcis et démarrage automatique'
 Measure-Step 'integrations' {Add-Integrations}
 Progress 'Installation vérifiée'
 Status $true ''
}catch{
 $code=[string]$_.Exception.Message;if($code -notmatch '^[A-Z_]{3,48}$'){$code='INSTALL_FAILED'}
 $manual=$false
 if($moved){try{OwnLocks;Data-check $true;Undo-Integrations;Verify-Inventory $app;RemoveOwnedTree $app (Join-Path $local 'Assistant Planning');$moved=$false}catch{$manual=$true;$code='RECOVERY_REQUIRED'}}
 Status $false $code $manual
 exit 1
}finally{
 if($ownedStage){try{RemoveOwnedTree $stage (Join-Path $local ('.apfresh-'+$nonce))}catch{}}
 Unlock
}
