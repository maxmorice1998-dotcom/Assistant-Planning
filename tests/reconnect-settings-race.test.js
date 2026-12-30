"use strict";
const test=require("node:test"),assert=require("node:assert/strict"),fs=require("fs"),path=require("path"),vm=require("vm"),{EventEmitter}=require("events"),{spawn}=require("child_process"),locks=require("../operation-lock");
const root=path.resolve(__dirname,"..");
function oauthFixture({newRefresh=null,oldCalendarMissing=false,failWrite="",calendarList=[{id:"old-calendar",description:"[SDIS-BOT]",accessRole:"owner"}]}={}){
 let state,authOptions;const writes=[],calls=[],savedFiles={},server=new EventEmitter();
 server.listen=(port,host,ready)=>{ready();return server;};server.address=()=>({port:12345});server.close=()=>{};
 const cfg={syncMode:"google-only",googleEmail:"old@example.test"};
 const rt={resolveCalendarId:async()=>{calls.push("resolve-calendar");return "old-calendar";},bindGoogleAuth(){},dataDir:"fixture",dataPath:n=>n,initialize(){},config:()=>({...cfg}),readProgramJson:()=>({clientId:"fake",clientSecret:"fake"}),hasSecret:()=>true,token:()=>({access_token:"old-access",refresh_token:"old-refresh",scope:"old-scope"}),readJson:(n,fallback)=>Object.hasOwn(savedFiles,n)?savedFiles[n]:n==="google-calendar.json"?{calendarId:"old-calendar"}:fallback,writeJson:(n,v)=>{if(n===failWrite)throw Error("Fixture interrupted write");savedFiles[n]=v;writes.push({n,v});},googleConnectionPending:()=>savedFiles["google-connection-state.json"]?.pending===true,saveSecret:(n,v,options)=>writes.push({n,v:JSON.parse(v),options}),alert:()=>({}),browserExe:()=> "fixture.exe"};
 class Auth {async getAccessToken(){return {token:"fixture-token"};}setCredentials(c){this.credentials=c;} async generateCodeVerifierAsync(){return {codeVerifier:"fake-verifier",codeChallenge:"fake-challenge"};} generateAuthUrl(opts){state=opts.state;authOptions=opts;return "https://example.test/authorize";}async getToken(){return {tokens:{access_token:"new-access",...(newRefresh?{refresh_token:newRefresh}:{})}};}}
 const api={calendars:{get:async()=>{calls.push("get");if(oldCalendarMissing)throw Object.assign(new Error("not found"),{response:{status:404}});return {data:{description:"[SDIS-BOT]"}};},insert:async()=>{calls.push("insert");return {data:{id:"created",summary:"SDIS-BOT"}};}},calendarList:{list:async()=>{calls.push("list");return {data:{items:calendarList}};}}};
 const google={auth:{OAuth2:Auth},calendar:()=>api,oauth2:()=>({userinfo:{get:async()=>({data:{email:"new@example.test"}})},tokeninfo:async()=>({data:{scope:"https://www.googleapis.com/auth/calendar.app.created"}})})};
 const module={exports:{}};
 const fakeSpawn=()=>{const child=new EventEmitter();child.pid=999;child.unref=()=>{};child.kill=()=>{};setImmediate(()=>{server.emit("request",{url:"/oauth2callback?state="+state+"&code=fixture-code"},{writeHead(){},end(){}});});return child;};
 const modules={http:{createServer:()=>server},fs:{mkdirSync(){},appendFileSync(){},readFileSync(){throw Error("No logo in fixture")}},child_process:{spawn:fakeSpawn},googleapis:{google},"./runtime-config":rt,"./deployment-profile":require("../deployment-profile"),"./browser-manager":{}};
 vm.runInNewContext(fs.readFileSync(path.join(root,"google-oauth-v2.js"),"utf8"),{__dirname:root,module,require:n=>modules[n]||require(n),process,URL,Buffer,setTimeout,clearTimeout,setImmediate});
 return {oauth:module.exports,auth:new Auth(),cfg,api,writes,calls,savedFiles,options:()=>authOptions};
}
test("a stale calendar ID from an old account does not block connecting a new writable calendar",async()=>{
 const f=oauthFixture({oldCalendarMissing:true,calendarList:[{id:"new-calendar",description:"[SDIS-BOT]",accessRole:"owner"}]});
 const result=await f.oauth.ensureCalendar(f.auth,{calendarMarker:"[SDIS-BOT]",calendarSummary:"SDIS-BOT"},true);
 assert.equal(result.calendarId,"new-calendar");assert.equal(f.calls.includes("insert"),false);
});
test("explicit Google login must never pair a new account access token with prior account refresh token",async()=>{
 const f=oauthFixture();
 await assert.rejects(f.oauth.connectGoogle(),/acces durable|accès durable/i);
 assert.equal(f.writes.length,0,"old account token and calendar must remain unchanged");
 assert.equal(f.options().prompt,"consent");
});
test("explicit successful account change saves only credentials issued for the new account",async()=>{
 const f=oauthFixture({newRefresh:"fresh-refresh",oldCalendarMissing:true,calendarList:[{id:"new-calendar",description:"[SDIS-BOT]",accessRole:"owner"}]});
 const result=await f.oauth.connectGoogle();
 assert.equal(result.email,"new@example.test");assert.equal(result.calendarId,"new-calendar");
 const saved=f.writes.find(x=>x.n==="google-token");
 assert.equal(saved.v.access_token,"new-access");assert.equal(saved.v.refresh_token,"fresh-refresh");assert.equal(saved.options?.replace,true);
});
test("saving a Dendreo preference during passive status verification waits and then persists",async()=>{
 const dir=fs.mkdtempSync(path.join(root,".settings-race-")),file=path.join(dir,"sync.lock");
 fs.writeFileSync(path.join(dir,"colleague-config.json"),JSON.stringify({syncMode:"google-dendreo",profileConfigured:true,reposCompensatoire:false}));
 const guard=locks.create(file,"status");let released=false;
 const release=()=>{if(!released){fs.closeSync(guard.fd);assert.equal(locks.release(file,guard),true);released=true;}};
 const child=spawn(process.execPath,[path.join(root,"ui-backend.js")],{cwd:root,windowsHide:true,env:{...process.env,SDIS_COLLEAGUES_TEST_DIR:dir,SDIS_DIAGNOSTIC_NO_WORKER:"1"},stdio:["pipe","pipe","pipe"]});
 let out="",error="",closed=false;child.stdout.on("data",b=>out+=b);child.stderr.on("data",b=>error+=b);
 const done=new Promise((resolve,reject)=>{child.on("error",reject);child.on("close",code=>{closed=true;resolve(code);});});
 child.stdin.end(JSON.stringify({action:"set-repos",value:true}));
 try{
  await new Promise(r=>setTimeout(r,1400));assert.equal(closed,false);assert.equal(locks.read(file).nonce,guard.meta.nonce);
  release();assert.equal(await done,0,error);assert.equal(JSON.parse(out).ok,true,out);
  assert.equal(JSON.parse(fs.readFileSync(path.join(dir,"colleague-config.json"),"utf8")).reposCompensatoire,true);
 }finally{release();await done;assert.equal(path.dirname(path.resolve(dir)),root);fs.rmSync(dir,{recursive:true,force:true});}
});test("changing Google account never chooses the old calendar among multiple writable matches",async()=>{
 const f=oauthFixture({newRefresh:"fresh-refresh",calendarList:[{id:"old-calendar",description:"[SDIS-BOT]",accessRole:"writer"},{id:"new-calendar",description:"[SDIS-BOT]",accessRole:"owner"}]});
 await assert.rejects(f.oauth.connectGoogle(),/Plusieurs calendriers/);assert.equal(f.writes.length,0);
});
test("read-only calendars never become the selected destination",async()=>{
 const f=oauthFixture({calendarList:[{id:"old-calendar",description:"[SDIS-BOT]",accessRole:"reader"}]});
 const result=await f.oauth.ensureCalendar(f.auth,{calendarMarker:"[SDIS-BOT]",calendarSummary:"SDIS-BOT"},false);
 assert.equal(result.pendingCreate,true);assert.equal(f.writes.length,0);assert.equal(f.calls.includes("insert"),false);
});
test("repeated calendar pagination stops without selecting or creating an agenda",async()=>{
 const f=oauthFixture();let count=0;f.api.calendarList.list=async()=>{count++;return {data:{items:[],nextPageToken:"loop"}};};
 await assert.rejects(f.oauth.ensureCalendar(f.auth,{calendarMarker:"[SDIS-BOT]",calendarSummary:"SDIS-BOT"},true),/Pagination/);
 assert.equal(count,2);assert.equal(f.writes.length,0);assert.equal(f.calls.includes("insert"),false);
});
test("explicit replacement of a Google token cannot inherit obsolete fields",()=>{
 const dir=fs.mkdtempSync(path.join(root,".oauth-replace-"));
 const fakeProcess={env:{SDIS_COLLEAGUES_TEST_DIR:dir},pid:process.pid,chdir(){}};
 const mod={exports:{}};
 const bridge={spawnSync:(exe,args,opts)=>({status:0,stdout:opts.input})};
 try{
  vm.runInNewContext(fs.readFileSync(path.join(root,"runtime-config.js"),"utf8"),{__dirname:root,module:mod,require:n=>n==="child_process"?bridge:require(n),process:fakeProcess,SharedArrayBuffer,Int32Array,Atomics});
  const rt=mod.exports;rt.saveSecret("google-token",JSON.stringify({access_token:"old-access",refresh_token:"old-refresh",scope:"old-scope",id_token:"old-id"}));
  rt.saveSecret("google-token",JSON.stringify({access_token:"new-access",refresh_token:"new-refresh"}),{replace:true});
  const result=rt.token();assert.equal(result.refresh_token,"new-refresh");assert.equal(result.scope,undefined);assert.equal(result.id_token,undefined);
  rt.saveSecret("google-token",JSON.stringify({access_token:"newer-access"}));assert.equal(rt.token().refresh_token,"new-refresh");
 }finally{assert.equal(path.dirname(path.resolve(dir)),root);fs.rmSync(dir,{recursive:true,force:true});}
});test("a hidden managed calendar is reused rather than creating a duplicate on login",async()=>{
 const f=oauthFixture();f.api.calendarList.list=async opts=>({data:{items:opts.showHidden?[{id:"old-calendar",description:"[SDIS-BOT]",accessRole:"owner",hidden:true}]:[]}});
 const result=await f.oauth.ensureCalendar(f.auth,{calendarMarker:"[SDIS-BOT]",calendarSummary:"SDIS-BOT"},true);
 assert.equal(result.calendarId,"old-calendar");assert.equal(result.created,false);assert.equal(f.calls.includes("insert"),false);
});
test("cached Google target with read-only access cannot remain falsely verified; hidden writer is recovered",async()=>{
 const dir=fs.mkdtempSync(path.join(root,".calendar-access-"));
 const mod={exports:{}},fakeProcess={env:{SDIS_COLLEAGUES_TEST_DIR:dir},pid:process.pid,chdir(){}};
 try{
  vm.runInNewContext(fs.readFileSync(path.join(root,"runtime-config.js"),"utf8"),{__dirname:root,module:mod,require,process:fakeProcess,SharedArrayBuffer,Int32Array,Atomics});
  const rt=mod.exports;rt.initialize();rt.writeJson("google-calendar.json",{calendarId:"old-reader",summary:"[SDIS-BOT]"});
  const api={calendars:{get:async()=>({data:{description:"[SDIS-BOT]"}})},calendarList:{get:async()=>({data:{accessRole:"reader",description:"[SDIS-BOT]"}}),list:async opts=>({data:{items:opts.showHidden?[{id:"new-writer",description:"[SDIS-BOT]",accessRole:"owner",hidden:true}]:[]}})}};
  assert.equal(await rt.resolveCalendarId(api),"new-writer");assert.equal(rt.calendarId(),"new-writer");
 }finally{assert.equal(path.dirname(path.resolve(dir)),root);fs.rmSync(dir,{recursive:true,force:true});}
});
test("a saved OAuth token for a different account must not verify or resolve its calendar",async()=>{const f=oauthFixture();const r=await f.oauth.status();assert.equal(r.connected,false);assert.equal(r.reconnect,true);assert.equal(r.reason,"account_mismatch");assert.equal(f.calls.includes("resolve-calendar"),false);assert.equal(f.writes.length,0);});
test("a managed calendar with no confirmed access role is never selected or silently duplicated",async()=>{const f=oauthFixture({calendarList:[{id:"ambiguous",description:"[SDIS-BOT]"}]});await assert.rejects(f.oauth.ensureCalendar(f.auth,{calendarMarker:"[SDIS-BOT]",calendarSummary:"SDIS-BOT"},true),/accès|acces|droits/i);assert.equal(f.writes.length,0);assert.equal(f.calls.includes("insert"),false);});

test("calendar resolution refuses missing writer proof and does not change the stored target",async()=>{const dir=fs.mkdtempSync(path.join(root,".calendar-proof-"));const mod={exports:{}},fakeProcess={env:{SDIS_COLLEAGUES_TEST_DIR:dir},pid:process.pid,chdir(){}};try{vm.runInNewContext(fs.readFileSync(path.join(root,"runtime-config.js"),"utf8"),{__dirname:root,module:mod,require,process:fakeProcess,SharedArrayBuffer,Int32Array,Atomics});const rt=mod.exports;rt.initialize();rt.writeJson("google-calendar.json",{calendarId:"old",summary:"SDIS-BOT"});const api={calendarList:{list:async()=>({data:{items:[{id:"ambiguous",description:"[SDIS-BOT]"}]}})}};await assert.rejects(rt.resolveCalendarId(api),/droits|inaccessible/i);assert.equal(rt.calendarId(),"old");}finally{assert.equal(path.dirname(path.resolve(dir)),root);fs.rmSync(dir,{recursive:true,force:true});}});
test("same verified Google account remains connected regardless of local email capitalization",async()=>{const f=oauthFixture();f.cfg.googleEmail="NEW@EXAMPLE.TEST";const r=await f.oauth.status();assert.equal(r.connected,true);assert.ok(f.calls.includes("resolve-calendar"));});
test("a saved token without any confirmed account identity cannot verify a calendar",async()=>{const f=oauthFixture();f.cfg.googleEmail="";const r=await f.oauth.status();assert.equal(r.connected,false);assert.equal(r.reason,"account_unverified");assert.equal(f.calls.includes("resolve-calendar"),false);});

test("an interrupted Google account transaction remains explicitly pending until a complete reconnection",async()=>{const f=oauthFixture({newRefresh:"fresh-refresh",failWrite:"colleague-config.json",calendarList:[{id:"new-calendar",description:"[SDIS-BOT]",accessRole:"owner"}]});await assert.rejects(f.oauth.connectGoogle(),/interrupted write/);assert.equal(f.savedFiles["google-connection-state.json"].pending,true);const r=await f.oauth.status();assert.equal(r.connected,false);assert.equal(r.reconnect,true);assert.equal(r.reason,"connection_interrupted");assert.equal(f.calls.includes("resolve-calendar"),false);});
test("a complete account switch commits the pending marker only after calendar, token and settings",async()=>{const f=oauthFixture({newRefresh:"fresh-refresh",calendarList:[{id:"new-calendar",description:"[SDIS-BOT]",accessRole:"owner"}]});await f.oauth.connectGoogle();const marks=f.writes.filter(x=>x.n==="google-connection-state.json");assert.equal(marks.length,2);assert.equal(marks[0].v.pending,true);assert.equal(marks[1].v.pending,false);assert.equal(f.writes[0].n,"google-connection-state.json");assert.equal(f.writes.at(-1).n,"google-connection-state.json");});
test("missing local calendar proof must ask for reconnection, not pretend there is a network outage",async()=>{const f=oauthFixture();f.cfg.googleEmail="new@example.test";f.api.calendarList.list=async()=>{throw new Error("Calendrier SDIS-BOT inaccessible.");};const r=await f.oauth.status();assert.equal(r.connected,false);assert.equal(r.temporary,false);assert.equal(r.reconnect,true);assert.equal(r.reason,"calendar_unverified");});
test("durable Google marker blocks raw token access when pending or damaged, and allows it only after commit",()=>{const dir=fs.mkdtempSync(path.join(root,".oauth-transaction-")),fakeProcess={env:{SDIS_COLLEAGUES_TEST_DIR:dir},pid:process.pid,chdir(){}},mod={exports:{}},bridge={spawnSync:(exe,args,opts)=>({status:0,stdout:opts.input})};try{vm.runInNewContext(fs.readFileSync(path.join(root,"runtime-config.js"),"utf8"),{__dirname:root,module:mod,require:n=>n==="child_process"?bridge:require(n),process:fakeProcess,SharedArrayBuffer,Int32Array,Atomics});const rt=mod.exports;rt.saveSecret("google-token",JSON.stringify({access_token:"synthetic"}),{replace:true});assert.equal(rt.token().access_token,"synthetic");for(const marker of [{schema:1,pending:true},null,{},[],{schema:2,pending:false},{schema:1,pending:"false"}]){rt.writeJson("google-connection-state.json",marker);assert.equal(rt.googleConnectionPending(),true);assert.throws(()=>rt.token(),/Reconnecter Google/);}fs.writeFileSync(rt.dataPath("google-connection-state.json"),"corrupt");assert.throws(()=>rt.token(),/Reconnecter Google/);rt.writeJson("google-connection-state.json",{schema:1,pending:false});assert.equal(rt.googleConnectionPending(),false);assert.equal(rt.token().access_token,"synthetic");}finally{assert.equal(path.dirname(path.resolve(dir)),root);fs.rmSync(dir,{recursive:true,force:true});}});
test("a real network outage remains temporary and does not ask for a new Google session",async()=>{const f=oauthFixture();f.cfg.googleEmail="new@example.test";f.api.calendarList.list=async()=>{throw Object.assign(new Error("socket hang up"),{code:"ECONNRESET"});};const r=await f.oauth.status();assert.equal(r.connected,false);assert.equal(r.temporary,true);assert.equal(r.reconnect,false);});
