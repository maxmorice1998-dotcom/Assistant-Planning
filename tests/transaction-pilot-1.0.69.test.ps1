param([Parameter(Mandatory=$true)][string]$OldZip,[Parameter(Mandatory=$true)][string]$NewZip)
$ErrorActionPreference='Stop'
$root=Split-Path $PSScriptRoot -Parent
if(!(Test-Path "$root\DEV_ONLY")){throw 'Isolated test only'}
Add-Type -AssemblyName System.IO.Compression.FileSystem
$case=Join-Path $env:LOCALAPPDATA ('APEntry-'+[guid]::NewGuid().ToString('N').Substring(0,8));$install="$case\Assistant Planning";$payload="$case\payload";$data="$case\SDIS-Bot-Collegues";$tmp="$case\temp"
foreach($dir in @($case,$install,$payload,"$install\runtime\node","$payload\runtime\node","$data\secrets","$data\profiles\agatt",$tmp)){[IO.Directory]::CreateDirectory($dir)|Out-Null}
Set-Content "$case\DEV_ONLY" 'Isolated complete update entry test. Synthetic LOCALAPPDATA, no real network or task.'
[IO.Compression.ZipFile]::ExtractToDirectory($OldZip,$install)
if((Get-Item "$install\SDIS-Collegues.exe").VersionInfo.FileVersion -ne '1.0.68.0'){throw 'wrong old package'}
[IO.File]::WriteAllText("$data\colleague-config.json",'{"profileConfigured":true,"syncMode":"google-dendreo","autoSyncMode":"both","autoSyncTime":"19:17"}');[IO.File]::WriteAllText("$data\dendreo-config.json",'{"marker":"[SDIS-BOT]","label":"Garde SDIS","monthsAhead":6}');[IO.File]::WriteAllText("$data\alert.json",'{}');[IO.File]::WriteAllText("$data\secrets\google-token.dpapi",'SYNTHETIC ENCRYPTED TOKEN');[IO.File]::WriteAllText("$data\profiles\agatt\session.txt",'SYNTHETIC SESSION')
$personal=@{};foreach($f in @('colleague-config.json','dendreo-config.json','alert.json','secrets\google-token.dpapi','profiles\agatt\session.txt')){$personal[$f]=(Get-FileHash "$data\$f").Hash}
$zip="$case\package.zip";Copy-Item -LiteralPath $NewZip -Destination $zip;$hash=(Get-FileHash $zip).Hash.ToLowerInvariant();$length=(Get-Item $zip).Length
$manifest=([ordered]@{version='1.0.69';channel='transactional-stable';app=[ordered]@{url='https://github.com/maxmorice1998-dotcom/Assistant-Planning/releases/download/v1.0.69-transactional/AssistantPlanning-app.zip';sha256=$hash;size=$length}}|ConvertTo-Json -Compress)
[IO.File]::WriteAllText("$case\manifest.json",$manifest)
@"
const fs=require("node:fs"),path=require("node:path"),https=require("node:https"),{PassThrough}=require("node:stream"),{EventEmitter}=require("node:events");
https.get=(url,options,callback)=>{const req=new EventEmitter();req.destroy=e=>req.emit("error",e);const address=String(url);queueMicrotask(()=>{if(!["https://github.com/maxmorice1998-dotcom/Assistant-Planning/releases/download/transactional-channel/update-manifest.json","https://github.com/maxmorice1998-dotcom/Assistant-Planning/releases/download/v1.0.69-transactional/AssistantPlanning-app.zip"].includes(address)){req.emit("error",new Error("Network blocked in fixture"));return;}const body=fs.readFileSync(path.join(process.env.AP_ENTRY_FIXTURE,address.endsWith("update-manifest.json")?"manifest.json":"package.zip"));const res=new PassThrough();res.statusCode=200;res.headers={"content-length":String(body.length)};callback(res);res.end(body);});return req;};
"@ | Set-Content -Encoding UTF8 "$case\mock-https.cjs"
$psi=[Diagnostics.ProcessStartInfo]::new("$install\runtime\node\node.exe",'"'+$install+'\ui-backend.js"')
$psi.WorkingDirectory=$install;$psi.UseShellExecute=$false;$psi.CreateNoWindow=$true;$psi.WindowStyle=[Diagnostics.ProcessWindowStyle]::Hidden;$psi.RedirectStandardInput=$true;$psi.RedirectStandardOutput=$true;$psi.RedirectStandardError=$true
$psi.EnvironmentVariables['LOCALAPPDATA']=$case;$psi.EnvironmentVariables['TEMP']=$tmp;$psi.EnvironmentVariables['TMP']=$tmp;$psi.EnvironmentVariables.Remove('SDIS_COLLEAGUES_TEST_DIR');$psi.EnvironmentVariables['AP_ENTRY_FIXTURE']=$case;$psi.EnvironmentVariables['NODE_OPTIONS']='--require "'+$case.Replace('\','/')+'/mock-https.cjs"'
$worker=[Diagnostics.Process]::Start($psi)
try{$worker.StandardInput.Write('{"action":"startup"}');$worker.StandardInput.Close();$out=$worker.StandardOutput.ReadToEndAsync();$err=$worker.StandardError.ReadToEndAsync(); $deadline=(Get-Date).AddSeconds(120);while(!$worker.HasExited -and (Get-Date) -lt $deadline){$worker.Refresh();if(!$worker.HasExited -and $worker.MainWindowHandle -ne [IntPtr]::Zero){throw 'Unexpected entry window'};Start-Sleep -Milliseconds 50};if(!$worker.HasExited){throw 'Authentic entry timeout'};$response=$out.Result|ConvertFrom-Json;if(!$response.updated){throw "Authentic startup did not hand off: code=$($worker.ExitCode) stdout=$($out.Result) stderr=$($err.Result)"}}finally{if(!$worker.HasExited){$worker.Kill()};$worker.Dispose()}
$until=(Get-Date).AddSeconds(600);$journal="$data\update-recovery.json";do{Start-Sleep -Milliseconds 250;$j=if(Test-Path $journal){Get-Content $journal -Raw|ConvertFrom-Json}else{$null}}while((!$j -or $j.stage -ne 'completed') -and (Get-Date) -lt $until)
if(!$j -or $j.stage -ne 'completed'){throw "Authentic updater did not finish: $(Get-Content "$data\assistant-planning.log" -Raw)"}
foreach($f in $personal.Keys){if((Get-FileHash "$data\$f").Hash -ne $personal[$f]){throw "Personal fixture modified: $f"}}
if(Test-Path "$data\update.lock"){Start-Sleep -Seconds 5};if(Test-Path "$data\update.lock"){throw 'Update lock retained'};if((Get-Item "$install\SDIS-Collegues.exe").VersionInfo.FileVersion -ne '1.0.69.0'){throw 'Wrong installed version'};if(!(Test-Path "$install\uninstall-inventory.json")){throw 'Missing uninstall inventory'}
"PASS actual ui-backend startup -> HTTPS mock manifest/package -> real launcher -> PowerShell helper -> health ACK -> commit; 5 personal config/secret/session fixtures byte-identical; no real service or task, Case $case"
