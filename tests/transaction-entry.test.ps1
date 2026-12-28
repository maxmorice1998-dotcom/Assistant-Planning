$ErrorActionPreference='Stop'
$root=Split-Path $PSScriptRoot -Parent
if(!(Test-Path "$root\DEV_ONLY")){throw 'Isolated test only'}
Add-Type -AssemblyName System.IO.Compression.FileSystem
$case=Join-Path $env:LOCALAPPDATA ('APEntry-'+[guid]::NewGuid().ToString('N').Substring(0,8));$install="$case\Assistant Planning";$payload="$case\payload";$data="$case\SDIS-Bot-Collegues";$tmp="$case\temp"
foreach($dir in @($case,$install,$payload,"$install\runtime\node","$payload\runtime\node","$data\secrets","$data\profiles\agatt",$tmp)){[IO.Directory]::CreateDirectory($dir)|Out-Null}
Set-Content "$case\DEV_ONLY" 'Isolated complete update entry test. Synthetic LOCALAPPDATA, no real network or task.'
foreach($f in @('runtime-config.js','deployment-profile.js','diagnostic-report.js','ui-backend.js','update-client.js','operation-lock.js','update-helper.ps1','recover-update.ps1','AssistantPlanning-UpdateLauncher.exe')){Copy-Item -LiteralPath "$root\$f" -Destination $install}
Copy-Item "$root\runtime\node\node.exe" "$install\runtime\node\node.exe"
[IO.File]::WriteAllText("$install\app-version.json",'{"version":"1.0.66"}')
[IO.File]::WriteAllText("$install\update-config.json",'{"manifestUrl":"https://github.com/maxmorice1998-dotcom/Assistant-Planning/releases/download/transactional-channel/update-manifest.json","channel":"transactional-stable"}')
$compiler=Join-Path $env:WINDIR 'Microsoft.NET\Framework64\v4.0.30319\csc.exe'
$cs="$case\stub.cs";[IO.File]::WriteAllText($cs,'class App{static int Main(){return 0;}}');& $compiler /nologo /target:winexe /out:$(Join-Path $install "SDIS-Collegues.exe") $cs;if($LASTEXITCODE -ne 0){throw 'old build'}
[IO.File]::WriteAllText($cs,'using System;[assembly:System.Reflection.AssemblyFileVersion("1.0.68.0")] class App{static int Main(string[] a){if(a.Length!=3||a[0]!="--update-health")return 9;Console.WriteLine("AP_HEALTH_OK "+a[1]+" "+a[2]);return 0;}}');& $compiler /nologo /target:winexe /out:$(Join-Path $payload "SDIS-Collegues.exe") $cs;if($LASTEXITCODE -ne 0){throw 'new build'}
[IO.File]::WriteAllText("$payload\app-version.json",'{"version":"1.0.68"}')
foreach($f in @('configure-background-task.ps1','runtime\node\node.exe','ui-backend.js','update-helper.ps1','recover-update.ps1')){[IO.File]::WriteAllText("$payload\$f",'fixture')}
[IO.File]::WriteAllText("$data\colleague-config.json",'{"profileConfigured":true,"syncMode":"google-dendreo","autoSyncMode":"both","autoSyncTime":"19:17"}');[IO.File]::WriteAllText("$data\dendreo-config.json",'{"marker":"[SDIS-BOT]","label":"Garde SDIS","monthsAhead":6}');[IO.File]::WriteAllText("$data\alert.json",'{}');[IO.File]::WriteAllText("$data\secrets\google-token.dpapi",'SYNTHETIC ENCRYPTED TOKEN');[IO.File]::WriteAllText("$data\profiles\agatt\session.txt",'SYNTHETIC SESSION')
$personal=@{};foreach($f in @('colleague-config.json','dendreo-config.json','alert.json','secrets\google-token.dpapi','profiles\agatt\session.txt')){$personal[$f]=(Get-FileHash "$data\$f").Hash}
$zip="$case\package.zip";[IO.Compression.ZipFile]::CreateFromDirectory($payload,$zip);$hash=(Get-FileHash $zip).Hash.ToLowerInvariant();$length=(Get-Item $zip).Length
$manifest=([ordered]@{version='1.0.68';channel='transactional-stable';app=[ordered]@{url='https://github.com/maxmorice1998-dotcom/Assistant-Planning/releases/download/v1.0.68-transactional/AssistantPlanning-app.zip';sha256=$hash;size=$length}}|ConvertTo-Json -Compress)
[IO.File]::WriteAllText("$case\manifest.json",$manifest)
@"
const fs=require("node:fs"),path=require("node:path"),https=require("node:https"),{PassThrough}=require("node:stream"),{EventEmitter}=require("node:events");
https.get=(url,options,callback)=>{const req=new EventEmitter();req.destroy=e=>req.emit("error",e);const address=String(url);queueMicrotask(()=>{if(!["https://github.com/maxmorice1998-dotcom/Assistant-Planning/releases/download/transactional-channel/update-manifest.json","https://github.com/maxmorice1998-dotcom/Assistant-Planning/releases/download/v1.0.68-transactional/AssistantPlanning-app.zip"].includes(address)){req.emit("error",new Error("Network blocked in fixture"));return;}const body=fs.readFileSync(path.join(process.env.AP_ENTRY_FIXTURE,address.endsWith("update-manifest.json")?"manifest.json":"package.zip"));const res=new PassThrough();res.statusCode=200;res.headers={"content-length":String(body.length)};callback(res);res.end(body);});return req;};
"@ | Set-Content -Encoding UTF8 "$case\mock-https.cjs"
$psi=[Diagnostics.ProcessStartInfo]::new("$install\runtime\node\node.exe",'"'+$install+'\ui-backend.js"')
$psi.WorkingDirectory=$install;$psi.UseShellExecute=$false;$psi.CreateNoWindow=$true;$psi.WindowStyle=[Diagnostics.ProcessWindowStyle]::Hidden;$psi.RedirectStandardInput=$true;$psi.RedirectStandardOutput=$true;$psi.RedirectStandardError=$true
$psi.EnvironmentVariables['LOCALAPPDATA']=$case;$psi.EnvironmentVariables['TEMP']=$tmp;$psi.EnvironmentVariables['TMP']=$tmp;$psi.EnvironmentVariables.Remove('SDIS_COLLEAGUES_TEST_DIR');$psi.EnvironmentVariables['AP_ENTRY_FIXTURE']=$case;$psi.EnvironmentVariables['NODE_OPTIONS']='--require "'+$case.Replace('\','/')+'/mock-https.cjs"'
$worker=[Diagnostics.Process]::Start($psi)
try{$worker.StandardInput.Write('{"action":"startup"}');$worker.StandardInput.Close();$out=$worker.StandardOutput.ReadToEndAsync();$err=$worker.StandardError.ReadToEndAsync(); $deadline=(Get-Date).AddSeconds(30);while(!$worker.HasExited -and (Get-Date) -lt $deadline){$worker.Refresh();if(!$worker.HasExited -and $worker.MainWindowHandle -ne [IntPtr]::Zero){throw 'Unexpected entry window'};Start-Sleep -Milliseconds 50};if(!$worker.HasExited){throw 'Authentic entry timeout'};$response=$out.Result|ConvertFrom-Json;if(!$response.updated){throw "Authentic startup did not hand off: code=$($worker.ExitCode) stdout=$($out.Result) stderr=$($err.Result)"}}finally{if(!$worker.HasExited){$worker.Kill()};$worker.Dispose()}
$until=(Get-Date).AddSeconds(90);$journal="$data\update-recovery.json";do{Start-Sleep -Milliseconds 250;$j=if(Test-Path $journal){Get-Content $journal -Raw|ConvertFrom-Json}else{$null}}while((!$j -or $j.stage -ne 'completed') -and (Get-Date) -lt $until)
if(!$j -or $j.stage -ne 'completed'){throw "Authentic updater did not finish: $(Get-Content "$data\assistant-planning.log" -Raw)"}
foreach($f in $personal.Keys){if((Get-FileHash "$data\$f").Hash -ne $personal[$f]){throw "Personal fixture modified: $f"}}
if(Test-Path "$data\update.lock"){throw 'Update lock retained'}
"PASS actual ui-backend startup -> HTTPS mock manifest/package -> real launcher -> PowerShell helper -> health ACK -> commit; 5 personal config/secret/session fixtures byte-identical; no real service or task, Case $case"
