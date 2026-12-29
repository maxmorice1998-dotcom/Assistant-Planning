$ErrorActionPreference='Stop'
$root=Split-Path $PSScriptRoot -Parent
if(!(Test-Path -LiteralPath "$root\DEV_ONLY")){throw 'Synthetic fixture only'}
Add-Type -AssemblyName System.Windows.Forms,System.Drawing,System.Web.Extensions,System.Security
[Windows.Forms.Application]::EnableVisualStyles()
$fixture=Join-Path $root '.credentials-recipe'
New-Item -ItemType Directory -Force -Path "$fixture\secrets"|Out-Null
Set-Content -LiteralPath "$fixture\FIXTURE_ONLY" -Value 'Synthetic credential fixture'
$env:SDIS_COLLEAGUES_TEST_DIR=$fixture
$path="$fixture\secrets\dendreo-login.dpapi"
$sample='{"username":"fixture@example.test","password":"fictif-2027-pass"}'
$secret=[Security.Cryptography.ProtectedData]::Protect([Text.Encoding]::UTF8.GetBytes($sample),$null,[Security.Cryptography.DataProtectionScope]::CurrentUser)
[IO.File]::WriteAllText($path,[Convert]::ToBase64String($secret),[Text.UTF8Encoding]::new($false))
$assembly=[Reflection.Assembly]::LoadFile("$root\SDIS-Collegues.exe")
$type=$assembly.GetType('MainForm');$flags=[Reflection.BindingFlags]'Instance,NonPublic';$sf=[Reflection.BindingFlags]'Static,Public,NonPublic'
function Assert($cond,[string]$message){if(!$cond){throw $message}}
function Children($control){foreach($c in $control.Controls){$c;Children $c}}
$type.GetField('SyntheticDpi',$sf).SetValue($null,$true)
$getter=$type.GetMethod('ReadDendreoLoginFile',$sf)
$result=$getter.Invoke($null,@($path))
Assert ($result['username'] -eq 'fixture@example.test' -and $result['password'] -eq 'fictif-2027-pass') 'DPAPI read did not return valid synthetic credentials'
Assert ($null -eq $getter.Invoke($null,@("$fixture\missing"))) 'missing secret must not prefill'
$bad="$fixture\bad.dpapi";Set-Content -LiteralPath $bad -Value 'not-base64'
Assert ($null -eq $getter.Invoke($null,@($bad))) 'corrupt secret must not prefill'
$hash=(Get-FileHash -LiteralPath $path).Hash
foreach($scale in @(1.0,1.25,1.5,2.0)){
 $type.GetField('PreviewScale',$sf).SetValue($null,[single]$scale)
 $form=[Activator]::CreateInstance($type,[object[]]@($true,$true));$form.Opacity=0
 $script:testError=$null;$script:done=$false
 $timer=[Windows.Forms.Timer]::new();$timer.Interval=120
 $timer.Add_Tick({
  foreach($dialog in [Windows.Forms.Application]::OpenForms){
   if($dialog.Text -ne 'Identifiants Dendreo'){continue}
   $timer.Stop();try{
    $controls=@(Children $dialog);$email=$controls|Where-Object AccessibleName -eq 'Adresse e-mail Dendreo'
    $password=$controls|Where-Object AccessibleName -eq 'Mot de passe Dendreo'
    $show=$controls|Where-Object AccessibleName -eq 'Afficher le mot de passe Dendreo'
    Assert ($email.Text -eq 'fixture@example.test' -and $password.Text -eq 'fictif-2027-pass') 'dialog not prefilled'
    Assert ($password.UseSystemPasswordChar -and !$show.Checked) 'password visible by default'
    $save=$controls|Where-Object {$_.Text -eq "Enregistrer" -and $_ -is [Windows.Forms.Button]};Assert (!$save.Enabled) "unchanged credentials must not be re-saved";$password.Text="fictif-modifie";Assert ($save.Enabled) "edited secret must permit save";$password.Text="fictif-2027-pass";Assert (!$save.Enabled) "restored value must not require save"
    $show.Checked=$true;Assert (!$password.UseSystemPasswordChar) 'reveal control did not work'
    $show.Checked=$false;Assert ($password.UseSystemPasswordChar) 'password did not remask'
    Assert ($dialog.ClientRectangle.Contains($show.Parent.Bounds) -and $show.Parent.ClientRectangle.Contains($show.Bounds)) 'checkbox clipped'
    $script:done=$true
   }catch{$script:testError=$_.Exception.Message}finally{$dialog.DialogResult=[Windows.Forms.DialogResult]::Cancel;$dialog.Close()};break
  }
 })
 try{$form.Show();$timer.Start();$type.GetMethod('ConfigureDendreo',$flags).Invoke($form,@($null,$null))|Out-Null
  Assert ($script:done -and !$script:testError) "UI fixture failed: $script:testError"
  Assert ((Get-FileHash -LiteralPath $path).Hash -eq $hash) 'secret changed on cancel'
  "PASS native credential prefill, mask, reveal/remask, cancel, DPI $scale"
 }finally{$timer.Stop();$timer.Dispose();$form.Close();$form.Dispose()}
}