"use strict";
const fs=require("fs"),path=require("path"),Module=require("module");
const root=path.resolve(__dirname,"../.."),rt=require(path.join(root,"runtime-config")),safety=require(path.join(root,"planning-safety"));
if(!process.env.SDIS_COLLEAGUES_TEST_DIR||!path.resolve(process.env.SDIS_COLLEAGUES_TEST_DIR).startsWith(root+path.sep))throw new Error("Isolation required");
rt.config=()=>({agentId:"p1",syncMode:"google-dendreo",profileConfigured:true,reposCompensatoire:false});rt.prepare=()=>{};rt.credentials=()=>{throw new Error("Unwanted Google access");};rt.token=()=>{throw new Error("Unwanted Google access");};
const fault=process.env.FAKE_AGATT_FAULT||"",now=new Date(),date=new Date(now.getFullYear(),now.getMonth(),now.getDate()+1),guardDate=String(date.getFullYear())+String(date.getMonth()+1).padStart(2,"0")+String(date.getDate()).padStart(2,"0");
let currentUrl=safety.AGATT_URL;
const tmjDates=Array.from({length:15},(_,i)=>new Date(Date.UTC(now.getFullYear(),now.getMonth(),now.getDate()+i+2)).toISOString().slice(0,10).replace(/-/g,""));const mixedGood=new Date(Date.UTC(now.getFullYear(),now.getMonth(),now.getDate()+17)).toISOString().slice(0,10).replace(/-/g,""),mixedBad=new Date(Date.UTC(now.getFullYear(),now.getMonth(),now.getDate()+18)).toISOString().slice(0,10).replace(/-/g,""),unknown=new Date(Date.UTC(now.getFullYear(),now.getMonth(),now.getDate()+19)).toISOString().slice(0,10).replace(/-/g,"");
function cells(year){const out=[];for(let t=Date.UTC(Number(year),0,1);t<Date.UTC(Number(year)+1,0,1);t+=86400000){const raw=new Date(t).toISOString().slice(0,10).replace(/-/g,""),id=(fault==="other-agent"?"p2":"p1")+"_"+raw,text=raw===guardDate?"G":fault==="tmj"?(tmjDates.includes(raw)?"TMJ":raw===mixedGood||raw===mixedBad?"TMJ\nG":raw===unknown?"MTA":""):"";out.push({id,code:text==="G"?"G":"",text});}if(fault==="missing-date")out.pop();return out;}
const page={url:()=>currentUrl,goto:async()=>{if(fault==="offline")throw new Error("offline");currentUrl=fault==="redirect"?"https://example.test/":safety.AGATT_URL;},waitForSelector:async()=>{},waitForFunction:async()=>{},evaluate:async(fn,...args)=>{
 const code=fn.toString();
 if(code.includes("const scrollables"))return;
 if(code.includes("const sc ="))return;
 if(code.includes("const months="))return {selected:String(args[0]),monthCount:fault==="missing-month"?11:12};
 if(code.includes("return { id: el.id"))return cells(args[1]);
 if(code.includes(".map(el => el.id)"))return cells(args[1]).map(c=>c.id);
 if(code.includes("infobulleOccupations"))return args[0].map(cell=>({cell,details:fault==="tooltip"?[]:fault==="tmj"&&cell.id.endsWith(mixedGood)?[{code:"Taux Moyen Journalier",hours:"00:00-00:00"},{code:"G",hours:"08:00-08:00",occupationType:"Garde"}]:fault==="tmj"&&cell.id.endsWith(mixedBad)?[{code:"Taux Moyen Journalier",hours:"00:00-00:00"}]:[{code:"G",hours:"08:00-08:00",occupationType:"Garde"}]}));
 if(code.includes("document.body.innerText"))return fault==="expired"?"Connexion : mot de passe":"Planning";
 throw new Error("Unknown synthetic page evaluation");
}};
const load=Module._load;
Module._load=function(name,parent,isMain){if(name==="googleapis")return {};if(name==="./browser-client")return {connect:async()=>({pages:async()=>[page],disconnect:async()=>{}})};return load.call(this,name,parent,isMain);};
