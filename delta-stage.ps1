param(
 [Parameter(Mandatory=$true)][string]$Package,
 [Parameter(Mandatory=$true)][string]$InstallRoot,
 [Parameter(Mandatory=$true)][string]$Destination,
 [Parameter(Mandatory=$true)][string]$FromVersion,
 [Parameter(Mandatory=$true)][string]$ToVersion,
 [Parameter(Mandatory=$true)][string]$ExpectedSha,
 [Parameter(Mandatory=$true)][long]$ExpectedSize,
 [switch]$Library
)
$ErrorActionPreference='Stop'
$deltaLibraryMode=[bool]$Library
. (Join-Path $PSScriptRoot 'recover-update.ps1') -Library
Add-Type -AssemblyName System.IO.Compression
Add-Type -AssemblyName System.IO.Compression.FileSystem
function Assert-DeltaPath([string]$Path) {
 if(!$Path -or $Path.Length -gt 240 -or $Path.Contains('\') -or $Path.StartsWith('/') -or $Path -match '[:*?"<>|]|[^\x20-\x7e]|//|/$'){throw 'DELTA_PATH'}
 foreach($part in $Path.Split('/')){
  if(!$part -or $part -in @('.','..') -or $part.StartsWith(' ') -or $part.EndsWith(' ') -or $part.EndsWith('.') -or $part -match '^(CON|PRN|AUX|NUL|COM[1-9]|LPT[1-9]|CLOCK\$|CONIN\$|CONOUT\$) *(\.|$)|~\d+(\.|$)'){throw 'DELTA_PATH'}
  if($part -match '^(\.git|\.svn|\.hg|secrets|oauth-secrets|profiles|logs|backups|DEV_ONLY|FIXTURE_ONLY|SDIS-Bot-Collegues|diagnostic-dendreo-backup|\.assistant-planning-.*|\.env(\..*)?)$'){throw 'DELTA_PRIVATE_PATH'}
 }
 $file=($Path.Split('/'))[-1]
 if($file -match '^(colleague-config|dendreo-config|alert|token|credentials|client_secret.*|google-token|google-desktop-oauth|google-oauth-desktop|google-calendar|google-oauth-diagnostic|last-real-sync|update-recovery.*|simulation-status|planning-dashboard|mail-status|sync-progress|connection-status)\.json$|\.(dpapi|log|pfx|p12|pem|key|tmp|bak)$'){throw 'DELTA_PRIVATE_PATH'}
}
function DeltaMap($Entries) {
 $map=@{};$total=0L
 foreach($entry in @($Entries)){
  $rel=[string]$entry.path;Assert-DeltaPath $rel
  if($map.ContainsKey($rel) -or $entry.sha256 -notmatch '^[a-fA-F0-9]{64}$' -or ($entry.size -isnot [int] -and $entry.size -isnot [long]) -or [long]$entry.size -lt 0 -or [long]$entry.size -gt 512MB){throw 'DELTA_INVENTORY'}
  $map[$rel]=$entry;$total+=[long]$entry.size
  if($map.Count -gt 20000 -or $total -gt 2GB){throw 'DELTA_INVENTORY_LIMIT'}
 }
 if(!$map.Count){throw 'DELTA_EMPTY'}
 return $map
}
function Read-DeltaPlan($Archive,[string]$From,[string]$To){
 if($From -notmatch '^\d+\.\d+\.\d+$' -or $To -notmatch '^\d+\.\d+\.\d+$' -or [version]$To -le [version]$From){throw 'DELTA_VERSION'}
 $planEntry=$Archive.GetEntry('delta-plan.json')
 if(!$planEntry -or $planEntry.Length -gt 8MB -or $planEntry.Length -lt 10){throw 'DELTA_PLAN'}
 $reader=[IO.StreamReader]::new($planEntry.Open(),[Text.Encoding]::UTF8,$true)
 try{$plan=$reader.ReadToEnd()|ConvertFrom-Json}finally{$reader.Dispose()}
 if($plan.schema -ne 1 -or $plan.fromVersion -cne $From -or $plan.toVersion -cne $To){throw 'DELTA_VERSION'}
 $base=DeltaMap $plan.base;$target=DeltaMap $plan.target;$needed=@{}
 foreach($rel in $target.Keys){$b=$base[$rel];$t=$target[$rel];if(!$b -or $b.path -cne $t.path -or [long]$b.size -ne [long]$t.size -or $b.sha256 -ne $t.sha256){$needed['files/'+$t.path]=$t}}
 $seen=@{}
 foreach($e in $Archive.Entries){
  $n=$e.FullName;if($seen.ContainsKey($n)){throw 'DELTA_DUPLICATE'};$seen[$n]=$true
  $attr=[long]$e.ExternalAttributes -band 0xffffffffL;$type=($attr -shr 16) -band 0xf000;if(($attr -band 0x418) -or ($type -ne 0 -and $type -ne 0x8000)){throw 'DELTA_LINK'}
  if($n -ceq 'delta-plan.json'){continue}
  if(!$needed.ContainsKey($n) -or $n -cne ('files/'+$needed[$n].path) -or $e.Length -ne [long]$needed[$n].size){throw 'DELTA_UNEXPECTED_ENTRY'}
 }
 if($seen.Count -ne ($needed.Count+1)){throw 'DELTA_MISSING_ENTRY'}
 return @{base=$base;target=$target;needed=$needed;plan=$plan}
}
function Assert-DeltaHash([string]$File,[string]$Sha,[long]$Size){
 if($Sha -notmatch '^[a-fA-F0-9]{64}$' -or $Size -le 0 -or $Size -gt 1GB -or !(Test-Path -LiteralPath $File -PathType Leaf) -or (Get-Item -LiteralPath $File).Length -ne $Size -or (Get-UpdateFileHash $File) -ne $Sha){throw 'DELTA_HASH'}
}
function Test-DeltaTreeShape([string]$Root,$Expected) {
 # Exact file names, lengths and absence of reparse points without an extra
 # content-hash pass. Every byte is separately validated while copying/reading.
 $full=[IO.Path]::GetFullPath($Root).TrimEnd('\')+'\'
 $item=Get-Item -LiteralPath $Root -Force;if($item.Attributes -band [IO.FileAttributes]::ReparsePoint){return $false}
 $queue=New-Object 'System.Collections.Generic.Stack[string]';$queue.Push($Root);$seen=@{}
 while($queue.Count){$dir=$queue.Pop();foreach($entry in (Get-ChildItem -LiteralPath $dir -Force)){
  if($entry.Attributes -band [IO.FileAttributes]::ReparsePoint){return $false}
  if($entry.PSIsContainer){$queue.Push($entry.FullName);continue}
  $rel=$entry.FullName.Substring($full.Length).Replace('\','/');$expectedEntry=$Expected[$rel]
  if(!$expectedEntry -or $seen.ContainsKey($rel) -or $rel -cne $expectedEntry.path -or $entry.Length -ne [long]$expectedEntry.size){return $false};$seen[$rel]=$true
 }}
 return $seen.Count -eq $Expected.Count
}
$script:deltaCopyBuffer=New-Object byte[] (1MB)
function Copy-DeltaStream([IO.Stream]$Source,[string]$Destination,$Entry) {

 $output=$null;$sha=[Security.Cryptography.SHA256]::Create()
 try{
  $output=[IO.File]::Open($Destination,[IO.FileMode]::CreateNew,[IO.FileAccess]::Write,[IO.FileShare]::None)
  $buffer=$script:deltaCopyBuffer;$total=0L
  while(($n=$Source.Read($buffer,0,$buffer.Length)) -gt 0){$total+=$n;if($total -gt [long]$Entry.size){throw 'DELTA_TARGET_MISMATCH'};$null=$sha.TransformBlock($buffer,0,$n,$buffer,0);$output.Write($buffer,0,$n)}
  $null=$sha.TransformFinalBlock($buffer,0,0)
  if($total -ne [long]$Entry.size -or [BitConverter]::ToString($sha.Hash).Replace('-','') -ne $Entry.sha256){throw 'DELTA_TARGET_MISMATCH'}
  $output.Flush($true)
 }finally{if($output){$output.Dispose()};$sha.Dispose();$Source.Dispose()}
}
function Build-DeltaStage([string]$Zip,[string]$Root,[string]$Stage,[string]$From,[string]$To,[string]$Sha,[long]$Size,[switch]$EmitProgress){
 Assert-DeltaHash $Zip $Sha $Size
 if(Test-Path -LiteralPath $Stage){throw 'DELTA_STAGE_EXISTS'}
 $archive=[IO.Compression.ZipFile]::OpenRead($Zip)
 try{
  $d=Read-DeltaPlan $archive $From $To
  $version=Get-Content -LiteralPath (Join-Path $Root 'app-version.json') -Raw|ConvertFrom-Json
  if($version.version -cne $From -or !(Test-DeltaTreeShape $Root $d.base)){throw 'DELTA_BASE_MISMATCH'}
  # Base files not reused still need their exact SHA verified; reused files
  # are verified in the copying pass against both identical manifests.
  foreach($rel in $d.base.Keys){$b=$d.base[$rel];$t=$d.target[$rel];if(!$t -or $t.path -cne $b.path -or [long]$t.size -ne [long]$b.size -or $t.sha256 -ne $b.sha256){if((Get-UpdateFileHash (Join-Path $Root $b.path)) -ne $b.sha256){throw 'DELTA_BASE_MISMATCH'}}}
  $total=0L;foreach($e in $d.target.Values){$total+=[long]$e.size}
  $drive=[IO.DriveInfo]::new([IO.Path]::GetPathRoot($Stage));if($drive.AvailableFreeSpace -lt ($total+128MB)){throw 'DELTA_DISK_SPACE'}
  [IO.Directory]::CreateDirectory($Stage)|Out-Null
  $stageRoot=[IO.Path]::GetFullPath($Stage).TrimEnd('\')+'\';$baseRoot=[IO.Path]::GetFullPath($Root).TrimEnd('\')+'\'
  $copied=0L;$last=-1;foreach($e in $d.target.Values){
   $relative=$e.path.Replace('/','\');$destination=[IO.Path]::GetFullPath((Join-Path $Stage $relative))
   if(!$destination.StartsWith($stageRoot,[StringComparison]::OrdinalIgnoreCase) -or $destination.Length -gt 250){throw 'DELTA_PATH'}
   [IO.Directory]::CreateDirectory([IO.Path]::GetDirectoryName($destination))|Out-Null
   $name='files/'+$e.path
   if($d.needed.ContainsKey($name)){Copy-DeltaStream ($archive.GetEntry($name).Open()) $destination $e}
   else{
    $source=[IO.Path]::GetFullPath((Join-Path $Root $relative))
    if(!$source.StartsWith($baseRoot,[StringComparison]::OrdinalIgnoreCase)){throw 'DELTA_PATH'}
    try{Copy-DeltaStream ([IO.File]::OpenRead($source)) $destination $e}catch{if($_.Exception.Message -like '*DELTA_TARGET_MISMATCH*'){throw 'DELTA_BASE_MISMATCH'};throw}
   }
   $copied+=[long]$e.size;if($EmitProgress -and $total -gt 0){$pct=[int][Math]::Floor(100*$copied/$total);if($pct -gt $last){Write-Output ("DELTA_PROGRESS "+$pct);$last=$pct}}
  }
  if(!(Test-DeltaTreeShape $Stage $d.target)){throw 'DELTA_TARGET_MISMATCH'}
 }finally{$archive.Dispose()}
}
if($deltaLibraryMode){return}
$root=[IO.Path]::GetFullPath($InstallRoot).TrimEnd('\');$packageFull=[IO.Path]::GetFullPath($Package);$dest=[IO.Path]::GetFullPath($Destination).TrimEnd('\')
$temp=[IO.Path]::GetDirectoryName($packageFull).TrimEnd('\')
if($dest -ne (Join-Path $temp 'prepared-stage') -or (Split-Path $temp -Leaf) -notlike 'assistant-planning-download-*' -or $temp.StartsWith($root+'\',[StringComparison]::OrdinalIgnoreCase) -or $root.StartsWith($temp+'\',[StringComparison]::OrdinalIgnoreCase) -or [IO.Path]::GetPathRoot($dest) -ne [IO.Path]::GetPathRoot($root)){throw 'DELTA_STAGE_ROOT'}
Build-DeltaStage $packageFull $root $dest $FromVersion $ToVersion $ExpectedSha $ExpectedSize -EmitProgress
Write-Output 'DELTA_STAGE_OK'
