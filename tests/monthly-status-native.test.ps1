$ErrorActionPreference='Stop'
$root=Split-Path $PSScriptRoot -Parent
if(!(Test-Path "$root\DEV_ONLY")){throw 'Isolated fixture only'}
Add-Type -AssemblyName System.Windows.Forms,System.Drawing,System.Web.Extensions
[Windows.Forms.Application]::EnableVisualStyles()
$asm=[Reflection.Assembly]::LoadFile("$root\SDIS-Collegues.exe");$type=$asm.GetType('MainForm');$agendaType=$asm.GetType('Planning28Agenda');$flags=[Reflection.BindingFlags]'Instance,NonPublic';$sf=[Reflection.BindingFlags]'Static,Public,NonPublic'
function Assert($cond,[string]$msg){if(!$cond){throw $msg}}
$raw="❌ [SDIS-BOT] Garde SDIS - Prévisionnelle (Congé payé)"+[Environment]::NewLine+"FORMATEUR Fictif"
$format=$agendaType.GetMethod('ManagedCalendarTitle',$sf)
Assert ($format.Invoke($null,[object[]]@($raw,$true)) -eq "Garde SDIS - Prévisionnelle") 'decorated title not clear'
Assert ($format.Invoke($null,[object[]]@($raw,$false)) -eq $raw) 'manual title changed'
$compact=$agendaType.GetMethod('CompactCalendarTitle',$sf)
Assert ($compact.Invoke($null,[object[]]@('Garde SDIS - Prévisionnelle',$true)) -eq 'Garde SDIS') 'long known status should not clip grid card'
Assert ($compact.Invoke($null,[object[]]@('Garde SDIS - Prévisionnelle',$false)) -eq 'Garde SDIS - Prévisionnelle') 'manual title shortened'
$json=[System.Web.Script.Serialization.JavaScriptSerializer]::new()
$profile=$json.DeserializeObject('{"syncMode":"google-dendreo","agattUrl":"https://agatt-prod.sdis14.fr/register/index.php?a=gardeExercice","dendreoBaseUrl":"https://formation.pompiers-14.org/","compatible":true,"monthlyPlanningStatus":true}')
$form=[Activator]::CreateInstance($type,[object[]]@($true,$true));$form.Opacity=0
try{
 $type.GetMethod('ApplyDeployment',$flags).Invoke($form,[object[]]@($profile));Assert ($type.GetField('monthlyPlanningStatus',$flags).GetValue($form)) 'consent not initially set'
 $type.GetMethod('BackToDashboard',$flags).Invoke($form,@());Assert ($type.GetField('monthlyPlanningStatus',$flags).GetValue($form)) 'return silently cleared consent'
 $config=$json.DeserializeObject((@{ok=$true;from='2027-01-01';to='2027-01-28';source='dendreo';monthlyStatuses=@{'2027-01'='previsionnelNonValide'};events=@(@{dates=@('2027-01-12');text=$raw;indispo=$true;botOwned=$true;startTime='00:00';endTime='00:00'});conflictDates=@()}|ConvertTo-Json -Depth 8 -Compress))
 $agenda=[Activator]::CreateInstance($agendaType,[object[]]@($config,[single]1.0,[single]1.0))
 try{$form.Controls.Add($agenda);$agenda.Size=[Drawing.Size]::new(700,470);$form.Show();[Windows.Forms.Application]::DoEvents();$agenda.GetType().GetMethod('SelectDay',$flags).Invoke($agenda,[object[]]@([DateTime]'2027-01-12'));$detail=$agenda.GetType().GetField('detail',$flags).GetValue($agenda)
 Assert ($detail.Text.Contains('AGATT : prévisionnel non validé') -and $detail.Text.Contains('Garde SDIS - Prévisionnelle') -and !$detail.Text.Contains('FORMATEUR Fictif')) 'detail not clean or verified status missing'
 Assert ($detail.ScrollBars -eq [Windows.Forms.ScrollBars]::None) 'three short lines require scrolling'
 # An unverified Dendreo date is selected directly, with clear reason and both blocks.
 $reviewConfig=$json.DeserializeObject((@{ok=$true;from='2027-01-01';to='2027-01-28';source='dendreo';unverifiedDates=@('2027-01-12');conflictDates=@();events=@(@{dates=@('2027-01-12');text='Garde 24 h AGATT · Dendreo non confirmé';indispo=$false;sourceOnly=$true;startTime='08:00';endTime='08:00'},@{dates=@('2027-01-12');text='[SDIS-BOT] Garde SDIS';indispo=$true;botOwned=$true;startTime='08:00';endTime='12:00'})}|ConvertTo-Json -Depth 8 -Compress))
 $review=[Activator]::CreateInstance($agendaType,[object[]]@($reviewConfig,[single]1.0,[single]1.0));try{
 Assert ($agendaType.GetField('selectedDay',$flags).GetValue($review) -eq [DateTime]'2027-01-12') 'review date not selected'
 $reviewText=$agendaType.GetField('detail',$flags).GetValue($review).Text
 Assert ($reviewText.Contains('Créneau Dendreo à vérifier') -and $reviewText.Contains('Source AGATT') -and $reviewText.Contains('08:00 – 12:00')) 'review does not distinguish preserved wrong slot and source'
 }finally{$review.Dispose()}
 'PASS native calendar display, no unnecessary scrollbar, and retained opt-in after dashboard navigation'
 }finally{$agenda.Dispose()}
}finally{$form.Close();$form.Dispose()}