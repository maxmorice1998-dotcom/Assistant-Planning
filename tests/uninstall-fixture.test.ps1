param([string]$StableZip="")
$ErrorActionPreference='Stop'
$root=Split-Path $PSScriptRoot -Parent
if(!(Test-Path -LiteralPath (Join-Path $root 'DEV_ONLY'))){throw 'Isolated test only'}
. (Join-Path $root 'recover-update.ps1') -Library
function Assert($condition,[string]$message){if(!$condition){throw $message}}
function J($p,$o){[IO.File]::WriteAllText($p,($o|ConvertTo-Json -Depth 10 -Compress),[Text.UTF8Encoding]::new($false))}
function New-Fixture {
 $f=Join-Path $root ('.uninstall-fixture-'+[guid]::NewGuid().ToString('N'));$app=Join-Path $f 'Assistant Planning';$data=Join-Path $f 'SDIS-Bot-Collegues';$backup=$app+'.backup-'+[guid]::NewGuid().ToString('N')
 foreach($p in @($f,$app,$data,$backup)){New-Item -ItemType Directory -Path $p|Out-Null}
 [IO.File]::WriteAllText((Join-Path $f 'FIXTURE_ONLY'),'synthetic')
 [IO.File]::WriteAllText((Join-Path $f 'unrelated.txt'),'unrelated opaque') 
 [IO.File]::WriteAllText((Join-Path $app 'SDIS-Collegues.exe'),'fictitious app')
 [IO.File]::WriteAllText((Join-Path $app 'uninstall-assistant.ps1'),'fictitious packaged helper')
 J (Join-Path $app 'app-version.json') @{version='1.0.68'}
 J (Join-Path $app 'uninstall-inventory.json') @{schema=1;version='1.0.68';files=@(Get-TreeManifest $app)}
 [IO.File]::WriteAllText((Join-Path $data 'colleague-config.json'),'OPAQUE-PREFERENCES-DO-NOT-READ')
 New-Item -ItemType Directory -Path (Join-Path $data 'secrets')|Out-Null
 [IO.File]::WriteAllText((Join-Path $data 'secrets\google-token.dpapi'),'OPAQUE-SECRET')
 [IO.File]::WriteAllText((Join-Path $backup 'old.exe'),'OPAQUE-BACKUP')
 J (Join-Path $data 'update-recovery.json') @{schema=2;stage='completed';install=$app;backup=$backup;oldManifest=@(Get-TreeManifest $backup);expectedVersion='1.0.68';newManifest=@(Get-TreeManifest $app)}
 $exe=Join-Path $app 'SDIS-Collegues.exe';$state=@{task=@{State='Ready';Principal=@{UserId='S-1-5-21-FAKE'};Actions=@(@{Execute=$exe;Arguments='--background-sync';WorkingDirectory=$app})};links=@(@{Path='mock.lnk';TargetPath=$exe;Arguments=''}) ;registry=@{APUninstallSchema='1';InstallLocation=$app;UninstallString=('"'+$exe+'" --uninstall')};processActive=$false}
 J (Join-Path $f 'windows-state.json') $state
 return @{root=$f;app=$app;data=$data;backup=$backup;state=$state}
}
function Run($f,[string]$mode='FixtureExecute',[switch]$removeData,[switch]$removeBackup,[switch]$cancel){
 $args=@('-NoProfile','-ExecutionPolicy','Bypass','-File',(Join-Path $root 'uninstall-assistant.ps1'),'-Mode',$mode,'-FixtureRoot',$f.root)
 if($removeData){$args+='-DeleteData'};if($removeBackup){$args+='-DeleteBackup'};if($cancel){$args+='-Cancel'}
 $output=& "$env:WINDIR\System32\WindowsPowerShell\v1.0\powershell.exe" @args 2>&1
 $last=@($output|Where-Object {([string]$_).StartsWith('{')})|Select-Object -Last 1
 if(!$last){throw "No structured result: $($output -join ' ')"};return $last|ConvertFrom-Json
}
function Intact($f){Assert (Test-Path -LiteralPath $f.app) 'program unexpectedly removed';Assert (Test-Path -LiteralPath $f.data) 'data unexpectedly removed';Assert (Test-Path -LiteralPath $f.backup) 'backup unexpectedly removed';Assert ((Get-Content -LiteralPath (Join-Path $f.root 'unrelated.txt') -Raw) -eq 'unrelated opaque') 'unrelated modified'}
$f=New-Fixture;$before=(Get-FileHash (Join-Path $f.data 'colleague-config.json')).Hash;$r=Run $f -cancel;Assert ($r.ok -and $r.cancelled) 'cancel';Intact $f;Assert ((Get-FileHash (Join-Path $f.data 'colleague-config.json')).Hash -eq $before) 'cancel data';'PASS cancellation does not mutate anything'
$f=New-Fixture;$r=Run $f FixturePlan;Assert ($r.ok -and $r.keepData -and $r.keepBackup) 'plan';Intact $f;'PASS plan preserves data and backup by default'
$f=New-Fixture;$before=(Get-FileHash (Join-Path $f.data 'colleague-config.json')).Hash;$r=Run $f;Assert ($r.ok -and $r.programRemoved -and $r.keptData -and $r.keptBackup) "uninstall default: $($r|ConvertTo-Json -Compress)";Assert (!(Test-Path -LiteralPath $f.app)) 'program remains';Assert ((Get-FileHash (Join-Path $f.data 'colleague-config.json')).Hash -eq $before) 'preferences changed';Assert (Test-Path $f.backup) 'backup removed';$st=Get-Content (Join-Path $f.root 'windows-state.json') -Raw|ConvertFrom-Json;Assert (!$st.task -and !$st.registry -and !$st.links) 'mock integration remains';Assert (Test-Path (Join-Path $f.root 'unrelated.txt')) 'unrelated removed';'PASS actual isolated filesystem removal + mock Windows cleanup; opaque settings and backup intact'
$f=New-Fixture;$r=Run $f -removeData;Assert ($r.ok -and !$r.keptData -and $r.keptBackup) "purge data: $($r|ConvertTo-Json -Compress)";Assert (!(Test-Path $f.data) -and (Test-Path $f.backup) -and (Test-Path (Join-Path $f.root 'unrelated.txt'))) 'scope wrong';'PASS explicit purge of local data only'
$f=New-Fixture;$r=Run $f -removeBackup;Assert ($r.ok -and $r.keptData -and !$r.keptBackup) "purge backup: $($r|ConvertTo-Json -Compress)";Assert (!(Test-Path $f.backup) -and (Test-Path $f.data)) 'backup option wrong';'PASS verified backup purge only with explicit option'
foreach($case in @('sync.lock','sync-worker.lock','update.lock','support-send.lock')){$f=New-Fixture;[IO.File]::WriteAllText((Join-Path $f.data $case),'opaque');$r=Run $f;Assert (!$r.ok -and $r.code -eq 'OPERATION_ACTIVE') "lock $case failed";Intact $f;"PASS refusal $case"}
$f=New-Fixture;J (Join-Path $f.data 'update-recovery.json') @{stage='manual-required';install=$f.app};$r=Run $f;Assert (!$r.ok -and $r.code -eq 'RECOVERY_REQUIRED') 'recovery not refused';Intact $f;'PASS pending recovery refused'
$f=New-Fixture;$f.state.task.Actions[0].Execute=Join-Path $f.root 'unrelated.exe';J (Join-Path $f.root 'windows-state.json') $f.state;$r=Run $f;Assert (!$r.ok -and $r.code -eq 'TASK_FOREIGN') 'foreign task not refused';Intact $f;'PASS foreign task refused'
$f=New-Fixture;$f.state.task.State='Running';J (Join-Path $f.root 'windows-state.json') $f.state;$r=Run $f;Assert (!$r.ok -and $r.code -eq 'TASK_ACTIVE') 'running task not refused';Intact $f;'PASS running task refused'
$f=New-Fixture;$f.state.processActive=$true;J (Join-Path $f.root 'windows-state.json') $f.state;$r=Run $f;Assert (!$r.ok -and $r.code -eq 'PROCESS_ACTIVE') 'running process not refused';Intact $f;'PASS running process refused'
$f=New-Fixture;$f.state.links[0].TargetPath=Join-Path $f.root 'unrelated.exe';J (Join-Path $f.root 'windows-state.json') $f.state;$r=Run $f;Assert (!$r.ok -and $r.code -eq 'SHORTCUT_FOREIGN') 'foreign link not refused';Intact $f;'PASS foreign shortcut refused'
$f=New-Fixture;$f.state.registry.UninstallString='"unrelated.exe"';J (Join-Path $f.root 'windows-state.json') $f.state;$r=Run $f;Assert (!$r.ok -and $r.code -eq 'REGISTRY_FOREIGN') 'foreign registry not refused';Intact $f;'PASS foreign registry refused'
$f=New-Fixture;[IO.File]::WriteAllText((Join-Path $f.app 'unknown-user-file.txt'),'opaque');$r=Run $f;Assert (!$r.ok -and $r.code -eq 'UNKNOWN_PROGRAM_FILES') 'unknown program file not refused';Intact $f;'PASS unknown program data refused'
$f=New-Fixture;[IO.File]::WriteAllText((Join-Path $f.app 'SDIS-Collegues.exe'),'changed');$r=Run $f;Assert (!$r.ok -and $r.code -eq 'PROGRAM_CHANGED') 'changed package not refused';Intact $f;'PASS changed executable refused'
$f=New-Fixture;[IO.File]::WriteAllText((Join-Path $f.data 'unknown-user-file.txt'),'opaque');$r=Run $f -removeData;Assert (!$r.ok -and $r.code -eq 'UNKNOWN_DATA_FILES') 'unknown data not refused';Intact $f;'PASS unknown local data protects purge'
$f=New-Fixture;[IO.File]::WriteAllText((Join-Path $f.backup 'old.exe'),'changed');$r=Run $f -removeBackup;Assert (!$r.ok -and $r.code -eq 'BACKUP_UNVERIFIED') 'changed backup not refused';Intact $f;'PASS unverified backup protected'
$f=New-Fixture;$outside=Join-Path $f.root 'outside';New-Item -ItemType Directory -Path $outside|Out-Null;[IO.File]::WriteAllText((Join-Path $outside 'unrelated.txt'),'unrelated');New-Item -ItemType Junction -Path (Join-Path $f.app 'junction') -Target $outside|Out-Null;$r=Run $f;Assert (!$r.ok -and $r.code -eq 'REPARSE_POINT') 'junction not refused';Intact $f;'PASS junction rejected before any filesystem action'
$f=New-Fixture;$entry=& (Join-Path $root 'register-uninstall.ps1') -InstallRoot $f.app -FixturePlan -FixtureRoot $f.root|ConvertFrom-Json;Assert ($entry.UninstallString -eq ('"'+(Join-Path $f.app 'SDIS-Collegues.exe')+'" --uninstall')) 'entry does not use native route';Intact $f;'PASS installed apps entry simulated, same native confirmation route'
$f=New-Fixture;$f.state.failCleanup=$true;J (Join-Path $f.root 'windows-state.json') $f.state;$r=Run $f;Assert (!$r.ok -and $r.code -eq 'WINDOWS_CLEANUP_FAILED') 'simulated Windows failure not reported';Intact $f;$st=Get-Content (Join-Path $f.root 'windows-state.json') -Raw|ConvertFrom-Json;Assert ($st.task -and $st.registry -and $st.links.Count -eq 1) 'Windows mock compensation failed';'PASS partial cleanup failure restores app and mock Windows integrations'
$f=New-Fixture;$probe=Join-Path $f.app '.health-probe-readonly';New-Item -ItemType Directory -Path $probe|Out-Null;[IO.File]::WriteAllText((Join-Path $probe 'colleague-config.json'),'synthetic probe metadata');$j=Get-Content (Join-Path $f.data 'update-recovery.json') -Raw|ConvertFrom-Json;$j.newManifest=@(Get-TreeManifest $f.app);J (Join-Path $f.data 'update-recovery.json') $j;$r=Run $f;Assert ($r.ok -and $r.programRemoved) "verified health probe residue should not block: $($r|ConvertTo-Json -Compress)";'PASS verified transactional health residue allowed'
$f=New-Fixture;$f.state.task=$null;$f.state.links=@();$f.state.registry=$null;J (Join-Path $f.root 'windows-state.json') $f.state;$r=Run $f;Assert ($r.ok -and $r.programRemoved) 'absent integrations must not block';'PASS no existing Windows integrations'
$f=New-Fixture;$target=Join-Path $f.root 'fake-absent-data';if([IO.Path]::GetFullPath($f.data) -ne (Join-Path ([IO.Path]::GetFullPath($f.root)) 'SDIS-Bot-Collegues') -or [IO.Path]::GetFullPath($target) -ne (Join-Path ([IO.Path]::GetFullPath($f.root)) 'fake-absent-data')){throw 'Fixture path invalid'};[IO.Directory]::Move($f.data,$target);$r=Run $f -removeData;Assert ($r.ok -and !(Test-Path $f.data) -and (Test-Path $target)) "already absent settings: $($r|ConvertTo-Json -Compress)";'PASS data already absent, unrelated fixture copy preserved'
$f=New-Fixture;$inv=Get-Content (Join-Path $f.app 'uninstall-inventory.json') -Raw|ConvertFrom-Json;$inv.files[0].path='../unrelated.txt';J (Join-Path $f.app 'uninstall-inventory.json') $inv;$r=Run $f;Assert (!$r.ok -and $r.code -eq 'INVENTORY_INVALID') 'unsafe manifest path';Intact $f;'PASS traversal inventory entry refused'

$f=New-Fixture;$f.state.registry=$null;J (Join-Path $f.root 'windows-state.json') $f.state;$entry1=& (Join-Path $root 'register-uninstall.ps1') -InstallRoot $f.app -FixtureApply -FixtureRoot $f.root;$statePath=Join-Path $f.root 'windows-state.json';$hash1=(Get-FileHash $statePath).Hash;$entry2=& (Join-Path $root 'register-uninstall.ps1') -InstallRoot $f.app -FixtureApply -FixtureRoot $f.root;Assert ((Get-FileHash $statePath).Hash -eq $hash1) 'registration not idempotent';Assert (($entry1|ConvertFrom-Json).DisplayVersion -eq '1.0.68') 'version not registered';Intact $f;'PASS Windows registration idempotent in mock'
$f=New-Fixture;$f.state.registry.InstallLocation=Join-Path $f.root 'Unrelated';J (Join-Path $f.root 'windows-state.json') $f.state;$before=(Get-FileHash (Join-Path $f.root 'windows-state.json')).Hash;try{& (Join-Path $root 'register-uninstall.ps1') -InstallRoot $f.app -FixtureApply -FixtureRoot $f.root;throw 'unexpected'}catch{Assert ($_.Exception.Message -eq 'REGISTRY_FOREIGN') 'foreign not refused'};Assert ((Get-FileHash (Join-Path $f.root 'windows-state.json')).Hash -eq $before) 'foreign changed';'PASS foreign registration preserved'
$f=New-Fixture;J (Join-Path $f.data 'update-recovery.json') @{schema=2;stage='old-moved';install=$f.app};try{& (Join-Path $root 'register-uninstall.ps1') -InstallRoot $f.app -FixtureApply -FixtureRoot $f.root;throw 'unexpected'}catch{Assert ($_.Exception.Message -eq 'RECOVERY_REQUIRED') 'pending not refused'};'PASS registration refused during recovery'
$f=New-Fixture;[IO.File]::WriteAllText((Join-Path $f.data 'update.lock'),'opaque');try{& (Join-Path $root 'register-uninstall.ps1') -InstallRoot $f.app -FixtureApply -FixtureRoot $f.root;throw 'unexpected'}catch{Assert ($_.Exception.Message -eq 'OPERATION_ACTIVE') 'update active not refused'};'PASS registration refused during update'
$f=New-Fixture;$personal=(Get-FileHash (Join-Path $f.data 'colleague-config.json')).Hash;$retained=(Get-FileHash (Join-Path $f.backup 'old.exe')).Hash;$r=Run $f;Assert ($r.ok -and $r.programRemoved -and $r.keptData -and $r.keptBackup) 'reinstall preparation failed';$w=Get-Content (Join-Path $f.root 'windows-state.json') -Raw|ConvertFrom-Json;Assert (!$w.registry -and !$w.task -and !$w.links) 'old integration remains';New-Item -ItemType Directory -Path $f.app|Out-Null;if($StableZip){Add-Type -AssemblyName System.IO.Compression.FileSystem;[IO.Compression.ZipFile]::ExtractToDirectory($StableZip,$f.app);Assert ((Get-Item (Join-Path $f.app 'SDIS-Collegues.exe')).VersionInfo.FileVersion -eq '1.0.67.0') 'wrong stable payload'}else{[IO.File]::WriteAllText((Join-Path $f.app 'SDIS-Collegues.exe'),'fictitious stable reinstall');J (Join-Path $f.app 'app-version.json') @{version='1.0.67'}};Assert ((Get-FileHash (Join-Path $f.data 'colleague-config.json')).Hash -eq $personal -and (Get-FileHash (Join-Path $f.backup 'old.exe')).Hash -eq $retained) 'retained fixture modified';Assert ((Get-Content (Join-Path $f.data 'update-recovery.json') -Raw|ConvertFrom-Json).stage -eq 'completed') 'journal should be retained';'PASS uninstall (keep data) then simulated stable reinstall: local settings and backup unchanged, no stale Windows integration, terminal journal retained'
$f=New-Fixture
$localNames=@('connection-status.json','dendreo-reconnexion-attempt.json','agatt-alert-state.json','agatt-before-sync.json','dendreo-alert-state.json','dendreo-before-sync.json','.combined-mail-queue.jsonl')
foreach($n in $localNames){[IO.File]::WriteAllText((Join-Path $f.data $n),'SYNTHETIC-OPAQUE')}
$before=@{};foreach($n in $localNames){$before[$n]=(Get-FileHash (Join-Path $f.data $n)).Hash}
$r=Run $f
Assert ($r.ok -and $r.keptData) 'default must preserve generated state'
foreach($n in $localNames){Assert ((Get-FileHash (Join-Path $f.data $n)).Hash -eq $before[$n]) "state changed $n"}
'PASS automatic local state retained byte-for-byte by default'
$f=New-Fixture
foreach($n in $localNames){[IO.File]::WriteAllText((Join-Path $f.data $n),'SYNTHETIC-OPAQUE')}
$r=Run $f -removeData
Assert ($r.ok -and !$r.keptData -and !(Test-Path -LiteralPath $f.data) -and (Test-Path -LiteralPath $f.backup)) 'explicit purge known local state only'
'PASS explicit purge of legitimately generated local state'
$f=New-Fixture
[IO.File]::WriteAllText((Join-Path $f.data '.dendreo-write.lock'),'SYNTHETIC-OPAQUE')
$r=Run $f -removeData
Assert (!$r.ok -and $r.code -eq 'OPERATION_ACTIVE') 'Dendreo write lock should protect all data'
Intact $f
'PASS Dendreo write lock blocks uninstall'
