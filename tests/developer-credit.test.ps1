$ErrorActionPreference='Stop'
$root=Split-Path $PSScriptRoot -Parent
if(!(Test-Path "$root\DEV_ONLY")){throw 'Isolated fixture only'}
Add-Type -AssemblyName System.Windows.Forms,System.Drawing,System.Web.Extensions
[Windows.Forms.Application]::EnableVisualStyles()
$assembly=[Reflection.Assembly]::LoadFile("$root\SDIS-Collegues.exe")
$type=$assembly.GetType('MainForm');$flags=[Reflection.BindingFlags]'Instance,NonPublic';$sf=[Reflection.BindingFlags]'Static,Public,NonPublic'
$type.GetField('SyntheticDpi',$sf).SetValue($null,$true)
$credit='D'+[char]0xE9+'velopp'+[char]0xE9+' par Morice Maxime'
$preview=Join-Path $root 'credit-previews';[void][IO.Directory]::CreateDirectory($preview)
foreach($case in @(@(1.0,580,600),@(1.0,1040,710),@(1.25,1042,761),@(1.5,1560,1040),@(2.0,1600,1040))){
 $scale=[single]$case[0];$type.GetField('PreviewScale',$sf).SetValue($null,$scale)
 $form=[Activator]::CreateInstance($type,[object[]]@($true,$true));$form.Opacity=0
 try{
  $form.ClientSize=[Drawing.Size]::new($case[1],$case[2]);$form.Show();[Windows.Forms.Application]::DoEvents()
  $label=$type.GetField('buildInfo',$flags).GetValue($form);$caption=$type.GetField('modeCaption',$flags).GetValue($form);$settings=$type.GetField('settingsButton',$flags).GetValue($form);if($caption.Text.Contains($credit)){throw 'Credit must be in footer, not header'}
  if($label.Text.Contains($credit) -or $label.Text -notmatch '^Version '){throw 'Unexpected credit or missing version'}
  $size=[Windows.Forms.TextRenderer]::MeasureText($label.Text,$label.Font)
  if($size.Width -gt $label.Width -or $size.Height -gt $label.Height -or $label.Bounds.IntersectsWith($settings.Bounds)){throw "Credit clipped at $scale dimensions $size vs $($label.Size)"}
  if($case[0] -eq 1.25){$form.PreviewDesign('nominal');$bmp=[Drawing.Bitmap]::new($form.Width,$form.Height);try{$form.DrawToBitmap($bmp,[Drawing.Rectangle]::new(0,0,$bmp.Width,$bmp.Height));$bmp.Save("$preview\Accueil-credit.png",[Drawing.Imaging.ImageFormat]::Png)}finally{$bmp.Dispose()};$form.PreviewSettings("$preview\Parametres-advanced-credit.png")}
  "PASS credit absent; version visible and not clipped $scale $($case[1])"
 }finally{$form.Close();$form.Dispose()}
}