"use strict";
const test=require("node:test"),assert=require("node:assert/strict"),fs=require("fs"),path=require("path"),cp=require("child_process");
const root=path.resolve(__dirname,".."),pre=path.join(__dirname,"fixtures","startup-activity-preload.cjs");if(!fs.existsSync(path.join(root,"DEV_ONLY")))throw Error("Isolated checkout required");
const old="2026-12-29T00:10:00.000Z",newer="2026-12-29T00:25:00.000Z";
const report=(time=old,dryRun=false,status="partial")=>({time,dryRun,ok:status==="success",status,summary:{guardsAnalyzed:14},services:{agatt:{status:"ok"},dendreo:{status:"partial"},google:{status:"ok"}},results:[{changes:[{service:"Dendreo",operation:"conflict",date:"2027-01-20"}]}]});
function setup(mode="google-dendreo"){const dir=fs.mkdtempSync(path.join(root,".startup-activity-test-")),put=(name,data)=>fs.writeFileSync(path.join(dir,name),JSON.stringify(data));fs.writeFileSync(path.join(dir,"FIXTURE_ONLY"),"Synthetic startup fixture");fs.mkdirSync(path.join(dir,"profiles","agatt"),{recursive:true});fs.mkdirSync(path.join(dir,"profiles","dendreo"),{recursive:true});put("colleague-config.json",{agentId:"p1",dendreoUrl:"https://formation.pompiers-14.org/formateurs/42/agenda",profileConfigured:true,syncMode:mode,autoSyncMode:"manual"});return {dir,put,calls:()=>fs.existsSync(path.join(dir,"startup-calls"))?fs.readFileSync(path.join(dir,"startup-calls"),"utf8").trim().split(/\r?\n/):[],run:(action,extra={},payload={},expectedOk=true)=>{const p=cp.spawnSync(process.execPath,["--require",pre,path.join(root,"ui-backend.js")],{cwd:root,encoding:"utf8",input:JSON.stringify({action,...payload}),timeout:40000,env:{...process.env,SDIS_COLLEAGUES_TEST_DIR:dir,AP_STARTUP_DELAY:"0",AP_STARTUP_STATE:"success",AP_STARTUP_EXISTING:"",AP_STARTUP_COOKIE:"0",...extra}});assert.equal(p.status,0,p.stderr);const json=JSON.parse(p.stdout);assert.equal(json.ok,expectedOk,p.stdout);return json;}};}
test("activity restores last real result and dashboard, never calls portal or updater",()=>{const f=setup();f.put("last-real-sync.json",report());f.put("simulation-status.json",report(newer,true,"success"));f.put("sync-history.json",[{...report(),dryRun:undefined}]);f.put("planning-dashboard.json",{time:old,upcoming:[{date:"2099-01-20",code:"G",start:"08:00"}]});const a=f.run("activity");assert.equal(a.lastRun.time,old);assert.equal(a.lastRun.status,"partial");assert.equal(a.lastRun.changes[0].date,"2027-01-20");assert.equal(a.dashboard.upcoming.length,1);assert.equal(a.history.length,1);assert.deepEqual(f.calls(),[]);});
test("corrupt dedicated report falls back to actual history, not newer dry-run",()=>{const f=setup();fs.writeFileSync(path.join(f.dir,"last-real-sync.json"),"invalid");f.put("simulation-status.json",report(newer,true,"success"));f.put("sync-history.json",[{...report(),dryRun:undefined,changes:[{service:"Dendreo",operation:"conflict",date:"2027-01-20"}]}]);const a=f.run("activity");assert.equal(a.lastRun.status,"partial");assert.equal(a.lastRun.time,old);assert.equal(a.lastRun.changes.length,1);});
test("neither simulation-only nor dashboard-only can invent a completed synchronization",()=>{const f=setup();f.put("simulation-status.json",report(newer,true,"success"));let a=f.run("activity");assert.equal(a.lastRun,null);assert.equal(a.activityUnavailable,false);f.put("planning-dashboard.json",{time:old,upcoming:[]});a=f.run("activity");assert.equal(a.lastRun,null);assert.equal(a.activityUnavailable,true);});
test("new real legacy fallback wins over older actual result",()=>{const f=setup();f.put("last-real-sync.json",report(old,false));f.put("simulation-status.json",report(newer,false,"success"));assert.equal(f.run("activity").lastRun.time,newer);});
test("live checks open and verify required saved sessions headless under own guard and close them",()=>{const f=setup();f.put("last-real-sync.json",report());const a=f.run("status",{AP_STARTUP_COOKIE:"1"});assert.equal(a.agattStatus.connected,true);assert.equal(a.dendreoStatus.connected,true);assert.equal(a.googleStatus.connected,true);assert.equal(a.lastRun.status,"partial");const calls=f.calls();for(const name of ["headless.agatt","headless.dendreo","close.agatt","close.dendreo","cookie.restore","cookie.roster","status.google"])assert.ok(calls.includes(name),name);assert.ok(!fs.existsSync(path.join(f.dir,"sync.lock")));});
test("expired Dendreo remains unverified, Google/AGATT remain verified; no credential submission",()=>{const f=setup();const a=f.run("status",{AP_STARTUP_STATE:"dendreo-expired"});assert.equal(a.dendreoStatus.connected,false);assert.equal(a.dendreoStatus.reconnect,true);assert.equal(a.dendreoStatus.reason,"login_page");assert.equal(a.agattStatus.connected,true);assert.equal(a.googleStatus.connected,true);assert.ok(f.calls().includes("close.dendreo"));});
test("already-open dedicated session is checked without closing another owner",()=>{const f=setup();const a=f.run("status",{AP_STARTUP_EXISTING:"agatt,dendreo",AP_STARTUP_COOKIE:"1"});assert.equal(a.agattStatus.connected,true);assert.equal(a.dendreoStatus.connected,true);assert.ok(f.calls().every(c=>!c.startsWith("headless.")&&!c.startsWith("close.")&&!c.startsWith("cookie.")));});
test("disabled destination never checked; active sync lock defers verification and preserves activity",()=>{for(const mode of ["google-only","dendreo-only"]){const f=setup(mode);f.run("status");assert.ok(f.calls().every(c=>!c.includes(mode==="google-only"?"dendreo":"google")));}const f=setup();f.put("last-real-sync.json",report());f.put("sync.lock",{pid:process.pid,type:"sync",nonce:"test-guard",date:old});const a=f.run("status");assert.equal(a.statusDeferred,true);assert.equal(a.lastRun.status,"partial");assert.equal(a.agattStatus.connected,false);assert.deepEqual(f.calls(),[]);assert.ok(fs.existsSync(path.join(f.dir,"sync.lock")));});

test("an authenticated AGATT profile with a stalled invisible planning retries the official roster once",()=>{
 const f=setup(),a=f.run("status",{AP_STARTUP_STATE:"agatt-planning-stale"});
 assert.equal(a.agattStatus.connected,true);assert.equal(a.agattStatus.reason,"planning_loaded");
 assert.equal(f.calls().filter(c=>c==="cookie.roster").length,1);assert.ok(f.calls().includes("close.agatt"));assert.equal(a.googleStatus.connected,true);
});
test("an invisible AGATT planning still unavailable after one retry remains unverified",()=>{
 const f=setup(),a=f.run("status",{AP_STARTUP_STATE:"agatt-planning-stuck"});
 assert.equal(a.agattStatus.connected,false);assert.equal(a.agattStatus.temporary,true);assert.equal(a.agattStatus.reconnect,false);assert.equal(f.calls().filter(c=>c==="cookie.roster").length,1);
});
test("a user-owned existing AGATT window is not navigated or closed by the automatic check",()=>{
 const f=setup(),a=f.run("status",{AP_STARTUP_STATE:"agatt-planning-stale",AP_STARTUP_EXISTING:"agatt"});
 assert.equal(a.agattStatus.connected,false);assert.equal(a.agattStatus.temporary,true);assert.ok(!f.calls().includes("cookie.roster")&&!f.calls().includes("close.agatt"));
});
test("history calendar uses guarded read-only Dendreo and closes only its own newly opened window",()=>{
 const f=setup(),a=f.run("dendreo-calendar",{},{allowOpen:true});assert.equal(a.events.length,1);assert.equal(a.events[0].id,"fixture");assert.ok(f.calls().includes("headless.dendreo")&&f.calls().includes("calendar.read")&&f.calls().includes("close.dendreo"));assert.ok(!fs.existsSync(path.join(f.dir,"sync.lock")));
});
test("history calendar never closes a user-owned Dendreo session",()=>{
 const f=setup(),a=f.run("dendreo-calendar",{AP_STARTUP_EXISTING:"dendreo"},{allowOpen:true});assert.equal(a.events.length,1);assert.ok(f.calls().includes("calendar.read"));assert.ok(!f.calls().includes("headless.dendreo")&&!f.calls().includes("close.dendreo"));
});
test("calendar read refuses disabled Dendreo or concurrent synchronization and avoids background launch unless requested",()=>{
 const f=setup("google-only");f.run("dendreo-calendar",{},{allowOpen:true},false);assert.deepEqual(f.calls(),[]);
 const g=setup();g.put("sync.lock",{pid:process.pid,type:"sync",nonce:"test-guard",date:old});g.run("dendreo-calendar",{},{allowOpen:true},false);assert.deepEqual(g.calls(),[]);
 const h=setup();h.run("dendreo-calendar",{},{allowOpen:false},false);assert.ok(!h.calls().includes("headless.dendreo"));
});
test("history calendar does not navigate a user-owned Dendreo tab displaying a different view",()=>{
 const f=setup();f.run("dendreo-calendar",{AP_STARTUP_EXISTING:"dendreo",AP_STARTUP_STATE:"dendreo-other-view"},{allowOpen:true},false);assert.ok(!f.calls().includes("calendar.page")&&!f.calls().includes("calendar.read")&&!f.calls().includes("close.dendreo"));
});
test("adding one destination only checks that destination; no false new verification",()=>{const f=setup();const a=f.run("status",{}, {skipVerified:["agatt","google"]});assert.equal(a.agattStatus.skipped,true);assert.equal(a.googleStatus.skipped,true);assert.equal(a.dendreoStatus.connected,true);assert.ok(f.calls().every(x=>!x.includes("agatt")&&!x.includes("google")),f.calls().join(","));assert.ok(f.calls().includes("headless.dendreo"));});test("a concurrent mode change before status acquires its guard cannot contact a newly disabled destination",()=>{
 const f=setup("google-dendreo"),a=f.run("status",{AP_CHANGE_MODE_BEFORE_STATUS:"dendreo-only"},{skipVerified:["agatt","dendreo"]});
 assert.equal(a.profile.syncMode,"dendreo-only");assert.equal(a.googleStatus.disabled,true);assert.equal(a.dendreoStatus.connected,true);assert.equal(a.agattStatus.connected,true);assert.ok(f.calls().every(c=>!c.includes("google")),f.calls().join(","));
});
test("malformed activity records do not pretend the user has never synchronized",()=>{
 for(const val of [null,[null,{time:"invalid",ok:true}],[{time:old,ok:true,dryRun:"true"}],[{time:old,ok:true,status:"error"}]]){const f=setup();f.put("sync-history.json",val);const a=f.run("activity");assert.equal(a.lastRun,null);assert.equal(a.activityUnavailable,true);}
});
test("a damaged newest result falls back to the last consistent real result, not a false success",()=>{
 const f=setup();f.put("last-real-sync.json",{...report(newer,false,"error"),ok:true});f.put("sync-history.json",[{...report(old,false,"partial"),dryRun:undefined}]);const a=f.run("activity");assert.equal(a.lastRun.time,old);assert.equal(a.lastRun.status,"partial");
});
test("history keeps the most recent 30 results even when legacy records are unsorted",()=>{
 const f=setup();const history=Array.from({length:35},(_,i)=>({...report(new Date(Date.parse(old)+i*1000).toISOString(),false,"success"),dryRun:undefined}));f.put("sync-history.json",history);const a=f.run("activity");assert.equal(a.history.length,30);assert.equal(a.history[0].time,history[34].time);assert.equal(a.history[29].time,history[5].time);assert.equal(a.lastRun.time,history[34].time);
});

test("expired AGATT session recovers once with saved password at actual UI status entry point",()=>{
 const f=setup(),a=f.run("status",{AP_STARTUP_STATE:"agatt-expired-password",AP_STARTUP_PASSWORD:"1",AP_STARTUP_COOKIE:"1"});
 assert.equal(a.agattStatus.connected,true);assert.equal(f.calls().filter(c=>c==="password.agatt").length,1);
 assert.ok(f.calls().includes("cookie.restore"));assert.ok(f.calls().includes("close.agatt"));
});
test("failed AGATT password stays disconnected without repeat or false green",()=>{
 const f=setup(),a=f.run("status",{AP_STARTUP_STATE:"agatt-password-rejected",AP_STARTUP_PASSWORD:"1"});
 assert.equal(a.agattStatus.connected,false);assert.equal(a.agattStatus.reconnect,true);
 assert.equal(f.calls().filter(c=>c==="password.agatt").length,1);
});
test("an existing login window and an absent saved password never trigger automatic submission",()=>{
 for(const env of [{AP_STARTUP_EXISTING:"agatt",AP_STARTUP_PASSWORD:"1"},{}]){
  const f=setup(),a=f.run("status",{AP_STARTUP_STATE:"agatt-expired-password",...env});
  assert.equal(a.agattStatus.connected,false);assert.ok(!f.calls().includes("password.agatt"));
 }
});