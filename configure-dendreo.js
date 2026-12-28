"use strict";
// Supplied only by the local, masked Windows prompt, not by CLI arguments.
const { spawnSync }=require("node:child_process");
const { join }=require("node:path");
const rt=require("./runtime-config");
const {stateName}=require("./dendreo-reconnect");
try {
  if (process.platform!=="win32" || process.argv[2]!=="--prompt") throw new Error();
  const prompt = String.raw`
$ErrorActionPreference='Stop'
[Console]::OutputEncoding=[Text.UTF8Encoding]::new($false)
Add-Type -AssemblyName System.Windows.Forms
Add-Type -AssemblyName System.Drawing
$form=New-Object Windows.Forms.Form
$form.Text='Assistant Planning - Dendreo UDSP14'
$form.ClientSize=New-Object Drawing.Size(410,180)
$form.StartPosition='CenterScreen'
$label=New-Object Windows.Forms.Label
$label.Text='Identifiants extranet formateur (chiffres sur ce PC)'
$label.Location=New-Object Drawing.Point(16,16); $label.AutoSize=$true
$user=New-Object Windows.Forms.TextBox
$user.Location=New-Object Drawing.Point(16,48); $user.Width=375
$user.AccessibleName='Adresse e-mail Dendreo'
$pass=New-Object Windows.Forms.TextBox
$pass.Location=New-Object Drawing.Point(16,82); $pass.Width=375
$pass.UseSystemPasswordChar=$true; $pass.AccessibleName='Mot de passe Dendreo'
$ok=New-Object Windows.Forms.Button
$ok.Text='Enregistrer'; $ok.Location=New-Object Drawing.Point(215,130); $ok.Width=90; $ok.DialogResult='OK'
$cancel=New-Object Windows.Forms.Button
$cancel.Text='Annuler'; $cancel.Location=New-Object Drawing.Point(316,130); $cancel.DialogResult='Cancel'
$form.Controls.AddRange(@($label,$user,$pass,$ok,$cancel)); $form.AcceptButton=$ok; $form.CancelButton=$cancel
if($form.ShowDialog() -eq 'OK'){
 @{username=$user.Text.Trim();password=$pass.Text}|ConvertTo-Json -Compress
}
$pass.Clear(); $form.Dispose()
`;
  const ps=join(process.env.SystemRoot||"C:\\Windows","System32","WindowsPowerShell","v1.0","powershell.exe");
  const input=spawnSync(ps,["-NoProfile","-STA","-Command",prompt],{encoding:"utf8",windowsHide:true,maxBuffer:16384});
  if(input.error || input.status!==0) throw new Error();
  const raw=input.stdout.trim();
  if(!raw) process.exit(0);
  if (raw.length>16000) throw new Error();
  const {username,password}=JSON.parse(raw);
  if (typeof username!=="string" || !/^[^\s@]+@[^\s@]+$/.test(username)
    || typeof password!=="string" || !password || password.length>2048) throw new Error();
  rt.saveSecret("dendreo-login",JSON.stringify({username,password}));
  rt.writeJson(stateName,{at:0,pending:false});
  console.log("Identifiants Dendreo protégés pour ce compte Windows.");
} catch {
  console.error("Enregistrement refusé ou protection Windows indisponible.");
  process.exitCode=1;
}
