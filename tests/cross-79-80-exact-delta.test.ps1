param(
 [Parameter(Mandatory=$true)][string]$BaseZip,
 [Parameter(Mandatory=$true)][string]$TargetZip,
 [Parameter(Mandatory=$true)][string]$Manifest,
 [Parameter(Mandatory=$true)][string]$DeltaZip
)
$ErrorActionPreference='Stop'
$root=Split-Path $PSScriptRoot -Parent;if(!(Test-Path -LiteralPath (Join-Path $root 'DEV_ONLY'))){throw 'Isolated test only'}
if((Get-FileHash -LiteralPath $BaseZip).Hash -ne '212EBBF7F0E24F0AD2211AFED097039E5571144F3199DF71325EB9B7A757F1FE'){throw 'Exact released .79 SHA required'}
$m=Get-Content -LiteralPath $Manifest -Raw|ConvertFrom-Json
$delta=@($m.deltas|Where-Object {$_.fromVersion -eq '1.0.79'});if($m.version -ne '1.0.80' -or $delta.Count -ne 1 -or $m.app.url -ne 'https://github.com/maxmorice1998-dotcom/Assistant-Planning/releases/download/v1.0.80-transactional/AssistantPlanning-app.zip' -or $delta[0].url -ne 'https://github.com/maxmorice1998-dotcom/Assistant-Planning/releases/download/v1.0.80-transactional/AssistantPlanning-delta-1.0.79.zip'){throw 'Candidate manifest exact release required'}
if((Get-FileHash -LiteralPath $TargetZip).Hash -ne $m.app.sha256 -or (Get-Item -LiteralPath $TargetZip).Length -ne $m.app.size -or (Get-FileHash -LiteralPath $DeltaZip).Hash -ne $delta[0].sha256 -or (Get-Item -LiteralPath $DeltaZip).Length -ne $delta[0].size){throw 'Candidate bytes mismatch'}
$case=Join-Path $env:LOCALAPPDATA ('APCROSS-'+[guid]::NewGuid().ToString('N').Substring(0,8));$install="$case\Assistant Planning";$data="$case\SDIS-Bot-Collegues";$tmp="$case\temp"
New-Item -ItemType Directory -Force $case,$data,"$data\secrets","$data\profiles",$tmp|Out-Null
Set-Content -LiteralPath "$case\FIXTURE_ONLY" 'Exact public .79 base, exact .80 candidate, fake data, mock HTTPS. NO UI mutex.'
Add-Type -AssemblyName System.IO.Compression.FileSystem
Write-Output "Fixture $case exact .79 -> .80 old client, no wrapper"
[IO.Compression.ZipFile]::ExtractToDirectory($BaseZip,$install)
Copy-Item -LiteralPath $Manifest -Destination "$case\manifest.json"
$preload=@'
const fs=require("node:fs"),path=require("node:path"),https=require("node:https"),{EventEmitter}=require("node:events");
const fixture=process.env.AP_CROSS_FIXTURE;if(!fixture||!fs.existsSync(path.join(fixture,"FIXTURE_ONLY")))throw Error("Fixture required");
https.get=(url,options,callback)=>{const req=new EventEmitter();req.destroy=e=>req.emit("error",e);const address=String(url);queueMicrotask(()=>{const manifest="https://github.com/maxmorice1998-dotcom/Assistant-Planning/releases/download/transactional-channel/update-manifest.json",delta="https://github.com/maxmorice1998-dotcom/Assistant-Planning/releases/download/v1.0.80-transactional/AssistantPlanning-delta-1.0.79.zip";const u=new URL(address),a=new URL(manifest),isManifest=u.origin===a.origin&&u.pathname===a.pathname&&Array.from(u.searchParams.keys()).length===1&&/^[a-f0-9]{32}$/.test(u.searchParams.get("_ap_nonce")||"")&&options.headers["Cache-Control"]==="no-cache";fs.appendFileSync(path.join(fixture,"network-proof"),isManifest?"manifest\n":address===delta?"delta\n":"forbidden\n");if(!isManifest&&address!==delta){req.emit("error",new Error("Full fallback/external request forbidden in this exact-base fixture"));return;}const target=isManifest?path.join(fixture,"manifest.json"):process.env.AP_CROSS_DELTA;const res=fs.createReadStream(target);res.statusCode=200;res.headers={"content-length":String(fs.statSync(target).size)};callback(res);});return req;};
'@
[IO.File]::WriteAllText("$case\mock-https.cjs",$preload,[Text.UTF8Encoding]::new($false))
[IO.File]::WriteAllText("$data\colleague-config.json",'{"profileConfigured":true,"syncMode":"google-dendreo","autoSyncMode":"manual","agentId":"p1"}')
[IO.File]::WriteAllText("$data\dendreo-config.json",'{"marker":"[SDIS-BOT]","label":"Garde SDIS","monthsAhead":6}')
foreach($n in @('secrets\google-token.dpapi','profiles\opaque.txt')){[IO.File]::WriteAllText("$data\$n",'OPAQUE SYNTHETIC USER FILE')}
$before=@{};foreach($n in @('colleague-config.json','dendreo-config.json','secrets\google-token.dpapi','profiles\opaque.txt')){$before[$n]=(Get-FileHash -LiteralPath "$data\$n").Hash}
function Read-SharedJson([string]$path){try{$stream=[IO.File]::Open($path,[IO.FileMode]::Open,[IO.FileAccess]::Read,([IO.FileShare]::ReadWrite -bor [IO.FileShare]::Delete));try{$reader=[IO.StreamReader]::new($stream,[Text.Encoding]::UTF8,$true);try{$reader.ReadToEnd()|ConvertFrom-Json}finally{$reader.Dispose()}}finally{$stream.Dispose()}}catch{return $null}}
$psi=[Diagnostics.ProcessStartInfo]::new("$install\runtime\node\node.exe",('"'+$install+'\ui-backend.js"'));$psi.WorkingDirectory=$install;$psi.UseShellExecute=$false;$psi.CreateNoWindow=$true;$psi.RedirectStandardInput=$true;$psi.RedirectStandardOutput=$true;$psi.RedirectStandardError=$true
$psi.EnvironmentVariables['LOCALAPPDATA']=$case;$psi.EnvironmentVariables['TEMP']=$tmp;$psi.EnvironmentVariables['TMP']=$tmp;$psi.EnvironmentVariables.Remove('SDIS_COLLEAGUES_TEST_DIR');$psi.EnvironmentVariables['AP_CROSS_FIXTURE']=$case;$psi.EnvironmentVariables['AP_CROSS_DELTA']=$DeltaZip;$psi.EnvironmentVariables['NODE_OPTIONS']='--require "'+$case.Replace('\','/')+'/mock-https.cjs"'
$sw=[Diagnostics.Stopwatch]::StartNew();$process=[Diagnostics.Process]::Start($psi)
try{$stdout=$process.StandardOutput.ReadToEndAsync();$stderr=$process.StandardError.ReadToEndAsync();$process.StandardInput.Write('{"action":"update-install","interactiveUpdate":false}');$process.StandardInput.Close()
 if(!$process.WaitForExit(600000)){try{$process.Kill();$process.WaitForExit(5000)|Out-Null}catch{};throw 'Old client timeout'}
 $result=$stdout.Result|ConvertFrom-Json;if($process.ExitCode -ne 0 -or !$result.ok -or !$result.usedDelta -or !$result.started){throw "Old client failed: $($result.message)"}
}finally{$process.Dispose()}
"PASS exact .79 backend used verified delta without full fallback; handoff at $([Math]::Round($sw.Elapsed.TotalSeconds,2))s"
$deadline=(Get-Date).AddSeconds(900);$last=''
do{Start-Sleep -Milliseconds 500;$j=Read-SharedJson "$data\update-recovery.json";$p=Read-SharedJson "$data\update-progress.json";if($p -and $p.stage -ne $last){$last=$p.stage;Write-Output ("T+"+[Math]::Round($sw.Elapsed.TotalSeconds,2)+"s "+$p.percent+"% "+$p.stage)};if($p.error -and $p.percent -eq 0){throw "Update failed $($p.error)"}}while((!$j -or $j.stage -ne 'completed' -or (Test-Path -LiteralPath "$data\update.lock")) -and (Get-Date) -lt $deadline)
if(!$j -or $j.stage -ne 'completed' -or (Test-Path -LiteralPath "$data\update.lock")){throw 'Transaction incomplete'}
if((Get-Content -LiteralPath "$case\network-proof" -Raw) -notmatch 'delta' -or (Get-Content -LiteralPath "$case\network-proof" -Raw) -match 'forbidden'){throw 'Unexpected request'}
$zip=[IO.Compression.ZipFile]::OpenRead($DeltaZip);try{$reader=[IO.StreamReader]::new($zip.GetEntry('delta-plan.json').Open());try{$plan=$reader.ReadToEnd()|ConvertFrom-Json}finally{$reader.Dispose()}}finally{$zip.Dispose()}
$expected=@{};foreach($e in $plan.target){$expected[[string]$e.path]=$e};if(@($j.newManifest).Count -ne $expected.Count){throw 'Target manifest count mismatch'}
foreach($a in @($j.newManifest)){$e=$expected[[string]$a.path];if(!$e -or $e.path -cne $a.path -or [long]$e.size -ne [long]$a.size -or $e.sha256 -ne $a.sha256){throw 'Target manifest mismatch'};$expected.Remove([string]$a.path)}
if($expected.Count){throw 'Target manifest incomplete'}
foreach($n in $before.Keys){if((Get-FileHash -LiteralPath "$data\$n").Hash -ne $before[$n]){throw 'Opaque settings changed'}}
if((Get-Item -LiteralPath "$install\SDIS-Collegues.exe").VersionInfo.FileVersion -ne '1.0.80.0'){throw 'Candidate version mismatch'}
if(Get-ChildItem -LiteralPath $tmp -Recurse -Filter 'presentation.json' -ErrorAction SilentlyContinue){throw 'Background update created observer'}
"PASS exact .79 -> .80 old client delta transaction code success, journal completed, both health checks, exact target manifest, four opaque settings retained, no observer or full fallback; total local $([Math]::Round($sw.Elapsed.TotalSeconds,2))s"
