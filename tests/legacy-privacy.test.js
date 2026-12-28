"use strict";
const test=require("node:test"),assert=require("node:assert/strict"),vm=require("node:vm"),fs=require("node:fs"),path=require("node:path");
const root=path.join(__dirname,"..");
test("legacy report and flush never read data, create zip, or spawn worker",()=>{
 const never=()=>{throw Error("legacy diagnostic touched files or process")};
 const poison=new Proxy({}, {get:()=>never}); const module={exports:{}};
 vm.runInNewContext(fs.readFileSync(path.join(root,"diagnostic-report.js"),"utf8"),{module,require:key=>key==="path"?path:key==="crypto"?require("crypto"):poison,process:{argv:[]}});
 assert.equal(module.exports.reportError({error:"private example",action:"sync"}).disabled,true);
 assert.equal(module.exports.flushPending().disabled,true);
 assert.ok(!module.exports.safeMessage("Bearer SYNTHETIC_ABC").includes("SYNTHETIC_ABC"));
});
test("legacy worker cannot require Gmail, read or delete archives or send",async()=>{
 const module={exports:{}};vm.runInNewContext(fs.readFileSync(path.join(root,"diagnostic-worker.js"),"utf8"),{module,require(){throw Error("unexpected require")}});
 assert.equal((await module.exports.main()).disabled,true);
});
test("legacy recipient no longer configured",()=>assert.equal(JSON.parse(fs.readFileSync(path.join(root,"diagnostic-config.json"),"utf8")).supportEmail,""));