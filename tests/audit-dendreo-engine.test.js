"use strict";
const test=require("node:test"),assert=require("node:assert/strict"),fs=require("fs"),path=require("path"),cp=require("child_process"),model=require("../planning-model");
const root=path.resolve(__dirname,".."),fixture=path.join(__dirname,"fixtures","audit-dendreo-preload.cjs");
function setup(){
 const dir=fs.mkdtempSync(path.join(root,".dendreo-engine-audit-")),cache=path.join(dir,"snapshot.json"),data=path.join(dir,"fake-dendreo.json"),log=path.join(dir,"dendreo-actions");
 const source={runId:"current",agentId:"p1",coverageVerified:true,capturedAt:new Date().toISOString(),guardWindow:{start:"20270101",end:"20270131"},observedIds:["p1_20270102","p1_20270103"],observedDates:["20270102","20270103"],uncertainDates:["20270104"],planning:model.buildPlanning([{id:"p1_20270102",date:"20270102",text:"G",shift:{kind:"24h",start:"08:00",end:"08:00",minutes:1440}}],false)};
 const managed=(id,day)=>({id,start:"2027-01-0"+day+"T00:00:00",end:"2027-01-0"+(day+1)+"T00:00:00",title:"[SDIS-BOT] Garde",isIndispo:true});
 const original=[{...managed("personal",3),title:"Private appointment"},managed("100000000123",3),managed("100000000456",4)];
 fs.writeFileSync(cache,JSON.stringify(source));fs.writeFileSync(data,JSON.stringify(original));
 const execute=(script="sync-dendreo.js",fault="")=>cp.spawnSync(process.execPath,["--require",fixture,path.join(root,script),"--real"],{encoding:"utf8",timeout:30000,env:{...process.env,SDIS_COLLEAGUES_TEST_DIR:dir,SDIS_RUN_ID:"current",SDIS_RUN_CACHE:cache,SDIS_COMBINED_MAIL:"1",FAKE_DENDREO_FAULT:fault}});
 return {execute,source,cache,data,log,original};
}
test("actual Dendreo engine creates from AGATT without Google, cleanup deletes only proven cancellation, rerun does not duplicate",()=>{
 const a=setup(),result=a.execute();assert.equal(result.status,0,result.stderr+result.stdout);
 const clean=a.execute("cleanup-dendreo-stale.js");assert.equal(clean.status,0,clean.stderr+clean.stdout);
 const actual=JSON.parse(fs.readFileSync(a.data));assert.ok(actual.some(x=>x.id==="personal"));assert.ok(actual.some(x=>x.id==="100000000456"));assert.ok(!actual.some(x=>x.id==="100000000123"));assert.equal(actual.filter(x=>x.id==="100000000777").length,1);
 const first=fs.readFileSync(a.log,"utf8"),second=a.execute();assert.equal(second.status,0,second.stderr+second.stdout);assert.equal(fs.readFileSync(a.log,"utf8"),first);
});
test("actual Dendreo create fails without altering existing events",()=>{
 const a=setup(),result=a.execute("sync-dendreo.js","create");assert.notEqual(result.status,0);assert.deepEqual(JSON.parse(fs.readFileSync(a.data)),a.original);assert.doesNotMatch(fs.readFileSync(a.log,"utf8"),/delete/);
});
test("actual Dendreo rejects expired AGATT snapshot before opening the agenda",()=>{
 const a=setup();a.source.capturedAt="2000-01-01T00:00:00Z";fs.writeFileSync(a.cache,JSON.stringify(a.source));const result=a.execute();assert.notEqual(result.status,0);assert.deepEqual(JSON.parse(fs.readFileSync(a.data)),a.original);assert.ok(!fs.existsSync(a.log));
});
test("abrupt Dendreo process termination after accepted POST, before confirmation: restart finds existing ID without duplicate",()=>{
 const a=setup(),result=a.execute("sync-dendreo.js","crash-after-create");assert.notEqual(result.status,0);assert.doesNotMatch(result.stdout||"",/VERIFIE CREATE/);
 const accepted=JSON.parse(fs.readFileSync(a.data));assert.equal(accepted.length,a.original.length+1);assert.deepEqual(accepted.filter(x=>a.original.some(y=>y.id===x.id)),a.original);
 const first=a.execute();assert.equal(first.status,0,first.stderr+first.stdout);
 const clean=a.execute("cleanup-dendreo-stale.js");assert.equal(clean.status,0,clean.stderr+clean.stdout);
 const settled=JSON.parse(fs.readFileSync(a.data));assert.equal(settled.filter(x=>x.id==="100000000777").length,1);assert.deepEqual(settled.filter(x=>["personal","100000000456"].includes(x.id)),a.original.filter(x=>["personal","100000000456"].includes(x.id)));
 const calls=fs.readFileSync(a.log,"utf8");assert.equal(calls.match(/^create /gm)?.length,1);assert.equal(calls.match(/^delete /gm)?.length,1);
 const second=a.execute();assert.equal(second.status,0,second.stderr+second.stdout);assert.deepEqual(JSON.parse(fs.readFileSync(a.data)),settled);assert.equal(fs.readFileSync(a.log,"utf8"),calls);
});
test("abrupt Dendreo cleanup termination after accepted DELETE: cancellation is not attempted twice",()=>{
 const a=setup(),create=a.execute();assert.equal(create.status,0,create.stderr+create.stdout);
 const result=a.execute("cleanup-dendreo-stale.js","crash-after-delete");assert.notEqual(result.status,0);assert.doesNotMatch(result.stdout||"",/V\u00c9RIFI\u00c9 DELETE/);
 const accepted=JSON.parse(fs.readFileSync(a.data));assert.ok(!accepted.some(x=>x.id==="100000000123"));assert.deepEqual(accepted.filter(x=>["personal","100000000456"].includes(x.id)),a.original.filter(x=>["personal","100000000456"].includes(x.id)));
 const calls=fs.readFileSync(a.log,"utf8");assert.equal(calls.match(/^delete /gm)?.length,1);
 const next=a.execute("cleanup-dendreo-stale.js");assert.equal(next.status,0,next.stderr+next.stdout);assert.deepEqual(JSON.parse(fs.readFileSync(a.data)),accepted);assert.equal(fs.readFileSync(a.log,"utf8"),calls);
});

test("Dendreo diagnostic-only cleanup does not reread each unchanged day; write proof remains fresh",()=>{const a=setup(),result=a.execute();assert.equal(result.status,0,result.stderr);const clean=a.execute("cleanup-dendreo-stale.js");assert.equal(clean.status,0,clean.stderr);const previousCount=fs.readFileSync(path.join(path.dirname(a.data),"dendreo-reads"),"utf8").trim().split(/\r?\n/).length;const again=a.execute("cleanup-dendreo-stale.js");assert.equal(again.status,0,again.stderr);const finalCount=fs.readFileSync(path.join(path.dirname(a.data),"dendreo-reads"),"utf8").trim().split(/\r?\n/).length;assert.equal(finalCount-previousCount,1);});

test("lost Dendreo write lock before POST blocks mutation and retains replacement guard",()=>{const a=setup(),result=a.execute("sync-dendreo.js","lock-lost");assert.notEqual(result.status,0);assert.deepEqual(JSON.parse(fs.readFileSync(a.data)),a.original);assert.ok(!fs.existsSync(a.log));const guard=JSON.parse(fs.readFileSync(path.join(path.dirname(a.data),".dendreo-write.lock"),"utf8"));assert.equal(guard.nonce,"fixture-other-owner");});

test("Dendreo creation cannot be marked verified when a neighboring appointment changed hours during the write",()=>{const a=setup();const neighbor={id:"neighbor",start:"2027-01-02T09:00:00",end:"2027-01-02T10:00:00",title:"Personal appointment",isIndispo:false};fs.writeFileSync(a.data,JSON.stringify([...a.original,neighbor]));const result=a.execute("sync-dendreo.js","neighbor-moved");assert.notEqual(result.status,0);assert.match(result.stderr,/evenement preexistant modifie/);assert.doesNotMatch(result.stdout,/VERIFIE CREATE/);assert.equal(JSON.parse(fs.readFileSync(a.data)).find(e=>e.id==="neighbor").start,"2027-01-02T11:00:00");assert.doesNotMatch(fs.readFileSync(a.log,"utf8"),/delete/);});

test("real Dendreo engine applies monthly status, updates same event when validated and does not duplicate on rerun",()=>{
 const a=setup();a.source.monthlyPlanningStatus=true;a.source.monthlyStatuses={"2027-01":"previsionnelNonValide"};fs.writeFileSync(a.cache,JSON.stringify(a.source));
 let run=a.execute();assert.equal(run.status,0,run.stderr+run.stdout);let rows=JSON.parse(fs.readFileSync(a.data));const first=rows.find(x=>x.id==="100000000777");assert.equal(first.title,"[SDIS-BOT] Garde SDIS - Prévisionnelle");
 a.source.monthlyStatuses={"2027-01":"previsionnelValide"};a.source.capturedAt=new Date().toISOString();fs.writeFileSync(a.cache,JSON.stringify(a.source));run=a.execute();assert.equal(run.status,0,run.stderr+run.stdout);rows=JSON.parse(fs.readFileSync(a.data));const second=rows.find(x=>x.id===first.id);assert.deepEqual(second,{...first,title:"[SDIS-BOT] Garde SDIS - Planning validé"});assert.deepEqual(rows.filter(x=>a.original.some(y=>y.id===x.id)),a.original);assert.match(run.stdout,/VERIFIE UPDATE DATE=2027-01-02/);
 let calls=fs.readFileSync(a.log,"utf8");assert.equal(calls.match(/^update /gm).length,1);a.source.monthlyStatuses={};fs.writeFileSync(a.cache,JSON.stringify(a.source));run=a.execute();assert.equal(run.status,0,run.stderr+run.stdout);assert.deepEqual(JSON.parse(fs.readFileSync(a.data)),rows);assert.equal(fs.readFileSync(a.log,"utf8"),calls);
});

test("incorrect existing Dendreo hours are explicitly flagged without destructive replacement",()=>{
 const a=setup();const wrong={id:"100000000888",start:"2027-01-02T08:00:00",end:"2027-01-02T12:00:00",title:"[SDIS-BOT] Garde SDIS",isIndispo:true};
 const all=[...a.original,wrong];fs.writeFileSync(a.data,JSON.stringify(all));const result=a.execute();
 assert.equal(result.status,0,result.stderr+result.stdout);
 assert.match(result.stdout,/CONFLIT DENDREO DATE=2027-01-02/);
 assert.deepEqual(JSON.parse(fs.readFileSync(a.cache)).dendreoConflicts,["2027-01-02"]);
 assert.deepEqual(JSON.parse(fs.readFileSync(a.data)),all);
 assert.ok(!fs.existsSync(a.log),"no create/delete/update on uncertain replacement");
});
test("independent Dendreo after-check refuses a changed time even if a managed block still exists",()=>{
 const a=setup(),wrong={id:"100000000888",start:"2027-01-02T08:00:00",end:"2027-01-02T12:00:00",title:"[SDIS-BOT] Garde SDIS",isIndispo:true};
 const all=[...a.original,wrong];fs.writeFileSync(a.data,JSON.stringify(all));const result=a.execute("check-dendreo-alerts.js");
 assert.notEqual(result.status,0,result.stderr+result.stdout);
 assert.match(result.stderr+result.stdout,/Horaires Dendreo non conformes.*2027-01-02/);
 assert.deepEqual(JSON.parse(fs.readFileSync(a.data)),all);assert.ok(!fs.existsSync(a.log));
 const correct={...wrong,start:"2027-01-02T00:00:00",end:"2027-01-03T00:00:00"};fs.writeFileSync(a.data,JSON.stringify([...a.original,correct]));
 const recovered=a.execute("check-dendreo-alerts.js");assert.equal(recovered.status,0,recovered.stderr+recovered.stdout);
});