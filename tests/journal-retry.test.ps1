$ErrorActionPreference='Stop'
$root=Split-Path $PSScriptRoot -Parent;if(!(Test-Path "$root\DEV_ONLY")){throw 'Isolated test only'}
. "$root\recover-update.ps1" -Library
$fixture=Join-Path $root ('.journal-retry-'+[guid]::NewGuid().ToString('N'));New-Item -ItemType Directory $fixture|Out-Null;Set-Content "$fixture\FIXTURE_ONLY" 'Synthetic atomic journal tests'
$ps=Join-Path $env:SystemRoot 'System32\WindowsPowerShell\v1.0\powershell.exe'
$helper="$fixture\reader.ps1"
$code=@'
param([string]$Path,[string]$Ready,[int]$Hold,[switch]$Change)
$ErrorActionPreference='Stop';if(!(Test-Path (Join-Path (Split-Path $Path -Parent) 'FIXTURE_ONLY'))){exit 9}
$access=if($Change){[IO.FileAccess]::ReadWrite}else{[IO.FileAccess]::Read}
$stream=[IO.File]::Open($Path,[IO.FileMode]::Open,$access,[IO.FileShare]::ReadWrite)
try{[IO.File]::WriteAllText($Ready,'ready');if($Change){Start-Sleep -Milliseconds 500;$b=[Text.Encoding]::UTF8.GetBytes('{"stage":"unrelated"}');$stream.Position=0;$stream.SetLength(0);$stream.Write($b,0,$b.Length);$stream.Flush($true);Start-Sleep -Milliseconds 300}else{Start-Sleep -Milliseconds $Hold}}finally{$stream.Dispose()}
'@
[IO.File]::WriteAllText($helper,$code,[Text.UTF8Encoding]::new($true))
function Reader([string]$Path,[int]$Hold,[bool]$Change=$false){$ready=$Path+'.ready-'+[guid]::NewGuid().ToString('N');$args=@('-NoProfile','-ExecutionPolicy','Bypass','-File',('"'+$helper+'"'),'-Path',('"'+$Path+'"'),'-Ready',('"'+$ready+'"'),'-Hold',[string]$Hold);if($Change){$args+='-Change'};$q=Start-Process -FilePath $ps -ArgumentList $args -WindowStyle Hidden -PassThru;$deadline=(Get-Date).AddSeconds(8);while(!(Test-Path $ready)-and (Get-Date) -lt $deadline){Start-Sleep -Milliseconds 20};if(!(Test-Path $ready)){throw 'Fixture reader failed to acquire lock'};return $q}
$path="$fixture\released.json";Write-AtomicJson $path @{stage='prepared'};$old=(Get-FileHash $path).Hash;$r=Reader $path 1600;$watch=[Diagnostics.Stopwatch]::StartNew();try{Write-AtomicJson $path @{stage='completed'}}finally{$r.WaitForExit(5000)|Out-Null};$watch.Stop()
if((Get-Content $path -Raw|ConvertFrom-Json).stage -ne 'completed' -or (Get-FileHash "$path.previous").Hash -ne $old -or $watch.ElapsedMilliseconds -lt 600 -or $watch.ElapsedMilliseconds -gt 5500){throw 'Released-lock atomic replacement failed'}
"PASS released lock: retry succeeds in $($watch.ElapsedMilliseconds) ms, previous exact bytes retained"
$path="$fixture\persistent.json";Write-AtomicJson $path @{stage='prepared'};$old=(Get-FileHash $path).Hash;$r=Reader $path 8000;$watch=[Diagnostics.Stopwatch]::StartNew();$failed=$false;try{Write-AtomicJson $path @{stage='completed'}}catch{$failed=$true;if(!(Is-TransientReplaceError $_)){throw}}finally{$watch.Stop();$r.WaitForExit(10000)|Out-Null}
if(!$failed -or (Get-FileHash $path).Hash -ne $old -or $watch.ElapsedMilliseconds -gt 7000){throw 'Persistent lock failed closed incorrectly'}
"PASS persistent lock: bounded refusal after $($watch.ElapsedMilliseconds) ms, original journal exact"
$path="$fixture\changed.json";Write-AtomicJson $path @{stage='prepared'};$r=Reader $path 8000 $true;$failed=$false;try{Write-AtomicJson $path @{stage='completed'}}catch{$failed=$true;if($_.Exception.Message -notmatch 'ATOMIC_JOURNAL_CHANGED'){throw}}finally{$r.WaitForExit(5000)|Out-Null}
if(!$failed -or (Get-Content $path -Raw|ConvertFrom-Json).stage -ne 'unrelated'){throw 'Concurrent journal change overwritten'}
"PASS concurrent journal change: no overwrite or fallback"
$path="$fixture\normal.json";Write-AtomicJson $path @{stage='prepared'};$h=(Get-FileHash $path).Hash;Write-AtomicJson $path @{stage='health-verified'};if((Get-Content $path -Raw|ConvertFrom-Json).stage -ne 'health-verified' -or (Get-FileHash "$path.previous").Hash -ne $h){throw 'Normal atomic behavior changed'}
"PASS normal atomic replace and exact previous journal"
