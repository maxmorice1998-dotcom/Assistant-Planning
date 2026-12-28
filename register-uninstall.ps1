param([Parameter(Mandatory=$true)][string]$InstallRoot,[switch]$FixturePlan,[string]$FixtureRoot)
$ErrorActionPreference='Stop'
$root=[IO.Path]::GetFullPath($InstallRoot).TrimEnd('\');$exe=Join-Path $root 'SDIS-Collegues.exe'
if($FixturePlan){$dev=[IO.Path]::GetFullPath($PSScriptRoot).TrimEnd('\');$fixture=[IO.Path]::GetFullPath($FixtureRoot).TrimEnd('\');if(!(Test-Path -LiteralPath (Join-Path $dev 'DEV_ONLY')) -or $fixture -notmatch ('^'+[regex]::Escape($dev)+'\\\.uninstall-fixture-[0-9a-f]{32}$') -or !(Test-Path -LiteralPath (Join-Path $fixture 'FIXTURE_ONLY')) -or $root -ne (Join-Path $fixture 'Assistant Planning')){throw 'FIXTURE_ONLY'}}else{
 if($env:SDIS_COLLEAGUES_TEST_DIR -or (Test-Path -LiteralPath (Join-Path $PSScriptRoot 'DEV_ONLY')) -or (Test-Path -LiteralPath (Join-Path $root 'DEV_ONLY')) -or $root -ne (Join-Path ([Environment]::GetFolderPath('LocalApplicationData')) 'Assistant Planning') -or $root -ne [IO.Path]::GetFullPath($PSScriptRoot).TrimEnd('\')){throw 'PATH_INVALID'}
 if((Get-Item -LiteralPath $root -Force).Attributes -band [IO.FileAttributes]::ReparsePoint){throw 'PATH_INVALID'}
}
$info=Get-Content -LiteralPath (Join-Path $root 'app-version.json') -Raw|ConvertFrom-Json
$inventory=Get-Content -LiteralPath (Join-Path $root 'uninstall-inventory.json') -Raw|ConvertFrom-Json
if($info.version -notmatch '^\d+\.\d+\.\d+$' -or $inventory.schema -ne 1 -or $inventory.version -ne $info.version -or !(Test-Path -LiteralPath $exe -PathType Leaf)){throw 'PROGRAM_INVALID'}
if(!$FixturePlan -and (Get-Item -LiteralPath $exe).VersionInfo.FileVersion -ne ($info.version+'.0')){throw 'PROGRAM_INVALID'}
$entry=@{APUninstallSchema='1';DisplayName='Assistant Planning';DisplayVersion=[string]$info.version;Publisher='UDSP 14';InstallLocation=$root;DisplayIcon=('"'+$exe+'",0');UninstallString=('"'+$exe+'" --uninstall');NoModify=1;NoRepair=1}
if($FixturePlan){$entry|ConvertTo-Json -Compress;return}
$key='HKCU:\Software\Microsoft\Windows\CurrentVersion\Uninstall\AssistantPlanning-UDSP14'
if(Test-Path -LiteralPath $key){$previous=Get-ItemProperty -LiteralPath $key -ErrorAction Stop;if([string]$previous.APUninstallSchema -ne '1' -or [string]$previous.InstallLocation -ne $root -or [string]$previous.UninstallString -cne $entry.UninstallString){throw 'REGISTRY_FOREIGN'}}
else{New-Item -Path $key -ErrorAction Stop|Out-Null}
foreach($n in $entry.Keys){$type=if($entry[$n] -is [int]){'DWord'}else{'String'};New-ItemProperty -LiteralPath $key -Name $n -Value $entry[$n] -PropertyType $type -Force -ErrorAction Stop|Out-Null}
