param([Parameter(Mandatory=$true)][string]$InstallRoot,[Parameter(Mandatory=$true)][string]$Journal)
$ErrorActionPreference='Stop'
$root=[IO.Path]::GetFullPath($InstallRoot).TrimEnd('\')
$expectedJournal=[IO.Path]::GetFullPath($Journal)
$dataRoot=if($env:SDIS_COLLEAGUES_TEST_DIR){[IO.Path]::GetFullPath($env:SDIS_COLLEAGUES_TEST_DIR).TrimEnd('\')}else{Join-Path $env:LOCALAPPDATA 'SDIS-Bot-Collegues'}
if($expectedJournal -ne (Join-Path $dataRoot 'update-recovery.json')){throw 'Journal hors dossier de donnees.'}
if($env:SDIS_COLLEAGUES_TEST_DIR){if(!$root.StartsWith($dataRoot+'\',[StringComparison]::OrdinalIgnoreCase)){throw 'Destination de test hors dossier isole.'}}else{if($root -ne (Join-Path $env:LOCALAPPDATA 'Assistant Planning')){throw 'Destination de restauration inattendue.'}}
$j=Get-Content -LiteralPath $expectedJournal -Raw|ConvertFrom-Json
if($j.install -ne $root -or $j.stage -notin @('prepared','old-moved','new-installed')){throw 'Journal non recuperable.'}
if(Get-Process -Id ([int]$j.pid) -ErrorAction SilentlyContinue){throw 'Mise a jour toujours active.'}
$backup=[IO.Path]::GetFullPath([string]$j.backup)
if($backup -notmatch ('^'+[regex]::Escape($root)+ '\.backup-[0-9a-f]{32}$')){throw 'Sauvegarde hors chemin attendu.'}
$oldFile=Join-Path $backup 'SDIS-Collegues.exe'
$installedFile=Join-Path $root 'SDIS-Collegues.exe'
function FinishRecovery(){
$j.stage='recovered';$tmp=$expectedJournal+'.tmp';[IO.File]::WriteAllText($tmp,($j|ConvertTo-Json -Compress),[Text.UTF8Encoding]::new($false));[IO.File]::Replace($tmp,$expectedJournal,($expectedJournal+' .previous'.TrimStart()))
$lock=Join-Path $dataRoot 'update.lock'
if(Test-Path -LiteralPath $lock){try{$meta=Get-Content -LiteralPath $lock -Raw|ConvertFrom-Json;if($meta.pid -eq $j.pid){Remove-Item -LiteralPath $lock -Force}}catch{}}
}
if(!(Test-Path -LiteralPath $backup)){
 if((Test-Path -LiteralPath $installedFile -PathType Leaf) -and (Get-FileHash -LiteralPath $installedFile -Algorithm SHA256).Hash -eq $j.oldHash){FinishRecovery;Write-Output 'Ancienne version deja presente.';return}
 throw 'Sauvegarde ancienne version absente : aucune modification.'
}
if(!(Test-Path -LiteralPath $oldFile -PathType Leaf) -or (Get-FileHash -LiteralPath $oldFile -Algorithm SHA256).Hash -ne $j.oldHash){throw 'Sauvegarde non verifiee : aucune modification.'}
if(Test-Path -LiteralPath $root){
 $running=@(Get-CimInstance Win32_Process -ErrorAction Stop|Where-Object {$_.ExecutablePath -and $_.ExecutablePath.StartsWith($root+'\',[StringComparison]::OrdinalIgnoreCase)})
 if($running.Count){throw 'Fermez Assistant Planning avant la restauration.'}
 Move-Item -LiteralPath $root -Destination ($root+'.interrupted-'+[guid]::NewGuid().ToString('N'))
}
Move-Item -LiteralPath $backup -Destination $root
if((Get-FileHash -LiteralPath $installedFile -Algorithm SHA256).Hash -ne $j.oldHash){throw 'Verification de la version restauree impossible.'}
FinishRecovery
Write-Output 'Ancienne version restauree. Ouvrez Assistant Planning normalement.'
