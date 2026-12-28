"use strict";
const test=require("node:test"),assert=require("node:assert/strict"),fs=require("fs"),path=require("path"),{spawn}=require("child_process"),d=require("../deployment-profile");
const root=path.resolve(__dirname,".."),preload=path.join(__dirname,"fixtures","sync-mail-preload.cjs");
test("legacy installations keep Calvados and both destinations",()=>{const p=d.profile({});assert.equal(p.syncMode,"google-dendreo");assert.equal(p.agattUrl,d.DEFAULT_AGATT);assert.equal(p.dendreoBaseUrl,d.DEFAULT_DENDREO);assert.equal(p.compatible,true);});
test("three modes use only selected destinations and Gmail is unnecessary in single modes",()=>{for(const [mode,g,dr,m] of [["google-only",true,false,false],["dendreo-only",false,true,false],["google-dendreo",true,true,true]]){const p=d.fromSettings({syncMode:mode},{agentId:"fixture"});const persisted=JSON.parse(JSON.stringify(p));assert.equal(d.usesGoogle(persisted),g);assert.equal(d.usesDendreo(persisted),dr);assert.equal(d.sendsMail(persisted),m);assert.equal(persisted.profileConfigured,true);assert.equal(persisted.agentId,"fixture");}});
test("other links are remembered but can't be used until adapter compatibility is validated",()=>{const x=d.fromSettings({syncMode:"google-dendreo",agattUrl:"https://agatt.example.test/",dendreoBaseUrl:"https://dendreo.example.test/formateur"});assert.equal(d.profile(x).compatible,false);assert.equal(x.agattUrl,"https://agatt.example.test/");assert.equal(x.dendreoBaseUrl,"https://dendreo.example.test/formateur");assert.throws(()=>d.assertReady(x),/Aucun identifiant transmis/);});
test("reject HTTP, embedded credentials and sensitive query parameters",()=>{for(const url of ["http://agatt.example.test/","https://user:pass@agatt.example.test/","https://agatt.example.test/?token=demo","https://localhost/","https://127.0.0.1/"])assert.throws(()=>d.validEndpoint(url,"agatt"));});
for(const mode of ["google-only","dendreo-only","google-dendreo"])test("actual automatic entry point obeys persisted mode "+mode,async()=>{
 const dir=fs.mkdtempSync(path.join(root,".profile-test-"));
 try{
  const env={...process.env,SDIS_COLLEAGUES_TEST_DIR:dir,SDIS_FIXTURE_MODE:"success",SDIS_FIXTURE_PROFILE:mode};
  const child=spawn(process.execPath,["--require",preload,path.join(root,"background-sync.js")],{cwd:root,windowsHide:true,env,stdio:["ignore","pipe","pipe"]});
  let text="";child.stdout.on("data",b=>text+=b);child.stderr.on("data",b=>text+=b);
  const code=await new Promise((resolve,reject)=>{child.on("error",reject);child.on("close",resolve)});
  assert.equal(code,0,text+fs.readFileSync(path.join(dir,"assistant-planning.log"),"utf8"));
  const report=JSON.parse(fs.readFileSync(path.join(dir,"simulation-status.json"),"utf8"));
  assert.equal(report.syncMode,mode);
  const scripts=report.results.map(x=>x.script);
  assert.equal(scripts.filter(x=>x==="sync.js").length,mode==="dendreo-only"?1:2);assert.equal(report.results.filter(x=>x.args?.includes("--read-agatt")).length,1);
  assert.equal(scripts.includes("sync-dendreo.js"),mode!=="google-only");
  assert.equal(scripts.includes("check-agatt-alerts.js"),mode!=="dendreo-only");
  assert.equal(scripts.includes("send-combined-alerts.js"),mode==="google-dendreo");
  assert.equal(fs.existsSync(path.join(dir,"captured-mails.jsonl")),mode==="google-dendreo");
 }finally{assert.equal(path.dirname(path.resolve(dir)),root);fs.rmSync(dir,{recursive:true,force:true});}
});test("setup saves each mode once and reads it back from a new UI backend process",async()=>{
 const dir=fs.mkdtempSync(path.join(root,".profile-ui-"));
 const invoke=async request=>{
  const child=spawn(process.execPath,[path.join(root,"ui-backend.js")],{cwd:root,windowsHide:true,env:{...process.env,SDIS_COLLEAGUES_TEST_DIR:dir,SDIS_DIAGNOSTIC_NO_WORKER:"1"},stdio:["pipe","pipe","pipe"]});
  let stdout="",stderr="";child.stdout.on("data",b=>stdout+=b);child.stderr.on("data",b=>stderr+=b);
  const done=new Promise((resolve,reject)=>{child.on("error",reject);child.on("close",resolve)});
  child.stdin.end(JSON.stringify(request));assert.equal(await done,0,stderr);return JSON.parse(stdout);
 };
 try{
  const fresh=await invoke({action:"get-profile"});assert.equal(fresh.setupRequired,true);assert.equal(fresh.profile.syncMode,"google-dendreo");
  for(const mode of ["google-only","dendreo-only","google-dendreo"]){const saved=await invoke({action:"save-profile",syncMode:mode,agattUrl:d.DEFAULT_AGATT,dendreoBaseUrl:d.DEFAULT_DENDREO});assert.equal(saved.ok,true,JSON.stringify(saved));const reopened=await invoke({action:"get-profile"});assert.equal(reopened.setupRequired,false);assert.equal(reopened.profile.syncMode,mode);}
  fs.writeFileSync(path.join(dir,"sync.lock"),JSON.stringify({pid:process.pid,type:"sync"}));const refused=await invoke({action:"save-profile",syncMode:"google-only"});assert.equal(refused.ok,false);assert.equal((await invoke({action:"get-profile"})).profile.syncMode,"google-dendreo");fs.unlinkSync(path.join(dir,"sync.lock")); const pending=await invoke({action:"save-profile",syncMode:"google-only",agattUrl:"https://another-sdis.example.test/"});assert.equal(pending.ok,true);assert.equal(pending.profile.compatible,false);const status=await invoke({action:"get-profile"});assert.equal(status.profile.agattUrl,"https://another-sdis.example.test/");
  const blocked=await invoke({action:"open-agatt"});assert.equal(blocked.ok,false);assert.match(blocked.message,/Aucun identifiant transmis/);
 }finally{assert.equal(path.dirname(path.resolve(dir)),root);fs.rmSync(dir,{recursive:true,force:true});}
});test("reading AGATT for Dendreo alone does not open or decrypt Google credentials",()=>{
 const vm=require("vm"),mod={exports:{}};
 const forbidden=()=>{throw new Error("Unwanted Google credential or API access");};
 const rt={prepare(){},config:()=>({syncMode:"dendreo-only",agentId:"p1"}),alert:()=>({}),credentials:forbidden,token:forbidden,calendarId:forbidden,bindGoogleAuth:forbidden};
 const modules={"./runtime-config":rt,"./deployment-profile":d,"./planning-safety":require("../planning-safety"),"./planning-model":require("../planning-model"),"./calendar-operations":require("../calendar-operations"),"./sdis-utils":{},"./agatt-view":{},"./browser-client":{},fs:{},googleapis:{google:{auth:{OAuth2:forbidden},calendar:forbidden}},nodemailer:{}};
 vm.runInNewContext(fs.readFileSync(path.join(root,"sync.js"),"utf8"),{module:mod,require:n=>{assert.ok(n in modules,n);return modules[n];},process:{argv:[]},URL});
 assert.equal(typeof mod.exports.main,"function");
});
test("Dendreo validation module can load with no Google token",()=>{
 const vm=require("vm"),mod={exports:{}};
 const forbidden=()=>{throw new Error("Unwanted Google credential or API access");};
 const rt={prepare(){},dataDir:root,config:()=>({syncMode:"dendreo-only",agentId:"p1"}),alert:()=>({}),credentials:forbidden,token:forbidden,calendarId:forbidden,bindGoogleAuth:forbidden};
 const modules={"./runtime-config":rt,"./deployment-profile":d,"./sdis-utils":{},"./browser-client":{},"./dendreo-state":{},fs:{readFileSync:()=>"{}"},path,crypto:require("crypto"),googleapis:{google:{auth:{OAuth2:forbidden},calendar:forbidden}},nodemailer:{}};
 vm.runInNewContext(fs.readFileSync(path.join(root,"check-dendreo-alerts.js"),"utf8"),{module:mod,require:n=>{assert.ok(n in modules,n);return modules[n];},process:{argv:[]},URL});
 assert.equal(typeof mod.exports.main,"function");
});