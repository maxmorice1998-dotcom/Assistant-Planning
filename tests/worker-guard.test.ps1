$ErrorActionPreference='Stop'
$root=Split-Path $PSScriptRoot -Parent;if(!(Test-Path -LiteralPath (Join-Path $root 'DEV_ONLY'))){throw 'Isolated guard test only'}
. (Join-Path $root 'recover-update.ps1') -Library
$fixture=Join-Path $root ('.worker-guard-'+[guid]::NewGuid().ToString('N'));[IO.Directory]::CreateDirectory($fixture)|Out-Null
Set-Content -LiteralPath (Join-Path $fixture 'FIXTURE_ONLY') -Value 'Synthetic worker leases only'
$file=Join-Path $fixture 'sync-worker.lock'
function Lease($pidValue,$valid=$true){
 $m=[ordered]@{pid=$pidValue;type='sync-worker';date=[DateTime]::UtcNow.ToString('o');nonce=('a'*48)}
 if(!$valid){$m.nonce='bad'}
 [IO.File]::WriteAllText($file,($m|ConvertTo-Json -Compress))
}
function Assert($cond,[string]$message){if(!$cond){throw $message}}
Lease $PID;Assert (Test-SyncLeaseActive $fixture) 'live worker with absent parent must block';Assert (Test-Path -LiteralPath $file) 'worker removed'
'PASS live worker with absent parent blocks update/recovery'
[IO.File]::WriteAllText($file,'{malformed');Assert (Test-SyncLeaseActive $fixture) 'malformed worker must block'
'PASS unreadable worker blocks conservatively'
Lease 2147483647 $false;Assert (Test-SyncLeaseActive $fixture) 'invalid nonce + dead PID must block'
'PASS malformed metadata blocks even if PID is dead'
Lease 2147483647;Assert (!(Test-SyncLeaseActive $fixture)) 'valid dead worker should not block';Assert (Test-Path -LiteralPath $file) 'dead worker removed'
'PASS valid dead worker ignored without deleting its file'
$parent=Join-Path $fixture 'sync.lock';[IO.File]::WriteAllText($parent,(@{pid=$PID;type='sync'}|ConvertTo-Json))
Assert (Test-SyncLeaseActive $fixture) 'live parent must still block'
'PASS existing parent sync guard retained'
[IO.File]::WriteAllText($parent,(@{pid=2147483647;type='sync'}|ConvertTo-Json));Lease $PID
Assert (Test-SyncLeaseActive $fixture) 'orphan parent with live worker must block';Assert (Test-Path -LiteralPath $parent) 'parent removed unexpectedly'
'PASS dead parent plus live worker blocks without deleting either lease'
"Fixture $fixture"
