$ErrorActionPreference='Stop'
$root=Split-Path $PSScriptRoot -Parent
if(!(Test-Path "$root\DEV_ONLY")){throw 'Preview only'}
Add-Type -AssemblyName System.Windows.Forms,System.Drawing,System.Web.Extensions
$assembly=[Reflection.Assembly]::LoadFile("$root\SDIS-Collegues.exe")
$type=$assembly.GetType('MainForm')
$flags=[Reflection.BindingFlags]'Instance,NonPublic'
$sf=[Reflection.BindingFlags]'Static,Public,NonPublic'
$type.GetField('SyntheticDpi',$sf).SetValue($null,$true)
function Assert($cond,[string]$message){if(!$cond){throw $message}}
function Get-Field($obj,$name){$obj.GetType().GetField($name,$flags).GetValue($obj)}
function Invoke-Private($obj,$name,$parameters){$obj.GetType().GetMethod($name,$flags).Invoke($obj,[object[]]$parameters)}
foreach($scale in @(1,1.25,1.5,2)){
 $type.GetField('PreviewScale',$sf).SetValue($null,[single]$scale)
 $form=[Activator]::CreateInstance($type,[object[]]@($true,$true))
 try{
  $form.Opacity=0;$form.ClientSize=[Drawing.Size]::new([int](1040*$scale),[int](710*$scale))
  $form.PreviewDesign('partial');$form.Show();[Windows.Forms.Application]::DoEvents()
  $button=Get-Field $form 'syncButton';$history=Get-Field $form 'historyButton';$report=Get-Field $form 'reportCard'
  Assert ($button.Visible -and $button.Enabled) "CTA inaccessible at $scale"
  Assert ($report.ClientRectangle.Contains($history.Bounds)) "History clips at $scale"
  Assert ($report.Bottom -le $form.AutoScrollMinSize.Height+20) "Report beyond scroll area at $scale"
  $form.PreviewDesign('busy');[Windows.Forms.Application]::DoEvents()
  Assert ((Get-Field $form 'busyPanel').Visible -and !(Get-Field $form 'heroCard').Visible) "Progress overlay incorrect at $scale"
  Assert ((Get-Field $form 'syncProgress').Value -eq 62) 'Progress count incorrect'
  Assert (!$button.Enabled) 'Action enabled during sync'
  Invoke-Private $form 'SetBusy' @($false,'',$false,$false)|Out-Null
  Assert ($button.Enabled -and $button.Visible) 'CTA not restored'
  $focus=$form.SelectNextControl($null,$true,$true,$true,$true)
  Assert $focus 'No keyboard focus'
  $watch=[Diagnostics.Stopwatch]::StartNew()
  for($i=0;$i -lt 20;$i++){$form.ClientSize=[Drawing.Size]::new([int]((640+($i%4)*120)*$scale),[int](600*$scale));$form.PerformLayout();[Windows.Forms.Application]::DoEvents()}
  $watch.Stop(); "PASS dashboard $scale, keyboard focus, busy state, 20 relayouts_ms=$($watch.ElapsedMilliseconds)"
 }finally{$form.Close();$form.Dispose()}
}
$type.GetField('PreviewScale',$sf).SetValue($null,[single]1)
$form=[Activator]::CreateInstance($type,[object[]]@($true,$true))
try{
 $form.Opacity=0;$form.ClientSize=[Drawing.Size]::new(1040,710);$form.PreviewDesign('calendar');$form.Show();[Windows.Forms.Application]::DoEvents()
 $panel=Get-Field $form 'calendarPreview'
 $agenda=@($panel.Controls|Where-Object {$_.GetType().Name -eq 'Planning28Agenda'})[0]
 Assert ($null -ne $agenda) 'Calendar not visible'
 $canvas=Get-Field $agenda 'canvas';$days=Get-Field $agenda 'days';$first=Get-Field $agenda 'first'
 Assert ($days.Length -eq 28) '28 days missing'
 foreach($day in $days){Assert ($canvas.ClientRectangle.Contains($day)) 'Calendar day outside bounds'}
 Invoke-Private $agenda 'SelectDay' @($first.AddDays(1))|Out-Null
 Assert ((Get-Field $agenda 'detail').Text -match 'CONFLIT') 'Conflict explanation missing'
 [Windows.Forms.Control].GetMethod('OnKeyDown',$flags).Invoke($canvas,[object[]]@([Windows.Forms.KeyEventArgs]::new([Windows.Forms.Keys]::Right)))|Out-Null
 Assert ((Get-Field $agenda 'selectedDay') -eq $first.AddDays(2)) 'Arrow did not advance'
 Invoke-Private $form 'BackToDashboard' @()|Out-Null
 Assert ((Get-Field $form 'heroCard').Visible) 'Calendar back failed'
 'PASS calendar bounds, conflict details, keyboard and back'
}finally{$form.Close();$form.Dispose()}
function Lum([string]$hex){$acc=0;$weights=@(.2126,.7152,.0722);for($i=0;$i -lt 3;$i++){$v=[Convert]::ToInt32($hex.Substring($i*2,2),16)/255;$l=if($v -le .04045){$v/12.92}else{[Math]::Pow(($v+.055)/1.055,2.4)};$acc+=$l*$weights[$i]};$acc}
foreach($pair in @(@('1A2739','FFFFFF'),@('536276','FFFFFF'),@('1954BD','FFFFFF'),@('166C43','FFFFFF'),@('955500','FFFFFF'),@('A32B2B','FFFFFF'),@('955500','EAF1FC'))){$l1=Lum $pair[0];$l2=Lum $pair[1];$r=([Math]::Max($l1,$l2)+.05)/([Math]::Min($l1,$l2)+.05);Assert ($r -ge 4.5) "Contrast failed";"PASS contrast $($pair[0])/$($pair[1]): $([Math]::Round($r,2))"}
