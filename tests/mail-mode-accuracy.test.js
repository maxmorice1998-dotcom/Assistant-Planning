"use strict";
const test=require("node:test"),assert=require("node:assert/strict"),fs=require("node:fs"),path=require("node:path"),vm=require("node:vm");
const source=fs.readFileSync(path.resolve(__dirname,"../send-combined-alerts.js"),"utf8");
const mod={exports:{}},modules={fs:{},path,"./runtime-config":{prepare(){}},googleapis:{},"./google-oauth-v2":{},"./planning-model":require("../planning-model"),"./agatt-month-status":require("../agatt-month-status")};
vm.runInNewContext(source,{module:mod,require:(key)=>{if(!Object.hasOwn(modules,key))throw Error("Unexpected module "+key);return modules[key];},process:{env:{}},Buffer,Date,Intl});
const {compose}=mod.exports;
const services={agatt:{status:"ok"},google:{status:"ok"},dendreo:{status:"ok"}};
const calendar={ok:true,from:"2027-01-01",to:"2027-01-28",events:[{dates:["2027-01-05"],text:"Repos apr\u00e8s garde de nuit AGATT \u2014 Dendreo non confirm\u00e9",startTime:"08:00",endTime:"20:00",indispo:false,sourceOnly:true}]};
test("disabled Google does not generate a misleading Google changes section",()=>{
 const r=compose({ok:true,syncMode:"dendreo",services:{...services,google:{status:"disabled"}},calendar});
 assert.doesNotMatch(r.body,/GARDES AGATT\nAucune modification/);
 assert.doesNotMatch(r.html,/aria-label="GARDES AGATT"/);
});
test("failed Google does not imply a verified unchanged destination",()=>{
 const r=compose({ok:false,syncMode:"google-dendreo",services:{...services,google:{status:"error"}},calendar});
 assert.match(r.body,/Aucune action Google Agenda confirm\u00e9e/);
 assert.doesNotMatch(r.body,/GARDES AGATT\nAucune modification/);
});
test("optional Dendreo night rest has a rest badge rather than an invented guard",()=>{
 const r=compose({ok:false,services:{...services,dendreo:{status:"partial"}},calendar});
 assert.match(r.html,/mso-hide:all">Repos<\/div>/);
 assert.doesNotMatch(r.html,/mso-hide:all">Garde<\/div>/);
 assert.match(r.body,/non confirm\u00e9s en orange/);assert.match(r.body,/Repos apr\u00e8s garde de nuit AGATT/);
});
test("successful Google keeps its explicitly confirmed changes",()=>{
 const r=compose({ok:true,services,calendar,changes:[{service:"Google Agenda",operation:"added",date:"2027-01-05",label:"G"}]});
 assert.match(r.body,/05\/01\/2027 : garde ajout\u00e9e/);
});