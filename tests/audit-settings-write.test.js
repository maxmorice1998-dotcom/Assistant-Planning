"use strict";
const test=require("node:test"),assert=require("node:assert/strict"),fs=require("fs"),path=require("path");
const root=path.resolve(__dirname,"..");
process.env.SDIS_COLLEAGUES_TEST_DIR=fs.mkdtempSync(path.join(root,".audit-settings-"));
const rt=require("../runtime-config");
test("atomic preferences survive transient Windows sharing failures; permanent errors preserve old data",()=>{
 rt.writeJson("audit-settings.json",{mode:"old"});const pathName=rt.dataPath("audit-settings.json"),rename=fs.renameSync;
 let calls=0;
 try{
  fs.renameSync=(a,b)=>{if(b===pathName&&++calls<=2)throw Object.assign(new Error("synthetic sharing failure"),{code:"EPERM"});return rename(a,b);};
  rt.writeJson("audit-settings.json",{mode:"new"});assert.equal(calls,3);assert.equal(rt.readJson("audit-settings.json").mode,"new");
  fs.renameSync=(a,b)=>{if(b===pathName)throw Object.assign(new Error("synthetic disk failure"),{code:"ENOSPC"});return rename(a,b);};
  assert.throws(()=>rt.writeJson("audit-settings.json",{mode:"lost"}),/synthetic disk failure/);assert.equal(rt.readJson("audit-settings.json").mode,"new");assert.ok(!fs.existsSync(pathName+"."+process.pid+".tmp"));
 }finally{fs.renameSync=rename;}
});
