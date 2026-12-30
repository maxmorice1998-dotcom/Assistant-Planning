"use strict";
const test=require("node:test"),assert=require("node:assert/strict"),s=require("../support-report");
test("no implicit consent, even with an email or historical preference",()=>{
 assert.deepEqual(s.preferences({googleEmail:"fake@example.test",supportReports:true}),{supportReports:false,supportContact:""});
 assert.deepEqual(s.fromSettings({syncMode:"google-only"},{supportReports:true}),{});
 assert.throws(()=>s.fromSettings({supportReports:"yes"}));
 assert.throws(()=>s.fromSettings({supportReports:true,supportContact:"fake@example.test\nBcc: other@example.test"}));
 assert.deepEqual(s.fromSettings({supportReports:false,supportContact:"fake@example.test"}),{supportReports:false,supportNoticeVersion:1,supportContact:"",supportConsentId:""});
});
test("safe errors are classified across all modes, and no raw data escapes",()=>{
 for(const mode of ["google-only","dendreo-only","google-dendreo"]){
  const payload={version:"1.0.102",dryRun:false,status:"partial",syncMode:mode,token:"PRIVATE_TOKEN",calendar:{date:"2027-01-20",name:"PRIVATE_NAME"},results:[{stdout:"PRIVATE_LOG"}],services:{agatt:{status:"error",stage:"Lecture AGATT",message:"JSON impossible PRIVATE_TOKEN fake@example.test https://private.test/secret"},dendreo:{status:"partial",stage:"Conflits Dendreo",message:"Conflits Dendreo : PRIVATE_NAME"},google:{status:"blocked",message:"PRIVATE_TOKEN"}}};
  const rows=s.syncEvents(payload);assert.equal(rows.length,1);const row=rows[0];assert.equal(row.service,"agatt");assert.equal(row.code,"parse");
  for(const secret of ["PRIVATE","fake@example.test","private.test","2027-01-20"])assert.ok(!JSON.stringify(rows).includes(secret));
  assert.deepEqual(s.validateEvent({...row,extra:payload}),row);
  assert.deepEqual(s.syncEvents({...payload,dryRun:true}),[]);
 }
});
test("normal conflicts, reconnection, disabled/blocked services are not errors for the developer",()=>{
 assert.deepEqual(s.syncEvents({dryRun:false,status:"partial",version:"1.0.102",services:{agatt:{status:"disabled"},google:{status:"error",stage:"Connexion Google",message:"Reconnexion nécessaire"},dendreo:{status:"partial",stage:"Conflits Dendreo",message:"Conflits Dendreo"},mail:{status:"blocked"}}}),[]);
});
test("reject arbitrary labels and forged contact strings",()=>{
 assert.equal(s.makeEvent("PRIVATE_NAME","read","parse","google-only","1.0.102"),null);
 assert.equal(s.makeEvent("agatt","PRIVATE_PATH","parse","google-only","1.0.102"),null);
 assert.equal(s.email(" foo@example.test "), "foo@example.test");
 assert.equal(s.email("foo@example.test\nbar@example.test"),"");
});
const fs=require("node:fs"),path=require("node:path"),os=require("node:os");
const DSN="https://"+ "a".repeat(32)+"@o123.ingest.de.sentry.io/1234";
test("strict EU destination and envelope excludes private data; contact is explicit",()=>{
 const dest=s.sentryDestination(DSN);assert.equal(dest.endpoint,"https://o123.ingest.de.sentry.io/api/1234/envelope/");
 for(const dsn of [DSN.replace(".de.","."),DSN.replace("https:","http:"),DSN.replace("/1234",":8080/1234"),DSN+"?key=private",DSN.replace("ingest.de.sentry.io","ingest.de.sentry.io.evil.test"),DSN.replace("@",":password@")])assert.equal(s.sentryDestination(dsn),null);
 const event=s.makeEvent("dendreo","sync","server","dendreo-only","1.0.102");const parts=s.envelope({...event,password:"PRIVATE",calendar:"PRIVATE"},dest).toString().split("\n");const body=JSON.parse(parts[2]);
 assert.equal(body.platform,"other");assert.equal(body.user.ip_address,null);assert.equal(body.user.email,undefined);assert.equal(body.tags.mode,"dendreo-only");assert.ok(!parts[2].includes("PRIVATE"));
 assert.equal(JSON.parse(s.envelope(event,dest,"contact@example.test").toString().split("\n")[2]).user.email,"contact@example.test");
 assert.equal(JSON.parse(parts[1]).length,Buffer.byteLength(parts[2]));
});
test("queue deduplicates, caps size and expires records; malformed metadata rejected",()=>{
 const now=Date.now(),e=s.makeEvent("agatt","read","parse","google-only","1.0.102",now);
 let q=s.addEvents({},[e,{...e,eventId:"b".repeat(32),raw:"PRIVATE"}],now);assert.equal(q.pending.length,1);
 assert.ok(!JSON.stringify(q).includes("PRIVATE"));assert.deepEqual(s.cleanQueue(q,now+8*86400000).pending,[]);
 const old=s.makeEvent("local","crash","crash","unknown","1.0.101",now-8*86400000);
 assert.deepEqual(s.addEvents({},[old],now).pending,[]);
});
function fixture(){
 const dir=fs.mkdtempSync(path.join(__dirname,".support-test-"));let stored={},files={},dsn=DSN,reads=0;
 const rt={dataPath:n=>path.join(dir,n),readJson(n,f){if(n==="colleague-config.json")return stored;if(n==="support-queue.json")reads++;return files[n]??f;},readProgramJson:()=>({sentryDsn:dsn}),writeJson(n,v){files[n]=JSON.parse(JSON.stringify(v));}};
 return {rt,read:()=>files["support-queue.json"],count:()=>reads,setConfig:v=>{stored=v;},setDsn:v=>{dsn=v;},setQueue:v=>{files["support-queue.json"]=v;},dir};
}
test("consent absent or endpoint unconfigured does not even read queue, including Gmail-free mode",async()=>{
 const f=fixture();try{const transport=()=>{throw Error("unexpected network");};assert.equal((await s.deliver(f.rt,transport)).disabled,true);assert.equal(f.count(),0);f.setConfig(s.fromSettings({supportReports:true}));f.setDsn("");assert.equal((await s.deliver(f.rt,transport)).disabled,true);assert.equal(f.count(),0);}
 finally{fs.rmSync(f.dir,{recursive:true,force:true});}
});
test("independent Dendreo-only transport, bounded retry, no duplicate",async()=>{
 const f=fixture();try{
  const consent=s.fromSettings({supportReports:true,supportContact:"contact@example.test"});f.setConfig(consent);const now=Date.now(),e=s.makeEvent("dendreo","sync","server","dendreo-only","1.0.102",now);
  f.setQueue({...s.addEvents({},[e],now),scope:consent.supportConsentId});let calls=0;
  let result=await s.deliver(f.rt,async(dest,bytes)=>{calls++;assert.ok(bytes.toString().includes("contact@example.test"));return "retry";},()=>now);assert.equal(result.sent,0);assert.equal(calls,1);
  result=await s.deliver(f.rt,async()=>{calls++;return "accepted";},()=>now+60000);assert.equal(result.sent,0);assert.equal(calls,1);
  result=await s.deliver(f.rt,async()=>{calls++;return "accepted";},()=>now+16*60000);assert.equal(result.sent,1);assert.equal(calls,2);assert.equal(f.read().pending.length,0);
  assert.equal(s.addEvents(f.read(),[e],now+17*60000).pending.length,0);
 }finally{fs.rmSync(f.dir,{recursive:true,force:true});}
});
test("revoked and re-enabled consent cannot transmit old queued events",async()=>{
 const f=fixture();try{const a=s.fromSettings({supportReports:true});const now=Date.now(),e=s.makeEvent("agatt","read","parse","google-only","1.0.102",now);f.setConfig(a);f.setQueue({...s.addEvents({},[e],now),scope:a.supportConsentId});const b=s.fromSettings({supportReports:true},s.fromSettings({supportReports:false},a));assert.notEqual(a.supportConsentId,b.supportConsentId);f.setConfig(b);
  let calls=0;assert.equal((await s.deliver(f.rt,async()=>{calls++;return "accepted";},()=>now)).sent,0);assert.equal(calls,0);assert.equal(f.read().pending.length,0);
 }finally{fs.rmSync(f.dir,{recursive:true,force:true});}
});
test("settings preserve explicit opt-in on a normal mode change without exposing the consent identifier",()=>{
 const dep=require("../deployment-profile");const consent=s.fromSettings({supportReports:true,supportContact:"contact@example.test"});
 const cfg=dep.fromSettings({syncMode:"dendreo-only"},consent);assert.equal(cfg.supportConsentId,consent.supportConsentId);assert.equal(dep.profile(cfg).supportReports,true);
 assert.equal(dep.profile(cfg).supportContact,"contact@example.test");assert.equal(dep.profile(cfg).supportConsentId,undefined);
 const revoked=dep.fromSettings({syncMode:"google-only",supportReports:false},cfg);assert.equal(dep.profile(revoked).supportReports,false);assert.equal(revoked.supportContact,"");assert.equal(revoked.supportConsentId,"");
});
test("update failure report sends fixed labels only and ignores expected busy conditions",()=>{
 const now=new Date().toISOString();const e=s.updateEvent({error:"HEALTH_FAILED",updatedAt:now,version:"1.0.102",path:"PRIVATE_FILE",log:"PRIVATE_LOG"},"dendreo-only","1.0.101");
 assert.equal(e.code,"update-health");assert.equal(e.version,"1.0.102");assert.ok(!JSON.stringify(e).includes("PRIVATE"));
 for(const error of ["FILES_BUSY","SYNC_ACTIVE","UPDATE_CONCURRENT","UNKNOWN_PRIVATE"]){assert.equal(s.updateEvent({error,updatedAt:now},"google-only","1.0.101"),null);}
});