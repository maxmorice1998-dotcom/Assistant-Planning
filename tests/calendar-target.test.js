"use strict";
const test=require("node:test"),assert=require("node:assert/strict"),fs=require("fs"),path=require("path");
const root=path.resolve(__dirname,"..");
test("a missing Google calendar with multiple marked replacements is not selected arbitrarily",async()=>{
 const data=fs.mkdtempSync(path.join(root,".test-target-"));const old=process.env.SDIS_COLLEAGUES_TEST_DIR;process.env.SDIS_COLLEAGUES_TEST_DIR=data;
 try{
  const rt=require("../runtime-config");rt.initialize();rt.writeJson("google-calendar.json",{calendarId:"missing",summary:"legacy"});
  const api={calendars:{get:async()=>{throw Object.assign(new Error("not found"),{response:{status:404}});}},calendarList:{list:async()=>({data:{items:[{id:"A",summary:"[SDIS-BOT]",accessRole:"writer"},{id:"B",description:"[SDIS-BOT]",accessRole:"owner"}]}})}};
  await assert.rejects(rt.resolveCalendarId(api),/Plusieurs calendriers/);assert.equal(rt.calendarId(),"missing");
 }finally{if(old===undefined)delete process.env.SDIS_COLLEAGUES_TEST_DIR;else process.env.SDIS_COLLEAGUES_TEST_DIR=old;assert.equal(path.dirname(path.resolve(data)),root);fs.rmSync(data,{recursive:true,force:true});}
});