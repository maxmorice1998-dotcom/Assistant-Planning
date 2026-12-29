"use strict";
const test=require("node:test"),assert=require("node:assert/strict"),vm=require("node:vm"),fs=require("node:fs"),path=require("node:path");
function manager({missing=false,failed=false,body="[]",type="application/json",responseUrl="https://formation.pompiers-14.org/formateurs/1/events",loginFirst=false,networkError=false,lockActive=false,currentAgenda="https://formation.pompiers-14.org/formateurs/1/agenda"}={}){
 const state={dendreo:{connected:true}};
 const runtime={root:__dirname,ports:{dendreo:19223},initialize(){},profile:()=>"profile",browserExe:()=>"chrome.exe",config:()=>({dendreoUrl:"https://formation.pompiers-14.org/formateurs/1/agenda"}),verifyBrowser(){if(missing)throw Error("closed");},readJson:()=>state,writeJson:(name,value)=>Object.assign(state,value),dataPath:name=>name};
 const page={url:()=>currentAgenda,evaluate:async fn=>fn()};
 const loginPage={url:()=>"https://formation.pompiers-14.org/login/formateur",evaluate:async()=>{throw Error("Stale login tab selected");}};
 const browser={pages:async()=>loginFirst?[loginPage,page]:[page],disconnect:async()=>{}};
 const module={exports:{}};
 const {EventEmitter}=require("node:events");
 const modules={"./runtime-config":runtime,fs:{appendFileSync(){},mkdirSync(){}},net:{connect(){const sock=new EventEmitter();sock.setTimeout=()=>{};sock.destroy=()=>{};queueMicrotask(()=>sock.emit(missing?"error":"connect"));return sock;}},child_process:{spawn(){missing=false;const child=new EventEmitter();child.unref=()=>{};queueMicrotask(()=>child.emit("spawn"));return child;}},"./operation-lock":{ensureAvailable(){if(lockActive)throw Error("locked");}},puppeteer:{connect:async()=>{if(failed)throw Error("offline");return browser;}}};
 vm.runInNewContext(fs.readFileSync(path.join(__dirname,"..","browser-manager.js"),"utf8"),{
  module,require:name=>name==="./planning-safety"?require("../planning-safety"):name==="./deployment-profile"?require("../deployment-profile"):name==="./agatt-view"?require("../agatt-view"):modules[name],URL,URLSearchParams,AbortSignal,setTimeout,clearTimeout,process:{env:{}},
  location:{href:page.url(),origin:"https://formation.pompiers-14.org",pathname:new URL(currentAgenda).pathname},
  document:{querySelector:()=>null,body:{innerText:"Agenda"}},window:{config_agenda:{events_url:"/formateurs/1/events"}},
  fetch:async()=>{if(networkError)throw Error("network unavailable");return {ok:true,url:responseUrl,headers:{get:()=>type},text:async()=>body};}
 });return module.exports;
}
test("closed browser cannot turn a remembered Dendreo session green",async()=>{
 const status=await manager({missing:true}).status("dendreo");assert.equal(status.connected,false);assert.equal(status.temporary,true);
});
test("temporary verification error cannot reuse a remembered connected status",async()=>{
 const status=await manager({failed:true}).status("dendreo");assert.equal(status.connected,false);assert.equal(status.temporary,true);
});
for(const options of [{body:'{"error":"login_required"}'},{body:"<html>Login</html>",type:"text/html"},{body:"not json"},{responseUrl:"https://formation.pompiers-14.org/login/formateur"}])test(`reject unauthenticated agenda response ${JSON.stringify(options)}`,async()=>{
 const status=await manager(options).status("dendreo");assert.equal(status.connected,false);assert.equal(status.reconnect,true);
});
test("a verified empty agenda still confirms a valid Dendreo session",async()=>{
 const status=await manager().status("dendreo");assert.equal(status.connected,true);assert.equal(status.temporary,false);
});
test("an old login tab cannot hide an authenticated Dendreo agenda",async()=>{
 assert.equal((await manager({loginFirst:true}).status("dendreo")).connected,true);
});
test("network interruption needs another verification rather than a new login",async()=>{
 const status=await manager({networkError:true}).status("dendreo");assert.equal(status.connected,false);assert.equal(status.temporary,true);assert.equal(status.reconnect,false);
});
test("an old AGATT authentication tab does not hide a loaded planning",async()=>{
 const module={exports:{}};
 const pages=[{url:()=>"https://auth.sdis14.fr/login"},{url:()=>"https://agatt-prod.sdis14.fr/register/index.php?a=gardeExercice",evaluate:async()=>({url:"https://agatt-prod.sdis14.fr/register/index.php?a=gardeExercice",login:false,cells:28,ids:["p1"]})}];
 const modules={"./runtime-config":{ports:{agatt:19222},config:()=>({agentId:"p1"}),verifyBrowser(){},initialize(){},readJson:()=>({}),writeJson(){},dataPath:n=>n},fs:{appendFileSync(){}},net:{},child_process:{},"./agatt-session":{observe:async()=>{},save:async()=>{}},puppeteer:{connect:async()=>({pages:async()=>pages,disconnect:async()=>{}})}};
 vm.runInNewContext(fs.readFileSync(path.join(__dirname,"..","browser-manager.js"),"utf8"),{module,require:n=>n==="./planning-safety"?require("../planning-safety"):n==="./deployment-profile"?require("../deployment-profile"):n==="./agatt-view"?require("../agatt-view"):modules[n],URL,setTimeout,clearTimeout,process:{env:{}}});
 assert.equal((await module.exports.status("agatt")).connected,true);
});
test("an opened agenda of another trainer never becomes connected",async()=>{
 const status=await manager({currentAgenda:"https://formation.pompiers-14.org/formateurs/2/agenda"}).status("dendreo");
 assert.equal(status.connected,false);assert.equal(status.reason,"wrong_agenda");assert.equal(status.reconnect,false);
});
test("another AGATT agent does not replace the configured agent or save the session",async()=>{
 const module={exports:{}};let saved=0,configWrites=0;
 const page={url:()=>"https://agatt-prod.sdis14.fr/register/index.php?a=gardeExercice",evaluate:async()=>({url:"https://agatt-prod.sdis14.fr/register/index.php?a=gardeExercice",login:false,cells:10,ids:["p2"]})};
 const modules={"./runtime-config":{ports:{agatt:19222},config:()=>({agentId:"p1"}),verifyBrowser(){},initialize(){},readJson:()=>({}),writeJson:n=>{if(n==="colleague-config.json")configWrites++;},dataPath:n=>n},fs:{appendFileSync(){}},net:{},child_process:{},"./agatt-session":{observe:async()=>{},save:async()=>{saved++;}},puppeteer:{connect:async()=>({pages:async()=>[page],disconnect:async()=>{}})}};
 vm.runInNewContext(fs.readFileSync(path.join(__dirname,"..","browser-manager.js"),"utf8"),{module,require:n=>n==="./planning-safety"?require("../planning-safety"):n==="./deployment-profile"?require("../deployment-profile"):n==="./agatt-view"?require("../agatt-view"):modules[n],URL,setTimeout,clearTimeout,process:{env:{}}});
 const result=await module.exports.status("agatt");assert.equal(result.connected,false);assert.equal(result.reason,"wrong_agent");assert.equal(saved,0);assert.equal(configWrites,0);
});
function agattStatusFixture(samples){
 const module={exports:{}},cached={agatt:{connected:true}},counts={verify:0,connect:0,save:0,write:0,read:0};
 const page={url:()=>samples[Math.min(counts.read,samples.length-1)].url,evaluate:async()=>{const sample=samples[Math.min(counts.read++,samples.length-1)];return sample.hang?new Promise(()=>{}):sample;}};
 const modules={"./runtime-config":{ports:{agatt:19222},config:()=>({agentId:"p1"}),verifyBrowser(){counts.verify++;},initialize(){},readJson:()=>cached,writeJson(){counts.write++;},dataPath:n=>n},fs:{appendFileSync(){}},net:{},child_process:{},"./agatt-session":{observe:async()=>{},save:async()=>{counts.save++;}},puppeteer:{connect:async()=>{counts.connect++;return {pages:async()=>[page],disconnect:async()=>{}}}}};
 vm.runInNewContext(fs.readFileSync(path.join(__dirname,"..","browser-manager.js"),"utf8"),{module,require:n=>n==="./planning-safety"?require("../planning-safety"):n==="./deployment-profile"?require("../deployment-profile"):n==="./agatt-view"?require("../agatt-view"):modules[n],URL,setTimeout,clearTimeout,process:{env:{}}});
 return {manager:module.exports,counts};
}
const agattUrl="https://agatt-prod.sdis14.fr/register/index.php?a=gardeExercice";
test("AGATT loading is temporary, never overwrites the remembered session",async()=>{
 const {manager,counts}=agattStatusFixture([{url:agattUrl,login:false,cells:0,ids:[]}]);
 const s=await manager.status("agatt");assert.equal(s.connected,false);assert.equal(s.temporary,true);assert.equal(s.reconnect,false);assert.equal(s.reason,"planning_unavailable");assert.equal(counts.save,0);assert.equal(counts.write,0);
});
test("AGATT delayed planning loads using the same verified browser",async()=>{
 const {manager,counts}=agattStatusFixture([{url:agattUrl,login:false,cells:0,ids:[]},{url:agattUrl,login:false,cells:30,ids:[]},{url:agattUrl,login:false,cells:30,ids:["p1"]}]);
 const s=await manager.status("agatt",{waitMs:1000});assert.equal(s.connected,true);assert.equal(counts.verify,1);assert.equal(counts.connect,1);assert.equal(counts.save,1);assert.equal(counts.read,3);
});
test("an auth host loading without a login form is not an expired session",async()=>{
 const {manager,counts}=agattStatusFixture([{url:"https://auth.sdis14.fr/login",login:false,cells:0,ids:[]}]);
 const s=await manager.status("agatt");assert.equal(s.temporary,true);assert.equal(s.reconnect,false);assert.equal(counts.write,0);
});
test("an actual AGATT login form requires reconnect without waiting",async()=>{
 const {manager,counts}=agattStatusFixture([{url:"https://auth.sdis14.fr/login",login:true,cells:0,ids:[]}]);
 const s=await manager.status("agatt",{waitMs:1000});assert.equal(s.reason,"auth_page");assert.equal(s.reconnect,true);assert.equal(s.temporary,false);assert.equal(counts.read,1);assert.equal(counts.save,0);
});

test("a stalled AGATT DOM read reaches the bounded wait without false reconnect",async()=>{
 const {manager,counts}=agattStatusFixture([{url:agattUrl,login:false,cells:0,ids:[],hang:true}]);
 const start=Date.now(),s=await manager.status("agatt",{waitMs:40});
 assert.equal(s.connected,false);assert.equal(s.temporary,true);assert.equal(s.reconnect,false);assert.ok(Date.now()-start<1000);assert.equal(counts.save,0);
});
