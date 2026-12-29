"use strict";
const test=require("node:test"),assert=require("node:assert/strict"),fs=require("fs"),path=require("path"),vm=require("vm"),cp=require("child_process");
const root=path.resolve(__dirname,".."),fixture=path.join(__dirname,"fixtures","audit-google-preload.cjs");
test("Google watcher actual CLI accepts only the verified AGATT identity and source",()=>{
 const dir=fs.mkdtempSync(path.join(root,".quality-test-google-report-")),date=new Date().toISOString().slice(0,10),raw=date.replace(/-/g,"");
 const ev=(id,agent,source="AGATT-SDIS")=>({id,summary:"Fictitious "+id,start:{date},end:{date},extendedProperties:{private:{source,agattId:agent+"_"+raw,agattCode:"G"}}});
 fs.writeFileSync(path.join(dir,"fake-google.json"),JSON.stringify([ev("mine","p1"),ev("other","p2"),ev("not-managed","p1","other")]));
 const p=cp.spawnSync(process.execPath,["--require",fixture,path.join(root,"check-agatt-alerts.js"),"before","--real"],{encoding:"utf8",timeout:30000,env:{...process.env,SDIS_COLLEAGUES_TEST_DIR:dir,SDIS_COMBINED_MAIL:"1"}});
 assert.equal(p.status,0,p.stderr);const content=JSON.parse(fs.readFileSync(path.join(dir,"agatt-before-sync.json"),"utf8"));
 assert.deepEqual(content.before.map(e=>e.agattId),["p1_"+raw]);
});
test("Dendreo display normalization applies the same rule to every fictitious identity",()=>{
 const source=fs.readFileSync(path.join(root,"check-dendreo-alerts.js"),"utf8"),i=source.indexOf("function cleanText(s)"),j=source.indexOf("function displayText",i);
 assert.ok(i>=0&&j>i);
 const context={};vm.runInNewContext(source.slice(i,j),context);
 assert.equal(context.cleanText("  Garde   DUPONT Alex "),"Garde DUPONT Alex");
 assert.equal(context.cleanText("  Garde   DURAND Camille "),"Garde DURAND Camille");
 assert.equal((source.slice(i,j).match(/\.replace\(/g)||[]).length,4);
});
