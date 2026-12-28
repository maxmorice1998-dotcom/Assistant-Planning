param([Parameter(Mandatory=$true)][string]$PackageZip)
$ErrorActionPreference='Stop'
$root=Split-Path $PSScriptRoot -Parent
if(!(Test-Path -LiteralPath (Join-Path $root 'DEV_ONLY'))){throw 'Isolated test only'}
$zip=[IO.Path]::GetFullPath($PackageZip)
$f=Join-Path $root ('.uninstall-recovery-native-'+[guid]::NewGuid().ToString('N'));New-Item -ItemType Directory -Force -Path "$f\runtime\node","$f\test-data"|Out-Null
Add-Type -AssemblyName System.IO.Compression.FileSystem
$archive=[IO.Compression.ZipFile]::OpenRead($zip);try{foreach($n in @('SDIS-Collegues.exe','background-sync.js','update-client.js','operation-lock.js','runtime/node/node.exe')){$matches=@($archive.Entries|Where-Object {$_.FullName.Replace('\','/') -ceq $n});if($matches.Count -ne 1){throw "Missing exact payload entry $n"};[IO.Compression.ZipFileExtensions]::ExtractToFile($matches[0],(Join-Path $f ($n.Replace('/','\'))),$false)}}finally{$archive.Dispose()}
[IO.File]::WriteAllText("$f\runtime-config.js",'const path=require("path");const dataDir=path.join(__dirname,"test-data");module.exports={dataDir,dataPath:n=>path.join(dataDir,n)};')
[IO.File]::WriteAllText("$f\colleague-runner.js",'module.exports={run:async function(){require("fs").writeFileSync(require("path").join(__dirname,"test-data","sync-started.txt"),"synthetic only");return {ok:true};}};')
[IO.File]::WriteAllText("$f\diagnostic-report.js",'module.exports={safeMessage:e=>String(e?.message||"mock error")};')
$env:SDIS_COLLEAGUES_TEST_DIR="$f\test-data"
$version=(Get-Item "$f\SDIS-Collegues.exe").VersionInfo.FileVersion;if($version -ne '1.0.68.0'){throw "Wrong native version $version"}
foreach($case in @(@('no-journal','', $true),@('pending','{"stage":"manual-required"}',$false),@('interrupted','{"stage":"old-moved"}',$false),@('corrupt','not JSON',$false),@('completed','{"stage":"completed"}',$true),@('recovered','{"stage":"recovered"}',$true))){
 foreach($n in @('update-recovery.json','sync-started.txt','assistant-planning.log')){$p="$f\test-data\$n";if(Test-Path -LiteralPath $p){[IO.File]::Delete($p)}}
 if($case[1]){[IO.File]::WriteAllText("$f\test-data\update-recovery.json",$case[1])}
 $psi=[Diagnostics.ProcessStartInfo]::new("$f\SDIS-Collegues.exe",'--background-sync');$psi.WorkingDirectory=$f;$psi.UseShellExecute=$false
 $p=[Diagnostics.Process]::Start($psi);try{if(!$p.WaitForExit(15000)){if(!$p.HasExited){$p.Kill()};throw "Native timeout $($case[0])"};if($p.ExitCode -ne 0){throw "Native exit $($p.ExitCode) $($case[0])"}}finally{$p.Dispose()}
 $started=Test-Path -LiteralPath "$f\test-data\sync-started.txt";if($started -ne [bool]$case[2]){throw "Unexpected sync decision $($case[0])"}
 $log=Get-Content -LiteralPath "$f\test-data\assistant-planning.log" -Raw;if(!$started -and $log -notmatch 'Restauration requise'){throw 'Blocked state not logged'}
 "PASS exact 1.0.68 ZIP native --background-sync + real update-client recovery check, $($case[0]), mock engine started=$started"
}