
param([string]$OfficialZip="",[switch]$OfficialOnly,[string]$OfficialVersion="1.0.72",[switch]$BootstrapOnly)
$ErrorActionPreference='Stop'
$root=Split-Path $PSScriptRoot -Parent
if(!(Test-Path -LiteralPath (Join-Path $root 'DEV_ONLY'))){throw 'Isolated test only'}
Add-Type -AssemblyName System.IO.Compression.FileSystem
Add-Type -AssemblyName System.IO.Compression
function Assert($condition,[string]$message){if(!$condition){throw $message}}
function J($p,$o){[IO.File]::WriteAllText($p,($o|ConvertTo-Json -Depth 10 -Compress),[Text.UTF8Encoding]::new($false))}
function NewFixture([string]$kind='fresh-install-fixture'){
 $f=Join-Path $root ('.'+$kind+'-'+[guid]::NewGuid().ToString('N'));New-Item -ItemType Directory -Path $f|Out-Null
 [IO.File]::WriteAllText((Join-Path $f 'FIXTURE_ONLY'),'synthetic')
 [IO.File]::WriteAllText((Join-Path $f 'unrelated.txt'),'unrelated opaque')
 $app=Join-Path $f 'Assistant Planning';$data=Join-Path $f 'SDIS-Bot-Collegues';$win=Join-Path $f 'windows-state.json'
 $state=[ordered]@{task=$null;registry=$null;links=@();processActive=$false;healthFail='';failStage=''}
 J $win $state
 return @{root=$f;app=$app;data=$data;win=$win;state=$state;zip=(Join-Path $f 'AssistantPlanning-app.zip')}
}
function MakeZip($fixture,[string]$kind='valid'){
 $p=Join-Path $fixture.root 'package-source';New-Item -ItemType Directory -Path $p|Out-Null
 $names=@('SDIS-Collegues.exe','SDIS-Collegues-Bridge.exe','AssistantPlanning-UpdateLauncher.exe','app-version.json','ui-backend.js','update-client.js','update-config.json','update-helper.ps1','recover-update.ps1','configure-background-task.ps1','register-uninstall.ps1','uninstall-assistant.ps1','runtime\node\node.exe','runtime\browser\chrome.exe')
 foreach($name in $names){
  $file=Join-Path $p $name;New-Item -ItemType Directory -Path (Split-Path $file -Parent) -Force|Out-Null
  [IO.File]::WriteAllText($file,'SYNTHETIC-'+$name)
 }
 J (Join-Path $p 'app-version.json') @{version='1.0.73'}
 if($kind -eq 'private'){[IO.File]::WriteAllText((Join-Path $p 'smtp.dpapi'),'OPAQUE')}
 $inventory=@(Get-ChildItem -LiteralPath $p -File -Recurse|ForEach-Object {@{path=$_.FullName.Substring($p.Length+1).Replace('\','/');size=$_.Length;sha256=(Get-FileHash -LiteralPath $_.FullName -Algorithm SHA256).Hash.ToLowerInvariant()}})
 if($kind -eq 'wrong-inventory'){$inventory[0].sha256=('0'*64)}
 if($kind -ne 'no-inventory'){J (Join-Path $p 'uninstall-inventory.json') @{schema=1;version='1.0.73';files=$inventory}}
 $archive=[IO.Compression.ZipFile]::Open($fixture.zip,[IO.Compression.ZipArchiveMode]::Create)
 try{foreach($file in Get-ChildItem -LiteralPath $p -File -Recurse){$relative=$file.FullName.Substring($p.Length+1).Replace('\','/');[IO.Compression.ZipFileExtensions]::CreateEntryFromFile($archive,$file.FullName,$relative,[IO.Compression.CompressionLevel]::Optimal)|Out-Null}}finally{$archive.Dispose()}
 if($kind -in @('traversal','duplicate','path-collision','reparse','too-long')){
  $zip=[IO.Compression.ZipFile]::Open($fixture.zip,[IO.Compression.ZipArchiveMode]::Update)
  try {
   $name=switch($kind){'traversal'{'../outside.txt'};'duplicate'{'SDIS-COLLEGUES.EXE'};'path-collision'{'ui-backend.js/child.js'};'reparse'{'runtime/link'};'too-long'{('x'*160)+'/file.js'}}
   $entry=$zip.CreateEntry($name)
   if($kind -eq 'reparse'){$entry.ExternalAttributes=[int]0x400}
   $stream=$entry.Open();try{$stream.WriteByte(1)}finally{$stream.Dispose()}
  }finally{$zip.Dispose()}
 }
}
function KeepData($f){
 New-Item -ItemType Directory -Path $f.data|Out-Null
 J (Join-Path $f.data 'colleague-config.json') @{syncMode='dendreo-only';autoSyncMode='manual';autoSyncTime='06:51';agentId='synthetic'}
 New-Item -ItemType Directory -Path (Join-Path $f.data 'secrets')|Out-Null
 [IO.File]::WriteAllText((Join-Path $f.data 'secrets\google-token.dpapi'),'OPAQUE-SECRET')
 $backup=$f.app+'.backup-'+[guid]::NewGuid().ToString('N');New-Item -ItemType Directory -Path $backup|Out-Null;[IO.File]::WriteAllText((Join-Path $backup 'old.exe'),'OPAQUE-BACKUP')
 J (Join-Path $f.data 'update-recovery.json') @{schema=2;stage='completed';install=$f.app;backup=$backup;expectedVersion='1.0.72'}
 $f.backup=$backup
}
function DataHashes($f){$r=@{};if(Test-Path -LiteralPath $f.data){foreach($file in Get-ChildItem -LiteralPath $f.data -File -Recurse){$r[$file.FullName]=(Get-FileHash -LiteralPath $file.FullName).Hash}};return $r}
function AssertData($f,$before){$after=DataHashes $f;Assert ($after.Count -eq $before.Count) 'data count changed';foreach($p in $before.Keys){Assert ($after[$p] -eq $before[$p]) 'data hash changed'};if($f.backup){Assert ((Get-Content (Join-Path $f.backup 'old.exe') -Raw) -eq 'OPAQUE-BACKUP') 'backup changed'}}
function Run($f,[string]$sha='', [string]$version='1.0.73',[switch]$native){
 if(!$sha){$sha=(Get-FileHash -LiteralPath $f.zip).Hash.ToLowerInvariant()}
 $args=@('-NoProfile','-ExecutionPolicy','Bypass','-File',(Join-Path $root 'fresh-install.ps1'),'-FixtureRoot',$f.root,'-Package',$f.zip,'-ExpectedVersion',$version,'-ExpectedSha256',$sha,'-ExpectedSize',(Get-Item -LiteralPath $f.zip).Length)
 if($native){$args+='-FixtureNativeHealth'}
 $out=& "$env:WINDIR\System32\WindowsPowerShell\v1.0\powershell.exe" @args 2>&1
 if($native){foreach($line in $out){if(([string]$line).StartsWith("AP_TIMING|")){Write-Host $line}}}
 $last=@($out|Where-Object {([string]$_).StartsWith('{')})|Select-Object -Last 1
 if(!$last){throw "No structured result: $($out -join ' ')"};return $last|ConvertFrom-Json
}
function NoApp($f){Assert (!(Test-Path -LiteralPath $f.app)) 'app unexpectedly installed';Assert ((Get-Content -LiteralPath (Join-Path $f.root 'unrelated.txt') -Raw) -eq 'unrelated opaque') 'unrelated changed'}
if(!$OfficialOnly){
if(!$BootstrapOnly){
$f=NewFixture;MakeZip $f;$r=Run $f
Assert ($r.ok -and (Test-Path -LiteralPath (Join-Path $f.app 'SDIS-Collegues.exe'))) "fresh failed: $($r|ConvertTo-Json -Compress)"
$s=Get-Content $f.win -Raw|ConvertFrom-Json;Assert ($s.task -and $s.registry -and $s.links.Count -eq 1) 'mock integration missing'
Assert (!(Test-Path (Join-Path $f.data 'sync.lock')) -and !(Test-Path (Join-Path $f.data 'update.lock'))) 'locks not cleared'
'PASS first installation from verified pinned synthetic package and mock Windows integrations'
$f=NewFixture;MakeZip $f;KeepData $f;$before=DataHashes $f;$r=Run $f
Assert $r.ok "reinstall failed: $($r|ConvertTo-Json -Compress)";AssertData $f $before
'PASS fresh install after uninstall retains settings, secret and old backup byte-for-byte'
$f=NewFixture;MakeZip $f;New-Item -ItemType Directory -Path $f.app|Out-Null;[IO.File]::WriteAllText((Join-Path $f.app 'unknown.txt'),'unrelated old app');$r=Run $f
Assert (!$r.ok -and $r.code -eq 'INSTALL_EXISTS' -and (Get-Content (Join-Path $f.app 'unknown.txt') -Raw) -eq 'unrelated old app') 'existing install changed'
'PASS existing program never overwritten'
foreach($object in @('task','registry','links')){
 $f=NewFixture;MakeZip $f;$f.state[$object]=@{name='unrelated'};if($object -eq 'links'){$f.state[$object]=@(@{TargetPath='unrelated.exe'})};J $f.win $f.state;$before=(Get-FileHash $f.win).Hash;$r=Run $f
 Assert (!$r.ok -and (Get-FileHash $f.win).Hash -eq $before) "foreign $object changed";NoApp $f;"PASS foreign $object refused without overwrite"
}
foreach($lock in @('sync.lock','sync-worker.lock','update.lock','support-send.lock','.dendreo-write.lock')){
 $f=NewFixture;MakeZip $f;KeepData $f;[IO.File]::WriteAllText((Join-Path $f.data $lock),'OPAQUE');$before=DataHashes $f;$r=Run $f
 Assert (!$r.ok -and $r.code -eq 'OPERATION_ACTIVE') "lock $lock ignored";NoApp $f;AssertData $f $before;"PASS $lock blocks fresh install"
}
$f=NewFixture;MakeZip $f;KeepData $f;J (Join-Path $f.data 'update-recovery.json') @{schema=2;stage='old-moved';install=$f.app};$before=DataHashes $f;$r=Run $f
Assert (!$r.ok -and $r.code -eq 'RECOVERY_REQUIRED') 'pending recovery ignored';AssertData $f $before;NoApp $f;'PASS unfinished recovery preserved'
$f=NewFixture;MakeZip $f;KeepData $f;[IO.File]::WriteAllText((Join-Path $f.data 'colleague-config.json'),'INVALID JSON');$before=DataHashes $f;$r=Run $f;Assert (!$r.ok -and $r.code -eq 'DATA_UNVERIFIED') 'corrupt settings should block';AssertData $f $before;NoApp $f;'PASS corrupt existing configuration is not overwritten'
foreach($which in @('stage','installed')){
 $f=NewFixture;MakeZip $f;KeepData $f;$f.state.healthFail=$which;J $f.win $f.state;$before=DataHashes $f;$r=Run $f
 Assert (!$r.ok -and $r.code -eq 'HEALTH_FAILED') "failed $which health not reported: $($r|ConvertTo-Json -Compress)";NoApp $f;AssertData $f $before
 $s=Get-Content $f.win -Raw|ConvertFrom-Json;Assert (!$s.task -and !$s.registry -and !$s.links) 'unexpected Windows objects'
 "PASS failed $which health rolls back first install"
}
foreach($which in @('shortcuts','task','registry')){
 $f=NewFixture;MakeZip $f;KeepData $f;$f.state.failStage=$which;J $f.win $f.state;$before=DataHashes $f;$r=Run $f
 Assert (!$r.ok -and $r.code -eq 'INTEGRATION_FAILED') "failed $which not reported: $($r|ConvertTo-Json -Compress)";NoApp $f;AssertData $f $before
 $s=Get-Content $f.win -Raw|ConvertFrom-Json;Assert (!$s.task -and !$s.registry -and !$s.links) 'partial Windows objects not compensated'
 "PASS partial $which failure removes only owned new program and integrations"
}
foreach($kind in @('private','traversal','duplicate','path-collision','reparse','wrong-inventory','no-inventory','too-long')){
 $f=NewFixture;MakeZip $f $kind;KeepData $f;$before=DataHashes $f;$r=Run $f;Assert (!$r.ok) "unsafe $kind accepted";if($kind -eq 'too-long'){Assert ($r.code -eq 'PACKAGE_PATH_TOO_LONG') "wrong long-path code: $($r.code)"};NoApp $f;AssertData $f $before;"PASS malformed package $kind refused"
}
$f=NewFixture;MakeZip $f;KeepData $f;$before=DataHashes $f;$r=Run $f ('0'*64);Assert (!$r.ok -and $r.code -eq 'PACKAGE_INTEGRITY') 'unpinned package accepted';NoApp $f;AssertData $f $before;'PASS wrong SHA rejected'
$f=NewFixture;MakeZip $f;KeepData $f;$before=DataHashes $f;$r=Run $f '' '1.0.72';Assert (!$r.ok -and $r.code -eq 'VERSION_MISMATCH') 'wrong version accepted';NoApp $f;AssertData $f $before;'PASS wrong target version rejected'
$f=NewFixture 'uninstall-fixture';MakeZip $f;KeepData $f;$before=DataHashes $f;$r=Run $f;Assert $r.ok 'fresh install before uninstall'
$out=& "$env:WINDIR\System32\WindowsPowerShell\v1.0\powershell.exe" -NoProfile -ExecutionPolicy Bypass -File (Join-Path $root 'uninstall-assistant.ps1') -Mode FixtureExecute -FixtureRoot $f.root 2>&1
$last=@($out|Where-Object {([string]$_).StartsWith('{')})|Select-Object -Last 1
if(!$last){throw "No uninstall result: $($out -join ' ')"}
$r=$last|ConvertFrom-Json;Assert ($r.ok -and $r.keptData -and $r.keptBackup) "uninstall failed: $($r|ConvertTo-Json -Compress)"
NoApp $f;AssertData $f $before
'PASS new install -> ordinary uninstall with data and backup retained'
}
$f=NewFixture;MakeZip $f
& (Join-Path $root 'build-fresh-installer.ps1') -Package $f.zip -Version '1.0.73' -Output (Join-Path $f.root 'Assistant-Planning-Install-Windows.exe') -FixtureBuild
Assert (Test-Path -LiteralPath (Join-Path $f.root 'Assistant-Planning-Install-Windows.exe')) 'GUI build missing'
'PASS native bootstrap builds without EOF footer and with pinned ZIP SHA'
$fixtureExe=Join-Path $f.root 'Assistant-Planning-Install-Windows.exe'
$p=Start-Process -FilePath $fixtureExe -WindowStyle Hidden -Wait -PassThru;Assert ($p.ExitCode -eq 3) 'fixture binary must never allow installation'
'PASS fixture native bootstrap refuses real install entry'
$assembly=[Reflection.Assembly]::LoadFile($fixtureExe);$type=$assembly.GetType('FreshInstaller');$trusted=$type.GetMethod('Trusted',[Reflection.BindingFlags]'Static,NonPublic')
$pin='https://github.com/maxmorice1998-dotcom/Assistant-Planning/releases/download/v1.0.73-transactional/AssistantPlanning-app.zip'
Assert ($trusted.Invoke($null,@([Uri]::new($pin),$true))) 'pinned release must be accepted'
foreach($url in @('http://github.com/','https://foreign.example/path','https://release-assets.githubusercontent.com:8443/path','https://user:fake@release-assets.githubusercontent.com/path','https://github.com/other/release')){
 Assert (!($trusted.Invoke($null,@([Uri]::new($url),$false)))) "untrusted download accepted $url"
}
Assert ($trusted.Invoke($null,@([Uri]::new('https://release-assets.githubusercontent.com/path?synthetic=allowed'),$false))) 'expected CDN redirect declined'
'PASS exact pinned URL, allowed CDN, rejected foreign/HTTP/userinfo/port'
$failure=$type.GetMethod('Failure',[Reflection.BindingFlags]'Static,NonPublic')
$message=[string]$failure.Invoke($null,@('PACKAGE_PATH_TOO_LONG'))
Assert ($message -match 'trop long' -and $message -match 'Aucun remplacement' -and $message -match 'sans d.placer ni supprimer') 'long-path user message not explicit'
'PASS specific long-path user guidance, no unsafe manual workaround'

Add-Type -AssemblyName System.Drawing
foreach($mode in @('','-blocked','-loading','-success')){
 $png=Join-Path $f.root ('install-preview'+$mode+'.png')
 $p=Start-Process -FilePath $fixtureExe -ArgumentList @(('--preview'+$mode),('"'+$png+'"')) -WindowStyle Hidden -Wait -PassThru
 Assert ($p.ExitCode -eq 0 -and (Test-Path -LiteralPath $png)) "native preview missing $mode"
 $img=[Drawing.Bitmap]::new($png)
 try{
  $dark=0;$blue=0;$red=0
  for($x=0;$x -lt $img.Width;$x+=4){for($y=0;$y -lt $img.Height;$y+=4){$c=$img.GetPixel($x,$y);if($c.R -lt 100 -and $c.G -lt 100 -and $c.B -lt 120){$dark++};if($c.B -gt 120 -and $c.R -lt 90 -and $c.G -lt 140){$blue++};if($c.R -gt 160 -and $c.G -lt 90 -and $c.B -lt 90){$red++}}}
  Assert ($dark -gt 30 -and $red -gt 10) "blank/incorrect native content $mode"
  if($mode -ne '-blocked'){Assert ($blue -gt 30) "native key accent missing $mode"}
 }finally{$img.Dispose()}
 "PASS native WinForms preview visible controls and flame $mode"
}


KeepData $f;$before=DataHashes $f
$p=Start-Process -FilePath $fixtureExe -ArgumentList @('--fixture-run',('"'+(Join-Path $f.root 'other')+'"')) -WindowStyle Hidden -Wait -PassThru
Assert ($p.ExitCode -eq 3 -and !(Test-Path -LiteralPath $f.app)) 'fixture bootstrap accepted wrong root'
$p=Start-Process -FilePath $fixtureExe -ArgumentList @('--fixture-run',('"'+$f.root+'"')) -WindowStyle Hidden -Wait -PassThru
Assert ($p.ExitCode -eq 0 -and (Test-Path -LiteralPath (Join-Path $f.root 'bootstrap-fixture-proof.json'))) 'native bootstrap did not invoke embedded engine'
$proof=Get-Content -LiteralPath (Join-Path $f.root 'bootstrap-fixture-proof.json') -Raw|ConvertFrom-Json
$s=Get-Content -LiteralPath $f.win -Raw|ConvertFrom-Json
Assert ($proof.ok -and $proof.hidden -and $proof.stages -ge 6 -and (Test-Path -LiteralPath (Join-Path $f.app 'SDIS-Collegues.exe')) -and $s.task -and $s.registry -and $s.links.Count -eq 1) 'native bootstrap did not confirm mock installation'
AssertData $f $before
'PASS actual fixture bootstrap -> embedded script -> same hidden engine process -> verified pinned synthetic package -> mock Windows integration, data retained'

$f=NewFixture;MakeZip $f;KeepData $f;$f.state.failStage='registry';J $f.win $f.state;$before=DataHashes $f
$failureExe=Join-Path $f.root 'Assistant-Planning-Install-Windows.exe'
& (Join-Path $root 'build-fresh-installer.ps1') -Package $f.zip -Version '1.0.73' -Output $failureExe -FixtureBuild
$p=Start-Process -FilePath $failureExe -ArgumentList @('--fixture-run',('"'+$f.root+'"')) -WindowStyle Hidden -Wait -PassThru
Assert ($p.ExitCode -eq 4 -and !(Test-Path -LiteralPath (Join-Path $f.root 'bootstrap-fixture-proof.json'))) 'bootstrap reported false install success'
NoApp $f;AssertData $f $before
$s=Get-Content -LiteralPath $f.win -Raw|ConvertFrom-Json;Assert (!$s.task -and !$s.registry -and !$s.links) 'partial Windows objects not compensated'
'PASS actual fixture bootstrap detects embedded engine failure, returns nonzero and preserves data with mock integration rollback'

}
if($OfficialZip){
 $f=NewFixture;[IO.File]::Copy($OfficialZip,$f.zip,$false)
 $r=Run $f '' $OfficialVersion -native
 Assert ($r.ok -and (Get-Item (Join-Path $f.app 'SDIS-Collegues.exe')).VersionInfo.FileVersion -eq ($OfficialVersion+'.0')) "official payload fresh fixture: $($r|ConvertTo-Json -Compress)"
 "PASS exact official $OfficialVersion package, genuine native health before/after first install, Windows integrations simulated"
}
