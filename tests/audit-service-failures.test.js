"use strict";
const test=require("node:test"),assert=require("node:assert/strict"),fs=require("fs"),path=require("path"),cp=require("child_process");
const root=path.resolve(__dirname,".."),fixture=path.join(__dirname,"fixtures","sync-mail-preload.cjs");
function run(faults={},mode="google-dendreo",dir=null,action="synchronize"){
 dir=dir||fs.mkdtempSync(path.join(root,".quality-test-"));
 const p=cp.spawnSync(process.execPath,["--require",fixture,path.join(root,"ui-backend.js")],{encoding:"utf8",input:JSON.stringify({action}),timeout:60000,env:{...process.env,SDIS_COLLEAGUES_TEST_DIR:dir,SDIS_FIXTURE_MODE:"success",SDIS_FIXTURE_PROFILE:mode,SDIS_AUDIT_FAULTS:JSON.stringify(faults),SDIS_AUDIT_WRITES:"1",SDIS_DIAGNOSTIC_NO_WORKER:"1"}});
 assert.equal(p.status,0,p.stderr);assert.ok(p.stdout,p.stderr);
 const json=JSON.parse(p.stdout),report=["synchronize","simulate"].includes(action)?JSON.parse(fs.readFileSync(path.join(dir,"simulation-status.json"))):json;
 const calls=fs.readFileSync(path.join(dir,"audit-calls.jsonl"),"utf8").trim().split(/\r?\n/).map(x=>JSON.parse(x));
 return {dir,json,report,calls};
}
const count=(c,k)=>c.filter(x=>x===k).length;
const noWrites=(c)=>assert.ok(!c.some(x=>/^(google|dendreo)\.(write|cleanup)$/.test(x)));
test("three-service success, single source and a single mail",()=>{const {report:r,calls:c}=run();assert.equal(r.status,"success");assert.equal(count(c,"agatt.read"),1);assert.equal(count(c,"mail.send"),1);assert.equal(count(c,"agatt.preflight"),1);assert.equal(count(c,"dendreo.preflight"),1);assert.equal(count(c,"agatt.inspect"),1);assert.equal(count(c,"dendreo.inspect"),1);assert.equal(count(c,"dendreo.ensure"),0);assert.ok(r.timing.phases.some(p=>p.phase==="preflight"&&p.service==="agatt"));assert.equal(r.services.google.status,"ok");assert.equal(r.services.dendreo.status,"ok");});
for(const fault of ["agatt.preflight","agatt.read","agatt.stale","agatt.incomplete","agatt.agent","agatt.wrong"]){
 test(fault+" blocks every destination safely",()=>{const {report:r,calls:c}=run({[fault]:"test failure"});assert.equal(r.status,"error");assert.equal(r.services.google.status,"blocked");assert.equal(r.services.dendreo.status,"blocked");assert.equal(r.calendarView,null);noWrites(c);assert.equal(count(c,"mail.send"),1);});
}
for(const fault of ["google.token","google.preflight","google.before","google.write","google.after"]){
 test(fault+" leaves Dendreo operational",()=>{const {report:r,calls:c}=run({[fault]:"test failure"});assert.equal(r.status,"partial");assert.notEqual(r.services.google.status,"ok");assert.equal(r.services.dendreo.status,"ok");assert.equal(r.calendarView.source,"dendreo");assert.equal(count(c,"dendreo.cleanup"),1);assert.equal(count(c,"agatt.read"),1);});
}
for(const fault of ["dendreo.preflight","dendreo.wrong","dendreo.inspect","dendreo.before","dendreo.write","dendreo.cleanup","dendreo.after","dendreo.conflict"]){
 test(fault+" leaves Google operational",()=>{const {report:r,calls:c}=run({[fault]:"test failure"});assert.equal(r.status,"partial");assert.notEqual(r.services.dendreo.status,"ok");assert.equal(r.services.google.status,"ok");assert.equal(count(c,"google.write"),1);if(!["dendreo.cleanup","dendreo.after"].includes(fault))assert.equal(count(c,"dendreo.cleanup"),0);});
}
for(const fault of ["mail.auth","mail.scope","mail.send"]){
 test(fault+" leaves both calendars operational and preserves report",()=>{const {report:r,calls:c}=run({[fault]:"test failure"});assert.equal(r.status,"partial");assert.equal(r.services.google.status,"ok");assert.equal(r.services.dendreo.status,"ok");assert.equal(r.services.mail.status,"error");assert.ok(r.runId);assert.ok(count(c,"mail.send")<=1);});
}
test("both destinations unavailable",()=>{const {report:r,calls:c}=run({"google.preflight":"offline","dendreo.preflight":"offline"});assert.equal(r.status,"error");noWrites(c);assert.equal(r.services.agatt.status,"ok");assert.equal(r.calendarView.source,"agatt");});
test("all services unavailable",()=>{const {report:r,calls:c}=run({"agatt.preflight":"offline","google.preflight":"offline","dendreo.preflight":"offline","mail.auth":"offline"});assert.equal(r.status,"error");noWrites(c);assert.equal(count(c,"mail.send"),0);});
test("calendar+mail fail, Dendreo unaffected",()=>{const {report:r,calls:c}=run({"google.preflight":"offline","mail.auth":"offline"});assert.equal(r.status,"partial");assert.equal(r.services.dendreo.status,"ok");assert.equal(r.services.mail.status,"error");assert.equal(count(c,"mail.send"),0);});
for(const mode of ["google-only","dendreo-only"]){
 test(mode+" no call to disabled services",()=>{const {report:r,calls:c}=run({},mode);assert.equal(r.status,"success");assert.equal(count(c,"agatt.read"),1);assert.equal(r.calendarView.source,mode==="google-only"?"google":"dendreo");assert.ok(!c.some(x=>x.startsWith(mode==="google-only"?"dendreo.":"google.")||x.startsWith("mail.")));});
}
test("recovery after failure retains historical result",()=>{const a=run({"dendreo.write":"offline"}),b=run({},"google-dendreo",a.dir);assert.equal(a.report.status,"partial");assert.equal(b.report.status,"success");assert.notEqual(a.report.runId,b.report.runId);assert.equal(b.report.services.dendreo.status,"ok");});
test("a simulation cannot erase the last real run result",()=>{
 const a=run({},"google-only"),previous=JSON.parse(fs.readFileSync(path.join(a.dir,"last-real-sync.json")));
 run({},"google-only",a.dir,"simulate");
 assert.deepEqual(JSON.parse(fs.readFileSync(path.join(a.dir,"last-real-sync.json"))),previous);
 assert.equal(JSON.parse(fs.readFileSync(path.join(a.dir,"simulation-status.json"))).dryRun,true);
});

test("temporarily loading AGATT becomes verified without any credential recovery",()=>{const {report:r,calls:c}=run({"agatt.loading":1},"google-only");assert.equal(r.status,"success");assert.equal(count(c,"agatt.preflight"),2);assert.equal(count(c,"agatt.inspect"),1);assert.equal(count(c,"agatt.read"),1);});
test("unavailable planning after bounded retry never reads or writes destinations",()=>{const {report:r,calls:c}=run({"agatt.loading":100},"google-only");assert.equal(r.status,"error");assert.equal(count(c,"agatt.read"),0);assert.equal(count(c,"agatt.preflight"),4);assert.match(r.services.agatt.message,/temporairement/i);noWrites(c);});
test("lost lock ownership stops all later stages and cannot delete another operation guard",()=>{const dir=fs.mkdtempSync(path.join(root,".quality-test-lock-"));const p=cp.spawnSync(process.execPath,["--require",fixture,path.join(root,"ui-backend.js")],{encoding:"utf8",input:JSON.stringify({action:"synchronize"}),timeout:30000,env:{...process.env,SDIS_COLLEAGUES_TEST_DIR:dir,SDIS_FIXTURE_MODE:"success",SDIS_FIXTURE_PROFILE:"google-only",SDIS_AUDIT_FAULTS:JSON.stringify({"sync.lockReplaced":1}),SDIS_DIAGNOSTIC_NO_WORKER:"1"}});assert.equal(p.status,0,p.stderr);assert.ok(fs.existsSync(path.join(dir,"sync.lock")));assert.equal(JSON.parse(fs.readFileSync(path.join(dir,"sync.lock"))).nonce,"fixture-other-owner");assert.ok(!fs.existsSync(path.join(dir,"simulation-status.json")));const calls=fs.readFileSync(path.join(dir,"audit-calls.jsonl"),"utf8");assert.doesNotMatch(calls,/google\.write/);});

test("dry-run still performs Dendreo opener/check step before preview",()=>{const {report:r,calls:c}=run({},"dendreo-only",null,"simulate");assert.equal(r.dryRun,true);assert.equal(count(c,"dendreo.ensure"),1);});

test("a Dendreo conflict reads fresh calendar only and sends it while cleanup remains blocked",()=>{
 const {report:r,calls:c,dir}=run({"dendreo.conflict":"synthetic conflict"});
 assert.equal(r.status,"partial");assert.equal(r.services.dendreo.status,"partial");assert.equal(count(c,"dendreo.cleanup"),0);assert.equal(count(c,"dendreo.calendar"),1);assert.equal(count(c,"dendreo.after"),0);assert.equal(count(c,"mail.send"),1);assert.equal(r.calendar.ok,true);
 const captured=JSON.parse(fs.readFileSync(path.join(dir,"captured-mails.jsonl"),"utf8").trim());
 const parts=[...captured.raw.matchAll(/Content-Transfer-Encoding: base64\r\n\r\n([A-Za-z0-9+/=\r\n]+?)(?=\r\n--)/g)].map(m=>Buffer.from(m[1],"base64").toString("utf8"));assert.equal(parts.length,2);assert.match(parts[1],/Formation fictive SST/);assert.match(parts[1],/Terminée avec conflit/);assert.equal(r.calendarView.source,"dendreo");assert.equal(r.calendarView.conflictDates.length,1);assert.equal((parts[1].match(/<td width="14%"/g)||[]).length,28);
});
test("failed fresh calendar read preserves true conflict and avoids fake calendar",()=>{
 const {report:r,calls:c,dir}=run({"dendreo.conflict":"synthetic conflict","dendreo.calendar":"offline"});
 assert.equal(r.status,"partial");assert.equal(r.services.dendreo.status,"partial");assert.equal(count(c,"dendreo.cleanup"),0);assert.equal(count(c,"dendreo.calendar"),1);assert.equal(count(c,"mail.send"),1);assert.equal(r.calendar,null);
 const captured=JSON.parse(fs.readFileSync(path.join(dir,"captured-mails.jsonl"),"utf8").trim());const html=Buffer.from([...captured.raw.matchAll(/Content-Transfer-Encoding: base64\r\n\r\n([A-Za-z0-9+/=\r\n]+?)(?=\r\n--)/g)][1][1],"base64").toString("utf8");assert.match(html,/Calendrier Dendreo non disponible/);assert.match(html,/Google Agenda - 28 prochains jours/);assert.equal((html.match(/<td width="14%"/g)||[]).length,28);assert.doesNotMatch(html,/Dendreo [—-] 28 prochains jours/);assert.doesNotMatch(html,/\bLibre\b/);
});
test("no additional calendar call for an unverified Dendreo account",()=>{const {report:r,calls:c}=run({"dendreo.wrong":"wrong account"});assert.equal(r.calendar,null);assert.equal(count(c,"dendreo.calendar"),0);assert.equal(count(c,"dendreo.cleanup"),0);});

test("combined failure report still displays verified AGATT source without asserting availability",()=>{const {report:r,dir}=run({"google.preflight":"offline","dendreo.preflight":"offline"});assert.equal(r.status,"error");const captured=JSON.parse(fs.readFileSync(path.join(dir,"captured-mails.jsonl"),"utf8").trim());const html=Buffer.from([...captured.raw.matchAll(/Content-Transfer-Encoding: base64\r\n\r\n([A-Za-z0-9+/=\r\n]+?)(?=\r\n--)/g)][1][1],"base64").toString("utf8");assert.match(html,/AGATT - 28 prochains jours/);assert.match(html,/Synchronisation interrompue/);assert.doesNotMatch(html,/\bLibre\b/);});
test("a wrong authenticated Gmail identity cannot receive the recap; both agenda results remain available",()=>{const {report:r,calls:c,dir}=run({"mail.wrongAccount":true});assert.equal(r.services.google.status,"ok");assert.equal(r.services.dendreo.status,"ok");assert.equal(r.services.mail.status,"error");assert.equal(count(c,"mail.send"),0);assert.equal(fs.existsSync(path.join(dir,"captured-mails.jsonl")),false);assert.match(r.services.mail.message,/Compte Google diff/i);});

test("Google identity mismatch blocks Google writes and mail but leaves Dendreo operational with an explicit reason",()=>{const {report:r,calls:c}=run({"google.wrongAccount":true});assert.equal(r.services.google.status,"error");assert.match(r.services.google.message,/compte different/i);assert.equal(r.services.dendreo.status,"ok");assert.equal(r.services.mail.status,"error");assert.equal(count(c,"google.write"),0);assert.equal(count(c,"mail.send"),0);assert.equal(count(c,"dendreo.cleanup"),1);});
