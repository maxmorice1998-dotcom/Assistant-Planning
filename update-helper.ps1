param(
 [Parameter(Mandatory=$true)][string]$Package,[Parameter(Mandatory=$true)][string]$InstallRoot,[Parameter(Mandatory=$true)][string]$Exe,
 [Parameter(Mandatory=$true)][string]$UpdateLock,[Parameter(Mandatory=$true)][string]$ExpectedVersion,[Parameter(Mandatory=$true)][string]$TempRoot,
 [Parameter(Mandatory=$true)][string]$ExpectedSha256,[Parameter(Mandatory=$true)][long]$ExpectedSize,[string]$PreparedStage,[string]$DeltaFromVersion,[string]$FullPackageUrl,[string]$FullPackageSha256,[long]$FullPackageSize
)
$ErrorActionPreference='Stop'
. (Join-Path $PSScriptRoot 'recover-update.ps1') -Library
$dataRoot=if($env:SDIS_COLLEAGUES_TEST_DIR){[IO.Path]::GetFullPath($env:SDIS_COLLEAGUES_TEST_DIR).TrimEnd('\')}else{Join-Path $env:LOCALAPPDATA 'SDIS-Bot-Collegues'}
$install=Get-UpdateRoot $InstallRoot $dataRoot
$log=Join-Path $dataRoot 'assistant-planning.log';$journal=Join-Path $dataRoot 'update-recovery.json';$progress=Join-Path $dataRoot 'update-progress.json'
$backup=$install+'.backup-'+[guid]::NewGuid().ToString('N');$stage=$install+'.staging-'+[guid]::NewGuid().ToString('N')
$temp=[IO.Path]::GetFullPath($TempRoot).TrimEnd('\');$packageFull=[IO.Path]::GetFullPath($Package);$originalPackageFull=$packageFull
if([IO.Path]::GetFullPath($Exe) -ne (Join-Path $install 'SDIS-Collegues.exe') -or [IO.Path]::GetFullPath($UpdateLock) -ne (Join-Path $dataRoot 'update.lock')){throw 'Chemins de mise a jour incorrects.'}
if($temp -eq [IO.Path]::GetPathRoot($temp).TrimEnd('\') -or $temp.StartsWith($install+'\',[StringComparison]::OrdinalIgnoreCase) -or $install.StartsWith($temp+'\',[StringComparison]::OrdinalIgnoreCase)){throw 'Dossier temporaire incorrect.'}
if($env:SDIS_COLLEAGUES_TEST_DIR){if(!$temp.StartsWith($dataRoot+'\',[StringComparison]::OrdinalIgnoreCase) -or !$packageFull.StartsWith($dataRoot+'\',[StringComparison]::OrdinalIgnoreCase)){throw 'Test hors espace isole.'}}else{if(!(Split-Path $temp -Leaf).StartsWith('assistant-planning-updater-') -or !(Split-Path (Split-Path $packageFull -Parent) -Leaf).StartsWith('assistant-planning-download-')){throw 'Dossier temporaire non reconnu.'}}
function Log([string]$result,[string]$message){try{Add-Content -LiteralPath $log -Value ('['+(Get-Date).ToString('HH:mm:ss')+'] [UPDATE] '+$result+' - '+$message) -Encoding UTF8}catch{}}
function Progress([string]$step,[int]$percent,[string]$errorCode=''){try{Write-AtomicJson $progress ([ordered]@{stage=$step;percent=$percent;version=$ExpectedVersion;updatedAt=(Get-Date).ToUniversalTime().ToString('o');error=$errorCode})}catch{}}
function OwnsLock(){try{$meta=Get-Content -LiteralPath $UpdateLock -Raw|ConvertFrom-Json;return $meta.pid -eq $PID -and $meta.type -eq 'update'}catch{return $false}}
function SyncActive(){return (Test-SyncLeaseActive $dataRoot)}
function Expand-Verified([string]$zip,[string]$destination){
 Add-Type -AssemblyName System.IO.Compression.FileSystem
 $archive=[IO.Compression.ZipFile]::OpenRead($zip);$paths=@{};$root=[IO.Path]::GetFullPath($destination).TrimEnd('\')+'\'
 try{
  $total=0L;foreach($e in $archive.Entries){if(!$e.Name){continue}; $relative=$e.FullName.Replace("/","\");if($relative -match '(^|\\)(\.{1,2}|CON|PRN|AUX|NUL|COM[1-9]|LPT[1-9])(\.|\\|$)|[:*?"<>|]|[ .](\\|$)' -or $relative.StartsWith("\")){throw "PACKAGE_PATH"};$target=[IO.Path]::GetFullPath((Join-Path $destination $relative));if(!$target.StartsWith($root,[StringComparison]::OrdinalIgnoreCase) -or $paths.ContainsKey($target)){throw 'PACKAGE_PATH'};if($target.Length -gt 250){throw 'PACKAGE_PATH_TOO_LONG'};$paths[$target]=$true;$total+=$e.Length;if($total -gt 3GB){throw 'PACKAGE_TOO_LARGE'}}
  $drive=[IO.DriveInfo]::new([IO.Path]::GetPathRoot($destination));$required=$total+128MB
  if(($env:SDIS_AUDIT_UPDATE_NO_SPACE -eq '1' -and $env:SDIS_COLLEAGUES_TEST_DIR) -or $drive.AvailableFreeSpace -lt $required){throw 'DISK_SPACE'}
  New-Item -ItemType Directory -Path $destination|Out-Null
  $done=0L;$last=0
  foreach($entry in $archive.Entries){if(!$entry.Name){continue};$target=[IO.Path]::GetFullPath((Join-Path $destination ($entry.FullName.Replace('/','\'))));[IO.Directory]::CreateDirectory([IO.Path]::GetDirectoryName($target))|Out-Null;$input=$entry.Open();$output=[IO.File]::Open($target,[IO.FileMode]::CreateNew,[IO.FileAccess]::Write,[IO.FileShare]::None);try{$input.CopyTo($output);$output.Flush($true)}finally{$output.Dispose();$input.Dispose()};$done+=$entry.Length;$pct=if($total -gt 0){[int]($done*75/$total)}else{0};if($pct -gt $last){Progress 'Extraction des composants' $pct;$last=$pct}}
 }finally{$archive.Dispose()}
}

function Remove-PartialDelta([string]$Path) {
 # Only a generated sibling staging directory, never program, data or backup.
 try{
  $full=[IO.Path]::GetFullPath($Path)
  if($full -ne $Path -or $full -notmatch ('^'+[regex]::Escape($install)+'\.staging-[0-9a-f]{32}$') -or !(Test-Path -LiteralPath $full -PathType Container)){return}
  $todo=New-Object 'System.Collections.Generic.Stack[string]';$todo.Push($full)
  while($todo.Count){$dir=$todo.Pop();if([IO.File]::GetAttributes($dir) -band [IO.FileAttributes]::ReparsePoint){return};foreach($entry in [IO.Directory]::EnumerateFileSystemEntries($dir)){$attrs=[IO.File]::GetAttributes($entry);if($attrs -band [IO.FileAttributes]::ReparsePoint){return};if($attrs -band [IO.FileAttributes]::Directory){$todo.Push($entry)}}}
  Remove-Item -LiteralPath $full -Recurse -Force -ErrorAction Stop
 }catch{Log 'AVERTISSEMENT' 'Candidat différentiel incomplet conservé dans dossier de staging.'}
}
function Invoke-FullFallback([string]$Url,[string]$Sha,[long]$Size) {
 if($Url -ne ('https://github.com/maxmorice1998-dotcom/Assistant-Planning/releases/download/v'+$ExpectedVersion+'-transactional/AssistantPlanning-app.zip') -or $Sha -notmatch '^[a-fA-F0-9]{64}$' -or $Size -le 0 -or $Size -gt 1GB){throw 'MANIFEST_INVALID'}
 if(SyncActive -or !(OwnsLock)){throw 'SYNC_ACTIVE'}
 $parent=Split-Path $packageFull -Parent
 $full=[IO.Path]::GetFullPath((Join-Path $parent 'AssistantPlanning-app.zip'))
 if((Split-Path $full -Parent) -ne $parent -or !(Split-Path $parent -Leaf).StartsWith('assistant-planning-download-') -or (Test-Path -LiteralPath $full)){throw 'FULL_FALLBACK_FAILED'}
 $node=Join-Path $install 'runtime\node\node.exe';$script=Join-Path $install 'update-full-download.js'
 if(!(Test-Path -LiteralPath $node -PathType Leaf) -or !(Test-Path -LiteralPath $script -PathType Leaf)){throw 'FULL_FALLBACK_FAILED'}
 Progress 'Téléchargement complet nécessaire' 0
 $arguments=('"'+$script+'" "'+$ExpectedVersion+'" "'+$Url+'" "'+$Sha+'" "'+$Size+'" "'+$full+'"')
 $psi=[Diagnostics.ProcessStartInfo]::new($node,$arguments);$psi.WorkingDirectory=$install;$psi.UseShellExecute=$false;$psi.CreateNoWindow=$true;$psi.WindowStyle=[Diagnostics.ProcessWindowStyle]::Hidden;$psi.RedirectStandardOutput=$true;$psi.RedirectStandardError=$true
 $process=[Diagnostics.Process]::Start($psi)
 try{
  $err=$process.StandardError.ReadToEndAsync();$read=$process.StandardOutput.ReadLineAsync();$deadline=(Get-Date).AddMinutes(10);$ack=$false
  while((Get-Date) -lt $deadline){
   if($read.Wait(250)){
    $line=$read.Result;if($null -eq $line){break}
    if($line -match '^AP_FULL_PROGRESS (\d{1,3})$' -and [int]$Matches[1] -le 100){Progress 'Téléchargement complet nécessaire' ([int]$Matches[1])}
    elseif($line -ceq 'AP_FULL_DOWNLOAD_OK'){$ack=$true}
    $read=$process.StandardOutput.ReadLineAsync()
   }
  }
  if(!$process.WaitForExit(5000)){try{$process.Kill();$process.WaitForExit(5000)|Out-Null}catch{};throw 'FULL_FALLBACK_FAILED'}
  if(!$ack -or $process.ExitCode -ne 0){throw 'FULL_FALLBACK_FAILED'}
 }finally{$process.Dispose()}
 if(!(Test-Path -LiteralPath $full -PathType Leaf) -or (Get-Item -LiteralPath $full).Length -ne $Size -or (Get-UpdateFileHash $full) -ne $Sha){throw 'PACKAGE_INTEGRITY'}
 if(SyncActive -or !(OwnsLock)){throw 'SYNC_ACTIVE'}
 return $full
}
function Start-Health([string]$Path,[string]$Version){
 $token=[guid]::NewGuid().ToString('N');$psi=[Diagnostics.ProcessStartInfo]::new($Path,('--update-health '+$Version+' '+$token));$psi.WorkingDirectory=Split-Path $Path -Parent;$psi.UseShellExecute=$false;$psi.CreateNoWindow=$true;$psi.WindowStyle=[Diagnostics.ProcessWindowStyle]::Hidden;$psi.RedirectStandardOutput=$true;$psi.RedirectStandardError=$true
 $proc=[Diagnostics.Process]::Start($psi);try{$out=$proc.StandardOutput.ReadToEndAsync();$err=$proc.StandardError.ReadToEndAsync(); $timeout=45000;if($env:SDIS_COLLEAGUES_TEST_DIR -and $env:SDIS_AUDIT_UPDATE_HEALTH_TIMEOUT_MS -match "^\d+$"){$timeout=[Math]::Max(500,[Math]::Min(45000,[int]$env:SDIS_AUDIT_UPDATE_HEALTH_TIMEOUT_MS))};if(!$proc.WaitForExit($timeout)){try{$proc.Kill();$proc.WaitForExit(5000)|Out-Null}catch{};throw 'HEALTH_TIMEOUT'};if($proc.ExitCode -ne 0 -or $out.Result.Trim() -ne ('AP_HEALTH_OK '+$Version+' '+$token)){throw 'HEALTH_FAILED'}}finally{$proc.Dispose()}
}

function New-FailureRecord([string]$Code) {
 $record=[ordered]@{schema=2;install=$install;expectedVersion=$ExpectedVersion;pid=$PID;stage='failed-before-replace';errorCode=$Code;safeToReopen=$false;updatedAt=(Get-Date).ToUniversalTime().ToString('o')}
 if($Code -eq 'FULL_FALLBACK_FAILED' -and (OwnsLock) -and !(SyncActive)){
  try{
   # No state/rename has occurred. Verify the currently installed old tree
   # remains stable through an actual old-version health check.
   $oldInfo=Get-Content -LiteralPath (Join-Path $install 'app-version.json') -Raw|ConvertFrom-Json
   $v=[string]$oldInfo.version
   if($v -notmatch '^\d+\.\d+\.\d+$' -or [version]$v -ge [version]$ExpectedVersion -or (Get-Item -LiteralPath $Exe).VersionInfo.FileVersion -ne ($v+'.0')){throw 'OLD_VERSION'}
   $manifest=@(Get-TreeManifest $install)
   Start-Health $Exe $v
   if(!(Test-TreeManifest $install $manifest) -or !(OwnsLock) -or (SyncActive)){throw 'OLD_HEALTH_AMBIGUOUS'}
   $manifestSha=[Security.Cryptography.SHA256]::Create()
   try{$digest=[BitConverter]::ToString($manifestSha.ComputeHash([Text.Encoding]::UTF8.GetBytes(($manifest|ConvertTo-Json -Depth 6 -Compress)))).Replace('-','')}finally{$manifestSha.Dispose()}
   $record['oldVersion']=$v;$record['oldExeSha256']=Get-UpdateFileHash $Exe;$record['oldManifestSha256']=$digest
   $record['oldHealthy']=$true;$record['proofAt']=(Get-Date).ToUniversalTime().ToString('o');$record['safeToReopen']=$true
  }catch{Log 'AVERTISSEMENT' 'Réouverture de la version précédente non prouvée. Aucune relance.'}
 }
 $record['updatedAt']=(Get-Date).ToUniversalTime().ToString('o')
 return $record
}
function Wait-Closed(){ $until=(Get-Date).AddSeconds(30);$notified=$false;$start=Get-Date;while((Get-Date) -lt $until){if(!(Test-UpdateProcess $install)){return};if(!$notified -and ((Get-Date)-$start).TotalSeconds -ge 2){Progress 'Fermeture de la version précédente. Fermez les fenêtres AGATT ou Dendreo encore ouvertes.' 0;$notified=$true};Start-Sleep -Milliseconds 250};throw 'FILES_BUSY'}
$mutex=New-Object Threading.Mutex($false,'Local\AssistantPlanning.UpdateTransaction');$owned=$false;$state=$null;$errorCode='UPDATE_FAILED';$ok=$false
try{
 try{$owned=$mutex.WaitOne(0)}catch [Threading.AbandonedMutexException]{$owned=$true}
 if(!$owned){throw 'UPDATE_CONCURRENT'}
 $until=(Get-Date).AddSeconds(6);while(!(OwnsLock) -and (Get-Date) -lt $until){Start-Sleep -Milliseconds 100};if(!(OwnsLock)){throw 'UPDATE_LOCK'}
 if(SyncActive){throw 'SYNC_ACTIVE'}
 if(Test-Path -LiteralPath $journal){try{$prior=Get-Content -LiteralPath $journal -Raw|ConvertFrom-Json}catch{throw "RECOVERY_REQUIRED"};if($prior.stage -notin @('completed','recovered','failed-before-replace')){throw 'RECOVERY_REQUIRED'}}
 if($ExpectedVersion -notmatch '^\d+\.\d+\.\d+$' -or $ExpectedSha256 -notmatch '^[a-fA-F0-9]{64}$' -or $ExpectedSize -le 0 -or $ExpectedSize -gt 1GB){throw 'MANIFEST_INVALID'}
 if(!(Test-Path -LiteralPath $Package -PathType Leaf) -or (Get-Item -LiteralPath $Package).Length -ne $ExpectedSize -or (Get-UpdateFileHash $Package) -ne $ExpectedSha256){throw 'PACKAGE_INTEGRITY'}
 $deltaPlan=$null
 if($DeltaFromVersion -and !$PreparedStage){
  if($DeltaFromVersion -notmatch '^\d+\.\d+\.\d+$' -or [version]$DeltaFromVersion -ge [version]$ExpectedVersion){throw 'MANIFEST_INVALID'}
  if($FullPackageUrl -ne ('https://github.com/maxmorice1998-dotcom/Assistant-Planning/releases/download/v'+$ExpectedVersion+'-transactional/AssistantPlanning-app.zip') -or $FullPackageSha256 -notmatch '^[a-fA-F0-9]{64}$' -or $FullPackageSize -le 0 -or $FullPackageSize -gt 1GB){throw 'MANIFEST_INVALID'}
  . (Join-Path $PSScriptRoot 'delta-stage.ps1') -Package $Package -InstallRoot $install -Destination $stage -FromVersion $DeltaFromVersion -ToVersion $ExpectedVersion -ExpectedSha $ExpectedSha256 -ExpectedSize $ExpectedSize -Library
  # The owner of the actual transaction reconstructs the complete tree only
  # after the old program has closed. No mutable staging handoff between processes.
  Wait-Closed;if(SyncActive -or !(OwnsLock)){throw 'SYNC_ACTIVE'}
  try{
   Progress 'Reconstruction et contrôle de la version complète' 1
   $archive=[IO.Compression.ZipFile]::OpenRead($packageFull);try{$deltaPlan=Read-DeltaPlan $archive $DeltaFromVersion $ExpectedVersion}finally{$archive.Dispose()}
   Build-DeltaStage $Package $install $stage $DeltaFromVersion $ExpectedVersion $ExpectedSha256 $ExpectedSize -DetailedProgressCallback {param($pct,$files,$fileCount,$bytes,$totalBytes) $label=("Reconstruction : {0}/{1} fichiers ({2:0.0}/{3:0.0} Mo)" -f $files,$fileCount,($bytes/1MB),($totalBytes/1MB)); Progress $label (Get-DeltaInstallationProgress $files $fileCount $bytes $totalBytes)}
   Progress 'Version reconstruite et vérifiée' 75
  }catch{
   # This branch is strictly before health, journal creation or replacement.
   # Use a distinct verified full package; no weakened integrity/restore rules.
   $deltaPlan=$null;Log 'AVERTISSEMENT' 'Delta non validé, téléchargement complet avant toute bascule.'
   Remove-PartialDelta $stage
   $stage=$install+'.staging-'+[guid]::NewGuid().ToString('N')
   $packageFull=Invoke-FullFallback $FullPackageUrl $FullPackageSha256 $FullPackageSize
   Progress 'Package complet vérifié' 1;Expand-Verified $packageFull $stage
  }
 }elseif($PreparedStage){
  . (Join-Path $PSScriptRoot 'delta-stage.ps1') -Package $Package -InstallRoot $install -Destination $PreparedStage -FromVersion $DeltaFromVersion -ToVersion $ExpectedVersion -ExpectedSha $ExpectedSha256 -ExpectedSize $ExpectedSize -Library
  $prepared=[IO.Path]::GetFullPath($PreparedStage).TrimEnd('\')
  if($prepared -ne (Join-Path (Split-Path $packageFull -Parent) 'prepared-stage') -or [IO.Path]::GetPathRoot($prepared) -ne [IO.Path]::GetPathRoot($install)){throw 'PACKAGE_PATH'}
  $archive=[IO.Compression.ZipFile]::OpenRead($packageFull);try{$deltaPlan=Read-DeltaPlan $archive $DeltaFromVersion $ExpectedVersion}finally{$archive.Dispose()}
  if(!(Test-TreeManifest $prepared @($deltaPlan.plan.target))){throw 'PACKAGE_INTEGRITY'}
  Progress 'Version reconstruite et vérifiée' 75
  [IO.Directory]::Move($prepared,$stage)
 }else{Progress 'Package vérifié' 1;Expand-Verified $Package $stage}
 foreach($required in @('SDIS-Collegues.exe','app-version.json','configure-background-task.ps1','runtime\node\node.exe','ui-backend.js','update-helper.ps1','recover-update.ps1')){if(!(Test-Path -LiteralPath (Join-Path $stage $required) -PathType Leaf)){throw 'PACKAGE_INCOMPLETE'}}
 $candidate=Get-Content -LiteralPath (Join-Path $stage 'app-version.json') -Raw|ConvertFrom-Json;if([string]$candidate.version -ne $ExpectedVersion){throw 'VERSION_MISMATCH'}
 $versionInfo=(Get-Item -LiteralPath (Join-Path $stage 'SDIS-Collegues.exe')).VersionInfo.FileVersion;if($versionInfo -ne ($ExpectedVersion+'.0')){throw 'VERSION_MISMATCH'}
 Progress 'Contrôle du démarrage avant remplacement' 77;Start-Health (Join-Path $stage 'SDIS-Collegues.exe') $ExpectedVersion
 Wait-Closed;if(SyncActive -or !(OwnsLock)){throw 'SYNC_ACTIVE'}
 # Le dossier de donnees personnelles est externe. On ne deplace que le programme.
 $old=Get-Content -LiteralPath (Join-Path $install 'app-version.json') -Raw|ConvertFrom-Json;foreach($private in @("profiles","secrets","logs","google-token.json","google-calendar.json","colleague-config.json","dendreo-config.json","alert.json")){if(Test-Path -LiteralPath (Join-Path $install $private)){throw "LEGACY_LOCAL_DATA"}}
 if([version]$ExpectedVersion -le [version]$old.version){throw 'VERSION_NOT_NEWER'}
 Progress 'Vérification des fichiers et préparation de la sauvegarde (plusieurs minutes possibles)' 80
 $oldManifest=@(Get-TreeManifest $install);$newManifest=@(Get-TreeManifest $stage)
 if($deltaPlan){
  function Match-DeltaSet($actual,$expected){if(@($actual).Count -ne $expected.Count){return $false};foreach($a in @($actual)){$e=$expected[[string]$a.path];if(!$e -or $a.path -cne $e.path -or [long]$a.size -ne [long]$e.size -or $a.sha256 -ne $e.sha256){return $false}};return $true}
  if([string]$old.version -cne $DeltaFromVersion -or !(Match-DeltaSet $oldManifest $deltaPlan.base) -or !(Match-DeltaSet $newManifest $deltaPlan.target)){throw 'PACKAGE_INTEGRITY'}
 }
 Copy-Item -LiteralPath (Join-Path $PSScriptRoot 'recover-update.ps1') -Destination (Join-Path $dataRoot 'recover-update.ps1') -Force
 $state=[ordered]@{schema=2;install=$install;backup=$backup;staging=$stage;oldVersion=[string]$old.version;oldManifest=$oldManifest;newManifest=$newManifest;pid=$PID;pidStart=(Get-Process -Id $PID).StartTime.ToUniversalTime().ToString("o");stage='prepared';expectedVersion=$ExpectedVersion;restoreAttempted=$false;updatedAt=(Get-Date).ToUniversalTime().ToString('o')}
 Set-TransactionStage $state $journal 'prepared';Invoke-IsolatedCheckpoint $install $dataRoot 'prepared'
 [IO.Directory]::Move($install,$backup);Set-TransactionStage $state $journal 'old-moved';Invoke-IsolatedCheckpoint $install $dataRoot 'old-moved'
 if(!(Test-TreeManifest $backup $oldManifest)){throw 'BACKUP_INTEGRITY'}
 Progress 'Sauvegarde vérifiée' 87
 [IO.Directory]::Move($stage,$install);Set-TransactionStage $state $journal 'new-installed';Invoke-IsolatedCheckpoint $install $dataRoot 'new-installed'
 if(!(Test-TreeManifest $install $newManifest)){throw 'INSTALL_INTEGRITY'}
 Progress 'Contrôle du démarrage installé' 94;Start-Health (Join-Path $install 'SDIS-Collegues.exe') $ExpectedVersion
 Set-TransactionStage $state $journal 'health-verified';Invoke-IsolatedCheckpoint $install $dataRoot 'health-verified'
 Set-TransactionStage $state $journal 'completed';Progress 'Mise à jour validée. Vous pouvez ouvrir Assistant Planning.' 100
 Log 'OK' ('version '+$ExpectedVersion+' validee par sonde locale; sauvegarde precedente conservee');$ok=$true
}catch{
 $known=@('UPDATE_CONCURRENT','UPDATE_LOCK','SYNC_ACTIVE','RECOVERY_REQUIRED','MANIFEST_INVALID','PACKAGE_INTEGRITY','PACKAGE_PATH','PACKAGE_PATH_TOO_LONG','PACKAGE_TOO_LARGE','DISK_SPACE','PACKAGE_INCOMPLETE','VERSION_MISMATCH','HEALTH_TIMEOUT','HEALTH_FAILED','FILES_BUSY','VERSION_NOT_NEWER','LEGACY_LOCAL_DATA','BACKUP_INTEGRITY','INSTALL_INTEGRITY','FULL_FALLBACK_FAILED')
 if($_.Exception.Message -in $known){$errorCode=$_.Exception.Message}
 Log 'ERREUR' $errorCode
 if($state){try{Invoke-VerifiedRestore $state $install $journal $dataRoot -Automatic;Log 'OK' 'ancienne version restauree et verifiee';Progress 'Mise à jour reportée. Ancienne version conservée.' 0 $errorCode}catch{try{Set-TransactionStage $state $journal 'manual-required'}catch{};Log 'ERREUR' 'RECUPERATION_MANUELLE_REQUISE';Progress 'Restauration manuelle requise. Ne supprimez aucun dossier de sauvegarde.' 0 'RECOVERY_REQUIRED'}}
 else{if($owned -and (OwnsLock) -and $errorCode -in @('PACKAGE_INTEGRITY','PACKAGE_PATH','PACKAGE_PATH_TOO_LONG','PACKAGE_TOO_LARGE','DISK_SPACE','PACKAGE_INCOMPLETE','VERSION_MISMATCH','HEALTH_TIMEOUT','HEALTH_FAILED','LEGACY_LOCAL_DATA','FULL_FALLBACK_FAILED')){try{Write-AtomicJson (Join-Path $dataRoot "update-failed.json") (New-FailureRecord $errorCode)}catch{}};if($errorCode -eq 'FILES_BUSY'){Progress 'Des fenêtres sont encore ouvertes. Fermez AGATT ou Dendreo, puis rouvrez Assistant Planning. Version actuelle conservée.' 0 $errorCode}else{Progress 'Mise à jour reportée avant remplacement. Version actuelle conservée.' 0 $errorCode}}
}finally{
 if($owned -and (OwnsLock)){Remove-Item -LiteralPath $UpdateLock -Force -ErrorAction SilentlyContinue}
 if($owned){$mutex.ReleaseMutex()};$mutex.Dispose()
 # Aucun dossier de sauvegarde ou de candidat interrompu supprime automatiquement.
 if($ok -or !$state){try{Set-Location -LiteralPath $env:TEMP;[Environment]::CurrentDirectory=$env:TEMP;if(Test-Path -LiteralPath $stage){if($stage -match ('^'+[regex]::Escape($install)+'\.staging-[0-9a-f]{32}$')){Remove-Item -LiteralPath $stage -Recurse -Force -ErrorAction SilentlyContinue}}}catch{}}
}
if(!$env:SDIS_COLLEAGUES_TEST_DIR -and $originalPackageFull -ne $packageFull){try{$originalDir=Split-Path $originalPackageFull -Parent;if($originalDir -eq (Split-Path $packageFull -Parent) -and (Split-Path $originalDir -Leaf).StartsWith('assistant-planning-download-') -and (Split-Path $originalPackageFull -Leaf) -match '^AssistantPlanning-delta-\d+\.\d+\.\d+\.zip$'){Remove-Item -LiteralPath $originalPackageFull -Force -ErrorAction SilentlyContinue}}catch{}}
if(!$env:SDIS_COLLEAGUES_TEST_DIR){try{$downloadDir=Split-Path $packageFull -Parent;if((Split-Path $downloadDir -Leaf).StartsWith("assistant-planning-download-") -and ((Split-Path $packageFull -Leaf) -eq "AssistantPlanning-app.zip" -or ($DeltaFromVersion -and (Split-Path $packageFull -Leaf) -match '^AssistantPlanning-delta-\d+\.\d+\.\d+\.zip$'))){Remove-Item -LiteralPath $packageFull -Force -ErrorAction SilentlyContinue;if(!(Get-ChildItem -LiteralPath $downloadDir -Force)){Remove-Item -LiteralPath $downloadDir -Force -ErrorAction SilentlyContinue}}}catch{}}
if($ok -and !$env:SDIS_COLLEAGUES_TEST_DIR){try{$canonical=Join-Path ([Environment]::GetFolderPath('LocalApplicationData')) 'Assistant Planning';if($install -eq $canonical -and (Test-Path -LiteralPath (Join-Path $install 'register-uninstall.ps1'))){& (Join-Path $install 'register-uninstall.ps1') -InstallRoot $install;Log 'OK' 'declaration de desinstallation verifiee'}}catch{Log 'AVERTISSEMENT' 'Declaration Windows reportee, nouvelle tentative au prochain demarrage'}}
if(!$ok){exit 1}
exit 0
