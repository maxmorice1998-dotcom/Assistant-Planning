"use strict";
const rt=require("./runtime-config");
const {spawn}=require("child_process");
const path=require("path");
const fs=require("fs");const {performance}=require("node:perf_hooks");
const operationLock=require("./operation-lock");
const diagnostic=require("./diagnostic-report"); const safety=require("./planning-safety"); const deployment=require("./deployment-profile");
const appInfo=rt.readProgramJson("app-version.json",{});
const appVersion=String(appInfo.version||"1.0.0");
const appBuild=String(appInfo.build||"inconnue");
const appExecutable=String(process.env.SDIS_ASSISTANT_EXE||process.execPath);
let activeMode="TEST";
let executionCachePath="";
let mailResultPath="";
let progressPath="";
let progressMode="test";
let diagnosticHandling=false;
let automaticRun=false;
const automaticBrowsers=new Set();
function reportUnhandled(error,phase="node"){
 if(activeMode==="SYNCHRONISATION REELLE")try{require("./support-report").reportCrash(rt.readJson("colleague-config.json",{}).syncMode,appVersion);}catch{} if(automaticRun)return; // Le mail de synchronisation existant signale déjà cet échec.
 if(diagnosticHandling)return;diagnosticHandling=true;try{diagnostic.reportError({module:"node",phase,action:activeMode,error,errorName:error&&error.name,type:error&&error.name});}catch{}finally{diagnosticHandling=false;}
}
process.on("uncaughtException",error=>{reportUnhandled(error,"uncaughtException");process.exitCode=1;});
process.on("unhandledRejection",error=>{reportUnhandled(error,"unhandledRejection");process.exitCode=1;});
function emitProgress(phase,percent,message,detail="",counters={}){
 const value={mode:progressMode,phase,percent:Math.max(0,Math.min(100,Math.round(percent))),message,detail,counters,at:new Date().toISOString()};
 if(progressPath)try{fs.writeFileSync(progressPath,JSON.stringify(value),"utf8");}catch{}
}
function summarize(results){
 const text=results.map(r=>String(r.stdout||"")).join("\n");
 const m=text.match(/\((\d+)\s+dans la[^)]*active\)/i);
 const totals=results.reduce((acc,r)=>{
  const metric=r.metrics||extractStepMetrics(r.stdout);
  const script=String(r.script||"");
  const dendreoStep=!script || /(?:sync-dendreo|cleanup-dendreo-stale)\.js$/i.test(script);
  const unchangedStep=!script || /sync-dendreo\.js$/i.test(script);
  if(dendreoStep)acc.added+=Number(metric.created)||0;
  if(dendreoStep)acc.removed+=Number(metric.removed)||0;
  if(unchangedStep)acc.alreadyUpToDate+=Number(metric.unchanged)||0;
  return acc;
 },{added:0,removed:0,alreadyUpToDate:0});
 const src=results.find(r=>r.args?.includes("--read-agatt"))?.metrics||{};const gg=results.find(r=>r.args?.includes("--google-from-snapshot"))?.metrics||{};const g={...src,unchanged:gg.googleUnchanged||0}; const googleChanges=results.flatMap(r=>r.changes||[]).filter(c=>c.service==="Google Agenda");return {guardsAnalyzed:Number.isFinite(g.guardsAnalyzed)?g.guardsAnalyzed:(m?Number(m[1]):0),occupationsAnalyzed:Number.isFinite(g.occupationsAnalyzed)?g.occupationsAnalyzed:0,googleAdded:googleChanges.filter(c=>c.operation==="added").length,googleUpdated:googleChanges.filter(c=>c.operation==="updated").length,googleRemoved:googleChanges.filter(c=>c.operation==="removed").length,googleUnchanged:Number(g.unchanged)||0,...totals};
}
// Success counters come only from server confirmations.
// Normalize accents before safeTail(), which keeps only displayed tail lines.
function extractStepMetrics(value){
 const text=String(value||"").normalize("NFD").replace(/[\u0300-\u036f]/g,"").toUpperCase();
 return {
  guardsAnalyzed:(text.match(/AGATT_GUARDS_ANALYZED=(\d+)/)||[])[1]===undefined?null:Number((text.match(/AGATT_GUARDS_ANALYZED=(\d+)/)||[])[1]), occupationsAnalyzed:(text.match(/AGATT_OCCUPATIONS=(\d+)/)||[])[1]===undefined?null:Number((text.match(/AGATT_OCCUPATIONS=(\d+)/)||[])[1]), created:(text.match(/\bVERIFIE\s+CREATE\b/g)||[]).length,
  removed:(text.match(/\bVERIFIE\s+DELETE\b/g)||[]).length,
  unchanged:(text.match(/\bNOTHING\b/g)||[]).length,googleUnchanged:(text.match(/^DEJA OK\s*:/gm)||[]).length
 };
}
function extractConfirmedChanges(value,script,dryRun=false){
 if(dryRun)return [];
 const name=String(script||"");const lines=String(value||"").split(/\r?\n/);const changes=[];
 const norm=line=>String(line||"").normalize("NFD").replace(/[\u0300-\u036f]/g,"").toUpperCase().trim();
for(const raw of lines){const line=norm(raw);let m;
   if(/(?:^|[\\/])sync\-dendreo\.js$/i.test(name)){m=line.match(/\bVERIFIE\s+(CREATE|DELETE|UPDATE)\b.*?DATE=(\d{4})-(\d{2})-(\d{2})/);if(m)changes.push({service:"Dendreo",operation:m[1]==='CREATE'?"added":m[1]==='UPDATE'?"updated":"removed",date:m[2]+"-"+m[3]+"-"+m[4],...(m[1]==="UPDATE"?{label:"Statut du planning actualisé"}:{})});m=line.match(/\bCONFLIT\s+DENDREO\b.*?DATE=(\d{4})-(\d{2})-(\d{2})/);if(m)changes.push({service:"Dendreo",operation:"conflict",date:m[1]+"-"+m[2]+"-"+m[3]});m=line.match(/^STATUT DENDREO NON VERIFIE DATE=(\d{4}-\d{2}-\d{2})/);if(m)changes.push({service:"Dendreo",operation:"review",date:m[1],label:"Statut conservé, modification non vérifiée"});}
  else if(/(?:^|[\\/])check\-dendreo\-alerts\.js$/i.test(name)){m=line.match(/^DENDREO CRENEAU NON CONFIRME DATE=(\d{4}-\d{2}-\d{2}) TYPE=(MANQUANT|DOUBLON|HORAIRES)$/);if(m)changes.push({service:"Dendreo",operation:"review",date:m[1],scope:"dendreo-slot",label:{MANQUANT:"Indisponibilité absente",DOUBLON:"Plusieurs indisponibilités au même créneau",HORAIRES:"Horaires non conformes"}[m[2]]});}
  else if(/(?:^|[\\/])cleanup\-dendreo\-stale\.js$/i.test(name)){m=line.match(/\bVERIFIE\s+DELETE\b.*?DATE=(\d{4})-(\d{2})-(\d{2})/);if(m)changes.push({service:"Dendreo",operation:"removed",date:m[1]+"-"+m[2]+"-"+m[3]});}
  else if(/(?:^|[\\/])sync\.js$/i.test(name)){m=line.match(/^CREE\s*:\s*(\S+)(?:\s+(.*))?$/);if(m)changes.push({service:"Google Agenda",operation:"added",id:m[1],date:dateFromAgattId(m[1]),label:String(m[2]||"").trim()});m=line.match(/^MIS\s+A\s+JOUR\s*:\s*(\S+)(?:\s+(.*))?$/);if(m)changes.push({service:"Google Agenda",operation:"updated",id:m[1],date:dateFromAgattId(m[1]),label:String(m[2]||"").trim()});m=line.match(/^(?:DOUBLON )?SUPPRIME\s*:\s*(\S+)(?:\s+(.*))?$/);if(m)changes.push({service:"Google Agenda",operation:"removed",id:m[1],date:dateFromAgattId(m[1]),label:String(m[2]||"").trim()});m=line.match(/(?:AGATT OCCUPATION NON VERIFIEE|GOOGLE EVENEMENT CONSERVE)\s+DATE=(\d{4})(\d{2})(\d{2})/);if(m)changes.push({service:line.startsWith("AGATT")?"AGATT":"Google Agenda",operation:"review",date:m[1]+"-"+m[2]+"-"+m[3]});m=line.match(/^AGATT STATUT MENSUEL (\d{4}-\d{2})\s*:\s*NON VERIFIE$/);if(m)changes.push({service:"AGATT",operation:"review",date:m[1]+"-01",label:"Statut mensuel non vérifié"});}
 }
 return changes.filter(x=>x.date);
}
function dateFromAgattId(id){const m=String(id||"").match(/_(\d{4})(\d{2})(\d{2})(?:_|$)/);return m?m[1]+"-"+m[2]+"-"+m[3]:"";}
function buildLabel(){const d=new Date(appBuild);return Number.isNaN(d.getTime())?appBuild:new Intl.DateTimeFormat("fr-FR",{dateStyle:"short",timeStyle:"short",timeZone:"Europe/Paris"}).format(d);}
function diagnosticHeader(){return ["Assistant Planning — diagnostic sécurisé",`Mode : ${activeMode}`,`Version : ${appVersion}`,`Build : ${buildLabel()}`,`Exécutable : ${appExecutable}`,new Date().toISOString()];}
function safeMessage(value){
 const raw=String(value||"Erreur inconnue.");
 if(raw.includes("DENDREO_LOGIN_REQUIRED"))return "Connexion Dendreo requise.";
 return require("./diagnostic-report").safeMessage(raw).slice(0,500);
}
function acquireSimulationLock(lock){
 return operationLock.create(lock,"sync");
}
async function acquireAfterConnectionCheck(lock){
 // A passive verification must not cancel a real foreground or scheduled sync.
 // Never bypass another sync, a settings mutation, a worker, or an update.
 const deadline=performance.now()+90000;
 for(;;){
  try{return acquireSimulationLock(lock);}catch(error){
   if(error?.code!=="LOCK_ACTIVE"||operationLock.read(lock)?.type!=="status"||operationLock.workerActive(lock))throw error;
   if(performance.now()>=deadline){
    const timeout=new Error("Vérification des connexions toujours en cours : synchronisation reportée. Réessayez après sa fin.");
    timeout.code="STATUS_WAIT_TIMEOUT";throw timeout;
   }
   await new Promise(resolve=>setTimeout(resolve,150));
  }
 }
}
function releaseSimulationLock(lock,guard){
 try{if(guard)fs.closeSync(guard.fd);}catch{}
 if(guard)return operationLock.release(lock,guard);
 return false;
}
function safeTail(value){
 return String(value||"").split(/\r?\n/).map(x=>x.trim()).filter(Boolean).slice(-12).map(safeMessage).join(" | ").slice(-2000);
}
const direct=(name,fn)=>fn();
const elapsed=start=>Math.max(0,Math.round(performance.now()-start));
async function preflightAgatt(measure=direct){
 const manager=require("./browser-manager");
 let agattStatus=await measure("Etat initial",()=>manager.status("agatt"));
 if(agattStatus.reason==="wrong_agent")throw new Error("AGATT : un autre agent est affiche. Ouvrez votre planning personnel.");
 if(agattStatus.available===false){
  try{const opened=await measure("Ouverture navigateur",()=>manager.open("agatt",{background:true}));if(opened==="Session persistante ouverte en arriere-plan.")automaticBrowsers.add("agatt");}
  catch(error){throw new Error("AGATT : "+safeMessage(error?.message||"reconnexion necessaire."));}
 }
 if(!agattStatus.connected)agattStatus=await measure("Verification planning",()=>manager.status("agatt",{waitMs:15000}));
 if(agattStatus.reason==="wrong_agent")throw new Error("AGATT : un autre agent est affiche.");
 if(!agattStatus.connected&&agattStatus.reconnect===true&&agattStatus.reason==="auth_page"){
  await measure("Reconnexion",()=>manager.reconnectAgatt());
  agattStatus=await measure("Etat apres reconnexion",()=>manager.status("agatt",{waitMs:15000}));
 }
 if(agattStatus.reason==="wrong_agent")throw new Error("AGATT : un autre agent est affiche.");
 if(!agattStatus.connected&&(agattStatus.temporary||["planning_unavailable","agatt_page_missing","temporary_error","browser_unavailable","saved_session_unverified"].includes(agattStatus.reason)))throw new Error("AGATT : planning temporairement indisponible.");
 if(!agattStatus.connected)throw new Error("AGATT : planning non connecte. Reconnectez AGATT.");
 await measure("Controle identite",()=>manager.inspect("agatt"));
}
async function preflightGoogle(measure=direct){
 if(!rt.oauthConfigured()||!rt.hasSecret("google-token"))throw new Error("Google : connexion a preparer.");
 const status=await measure("Verification OAuth et calendrier",()=>require("./google-oauth-v2").status());
 if(!status.connected)throw new Error(status.reason==="account_mismatch"?"Google : compte different. Reconnexion necessaire.":status.reason==="account_unverified"?"Google : compte non confirme. Reconnexion necessaire.":status.reason==="connection_interrupted"?"Google : connexion precedente interrompue. Reconnexion necessaire.":status.temporary?"Google : service temporairement inaccessible.":"Google : reconnexion necessaire.");
}
async function preflightDendreo(measure=direct){
 const manager=require("./browser-manager");
 let status=await measure("Etat initial",()=>manager.status("dendreo"));
 if(status.reason==="wrong_agenda")throw new Error("Dendreo : agenda different, ouvrir votre compte personnel.");
 if(!status.connected||status.available===false){
  try{const opened=await measure("Ouverture navigateur",()=>manager.open("dendreo",{background:true}));if(opened==="Session persistante ouverte en arriere-plan.")automaticBrowsers.add("dendreo");status=await measure("Etat apres ouverture",()=>manager.status("dendreo"));}
  catch(error){throw new Error("Dendreo : "+safeMessage(error?.message||"reconnexion necessaire."));}
 }
 if(status.reason==="wrong_agenda")throw new Error("Dendreo : agenda different.");
 if(!status.connected&&["api_unavailable","temporary_error"].includes(status.reason))throw new Error("Dendreo : service temporairement indisponible.");
 if(!status.connected&&status.reconnect&&!status.temporary&&rt.hasSecret("dendreo-login")){
  if(await measure("Reconnexion",()=>manager.reconnectDendreo(status.reason)))status=await measure("Etat apres reconnexion",()=>manager.status("dendreo"));
 }
 if(status.reason==="wrong_agenda")throw new Error("Dendreo : agenda different.");
 if(!status.connected&&["api_unavailable","temporary_error"].includes(status.reason))throw new Error("Dendreo : service temporairement indisponible.");
 if(!status.connected)throw new Error("Dendreo : extranet non authentifie. Reconnectez Dendreo.");
 await measure("Controle agenda",()=>manager.inspect("dendreo"));
}
async function step(script,args=[],dryRun=true,onChunk=null,owner){
 return new Promise(resolve=>{
  const startedAt=Date.now();
  const modeArg=dryRun?"--dry-run":"--real";
  const child=spawn(path.join(rt.root,"runtime","node","node.exe"),
   ["--require",path.join(rt.root,"operation-lock.js"),path.join(rt.root,script),...args,modeArg],{
    cwd:rt.dataDir,windowsHide:true,stdio:["ignore","pipe","pipe"],
    env:{...process.env,SDIS_COMBINED_MAIL:"1",SDIS_RUN_ID:process.env.SDIS_RUN_ID||"",SDIS_RUN_CACHE:executionCachePath,SDIS_RUN_MAIL:mailResultPath,SDIS_PARENT_SYNC_REQUIRED:"1",SDIS_PARENT_SYNC_GUARD:JSON.stringify(owner.meta)}});
  // Ne pas écrire les sorties des API (potentiellement sensibles) dans les journaux.
  let stdout="",stderr="",metricBuffer="",changeBuffer="",metrics={created:0,removed:0,unchanged:0,googleUnchanged:0},changes=[];child.stdout.setEncoding("utf8");child.stderr.setEncoding("utf8");
  child.stdout.on("data",chunk=>{const value=String(chunk);metricBuffer+=value;const lines=metricBuffer.split(/\r?\n/);metricBuffer=lines.pop()||"";const part=extractStepMetrics(lines.join("\n"));if(part.guardsAnalyzed!==null)metrics.guardsAnalyzed=part.guardsAnalyzed;if(part.occupationsAnalyzed!==null)metrics.occupationsAnalyzed=part.occupationsAnalyzed;metrics.created+=part.created;metrics.removed+=part.removed;metrics.unchanged+=part.unchanged;metrics.googleUnchanged+=part.googleUnchanged;changeBuffer+=value;const changeLines=changeBuffer.split(/\r?\n/);changeBuffer=changeLines.pop()||"";changes.push(...extractConfirmedChanges(changeLines.join("\n"),script,dryRun));stdout=(stdout+value).slice(-16000);if(onChunk)try{onChunk(value);}catch{}});
  child.stderr.on("data",chunk=>{stderr=(stderr+chunk).slice(-16000);});
  let timedOut=false;const timer=setTimeout(()=>{timedOut=true;child.kill();},240000);
  child.on("error",error=>{clearTimeout(timer);resolve({ok:false,message:safeMessage(error.message),code:null,durationMs:Date.now()-startedAt,script,args});});
  child.on("close",code=>{clearTimeout(timer);const tailMetrics=extractStepMetrics(metricBuffer);if(tailMetrics.guardsAnalyzed!==null)metrics.guardsAnalyzed=tailMetrics.guardsAnalyzed;if(tailMetrics.occupationsAnalyzed!==null)metrics.occupationsAnalyzed=tailMetrics.occupationsAnalyzed;metrics.created+=tailMetrics.created;metrics.removed+=tailMetrics.removed;metrics.unchanged+=tailMetrics.unchanged;metrics.googleUnchanged+=tailMetrics.googleUnchanged;changes.push(...extractConfirmedChanges(changeBuffer,script,dryRun));const err=safeTail(stderr),out=safeTail(stdout);resolve({ok:code===0&&!timedOut,message:timedOut?"D\u00E9lai d\u00E9pass\u00E9.":(code===0?"OK":(err||out||"Le moteur a \u00E9chou\u00E9.")),code,stderr:err,stdout:out,metrics,changes,durationMs:Date.now()-startedAt,script,args});});
 });
}
function saveHistory(report){
 const prior=rt.readJson("sync-history.json",[]);if(!Array.isArray(prior))throw new Error("Historique local illisible, fichier conserve.");const record={time:report.time,ok:report.ok===true,durationMs:report.durationMs,syncMode:report.syncMode,mailStatus:report.mailStatus,timing:report.timing||null,summary:report.summary||{},changes:(report.results||[]).flatMap(r=>r.changes||[]).map(c=>({service:c.service,operation:c.operation,date:c.date})).slice(0,150),error:report.error?.stage||null,status:report.status,services:report.services||{}};
 rt.writeJson("sync-history.json",[record,...prior].slice(0,30));
}
function calendarFromSnapshot(snapshot, today=new Date()){
 const date=new Date(today.getFullYear(),today.getMonth(),today.getDate());
 const iso=d=>`${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,"0")}-${String(d.getDate()).padStart(2,"0")}`;
 const from=iso(date),source=snapshot?.calendarAfter;
 if(!source||source.from!==from||!Array.isArray(source.events))return null;
 date.setDate(date.getDate()+27);const to=iso(date);
 const events=source.events.map(e=>({...e,dates:Array.isArray(e.dates)?e.dates.filter(d=>d>=from&&d<=to):[]})).filter(e=>e.dates.length);
 return {ok:true,from,to,events:events.map(e=>({id:e.id,dates:e.dates,text:e.text,startTime:e.startTime,endTime:e.endTime,indispo:e.indispo,botOwned:e.botOwned,...(e.botOwned===true&&Array.isArray(e.fullDates)?{fullDates:e.fullDates}:{})}))};
}
function serviceLabel(key){return {agatt:"AGATT",google:"Google Agenda",dendreo:"Dendreo",mail:"Courriel",local:"Enregistrement local"}[key]||key;}
function correctiveAction(key,message){
 const text=String(message||"");
 if(key==="agatt"&&/agent|planning personnel/i.test(text))return "Ouvrez votre planning AGATT personnel puis relancez.";
 if(key==="dendreo"&&/agenda different|autre agenda/i.test(text))return "Ouvrez votre agenda Dendreo personnel puis relancez.";
 if(/reconnexion|connecte|authentifi|token|connexion a preparer|scope|autorisation/i.test(text))return "Reconnectez "+serviceLabel(key)+" depuis Assistant Planning puis relancez.";
 if(/temporaire|reseau|network|ECONN|ETIMEDOUT|502|503|504|delai/i.test(text))return "Verifiez Internet et reessayez lorsque le service est disponible.";
 if(key==="local")return "Verifiez l'espace disque et les droits du compte Windows.";
 if(/conflit|ambigu|non confirm/i.test(text))return "Verifiez les occupations signalees ; les evenements non confirmes ont ete conserves.";
 return "Consultez le detail de l'erreur et relancez ce service apres verification.";
}
function serviceText(services){
 return Object.entries(services||{}).filter(([,v])=>v.status!=="disabled").map(([key,v])=>{
  const label={ok:"OK",partial:"PARTIEL",error:"ERREUR",blocked:"NON EXECUTE",skipped:"IGNORE",pending:"EN ATTENTE"}[v.status]||v.status;
  return serviceLabel(key)+" : "+label+(v.message?" - "+v.message:"")+(v.action?"\n"+v.action:"");
 }).join("\n");
}
function readLocalReport(name,fallback){try{return rt.readJson(name,fallback);}catch{return fallback;}}
async function run(options={}){
 const runStarted=Date.now(),runMono=performance.now(),dryRun=options.dryRun!==false;
 let profile,syncConfig=null,useGoogle=false,useDendreo=false,mailEnabled=false,guard,runId="",source=null,finalReport=null;
 const lock=rt.dataPath("sync.lock"),results=[],timings=[],services={agatt:{status:"pending"},google:{status:"disabled"},dendreo:{status:"disabled"},mail:{status:"disabled"}};
 const lockStart=performance.now();guard=await acquireAfterConnectionCheck(lock);activeMode=dryRun?"TEST":"SYNCHRONISATION REELLE";progressMode=dryRun?"test":"sync";const assertRunOwned=()=>operationLock.assertOwned(lock,guard,"sync");const runOwned=()=>{try{return assertRunOwned();}catch{return false;}};const assertStepFree=()=>{assertRunOwned();if(operationLock.workerActive(lock))throw new Error("Un processus de synchronisation termine encore ses actions.");};const safeToFinalize=()=>runOwned()&&!operationLock.workerActive(lock);timings.push({phase:"lock",name:"Acquisition verrou",durationMs:elapsed(lockStart)});const setupStart=performance.now();automaticRun=options.background===true;
 let calendar=null,googleCalendar=null,dendreoBeforeVerified=false,mailStatus={status:"disabled",message:"Aucun mail de rapport prevu dans ce mode."};
 const changesFor=key=>results.flatMap(r=>r.changes||[]).filter(c=>c.service===serviceLabel(key)&&["added","updated","removed"].includes(c.operation));
 const fail=(key,error)=>{
  const message=safeMessage(error?.message||error);
  services[key]={status:changesFor(key).length||error?.stage==="Conflits Dendreo"?"partial":"error",message,action:correctiveAction(key,message),stage:error?.stage||serviceLabel(key)};
  // A failed remote write can have reached the server without an acknowledgement.
  if(error?.writeUncertain)services[key].message+=" Des actions peuvent avoir ete acceptees sans confirmation ; ne relancez pas d'ecriture manuelle, la prochaine synchronisation relira le serveur.";
 };
 function logResult(r){
  try{const module=String(r.name||"SYNC").replace(/[^A-Za-z0-9 _-]/g,"").slice(0,40);fs.appendFileSync(rt.dataPath("assistant-planning.log"),"["+new Date().toLocaleTimeString("fr-FR")+"] ["+module.toUpperCase()+"] "+(r.ok?"OK":"ERREUR")+" - "+safeMessage(r.message||"Etape terminee")+"\n","utf8");}catch{}
 }
 const label=(testName,realName)=>dryRun?testName:realName;
 const progressByName={"Lecture AGATT":22,"Lecture avant Google":30,"Simulation Google":40,"Synchronisation Google":40,"Controle Google":46,"Connexion Dendreo":52,"Lecture avant Dendreo":60,"Simulation Dendreo":78,"Synchronisation Dendreo":78,"Simulation nettoyage":88,"Nettoyage Dendreo":88,"Controle Dendreo":95,"Lecture calendrier Dendreo":95,"Simulation recapitulatif":99,"Recapitulatif":99};
 async function add(name,script,args=[],isWrite=false){
  assertStepFree();const start=progressByName[name]??5;
  emitProgress("sync",start,name);
  const measured=performance.now();let result;
  try{result=await step(script,args,dryRun,chunk=>{if(runOwned()&&/BOUCLE DENDREO date AGATT=/.test(chunk))emitProgress("dendreo",Math.min(94,start+3),name,"Traitement du planning.");},guard);}
  finally{timings.push({phase:"step",name,durationMs:elapsed(measured),ok:result?.ok===true});}
  assertStepFree();const entry={name,...result};results.push(entry);logResult(entry);
  if(!result.ok){let error=new Error(result.message||"Le moteur a echoue.");error.stage=name;error.writeUncertain=isWrite;throw error;}
  emitProgress("sync",start,name,"Etape terminee");return entry;
 }
 async function connect(key,fn){
  assertStepFree();const name="Connexion "+serviceLabel(key);
  emitProgress("preparation",key==="agatt"?5:key==="google"?29:50,name);
  const started=performance.now(),details=[];let attempts=0,retryWaitMs=0,ok=false;
  const measure=async(label,task)=>{const t=performance.now();let succeeded=false;try{const result=await task();succeeded=true;return result;}finally{details.push({name:label,durationMs:elapsed(t),ok:succeeded});}};
  try{for(let attempt=0;;attempt++){
   attempts++;
   try{assertStepFree();await fn(measure);assertStepFree();ok=true;return;}
   catch(error){
    if(!runOwned()||dryRun||attempt>=1||!safety.retryablePreflight(error)){error.stage=name;throw error;}
    emitProgress("preparation",key==="agatt"?5:key==="google"?29:50,name+" temporairement indisponible","Nouvel essai dans 15 secondes.");
    const wait=performance.now();await new Promise(resolve=>setTimeout(resolve,15000));retryWaitMs+=elapsed(wait);
   }
  }}finally{timings.push({phase:"preflight",service:key,name,durationMs:elapsed(started),attempts,retryWaitMs,ok,details});}
 }
 const block=(key,message)=>{if(services[key].status==="pending")services[key]={status:"blocked",message,action:"Corrigez la lecture du planning AGATT puis relancez."};};
 function overall(){
  const affected=[services.agatt,...(useGoogle?[services.google]:[]),...(useDendreo?[services.dendreo]:[]),...(mailEnabled?[services.mail]:[]),...(services.local?[services.local]:[])];
  if(affected.every(v=>["ok","skipped","disabled"].includes(v.status)))return "success";
  const completedDest=(useGoogle&&["ok","partial"].includes(services.google.status))||(useDendreo&&["ok","partial"].includes(services.dendreo.status));
  return completedDest?"partial":"error";
 }
 function profileKey(){
  if(!syncConfig)return "";
  try{const google=useGoogle?rt.readJson("google-calendar.json",{}):{},dendreo=rt.readJson("dendreo-config.json",{});return deployment.synchronizationKey(syncConfig,{calendarId:google.calendarId,monthsAhead:dendreo.monthsAhead,marker:dendreo.marker,label:dendreo.label});}catch{return "";}
 }
 function reportData(){
  const outcome=overall(),summary=summarize(results),failed=Object.entries(services).find(([,s])=>["error","partial","blocked"].includes(s.status));
  const error=failed?{stage:failed[1].stage||serviceLabel(failed[0]),message:failed[1].message||"",date:new Date().toISOString()}:null;
  const conflictOnly=outcome==="partial"&&require("./planning-model").onlyDendreoConflict(services,results.flatMap(r=>r.changes||[]));const message=outcome==="success"?"Synchronisation terminee.":conflictOnly?"Synchronisation terminee avec conflit.":outcome==="partial"?"Synchronisation partielle.":"Synchronisation interrompue.";
  const totalMs=elapsed(runMono),measuredMs=timings.reduce((n,t)=>n+t.durationMs,0);const timing={scope:"throughBrowserCleanupBeforeReportWrite",phases:timings.map(t=>({...t})),measuredMs,unattributedMs:Math.max(0,totalMs-measuredMs)};
  return {syncMode:profile?.syncMode,profileKey:profileKey(),dryRun,time:new Date().toISOString(),version:appVersion,build:appBuild,executable:appExecutable,runId,results,services,mailStatus,status:outcome,ok:outcome==="success",error,message:message+"\n"+serviceText(services),slowest:results.filter(r=>Number.isFinite(r.durationMs)).sort((a,b)=>b.durationMs-a.durationMs)[0]?.name||"",durationMs:totalMs,timing,summary,monthlyStatuses:require("./planning-model").monthStatuses(source),calendar,calendarView:dryRun?null:require("./planning-model").selectCalendarView({dendreo:calendar,google:googleCalendar,source,services,changes:results.flatMap(r=>r.changes||[])})};
 }
 try{
  try{if(require("./update-client").recoveryPending())throw new Error("Restauration requise");operationLock.ensureAvailable(rt.dataPath("update.lock"),"update");}catch(e){if(automaticRun)return {ok:true,skipped:"update",background:true};throw new Error("Mise a jour en cours. Reessayez apres son installation.");}
  const cfg=rt.config();syncConfig=cfg;
  if(!dryRun&&automaticRun&&deployment.automaticSchedule(cfg).autoSyncMode==="manual")return {ok:true,skipped:"manual",background:true};
  profile=deployment.assertReady(cfg);useGoogle=deployment.usesGoogle(profile);useDendreo=deployment.usesDendreo(profile);mailEnabled=deployment.sendsMail(profile);
  services.google={status:useGoogle?"pending":"disabled"};services.dendreo={status:useDendreo?"pending":"disabled"};services.mail={status:mailEnabled?"pending":"disabled"};

  if(!dryRun&&automaticRun){const skipped=deployment.automaticSkipReason(cfg,readLocalReport("last-real-sync.json",readLocalReport("simulation-status.json",{})),Date.now(),profileKey());if(skipped)return {ok:true,skipped,background:true};}
  runId=Date.now()+"-"+Math.random().toString(16).slice(2);
  executionCachePath=rt.dataPath(".assistant-planning-run-"+runId+".json");mailResultPath=rt.dataPath(".assistant-planning-mail-"+runId+".json");progressPath=rt.dataPath("sync-progress.json");
  process.env.SDIS_RUN_ID=runId;process.env.SDIS_RUN_CACHE=executionCachePath;timings.push({phase:"setup",name:"Configuration execution",durationMs:elapsed(setupStart)});
  try{
   await connect("agatt",dryRun?async()=>{rt.verifyBrowser("agatt");if(!/^p\d+$/.test(rt.config().agentId||""))throw new Error("Identifiant AGATT non confirme.");}:preflightAgatt);
   await add("Lecture AGATT","sync.js",["--read-agatt"]);
   source=safety.verifiedSnapshot(require("./sdis-utils").readExecutionSnapshot(),runId);
   if(!Array.isArray(source.observedDates)||!source.observedDates.length||!Array.isArray(source.planning.entries)||source.agentId!==rt.config().agentId)throw new Error("AGATT : snapshot incomplet ou agent different. Aucune destination modifiee.");
   const uncertain=(source.uncertainDates||[]).length,tmj=(source.tmjOnlyDates||[]).length;
   const ignored=tmj?" "+tmj+" journee(s) TMJ ignoree(s), evenements existants conserves.":"";
   services.agatt=uncertain?{status:"partial",tmjIgnored:tmj,message:uncertain+" occupation(s) non confirmees. Les dates incertaines sont conservees."+ignored,action:"Verifiez les occupations signalees dans Historique."}:{status:"ok",tmjIgnored:tmj,message:"Planning verifie."+ignored};
  }catch(error){fail("agatt",error);source=null;block("google","Lecture AGATT non verifiee : aucun changement.");block("dendreo","Lecture AGATT non verifiee : aucun changement.");}
  if(source&&useGoogle){
   try{
    await connect("google",dryRun?async()=>{if(!rt.oauthConfigured()||!rt.hasSecret("google-token"))throw new Error("Google : connexion a preparer.");}:preflightGoogle);
    await add("Lecture avant Google","check-agatt-alerts.js",["before"]);
    await add(label("Simulation Google","Synchronisation Google"),"sync.js",["--google-from-snapshot"],true);
    await add("Controle Google","check-agatt-alerts.js",["after"]);googleCalendar=dryRun?null:require("./sdis-utils").readExecutionSnapshot()?.googleCalendarAfter||null;
    services.google={status:"ok",message:"Agenda verifie."};
   }catch(error){fail("google",error);}
  }
  if(source&&useDendreo){
   try{
    await connect("dendreo",dryRun?async()=>rt.verifyBrowser("dendreo"):preflightDendreo);
    // Real preflight already inspected the exact agenda with its verified dedicated browser.
    // The following fresh agenda read independently verifies the same owner/API before any write.
    if(dryRun)await add("Connexion Dendreo","ensure-dendreo-browser.js");
    await add("Lecture avant Dendreo","check-dendreo-alerts.js",["before"]);dendreoBeforeVerified=true;
    // Create/verify all required slots before suppressing obsolete blocks.
    const ds=await add(label("Simulation Dendreo","Synchronisation Dendreo"),"sync-dendreo.js",[],true);
    if((ds.changes||[]).some(c=>c.operation==="conflict")){
     const conflictError=new Error("Conflits Dendreo : blocs existants conserves, nettoyage reporte.");conflictError.stage="Conflits Dendreo";throw conflictError;
    }
    await add(label("Simulation nettoyage","Nettoyage Dendreo"),"cleanup-dendreo-stale.js",[],true);
    await add("Controle Dendreo","check-dendreo-alerts.js",["after"]);
    calendar=dryRun?null:calendarFromSnapshot(require("./sdis-utils").readExecutionSnapshot());
    services.dendreo={status:"ok",message:"Agenda verifie."};
   }catch(error){fail("dendreo",error);if(!dryRun&&dendreoBeforeVerified){try{await add("Lecture calendrier Dendreo","check-dendreo-alerts.js",["calendar"]);calendar=calendarFromSnapshot(require("./sdis-utils").readExecutionSnapshot());}catch{calendar=null;}}}
  }
  if(mailEnabled){
   try{
    assertStepFree();
    // Use a fresh status, tied to this execution, never the previous mail result.
    rt.writeJson("mail-status.json",{status:"pending",runId,updatedAt:new Date().toISOString()});
    const failed=Object.entries(services).filter(([key,v])=>key!=="mail"&&["error","partial","blocked"].includes(v.status));
    const partial=failed.length>0;
    const payload={ok:!partial,syncMode:profile.syncMode,calendar:dryRun?calendar:require("./planning-model").withConflictGuards(calendar,source,services,results.flatMap(r=>r.changes||[])),calendarView:dryRun?null:require("./planning-model").selectCalendarView({dendreo:calendar,google:googleCalendar,source,services,changes:results.flatMap(r=>r.changes||[])}),durationMs:Date.now()-runStarted,services:{...services},runId,changes:results.flatMap(r=>r.changes||[]),summary:summarize(results),monthlyStatuses:require("./planning-model").monthStatuses(source),
      errorStage:failed.map(([key,v])=>v.stage||serviceLabel(key)).join(" / "),errorMessage:failed.map(([key,v])=>serviceLabel(key)+": "+v.message).join(" / ")};
    fs.writeFileSync(mailResultPath,JSON.stringify(payload),"utf8");
    await add(label("Simulation recapitulatif","Recapitulatif"),"send-combined-alerts.js",["--sync-mail",...(partial?["--error"]:[])]);
    mailStatus=rt.readJson("mail-status.json",{status:"unknown",runId});
    if(mailStatus.runId!==runId)throw new Error("Rapport courriel non confirme pour cette execution.");
    if(mailStatus.status==="sent")services.mail={status:"ok",message:mailStatus.message};
    else if(mailStatus.status==="skipped"&&(dryRun||mailStatus.duplicate===true))services.mail={status:"skipped",message:mailStatus.message};
    else throw new Error(mailStatus.message||"Envoi du courriel non confirme.");
    if(!dryRun&&!partial&&mailStatus.status==="sent")require("./sync-error-mail").reset();
   }catch(error){fail("mail",error);mailStatus={status:"error",message:services.mail.message,runId,updatedAt:new Date().toISOString()};if(safeToFinalize())try{rt.writeJson("mail-status.json",mailStatus);}catch{}}
  }
 }catch(error){
  if(services.agatt.status==="pending"){fail("agatt",error);block("google","Aucune lecture AGATT valide.");block("dendreo","Aucune lecture AGATT valide.");}
  else fail("local",error);
  if(services.mail.status==="pending")services.mail={status:"blocked",message:"Rapport non prepare."};
 }finally{
  for(const kind of automaticBrowsers){if(!safeToFinalize())break;const t=performance.now();let closed=false;try{closed=await require("./browser-manager").closeDedicated(kind)===true;}catch{}finally{timings.push({phase:"browserClose",service:kind,name:"Fermeture navigateur",durationMs:elapsed(t),ok:closed});}}
  automaticBrowsers.clear();
  // Keep the lock until both destinations, mail and local report have finished.
  const persistStart=performance.now();
  if(runId&&!safeToFinalize()){fail("local",new Error("Synchronisation interrompue : verrou non confirme ou enfant actif."));finalReport=reportData();}
  if(runId&&safeToFinalize()){
   let report=reportData();
   try{
    if(!dryRun&&source){const upcoming=source.planning.entries.slice(0,12).map(e=>({date:e.date,code:e.code,start:e.shift?.start,end:e.shift?.end}));rt.writeJson("planning-dashboard.json",{time:report.time,upcoming,monthly:source.monthlyTotals||[],monthlyStatuses:require("./planning-model").monthStatuses(source),window:source.guardWindow||null,uncertainDates:source.uncertainDates||[],tmjOnlyDates:source.tmjOnlyDates||[]});}
    if(dryRun){const previous=readLocalReport("simulation-status.json",{});if(previous.dryRun===false&&!fs.existsSync(rt.dataPath("last-real-sync.json")))rt.writeJson("last-real-sync.json",previous);}rt.writeJson("simulation-status.json",report);if(!dryRun){rt.writeJson("last-real-sync.json",report);saveHistory(report);}
   }catch(error){fail("local",error);report=reportData();try{rt.writeJson("simulation-status.json",report);if(!dryRun)rt.writeJson("last-real-sync.json",report);}catch{}}
   finalReport=report;emitProgress(report.status==="success"?"complete":report.status,100,report.message.split("\n")[0],serviceText(services),{steps:results.length});
  }
  const persistMs=elapsed(persistStart),releaseStart=performance.now();releaseSimulationLock(lock,guard);
  if(!operationLock.workerActive(lock))for(const file of [executionCachePath,mailResultPath])if(file)try{fs.unlinkSync(file);}catch{}
  if(runId)try{fs.appendFileSync(rt.dataPath("assistant-planning.log"),"[TIMING] "+JSON.stringify({durationMs:elapsed(runMono),reportWriteMs:persistMs,lockAndCleanupMs:elapsed(releaseStart),phases:timings.map(t=>({phase:t.phase,service:t.service,name:t.name,durationMs:t.durationMs,retryWaitMs:t.retryWaitMs}))})+"\n","utf8");}catch{}
  executionCachePath="";mailResultPath="";progressPath="";progressMode="test";automaticRun=false;
 }
 const outcomeReport=finalReport||reportData();if(!dryRun)try{require("./support-report").reportSync(outcomeReport);}catch{}return outcomeReport;
}
module.exports={run,calendarFromSnapshot,summarize,extractStepMetrics,extractConfirmedChanges,acquireSimulationLock,releaseSimulationLock};
if(require.main===module){const dryRun=!process.argv.includes("--real");run({dryRun}).then(r=>{process.stdout.write(JSON.stringify(r));if(!r.ok)process.exitCode=1;}).catch(error=>{console.error(dryRun?"Simulation impossible. Vérifiez les connexions dans l'application.":"Synchronisation impossible : "+safeMessage(error&&error.message));process.exitCode=1;});}
