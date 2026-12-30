$ErrorActionPreference='Stop'
$root=Split-Path $PSScriptRoot -Parent
if(!(Test-Path "$root\DEV_ONLY")){throw 'Isolated fixture only'}
Add-Type -AssemblyName System.Windows.Forms,System.Drawing,System.Web.Extensions
[Windows.Forms.Application]::EnableVisualStyles()
$a=[Reflection.Assembly]::LoadFile("$root\SDIS-Collegues.exe");$t=$a.GetType('MainForm');$flags=[Reflection.BindingFlags]'Instance,NonPublic';$sf=[Reflection.BindingFlags]'Static,Public,NonPublic';$t.GetField('SyntheticDpi',$sf).SetValue($null,$true)
$json=[System.Web.Script.Serialization.JavaScriptSerializer]::new()
foreach($scale in @(1.0,1.25,1.5,2.0)){
 $t.GetField('PreviewScale',$sf).SetValue($null,[single]$scale)
 $f=[Activator]::CreateInstance($t,[object[]]@($true,$true));$f.Opacity=0
 try{$f.PreviewDesign('nominal');$f.Show();[Windows.Forms.Application]::DoEvents();$badge=$t.GetField('googleBadge',$flags).GetValue($f);$method=$t.GetMethod('Badge',$flags);foreach($reason in @('account_mismatch','account_unverified','connection_interrupted')){$state=$json.DeserializeObject('{"connected":false,"configured":true,"reconnect":true,"reason":"'+$reason+'"}');$connected=$method.Invoke($f,[object[]]@($badge,'Google Agenda',$state));$expected=if($reason -eq 'account_mismatch'){'Compte Google différent'}elseif($reason -eq 'account_unverified'){'Compte Google non confirmé'}else{'Connexion Google interrompue'};if($connected -or $badge.Text -ne $expected -or $badge.AccessibleDescription -ne $expected){throw "Wrong identity badge at $scale : connected=$connected text=$($badge.Text) expected=$expected accessible=$($badge.AccessibleDescription)"}};"PASS Google identity error and accessible wording at DPI $scale"}finally{$f.Dispose()}
}
