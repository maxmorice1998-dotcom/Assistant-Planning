$ErrorActionPreference='Stop'
$root=Split-Path $PSScriptRoot -Parent;if(!(Test-Path -LiteralPath (Join-Path $root 'DEV_ONLY'))){throw 'Isolated test only'}
$fixture=Join-Path $root ('.worker-csharp-'+[guid]::NewGuid().ToString('N'));[IO.Directory]::CreateDirectory($fixture)|Out-Null
Set-Content -LiteralPath "$fixture\FIXTURE_ONLY" 'Synthetic worker leases'
$compiler=Join-Path $env:WINDIR 'Microsoft.NET\Framework64\v4.0.30319\csc.exe'
foreach($kind in @('launcher','migration')){
 $out=Join-Path $fixture ($kind+'.exe')
 $args=@('/nologo','/target:winexe','/platform:x64','/optimize+','/codepage:65001','/reference:System.Windows.Forms.dll','/reference:System.Drawing.dll','/reference:System.Web.Extensions.dll','/reference:System.Security.dll',"/out:$out")
 if($kind -eq 'launcher'){$args+=Join-Path $root 'AssistantPlanning-UpdateLauncher.cs';$type='AssistantPlanningUpdateLauncher'}else{$args+=@( (Join-Path $root 'Assistant-Planning-Migration.cs'),(Join-Path $root 'MigrationRelease.cs'));$type='Migration'}
 & $compiler @args;if($LASTEXITCODE){throw "$kind compile failed"}
 $method=[Reflection.Assembly]::LoadFile($out).GetType($type).GetMethod('WorkerActive',[Reflection.BindingFlags]'Static,NonPublic')
 if(!$method){throw "$kind guard method absent"}
 $file=Join-Path $fixture 'sync-worker.lock'
 function Invoke-Worker(){[bool]$method.Invoke($null,[object[]]@([string]$fixture))}
 if(Test-Path -LiteralPath $file){Remove-Item -LiteralPath $file -Force}
 if(Invoke-Worker){throw "$kind absent worker unexpectedly active"}
 [IO.File]::WriteAllText($file,(@{pid=$PID;type='sync-worker';date=[DateTime]::UtcNow.ToString('o');nonce=('a'*48)}|ConvertTo-Json -Compress))
 if(!(Invoke-Worker)){throw "$kind live worker bypassed"}
 [IO.File]::WriteAllText($file,'{malformed');if(!(Invoke-Worker)){throw "$kind malformed worker bypassed"}
 [IO.File]::WriteAllText($file,(@{pid=2147483647;type='sync-worker';date=[DateTime]::UtcNow.ToString('o');nonce='bad'}|ConvertTo-Json -Compress));if(!(Invoke-Worker)){throw "$kind invalid metadata bypassed"}
 [IO.File]::WriteAllText($file,(@{pid=2147483647;type='sync-worker';date=[DateTime]::UtcNow.ToString('o');nonce=('a'*48)}|ConvertTo-Json -Compress))
 if((Invoke-Worker) -or !(Test-Path -LiteralPath $file)){throw "$kind dead worker not ignored or deleted"}
 "PASS $kind compiled actual source; absent/live/malformed/invalid/dead worker guard and no deletion"
}
