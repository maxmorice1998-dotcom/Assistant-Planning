$ErrorActionPreference='Stop'
$root=Split-Path $PSScriptRoot -Parent
if(!(Test-Path -LiteralPath (Join-Path $root 'DEV_ONLY'))){throw 'DEV_ONLY required'}
$fixture=Join-Path $root ('.delta-materializer-'+[guid]::NewGuid().ToString('N'))
[IO.Directory]::CreateDirectory($fixture)|Out-Null
Set-Content -LiteralPath (Join-Path $fixture 'FIXTURE_ONLY') -Value 'Synthetic files only'
$base=Join-Path $fixture 'base';$target=Join-Path $fixture 'target'
foreach($dir in @($base,$target)){[IO.Directory]::CreateDirectory($dir)|Out-Null}
function Write-Text($dir,$name,$text){$path=Join-Path $dir $name;[IO.Directory]::CreateDirectory((Split-Path $path -Parent))|Out-Null;[IO.File]::WriteAllText($path,$text,[Text.UTF8Encoding]::new($false))}
Write-Text $base 'app-version.json' '{"version":"1.0.72"}';Write-Text $target 'app-version.json' '{"version":"1.0.73"}'
Write-Text $base 'same.txt' 'unchanged';Write-Text $target 'same.txt' 'unchanged'
Write-Text $base 'change.txt' 'old';Write-Text $target 'change.txt' 'new'
Write-Text $base 'deleted.txt' 'old only';Write-Text $target 'new-dir\added.txt' 'new only'
. (Join-Path $root 'delta-stage.ps1') -Package dummy -InstallRoot dummy -Destination dummy -FromVersion 1.0.72 -ToVersion 1.0.73 -ExpectedSha dummy -ExpectedSize 1 -Library
$before=@(Get-TreeManifest $base);$after=@(Get-TreeManifest $target)
$plan=[ordered]@{schema=1;fromVersion='1.0.72';toVersion='1.0.73';base=$before;target=$after}
function New-TestZip($name,$extra='',$omit='',$badContent=$false){
 $file=Join-Path $fixture ($name+'.zip');$zip=[IO.Compression.ZipFile]::Open($file,[IO.Compression.ZipArchiveMode]::Create)
 try{
  $w=[IO.StreamWriter]::new($zip.CreateEntry('delta-plan.json').Open());try{$w.Write(($plan|ConvertTo-Json -Depth 8 -Compress))}finally{$w.Dispose()}
  foreach($name in @('app-version.json','change.txt','new-dir/added.txt')){
   if($name -eq $omit){continue};$entry=$zip.CreateEntry('files/'+$name);$output=$entry.Open()
   try{if($badContent -and $name -eq 'change.txt'){$b=[Text.Encoding]::UTF8.GetBytes('BAD');$output.Write($b,0,$b.Length)}else{$input=[IO.File]::OpenRead((Join-Path $target $name));try{$input.CopyTo($output)}finally{$input.Dispose()}}}finally{$output.Dispose()}
  }
  if($extra){$w=[IO.StreamWriter]::new($zip.CreateEntry($extra).Open());$w.Write('bad');$w.Dispose()}
 }finally{$zip.Dispose()};return $file
}
function Run-Stage($zip,$stage,$sha='',$from='1.0.72') {
 if(!$sha){$sha=Get-UpdateFileHash $zip}
 Build-DeltaStage $zip $base $stage $from '1.0.73' $sha (Get-Item -LiteralPath $zip).Length
}
$good=New-TestZip 'good';$dest=Join-Path $fixture 'good-stage';Run-Stage $good $dest
if(!(Test-TreeManifest $dest $after) -or !(Test-TreeManifest $base $before)){throw 'exact tree not reconstructed'}
'PASS exact base+delta -> exact target; added/modified/deleted files; source untouched'
function Assert-Refused($Name,$Zip,$Expected,$Sha='',$From='1.0.72'){
 $d=Join-Path $fixture ($Name+'-stage');$refused=$false
 try{Run-Stage $Zip $d $Sha $From}catch{if($_.Exception.Message -notlike ('*'+$Expected+'*')){throw};$refused=$true}
 if(!$refused){throw ('unexpected acceptance '+$Name)};if(!(Test-TreeManifest $base $before)){throw 'source altered'}
 "PASS $Name rejected: $Expected"
}
Assert-Refused 'wrong-zip-sha' $good 'DELTA_HASH' ('0'*64)
Assert-Refused 'wrong-version' $good 'DELTA_VERSION' '' '1.0.71'
Assert-Refused 'extra-file' (New-TestZip 'extra' 'files/extra.txt') 'DELTA_UNEXPECTED_ENTRY'
Assert-Refused 'path-traversal' (New-TestZip 'traversal' 'files/../evil.txt') 'DELTA_UNEXPECTED_ENTRY'
Assert-Refused 'missing-file' (New-TestZip 'missing' '' 'change.txt') 'DELTA_MISSING_ENTRY'
Assert-Refused 'bad-bytes' (New-TestZip 'wrong' '' '' $true) 'DELTA_TARGET_MISMATCH'
$rows=New-Object 'System.Collections.Generic.List[object]';$percent=New-Object 'System.Collections.Generic.List[int]';$thread=[Threading.Thread]::CurrentThread.ManagedThreadId
foreach($legacy in @($false,$true)){
 $rows.Clear();$percent.Clear();$stage=Join-Path $fixture ('counts-'+$legacy)
 Build-DeltaStage $good $base $stage '1.0.72' '1.0.73' (Get-UpdateFileHash $good) (Get-Item $good).Length -ForceLegacy:$legacy -ProgressCallback {param($pct) $percent.Add([int]$pct)} -DetailedProgressCallback {param($pct,$files,$count,$bytes,$totalBytes) if([Threading.Thread]::CurrentThread.ManagedThreadId -ne $thread){throw 'callback on worker thread'};$rows.Add(@{pct=[int]$pct;files=[int]$files;count=[int]$count;bytes=[long]$bytes;total=[long]$totalBytes})}
 if(!$rows.Count -or $rows[-1].files -ne $after.Count -or $rows[-1].bytes -ne $rows[-1].total -or $rows[-1].pct -ne 100){throw 'incomplete real progress counters'}
 for($i=1;$i -lt $rows.Count;$i++){if($rows[$i].files -le $rows[$i-1].files -or $rows[$i].bytes -lt $rows[$i-1].bytes -or $rows[$i].pct -lt $rows[$i-1].pct){throw 'invalid counters'}}
 for($i=1;$i -lt $percent.Count;$i++){if($percent[$i] -le $percent[$i-1]){throw 'old callback semantics changed'}}
 if(!(Test-TreeManifest $stage $after)){throw 'counted tree incorrect'}
 "PASS callback stays on caller, durable counters reach exact file/byte totals, legacy=$legacy"
}
$locked=[IO.File]::Open((Join-Path $base 'same.txt'),[IO.FileMode]::Open,[IO.FileAccess]::Read,[IO.FileShare]::None)
$refused=$false
try{try{Run-Stage $good (Join-Path $fixture 'locked-stage')}catch{$refused=$true}}finally{$locked.Dispose()}
if(!$refused -or !(Test-TreeManifest $base $before)){throw 'locked source accepted or modified'}
'PASS locked unchanged source rejected; old tree preserved'
Write-Text $base 'same.txt' 'tampered!'
try{Run-Stage $good (Join-Path $fixture 'base-mismatch-stage');throw 'unexpected base acceptance'}catch{if($_.Exception.Message -notlike '*DELTA_BASE_MISMATCH*'){throw}}
'PASS wrong exact base rejected before copying; full-download fallback required'
"Test fixture $fixture; no production access"
