
$ErrorActionPreference='Stop'
$root=Split-Path $PSScriptRoot -Parent
if(!(Test-Path -LiteralPath (Join-Path $root 'DEV_ONLY'))){throw 'Isolated test only'}
. (Join-Path $root 'build-privacy-guard.ps1')
$f=Join-Path $root ('.security-test-'+[guid]::NewGuid().ToString('N'))
New-Item -ItemType Directory -Path $f | Out-Null
$nested=Join-Path $f 'node_modules\synthetic'
New-Item -ItemType Directory -Path $nested -Force | Out-Null
[IO.File]::WriteAllText((Join-Path $nested 'index.js'),'synthetic')
Assert-PublicPackageTree $f
'PASS valid dependency tree'
foreach($n in @('access.dpapi','secret.dpapi.123.tmp','connection-status.json','sync-history.json','update-recovery.json.previous','support-queue.json','capture.jsonl','.env.local','certificate.pfx','oauth.pem','browser.log','mail-status.json','google-calendar.json','colleague-config.json','dendreo-reconnexion-attempt.json','sync.lock')){
 $p=Join-Path $nested $n;[IO.File]::WriteAllText($p,'SYNTHETIC')
 try{Assert-PublicPackageTree $f;throw 'unexpected pass'}catch{if($_.Exception.Message -ne 'PACKAGE_PRIVATE_PATH'){throw}}
 [IO.File]::Delete($p)
}
'PASS sensitive files declined at any depth'
$target=Join-Path $f 'outside';New-Item -ItemType Directory -Path $target | Out-Null
[IO.File]::WriteAllText((Join-Path $target 'do-not-read.txt'),'SYNTHETIC')
$j=Join-Path $nested 'linked';New-Item -ItemType Junction -Path $j -Target $target | Out-Null
try{Assert-PublicPackageTree $nested;throw 'unexpected pass'}catch{if($_.Exception.Message -ne 'PACKAGE_PRIVATE_PATH'){throw}}
'PASS reparse points declined before any file copy'
Assert-PublicPackageTree (Join-Path $nested 'index.js')
'PASS legitimate file permitted'
