"use strict";
const rt=require("./runtime-config");
const diagnostic=require("./diagnostic-report"); const deployment=require("./deployment-profile");
process.on("uncaughtException",error=>{try{diagnostic.reportError({module:"node",phase:"ui-backend",action:"backend",error,errorName:error&&error.name,type:error&&error.name});}catch{}process.exitCode=1;});
process.on("unhandledRejection",error=>{try{diagnostic.reportError({module:"node",phase:"ui-backend",action:"backend",error,errorName:error&&error.name,type:error&&error.name});}catch{}process.exitCode=1;});
async function waitForBrowserConnection(kind, timeoutMs=240000,windowBounds=null,settingsGuard=null){
 const manager=require("./browser-manager");
 const checkOwner=()=>{if(settingsGuard){const lock=require("./operation-lock");lock.ensureAvailable(rt.dataPath("update.lock"),"update");lock.assertOwned(rt.dataPath("sync.lock"),settingsGuard,"settings");}};
 checkOwner();await manager.open(kind,{windowBounds,settingsGuard});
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
async function withSettingsLock(req){
 const lock=rt.dataPath("sync.lock"),operation=require("./operation-lock");
 let guard;try{guard=operation.create(lock,"settings");}catch(e){return {ok:false,message:e?.code==="LOCK_ACTIVE"?operation.busyMessage(lock,"sync"):"Impossible de préparer la connexion. Réessayez."};}
 try{operation.ensureAvailable(rt.dataPath("update.lock"),"update");return await dispatch(req,guard);}
 finally{try{require("fs").closeSync(guard.fd);}catch{}operation.release(lock,guard);}
}
const exclusiveSettings=new Set(["save-mail","save-google-secret","set-repos","open-agatt","save-dendreo-login","open-dendreo","inspect","google"]);
async function handle(req){
 if(req&&exclusiveSettings.has(req.action))return withSettingsLock(req);
 return dispatch(req);
}
async function dispatch(req,guard=null){
 rt.initialize(); const stored=rt.config(),profile=deployment.profile(stored); const useGoogle=deployment.usesGoogle(profile),useDendreo=deployment.usesDendreo(profile);
 switch(req.action){
 case "get-profile":return {ok:true,profile,setupRequired:!stored.profileConfigured&&!stored.agentId&&!stored.googleEmail};
 case "save-profile":{
  const lock=rt.dataPath("sync.lock"),operation=require("./operation-lock");let guard;try{guard=operation.create(lock,"settings");}catch(e){return {ok:false,message:e?.code==="LOCK_ACTIVE"?operation.busyMessage(lock,"sync"):"Impossible de préparer les paramètres."};} try{operation.ensureAvailable(rt.dataPath("update.lock"),"update");
  const old=rt.config(),cfg=deployment.fromSettings(req,old),oldSchedule=deployment.automaticSchedule(old),nextSchedule=deployment.automaticSchedule(cfg);const changed=oldSchedule.autoSyncMode!==nextSchedule.autoSyncMode||oldSchedule.autoSyncTime!==nextSchedule.autoSyncTime; if(changed)applyAutomaticSchedule(cfg); try{rt.writeJson("colleague-config.json",cfg);}catch(e){if(changed){try{applyAutomaticSchedule(old);}catch{throw new Error("Enregistrement et restauration de la planification impossibles. Verifiez les parametres Windows.");}}throw e;} return {ok:true,profile:deployment.profile(cfg),message:deployment.profile(cfg).compatible?"Parametres enregistres.":"Adresse enregistree pour validation; aucune connexion ne sera tentee."};}finally{try{require("fs").closeSync(guard.fd);}catch{}operation.release(lock,guard);}
 }
 case "status":{
 const cfg=stored,alerts=localRead("alert.json",{}); const setupRequired=!cfg.profileConfigured&&!cfg.agentId&&!cfg.googleEmail; if(setupRequired)return {ok:true,profile,setupRequired:true,googleStatus:{connected:false},agattStatus:{connected:false},dendreoStatus:{connected:false},reposCompensatoire:false};
  let browserReady=true;try{rt.browserExe();}catch{browserReady=false;}
  const browserManager=require("./browser-manager");
  // A dashboard refresh must not change agent identity or interrupt a running sync.
  const agattStatus=profile.compatible?await safeConnection(()=>browserManager.status("agatt")):{connected:false,reason:"profile_pending"};
  const dendreoStatus=profile.compatible&&useDendreo?await safeConnection(()=>browserManager.status("dendreo")):{connected:false,disabled:!useDendreo,reason:"profile_pending"};
  const googleStatus=profile.compatible&&useGoogle?await safeConnection(()=>require("./google-oauth-v2").status()):{configured:false,connected:false,disabled:!useGoogle};
  const updateStatus=localRead("update-result.json",null),last=localRead("last-real-sync.json",localRead("simulation-status.json",{})),history=localRead("sync-history.json",[]),dashboard=localRead("planning-dashboard.json",{});
  return {ok:true,message:"Mode simulation : aucune modification des agendas et aucun mail envoyé.",
   googleEmail:cfg.googleEmail||alerts.smtpUser||"",smtpUser:alerts.smtpUser||"",to:alerts.to||"",smtpSaved:rt.hasSecret("smtp"),
   agatt:agattStatus.connected===true,agattStatus,dendreo:dendreoStatus.connected===true,dendreoStatus,google:useGoogle&&googleStatus.connected===true,
   reposCompensatoire:cfg.reposCompensatoire===true,profile,setupRequired:!cfg.profileConfigured&&!cfg.agentId&&!cfg.googleEmail,
   browserReady,googleAvailable:googleStatus.configured,googleStatus,updateStatus,dryRun:true,lastRun:last.dryRun===false?{time:last.time,ok:last.ok,durationMs:last.durationMs,summary:last.summary,error:last.error?.stage||null,status:last.status,services:last.services||{},message:last.message}:null,history:Array.isArray(history)?history:[],dashboard};
 }
 case "startup":{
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
   return {ok:result.ok,status:result.status|| (result.ok?"success":"error"),message:result.message||(result.ok?"Synchronisation terminee.":"Synchronisation interrompue."),services:result.services||{},results:result.results,durationMs:result.durationMs,summary:result.summary,calendar:result.calendar||null,syncMode:result.syncMode||profile.syncMode,mailStatus:result.mailStatus||null};
  } catch(error) {
   return {ok:false,message:"Synchronisation impossible : "+safeDiagnostic(error&&error.message),results:[]};
  }
 }
 case "dendreo-calendar":{deployment.assertReady(stored);if(!useDendreo)return {ok:false,message:"Dendreo desactive."};
  const manager=require("./browser-manager");
  const status=await manager.status("dendreo");
  if(!status.connected)throw new Error("Dendreo : connexion requise.");
  const puppeteer=require("puppeteer");
  const state=require("./dendreo-state");
  const syncDendreo=require("./sync-dendreo");
  const browser=await puppeteer.connect({browserURL:"http://127.0.0.1:"+rt.ports.dendreo});
  try{
   const page=await syncDendreo.findDendreoPage(browser);
   if(!page)throw new Error("Agenda Dendreo absent.");
   const today=new Date();
   const iso=d=>{const y=d.getFullYear(),m=String(d.getMonth()+1).padStart(2,"0"),day=String(d.getDate()).padStart(2,"0");return `${y}-${m}-${day}`;};
   const from=iso(today),endDate=new Date(today);endDate.setDate(endDate.getDate()+27);
   const events=await state.readEvents(page,from,iso(endDate));
   return {ok:true,from,to:iso(endDate),events:events.map(e=>({id:e.id,dates:e.dates,text:e.text,startTime:e.startTime,endTime:e.endTime,indispo:e.indispo,botOwned:e.botOwned}))};
  }finally{await browser.disconnect();}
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
