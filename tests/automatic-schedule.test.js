"use strict";
const test=require("node:test"),assert=require("node:assert/strict"),fs=require("fs"),path=require("path"),{spawnSync}=require("child_process"),d=require("../deployment-profile");
const root=path.resolve(__dirname,".."),preload=path.join(__dirname,"fixtures","sync-mail-preload.cjs");
const powershell=path.join(process.env.SystemRoot||process.env.WINDIR||"C:\\Windows","System32","WindowsPowerShell","v1.0","powershell.exe");
const configName="colleague-config.json";
function isolated(fn){const dir=fs.mkdtempSync(path.join(root,".schedule-test-"));try{return fn(dir);}finally{assert.equal(path.dirname(path.resolve(dir)),root);fs.rmSync(dir,{recursive:true,force:true});}}
function backend(dir,request){
 const res=spawnSync(process.execPath,[path.join(root,"ui-backend.js")],{cwd:root,windowsHide:true,encoding:"utf8",input:JSON.stringify(request),env:{...process.env,SDIS_COLLEAGUES_TEST_DIR:dir,SDIS_DIAGNOSTIC_NO_WORKER:"1"},timeout:45000});
 assert.equal(res.status,0,res.stderr);return JSON.parse(res.stdout);
}
function xml(dir,args=[]){
 const res=spawnSync(powershell,["-NoProfile","-NonInteractive","-ExecutionPolicy","Bypass","-File",path.join(root,"configure-background-task.ps1"),"-InstallRoot",root,"-WhatIf",...args],{cwd:root,windowsHide:true,encoding:"utf8",env:{...process.env,SDIS_COLLEAGUES_TEST_DIR:dir},timeout:30000});
 assert.equal(res.status,0,res.stderr);return res.stdout;
}
function background(dir){
 const env={...process.env,SDIS_COLLEAGUES_TEST_DIR:dir,SDIS_FIXTURE_MODE:"success",SDIS_DIAGNOSTIC_NO_WORKER:"1"};delete env.SDIS_FIXTURE_PROFILE;
 return spawnSync(process.execPath,["--require",preload,path.join(root,"background-sync.js")],{cwd:root,windowsHide:true,encoding:"utf8",env,timeout:60000});
}
test("existing installs retain a daily 07:00 local schedule",()=>{
 assert.deepEqual(d.automaticSchedule({}),{autoSyncMode:"daily",autoSyncTime:"07:00"});
 assert.equal(d.profile({}).autoSyncMode,"daily");
 assert.equal(d.profile({}).autoSyncTime,"07:00");
 isolated(dir=>{const task=xml(dir);assert.match(task,/<StartBoundary>[^<]+T07:00:00<\/StartBoundary>/);assert.match(task,/<CalendarTrigger>/);assert.doesNotMatch(task,/<(?:LogonTrigger|SessionStateChangeTrigger|EventTrigger)>/);});
});
for(const [mode,calendar,logon,enabled,catchUp] of [["daily",true,false,true,true],["startup",false,true,true,false],["both",true,true,true,true],["manual",true,false,false,false]]){
 test("real XML generator persists and configures "+mode,()=>isolated(dir=>{
  const saved=backend(dir,{action:"save-profile",syncMode:"google-dendreo",autoSyncMode:mode,autoSyncTime:"22:37"});
  assert.equal(saved.ok,true,JSON.stringify(saved));
  const next=backend(dir,{action:"get-profile"});assert.equal(next.profile.autoSyncMode,mode);assert.equal(next.profile.autoSyncTime,"22:37");
  const task=xml(dir);assert.equal(task.includes("<CalendarTrigger>"),calendar);assert.equal(task.includes("<LogonTrigger>"),logon);
  if(calendar){assert.match(task,/<StartBoundary>[^<]+T22:37:00<\/StartBoundary>/);assert.match(task,new RegExp("<CalendarTrigger>[\\s\\S]*?<Enabled>"+enabled+"</Enabled>"));}
  assert.match(task,new RegExp("<Settings>[\\s\\S]*?<Enabled>"+enabled+"</Enabled>"));
  assert.match(task,new RegExp("<StartWhenAvailable>"+catchUp+"</StartWhenAvailable>"));assert.match(task,/<MultipleInstancesPolicy>IgnoreNew<\/MultipleInstancesPolicy>/);assert.match(task,/<Arguments>--background-sync<\/Arguments>/);
  assert.doesNotMatch(task,/<(?:SessionStateChangeTrigger|EventTrigger|BootTrigger)>/);
  const reopened=backend(dir,{action:"save-profile",syncMode:"google-only"});assert.equal(reopened.ok,true);assert.equal(reopened.profile.autoSyncMode,mode);assert.equal(reopened.profile.autoSyncTime,"22:37");
 }));
}
test("midnight and late-night are valid, invalid choices cannot corrupt settings",()=>isolated(dir=>{
 for(const value of ["00:00","23:59"]){assert.equal(backend(dir,{action:"save-profile",syncMode:"google-only",autoSyncMode:"both",autoSyncTime:value}).ok,true);assert.match(xml(dir),new RegExp("T"+value+":00"));}
 for(const request of [{autoSyncMode:"hourly"},{autoSyncTime:"24:00"},{autoSyncTime:"9:00"},{autoSyncTime:"07:60"},{autoSyncTime:700}]){const r=backend(dir,{action:"save-profile",syncMode:"google-only",...request});assert.equal(r.ok,false,JSON.stringify(r));assert.equal(backend(dir,{action:"get-profile"}).profile.autoSyncTime,"23:59");}
 fs.writeFileSync(path.join(dir,"sync.lock"),JSON.stringify({pid:process.pid,type:"sync"}));assert.equal(backend(dir,{action:"save-profile",syncMode:"google-only",autoSyncMode:"manual"}).ok,false);
 assert.equal(backend(dir,{action:"get-profile"}).profile.autoSyncMode,"both");
}));
test("preview refuses actual registration even without test data or WhatIf",()=>{const res=spawnSync(powershell,["-NoProfile","-NonInteractive","-ExecutionPolicy","Bypass","-File",path.join(root,"configure-background-task.ps1"),"-InstallRoot",root,"-Mode","manual","-Time","07:00"],{cwd:root,windowsHide:true,encoding:"utf8",env:{...process.env,SDIS_COLLEAGUES_TEST_DIR:""},timeout:30000});assert.notEqual(res.status,0);assert.match(res.stderr,/aucune modification du planificateur Windows/);});
test("manual choice prevents even a stale automatic trigger from reaching the engine",()=>isolated(dir=>{
 fs.writeFileSync(path.join(dir,configName),JSON.stringify({autoSyncMode:"manual",autoSyncTime:"07:00",syncMode:"google-dendreo",profileConfigured:true,agattUrl:"https://another.example.test/"}));
 const res=background(dir);assert.equal(res.status,0,res.stderr);assert.match(fs.readFileSync(path.join(dir,"assistant-planning.log"),"utf8"),/automatique desactivee/);assert.equal(fs.existsSync(path.join(dir,"simulation-status.json")),false);assert.equal(fs.existsSync(path.join(dir,"captured-mails.jsonl")),false);assert.equal(fs.existsSync(path.join(dir,"sync.lock")),false);
}));
test("two closely spaced real-entry-point triggers with mocked services do not rerun or send duplicate mail",()=>isolated(dir=>{
 fs.writeFileSync(path.join(dir,configName),JSON.stringify({autoSyncMode:"both",autoSyncTime:"07:00",syncMode:"google-dendreo",profileConfigured:true}));
 const first=background(dir);assert.equal(first.status,0,first.stderr);
 const file=path.join(dir,"simulation-status.json"),before=fs.readFileSync(file,"utf8");assert.equal(JSON.parse(before).ok,true);assert.equal(JSON.parse(before).dryRun,false);
 const mail=path.join(dir,"captured-mails.jsonl"),firstMail=fs.readFileSync(mail,"utf8");
 const second=background(dir);assert.equal(second.status,0,second.stderr);assert.equal(fs.readFileSync(file,"utf8"),before);assert.equal(fs.readFileSync(mail,"utf8"),firstMail);assert.match(fs.readFileSync(path.join(dir,"assistant-planning.log"),"utf8"),/doublon evite/);assert.equal(fs.existsSync(path.join(dir,"sync.lock")),false);
}));
test("debounce is limited to five minutes after a successful actual run of same mode",()=>{
 const now=Date.now(),report={time:new Date(now-60000).toISOString(),ok:true,dryRun:false,syncMode:"google-dendreo",profileKey:d.synchronizationKey({autoSyncMode:"both"})};
 assert.equal(d.automaticSkipReason({autoSyncMode:"both"},report,now),"recent");
 assert.equal(d.automaticSkipReason({autoSyncMode:"both"},report,now+300000),"");
 assert.equal(d.automaticSkipReason({autoSyncMode:"both"}, {...report,ok:false},now),"");
 assert.equal(d.automaticSkipReason({autoSyncMode:"both"}, {...report,dryRun:true},now),"");
 assert.equal(d.automaticSkipReason({autoSyncMode:"both",syncMode:"google-only"},report,now),"");
 assert.equal(d.automaticSkipReason({autoSyncMode:"manual"},null,now),"manual");assert.equal(d.automaticSkipReason({autoSyncMode:"daily"},report,now),"");assert.equal(d.automaticSkipReason({autoSyncMode:"startup"},report,now),"");
});
test("same-mode recent sync does not suppress automatic trigger after changing rest policy",()=>isolated(dir=>{
 fs.writeFileSync(path.join(dir,configName),JSON.stringify({autoSyncMode:"both",syncMode:"google-dendreo",profileConfigured:true,reposCompensatoire:false}));
 assert.equal(background(dir).status,0);const file=path.join(dir,"last-real-sync.json"),first=JSON.parse(fs.readFileSync(file,"utf8"));
 const config=JSON.parse(fs.readFileSync(path.join(dir,configName),"utf8"));config.reposCompensatoire=true;fs.writeFileSync(path.join(dir,configName),JSON.stringify(config));
 assert.equal(background(dir).status,0);const next=JSON.parse(fs.readFileSync(file,"utf8"));assert.notEqual(first.runId,next.runId);
}));

test("dedupe never reuses a previous result for a different verified profile or calendar",()=>{const cfg={autoSyncMode:"both",syncMode:"google-dendreo",agentId:"p1",googleEmail:"a@example.test",dendreoUrl:"https://formation.pompiers-14.org/formateurs/42/agenda"},context={calendarId:"fixture-1",monthsAhead:6};const now=Date.now(),key=d.synchronizationKey(cfg,context),r={time:new Date(now-60000).toISOString(),ok:true,dryRun:false,syncMode:cfg.syncMode,profileKey:key};assert.equal(d.automaticSkipReason(cfg,r,now,key),"recent");for(const changed of [{agentId:"p2"},{googleEmail:"b@example.test"},{dendreoUrl:"https://formation.pompiers-14.org/formateurs/43/agenda"},{reposCompensatoire:true}])assert.equal(d.automaticSkipReason({...cfg,...changed},r,now,d.synchronizationKey({...cfg,...changed},context)),"");for(const changed of [{calendarId:"fixture-2"},{monthsAhead:12}])assert.equal(d.automaticSkipReason(cfg,r,now,d.synchronizationKey(cfg,{...context,...changed})),"");assert.equal(d.automaticSkipReason(cfg,{...r,profileKey:undefined},now,key),"");});
