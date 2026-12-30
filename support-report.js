"use strict";
// Only fixed, reviewed labels may leave the computer. Never serialize the raw report.
const crypto=require("node:crypto");
const NOTICE_VERSION=1;
const SERVICE_LABELS=Object.freeze({agatt:"AGATT",google:"Google Agenda",dendreo:"Dendreo",mail:"Courriel",local:"Application"});
const STAGES=Object.freeze({
 "Connexion AGATT":"connection","Lecture AGATT":"read",
 "Connexion Google Agenda":"connection","Connexion Google":"connection","Lecture avant Google":"read","Synchronisation Google":"sync","Controle Google":"verify",
 "Connexion Dendreo":"connection","Lecture avant Dendreo":"read","Synchronisation Dendreo":"sync","Nettoyage Dendreo":"cleanup","Controle Dendreo":"verify","Lecture calendrier Dendreo":"calendar","Conflits Dendreo":"conflict","Recapitulatif":"mail"
});
const MODES=new Set(["google-only","dendreo-only","google-dendreo"]);
const CODES=new Set(["connection","timeout","network","server","access","parse","verification","unexpected","crash","update","update-integrity","update-health","update-recovery","update-storage"]);
const PHASES=new Set(["connection","read","sync","verify","cleanup","calendar","mail","unknown","crash","update"]);
function email(value){
 if(typeof value!=="string")return "";const s=value.trim();
 return s.length<=254&&/^[A-Za-z0-9.!#$%&'*+/=?^_{}~-]+@[A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)+$/.test(s)?s:"";
}
function preferences(cfg={}){
 const enabled=cfg.supportReports===true&&cfg.supportNoticeVersion===NOTICE_VERSION&&typeof cfg.supportConsentId==="string"&&/^[a-f0-9]{32}$/.test(cfg.supportConsentId);
 return {supportReports:enabled,supportContact:enabled?email(cfg.supportContact):""};
}
function fromSettings(req={},old={}){
 if(!Object.hasOwn(req,"supportReports"))return {};
 if(typeof req.supportReports!=="boolean")throw Error("Choix de confidentialité non valide.");
 if(req.supportReports!==true)return {supportReports:false,supportNoticeVersion:NOTICE_VERSION,supportContact:"",supportConsentId:""};
 const raw=typeof req.supportContact==="string"?req.supportContact.trim():"";
 if(raw&&!email(raw))throw Error("Adresse de contact non valide.");
 const contact=email(raw),previous=preferences(old);return {supportReports:true,supportNoticeVersion:NOTICE_VERSION,supportContact:contact,supportConsentId:previous.supportReports&&previous.supportContact===contact?old.supportConsentId:crypto.randomBytes(16).toString("hex")};
}
function codeFor(message){
 const m=String(message||"").toLowerCase();
 if(/reconnexion n[ée]cessaire|autorisation gmail requise|fen[êe]tre.*ferm|annul[ée]e|aucun compte google|synchronisation en cours|mise [àa] jour en cours|connexion [àa] v[ée]rifier|identifiants.*(?:invalid|absen)|mot de passe|captcha|double authentification/.test(m))return "";
 if(/conflits? dendreo|conflit de planning|cr[ée]neau existant|indisponibilit[ée] ne peut [êe]tre saisie/.test(m))return "";
 if(/timed?\s*out|timeout|d[ée]lai d[ée]pass[ée]/.test(m))return "timeout";
 if(/econnreset|enotfound|econnrefused|network|r[ée]seau|fetch failed|hors ligne/.test(m))return "network";
 if(/http\s*5\d\d|serveur.*indisponible/.test(m))return "server";
 if(/http\s*(?:401|403)|access denied|acc[èe]s refus[ée]/.test(m))return "access";
 if(/json|parse|format.*(?:invalide|inconnu)|structure.*(?:invalide|inconnue)/.test(m))return "parse";
 if(/non confirm[ée]|v[ée]rification|incoh[ée]ren/.test(m))return "verification";
 return "unexpected";
}
function version(v){return typeof v==="string"&&/^\d{1,4}\.\d{1,4}\.\d{1,5}$/.test(v)?v:"unknown";}
function makeEvent(service,phase,code,mode,v,now=Date.now()){
 if(!Object.hasOwn(SERVICE_LABELS,service)||!PHASES.has(phase)||!CODES.has(code))return null;
 return {schema:1,eventId:crypto.randomUUID().replace(/-/g,""),time:new Date(now).toISOString(),version:version(v),mode:MODES.has(mode)?mode:"unknown",service,phase,code};
}
function syncEvents(report,now=Date.now()){
 if(!report||report.dryRun!==false||report.skipped||!["partial","error"].includes(report.status))return [];
 const rows=[];
 for(const service of Object.keys(SERVICE_LABELS)){
  const s=report.services?.[service];if(!s||!["error","partial"].includes(s.status))continue;
  const phase=Object.hasOwn(STAGES,s.stage)?STAGES[s.stage]:"unknown";if(phase==="conflict")continue;
  const code=codeFor(s.message);if(!code)continue;
  const event=makeEvent(service,phase,code,report.syncMode,report.version,now);if(event)rows.push(event);
 }
 return rows;
}
function validateEvent(row){
 if(!row||row.schema!==1||typeof row.eventId!=="string"||! /^[a-f0-9]{32}$/.test(row.eventId)||typeof row.time!=="string"||!Number.isFinite(Date.parse(row.time))||version(row.version)!==row.version||!Object.hasOwn(SERVICE_LABELS,row.service)||!PHASES.has(row.phase)||!CODES.has(row.code)||!(MODES.has(row.mode)||row.mode==="unknown"))return null;
 // Rebuild after loading the local spool: a contaminated or edited file cannot add fields.
 return {schema:1,eventId:row.eventId,time:new Date(row.time).toISOString(),version:row.version,mode:row.mode,service:row.service,phase:row.phase,code:row.code};
}
function fingerprint(row){return [row.version,row.service,row.phase,row.code].join("|");}
const MAX_QUEUE=24,TTL=7*86400000,REPEAT=24*3600000,RETRY=15*60000;
// A DSN is an ingestion key, not an account credential. The EU ingestion host is
// the only permitted destination; no user input, generic relay or redirects.
function sentryDestination(value){
 try{
  if(typeof value!=="string"||!value)return null;const u=new URL(value);
  if(u.protocol!=="https:"||!/^o\d+\.ingest\.de\.sentry\.io$/.test(u.hostname)||!/^[a-f0-9]{32}$/i.test(u.username)||u.password||u.port||u.search||u.hash||!/^\/\d{1,20}$/.test(u.pathname))return null;
  return {dsn:u.href,endpoint:"https://"+u.hostname+"/api"+u.pathname+"/envelope/"};
 }catch{return null;}
}
function envelope(row,destination,contact=""){
 const event=validateEvent(row);if(!event||!destination||!sentryDestination(destination.dsn))throw Error("Rapport non valide.");
 const safeContact=email(contact);const body={event_id:event.eventId,timestamp:event.time,platform:"other",level:"error",release:"assistant-planning@"+event.version,environment:"production",message:"Assistant Planning | "+SERVICE_LABELS[event.service]+" | "+event.phase+" | "+event.code,tags:{service:event.service,phase:event.phase,code:event.code,mode:event.mode},fingerprint:[event.service,event.phase,event.code],user:{ip_address:null}};
 if(safeContact)body.user.email=safeContact;
 const content=JSON.stringify(body);return Buffer.from(JSON.stringify({event_id:event.eventId,dsn:destination.dsn,sent_at:new Date().toISOString()})+"\n"+JSON.stringify({type:"event",length:Buffer.byteLength(content)})+"\n"+content+"\n","utf8");
}
function cleanQueue(raw,now=Date.now()){
 const pending=[];const recent={};
 for(const item of Array.isArray(raw?.pending)?raw.pending:[]){
  const event=validateEvent(item?.event),time=Date.parse(event?.time||"");
  if(!event||time>now+60000||now-time>TTL||!Number.isInteger(item.attempts)||item.attempts<0||item.attempts>=3||!Number.isFinite(item.next)||item.next<0||item.next>now+TTL)continue;
  if(!pending.some(p=>fingerprint(p.event)===fingerprint(event)))pending.push({event,attempts:item.attempts,next:item.next});
 }
 for(const [key,at] of Object.entries(raw?.recent&&typeof raw.recent==="object"?raw.recent:{})){
  if(typeof key==="string"&&/^[0-9a-f]{64}$/.test(key)&&Number.isFinite(at)&&at<=now&&now-at<REPEAT)recent[key]=at;
 }
 return {pending:pending.slice(-MAX_QUEUE),recent};
}
function hashKey(event){return crypto.createHash("sha256").update(fingerprint(event)).digest("hex");}
function addEvents(raw,events,now=Date.now()){
 const state=cleanQueue(raw,now);
 for(const value of events){const event=validateEvent(value);if(!event||now-Date.parse(event.time)>TTL||Date.parse(event.time)>now+60000)continue;
  if(state.recent[hashKey(event)]!==undefined||state.pending.some(p=>fingerprint(p.event)===fingerprint(event)))continue;
  if(state.pending.length>=MAX_QUEUE)break;state.pending.push({event,attempts:0,next:now});
 }
 return state;
}
function current(rt){try{
 const stored=rt.readJson("colleague-config.json",{}),cfg=preferences(stored);
 const destination=sentryDestination(rt.readProgramJson("diagnostic-config.json",{}).sentryDsn);
 return {cfg,destination,scope:stored.supportConsentId,enabled:cfg.supportReports&&!!destination};
 }catch{return {enabled:false};}}
function withData(rt,fn){
 const locks=require("./operation-lock"),fs=require("node:fs"),file=rt.dataPath("support-data.lock");let guard;
 try{guard=locks.create(file,"support-data");return fn();}catch{return undefined;}
 finally{if(guard){try{fs.closeSync(guard.fd);}catch{}try{locks.release(file,guard);}catch{}}}
}
function persist(rt,state,scope=""){rt.writeJson("support-queue.json",{...state,scope});}
function clearQueue(){
 try{const rt=require("./runtime-config");if(require("node:fs").existsSync(rt.dataPath("support-queue.json")))withData(rt,()=>persist(rt,{pending:[],recent:{}}));}catch{}
}
function enqueue(events){
 // Test checkouts MUST NEVER use a real endpoint or launch a transport.
 if(process.env.SDIS_COLLEAGUES_TEST_DIR)return false;
 try{
  const rt=require("./runtime-config");if(!current(rt).enabled)return false;
  const hasPending=withData(rt,()=>{const live=current(rt);if(!live.enabled)return false;const raw=rt.readJson("support-queue.json",{}),next=addEvents(raw.scope===live.scope?raw:{},events);if(next.pending.length||raw.pending?.length)persist(rt,next,live.scope);return next.pending.length>0;});
  if(!hasPending)return false;
  const child=require("node:child_process").spawn(process.execPath,[__filename,"--deliver"],{windowsHide:true,detached:true,stdio:"ignore"});child.on("error",()=>{});child.unref();return true;
 }catch{return false;}
}
function reportSync(report){try{if(report?.dryRun!==false||report.skipped)return false;return enqueue(syncEvents(report));}catch{return false;}}
function reportCrash(mode,v,phase="crash"){try{return enqueue([makeEvent("local",phase,phase==="update"?"update":"crash",mode,v)]);}catch{return false;}}
function updateEvent(status,mode,v){
 if(!status||typeof status.error!=="string")return null;
 const mapping={PACKAGE_INTEGRITY:"update-integrity",PACKAGE_PATH:"update-integrity",PACKAGE_TOO_LARGE:"update-integrity",PACKAGE_INCOMPLETE:"update-integrity",VERSION_MISMATCH:"update-integrity",MANIFEST_INVALID:"update-integrity",HEALTH_TIMEOUT:"update-health",HEALTH_FAILED:"update-health",RECOVERY_REQUIRED:"update-recovery",FULL_FALLBACK_FAILED:"update",UPDATE_FAILED:"update",DISK_SPACE:"update-storage",PACKAGE_PATH_TOO_LONG:"update-storage"};
 if(!Object.hasOwn(mapping,status.error))return null;
 const event=makeEvent("local","update",mapping[status.error],mode,version(status.version)!=="unknown"?status.version:v);
 if(event&&typeof status.updatedAt==="string"&&Date.parse(status.updatedAt)>Date.now()-TTL&&Date.parse(status.updatedAt)<=Date.now()+60000)event.time=new Date(status.updatedAt).toISOString();else return null;
 return event;
}
function reportUpdateStatus(){
 try{
  if(process.env.SDIS_COLLEAGUES_TEST_DIR)return false;const rt=require("./runtime-config");if(!current(rt).enabled)return false;
  const event=updateEvent(rt.readJson("update-progress.json",null),rt.readJson("colleague-config.json",{}).syncMode,rt.readProgramJson("app-version.json",{}).version);
  return enqueue(event?[event]:[]);
 }catch{return false;}
}
function sendEnvelope(destination,bytes){
 return new Promise(resolve=>{
  let settled=false,timer,req;const done=(status)=>{if(settled)return;settled=true;clearTimeout(timer);resolve(status);};
  try{
   req=require("node:https").request(destination.endpoint,{method:"POST",headers:{"Content-Type":"application/x-sentry-envelope","Content-Length":bytes.length,"User-Agent":"Assistant-Planning/1"}},res=>{res.on("error",()=>{});done(res.statusCode>=200&&res.statusCode<300?"accepted":res.statusCode===429?"rate-limited":res.statusCode>=500?"retry":"reject");res.destroy();});
   req.on("error",()=>done("retry"));timer=setTimeout(()=>{req.destroy();done("retry");},4500);req.end(bytes);
  }catch{done("retry");}
 });
}
async function deliver(rt,transport=sendEnvelope,now=()=>Date.now()){
 const locks=require("./operation-lock"),fs=require("node:fs"),file=rt.dataPath("support-send.lock");let owner;
 try{
  if(!current(rt).enabled)return {sent:0,disabled:true};
  owner=locks.create(file,"support-send");let sent=0;
  for(let n=0;n<3;n++){
   const sel=withData(rt,()=>{const live=current(rt);if(!live.enabled)return null;const raw=rt.readJson("support-queue.json",{}),state=cleanQueue(raw.scope===live.scope?raw:{},now());persist(rt,state,live.scope);const pending=state.pending.find(p=>p.next<=now());return pending?{...pending,scope:live.scope}:null;});
   if(!sel)break;
   const live=current(rt);if(!live.enabled||live.scope!==sel.scope)break;
   // No passwords, planning, addresses, logs, attachments, installation or machine identifiers.
   const result=await transport(live.destination,envelope(sel.event,live.destination,live.cfg.supportContact));
   withData(rt,()=>{const live=current(rt);if(!live.enabled||live.scope!==sel.scope)return;const raw=rt.readJson("support-queue.json",{});if(raw.scope!==live.scope)return;const state=cleanQueue(raw,now());const row=state.pending.find(p=>p.event.eventId===sel.event.eventId);if(!row)return;
    if(result==="accepted"||result==="reject"){state.pending=state.pending.filter(p=>p!==row);state.recent[hashKey(row.event)]=now();}
    else if(result==="rate-limited"){for(const p of state.pending)p.next=now()+REPEAT;}
    else{row.attempts++;row.next=now()+RETRY;if(row.attempts>=3){state.pending=state.pending.filter(p=>p!==row);state.recent[hashKey(row.event)]=now();}}
    persist(rt,state,live.scope);
   });
   if(result==="accepted")sent++;else if(result!=="reject")break;
  }
  return {sent};
 }catch{return {sent:0,unavailable:true};}
 finally{if(owner){try{fs.closeSync(owner.fd);}catch{}try{locks.release(file,owner);}catch{}}}
}
module.exports={NOTICE_VERSION,email,preferences,fromSettings,codeFor,syncEvents,makeEvent,validateEvent,fingerprint,SERVICE_LABELS,sentryDestination,envelope,cleanQueue,addEvents,clearQueue,reportSync,reportCrash,updateEvent,reportUpdateStatus,deliver};
if(require.main===module&&process.argv[2]==="--deliver"&&!process.env.SDIS_COLLEAGUES_TEST_DIR){try{deliver(require("./runtime-config")).catch(()=>{});}catch{}}