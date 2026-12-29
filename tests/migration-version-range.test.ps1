
$ErrorActionPreference='Stop'
$root=Split-Path $PSScriptRoot -Parent
if(!(Test-Path -LiteralPath (Join-Path $root 'DEV_ONLY'))){throw 'Isolated test only'}
$f=Join-Path $root ('.migration-version-test-'+[guid]::NewGuid().ToString('N'));New-Item -ItemType Directory -Path $f|Out-Null
$compiler=Join-Path $env:WINDIR 'Microsoft.NET\Framework64\v4.0.30319\csc.exe'
foreach($target in @('1.0.72','1.0.73','1.0.74','1.0.75','1.0.76')){
 $src=Join-Path $f ($target+'.cs');$out=Join-Path $f ($target+'.dll')
 $code='internal static class MigrationRelease { public const string Version="'+$target+'"; public const string PackageSha256="fixture"; public const long PackageSize=1L; }'
 [IO.File]::WriteAllText($src,$code,[Text.UTF8Encoding]::new($false))
 & $compiler /nologo /target:library /platform:x64 /codepage:65001 /reference:System.Windows.Forms.dll /reference:System.Drawing.dll /reference:System.Web.Extensions.dll /out:$out (Join-Path $root 'Assistant-Planning-Migration.cs') $src
 if($LASTEXITCODE -ne 0){throw 'Migration source compile failed'}
 $a=[Reflection.Assembly]::LoadFile($out);$m=$a.GetType('Migration').GetMethod('SupportsMigration',[Reflection.BindingFlags]'Static,NonPublic')
 foreach($v in @('','1.0','1.0.64','1.0.65','1.0.66','1.0.67','1.0.68','1.0.69','1.0.70','1.0.71','1.0.72','1.0.73','1.0.74','1.0.75','1.0.76','1.0.072','1.0.72.0','2.0.72','invalid')){
  $expected=$v -match '^1\.0\.(?:6[5-9]|7[0-2])$' -and [version]$v -lt [version]$target
  if([bool]$m.Invoke($null,@($v)) -ne $expected){throw "Incorrect migration admission $v to $target"}
 }
 "PASS exact historical range and no empty/fresh/target/newer/different version to $target"
}
