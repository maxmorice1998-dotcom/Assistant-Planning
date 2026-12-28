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
foreach($case in @('sync.lock','update.lock','support-send.lock')){$f=New-Fixture;[IO.File]::WriteAllText((Join-Path $f.data $case),'opaque');$r=Run $f;Assert (!$r.ok -and $r.code -eq 'OPERATION_ACTIVE') "lock $case failed";Intact $f;"PASS refusal $case"}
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
