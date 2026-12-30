# Offline only. Requires exact version and SHA-pinned full release ZIPs.
[CmdletBinding()]
param(
 [Parameter(Mandatory=$true)][string]$BaseZip,
 [Parameter(Mandatory=$true)][string]$BaseVersion,
 [Parameter(Mandatory=$true)][string]$BaseSha256,
 [Parameter(Mandatory=$true)][string]$TargetZip,
 [Parameter(Mandatory=$true)][string]$TargetVersion,
 [Parameter(Mandatory=$true)][string]$TargetSha256,
 [Parameter(Mandatory=$true)][string]$OutputPath
)
Set-StrictMode -Version Latest
$ErrorActionPreference='Stop'
Add-Type -AssemblyName System.IO.Compression
Add-Type -AssemblyName System.IO.Compression.FileSystem
$maxEntries=20000
$maxFile=[long]512*1024*1024
$maxTotal=[long]2*1024*1024*1024
$maxPlan=16*1024*1024
$utf8=New-Object Text.UTF8Encoding($false,$true)
$hashBuffer=New-Object byte[] (1024*1024)
$rootAllowed=@(
 'agatt-page.js','agatt-session.js','agatt-view.js','background-sync.js','browser-client.js','browser-manager.js',
 'calendar-operations.js','check-agatt-alerts.js','check-dendreo-alerts.js','cleanup-dendreo-stale.js','colleague-runner.js',
 'configure-background-task.ps1','configure-dendreo.js','Configurer-Dendreo.ps1','dendreo-reconnect.js','dendreo-state.js',
 'deployment-profile.js','diagnostic-config.json','diagnostic-report.js','diagnostic-worker.js','support-report.js','ensure-dendreo-browser.js',
 'google-oauth-config.json','google-oauth-v2.js','operation-lock.js','planning-model.js','planning-safety.js','agatt-month-status.js',
 'register-uninstall.ps1','runtime-config.js','sdis-utils.js','send-combined-alerts.js','sync-error-mail.js','sync-dendreo.js','sync.js',
 'update-client.js','update-config.json','update-helper.ps1','update-progress-window.ps1','verify-browser.ps1','delta-stage.ps1','update-full-download.js',
 'uninstall-assistant.ps1','recover-update.ps1','ui-backend.js','package.json','package-lock.json','uninstall-inventory.json',
 'SDIS-Collegues.exe','SDIS-Collegues-Bridge.exe','AssistantPlanning-UpdateLauncher.exe','app-version.json'
)
# All names are portable, canonical, and interpreted using ordinal comparison.
function Assert-PackagePath([string]$Path) {
 if([string]::IsNullOrWhiteSpace($Path) -or $Path.Length -gt 240 -or $Path -match '[^\x20-\x7e]' -or $Path -match '[\\:*?"<>|]' -or $Path.StartsWith('/') -or $Path.EndsWith('/')){throw 'Unsafe or noncanonical archive path.'}
 $parts=$Path.Split('/')
 foreach($part in $parts){
  if(!$part -or $part -eq '.' -or $part -eq '..' -or $part.EndsWith('.') -or $part.StartsWith(' ') -or $part.EndsWith(' ') -or $part.Length -gt 255 -or
     $part -match '^(?i:CON|PRN|AUX|NUL|COM[0-9]|LPT[0-9]|CLOCK\$|CONIN\$|CONOUT\$) *(?:\.|$)' -or $part -match '^[^/]+~[0-9]+(?:\.[^.]*)?$'){throw 'Unsafe Windows path component or short-name alias.'}
  if($part -match '^(?i:\.git|\.svn|\.hg|secrets|oauth-secrets|profiles|logs|backups|DEV_ONLY|FIXTURE_ONLY|SDIS-Bot-Collegues|diagnostic-dendreo-backup|\.assistant-planning-.*|\.env(?:\..*)?)$'){throw 'Private or development path in release ZIP.'}
 }
 $file=$parts[-1]
 if($file -match '^(?i:colleague-config|dendreo-config|alert|token|credentials|client_secret.*|google-desktop-oauth|google-oauth-desktop|google-calendar|google-oauth-diagnostic|last-real-sync|update-recovery.*|simulation-status|planning-dashboard|mail-status|sync-progress|connection-status)\.json$' -or
    $file -match '(?i)\.(?:dpapi|log|pfx|p12|pem|key|tmp|bak)$'){throw 'Private or temporary file in release ZIP.'}
 if($parts.Length -eq 1){if($rootAllowed -cnotcontains $Path){throw 'Unknown top-level release file. Review public package allowlist.'}}
 elseif(@('assets','runtime','node_modules') -cnotcontains $parts[0]){throw 'Unknown top-level release directory.'}
}
function Assert-RegularEntry($Entry){
 # Unix file type bits and DOS reparse/directory/volume flags: never links or special files.
 $attrs=[long]$Entry.ExternalAttributes -band 0xffffffffL
 $type=($attrs -shr 16) -band 0xf000
 if(($type -ne 0 -and $type -ne 0x8000) -or (($attrs -band 0x418) -ne 0)){throw 'Non-regular archive entry (directory, link or reparse).'}
}
function Get-StreamHash([IO.Stream]$Stream,[long]$Expected,[IO.Stream]$CopyTo=$null) {
 if($Expected -lt 0 -or $Expected -gt $maxFile){throw 'Archive file size exceeds bound.'}
 $sha=[Security.Cryptography.SHA256]::Create()
 try{
  $buf=$hashBuffer;[long]$count=0
  while(($read=$Stream.Read($buf,0,$buf.Length)) -gt 0){
   $count+=$read
   if($count -gt $Expected -or $count -gt $maxFile){throw 'Inflated entry larger than declared size.'}
   $null=$sha.TransformBlock($buf,0,$read,$buf,0)
   if($null -ne $CopyTo){$CopyTo.Write($buf,0,$read)}
  }
  if($count -ne $Expected){throw 'Inflated entry length differs from ZIP metadata.'}
  $null=$sha.TransformFinalBlock([byte[]]@(),0,0)
  return [BitConverter]::ToString($sha.Hash).Replace('-','').ToLowerInvariant()
 }finally{$sha.Dispose()}
}
function Open-VerifiedArchive([string]$Zip,[string]$ExpectedHash,[string]$Version) {
 $path=[IO.Path]::GetFullPath($Zip)
 if(![IO.File]::Exists($path)){throw 'Full release ZIP absent.'}
 $attrs=[IO.File]::GetAttributes($path)
 if($attrs -band [IO.FileAttributes]::ReparsePoint){throw 'Full release ZIP cannot be a reparse point.'}
 $stream=[IO.File]::Open($path,[IO.FileMode]::Open,[IO.FileAccess]::Read,[IO.FileShare]::Read)
 $archive=$null
 try{
  if($stream.Length -le 0 -or $stream.Length -gt $maxTotal){throw 'Invalid release ZIP size.'}
  $sha=[Security.Cryptography.SHA256]::Create()
  try{$actual=[BitConverter]::ToString($sha.ComputeHash($stream)).Replace('-','').ToLowerInvariant()}finally{$sha.Dispose()}
  if($actual -ine $ExpectedHash){throw 'Full ZIP SHA-256 mismatch.'}
  $stream.Position=0
  $archive=New-Object IO.Compression.ZipArchive($stream,[IO.Compression.ZipArchiveMode]::Read,$true)
  if($archive.Entries.Count -eq 0 -or $archive.Entries.Count -gt $maxEntries){throw 'Release ZIP entry count exceeds bound.'}
  # Separate parent directory map enforces exact case even for two different child files.
  $entries=New-Object 'System.Collections.Generic.Dictionary[string,object]' ([StringComparer]::OrdinalIgnoreCase)
  $dirs=New-Object 'System.Collections.Generic.Dictionary[string,string]' ([StringComparer]::OrdinalIgnoreCase)
  [long]$total=0
  foreach($entry in $archive.Entries){
   $name=$entry.FullName
   Assert-PackagePath $name;Assert-RegularEntry $entry
   if($entries.ContainsKey($name) -or $dirs.ContainsKey($name)){throw 'Duplicate or file/directory collision in release ZIP.'}
   if($entry.Length -lt 0 -or $entry.Length -gt $maxFile -or $entry.CompressedLength -lt 0 -or $entry.CompressedLength -gt $stream.Length){throw 'Invalid or excessive ZIP entry size.'}
   $total+=$entry.Length
   if($total -gt $maxTotal){throw 'Total inflated release ZIP size exceeds bound.'}
   $slash=$name.LastIndexOf('/')
   while($slash -ge 0){
    $dir=$name.Substring(0,$slash)
    if($entries.ContainsKey($dir) -or ($dirs.ContainsKey($dir) -and $dirs[$dir] -cne $dir)){throw 'Ambiguous directory casing or file/directory collision.'}
    if(!$dirs.ContainsKey($dir)){$dirs.Add($dir,$dir)}
    $slash=$dir.LastIndexOf('/')
   }
   $entries.Add($name,$entry)
  }
  if(!$entries.ContainsKey('app-version.json') -or $entries['app-version.json'].FullName -cne 'app-version.json' -or $entries['app-version.json'].Length -gt 4096){throw 'Missing or invalid app version.'}
  $vs=$entries['app-version.json'].Open();$vm=New-Object IO.MemoryStream
  try{$null=Get-StreamHash $vs $entries['app-version.json'].Length $vm;$info=$utf8.GetString($vm.ToArray()).TrimStart([char]0xFEFF)|ConvertFrom-Json}finally{$vm.Dispose();$vs.Dispose()}
  if([string]$info.version -cne $Version){throw 'Release ZIP version mismatch.'}
  # Hash all files; do not extract or execute any package content.
  [string[]]$names=@($entries.Keys)
  [Array]::Sort($names,[StringComparer]::Ordinal)
  $inventory=New-Object 'System.Collections.Generic.List[object]'
  $byPath=New-Object 'System.Collections.Generic.Dictionary[string,object]' ([StringComparer]::OrdinalIgnoreCase)
  foreach($name in $names){
   $entry=$entries[$name];$entryStream=$entry.Open()
   try{$hash=Get-StreamHash $entryStream $entry.Length}finally{$entryStream.Dispose()}
   $item=[ordered]@{path=$name;size=[long]$entry.Length;sha256=$hash}
   $inventory.Add($item)
   $byPath.Add($name,$item)
  }
  return [pscustomobject]@{stream=$stream;archive=$archive;entries=$entries;dirs=$dirs;inventory=$inventory.ToArray();byPath=$byPath;total=$total;zipSize=$stream.Length}
 }catch{
  if($archive){$archive.Dispose()}
  $stream.Dispose();throw
 }
}
function Close-VerifiedArchive($Archive){
 if($Archive){$Archive.archive.Dispose();$Archive.stream.Dispose()}
}
function Add-ZipContent($Zip,[string]$Name,[IO.Stream]$EntryStream,[long]$Size,[string]$ExpectedHash){
 $entry=$Zip.CreateEntry($Name,[IO.Compression.CompressionLevel]::Optimal)
 $entry.LastWriteTime=[DateTimeOffset]::new(1980,1,1,0,0,0,[TimeSpan]::Zero)
 $entry.ExternalAttributes=0
 $output=$entry.Open()
 try{
  $actual=Get-StreamHash $EntryStream $Size $output
  if($actual -cne $ExpectedHash){throw 'Entry changed after inventory verification.'}
 }finally{$output.Dispose()}
}
if($BaseVersion -notmatch '^\d{1,5}\.\d{1,5}\.\d{1,5}$' -or $TargetVersion -notmatch '^\d{1,5}\.\d{1,5}\.\d{1,5}$' -or [version]$BaseVersion -ge [version]$TargetVersion){throw 'Expected increasing three-component version numbers.'}
if($BaseSha256 -notmatch '^[0-9a-fA-F]{64}$' -or $TargetSha256 -notmatch '^[0-9a-fA-F]{64}$'){throw 'Both exact release SHA-256 values are required.'}
$OutputPath=[IO.Path]::GetFullPath($OutputPath)
if([IO.Path]::GetFileName($OutputPath) -cne ('AssistantPlanning-delta-'+$BaseVersion+'.zip')){throw 'Delta output filename must match its base version.'}
$parent=[IO.Path]::GetDirectoryName($OutputPath)
if(![IO.Directory]::Exists($parent) -or ([IO.File]::GetAttributes($parent) -band [IO.FileAttributes]::ReparsePoint)){throw 'Delta output directory missing or is a reparse point.'}
if([IO.File]::Exists($OutputPath) -or [IO.Directory]::Exists($OutputPath)){throw 'Delta output already exists; choose an empty output directory.'}
$temp=Join-Path $parent ('.delta-'+[guid]::NewGuid().ToString('N')+'.tmp')
$base=$null;$target=$null;$complete=$false
try {
 $base=Open-VerifiedArchive $BaseZip $BaseSha256 $BaseVersion
 $target=Open-VerifiedArchive $TargetZip $TargetSha256 $TargetVersion
 # Windows cannot safely reconstruct a case-only rename with an ordinal plan.
 foreach($item in $target.inventory){
  if($base.byPath.ContainsKey($item.path) -and $base.byPath[$item.path].path -cne $item.path){throw 'Case-only filename rename between releases.'}
 }
 foreach($name in $target.dirs.Keys){
  if($base.dirs.ContainsKey($name) -and $base.dirs[$name] -cne $target.dirs[$name]){throw 'Case-only directory rename between releases.'}
 }
 $plan=[ordered]@{schema=1;fromVersion=$BaseVersion;toVersion=$TargetVersion;base=@($base.inventory);target=@($target.inventory)}
 $planBytes=$utf8.GetBytes(($plan|ConvertTo-Json -Depth 6 -Compress))
 if($planBytes.Length -gt $maxPlan){throw 'Delta inventory exceeds size bound.'}
 $sha=[Security.Cryptography.SHA256]::Create()
 try{$planHash=[BitConverter]::ToString($sha.ComputeHash($planBytes)).Replace('-','').ToLowerInvariant()}finally{$sha.Dispose()}
 $fs=[IO.File]::Open($temp,[IO.FileMode]::CreateNew,[IO.FileAccess]::Write,[IO.FileShare]::None)
 $zip=$null
 try{
  $zip=New-Object IO.Compression.ZipArchive($fs,[IO.Compression.ZipArchiveMode]::Create,$true)
  $ms=[IO.MemoryStream]::new($planBytes)
  try{Add-ZipContent $zip 'delta-plan.json' $ms $planBytes.Length $planHash}finally{$ms.Dispose()}
  $changed=0;$unchanged=0;[long]$changedBytes=0
  foreach($item in $target.inventory){
   $same=$base.byPath.ContainsKey($item.path) -and $base.byPath[$item.path].size -eq $item.size -and $base.byPath[$item.path].sha256 -ceq $item.sha256
   if($same){$unchanged++;continue}
   $entryStream=$target.entries[$item.path].Open()
   try{Add-ZipContent $zip ('files/'+$item.path) $entryStream $item.size $item.sha256}finally{$entryStream.Dispose()}
   $changed++;$changedBytes+=$item.size
  }
  $removed=@($base.inventory|Where-Object{!$target.byPath.ContainsKey($_.path)}).Count
 }finally{if($zip){$zip.Dispose()};$fs.Dispose()}
 $size=([IO.FileInfo]::new($temp)).Length
 $hash=(Get-FileHash -LiteralPath $temp -Algorithm SHA256).Hash.ToLowerInvariant()
 # Atomic no-overwrite publication to the caller's designated *local* artifact folder.
 [IO.File]::Move($temp,$OutputPath)
 $complete=$true
 $url='https://github.com/maxmorice1998-dotcom/Assistant-Planning/releases/download/v'+$TargetVersion+'-transactional/AssistantPlanning-delta-'+$BaseVersion+'.zip'
 [pscustomobject]@{descriptor=[ordered]@{fromVersion=$BaseVersion;url=$url;sha256=$hash;size=$size};fromVersion=$BaseVersion;toVersion=$TargetVersion;changed=$changed;unchanged=$unchanged;removed=$removed;changedBytes=$changedBytes;baseEntries=$base.inventory.Count;targetEntries=$target.inventory.Count;fullZipSize=$target.zipSize;deltaZipSize=$size;savingPercent=[Math]::Round((1-$size/[double]$target.zipSize)*100,2);outputPath=$OutputPath}
}finally{
 Close-VerifiedArchive $base;Close-VerifiedArchive $target
 if(!$complete -and [IO.File]::Exists($temp)){[IO.File]::Delete($temp)}
}
