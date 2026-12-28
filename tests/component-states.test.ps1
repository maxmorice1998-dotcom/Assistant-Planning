$ErrorActionPreference='Stop'
$root=Split-Path $PSScriptRoot -Parent
if(!(Test-Path "$root\DEV_ONLY")){throw 'Preview only'}
Add-Type -AssemblyName System.Windows.Forms,System.Drawing
$assembly=[Reflection.Assembly]::LoadFile("$root\SDIS-Collegues.exe")
$flags=[Reflection.BindingFlags]'Instance,NonPublic'
function Assert($cond,[string]$message){if(!$cond){throw $message}}
function Event($obj,$name,$arg){$obj.GetType().GetMethod($name,$flags).Invoke($obj,[object[]]@($arg))|Out-Null}
function HashBitmap($control){$bmp=[Drawing.Bitmap]::new($control.Width,$control.Height);$ms=[IO.MemoryStream]::new();try{$control.DrawToBitmap($bmp,[Drawing.Rectangle]::new(0,0,$bmp.Width,$bmp.Height));$bmp.Save($ms,[Drawing.Imaging.ImageFormat]::Png);[Convert]::ToBase64String(([Security.Cryptography.SHA256]::Create()).ComputeHash($ms.ToArray()))}finally{$bmp.Dispose();$ms.Dispose()}}
foreach($scale in @(1,1.5,2)){
 $form=[Windows.Forms.Form]::new();$form.Opacity=0;$form.BackColor=[Drawing.Color]::White;$form.ClientSize=[Drawing.Size]::new([int](650*$scale),[int](400*$scale))
 $font=[Drawing.Font]::new('Segoe UI',[single](11*$scale))
 try{
  $form.Show();[Windows.Forms.Application]::DoEvents()
  foreach($name in @('PillButton','PremiumRadioButton','PremiumCheckBox')){
   $type=$assembly.GetType($name);$control=[Activator]::CreateInstance($type);$control.Text='Exemple';$control.Font=$font;$control.Size=[Drawing.Size]::new([int](180*$scale),[int](42*$scale));$form.Controls.Add($control);$control.Show();[Windows.Forms.Application]::DoEvents()
   $normal=HashBitmap $control;Event $control 'OnMouseEnter' ([EventArgs]::Empty);$hover=HashBitmap $control;Assert ($hover -ne $normal) "$name hover unchanged"
   Event $control 'OnMouseDown' ([Windows.Forms.MouseEventArgs]::new([Windows.Forms.MouseButtons]::Left,1,6,6,0));$pressed=HashBitmap $control;Assert ($pressed -ne $hover) "$name pressed unchanged"
   Event $control 'OnMouseUp' ([Windows.Forms.MouseEventArgs]::new([Windows.Forms.MouseButtons]::Left,1,6,6,0));Event $control 'OnMouseLeave' ([EventArgs]::Empty)
   if($name -ne 'PillButton'){$control.Checked=$true;Assert ((HashBitmap $control) -ne $normal) "$name selected unchanged"}
   $control.Enabled=$false;Assert ((HashBitmap $control) -ne $normal) "$name disabled unchanged"
   $control.Enabled=$true;Assert ($control.Focus()) "$name can't focus"
   $form.Controls.Remove($control);$control.Dispose()
   "PASS $name scale $scale, normal/hover/pressed/disabled/focus and selection where relevant"
  }
  $progress=[Activator]::CreateInstance($assembly.GetType('PremiumProgressBar'));$progress.Size=[Drawing.Size]::new([int](260*$scale),[int](12*$scale));$form.Controls.Add($progress);$progress.Value=0;$empty=HashBitmap $progress;$progress.Value=62;Assert ((HashBitmap $progress) -ne $empty) 'progress visual change';Assert ($progress.AccessibilityObject.Value -eq '62 %') 'accessible percentage';$progress.Value=100;Assert ($progress.AccessibilityObject.Value -eq '100 %') 'completion'
  "PASS progress $scale - empty, 62%, completed, accessible value"
 }finally{$form.Close();$form.Dispose();$font.Dispose()}
}
