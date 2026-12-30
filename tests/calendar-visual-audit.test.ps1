param([string]$Root,[Parameter(Mandatory=$true)][string]$Preview,[switch]$Verify,[switch]$Review)
$ErrorActionPreference='Stop'
if(!$Root){$Root=Split-Path $PSScriptRoot -Parent}
if(!(Test-Path "$Root\DEV_ONLY")){throw 'Isolated fixture only'}
Add-Type -AssemblyName System.Windows.Forms,System.Drawing,System.Web.Extensions
[Windows.Forms.Application]::EnableVisualStyles()
$asm=[Reflection.Assembly]::LoadFile("$Root\SDIS-Collegues.exe");$type=$asm.GetType('MainForm');$flags=[Reflection.BindingFlags]'Instance,NonPublic';$sf=[Reflection.BindingFlags]'Static,Public,NonPublic'
$json=[System.Web.Script.Serialization.JavaScriptSerializer]::new()
$type.GetField('SyntheticDpi',$sf).SetValue($null,$true)
$type.GetField('PreviewScale',$sf).SetValue($null,[single]1.25)
$guard="❌ [SDIS-BOT] Garde SDIS - Prévisionnelle (Congé payé)`nFORMATEUR Fictif"
$payload=@{status='success';ok=$true;syncMode='google-dendreo';services=@{agatt=@{status='ok';tmjIgnored=3};google=@{status='ok'};dendreo=@{status='ok'};mail=@{status='disabled'}};summary=@{guardsAnalyzed=7;googleAdded=0;googleUpdated=0;googleRemoved=0;googleUnchanged=7;alreadyUpToDate=7};calendarView=@{ok=$true;from='2027-01-01';to='2027-01-28';source='dendreo';monthlyStatuses=@{'2027-01'='previsionnelNonValide'};events=@(@{dates=@('2027-01-02','2027-01-05','2027-01-09','2027-01-12','2027-01-17','2027-01-20','2027-01-24');text=$guard;indispo=$true;botOwned=$true;startTime='00:00';endTime='00:00'},@{dates=@('2027-01-04','2027-01-13','2027-01-23');text='Formation PSC';indispo=$false;startTime='09:00';endTime='17:00'});conflictDates=@()}}
if($Review){
 $payload.status='partial';$payload.ok=$false;$payload.services.dendreo=@{status='partial';stage='Controle Dendreo';message='Horaires non conformes, bloc conservé'}
 $payload.changes=@(@{service='Dendreo';operation='review';date='2027-01-12';scope='dendreo-slot';label='Horaires non conformes'})
 $payload.calendarView.unverifiedDates=@('2027-01-12');$payload.calendarView.agattConflictOverlay=$true
 $payload.calendarView.events[0].dates=@($payload.calendarView.events[0].dates | Where-Object {$_ -ne '2027-01-12'})
 $payload.calendarView.events+=@(@{dates=@('2027-01-12');text='Garde 24 h AGATT · Dendreo non confirmé';indispo=$false;sourceOnly=$true;startTime='08:00';endTime='08:00'},@{dates=@('2027-01-12');text=$guard;indispo=$true;botOwned=$true;startTime='08:00';endTime='12:00'})
}
$form=[Activator]::CreateInstance($type,[object[]]@($true,$true));$form.Opacity=0;$brand=$type.GetField('brandLogo',$flags).GetValue($form);$brand.Image=[Drawing.Image]::FromFile("$Root\assets\assistant-planning-flame.png")
try{
 $form.ClientSize=[Drawing.Size]::new(1042,761);$form.Show();[Windows.Forms.Application]::DoEvents()
 $type.GetMethod('ShowSyncResultScreen',$flags).Invoke($form,[object[]]@($json.DeserializeObject(($payload|ConvertTo-Json -Depth 10 -Compress))));[Windows.Forms.Application]::DoEvents()
 $panel=$type.GetField('calendarPreview',$flags).GetValue($form);$header=$type.GetField('header',$flags).GetValue($form)
 $agenda=$panel.Controls.Find('resultAgenda',$true)[0];$agenda.GetType().GetMethod('SelectDay',$flags).Invoke($agenda,[object[]]@([DateTime]'2027-01-12'))
 [Windows.Forms.Application]::DoEvents()
 if($Verify){
  $visible=@($form.Controls | Where-Object Visible)
  if($visible.Count -ne 2 -or $header -notin $visible -or $panel -notin $visible){throw ('Dashboard controls visible over result: '+(($visible | ForEach-Object { $_.GetType().Name+':'+$_.Name+':'+$_.Text }) -join ';'))}
  $detail=$agenda.GetType().GetField('detail',$flags).GetValue($agenda)
  if(!$Review -and $detail.ScrollBars -ne [Windows.Forms.ScrollBars]::None){throw 'Three short lines must not need scrolling'}
 }
 # WinForms Form.DrawToBitmap paints hidden siblings incorrectly. Draw only the two actually visible top-level controls.
 $bmp=[Drawing.Bitmap]::new($form.ClientSize.Width,$form.ClientSize.Height)
 try{$g=[Drawing.Graphics]::FromImage($bmp);try{$g.Clear($form.BackColor)}finally{$g.Dispose()}
  foreach($c in @($header,$panel)){$c.DrawToBitmap($bmp,$c.Bounds)}
  $bmp.Save($Preview); "PASS visual calendar screenshot (fictional data) $Preview"
 }finally{$bmp.Dispose()}
}finally{$form.Close();$form.Dispose()}