"use strict";
const rt=require("./runtime-config");
const {spawn}=require("child_process");
const path=require("path");
const fs=require("fs");
const operationLock=require("./operation-lock");
const diagnostic=require("./diagnostic-report"); const safety=require("./planning-safety"); const deployment=require("./deployment-profile");
rt.initialize();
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
 if(automaticRun)return; // Le mail de synchronisation existant signale déjà cet échec.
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
  const metric=r.ok===false?{created:0,removed:0,unchanged:0}:(r.metrics||extractStepMetrics(r.stdout));
  const script=String(r.script||"");
  const dendreoStep=!script || /(?:sync-dendreo|cleanup-dendreo-stale)\.js$/i.test(script);
  const unchangedStep=!script || /sync-dendreo\.js$/i.test(script);
  if(dendreoStep)acc.added+=Number(metric.created)||0;
  if(dendreoStep)acc.removed+=Number(metric.removed)||0;
  if(unchangedStep)acc.alreadyUpToDate+=Number(metric.unchanged)||0;
  return acc;
 },{added:0,removed:0,alreadyUpToDate:0});
 const g=results.find(r=>/(?:^|[\\/])sync\.js$/i.test(String(r.script||"")))?.metrics||{}; const googleChanges=results.flatMap(r=>r.changes||[]).filter(c=>c.service==="Google Agenda");return {guardsAnalyzed:Number.isFinite(g.guardsAnalyzed)?g.guardsAnalyzed:(m?Number(m[1]):0),occupationsAnalyzed:Number.isFinite(g.occupationsAnalyzed)?g.occupationsAnalyzed:0,googleAdded:googleChanges.filter(c=>c.operation==="added").length,googleUpdated:googleChanges.filter(c=>c.operation==="updated").length,googleRemoved:googleChanges.filter(c=>c.operation==="removed").length,googleUnchanged:Number(g.unchanged)||0,...totals};
}
// Success counters come only from server confirmations.
// Normalize accents before safeTail(), which keeps only displayed tail lines.
function extractStepMetrics(value){
 const text=String(value||"").normalize("NFD").replace(/[\u0300-\u036f]/g,"").toUpperCase();
 return {
  guardsAnalyzed:(text.match(/AGATT_GUARDS_ANALYZED=(\d+)/)||[])[1]===undefined?null:Number((text.match(/AGATT_GUARDS_ANALYZED=(\d+)/)||[])[1]), occupationsAnalyzed:(text.match(/AGATT_OCCUPATIONS=(\d+)/)||[])[1]===undefined?null:Number((text.match(/AGATT_OCCUPATIONS=(\d+)/)||[])[1]), created:(text.match(/\bVERIFIE\s+CREATE\b/g)||[]).length,
  removed:(text.match(/\bVERIFIE\s+DELETE\b/g)||[]).length,
  unchanged:(text.match(/\bNOTHING\b/g)||[]).length
 };
}
function extractConfirmedChanges(value,script,dryRun=false){
 if(dryRun)return [];
 const name=String(script||"");const lines=String(value||"").split(/\r?\n/);const changes=[];
 const norm=line=>String(line||"").normalize("NFD").replace(/[\u0300-\u036f]/g,"").toUpperCase().trim();
for(const raw of lines){const line=norm(raw);let m;
   if(/(?:^|[\\/])sync\-dendreo\.js$/i.test(name)){m=line.match(/\bVERIFIE\s+(CREATE|DELETE)\b.*?DATE=(\d{4})-(\d{2})-(\d{2})/);if(m)changes.push({service:"Dendreo",operation:m[1]==='CREATE'?"added":"removed",date:m[2]+"-"+m[3]+"-"+m[4]});m=line.match(/\bCONFLIT\s+DENDREO\b.*?DATE=(\d{4})-(\d{2})-(\d{2})/);if(m)changes.push({service:"Dendreo",operation:"conflict",date:m[1]+"-"+m[2]+"-"+m[3]});}
  else if(/(?:^|[\\/])cleanup\-dendreo\-stale\.js$/i.test(name)){m=line.match(/\bVERIFIE\s+DELETE\b.*?DATE=(\d{4})-(\d{2})-(\d{2})/);if(m)changes.push({service:"Dendreo",operation:"removed",date:m[1]+"-"+m[2]+"-"+m[3]});}
  else if(/(?:^|[\\/])sync\.js$/i.test(name)){m=line.match(/^CREE\s*:\s*(\S+)(?:\s+(.*))?$/);if(m)changes.push({service:"Google Agenda",operation:"added",id:m[1],date:dateFromAgattId(m[1]),label:String(m[2]||"").trim()});m=line.match(/^MIS\s+A\s+JOUR\s*:\s*(\S+)(?:\s+(.*))?$/);if(m)changes.push({service:"Google Agenda",operation:"updated",id:m[1],date:dateFromAgattId(m[1]),label:String(m[2]||"").trim()});m=line.match(/^SUPPRIME\s*:\s*(\S+)(?:\s+(.*))?$/);if(m)changes.push({service:"Google Agenda",operation:"removed",id:m[1],date:dateFromAgattId(m[1]),label:String(m[2]||"").trim()});m=line.match(/(?:AGATT OCCUPATION NON VERIFIEE|GOOGLE EVENEMENT CONSERVE)\s+DATE=(\d{4})(\d{2})(\d{2})/);if(m)changes.push({service:line.startsWith("AGATT")?"AGATT":"Google Agenda",operation:"review",date:m[1]+"-"+m[2]+"-"+m[3]});}
 }
 return changes.filter(x=>x.date);
}
function dateFromAgattId(id){const m=String(id||"").match(/_(\d{4})(\d{2})(\d{2})(?:_|$)/);return m?m[1]+"-"+m[2]+"-"+m[3]:"";}
function buildLabel(){const d=new Date(appBuild);return Number.isNaN(d.getTime())?appBuild:new Intl.DateTimeFormat("fr-FR",{dateStyle:"short",timeStyle:"short",timeZone:"Europe/Paris"}).format(d);}
function diagnosticHeader(){return ["Assistant Planning — diagnostic sécurisé",`Mode : ${activeMode}`,`Version : ${appVersion}`,`Build : ${buildLabel()}`,`Exécutable : ${appExecutable}`,new Date().toISOString()];}
function safeMessage(value){
 const raw=String(value||"Erreur inconnue.");
 if(raw.includes("DENDREO_LOGIN_REQUIRED"))return "Connexion Dendreo requise.";
 return raw
  .replace(/(?:access[_ -]?token|refresh[_ -]?token|client[_ -]?secret|password|cookie|bearer|authorization code|code_verifier|eyJ[a-z0-9_-]{10,})[^\s]*/ig,"[donnée masquée]")
  .slice(0,500);
}
function acquireSimulationLock(lock){
 const created=operationLock.create(lock,"sync");
 return created.fd;
}
function releaseSimulationLock(lock,fd){
 try{if(fd!==undefined)fs.closeSync(fd);}catch{}
 operationLock.release(lock);
}
function safeTail(value){
 return String(value||"").split(/\r?\n/).map(x=>x.trim()).filter(Boolean).slice(-12).map(safeMessage).join(" | ").slice(-2000);
}
async function preflightReal(profile){
 if(deployment.usesGoogle(profile)){const googleStatus=await require("./google-oauth-v2").status();
 if(!googleStatus.connected)throw new Error(googleStatus.temporary?"Connexion Google : service temporairement inaccessible.":"Connexion Google : reconnexion nécessaire.");
 } const manager=require("./browser-manager");
 let agattStatus=await manager.status("agatt"); if(agattStatus.reason==="wrong_agent")throw new Error("AGATT : un autre agent est affiche, rouvrir votre planning personnel.");
 if(!agattStatus.connected||agattStatus.available===false){try{if(automaticRun&&agattStatus.available===false)automaticBrowsers.add("agatt");await manager.open("agatt",{background:true});}catch(error){throw new Error("AGATT : reconnexion nécessaire.");}}
 agattStatus=await manager.status("agatt"); if(agattStatus.reason==="wrong_agent")throw new Error("AGATT : un autre agent est affiche.");
 if(!agattStatus.connected&&agattStatus.reason==="temporary_error")throw new Error("AGATT : service temporairement indisponible."); if(!agattStatus.connected){await manager.reconnectAgatt();agattStatus=await manager.status("agatt");} if(!agattStatus.connected&&agattStatus.reason==="temporary_error")throw new Error("AGATT : service temporairement indisponible.");
 if(!agattStatus.connected)throw new Error("Connexion AGATT : planning non connecté.");
 try{await manager.inspect("agatt");}catch(error){throw new Error("AGATT : reconnexion nécessaire.");}
 if(!deployment.usesDendreo(profile))return; let dendreoStatus=await manager.status("dendreo"); if(dendreoStatus.reason==="wrong_agenda")throw new Error("Dendreo : agenda different, ouvrir votre compte personnel.");
 if(!dendreoStatus.connected||dendreoStatus.available===false){try{if(automaticRun&&dendreoStatus.available===false)automaticBrowsers.add("dendreo");await manager.open("dendreo",{background:true});}catch(error){throw new Error("Dendreo : reconnexion nécessaire.");}}
 dendreoStatus=await manager.status("dendreo");
 if(!dendreoStatus.connected&&["api_unavailable","temporary_error"].includes(dendreoStatus.reason))throw new Error("Dendreo : service temporairement indisponible."); if(!dendreoStatus.connected&&dendreoStatus.reconnect&&!dendreoStatus.temporary&&rt.hasSecret("dendreo-login")){
  if(await manager.reconnectDendreo(dendreoStatus.reason))dendreoStatus=await manager.status("dendreo");
 }
 if(dendreoStatus.reason==="wrong_agenda")throw new Error("Dendreo : agenda different."); if(!dendreoStatus.connected)throw new Error("Connexion Dendreo : extranet non authentifié."); await manager.inspect("dendreo");
}
async function step(script,args=[],dryRun=true,onChunk=null){
 return new Promise(resolve=>{
  const startedAt=Date.now();
  const modeArg=dryRun?"--dry-run":"--real";
  const child=spawn(path.join(rt.root,"runtime","node","node.exe"),
   [path.join(rt.root,script),...args,modeArg],{
    cwd:rt.dataDir,windowsHide:true,stdio:["ignore","pipe","pipe"],
    env:{...process.env,SDIS_COMBINED_MAIL:"1",SDIS_RUN_ID:process.env.SDIS_RUN_ID||"",SDIS_RUN_CACHE:executionCachePath,SDIS_RUN_MAIL:mailResultPath}});
  // Ne pas écrire les sorties des API (potentiellement sensibles) dans les journaux.
  let stdout="",stderr="",metricBuffer="",changeBuffer="",metrics={created:0,removed:0,unchanged:0},changes=[];child.stdout.setEncoding("utf8");child.stderr.setEncoding("utf8");
  child.stdout.on("data",chunk=>{const value=String(chunk);metricBuffer+=value;const lines=metricBuffer.split(/\r?\n/);metricBuffer=lines.pop()||"";const part=extractStepMetrics(lines.join("\n"));if(part.guardsAnalyzed!==null)metrics.guardsAnalyzed=part.guardsAnalyzed;if(part.occupationsAnalyzed!==null)metrics.occupationsAnalyzed=part.occupationsAnalyzed;metrics.created+=part.created;metrics.removed+=part.removed;metrics.unchanged+=part.unchanged;changeBuffer+=value;const changeLines=changeBuffer.split(/\r?\n/);changeBuffer=changeLines.pop()||"";changes.push(...extractConfirmedChanges(changeLines.join("\n"),script,dryRun));stdout=(stdout+value).slice(-16000);if(onChunk)try{onChunk(value);}catch{}});
  child.stderr.on("data",chunk=>{stderr=(stderr+chunk).slice(-16000);});
  let timedOut=false;const timer=setTimeout(()=>{timedOut=true;child.kill();},240000);
  child.on("error",error=>{clearTimeout(timer);resolve({ok:false,message:safeMessage(error.message),code:null,durationMs:Date.now()-startedAt,script,args});});
  child.on("close",code=>{clearTimeout(timer);const tailMetrics=extractStepMetrics(metricBuffer);if(tailMetrics.guardsAnalyzed!==null)metrics.guardsAnalyzed=tailMetrics.guardsAnalyzed;if(tailMetrics.occupationsAnalyzed!==null)metrics.occupationsAnalyzed=tailMetrics.occupationsAnalyzed;metrics.created+=tailMetrics.created;metrics.removed+=tailMetrics.removed;metrics.unchanged+=tailMetrics.unchanged;changes.push(...extractConfirmedChanges(changeBuffer,script,dryRun));const err=safeTail(stderr),out=safeTail(stdout);resolve({ok:code===0&&!timedOut,message:timedOut?"D\u00E9lai d\u00E9pass\u00E9.":(code===0?"OK":(err||out||"Le moteur a \u00E9chou\u00E9.")),code,stderr:err,stdout:out,metrics,changes,durationMs:Date.now()-startedAt,script,args});});
 });
}
function saveHistory(report){
 try{const prior=rt.readJson("sync-history.json",[]); const record={time:report.time,ok:report.ok===true,durationMs:report.durationMs,summary:report.summary||{},changes:(report.results||[]).flatMap(r=>r.changes||[]).map(c=>({service:c.service,operation:c.operation,date:c.date})).slice(0,150),error:report.error?.stage||null};
 rt.writeJson("sync-history.json",[record,...(Array.isArray(prior)?prior:[])].slice(0,30));}catch{}
}
function calendarFromSnapshot(snapshot, today=new Date()){
 const date=new Date(today.getFullYear(),today.getMonth(),today.getDate());
 const iso=d=>`${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,"0")}-${String(d.getDate()).padStart(2,"0")}`;
 const from=iso(date),source=snapshot?.calendarAfter;
 if(!source||source.from!==from||!Array.isArray(source.events))return null;
 date.setDate(date.getDate()+27);const to=iso(date);
 const events=source.events.map(e=>({...e,dates:Array.isArray(e.dates)?e.dates.filter(d=>d>=from&&d<=to):[]})).filter(e=>e.dates.length);
 return {ok:true,from,to,events:events.map(e=>({id:e.id,dates:e.dates,text:e.text,startTime:e.startTime,endTime:e.endTime,indispo:e.indispo,botOwned:e.botOwned}))};
}
async function run(options={}){
 const runStarted=Date.now(); const dryRun=options.dryRun!==false; let profile,useGoogle=false,useDendreo=false,mailEnabled=false;
 activeMode=dryRun?"TEST":"SYNCHRONISATION RÉELLE";
 progressMode=dryRun?"test":"sync";
 const lock=rt.dataPath("sync.lock");let fd;
 const results=[];
  fd=acquireSimulationLock(lock);
 automaticRun=options.background===true;
 try{ const cfg=rt.config();if(!dryRun&&automaticRun&&deployment.automaticSchedule(cfg).autoSyncMode==="manual")return {ok:true,skipped:"manual",background:true};profile=deployment.assertReady(cfg);useGoogle=deployment.usesGoogle(profile);useDendreo=deployment.usesDendreo(profile);mailEnabled=deployment.sendsMail(profile);
  // Une mise à jour remplace les fichiers programme : aucune synchronisation
  // ne doit démarrer pendant cette courte fenêtre.
   const updateLock=rt.dataPath("update.lock");
   try{operationLock.ensureAvailable(updateLock,"update",{logFile:rt.dataPath("assistant-planning.log")});}catch(e){throw new Error("Mise à jour en cours.");}
  if(!dryRun&&automaticRun){const skipped=deployment.automaticSkipReason(profile,rt.readJson("simulation-status.json",{}));if(skipped)return {ok:true,skipped,background:true};} const runId=`${Date.now()}-${Math.random().toString(16).slice(2)}`;
  executionCachePath=rt.dataPath(`.assistant-planning-run-${runId}.json`);
  mailResultPath=rt.dataPath(`.assistant-planning-mail-${runId}.json`);
  progressPath=rt.dataPath("sync-progress.json");
  emitProgress("preparation",5,"Préparation de la synchronisation","Vérification des connexions…");
  process.env.SDIS_RUN_ID=runId;
  process.env.SDIS_RUN_CACHE=executionCachePath;
  try{fs.unlinkSync(executionCachePath);}catch{}
  if(dryRun){rt.verifyBrowser("agatt");if(useDendreo)rt.verifyBrowser("dendreo");if(!/^p\d+$/.test(rt.config().agentId||""))throw new Error("Identifiant AGATT non confirmé.");}
  if(useGoogle&&(!rt.oauthConfigured()||!rt.hasSecret("google-token")))throw new Error("Connexion Google à préparer.");
  if(!dryRun){for(let attempt=0;;attempt++){try{await preflightReal(profile);break;}catch(error){if(attempt>=1||!safety.retryablePreflight(error))throw error;emitProgress("preparation",5,"Connexion temporairement indisponible","Nouvel essai dans 15 secondes."); await new Promise(resolve=>setTimeout(resolve,15000));}}}
  function writeDiagnostic(){
   try{for(const r of results){const module=String(r.name||"SYNC").replace(/[^A-Za-z0-9À-ÿ _-]/g,"").slice(0,40);const result=r.ok?"OK":"ERREUR";const message=safeMessage(r.ok?(r.message||"étape terminée"):(r.message||"étape échouée"));fs.appendFileSync(rt.dataPath("assistant-planning.log"),`[${new Date().toLocaleTimeString("fr-FR")}] [${module.toUpperCase()}] ${result} - ${message}\n`,"utf8");}}
   catch{}
  }
  const label=(testName,realName)=>dryRun?testName:realName;
   const progressByName={"Connexion AGATT":5,"Lecture avant AGATT":22,"Simulation Google":40,"Synchronisation Google":40,"Contrôle AGATT":46,"Connexion Dendreo":52,"Lecture avant Dendreo":60,"Simulation nettoyage":68,"Nettoyage Dendreo":68,"Simulation Dendreo":88,"Synchronisation Dendreo":88,"Contrôle Dendreo":95,"Simulation récapitulatif":99,"Récapitulatif":99};let dendreoGuards=0;
   async function add(name,script,args=[]){const start=progressByName[name]??0;emitProgress(name.toLowerCase().includes("google")?"google":name.toLowerCase().includes("dendreo")?"dendreo":"agatt",start,name);const result=await step(script,args,dryRun,chunk=>{for(const line of String(chunk).split(/\r?\n/)){if(/BOUCLE DENDREO date AGATT=/.test(line)){dendreoGuards++;emitProgress("dendreo",Math.min(92,68+dendreoGuards*2),"Dendreo — traitement des gardes",line.trim(),{dendreoGuards});}}});const entry={name,...result};results.push(entry);writeDiagnostic();if(!result.ok){emitProgress("error",start,name,"Erreur : "+safeMessage(result.message));throw new Error(`${name} : erreur code ${result.code===null?"inconnu":result.code} — ${result.message}`);}emitProgress(name.toLowerCase().includes("dendreo")?"dendreo":name.toLowerCase().includes("google")?"google":"agatt",start,name,"Etape terminee");return true;}
  if(useGoogle)await add("Lecture avant AGATT","check-agatt-alerts.js",["before"]);
  const agatt=await add(useGoogle?label("Simulation Google","Synchronisation Google"):"Lecture AGATT","sync.js");
  if(agatt&&useGoogle)await add("Contrôle AGATT","check-agatt-alerts.js",["after"]);
  const dendreo=useDendreo?await add("Connexion Dendreo","ensure-dendreo-browser.js"):true;
  if(agatt&&dendreo&&useDendreo){
   await add("Lecture avant Dendreo","check-dendreo-alerts.js",["before"]);
   await add(label("Simulation nettoyage","Nettoyage Dendreo"),"cleanup-dendreo-stale.js");
   await add(label("Simulation Dendreo","Synchronisation Dendreo"),"sync-dendreo.js");
   await add("Contrôle Dendreo","check-dendreo-alerts.js",["after"]);
  }
  const calendar=dryRun||!useDendreo?null:calendarFromSnapshot(require("./sdis-utils").readExecutionSnapshot());
  const mailPayload={ok:true,calendar,durationMs:Date.now()-runStarted,changes:results.flatMap(r=>r.changes||[]),summary:summarize(results)};if(mailEnabled)try{fs.writeFileSync(mailResultPath,JSON.stringify(mailPayload),"utf8");}catch{}
   if(mailEnabled)await add(label("Simulation r\u00E9capitulatif","R\u00E9capitulatif"),"send-combined-alerts.js",["--sync-mail"]);
   let mailStatus=mailEnabled?{status:"unknown",message:"Mail non envoye."}:{status:"disabled",message:"Aucun mail de rapport prevu dans ce mode."};if(mailEnabled)try{mailStatus=rt.readJson("mail-status.json",mailStatus);}catch{}
   const mailResult=results[results.length-1];if(mailResult&&mailResult.name===label("Simulation r\u00E9capitulatif","R\u00E9capitulatif")){mailResult.mailStatus=mailStatus.status;mailResult.message=mailStatus.message||mailResult.message;}
   writeDiagnostic();
   const report={syncMode:profile.syncMode,dryRun,time:new Date().toISOString(),version:appVersion,build:appBuild,executable:appExecutable,results,mailStatus,slowest:results.filter(r=>Number.isFinite(r.durationMs)).sort((a,b)=>b.durationMs-a.durationMs)[0]?.name||"",ok:agatt&&dendreo&&results.every(r=>r.ok),durationMs:Date.now()-runStarted,summary:summarize(results)};
   emitProgress("complete",100,"Synchronisation terminée",`${(report.durationMs/1000).toFixed(1)} s`,{steps:results.length});
   rt.writeJson("simulation-status.json",report); if(!dryRun){saveHistory(report); const source=require("./sdis-utils").readExecutionSnapshot(); const upcoming=(source?.planning?.entries||[]).slice(0,12).map(e=>({date:e.date,code:e.code,start:e.shift?.start,end:e.shift?.end})); rt.writeJson("planning-dashboard.json",{time:report.time,upcoming,monthly:source?.monthlyTotals||[],window:source?.guardWindow||null,uncertainDates:source?.uncertainDates||[]});} writeDiagnostic();
   if(!dryRun&&report.ok&&mailEnabled)require("./sync-error-mail").reset();
   return {...report,calendar};
 }catch(error){
  // Cet échec est déjà pris en charge par send-combined-alerts : aucun diagnostic mail supplémentaire.
  results.push({name:"Préparation",ok:false,message:safeMessage(error.message),code:error.code||null});
  const failed=results.find(r=>r.ok===false)||results[results.length-1]||{};
  let lastProgress=null;try{lastProgress=progressPath?rt.readJson("sync-progress.json",null):null;}catch{}
  const percent=lastProgress&&Number.isFinite(Number(lastProgress.percent))?Number(lastProgress.percent):0;
  try{emitProgress("error",percent,"Synchronisation interrompue",safeMessage(failed.message||error.message),{error:true});}catch{}
  try{rt.writeJson("simulation-status.json",{dryRun,time:new Date().toISOString(),version:appVersion,build:appBuild,executable:appExecutable,ok:false,status:"error",error:{stage:String(failed.name||"Préparation"),message:safeMessage(failed.message||error.message),code:failed.code??null,date:new Date().toISOString(),percent},results,mailStatus:null,durationMs:Date.now()-runStarted});}catch{}
  if(!dryRun)try{saveHistory(rt.readJson("simulation-status.json",{}));}catch{}; if(mailResultPath&&!dryRun&&mailEnabled){try{fs.writeFileSync(mailResultPath,JSON.stringify({ok:false,errorStage:String(failed.name||"Preparation"),errorMessage:safeMessage(failed.message||error.message),changes:[],durationMs:Date.now()-runStarted}),"utf8");await step("send-combined-alerts.js",["--sync-mail","--error"],false);}catch{}}
  try{fs.appendFileSync(rt.dataPath("assistant-planning.log"),[...diagnosticHeader(),...results.map(r=>`${r.name} : ${r.ok?"OK":"ERREUR"}${r.code===null?"":" (code "+r.code+")"}${r.durationMs==null?"":" | durée="+r.durationMs+" ms"}${r.ok?"":" — "+r.message+" | script="+r.script+" | args="+JSON.stringify(r.args||[])+" | stderr="+(r.stderr||"")+" | stdout="+(r.stdout||"")}`)].join("\n")+"\n","utf8");}catch{}
  throw error;
 }finally{
  for(const kind of automaticBrowsers){try{await require("./browser-manager").closeDedicated(kind);}catch{}}
  automaticBrowsers.clear();automaticRun=false;
   releaseSimulationLock(lock,fd);
  if(executionCachePath){try{fs.unlinkSync(executionCachePath);}catch{} }
  executionCachePath="";mailResultPath="";progressPath="";
   progressMode="test";
 }
}
module.exports={run,calendarFromSnapshot,summarize,extractStepMetrics,extractConfirmedChanges,acquireSimulationLock,releaseSimulationLock};
if(require.main===module){const dryRun=!process.argv.includes("--real");run({dryRun}).then(r=>{process.stdout.write(JSON.stringify(r));if(!r.ok)process.exitCode=1;}).catch(error=>{console.error(dryRun?"Simulation impossible. Vérifiez les connexions dans l'application.":"Synchronisation impossible : "+safeMessage(error&&error.message));process.exitCode=1;});}
