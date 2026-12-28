$ErrorActionPreference='Stop'
$root=Split-Path $PSScriptRoot -Parent
if(!(Test-Path "$root\DEV_ONLY")){throw 'Isolated test only'}
$case=Join-Path $root ('.background-taskbar-'+[guid]::NewGuid().ToString('N'))
[IO.Directory]::CreateDirectory("$case\runtime\node")|Out-Null
Copy-Item "$root\SDIS-Collegues.exe" "$case\SDIS-Collegues.exe"
Copy-Item "$root\runtime\node\node.exe" "$case\runtime\node\node.exe"
[IO.File]::WriteAllText("$case\background-sync.js",'require("fs").writeFileSync(require("path").join(__dirname,"mock-started"),String(process.pid));setTimeout(()=>{},2500);')
$env:SDIS_COLLEAGUES_TEST_DIR="$case\data"
$psi=[Diagnostics.ProcessStartInfo]::new("$case\SDIS-Collegues.exe",'--background-sync')
$psi.WorkingDirectory=$case;$psi.UseShellExecute=$false;$psi.CreateNoWindow=$true
$p=[Diagnostics.Process]::Start($psi)
try{
 $until=(Get-Date).AddSeconds(10);while(!(Test-Path "$case\mock-started") -and !$p.HasExited -and (Get-Date) -lt $until){Start-Sleep -Milliseconds 50}
 if(!(Test-Path "$case\mock-started")){throw 'Mock did not start'}
 $child=Get-Process -Id ([int](Get-Content "$case\mock-started" -Raw));$p.Refresh();$child.Refresh()
 if($p.MainWindowHandle -ne [IntPtr]::Zero -or $child.MainWindowHandle -ne [IntPtr]::Zero){throw 'Unexpected window handle'}
 if(!$p.WaitForExit(10000) -or $p.ExitCode -ne 0){throw 'Background did not complete'}
 'PASS actual --background-sync EXE and mocked Node child, both MainWindowHandle=0, exit 0; no console/taskbar window.'
}finally{if(!$p.HasExited){$p.Kill()};$p.Dispose()}
