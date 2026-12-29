param([string[]]$Scenarios=@('success','failure','wrongjournal','background','safe-old','ambiguous-old','locked-old','worker-old','dead-worker-old','success-worker','busy-window'))
$ErrorActionPreference='Stop'
$root=Split-Path $PSScriptRoot -Parent
if(!(Test-Path "$root\DEV_ONLY")){throw 'Isolated test only'}
Add-Type -AssemblyName System.Drawing
Add-Type @'
using System;
using System.Text;
using System.Runtime.InteropServices;
public static class FixtureWindow {
 [StructLayout(LayoutKind.Sequential)]public struct Rect{public int L,T,R,B;}
 [DllImport("user32.dll")]public static extern bool GetWindowRect(IntPtr h,out Rect r);
 [DllImport("user32.dll")]public static extern bool PrintWindow(IntPtr h,IntPtr dc,uint flags);
 [DllImport("user32.dll")]public static extern bool PostMessage(IntPtr h,uint msg,IntPtr wp,IntPtr lp);
 [DllImport("user32.dll")]public static extern IntPtr SetThreadDpiAwarenessContext(IntPtr c);
 public delegate bool EnumCallback(IntPtr h,IntPtr data);
 [DllImport("user32.dll")]static extern bool EnumChildWindows(IntPtr parent,EnumCallback callback,IntPtr data);
 [DllImport("user32.dll")]static extern bool IsWindowVisible(IntPtr h);
 [DllImport("user32.dll")]static extern bool IsWindowEnabled(IntPtr h);
 [DllImport("user32.dll",CharSet=CharSet.Unicode)]static extern int GetClassName(IntPtr h,StringBuilder name,int n);
 [DllImport("user32.dll",CharSet=CharSet.Unicode)]static extern IntPtr SendMessageTimeout(IntPtr h,uint msg,IntPtr wp,StringBuilder lp,uint flags,uint timeout,out IntPtr result);
 public static IntPtr FindExactButton(IntPtr parent,string text){
  IntPtr found=IntPtr.Zero;
  EnumChildWindows(parent,delegate(IntPtr h,IntPtr ignored){
   if(!IsWindowVisible(h)||!IsWindowEnabled(h))return true;
   var cls=new StringBuilder(160);GetClassName(h,cls,cls.Capacity);if(cls.ToString().IndexOf("BUTTON",StringComparison.OrdinalIgnoreCase)<0)return true;
   var value=new StringBuilder(256);IntPtr result;if(SendMessageTimeout(h,0x000D,(IntPtr)value.Capacity,value,2,1000,out result)==IntPtr.Zero)return true;
   if(value.ToString()==text){found=h;return false;}return true;
  },IntPtr.Zero);return found;
 }
}
'@
[FixtureWindow]::SetThreadDpiAwarenessContext([IntPtr](-4))|Out-Null
$out=Join-Path $root 'update-ui-previews';New-Item -ItemType Directory -Force $out|Out-Null
$compiler=Join-Path $env:WINDIR 'Microsoft.NET\Framework64\v4.0.30319\csc.exe'
$ps=Join-Path $env:SystemRoot 'System32\WindowsPowerShell\v1.0\powershell.exe'
function Wait-During([scriptblock]$condition,[int]$seconds=20){$end=(Get-Date).AddSeconds($seconds);do{if(& $condition){return};Start-Sleep -Milliseconds 100}while((Get-Date) -lt $end);throw 'Fixture condition timeout'}
function Capture($process,[string]$name){$process.Refresh();$h=$process.MainWindowHandle;if($h -eq 0){throw 'Expected visible native updater window'};$r=New-Object FixtureWindow+Rect;if(![FixtureWindow]::GetWindowRect($h,[ref]$r)){throw 'Window bounds unavailable'};$bmp=[Drawing.Bitmap]::new($r.R-$r.L,$r.B-$r.T);$g=[Drawing.Graphics]::FromImage($bmp);try{$dc=$g.GetHdc();try{if(![FixtureWindow]::PrintWindow($h,$dc,2)){throw 'PrintWindow failed'}}finally{$g.ReleaseHdc($dc)};$bmp.Save((Join-Path $out "$name.png"),[Drawing.Imaging.ImageFormat]::Png)}finally{$g.Dispose();$bmp.Dispose()};"Visible native updater window $($r.R-$r.L)x$($r.B-$r.T) ($name)"}
foreach($scenario in $Scenarios){
 $case=Join-Path $root ('.update-ui-fixture-'+[guid]::NewGuid().ToString('N'));$install="$case\Assistant Planning";$data="$case\SDIS-Bot-Collegues";$temp="$case\assistant-planning-updater-qa";New-Item -ItemType Directory -Force $case,$install,$data,$temp|Out-Null;Set-Content "$case\FIXTURE_ONLY" 'Synthetic update supervisor test'
 Copy-Item "$root\AssistantPlanning-UpdateLauncher.exe" "$temp\AssistantPlanning-UpdateLauncher.exe"
 $parentSrc=@'
using System;using System.IO;using System.Threading;
[assembly:System.Reflection.AssemblyFileVersion("1.0.71.0")]
class Parent {static int Main(string[] args){string data=Path.Combine(Environment.GetEnvironmentVariable("LOCALAPPDATA"),"SDIS-Bot-Collegues");if(!File.Exists(Path.Combine(Path.GetDirectoryName(data),"FIXTURE_ONLY")))return 9;if(args.Length==1&&args[0]=="--skip-update"){File.AppendAllText(Path.Combine(data,"restart-proof"),String.Join(" ",args)+"\n");return 0;}while(!File.Exists(Path.Combine(data,"parent-exit")))Thread.Sleep(60);return 0;}}
'@
 $newSrc=@'
using System;using System.IO;using System.Threading;
[assembly:System.Reflection.AssemblyFileVersion("1.0.72.0")]
class NewApp {static int Main(string[] args){string data=Path.Combine(Environment.GetEnvironmentVariable("LOCALAPPDATA"),"SDIS-Bot-Collegues");if(!File.Exists(Path.Combine(Path.GetDirectoryName(data),"FIXTURE_ONLY")))return 9;File.AppendAllText(Path.Combine(data,"restart-proof"),String.Join(" ",args)+"\n");return args.Length==1&&args[0]=="--skip-update"?0:2;}}
'@
 [IO.File]::WriteAllText("$case\parent.cs",$parentSrc);[IO.File]::WriteAllText("$case\new.cs",$newSrc)
 & $compiler /nologo /target:winexe /platform:x64 /out:"$install\SDIS-Collegues.exe" "$case\parent.cs";if($LASTEXITCODE){throw 'parent compile'}
 & $compiler /nologo /target:winexe /platform:x64 /out:"$case\new.exe" "$case\new.cs";if($LASTEXITCODE){throw 'new compile'}
 [IO.File]::WriteAllText("$install\app-version.json",'{"version":"1.0.71"}')
 $env:LOCALAPPDATA=$case
 $parent=Start-Process -FilePath "$install\SDIS-Collegues.exe" -WorkingDirectory $install -WindowStyle Hidden -PassThru
 $parent.Refresh()
 $token=[guid]::NewGuid().ToString('N');$desc="$temp\presentation.json";$launch="$temp\handoff.cmdline";$helper="$temp\fixture-helper.ps1"
 $json=[ordered]@{token=$token;installRoot=$install;dataRoot=$data;version='1.0.72';createdAt=[DateTime]::UtcNow.ToString('o');parentPid=[string]$parent.Id;parentStartTicks=[string]$parent.StartTime.ToUniversalTime().Ticks}|ConvertTo-Json -Compress
 [IO.File]::WriteAllText($desc,$json)
 $script=@'
param([string]$Case,[string]$Scenario,[int]$WorkerPid)
$ErrorActionPreference='Stop';if(!(Test-Path "$Case\FIXTURE_ONLY")){exit 9};$data="$Case\SDIS-Bot-Collegues";$install="$Case\Assistant Planning"
function Progress($step,$pct,$err=''){[IO.File]::WriteAllText("$data\update-progress.json",(@{stage=$step;percent=$pct;error=$err;version='1.0.72';updatedAt=[DateTime]::UtcNow.ToString('o')}|ConvertTo-Json -Compress))}
$end=(Get-Date).AddSeconds(6);while(!(Test-Path "$data\update.lock") -and (Get-Date) -lt $end){Start-Sleep -Milliseconds 60}
if(!(Test-Path "$data\update.lock")){exit 3};$lock=Get-Content "$data\update.lock" -Raw|ConvertFrom-Json;if($lock.pid -ne $PID){exit 4}
if($Scenario -eq 'busy-window'){Progress 'Fermeture de la version précédente. Fermez les fenêtres AGATT ou Dendreo encore ouvertes.' 0}else{Progress 'Extraction des composants' 42}
Start-Sleep -Seconds 12
if($Scenario -eq 'busy-window'){Progress 'Des fenêtres sont encore ouvertes. Fermez AGATT ou Dendreo, puis rouvrez Assistant Planning. Version actuelle conservée.' 0 'FILES_BUSY';Remove-Item -LiteralPath "$data\update.lock";exit 1}
if($Scenario -eq 'failure'){Progress 'Mise à jour reportée. Version actuelle conservée.' 0 'HEALTH_FAILED';Remove-Item -LiteralPath "$data\update.lock";exit 1}
if($Scenario -in @('safe-old','ambiguous-old','locked-old','worker-old','dead-worker-old')){
 $hash=if($Scenario -eq 'ambiguous-old'){'0'*64}else{(Get-FileHash -LiteralPath "$install\SDIS-Collegues.exe").Hash}
 $record=@{schema=2;install=$install;expectedVersion='1.0.72';pid=$PID;stage='failed-before-replace';errorCode='FULL_FALLBACK_FAILED';safeToReopen=$true;oldHealthy=$true;oldVersion='1.0.71';oldExeSha256=$hash;oldManifestSha256=('a'*64);proofAt=[DateTime]::UtcNow.ToString('o');updatedAt=[DateTime]::UtcNow.ToString('o')}
 [IO.File]::WriteAllText("$data\update-failed.json",($record|ConvertTo-Json -Compress))
 if($Scenario -eq 'locked-old'){[IO.File]::WriteAllText("$data\sync.lock",'fixture lock')}
 if($Scenario -in @('worker-old','dead-worker-old')){[IO.File]::WriteAllText("$data\sync-worker.lock",(@{pid=$(if($Scenario -eq 'dead-worker-old'){2147483647}else{$WorkerPid});type='sync-worker';date=[DateTime]::UtcNow.ToString('o');nonce=('a'*48)}|ConvertTo-Json -Compress))}
 Progress 'Mise à jour reportée. Version actuelle conservée.' 0 'FULL_FALLBACK_FAILED';Remove-Item -LiteralPath "$data\update.lock";exit 1
}
Progress 'Contrôle du démarrage installé' 94
Start-Sleep -Seconds 2
if($Scenario -eq 'background'){Remove-Item -LiteralPath "$data\update.lock";exit 0}
Copy-Item -LiteralPath "$Case\new.exe" -Destination "$install\SDIS-Collegues.exe" -Force
[IO.File]::WriteAllText("$install\app-version.json",'{"version":"1.0.72"}')
[IO.File]::WriteAllText("$data\update-recovery.json",(@{stage='completed';expectedVersion='1.0.72';pid=$(if($Scenario -eq 'wrongjournal'){$PID+1}else{$PID});install=$install}|ConvertTo-Json -Compress))
Progress 'Mise à jour validée' 100
if($Scenario -eq 'success-worker'){[IO.File]::WriteAllText("$data\sync-worker.lock",(@{pid=$WorkerPid;type='sync-worker';date=[DateTime]::UtcNow.ToString('o');nonce=('a'*48)}|ConvertTo-Json -Compress))}
Remove-Item -LiteralPath "$data\update.lock";exit 0
'@
 [IO.File]::WriteAllText($helper,$script,[Text.UTF8Encoding]::new($true));$line='"'+$ps+'" -NoProfile -NonInteractive -ExecutionPolicy Bypass -File "'+$helper+'" -Case "'+$case+'" -Scenario '+$scenario+' -WorkerPid '+$PID;[IO.File]::WriteAllText($launch,$line)
 $args=@('"'+$launch+'"');if($scenario -ne 'background'){$args+=('"'+$desc+'"')}
 $starter=Start-Process -FilePath "$temp\AssistantPlanning-UpdateLauncher.exe" -ArgumentList $args -WorkingDirectory $temp -WindowStyle Hidden -PassThru
 if(!$starter.WaitForExit(7000)){throw 'launcher did not return'};if($starter.ExitCode -ne 0){throw "Native launcher rejected $scenario : $($starter.ExitCode)"}
 if(!(Test-Path "$launch.pid")){throw 'No helper PID'};$helperPid=[int](Get-Content "$launch.pid" -Raw)
 [IO.File]::WriteAllText("$data\update.lock",(@{type='update';pid=$helperPid;date=[DateTime]::UtcNow.ToString('o')}|ConvertTo-Json -Compress))
 [IO.File]::WriteAllText("$data\parent-exit",'fixture close');if(!$parent.WaitForExit(3000)){throw 'fixture parent did not exit'}
 if($scenario -eq 'background'){
  Wait-During {!(Test-Path "$data\update.lock")} 30
  if(Test-Path "$desc.ready"){throw 'Background update created UI'}
  if(Test-Path "$data\restart-proof"){throw 'Background update relaunched app'}
  "PASS background: no presentation, no restart";continue
 }
 if((Get-Content "$desc.ready" -Raw) -ne $token){throw 'No native window readiness'}
 $observer=$null;Wait-During {$script:observer=Get-CimInstance Win32_Process -Filter "Name='AssistantPlanning-UpdateLauncher.exe'"|Where-Object {$_.CommandLine -like "*--observe*" -and $_.CommandLine -like "*$desc*"}|Select-Object -First 1;return $null -ne $script:observer} 10
 $op=[Diagnostics.Process]::GetProcessById([int]$observer.ProcessId)
 Wait-During {$op.Refresh();return !$op.HasExited -and $op.MainWindowHandle -ne 0} 10
 Wait-During {try{$v=Get-Content "$data\update-progress.json" -Raw|ConvertFrom-Json;return $v.percent -eq $(if($scenario -eq "busy-window"){0}else{42})}catch{return $false}} 7;Capture $op "$scenario-progress"
 # A deliberate close request must not terminate the active update presentation.
 [FixtureWindow]::PostMessage($op.MainWindowHandle,0x0010,[IntPtr]::Zero,[IntPtr]::Zero)|Out-Null;Start-Sleep -Milliseconds 300;$op.Refresh();if($op.HasExited){throw "Active progress unexpectedly closed; outcome $(Get-Content "$desc.outcome" -Raw -ErrorAction SilentlyContinue)"}
 if($scenario -eq 'success'){
  Wait-During {Test-Path "$data\restart-proof"} 30
  if((Get-Content "$data\restart-proof" -Raw).Trim() -ne '--skip-update' -or (Get-Content "$desc.restart" -Raw) -ne $token){throw 'Restart not unique or skip flag missing'}
  if(!$op.WaitForExit(5000)){throw 'Success presentation did not close'}
  "PASS native success: visible window before update, close guarded, exact one-time restart after completed journal and helper exit"
 }else{
  Wait-During {!(Test-Path "$data\update.lock")} 30;Start-Sleep -Milliseconds 900;$op.Refresh()
  if($op.HasExited -or (Test-Path "$data\restart-proof") -or (Test-Path "$desc.restart")){throw 'Failure presentation or no-restart guard violated'}
  Capture $op "$scenario-terminal"
  $reopen=[FixtureWindow]::FindExactButton($op.MainWindowHandle,"Rouvrir l'application")
  if($scenario -in @('safe-old','dead-worker-old')){
   if($reopen -eq [IntPtr]::Zero){throw 'Verified previous version did not offer reopen'}
   if(![FixtureWindow]::PostMessage($reopen,0x00F5,[IntPtr]::Zero,[IntPtr]::Zero)){throw 'Exact WinForms button could not be clicked'}
   Wait-During {Test-Path "$data\restart-proof"} 10
   if((Get-Content "$data\restart-proof" -Raw).Trim() -ne '--skip-update' -or (Get-Content "$desc.restart-old" -Raw) -ne $token -or (Test-Path "$desc.restart")){throw 'Old reopen not unique or skip flag missing'}
   if(!$op.WaitForExit(5000)){throw 'Old reopen presentation did not close'}
   if($scenario -eq 'dead-worker-old' -and !(Test-Path -LiteralPath "$data\sync-worker.lock")){throw 'Dead worker lease removed by observer'}
   "PASS ${scenario}: explicit accessible button only, one restart --skip-update after proof"
  }else{
   if($reopen -ne [IntPtr]::Zero){throw 'Ambiguous or unrelated failure offered old reopen'}
   [FixtureWindow]::PostMessage($op.MainWindowHandle,0x0010,[IntPtr]::Zero,[IntPtr]::Zero)|Out-Null
   if(!$op.WaitForExit(5000)){throw 'Failure window not closeable'}
   "PASS ${scenario}: terminal error visible, no restart/reopen"
  }
 }
}
