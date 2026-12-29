"use strict";
const test=require("node:test"),assert=require("node:assert/strict"),fs=require("fs"),path=require("path"),{spawn}=require("child_process"),locks=require("../operation-lock"),d=require("../deployment-profile");
const root=path.resolve(__dirname,".."),preload=path.join(__dirname,"fixtures","sync-mail-preload.cjs");
function launch(dir){
 const child=spawn(process.execPath,["--require",preload,path.join(root,"background-sync.js")],{cwd:root,windowsHide:true,env:{...process.env,SDIS_COLLEAGUES_TEST_DIR:dir,SDIS_FIXTURE_MODE:"success",SDIS_FIXTURE_PROFILE:"google-only",SDIS_DIAGNOSTIC_NO_WORKER:"1"},stdio:["ignore","pipe","pipe"]});
 let stderr="",closed=false;child.stderr.on("data",b=>stderr+=b);
 const done=new Promise((resolve,reject)=>{child.on("error",reject);child.on("close",code=>{closed=true;resolve({code,stderr});});});
 return {done,closed:()=>closed};
}
for(const type of ["status","sync","settings"])test("scheduled entry point with "+type+" lock",async()=>{
 const dir=fs.mkdtempSync(path.join(root,".scheduled-race-")),file=path.join(dir,"sync.lock");
 fs.writeFileSync(path.join(dir,"colleague-config.json"),JSON.stringify({autoSyncMode:"daily",syncMode:"google-only",profileConfigured:true,agentId:"p1"}));
 const guard=locks.create(file,type);let released=false;
 const release=()=>{if(!released){fs.closeSync(guard.fd);assert.equal(locks.release(file,guard),true);released=true;}};
 const child=launch(dir);
 try{
  if(type==="status"){
   await new Promise(r=>setTimeout(r,1500));
   assert.equal(child.closed(),false,"scheduled sync must wait through passive connection verification");
   assert.equal(locks.read(file).nonce,guard.meta.nonce);
   release();
   const result=await child.done;assert.equal(result.code,0,result.stderr);
   const report=JSON.parse(fs.readFileSync(path.join(dir,"last-real-sync.json"),"utf8"));
   assert.equal(report.ok,true);assert.equal(report.services.google.status,"ok");
  }else{
   const result=await child.done;assert.equal(result.code,0,result.stderr);
   assert.equal(locks.read(file).nonce,guard.meta.nonce);
   assert.equal(fs.existsSync(path.join(dir,"last-real-sync.json")),false);
  }
 }finally{release();await child.done;assert.equal(path.dirname(path.resolve(dir)),root);fs.rmSync(dir,{recursive:true,force:true});}
});
test("changing only mode without passing URLs preserves configured organization",()=>{
 const old={syncMode:"google-only",agattUrl:"https://agatt.example.test/register/index.php?a=gardeExercice",dendreoBaseUrl:"https://training.example.test/"};
 const next=d.fromSettings({syncMode:"google-dendreo"},old);
 assert.equal(next.agattUrl,old.agattUrl);assert.equal(next.dendreoBaseUrl,old.dendreoBaseUrl);
 assert.equal(d.profile(next).compatible,false);
});test("an update starting while scheduled sync waits never reaches either service",async()=>{
 const dir=fs.mkdtempSync(path.join(root,".scheduled-race-")),file=path.join(dir,"sync.lock"),update=path.join(dir,"update.lock");
 fs.writeFileSync(path.join(dir,"colleague-config.json"),JSON.stringify({autoSyncMode:"daily",syncMode:"google-only",profileConfigured:true,agentId:"p1"}));
 const status=locks.create(file,"status");let released=false,u=null;
 const release=()=>{if(!released){fs.closeSync(status.fd);assert.equal(locks.release(file,status),true);released=true;}};
 const child=launch(dir);
 try{
  await new Promise(r=>setTimeout(r,1400));assert.equal(child.closed(),false);
  u=locks.create(update,"update");release();const result=await child.done;
  assert.equal(result.code,0,result.stderr);assert.equal(locks.read(update).nonce,u.meta.nonce);
  assert.equal(fs.existsSync(path.join(dir,"audit-calls.jsonl")),false);
  assert.equal(fs.existsSync(path.join(dir,"last-real-sync.json")),false);
 }finally{release();if(u){fs.closeSync(u.fd);locks.release(update,u);}await child.done;assert.equal(path.dirname(path.resolve(dir)),root);fs.rmSync(dir,{recursive:true,force:true});}
});
test("manual UI synchronization waits for passive verification too",async()=>{
 const dir=fs.mkdtempSync(path.join(root,".scheduled-race-")),file=path.join(dir,"sync.lock");
 fs.writeFileSync(path.join(dir,"colleague-config.json"),JSON.stringify({syncMode:"google-only",profileConfigured:true,agentId:"p1"}));
 const status=locks.create(file,"status");let released=false;
 const release=()=>{if(!released){fs.closeSync(status.fd);assert.equal(locks.release(file,status),true);released=true;}};
 const child=spawn(process.execPath,["--require",preload,path.join(root,"ui-backend.js")],{cwd:root,windowsHide:true,env:{...process.env,SDIS_COLLEAGUES_TEST_DIR:dir,SDIS_FIXTURE_MODE:"success",SDIS_FIXTURE_PROFILE:"google-only",SDIS_DIAGNOSTIC_NO_WORKER:"1"},stdio:["pipe","pipe","pipe"]});
 let out="",error="",closed=false;child.stdout.on("data",b=>out+=b);child.stderr.on("data",b=>error+=b);
 const done=new Promise((resolve,reject)=>{child.on("error",reject);child.on("close",code=>{closed=true;resolve(code);});});
 child.stdin.end(JSON.stringify({action:"synchronize"}));
 try{await new Promise(r=>setTimeout(r,1400));assert.equal(closed,false);assert.equal(locks.read(file).nonce,status.meta.nonce);release();assert.equal(await done,0,error);assert.equal(JSON.parse(out).ok,true,out);}
 finally{release();await done;assert.equal(path.dirname(path.resolve(dir)),root);fs.rmSync(dir,{recursive:true,force:true});}
});