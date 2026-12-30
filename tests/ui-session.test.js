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

test("AGATT already verified: opening connection neither opens nor closes a browser",async()=>{
 const calls=[];const connected={connected:true,available:true,reason:"planning_loaded"};
 const manager={status:async()=>{calls.push("status");return connected;},inspect:async()=>calls.push("inspect"),open:async()=>{throw Error("Unnecessary login window");},closeDedicated:async()=>{throw Error("Would close existing browser");},captureManualAgatt:async()=>{throw Error("Unnecessary capture");}};
 const modules={"./runtime-config":{initialize(){},config:()=>({agentId:"p1"}),dataPath:name=>name},"./diagnostic-report":{},"./operation-lock":{create:()=>({fd:0}),ensureAvailable(){},assertOwned(){},release(){}},fs:{closeSync(){}},"./browser-manager":manager};
 const module={exports:{}};
 vm.runInNewContext(fs.readFileSync(path.join(__dirname,"..","ui-backend.js"),"utf8"),{module,require:n=>n==="./deployment-profile"?require("../deployment-profile"):modules[n],process:{on(){}} ,setTimeout});
 const r=await module.exports.handle({action:"open-agatt"});assert.equal(r.ok,true);assert.equal(r.status.connected,true);assert.deepEqual(calls,["status","inspect"]);
});

test("manual AGATT login follows authenticated home before confirming the connection",async()=>{
 const calls=[];let redirected=false;
 const finish=async success=>calls.push("finish."+success);
 finish.advance=async()=>{calls.push("roster");redirected=true;return true;};
 const manager={status:async()=>redirected?{connected:true,available:true,reason:"planning_loaded"}:{connected:false,available:true,temporary:true,reason:"planning_unavailable"},open:async()=>calls.push("open"),captureManualAgatt:async()=>finish,inspect:async()=>calls.push("inspect"),closeDedicated:async()=>calls.push("close")};
 const modules={"./runtime-config":{initialize(){},config:()=>({agentId:"p1"}),dataPath:name=>name},"./diagnostic-report":{},"./operation-lock":{create:()=>({fd:0}),ensureAvailable(){},assertOwned(){},release(){}},fs:{closeSync(){}},"./browser-manager":manager};
 const module={exports:{}};
 vm.runInNewContext(fs.readFileSync(path.join(__dirname,"..","ui-backend.js"),"utf8"),{module,require:n=>n==="./deployment-profile"?require("../deployment-profile"):modules[n],process:{on(){}} ,setTimeout});
 const r=await module.exports.handle({action:"open-agatt"});assert.equal(r.ok,true);
 assert.deepEqual(calls,["open","roster","inspect","finish.true","close"]);
});