$ErrorActionPreference='Stop'
$root=Split-Path $PSScriptRoot -Parent
if(-not(Test-Path (Join-Path $root 'DEV_ONLY'))){throw 'Isolated test only'}
Add-Type -AssemblyName System.IO.Compression.FileSystem
$testRoot=Join-Path $root ('.audit-recovery-'+[guid]::NewGuid().ToString('N'))
New-Item -ItemType Directory -Path $testRoot|Out-Null
$compiler=Join-Path $env:WINDIR 'Microsoft.NET\Framework64\v4.0.30319\csc.exe'
foreach($stage in @('prepared','old-moved','new-installed')){
 $case=Join-Path $testRoot $stage;$env:SDIS_COLLEAGUES_TEST_DIR=$case;$env:SDIS_AUDIT_UPDATE_CRASH_STAGE=$stage
 $install=Join-Path $case 'installed';$payload=Join-Path $case 'payload';$temp=Join-Path $case 'updater'
 foreach($d in @($case,$install,$payload,$temp)){New-Item -ItemType Directory -Path $d|Out-Null}
 $source=Join-Path $case 'app.cs';[IO.File]::WriteAllText($source,'class App { static void Main() { } }')
 & $compiler /nologo /target:winexe /platform:x64 /out:$(Join-Path $install 'SDIS-Collegues.exe') $source
 if($LASTEXITCODE -ne 0){throw 'Dummy old build fails'}
 [IO.File]::WriteAllText($source,'class App { static void Main() { System.Threading.Thread.Sleep(3000); } }')
 & $compiler /nologo /target:winexe /platform:x64 /out:$(Join-Path $payload 'SDIS-Collegues.exe') $source
 if($LASTEXITCODE -ne 0){throw 'Dummy new build fails'}
 $oldHash=(Get-FileHash (Join-Path $install 'SDIS-Collegues.exe')).Hash
 [IO.File]::WriteAllText((Join-Path $install 'app-version.json'),'{"version":"1.0.64"}')
 [IO.File]::WriteAllText((Join-Path $install 'old.txt'),'old installation')
 [IO.File]::WriteAllText((Join-Path $payload 'app-version.json'),'{"version":"1.0.65"}')
 [IO.File]::WriteAllText((Join-Path $payload 'configure-background-task.ps1'),'param($InstallRoot)')
 $dataFile=Join-Path $case 'user-data.json';[IO.File]::WriteAllText($dataFile,'{"personal":"untouched"}');$dataHash=(Get-FileHash $dataFile).Hash
 $package=Join-Path $case 'package.zip';[IO.Compression.ZipFile]::CreateFromDirectory($payload,$package)
 $lock=Join-Path $case 'update.lock';$exe=Join-Path $install 'SDIS-Collegues.exe'
 $start=[Diagnostics.ProcessStartInfo]::new()
 $start.FileName=Join-Path $env:WINDIR 'System32\WindowsPowerShell\v1.0\powershell.exe'
 $start.Arguments='-NoProfile -ExecutionPolicy Bypass -File "'+(Join-Path $root 'update-helper.ps1')+'" -Package "'+$package+'" -InstallRoot "'+$install+'" -Exe "'+$exe+'" -UpdateLock "'+$lock+'" -ExpectedVersion 1.0.65 -TempRoot "'+$temp+'"'
 $start.UseShellExecute=$false;$start.CreateNoWindow=$true;$start.WorkingDirectory=$case
 $worker=[Diagnostics.Process]::Start($start)
 [IO.File]::WriteAllText($lock,(@{pid=$worker.Id;type='update'}|ConvertTo-Json -Compress))
 $marker=Join-Path $case ('audit-update-'+$stage+'.ready')
 try{
  $until=(Get-Date).AddSeconds(15)
  while(!(Test-Path -LiteralPath $marker) -and (Get-Date) -lt $until -and !$worker.HasExited){Start-Sleep -Milliseconds 100}
  if(!(Test-Path -LiteralPath $marker)){throw "No crash checkpoint: $stage"}
  if([int](Get-Content -LiteralPath $marker -Raw) -ne $worker.Id){throw 'Unexpected process marker'}
  $worker.Kill();if(!$worker.WaitForExit(10000)){throw 'Test updater failed to stop'}
 }finally{if(!$worker.HasExited){$worker.Kill()};$worker.Dispose()}
 $journal=Join-Path $case 'update-recovery.json'
 if((Get-Content -LiteralPath $journal -Raw|ConvertFrom-Json).stage -ne $stage){throw 'Durable recovery state absent'}
 $recovery=Join-Path $case 'recover-update.ps1'
 & $recovery -InstallRoot $install -Journal $journal
 if((Get-Content -LiteralPath (Join-Path $install 'app-version.json') -Raw|ConvertFrom-Json).version -ne '1.0.64'){throw 'Old version not restored'}
 if((Get-FileHash -LiteralPath $exe).Hash -ne $oldHash){throw 'Old executable not restored exactly'}
 if((Get-FileHash -LiteralPath $dataFile).Hash -ne $dataHash){throw 'User data changed'}
 if(Test-Path -LiteralPath $lock){throw 'Interrupted updater lock stayed active'}
 if((Get-Content -LiteralPath $journal -Raw|ConvertFrom-Json).stage -ne 'recovered'){throw 'Recovery outcome not recorded'}
 Write-Output "PASS: actual process killed at $stage, old executable SHA-256 and data intact"
}
