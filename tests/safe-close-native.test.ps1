$ErrorActionPreference='Stop'
$root=Split-Path $PSScriptRoot -Parent
if(!(Test-Path "$root\DEV_ONLY")){throw 'Isolated fixture only'}
Add-Type -AssemblyName System.Windows.Forms,System.Drawing,System.Web.Extensions
[Windows.Forms.Application]::EnableVisualStyles()
$a=[Reflection.Assembly]::LoadFile("$root\SDIS-Collegues.exe");$t=$a.GetType('MainForm');$flags=[Reflection.BindingFlags]'Instance,NonPublic';$sf=[Reflection.BindingFlags]'Static,Public,NonPublic'
$t.GetField('SyntheticDpi',$sf).SetValue($null,$true)
function Assert($cond,[string]$message){if(!$cond){throw $message}}
function Field($f,$n){$t.GetField($n,$flags).GetValue($f)}
function Closing($f){$e=[Windows.Forms.FormClosingEventArgs]::new([Windows.Forms.CloseReason]::UserClosing,$false);[Windows.Forms.Form].GetMethod('OnFormClosing',$flags).Invoke($f,[object[]]@($e))|Out-Null;return $e}
$json=[System.Web.Script.Serialization.JavaScriptSerializer]::new()
foreach($scale in @(1.0,1.25,1.5,2.0)){
 $t.GetField('PreviewScale',$sf).SetValue($null,[single]$scale)
 $f=[Activator]::CreateInstance($t,[object[]]@($true,$true));$f.Opacity=0;$worker=$null
 try{
  $f.Show();[Windows.Forms.Application]::DoEvents()
  $info=[Diagnostics.ProcessStartInfo]::new((Join-Path $env:WINDIR 'System32\WindowsPowerShell\v1.0\powershell.exe'),'-NoProfile -NonInteractive -Command "Start-Sleep -Seconds 30"');$info.UseShellExecute=$false;$info.CreateNoWindow=$true;$info.WindowStyle=[Diagnostics.ProcessWindowStyle]::Hidden
  $worker=[Diagnostics.Process]::Start($info)
  $t.GetField('activeRequest',$flags).SetValue($f,$worker)
  $t.GetMethod('SetBusy',$flags).Invoke($f,[object[]]@($true,'Synchronisation fictive',$true,$false))|Out-Null
  $decision=Closing $f
  Assert ($decision.Cancel -and (Field $f 'busy') -and !$worker.HasExited) 'Close during synchronization is not protected'
  Assert ((Field $f 'progressDuration').Text.Contains('Attendez la fin')) 'No understandable feedback when closure blocked'
  Assert ((Closing $f).Cancel -and !$worker.HasExited) 'Repeated close attempt killed worker'
  $t.GetField('activeRequest',$flags).SetValue($f,$null)
  $t.GetMethod('SetBusy',$flags).Invoke($f,[object[]]@($false,'',$false,$false))|Out-Null
  Assert (!(Field $f 'syncCloseAttempted')) 'Close warning survives synchronization'
  $report=$json.DeserializeObject('{"ok":true,"status":"ok","syncMode":"google-only","message":"Synchronisation terminee. Planning verifie. 14 journee(s) TMJ ignoree(s).","summary":{"guardsAnalyzed":20,"googleAdded":1,"googleUpdated":0,"googleRemoved":2},"services":{"agatt":{"status":"ok","tmjIgnored":14},"google":{"status":"ok"},"dendreo":{"status":"disabled"}}}')
  $t.GetMethod('SetDashboardResult',$flags).Invoke($f,[object[]]@($report,'legacy text'))|Out-Null
  $detail=Field $f 'resultDetails';$diag=Field $f 'resultDiagnostics'
  Assert ($detail -match 'Mode exécuté' -and $detail -match '1 ajout, 0 modification, 2 retraits' -and $detail -notmatch 'Planning vérifié|legacy text') 'Displayed summary is not concise'
  Assert ($diag -match 'Planning vérifié' -and $diag -match '14 journées TMJ ignorées' -and $diag -notmatch 'Dendreo') 'Diagnostic missing, inaccurate or unaccented'
  $dialog=$t.GetMethod('BuildNoticeDialog',$flags).Invoke($f,[object[]]@('Dernier résultat',$detail,[Drawing.Color]::Black,$diag,[Drawing.Size]::new(900,600)))
  try{$dialog.Show();[Windows.Forms.Application]::DoEvents();$button=$dialog.Controls.Find('noticeDetails',$true)[0];$body=$dialog.Controls.Find('noticeBody',$true)[0];Assert ($button.Text -eq 'Diagnostic' -and $button.Visible -and $button.Enabled -and $body.Text -notmatch 'Planning vérifié') 'Diagnostic must remain separate and available';if($scale -eq 1){$bmp=[Drawing.Bitmap]::new($dialog.Width,$dialog.Height);try{$dialog.DrawToBitmap($bmp,[Drawing.Rectangle]::new(0,0,$bmp.Width,$bmp.Height));$bmp.Save("$root\preview-clean-result.png",[Drawing.Imaging.ImageFormat]::Png)}finally{$bmp.Dispose()}}}finally{$dialog.Close();$dialog.Dispose()}
  Assert (!(Closing $f).Cancel) 'Idle close prevented'
  "PASS sync close twice blocked; synthetic worker preserved; idle close; concise report, correct French counts/diagnostics; DPI $scale"
 }finally{if($worker -ne $null){if(!$worker.HasExited){$worker.Kill();$worker.WaitForExit(5000)|Out-Null};$worker.Dispose()};$f.Dispose()}
}