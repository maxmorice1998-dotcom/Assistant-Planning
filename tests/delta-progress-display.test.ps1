$ErrorActionPreference='Stop'
$root=Split-Path $PSScriptRoot -Parent
if(!(Test-Path "$root\DEV_ONLY")){throw 'Isolated test only'}
. "$root\delta-stage.ps1" -Package fixture -InstallRoot fixture -Destination fixture -FromVersion 1.0.98 -ToVersion 1.0.99 -ExpectedSha ('a'*64) -ExpectedSize 1 -Library
# Counters observed during the exact previous package update: many small files then a large runtime.
$points=@(@(0,0),@(1000,60),@(2637,183.7),@(5261,231.3),@(5325,513.5),@(5453,586.3),@(5581,611.3),@(5634,735.2))
$prev=0;$result=@()
foreach($p in $points){$pct=Get-DeltaInstallationProgress $p[0] 5634 ([long]($p[1]*1MB)) ([long](735.2*1MB));if($pct -lt $prev){throw 'Progress regressed'};$result+=@($pct);$prev=$pct}
if($result[0] -ne 1 -or $result[-1] -ne 75 -or ($result[4]-$result[3]) -gt 8){throw "Replay failed: $result"}
if((Get-DeltaInstallationProgress 5633 5634 735200 735200) -ge 75){throw 'Early completion'}
if((Get-DeltaInstallationProgress 0 0 0 0) -ne 1 -or (Get-DeltaInstallationProgress 5 5 0 0) -ne 75){throw 'Empty counters invalid'}
if((Get-DeltaInstallationProgress -1 100 -1 100) -ne 1){throw 'Negative input'}
"PASS observed reconstruction counters: $($result -join ' -> ')%; large-file jump $($result[4]-$result[3]) points vs 29 before; no timing claim"