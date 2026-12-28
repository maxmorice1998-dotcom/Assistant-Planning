$ErrorActionPreference='Stop'
$root=Split-Path $PSScriptRoot -Parent
if(!(Test-Path "$root\DEV_ONLY")){throw 'Preview only'}
Add-Type -AssemblyName System.Windows.Forms,System.Drawing
$assembly=[Reflection.Assembly]::LoadFile("$root\SDIS-Collegues.exe")
$type=$assembly.GetType('PremiumTimePicker')
$flags=[Reflection.BindingFlags]'Instance,NonPublic'
function Assert($cond,[string]$message){if(!$cond){throw $message}}
function Get-Field($obj,$name){$obj.GetType().GetField($name,$flags).GetValue($obj)}
function Clock($control){$control.Value.ToString('HH:mm',[Globalization.CultureInfo]::InvariantCulture)}
function Key($control,$key){[Windows.Forms.Control].GetMethod('OnKeyDown',$flags).Invoke($control,[object[]]@([Windows.Forms.KeyEventArgs]::new($key)))|Out-Null}
foreach($scale in @(1,1.25,1.5,2)){
 $font=[Drawing.Font]::new('Segoe UI',[single](14*$scale),[Drawing.FontStyle]::Bold);$small=[Drawing.Font]::new('Segoe UI',[single](10*$scale))
 $control=[Activator]::CreateInstance($type,[object[]]@($font,$small));$form=[Windows.Forms.Form]::new()
 try{
  $form.Opacity=0;$form.StartPosition='CenterScreen';$form.ClientSize=[Drawing.Size]::new([int](360*$scale),[int](360*$scale));$control.Size=[Drawing.Size]::new([int](142*$scale),[int](46*$scale));$control.Location=[Drawing.Point]::new([int](30*$scale),[int](260*$scale));$form.Controls.Add($control);$form.Show();[Windows.Forms.Application]::DoEvents()
  $input=Get-Field $control 'input';$arrow=Get-Field $control 'arrow';$housing=Get-Field $control 'housing'
  Assert ((Clock $control) -eq '07:00') 'default'
  $input.Text='23:59';Assert ($control.IsValid -and (Clock $control) -eq '23:59') 'typed 23:59'
  $input.Text='00:00';Assert ($control.IsValid -and (Clock $control) -eq '00:00') 'typed midnight'
  foreach($bad in @('25:80','24:00','12:60','07:60','12:30xyz','99:99')){$input.Text=$bad;Assert ($control.IsValid -and $input.Text -eq '00:00' -and $control.RejectedEdit) "invalid full value displayed: $bad"}
  $input.SelectAll();$input.SelectedText='25:80';Assert ($input.Text -eq '00:00' -and $control.RejectedEdit) 'invalid paste changed previous valid time'
  $input.SelectAll();$input.SelectedText='07:15';Assert ($control.IsValid -and (Clock $control) -eq '07:15') 'valid pasted selection rejected'
  $input.Text='';Assert (!$control.IsValid -and $input.Text -eq '') 'blank not permitted or valid'
  foreach($part in @('2','23','23:','23:5')){$input.Text=$part;Assert (!$control.IsValid -and $input.Text -eq $part) "valid prefix rejected: $part"}
  $input.Text='23:9';Assert ($input.Text -eq '23:5' -and $control.RejectedEdit) 'invalid prefix was retained'
  $input.Text='23:59';Assert ($control.IsValid -and (Clock $control) -eq '23:59') 'completed prefix rejected'
  $control.Value=[DateTime]::Today.AddHours(13).AddMinutes(7);Assert ((Clock $control) -eq '13:07') 'loaded setting'
  Key $input ([Windows.Forms.Keys]::Up);Assert ((Clock $control) -eq '13:22') 'keyboard increments'
  Key $input ([Windows.Forms.Keys]::Down);Assert ((Clock $control) -eq '13:07') 'keyboard decrements'
  $menu=$control.OpenPopup();[Windows.Forms.Application]::DoEvents();Assert ($null -ne $menu -and !$menu.IsDisposed) 'open'
  $list=Get-Field $control 'options';Assert ($list.Items.Count -eq 49 -and $list.SelectedItem -eq '13:07') 'exact precision lost from list'
  Assert ($menu.Height -lt $list.Items.Count*$list.ItemHeight) 'list not constrained'
  $work=[Windows.Forms.Screen]::FromControl($form).WorkingArea
  Assert ($work.Contains($menu.Bounds)) 'popup exceeds screen'
  Assert ($menu.Bottom -le $control.PointToScreen([Drawing.Point]::Empty).Y) 'popup not placed above when needed'
  $list.SelectedItem='18:30';Key $list ([Windows.Forms.Keys]::Enter);Assert ((Clock $control) -eq '18:30' -and $null -eq (Get-Field $control 'popup')) 'keyboard selection did not close'
  $menu=$control.OpenPopup();$list=Get-Field $control 'options';Key $list ([Windows.Forms.Keys]::Escape);Assert ($null -eq (Get-Field $control 'popup')) 'escape failed'
  $menu=$control.OpenPopup();$list=Get-Field $control 'options';$list.SelectedItem='18:00';$list.TopIndex=[Math]::Max(0,$list.SelectedIndex-1);$r=$list.GetItemRectangle($list.SelectedIndex);[Windows.Forms.Control].GetMethod('OnMouseClick',$flags).Invoke($list,[object[]]@([Windows.Forms.MouseEventArgs]::new([Windows.Forms.MouseButtons]::Left,1,5,($r.Top+5),0)))|Out-Null;Assert ((Clock $control) -eq '18:00' -and $null -eq (Get-Field $control 'popup')) 'mouse selection failed'
  $menu=$control.OpenPopup();[Windows.Forms.Form].GetMethod('OnDeactivate',$flags).Invoke($menu,[object[]]@([EventArgs]::Empty))|Out-Null;Assert ($null -eq (Get-Field $control 'popup')) 'external deactivation failed'
  $control.Enabled=$false;Assert ($null -eq $control.OpenPopup() -and !$input.Enabled -and !$arrow.Enabled) 'disabled'
  $control.Enabled=$true;$control.Value=[DateTime]::Today.AddHours(15).AddMinutes(6);$fixture=[ordered]@{autoSyncMode='daily';autoSyncTime=(Clock $control)}|ConvertTo-Json;$loaded=$fixture|ConvertFrom-Json;$control.Value=[DateTime]::ParseExact($loaded.autoSyncTime,'HH:mm',[Globalization.CultureInfo]::InvariantCulture);Assert ((Clock $control) -eq '15:06') 'preference round trip'
  foreach($child in $housing.Controls){Assert ($housing.ClientRectangle.Contains($child.Bounds)) "child clipped $scale"}
  Assert ($input.Focus()) 'keyboard focus'
  "PASS scale $scale, unified input, schedule bounds, keyboard/mouse menu, outside/Escape, precise choice, disabled, HH:mm round trip, focus"
 }finally{$form.Close();$form.Dispose();$font.Dispose();$small.Dispose()}
}
# Windows control semantics retained (no app/backend).
$form=[Windows.Forms.Form]::new();$form.Opacity=0
try{
 $radioType=$assembly.GetType('PremiumRadioButton');$checkType=$assembly.GetType('PremiumCheckBox')
 $a=[Activator]::CreateInstance($radioType);$b=[Activator]::CreateInstance($radioType);$c=[Activator]::CreateInstance($checkType)
 $a.Text='Premier';$b.Text='Second';$c.Text='Option';$a.Location=[Drawing.Point]::new(10,10);$b.Location=[Drawing.Point]::new(10,50);$c.Location=[Drawing.Point]::new(10,90);$form.Controls.AddRange([Windows.Forms.Control[]]@($a,$b,$c));$form.Show();[Windows.Forms.Application]::DoEvents();$a.Checked=$true;$b.PerformClick();Assert ($b.Checked -and !$a.Checked) 'radio group semantics';$c.Checked=$false;[Windows.Forms.Control].GetMethod('OnClick',$flags).Invoke($c,[object[]]@([EventArgs]::Empty))|Out-Null;Assert $c.Checked 'checkbox click';Assert ($a.AccessibilityObject.Role -eq [Windows.Forms.AccessibleRole]::RadioButton -and $c.AccessibilityObject.Role -eq [Windows.Forms.AccessibleRole]::CheckButton) 'accessible role';$c.Enabled=$false;Assert (!$c.Enabled) 'checkbox disabled';'PASS native radio grouping, checkbox click, role and disabled state'
}finally{$form.Close();$form.Dispose()}
