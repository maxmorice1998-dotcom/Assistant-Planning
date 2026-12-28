"use strict";
const fs=require("fs"),path=require("path"),Module=require("module");
const root=path.resolve(__dirname,"../.."),rt=require(path.join(root,"runtime-config"));
if(!process.env.SDIS_COLLEAGUES_TEST_DIR||!path.resolve(process.env.SDIS_COLLEAGUES_TEST_DIR).startsWith(root+path.sep))throw new Error("Isolation required");
const file=rt.dataPath("fake-google.json"),read=()=>JSON.parse(fs.readFileSync(file,"utf8")),write=v=>fs.writeFileSync(file,JSON.stringify(v)),call=k=>fs.appendFileSync(rt.dataPath("google-actions"),k+"\n");
rt.config=()=>({agentId:"p1",syncMode:"google-only",profileConfigured:true});rt.prepare=()=>{};rt.credentials=()=>({installed:{client_id:"test",client_secret:"test",redirect_uris:["http://localhost"]}});rt.token=()=>({access_token:"test"});rt.bindGoogleAuth=()=>{};rt.resolveCalendarId=async()=>"fake";
const api={events:{
 list:async()=>({data:{items:read()}}),
 insert:async({requestBody})=>{call("insert "+requestBody.id);if(process.env.FAKE_GOOGLE_FAULT==="insert")throw new Error("offline");const l=read();l.push({...requestBody,etag:"1"});write(l);if(process.env.FAKE_GOOGLE_FAULT==="crash-after-create"){fs.writeFileSync(rt.dataPath("accepted-before-crash"),String(process.pid));process.kill(process.pid,"SIGKILL");}return {data:requestBody};},
 get:async({eventId})=>{call("get "+eventId);const event=read().find(e=>e.id===eventId);if(!event)throw Object.assign(new Error("not found"),{code:404});return {data:event};},
 patch:async({eventId,requestBody},opts)=>{call("patch "+eventId);if(!opts.headers["If-Match"])throw new Error("Conditional update required");write(read().map(e=>e.id===eventId?{...e,...requestBody,etag:"2"}:e));return {data:requestBody};},
 delete:async({eventId},opts)=>{call("delete "+eventId);if(!opts.headers["If-Match"])throw new Error("Conditional delete required");write(read().filter(e=>e.id!==eventId));if(process.env.FAKE_GOOGLE_FAULT==="crash-after-delete"){fs.writeFileSync(rt.dataPath("accepted-delete-before-crash"),String(process.pid));process.kill(process.pid,"SIGKILL");}return {data:{}};}
}};
const load=Module._load;
Module._load=function(name,parent,isMain){if(name==="googleapis")return {google:{auth:{OAuth2:class{setCredentials(){}}},calendar:()=>api}};if(name==="./browser-client")return {connect:()=>{throw new Error("AGATT browser must not be used in snapshot stage")}};return load.call(this,name,parent,isMain);};
