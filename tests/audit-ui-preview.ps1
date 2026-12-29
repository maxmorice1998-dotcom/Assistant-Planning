$ErrorActionPreference='Stop'
$root=Split-Path $PSScriptRoot -Parent
if(-not(Test-Path (Join-Path $root 'DEV_ONLY'))){throw 'Isolated preview only'}
Add-Type -AssemblyName System.Windows.Forms,System.Drawing,System.Web.Extensions
$assembly=[Reflection.Assembly]::LoadFile((Join-Path $root 'SDIS-Collegues.exe'))
$type=$assembly.GetType('MainForm')
$flags=[Reflection.BindingFlags]'Instance,NonPublic'
$form=[Activator]::CreateInstance($type,[object[]]@($true,$true))
try{
 $form.ApplyDemo('google-dendreo')
 $fixture=@"
{"ok":false,"status":"partial","syncMode":"google-dendreo","message":"Synchronisation partielle. Google Agenda : OK. Dendreo : authentification expiree.","summary":{"guardsAnalyzed":4,"googleAdded":1,"googleUpdated":0,"googleRemoved":2,"added":0,"removed":0,"alreadyUpToDate":0},"googleStatus":{"connected":true,"configured":true,"gmailScope":true},"dendreoStatus":{"connected":false,"reconnect":true},"agattStatus":{"connected":true},"lastRun":{"time":"2026-12-28T07:00:00Z","ok":false,"status":"partial","message":"Dendreo : reconnexion requise."},"history":[{"time":"2026-12-28T07:00:00Z","ok":false,"status":"partial","services":{"agatt":{"status":"ok","message":"Planning verifie"},"google":{"status":"ok","message":"Agenda verifie"},"dendreo":{"status":"error","message":"Connexion expiree","action":"Reconnectez Dendreo"},"mail":{"status":"ok"}},"changes":[{"service":"Google","operation":"added","date":"2027-01-02"}]}]}
"@
 $data=([System.Web.Script.Serialization.JavaScriptSerializer]::new()).DeserializeObject($fixture)
 $detail=$type.GetMethod('FormatSyncResult',$flags).Invoke($form,[object[]]@($data))
 if($detail -notmatch 'Google Agenda : 1' -or $detail -notmatch 'Dendreo : 0' -or $detail -notmatch 'partielle'){throw 'Confirmed partial result counts missing'}
 $type.GetMethod('ApplyStatus',$flags).Invoke($form,[object[]]@($data))|Out-Null
 $last=$type.GetField('lastRun',$flags).GetValue($form)
 if($last.Text -notmatch 'partielle' -or $last.ForeColor -ne [Drawing.Color]::FromArgb(149,85,0)){throw 'Partial status not visible'}
 $history=$type.GetField('historyList',$flags).GetValue($form)
 if(-not(($history.Items|Out-String) -match 'Reconnectez Dendreo')){throw 'Recovery action not visible'}
 $form.Opacity=0;$form.Show();[Windows.Forms.Application]::DoEvents()
 $bmp=[Drawing.Bitmap]::new($form.Width,$form.Height)
 try{$form.DrawToBitmap($bmp,[Drawing.Rectangle]::new(0,0,$form.Width,$form.Height));$bmp.Save((Join-Path $root 'audit-ui-partial.png'),[Drawing.Imaging.ImageFormat]::Png)}finally{$bmp.Dispose()}
 Write-Output 'PASS: compiled partial UI, confirmed counts, orange status and recovery actions'
}finally{$form.Close();$form.Dispose()}
