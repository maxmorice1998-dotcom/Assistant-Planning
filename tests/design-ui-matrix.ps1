$ErrorActionPreference='Stop'
$root=Split-Path $PSScriptRoot -Parent
if(!(Test-Path "$root\DEV_ONLY")){throw 'Isolated design only'}
$env:SDIS_COLLEAGUES_TEST_DIR="$root\.ui-only"
$dir=Join-Path $root 'design-previews';New-Item -ItemType Directory -Force -Path $dir|Out-Null
$cases=@(
 @('normal-100','nominal','1040','710','1'),
 @('partial-100','partial','1040','710','1'),
 @('error-100','error','1040','710','1'),
 @('busy-100','busy','1040','710','1'),
 @('empty-100','empty','1040','710','1'),
 @('disabled-100','disabled','1040','710','1'),
 @('google-only-100','google-only','1040','710','1'),
 @('dendreo-only-100','dendreo-only','1040','710','1'),
 @('normal-narrow-100','nominal','640','600','1'),
 @('partial-125','partial','1300','880','1.25'),
 @('normal-150','nominal','1560','1040','1.5'),
 @('partial-150','partial','1560','1040','1.5'),
 @('normal-200','nominal','1600','1040','2'),
 @('busy-200','busy','1600','1040','2'),
 @('settings-services-100','settings','1040','710','1'),
 @('settings-planification-100','settings','1040','710','1'),
 @('settings-services-150','settings','1560','1040','1.5'),
 @('settings-planification-150','settings','1560','1040','1.5'),
 @('settings-services-200','settings','1600','1040','2'),
 @('settings-planification-200','settings','1600','1040','2'),
 @('history-100','history','1040','710','1'),
 @('notice-100','notice','1040','710','1'),
 @('credentials-100','credentials','1040','710','1'),
 @('calendar-100','calendar','1040','710','1'),
 @('calendar-150','calendar','1560','1040','1.5'),
 @('calendar-narrow','calendar','640','600','1')
)
foreach($case in $cases){
 $png=Join-Path $dir ($case[0]+'.png')
 $watch=[Diagnostics.Stopwatch]::StartNew()
 $p=Start-Process -FilePath "$root\SDIS-Collegues.exe" -ArgumentList @('--preview-ui',('"'+$png+'"'),$case[1],$case[2],$case[3],$case[4]) -WorkingDirectory $root -WindowStyle Hidden -PassThru
 if(!$p.WaitForExit(20000)){if(!$p.HasExited){$p.Kill()};throw "Preview timeout: $($case[0])"}
 $watch.Stop()
 if($p.ExitCode -ne 0 -or !(Test-Path $png)){throw "Preview failed: $($case[0])"}
 $metrics=if(Test-Path "$png.metrics.txt"){Get-Content "$png.metrics.txt" -Raw}else{'dialog'}
 "PASS $($case[0]); total_ms=$($watch.ElapsedMilliseconds); $metrics"
}
