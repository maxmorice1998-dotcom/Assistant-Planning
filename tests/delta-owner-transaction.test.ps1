param([string]$NodeExe="")
$ErrorActionPreference='Stop'
$root=Split-Path $PSScriptRoot -Parent
if(!(Test-Path -LiteralPath (Join-Path $root 'DEV_ONLY'))){throw 'Isolated delta test required'}
Add-Type -AssemblyName System.IO.Compression
Add-Type -AssemblyName System.IO.Compression.FileSystem
$testRoot=Join-Path $root ('.delta-owner-transaction-'+[guid]::NewGuid().ToString('N'))
[IO.Directory]::CreateDirectory($testRoot)|Out-Null
Set-Content -LiteralPath (Join-Path $testRoot 'FIXTURE_ONLY') -Value 'Synthetic files only'
$compiler=Join-Path $env:WINDIR 'Microsoft.NET\Framework64\v4.0.30319\csc.exe'
$ps=Join-Path $env:WINDIR 'System32\WindowsPowerShell\v1.0\powershell.exe'
$nodeSource=if($NodeExe){[IO.Path]::GetFullPath($NodeExe)}else{Join-Path $root 'runtime\node\node.exe'}
. (Join-Path $root 'recover-update.ps1') -Library
function Assert($cond,[string]$message){if(!$cond){throw $message}}
function Stub($file,$version,$behavior){
 $cs=Join-Path $testRoot 'stub.cs';$code='using System;[assembly:System.Reflection.AssemblyFileVersion("'+$version+'.0")] class App{static int Main(string[] a){if(a.Length!=3||a[0]!="--update-health")return 9;'+$behavior+'Console.WriteLine("AP_HEALTH_OK "+a[1]+" "+a[2]);return 0;}}'
 [IO.File]::WriteAllText($cs,$code);& $compiler /nologo /target:winexe /platform:x64 /out:$file $cs;if($LASTEXITCODE){throw 'stub build failed'}
}
function Pack-Canonical($dir,$zipPath){$zip=[IO.Compression.ZipFile]::Open($zipPath,[IO.Compression.ZipArchiveMode]::Create);try{foreach($file in (Get-ChildItem -LiteralPath $dir -File -Recurse)){$entry=$file.FullName.Substring($dir.Length+1).Replace('\','/');[IO.Compression.ZipFileExtensions]::CreateEntryFromFile($zip,$file.FullName,$entry)|Out-Null}}finally{$zip.Dispose()}}
function Fixture($name,$behavior='',[switch]$RealNode,[switch]$CorruptFallback){
 $case=Join-Path $testRoot $name;$install=Join-Path $case 'installed';$payload=Join-Path $case 'payload';$temp=Join-Path $case 'updater';$download=Join-Path $case 'assistant-planning-download-fixture'
 foreach($d in @($case,$install,$payload,$temp,$download,"$payload\runtime\node","$install\runtime\node")){[IO.Directory]::CreateDirectory($d)|Out-Null}
 Set-Content -LiteralPath "$case\FIXTURE_ONLY" 'Synthetic helper'
 Stub "$install\SDIS-Collegues.exe" '1.0.73' '';Stub "$payload\SDIS-Collegues.exe" '1.0.74' $behavior
 [IO.File]::WriteAllText("$install\app-version.json",'{"version":"1.0.73"}');[IO.File]::WriteAllText("$payload\app-version.json",'{"version":"1.0.74"}')
 foreach($f in @('configure-background-task.ps1','runtime\node\node.exe','ui-backend.js','update-helper.ps1','recover-update.ps1')){foreach($d in @($install,$payload)){[IO.File]::WriteAllText("$d\$f",'fixture unchanged')}}
 if($RealNode){if(!(Test-Path -LiteralPath $nodeSource -PathType Leaf)){throw 'Fournir le runtime Node public exact via -NodeExe.'};foreach($d in @($install,$payload)){Copy-Item -LiteralPath $nodeSource -Destination "$d\runtime\node\node.exe" -Force;Copy-Item -LiteralPath "$root\update-full-download.js" -Destination "$d\update-full-download.js"}}
 [IO.File]::WriteAllText("$install\agatt-page.js",'removed fixture');[IO.File]::WriteAllText("$payload\sync.js",'added fixture')
 [IO.File]::WriteAllText("$case\user-data.json",'{"fake":"opaque untouched"}')
 $baseZip=Join-Path $case 'base.zip';$targetZip=Join-Path $case 'target.zip';$deltaZip=Join-Path $download 'AssistantPlanning-delta-1.0.73.zip'
 Pack-Canonical $install $baseZip;Pack-Canonical $payload $targetZip
 $builder=& (Join-Path $root 'Build-DeltaPackage.ps1') -BaseZip $baseZip -BaseVersion 1.0.73 -BaseSha256 (Get-UpdateFileHash $baseZip) -TargetZip $targetZip -TargetVersion 1.0.74 -TargetSha256 (Get-UpdateFileHash $targetZip) -OutputPath $deltaZip
 $network=@'
const fs=require("fs"),path=require("path"),https=require("https"),{EventEmitter}=require("events"),{PassThrough}=require("stream");
const fixture=process.env.AP_FALLBACK_FIXTURE;if(!fixture||!fs.existsSync(path.join(fixture,"FIXTURE_ONLY")))throw Error("fixture required");
https.get=(url,options,callback)=>{const req=new EventEmitter();req.destroy=e=>req.emit("error",e);const expected="https://github.com/maxmorice1998-dotcom/Assistant-Planning/releases/download/v1.0.74-transactional/AssistantPlanning-app.zip";queueMicrotask(()=>{if(String(url)!==expected){req.emit("error",Error("forbidden network"));return;}fs.appendFileSync(path.join(fixture,"network-proof"),"full\n");let res;if(process.env.AP_CORRUPT_FULL==="1"){res=new PassThrough();res.statusCode=200;res.headers={"content-length":"3"};callback(res);res.end("bad");return;}const target=path.join(fixture,"target.zip");res=fs.createReadStream(target);res.statusCode=200;res.headers={"content-length":String(fs.statSync(target).size)};callback(res);});return req;};
'@
 [IO.File]::WriteAllText("$case\mock.cjs",$network,[Text.UTF8Encoding]::new($false))
 [pscustomobject]@{case=$case;install=$install;payload=$payload;temp=$temp;package=$deltaZip;sha=(Get-UpdateFileHash $deltaZip);size=(Get-Item -LiteralPath $deltaZip).Length;fullSha=(Get-UpdateFileHash $targetZip);fullSize=(Get-Item -LiteralPath $targetZip).Length;before=@(Get-TreeManifest $install);after=@(Get-TreeManifest $payload);journal="$case\update-recovery.json";lock="$case\update.lock";dataHash=(Get-UpdateFileHash "$case\user-data.json");corrupt=[bool]$CorruptFallback}
}
function Worker($f){
 $args='-NoProfile -NonInteractive -ExecutionPolicy Bypass -File "'+$root+'\update-helper.ps1" -Package "'+$f.package+'" -InstallRoot "'+$f.install+'" -Exe "'+$f.install+'\SDIS-Collegues.exe" -UpdateLock "'+$f.lock+'" -ExpectedVersion 1.0.74 -TempRoot "'+$f.temp+'" -ExpectedSha256 '+$f.sha+' -ExpectedSize '+$f.size+' -DeltaFromVersion 1.0.73 -FullPackageUrl "https://github.com/maxmorice1998-dotcom/Assistant-Planning/releases/download/v1.0.74-transactional/AssistantPlanning-app.zip" -FullPackageSha256 '+$f.fullSha+' -FullPackageSize '+$f.fullSize
 $start=[Diagnostics.ProcessStartInfo]::new($ps,$args);$start.UseShellExecute=$false;$start.CreateNoWindow=$true;$start.WindowStyle=[Diagnostics.ProcessWindowStyle]::Hidden;$start.WorkingDirectory=$f.case
 $start.EnvironmentVariables['SDIS_COLLEAGUES_TEST_DIR']=$f.case;$start.EnvironmentVariables['AP_FALLBACK_FIXTURE']=$f.case;$start.EnvironmentVariables['AP_CORRUPT_FULL']=if($f.corrupt){'1'}else{''};$start.EnvironmentVariables['NODE_OPTIONS']='--require "'+$f.case.Replace('\','/')+'/mock.cjs"'
 $worker=[Diagnostics.Process]::Start($start);[IO.File]::WriteAllText($f.lock,(@{pid=$worker.Id;type='update'}|ConvertTo-Json -Compress))
 try{if(!$worker.WaitForExit(180000)){$worker.Kill();$worker.WaitForExit(5000)|Out-Null;throw 'delta helper timeout'};return $worker.ExitCode}finally{$worker.Dispose()}
}
function Check-Data($f){Assert ((Get-UpdateFileHash "$($f.case)\user-data.json") -eq $f.dataHash) 'user data changed';Assert (!(Test-Path -LiteralPath $f.lock)) 'lock stranded'}
$f=Fixture 'success';$code=Worker $f;Assert ($code -eq 0) 'owner delta update failed';$j=Get-Content -LiteralPath $f.journal -Raw|ConvertFrom-Json
Assert ($j.stage -eq 'completed') 'journal not completed';Assert (Test-TreeManifest $f.install $f.after) 'target mismatch';Assert (Test-TreeManifest $j.backup $f.before) 'backup mismatch';Assert (!(Test-Path -LiteralPath "$($f.case)\network-proof")) 'unexpected fallback';Check-Data $f
'PASS actual owner delta: no separate staging handoff, double health, target/backup exact, no fallback, opaque data'
$f=Fixture 'health-fail' 'if(Environment.CurrentDirectory.EndsWith("installed"))return 8;';$code=Worker $f;$j=Get-Content -LiteralPath $f.journal -Raw|ConvertFrom-Json
Assert ($code -ne 0 -and $j.stage -eq 'recovered' -and $j.restoreAttempted) 'rollback not recovered';Assert (Test-TreeManifest $f.install $f.before) 'rollback old exact tree mismatch';Assert (!(Test-Path -LiteralPath "$($f.case)\network-proof")) 'fallback after mutation forbidden';Check-Data $f
'PASS owner delta postinstall health failure: verified one-time rollback, no network fallback after mutation'
$f=Fixture 'fallback' '' -RealNode;[IO.File]::WriteAllText((Join-Path $f.install 'agatt-page.js'),'concurrent modification');$oldChanged=@(Get-TreeManifest $f.install);$code=Worker $f;Assert ($code -eq 0) 'owner fallback failed';$j=Get-Content -LiteralPath $f.journal -Raw|ConvertFrom-Json
Assert ($j.stage -eq 'completed') 'fallback not completed';Assert (Test-TreeManifest $f.install $f.after) 'fallback target mismatch';Assert (Test-TreeManifest $j.backup $oldChanged) 'concurrent old base not preserved';Assert ((Get-Content -LiteralPath "$($f.case)\network-proof" -Raw).Trim() -ceq 'full') 'fallback requests not exactly one';Check-Data $f
'PASS base mismatch -> verified full download under owner BEFORE transaction; preserved modified old backup; one request'
$f=Fixture 'fallback-corrupt' '' -RealNode -CorruptFallback;[IO.File]::WriteAllText((Join-Path $f.install 'agatt-page.js'),'changed base');$changed=@(Get-TreeManifest $f.install);$code=Worker $f
Assert ($code -ne 0 -and !(Test-Path -LiteralPath $f.journal)) 'corrupt fallback accepted';Assert (Test-TreeManifest $f.install $changed) 'source changed despite corrupt fallback';Check-Data $f
'PASS corrupt full fallback: before replacement, no journal, old exact tree and opaque data retained'
$failed=Get-Content -LiteralPath (Join-Path $f.case 'update-failed.json') -Raw|ConvertFrom-Json
Assert ($failed.stage -eq 'failed-before-replace' -and $failed.expectedVersion -eq '1.0.74' -and $failed.errorCode -eq 'FULL_FALLBACK_FAILED' -and $failed.safeToReopen -and $failed.oldHealthy -and $failed.oldVersion -eq '1.0.73') 'durable failure and safe old health proof missing'
Assert ($failed.oldExeSha256 -eq (Get-UpdateFileHash (Join-Path $f.install 'SDIS-Collegues.exe')) -and $failed.oldManifestSha256 -match '^[A-F0-9]{64}$') 'old health proof invalid'
'PASS durable blocked target and verified old-version reopen proof after impossible fallback'
$f=Fixture 'fallback-old-unhealthy';Stub (Join-Path $f.install 'SDIS-Collegues.exe') '1.0.73' 'return 8;';$changed=@(Get-TreeManifest $f.install);$code=Worker $f
Assert ($code -ne 0 -and !(Test-Path -LiteralPath $f.journal)) 'old unhealthy fallback accepted';Assert (Test-TreeManifest $f.install $changed) 'unhealthy old tree altered';Check-Data $f
$failed=Get-Content -LiteralPath (Join-Path $f.case 'update-failed.json') -Raw|ConvertFrom-Json
Assert ($failed.errorCode -eq 'FULL_FALLBACK_FAILED' -and !$failed.safeToReopen -and !$failed.oldHealthy) 'old unhealthy must never authorize reopen'
'PASS failed old-version health leaves durable block but no reopen proof'
"Fixture only: $testRoot"
