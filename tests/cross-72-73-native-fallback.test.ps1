param([Parameter(Mandatory=$true)][string]$BaseZip,[Parameter(Mandatory=$true)][string]$TargetZip,[Parameter(Mandatory=$true)][string]$Manifest,[Parameter(Mandatory=$true)][string]$DeltaZip)
$ErrorActionPreference='Stop'
$root=Split-Path $PSScriptRoot -Parent;if(!(Test-Path -LiteralPath (Join-Path $root 'DEV_ONLY'))){throw 'Isolated test only'}
if((Get-FileHash -LiteralPath $BaseZip).Hash -ne '87559D794A360B69998B2EF6C83EBFE42533F9452041543174A33983FBFF331C'){throw 'Exact released .72 SHA required'}
$m=Get-Content -LiteralPath $Manifest -Raw|ConvertFrom-Json;$delta=@($m.deltas|Where-Object {$_.fromVersion -eq '1.0.72'})
if($m.version -ne '1.0.73' -or $delta.Count -ne 1 -or $m.app.url -ne 'https://github.com/maxmorice1998-dotcom/Assistant-Planning/releases/download/v1.0.73-transactional/AssistantPlanning-app.zip' -or $delta[0].url -ne 'https://github.com/maxmorice1998-dotcom/Assistant-Planning/releases/download/v1.0.73-transactional/AssistantPlanning-delta-1.0.72.zip'){throw 'Integrated manifest required'}
if((Get-FileHash -LiteralPath $TargetZip).Hash -ne $m.app.sha256 -or (Get-Item -LiteralPath $TargetZip).Length -ne $m.app.size -or (Get-FileHash -LiteralPath $DeltaZip).Hash -ne $delta[0].sha256 -or (Get-Item -LiteralPath $DeltaZip).Length -ne $delta[0].size){throw 'Integrated candidate bytes mismatch'}
$case=Join-Path $env:LOCALAPPDATA ('APFULL-'+[guid]::NewGuid().ToString('N').Substring(0,8));$install="$case\Assistant Planning";$data="$case\SDIS-Bot-Collegues";$tmp="$case\temp"
New-Item -ItemType Directory -Force $case,$data,"$data\secrets","$data\profiles",$tmp|Out-Null
Set-Content -LiteralPath "$case\FIXTURE_ONLY" 'Exact full candidate; fictional data and HTTPS.'
Add-Type -AssemblyName System.IO.Compression.FileSystem,System.Drawing
[IO.Compression.ZipFile]::ExtractToDirectory($BaseZip,$install)
# Only old entry point wrapper bypasses UI mutex. Target archive remains byte-identical.
$actual="$install\SDIS-Collegues-Actual.exe";Move-Item -LiteralPath "$install\SDIS-Collegues.exe" -Destination $actual
$wrapper=@'
using System;using System.IO;using System.Reflection;using System.Windows.Forms;
[assembly:System.Reflection.AssemblyFileVersion("1.0.72.0")]
class FixtureApplication {
 [STAThread]static int Main(string[] args){
  string root=AppDomain.CurrentDomain.BaseDirectory;string data=Path.Combine(Environment.GetEnvironmentVariable("LOCALAPPDATA"),"SDIS-Bot-Collegues");if(!File.Exists(Path.Combine(Path.GetDirectoryName(data),"FIXTURE_ONLY")))return 9;
  Application.EnableVisualStyles();Application.SetCompatibleTextRenderingDefault(false);
  var type=Assembly.LoadFile(Path.Combine(root,"SDIS-Collegues-Actual.exe")).GetType("MainForm");
  using(Form form=(Form)Activator.CreateInstance(type,new object[]{false,false})){Application.Run(form);}
  return 0;
 }
}
'@
$src="$case\wrapper.cs";[IO.File]::WriteAllText($src,$wrapper,[Text.UTF8Encoding]::new($false))
$compiler=Join-Path $env:WINDIR 'Microsoft.NET\Framework64\v4.0.30319\csc.exe'
& $compiler /nologo /target:winexe /platform:x64 /reference:System.Windows.Forms.dll /out:"$install\SDIS-Collegues.exe" $src;if($LASTEXITCODE){throw 'Wrapper compile failed'}
Copy-Item -LiteralPath $Manifest -Destination "$case\manifest.json"
$preload=@'
const fs=require("node:fs"),path=require("node:path"),https=require("node:https"),{EventEmitter}=require("node:events");
const fixture=process.env.AP_NATIVE_UPDATE_FIXTURE; if(!fixture||!fs.existsSync(path.join(fixture,"FIXTURE_ONLY")))throw Error("Fixture required");
https.get=(url,options,callback)=>{const req=new EventEmitter();req.destroy=e=>req.emit("error",e);const address=String(url);queueMicrotask(()=>{const manifest="https://github.com/maxmorice1998-dotcom/Assistant-Planning/releases/download/transactional-channel/update-manifest.json",pkg="https://github.com/maxmorice1998-dotcom/Assistant-Planning/releases/download/v1.0.73-transactional/AssistantPlanning-app.zip",delta="https://github.com/maxmorice1998-dotcom/Assistant-Planning/releases/download/v1.0.73-transactional/AssistantPlanning-delta-1.0.72.zip";fs.appendFileSync(path.join(fixture,"network-proof"),address===manifest?"manifest\n":address===pkg?"full\n":address===delta?"delta\n":"forbidden\n");if(![manifest,pkg,delta].includes(address)){req.emit("error",new Error("Network blocked in native fixture"));return;}const target=address===manifest?path.join(fixture,"manifest.json"):address===delta?process.env.AP_EXACT_DELTA_ZIP:process.env.AP_EXACT_TARGET_ZIP;const res=fs.createReadStream(target);res.statusCode=200;res.headers={"content-length":String(fs.statSync(target).size)};callback(res);});return req;};
'@
[IO.File]::WriteAllText("$case\mock-https.cjs",$preload,[Text.UTF8Encoding]::new($false))
[IO.File]::WriteAllText("$data\colleague-config.json",'{"profileConfigured":true,"syncMode":"google-dendreo","autoSyncMode":"manual","agentId":"p1"}')
[IO.File]::WriteAllText("$data\dendreo-config.json",'{"marker":"[SDIS-BOT]","label":"Garde SDIS","monthsAhead":6}')
foreach($n in @('secrets\google-token.dpapi','profiles\opaque.txt')){[IO.File]::WriteAllText("$data\$n",'OPAQUE SYNTHETIC USER FILE')}
$before=@{};foreach($n in @('colleague-config.json','dendreo-config.json','secrets\google-token.dpapi','profiles\opaque.txt')){$before[$n]=(Get-FileHash -LiteralPath "$data\$n").Hash}
function Read-SharedJson([string]$path){try{$stream=[IO.File]::Open($path,[IO.FileMode]::Open,[IO.FileAccess]::Read,([IO.FileShare]::ReadWrite -bor [IO.FileShare]::Delete));try{$reader=[IO.StreamReader]::new($stream,[Text.Encoding]::UTF8,$true);try{$reader.ReadToEnd()|ConvertFrom-Json}finally{$reader.Dispose()}}finally{$stream.Dispose()}}catch{return $null}}
$psi=[Diagnostics.ProcessStartInfo]::new("$install\SDIS-Collegues.exe");$psi.WorkingDirectory=$install;$psi.UseShellExecute=$false;$psi.EnvironmentVariables['LOCALAPPDATA']=$case;$psi.EnvironmentVariables['TEMP']=$tmp;$psi.EnvironmentVariables['TMP']=$tmp;$psi.EnvironmentVariables.Remove('SDIS_COLLEAGUES_TEST_DIR');$psi.EnvironmentVariables['AP_NATIVE_UPDATE_FIXTURE']=$case;$psi.EnvironmentVariables['AP_EXACT_TARGET_ZIP']=$TargetZip;$psi.EnvironmentVariables['AP_EXACT_DELTA_ZIP']=$DeltaZip;$psi.EnvironmentVariables['NODE_OPTIONS']='--require "'+$case.Replace('\','/')+'/mock-https.cjs"'
$parent=[Diagnostics.Process]::Start($psi)
Write-Output "Exact .72→.73 fallback fixture $case"
$deadline=(Get-Date).AddSeconds(240);$observer=$null
do{Start-Sleep -Milliseconds 250;$observer=Get-CimInstance Win32_Process -Filter "Name='AssistantPlanning-UpdateLauncher.exe'" |Where-Object {$_.CommandLine -like '*--observe*' -and $_.CommandLine -like "*$tmp*"}|Select-Object -First 1}while(!$observer -and (Get-Date) -lt $deadline)
if(!$observer){throw "Native full observer not launched; fixture $case"}
$op=[Diagnostics.Process]::GetProcessById([int]$observer.ProcessId);$deadline=(Get-Date).AddSeconds(180)
do{Start-Sleep -Milliseconds 250;$op.Refresh();$parent.Refresh();$p=Read-SharedJson "$data\update-progress.json"}while((!$op.MainWindowHandle -or !$parent.HasExited -or !$p -or $p.percent -lt 10) -and (Get-Date) -lt $deadline)
if(!$op.MainWindowHandle -or !$parent.HasExited){throw "Native observer not visible; fixture $case"}
Write-Output "PASS old .72 wrapper mismatch correctly falls back to full exact ZIP, visible observer after its actual startup"
$deadline=(Get-Date).AddSeconds(900);do{Start-Sleep -Milliseconds 500;$j=Read-SharedJson "$data\update-recovery.json";$p=Read-SharedJson "$data\update-progress.json";if($p.error -and $p.percent -eq 0){throw "Full update failed: $($p.error)"}}while((!$j -or $j.stage -ne 'completed' -or (Test-Path -LiteralPath "$data\update.lock")) -and (Get-Date) -lt $deadline)
if(!$j -or $j.stage -ne 'completed' -or (Test-Path -LiteralPath "$data\update.lock")){throw 'Full commit incomplete'}
if(!$op.WaitForExit(15000)){throw 'Old observer did not close'}
$dir=Get-ChildItem -LiteralPath $tmp -Directory -Filter 'assistant-planning-updater-*'|Where-Object {Test-Path -LiteralPath (Join-Path $_.FullName 'presentation.json.outcome')}|Select-Object -First 1
if(!$dir -or (Get-Content -LiteralPath (Join-Path $dir.FullName 'presentation.json.outcome') -Raw).Trim() -ne 'COMPLETED' -or !(Test-Path -LiteralPath (Join-Path $dir.FullName 'presentation.json.restart'))){throw 'Observer completion/restart proof missing'}
if((Get-Content -LiteralPath "$case\network-proof" -Raw) -notmatch 'delta[\r\n]+full' -or (Get-Content -LiteralPath "$case\network-proof" -Raw) -match 'forbidden'){throw 'Unexpected request'}
foreach($n in $before.Keys){if((Get-FileHash -LiteralPath "$data\$n").Hash -ne $before[$n]){throw 'Synthetic settings changed'}}
if((Get-Item -LiteralPath "$install\SDIS-Collegues.exe").VersionInfo.FileVersion -ne '1.0.73.0' -or (Get-FileHash -LiteralPath "$install\SDIS-Collegues.exe").Hash -ne $( $z=[IO.Compression.ZipFile]::OpenRead($TargetZip);try{$stream=$z.GetEntry('SDIS-Collegues.exe').Open();$engine=[Security.Cryptography.SHA256]::Create();try{[BitConverter]::ToString($engine.ComputeHash($stream)).Replace('-','')}finally{$engine.Dispose();$stream.Dispose()}}finally{$z.Dispose()})){throw 'Exact candidate executable mismatch'}
$archive=[IO.Compression.ZipFile]::OpenRead($TargetZip);try{$expected=$archive.Entries.Count;$actual=(Get-ChildItem -LiteralPath $install -File -Recurse|Measure-Object).Count;if($actual -ne $expected){throw 'Installed file count mismatch'}}finally{$archive.Dispose()}
# The real UI mutex can belong to the production process. Do not disturb it.
# Observer restart token proves one launch attempt; capture exact target preview separately.
$png=Join-Path $root 'update-ui-previews\full-72-73-target.png';[IO.Directory]::CreateDirectory((Split-Path $png -Parent))|Out-Null
$preview=[Diagnostics.ProcessStartInfo]::new("$install\SDIS-Collegues.exe",('--preview "'+$png+'"'));$preview.WorkingDirectory=$install;$preview.UseShellExecute=$false;$preview.EnvironmentVariables['LOCALAPPDATA']=$case;$preview.EnvironmentVariables['SDIS_COLLEAGUES_TEST_DIR']=Join-Path $install '.preview-fixture-readonly';$preview.EnvironmentVariables['NODE_OPTIONS']='--require "'+$case.Replace('\','/')+'/mock-https.cjs"';$preview.EnvironmentVariables['AP_NATIVE_UPDATE_FIXTURE']=$case;$preview.EnvironmentVariables['AP_EXACT_TARGET_ZIP']=$TargetZip
$pv=[Diagnostics.Process]::Start($preview);try{if(!$pv.WaitForExit(30000) -or $pv.ExitCode -ne 0 -or !(Test-Path -LiteralPath $png)){throw 'Target native preview not confirmed'}}finally{$pv.Dispose()}
# Close only the actual newly launched fixture program if it opened in this session.
Get-CimInstance Win32_Process -Filter "Name='SDIS-Collegues.exe'" |Where-Object {$_.ExecutablePath -eq "$install\SDIS-Collegues.exe" -and $_.CommandLine -match '--skip-update'}|ForEach-Object {$proc=[Diagnostics.Process]::GetProcessById($_.ProcessId);try{if($proc.MainWindowHandle){$null=$proc.CloseMainWindow();$null=$proc.WaitForExit(10000)}}finally{$proc.Dispose()}}
'PASS exact .72→.73 fallback native transaction, target byte-exact ZIP pinned, both actual health checks, completed journal, single restart token, observer closed, native target preview, four opaque settings retained; launch visibility may be blocked by production UI mutex'
