"use strict";
const test=require("node:test"),assert=require("node:assert/strict"),fs=require("fs"),path=require("path"),{spawn}=require("child_process"),d=require("../deployment-profile"),locks=require("../operation-lock");
const root=path.resolve(__dirname,"..");
test("a second mode change waits for a concurrent connection check but never bypasses sync or update",async()=>{
 const dir=fs.mkdtempSync(path.join(root,".profile-ui-")),file=path.join(dir,"sync.lock");
 const invoke=async request=>{
  const child=spawn(process.execPath,[path.join(root,"ui-backend.js")],{cwd:root,windowsHide:true,env:{...process.env,SDIS_COLLEAGUES_TEST_DIR:dir,SDIS_DIAGNOSTIC_NO_WORKER:"1"},stdio:["pipe","pipe","pipe"]});
  let stdout="",stderr="";child.stdout.on("data",b=>stdout+=b);child.stderr.on("data",b=>stderr+=b);
  const done=new Promise((resolve,reject)=>{child.on("error",reject);child.on("close",resolve)});
  child.stdin.end(JSON.stringify(request));assert.equal(await done,0,stderr);return JSON.parse(stdout);
 };
 let guard=null;
 const acquire=type=>guard=locks.create(file,type);
 const release=()=>{if(guard){fs.closeSync(guard.fd);assert.equal(locks.release(file,guard),true);guard=null;}};
 const save=mode=>invoke({action:"save-profile",syncMode:mode,agattUrl:d.DEFAULT_AGATT,dendreoBaseUrl:d.DEFAULT_DENDREO});
 try{
  assert.equal((await save("google-only")).ok,true);
  for(const mode of ["dendreo-only","google-dendreo","google-only","google-dendreo"]){
   acquire("status");let settled=false;
   const pending=save(mode).then(r=>{settled=true;return r;});
   await new Promise(r=>setTimeout(r,1400));
   const previous=await invoke({action:"get-profile"});assert.notEqual(previous.profile.syncMode,mode);
   assert.equal(settled,false,"save must wait for active status owner");
   assert.equal(locks.read(file).type,"status");release();
   const result=await pending;assert.equal(result.ok,true,JSON.stringify(result));assert.equal(result.profile.syncMode,mode);
   assert.equal((await invoke({action:"get-profile"})).profile.syncMode,mode);
  }
  for(const type of ["sync","settings"]){acquire(type);const result=await save("google-only");assert.equal(result.ok,false);assert.equal((await invoke({action:"get-profile"})).profile.syncMode,"google-dendreo");assert.equal(locks.read(file).type,type);release();}
  const update=path.join(dir,"update.lock"),u=locks.create(update,"update");try{const result=await save("google-only");assert.equal(result.ok,false);assert.equal((await invoke({action:"get-profile"})).profile.syncMode,"google-dendreo");assert.equal(locks.read(update).type,"update");}finally{fs.closeSync(u.fd);locks.release(update,u);}
 }finally{release();assert.equal(path.dirname(path.resolve(dir)),root);fs.rmSync(dir,{recursive:true,force:true});}
});