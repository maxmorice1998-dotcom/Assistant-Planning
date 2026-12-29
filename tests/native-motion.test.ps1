$ErrorActionPreference='Stop'
$r=Split-Path $PSScriptRoot -Parent
if(!(Test-Path "$r\DEV_ONLY")){throw 'isolated prototype only'}
Add-Type -AssemblyName System.Windows.Forms,System.Drawing
[Windows.Forms.Application]::EnableVisualStyles()
$a=[Reflection.Assembly]::LoadFile("$r\SDIS-Collegues.exe")
$non=[Reflection.BindingFlags]'Instance,NonPublic';$stat=[Reflection.BindingFlags]'Static,Public,NonPublic'
function Assert($cond,[string]$message){if(!$cond){throw $message}}
function Pump([int]$ms){$s=[Diagnostics.Stopwatch]::StartNew();while($s.ElapsedMilliseconds -lt $ms){[Windows.Forms.Application]::DoEvents();Start-Sleep -Milliseconds 10}}
function Value($o,$field){$o.GetType().GetField($field,$non).GetValue($o)}
$theme=$a.GetType('PremiumTheme');$enabled=$theme.GetProperty('AnimationsEnabled',$stat).GetValue($null,$null)
$curve=$a.GetType('NativeMotion').GetMethod('Ease',$stat)
Assert ($curve.Invoke($null,@([single]0)) -eq 0 -and $curve.Invoke($null,@([single]1)) -eq 1) 'curve endpoints'
Assert ($curve.Invoke($null,@([single]0.5)) -gt 0.5) 'ease-out expected'
$f=[Windows.Forms.Form]::new();$f.Opacity=0;$f.ClientSize=[Drawing.Size]::new(480,240)
$b=[Activator]::CreateInstance($a.GetType('PillButton'));$b.Text='Synchroniser';$b.Bounds=[Drawing.Rectangle]::new(10,10,180,42)
$panel=[Activator]::CreateInstance($a.GetType('RoundedPanel'));$panel.BackColor=[Drawing.Color]::White;$panel.Bounds=[Drawing.Rectangle]::new(10,75,240,100)
$bar=[Activator]::CreateInstance($a.GetType('PremiumProgressBar'));$bar.Bounds=[Drawing.Rectangle]::new(10,190,200,12)
$f.Controls.AddRange(@($b,$panel,$bar));$f.Show();Pump 40
try{
 $enter=$b.GetType().GetMethod('OnMouseEnter',$non);$leave=$b.GetType().GetMethod('OnMouseLeave',$non)
 $enter.Invoke($b,@([EventArgs]::Empty));Pump 170;Assert ((Value $b 'hoverAmount') -ge 0.99) 'hover must settle fully'
 $down=$b.GetType().GetMethod('OnMouseDown',$non);$up=$b.GetType().GetMethod('OnMouseUp',$non)
 $event=[Windows.Forms.MouseEventArgs]::new([Windows.Forms.MouseButtons]::Left,1,30,20,0)
 $down.Invoke($b,@($event));Pump 170;Assert ((Value $b 'pressAmount') -ge 0.99) 'press must settle fully'
 $up.Invoke($b,@($event));$leave.Invoke($b,@([EventArgs]::Empty));Pump 170;Assert ((Value $b 'hoverAmount') -le 0.01 -and (Value $b 'pressAmount') -le 0.01) 'release must settle'
 $enter.Invoke($b,@([EventArgs]::Empty));$b.Visible=$false;Pump 40;Assert ((Value $b 'hoverAmount') -eq 0) 'hidden button must reset'
 $timer=Value $b 'motionTimer';Assert ($null -eq $timer -or !$timer.Enabled) 'hidden button leaked timer'
 $b.Visible=$true;$b.Enabled=$false;Assert ((Value $b 'pressAmount') -eq 0) 'disabled button must remain inactive'
 $panel.GetType().GetMethod('Reveal').Invoke($panel,@());Pump 190;Assert ($panel.BackColor.ToArgb() -eq [Drawing.Color]::White.ToArgb()) 'screen cue failed to restore color'
 $panel.GetType().GetMethod('Reveal').Invoke($panel,@());$panel.Visible=$false;Pump 50;Assert ($panel.BackColor.ToArgb() -eq [Drawing.Color]::White.ToArgb()) 'hidden panel failed to restore color'
 $bar.Value=25;$bmp=[Drawing.Bitmap]::new($bar.Width,$bar.Height);try{$bar.DrawToBitmap($bmp,[Drawing.Rectangle]::new(0,0,$bar.Width,$bar.Height));Assert ($bar.Value -eq 25) 'visual changed actual progress';$inside=$bmp.GetPixel(20,6);$outside=$bmp.GetPixel(130,6);Assert ($inside.ToArgb() -ne $outside.ToArgb()) 'progress fill missing';if(![Windows.Forms.SystemInformation]::HighContrast){Assert ($outside.ToArgb() -eq [Drawing.Color]::FromArgb(209,222,244).ToArgb()) 'gradient extends beyond validated progress'}}finally{$bmp.Dispose()}
 "PASS native hover/press, timer cleanup, screen cue bounded, actual progress unchanged; OS motion enabled=$enabled"
}finally{$f.Close();$f.Dispose()}