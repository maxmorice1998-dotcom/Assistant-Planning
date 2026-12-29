"use strict";
const test=require("node:test"),assert=require("node:assert/strict"),fs=require("fs"),path=require("path"),cp=require("child_process"),s=require("../planning-safety"),model=require("../planning-model"),ops=require("../calendar-operations");
const root=path.resolve(__dirname,"..");
test("a single AGATT tooltip with an explicit different unknown code cannot become a guard",()=>{
 const r=s.resolveOccupations({id:"p1_20270102",text:"G",code:"G"},[{code:"MTA",hours:"08:00-20:00"}]);
 assert.equal(r.uncertain,true);assert.equal(r.entries.length,0);
});
test("a stacked tooltip with a nonmatching explicit unknown code is not accepted",()=>{
 const r=s.resolveOccupations({id:"p1_20270102",text:"S\nMTA"},[{code:"S",hours:"09:00-11:00"},{code:"AUTRE",hours:"12:00-13:00"}]);
 assert.equal(r.uncertain,true);assert.equal(r.entries.length,0);
});
function body(date="2027-07-01"){
 return {summary:"Garde SDIS de jour",colorId:"4",description:"Import automatique AGATT",start:{dateTime:date+"T08:00:00",timeZone:"Europe/Paris"},end:{dateTime:date+"T20:00:00",timeZone:"Europe/Paris"},extendedProperties:{private:{source:"AGATT-SDIS",agattId:"p1_"+date.replace(/-/g,""),agattCode:"J",agattShift:"12h_jour",agattStart:"08:00",agattEnd:"20:00"}}};
}
for(const [date,delta] of [["2027-07-01",2],["2027-01-01",1]]){
 test("equivalent Google UTC times are unchanged in "+date,()=>{
  const desired=body(date),actual={...desired,id:"existing",etag:"1",start:{dateTime:date+"T"+String(8-delta).padStart(2,"0")+":00:00Z"},end:{dateTime:date+"T"+String(20-delta).padStart(2,"0")+":00:00Z"}};
  assert.equal(ops.sameManaged(actual,desired),true);
 });
 test("same clock digits but wrong offset are not equivalent in "+date,()=>{
  const desired=body(date),actual={...desired,id:"existing",etag:"1",start:{dateTime:date+"T08:00:00Z"},end:{dateTime:date+"T20:00:00Z"}};
  assert.equal(ops.sameManaged(actual,desired),false);
 });
}
test("a cancelled event cannot be accepted as the verified replacement before deleting a duplicate",async()=>{
 const desired=body(),actual={...desired,status:"cancelled",id:"cancelled",etag:"1"};
 assert.equal(ops.sameManaged(actual,desired),false);
 await assert.rejects(ops.readVerified({events:{get:async()=>({data:actual})}},"fixture","cancelled",desired),/non confirmee/);
});
function setup(mode){
 const dir=fs.mkdtempSync(path.join(root,".planning-boundary-")),cache=path.join(dir,"snapshot.json"),data=path.join(dir,"fake-"+mode+".json"),log=path.join(dir,mode+"-actions");
 const source={runId:"current",agentId:"p1",coverageVerified:true,capturedAt:new Date().toISOString(),guardWindow:{start:"20270101",end:"20270131"},observedIds:["p1_20270102","p1_20270103"],observedDates:["20270102","20270103"],uncertainDates:[],planning:model.buildPlanning([{id:"p1_20270102",date:"20270102",text:"G",shift:{kind:"24h",start:"08:00",end:"08:00",minutes:1440}}],false)};
 const execute=(script,args=[])=>cp.spawnSync(process.execPath,["--require",path.join(root,"tests","fixtures","audit-"+mode+"-preload.cjs"),path.join(root,script),"--real",...args],{encoding:"utf8",timeout:30000,env:{...process.env,SDIS_COLLEAGUES_TEST_DIR:dir,SDIS_RUN_ID:"current",SDIS_RUN_CACHE:cache,SDIS_COMBINED_MAIL:"1",SDIS_DIAGNOSTIC_NO_WORKER:"1"}});
 return {dir,cache,data,log,source,execute,write:()=>fs.writeFileSync(cache,JSON.stringify(source)),cleanup:()=>{assert.equal(path.dirname(path.resolve(dir)),root);fs.rmSync(dir,{recursive:true,force:true});}};
}
test("Google cannot delete a bot event if its date is absent from the source read evidence",()=>{
 const a=setup("google");
 const original=[{id:"personal",etag:"1",summary:"Personal"},{id:"existing-bot",etag:"1",summary:"Garde",extendedProperties:{private:{source:"AGATT-SDIS",agattId:"p1_20270103",agattCode:"G"}}}];
 try{a.source.observedDates=["20270102"];a.write();fs.writeFileSync(a.data,JSON.stringify(original));const p=a.execute("sync.js",["--google-from-snapshot"]);assert.notEqual(p.status,0);assert.deepEqual(JSON.parse(fs.readFileSync(a.data)),original);assert.equal(fs.existsSync(a.log),false);}finally{a.cleanup();}
});
test("Dendreo cannot write a guard if its date differs from its AGATT cell ID",()=>{
 const a=setup("dendreo");
 try{a.source.planning=model.buildPlanning([{id:"p1_20270102",date:"20270103",text:"G",shift:{kind:"24h",start:"08:00",end:"08:00",minutes:1440}}],false);a.write();fs.writeFileSync(a.data,"[]");const p=a.execute("sync-dendreo.js");assert.notEqual(p.status,0);assert.deepEqual(JSON.parse(fs.readFileSync(a.data)),[]);assert.equal(fs.existsSync(a.log),false);}finally{a.cleanup();}
});
test("Dendreo removes a prior bot rest when rest is disabled and the only confirmed duty is a night",()=>{
 const a=setup("dendreo");
 const manual={id:"manual",start:"2027-01-03T08:00:00",end:"2027-01-03T20:00:00",title:"Manual appointment",isIndispo:true};
 const rest={id:"100000000123",start:"2027-01-03T08:00:00",end:"2027-01-03T20:00:00",title:"[SDIS-BOT] Garde",isIndispo:true};
 try{a.source.planning=model.buildPlanning([{id:"p1_20270102",date:"20270102",text:"N",shift:{kind:"12h_nuit",start:"20:00",end:"08:00",minutes:720}}],false);a.write();fs.writeFileSync(a.data,JSON.stringify([manual,rest]));
 const p=a.execute("cleanup-dendreo-stale.js");assert.equal(p.status,0,p.stderr+p.stdout);assert.deepEqual(JSON.parse(fs.readFileSync(a.data)),[manual]);assert.match(fs.readFileSync(a.log,"utf8"),/delete 100000000123/);
 const second=a.execute("cleanup-dendreo-stale.js");assert.equal(second.status,0,second.stderr+second.stdout);assert.equal((fs.readFileSync(a.log,"utf8").match(/^delete /gm)||[]).length,1);
 }finally{a.cleanup();}
});