param([Parameter(Mandatory=$true)][string]$Version,[string]$BinaryRoot=$PSScriptRoot)
$ErrorActionPreference='Stop'
if(Test-Path -LiteralPath (Join-Path $PSScriptRoot 'DEV_ONLY')){throw 'Copie de recette : publication et installation interdites avant validation.'}
$root=$PSScriptRoot
$info=Get-Content (Join-Path $root 'app-version.json') -Raw|ConvertFrom-Json
if([string]$info.version -ne $Version){throw 'Version applicative incoherente.'}
$stage=Join-Path $root ('.app-stage-'+$Version+'-'+[guid]::NewGuid().ToString('N'))
New-Item -ItemType Directory -Force -Path $stage|Out-Null
 $files=@('SDIS-Collegues.exe','SDIS-Collegues-Bridge.exe','AssistantPlanning-UpdateLauncher.exe','operation-lock.js','runtime-config.js','ui-backend.js','browser-manager.js','browser-client.js','colleague-runner.js','check-agatt-alerts.js','check-dendreo-alerts.js','cleanup-dendreo-stale.js','dendreo-state.js','ensure-dendreo-browser.js','send-combined-alerts.js','sync.js','sync-dendreo.js','sdis-utils.js','google-oauth-v2.js','update-client.js','update-helper.ps1','recover-update.ps1','delta-stage.ps1','update-progress-window.ps1','verify-browser.ps1','app-version.json','package.json','package-lock.json','google-oauth-config.json')
foreach($file in @('calendar-operations.js','deployment-profile.js','planning-safety.js','agatt-view.js','agatt-session.js','agatt-page.js','dendreo-reconnect.js','configure-dendreo.js','Configurer-Dendreo.ps1','sync-error-mail.js','planning-model.js','diagnostic-report.js','diagnostic-worker.js','diagnostic-config.json','background-sync.js','configure-background-task.ps1','uninstall-assistant.ps1','register-uninstall.ps1')){$files += $file}
foreach($file in $files){$sourceRoot=if($file -like '*.exe'){$BinaryRoot}else{$root};$src=Join-Path $sourceRoot $file;if(-not(Test-Path -LiteralPath $src -PathType Leaf)){throw "Fichier obligatoire absent : $file"};Copy-Item $src (Join-Path $stage $file)}
foreach($dir in @('node_modules','assets','runtime')){Copy-Item (Join-Path $root $dir) (Join-Path $stage $dir) -Recurse}
 # Configuration publique du canal de distribution, sans données utilisateur.
 $updateConfig=@{manifestUrl='https://github.com/maxmorice1998-dotcom/Assistant-Planning/releases/download/transactional-channel/update-manifest.json';channel='transactional-stable'} | ConvertTo-Json
 [IO.File]::WriteAllText((Join-Path $stage 'update-config.json'),$updateConfig,[Text.UTF8Encoding]::new($false))
$forbidden=Get-ChildItem $stage -File -Recurse|Where-Object{$_.FullName -match '\\(profiles|secrets|logs)(\\|$)' -or $_.Name -in @('colleague-config.json','dendreo-config.json','alert.json')}
if($forbidden){throw 'Donnees utilisateur presentes dans le package application.'}
 # Inventory for removal of only known packaged files; generated before zip.
 . (Join-Path $root 'recover-update.ps1') -Library
 $inventory=[ordered]@{schema=1;version=$Version;files=@(Get-TreeManifest $stage)}
 [IO.File]::WriteAllText((Join-Path $stage 'uninstall-inventory.json'),($inventory|ConvertTo-Json -Depth 6 -Compress),[Text.UTF8Encoding]::new($false))
$zip=Join-Path $root 'AssistantPlanning-app.zip';$candidate=Join-Path $root ('AssistantPlanning-app-'+$Version+'.new-'+[guid]::NewGuid().ToString('N')+'.zip')
if(Test-Path $candidate){Remove-Item $candidate -Force}
Add-Type -AssemblyName System.IO.Compression.FileSystem
Add-Type -AssemblyName System.IO.Compression
$archive=[IO.Compression.ZipFile]::Open($candidate,[IO.Compression.ZipArchiveMode]::Create)
try{foreach($file in (Get-ChildItem -LiteralPath $stage -File -Recurse|Sort-Object FullName)){$relative=$file.FullName.Substring($stage.Length+1).Replace('\','/');[IO.Compression.ZipFileExtensions]::CreateEntryFromFile($archive,$file.FullName,$relative,[IO.Compression.CompressionLevel]::Optimal)|Out-Null}}finally{$archive.Dispose()}
if(Test-Path $zip){Copy-Item $zip (Join-Path $root ('AssistantPlanning-app.previous-'+(Get-Date -Format yyyyMMdd-HHmmss)+'.zip')) -Force}
Move-Item $candidate $zip -Force
$hash=(Get-FileHash $zip -Algorithm SHA256).Hash.ToLowerInvariant()
Write-Output ("APP ZIP : {0}`nSHA256 : {1}`nSIZE : {2}" -f $zip,$hash,(Get-Item $zip).Length)
$resolvedStage=[IO.Path]::GetFullPath($stage);$resolvedRoot=[IO.Path]::GetFullPath($root).TrimEnd('\')+'\'
if(!$resolvedStage.StartsWith($resolvedRoot,[StringComparison]::OrdinalIgnoreCase) -or (Split-Path $resolvedStage -Leaf) -notmatch '^\.app-stage-\d+\.\d+\.\d+-[a-f0-9]{32}$'){throw 'Dossier de staging non reconnu.'}
Remove-Item -LiteralPath $resolvedStage -Recurse -Force
