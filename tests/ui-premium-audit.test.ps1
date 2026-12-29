$ErrorActionPreference='Stop'
$root=Split-Path $PSScriptRoot -Parent
if(!(Test-Path "$root\DEV_ONLY")){throw 'Synthetic fixture only'}
Add-Type -AssemblyName System.Windows.Forms,System.Drawing,System.Web.Extensions
[Windows.Forms.Application]::EnableVisualStyles()
$assembly=[Reflection.Assembly]::LoadFile("$root\SDIS-Collegues.exe")
$type=$assembly.GetType('MainForm');$flags=[Reflection.BindingFlags]'Instance,NonPublic';$sf=[Reflection.BindingFlags]'Static,Public,NonPublic'
$type.GetField('SyntheticDpi',$sf).SetValue($null,$true)
$json=[Web.Script.Serialization.JavaScriptSerializer]::new()
function Assert($cond,[string]$message){if(!$cond){throw $message}}
function Field($obj,$name){$obj.GetType().GetField($name,$flags).GetValue($obj)}
function Invoke-Private($obj,$name,[object[]]$arguments){$obj.GetType().GetMethod($name,$flags).Invoke($obj,$arguments)}
function Test-Bounds($control){foreach($child in $control.Controls){if($child.Visible){Assert ($control.ClientRectangle.Contains($child.Bounds)) ("Clipped child: "+$child.Text+" "+$child.Bounds+" in "+$control.ClientRectangle)}}}
foreach($case in @(@(1.0,1040,710),@(1.25,1042,761),@(1.5,1560,1040),@(2.0,1600,1040))){
 $scale=[single]$case[0];$type.GetField('PreviewScale',$sf).SetValue($null,$scale)
 foreach($scenario in @('nominal','conflict','source-blocked','update','busy','empty','disabled','google-only','dendreo-only')){
  $form=[Activator]::CreateInstance($type,[object[]]@($true,$true));$form.Opacity=0
  try{
   $form.ClientSize=[Drawing.Size]::new($case[1],$case[2]);$form.PreviewDesign($scenario);$form.Show();[Windows.Forms.Application]::DoEvents();Invoke-Private $form 'LayoutDashboard' @()|Out-Null
   $report=Field $form 'reportCard';$status=Field $form 'status';$details=Field $form 'resultDetailsButton';$history=Field $form 'historyButton';$last=Field $form 'lastRun';$upcoming=Field $form 'upcoming'
   Test-Bounds $report;foreach($service in @('agattCard','googleCard','dendreoCard')){Test-Bounds (Field $form $service)}
   if($scenario -eq 'conflict'){
    Assert ($status.Text.Contains('16/01/2027') -and $status.Text.Contains('AGATT') -and $status.Text.Contains('Google Agenda') -and $status.Text.Contains('Compte rendu')) 'compact service/date/mail missing'
    Assert ((Field $form 'resultDetails').Contains('16/01/2027') -and (Field $form 'resultDetails').Length -gt $status.Text.Length) 'full detail missing'
    Assert ($details.Visible -and $details.Enabled -and $history.Visible -and $history.Enabled) 'details/history inaccessible'
    if($scale -le 1.5){Assert (!$form.AutoScroll) "simple partial result requires scroll at $scale"}
   }
   if($scenario -eq 'source-blocked'){
    Assert ($status.Text.Contains('AGATT : reconnectez-vous') -and $status.Text.Contains('Google Agenda et Dendreo') -and $status.Text.Contains('non modifi')) 'source failure inaccurately summarized'
    Assert ($last.Text.StartsWith('Interrompue') -and $upcoming.Text.Contains('Garde') -and $upcoming.Text.Contains('Dernier planning')) 'last result/previous planning not preserved'
    Assert ((Field $form 'agattCard').Controls['serviceAction'].Text -eq 'Reconnecter') 'reconnection action hidden';Assert ((Field $form 'historyList').Items.Count -ge 3) 'previous run absent from history'
   }
   if($scenario -eq 'update'){
    $progress=Field $form 'syncProgress';$busyPanel=Field $form 'busyPanel';Test-Bounds $busyPanel
    Assert ($progress.Value -eq 77 -and $progress.Style -eq [Windows.Forms.ProgressBarStyle]::Continuous) 'helper percent ignored'
    $fail=$json.DeserializeObject('{"stage":"Restauration manuelle requise. Ne supprimez aucun dossier de sauvegarde.","error":"RECOVERY_REQUIRED","percent":0}')
    Invoke-Private $form 'ApplyUpdateProgress' @($fail)|Out-Null
    Assert (!(Field $form 'syncProgress').Visible -and (Field $form 'progressDetail').Text.Contains('Restauration manuelle') -and (Field $form 'busyText').Text -notmatch 'en cours') 'update error state misleads'
    $done=$json.DeserializeObject('{"stage":"Mise a jour validee.","version":"1.0.73","percent":100}')
    Invoke-Private $form 'ApplyUpdateProgress' @($done)|Out-Null
    Assert ((Field $form 'syncProgress').Value -eq 100 -and (Field $form 'busyText').Text -notmatch 'en cours') 'update terminal not recognized'
   }
   if($scenario -eq 'busy'){Test-Bounds (Field $form 'busyPanel');Assert (!(Field $form 'syncButton').Enabled) 'sync action enabled while busy'}
   if($scenario -eq 'empty'){Assert ($last.Text.Contains('Pas encore') -and !$details.Visible) 'false history in empty state'}
   if($scenario -eq 'disabled'){Assert (!(Field $form 'syncButton').Enabled) 'disabled invalid profile allows sync'}
   if($scenario -eq 'google-only'){Assert (!(Field $form 'dendreoCard').Visible) 'dendreo shown in google-only'}
   if($scenario -eq 'dendreo-only'){Assert (!(Field $form 'googleCard').Visible) 'google shown in dendreo-only'}
   "PASS $scenario scale $scale, control bounds, real summary and action semantics"
  }finally{$form.Close();$form.Dispose()}
 }
}
# Segment buttons preserve native radio grouping, focus and UI semantics.
$form=[Windows.Forms.Form]::new();$form.Opacity=0
try{
 $seg=$assembly.GetType('SettingsSegment');$a=[Activator]::CreateInstance($seg);$b=[Activator]::CreateInstance($seg);$c=[Activator]::CreateInstance($seg);$a.Text='Services';$b.Text='Planification';$c.Text='Avance';$a.Location=[Drawing.Point]::new(0,0);$b.Location=[Drawing.Point]::new(100,0);$c.Location=[Drawing.Point]::new(200,0);$form.Controls.AddRange([Windows.Forms.Control[]]@($a,$b,$c));$form.Show();[Windows.Forms.Application]::DoEvents();$a.Checked=$true;$b.PerformClick();Assert ($b.Checked -and !$a.Checked -and !$c.Checked) 'segment grouping';Assert ($b.Focus() -and $b.AccessibilityObject.Role -eq [Windows.Forms.AccessibleRole]::RadioButton) 'segment not accessible by keyboard';$c.PerformClick();Assert ($c.Checked -and !$b.Checked) 'segment third page';'PASS sections native radio group and accessibility focus'
}finally{$form.Dispose()}
# Calendar event text, keyboard navigation, short detail no scrollbar and longer details accessible.
$agendaType=$assembly.GetType('Planning28Agenda');$fixture=$json.DeserializeObject('{"from":"2027-01-01","to":"2027-01-28","events":[{"dates":["2027-01-02"],"text":"Formation ? salle 2","startTime":"09:00","endTime":"16:30","indispo":false},{"dates":["2027-01-02"],"text":"Garde","startTime":"08:00","endTime":"08:00","indispo":true}]}')
$form=[Windows.Forms.Form]::new();$form.Opacity=0;$agenda=[Activator]::CreateInstance($agendaType,[object[]]@($fixture))
try{$agenda.Dock='Fill';$form.ClientSize=[Drawing.Size]::new(800,600);$form.Controls.Add($agenda);$form.Show();[Windows.Forms.Application]::DoEvents();$canvas=Field $agenda 'canvas';$detail=Field $agenda 'detail';Invoke-Private $agenda 'SelectDay' @([datetime]'2027-01-01')|Out-Null;Assert ($detail.Text.Contains('Aucun') -and $detail.ScrollBars -eq [Windows.Forms.ScrollBars]::None) 'short calendar text unnecessarily scrolls';Invoke-Private $agenda 'SelectDay' @([datetime]'2027-01-02')|Out-Null;Assert ($detail.Text.Contains('Formation ? salle 2') -and $detail.Text.Contains('CONFLIT') -and $canvas.AccessibleDescription.Contains('Garde')) 'calendar detail lost text/conflict';Assert ($canvas.Focus()) 'calendar not keyboard focusable';'PASS calendar complete title, conflict, keyboard and short text no scroll'}finally{$form.Dispose()}
# Diagnostic method remains deliberately inert and cannot pass exception content to a child process.
$src=[IO.File]::ReadAllText("$root\SDIS-Collegues.cs");$method=[regex]::Match($src,'void ReportClientException\(string action,string message\)\{(?s:.*?)\n \}').Value;Assert ($method.Length -gt 0 -and $method -notmatch 'Process\.Start|Arguments=|Base64|Serialize|WriteAll|AppendAll') 'diagnostic can leak exception payload';'PASS local visual error without obsolete diagnostic transport'
# Actual engine reasons: temporary planning is not an expired session.
$type.GetField('PreviewScale',$sf).SetValue($null,[single]1.25);$form=[Activator]::CreateInstance($type,[object[]]@($true,$true));$form.Opacity=0
try{
 $form.PreviewDesign('nominal');$form.Show();[Windows.Forms.Application]::DoEvents();$badge=Field $form 'agattBadge';$action=(Field $form 'agattCard').Controls['serviceAction'];
 foreach($reason in @('planning_unavailable','agatt_page_missing','saved_session_unverified','temporary_error','operation_in_progress')){$state=$json.DeserializeObject('{"connected":false,"reconnect":false,"temporary":true,"reason":"'+$reason+'"}');Invoke-Private $form 'Badge' @($badge,'AGATT',$state)|Out-Null;Assert ($action.Text -eq ('V'+[char]0xe9+'rifier') -and !$badge.Text.Contains('reconnect')) "Temporary AGATT misleading: $reason"}
 $state=$json.DeserializeObject('{"connected":false,"reconnect":true,"temporary":false,"reason":"auth_page"}');Invoke-Private $form 'Badge' @($badge,'AGATT',$state)|Out-Null;Assert ($action.Visible -and $action.Text -eq 'Reconnecter' -and $badge.Text.Contains('reconnect')) 'Confirmed login form does not show reconnection'
 $state=$json.DeserializeObject('{"connected":false,"reconnect":true,"temporary":true,"reason":"planning_unavailable"}');Invoke-Private $form 'Badge' @($badge,'AGATT',$state)|Out-Null;Assert ($action.Text -eq ('V'+[char]0xe9+'rifier')) 'Conflicting temporary status wrongly treated as expiration'
 $state=$json.DeserializeObject('{"connected":false,"reconnect":false,"temporary":false,"reason":"wrong_agent"}');Invoke-Private $form 'Badge' @($badge,'AGATT',$state)|Out-Null;Assert ($action.Text -eq 'Ouvrir AGATT') 'wrong agent incorrectly presented as expiration'
 $state=$json.DeserializeObject('{"connected":true,"reconnect":false,"temporary":false,"reason":"planning_loaded"}');Invoke-Private $form 'Badge' @($badge,'AGATT',$state)|Out-Null;Assert (!$action.Visible -and $action.Text -eq 'Se connecter') 'verified source action regressed';'PASS actual AGATT temporary/login/wrong-agent/verified distinctions and action labels'
}finally{$form.Close();$form.Dispose()}
$type.GetField('PreviewScale',$sf).SetValue($null,[single]1);$form=[Activator]::CreateInstance($type,[object[]]@($true,$true));$form.Opacity=0
try{
 $form.PreviewDesign('nominal');$form.Show();[Windows.Forms.Application]::DoEvents()
 foreach($service in @('agattCard','googleCard','dendreoCard')){Assert (!(Field $form $service).Controls['serviceAction'].Visible) "Unneeded connect button in $service"}
 Invoke-Private $form 'SetBusy' @($true,'Fixture',$true,$false)|Out-Null;Invoke-Private $form 'SetBusy' @($false,'',$false,$false)|Out-Null
 foreach($service in @('agattCard','googleCard','dendreoCard')){Assert (!(Field $form $service).Controls['serviceAction'].Visible) "Verified button reappears after busy state: $service"}
 $form.PreviewDesign('source-blocked');[Windows.Forms.Application]::DoEvents();Assert ((Field $form 'agattCard').Controls['serviceAction'].Visible) 'Expired source lacks reconnect action'
 Assert ((Field $form 'dendreoCard').Controls['serviceCredentials'] -eq $null) 'Credentials still clutter dashboard'
 'PASS verified action hidden, restored when needed, persists across busy states'
}finally{$form.Close();$form.Dispose()}