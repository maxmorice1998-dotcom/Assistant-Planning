"use strict";
// Real runner entry points, locks, reports and mail sender. Every external service is mocked.
const fs=require("fs"),path=require("path"),Module=require("module"),{EventEmitter}=require("events");
const root=path.resolve(__dirname,"../.."),rt=require(path.join(root,"runtime-config"));
if(!process.env.SDIS_COLLEAGUES_TEST_DIR||!path.resolve(process.env.SDIS_COLLEAGUES_TEST_DIR).startsWith(root+path.sep))throw new Error("Fixture requires isolated test data under project.");
const originalLoad=Module._load,childProcess=require("child_process"),spawn=childProcess.spawn;
rt.initialize();const original=rt.config();
const fixtureMode=process.env.SDIS_FIXTURE_PROFILE||original.syncMode||"google-dendreo";
rt.writeJson("colleague-config.json",{...original,agentId:original.agentId||"p1",syncMode:fixtureMode,profileConfigured:true});
const faults=JSON.parse(process.env.SDIS_AUDIT_FAULTS||"{}"),writes=process.env.SDIS_AUDIT_WRITES==="1";
const call=(name)=>fs.appendFileSync(rt.dataPath("audit-calls.jsonl"),JSON.stringify(name)+"\n");
const fault=name=>{if(faults[name])throw new Error(String(faults[name]));};
const date=new Date().toISOString().slice(0,10),raw=date.replace(/-/g,""),end="20991231";
rt.oauthConfigured=()=>fixtureMode!=="dendreo-only"&&!faults["google.token"];
rt.hasSecret=name=>!(name==="google-token"&&(fixtureMode==="dendreo-only"||faults["google.token"]));
rt.verifyBrowser=kind=>{if(fixtureMode==="google-only"&&kind==="dendreo")throw new Error("Unwanted Dendreo browser");};
const google={oauth2:()=>({userinfo:{get:async()=>({data:{email:"integration@example.test"}})}}),gmail:()=>({users:{messages:{send:async({requestBody})=>{
 call("mail.send");fault("mail.send");const raw=Buffer.from(requestBody.raw,"base64url").toString("utf8");
 fs.appendFileSync(rt.dataPath("captured-mails.jsonl"),JSON.stringify({error:raw.includes(Buffer.from("Assistant Planning - synchronisation incompl\u00e8te").toString("base64")),raw})+"\n");
 return {data:{id:"local-test"}};
}}}})};
const oauth={authorizedClient:async()=>{if(fixtureMode!=="google-dendreo")throw new Error("Unwanted Gmail authorization");call("mail.auth");fault("mail.auth");return {auth:{}};},
 requireGmailSendScope:async()=>fault("mail.scope"),
 status:async()=>{if(fixtureMode==="dendreo-only")throw new Error("Unwanted Google status");call("google.preflight");fault("google.preflight");return {connected:true};}};
const browser={
 status:async kind=>{
  if(fixtureMode==="google-only"&&kind==="dendreo")throw new Error("Unwanted Dendreo status");
  call(kind+".preflight");
  if(kind==="agatt"&&process.env.SDIS_FIXTURE_MODE!=="success"&&!process.env.SDIS_AUDIT_FAULTS){
   fs.writeFileSync(rt.dataPath("failure-active"),"active");await new Promise(r=>setTimeout(r,1500));throw new Error(process.env.SDIS_FIXTURE_ERROR||"Connexion AGATT : planning non connect\u00e9.");
  }
  fault(kind+".preflight");
  if(faults[kind+".wrong"])return {connected:false,available:true,reason:kind==="agatt"?"wrong_agent":"wrong_agenda"};
  return {connected:true,available:true};
 },inspect:async kind=>{call(kind+".inspect");fault(kind+".inspect");},closeDedicated:async()=>true,
 open:async()=>{throw new Error("Fixture unexpectedly opened a browser");},reconnectAgatt:async()=>{throw new Error("Fixture unexpectedly reconnected AGATT");},reconnectDendreo:async()=>{throw new Error("Fixture unexpectedly reconnected Dendreo");}
};
Module._load=function(request,parent,isMain){
 if(request==="googleapis")return {google};
 if(request==="./google-oauth-v2")return oauth;
 if(request==="./browser-manager")return browser;
 if(request==="./diagnostic-report")return {safeMessage:e=>String(e.message||e),reportError:()=>{fs.appendFileSync(rt.dataPath("unexpected-diagnostics"),"unexpected\n");},flushPending:()=>{fs.appendFileSync(rt.dataPath("unexpected-diagnostics"),"pending reports dispatched\n");}};
 return originalLoad.call(this,request,parent,isMain);
};
function sourceSnapshot(env){
 const agentId=rt.config().agentId, id=agentId+"_"+raw, shift={kind:"24h",start:"08:00",end:"08:00",minutes:1440};
 const entry={id,date,code:"G",text:"G",type:"GARDE",google:true,shift};
 const snapshot={runId:env.SDIS_RUN_ID,agentId,coverageVerified:true,capturedAt:new Date().toISOString(),guardWindow:{start:raw,end},observedDates:[raw],uncertainDates:faults["agatt.uncertain"]?[raw]:[],observedIds:[id],planning:{entries:[entry],guards:[entry],dendreo:[entry],reposCompensatoire:false},monthlyTotals:[]};
 if(faults["agatt.stale"])snapshot.runId="stale";if(faults["agatt.incomplete"])snapshot.coverageVerified=false;
 if(faults["agatt.agent"])snapshot.agentId="pwrong";
 fs.writeFileSync(env.SDIS_RUN_CACHE,JSON.stringify(snapshot));
}
childProcess.spawn=function(exe,args,options){
  const script=path.basename(args[0]==="--require"?args[2]||"":args[0]||"");
 const actual=script==="sync.js"?(args.includes("--read-agatt")?"audit-agatt-preload.cjs":"audit-google-preload.cjs"):script==="sync-dendreo.js"||script==="cleanup-dendreo-stale.js"?"audit-dendreo-preload.cjs":null;
 if(actual){call(script==="sync.js"?(args.includes("--read-agatt")?"agatt.real-read":"google.real-write"):script==="sync-dendreo.js"?"dendreo.real-write":"dendreo.real-cleanup");return spawn.call(this,exe,["--require",path.join(__dirname,actual),...args],{...options,env:{...options.env,NODE_OPTIONS:""}});}
 if(fixtureMode==="google-only"&&/dendreo/i.test(script))throw new Error("Unwanted Dendreo script");
 if(fixtureMode==="dendreo-only"&&(script==="check-agatt-alerts.js"||args.includes("--google-from-snapshot")))throw new Error("Unwanted Google read");
 if(fixtureMode!=="google-dendreo"&&script==="send-combined-alerts.js")throw new Error("Unwanted mail");
 if(script==="send-combined-alerts.js")return spawn.call(this,exe,["--require",path.join(__dirname,"sync-mail-preload.cjs"),...args],{...options,env:{...options.env,NODE_OPTIONS:""}});
 const child=new EventEmitter();child.stdout=new EventEmitter();child.stderr=new EventEmitter();child.stdout.setEncoding=()=>{};child.stderr.setEncoding=()=>{};child.kill=()=>{};
 let key=script==="sync.js"?(args.includes("--read-agatt")?"agatt.read":"google.write"):script==="check-agatt-alerts.js"?(args.includes("before")?"google.before":"google.after"):script==="ensure-dendreo-browser.js"?"dendreo.ensure":script==="check-dendreo-alerts.js"?(args.includes("before")?"dendreo.before":args.includes("calendar")?"dendreo.calendar":"dendreo.after"):script==="sync-dendreo.js"?"dendreo.write":"dendreo.cleanup";
 queueMicrotask(()=>{
  call(key);
  if(!faults[key]&&key==="agatt.read")sourceSnapshot(options.env);
  if(key==="google.after"&&!faults[key]){const snapshot=JSON.parse(fs.readFileSync(options.env.SDIS_RUN_CACHE,"utf8"));snapshot.googleCalendarAfter=require(path.join(rt.root,"planning-model")).googleCalendar([{date,summary:"Garde 24 h",start:date,end:date}]);fs.writeFileSync(options.env.SDIS_RUN_CACHE,JSON.stringify(snapshot));}
  if((key==="dendreo.after"||key==="dendreo.calendar")&&!faults[key]){const snapshot=JSON.parse(fs.readFileSync(options.env.SDIS_RUN_CACHE,"utf8"));const rows=JSON.parse(fs.readFileSync(rt.dataPath("fake-dendreo.json"),"utf8"));snapshot.calendarAfter={from:date,events:rows.map(x=>({id:x.id,dates:[x.start.slice(0,10)],text:x.title,startTime:x.start.slice(11,16),endTime:x.end.slice(11,16),indispo:!!x.isIndispo}))};fs.writeFileSync(options.env.SDIS_RUN_CACHE,JSON.stringify(snapshot));}
  if(key==="agatt.read"&&!faults[key])child.stdout.emit("data","AGATT_GUARDS_ANALYZED=1 AGATT_OCCUPATIONS=1\n");
  if(writes&&key==="google.write"){
   child.stdout.emit("data","Cr\u00e9\u00e9 : p1_"+raw+" G\n");
   if(!faults[key])child.stdout.emit("data","Doublon supprim\u00e9 : p1_"+raw+" G\nD\u00e9j\u00e0 OK : p1_"+raw+" G\n");
  }
  if(writes&&key==="dendreo.write")child.stdout.emit("data","VERIFIE CREATE DATE="+date+" id=10 bot=1 (serveur)\n"+(faults["dendreo.conflict"]?"CONFLIT DENDREO DATE="+date+" creneau existant\n":""));
  if(key==="dendreo.cleanup"&&writes&&!faults[key])child.stdout.emit("data","VERIFIE DELETE DATE="+date+" id=11 bot=1\n");
  if(faults[key])child.stderr.emit("data",String(faults[key]));
  child.emit("close",faults[key]?1:0);
 });return child;
};
// Accelerate only the explicit retry delay. Other real timers, locks and scheduling remain untouched.
if(process.env.SDIS_AUDIT_FAULTS){const originalTimeout=global.setTimeout;global.setTimeout=(fn,ms,...rest)=>originalTimeout(fn,ms===15000?5:ms,...rest);}
