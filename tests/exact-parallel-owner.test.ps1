param([ValidateSet("success","interrupt")]$Mode="success")
$ErrorActionPreference='Stop'
$r=Split-Path $PSScriptRoot -Parent;if(!(Test-Path "$r\DEV_ONLY")){throw 'isolated only'}
. "$r\recover-update.ps1" -Library
Add-Type -AssemblyName System.IO.Compression.FileSystem
$baseZip='C:\Users\forma\AppData\Local\Assistant-Planning-1.0.79-calendar-dev\release-candidate-1.0.79-verified\AssistantPlanning-app.zip'
$targetZip='C:\Users\forma\AppData\Local\Assistant-Planning-1.0.80-conflict-credentials-dev\release-candidate-1.0.80-verified\AssistantPlanning-app.zip'
$sourceDelta='C:\Users\forma\APbench80\delta.zip'
$baseSha='212ebbf7f0e24f0ad2211afed097039e5571144f3199df71325eb9b7a757f1fe';$targetSha='270834336db7e4f63bbe1f4d1f567c7e6fb49ccc674cb2f93f3503e02de8d309';$sha='846d0baad5b66a215b2dc534814a752a33171e0d8b89c39c17b9c225ea702dbb'
if((Get-UpdateFileHash $baseZip) -ine $baseSha -or (Get-UpdateFileHash $targetZip) -ine $targetSha -or (Get-UpdateFileHash $sourceDelta) -ine $sha){throw 'exact packages required'}
$case="C:\Users\forma\AP81-"+$Mode+'-'+[guid]::NewGuid().ToString('N').Substring(0,8)
$install="$case\installed";$temp="$case\updater";$download="$case\download";$package="$download\delta.zip";$lock="$case\update.lock";$journal="$case\update-recovery.json";$progress="$case\update-progress.json"
New-Item -ItemType Directory -Force -Path $case,$temp,$download,"$case\secrets","$case\profiles"|Out-Null
Set-Content "$case\FIXTURE_ONLY" 'Exact public package isolated'
[IO.Compression.ZipFile]::ExtractToDirectory($baseZip,$install)
Copy-Item -LiteralPath $sourceDelta -Destination $package
$zip=[IO.Compression.ZipFile]::OpenRead($package);try{$reader=[IO.StreamReader]::new($zip.GetEntry('delta-plan.json').Open());try{$plan=$reader.ReadToEnd()|ConvertFrom-Json}finally{$reader.Dispose()}}finally{$zip.Dispose()}
$opaque=@{}
foreach($n in @('colleague-config.json','dendreo-config.json','secrets\google-token.dpapi','profiles\opaque.txt')){[IO.File]::WriteAllText("$case\$n",'SYNTHETIC USER VALUE '+$n);$opaque[$n]=Get-UpdateFileHash "$case\$n"}
$mock='const https=require("https");https.get=()=>{throw Error("All network fallback forbidden in exact-package fixture");};'
[IO.File]::WriteAllText("$case\deny-network.cjs",$mock)
$ps="$env:WINDIR\System32\WindowsPowerShell\v1.0\powershell.exe"
$args='-NoProfile -NonInteractive -ExecutionPolicy Bypass -File "'+$r+'\update-helper.ps1" -Package "'+$package+'" -InstallRoot "'+$install+'" -Exe "'+$install+'\SDIS-Collegues.exe" -UpdateLock "'+$lock+'" -ExpectedVersion 1.0.80 -TempRoot "'+$temp+'" -ExpectedSha256 '+$sha+' -ExpectedSize 971779 -DeltaFromVersion 1.0.79 -FullPackageUrl "https://github.com/maxmorice1998-dotcom/Assistant-Planning/releases/download/v1.0.80-transactional/AssistantPlanning-app.zip" -FullPackageSha256 '+$targetSha+' -FullPackageSize 261337797'
$start=[Diagnostics.ProcessStartInfo]::new($ps,$args);$start.UseShellExecute=$false;$start.CreateNoWindow=$true;$start.WindowStyle=[Diagnostics.ProcessWindowStyle]::Hidden;$start.WorkingDirectory=$case
$start.EnvironmentVariables['SDIS_COLLEAGUES_TEST_DIR']=$case;$start.EnvironmentVariables['NODE_OPTIONS']='--require "'+$case.Replace('\','/')+'/deny-network.cjs"'
$worker=[Diagnostics.Process]::Start($start);[IO.File]::WriteAllText($lock,(@{pid=$worker.Id;type='update'}|ConvertTo-Json -Compress))
function Read-Shared($p){try{$f=[IO.File]::Open($p,[IO.FileMode]::Open,[IO.FileAccess]::Read,([IO.FileShare]::ReadWrite -bor [IO.FileShare]::Delete));try{$rd=[IO.StreamReader]::new($f);try{return $rd.ReadToEnd()|ConvertFrom-Json}finally{$rd.Dispose()}}finally{$f.Dispose()}}catch{return $null}}
$sw=[Diagnostics.Stopwatch]::StartNew();$seenCount=$false;$interrupted=$false;$last='';$lastPercent=-1
try{while(!$worker.HasExited -and $sw.Elapsed.TotalSeconds -lt 600){$p=Read-Shared $progress;if($p){if([int]$p.percent -lt $lastPercent){throw "Progress regressed: $lastPercent to $($p.percent)"};$lastPercent=[int]$p.percent};if($p -and $p.stage -match 'Reconstruction : \d+/\d+ fichiers'){$seenCount=$true
 if($Mode -eq 'interrupt' -and !$interrupted -and $p.percent -gt 1 -and $p.percent -lt 50){$worker.Kill();$worker.WaitForExit(5000)|Out-Null;$interrupted=$true;break}
 };if($p -and $p.stage -ne $last -and ($p.stage -notmatch 'Reconstruction :' -or !$last.StartsWith('Reconstruction :'))){$last=$p.stage;"T+$([Math]::Round($sw.Elapsed.TotalSeconds,2)) s : $($p.stage) $($p.percent)%"};Start-Sleep -Milliseconds 250};if(!$worker.HasExited){$worker.Kill();$worker.WaitForExit(5000)|Out-Null;throw 'fixture timed out'};$code=$worker.ExitCode}finally{if(!$worker.HasExited){$worker.Kill();$worker.WaitForExit(5000)|Out-Null};$worker.Dispose()}
$elapsed=$sw.Elapsed.TotalSeconds
foreach($n in $opaque.Keys){if((Get-UpdateFileHash "$case\$n") -ne $opaque[$n]){throw 'opaque data changed'}}
if(!$seenCount){throw 'real count stage missing'}
if($Mode -eq 'interrupt'){
 if(!$interrupted -or (Test-Path -LiteralPath $journal) -or !(Test-TreeManifest $install $plan.base)){throw 'interruption failed to preserve original exact tree'}
 "PASS exact interrupted reconstruction before transaction: old .79 and opaque user data preserved; fixture $case"
}else{
 if($code -ne 0){throw "new helper failed $code fixture $case"}
 $j=Read-Shared $journal
 if($j.stage -ne 'completed' -or (Test-Path -LiteralPath $lock) -or !(Test-TreeManifest $install $plan.target) -or !(Test-TreeManifest $j.backup $plan.base)){throw 'exact transaction not validated'}
 "PASS candidate updater real exact .79->.80, full old verified backup, actual native health, no fallback, all user data intact; total $([Math]::Round($elapsed,2)) s; fixture $case"
}
