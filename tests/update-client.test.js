"use strict";
const test=require("node:test"),assert=require("node:assert/strict"),fs=require("node:fs"),path=require("node:path"),vm=require("node:vm"),{PassThrough}=require("node:stream"),{EventEmitter}=require("node:events");
const CHANNEL="https://github.com/maxmorice1998-dotcom/Assistant-Planning/releases/download/transactional-channel/update-manifest.json",TAG="transactional-stable",pkg=v=>"https://github.com/maxmorice1998-dotcom/Assistant-Planning/releases/download/v"+v+"-transactional/AssistantPlanning-app.zip";
function client(routes,settings={}){
 const calls=[],progress=[],requests=[];
 const https={get(url,options,callback){
  const req=new EventEmitter();req.destroy=error=>req.emit("error",error);
  const address=String(url);calls.push(address);if(settings.onRequest)settings.onRequest(address);requests.push({url:address,headers:{...options.headers}});
  queueMicrotask(()=>{
   const parsed=new URL(address),nonce=parsed.searchParams.get("_ap_nonce");const anchorRequest=parsed.origin+parsed.pathname===CHANNEL&&parsed.searchParams.size===1&&/^[a-f0-9]{32}$/.test(nonce||"");
   const route=routes[address]||(anchorRequest?routes[CHANNEL]:null);if(!route){req.emit("error",new Error("Unexpected URL "+address));return;}
   const res=new PassThrough();res.statusCode=route.status||200;res.headers=route.headers||{};
   callback(res);if(route.cut){res.write(route.body||"");queueMicrotask(()=>res.destroy(new Error("network interrupted")));}else res.end(route.body||"");
  });return req;
 }};
 const rt={writeJson(name,value){if(name==="update-progress.json")progress.push({...value});},parseJson:JSON.parse,readProgramJson(name){return name==="app-version.json"?{version:settings.currentVersion||"1.0.39"}:{manifestUrl:settings.manifestUrl||CHANNEL,channel:settings.channel||TAG};},dataDir:settings.dataDir||__dirname,dataPath:name=>path.join(settings.dataDir||__dirname,name)};
 const module={exports:{}};
 vm.runInNewContext(fs.readFileSync(path.join(__dirname,"..","update-client.js"),"utf8"),{module,require:name=>name==="https"?https:name==="./runtime-config"?rt:name==="./operation-lock"?require("../operation-lock"):require(name),URL,Buffer,process,setTimeout:settings.setTimeout||setTimeout,console});
 return {api:module.exports,calls,progress,requests};
}
test("update check follows the GitHub manifest redirects and detects v40",async()=>{
 const {api,calls}=client({
  [CHANNEL]:{status:302,headers:{location:"https://release-assets.githubusercontent.com/v40/manifest"}},
  "https://release-assets.githubusercontent.com/v40/manifest":{status:302,headers:{location:"https://objects.githubusercontent.com/manifest"}},
  "https://objects.githubusercontent.com/manifest":{body:JSON.stringify({version:"1.0.40",channel:TAG,app:{url:pkg("1.0.40"),sha256:"a".repeat(64),size:4}})}
 });
 const result=await api.check();assert.equal(result.available,true);assert.equal(result.version,"1.0.40");assert.equal(calls.length,3);
});
test("package download follows redirects and writes the actual bytes",async()=>{
 const {api}=client({"https://github.test/package":{status:302,headers:{location:"https://assets.test/package"}},"https://assets.test/package":{body:"PK test payload",headers:{"content-length":"15"}}});
 const dir=fs.mkdtempSync(path.join(__dirname,"..",".installer-test-download-")),file=path.join(dir,"package.zip");
 try{await api.download("https://github.test/package",file);assert.equal(fs.readFileSync(file,"utf8"),"PK test payload");}
 finally{fs.rmSync(dir,{recursive:true,force:true});}
});
test("reject insecure redirects and redirect loops",async()=>{
 const insecure=client({"https://github.test/package":{status:302,headers:{location:"http://assets.test/package"}}});
 await assert.rejects(insecure.api.fetchJson("https://github.test/package"),/non sécurisé/);
 const loop=client({"https://github.test/package":{status:302,headers:{location:"/package"}}});
 await assert.rejects(loop.api.fetchJson("https://github.test/package"),/Redirection/);assert.equal(loop.calls.length,9);
});
test("a truncated download fails and removes its incomplete file",async()=>{
 const {api}=client({"https://assets.test/package":{body:"short",headers:{"content-length":"100"}}});
 const dir=fs.mkdtempSync(path.join(__dirname,"..",".installer-test-download-")),file=path.join(dir,"package.zip");
 try{await assert.rejects(api.download("https://assets.test/package",file),/incomplet/);assert.equal(fs.existsSync(file),false);}
 finally{fs.rmSync(dir,{recursive:true,force:true});}
});

test("download publishes byte progress for the update screen",async()=>{
 const {api,progress}=client({"https://assets.test/package":{body:"payload",headers:{"content-length":"7"}}});
 const dir=fs.mkdtempSync(path.join(__dirname,"..",".installer-test-progress-"));
 try{await api.download("https://assets.test/package",path.join(dir,"package.zip"));assert.equal(progress.at(-1).downloaded,7);assert.equal(progress.at(-1).total,7);assert.ok(Date.parse(progress.at(-1).updatedAt));}
 finally{fs.rmSync(dir,{recursive:true,force:true});}
});

test("failed integrity verification releases only its update lock",async()=>{
 const dir=fs.mkdtempSync(path.join(__dirname,"..",".installer-test-update-failure-"));
 fs.writeFileSync(path.join(dir,"update.lock"),JSON.stringify({pid:99999999,type:"update"}));
 const {api,progress}=client({[pkg("1.0.45")]:{body:"bad package",headers:{"content-length":"11"}}},{dataDir:dir,setTimeout:callback=>callback()});
 try{await assert.rejects(api.install({available:true,version:"1.0.45",channel:TAG,currentVersion:"1.0.44",downloadUrl:pkg("1.0.45"),sha256:"a".repeat(64),size:11}),/SHA-256/);assert.equal(fs.existsSync(path.join(dir,"update.lock")),false);assert.match(progress.at(-1).error,/SHA-256/);}
 finally{fs.rmSync(dir,{recursive:true,force:true});}
});
test("an active updater lock is preserved",async()=>{
 const dir=fs.mkdtempSync(path.join(__dirname,"..",".installer-test-update-lock-"));
 const lock=path.join(dir,"update.lock");fs.writeFileSync(lock,JSON.stringify({pid:process.pid,type:"update"}));
 const {api}=client({}, {dataDir:dir});
 try{assert.equal(api.updateInProgress(),true);await assert.rejects(api.install({available:true,version:"1.0.45",downloadUrl:"https://assets.test/package",sha256:"a".repeat(64)}),/déjà en cours/);assert.equal(fs.existsSync(lock),true);}
 finally{fs.rmSync(dir,{recursive:true,force:true});}
});
test("updater cannot initiate any download while synchronization owns its lock",async()=>{
 const dir=fs.mkdtempSync(path.join(__dirname,"..",".installer-test-active-sync-")),lock=path.join(dir,"sync.lock");
 fs.writeFileSync(lock,JSON.stringify({pid:process.pid,type:"sync"}));
 const {api,calls}=client({}, {dataDir:dir});
 await assert.rejects(api.install({available:true,version:"1.0.65",downloadUrl:"https://assets.test/package",sha256:"a".repeat(64)}),/synchronisation/);
 assert.equal(calls.length,0);assert.ok(fs.existsSync(lock));assert.ok(!fs.existsSync(path.join(dir,"update.lock")));
});
test("an incomplete lock cannot be mistaken for an orphaned updater",async()=>{
 const dir=fs.mkdtempSync(path.join(__dirname,"..",".installer-test-incomplete-lock-")),lock=path.join(dir,"update.lock");
 fs.writeFileSync(lock,"");const {api,calls}=client({}, {dataDir:dir});
 assert.ok(api.updateInProgress());await assert.rejects(api.install({available:true}),/en cours/);assert.equal(calls.length,0);assert.ok(fs.existsSync(lock));
});
test("corrupt versions and malformed manifest cannot trigger an update",async()=>{
 const {api}=client({[CHANNEL]:{body:JSON.stringify({version:"100.bad.1",app:{url:"https://assets.test/package",sha256:"a".repeat(64)}})}});
 const result=await api.check();assert.equal(result.available,false);assert.equal(result.temporary,true);
});
test("an unresolved interrupted replacement blocks another update before download",async()=>{
 const dir=fs.mkdtempSync(path.join(__dirname,"..",".installer-test-recovery-lock-"));
 fs.writeFileSync(path.join(dir,"update-recovery.json"),JSON.stringify({stage:"old-moved"}));
 const {api,calls}=client({}, {dataDir:dir});await assert.rejects(api.install({available:true}),/restauration/);
 assert.equal(calls.length,0);assert.ok(!fs.existsSync(path.join(dir,"update.lock")));
});

test("recovered same version is not downloaded or retried on restart",async()=>{
 const dir=fs.mkdtempSync(path.join(__dirname,"..",".installer-test-recovered-"));try{
 fs.writeFileSync(path.join(dir,"update-recovery.json"),JSON.stringify({stage:"recovered",expectedVersion:"1.0.40"}));
 const {api,calls}=client({[CHANNEL]:{body:JSON.stringify({version:"1.0.40",channel:TAG,app:{url:pkg("1.0.40"),sha256:"a".repeat(64),size:4}})}},{dataDir:dir});
 const checked=await api.check();assert.equal(checked.available,false);assert.equal(checked.warning,true);assert.match(checked.message,/suspendue/);assert.equal(calls.length,1);await assert.rejects(api.install({available:true,version:"1.0.40"}),/suspendue/);assert.equal(calls.length,1);
 }finally{fs.rmSync(dir,{recursive:true,force:true});}
});
test("interrupted restore phase blocks both automatic updates and sync until manual recovery",async()=>{
 const dir=fs.mkdtempSync(path.join(__dirname,"..",".installer-test-restoring-"));try{for(const stage of ["restoring","candidate-quarantined","old-restored","manual-required"]){fs.writeFileSync(path.join(dir,"update-recovery.json"),JSON.stringify({stage}));const {api,calls}=client({}, {dataDir:dir});assert.equal(api.recoveryPending(),true);await assert.rejects(api.install({available:true}),/restauration/);assert.equal(calls.length,0);}}finally{fs.rmSync(dir,{recursive:true,force:true});}
});
test("failed health before replacement blocks the same release but permits a newer one",async()=>{
 const dir=fs.mkdtempSync(path.join(__dirname,"..",".installer-test-health-block-"));try{
 fs.writeFileSync(path.join(dir,"update-failed.json"),JSON.stringify({stage:"failed-before-replace",expectedVersion:"1.0.40",errorCode:"HEALTH_FAILED"}));
 const route=v=>({[CHANNEL]:{body:JSON.stringify({version:v,channel:TAG,app:{url:pkg(v),sha256:"a".repeat(64),size:5}})}});
 const old=client(route("1.0.40"),{dataDir:dir});assert.equal((await old.api.check()).available,false);await assert.rejects(old.api.install({available:true,version:"1.0.40"}),/suspendue/);assert.equal(old.calls.length,1);
 const newer=client(route("1.0.41"),{dataDir:dir});assert.equal((await newer.api.check()).available,true);
 }finally{fs.rmSync(dir,{recursive:true,force:true});}
});
test("manifest of an incompatible release channel is rejected",async()=>{
 const {api}=client({[CHANNEL]:{body:JSON.stringify({version:"1.0.40",channel:"beta",app:{url:"https://github.test/package",sha256:"a".repeat(64),size:4}})}});
 const state=await api.check();assert.equal(state.available,false);assert.equal(state.temporary,true);
});
test("network cut during package stream deletes the partial file",async()=>{
 const {api}=client({"https://assets.test/package":{body:"partial bytes",cut:true,headers:{"content-length":"999"}}});
 const dir=fs.mkdtempSync(path.join(__dirname,"..",".installer-test-network-cut-")),file=path.join(dir,"package.zip");
 try{await assert.rejects(api.download("https://assets.test/package",file),/network interrupted/);assert.equal(fs.existsSync(file),false);}finally{fs.rmSync(dir,{recursive:true,force:true});}
});
test("package streams larger than the expected manifest size are stopped and removed",async()=>{
 const dir=fs.mkdtempSync(path.join(__dirname,"..",".installer-test-size-cap-")),file=path.join(dir,"package.zip");
 try{
 const oversized=client({"https://assets.test/package":{body:"oversized",headers:{"content-length":"9"}}});await assert.rejects(oversized.api.download("https://assets.test/package",file,{expectedSize:4}),/volumineux/);assert.equal(fs.existsSync(file),false);
 const noHeader=client({"https://assets.test/package":{body:"oversized"}});await assert.rejects(noHeader.api.download("https://assets.test/package",file,{expectedSize:4}),/volumineux/);assert.equal(fs.existsSync(file),false);
 }finally{fs.rmSync(dir,{recursive:true,force:true});}
});
test("transactional client never fetches legacy latest or a lookalike manifest URL",async()=>{
 for(const bad of ["https://github.com/maxmorice1998-dotcom/Assistant-Planning/releases/latest/download/update-manifest.json",CHANNEL+"?legacy=1","https://fixture.invalid/manifest"]){const {api,calls}=client({}, {manifestUrl:bad});assert.equal((await api.check()).available,false);assert.equal(calls.length,0);}
});
test("transactional manifest refuses legacy package path, downgrade, and foreign redirect",async()=>{
 const manifest=(version,url,channel=TAG)=>({[CHANNEL]:{body:JSON.stringify({version,channel,app:{url,sha256:"a".repeat(64),size:5}})}});
 for(const fixture of [manifest("1.0.40","https://github.com/maxmorice1998-dotcom/Assistant-Planning/releases/download/v1.0.40/AssistantPlanning-app.zip"),manifest("1.0.38",pkg("1.0.38")),manifest("1.0.40",pkg("1.0.40"),"stable"),{[CHANNEL]:{status:302,headers:{location:"https://fixture.invalid/manifest"}}}]){const {api}=client(fixture);assert.equal((await api.check()).available,false);}
});
test("trusted manifest cannot redirect to another host; missing size is rejected",async()=>{
 const foreign=client({[CHANNEL]:{status:302,headers:{location:"https://fixture.invalid/manifest"}}});assert.equal((await foreign.api.check()).available,false);assert.equal(foreign.calls.length,1);
 const noSize=client({[CHANNEL]:{body:JSON.stringify({version:"1.0.40",channel:TAG,app:{url:pkg("1.0.40"),sha256:"a".repeat(64)}})}});assert.equal((await noSize.api.check()).available,false);
});
test("delta manifest accepts one small exact-version GitHub asset, rejects ambiguous, foreign or oversized",async()=>{
 const good={fromVersion:"1.0.39",url:"https://github.com/maxmorice1998-dotcom/Assistant-Planning/releases/download/v1.0.40-transactional/AssistantPlanning-delta-1.0.39.zip",sha256:"b".repeat(64),size:10};
 const {api}=client({[CHANNEL]:{body:JSON.stringify({version:"1.0.40",channel:TAG,app:{url:pkg("1.0.40"),sha256:"a".repeat(64),size:100},deltas:[good]})}});
 assert.equal((await api.check()).delta.url,good.url);
 for(const candidates of [[good,good],[{...good,fromVersion:"1.0.38"}],[{...good,url:"https://other.invalid/delta.zip"}],[{...good,sha256:"bad"}],[{...good,size:70}],[null]]){
  assert.equal(api.chooseDelta(candidates,"1.0.39","1.0.40",100),null);
 }
});
function deltaFixture(){
 const deltaBody=Buffer.from("delta bytes"),fullBody=Buffer.alloc(100,65),sha=b=>require("crypto").createHash("sha256").update(b).digest("hex");
 const delta={fromVersion:"1.0.39",url:"https://github.com/maxmorice1998-dotcom/Assistant-Planning/releases/download/v1.0.40-transactional/AssistantPlanning-delta-1.0.39.zip",sha256:sha(deltaBody),size:deltaBody.length};
 const fullUrl=pkg("1.0.40");
 return {info:{version:"1.0.40",downloadUrl:fullUrl,sha256:sha(fullBody),size:fullBody.length,delta},deltaBody,fullBody,fullUrl,routes:{[delta.url]:{body:deltaBody},[fullUrl]:{body:fullBody}}};
}
test("verified delta preparation does not download the full package",async()=>{
 const f=deltaFixture(),{api,calls}=client(f.routes);const dir=fs.mkdtempSync(path.join(__dirname,"..",".installer-test-delta-"));
 try{const prepared=await api.preparePackage(f.info,dir,{},async(file,stage)=>{assert.deepEqual(fs.readFileSync(file),f.deltaBody);fs.mkdirSync(stage);});assert.equal(prepared.usedDelta,true);assert.equal(calls.length,1);assert.equal(calls[0],f.info.delta.url);assert.ok(fs.existsSync(prepared.deltaStage));}
 finally{fs.rmSync(dir,{recursive:true,force:true});}
});
test("invalid differential SHA falls back to separately verified full package before handoff",async()=>{
 const f=deltaFixture();f.info.delta.sha256="0".repeat(64);const {api,calls}=client(f.routes);const dir=fs.mkdtempSync(path.join(__dirname,"..",".installer-test-delta-"));
 try{const prepared=await api.preparePackage(f.info,dir,{},async()=>{throw new Error("should not materialize");});assert.equal(prepared.usedDelta,false);assert.deepEqual(calls,[f.info.delta.url,f.fullUrl]);assert.deepEqual(fs.readFileSync(prepared.selected),f.fullBody);assert.equal(prepared.actual,f.info.sha256);}
 finally{fs.rmSync(dir,{recursive:true,force:true});}
});
test("exact-base mismatch during materialization removes only temporary stage and falls back",async()=>{
 const f=deltaFixture(),{api,calls}=client(f.routes);const dir=fs.mkdtempSync(path.join(__dirname,"..",".installer-test-delta-"));
 try{const prepared=await api.preparePackage(f.info,dir,{},async(file,stage)=>{fs.mkdirSync(stage);fs.writeFileSync(path.join(stage,"opaque.txt"),"partial");throw new Error("DELTA_BASE_MISMATCH");});assert.equal(prepared.usedDelta,false);assert.deepEqual(calls,[f.info.delta.url,f.fullUrl]);assert.equal(fs.existsSync(path.join(dir,"prepared-stage")),false);assert.equal(fs.existsSync(path.join(dir,"AssistantPlanning-delta-1.0.39.zip")),false);}
 finally{fs.rmSync(dir,{recursive:true,force:true});}
});
test("interrupted differential download falls back once, and corrupted full fails closed",async()=>{
 const f=deltaFixture();f.routes[f.info.delta.url].cut=true;f.info.sha256="0".repeat(64);const {api,calls}=client(f.routes);const dir=fs.mkdtempSync(path.join(__dirname,"..",".installer-test-delta-"));
 try{await assert.rejects(api.preparePackage(f.info,dir,{},async()=>{throw new Error("should not materialize");}),/SHA-256/);assert.deepEqual(calls,[f.info.delta.url,f.fullUrl]);}
 finally{fs.rmSync(dir,{recursive:true,force:true});}
});

test("pinned manifest checks bypass stale cache with unique nonce; signed redirects and asset requests are unchanged",async()=>{
 const signed="https://release-assets.githubusercontent.com/abc/manifest?sv=2026-01-01&sig=A%2FB%3D&se=2026-12-29T08%3A00%3A00Z";
 const manifest={version:"1.0.40",channel:TAG,app:{url:pkg("1.0.40"),sha256:"a".repeat(64),size:7}};
 const {api,calls,requests}=client({[CHANNEL]:{status:302,headers:{location:signed}},[signed]:{body:JSON.stringify(manifest)},[pkg("1.0.40")]:{body:"payload"}});
 const first=await api.check(),second=await api.check();assert.equal(first.available,true);assert.equal(second.available,true);
 const a=new URL(calls[0]),b=new URL(calls[2]);assert.equal(a.origin+a.pathname,CHANNEL);assert.equal(b.origin+b.pathname,CHANNEL);
 assert.match(a.searchParams.get("_ap_nonce"),/^[a-f0-9]{32}$/);assert.match(b.searchParams.get("_ap_nonce"),/^[a-f0-9]{32}$/);assert.notEqual(a.searchParams.get("_ap_nonce"),b.searchParams.get("_ap_nonce"));assert.equal(a.searchParams.size,1);assert.equal(b.searchParams.size,1);
 assert.equal(requests[0].headers["Cache-Control"],"no-cache");assert.equal(requests[2].headers["Cache-Control"],"no-cache");assert.equal(calls[1],signed);assert.equal(calls[3],signed);assert.equal(requests[1].headers["Cache-Control"],undefined);assert.equal(requests[3].headers["Cache-Control"],undefined);
 const dir=fs.mkdtempSync(path.join(__dirname,"..",".installer-test-manifest-cache-"));try{await api.download(first.downloadUrl,path.join(dir,"package.zip"),{trusted:true,expectedSize:7});assert.equal(calls[4],pkg("1.0.40"));assert.equal(requests[4].headers["Cache-Control"],undefined);assert.equal(new URL(calls[4]).search,"");}finally{fs.rmSync(dir,{recursive:true,force:true});}
});
test("manifest cache bypass cannot weaken the pinned config or trusted redirect restrictions",async()=>{
 const bad=client({}, {manifestUrl:CHANNEL+"?_ap_nonce="+("a".repeat(32))});assert.equal((await bad.api.check()).available,false);assert.equal(bad.calls.length,0);
 for(const location of ["https://fixture.invalid/manifest","https://objects.githubusercontent.com:8443/manifest","https://user@objects.githubusercontent.com/manifest","http://release-assets.githubusercontent.com/manifest","https://github.com/other/project/releases/download/manifest"]){
  const c=client({[CHANNEL]:{status:302,headers:{location}}});assert.equal((await c.api.check()).available,false);assert.equal(c.calls.length,1);assert.equal(c.requests[0].headers["Cache-Control"],"no-cache");
 }
});

test("transaction owner receives verified delta without separate materialization",async()=>{
 const f=deltaFixture(),{api,calls}=client(f.routes),dir=fs.mkdtempSync(path.join(__dirname,"..",".installer-test-delta-"));
 try{let callsToMaterialize=0;const prepared=await api.preparePackage(f.info,dir,{},async()=>{callsToMaterialize++;throw new Error("must not prepare outside helper");},"1.0.39",true);assert.equal(callsToMaterialize,0);assert.equal(prepared.usedDelta,true);assert.equal(prepared.deltaMode,true);assert.equal(prepared.deltaStage,"");assert.deepEqual(calls,[f.info.delta.url]);assert.equal(fs.existsSync(path.join(dir,"prepared-stage")),false);}
 finally{fs.rmSync(dir,{recursive:true,force:true});}
});
test("transaction owner mode still falls back before handoff on corrupt download",async()=>{
 const f=deltaFixture(),dir=fs.mkdtempSync(path.join(__dirname,"..",".installer-test-delta-"));f.info.delta.sha256="0".repeat(64);const {api,calls}=client(f.routes);
 try{const prepared=await api.preparePackage(f.info,dir,{},async()=>{throw new Error("must not materialize");},"1.0.39",true);assert.equal(prepared.usedDelta,false);assert.equal(prepared.deltaMode,false);assert.deepEqual(calls,[f.info.delta.url,f.fullUrl]);assert.deepEqual(fs.readFileSync(prepared.selected),f.fullBody);}
 finally{fs.rmSync(dir,{recursive:true,force:true});}
});

test("impossible full fallback suspends automatic retry for same version, newer remains eligible",async()=>{
 const dir=fs.mkdtempSync(path.join(__dirname,"..",".installer-test-fallback-block-"));try{
 fs.writeFileSync(path.join(dir,"update-failed.json"),JSON.stringify({stage:"failed-before-replace",expectedVersion:"1.0.40",errorCode:"FULL_FALLBACK_FAILED",safeToReopen:true}));
 const route=v=>({[CHANNEL]:{body:JSON.stringify({version:v,channel:TAG,app:{url:pkg(v),sha256:"a".repeat(64),size:5}})}});
 const same=client(route("1.0.40"),{dataDir:dir});const checked=await same.api.check();assert.equal(checked.available,false);assert.equal(checked.warning,true);assert.match(checked.message,/secours impossible/);await assert.rejects(same.api.install({available:true,version:"1.0.40"}),/suspendue/);assert.equal(same.calls.length,1);
 const newer=client(route("1.0.41"),{dataDir:dir});assert.equal((await newer.api.check()).available,true);
 }finally{fs.rmSync(dir,{recursive:true,force:true});}
});

test("live or malformed worker lease blocks updater before download even without parent sync lock",async()=>{
 const op=require("../operation-lock");
 for(const data of [JSON.stringify({pid:process.pid,type:"sync-worker",date:new Date().toISOString(),nonce:"a".repeat(48)}),"{malformed"]){
  const dir=fs.mkdtempSync(path.join(__dirname,"..",".installer-test-worker-"));const worker=path.join(dir,"sync-worker.lock");fs.writeFileSync(worker,data);
  try{const {api,calls}=client({}, {dataDir:dir});await assert.rejects(api.install({available:true}),/synchronisation/);assert.equal(calls.length,0);assert.equal(fs.readFileSync(worker,"utf8"),data);assert.equal(fs.existsSync(path.join(dir,"update.lock")),false);}
  finally{fs.rmSync(dir,{recursive:true,force:true});}
 }
 const dir=fs.mkdtempSync(path.join(__dirname,"..",".installer-test-worker-"));const worker=path.join(dir,"sync-worker.lock");const dead=JSON.stringify({pid:2147483647,type:"sync-worker",date:new Date().toISOString(),nonce:"a".repeat(48)});fs.writeFileSync(worker,dead);
 try{const {api}=client({}, {dataDir:dir});
  if(typeof op.workerActive==="function")await assert.rejects(api.install({available:true}),/Manifest/);else await assert.rejects(api.install({available:true}),/synchronisation/);
  assert.equal(fs.readFileSync(worker,"utf8"),dead);assert.equal(fs.existsSync(path.join(dir,"update.lock")),false);
 }finally{fs.rmSync(dir,{recursive:true,force:true});}
});
test("worker lease appearing during download blocks handoff and remains untouched",async()=>{
 const dir=fs.mkdtempSync(path.join(__dirname,"..",".installer-test-worker-"));const worker=path.join(dir,"sync-worker.lock");const version="1.0.40",body=Buffer.from("exact test full"),sha=require("crypto").createHash("sha256").update(body).digest("hex");
 const data=JSON.stringify({pid:process.pid,type:"sync-worker",date:new Date().toISOString(),nonce:"b".repeat(48)});
 try{const {api,calls}=client({[pkg(version)]:{body}}, {dataDir:dir,onRequest:()=>fs.writeFileSync(worker,data)});
  await assert.rejects(api.install({available:true,channel:TAG,version,downloadUrl:pkg(version),sha256:sha,size:body.length}),/synchronisation/);
  assert.deepEqual(calls,[pkg(version)]);assert.equal(fs.readFileSync(worker,"utf8"),data);assert.equal(fs.existsSync(path.join(dir,"update.lock")),false);
 }finally{fs.rmSync(dir,{recursive:true,force:true});}
});

test("a second failed update attempt cannot overwrite the running updater progress",async()=>{
 const dir=fs.mkdtempSync(path.join(__dirname,"..",".installer-test-active-progress-")),lock=path.join(dir,"update.lock");
 try{fs.writeFileSync(lock,JSON.stringify({pid:process.pid,type:"update"}));const {api,progress}=client({}, {dataDir:dir});
 await assert.rejects(api.install({available:true}),/en cours/);assert.equal(progress.length,0);assert.equal(JSON.parse(fs.readFileSync(lock,"utf8")).pid,process.pid);
 }finally{assert.equal(path.dirname(path.resolve(dir)),path.resolve(__dirname,".."));fs.rmSync(dir,{recursive:true,force:true});}
});
test("an update refused before it starts preserves the former progress journal",async()=>{
 const dir=fs.mkdtempSync(path.join(__dirname,"..",".installer-test-active-progress-"));
 try{fs.writeFileSync(path.join(dir,"sync.lock"),JSON.stringify({pid:process.pid,type:"sync"}));const {api,progress}=client({}, {dataDir:dir});
 await assert.rejects(api.install({available:true}),/synchronisation/);assert.equal(progress.length,0);assert.equal(fs.existsSync(path.join(dir,"update.lock")),false);
 }finally{assert.equal(path.dirname(path.resolve(dir)),path.resolve(__dirname,".."));fs.rmSync(dir,{recursive:true,force:true});}
});
test("a corrupted but valid JSON recovery journal fails closed, not as no recovery",async()=>{
 const dir=fs.mkdtempSync(path.join(__dirname,"..",".installer-test-invalid-journal-"));
 try{for(const text of ["null","false","0",'""',"[]","{}",'{"stage":""}']){fs.writeFileSync(path.join(dir,"update-recovery.json"),text);const {api,calls}=client({}, {dataDir:dir});assert.equal(api.recoveryPending(),true,text);await assert.rejects(api.install({available:true}),/restauration/);assert.equal(calls.length,0);}}finally{assert.equal(path.dirname(path.resolve(dir)),path.resolve(__dirname,".."));fs.rmSync(dir,{recursive:true,force:true});}
});
test("invalid failure journal cannot authorize another automatic update",async()=>{
 const dir=fs.mkdtempSync(path.join(__dirname,"..",".installer-test-invalid-journal-"));
 try{for(const text of ["null","false","[]","{}",'{"expectedVersion":"unknown"}',"{broken"]){fs.writeFileSync(path.join(dir,"update-failed.json"),text);const {api,calls}=client({[CHANNEL]:{body:JSON.stringify({version:"1.0.40",channel:TAG,app:{url:pkg("1.0.40"),sha256:"a".repeat(64),size:5}})}},{dataDir:dir});const state=await api.check();assert.equal(state.available,false,text);assert.equal(state.warning,true);assert.match(state.message,/journal/i);await assert.rejects(api.install({available:true,version:"1.0.40"}),/journal/i);assert.equal(calls.length,1);}}finally{assert.equal(path.dirname(path.resolve(dir)),path.resolve(__dirname,".."));fs.rmSync(dir,{recursive:true,force:true});}
});
test("an unidentified installed version cannot start an automatic update",async()=>{
 for(const currentVersion of ["broken","1.bad.40","0.0.0"]){const {api,calls}=client({[CHANNEL]:{body:JSON.stringify({version:"1.0.40",channel:TAG,app:{url:pkg("1.0.40"),sha256:"a".repeat(64),size:5}})}},{currentVersion});const state=await api.check();assert.equal(state.available,false,currentVersion);assert.equal(state.warning,true);assert.equal(calls.length,0);}
});