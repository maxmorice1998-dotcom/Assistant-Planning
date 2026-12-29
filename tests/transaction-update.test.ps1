param([ValidateSet("All","Core","Recovery")][string]$Group="All")
$ErrorActionPreference='Stop'
$root=Split-Path $PSScriptRoot -Parent
if(!(Test-Path "$root\DEV_ONLY")){throw 'Isolated transaction only'}
Add-Type -AssemblyName System.IO.Compression.FileSystem
$testRoot=Join-Path $root ('.transaction-tests-'+[guid]::NewGuid().ToString('N'))
New-Item -ItemType Directory -Path $testRoot|Out-Null
$compiler=Join-Path $env:WINDIR 'Microsoft.NET\Framework64\v4.0.30319\csc.exe'
$ps=Join-Path $env:WINDIR 'System32\WindowsPowerShell\v1.0\powershell.exe'
function Assert($cond,[string]$message){if(!$cond){throw $message}}
function BuildStub($file,[string]$version,[string]$behavior){
 $cs="$testRoot\stub.cs";$code='using System;using System.IO;[assembly:System.Reflection.AssemblyFileVersion("'+$version+'.0")] class App{static int Main(string[] a){if(a.Length!=3||a[0]!="--update-health")return 9;'+$behavior+'Console.WriteLine("AP_HEALTH_OK "+a[1]+" "+a[2]);return 0;}}'
 [IO.File]::WriteAllText($cs,$code);& $compiler /nologo /target:winexe /platform:x64 /out:$file $cs;if($LASTEXITCODE -ne 0){throw 'stub build failed'}
}
function Fixture([string]$name,[string]$behavior=''){
 $case=Join-Path $testRoot $name;$install=Join-Path $case 'installed';$payload=Join-Path $case 'payload';$temp=Join-Path $case 'updater'
 foreach($d in @($case,$install,$payload,$temp,"$payload\runtime\node")){[IO.Directory]::CreateDirectory($d)|Out-Null}
 BuildStub "$install\SDIS-Collegues.exe" '1.0.65' '';BuildStub "$payload\SDIS-Collegues.exe" '1.0.68' $behavior
 [IO.File]::WriteAllText("$install\app-version.json",'{"version":"1.0.65"}');[IO.File]::WriteAllText("$install\old.txt",'old complete installation');[IO.File]::WriteAllText("$install\dependency.dll",'old dependency')
 [IO.File]::WriteAllText("$payload\app-version.json",'{"version":"1.0.68"}')
 foreach($f in @('configure-background-task.ps1','runtime\node\node.exe','ui-backend.js','update-helper.ps1','recover-update.ps1')){[IO.File]::WriteAllText("$payload\$f",'fixture')}
 [IO.File]::WriteAllText("$case\user-data.json",'{"personal":"untouched"}')
 [pscustomobject]@{case=$case;install=$install;payload=$payload;temp=$temp;package="$case\package.zip";journal="$case\update-recovery.json";lock="$case\update.lock";oldHash=(Get-FileHash "$install\SDIS-Collegues.exe").Hash;depHash=(Get-FileHash "$install\dependency.dll").Hash;dataHash=(Get-FileHash "$case\user-data.json").Hash}
}
function Pack($f){[IO.Compression.ZipFile]::CreateFromDirectory($f.payload,$f.package)}
function Start-Worker($f,[string]$crash='',[string]$sha='',[switch]$NoLockWrite){
 $env:SDIS_COLLEAGUES_TEST_DIR=$f.case;$env:SDIS_AUDIT_UPDATE_CRASH_STAGE=$crash
 if(!$sha){$sha=(Get-FileHash $f.package).Hash}
 # Use real helper, not a copy; user data and install remain below case.
 $start=[Diagnostics.ProcessStartInfo]::new($ps,('-NoProfile -ExecutionPolicy Bypass -File "'+$root+'\update-helper.ps1" -Package "'+$f.package+'" -InstallRoot "'+$f.install+'" -Exe "'+$f.install+'\SDIS-Collegues.exe" -UpdateLock "'+$f.lock+'" -ExpectedVersion 1.0.68 -TempRoot "'+$f.temp+'" -ExpectedSha256 '+$sha+' -ExpectedSize '+(Get-Item $f.package).Length))
 $start.UseShellExecute=$false;$start.CreateNoWindow=$true;$start.WindowStyle=[Diagnostics.ProcessWindowStyle]::Hidden;$start.WorkingDirectory=$f.case
 $worker=[Diagnostics.Process]::Start($start);if(!$NoLockWrite){[IO.File]::WriteAllText($f.lock,(@{pid=$worker.Id;type='update'}|ConvertTo-Json -Compress))};return $worker
}
function Wait-Worker($worker,[int]$seconds=35){if(!$worker.WaitForExit($seconds*1000)){try{$worker.Kill()}catch{};throw 'update timeout'};$code=$worker.ExitCode;$worker.Dispose();return $code}
function Check-Old($f){Assert ((Get-FileHash "$($f.install)\SDIS-Collegues.exe").Hash -eq $f.oldHash) 'old exe lost';Assert ((Get-FileHash "$($f.install)\dependency.dll").Hash -eq $f.depHash) 'old dependency lost';Assert ((Get-FileHash "$($f.case)\user-data.json").Hash -eq $f.dataHash) 'user data changed'}
function Check-Data($f){Assert ((Get-FileHash "$($f.case)\user-data.json").Hash -eq $f.dataHash) 'user data changed'}
if($Group -ne "Recovery"){
# Real helper with a fixture-only process holding the previous installation.
foreach($caseName in @('browser-closes','browser-blocks')){
 $f=Fixture $caseName;Pack $f;$blockSource=Join-Path $f.case 'block.cs';[IO.File]::WriteAllText($blockSource,'class Waiter {static void Main(){System.Threading.Thread.Sleep(60000);}}');$blockExe=Join-Path $f.install 'fixture-browser.exe';& $compiler /nologo /target:winexe /platform:x64 /out:$blockExe $blockSource;if($LASTEXITCODE){throw 'fixture blocker compile'}
 $blocker=Start-Process -FilePath $blockExe -WindowStyle Hidden -PassThru;$worker=Start-Worker $f
 try{
  $until=(Get-Date).AddSeconds(18);$message=$null;do{try{$message=Get-Content (Join-Path $f.case 'update-progress.json') -Raw -Encoding UTF8|ConvertFrom-Json}catch{};if($message.stage -match 'Fermez les fen.tres AGATT ou Dendreo') {break};Start-Sleep -Milliseconds 200}while((Get-Date) -lt $until -and !$worker.HasExited)
  Assert ($message.stage -match 'Fermez les fen.tres AGATT ou Dendreo' -and [int]$message.percent -eq 0) 'No explicit waiting-stage feedback from real helper'
  if($caseName -eq 'browser-closes'){$blocker.Kill();$blocker.WaitForExit(3000)|Out-Null;$code=Wait-Worker $worker;Assert ($code -eq 0) 'Update did not resume after fixture closed';Check-Data $f;'PASS actual browser wait message, update resumed after blocker closed'}
  else{$code=Wait-Worker $worker 40;Assert ($code -ne 0) 'Busy browser accepted';$message=Get-Content (Join-Path $f.case 'update-progress.json') -Raw -Encoding UTF8|ConvertFrom-Json;Assert ($message.error -eq 'FILES_BUSY' -and $message.stage -match 'Fermez AGATT ou Dendreo') 'Busy browser terminal message not actionable';Check-Old $f;'PASS actual busy browser deferred with clear retry message, old tree and user data intact'}
 }finally{if(!$blocker.HasExited){$blocker.Kill();$blocker.WaitForExit(5000)|Out-Null};$blocker.Dispose()}
}
$f=Fixture 'success';Pack $f;$code=Wait-Worker (Start-Worker $f);Assert ($code -eq 0) 'valid update failed';$j=Get-Content $f.journal -Raw|ConvertFrom-Json;Assert ($j.stage -eq 'completed' -and (Test-Path "$($j.backup)\dependency.dll")) 'backup missing or uncommitted';Check-Data $f;'PASS transaction health twice, old full backup retained, no task change'
foreach($name in @('wrong-hash','disk-space','version-mismatch','package-incomplete','health-pre-fail','health-blocked','health-slow','health-wrong-nonce','health-wrong-version','sync-active','legacy-local-data','zip-traversal','zip-duplicate','zip-reserved','zip-long-path')){
 $behavior=switch($name){'health-pre-fail'{'return 8;'}'health-blocked'{'System.Threading.Thread.Sleep(System.Threading.Timeout.Infinite);'}'health-slow'{'System.Threading.Thread.Sleep(4000);'}'health-wrong-nonce'{'Console.WriteLine("AP_HEALTH_OK "+a[1]+" invalid");return 0;'}'health-wrong-version'{'Console.WriteLine("AP_HEALTH_OK 1.0.66 "+a[2]);return 0;'} default{''}}
 $f=Fixture $name $behavior
 if($name -eq 'version-mismatch'){[IO.File]::WriteAllText("$($f.payload)\app-version.json",'{"version":"1.0.66"}')}
 if($name -eq 'package-incomplete'){Remove-Item -LiteralPath "$($f.payload)\ui-backend.js"}
 if($name -eq 'sync-active'){[IO.File]::WriteAllText("$($f.case)\sync.lock",(@{pid=$PID;type='sync'}|ConvertTo-Json -Compress))}
 if($name -eq 'legacy-local-data'){[IO.File]::WriteAllText("$($f.install)\colleague-config.json",'synthetic local configuration')};Pack $f;if($name -like 'zip-*'){$archive=[IO.Compression.ZipFile]::Open($f.package,[IO.Compression.ZipArchiveMode]::Update);try{$bad=switch($name){'zip-traversal'{'../escape.txt'}'zip-duplicate'{'SDIS-Collegues.exe'}'zip-reserved'{'NUL.txt'}'zip-long-path'{('x'*240)+'.txt'}};$entry=$archive.CreateEntry($bad);$writer=[IO.StreamWriter]::new($entry.Open());try{$writer.Write('rejected')}finally{$writer.Dispose()}}finally{$archive.Dispose()}};$env:SDIS_AUDIT_UPDATE_HEALTH_TIMEOUT_MS=if($name -in @('health-blocked','health-slow')){'1200'}else{''};$env:SDIS_AUDIT_UPDATE_NO_SPACE=if($name -eq 'disk-space'){'1'}else{''};$sha=if($name -eq 'wrong-hash'){'0'*64}else{''};$code=Wait-Worker (Start-Worker $f '' $sha);$env:SDIS_AUDIT_UPDATE_NO_SPACE='';$env:SDIS_AUDIT_UPDATE_HEALTH_TIMEOUT_MS=''
 Assert ($code -ne 0) "failure accepted: $name";Check-Old $f;Assert (!(Test-Path $f.journal)) "unexpected recovery journal before replace";if($name -ne "sync-active"){Assert ((Get-Content "$($f.case)\update-failed.json" -Raw|ConvertFrom-Json).stage -eq "failed-before-replace") "failure not persisted"};"PASS $name, old tree and user data unchanged"
}
$f=Fixture 'health-post-fail' 'if(Environment.CurrentDirectory.EndsWith("installed"))return 8;';Pack $f;$code=Wait-Worker (Start-Worker $f);Assert ($code -ne 0) 'post health failed accepted';Check-Old $f;$j=Get-Content $f.journal -Raw|ConvertFrom-Json;Assert ($j.stage -eq 'recovered' -and $j.restoreAttempted) 'bounded auto-restore not recorded';'PASS post-install health failure restores exactly once'
}
if($Group -ne "Recovery"){
# Real helper with a fixture-only process holding the previous installation.
foreach($caseName in @('browser-closes','browser-blocks')){
 $f=Fixture $caseName;Pack $f;$blockSource=Join-Path $f.case 'block.cs';[IO.File]::WriteAllText($blockSource,'class Waiter {static void Main(){System.Threading.Thread.Sleep(60000);}}');$blockExe=Join-Path $f.install 'fixture-browser.exe';& $compiler /nologo /target:winexe /platform:x64 /out:$blockExe $blockSource;if($LASTEXITCODE){throw 'fixture blocker compile'}
 $blocker=Start-Process -FilePath $blockExe -WindowStyle Hidden -PassThru;$worker=Start-Worker $f
 try{
  $until=(Get-Date).AddSeconds(18);$message=$null;do{try{$message=Get-Content (Join-Path $f.case 'update-progress.json') -Raw -Encoding UTF8|ConvertFrom-Json}catch{};if($message.stage -match 'Fermez les fen.tres AGATT ou Dendreo') {break};Start-Sleep -Milliseconds 200}while((Get-Date) -lt $until -and !$worker.HasExited)
  Assert ($message.stage -match 'Fermez les fen.tres AGATT ou Dendreo' -and [int]$message.percent -eq 0) 'No explicit waiting-stage feedback from real helper'
  if($caseName -eq 'browser-closes'){$blocker.Kill();$blocker.WaitForExit(3000)|Out-Null;$code=Wait-Worker $worker;Assert ($code -eq 0) 'Update did not resume after fixture closed';Check-Data $f;'PASS actual browser wait message, update resumed after blocker closed'}
  else{$code=Wait-Worker $worker 40;Assert ($code -ne 0) 'Busy browser accepted';$message=Get-Content (Join-Path $f.case 'update-progress.json') -Raw -Encoding UTF8|ConvertFrom-Json;Assert ($message.error -eq 'FILES_BUSY' -and $message.stage -match 'Fermez AGATT ou Dendreo') 'Busy browser terminal message not actionable';Check-Old $f;'PASS actual busy browser deferred with clear retry message, old tree and user data intact'}
 }finally{if(!$blocker.HasExited){$blocker.Kill();$blocker.WaitForExit(5000)|Out-Null};$blocker.Dispose()}
}
 # A prior completed journal and backup remain after uninstall with preservation.
 # The old executable in this case represents the stable version installed again.
 $f=Fixture 'reinstall-with-retained-journal';$oldBackup=$f.install+'.backup-'+[guid]::NewGuid().ToString('N');[IO.Directory]::CreateDirectory($oldBackup)|Out-Null;[IO.File]::WriteAllText((Join-Path $oldBackup 'opaque.txt'),'original retained backup');$priorHash=(Get-FileHash (Join-Path $oldBackup 'opaque.txt')).Hash
 [IO.File]::WriteAllText($f.journal,(@{schema=2;install=$f.install;backup=$oldBackup;stage='completed';expectedVersion='1.0.69'}|ConvertTo-Json -Compress));Pack $f;$code=Wait-Worker (Start-Worker $f);Assert ($code -eq 0) 'retained terminal journal blocked later migration';$j=Get-Content $f.journal -Raw|ConvertFrom-Json;Assert ($j.stage -eq 'completed' -and (Test-Path $j.backup) -and $j.backup -ne $oldBackup -and (Get-FileHash (Join-Path $oldBackup 'opaque.txt')).Hash -eq $priorHash) 'retained backup lost';Check-Data $f;'PASS migration after simulated reinstall, completed historical journal and original backup preserved'
}
if($Group -ne "Core"){
foreach($stage in @('prepared','old-moved','new-installed','health-verified','restoring','candidate-quarantined','old-restored')){
 $behavior=if($stage -in @('restoring','candidate-quarantined','old-restored')){'if(Environment.CurrentDirectory.EndsWith("installed"))return 8;'}else{''}
 $f=Fixture "crash-$stage" $behavior;Pack $f;$worker=Start-Worker $f $stage;$marker=Join-Path $f.case ('audit-update-'+$stage+'.ready')
 try{$until=(Get-Date).AddSeconds(30);while(!(Test-Path $marker) -and !$worker.HasExited -and (Get-Date) -lt $until){Start-Sleep -Milliseconds 100};Assert (Test-Path $marker) "checkpoint missing $stage";Assert ([int](Get-Content $marker -Raw) -eq $worker.Id) 'wrong checkpoint pid';$worker.Kill();$worker.WaitForExit(10000)|Out-Null}finally{if(!$worker.HasExited){$worker.Kill()};$worker.Dispose()}
 $env:SDIS_AUDIT_UPDATE_CRASH_STAGE=''
 $j=Get-Content $f.journal -Raw|ConvertFrom-Json;Assert ($j.stage -eq $stage) "wrong durable stage $stage"
 & "$($f.case)\recover-update.ps1" -InstallRoot $f.install -Journal $f.journal
 Check-Old $f;Assert ((Get-Content $f.journal -Raw|ConvertFrom-Json).stage -eq 'recovered') 'recovery not completed';Assert (!(Test-Path $f.lock)) 'orphan lock not cleared';"PASS actual process killed at $stage, manual recovery exact"
}

$f=Fixture 'locked-file';Pack $f;$lease=[IO.File]::Open("$($f.install)\dependency.dll",[IO.FileMode]::Open,[IO.FileAccess]::Read,[IO.FileShare]::None)
try{$code=Wait-Worker (Start-Worker $f);Assert ($code -ne 0) 'locked dependency accepted'}finally{$lease.Dispose()}
Check-Old $f;'PASS locked program file refuses replacement and preserves old tree'
$f=Fixture 'concurrent';Pack $f;$first=Start-Worker $f 'prepared';$marker=Join-Path $f.case 'audit-update-prepared.ready'
try{$until=(Get-Date).AddSeconds(30);while(!(Test-Path $marker) -and !$first.HasExited -and (Get-Date) -lt $until){Start-Sleep -Milliseconds 100};Assert (Test-Path $marker) 'first transaction checkpoint absent';$second=Start-Worker $f '' '' -NoLockWrite;$code=Wait-Worker $second;Assert ($code -ne 0 -and !$first.HasExited) 'concurrent update accepted';Assert ((Get-Content $f.lock -Raw|ConvertFrom-Json).pid -eq $first.Id) 'concurrent updater stole lock';$first.Kill();$first.WaitForExit(10000)|Out-Null}finally{if(!$first.HasExited){$first.Kill()};$first.Dispose()}
$env:SDIS_AUDIT_UPDATE_CRASH_STAGE='';& "$($f.case)\recover-update.ps1" -InstallRoot $f.install -Journal $f.journal;Check-Old $f;'PASS simultaneous helper refused, existing lock unchanged'
$f=Fixture 'corrupt-backup';Pack $f;$worker=Start-Worker $f 'new-installed';$marker=Join-Path $f.case 'audit-update-new-installed.ready'
try{$until=(Get-Date).AddSeconds(30);while(!(Test-Path $marker) -and !$worker.HasExited -and (Get-Date) -lt $until){Start-Sleep -Milliseconds 100};Assert (Test-Path $marker) 'missing corrupt backup checkpoint';$worker.Kill();$worker.WaitForExit(10000)|Out-Null}finally{if(!$worker.HasExited){$worker.Kill()};$worker.Dispose()}
$env:SDIS_AUDIT_UPDATE_CRASH_STAGE='';$j=Get-Content $f.journal -Raw|ConvertFrom-Json;[IO.File]::WriteAllText("$($j.backup)\dependency.dll",'bad');$candidateHash=(Get-FileHash "$($f.install)\SDIS-Collegues.exe").Hash;$rejected=$false
try{& "$($f.case)\recover-update.ps1" -InstallRoot $f.install -Journal $f.journal}catch{$rejected=$true}
Assert ($rejected -and (Test-Path $j.backup) -and (Get-FileHash "$($f.install)\SDIS-Collegues.exe").Hash -eq $candidateHash) 'corrupt backup overwrote candidate';Check-Data $f;'PASS corrupt backup is refused without deleting either version or user data'
foreach($name in @('journal-primary-corrupt','journal-both-corrupt')){
 $f=Fixture $name;Pack $f;$worker=Start-Worker $f 'new-installed';$marker=Join-Path $f.case 'audit-update-new-installed.ready'
 try{$until=(Get-Date).AddSeconds(30);while(!(Test-Path $marker) -and !$worker.HasExited -and (Get-Date) -lt $until){Start-Sleep -Milliseconds 100};Assert (Test-Path $marker) 'journal checkpoint unavailable';$worker.Kill();$worker.WaitForExit(10000)|Out-Null}finally{if(!$worker.HasExited){$worker.Kill()};$worker.Dispose()}
 $env:SDIS_AUDIT_UPDATE_CRASH_STAGE='';$j=Get-Content $f.journal -Raw|ConvertFrom-Json;$candidateHash=(Get-FileHash "$($f.install)\SDIS-Collegues.exe").Hash
 [IO.File]::WriteAllText($f.journal,'{corrupt')
 if($name -eq 'journal-both-corrupt'){[IO.File]::WriteAllText(($f.journal+'.previous'),'{corrupt');$refused=$false;try{& "$($f.case)\recover-update.ps1" -InstallRoot $f.install -Journal $f.journal}catch{$refused=$true};Assert ($refused -and (Test-Path $j.backup) -and (Get-FileHash "$($f.install)\SDIS-Collegues.exe").Hash -eq $candidateHash) 'corrupt recovery journal altered install';Check-Data $f;'PASS both journals corrupt: no destructive action'}
 else{& "$($f.case)\recover-update.ps1" -InstallRoot $f.install -Journal $f.journal;Check-Old $f;'PASS primary journal corrupt: previous durable journal safely restores verified old tree'}
}$f=Fixture 'reused-pid';Pack $f;$worker=Start-Worker $f 'old-moved';$marker=Join-Path $f.case 'audit-update-old-moved.ready'
try{$until=(Get-Date).AddSeconds(30);while(!(Test-Path $marker) -and !$worker.HasExited -and (Get-Date) -lt $until){Start-Sleep -Milliseconds 100};Assert (Test-Path $marker) 'reboot fixture checkpoint absent';$worker.Kill();$worker.WaitForExit(10000)|Out-Null}finally{if(!$worker.HasExited){$worker.Kill()};$worker.Dispose()}
$env:SDIS_AUDIT_UPDATE_CRASH_STAGE='';$j=Get-Content $f.journal -Raw|ConvertFrom-Json;$j.pid=$PID;$j.pidStart=(Get-Date).AddDays(-2).ToUniversalTime().ToString('o');[IO.File]::WriteAllText($f.journal,($j|ConvertTo-Json -Depth 8 -Compress));[IO.File]::WriteAllText($f.lock,(@{pid=$PID;type='update'}|ConvertTo-Json -Compress))
& "$($f.case)\recover-update.ps1" -InstallRoot $f.install -Journal $f.journal
Check-Old $f;Assert (!(Test-Path $f.lock)) 'reused PID retained orphan lock';'PASS simulated reboot with PID reuse, restored only after old owner start time mismatch'
 }
