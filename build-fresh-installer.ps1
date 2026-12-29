
param(
 [Parameter(Mandatory=$true)][string]$Package,
 [Parameter(Mandatory=$true)][string]$Version,
 [Parameter(Mandatory=$true)][string]$Output,
 [switch]$FixtureBuild
)
$ErrorActionPreference='Stop'
$root=$PSScriptRoot;$dev=Test-Path -LiteralPath (Join-Path $root 'DEV_ONLY')
if($dev -and !$FixtureBuild){throw 'Copie de recette : build public interdit.'}
if($FixtureBuild -and !$dev){throw 'Fixture uniquement en copie de recette.'}
if($Version -notmatch '^1\.0\.\d{2,3}$'){throw 'Version invalide.'}
$Package=[IO.Path]::GetFullPath($Package);$Output=[IO.Path]::GetFullPath($Output)
if($FixtureBuild -and (!$Output.StartsWith($root+'\',[StringComparison]::OrdinalIgnoreCase) -or !$Package.StartsWith($root+'\',[StringComparison]::OrdinalIgnoreCase))){throw 'Fixture hors espace isolé.'}
if([IO.Path]::GetFileName($Package) -ne 'AssistantPlanning-app.zip' -or !(Test-Path -LiteralPath $Package -PathType Leaf)){throw 'Paquet complet absent.'}
if(Test-Path -LiteralPath $Output){throw 'Sortie existante : aucun écrasement.'}
if([IO.Path]::GetExtension($Output) -ne '.exe'){throw 'Extension EXE requise.'}
Add-Type -AssemblyName System.IO.Compression.FileSystem
$archive=[IO.Compression.ZipFile]::OpenRead($Package)
try {
 $entry=$archive.GetEntry('app-version.json');if(!$entry){throw 'Paquet incomplet.'}
 $reader=[IO.StreamReader]::new($entry.Open());try{$metadata=$reader.ReadToEnd()|ConvertFrom-Json}finally{$reader.Dispose()}
 if($metadata.version -cne $Version -or !$archive.GetEntry('uninstall-inventory.json')){throw 'Version du paquet incohérente.'}
}finally{$archive.Dispose()}
$size=(Get-Item -LiteralPath $Package).Length;$sha=(Get-FileHash -LiteralPath $Package -Algorithm SHA256).Hash.ToLowerInvariant()
if($size -le 0 -or $size -gt 1GB){throw 'Taille du paquet invalide.'}
$compiler=Join-Path $env:WINDIR 'Microsoft.NET\Framework64\v4.0.30319\csc.exe'
if(!(Test-Path -LiteralPath $compiler)){throw 'Compilateur Windows absent.'}
$source=Join-Path $root ('.fresh-installer-build-'+[guid]::NewGuid().ToString('N')+'.cs')
try {
 $url='https://github.com/maxmorice1998-dotcom/Assistant-Planning/releases/download/v'+$Version+'-transactional/AssistantPlanning-app.zip'
 $fixtureLiteral=if($FixtureBuild){'true'}else{'false'}
 $body='[assembly:System.Reflection.AssemblyFileVersion("'+$Version+'.0")][assembly:System.Reflection.AssemblyVersion("'+$Version+'.0")] internal static class FreshInstallerRelease { public static readonly bool FixtureOnly='+$fixtureLiteral+'; public const string Version="'+$Version+'"; public const string PackageUrl="'+$url+'"; public const string PackageSha256="'+$sha+'"; public const long PackageSize='+$size+'L; }'
 [IO.File]::WriteAllText($source,$body,[Text.UTF8Encoding]::new($false))
 $args=@('/nologo','/target:winexe','/platform:x64','/optimize+','/codepage:65001',('/win32icon:'+(Join-Path $root 'assets\assistant-planning.ico')),('/resource:'+(Join-Path $root 'assets\assistant-planning.ico')+',assistant-planning.ico'),('/resource:'+(Join-Path $root 'assets\assistant-planning-flame.png')+',assistant-planning-flame.png'),('/resource:'+(Join-Path $root 'fresh-install.ps1')+',fresh-install.ps1'),'/reference:System.Windows.Forms.dll','/reference:System.Drawing.dll','/reference:System.Web.Extensions.dll',('/out:'+$Output),(Join-Path $root 'Assistant-Planning-FreshInstaller.cs'),$source)
 & $compiler @args
 if($LASTEXITCODE -ne 0){throw 'Compilation impossible.'}
 if((Get-Item -LiteralPath $Output).VersionInfo.FileVersion -ne ($Version+'.0')){throw 'Version EXE incohérente.'}
 Write-Output ([pscustomobject]@{Version=$Version;PackageSha256=$sha;PackageSize=$size;InstallerSha256=(Get-FileHash -LiteralPath $Output -Algorithm SHA256).Hash.ToLowerInvariant();InstallerSize=(Get-Item -LiteralPath $Output).Length}|ConvertTo-Json -Compress)
}finally{if(Test-Path -LiteralPath $source){[IO.File]::Delete($source)}}
