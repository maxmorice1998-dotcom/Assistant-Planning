"use strict";
const test=require("node:test"),assert=require("node:assert/strict"),vm=require("node:vm"),fs=require("node:fs"),path=require("node:path");
test("connection confirmation waits for the old browser to finish closing",async()=>{
 let finishClose,completed=false;
 const closing=new Promise(resolve=>{finishClose=resolve;});
 const manager={open:async()=>{},inspect:async()=>{},status:async()=>({connected:true,temporary:false}),closeDedicated:async()=>closing};
 const modules={"./runtime-config":{initialize(){},config:()=>({}),dataPath:name=>name},"./diagnostic-report":{},"./operation-lock":{create:()=>({fd:0}),ensureAvailable(){},assertOwned(){},release(){}},fs:{closeSync(){}},"./browser-manager":manager};
 const module={exports:{}};
 vm.runInNewContext(fs.readFileSync(path.join(__dirname,"..","ui-backend.js"),"utf8"),{module,require:n=>n==="./deployment-profile"?require("../deployment-profile"):modules[n],process:{on(){}} ,setTimeout});
 const response=module.exports.handle({action:"open-dendreo"}).then(result=>{completed=true;return result;});
 await new Promise(resolve=>setImmediate(resolve));assert.equal(completed,false);
 finishClose();assert.equal((await response).ok,true);
});
test("startup defers update when a sync is active, it must not close UI as an existing updater",async()=>{
 const rt={initialize(){},config:()=>({})},updater={updateInProgress:()=>false,check:async()=>({available:true}),install:async()=>{throw new Error("Une synchronisation est déjà en cours.");}};
 const module={exports:{}};
 vm.runInNewContext(fs.readFileSync(path.join(__dirname,"..","ui-backend.js"),"utf8"),{module,require:n=>n==="./deployment-profile"?require("../deployment-profile"):n==="./runtime-config"?rt:n==="./update-client"?updater:{},process:{on(){}} ,setTimeout});
 const r=await module.exports.handle({action:"startup"});assert.equal(r.updated,false);assert.equal(r.warning,true);
});
