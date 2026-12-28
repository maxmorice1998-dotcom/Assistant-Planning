# Windows synthetic/offline release delta tests. Never writes installed application.
Set-StrictMode -Version Latest
$ErrorActionPreference='Stop'
Add-Type -AssemblyName System.IO.Compression
Add-Type -AssemblyName System.IO.Compression.FileSystem
$root=Split-Path $PSScriptRoot -Parent
if(!(Test-Path (Join-Path $root 'DEV_ONLY'))){throw 'Isolated checkout required.'}
$fixture=Join-Path $root ('.delta-builder-test-'+[guid]::NewGuid().ToString('N'))
[void][IO.Directory]::CreateDirectory($fixture)
[IO.File]::WriteAllText((Join-Path $fixture 'FIXTURE_ONLY'),'Synthetic ZIP tests only.')
$builder=Join-Path $root 'Build-DeltaPackage.ps1'
$utf8=New-Object Text.UTF8Encoding($false)
$passed=0
function Check($condition,[string]$message){if(!$condition){throw $message}}
function Make-Zip([string]$Name,[string]$Version,$Rows){
 $path=Join-Path $fixture $Name
 $archive=[IO.Compression.ZipFile]::Open($path,[IO.Compression.ZipArchiveMode]::Create)
 try{
  $all=,@('app-version.json',('{"version":"'+$Version+'"}'),0);if($Rows.Count -gt 0){if($Rows[0] -is [string]){$all+=,@($Rows)}else{$all+=@($Rows)}}
  foreach($row in $all){
   $entry=$archive.CreateEntry([string]$row[0])
   if($row.Count -gt 2){$entry.ExternalAttributes=[int]$row[2]}
   $writer=New-Object IO.StreamWriter($entry.Open(),$utf8)
   try{$writer.Write([string]$row[1])}finally{$writer.Dispose()}
  }
 }finally{$archive.Dispose()}
 return $path
}
function Hash([string]$Path){return (Get-FileHash -LiteralPath $Path -Algorithm SHA256).Hash.ToLowerInvariant()}
function Output([string]$Dir){$path=Join-Path $fixture $Dir;[void][IO.Directory]::CreateDirectory($path);return Join-Path $path 'AssistantPlanning-delta-1.0.70.zip'}
function Build([string]$A,[string]$B,[string]$Out,[string]$AHash=(Hash $A),[string]$BHash=(Hash $B),[string]$Version='1.0.71'){
 return & $builder -BaseZip $A -BaseVersion '1.0.70' -BaseSha256 $AHash -TargetZip $B -TargetVersion $Version -TargetSha256 $BHash -OutputPath $Out
}
function Reject([string]$Name,[scriptblock]$Action,[string]$Out){
 $failed=$false;try{$null=& $Action}catch{$failed=$true}
 Check $failed ('Unsafe input accepted: '+$Name)
 Check (!(Test-Path -LiteralPath $Out)) ('Unsafe output exists: '+$Name)
 Check (@(Get-ChildItem (Split-Path $Out -Parent) -Filter '.delta-*.tmp' -File).Count -eq 0) ('Temporary artifact leaked: '+$Name)
 Write-Output ('PASS reject '+$Name);$script:passed++
}
function Read-Entry($Entry){$r=New-Object IO.StreamReader($Entry.Open(),$utf8);try{return $r.ReadToEnd()}finally{$r.Dispose()}}
$base=Make-Zip 'base.zip' '1.0.70' @(@('sync.js','same'),@('assets/icon.png','old'),@('node_modules/mock/remove.js','old'))
$target=Make-Zip 'target.zip' '1.0.71' @(@('sync.js','same'),@('assets/icon.png','new'),@('node_modules/mock/add.js','new'))
$out=Output 'valid-a';$a=Build $base $target $out
Check ($a.changed -eq 3 -and $a.unchanged -eq 1 -and $a.removed -eq 1) 'Incorrect change counts'
Check ($a.descriptor.sha256 -ceq (Hash $out) -and $a.descriptor.size -eq (Get-Item $out).Length) 'Descriptor integrity mismatch'
Check ($a.descriptor.fromVersion -ceq '1.0.70' -and $a.descriptor.url.EndsWith('/v1.0.71-transactional/AssistantPlanning-delta-1.0.70.zip')) 'Descriptor route mismatch'
$archive=[IO.Compression.ZipFile]::OpenRead($out)
try{
 $names=@($archive.Entries|ForEach-Object FullName)
 Check (($names -join '|') -ceq 'delta-plan.json|files/app-version.json|files/assets/icon.png|files/node_modules/mock/add.js') 'Unexpected delta entries'
 $plan=(Read-Entry ($archive.GetEntry('delta-plan.json')))|ConvertFrom-Json
 Check ($plan.schema -eq 1 -and $plan.fromVersion -ceq '1.0.70' -and $plan.toVersion -ceq '1.0.71') 'Plan version mismatch'
 Check (@($plan.base).Count -eq 4 -and @($plan.target).Count -eq 4) 'Inventory incomplete'
 Check (@($plan.base|Where-Object path -eq 'node_modules/mock/remove.js').Count -eq 1 -and @($plan.target|Where-Object path -eq 'node_modules/mock/remove.js').Count -eq 0) 'Deletion not represented'
 foreach($item in $plan.target){
  $payload=$archive.GetEntry('files/'+$item.path)
  $origin=$null
  if(!$payload){$origin=[IO.Compression.ZipFile]::OpenRead($base);$payload=$origin.GetEntry($item.path)}
  try{$stream=$payload.Open();$sha=[Security.Cryptography.SHA256]::Create();try{$actual=[BitConverter]::ToString($sha.ComputeHash($stream)).Replace('-','').ToLowerInvariant()}finally{$sha.Dispose();$stream.Dispose()};Check ($actual -ceq $item.sha256 -and $payload.Length -eq $item.size) ('Reconstruction mismatch '+$item.path)}finally{if($origin){$origin.Dispose()}}
 }
}finally{$archive.Dispose()}
$second=Output 'valid-b';$b=Build $base $target $second
Check ((Hash $out) -ceq (Hash $second)) 'Determinism failed'
Write-Output 'PASS deterministic changed-only ZIP, complete inventories, independent reconstruction and descriptor';$passed++
$badOut=Output 'hash';Reject 'base SHA mismatch' {Build $base $target $badOut ('0'*64)} $badOut
$badOut=Output 'version';Reject 'target version mismatch' {Build $base $target $badOut (Hash $base) (Hash $target) '1.0.72'} $badOut
$cases=@(
 @{n='traversal';r=@(@('assets/../sync.js','x'))},
 @{n='backslash';r=@(@('assets\icon.png','x'))},
 @{n='absolute';r=@(@('/assets/icon.png','x'))},
 @{n='ADS';r=@(@('assets/icon.png:stream','x'))},
 @{n='device';r=@(@('assets/CON.txt','x'))},
 @{n='device padded';r=@(@('assets/CON .txt','x'))},
 @{n='short alias';r=@(@('assets/ICON~1.png','x'))},
 @{n='trailing dot';r=@(@('assets/icon.','x'))},
 @{n='trailing space';r=@(@('assets/icon ','x'))},
 @{n='empty segment';r=@(@('assets//icon.png','x'))},
 @{n='case collision';r=@(@('assets/Icon.png','x'),@('assets/icon.png','y'))},
 @{n='directory case collision';r=@(@('assets/Foo/a','x'),@('assets/foo/b','x'))},
 @{n='duplicate';r=@(@('sync.js','x'),@('sync.js','y'))},
 @{n='file directory collision';r=@(@('assets/item','x'),@('assets/item/sub','x'))},
 @{n='symlink';r=@(@('assets/link','x',-1610612736))},
 @{n='reparse';r=@(@('assets/link','x',1024))},
 @{n='directory';r=@(@('assets/folder/','',16))},
 @{n='private profile';r=@(@('runtime/profiles/account','x'))},
 @{n='private root config';r=@(@('colleague-config.json','x'))},
 @{n='private DPAPI';r=@(@('assets/data.dpapi','x'))},
 @{n='unreviewed root';r=@(@('local-data.json','x'))}
)
$i=0
foreach($case in $cases){
 $i++;$bad=Make-Zip ('bad-'+$i+'.zip') '1.0.71' $case.r;$badOut=Output ('bad-'+$i)
 Reject $case.n {Build $base $bad $badOut} $badOut
}
$case=Make-Zip 'rename.zip' '1.0.71' @(@('assets/Icon.png','old'))
$badOut=Output 'rename';Reject 'case-only rename across versions' {Build $base $case $badOut} $badOut
Write-Output ("PASS total "+$passed+"; fixture "+$fixture)
