$ErrorActionPreference='Stop'
$root=Split-Path $PSScriptRoot -Parent
if(!(Test-Path "$root\DEV_ONLY")){throw 'Isolated health test only'}
$case=Join-Path $root ('.health-tests-'+[guid]::NewGuid().ToString('N'));[IO.Directory]::CreateDirectory("$case\runtime\node")|Out-Null
Copy-Item "$root\runtime\node\node.exe" "$case\runtime\node\node.exe"
Copy-Item "$root\SDIS-Collegues.exe","$root\app-version.json" $case
foreach($file in @('deployment-profile.js','support-report.js','planning-model.js','operation-lock.js','runtime-config.js','diagnostic-report.js','planning-safety.js','ui-backend.js')){Copy-Item "$root\$file" $case}
$env:NODE_PATH='C:\Users\forma\AppData\Local\Assistant-Planning-1.0.65-release-candidate\source\node_modules'
function Probe($programRoot,$version){
 $token=[guid]::NewGuid().ToString('N');$psi=[Diagnostics.ProcessStartInfo]::new("$programRoot\SDIS-Collegues.exe","--update-health $version $token");$psi.WorkingDirectory=$programRoot;$psi.UseShellExecute=$false;$psi.CreateNoWindow=$true;$psi.WindowStyle=[Diagnostics.ProcessWindowStyle]::Hidden;$psi.RedirectStandardOutput=$true;$psi.RedirectStandardError=$true
 $proc=[Diagnostics.Process]::Start($psi)
 try{$out=$proc.StandardOutput.ReadToEndAsync();$err=$proc.StandardError.ReadToEndAsync();$until=(Get-Date).AddSeconds(35);while(!$proc.HasExited -and (Get-Date) -lt $until){$proc.Refresh();if($proc.MainWindowHandle -ne [IntPtr]::Zero){throw 'Visible health UI detected'};Start-Sleep -Milliseconds 100};if(!$proc.HasExited){$proc.Kill();throw 'Health process timeout'};[pscustomobject]@{code=$proc.ExitCode;ack=$out.Result.Trim();token=$token}}finally{$proc.Dispose()}
}
$a=Probe $root '1.0.68';if($a.code -ne 0 -or $a.ack -ne "AP_HEALTH_OK 1.0.68 $($a.token)" -or (Test-Path "$root\.health-probe-readonly")){throw 'Complete health handshake failed or wrote data'}
'PASS actual EXE local health, correct version+nonce, UI invisible, engine/backend + third-party modules loaded, no health data directory created'
$b=Probe $root '1.0.66';if($b.code -eq 0 -or $b.ack){throw 'Wrong expected version accepted'}
'PASS actual EXE rejects incorrect expected version'
$c=Probe $case '1.0.68';if($c.code -eq 0 -or $c.ack -or (Test-Path "$case\.health-probe-readonly")){throw 'Missing engine accepted or wrote data'}
'PASS actual EXE rejects missing engine dependency, no successful handshake or health data writes'
