"use strict";
const rt=require("./runtime-config");
const fs=require("fs");
const net=require("net");
const {spawn,spawnSync}=require("child_process");
const {AGATT_URL,AGATT_HOST,AUTH_HOST}=require("./planning-safety"); const deployment=require("./deployment-profile"); const urls={agatt:AGATT_URL,dendreo:"https://formation.pompiers-14.org/"};
const stateFile="connection-status.json";
function readConnectionState(kind){
 try{const value=rt.readJson(stateFile,{});const item=value&&value[kind];return item&&typeof item.connected==="boolean"?item:null;}catch{return null;}
}
function writeConnectionState(kind,connected,reason){
 try{const value=rt.readJson(stateFile,{});value[kind]={connected:Boolean(connected),reason:String(reason||""),at:new Date().toISOString()};rt.writeJson(stateFile,value);}catch{}
}
function reportStatus(kind,status){
 if(status.connected===true||status.reconnect===true&&status.reason!=="browser_unavailable")writeConnectionState(kind,status.connected===true,status.reason);
 const cached=readConnectionState(kind);
 if(status.reason==="browser_unavailable"&&cached&&cached.connected===true){
  status={...status,connected:false,reconnect:false,temporary:true,reason:"saved_session_unverified",lastConfirmed:true};
 }
 if(status.temporary===true&&cached&&cached.connected===true){
  status={...status,connected:false,reconnect:false,lastConfirmed:true};
 }
 try{const label=kind.toUpperCase();const detail=String(status.reason||"");const line=label+" status -> "+(status.connected===true?"connected":(status.reconnect===true?"disconnected":"unknown"))+(detail?" ("+detail+")":"");rt.initialize();fs.appendFileSync(rt.dataPath("assistant-planning.log"),line+"\n","utf8");}catch{}
 return status;
}
async function occupied(port){
 return new Promise(resolve=>{const sock=net.connect({host:"127.0.0.1",port});
 sock.setTimeout(300);sock.on("connect",()=>{sock.destroy();resolve(true);});
 sock.on("error",()=>resolve(false));sock.on("timeout",()=>{sock.destroy();resolve(false);});});
}
async function waitForPort(port,timeoutMs=15000){
 const deadline=Date.now()+timeoutMs;
 while(Date.now()<deadline){if(await occupied(port))return true;await new Promise(r=>setTimeout(r,80));}
 return false;
}
async function waitForClosedPort(port,timeoutMs=8000){
 const deadline=Date.now()+timeoutMs;
 while(Date.now()<deadline){if(!await occupied(port))return true;await new Promise(resolve=>setTimeout(resolve,80));}
 return false;
}
function psQuote(value){return "'"+String(value).replace(/'/g,"''")+"'";}
function normalizeWindowBounds(value){
 const b=value&&typeof value==='object'?value:{};
 const n=(x,f)=>Number.isFinite(Number(x))?Math.max(-32768,Math.min(32768,Math.trunc(Number(x)))):f;
 const range=(x,f)=>Math.max(1,n(x,f));
 const parent={x:n(b.x,0),y:n(b.y,0),width:range(b.width,640),height:range(b.height,700)};
 const work=b.work&&typeof b.work==='object'?{x:n(b.work.x,0),y:n(b.work.y,0),width:range(b.work.width,640),height:range(b.work.height,700)}:null;
 const scale=Math.max(0.5,Math.min(4,Number(b.scale)||1));
 return {...parent,work,scale};
}
function clampWindowBounds(value,area){
 const b=normalizeWindowBounds(value),w=area||b.work;
 if(!w)return {x:b.x,y:b.y,width:b.width,height:b.height};
 const width=Math.min(w.width,b.width),height=Math.min(w.height,b.height);
 return {x:Math.max(w.x,Math.min(b.x,w.x+w.width-width)),y:Math.max(w.y,Math.min(b.y,w.y+w.height-height)),width,height};
}
function windowArguments(bounds){
 const b=normalizeWindowBounds(bounds),c=clampWindowBounds(b,b.work);
 // Chromium's initial command-line size uses DIPs, not WinForms physical pixels.
 // Native placement below is authoritative, especially across mixed-DPI displays.
 return [`--window-position=${Math.round(c.x/b.scale)},${Math.round(c.y/b.scale)}`,`--window-size=${Math.max(1,Math.floor(c.width/b.scale))},${Math.max(1,Math.floor(c.height/b.scale))}`];
}
function focusProfileWindow(profile,port,bounds,wait=false){
 const powershell=process.env.SystemRoot
  ? require("path").join(process.env.SystemRoot,"System32","WindowsPowerShell","v1.0","powershell.exe")
  : "powershell.exe";
 const script=`$ErrorActionPreference='SilentlyContinue'
$port=${Number(port)||0}
$profile=${psQuote(profile)}
$profilePattern='(?i)(?:^|[\\s"])--user-data-dir="?'+[regex]::Escape($profile)+'(?:"|\\s|$)'
$portPattern='(?:^|[\\s"])--remote-debugging-port='+$port+'(?:"|\\s|$)'
$windowBounds=ConvertFrom-Json '${JSON.stringify(normalizeWindowBounds(bounds))}'
Add-Type @'
using System;
using System.Runtime.InteropServices;
public static class AssistantPlanningWindow {
  [StructLayout(LayoutKind.Sequential)] public struct Rect { public int Left,Top,Right,Bottom; }
  [StructLayout(LayoutKind.Sequential)] public struct MonitorInfo { public int Size; public Rect Monitor,Work; public int Flags; }
  [DllImport("user32.dll")] static extern IntPtr SetThreadDpiAwarenessContext(IntPtr context);
  [DllImport("user32.dll")] static extern bool SetProcessDPIAware();
  [DllImport("user32.dll")] static extern IntPtr MonitorFromRect(ref Rect rect,uint flags);
  [DllImport("user32.dll",CharSet=CharSet.Auto)] static extern bool GetMonitorInfo(IntPtr monitor,ref MonitorInfo info);
  [DllImport("user32.dll")] static extern bool GetWindowRect(IntPtr hWnd,out Rect rect);
  [DllImport("user32.dll")] static extern bool ShowWindowAsync(IntPtr hWnd, int nCmdShow);
  [DllImport("user32.dll")] static extern bool BringWindowToTop(IntPtr hWnd);
  [DllImport("user32.dll")] static extern bool SetForegroundWindow(IntPtr hWnd);
  [DllImport("user32.dll")] static extern bool SetWindowPos(IntPtr hWnd,IntPtr insertAfter,int x,int y,int cx,int cy,uint flags);
  public static Rect Clamp(Rect desired,Rect work) {
    int width=Math.Max(1,Math.Min(desired.Right-desired.Left,work.Right-work.Left));
    int height=Math.Max(1,Math.Min(desired.Bottom-desired.Top,work.Bottom-work.Top));
    int x=Math.Max(work.Left,Math.Min(desired.Left,work.Right-width));
    int y=Math.Max(work.Top,Math.Min(desired.Top,work.Bottom-height));
    return new Rect {Left=x,Top=y,Right=x+width,Bottom=y+height};
  }
  public static bool Place(IntPtr handle,int x,int y,int width,int height) {
    IntPtr previous=IntPtr.Zero;
    try{previous=SetThreadDpiAwarenessContext(new IntPtr(-4));}catch(EntryPointNotFoundException){try{SetProcessDPIAware();}catch{}}
    try {
      Rect desired=new Rect{Left=x,Top=y,Right=x+width,Bottom=y+height};
      IntPtr monitor=MonitorFromRect(ref desired,2);
      MonitorInfo info=new MonitorInfo{Size=Marshal.SizeOf(typeof(MonitorInfo))};
      if(monitor==IntPtr.Zero||!GetMonitorInfo(monitor,ref info))return false;
      Rect target=Clamp(desired,info.Work);
      ShowWindowAsync(handle,9);
      for(int attempt=0;attempt<3;attempt++){
        if(!SetWindowPos(handle,IntPtr.Zero,target.Left,target.Top,target.Right-target.Left,target.Bottom-target.Top,0x0054))return false;
        System.Threading.Thread.Sleep(120);
        Rect actual;
        if(GetWindowRect(handle,out actual)&&actual.Left>=info.Work.Left&&actual.Top>=info.Work.Top&&actual.Right<=info.Work.Right&&actual.Bottom<=info.Work.Bottom){
          BringWindowToTop(handle);SetForegroundWindow(handle);return true;
        }
      }
      return false;
    }finally{if(previous!=IntPtr.Zero)SetThreadDpiAwarenessContext(previous);}
  }
}
'@
$deadline=[DateTime]::UtcNow.AddMilliseconds(${wait?3500:0})
do{
 $owners=Get-CimInstance Win32_Process -Filter "Name='chrome.exe'"
 $found=$false
 foreach($owner in $owners){
  $commandLine=[string]$owner.CommandLine
  if($commandLine -notmatch $profilePattern -or ($port -ne 0 -and $commandLine -notmatch $portPattern) -or $commandLine -match '(?:^|\\s)--type='){continue}
  $found=$true
  $process=Get-Process -Id ([int]$owner.ProcessId) -ErrorAction SilentlyContinue
  if($null -eq $process){continue}
  $handle=[IntPtr]$process.MainWindowHandle
  if($handle -eq [IntPtr]::Zero){continue}
  if([AssistantPlanningWindow]::Place($handle,[int]$windowBounds.x,[int]$windowBounds.y,[int]$windowBounds.width,[int]$windowBounds.height)){exit 0}
  # A visible existing window is not a headless browser. Never close it because placement failed.
  exit 3
 }
 if([DateTime]::UtcNow -lt $deadline){Start-Sleep -Milliseconds 150}
}while([DateTime]::UtcNow -lt $deadline)
if($found){exit 2}
exit 1`;
 try{
  const result=spawnSync(powershell,["-NoProfile","-NonInteractive","-ExecutionPolicy","Bypass","-Command",script],
   {encoding:"utf8",windowsHide:true,timeout:wait?10000:5000,stdio:["ignore","ignore","ignore"]});
  if(result.error)return 1;
  return [0,2,3].includes(result.status)?result.status:1;
 }catch{return 1;}
}
function focusDedicatedWindow(kind,bounds){return focusProfileWindow(rt.profile(kind),rt.ports[kind],bounds);}
function focusDedicatedWindowSoon(kind,bounds){
 Promise.resolve().then(()=>focusProfileWindow(rt.profile(kind),rt.ports[kind],bounds,true)).catch(()=>{});
}
function focusGoogleWindowSoon(profile,bounds){
 return Promise.resolve().then(()=>focusProfileWindow(profile,0,bounds,true)).catch(()=>1);
}

 async function open(kind,options={}){
  const background=options&&options.background===true;
 if(!urls[kind])throw new Error("Connexion inconnue.");rt.initialize();
 if(!background){const locks=require("./operation-lock");locks.ensureAvailable(rt.dataPath("update.lock"),"update");if(options.settingsGuard)locks.assertOwned(rt.dataPath("sync.lock"),options.settingsGuard,"settings");else locks.ensureAvailable(rt.dataPath("sync.lock"),"sync");}
 let existingWindow=1;
 let reopening=false;
 if(await occupied(rt.ports[kind])){
  rt.verifyBrowser(kind);
  if(!background)existingWindow=focusDedicatedWindow(kind,options&&options.windowBounds);
  if(!background&&existingWindow===2){
   if(!await closeDedicated(kind))throw new Error("Impossible de fermer la session invisible pour vous reconnecter.");
   if(!await waitForClosedPort(rt.ports[kind],8000))throw new Error("La session précédente se ferme encore. Réessayez dans quelques secondes.");
   reopening=true;
  }else{if(!background&&existingWindow!==0)focusDedicatedWindowSoon(kind,options&&options.windowBounds);return "La fenêtre de connexion est déjà ouverte.";}
 }
 if(!reopening&&(existingWindow===0||existingWindow===2)){
  if(await waitForPort(rt.ports[kind],15000)){rt.verifyBrowser(kind);if(!background)focusDedicatedWindowSoon(kind,options&&options.windowBounds);return "La fenêtre de connexion est déjà ouverte.";}
  throw new Error("Le navigateur ne répond pas.");
 }
 fs.mkdirSync(rt.profile(kind),{recursive:true});
  let target=kind==='dendreo'&&!background?'https://formation.pompiers-14.org/login/formateur':urls[kind];
  if(kind==='dendreo'&&background&&typeof rt.config==='function'){
   try{const saved=new URL(rt.config().dendreoUrl||'');if(deployment.isDendreoUrl(saved.href,true))target=saved.href;}catch{}
  }
  const browserArgs=(background?["--headless=new","--disable-gpu"]:[]).concat(background?[]:windowArguments(options&&options.windowBounds)).concat(["--app="+target,"--remote-debugging-address=127.0.0.1",
   "--remote-debugging-port="+rt.ports[kind],"--user-data-dir="+rt.profile(kind),
   "--no-first-run","--no-default-browser-check","--disable-background-mode","--enable-automation"]);
  const child=spawn(rt.browserExe(),browserArgs,{detached:true,stdio:"ignore",windowsHide:background});
 await new Promise((resolve,reject)=>{child.once("spawn",resolve);child.once("error",()=>reject(new Error("Impossible d'ouvrir le navigateur.")));});
 child.unref();
  if(await waitForPort(rt.ports[kind],15000)){rt.verifyBrowser(kind);if(!background)focusDedicatedWindowSoon(kind,options&&options.windowBounds);return background?"Session persistante ouverte en arriere-plan.":"Connectez-vous dans la fenêtre ouverte, puis cliquez sur Vérifier les connexions.";}
 throw new Error("Le navigateur ne répond pas.");
}
async function inspect(kind){
 rt.verifyBrowser(kind);
 const browser=await require("puppeteer").connect({defaultViewport:null,browserURL:"http://127.0.0.1:"+rt.ports[kind]});
 try{
  const pages=await browser.pages();
  if(kind==="agatt"){
   const page=pages.find(p=>require("./agatt-view").expectedView(p.url()));
   if(!page)throw new Error("Terminez votre connexion AGATT.");
   const ids=await page.evaluate(()=>[...new Set([...document.querySelectorAll("div.c[id]")].map(e=>(e.id.match(/^(p\d+)_\d{8}$/)||[])[1]).filter(Boolean))]);
   if(ids.length!==1)throw new Error("Affichez uniquement votre planning personnel dans AGATT, puis réessayez.");
   const cfg=rt.config();if(cfg.agentId&&cfg.agentId!==ids[0])throw new Error("AGATT : un autre agent est affiche. Rouvrez votre planning personnel."); if(!cfg.agentId)rt.writeJson("colleague-config.json",{...cfg,agentId:ids[0]});
   return true;
  }
  const cfg=rt.config(),expected=cfg.dendreoUrl||"";
  const agendas=pages.filter(p=>deployment.isDendreoUrl(p.url(),true));
  let page=expected?agendas.find(p=>deployment.matchesDendreoAgenda(p.url(),expected)):(agendas.length===1?agendas[0]:null);
  if(!page&&agendas.length)throw new Error("Dendreo : agenda different ou ambigu. Ouvrez votre agenda personnel.");
  if(!page){
   const landing=pages.find(p=>deployment.isDendreoUrl(p.url())&&!/^\/login(?:\/|$)/i.test(new URL(p.url()).pathname));
   if(!landing)throw new Error("Dans Dendreo, ouvrez votre agenda puis reessayez.");
   const href=await landing.evaluate(()=>[...document.querySelectorAll("a[href]")].find(a=>/\/agenda(?:[?#]|$)/i.test(a.href))?.href);
   if(!deployment.isDendreoUrl(href,true)||(expected&&!deployment.matchesDendreoAgenda(href,expected)))throw new Error("Lien agenda Dendreo different ou non verifie.");
   await landing.goto(href,{waitUntil:"domcontentloaded",timeout:30000});page=landing;
  }
  if(!deployment.isDendreoUrl(page.url(),true)||(expected&&!deployment.matchesDendreoAgenda(page.url(),expected)))throw new Error("Dendreo : agenda non verifie.");
  if(!expected)rt.writeJson("colleague-config.json",{...cfg,dendreoUrl:page.url()}); return true;
 }finally{await browser.disconnect();}
}
async function closeDedicated(kind){
 if(!rt.ports[kind])return false;
 let browser;
 try{
  rt.verifyBrowser(kind);
  browser=await require("puppeteer").connect({defaultViewport:null,browserURL:"http://127.0.0.1:"+rt.ports[kind]});
  // Demande de fermeture immédiate, sans laisser Puppeteer bloquer l'interface.
  await Promise.race([browser.close().catch(()=>{}),new Promise(resolve=>setTimeout(resolve,900))]);
  if(await occupied(rt.ports[kind]))forceCloseDedicated(kind);
  return true;
 }catch{return false;}
 finally{if(browser)try{await browser.disconnect();}catch{}}
}
function forceCloseDedicated(kind){
 const powershell=process.env.SystemRoot
  ? require("path").join(process.env.SystemRoot,"System32","WindowsPowerShell","v1.0","powershell.exe")
  : "powershell.exe";
 const portNeedle=psQuote("--remote-debugging-port="+rt.ports[kind]);
 const profileNeedle=psQuote("--user-data-dir="+rt.profile(kind));
 const script=`$ErrorActionPreference='SilentlyContinue'
$portNeedle=${portNeedle}
$profileNeedle=${profileNeedle}
foreach($process in Get-CimInstance Win32_Process -Filter "Name='chrome.exe'"){
  $line=[string]$process.CommandLine
  if($line.IndexOf($portNeedle,[StringComparison]::OrdinalIgnoreCase) -ge 0 -and
     $line.IndexOf($profileNeedle,[StringComparison]::OrdinalIgnoreCase) -ge 0){
    Stop-Process -Id ([int]$process.ProcessId) -Force
  }
}`;
 try{spawnSync(powershell,["-NoProfile","-NonInteractive","-ExecutionPolicy","Bypass","-Command",script],{windowsHide:true,timeout:3000,stdio:["ignore","ignore","ignore"]});}catch{}
}
function boundedRead(task,ms){
 let timer;
 return Promise.race([Promise.resolve().then(task),new Promise((_,reject)=>{timer=setTimeout(()=>reject(new Error("delai de verification DOM")),Math.max(1,ms));})]).finally(()=>clearTimeout(timer));
}
 async function status(kind,options={}){
  try{rt.verifyBrowser(kind);}catch(error){return reportStatus(kind,{connected:false,reconnect:false,temporary:false,available:false,reason:"browser_unavailable"});}
 let browser;
 try{
  browser=await require("puppeteer").connect({defaultViewport:null,browserURL:"http://127.0.0.1:"+rt.ports[kind]});
  const pages=kind==="agatt"?await boundedRead(()=>browser.pages(),3000):await browser.pages();
  if(kind==="agatt"){
   const waitMs=Math.min(15000,Math.max(0,Number(options.waitMs)||0));
   const deadline=Date.now()+(waitMs||3000);
   let currentPages=pages,reason="agatt_page_missing";
   const trusted=(url,host)=>{try{const u=new URL(url);return u.protocol==="https:"&&u.hostname===host&&!u.port&&!u.username&&!u.password;}catch{return false;}};
   do{
    await boundedRead(()=>require("./agatt-session").observe(currentPages),Math.max(1,deadline-Date.now()));
    const candidates=currentPages.filter(p=>trusted(p.url(),AGATT_HOST));
    const auth=currentPages.filter(p=>trusted(p.url(),AUTH_HOST));
    reason=candidates.length||auth.length?"planning_unavailable":"agatt_page_missing";
    let confirmedLogin=false,planningCandidateLoading=false;
    for(const page of [...candidates,...auth]){
     let details;
     try{details=await boundedRead(()=>page.evaluate(()=>({url:location.href,login:!!document.querySelector('input[type="password"],input[autocomplete="one-time-code"],input[name="otp"],input[name="totp"]'),cells:document.querySelectorAll("div.c").length,ids:[...new Set([...document.querySelectorAll("div.c[id]")].map(e=>(e.id.match(/^(p\d+)_\d{8}$/)||[])[1]).filter(Boolean))]})),Math.max(1,deadline-Date.now()));}catch{if(trusted(page.url(),AGATT_HOST))planningCandidateLoading=true;continue;}
     if(details.login){if(trusted(details.url,AGATT_HOST)||trusted(details.url,AUTH_HOST))confirmedLogin=true;continue;}
     if(trusted(details.url,AGATT_HOST))planningCandidateLoading=true;
     if(trusted(details.url,AGATT_HOST)&&require("./agatt-view").expectedView(details.url)&&details.cells>0&&Array.isArray(details.ids)&&details.ids.length){
      const expected=rt.config().agentId;
      if(details.ids.length!==1||(expected&&details.ids[0]!==expected))return reportStatus(kind,{connected:false,reconnect:false,temporary:false,available:true,reason:"wrong_agent"});
      await require("./agatt-session").save(browser);
      return reportStatus(kind,{connected:true,reconnect:false,temporary:false,available:true,reason:"planning_loaded"});
     }
    }
    if(confirmedLogin&&!planningCandidateLoading)return reportStatus(kind,{connected:false,reconnect:true,temporary:false,available:true,reason:"auth_page"});
    if(!waitMs||Date.now()>=deadline)break;
    await new Promise(resolve=>setTimeout(resolve,Math.min(250,Math.max(0,deadline-Date.now()))));
    if(Date.now()>=deadline)break;
    currentPages=await boundedRead(()=>browser.pages(),Math.max(1,deadline-Date.now()));
   }while(true);
   return reportStatus(kind,{connected:false,reconnect:false,temporary:true,available:true,reason});
  }
  if(kind==="dendreo"){
   const candidates=pages.filter(p=>{try{const u=new URL(p.url());return deployment.isDendreoUrl(u.href);}catch{return false;}});
   const expected=rt.config().dendreoUrl||"";const agendas=candidates.filter(p=>deployment.isDendreoUrl(p.url(),true));const page=(expected?agendas.find(p=>deployment.matchesDendreoAgenda(p.url(),expected)):(agendas.length===1?agendas[0]:null))||candidates.find(p=>!deployment.isDendreoUrl(p.url(),true)&&!/^\/login(?:\/|$)/i.test(new URL(p.url()).pathname))||(!agendas.length?candidates[0]:null);if(!page&&agendas.length)return reportStatus(kind,{connected:false,reconnect:false,temporary:false,available:true,reason:"wrong_agenda"});
    if(!page)return reportStatus(kind,{connected:false,reconnect:true,temporary:false,available:true,reason:"dendreo_page_missing"});
   const details=await page.evaluate(()=>({url:location.href,login:!!document.querySelector('input[type="password"],form[action*="login" i],form[action*="connexion" i]'),agenda:/\/agenda(?:[/?#]|$)/i.test(location.pathname),agendaLink:document.querySelector('a[href*="/agenda"]')?.href||"",loginText:/\b(se\s+connecter|identifiant|mot\s+de\s+passe|connexion\s+à\s+votre\s+compte)\b/i.test(document.body&&document.body.innerText||"")}));
    if(/\/login(?:\/|$)/i.test(new URL(details.url).pathname)||details.login||details.loginText)return reportStatus(kind,{connected:false,reconnect:true,temporary:false,available:true,reason:"login_page"});
    if((details.agenda||details.agendaLink)&&!/^\/login(?:\/|$)/i.test(new URL(details.url).pathname)){const href=details.agenda?details.url:details.agendaLink;if(!deployment.isDendreoUrl(href,true)||(expected&&!deployment.matchesDendreoAgenda(href,expected)))return reportStatus(kind,{connected:false,reconnect:false,temporary:false,available:true,reason:"wrong_agenda"});
     const api=await page.evaluate(async(agendaLink)=>{
      try{
       let url;
       if(window.config_agenda&&window.config_agenda.events_url)url=new URL(window.config_agenda.events_url,location.href);
       else{const agenda=new URL(agendaLink||location.href,location.href);url=new URL(agenda.origin+agenda.pathname.replace(/\/agenda\/?$/,'')+'/events');}
       if(url.origin!==location.origin)return false;
       const now=new Date(),end=new Date(now);end.setDate(end.getDate()+1);
       const iso=d=>d.toISOString().slice(0,10)+'T00:00:00';
       url.search=new URLSearchParams({start:iso(now),end:iso(end),mode:'filter_agenda',agendaType:'agenda_principal',agendaMode:'principal',typeAgendaEvents:'me_or_groups'});
       const response=await fetch(url,{cache:'no-store',credentials:'same-origin',signal:AbortSignal.timeout(10000)});
       if(response.status>=500)return {temporary:true};
       const text=await response.text();
       if(!response.ok||!/json/i.test(String(response.headers.get('content-type')||''))||/^\s*</.test(text))return false;
       if(response.url&&/\/login(?:\/|$)/i.test(new URL(response.url).pathname))return false;
       return Array.isArray(JSON.parse(text));
      }catch(error){return error instanceof SyntaxError?false:{temporary:true};}
     },details.agendaLink);
     if(api&&api.temporary)return reportStatus(kind,{connected:false,reconnect:false,temporary:true,available:true,reason:"api_unavailable"});
     if(api!==true)return reportStatus(kind,{connected:false,reconnect:true,temporary:false,available:true,reason:"api_login_page"});
     return reportStatus(kind,{connected:true,reconnect:false,temporary:false,available:true,reason:"extranet_authenticated"});
    }
    return reportStatus(kind,{connected:false,reconnect:true,temporary:false,available:true,reason:"agenda_missing"});
  }
   return reportStatus(kind,{connected:false,reconnect:false,temporary:false,available:true,reason:"unsupported"});
  }catch(error){return reportStatus(kind,{connected:false,reconnect:false,temporary:true,available:true,reason:"temporary_error"});}
 finally{if(browser)try{await browser.disconnect();}catch{}}
}
async function reconnectAgatt(){
 rt.verifyBrowser("agatt");
 const browser=await require("puppeteer").connect({defaultViewport:null,browserURL:"http://127.0.0.1:"+rt.ports.agatt,protocolTimeout:15000});
 try{return await require("./agatt-session").reconnect(browser);}
 catch{throw new Error("AGATT : reconnexion automatique impossible ou validation supplémentaire requise.");}
 finally{await browser.disconnect();}
}
async function captureManualAgatt(settingsGuard){
 if(settingsGuard){const locks=require("./operation-lock");locks.ensureAvailable(rt.dataPath("update.lock"),"update");locks.assertOwned(rt.dataPath("sync.lock"),settingsGuard,"settings");}
 rt.verifyBrowser("agatt");
 const browser=await require("puppeteer").connect({defaultViewport:null,browserURL:"http://127.0.0.1:"+rt.ports.agatt});
 try{
  const agatt=require("./agatt-page");
  const {page,created}=await agatt.ensureAgattPage(browser);
  const finish=await require("./agatt-session").watchManual(browser);
  if(created)void agatt.goToRoster(page).catch(()=>{}); // Keep the manual login watcher active if navigation is slow.
  let redirected=false;
  const complete=async success=>{try{await finish(success);}finally{await browser.disconnect();}};
  complete.advance=async()=>{
   if(redirected)return false;
   if(settingsGuard){const locks=require("./operation-lock");locks.ensureAvailable(rt.dataPath("update.lock"),"update");locks.assertOwned(rt.dataPath("sync.lock"),settingsGuard,"settings");}
   for(const candidate of await browser.pages())if(await require("./agatt-session").followAuthenticatedRoster(candidate)){redirected=true;return true;}
   return false;
  };
  return complete;
 }catch(error){await browser.disconnect();throw error;}
}
async function reconnectDendreo(reason){
 rt.verifyBrowser("dendreo");
 const browser=await require("puppeteer").connect({defaultViewport:null,browserURL:"http://127.0.0.1:"+rt.ports.dendreo});
 try{
  return await require("./dendreo-reconnect").reconnect({browser,rt,reason,checkConnected:async()=>Boolean((await status("dendreo")).connected)});
 }catch{return false;}
 finally{await browser.disconnect();}
}
module.exports={open,inspect,status,closeDedicated,reconnectAgatt,reconnectDendreo,captureManualAgatt,normalizeWindowBounds,clampWindowBounds,windowArguments,focusGoogleWindowSoon};
