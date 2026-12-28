"use strict";
const test=require("node:test"),assert=require("node:assert/strict"),fs=require("fs"),path=require("path"),cp=require("child_process");
const root=path.resolve(__dirname,".."),fixture=path.join(__dirname,"fixtures","audit-agatt-preload.cjs");
function execute(fault=""){
 const dir=fs.mkdtempSync(path.join(root,".agatt-engine-audit-")),cache=path.join(dir,"snapshot.json");
 const result=cp.spawnSync(process.execPath,["--require",fixture,path.join(root,"sync.js"),"--real","--read-agatt"],{encoding:"utf8",timeout:30000,env:{...process.env,SDIS_COLLEAGUES_TEST_DIR:dir,SDIS_RUN_ID:"current",SDIS_RUN_CACHE:cache,SDIS_COMBINED_MAIL:"1",FAKE_AGATT_FAULT:fault}});
 return {result,cache};
}
test("actual AGATT reader creates verified source snapshot without Google credentials",()=>{const {result,cache}=execute();assert.equal(result.status,0,result.stderr+result.stdout);const s=JSON.parse(fs.readFileSync(cache));assert.equal(s.agentId,"p1");assert.equal(s.coverageVerified,true);assert.equal(s.planning.guards.length,1);assert.ok(s.observedDates.length>=180);assert.equal(s.planning.guards[0].shift.kind,"24h");});
for(const fault of ["expired","offline","missing-date","missing-month","other-agent","tooltip","redirect"])test("actual AGATT reader refuses "+fault+" without delivering unverified snapshot",()=>{const {result,cache}=execute(fault);assert.notEqual(result.status,0,result.stderr+result.stdout);assert.ok(!fs.existsSync(cache));});
