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
# Display estimate only: file processing incurs a fixed cost as well as a byte-copy cost.
# The displayed counters are exact and the transaction's checks are not changed.
function Get-DeltaInstallationProgress([long]$Files,[long]$FileCount,[long]$Bytes,[long]$TotalBytes){
 if($FileCount -le 0){return 1}
 $fileShare=[Math]::Max(0.0,[Math]::Min(1.0,$Files/[double]$FileCount))
 $byteShare=if($TotalBytes -gt 0){[Math]::Max(0.0,[Math]::Min(1.0,$Bytes/[double]$TotalBytes))}else{$fileShare}
 if($Files -ge $FileCount -and ($TotalBytes -le 0 -or $Bytes -ge $TotalBytes)){return 75}
 return [Math]::Min(74,1+[int][Math]::Floor(74*(0.8*$fileShare+0.2*$byteShare)))
}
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

function Initialize-NativeDeltaMaterializer {
 if('AssistantPlanning.DeltaMaterializer' -as [type]){return $true}
 if($script:nativeDeltaUnavailable){return $false}
 try{
 Add-Type -TypeDefinition @'
using System;
using System.IO;
using System.IO.Compression;
using System.Collections.Generic;
using System.Security.Cryptography;
using System.Threading;
using System.Threading.Tasks;
namespace AssistantPlanning {
 public sealed class DeltaFile {
  public string path {get;set;}
  public long size {get;set;}
  public string sha256 {get;set;}
 }
 public static class DeltaMaterializer {
  static readonly StringComparer NameComparer=StringComparer.OrdinalIgnoreCase;
  static string FullRoot(string root){return Path.GetFullPath(root).TrimEnd(Path.DirectorySeparatorChar)+Path.DirectorySeparatorChar;}
  static string PhysicalPath(string fullRoot,string relative){
   if(String.IsNullOrEmpty(relative)||relative.StartsWith("/")||relative.IndexOf('\\')>=0||relative.IndexOf(':')>=0)throw new IOException("DELTA_PATH");
   foreach(string part in relative.Split('/'))if(part.Length==0||part=="."||part=="..")throw new IOException("DELTA_PATH");
   string path=Path.GetFullPath(Path.Combine(fullRoot,relative.Replace('/',Path.DirectorySeparatorChar)));
   if(!path.StartsWith(fullRoot,StringComparison.OrdinalIgnoreCase)||path.Length>250)throw new IOException("DELTA_PATH");
   return path;
  }
  static Dictionary<string,DeltaFile> Map(DeltaFile[] entries){
   var map=new Dictionary<string,DeltaFile>(NameComparer);long bytes=0;
   foreach(DeltaFile e in entries){
    if(e==null||e.size<0||e.size>536870912||String.IsNullOrEmpty(e.sha256)||e.sha256.Length!=64||map.ContainsKey(e.path))throw new IOException("DELTA_INVENTORY");
    map.Add(e.path,e);bytes+=e.size;
    if(map.Count>20000||bytes>2147483648L)throw new IOException("DELTA_INVENTORY_LIMIT");
   }
   if(map.Count==0)throw new IOException("DELTA_EMPTY");return map;
  }
  static void Shape(string root,Dictionary<string,DeltaFile> expected,string error){
   string full=FullRoot(root);
   if((File.GetAttributes(root)&FileAttributes.ReparsePoint)!=0)throw new IOException(error);
   var pending=new Stack<string>();pending.Push(root);var seen=new HashSet<string>(NameComparer);
   while(pending.Count>0){
    foreach(string entry in Directory.EnumerateFileSystemEntries(pending.Pop())){
     FileAttributes attrs=File.GetAttributes(entry);if((attrs&FileAttributes.ReparsePoint)!=0)throw new IOException(error);
     if((attrs&FileAttributes.Directory)!=0){pending.Push(entry);continue;}
     string path=Path.GetFullPath(entry);if(!path.StartsWith(full,StringComparison.OrdinalIgnoreCase))throw new IOException(error);
     string rel=path.Substring(full.Length).Replace('\\','/');DeltaFile e;
     if(!expected.TryGetValue(rel,out e)||!String.Equals(e.path,rel,StringComparison.Ordinal)||!seen.Add(rel)||new FileInfo(path).Length!=e.size)throw new IOException(error);
    }
   }
   if(seen.Count!=expected.Count)throw new IOException(error);
  }
  static bool Equal(DeltaFile a,DeltaFile b){
   return a!=null&&b!=null&&a.size==b.size&&String.Equals(a.path,b.path,StringComparison.Ordinal)&&String.Equals(a.sha256,b.sha256,StringComparison.OrdinalIgnoreCase);
  }
  static Stream ReadBase(string path){
   if((File.GetAttributes(path)&FileAttributes.ReparsePoint)!=0)throw new IOException("DELTA_BASE_MISMATCH");
   return new FileStream(path,FileMode.Open,FileAccess.Read,FileShare.Read,131072,FileOptions.SequentialScan);
  }
  static void VerifyAndCopy(Stream input,Stream output,DeltaFile expected,byte[] buffer,string error){
   using(var sha=SHA256.Create()){
    long count=0;int n;while((n=input.Read(buffer,0,buffer.Length))>0){
     count+=n;if(count>expected.size)throw new IOException(error);
     sha.TransformBlock(buffer,0,n,buffer,0);if(output!=null)output.Write(buffer,0,n);
    }
    sha.TransformFinalBlock(buffer,0,0);
    if(count!=expected.size||!String.Equals(BitConverter.ToString(sha.Hash).Replace("-",""),expected.sha256,StringComparison.OrdinalIgnoreCase))throw new IOException(error);
   }
  }
  public static void Build(string zip,string root,string stage,DeltaFile[] from,DeltaFile[] to,string shaExpected,long sizeExpected,Action<int> report,Action<int,int,int,long,long> detail){
   if(Directory.Exists(stage)||File.Exists(stage))throw new IOException("DELTA_STAGE_EXISTS");
   if((File.GetAttributes(zip)&FileAttributes.ReparsePoint)!=0)throw new IOException("DELTA_HASH");
   string baseRoot=FullRoot(root),stageRoot=FullRoot(stage);
   if(stageRoot.StartsWith(baseRoot,StringComparison.OrdinalIgnoreCase)||baseRoot.StartsWith(stageRoot,StringComparison.OrdinalIgnoreCase))throw new IOException("DELTA_STAGE_ROOT");
   var baseMap=Map(from);var targetMap=Map(to);
   byte[] buffer=new byte[131072];long total=0L;foreach(DeltaFile e in to)total+=e.size;
   using(var zipStream=new FileStream(zip,FileMode.Open,FileAccess.Read,FileShare.Read,131072,FileOptions.SequentialScan)){
    if(zipStream.Length!=sizeExpected)throw new IOException("DELTA_HASH");
    using(var sha=SHA256.Create()){if(!String.Equals(BitConverter.ToString(sha.ComputeHash(zipStream)).Replace("-",""),shaExpected,StringComparison.OrdinalIgnoreCase))throw new IOException("DELTA_HASH");}
    zipStream.Position=0;
    using(var archive=new ZipArchive(zipStream,ZipArchiveMode.Read,false)){
     Shape(root,baseMap,"DELTA_BASE_MISMATCH");
     // Removed and changed base files are verified; reused files are verified while copying.
     foreach(DeltaFile old in from){DeltaFile next;if(!targetMap.TryGetValue(old.path,out next)||!Equal(old,next)){
      using(Stream input=ReadBase(PhysicalPath(baseRoot,old.path)))VerifyAndCopy(input,null,old,buffer,"DELTA_BASE_MISMATCH");
     }}
     var drive=new DriveInfo(Path.GetPathRoot(stage));if(drive.AvailableFreeSpace<total+134217728L)throw new IOException("DELTA_DISK_SPACE");
     Directory.CreateDirectory(stage);var dirs=new HashSet<string>(NameComparer);
     long copied=0;int last=-1,completed=0,lastDetailPct=-1,lastDetailFiles=0;
     var reusedFiles=new List<DeltaFile>();
     // Prepare only directories and validated paths on the caller thread. ZipArchive is never used by workers.
     foreach(DeltaFile next in to){
      string destination=PhysicalPath(stageRoot,next.path),dir=Path.GetDirectoryName(destination);
      if(dirs.Add(dir))Directory.CreateDirectory(dir);
      DeltaFile old;bool reused=baseMap.TryGetValue(next.path,out old)&&Equal(old,next);
      if(reused){reusedFiles.Add(next);continue;}
      ZipArchiveEntry entry=archive.GetEntry("files/"+next.path);
      if(entry==null||entry.Length!=next.size)throw new IOException("DELTA_MISSING_ENTRY");
      using(Stream source=entry.Open())using(var output=new FileStream(destination,FileMode.CreateNew,FileAccess.Write,FileShare.None,131072,FileOptions.SequentialScan)){
       VerifyAndCopy(source,output,next,buffer,"DELTA_TARGET_MISMATCH");output.Flush(true);
      }
      copied+=next.size;completed++;int percent=total==0?100:(int)(100*copied/total);
      if(report!=null&&percent>last){report(percent);last=percent;}if(detail!=null&&(percent>lastDetailPct||completed-lastDetailFiles>=64||completed==to.Length)){detail(percent,completed,to.Length,copied,total);lastDetailPct=percent;lastDetailFiles=completed;}
     }
     var options=new ParallelOptions{MaxDegreeOfParallelism=2};
     using(var buffers=new ThreadLocal<byte[]>(()=>new byte[131072])){
      const int batchSize=64;
      for(int start=0;start<reusedFiles.Count;start+=batchSize){
       int end=Math.Min(start+batchSize,reusedFiles.Count);
       // All tasks finish before advancing the durable-byte progress on the calling thread.
       try{Parallel.For(start,end,options,i=>{
        DeltaFile next=reusedFiles[i];
        string source=PhysicalPath(baseRoot,next.path),destination=PhysicalPath(stageRoot,next.path);
        using(Stream input=ReadBase(source))using(var output=new FileStream(destination,FileMode.CreateNew,FileAccess.Write,FileShare.None,131072,FileOptions.SequentialScan)){
         VerifyAndCopy(input,output,next,buffers.Value,"DELTA_BASE_MISMATCH");output.Flush(true);
        }
       });}catch(AggregateException failure){Exception first=failure.Flatten().InnerExceptions[0];throw new IOException(first.Message,first);}
       for(int i=start;i<end;i++)copied+=reusedFiles[i].size;completed+=end-start;
       int percent=total==0?100:(int)(100*copied/total);
       if(report!=null&&percent>last){report(percent);last=percent;}if(detail!=null&&(percent>lastDetailPct||completed-lastDetailFiles>=64||completed==to.Length)){detail(percent,completed,to.Length,copied,total);lastDetailPct=percent;lastDetailFiles=completed;}
      }
     }
     Shape(stage,targetMap,"DELTA_TARGET_MISMATCH");
    }
   }
  }
 }
}
'@ -ReferencedAssemblies System.dll,System.Core.dll,System.IO.Compression.dll,System.IO.Compression.FileSystem.dll -ErrorAction Stop
 return $true
 }catch{$script:nativeDeltaUnavailable=$true;return $false}
}
function Convert-NativeDeltaEntries($Entries){
 $list=New-Object 'System.Collections.Generic.List[AssistantPlanning.DeltaFile]'
 foreach($e in @($Entries)){$r=New-Object AssistantPlanning.DeltaFile;$r.path=[string]$e.path;$r.size=[long]$e.size;$r.sha256=[string]$e.sha256;$list.Add($r)}
 return ,$list.ToArray()
}
function Build-DeltaStage([string]$Zip,[string]$Root,[string]$Stage,[string]$From,[string]$To,[string]$Sha,[long]$Size,[switch]$EmitProgress,[scriptblock]$ProgressCallback,[switch]$ForceLegacy,[scriptblock]$DetailedProgressCallback){
 Assert-DeltaHash $Zip $Sha $Size
 if(Test-Path -LiteralPath $Stage){throw 'DELTA_STAGE_EXISTS'}
 $archive=[IO.Compression.ZipFile]::OpenRead($Zip)
 try{
  $d=Read-DeltaPlan $archive $From $To
  if(!$ForceLegacy -and (Initialize-NativeDeltaMaterializer)){
   $version=Get-Content -LiteralPath (Join-Path $Root 'app-version.json') -Raw|ConvertFrom-Json
   if($version.version -cne $From){throw 'DELTA_BASE_MISMATCH'}
   $fromEntries=Convert-NativeDeltaEntries $d.plan.base;$toEntries=Convert-NativeDeltaEntries $d.plan.target
   $callback=$null;if($ProgressCallback){$callback=[Action[int]]$ProgressCallback}elseif($EmitProgress){$callback=[Action[int]]{param($progress)[Console]::WriteLine('DELTA_PROGRESS '+$progress)}}
   # Keep the original ZIP handle open while the native scanner revalidates the
   # compressed bytes and copies every target stream. A native failure propagates;
   # only unavailable compilation can use the tested PowerShell fallback.
   $detailCallback=$null;if($DetailedProgressCallback){$detailCallback=[Action[int,int,int,long,long]]$DetailedProgressCallback};[AssistantPlanning.DeltaMaterializer]::Build($Zip,$Root,$Stage,$fromEntries,$toEntries,$Sha,$Size,$callback,$detailCallback)
   return
  }
  $version=Get-Content -LiteralPath (Join-Path $Root 'app-version.json') -Raw|ConvertFrom-Json
  if($version.version -cne $From -or !(Test-DeltaTreeShape $Root $d.base)){throw 'DELTA_BASE_MISMATCH'}
  # Base files not reused still need their exact SHA verified; reused files
  # are verified in the copying pass against both identical manifests.
  foreach($rel in $d.base.Keys){$b=$d.base[$rel];$t=$d.target[$rel];if(!$t -or $t.path -cne $b.path -or [long]$t.size -ne [long]$b.size -or $t.sha256 -ne $b.sha256){if((Get-UpdateFileHash (Join-Path $Root $b.path)) -ne $b.sha256){throw 'DELTA_BASE_MISMATCH'}}}
  $total=0L;foreach($e in $d.target.Values){$total+=[long]$e.size}
  $drive=[IO.DriveInfo]::new([IO.Path]::GetPathRoot($Stage));if($drive.AvailableFreeSpace -lt ($total+128MB)){throw 'DELTA_DISK_SPACE'}
  [IO.Directory]::CreateDirectory($Stage)|Out-Null
  $stageRoot=[IO.Path]::GetFullPath($Stage).TrimEnd('\')+'\';$baseRoot=[IO.Path]::GetFullPath($Root).TrimEnd('\')+'\'
  $copied=0L;$last=-1;$completed=0;$lastDetailPct=-1;$lastDetailFiles=0;foreach($e in $d.target.Values){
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
   $copied+=[long]$e.size;$completed++;$pct=if($total -gt 0){[int][Math]::Floor(100*$copied/$total)}else{100};if(($EmitProgress -or $ProgressCallback) -and $pct -gt $last){if($ProgressCallback){& $ProgressCallback $pct}else{Write-Output ("DELTA_PROGRESS "+$pct)};$last=$pct};if($DetailedProgressCallback -and ($pct -gt $lastDetailPct -or ($completed-$lastDetailFiles) -ge 64 -or $completed -eq $d.target.Count)){& $DetailedProgressCallback $pct $completed $d.target.Count $copied $total;$lastDetailPct=$pct;$lastDetailFiles=$completed}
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
