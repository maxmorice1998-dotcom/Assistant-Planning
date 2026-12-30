
"use strict";
const test=require("node:test"),assert=require("node:assert/strict"),fs=require("fs"),path=require("path"),vm=require("vm"),{EventEmitter}=require("events");
const root=path.resolve(__dirname,"..");
const fixtureDir=fs.mkdtempSync(path.join(root,".security-test-"));
process.env.SDIS_COLLEAGUES_TEST_DIR=fixtureDir;
function load(file,modules,extra={}){
 const module={exports:{}};
 const localRequire=name=>Object.hasOwn(modules,name)?modules[name]:require(name);
 vm.runInNewContext(fs.readFileSync(path.join(root,file),"utf8"),{module,require:localRequire,process,URL,Buffer,setTimeout,console,...extra});
 return module.exports;
}
test("structured and string diagnostics mask new secret forms while keeping status useful",()=>{
 const {safeMessage,redact}=require("../diagnostic-report");
 const inputs=[
 'https://fixture:SECRET_SAMPLE@example.test/connect',
 'proxy-authorization: Basic SECRET_SAMPLE',
 'apiKey: "SECRET_SAMPLE"',
 'smtpPass="SECRET_SAMPLE"',
 '{"session":"SECRET_SAMPLE"}',
 '{"password":"prefix\\"SECRET_SAMPLE"}',
 'https://example.test/?refresh_token=SECRET_SAMPLE&ok=1',
 'https://example.test/?client_secret=SECRET_SAMPLE&ok=1',
 'https://example.test/?code_verifier=SECRET_SAMPLE&ok=1',
 'X-Api-Key: SECRET_SAMPLE'
 ];
 for(const s of inputs)assert.ok(!safeMessage(s).includes("SECRET_SAMPLE"),"redaction failed: "+s);
 for(const key of ["api_key","apiKey","token","secret","smtpPass","smtp_password","authorization","session"]){
  const result=redact({nested:{[key]:"SECRET_SAMPLE"}});
  assert.equal(result.nested[key],"[REDACTED]");
 }
 assert.equal(safeMessage("HTTP 403 service indisponible"),"HTTP 403 service indisponible");
});
test("AGATT refuses noncanonical page URLs without reading saved credentials",async()=>{
 let reads=0;
 const rt={hasSecret:()=>true,secret:()=>{reads++;return '{"username":"fake","password":"fake"}'},parseJson:JSON.parse};
 const session=load("agatt-session.js",{"./runtime-config":rt,"./planning-safety":require("../planning-safety")});
 for(const url of ["https://auth.sdis14.fr:8443/login","https://fake:synthetic@auth.sdis14.fr/login","http://auth.sdis14.fr/login","https://auth.sdis14.fr.example.test/login"]){
  assert.equal(session.trusted(url),false);
  assert.equal(await session.signIn({url:()=>url,evaluate(){throw Error("unexpected page access")}}),false);
 }
 assert.equal(reads,0);
 assert.equal(session.trusted("https://auth.sdis14.fr/login"),true);
});
test("AGATT auto login refuses changed page or cross-origin form and challenges",async()=>{
 let writes=0,submits=0;
 const rt={hasSecret:()=>true,secret:()=>JSON.stringify({username:"fixture",password:"opaque"}),parseJson:JSON.parse,readJson:()=>({}),writeJson(){}};
 const session=load("agatt-session.js",{"./runtime-config":rt,"./planning-safety":require("../planning-safety")});
 async function invoke(action,origin="https://auth.sdis14.fr",challenge=false){
  const page={url:()=>"https://auth.sdis14.fr/login",evaluate:async(fn,arg)=>{
   const form={action,querySelector:()=>field,requestSubmit(){submits++;}};
   const field={form,dispatchEvent(){}};
   const document={querySelector(q){return q.includes("one-time-code")?(challenge?{}:null):field;}};
   const HTMLInputElement=class{};
   Object.defineProperty(HTMLInputElement.prototype,"value",{set(){writes++;}});
   const u=new URL(origin);
   return vm.runInNewContext("("+fn.toString()+")("+JSON.stringify(arg)+")",{URL,document,HTMLInputElement,Event:class{},location:{origin:u.origin,href:u.origin+"/login",protocol:u.protocol,hostname:u.hostname,port:u.port}});
  }};
  return session.signIn(page);
 }
 for(const action of ["https://evil.example/login","https://auth.sdis14.fr:8443/login","https://user:fake@auth.sdis14.fr/login","http://auth.sdis14.fr/login","https://agatt-prod.sdis14.fr/login"])
  assert.equal(await invoke(action),false,action);
 assert.equal(await invoke("https://auth.sdis14.fr/login","https://third.example"),false);
 assert.equal(await invoke("https://auth.sdis14.fr/login","https://auth.sdis14.fr",true),false);
 assert.equal(writes,0);assert.equal(submits,0);
 assert.equal(await invoke("https://auth.sdis14.fr/login"),true);
 assert.equal(writes,2);assert.equal(submits,1);
});
test("Dendreo refuses login URLs with userinfo, HTTP, ports or another host",()=>{
 const {isLogin}=require("../dendreo-reconnect");
 assert.equal(isLogin("https://formation.pompiers-14.org/login/formateur"),true);
 for(const url of ["https://fake:fake@formation.pompiers-14.org/login/formateur","https://formation.pompiers-14.org:8080/login","http://formation.pompiers-14.org/login","https://formation.pompiers-14.org.example.test/login"])assert.equal(isLogin(url),false);
});
test("DPAPI encrypted writes survive transient sharing errors and preserve previous ciphertext on failure",()=>{
 const bridge={spawnSync:(exe,args,{input})=>({status:0,stdout:args[0]==="--protect"?"FIXTURE_CIPHERTEXT_"+Buffer.from(input).toString("base64"):"fixture"})};
 const rt=load("runtime-config.js",{child_process:bridge},{__dirname:root,Atomics,Int32Array,SharedArrayBuffer});
 rt.initialize();
 for(const bad of ["..",".","file:stream","/outside","bad."])assert.throws(()=>rt.dataPath(bad),/invalide/);
 rt.saveSecret("smtp","old synthetic");
 const target=path.join(fixtureDir,"secrets","smtp.dpapi"),before=fs.readFileSync(target,"utf8");
 const rename=fs.renameSync,write=fs.writeFileSync;
 try{
  let count=0;
  fs.renameSync=(a,b)=>{if(b===target&&++count<=2)throw Object.assign(Error("busy"),{code:"EPERM"});return rename(a,b);};
  rt.saveSecret("smtp","new synthetic");assert.equal(count,3);assert.notEqual(fs.readFileSync(target,"utf8"),before);
  const updated=fs.readFileSync(target,"utf8");
  fs.renameSync=(a,b)=>{if(b===target)throw Object.assign(Error("full"),{code:"ENOSPC"});return rename(a,b);};
  assert.throws(()=>rt.saveSecret("smtp","next synthetic"),/full/);
  assert.equal(fs.readFileSync(target,"utf8"),updated);
  assert.equal(fs.existsSync(target+"."+process.pid+".tmp"),false);
  fs.renameSync=rename;
  fs.writeFileSync=(a,b,...rest)=>{write(a,b,...rest);if(a===target+"."+process.pid+".tmp")throw Object.assign(Error("interrupted"),{code:"EIO"});};
  assert.throws(()=>rt.saveSecret("smtp","temporary synthetic"),/interrupted/);
  assert.equal(fs.readFileSync(target,"utf8"),updated);
  assert.equal(fs.existsSync(target+"."+process.pid+".tmp"),false);
 }finally{fs.renameSync=rename;fs.writeFileSync=write;}
});
test("first Google access-token refresh is attached to persisted encrypted state before request",async()=>{
 const saved=[];
 class OAuth2 extends EventEmitter{
  setCredentials(){}
  async getAccessToken(){this.emit("tokens",{access_token:"new synthetic"});return {token:"new synthetic"}}
 }
 const rt={readProgramJson:()=>({clientId:"fake",clientSecret:"fake"}),hasSecret:()=>true,token:()=>({access_token:"old synthetic",refresh_token:"fixture"}),bindGoogleAuth:a=>a.on("tokens",t=>saved.push(t))};
 const oauth=load("google-oauth-v2.js",{"./runtime-config":rt,"./deployment-profile":require("../deployment-profile"),googleapis:{google:{auth:{OAuth2}}}});
 await oauth.authorizedClient();
 assert.equal(saved.length,1);assert.equal(saved[0].access_token,"new synthetic");
});
test("OAuth diagnostic retains only allowed metadata, not arbitrary remote text",()=>{
 let persisted;
 const module={exports:{}};
 const rt={writeJson:(filename,v)=>{assert.equal(filename,"google-oauth-diagnostic.json");persisted=v;}};
 const source=fs.readFileSync(path.join(root,"google-oauth-v2.js"),"utf8");
 vm.runInNewContext(source+'\nmodule.exports.synthetic=tokenExchangeDiagnostic;',{module,require:name=>name==="./runtime-config"?rt:name==="googleapis"?{}:name==="./deployment-profile"?require("../deployment-profile"):require(name),process,URL,Buffer});
 module.exports.synthetic({name:"SECRET_SAMPLE",response:{status:503,data:{error:"invalid_grant",error_description:"SECRET_SAMPLE"}}},{code:"SECRET_SAMPLE",codeVerifier:"SECRET_SAMPLE",clientId:"SECRET_SAMPLE",redirectUri:"SECRET_SAMPLE"});
 assert.ok(!JSON.stringify(persisted).includes("SECRET_SAMPLE"));
 assert.equal(persisted.oauthError,"invalid_grant");assert.equal(persisted.httpStatus,503);
});
test("own Gmail recap never uses an unverified local recipient",async()=>{
 const mail={subject:"Fixture",body:"Synthetic"};
 let calls=0,profileData={},expectedEmail="foreign@example.test";
 const rt={prepare(){},config:()=>({syncMode:"google-dendreo",googleEmail:expectedEmail})};
 const googleapis={google:{oauth2:()=>({userinfo:{get:async()=>({data:profileData})}}),gmail:()=>({users:{messages:{send:async()=>{calls++}}}})}};
 const sender=load("send-combined-alerts.js",{"./operation-lock":require("../operation-lock"),"./runtime-config":rt,"./deployment-profile":require("../deployment-profile"),"./google-oauth-v2":{authorizedClient:async()=>({auth:{}}),requireGmailSendScope:async()=>{}},googleapis});
 for(const profile of [{},{email:"a@b.test,c@d.test"},{email:"fixture@example.test",verified_email:false}]){
  profileData=profile;assert.equal(await sender.send(mail),false);assert.equal(calls,0);
 }
 assert.throws(()=>sender.rawMail(mail,"test@example.test\r\nBcc: other@example.test"),/non verifie/);
 profileData={email:"fixture+planning@example.test",verified_email:true};await assert.rejects(sender.send(mail),/compte Google/i);assert.equal(calls,0);expectedEmail=profileData.email;assert.equal(await sender.send(mail),true);assert.equal(calls,1);
});
