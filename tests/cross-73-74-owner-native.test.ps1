param([Parameter(Mandatory=$true)][string]$BaseZip,[Parameter(Mandatory=$true)][string]$BaseSha,[Parameter(Mandatory=$true)][string]$IntegratedRoot)
$ErrorActionPreference='Stop'
function Read-SharedJson([string]$path){try{$stream=[IO.File]::Open($path,[IO.FileMode]::Open,[IO.FileAccess]::Read,([IO.FileShare]::ReadWrite -bor [IO.FileShare]::Delete));try{$reader=[IO.StreamReader]::new($stream,[Text.Encoding]::UTF8,$true);try{$reader.ReadToEnd()|ConvertFrom-Json}finally{$reader.Dispose()}}finally{$stream.Dispose()}}catch{return $null}}

$root=Split-Path $PSScriptRoot -Parent;if(!(Test-Path "$root\DEV_ONLY")){throw 'Isolated test only'}
if(!(Test-Path -LiteralPath (Join-Path $IntegratedRoot 'DEV_ONLY')) -or (Get-Content -LiteralPath (Join-Path $IntegratedRoot 'app-version.json') -Raw|ConvertFrom-Json).version -ne '1.0.73'){throw 'Integrated source exact .73 DEV required'}
$base=[IO.Path]::GetFullPath($BaseZip)
if((Get-FileHash $base).Hash -ne $BaseSha){throw 'Wrong base package'}
$case=Join-Path $env:LOCALAPPDATA ('APUI-'+[guid]::NewGuid().ToString('N').Substring(0,8));$install="$case\Assistant Planning";$data="$case\SDIS-Bot-Collegues";$tmp="$case\temp";$payload="$case\payload"
New-Item -ItemType Directory -Force $case,$data,"$data\secrets","$data\profiles",$tmp,$payload|Out-Null
Set-Content "$case\FIXTURE_ONLY" 'Full synthetic interactive application update. Data and HTTPS fictive; no real service or installation.'
Add-Type -AssemblyName System.IO.Compression,System.IO.Compression.FileSystem,System.Drawing
Add-Type @'
using System;using System.Runtime.InteropServices;
public static class NativeUpdateCapture {
 [StructLayout(LayoutKind.Sequential)]public struct Rect{public int L,T,R,B;}
 [DllImport("user32.dll")]public static extern bool GetWindowRect(IntPtr h,out Rect r);
 [DllImport("user32.dll")]public static extern bool PrintWindow(IntPtr h,IntPtr dc,uint flags);
 [DllImport("user32.dll")]public static extern IntPtr SetThreadDpiAwarenessContext(IntPtr c);
}
'@
[NativeUpdateCapture]::SetThreadDpiAwarenessContext([IntPtr](-4))|Out-Null
$compiler=Join-Path $env:WINDIR 'Microsoft.NET\Framework64\v4.0.30319\csc.exe'
[IO.Compression.ZipFile]::ExtractToDirectory($base,$install)
$changed=@('SDIS-Collegues.exe','app-version.json','package.json','package-lock.json')
$parentReal="$install\SDIS-Collegues-Actual.exe";Move-Item -LiteralPath "$install\SDIS-Collegues.exe" -Destination $parentReal
# Wrapper bypasses the production UI's global mutex, while invoking its actual MainForm unchanged.
# In the synthetic new version the wrapper records relaunch and opens the actual dashboard in preview mode.
$wrapper=@'
using System;using System.IO;using System.Reflection;using System.Diagnostics;using System.Windows.Forms;
[assembly:System.Reflection.AssemblyFileVersion("VERSION.0")]
class FixtureApplication {
 [STAThread]static int Main(string[] args){
  string root=AppDomain.CurrentDomain.BaseDirectory;string data=Path.Combine(Environment.GetEnvironmentVariable("LOCALAPPDATA"),"SDIS-Bot-Collegues");if(!File.Exists(Path.Combine(Path.GetDirectoryName(data),"FIXTURE_ONLY")))return 9;
  if(args.Length==3&&args[0]=="--update-health"){
    var info=new ProcessStartInfo(Path.Combine(root,"SDIS-Collegues-Actual.exe"),String.Join(" ",args)){WorkingDirectory=root,UseShellExecute=false,CreateNoWindow=true,RedirectStandardOutput=true,RedirectStandardError=true};
    using(var p=Process.Start(info)){var stdout=p.StandardOutput.ReadToEndAsync();var stderr=p.StandardError.ReadToEndAsync();if(!p.WaitForExit(35000)){p.Kill();return 5;}Console.Write(stdout.Result);Console.Error.Write(stderr.Result);return p.ExitCode;}
  }
  bool reopen=args.Length==1&&args[0]=="--skip-update";if(reopen)File.AppendAllText(Path.Combine(data,"restart-proof"),String.Join(" ",args)+"\n");
  Application.EnableVisualStyles();Application.SetCompatibleTextRenderingDefault(false);
  var type=Assembly.LoadFile(Path.Combine(root,"SDIS-Collegues-Actual.exe")).GetType("MainForm");
  using(Form form=(Form)Activator.CreateInstance(type,new object[]{reopen,reopen})){
   if(reopen){type.GetMethod("ApplyDemo").Invoke(form,new object[]{"google-dendreo"});form.Shown+=(s,e)=>{File.WriteAllText(Path.Combine(data,"dashboard-shown"),"native dashboard");var timer=new System.Windows.Forms.Timer{Interval=3000};timer.Tick+=(a,b)=>{timer.Stop();form.Close();};timer.Start();};}
   Application.Run(form);
  }
  return 0;
 }
}
'@
foreach($version in @('1.0.73','1.0.74')){$src=Join-Path $case ("wrapper-"+$version+".cs");[IO.File]::WriteAllText($src,$wrapper.Replace('VERSION',$version),[Text.UTF8Encoding]::new($false));$dst=if($version -eq '1.0.73'){"$install\SDIS-Collegues.exe"}else{"$payload\SDIS-Collegues.exe"};& $compiler /nologo /target:winexe /platform:x64 /reference:System.Windows.Forms.dll /out:$dst $src;if($LASTEXITCODE){throw 'Wrapper compile failed'}}
$info="$payload\assembly.cs";[IO.File]::WriteAllText($info,'[assembly:System.Reflection.AssemblyVersion("1.0.74.0")][assembly:System.Reflection.AssemblyFileVersion("1.0.74.0")]',[Text.UTF8Encoding]::new($false))
$argsBuild=@('/nologo','/target:winexe','/platform:x64','/optimize+','/codepage:65001','/reference:System.Windows.Forms.dll','/reference:System.Drawing.dll','/reference:System.Web.Extensions.dll','/reference:System.Security.dll','/reference:Microsoft.CSharp.dll',"/win32icon:$IntegratedRoot\assets\assistant-planning.ico","/out:$payload\SDIS-Collegues-Actual.exe","$IntegratedRoot\SDIS-Collegues.cs","$IntegratedRoot\ShortcutRepair.cs",$info)
& $compiler @argsBuild;if($LASTEXITCODE){throw 'Actual synthetic 1.0.74 native build failed'}
[IO.File]::WriteAllText("$payload\app-version.json",'{"version":"1.0.74","build":"2026-12-29T00:00:00Z"}')
# Full synthetic package, with only the test wrapper and exact new app added. Never publish.
foreach($n in @('package.json','package-lock.json')){[IO.File]::WriteAllText("$payload\$n",[IO.File]::ReadAllText("$IntegratedRoot\$n").Replace('"version": "1.0.73"','"version": "1.0.74"'))}
$zip="$case\synthetic-1.0.74.zip";Copy-Item -LiteralPath $base $zip
$archive=[IO.Compression.ZipFile]::Open($zip,[IO.Compression.ZipArchiveMode]::Update)
try{foreach($n in $changed){$e=@($archive.Entries|Where-Object {$_.FullName.Replace('\','/') -ceq $n});if($e.Count -ne 1){throw "Missing package file $n"};$name=$e[0].FullName;$e[0].Delete();[IO.Compression.ZipFileExtensions]::CreateEntryFromFile($archive,(Join-Path $payload $n),$name,[IO.Compression.CompressionLevel]::Optimal)|Out-Null};[IO.Compression.ZipFileExtensions]::CreateEntryFromFile($archive,"$payload\SDIS-Collegues-Actual.exe",'SDIS-Collegues-Actual.exe',[IO.Compression.CompressionLevel]::Optimal)|Out-Null}finally{$archive.Dispose()}
$hash=(Get-FileHash $zip).Hash.ToLowerInvariant();$size=(Get-Item $zip).Length
# Synthetic delta built against exact test-wrapper base; public builder intentionally excludes test-only executable name.
. (Join-Path $root 'recover-update.ps1') -Library
$baseFiles=@(Get-TreeManifest $install);$map=@{};foreach($f in $baseFiles){$map[$f.path]=$f}
$targetFiles=New-Object 'System.Collections.Generic.List[object]';$changedNames=New-Object 'System.Collections.Generic.List[string]';$archive=[IO.Compression.ZipFile]::OpenRead($zip);$engine=[Security.Cryptography.SHA256]::Create()
try{foreach($e in $archive.Entries){$stream=$e.Open();try{$h=[BitConverter]::ToString($engine.ComputeHash($stream)).Replace('-','')}finally{$stream.Dispose()};$record=[ordered]@{path=$e.FullName;size=$e.Length;sha256=$h};$targetFiles.Add($record);$old=$map[$e.FullName];if(!$old -or $old.sha256 -ne $h -or $old.size -ne $e.Length){$changedNames.Add($e.FullName)}}}finally{$engine.Dispose();$archive.Dispose()}
$deltaZip="$case\synthetic-delta-1.0.73.zip";$d=[IO.Compression.ZipFile]::Open($deltaZip,[IO.Compression.ZipArchiveMode]::Create);$target=[IO.Compression.ZipFile]::OpenRead($zip)
try{$writer=[IO.StreamWriter]::new($d.CreateEntry('delta-plan.json',[IO.Compression.CompressionLevel]::Optimal).Open(),[Text.UTF8Encoding]::new($false));try{$writer.Write(([ordered]@{schema=1;fromVersion='1.0.73';toVersion='1.0.74';base=$baseFiles;target=$targetFiles}|ConvertTo-Json -Depth 8 -Compress))}finally{$writer.Dispose()};foreach($name in $changedNames){$input=$target.GetEntry($name).Open();$output=$d.CreateEntry('files/'+$name,[IO.Compression.CompressionLevel]::Optimal).Open();try{$input.CopyTo($output)}finally{$output.Dispose();$input.Dispose()}}}finally{$target.Dispose();$d.Dispose()}
$deltaSha=(Get-FileHash -LiteralPath $deltaZip).Hash.ToLowerInvariant();$deltaSize=(Get-Item -LiteralPath $deltaZip).Length
"Synthetic exact delta $deltaSize bytes, $($changedNames.Count) changed; full $size bytes"
$manifest=([ordered]@{version='1.0.74';channel='transactional-stable';app=[ordered]@{url='https://github.com/maxmorice1998-dotcom/Assistant-Planning/releases/download/v1.0.74-transactional/AssistantPlanning-app.zip';sha256=$hash;size=$size};deltas=@([ordered]@{fromVersion='1.0.73';url='https://github.com/maxmorice1998-dotcom/Assistant-Planning/releases/download/v1.0.74-transactional/AssistantPlanning-delta-1.0.73.zip';sha256=$deltaSha;size=$deltaSize})}|ConvertTo-Json -Depth 8 -Compress)
[IO.File]::WriteAllText("$case\manifest.json",$manifest)
$preload=@'
const fs=require("node:fs"),path=require("node:path"),https=require("node:https"),{PassThrough}=require("node:stream"),{EventEmitter}=require("node:events");
const fixture=process.env.AP_NATIVE_UPDATE_FIXTURE; if(!fixture||!fs.existsSync(path.join(fixture,"FIXTURE_ONLY")))throw Error("Fixture required");
https.get=(url,options,callback)=>{const req=new EventEmitter();req.destroy=e=>req.emit("error",e);const address=String(url);queueMicrotask(()=>{const manifest="https://github.com/maxmorice1998-dotcom/Assistant-Planning/releases/download/transactional-channel/update-manifest.json",pkg="https://github.com/maxmorice1998-dotcom/Assistant-Planning/releases/download/v1.0.74-transactional/AssistantPlanning-delta-1.0.73.zip";const u=new URL(address),anchor=new URL(manifest),isManifest=u.origin===anchor.origin&&u.pathname===anchor.pathname&&Array.from(u.searchParams.keys()).length===1&&/^[a-f0-9]{32}$/.test(u.searchParams.get("_ap_nonce")||"")&&options.headers["Cache-Control"]==="no-cache";fs.appendFileSync(path.join(fixture,"network-proof"),isManifest?"manifest-nonce\n":address===pkg?"delta\n":"forbidden\n");if(!isManifest&&address!==pkg){req.emit("error",new Error("Network blocked in native fixture"));return;}const target=path.join(fixture,isManifest?"manifest.json":"synthetic-delta-1.0.73.zip");const res=fs.createReadStream(target);res.statusCode=200;res.headers={"content-length":String(fs.statSync(target).size)};callback(res);});return req;};
'@
[IO.File]::WriteAllText("$case\mock-https.cjs",$preload,[Text.UTF8Encoding]::new($false))
[IO.File]::WriteAllText("$data\colleague-config.json",'{"profileConfigured":true,"syncMode":"google-dendreo","autoSyncMode":"manual","agentId":"p1"}');[IO.File]::WriteAllText("$data\dendreo-config.json",'{"marker":"[SDIS-BOT]","label":"Garde SDIS","monthsAhead":6}');foreach($n in @('secrets\google-token.dpapi','profiles\opaque.txt')){[IO.File]::WriteAllText("$data\$n",'OPAQUE SYNTHETIC USER FILE')}
$before=@{};foreach($n in @('colleague-config.json','dendreo-config.json','secrets\google-token.dpapi','profiles\opaque.txt')){$before[$n]=(Get-FileHash "$data\$n").Hash}
$psi=[Diagnostics.ProcessStartInfo]::new("$install\SDIS-Collegues.exe");$psi.WorkingDirectory=$install;$psi.UseShellExecute=$false;$psi.EnvironmentVariables['LOCALAPPDATA']=$case;$psi.EnvironmentVariables['TEMP']=$tmp;$psi.EnvironmentVariables['TMP']=$tmp;$psi.EnvironmentVariables.Remove('SDIS_COLLEAGUES_TEST_DIR');$psi.EnvironmentVariables['AP_NATIVE_UPDATE_FIXTURE']=$case;$psi.EnvironmentVariables['NODE_OPTIONS']='--require "'+$case.Replace('\','/')+'/mock-https.cjs"'
$parent=[Diagnostics.Process]::Start($psi)
$deadline=(Get-Date).AddSeconds(240);$observer=$null;do{Start-Sleep -Milliseconds 250;$observer=Get-CimInstance Win32_Process -Filter "Name='AssistantPlanning-UpdateLauncher.exe'" |Where-Object {$_.CommandLine -like '*--observe*' -and $_.CommandLine -like "*$tmp*"}|Select-Object -First 1}while(!$observer -and (Get-Date) -lt $deadline)
if(!$observer){throw "Native progress observer not launched; fixture $case"}
$op=[Diagnostics.Process]::GetProcessById([int]$observer.ProcessId);$deadline=(Get-Date).AddSeconds(120);do{Start-Sleep -Milliseconds 250;$op.Refresh();$parent.Refresh();$stage=if(Test-Path "$data\update-progress.json"){try{Read-SharedJson "$data\update-progress.json"}catch{}}}while((!$op.MainWindowHandle -or !$parent.HasExited -or !$stage -or $stage.percent -lt 10) -and (Get-Date) -lt $deadline)
if(!$op.MainWindowHandle -or !$parent.HasExited){throw "Native progress not visibly handed over; fixture $case"}
$r=New-Object NativeUpdateCapture+Rect;if(![NativeUpdateCapture]::GetWindowRect($op.MainWindowHandle,[ref]$r)){throw 'Visible window measurement failed'}
[IO.Directory]::CreateDirectory((Join-Path $root 'update-ui-previews'))|Out-Null;$png=Join-Path $root 'update-ui-previews\owner-73-74-native-progress.png';$bmp=[Drawing.Bitmap]::new($r.R-$r.L,$r.B-$r.T);$g=[Drawing.Graphics]::FromImage($bmp);try{$dc=$g.GetHdc();try{if(![NativeUpdateCapture]::PrintWindow($op.MainWindowHandle,$dc,2)){throw 'PrintWindow failed'}}finally{$g.ReleaseHdc($dc)};$bmp.Save($png,[Drawing.Imaging.ImageFormat]::Png)}finally{$g.Dispose();$bmp.Dispose()}
"PASS actual WinForms startup -> HTTPS pinned package -> detached progress visible after old parent exits: $($stage.stage) $($stage.percent)% at fixture $case"
$deadline=(Get-Date).AddSeconds(900);do{Start-Sleep -Milliseconds 250;$j=if(Test-Path "$data\update-recovery.json"){try{Read-SharedJson "$data\update-recovery.json"}catch{}};$g=if(Test-Path "$data\update-progress.json"){try{Read-SharedJson "$data\update-progress.json"}catch{}};if($g.error -and $g.percent -eq 0){throw "Update failed $($g.error); fixture $case"}}while((!$j -or $j.stage -ne 'completed' -or !(Test-Path "$data\dashboard-shown")) -and (Get-Date) -lt $deadline)
if(!$j -or $j.stage -ne 'completed' -or !(Test-Path "$data\dashboard-shown") -or (Test-Path "$data\update.lock")){throw "Native restart did not complete; fixture $case"}
if((Get-Content "$data\restart-proof" -Raw).Trim() -ne '--skip-update'){throw 'Not exactly one native restart'}
if(!$op.WaitForExit(10000)){throw 'Progress observer did not close after restart'}
foreach($n in $before.Keys){if((Get-FileHash "$data\$n").Hash -ne $before[$n]){throw 'Synthetic settings changed'}}
if((Get-Item "$install\SDIS-Collegues.exe").VersionInfo.FileVersion -ne '1.0.74.0'){throw 'Unexpected installed version'}
if((Get-Content "$case\network-proof" -Raw) -notmatch 'delta' -or (Get-Content "$case\network-proof" -Raw) -match 'forbidden'){throw 'Delta path did not remain isolated; full fallback unexpectedly attempted'}
"PASS owner delta only with fresh manifest nonce, complete real transaction, both actual health checks, completed journal, single actual new WinForms dashboard invocation --skip-update, progress observer closed, preserved 4 opaque files. Synthetic version only. Fixture $case; synthetic ZIP $sha $size"
