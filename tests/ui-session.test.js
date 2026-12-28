"use strict";
const test=require("node:test"),assert=require("node:assert/strict"),vm=require("node:vm"),fs=require("node:fs"),path=require("node:path");
test("connection confirmation waits for the old browser to finish closing",async()=>{
 let finishClose,completed=false;
 const closing=new Promise(resolve=>{finishClose=resolve;});
 const manager={open:async()=>{},inspect:async()=>{},status:async()=>({connected:true,temporary:false}),closeDedicated:async()=>closing};
 const modules={"./runtime-config":{initialize(){},config:()=>({})},"./diagnostic-report":{},"./browser-manager":manager};
 const module={exports:{}};
 vm.runInNewContext(fs.readFileSync(path.join(__dirname,"..","ui-backend.js"),"utf8"),{module,require:n=>n==="./deployment-profile"?require("../deployment-profile"):modules[n],process:{on(){}} ,setTimeout});
 const response=module.exports.handle({action:"open-dendreo"}).then(result=>{completed=true;return result;});
 await new Promise(resolve=>setImmediate(resolve));assert.equal(completed,false);
 finishClose();assert.equal((await response).ok,true);
});
