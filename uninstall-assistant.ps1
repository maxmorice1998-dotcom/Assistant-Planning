param(
 [ValidateSet('Execute','FixturePlan','FixtureExecute')][string]$Mode='Execute',
 [string]$InstallRoot,[string]$WorkRoot,[string]$Nonce,[int]$ParentId,
 [switch]$DeleteData,[switch]$DeleteBackup,[string]$FixtureRoot,[switch]$Cancel,[switch]$RequireDecision,[int]$DecisionTimeoutSeconds=30
)
$ErrorActionPreference='Stop'
. (Join-Path $PSScriptRoot 'recover-update.ps1') -Library
$TaskName='Assistant Planning - Synchronisation automatique'
$RegistryKey='HKCU:\Software\Microsoft\Windows\CurrentVersion\Uninstall\AssistantPlanning-UDSP14'
$fixture=$Mode -like 'Fixture*'
function Full([string]$p){if(!$p){throw 'PATH_INVALID'};[IO.Path]::GetFullPath($p).TrimEnd('\')}
function Equal([string]$a,[string]$b){[string]::Equals((Full $a),(Full $b),[StringComparison]::OrdinalIgnoreCase)}
function Assert-Exact([string]$p,[string]$expected){if(!(Equal $p $expected)){throw 'PATH_INVALID'}}
function Assert-PlainTree([string]$p){if(!(Test-Path -LiteralPath $p)){return};$item=Get-Item -LiteralPath $p -Force;if($item.Attributes -band [IO.FileAttributes]::ReparsePoint){throw 'REPARSE_POINT'};if($item.PSIsContainer){$todo=[Collections.Generic.Stack[string]]::new();$todo.Push($item.FullName);while($todo.Count){foreach($e in Get-ChildItem -LiteralPath $todo.Pop() -Force){if($e.Attributes -band [IO.FileAttributes]::ReparsePoint){throw 'REPARSE_POINT'};if($e.PSIsContainer){$todo.Push($e.FullName)}}}}}
function Assert-Parents([string]$p){$q=Full $p;while($q){if((Test-Path -LiteralPath $q) -and ((Get-Item -LiteralPath $q -Force).Attributes -band [IO.FileAttributes]::ReparsePoint)){throw 'REPARSE_POINT'};$parent=Split-Path $q -Parent;if(!$parent -or $parent -eq $q){break};$q=$parent}}
function Read-Json([string]$p){Get-Content -LiteralPath $p -Raw -Encoding UTF8|ConvertFrom-Json}
function Uninstall-Command([string]$exe){'"'+$exe+'" --uninstall'}
function Task-Provenance($task,[string]$exe,[string]$app,[string]$sid){
 if(!$task){return}
 $principal=[string]$task.Principal.UserId;if($principal -ne $sid -and !$fixture){try{$principal=([Security.Principal.NTAccount]::new($principal)).Translate([Security.Principal.SecurityIdentifier]).Value}catch{throw 'TASK_FOREIGN'}};$actions=@($task.Actions);if($actions.Count -ne 1 -or !(Equal ([string]$actions[0].Execute) $exe) -or [string]$actions[0].Arguments -cne '--background-sync' -or !(Equal ([string]$actions[0].WorkingDirectory) $app) -or $principal -ne $sid){throw 'TASK_FOREIGN'}
 if([string]$task.State -notin @('Ready','Disabled')){throw 'TASK_ACTIVE'}
}
function Registry-Provenance($reg,[string]$exe,[string]$app){if(!$reg){return};if([string]$reg.APUninstallSchema -ne '1' -or !(Equal ([string]$reg.InstallLocation) $app) -or [string]$reg.UninstallString -cne (Uninstall-Command $exe)){throw 'REGISTRY_FOREIGN'}}
function Shortcut-Provenance($links,[string]$exe){foreach($link in @($links)){if(!(Equal ([string]$link.TargetPath) $exe) -or [string]$link.Arguments){throw 'SHORTCUT_FOREIGN'}}}
function Get-TaskSafe(){try{Get-ScheduledTask -TaskName $TaskName -TaskPath '\' -ErrorAction Stop}catch{if($_.FullyQualifiedErrorId -match 'CmdletizationQuery_NotFound' -or $_.Exception.HResult -eq -2147024894){return $null};throw 'TASK_ACCESS_UNKNOWN'}}
function Owned-Objects([string]$app,[string]$exe,[string]$sid){
 if($fixture){$st=Read-Json (Join-Path $FixtureRoot 'windows-state.json');$task=$st.task;$links=@($st.links|Where-Object {$_});$reg=$st.registry}
 else{
  $task=Get-TaskSafe;$links=@();$reg=$null
  $desktop=[Environment]::GetFolderPath([Environment+SpecialFolder]::DesktopDirectory)
  $programs=Join-Path ([Environment]::GetFolderPath('ApplicationData')) 'Microsoft\Windows\Start Menu\Programs'
  foreach($dir in @($desktop,$programs)){if(!$dir){throw 'SHORTCUT_ACCESS_UNKNOWN'};Assert-Parents $dir;$link=Join-Path $dir 'Assistant Planning.lnk';if(Test-Path -LiteralPath $link){Assert-PlainTree $link;$shell=New-Object -ComObject WScript.Shell;$object=$shell.CreateShortcut($link);$links+=@{Path=$link;TargetPath=[string]$object.TargetPath;Arguments=[string]$object.Arguments}}}
  if(Test-Path -LiteralPath $RegistryKey){$reg=Get-ItemProperty -LiteralPath $RegistryKey -ErrorAction Stop}
 }
 Task-Provenance $task $exe $app $sid;Shortcut-Provenance $links $exe;Registry-Provenance $reg $exe $app
 return [pscustomobject]@{task=$task;links=$links;registry=$reg}
}
function Read-Recovery([string]$data,[string]$app){$file=Join-Path $data 'update-recovery.json';if(!(Test-Path -LiteralPath $file)){return $null};Assert-PlainTree $file;try{$j=Read-Json $file}catch{throw 'RECOVERY_REQUIRED'};if(!$j -or $j.stage -notin @('completed','recovered','failed-before-replace') -or !(Equal ([string]$j.install) $app)){throw 'RECOVERY_REQUIRED'};return $j}
function Verify-Program([string]$app,$journal){
 Assert-PlainTree $app;$mf=Join-Path $app 'uninstall-inventory.json';if(!(Test-Path -LiteralPath $mf -PathType Leaf)){throw 'INVENTORY_MISSING'}
 $inventory=Read-Json $mf;$version=(Read-Json (Join-Path $app 'app-version.json')).version
 if($inventory.schema -ne 1 -or $version -notmatch '^\d+\.\d+\.\d+$' -or $inventory.version -cne $version){throw 'INVENTORY_INVALID'}
 $rows=@($inventory.files);$map=@{};foreach($r in $rows){$p=[string]$r.path;if(!$p -or $p -match '(^|/)\.{1,2}(/|$)|[:\\*?"<>|]' -or $p.StartsWith('/') -or $map.ContainsKey($p) -or $p -eq 'uninstall-inventory.json' -or [string]$r.sha256 -notmatch '^[a-fA-F0-9]{64}$'){throw 'INVENTORY_INVALID'};$map[$p]=$r}
 foreach($n in @('SDIS-Collegues.exe','app-version.json','uninstall-assistant.ps1')){if(!$map.ContainsKey($n)){throw 'INVENTORY_INVALID'}}
 if(!$fixture -and (Get-Item -LiteralPath (Join-Path $app 'SDIS-Collegues.exe')).VersionInfo.FileVersion -ne ($version+'.0')){throw 'INVENTORY_INVALID'}
 $actual=@(Get-TreeManifest $app);$extras=@();foreach($a in $actual){if($a.path -eq 'uninstall-inventory.json'){continue};$r=$map[[string]$a.path];if(!$r){$extras+=,$a;continue};if([long]$a.size -ne [long]$r.size -or $a.sha256 -ne $r.sha256){throw 'PROGRAM_CHANGED'};$map.Remove([string]$a.path)}
 if($map.Count){throw 'PROGRAM_CHANGED'}
 if($extras.Count){if(!$journal -or $journal.schema -ne 2 -or $journal.stage -ne 'completed' -or $journal.expectedVersion -ne $version -or !(Test-TreeManifest $app $journal.newManifest)){throw 'UNKNOWN_PROGRAM_FILES'};foreach($a in $extras){if($a.path -notin @('.health-probe-readonly/colleague-config.json','.health-probe-readonly/alert.json','.health-probe-readonly/dendreo-config.json')){throw 'UNKNOWN_PROGRAM_FILES'}}}
 return ,$actual
}
function Verify-Data([string]$data){if(!(Test-Path -LiteralPath $data)){return};Assert-PlainTree $data
 if(!(Test-Path -LiteralPath (Join-Path $data 'colleague-config.json') -PathType Leaf)){throw 'DATA_UNVERIFIED'}
 $names=@('profiles','secrets','logs','diagnostics','colleague-config.json','dendreo-config.json','alert.json','assistant-planning.log','sync.lock','sync-worker.lock','update.lock','update-recovery.json','update-recovery.json.previous','update-progress.json','update-result.json','update-failed.json','update-failed.json.previous','recover-update.ps1','mail-status.json','last-real-sync.json','simulation-status.json','sync-progress.json','sync-history.json','planning-dashboard.json','diagnostics-throttle.json','diagnostic-status.json','diagnostic-send.lock','support-preferences.json','support-last-report.json','support-queue.json','support-status.json','support-data.lock','support-send.lock','dendreo-reconnect.json','dendreo-state.json','agatt-session.json','google-sync-state.json','sync-error-mail.json','google-calendar.json','google-oauth-diagnostic.json','connection-status.json','dendreo-reconnexion-attempt.json','agatt-alert-state.json','agatt-before-sync.json','dendreo-alert-state.json','dendreo-before-sync.json','.combined-mail-queue.jsonl')
 foreach($item in Get-ChildItem -LiteralPath $data -Force){if($item.Name -notin $names -and $item.Name -notmatch '^\.assistant-planning-(?:run|mail)-\d+-[a-f0-9]+\.json$'){throw 'UNKNOWN_DATA_FILES'}}
}
function Verify-Backup([string]$app,$j){
 if(!$j -or $j.schema -ne 2 -or $j.stage -ne 'completed' -or !$j.backup -or !$j.oldManifest){throw 'BACKUP_UNVERIFIED'}
 $b=Full ([string]$j.backup);if($b -notmatch ('^'+[regex]::Escape($app)+'\.backup-[0-9a-f]{32}$')){throw 'BACKUP_UNVERIFIED'}
 Assert-Parents $b;Assert-PlainTree $b;if(!(Test-TreeManifest $b $j.oldManifest)){throw 'BACKUP_UNVERIFIED'};return $b
}
function Check-Processes([string]$app,[int]$allowed){
 if($fixture){$st=Read-Json (Join-Path $FixtureRoot 'windows-state.json');if($st.processActive){throw 'PROCESS_ACTIVE'};return}
 $prefix=$app+'\';try{$processes=@(Get-CimInstance Win32_Process -ErrorAction Stop)}catch{throw 'PROCESS_ACCESS_UNKNOWN'}
 if(@($processes|Where-Object {$_.ProcessId -ne $allowed -and $_.ExecutablePath -and $_.ExecutablePath.StartsWith($prefix,[StringComparison]::OrdinalIgnoreCase)}).Count){throw 'PROCESS_ACTIVE'}
}
function Check-Locks([string]$data){foreach($n in @('sync.lock','sync-worker.lock','update.lock','support-send.lock','support-data.lock','diagnostic-send.lock','sync-error-mail.lock','.dendreo-write.lock')){if(Test-Path -LiteralPath (Join-Path $data $n)){throw 'OPERATION_ACTIVE'}}}
function Lock-Both([string]$data){$created=@();try{foreach($n in @('sync.lock','update.lock')){$file=Join-Path $data $n;$bytes=[Text.UTF8Encoding]::new($false).GetBytes((@{pid=$PID;type='uninstall';nonce=$Nonce}|ConvertTo-Json -Compress));$f=[IO.File]::Open($file,[IO.FileMode]::CreateNew,[IO.FileAccess]::Write,[IO.FileShare]::None);try{$f.Write($bytes,0,$bytes.Length);$f.Flush($true)}finally{$f.Dispose()};$created+=,$file};return ,$created}catch{foreach($file in $created){Unlock-Owned $file};throw 'OPERATION_ACTIVE'}}
function Unlock-Owned([string]$file){try{$m=Read-Json $file;if($m.pid -eq $PID -and $m.nonce -eq $Nonce -and $m.type -eq 'uninstall'){[IO.File]::Delete($file)}}catch{}}
function Remove-Verified([string]$path,[string]$expected){Assert-Exact $path $expected;Assert-Parents $path;Assert-PlainTree $path;[IO.Directory]::Delete($path,$true)}
function Preflight([int]$allowed){Assert-Parents $app;Assert-Parents $data;Check-Locks $data;$j=Read-Recovery $data $app;$manifest=Verify-Program $app $j;if($DeleteData){Verify-Data $data};$backup=if($DeleteBackup){Verify-Backup $app $j}else{''};Check-Processes $app $allowed;$objects=Owned-Objects $app $exe $sid;return [pscustomobject]@{manifest=$manifest;backup=$backup;objects=$objects}}
function Status([string]$state,[string]$code){if($fixture -and !$RequireDecision){return};$p=Join-Path $work 'status.json';Write-AtomicJson $p @{state=$state;code=$code}}
function Read-Decision([string]$work,[string]$nonce,[int]$parentId){$file=Join-Path $work 'decision.json';if(!(Test-Path -LiteralPath $file)){return ''};Assert-PlainTree $file;try{$d=Read-Json $file}catch{throw 'DECISION_INVALID'};if($d.nonce -cne $nonce -or $d.parentPid -ne $parentId -or $d.decision -cnotin @('proceed','cancel')){throw 'DECISION_INVALID'};return [string]$d.decision}
function Wait-Decision([string]$work,[string]$nonce,[int]$parentId,$start,[int]$timeout){$until=(Get-Date).AddSeconds($timeout);do{$decision=Read-Decision $work $nonce $parentId;if($decision -eq 'cancel'){throw 'USER_CANCELLED'};if($decision -eq 'proceed'){return};$p=Get-Process -Id $parentId -ErrorAction SilentlyContinue;if(!$p -or $p.StartTime -ne $start){throw 'CONFIRMATION_MISSING'};Start-Sleep -Milliseconds 100}while((Get-Date) -lt $until);throw 'CONFIRMATION_MISSING'}
$script:undo=$null
function Remove-WindowsObjects($current){
 if($fixture){$st=Read-Json (Join-Path $FixtureRoot 'windows-state.json');$script:undo=@{fixture=($st|ConvertTo-Json -Depth 10 -Compress)};$st.task=$null;Write-AtomicJson (Join-Path $FixtureRoot 'windows-state.json') $st;if($st.failCleanup){throw 'WINDOWS_CLEANUP_FAILED'};$st.links=@();$st.registry=$null;Write-AtomicJson (Join-Path $FixtureRoot 'windows-state.json') $st;return}
 $script:undo=@{taskXml=$null;taskRemoved=$false;links=@();registry=$null;registryRemoved=$false}
 if($current.task){$confirmedTask=Get-TaskSafe;Task-Provenance $confirmedTask $exe $app $sid;if(!$confirmedTask){throw 'TASK_CHANGED'};$script:undo.taskXml=Export-ScheduledTask -TaskPath '\' -TaskName $TaskName -ErrorAction Stop}
 foreach($link in $current.links){Assert-PlainTree ([string]$link.Path);$script:undo.links+=@{path=[string]$link.Path;bytes=[IO.File]::ReadAllBytes([string]$link.Path);removed=$false}}
 if($current.registry){$again=Get-ItemProperty -LiteralPath $RegistryKey -ErrorAction Stop;Registry-Provenance $again $exe $app;if(@(Get-ChildItem -LiteralPath $RegistryKey -ErrorAction Stop).Count){throw 'REGISTRY_FOREIGN'};$allowed=@('APUninstallSchema','DisplayName','DisplayVersion','Publisher','InstallLocation','DisplayIcon','UninstallString','NoModify','NoRepair');$provider=@('PSPath','PSParentPath','PSChildName','PSDrive','PSProvider');if(@($again.PSObject.Properties.Name|Where-Object {$_ -notin $allowed -and $_ -notin $provider}).Count){throw 'REGISTRY_FOREIGN'};$saved=@{};foreach($n in $allowed){if($again.PSObject.Properties[$n]){$saved[$n]=$again.$n}};$script:undo.registry=$saved}
 if($current.task){$confirmedTask=Get-TaskSafe;Task-Provenance $confirmedTask $exe $app $sid;if(!$confirmedTask){throw 'TASK_CHANGED'};Unregister-ScheduledTask -TaskPath '\' -TaskName $TaskName -Confirm:$false -ErrorAction Stop;$script:undo.taskRemoved=$true}
 foreach($link in $script:undo.links){$shell=New-Object -ComObject WScript.Shell;$l=$shell.CreateShortcut([string]$link.path);if(!(Equal ([string]$l.TargetPath) $exe) -or [string]$l.Arguments){throw 'SHORTCUT_CHANGED'};Assert-PlainTree ([string]$link.path);[IO.File]::Delete([string]$link.path);$link.removed=$true}
 if($current.registry){$again=Get-ItemProperty -LiteralPath $RegistryKey -ErrorAction Stop;Registry-Provenance $again $exe $app;Remove-Item -LiteralPath $RegistryKey -ErrorAction Stop;$script:undo.registryRemoved=$true}
}
function Undo-WindowsObjects {
 if(!$script:undo){return}
 if($fixture){[IO.File]::WriteAllText((Join-Path $FixtureRoot 'windows-state.json'),[string]$script:undo.fixture,[Text.UTF8Encoding]::new($false));return}
 if($script:undo.taskRemoved){if(Get-TaskSafe){throw 'TASK_CHANGED'};Register-ScheduledTask -TaskPath '\' -TaskName $TaskName -Xml $script:undo.taskXml -ErrorAction Stop|Out-Null;Task-Provenance (Get-TaskSafe) $exe $app $sid}
 foreach($link in $script:undo.links){if($link.removed){if(Test-Path -LiteralPath $link.path){throw 'SHORTCUT_CHANGED'};Assert-Parents $link.path;$f=[IO.File]::Open($link.path,[IO.FileMode]::CreateNew,[IO.FileAccess]::Write,[IO.FileShare]::None);try{$f.Write($link.bytes,0,$link.bytes.Length);$f.Flush($true)}finally{$f.Dispose()}}}
 if($script:undo.registryRemoved){if(Test-Path -LiteralPath $RegistryKey){throw 'REGISTRY_CHANGED'};New-Item -Path $RegistryKey -ErrorAction Stop|Out-Null;foreach($n in $script:undo.registry.Keys){$v=$script:undo.registry[$n];$type=if($v -is [int]){'DWord'}else{'String'};New-ItemProperty -LiteralPath $RegistryKey -Name $n -Value $v -PropertyType $type -ErrorAction Stop|Out-Null}}
}
if($fixture){
 if(!(Test-Path -LiteralPath (Join-Path $PSScriptRoot 'DEV_ONLY'))){throw 'FIXTURE_ONLY'}
 $FixtureRoot=Full $FixtureRoot;$dev=Full $PSScriptRoot
 if($FixtureRoot -notmatch ('^'+[regex]::Escape($dev)+'\\\.uninstall-fixture-[0-9a-f]{32}$') -or !(Test-Path -LiteralPath (Join-Path $FixtureRoot 'FIXTURE_ONLY'))){throw 'FIXTURE_PATH'}
 Assert-Parents $FixtureRoot
 $app=Join-Path $FixtureRoot 'Assistant Planning';$data=Join-Path $FixtureRoot 'SDIS-Bot-Collegues';$sid='S-1-5-21-FAKE';$work=$FixtureRoot;if($RequireDecision){if($Nonce -notmatch '^[0-9a-f]{32}$' -or $DecisionTimeoutSeconds -lt 1 -or $DecisionTimeoutSeconds -gt 10 -or $ParentId -le 0){throw 'FIXTURE_ONLY'};$parent=Get-Process -Id $ParentId -ErrorAction Stop;$parentStart=$parent.StartTime}else{$Nonce=[guid]::NewGuid().ToString('N')}
}else{
 if($RequireDecision -or $DecisionTimeoutSeconds -ne 30){throw 'FIXTURE_ONLY'}
 if($env:SDIS_COLLEAGUES_TEST_DIR -or (Test-Path -LiteralPath (Join-Path $PSScriptRoot 'DEV_ONLY'))){throw 'DEV_ONLY'}
 $local=[Environment]::GetFolderPath('LocalApplicationData');if(!$local){throw 'PATH_INVALID'}
 $app=Join-Path $local 'Assistant Planning';$data=Join-Path $local 'SDIS-Bot-Collegues';$sid=[Security.Principal.WindowsIdentity]::GetCurrent().User.Value
 Assert-Exact $InstallRoot $app;if(Test-Path -LiteralPath (Join-Path $app 'DEV_ONLY')){throw 'DEV_ONLY'}
 $work=Full $WorkRoot;if($Nonce -notmatch '^[0-9a-f]{32}$' -or !(Equal $work (Join-Path ([IO.Path]::GetTempPath()) ('assistant-planning-uninstall-'+$Nonce))) -or !(Equal $PSScriptRoot $work)){throw 'PATH_INVALID'}
 Assert-Parents $work;if($ParentId -le 0){throw 'PARENT_INVALID'}
 $parent=Get-Process -Id $ParentId -ErrorAction Stop;if(!(Equal $parent.MainModule.FileName (Join-Path $app 'SDIS-Collegues.exe'))){throw 'PARENT_INVALID'};$parentStart=$parent.StartTime
}
$exe=Join-Path $app 'SDIS-Collegues.exe'
if($Cancel){[pscustomobject]@{ok=$true;cancelled=$true}|ConvertTo-Json -Compress;return}
$locks=@();$moved='';$dataMoved='';$backupMoved='';$phase='preflight';$ok=$false
try {
 $preflightWatch=[Diagnostics.Stopwatch]::StartNew();$plan=Preflight $ParentId;$preflightWatch.Stop();$preflightMs=$preflightWatch.ElapsedMilliseconds;$hadData=Test-Path -LiteralPath $data
 if($Mode -eq 'FixturePlan'){[pscustomobject]@{ok=$true;keepData=![bool]$DeleteData;keepBackup=![bool]$DeleteBackup;preflightMs=$preflightMs}|ConvertTo-Json -Compress;return}
 if(!(Test-Path -LiteralPath $data)){New-Item -ItemType Directory -Path $data|Out-Null}
 $locks=Lock-Both $data
 if(!$fixture -or $RequireDecision){Status 'ready' '';Wait-Decision $work $Nonce $ParentId $parentStart $DecisionTimeoutSeconds;$until=(Get-Date).AddSeconds(30);while((Get-Date) -lt $until){$p=Get-Process -Id $ParentId -ErrorAction SilentlyContinue;if(!$p -or $p.StartTime -ne $parentStart){break};Start-Sleep -Milliseconds 200};$p=Get-Process -Id $ParentId -ErrorAction SilentlyContinue;if($p -and $p.StartTime -eq $parentStart){throw 'PARENT_ACTIVE'};if((Read-Decision $work $Nonce $ParentId) -ne 'proceed'){throw 'CONFIRMATION_MISSING'}}
 Check-Processes $app 0;foreach($n in @("sync-worker.lock","support-send.lock","support-data.lock","diagnostic-send.lock","sync-error-mail.lock",".dendreo-write.lock")){if(Test-Path -LiteralPath (Join-Path $data $n)){throw "OPERATION_ACTIVE"}};$j=Read-Recovery $data $app;if(!(Test-TreeManifest $app $plan.manifest)){throw 'PROGRAM_CHANGED'}
 $objects=Owned-Objects $app $exe $sid
 if($DeleteData -and $hadData){Verify-Data $data}
 if($DeleteBackup){$confirmedBackup=Verify-Backup $app $j;if(!(Equal $confirmedBackup $plan.backup)){throw 'BACKUP_UNVERIFIED'}}
  $quarantine=Join-Path (Split-Path $app -Parent) ('.apu-'+$Nonce)
 if(@($plan.manifest|Where-Object {$quarantine.Length+1+([string]$_.path).Length -gt 250}).Count){throw 'QUARANTINE_PATH_TOO_LONG'}
 $phase='withdraw-program';$moved=$quarantine;Assert-Exact $moved $quarantine;Assert-Parents $app;if(Test-Path -LiteralPath $moved){throw 'QUARANTINE_EXISTS'};[IO.Directory]::Move($app,$moved)
 $phase='verify-quarantine';if(!(Test-TreeManifest $moved $plan.manifest)){throw 'PROGRAM_CHANGED'}
 $phase='windows-cleanup';Remove-WindowsObjects $objects
 $phase='remove-program';Remove-Verified $moved $quarantine;$moved=''
 if($DeleteBackup){$phase='remove-backup';$backupMoved=$plan.backup;Assert-Exact $backupMoved $confirmedBackup;if(!(Test-TreeManifest $backupMoved $j.oldManifest)){throw 'BACKUP_UNVERIFIED'};Remove-Verified $backupMoved $confirmedBackup;$backupMoved=''}
 if($DeleteData){$phase='remove-data';if($hadData){Verify-Data $data};foreach($f in $locks){Unlock-Owned $f};$locks=@();$dataMoved=$data+'.uninstall-'+$Nonce;Assert-Exact $dataMoved ($data+'.uninstall-'+$Nonce);if(Test-Path -LiteralPath $dataMoved){throw 'QUARANTINE_EXISTS'};[IO.Directory]::Move($data,$dataMoved);Remove-Verified $dataMoved ($data+'.uninstall-'+$Nonce);$dataMoved=''}
 $ok=$true;Status 'done' '';[pscustomobject]@{ok=$true;programRemoved=$true;keptData=![bool]$DeleteData;keptBackup=![bool]$DeleteBackup;preflightMs=$preflightMs}|ConvertTo-Json -Compress
}catch{
 $code=[string]$_.Exception.Message
 if($code -notmatch '^[A-Z_]{3,48}$'){$code='UNINSTALL_FAILED'}
 if($moved -and $phase -in @('withdraw-program','windows-cleanup','verify-quarantine') -and (Test-Path -LiteralPath $moved) -and !(Test-Path -LiteralPath $app)){try{Assert-Exact $moved $quarantine;Assert-Parents $moved;[IO.Directory]::Move($moved,$app);$moved='';Undo-WindowsObjects}catch{$code='RECOVERY_REQUIRED'}}
 Status 'failed' $code;[pscustomobject]@{ok=$false;code=$code;phase=$phase;programPresent=(Test-Path -LiteralPath $app);dataPresent=(Test-Path -LiteralPath $data);preflightMs=$preflightMs}|ConvertTo-Json -Compress
}finally{foreach($f in $locks){Unlock-Owned $f}}
if(!$fixture){Add-Type -AssemblyName System.Windows.Forms;if($ok){[Windows.Forms.MessageBox]::Show("Assistant Planning a été désinstallé. Aucune modification apportée aux agendas en ligne.","Assistant Planning",'OK','Information')|Out-Null}else{[Windows.Forms.MessageBox]::Show("Désinstallation non confirmée. Certains éléments peuvent être conservés. Ne supprimez pas manuellement les sauvegardes. Code : "+$code,"Assistant Planning",'OK','Warning')|Out-Null}}
if(!$ok){exit 1}