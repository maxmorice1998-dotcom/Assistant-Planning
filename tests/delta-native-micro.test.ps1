$ErrorActionPreference='Stop'
$root=Split-Path $PSScriptRoot -Parent;if(!(Test-Path -LiteralPath (Join-Path $root 'DEV_ONLY'))){throw 'Isolated microbenchmark only'}
. (Join-Path $root 'delta-stage.ps1') -Package dummy -InstallRoot dummy -Destination dummy -FromVersion 1.0.73 -ToVersion 1.0.74 -ExpectedSha dummy -ExpectedSize 1 -Library
$sw=[Diagnostics.Stopwatch]::StartNew();if(!(Initialize-NativeDeltaMaterializer)){throw 'Native materializer unavailable in Windows PowerShell'}
$compile=$sw.Elapsed.TotalMilliseconds
$fixture=Join-Path $root ('.delta-native-micro-'+[guid]::NewGuid().ToString('N'));[IO.Directory]::CreateDirectory($fixture)|Out-Null
Set-Content -LiteralPath (Join-Path $fixture 'FIXTURE_ONLY') -Value 'Synthetic files only'
$base=Join-Path $fixture 'base';$target=Join-Path $fixture 'target'
foreach($d in @($base,$target)){[IO.Directory]::CreateDirectory($d)|Out-Null}
function Write-File($d,$name,[byte[]]$bytes){$p=Join-Path $d $name;[IO.Directory]::CreateDirectory((Split-Path $p -Parent))|Out-Null;[IO.File]::WriteAllBytes($p,$bytes)}
Write-File $base 'app-version.json' ([Text.Encoding]::UTF8.GetBytes('{"version":"1.0.73"}'));Write-File $target 'app-version.json' ([Text.Encoding]::UTF8.GetBytes('{"version":"1.0.74"}'))
$random=New-Object Random 31
for($i=0;$i -lt 120;$i++){
 $bytes=New-Object byte[] $(if($i -lt 12){131072}else{4096});$random.NextBytes($bytes)
 $name='folder'+($i%8)+'/file'+$i+'.bin';Write-File $base $name $bytes
 if($i -ge 3){if($i -lt 8){$bytes[0]=$bytes[0] -bxor 42};Write-File $target $name $bytes}
}
foreach($i in 1..5){Write-File $target ('added/file'+$i+'.bin') ([byte[]]@(1,2,3,$i))}
$from=@(Get-TreeManifest $base);$to=@(Get-TreeManifest $target);$old=@{};foreach($e in $from){$old[$e.path]=$e};$changed=@($to|Where-Object {!$old[$_.path] -or $old[$_.path].sha256 -ne $_.sha256})
$zipPath=Join-Path $fixture 'delta.zip';$zip=[IO.Compression.ZipFile]::Open($zipPath,[IO.Compression.ZipArchiveMode]::Create)
try{$writer=[IO.StreamWriter]::new($zip.CreateEntry('delta-plan.json').Open());try{$writer.Write(([ordered]@{schema=1;fromVersion='1.0.73';toVersion='1.0.74';base=$from;target=$to}|ConvertTo-Json -Depth 8 -Compress))}finally{$writer.Dispose()};foreach($e in $changed){[IO.Compression.ZipFileExtensions]::CreateEntryFromFile($zip,(Join-Path $target $e.path),('files/'+$e.path))|Out-Null}}finally{$zip.Dispose()}
$sha=Get-UpdateFileHash $zipPath;$size=(Get-Item -LiteralPath $zipPath).Length;$measure=@()
foreach($mode in @('Legacy','Native','Native','Legacy')){
 $stage=Join-Path $fixture ('stage-'+$measure.Count);$progress=New-Object 'System.Collections.Generic.List[int]';$sw.Restart()
 Build-DeltaStage $zipPath $base $stage '1.0.73' '1.0.74' $sha $size -ForceLegacy:($mode -eq 'Legacy') -ProgressCallback {param($pct)$progress.Add([int]$pct)}
 $elapsed=$sw.Elapsed.TotalMilliseconds
 if(!(Test-TreeManifest $stage $to) -or !(Test-TreeManifest $base $from)){throw "$mode incorrect tree"}
 if(!$progress.Count -or $progress[$progress.Count-1] -ne 100){throw "$mode no terminal progress"}
 $measure+=,[ordered]@{method=$mode;ms=[Math]::Round($elapsed,2);progress=$progress.Count}
}
Write-Output ("PASS native and legacy exact trees and progress, same "+$from.Count+" base files / "+$to.Count+" target files; compile ms="+[Math]::Round($compile,2))
$measure|ConvertTo-Json
"Fixture only: $fixture; microbenchmark cannot predict production performance"
