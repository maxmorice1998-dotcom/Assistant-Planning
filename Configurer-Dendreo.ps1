$ErrorActionPreference = 'Stop'
$runtime = Join-Path $PSScriptRoot 'runtime\node\node.exe'
if (-not (Test-Path -LiteralPath $runtime)) { throw 'Assistant Planning : runtime absent.' }
& $runtime (Join-Path $PSScriptRoot 'configure-dendreo.js') --prompt
exit $LASTEXITCODE
