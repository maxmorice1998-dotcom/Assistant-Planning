$ErrorActionPreference='Stop'
$root=Split-Path $PSScriptRoot -Parent
if(!(Test-Path "$root\DEV_ONLY")){throw 'Isolated fixture only'}
Add-Type -AssemblyName System.Windows.Forms,System.Drawing,System.Web.Extensions
[Windows.Forms.Application]::EnableVisualStyles()
$assembly=[Reflection.Assembly]::LoadFile("$root\SDIS-Collegues.exe")
$type=$assembly.GetType('MainForm');$flags=[Reflection.BindingFlags]'Instance,NonPublic';$sf=[Reflection.BindingFlags]'Static,Public,NonPublic'
$type.GetField('SyntheticDpi',$sf).SetValue($null,$true)
function Assert($cond,[string]$message){if(!$cond){throw $message}}
function Descendants($control){foreach($c in $control.Controls){$c;Descendants $c}}
foreach($scale in @(1.0,1.25,1.5,2.0)){
 $type.GetField('PreviewScale',$sf).SetValue($null,[single]$scale)
 $form=[Activator]::CreateInstance($type,[object[]]@($true,$true));$form.Opacity=0
 try{
  $form.PreviewDesign('nominal');$form.Show();[Windows.Forms.Application]::DoEvents()
  $button=$type.GetField('settingsButton',$flags).GetValue($form)
  Assert ($button.Visible -and $button.Enabled) 'Settings button not discoverable'
  Assert (@($form.Controls.Find('modeSettingsButton',$true)).Count -eq 0) 'Redundant addresses shortcut exists'
  foreach($name in @('agattBadge','googleBadge','dendreoBadge')){
   $badge=$type.GetField($name,$flags).GetValue($form)
   Assert ($badge.VerifiedIcon -and $badge.AccessibleDescription.Length -gt 0 -and $badge.Text.Length -gt 0) 'Verified icon is not accessible'
  }
  $script:done=$false;$script:errorMessage=$null;$timer=[Windows.Forms.Timer]::new();$timer.Interval=120
  $timer.add_Tick({
   $dialog=@([Windows.Forms.Application]::OpenForms|Where-Object {$_ -ne $form -and $_.Text -like 'Param*tres Assistant Planning'})|Select-Object -First 1
   if(!$dialog){return}
   $timer.Stop();$dialog.Opacity=0
   try{
    $controls=@(Descendants $dialog)
    $source=@($controls|Where-Object Text -eq 'AGATT : source obligatoire')
    Assert ($source.Count -eq 1 -and $source[0] -is [Windows.Forms.Label]) 'AGATT must be a non-interactive required source'
    $radios=@($controls|Where-Object {$_ -is [Windows.Forms.RadioButton] -and $_.Text -in @('Google Agenda uniquement','Dendreo uniquement','Google Agenda et Dendreo')})
    Assert ($radios.Count -eq 3) 'Three destination choices missing'
    $de=@($controls|Where-Object AccessibleName -eq 'Adresse Dendreo')[0]
        Assert ($null -ne $de) 'Dendreo address field missing'
    $status=@($controls|Where-Object AccessibleName -eq 'Indiquer le statut mensuel dans Dendreo')
    Assert ($status.Count -eq 1 -and $status[0] -is [Windows.Forms.CheckBox] -and !$status[0].Checked -and $status[0].Visible) 'Monthly status checkbox must be visible and opt-in'
    foreach($choice in $radios){
     $choice.Checked=$true;[Windows.Forms.Application]::DoEvents()
     Assert (@($radios|Where-Object Checked).Count -eq 1) 'Must select exactly one mode'
          Assert ($de.Enabled -eq ($choice.Text -ne 'Google Agenda uniquement')) 'Disabled Dendreo control does not follow selected mode'
     Assert ($status[0].Enabled -eq ($choice.Text -ne 'Google Agenda uniquement')) 'Monthly status control must follow Dendreo selection'
    }
    $script:done=$true
   }catch{$script:errorMessage=$_.Exception.Message}finally{$dialog.DialogResult=[Windows.Forms.DialogResult]::Cancel;$dialog.Close()}
  })
  $timer.Start()
  try{$button.PerformClick()}finally{$timer.Stop();$timer.Dispose()}
  Assert ($script:done -and !$script:errorMessage) ("Settings failed: "+$script:errorMessage)
  "PASS native settings button, required source, three mutually exclusive destination choices, conditional address, accessible checks: scale $scale"
 }finally{$form.Close();$form.Dispose()}
}