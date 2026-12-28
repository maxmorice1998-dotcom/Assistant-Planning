"use strict";
const test=require("node:test"),assert=require("node:assert/strict"),fs=require("fs"),path=require("path"),cp=require("child_process"),model=require("../planning-model");
const root=path.resolve(__dirname,".."),fixture=path.join(__dirname,"fixtures","audit-google-preload.cjs");
const unitData=fs.mkdtempSync(path.join(root,".google-day-unit-"));process.env.SDIS_COLLEAGUES_TEST_DIR=unitData;fs.writeFileSync(path.join(unitData,"FIXTURE_ONLY"),"Synthetic test");const rt=require("../runtime-config");rt.initialize();rt.writeJson("colleague-config.json",{...rt.config(),agentId:"p1",profileConfigured:true});const sync=require("../sync"),safety=require("../planning-safety");
function item(raw,code="G",hours="08:00-08:00"){return {id:"p1_"+raw,date:raw,text:code,shift:safety.classifyShift(hours,code)};}
for(const [raw,day,end] of [["20270327","2027-03-27","2027-03-28"],["20270328","2027-03-28","2027-03-29"],["20271031","2027-10-31","2027-11-01"],["20280229","2028-02-29","2028-03-01"],["20271231","2027-12-31","2028-01-01"]]){
 test("24h guard displayed only on its starting calendar date "+raw,()=>{const event=sync.buildEvent(item(raw));assert.deepEqual(event.start,{date:day});assert.deepEqual(event.end,{date:end});assert.equal(event.extendedProperties.private.agattStart,"08:00");assert.equal(event.extendedProperties.private.agattEnd,"08:00");assert.equal(event.extendedProperties.private.agattShift,"24h");});
}
test("12h day/night and other occupation retain actual event times",()=>{const j=sync.buildEvent(item("20270131","J","08:00-20:00")),n=sync.buildEvent(item("20270131","N","20:00-08:00")),s=sync.buildEvent(item("20270131","S","09:00-11:00"));assert.deepEqual(j.start,{dateTime:"2027-01-31T08:00:00",timeZone:"Europe/Paris"});assert.deepEqual(n.end,{dateTime:"2027-02-01T08:00:00",timeZone:"Europe/Paris"});assert.deepEqual(s.end,{dateTime:"2027-01-31T11:00:00",timeZone:"Europe/Paris"});});
for(const timed of [false,true])test("real Google engine "+(timed?"migrates timed 24h same ID then stays idempotent":"retains existing all-day 24h without mutation"),()=>{
 const dir=fs.mkdtempSync(path.join(root,".google-day-qa-")),cache=path.join(dir,"snapshot.json"),data=path.join(dir,"fake-google.json"),log=path.join(dir,"google-actions");fs.writeFileSync(path.join(dir,"FIXTURE_ONLY"),"Synthetic calendar");
 const i=item("20270102"),event=sync.buildEvent(i),current={...event,id:"existing-bot",etag:"1"};
 if(timed)Object.assign(current,safety.eventTimes("20270102",i.shift));
 const personal={id:"private",etag:"1",summary:"Synthetic personal event",start:{date:"2027-01-02"},end:{date:"2027-01-03"}};
 const source={runId:"current",agentId:"p1",coverageVerified:true,capturedAt:new Date().toISOString(),guardWindow:{start:"20270101",end:"20270131"},observedIds:[i.id],observedDates:[i.date],uncertainDates:[],planning:model.buildPlanning([i],false)};
 fs.writeFileSync(cache,JSON.stringify(source));fs.writeFileSync(data,JSON.stringify([personal,current]));
 const execute=()=>cp.spawnSync(process.execPath,["--require",fixture,path.join(root,"sync.js"),"--real","--google-from-snapshot"],{encoding:"utf8",timeout:30000,env:{...process.env,SDIS_COLLEAGUES_TEST_DIR:dir,SDIS_RUN_ID:"current",SDIS_RUN_CACHE:cache,SDIS_COMBINED_MAIL:"1",FAKE_GOOGLE_FAULT:""}});
 const first=execute();assert.equal(first.status,0,first.stderr+first.stdout);const actual=JSON.parse(fs.readFileSync(data));assert.deepEqual(actual[0],personal);assert.equal(actual.length,2);assert.equal(actual[1].id,"existing-bot");assert.deepEqual(actual[1].start,event.start);assert.deepEqual(actual[1].end,event.end);
 const reads=()=>fs.existsSync(log)?fs.readFileSync(log,"utf8"):"";const calls=reads();assert.doesNotMatch(calls,/^insert |^delete /m);assert.equal((calls.match(/^patch /gm)||[]).length,timed?1:0);
 const second=execute();assert.equal(second.status,0,second.stderr+second.stdout);assert.equal(reads(),calls);assert.deepEqual(JSON.parse(fs.readFileSync(data)),actual);
});
