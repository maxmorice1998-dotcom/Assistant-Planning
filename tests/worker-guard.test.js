"use strict";
const test=require("node:test"),assert=require("node:assert/strict"),fs=require("fs"),path=require("path"),cp=require("child_process"),crypto=require("crypto"),model=require("../planning-model"),locks=require("../operation-lock");
const root=path.resolve(__dirname,".."),op=path.join(root,"operation-lock.js");
const makeDir=()=>fs.mkdtempSync(path.join(root,".quality-test-worker-"));
const delay=ms=>new Promise(r=>setTimeout(r,ms));
async function waitFor(fn,timeout=10000){const limit=Date.now()+timeout;while(Date.now()<limit){if(fn())return true;await delay(40);}return false;}
function parent(dir){
 const file=path.join(dir,"sync.lock"),guard=locks.create(file,"sync");
 return {file,guard,env:{...process.env,SDIS_COLLEAGUES_TEST_DIR:dir,SDIS_PARENT_SYNC_REQUIRED:"1",SDIS_PARENT_SYNC_GUARD:JSON.stringify(guard.meta),SDIS_RUN_ID:"current",SDIS_RUN_CACHE:path.join(dir,"snapshot.json"),SDIS_COMBINED_MAIL:"1",SDIS_DIAGNOSTIC_NO_WORKER:"1"},finish(){try{fs.closeSync(guard.fd);}catch{}locks.release(file,guard);}};
}
function run(p,fixture,script,args=[],extra={}){
 return cp.spawnSync(process.execPath,["--require",op,"--require",path.join(__dirname,"fixtures",fixture),path.join(root,script),...args],{encoding:"utf8",timeout:30000,env:{...p.env,...extra}});
}
function snapshot(dir){
 const date="20270102",entry={id:"p1_"+date,date,text:"G",shift:{kind:"24h",start:"08:00",end:"08:00",minutes:1440}};
 fs.writeFileSync(path.join(dir,"snapshot.json"),JSON.stringify({runId:"current",agentId:"p1",coverageVerified:true,capturedAt:new Date().toISOString(),guardWindow:{start:"20270101",end:"20270131"},observedIds:[entry.id,"p1_20270103"],observedDates:[date,"20270103"],uncertainDates:[],planning:model.buildPlanning([entry],false)}));
}
function afterLoss(dir,p){
 assert.equal(JSON.parse(fs.readFileSync(p.file,"utf8")).nonce,"fixture-other-owner");
 assert.equal(fs.existsSync(path.join(dir,"sync-worker.lock")),false,"child lease released after normal process exit");
 assert.equal(fs.existsSync(path.join(dir,"sync.lock")),true);
}
test("actual Google child cannot insert after its parent lock is replaced during an API read",()=>{
 const dir=makeDir(),p=parent(dir);snapshot(dir);const original=[{id:"personal",summary:"Private"}];fs.writeFileSync(path.join(dir,"fake-google.json"),JSON.stringify(original));
 try{const r=run(p,"audit-google-preload.cjs","sync.js",["--real","--google-from-snapshot"],{FAKE_GOOGLE_FAULT:"parent-lock-lost"});assert.notEqual(r.status,0);assert.match(r.stderr+r.stdout,/parent non confirmee/);assert.deepEqual(JSON.parse(fs.readFileSync(path.join(dir,"fake-google.json"))),original);assert.ok(!fs.existsSync(path.join(dir,"google-actions")));afterLoss(dir,p);}finally{p.finish();}
});
for(const script of ["sync-dendreo.js","cleanup-dendreo-stale.js"])test("actual Dendreo "+script+" cannot mutate after parent lock replaced",()=>{
 const dir=makeDir(),p=parent(dir);snapshot(dir);const original=[{id:"100000000123",start:"2027-01-03T00:00:00",end:"2027-01-04T00:00:00",title:"[SDIS-BOT] Garde",isIndispo:true},{id:"manual",start:"2027-01-04T12:00:00",end:"2027-01-04T13:00:00",title:"Private",isIndispo:false}];fs.writeFileSync(path.join(dir,"fake-dendreo.json"),JSON.stringify(original));
 try{const r=run(p,"audit-dendreo-preload.cjs",script,["--real"],{FAKE_DENDREO_FAULT:"parent-lock-lost"});assert.notEqual(r.status,0);assert.match(r.stderr+r.stdout,/parent non confirmee/);assert.deepEqual(JSON.parse(fs.readFileSync(path.join(dir,"fake-dendreo.json"))),original);const log=path.join(dir,"dendreo-actions");if(fs.existsSync(log))assert.doesNotMatch(fs.readFileSync(log,"utf8"),/^(create|delete) /m);afterLoss(dir,p);}finally{p.finish();}
});
test("actual Gmail child cannot send or replace the report after parent loss during account lookup",()=>{
 const dir=makeDir(),p=parent(dir),mail=path.join(dir,"mail.json");fs.writeFileSync(mail,JSON.stringify({ok:true,runId:"current",summary:{},services:{},changes:[]}));
 try{const r=run(p,"sync-mail-preload.cjs","send-combined-alerts.js",["--real"],{SDIS_RUN_MAIL:mail,SDIS_FIXTURE_PROFILE:"google-dendreo",SDIS_FIXTURE_MODE:"success",SDIS_AUDIT_FAULTS:JSON.stringify({"mail.parentLockLost":1})});assert.equal(r.status,0,r.stderr);assert.ok(!fs.existsSync(path.join(dir,"captured-mails.jsonl")));assert.ok(!fs.existsSync(path.join(dir,"mail-status.json")));afterLoss(dir,p);}finally{p.finish();}
});
test("Google PATCH and DELETE are also guarded at the call boundary",()=>{
 const dir=makeDir(),p=parent(dir),code=`const fs=require("fs"),path=require("path"),ops=require(${JSON.stringify(path.join(root,"calendar-operations.js"))}),rt=require(${JSON.stringify(path.join(root,"runtime-config.js"))});const lock=rt.dataPath("sync.lock"),m=JSON.parse(fs.readFileSync(lock,"utf8"));m.nonce="fixture-other-owner";fs.writeFileSync(lock,JSON.stringify(m));const ev={id:"managed",etag:"1",summary:"old",extendedProperties:{private:{source:"AGATT-SDIS",agattId:"p1_20270102"}}},body={...ev,summary:"new"};const api={events:{patch:async()=>{throw Error("UNEXPECTED PATCH")},delete:async()=>{throw Error("UNEXPECTED DELETE")}}};(async()=>{for(const task of [()=>ops.upsert(api,"fixture",body,ev),()=>ops.remove(api,"fixture",ev,"p1_20270102")]){try{await task();throw Error("unexpected success")}catch(e){if(!/parent non confirmee/.test(e.message))throw e;}}})().catch(e=>{console.error(e.message);process.exitCode=1;});`;
 try{const r=cp.spawnSync(process.execPath,["--require",op,"-e",code],{encoding:"utf8",timeout:10000,env:p.env});assert.equal(r.status,0,r.stderr);afterLoss(dir,p);}finally{p.finish();}
});
test("real parent exit recovers only after child exit; host may terminate descendants",async t=>{
 const dir=makeDir(),file=path.join(dir,"sync.lock"),worker=path.join(dir,"sync-worker.lock"),ready=path.join(dir,"ready"),release=path.join(dir,"release"),result=path.join(dir,"result");
 const childCode=`const fs=require("fs"),path=require("path"),l=require(${JSON.stringify(op)}),dir=process.env.SDIS_COLLEAGUES_TEST_DIR;fs.writeFileSync(path.join(dir,"ready"),String(process.pid));const t=setInterval(()=>{if(!fs.existsSync(path.join(dir,"release")))return;clearInterval(t);try{l.assertParentMutation();fs.writeFileSync(path.join(dir,"result"),"UNSAFE")}catch{fs.writeFileSync(path.join(dir,"result"),"blocked")}},25);setTimeout(()=>{clearInterval(t);process.exit(2)},15000).unref();`;
 const parentCode=`const fs=require("fs"),path=require("path"),cp=require("child_process"),l=require(${JSON.stringify(op)}),dir=process.env.SDIS_COLLEAGUES_TEST_DIR;const g=l.create(path.join(dir,"sync.lock"),"sync"),child=cp.spawn(process.execPath,["--require",${JSON.stringify(op)},"-e",${JSON.stringify(childCode)}],{stdio:"ignore",windowsHide:true,env:{...process.env,SDIS_PARENT_SYNC_REQUIRED:"1",SDIS_PARENT_SYNC_GUARD:JSON.stringify(g.meta)}});child.unref();const t=setInterval(()=>{if(fs.existsSync(path.join(dir,"ready"))){clearInterval(t);process.exit(0)}},20);setTimeout(()=>process.exit(3),8000).unref();`;
 try{
  const parentProcess=cp.spawn(process.execPath,["-e",parentCode],{stdio:"ignore",windowsHide:true,env:{...process.env,SDIS_COLLEAGUES_TEST_DIR:dir}});const code=await new Promise((resolve,reject)=>{const timeout=setTimeout(()=>{parentProcess.kill();reject(Error("fixture parent timed out"));},12000);parentProcess.once("error",e=>{clearTimeout(timeout);reject(e);});parentProcess.once("close",c=>{clearTimeout(timeout);resolve(c);});});assert.equal(code,0);assert.ok(fs.existsSync(ready));assert.ok(fs.existsSync(worker));const owner=JSON.parse(fs.readFileSync(file,"utf8"));assert.equal(locks.alive(owner.pid),false);if(!locks.workerActive(file)){const childMeta=JSON.parse(fs.readFileSync(worker,"utf8"));assert.equal(locks.alive(childMeta.pid),false);t.diagnostic("Host terminated the child along with the parent; independent live-worker test covers the surviving-child branch.");assert.equal(locks.removeIfOrphaned(file),true);assert.equal(locks.removeIfOrphaned(worker),true);return;}assert.equal(locks.removeIfOrphaned(file),false);assert.throws(()=>locks.create(file,"sync"),/cours/);assert.throws(()=>locks.create(file,"settings"),/cours/);assert.throws(()=>locks.ensureAvailable(file,"sync"),/cours/);
  fs.writeFileSync(release,"go");assert.ok(await waitFor(()=>fs.existsSync(result)&&!fs.existsSync(worker)));assert.equal(fs.readFileSync(result,"utf8"),"blocked");assert.equal(locks.removeIfOrphaned(file),true);const next=locks.create(file,"sync");fs.closeSync(next.fd);assert.equal(locks.release(file,next),true);
 }finally{if(fs.existsSync(ready)&&!fs.existsSync(release))fs.writeFileSync(release,"go");await waitFor(()=>!fs.existsSync(worker),10000);}
});
test("live/invalid worker blocks settings and updates even without parent; stale verified dead worker is recoverable",()=>{
 const dir=makeDir(),file=path.join(dir,"sync.lock"),worker=path.join(dir,"sync-worker.lock");
 fs.writeFileSync(worker,"invalid");assert.equal(locks.workerActive(file),true);assert.throws(()=>locks.ensureAvailable(file,"sync"));assert.throws(()=>locks.create(file,"settings"));
 const child=cp.spawnSync(process.execPath,["-e","process.stdout.write(String(process.pid))"],{encoding:"utf8"});assert.equal(child.status,0);const pid=Number(child.stdout);assert.equal(locks.alive(pid),false);
 fs.writeFileSync(worker,JSON.stringify({pid,date:new Date().toISOString(),type:"sync-worker",nonce:crypto.randomBytes(24).toString("hex")}));assert.equal(locks.workerActive(file),false);assert.equal(locks.ensureAvailable(file,"sync"),true);const g=locks.create(file,"sync");fs.closeSync(g.fd);assert.equal(locks.release(file,g),true);assert.equal(locks.removeIfOrphaned(worker),true);
});
test("required child cannot start without exact parent token; standalone CLI remains allowed",()=>{
 const dir=makeDir(),bad=cp.spawnSync(process.execPath,["--require",op,"-e","process.stdout.write('UNSAFE')"],{encoding:"utf8",env:{...process.env,SDIS_COLLEAGUES_TEST_DIR:dir,SDIS_PARENT_SYNC_REQUIRED:"1",SDIS_PARENT_SYNC_GUARD:""}});assert.notEqual(bad.status,0);assert.doesNotMatch(bad.stdout,/UNSAFE/);assert.equal(fs.existsSync(path.join(dir,"sync-worker.lock")),false);
 const ok=cp.spawnSync(process.execPath,["--require",op,"-e","process.stdout.write('standalone')"],{encoding:"utf8",env:{...process.env,SDIS_COLLEAGUES_TEST_DIR:dir,SDIS_PARENT_SYNC_REQUIRED:"",SDIS_PARENT_SYNC_GUARD:""}});assert.equal(ok.status,0,ok.stderr);assert.equal(ok.stdout,"standalone");
});

test("a real live worker prevents orphan reclamation after parent ownership is simulated dead",async()=>{
 const dir=makeDir(),p=parent(dir),worker=path.join(dir,"sync-worker.lock"),ready=path.join(dir,"ready"),release=path.join(dir,"release"),result=path.join(dir,"result");
 const code=`const fs=require("fs"),path=require("path"),l=require(${JSON.stringify(op)}),dir=process.env.SDIS_COLLEAGUES_TEST_DIR;fs.writeFileSync(path.join(dir,"ready"),String(process.pid));const t=setInterval(()=>{if(!fs.existsSync(path.join(dir,"release")))return;clearInterval(t);try{l.assertParentMutation();fs.writeFileSync(path.join(dir,"result"),"UNSAFE")}catch{fs.writeFileSync(path.join(dir,"result"),"blocked")}},25);setTimeout(()=>{clearInterval(t);process.exit(2)},15000).unref();`;
 const child=cp.spawn(process.execPath,["--require",op,"-e",code],{stdio:"ignore",windowsHide:true,env:p.env});
 const done=new Promise((resolve,reject)=>{child.once("error",reject);child.once("close",resolve)});
 try{
  assert.ok(await waitFor(()=>fs.existsSync(ready)&&fs.existsSync(worker)));const dead=cp.spawnSync(process.execPath,["-e","process.stdout.write(String(process.pid))"],{encoding:"utf8"});assert.equal(dead.status,0);const ghostPid=Number(dead.stdout);assert.equal(locks.alive(ghostPid),false);
  fs.writeFileSync(p.file,JSON.stringify({...p.guard.meta,pid:ghostPid}));assert.equal(locks.workerActive(p.file),true);assert.equal(locks.removeIfOrphaned(p.file),false);assert.throws(()=>locks.create(p.file,"settings"),/cours/);assert.throws(()=>locks.ensureAvailable(p.file,"sync"),/cours/);
  fs.writeFileSync(release,"go");assert.equal(await done,0);assert.equal(fs.readFileSync(result,"utf8"),"blocked");assert.equal(fs.existsSync(worker),false);assert.equal(locks.removeIfOrphaned(p.file),true);const next=locks.create(p.file,"sync");fs.closeSync(next.fd);assert.equal(locks.release(p.file,next),true);
 }finally{if(!fs.existsSync(release))fs.writeFileSync(release,"go");await done.catch(()=>{});p.finish();}
});

test("an accepted mock error mail whose parent is lost retains its dedupe reservation",()=>{
 const dir=makeDir(),mail=path.join(dir,"mail.json"),payload={ok:false,runId:"current",errorStage:"AGATT",errorMessage:"synthetic interruption",summary:{},services:{agatt:{status:"error",message:"synthetic interruption"}},changes:[]};
 const initial=parent(dir);fs.writeFileSync(mail,JSON.stringify(payload));const exec=(p,faults)=>run(p,"sync-mail-preload.cjs","send-combined-alerts.js",["--real"],{SDIS_RUN_MAIL:mail,SDIS_FIXTURE_PROFILE:"google-dendreo",SDIS_FIXTURE_MODE:"success",SDIS_AUDIT_FAULTS:JSON.stringify(faults)});
 try{
  const a=exec(initial,{"mail.parentLostAfterSend":1});assert.equal(a.status,0,a.stderr);afterLoss(dir,initial);assert.equal(JSON.parse(fs.readFileSync(path.join(dir,"sync-error-mail.json"),"utf8")).status,"sending");assert.equal(fs.readFileSync(path.join(dir,"captured-mails.jsonl"),"utf8").trim().split(/\r?\n/).length,1);assert.ok(!fs.existsSync(path.join(dir,"mail-status.json")));
 }finally{initial.finish();}
 // Explicit fixture-only removal of the fake replacement, never a user lock.
 assert.equal(JSON.parse(fs.readFileSync(initial.file,"utf8")).nonce,"fixture-other-owner");assert.equal(locks.workerActive(initial.file),false);fs.unlinkSync(initial.file);
 const next=parent(dir);fs.writeFileSync(mail,JSON.stringify(payload));
 try{const b=exec(next,{});assert.equal(b.status,0,b.stderr);assert.equal(JSON.parse(fs.readFileSync(path.join(dir,"mail-status.json"),"utf8")).duplicate,true);assert.equal(fs.readFileSync(path.join(dir,"captured-mails.jsonl"),"utf8").trim().split(/\r?\n/).length,1);}finally{next.finish();}
});
test("two simultaneous orphan claimants never delete the live replacement owner",async()=>{
 const dir=makeDir(),file=path.join(dir,"sync.lock"),start=path.join(dir,"start"),dead=cp.spawnSync(process.execPath,["-e","process.stdout.write(String(process.pid))"],{encoding:"utf8"});assert.equal(dead.status,0);const pid=Number(dead.stdout);assert.equal(locks.alive(pid),false);fs.writeFileSync(file,JSON.stringify({pid,date:new Date().toISOString(),type:"sync",nonce:crypto.randomBytes(24).toString("hex")}));
 const code=`const fs=require("fs"),path=require("path"),l=require(${JSON.stringify(op)}),dir=process.env.SDIS_COLLEAGUES_TEST_DIR,id=process.env.CLAIMANT,file=path.join(dir,"sync.lock");fs.writeFileSync(path.join(dir,"ready"+id),"ready");const timer=setInterval(()=>{if(!fs.existsSync(path.join(dir,"start")))return;clearInterval(timer);let g;try{g=l.create(file,"sync");}catch{fs.writeFileSync(path.join(dir,"result"+id),"refused");return;}fs.writeFileSync(path.join(dir,"result"+id),"owned");const wait=setInterval(()=>{if(!fs.existsSync(path.join(dir,"finish")))return;clearInterval(wait);try{l.assertOwned(file,g,"sync");fs.closeSync(g.fd);if(!l.release(file,g))throw Error("release");}catch{process.exitCode=2}},20)},20);setTimeout(()=>process.exit(3),10000).unref();`;
 const children=["a","b"].map(id=>cp.spawn(process.execPath,["-e",code],{stdio:"ignore",windowsHide:true,env:{...process.env,SDIS_COLLEAGUES_TEST_DIR:dir,CLAIMANT:id}}));
 const done=children.map(c=>new Promise((resolve,reject)=>{c.once("error",reject);c.once("close",resolve)}));
 try{assert.ok(await waitFor(()=>["a","b"].every(id=>fs.existsSync(path.join(dir,"ready"+id)))));fs.writeFileSync(start,"go");assert.ok(await waitFor(()=>["a","b"].every(id=>fs.existsSync(path.join(dir,"result"+id)))));assert.deepEqual(["a","b"].map(id=>fs.readFileSync(path.join(dir,"result"+id),"utf8")).sort(),["owned","refused"]);assert.ok(locks.alive(JSON.parse(fs.readFileSync(file,"utf8")).pid));}finally{fs.writeFileSync(start,"go");fs.writeFileSync(path.join(dir,"finish"),"go");assert.deepEqual(await Promise.all(done),[0,0]);}assert.equal(fs.existsSync(file),false);
});
