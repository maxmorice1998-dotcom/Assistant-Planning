param([Alias("InstallRoot")][string]$RestoreRoot,[Alias("Journal")][string]$RestoreJournal,[switch]$Library)
$ErrorActionPreference='Stop'
# Use known Windows PowerShell modules, not arbitrary modules inherited from another shell.
foreach($module in @('Microsoft.PowerShell.Utility','Microsoft.PowerShell.Management','CimCmdlets')){
 $manifest=Join-Path $PSHOME ('Modules\'+$module+'\'+$module+'.psd1')
 if(Test-Path -LiteralPath $manifest){Import-Module -Name $manifest -ErrorAction Stop}
}
function Get-UpdateFileHash([string]$Path){
 $sha=[Security.Cryptography.SHA256]::Create();$stream=[IO.File]::OpenRead($Path)
 try{[BitConverter]::ToString($sha.ComputeHash($stream)).Replace('-','')}finally{$stream.Dispose();$sha.Dispose()}
}
function Get-AtomicJsonHash([string]$Path){
 $sha=[Security.Cryptography.SHA256]::Create();$stream=[IO.File]::Open($Path,[IO.FileMode]::Open,[IO.FileAccess]::Read,([IO.FileShare]::ReadWrite -bor [IO.FileShare]::Delete))
 try{[BitConverter]::ToString($sha.ComputeHash($stream)).Replace('-','')}finally{$stream.Dispose();$sha.Dispose()}
}
function Is-TransientReplaceError($ErrorRecord){
 $exception=$ErrorRecord.Exception
 while($exception){
  # Win32 ERROR_SHARING_VIOLATION, ERROR_LOCK_VIOLATION and
  # ERROR_UNABLE_TO_REMOVE_REPLACED (observed during atomic File.Replace).
  # No retry for access denied, disk full, or other unknown failures.
  $code=[int64]$exception.HResult -band 0xffff
  if($code -in @(32,33,1175)){return $true}
  $exception=$exception.InnerException
 }
 return $false
}
function Write-AtomicJson([string]$Path,$Object){
 $tmp=$Path+'.tmp-'+$PID+'-'+[guid]::NewGuid().ToString('N')
 $bytes=[Text.UTF8Encoding]::new($false).GetBytes(($Object|ConvertTo-Json -Depth 8 -Compress))
 $stream=[IO.File]::Open($tmp,[IO.FileMode]::CreateNew,[IO.FileAccess]::Write,[IO.FileShare]::None)
 try{$stream.Write($bytes,0,$bytes.Length);$stream.Flush($true)}finally{$stream.Dispose()}
 if(!(Test-Path -LiteralPath $Path)){[IO.File]::Move($tmp,$Path);return}
 # Transaction owns the journal; ensure a transient replacement error cannot
 # make a retry overwrite changed content or recreate an ambiguous missing file.
 $prior=Get-AtomicJsonHash $Path;$wanted=Get-AtomicJsonHash $tmp;$backup=$Path+'.previous'
 for($attempt=0;$attempt -lt 12;$attempt++){
  if($attempt -gt 0){
   try{
    if(!(Test-Path -LiteralPath $Path -PathType Leaf)){throw 'ATOMIC_JOURNAL_AMBIGUOUS'}
    $current=Get-AtomicJsonHash $Path
    if($current -eq $wanted -and $wanted -ne $prior){
     # File.Replace may have succeeded despite a reported error; accept only
     # if both the new document and exact prior backup are proven.
     if((Test-Path -LiteralPath $backup -PathType Leaf) -and (Get-AtomicJsonHash $backup) -eq $prior){return}
     throw 'ATOMIC_JOURNAL_AMBIGUOUS'
    }
    if($current -ne $prior -or !(Test-Path -LiteralPath $tmp -PathType Leaf) -or (Get-AtomicJsonHash $tmp) -ne $wanted){throw 'ATOMIC_JOURNAL_CHANGED'}
   }catch{if(!(Is-TransientReplaceError $_) -or $attempt -eq 11){throw};Start-Sleep -Milliseconds ([Math]::Min(500,100+($attempt*75)));continue}
  }
  try{[IO.File]::Replace($tmp,$Path,$backup);return}catch{
   if(!(Is-TransientReplaceError $_) -or $attempt -eq 11){throw}
   Start-Sleep -Milliseconds ([Math]::Min(500,100+($attempt*75)))
  }
 }
}
function Get-TreeManifest([string]$Root){
 $rootFull=[IO.Path]::GetFullPath($Root).TrimEnd('\')+'\'
 $rootItem=Get-Item -LiteralPath $Root -Force;if($rootItem.Attributes -band [IO.FileAttributes]::ReparsePoint){throw 'Lien de programme inattendu.'}
 $pending=New-Object 'System.Collections.Generic.Stack[string]';$pending.Push($Root);$fileList=New-Object 'System.Collections.Generic.List[object]'
 while($pending.Count){$dir=$pending.Pop();foreach($entry in (Get-ChildItem -LiteralPath $dir -Force)){if($entry.Attributes -band [IO.FileAttributes]::ReparsePoint){throw 'Lien de programme inattendu.'};if($entry.PSIsContainer){$pending.Push($entry.FullName)}else{$fileList.Add($entry)}}}
 $files=@($fileList|Sort-Object FullName)
 if(!$files.Count){throw 'Dossier programme vide.'}
 @($files|ForEach-Object{@{path=$_.FullName.Substring($rootFull.Length).Replace('\','/');size=$_.Length;sha256=(Get-UpdateFileHash $_.FullName)}})
}
function Test-TreeManifest([string]$Root,$Manifest){
 if(!(Test-Path -LiteralPath $Root -PathType Container)){return $false}
 try{$actual=@(Get-TreeManifest $Root);$expected=@($Manifest);if($actual.Count -ne $expected.Count){return $false};$map=@{};foreach($e in $expected){if($map.ContainsKey([string]$e.path)){return $false};$map[[string]$e.path]=$e};foreach($a in $actual){$e=$map[[string]$a.path];if(!$e -or [long]$a.size -ne [long]$e.size -or $a.sha256 -ne $e.sha256){return $false}};return $true}catch{return $false}
}
function Get-UpdateRoot([string]$InstallRoot,[string]$DataRoot){
 $root=[IO.Path]::GetFullPath($InstallRoot).TrimEnd('\')
 if($env:SDIS_COLLEAGUES_TEST_DIR){if(!$root.StartsWith(([IO.Path]::GetFullPath($DataRoot).TrimEnd('\')+'\'),[StringComparison]::OrdinalIgnoreCase)){throw 'Destination de test hors dossier isole.'}}else{if($root -ne (Join-Path $env:LOCALAPPDATA 'Assistant Planning')){throw 'Destination de programme inattendue.'}}
 return $root
}
function Test-UpdateProcess([string]$Root){
 $prefix=[IO.Path]::GetFullPath($Root).TrimEnd('\')+'\'
 @(Get-CimInstance Win32_Process -ErrorAction Stop|Where-Object {$_.ExecutablePath -and $_.ExecutablePath.StartsWith($prefix,[StringComparison]::OrdinalIgnoreCase)}).Count -gt 0
}
function Set-TransactionStage($State,[string]$Journal,[string]$Stage){$State.stage=$Stage;$State.updatedAt=(Get-Date).ToUniversalTime().ToString('o');Write-AtomicJson $Journal $State}
function Test-BackupPath([string]$Root,[string]$Backup){$Backup -match ('^'+[regex]::Escape($Root)+'\.backup-[0-9a-f]{32}$')}
function Invoke-IsolatedCheckpoint([string]$Root,[string]$DataRoot,[string]$Stage){if($env:SDIS_AUDIT_UPDATE_CRASH_STAGE -eq $Stage -and $env:SDIS_COLLEAGUES_TEST_DIR -and $Root.StartsWith($DataRoot.TrimEnd('\')+'\',[StringComparison]::OrdinalIgnoreCase)){[IO.File]::WriteAllText((Join-Path $DataRoot ('audit-update-'+$Stage+'.ready')),([string]$PID));Start-Sleep -Seconds 30}}

function Test-LiveOperationPid([long]$PidValue){
 if($PidValue -le 0 -or $PidValue -gt [int]::MaxValue){return $true}
 try{$p=[Diagnostics.Process]::GetProcessById([int]$PidValue);try{return !$p.HasExited}finally{$p.Dispose()}}
 catch{$e=$_.Exception;while($e.InnerException){$e=$e.InnerException};if($e -is [ArgumentException]){return $false};return $true}
}
function Test-SyncWorkerActive([string]$DataRoot){
 $file=Join-Path $DataRoot 'sync-worker.lock'
 if(!(Test-Path -LiteralPath $file)){return $false}
 try{
  $m=Get-Content -LiteralPath $file -Raw|ConvertFrom-Json
  $date=[datetime]::MinValue
  if(!$m -or $m.type -cne 'sync-worker' -or ($m.pid -isnot [int] -and $m.pid -isnot [long]) -or [long]$m.pid -le 0 -or [long]$m.pid -gt [int]::MaxValue -or [string]$m.nonce -cnotmatch '^[a-f0-9]{48}$' -or ![datetime]::TryParse([string]$m.date,[Globalization.CultureInfo]::InvariantCulture,[Globalization.DateTimeStyles]::RoundtripKind,[ref]$date)){return $true}
  # A reused/live PID is conservatively considered active. Never delete this
  # file from an updater/recovery path, even if its former PID is dead.
  return (Test-LiveOperationPid ([long]$m.pid))
 }catch{return $true}
}
function Test-SyncLeaseActive([string]$DataRoot){
 if(Test-SyncWorkerActive $DataRoot){return $true}
 $file=Join-Path $DataRoot 'sync.lock'
 if(Test-Path -LiteralPath $file){try{$m=Get-Content -LiteralPath $file -Raw|ConvertFrom-Json;if(!$m -or ($m.pid -isnot [int] -and $m.pid -isnot [long]) -or [long]$m.pid -le 0 -or (Test-LiveOperationPid ([long]$m.pid))){return $true}}catch{return $true}}
 return (Test-SyncWorkerActive $DataRoot)
}
function Invoke-VerifiedRestore($State,[string]$Root,[string]$Journal,[string]$DataRoot,[switch]$Automatic){
 if($State.install -ne $Root -or !(Test-BackupPath $Root ([string]$State.backup))){throw 'Sauvegarde hors chemin attendu.'}
 if($Automatic -and $State.restoreAttempted){throw 'Tentative automatique deja effectuee.'}
 if(Test-UpdateProcess $Root){throw 'Fermez Assistant Planning avant la restauration.'};if(Test-SyncLeaseActive $DataRoot){throw 'Synchronisation active ou verrou a verifier.'}
 $backup=[string]$State.backup
 $old=@($State.oldManifest)
 if(!$old.Count){throw 'Manifeste complet absent : utilisez la recuperation manuelle precedente.'}
 if(Test-TreeManifest $Root $old){if(Test-SyncLeaseActive $DataRoot){throw 'Synchronisation active ou verrou a verifier.'};Set-TransactionStage $State $Journal 'recovered';return}
 if(!(Test-TreeManifest $backup $old)){throw 'Sauvegarde non verifiee : aucun fichier modifie.'}
 if(Test-SyncLeaseActive $DataRoot){throw 'Synchronisation active ou verrou a verifier.'}
 if($Automatic){$State.restoreAttempted=$true}
 Set-TransactionStage $State $Journal 'restoring';Invoke-IsolatedCheckpoint $Root $DataRoot 'restoring'
 if(Test-Path -LiteralPath $Root){$quarantine=$Root+'.interrupted-'+[guid]::NewGuid().ToString('N');[IO.Directory]::Move($Root,$quarantine)}
 Set-TransactionStage $State $Journal 'candidate-quarantined';Invoke-IsolatedCheckpoint $Root $DataRoot 'candidate-quarantined'
 [IO.Directory]::Move($backup,$Root)
 Set-TransactionStage $State $Journal 'old-restored';Invoke-IsolatedCheckpoint $Root $DataRoot 'old-restored'
 if(!(Test-TreeManifest $Root $old)){throw 'Verification de la version restauree impossible.'}
 Set-TransactionStage $State $Journal 'recovered'
}
if($Library){return}
if(!$RestoreRoot -or !$RestoreJournal){throw 'Dossier et journal requis.'}
$dataRoot=if($env:SDIS_COLLEAGUES_TEST_DIR){[IO.Path]::GetFullPath($env:SDIS_COLLEAGUES_TEST_DIR).TrimEnd('\')}else{Join-Path $env:LOCALAPPDATA 'SDIS-Bot-Collegues'}
$root=Get-UpdateRoot $RestoreRoot $dataRoot
$journalFull=[IO.Path]::GetFullPath($RestoreJournal)
if($journalFull -ne (Join-Path $dataRoot 'update-recovery.json')){throw 'Journal hors dossier de donnees.'}
$mutex=New-Object Threading.Mutex($false,'Local\AssistantPlanning.UpdateTransaction')
$owned=$false
try{
 try{$owned=$mutex.WaitOne(0)}catch [Threading.AbandonedMutexException]{$owned=$true}
 if(!$owned){throw 'Mise a jour ou restauration toujours active.'}
 if(Test-SyncLeaseActive $dataRoot){throw 'Synchronisation active ou verrou a verifier.'}
 try{$j=Get-Content -LiteralPath $journalFull -Raw|ConvertFrom-Json}catch{try{$j=Get-Content -LiteralPath ($journalFull+".previous") -Raw|ConvertFrom-Json;if($j.schema -ne 2){throw "old"}}catch{throw 'Journal illisible : ne modifiez aucun dossier de sauvegarde.'}}
 if($j.install -ne $root -or $j.stage -notin @('prepared','old-moved','new-installed','health-verified','restoring','candidate-quarantined','old-restored','manual-required','completed')){throw 'Journal non recuperable.'}
  $owner=Get-Process -Id ([int]$j.pid) -ErrorAction SilentlyContinue;if($owner){if(!$j.pidStart -or [Math]::Abs(($owner.StartTime.ToUniversalTime()-[datetime]::Parse($j.pidStart).ToUniversalTime()).TotalSeconds) -lt 2){throw 'Mise a jour toujours active.'}}
 if($j.schema -eq 2){Invoke-VerifiedRestore $j $root $journalFull $dataRoot}
 else{
  # Compatibilite avec le journal 1.0.65 : seule empreinte disponible = EXE.
  $backup=[IO.Path]::GetFullPath([string]$j.backup);if(!(Test-BackupPath $root $backup)){throw 'Sauvegarde hors chemin attendu.'}
  $oldFile=Join-Path $backup 'SDIS-Collegues.exe';$installedFile=Join-Path $root 'SDIS-Collegues.exe'
  if(!(Test-Path -LiteralPath $backup)){if(!(Test-Path $installedFile) -or (Get-UpdateFileHash $installedFile) -ne $j.oldHash){throw 'Sauvegarde absente.'}}
  else{if(!(Test-Path $oldFile) -or (Get-UpdateFileHash $oldFile) -ne $j.oldHash){throw 'Sauvegarde non verifiee.'};if(Test-UpdateProcess $root){throw 'Fermez Assistant Planning.'};if(Test-SyncLeaseActive $dataRoot){throw 'Synchronisation active ou verrou a verifier.'};if(Test-Path $root){Move-Item -LiteralPath $root -Destination ($root+'.interrupted-'+[guid]::NewGuid().ToString('N'))};Move-Item -LiteralPath $backup -Destination $root;if((Get-UpdateFileHash $installedFile) -ne $j.oldHash){throw 'Verification impossible.'}}
  $j.stage='recovered';Write-AtomicJson $journalFull $j
 }
 $lock=Join-Path $dataRoot 'update.lock';if(Test-Path -LiteralPath $lock){try{$meta=Get-Content -LiteralPath $lock -Raw|ConvertFrom-Json;if($meta.pid -eq $j.pid){Remove-Item -LiteralPath $lock -Force}}catch{}}
 Write-Output 'Ancienne version restauree et verifiee. Ouvrez Assistant Planning normalement.'
}finally{if($owned){$mutex.ReleaseMutex()};$mutex.Dispose()}
