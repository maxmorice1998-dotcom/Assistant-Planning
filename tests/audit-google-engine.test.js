"use strict";
const test=require("node:test"),assert=require("node:assert/strict"),fs=require("fs"),path=require("path"),cp=require("child_process"),model=require("../planning-model");
const root=path.resolve(__dirname,".."),fixture=path.join(__dirname,"fixtures","audit-google-preload.cjs");
function setup(){
 const dir=fs.mkdtempSync(path.join(root,".google-engine-audit-")),cache=path.join(dir,"snapshot.json"),data=path.join(dir,"fake-google.json"),log=path.join(dir,"google-actions");
 const source={runId:"current",agentId:"p1",coverageVerified:true,capturedAt:new Date().toISOString(),guardWindow:{start:"20270101",end:"20270131"},observedIds:["p1_20270102","p1_20270103"],observedDates:["20270102","20270103"],uncertainDates:["20270104"],planning:model.buildPlanning([{id:"p1_20270102",date:"20270102",text:"G",shift:{kind:"24h",start:"08:00",end:"08:00",minutes:1440}}],false)};
 const managed=(id,agattId)=>({id,etag:"1",summary:"Garde",extendedProperties:{private:{source:"AGATT-SDIS",agattId,agattCode:"G"}}});
 const original=[{id:"personal",summary:"Private appointment",etag:"1"},managed("cancelled","p1_20270103"),managed("uncertain","p1_20270104"),managed("other-agent","p2_20270103")];
 fs.writeFileSync(cache,JSON.stringify(source));fs.writeFileSync(data,JSON.stringify(original));
 const execute=(fault="")=>cp.spawnSync(process.execPath,["--require",fixture,path.join(root,"sync.js"),"--real","--google-from-snapshot"],{encoding:"utf8",timeout:30000,env:{...process.env,SDIS_COLLEAGUES_TEST_DIR:dir,SDIS_RUN_ID:"current",SDIS_RUN_CACHE:cache,SDIS_COMBINED_MAIL:"1",FAKE_GOOGLE_FAULT:fault}});
 return {execute,source,cache,data,log,original};
}
test("actual Google engine reads snapshot, creates deterministically, deletes only proven cancellation, reruns idempotently",()=>{
 const a=setup(),result=a.execute();assert.equal(result.status,0,result.stderr+result.stdout);
 const actual=JSON.parse(fs.readFileSync(a.data));assert.ok(actual.some(x=>x.id==="personal"));assert.ok(actual.some(x=>x.id==="uncertain"));assert.ok(actual.some(x=>x.id==="other-agent"));assert.ok(!actual.some(x=>x.id==="cancelled"));assert.equal(actual.filter(x=>x.extendedProperties?.private?.agattId==="p1_20270102").length,1);
 const first=fs.readFileSync(a.log,"utf8"),second=a.execute();assert.equal(second.status,0,second.stderr+second.stdout);assert.equal(fs.readFileSync(a.log,"utf8"),first);
});
test("actual Google engine preserves old events when first new write fails",()=>{
 const a=setup(),result=a.execute("insert");assert.notEqual(result.status,0);assert.deepEqual(JSON.parse(fs.readFileSync(a.data)),a.original);assert.doesNotMatch(fs.readFileSync(a.log,"utf8"),/delete/);
});
for(const f of ["runId","agentId","coverageVerified"]){
 test("actual engine rejects invalid snapshot "+f+" before Google writes",()=>{const a=setup();a.source[f]=f==="coverageVerified"?false:"bad";fs.writeFileSync(a.cache,JSON.stringify(a.source));const result=a.execute();assert.notEqual(result.status,0);assert.deepEqual(JSON.parse(fs.readFileSync(a.data)),a.original);assert.ok(!fs.existsSync(a.log));});
}
test("abrupt process termination after remote acceptance, before local confirmation: restart is idempotent and preserves personal data",()=>{
 const a=setup(),result=a.execute("crash-after-create");assert.notEqual(result.status,0);assert.doesNotMatch(result.stdout||"",/Cr\u00e9\u00e9 :/);
 const accepted=JSON.parse(fs.readFileSync(a.data));assert.equal(accepted.length,a.original.length+1);assert.deepEqual(accepted.filter(x=>a.original.some(y=>y.id===x.id)),a.original);
 const first=a.execute();assert.equal(first.status,0,first.stderr+first.stdout);const settled=JSON.parse(fs.readFileSync(a.data));assert.equal(settled.filter(x=>x.extendedProperties?.private?.agattId==="p1_20270102").length,1);assert.deepEqual(settled.filter(x=>["personal","uncertain","other-agent"].includes(x.id)),a.original.filter(x=>["personal","uncertain","other-agent"].includes(x.id)));
 const calls=fs.readFileSync(a.log,"utf8");assert.equal(calls.match(/^insert /gm)?.length,1);assert.equal(calls.match(/^delete /gm)?.length,1);
 const second=a.execute();assert.equal(second.status,0);assert.deepEqual(JSON.parse(fs.readFileSync(a.data)),settled);assert.equal(fs.readFileSync(a.log,"utf8"),calls);
});
test("abrupt Google process termination after accepted DELETE: cancellation is not attempted twice",()=>{
 const a=setup(),result=a.execute("crash-after-delete");assert.notEqual(result.status,0);assert.doesNotMatch(result.stdout||"",/Supprim\u00e9 :/);
 const accepted=JSON.parse(fs.readFileSync(a.data));assert.ok(!accepted.some(x=>x.id==="cancelled"));assert.deepEqual(accepted.filter(x=>["personal","uncertain","other-agent"].includes(x.id)),a.original.filter(x=>["personal","uncertain","other-agent"].includes(x.id)));
 const calls=fs.readFileSync(a.log,"utf8");assert.equal(calls.match(/^delete /gm)?.length,1);const next=a.execute();assert.equal(next.status,0,next.stderr+next.stdout);assert.deepEqual(JSON.parse(fs.readFileSync(a.data)),accepted);assert.equal(fs.readFileSync(a.log,"utf8"),calls);
});

test("an acknowledged but unconfirmed Google DELETE is never logged as a successful removal",()=>{const a=setup(),result=a.execute("delete-unconfirmed");assert.notEqual(result.status,0);assert.match(result.stderr,/suppression non confirmee/i);assert.doesNotMatch(result.stdout,/Supprim\u00e9 :/);assert.ok(JSON.parse(fs.readFileSync(a.data)).some(e=>e.id==="cancelled"));const calls=fs.readFileSync(a.log,"utf8");assert.equal(calls.match(/^delete /gm)?.length,1);assert.match(calls,/get cancelled/);});
