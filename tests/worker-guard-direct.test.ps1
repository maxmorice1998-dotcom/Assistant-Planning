$ErrorActionPreference='Stop'
$root=Split-Path $PSScriptRoot -Parent;if(!(Test-Path -LiteralPath (Join-Path $root 'DEV_ONLY'))){throw 'Isolated worker guard only'}
. (Join-Path $root 'recover-update.ps1') -Library
$fixture=Join-Path $root ('.worker-direct-'+[guid]::NewGuid().ToString('N'));[IO.Directory]::CreateDirectory($fixture)|Out-Null
Set-Content -LiteralPath "$fixture\FIXTURE_ONLY" 'Synthetic helper/recovery locks'
$ps=Join-Path $env:WINDIR 'System32\WindowsPowerShell\v1.0\powershell.exe'
function Assert($cond,[string]$message){if(!$cond){throw $message}}
function Write-Lease($file,$kind){
 $value=if($kind -eq 'malformed'){'{malformed'}else{(@{pid=$(if($kind -eq 'dead'){2147483647}else{$PID});type='sync-worker';date=[DateTime]::UtcNow.ToString('o');nonce=('a'*48)}|ConvertTo-Json -Compress)}
 [IO.File]::WriteAllText($file,$value)
}
foreach($kind in @('live','malformed','dead')){
 $case=Join-Path $fixture ('helper-'+$kind);$install="$case\installed";$temp="$case\updater";foreach($d in @($case,$install,$temp)){[IO.Directory]::CreateDirectory($d)|Out-Null}
 [IO.File]::WriteAllText("$install\SDIS-Collegues.exe",'opaque program test');[IO.File]::WriteAllText("$install\app-version.json",'{"version":"1.0.73"}');[IO.File]::WriteAllText("$case\package.zip",'invalid package')
 $before=@(Get-TreeManifest $install);$lease="$case\sync-worker.lock";Write-Lease $lease $kind;$leaseHash=Get-UpdateFileHash $lease
 $args='-NoProfile -NonInteractive -ExecutionPolicy Bypass -File "'+$root+'\update-helper.ps1" -Package "'+$case+'\package.zip" -InstallRoot "'+$install+'" -Exe "'+$install+'\SDIS-Collegues.exe" -UpdateLock "'+$case+'\update.lock" -ExpectedVersion 1.0.74 -TempRoot "'+$temp+'" -ExpectedSha256 '+('0'*64)+' -ExpectedSize '+(Get-Item -LiteralPath "$case\package.zip").Length
 $psi=[Diagnostics.ProcessStartInfo]::new($ps,$args);$psi.UseShellExecute=$false;$psi.CreateNoWindow=$true;$psi.WorkingDirectory=$case;$psi.EnvironmentVariables['SDIS_COLLEAGUES_TEST_DIR']=$case
 $worker=[Diagnostics.Process]::Start($psi);try{[IO.File]::WriteAllText("$case\update.lock",(@{pid=$worker.Id;type='update'}|ConvertTo-Json -Compress));if(!$worker.WaitForExit(30000)){try{$worker.Kill()}catch{};throw 'helper timeout'};Assert ($worker.ExitCode -ne 0) 'unexpected accepted invalid package'}finally{$worker.Dispose()}
 $progress=Get-Content -LiteralPath "$case\update-progress.json" -Raw|ConvertFrom-Json
 $expected=if($kind -eq 'dead'){'PACKAGE_INTEGRITY'}else{'SYNC_ACTIVE'}
 Assert ($progress.error -eq $expected) "wrong helper guard for $kind : $($progress.error)"
 Assert (Test-TreeManifest $install $before) 'program changed';Assert ((Get-UpdateFileHash $lease) -eq $leaseHash) 'worker lease mutated';Assert (!(Test-Path -LiteralPath "$case\update-recovery.json")) 'journal created before guard';Assert (!(Test-Path -LiteralPath "$case\update.lock")) 'update lock stranded'
 "PASS real helper entry $kind worker: $expected, no mutation or worker deletion"
}
$case=Join-Path $fixture 'restore';$install="$case\installed";$backup=$install+'.backup-'+[guid]::NewGuid().ToString('N');foreach($d in @($case,$install,$backup)){[IO.Directory]::CreateDirectory($d)|Out-Null}
[IO.File]::WriteAllText("$install\program.txt",'new opaque candidate');[IO.File]::WriteAllText("$backup\program.txt",'old verified backup')
$old=@(Get-TreeManifest $backup);$new=@(Get-TreeManifest $install)
$journal="$case\update-recovery.json";$lease="$case\sync-worker.lock"
$state=[ordered]@{schema=2;install=$install;backup=$backup;staging=$install+'.staging-'+[guid]::NewGuid().ToString('N');oldVersion='1.0.73';oldManifest=$old;newManifest=$new;pid=2147483647;pidStart=[DateTime]::UtcNow.AddDays(-1).ToString('o');stage='new-installed';expectedVersion='1.0.74';restoreAttempted=$false;updatedAt=[DateTime]::UtcNow.ToString('o')}
[IO.File]::WriteAllText($journal,($state|ConvertTo-Json -Depth 8 -Compress))
foreach($kind in @('live','malformed','dead')){
 Write-Lease $lease $kind;$leaseHash=Get-UpdateFileHash $lease
 $args='-NoProfile -NonInteractive -ExecutionPolicy Bypass -File "'+$root+'\recover-update.ps1" -InstallRoot "'+$install+'" -Journal "'+$journal+'"'
 $psi=[Diagnostics.ProcessStartInfo]::new($ps,$args);$psi.UseShellExecute=$false;$psi.CreateNoWindow=$true;$psi.WorkingDirectory=$case;$psi.RedirectStandardOutput=$true;$psi.RedirectStandardError=$true;$psi.EnvironmentVariables['SDIS_COLLEAGUES_TEST_DIR']=$case
 $p=[Diagnostics.Process]::Start($psi);try{$out=$p.StandardOutput.ReadToEndAsync();$err=$p.StandardError.ReadToEndAsync();if(!$p.WaitForExit(30000)){try{$p.Kill()}catch{};throw 'recovery timeout'};$code=$p.ExitCode}finally{$p.Dispose()}
 $j=Get-Content -LiteralPath $journal -Raw|ConvertFrom-Json
 if($kind -eq 'dead'){Assert ($code -eq 0 -and $j.stage -eq 'recovered' -and (Test-TreeManifest $install $old)) 'dead worker blocked exact restore'}
 else{Assert ($code -ne 0 -and $j.stage -eq 'new-installed' -and (Test-TreeManifest $install $new) -and (Test-TreeManifest $backup $old)) 'active worker failed to protect recovery'}
 Assert ((Get-UpdateFileHash $lease) -eq $leaseHash) 'recovery changed worker lease'
 "PASS real recovery entry $kind worker: $(if($kind -eq 'dead'){'verified exact restore'}else{'no mutation'}) and worker lease untouched"
}
"Fixture $fixture"
