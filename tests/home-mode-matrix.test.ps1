$ErrorActionPreference='Stop'
$root=Split-Path $PSScriptRoot -Parent
if(!(Test-Path "$root\DEV_ONLY")){throw 'Isolated fixture only'}
Add-Type -AssemblyName System.Windows.Forms,System.Drawing,System.Web.Extensions
[Windows.Forms.Application]::EnableVisualStyles()
$a=[Reflection.Assembly]::LoadFile("$root\SDIS-Collegues.exe");$t=$a.GetType('MainForm');$flags=[Reflection.BindingFlags]'Instance,NonPublic';$sf=[Reflection.BindingFlags]'Static,Public,NonPublic';$t.GetField('SyntheticDpi',$sf).SetValue($null,$true)
$json=[System.Web.Script.Serialization.JavaScriptSerializer]::new()
function Assert($cond,[string]$message){if(!$cond){throw $message}}
function F($f,$n){$t.GetField($n,$flags).GetValue($f)}
function B($value){if($value){'true'}else{'false'}}
foreach($scale in @(1.0,1.25,1.5,2.0)){
 $t.GetField('PreviewScale',$sf).SetValue($null,[single]$scale)
 $f=[Activator]::CreateInstance($t,[object[]]@($true,$true));$f.Opacity=0
 try{
  $f.ClientSize=[Drawing.Size]::new([int](1040*$scale),[int](710*$scale));$f.PreviewDesign('empty');$f.Show();[Windows.Forms.Application]::DoEvents()
  $panel=F $f 'homeModePanel';$title=F $f 'homeModeTitle';$modes=F $f 'homeModes'
  Assert ($panel.Visible -and $title.Text -match 'AGATT obligatoire' -and $title.Text -match 'un agenda ou les deux') 'New user cannot see rules'
  foreach($m in $modes){Assert ($m.Visible -and $m.Enabled -and $panel.ClientRectangle.Contains($m.Bounds)) 'Home choice clipped or unavailable'}
  foreach($mode in @('google-only','dendreo-only','google-dendreo')){
   for($n=0;$n -lt 8;$n++){
    $ag=[bool]($n-band 1);$g=[bool]($n-band 2);$d=[bool]($n-band 4)
    $response=$json.DeserializeObject(('{"ok":true,"profile":{"syncMode":"'+$mode+'","agattUrl":"https://agatt-prod.sdis14.fr/register/index.php?a=gardeExercice","dendreoBaseUrl":"https://formation.pompiers-14.org/","compatible":true,"autoSyncMode":"manual","autoSyncTime":"07:00"},"agattStatus":{"connected":'+(B $ag)+',"configured":true},"googleStatus":{"connected":'+(B $g)+',"configured":true},"dendreoStatus":{"connected":'+(B $d)+',"configured":true},"history":[],"dashboard":{"upcoming":[]}}'))
    $t.GetMethod('ApplyStatus',$flags).Invoke($f,[object[]]@($response))|Out-Null
    Assert ($panel.Visible -and (@($modes|Where-Object Checked).Count -eq 1)) 'Current selection not visible or ambiguous'
    $expected=if($mode -eq 'google-only'){0}elseif($mode -eq 'dendreo-only'){1}else{2}
    Assert $modes[$expected].Checked 'Wrong destination selected'
    $summary=(F $f 'summary').Text;$button=F $f 'syncButton'
    if(!$ag){Assert ($summary -match 'AGATT.*indispensable' -and $button.Text -ne 'Synchroniser') 'AGATT missing implies false readiness'}
    elseif($mode -eq 'google-dendreo' -and ($g -xor $d)){
     Assert ($button.Text -eq 'Synchroniser' -and $summary -match $(if($g){'Google Agenda prêt.*Dendreo à vérifier'}else{'Dendreo prêt.*Google Agenda à vérifier'})) 'Partial readiness not actionable'
    }elseif($ag -and (($mode -eq 'google-only' -and $g) -or ($mode -eq 'dendreo-only' -and $d) -or ($mode -eq 'google-dendreo' -and $g -and $d))){Assert ($summary -eq 'Connexions nécessaires vérifiées') 'Selected connections not ready'}
    Assert ((F $f 'googleCard').Visible -eq ($mode -ne 'dendreo-only') -and (F $f 'dendreoCard').Visible -eq ($mode -ne 'google-only')) 'Disabled service card visible or selected service missing'
   }
  }
  $f.PreviewDesign('partial');[Windows.Forms.Application]::DoEvents()
  if($scale -eq 1){$bmp=[Drawing.Bitmap]::new($f.Width,$f.Height);try{$f.DrawToBitmap($bmp,[Drawing.Rectangle]::new(0,0,$bmp.Width,$bmp.Height));$bmp.Save("$root\Accueil-choix-visible-partiel.png",[Drawing.Imaging.ImageFormat]::Png)}finally{$bmp.Dispose()};$f.PreviewDesign('empty');$bmp=[Drawing.Bitmap]::new($f.Width,$f.Height);try{$f.DrawToBitmap($bmp,[Drawing.Rectangle]::new(0,0,$bmp.Width,$bmp.Height));$bmp.Save("$root\Accueil-premier-lancement.png",[Drawing.Imaging.ImageFormat]::Png)}finally{$bmp.Dispose()}}
  $f.ClientSize=[Drawing.Size]::new([int](580*$scale),[int](600*$scale));$f.PerformLayout();[Windows.Forms.Application]::DoEvents()
  foreach($m in $modes){Assert $panel.ClientRectangle.Contains($m.Bounds) 'Narrow home choices clipped'}
  "PASS novice entry + 24 connection/mode combinations, selected service visibility, readable partial and blocked source, narrow layout; DPI $scale"
 }finally{$f.Dispose()}
}