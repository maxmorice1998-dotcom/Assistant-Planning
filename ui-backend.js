"use strict";
const rt=require("./runtime-config");
const diagnostic=require("./diagnostic-report"); const deployment=require("./deployment-profile");
process.on("uncaughtException",error=>{try{diagnostic.reportError({module:"node",phase:"ui-backend",action:"backend",error,errorName:error&&error.name,type:error&&error.name});}catch{}process.exitCode=1;});
process.on("unhandledRejection",error=>{try{diagnostic.reportError({module:"node",phase:"ui-backend",action:"backend",error,errorName:error&&error.name,type:error&&error.name});}catch{}process.exitCode=1;});
async function waitForBrowserConnection(kind, timeoutMs=240000,windowBounds=null,settingsGuard=null){
 const manager=require("./browser-manager");
 const checkOwner=()=>{if(settingsGuard){const lock=require("./operation-lock");lock.ensureAvailable(rt.dataPath("update.lock"),"update");lock.assertOwned(rt.dataPath("sync.lock"),settingsGuard,"settings");}};
 checkOwner();
 if(kind==="agatt"&&/^p\d+$/.test(rt.config().agentId||"")){
  const existing=await safeConnection(()=>manager.status(kind,{waitMs:5000}));
  if(existing.connected===true){checkOwner();await manager.inspect(kind);checkOwner();return {ok:true,message:"AGATT connecté",status:existing};}
 }
 await manager.open(kind,{windowBounds,settingsGuard});
 const finishCapture=kind==="agatt"?await manager.captureManualAgatt(settingsGuard):null;
 let captureFinished=false;
 try{
 const deadline=Date.now()+timeoutMs;
 let last;
 while(Date.now()<deadline){
  checkOwner();last=await manager.status(kind);
  if(last.available===false)return {ok:false,message:"La fenêtre de connexion a été fermée ou ne répond plus. Cliquez de nouveau sur Connecter pour réessayer.",status:last};
  if(last.connected===true){ checkOwner();await manager.inspect(kind);checkOwner();
   if(finishCapture){await finishCapture(true);captureFinished=true;}
   // La session est validée : fermeture immédiate de la fenêtre dédiée.
   await manager.closeDedicated(kind);
   return {ok:true,message:kind==="agatt"?"AGATT connecté":"Dendreo connecté",status:last};
  }
  if(last.reason==="planning_unavailable"&&finishCapture?.advance){checkOwner();await finishCapture.advance();}
  await new Promise(resolve=>setTimeout(resolve,250));
 }
 return {ok:false,message:kind.toUpperCase()+" : délai dépassé. Terminez la connexion dans le navigateur puis réessayez.",status:last||{connected:false,reconnect:true}};
 }finally{if(finishCapture&&!captureFinished)try{await finishCapture(false);}catch{}}
}
function safeDiagnostic(value){return require("./diagnostic-report").safeMessage(value).slice(0,500);}
function formatDiagnostic(results){
 const google=results.find(r=>r.name==="Simulation Google"),agatt=results.find(r=>r.name==="Connexion AGATT"),dendreo=results.find(r=>r.name==="Connexion Dendreo");
 const duration=r=>r&&Number.isFinite(r.durationMs)?` (${(r.durationMs/1000).toFixed(1)} s)`:"";
 const lines=["Google : "+(google?.ok?"✅ OK":"❌ "+safeDiagnostic(google?.message))+duration(google),"AGATT : "+(agatt?.ok?"✅ OK":"❌ "+safeDiagnostic(agatt?.message))+duration(agatt),"Dendreo : "+(dendreo?.ok?"✅ OK":"❌ "+safeDiagnostic(dendreo?.message))+duration(dendreo)];
 const measured=results.filter(r=>Number.isFinite(r.durationMs)).sort((a,b)=>b.durationMs-a.durationMs);if(measured.length)lines.push("Étape la plus lente : "+measured[0].name+duration(measured[0]));
 const failed=results.find(r=>!r.ok);lines.push(failed?"Test global : ❌ échec à l'étape "+failed.name+" — "+safeDiagnostic(failed.message)+(failed.code===null?"":" (code "+failed.code+")"):"✅ Assistant Planning est prêt.");return lines.join("\n");
}

function applyAutomaticSchedule(cfg){
 const selected=deployment.automaticSchedule(cfg), path=require("path"),fs=require("fs");
 const powershell=path.join(process.env.SystemRoot||process.env.WINDIR||"C:\\Windows","System32","WindowsPowerShell","v1.0","powershell.exe");
 const args=["-NoProfile","-NonInteractive","-ExecutionPolicy","Bypass","-File",path.join(rt.root,"configure-background-task.ps1"),"-InstallRoot",rt.root,"-Mode",selected.autoSyncMode,"-Time",selected.autoSyncTime];
 // Tests exercise the actual XML generator but cannot register a Windows task.
 if(process.env.SDIS_COLLEAGUES_TEST_DIR||fs.existsSync(path.join(rt.root,"DEV_ONLY")))args.push("-WhatIf");
 const result=require("child_process").spawnSync(powershell,args,{encoding:"utf8",windowsHide:true,timeout:30000,maxBuffer:1024*1024});
 if(result.error||result.status!==0)throw new Error("Impossible de configurer la synchronisation automatique Windows. Les anciens parametres sont conserves.");
}
function localRead(name,fallback){try{return rt.readJson(name,fallback);}catch{return fallback;}}
async function safeConnection(fn){try{return await fn();}catch(e){return {connected:false,temporary:true,reconnect:false,reason:"temporary_error",message:safeDiagnostic(e?.message)};}}
// Read persisted activity separately from portal checks. A simulation is never real history.
function activityData(cfg,profile){
 const readErrors=[],absent=Symbol("not stored");
 const read=name=>{try{return rt.readJson(name,absent);}catch{readErrors.push(name);return absent;}};
 const historyRaw=read("sync-history.json"),dashboardRaw=read("planning-dashboard.json");
 const object=r=>r!==null&&typeof r==="object"&&!Array.isArray(r);
 const valid=r=>object(r)&&typeof r.ok==="boolean"&&typeof r.time==="string"&&Number.isFinite(Date.parse(r.time))&&(r.status===undefined||(["success","partial","error"].includes(r.status)&&(r.status==="success")===r.ok));
 const actual=r=>valid(r)&&r.dryRun===false;
 const historic=r=>valid(r)&&(r.dryRun===false||r.dryRun===undefined);
 const history=[];
 if(Array.isArray(historyRaw)){for(const r of historyRaw){if(historic(r))history.push(r);else if(!(valid(r)&&r.dryRun===true))readErrors.push("sync-history.json");}}
 else if(historyRaw!==absent)readErrors.push("sync-history.json");
 history.sort((a,b)=>Date.parse(b.time)-Date.parse(a.time));history.splice(30);
 const dashboard=object(dashboardRaw)?dashboardRaw:{};
 if(dashboardRaw!==absent&&!object(dashboardRaw))readErrors.push("planning-dashboard.json");
 const lastReal=read("last-real-sync.json"),simulation=read("simulation-status.json");
 if(lastReal!==absent&&!actual(lastReal))readErrors.push("last-real-sync.json");
 if(simulation!==absent&&!(actual(simulation)||(valid(simulation)&&simulation.dryRun===true)))readErrors.push("simulation-status.json");
 const candidates=[...(actual(lastReal)?[lastReal]:[]),...(actual(simulation)?[simulation]:[]),...history];
 candidates.sort((a,b)=>Date.parse(b.time)-Date.parse(a.time));
 const chosen=candidates[0]||null;
 const lastRun=chosen?{
  time:chosen.time,ok:chosen.ok,syncMode:chosen.syncMode,durationMs:chosen.durationMs,summary:chosen.summary||{},
  error:typeof chosen.error==="string"?chosen.error:chosen.error?.stage||null,
  status:["success","partial","error"].includes(chosen.status)?chosen.status:(chosen.ok?"success":"error"),
  services:chosen.services||{},message:chosen.message||"",mailStatus:chosen.mailStatus||null,
  changes:(Array.isArray(chosen.changes)?chosen.changes:Array.isArray(chosen.results)?chosen.results.flatMap(r=>Array.isArray(r?.changes)?r.changes:[]):[]).filter(c=>c&&typeof c==="object").slice(0,150).map(c=>({service:c.service,operation:c.operation,date:c.date}))
 }:null;
 const activityUnavailable=!lastRun&&(readErrors.length>0||Boolean(dashboard.time));
 return {ok:true,profile,setupRequired:!cfg.profileConfigured&&!cfg.agentId&&!cfg.googleEmail,reposCompensatoire:cfg.reposCompensatoire===true,lastRun,history,dashboard,activityUnavailable};
}
function pendingConnection(reason){return {connected:false,temporary:true,reconnect:false,reason};}
async function restoreAgattCookieOnly(){
 if(!rt.hasSecret("agatt-session"))return false;
 let browser;
 try{
  rt.verifyBrowser("agatt");
  browser=await require("puppeteer").connect({defaultViewport:null,browserURL:"http://127.0.0.1:"+rt.ports.agatt});
  if(!await require("./agatt-session").restore(browser))return false;
  const pageApi=require("./agatt-page"),{page}=await pageApi.ensureAgattPage(browser);
  return Boolean(page&&await pageApi.goToRoster(page));
 }catch{return false;}finally{if(browser)try{await browser.disconnect();}catch{}}
}
async function refreshOwnedAgattPlanning(){
 let browser;
 try{
  rt.verifyBrowser("agatt");
  browser=await require("puppeteer").connect({defaultViewport:null,browserURL:"http://127.0.0.1:"+rt.ports.agatt,protocolTimeout:15000});
  if(rt.hasSecret("agatt-session"))await require("./agatt-session").restore(browser);
  const api=require("./agatt-page"),{page}=await api.ensureAgattPage(browser);
  return Boolean(page&&await api.goToRoster(page));
 }catch{return false;}finally{if(browser)try{await browser.disconnect();}catch{}}
}
async function verifySavedBrowser(kind,cfg,manager){
 const fs=require("fs");
 const configured=kind==="agatt"?/^p\d+$/.test(cfg.agentId||""):deployment.isDendreoUrl(cfg.dendreoUrl||"",true);
 if(!configured)return {connected:false,reconnect:false,temporary:false,reason:"connection_required"};
 let current=await manager.status(kind),opened=false;
 if(current.connected===true)return current;
 if(current.available!==false)return kind==="agatt"&&current.temporary?manager.status(kind,{waitMs:15000}):current;
 if(!fs.existsSync(rt.profile(kind))&&!(kind==="agatt"&&(rt.hasSecret("agatt-session")||rt.hasSecret("agatt-login"))))return {connected:false,reconnect:true,temporary:false,reason:"saved_session_missing"};
 try{
  // Verify the existing session in our own invisible browser. If a genuine AGATT
  // login form remains, allow one guarded password recovery, never a visible MFA flow.
  const result=await manager.open(kind,{background:true});
  opened=result==="Session persistante ouverte en arriere-plan.";
  if(kind==="agatt"){
   current=await manager.status(kind,{waitMs:15000});
   if(opened&&current.reason==="auth_page"&&current.reconnect===true){
    await restoreAgattCookieOnly();
    current=await manager.status(kind,{waitMs:15000});
   }else if(opened&&current.temporary===true&&["planning_unavailable","agatt_page_missing","temporary_error","saved_session_unverified"].includes(current.reason)){
    // Retry once by navigating the official planning address in our own dedicated browser.
    // Never navigate or close an existing user window, submit credentials, or reuse a cached green state.
    await refreshOwnedAgattPlanning();
    current=await manager.status(kind,{waitMs:15000});
   }
   if(opened&&current.reason==="auth_page"&&current.reconnect===true&&rt.hasSecret("agatt-login")){
    // The browser is owned by this status operation; do not touch an existing user window.
    await manager.reconnectAgatt();
    current=await manager.status(kind,{waitMs:15000});
   }
  }else{
   for(const wait of [0,350,700,1100,1500,2000]){
    if(wait)await new Promise(resolve=>setTimeout(resolve,wait));
    current=await manager.status(kind);
    if(current.connected===true||["wrong_agenda","api_unavailable","api_login_page"].includes(current.reason))break;
   }
  }
  if(current.available===false)return pendingConnection("saved_session_unverified");
  return current;
 }finally{if(opened)try{await manager.closeDedicated(kind);}catch{}}
}
async function checkConnections(cfg,profile,useGoogle,useDendreo,skipVerified=[]){
 const off={connected:false,disabled:true},waiting=pendingConnection("operation_in_progress");
 const skip=new Set(Array.isArray(skipVerified)?skipVerified.filter(k=>['agatt','google','dendreo'].includes(k)):[]),skipped={skipped:true};
 const deferred=()=>({agattStatus:skip.has("agatt")?skipped:waiting,dendreoStatus:useDendreo?(skip.has("dendreo")?skipped:waiting):off,googleStatus:useGoogle?(skip.has("google")?skipped:waiting):off,statusDeferred:true,checkedCfg:cfg,checkedProfile:profile});
 const lock=rt.dataPath("sync.lock"),updateLock=rt.dataPath("update.lock"),op=require("./operation-lock");
 let guard;
 try{
  op.ensureAvailable(updateLock,"update");guard=op.create(lock,"status");op.ensureAvailable(updateLock,"update");
  // Settings may have changed between the optimistic read and acquisition of the guard.
  const latest=rt.config(),latestProfile=deployment.profile(latest);
  if(JSON.stringify(cfg)!==JSON.stringify(latest))skip.clear();
  cfg=latest;profile=latestProfile;useGoogle=deployment.usesGoogle(profile);useDendreo=deployment.usesDendreo(profile);
  if(!profile.compatible)return {agattStatus:{connected:false,reason:"profile_pending"},dendreoStatus:useDendreo?{connected:false,reason:"profile_pending"}:off,googleStatus:useGoogle?{connected:false,reason:"profile_pending"}:off,statusDeferred:false,checkedCfg:cfg,checkedProfile:profile};
  if(!cfg.profileConfigured&&!cfg.agentId&&!cfg.googleEmail)return {agattStatus:{connected:false},dendreoStatus:{connected:false},googleStatus:{connected:false},statusDeferred:false,checkedCfg:cfg,checkedProfile:profile};
  const manager=require("./browser-manager");
  const [agattStatus,dendreoStatus,googleStatus]=await Promise.all([
   skip.has("agatt")?skipped:safeConnection(()=>verifySavedBrowser("agatt",cfg,manager)),
   useDendreo?(skip.has("dendreo")?skipped:safeConnection(()=>verifySavedBrowser("dendreo",cfg,manager))):off,
   useGoogle?(skip.has("google")?skipped:safeConnection(()=>require("./google-oauth-v2").status())):off
  ]);
  return {agattStatus,dendreoStatus,googleStatus,statusDeferred:false,checkedCfg:cfg,checkedProfile:profile};
 }catch{return deferred();}finally{if(guard){try{require("fs").closeSync(guard.fd);}catch{}op.release(lock,guard);}}
}
async function withSettingsLock(req){
 const lock=rt.dataPath("sync.lock"),operation=require("./operation-lock");
  const updateLock=rt.dataPath("update.lock"),deadline=Date.now()+90000;
 let guard;
 for(;;){
  operation.ensureAvailable(updateLock,"update");
  try{guard=operation.create(lock,"settings");break;}catch(e){
   if(e?.code!=="LOCK_ACTIVE")return {ok:false,message:"Impossible de préparer la connexion. Réessayez."};
   if(operation.read(lock)?.type!=="status"||operation.workerActive(lock)||Date.now()>=deadline)return {ok:false,message:operation.busyMessage(lock,"sync")};
   await new Promise(resolve=>setTimeout(resolve,150));
  }
 }
 try{operation.ensureAvailable(rt.dataPath("update.lock"),"update");return await dispatch(req,guard);}
 finally{try{require("fs").closeSync(guard.fd);}catch{}operation.release(lock,guard);}
}
const exclusiveSettings=new Set(["save-mail","save-google-secret","set-repos","open-agatt","save-dendreo-login","open-dendreo","inspect","google","dendreo-calendar"]);
async function handle(req){
 if(req&&exclusiveSettings.has(req.action))return withSettingsLock(req);
 return dispatch(req);
}
async function dispatch(req,guard=null){
 rt.initialize(); const stored=rt.config(),profile=deployment.profile(stored); const useGoogle=deployment.usesGoogle(profile),useDendreo=deployment.usesDendreo(profile);
 switch(req.action){
 case "get-profile":return {ok:true,profile,setupRequired:!stored.profileConfigured&&!stored.agentId&&!stored.googleEmail};
 case "save-profile":{
  const lock=rt.dataPath("sync.lock"),updateLock=rt.dataPath("update.lock"),operation=require("./operation-lock");let guard;
  // A background status check owns the same lock as settings and sync. Wait only
  // for that known owner; never remove a lease or wait through a real sync/update.
  const deadline=Date.now()+45000;
  for(;;){
   operation.ensureAvailable(updateLock,"update");
   try{guard=operation.create(lock,"settings");break;}catch(e){
    if(e?.code!=="LOCK_ACTIVE")return {ok:false,message:"Impossible de préparer les paramètres."};
    const owner=operation.read(lock);
    if(owner?.type!=="status"||operation.workerActive(lock)||Date.now()>=deadline)return {ok:false,message:operation.busyMessage(lock,"sync")};
    await new Promise(resolve=>setTimeout(resolve,150));
   }
  }
  try{operation.ensureAvailable(updateLock,"update");
  const old=rt.config(),cfg=deployment.fromSettings(req,old),oldSchedule=deployment.automaticSchedule(old),nextSchedule=deployment.automaticSchedule(cfg);const changed=oldSchedule.autoSyncMode!==nextSchedule.autoSyncMode||oldSchedule.autoSyncTime!==nextSchedule.autoSyncTime; if(changed)applyAutomaticSchedule(cfg); try{rt.writeJson("colleague-config.json",cfg);if(req.supportReports===false)try{require("./support-report").clearQueue();}catch{}}catch(e){if(changed){try{applyAutomaticSchedule(old);}catch{throw new Error("Enregistrement et restauration de la planification impossibles. Verifiez les parametres Windows.");}}throw e;} return {ok:true,profile:deployment.profile(cfg),message:deployment.profile(cfg).compatible?"Parametres enregistres.":"Adresse enregistree pour validation; aucune connexion ne sera tentee."};}finally{try{require("fs").closeSync(guard.fd);}catch{}operation.release(lock,guard);}
 }
 case "activity":return activityData(stored,profile);
 case "status":{
  const local=activityData(stored,profile);
  if(local.setupRequired)return {...local,googleStatus:{connected:false},agattStatus:{connected:false},dendreoStatus:{connected:false}};
  let browserReady=true;try{rt.browserExe();}catch{browserReady=false;}
  const {checkedCfg:cfg,checkedProfile,...checks}=await checkConnections(stored,profile,useGoogle,useDendreo,req.skipVerified),alerts=localRead("alert.json",{});
  const {agattStatus,dendreoStatus,googleStatus}=checks,updateStatus=localRead("update-result.json",null);
  // Re-read activity after potentially slow checks so a newer completed run is not hidden.
  return {...activityData(cfg,checkedProfile),...checks,message:"Verification des connexions : aucune modification des agendas.",
   googleEmail:cfg.googleEmail||alerts.smtpUser||"",smtpUser:alerts.smtpUser||"",to:alerts.to||"",smtpSaved:rt.hasSecret("smtp"),
   agatt:agattStatus.connected===true,dendreo:dendreoStatus.connected===true,google:deployment.usesGoogle(checkedProfile)&&googleStatus.connected===true,
   browserReady,googleAvailable:googleStatus.configured,updateStatus,dryRun:true};
 }
 case "startup":{try{require("./support-report").reportUpdateStatus();}catch{}
  try{
   const updater=require("./update-client");
   if(updater.updateInProgress())return {ok:true,updated:true,existingUpdate:true,warning:false,message:"Mise à jour déjà en cours. Assistant Planning se ferme pendant la mise à jour. Vous pourrez le rouvrir ensuite."};
   if(updater.recoveryPending())return {ok:true,updated:false,warning:true,message:updater.recoveryMessage()};
   const info=await updater.check();
   if(!info.available)return {ok:true,updated:false,warning:!!info.temporary||!!info.warning,message:info.message||""};
   const result=await updater.install(info,{interactive:req.interactiveUpdate===true});
   return {ok:true,updated:!!result.started,warning:false,message:"Mise à jour d'Assistant Planning…"};
  }catch(error){
   if(/^Mise . jour/i.test(String(error&&error.message||""))&&/en cours/i.test(String(error&&error.message||"")))return {ok:true,updated:true,existingUpdate:true,warning:false,message:"Mise à jour déjà en cours. Assistant Planning se ferme pendant la mise à jour. Vous pourrez le rouvrir ensuite."};
   return {ok:true,updated:false,warning:true,message:"⚠ Mise à jour impossible — version actuelle conservée"};
  }
 }
 case "save-mail":{
  const email=String(rt.config().googleEmail||"").trim();
  if(!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email))throw new Error("Connectez Google avant de configurer les alertes.");
  if(typeof req.password==="string"&&req.password.length)rt.saveSecret("smtp",req.password);
  rt.writeJson("alert.json",{smtpUser:email,to:email});
  return {ok:true,message:"Paramètres enregistrés. Le secret est chiffré par Windows pour votre compte."};
 }
 case "save-google-secret":{
  if(typeof req.clientSecret!=="string"||!req.clientSecret.trim())throw new Error("Saisissez la clé de connexion Google.");
  rt.saveSecret("google-client-secret",req.clientSecret);
  return {ok:true,message:"Configuration Google enregistrée sur ce PC."};
 }
 case "set-repos":{if(!useDendreo)return {ok:false,message:"Dendreo desactive."};
  const cfg=rt.config();
  cfg.reposCompensatoire=req.value===true;
  rt.writeJson("colleague-config.json",cfg);
  return {ok:true,message:cfg.reposCompensatoire?"Repos compensatoire activé.":"Repos compensatoire désactivé.",reposCompensatoire:cfg.reposCompensatoire};
 }
 case "open-agatt":deployment.assertReady(stored);return await waitForBrowserConnection("agatt",240000,req.windowBounds,guard);
 case "save-dendreo-login":{ deployment.assertReady(stored);if(!useDendreo)return {ok:false,message:"Dendreo desactive."};
  const username=typeof req.username==="string"?req.username.trim():"";
  const password=req.password;
  if(username.length>254||!/^[^\s@]+@[^\s@]+$/.test(username)||typeof password!=="string"||!password||password.length>2048)return {ok:false,message:"Identifiants invalides."};
  try{
   rt.saveSecret("dendreo-login",JSON.stringify({username,password}));
   rt.writeJson(require("./dendreo-reconnect").stateName,{at:0,pending:false});
   return {ok:true};
  }catch{return {ok:false,message:"Protection Windows indisponible."};}
 }

 case "open-dendreo":deployment.assertReady(stored);if(!useDendreo)return {ok:false,message:"Dendreo desactive."};return await waitForBrowserConnection("dendreo",240000,req.windowBounds,guard);
 case "inspect":{
  const messages=[];let ok=true;
  deployment.assertReady(stored); for(const kind of (useDendreo?["agatt","dendreo"]:["agatt"])){try{await require("./browser-manager").inspect(kind);messages.push(kind.toUpperCase()+" : connecté.");}
  catch(e){ok=false;messages.push(e.message);}}
  return {ok,message:messages.join("\n")};
 }
 case "google":{ deployment.assertReady(stored);if(!useGoogle)return {ok:false,message:"Google desactive."};
  try {
   const current=await require("./google-oauth-v2").status();
   if(current.connected&&(!deployment.sendsMail(stored)||current.gmailScope===true))return {ok:true,message:"Google deja connecte",alreadyConnected:true};
   const result=await require("./google-oauth-v2").connectGoogle({windowBounds:req.windowBounds});
   const message="✅ Google connecté";
   return {ok:true,message};
  } catch(e) {
   const message=String(e.message||"");
   const friendly=/^(La connexion Google|Impossible d’ouvrir le navigateur|L’autorisation Google|Connexion Google annulée|Google n’a pas|Autorisation Gmail manquante)/.test(message);
   return {ok:false,message:friendly?message:"La connexion Google n’a pas abouti. Vérifiez votre connexion Internet puis réessayez. Si le problème persiste, contactez votre distributeur."};
  }
 }
 case "simulate":{
  try {
   const result=await require("./colleague-runner").run({dryRun:true});
   const failed=result.results.find(r=>!r.ok);
   return {ok:result.ok,message:result.message||formatDiagnostic(result.results),status:result.status,services:result.services||{},results:result.results};
  } catch(error) {
   return {ok:false,message:"Test global : ❌ échec — "+safeDiagnostic(error&&error.message),results:[]};
  }
 }
 case "synchronize":{
  try {
   const result=await require("./colleague-runner").run({dryRun:false});
   return {ok:result.ok,status:result.status|| (result.ok?"success":"error"),message:result.message||(result.ok?"Synchronisation terminee.":"Synchronisation interrompue."),services:result.services||{},results:result.results,durationMs:result.durationMs,summary:result.summary,calendar:result.calendar||null,calendarView:result.calendarView||null,time:result.time,lastPlanningAt:localRead("planning-dashboard.json",{})?.time||null,syncMode:result.syncMode||profile.syncMode,mailStatus:result.mailStatus||null};
  } catch(error) {
   return {ok:false,message:"Synchronisation impossible : "+safeDiagnostic(error&&error.message),results:[]};
  }
 }
 case "dendreo-calendar":{deployment.assertReady(stored);if(!useDendreo||!deployment.isDendreoUrl(stored.dendreoUrl||"",true))return {ok:false,message:"Agenda Dendreo non configuré."};
  const manager=require("./browser-manager");let opened=false,browser;
  try{
   let status=await manager.status("dendreo");
   if(!status.connected&&status.available===false&&req.allowOpen===true){
    opened=(await manager.open("dendreo",{background:true}))==="Session persistante ouverte en arriere-plan.";
    for(const wait of [0,350,700,1100,1500,2000]){if(wait)await new Promise(resolve=>setTimeout(resolve,wait));status=await manager.status("dendreo");if(status.connected||["wrong_agenda","api_login_page"].includes(status.reason))break;}
   }
   if(!status.connected)return {ok:false,message:"Dendreo : connexion à vérifier."};
   const puppeteer=require("puppeteer"),state=require("./dendreo-state"),syncDendreo=require("./sync-dendreo");
   browser=await puppeteer.connect({defaultViewport:null,browserURL:"http://127.0.0.1:"+rt.ports.dendreo});
   const page=opened?await syncDendreo.findDendreoPage(browser):(await browser.pages()).find(p=>deployment.matchesDendreoAgenda(p.url(),stored.dendreoUrl));
   if(!page)return {ok:false,message:"Agenda Dendreo absent."};
   const today=new Date(),iso=d=>{const y=d.getFullYear(),m=String(d.getMonth()+1).padStart(2,"0"),day=String(d.getDate()).padStart(2,"0");return `${y}-${m}-${day}`;};
   const from=iso(today),endDate=new Date(today);endDate.setDate(endDate.getDate()+27);
   const events=await state.readEvents(page,from,iso(endDate));
   return {ok:true,from,to:iso(endDate),events:events.map(e=>({id:e.id,dates:e.dates,text:e.text,startTime:e.startTime,endTime:e.endTime,indispo:e.indispo,botOwned:e.botOwned}))};
  }finally{if(browser)try{await browser.disconnect();}catch{}if(opened)try{await manager.closeDedicated("dendreo");}catch{}}
 }
 case "update-check":{
  const result=await require("./update-client").check();
  return {...result,ok:true,message:result.message|| (result.temporary?"Vérification des mises à jour indisponible":(result.available?"Une nouvelle version d'Assistant Planning est disponible":"✅ Assistant Planning est à jour"))};
 }
 case "update-install":{
  const result=await require("./update-client").install(undefined,{interactive:req.interactiveUpdate===true});
  return {...result,ok:true,message:"Mise à jour téléchargée et vérifiée. Rouvrez Assistant Planning lorsque la mise à jour sera terminée."};
 }
 default:throw new Error("Action inconnue.");
 }
}
module.exports={handle};
if(require.main===module){
 let input="";process.stdin.setEncoding("utf8");
 process.stdin.on("data",chunk=>{input+=chunk;if(input.length>65536)process.exit(2);});
 process.stdin.on("end",async()=>{
  try{process.stdout.write(JSON.stringify(await handle(JSON.parse(input))));}
  catch(e){process.stdout.write(JSON.stringify({ok:false,message:e.message||"Action impossible."}));}
 });
}
