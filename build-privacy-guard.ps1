# Packaging only. Do not copy this development helper into a runtime ZIP.
function Assert-PublicPackageTree([string]$Path) {
 $pathFull=[IO.Path]::GetFullPath($Path)
 if(!(Test-Path -LiteralPath $pathFull)){throw 'PACKAGE_PATH_MISSING'}
 $rootItem=Get-Item -LiteralPath $pathFull -Force
 $stack=[Collections.Generic.Stack[System.IO.FileSystemInfo]]::new()
 $stack.Push($rootItem)
 $privateDirectory='^(?i:\.git|\.svn|\.hg|secrets|oauth-secrets|profiles|logs|backups|diagnostics|DEV_ONLY|FIXTURE_ONLY|SDIS-Bot-Collegues|diagnostic-dendreo-backup|\.assistant-planning-.*|\.env(?:\..*)?)$'
 $privateFile='^(?i:colleague-config|alert|dendreo-config|token|credentials|client_secret.*|google-desktop-oauth|google-oauth-desktop|google-calendar|google-oauth-diagnostic|last-real-sync|update-recovery.*|update-progress|update-result|update-failed.*|simulation-status|planning-dashboard|mail-status|sync-progress|sync-history|sync-error-mail|connection-status|dendreo-reconnexion-attempt|agatt-alert-state|agatt-before-sync|dendreo-alert-state|dendreo-before-sync|diagnostic-status|diagnostics-throttle|support-preferences|support-last-report|support-queue|support-status)\.json(?:\.previous)?$'
 while($stack.Count) {
  $item=$stack.Pop()
  if(($item.Attributes -band [IO.FileAttributes]::ReparsePoint) -or $item.Name -match $privateDirectory){throw 'PACKAGE_PRIVATE_PATH'}
  if($item.PSIsContainer){
   foreach($child in Get-ChildItem -LiteralPath $item.FullName -Force -ErrorAction Stop){$stack.Push($child)}
  }else{
   if($item.Name -match $privateFile -or $item.Name -match '(?i)\.(?:dpapi|log|pfx|p12|pem|key|tmp|bak|jsonl)(?:\.\d+\.tmp)?$' -or $item.Name -match '(?i)\.dpapi\.' -or $item.Name -match '(?i)\.lock$'){throw 'PACKAGE_PRIVATE_PATH'}
  }
 }
}
