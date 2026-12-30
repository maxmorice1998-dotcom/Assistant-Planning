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
$json=[System.Web.Script.Serialization.JavaScriptSerializer]::new()
function Report($mode,$google,$dendreo){
 $json.DeserializeObject(('{"ok":true,"status":"ok","syncMode":"'+$mode+'","time":"2026-12-29T16:10:00Z","message":"Synchronisation terminee. Planning verifie. Agenda verifie.","summary":{"guardsAnalyzed":20,"googleAdded":1,"googleUpdated":0,"googleRemoved":0,"added":2,"removed":0,"alreadyUpToDate":19},"services":{"agatt":{"status":"ok","message":"Planning verifie. 14 journee(s) TMJ ignoree(s), evenements existants conserves."},"google":{"status":"'+$google+'","message":"Agenda verifie."},"dendreo":{"status":"'+$dendreo+'","message":"Agenda verifie."}},"changes":[{"service":"Dendreo","operation":"conflict","date":"2027-01-20"},{"service":"Dendreo","operation":"conflict","date":"2027-01-20"}]}'))
}
foreach($scale in @(1.0,1.25,1.5,2.0)){
 $type.GetField('PreviewScale',$sf).SetValue($null,[single]$scale)
 $form=[Activator]::CreateInstance($type,[object[]]@($true,$true));$form.Opacity=0
 try{
  $form.PreviewDesign('nominal');$form.Show();[Windows.Forms.Application]::DoEvents()
  $format=$type.GetMethod('FormatSyncResult',$flags)
  $mode=$type.GetMethod('ResultMode',$flags)
  $g=Report 'google-only' 'ok' 'disabled'
  $d=Report 'dendreo-only' 'disabled' 'ok'
  $both=Report 'google-dendreo' 'ok' 'ok'
  $blocked=Report 'google-dendreo' 'ok' 'blocked'
  $output=$format.Invoke($form,[object[]]@($g))
  Assert ($output -match 'Google Agenda : 1 ajout' -and $output -notmatch 'Dendreo' -and $output -match 'Synchronisation terminée') 'Google historical details incorrectly use current mode'
  $output=$format.Invoke($form,[object[]]@($d))
  Assert ($output -match 'Dendreo : 2 ajout' -and $output -notmatch 'Google') 'Dendreo historical details incorrectly use current mode'
  $output=$format.Invoke($form,[object[]]@($both))
  Assert ($output -match 'Google Agenda : 1 ajout' -and $output -match 'Dendreo : 2 ajout') 'Combined counts missing'
  $output=$format.Invoke($form,[object[]]@($blocked))
  Assert ($output -notmatch 'Dendreo : 2 ajout') 'Blocked service incorrectly reports writes'
  $old=$json.DeserializeObject('{"summary":{"guardsAnalyzed":2,"googleAdded":5,"added":6}}')
  Assert ($mode.Invoke($form,[object[]]@($old)) -eq 'Mode non renseigné') 'Unknown history should not pretend current mode'
  Assert ($format.Invoke($form,[object[]]@($old)) -notmatch 'Google Agenda|Dendreo') 'Unknown historical mode invents counts'
  $activity=$json.DeserializeObject('{"ok":true,"dashboard":{"monthly":[{"month":"2027-01","guards":6,"plannedMinutes":8640}]},"history":[]}')
  $activity['lastRun']=$g
  $activity['history']=[object[]]@($g,$both)
  $type.GetMethod('ApplyActivity',$flags).Invoke($form,[object[]]@($activity,$false))|Out-Null
  $status=$type.GetField('status',$flags).GetValue($form).Text
  Assert ($status -match '^AGATT .* Google Agenda' -and $status -notmatch 'Dendreo') 'Dashboard lost actual last run mode'
  $history=($type.GetField('historyList',$flags).GetValue($form).Items|Out-String)
  Assert ($history -match 'janvier 2027' -and $history -match 'Planning vérifié' -and $history -match '20/01/2027 \(2 signalements\)') 'History dates, accents or conflict grouping failed'
  $timer=[Windows.Forms.Timer]::new();$timer.Interval=120;$script:done=$false;$script:errorMessage=$null
  $timer.add_Tick({
   $dialog=@([Windows.Forms.Application]::OpenForms|Where-Object {$_ -ne $form -and $_.Text -like 'Param*tres Assistant Planning'})|Select-Object -First 1
   if(!$dialog){return}
   $timer.Stop();$dialog.Opacity=0
   try{
    $controls=@(Descendants $dialog)
    $google=@($controls|Where-Object Text -eq 'Google Agenda uniquement')[0]
    $bothRadio=@($controls|Where-Object Text -eq 'Google Agenda et Dendreo')[0]
    $advanced=@($controls|Where-Object AccessibleName -eq 'Section Avancé')[0]
    $services=@($controls|Where-Object AccessibleName -eq 'Section Services')[0]
    $save=@($controls|Where-Object Text -eq 'Enregistrer')[0];$cancel=@($controls|Where-Object Text -eq 'Annuler')[0];$credit=@($controls|Where-Object Name -eq 'developerCredit')
    $google.Checked=$true;[Windows.Forms.Application]::DoEvents()
    $advanced.Checked=$true;[Windows.Forms.Application]::DoEvents()
    Assert ($save.Visible -and $save.Enabled -and $dialog.AcceptButton -eq $save -and $cancel.Visible -and $cancel.Text -eq 'Annuler') 'Settings save action lost when entering Advanced'
    Assert ($credit.Count -eq 0) 'Unexpected developer credit in Advanced';$support=@($controls|Where-Object Name -eq 'supportReports')[0];$contact=@($controls|Where-Object Name -eq 'supportContact')[0];Assert ($support.Visible -and !$support.Checked -and !$contact.Enabled) 'Support must be off by default';$support.Checked=$true;[Windows.Forms.Application]::DoEvents();Assert ($contact.Enabled) 'Optional contact field did not enable';$contact.Text='fixture@example.test'
    $services.Checked=$true;[Windows.Forms.Application]::DoEvents()
    Assert ($google.Checked -and !$bothRadio.Checked) 'Draft changed during tab navigation';$advanced.Checked=$true;[Windows.Forms.Application]::DoEvents();Assert ($support.Checked -and $contact.Text -eq 'fixture@example.test') 'Consent draft not preserved';$support.Checked=$false;[Windows.Forms.Application]::DoEvents();Assert (!$contact.Enabled) 'Contact available without consent'
    $script:done=$true
   }catch{$script:errorMessage=$_.Exception.Message}finally{$dialog.DialogResult=[Windows.Forms.DialogResult]::Cancel;$dialog.Close()}
  })
  $timer.Start()
  try{$type.GetField('settingsButton',$flags).GetValue($form).PerformClick()}finally{$timer.Stop();$timer.Dispose()}
  Assert ($script:done -and !$script:errorMessage) ("Advanced draft test failed: "+$script:errorMessage)
  Assert ($type.GetField('syncMode',$flags).GetValue($form) -eq 'google-dendreo') 'Cancel modified configured mode';Assert (!$type.GetField('supportReports',$flags).GetValue($form)) 'Cancel enabled support reporting'
  "PASS historical scope, disabled and blocked service counts, French dates and accents, conflict grouping, advanced save and cancel: DPI $scale"
 }finally{$form.Close();$form.Dispose()}
}