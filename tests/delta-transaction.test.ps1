$ErrorActionPreference='Stop'
$root=Split-Path $PSScriptRoot -Parent
if(!(Test-Path -LiteralPath (Join-Path $root 'DEV_ONLY'))){throw 'Isolated delta test required'}
Add-Type -AssemblyName System.IO.Compression
Add-Type -AssemblyName System.IO.Compression.FileSystem
$testRoot=Join-Path $root ('.delta-transaction-'+[guid]::NewGuid().ToString('N'))
[IO.Directory]::CreateDirectory($testRoot)|Out-Null
Set-Content -LiteralPath (Join-Path $testRoot 'FIXTURE_ONLY') -Value 'Synthetic files only'
$compiler=Join-Path $env:WINDIR 'Microsoft.NET\Framework64\v4.0.30319\csc.exe'
$ps=Join-Path $env:WINDIR 'System32\WindowsPowerShell\v1.0\powershell.exe'
. (Join-Path $root 'recover-update.ps1') -Library
function Assert($cond,[string]$message){if(!$cond){throw $message}}
function Stub($file,$version,$behavior){
 $cs=Join-Path $testRoot 'stub.cs';$code='using System;[assembly:System.Reflection.AssemblyFileVersion("'+$version+'.0")] class App{static int Main(string[] a){if(a.Length!=3||a[0]!="--update-health")return 9;'+$behavior+'Console.WriteLine("AP_HEALTH_OK "+a[1]+" "+a[2]);return 0;}}'
 [IO.File]::WriteAllText($cs,$code);& $compiler /nologo /target:winexe /platform:x64 /out:$file $cs;if($LASTEXITCODE){throw 'stub build failed'}
}
function Pack-Canonical($dir,$zipPath){$zip=[IO.Compression.ZipFile]::Open($zipPath,[IO.Compression.ZipArchiveMode]::Create);try{foreach($file in (Get-ChildItem -LiteralPath $dir -File -Recurse)){$entry=$file.FullName.Substring($dir.Length+1).Replace('\','/');[IO.Compression.ZipFileExtensions]::CreateEntryFromFile($zip,$file.FullName,$entry)|Out-Null}}finally{$zip.Dispose()}}
function Fixture($name,$behavior=''){
 $case=Join-Path $testRoot $name;$install=Join-Path $case 'installed';$payload=Join-Path $case 'payload';$temp=Join-Path $case 'updater';$download=Join-Path $case 'assistant-planning-download-fixture'
 foreach($d in @($case,$install,$payload,$temp,$download,"$payload\runtime\node","$install\runtime\node")){[IO.Directory]::CreateDirectory($d)|Out-Null}
 Stub "$install\SDIS-Collegues.exe" '1.0.72' '';Stub "$payload\SDIS-Collegues.exe" '1.0.73' $behavior
 [IO.File]::WriteAllText("$install\app-version.json",'{"version":"1.0.72"}');[IO.File]::WriteAllText("$payload\app-version.json",'{"version":"1.0.73"}')
 foreach($f in @('configure-background-task.ps1','runtime\node\node.exe','ui-backend.js','update-helper.ps1','recover-update.ps1')){foreach($d in @($install,$payload)){[IO.File]::WriteAllText("$d\$f",'fixture unchanged')}}
 [IO.File]::WriteAllText("$install\agatt-page.js",'removed fixture');[IO.File]::WriteAllText("$payload\sync.js",'added fixture')
 [IO.File]::WriteAllText("$case\user-data.json",'{"fake":"opaque untouched"}')
 $baseZip=Join-Path $case 'base.zip';$targetZip=Join-Path $case 'target.zip';$deltaZip=Join-Path $download 'AssistantPlanning-delta-1.0.72.zip'
 Pack-Canonical $install $baseZip;Pack-Canonical $payload $targetZip
 $builder=& (Join-Path $root 'Build-DeltaPackage.ps1') -BaseZip $baseZip -BaseVersion 1.0.72 -BaseSha256 (Get-UpdateFileHash $baseZip) -TargetZip $targetZip -TargetVersion 1.0.73 -TargetSha256 (Get-UpdateFileHash $targetZip) -OutputPath $deltaZip
 $stage=Join-Path $download 'prepared-stage';$sha=Get-UpdateFileHash $deltaZip;$size=(Get-Item -LiteralPath $deltaZip).Length
 $result=& $ps -NoProfile -ExecutionPolicy Bypass -File (Join-Path $root 'delta-stage.ps1') -Package $deltaZip -InstallRoot $install -Destination $stage -FromVersion 1.0.72 -ToVersion 1.0.73 -ExpectedSha $sha -ExpectedSize $size
 Assert ($LASTEXITCODE -eq 0 -and @($result)[-1] -eq 'DELTA_STAGE_OK') 'materializer CLI failed'
 $before=@(Get-TreeManifest $install);$after=@(Get-TreeManifest $payload);Assert (Test-TreeManifest $stage $after) 'prepared stage does not match target'
 [pscustomobject]@{case=$case;install=$install;payload=$payload;temp=$temp;package=$deltaZip;stage=$stage;sha=$sha;size=$size;before=$before;after=$after;journal="$case\update-recovery.json";lock="$case\update.lock";dataHash=(Get-UpdateFileHash "$case\user-data.json")}
}
function Worker($f){
 $env:SDIS_COLLEAGUES_TEST_DIR=$f.case
 $args='-NoProfile -NonInteractive -ExecutionPolicy Bypass -File "'+$root+'\update-helper.ps1" -Package "'+$f.package+'" -InstallRoot "'+$f.install+'" -Exe "'+$f.install+'\SDIS-Collegues.exe" -UpdateLock "'+$f.lock+'" -ExpectedVersion 1.0.73 -TempRoot "'+$f.temp+'" -ExpectedSha256 '+$f.sha+' -ExpectedSize '+$f.size+' -PreparedStage "'+$f.stage+'" -DeltaFromVersion 1.0.72'
 $start=[Diagnostics.ProcessStartInfo]::new($ps,$args);$start.UseShellExecute=$false;$start.CreateNoWindow=$true;$start.WindowStyle=[Diagnostics.ProcessWindowStyle]::Hidden;$start.WorkingDirectory=$f.case
 $worker=[Diagnostics.Process]::Start($start);[IO.File]::WriteAllText($f.lock,(@{pid=$worker.Id;type='update'}|ConvertTo-Json -Compress))
 try{if(!$worker.WaitForExit(60000)){$worker.Kill();$worker.WaitForExit(5000)|Out-Null;throw 'delta helper timeout'};return $worker.ExitCode}finally{$worker.Dispose()}
}
function Check-Data($f){Assert ((Get-UpdateFileHash "$($f.case)\user-data.json") -eq $f.dataHash) 'user data changed';Assert (!(Test-Path $f.lock)) 'lock stranded'}
try{
 $f=Fixture 'success';$code=Worker $f;Assert ($code -eq 0) 'delta update failed';$j=Get-Content $f.journal -Raw|ConvertFrom-Json
 Assert ($j.stage -eq 'completed') 'journal not completed';Assert (Test-TreeManifest $f.install $f.after) 'target mismatch';Assert (Test-TreeManifest $j.backup $f.before) 'backup mismatch';Check-Data $f
 'PASS delta actual helper: double health, exact target, old backup, opaque data, journal completed'
 $f=Fixture 'tampered-stage';[IO.File]::WriteAllText((Join-Path $f.stage 'sync.js'),'tampered');$code=Worker $f
 Assert ($code -ne 0 -and !(Test-Path $f.journal)) 'tampered stage should refuse before replacement';Assert (Test-TreeManifest $f.install $f.before) 'source mutated';Check-Data $f
 'PASS tampered stage after preflight: independent helper check blocks before replacement'
 $f=Fixture 'changed-base';[IO.File]::WriteAllText((Join-Path $f.install 'agatt-page.js'),'concurrent modification');$newBase=@(Get-TreeManifest $f.install);$code=Worker $f
 Assert ($code -ne 0 -and !(Test-Path $f.journal)) 'changed base should refuse before replacement';Assert (Test-TreeManifest $f.install $newBase) 'source concurrent change overwritten';Check-Data $f
 'PASS changed base after preflight: no mutation, concurrent file preserved'
 $f=Fixture 'health-fail' 'if(Environment.CurrentDirectory.EndsWith("installed"))return 8;';$code=Worker $f;$j=Get-Content $f.journal -Raw|ConvertFrom-Json
 Assert ($code -ne 0 -and $j.stage -eq 'recovered' -and $j.restoreAttempted) 'rollback not recovered';Assert (Test-TreeManifest $f.install $f.before) 'rollback old exact tree mismatch';Check-Data $f
 'PASS postinstall health failure: verified one-time rollback to exact old tree'
}finally{Remove-Item Env:\SDIS_COLLEAGUES_TEST_DIR -ErrorAction SilentlyContinue}
"Fixture only: $testRoot"
