$ErrorActionPreference='Stop'
$root=Split-Path $PSScriptRoot -Parent
if(!(Test-Path "$root\DEV_ONLY")){throw 'Isolated test only'}
Add-Type -AssemblyName System.Windows.Forms,System.Drawing,System.Web.Extensions
$assembly=[Reflection.Assembly]::LoadFile("$root\SDIS-Collegues.exe")
$type=$assembly.GetType('MainForm');$flags=[Reflection.BindingFlags]'Instance,NonPublic';$sf=[Reflection.BindingFlags]'Static,Public,NonPublic'
$json=[System.Web.Script.Serialization.JavaScriptSerializer]::new()
$out=Join-Path $root 'connection-previews';New-Item -ItemType Directory -Force $out|Out-Null
$form=[Activator]::CreateInstance($type,[object[]]@($true,$true))
function Summary($label,$rgb,[string]$name){
 if($label.ForeColor.ToArgb() -ne $rgb.ToArgb()){throw "$name wrong color: $($label.ForeColor)"}
 $bmp=[Drawing.Bitmap]::new($form.Width,$form.Height)
 try{$form.DrawToBitmap($bmp,[Drawing.Rectangle]::new(0,0,$bmp.Width,$bmp.Height));$bmp.Save((Join-Path $out "$name.png"))}finally{$bmp.Dispose()}
 "PASS $name : $($label.Text), $($label.ForeColor)"
}
try{
 $form.Opacity=0;$form.Show();[Windows.Forms.Application]::DoEvents()
 $summary=$type.GetField('summary',$flags).GetValue($form);$theme=$assembly.GetType('PremiumTheme')
 $success=$theme.GetField('HeroGreen',$sf).GetValue($null);$warning=$theme.GetField('HeroAmber',$sf).GetValue($null);$errColor=$theme.GetField('HeroError',$sf).GetValue($null);$neutral=$theme.GetField('HeroMuted',$sf).GetValue($null)
 function Status([string]$mode,[string]$a,[string]$g,[string]$d,[bool]$compatible=$true){
  $payload=$json.DeserializeObject('{"profile":{"syncMode":"'+$mode+'","agattUrl":"https://agatt-prod.sdis14.fr/","dendreoBaseUrl":"https://formation.pompiers-14.org/","compatible":'+$compatible.ToString().ToLowerInvariant()+'},"agattStatus":'+$a+',"googleStatus":'+$g+',"dendreoStatus":'+$d+'}')
  $type.GetMethod('ApplyStatus',$flags).Invoke($form,[object[]]@($payload))|Out-Null
  [Windows.Forms.Application]::DoEvents()
 }
 $pending='{"connected":false}';$verified='{"connected":true}';$bad='{"configured":false,"connected":false}';
 Status google-dendreo $pending $pending $pending
 Summary $summary $neutral 'pending'
 Status google-dendreo $verified $pending $verified
 Summary $summary $warning 'partial'
 $type.GetMethod('MarkConnectionVerified',$flags).Invoke($form,[object[]]@('google'))|Out-Null
 Summary $summary $success 'verified-after-click'
 Status google-dendreo $verified $verified $verified
 Summary $summary $success 'verified-after-status'
 Status google-dendreo $verified $bad $verified
 Summary $summary $errColor 'actual-config-error'
 Status google-only $verified $verified $bad
 Summary $summary $success 'google-only'
 Status dendreo-only $verified $bad $verified
 Summary $summary $success 'dendreo-only'
 Status google-dendreo $verified $verified $verified $false
 Summary $summary $errColor 'incompatible'
 $data=$json.DeserializeObject('{"status":"partial","services":{"agatt":{"status":"ok"},"google":{"status":"ok"},"dendreo":{"status":"error","message":"Conflits Dendreo : blocs existants conserves, nettoyage reporte."}},"results":[{"changes":[{"service":"Dendreo","operation":"conflict","date":"2027-01-20"},{"service":"Dendreo","operation":"conflict","date":"2027-01-20"},{"service":"Google Agenda","operation":"updated","date":"2027-01-21"},{"service":"Dendreo","operation":"conflict","date":"2027-01-24"}]}]}')
 $notice=$type.GetMethod('BuildSyncNotice',$flags).Invoke($form,[object[]]@($data))
 if($notice.Item1 -ne 'Synchronisation partielle' -or $notice.Item2 -notmatch '20/01/2027, 24/01/2027' -or $notice.Item2 -match '21/01/2027'){throw "Conflict notice incorrect $notice"}
 'PASS confirmed partial report retains actual Dendreo conflict dates only; deduplicated and sorted'
}finally{$form.Close();$form.Dispose()}
