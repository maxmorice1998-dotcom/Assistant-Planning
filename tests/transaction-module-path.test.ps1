$ErrorActionPreference='Stop'
$root=Split-Path $PSScriptRoot -Parent
if(!(Test-Path "$root\DEV_ONLY")){throw 'Test isolé requis'}
$env:PSModulePath=Join-Path $root 'nonexistent-modules'
. "$root\recover-update.ps1" -Library
$f=Join-Path $root ('hash-fixture-'+[guid]::NewGuid().ToString('N')+'.txt')
try {
 [IO.File]::WriteAllBytes($f,[Text.Encoding]::ASCII.GetBytes('abc'))
 if((Get-UpdateFileHash $f) -ne 'BA7816BF8F01CFEA414140DE5DAE2223B00361A396177A9CB410FF61F20015AD'){throw 'SHA-256 mismatch'}
 'PASS SHA256 .NET with unusual PSModulePath'
} finally {Remove-Item -LiteralPath $f -Force}