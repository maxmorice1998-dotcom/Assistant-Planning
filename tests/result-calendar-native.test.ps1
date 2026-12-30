$ErrorActionPreference='Stop'
$root=Split-Path $PSScriptRoot -Parent
if(!(Test-Path "$root\DEV_ONLY")){throw 'Isolated fixture only'}
Add-Type -AssemblyName System.Windows.Forms,System.Drawing,System.Web.Extensions
[Windows.Forms.Application]::EnableVisualStyles()
$asm=[Reflection.Assembly]::LoadFile("$root\SDIS-Collegues.exe");$type=$asm.GetType('MainForm');$flags=[Reflection.BindingFlags]'Instance,NonPublic';$sf=[Reflection.BindingFlags]'Static,Public,NonPublic'
$json=[System.Web.Script.Serialization.JavaScriptSerializer]::new();$type.GetField('SyntheticDpi',$sf).SetValue($null,$true)
$today=(Get-Date).Date;$from=$today.ToString('yyyy-MM-dd');$to=$today.AddDays(27).ToString('yyyy-MM-dd');$conflict=$today.AddDays(8).ToString('yyyy-MM-dd')
$preview=Join-Path $root 'direct-result-previews';[void][IO.Directory]::CreateDirectory($preview)
$success=@{status='success';ok=$true;syncMode='google-only';services=@{agatt=@{status='ok';tmjIgnored=14};google=@{status='ok'};dendreo=@{status='disabled'};mail=@{status='disabled'}};summary=@{guardsAnalyzed=20;googleAdded=1;googleUpdated=0;googleRemoved=0;googleUnchanged=19};calendarView=@{ok=$true;from=$from;to=$to;source='google';events=@(@{dates=@($from);text='Garde 24 h';startTime='00:00';endTime='00:00';indispo=$false});conflictDates=@()}}
$partial=@{status='partial';ok=$false;syncMode='google-dendreo';services=@{agatt=@{status='ok'};google=@{status='ok'};dendreo=@{status='partial';stage='Conflits Dendreo';message='Conflits Dendreo'};mail=@{status='ok'}};summary=@{guardsAnalyzed=20;googleAdded=0;googleUpdated=0;googleRemoved=0;alreadyUpToDate=19};changes=@(@{service='Dendreo';operation='conflict';date=$conflict});calendarView=@{ok=$true;from=$from;to=$to;source='dendreo';agattConflictOverlay=$true;events=@(@{dates=@($from,$conflict);text='Garde';startTime='00:00';endTime='00:00';indispo=$true},@{dates=@($conflict);text='Garde 24 h AGATT - Dendreo non confirmee';startTime='08:00';endTime='08:00';indispo=$false;sourceOnly=$true},@{dates=@($from,$conflict);text='Formation PSC';startTime='09:00';endTime='17:00';indispo=$false});conflictDates=@($conflict)}}
$source=@{status='error';ok=$false;syncMode='google-dendreo';services=@{agatt=@{status='ok'};google=@{status='error';message='offline'};dendreo=@{status='error';message='offline'}};summary=@{guardsAnalyzed=20};calendarView=@{ok=$true;from=$from;to=$to;source='agatt';events=@(@{dates=@($from);text='Garde 24 h';startTime='08:00';endTime='08:00';indispo=$false});unverifiedDates=@($today.AddDays(1).ToString('yyyy-MM-dd'));ignoredDates=@($today.AddDays(2).ToString('yyyy-MM-dd'));conflictDates=@()}}
$blocked=@{status='error';ok=$false;syncMode='dendreo-only';services=@{agatt=@{status='error';message='planning non connecte'};dendreo=@{status='blocked'};google=@{status='disabled'}};lastPlanningAt=$today.AddDays(-1).ToString('o')}
function Assert($ok,$msg){if(!$ok){throw $msg}}
$agendaType=$asm.GetType('Planning28Agenda')
$hours=$agendaType.GetMethod('FormatHours',$sf);$overflow=$agendaType.GetMethod('OverflowLabel',$sf)
Assert ($hours.Invoke($null,[object[]]@('08:00','08:00','Garde 24 h',$true)) -eq '08:00 – 08:00 (lendemain)') '24h label'
Assert ($hours.Invoke($null,[object[]]@('20:00','08:00','Garde de nuit',$true)) -eq '20:00 – 08:00 (lendemain)') 'night label'
Assert ($hours.Invoke($null,[object[]]@('00:00','00:00','Congé',$false)) -eq 'Toute la journée') 'All-day label changed'
Assert ($hours.Invoke($null,[object[]]@('09:00','17:00','Formation PSC',$false)) -eq '09:00 – 17:00') 'Daytime label changed'
Assert (($overflow.Invoke($null,[object[]]@(1,$true)) -eq '+ 1 événement') -and ($overflow.Invoke($null,[object[]]@(2,$true)) -eq '+ 2 événements')) 'Overflow grammar'
foreach($case in @(@(1.0,580,600),@(1.25,1042,761),@(1.5,1300,900),@(2.0,1600,1040))){
 $type.GetField('PreviewScale',$sf).SetValue($null,[single]$case[0])
 foreach($name in @('success','partial','source','blocked')){
  $payload=Get-Variable -Name $name -ValueOnly;$form=[Activator]::CreateInstance($type,[object[]]@($true,$true));$form.Opacity=0
  try{$form.ClientSize=[Drawing.Size]::new($case[1],$case[2]);$form.Show();[Windows.Forms.Application]::DoEvents()
   $response=$json.DeserializeObject(($payload|ConvertTo-Json -Depth 10 -Compress));$type.GetMethod('ShowSyncResultScreen',$flags).Invoke($form,[object[]]@($response));[Windows.Forms.Application]::DoEvents()
   $panel=$type.GetField('calendarPreview',$flags).GetValue($form);$header=$panel.Controls.Find('resultHeading',$true)[0];$title=$panel.Controls.Find('resultTitle',$true)[0];$mode=$panel.Controls.Find('resultMode',$true)[0];$agendaSource=$panel.Controls.Find('resultAgendaSource',$true)[0];$summary=$panel.Controls.Find('resultSummary',$true)[0]
   Assert ($panel.Visible -and $title.Visible -and $mode.Visible -and $agendaSource.Visible) "$name result elements not visible"
   $head=$type.GetField('header',$flags).GetValue($form);$visible=@($form.Controls | Where-Object Visible)
   Assert ($visible.Count -eq 2 -and $head -in $visible -and $panel -in $visible) "$name dashboard overlaps result after transition at $($case[0])"
   $form.ClientSize=[Drawing.Size]::new($form.ClientSize.Width+10,$form.ClientSize.Height+10);[Windows.Forms.Application]::DoEvents()
   $visible=@($form.Controls | Where-Object Visible);Assert ($visible.Count -eq 2 -and $head -in $visible -and $panel -in $visible) "$name dashboard overlaps result after resize"
   foreach($label in @($title,$mode,$summary,$agendaSource)){$sz=[Windows.Forms.TextRenderer]::MeasureText($label.Text,$label.Font,[Drawing.Size]::new($label.Width,10000),[Windows.Forms.TextFormatFlags]'WordBreak,NoPadding,NoPrefix,TextBoxControl');Assert ($sz.Height -le $label.Height -and $label.Bottom -le $header.Height) "$name label clipped at $($case[0])"}
   if($name -eq 'blocked'){Assert ($panel.Controls.Find('resultAgenda',$true).Length -eq 0 -and $panel.Controls.Find('resultUnavailable',$true).Length -eq 1) 'No calendar must be invented';$body=$panel.Controls.Find('resultUnavailable',$true)[0];Assert ($body.ScrollBars -eq [Windows.Forms.ScrollBars]::None -and $body.SelectionLength -eq 0 -and $body.Text.Contains([Environment]::NewLine)) 'Short error should wrap without scrollbar or initial text selection'}else{
    $agenda=$panel.Controls.Find('resultAgenda',$true)[0];Assert ($agenda.Visible -and $agenda.Height -gt 120*$case[0]) "$name agenda too small at $($case[0])"
    if($name -eq 'partial'){$method=$agenda.GetType().GetMethod('HasConflict',$flags);Assert (!$method.Invoke($agenda,[object[]]@($today)) -and $method.Invoke($agenda,[object[]]@($today.AddDays(8)))) 'False overlap or true conflict lost';Assert ($agenda.GetType().GetField('selectedDay',$flags).GetValue($agenda) -eq $today.AddDays(8)) 'Conflict day not selected automatically';$detail=$agenda.GetType().GetField('detail',$flags).GetValue($agenda);Assert ($detail.Text.Contains('Source AGATT') -and $detail.Text.Contains('Garde 24 h AGATT') -and $detail.Text.Contains('Formation PSC')) 'Guard and training must both be visible in conflict details';$entries=$agenda.GetType().GetField('dayEntries',$flags).GetValue($agenda);$first=$entries[$today.AddDays(8)][0];Assert ($first.SourceOnly -eq $true) 'Unconfirmed source guard must be prioritised';Assert ($first.Hours.Contains('lendemain') -and $detail.Text.Contains('lendemain')) '24 hour overnight guard is ambiguous'}
   }
   if($case[0] -eq 1.25){$bmp=[Drawing.Bitmap]::new($form.Width,$form.Height);try{$form.DrawToBitmap($bmp,[Drawing.Rectangle]::new(0,0,$bmp.Width,$bmp.Height));$bmp.Save("$preview\$name.png")}finally{$bmp.Dispose()}}
   $type.GetMethod('BackToDashboard',$flags).Invoke($form,@());[Windows.Forms.Application]::DoEvents();Assert (!$panel.Visible -and $type.GetField('heroCard',$flags).GetValue($form).Visible -and $type.GetField('homeModePanel',$flags).GetValue($form).Visible) 'Dashboard not restored'
   "PASS native visible $name scale $($case[0])"
  }finally{$form.Close();$form.Dispose()}
 }
}