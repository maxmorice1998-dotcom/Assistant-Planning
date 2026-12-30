"use strict";
const rt=require("./runtime-config");
const {AGATT_URL:target,AGATT_HOST,TRUSTED_AGATT_HOSTS}=require("./planning-safety");
const hosts=new Set(TRUSTED_AGATT_HOSTS);
let pending;
let savedSession="";
let manualCapture=false;
const attemptFile="agatt-reconnexion-attempt.json";
function trusted(value){try{const u=new URL(value);return u.protocol==="https:"&&!u.port&&!u.username&&!u.password&&hosts.has(u.hostname);}catch{return false;}}
function allowedCookie(cookie){const domain=String(cookie.domain||"").replace(/^\./,"");return hosts.has(domain)||domain==="sdis14.fr";}
async function observe(pages){
 if(!manualCapture)return;
 for(const page of pages){
  if(!trusted(page.url()))continue;
  const login=await page.evaluate(()=>{
   const password=document.querySelector('input[type="password"]');
   if(!password)return null;
   const form=password.form;
   const username=(form||document).querySelector('input[autocomplete="username"],input[name="username"],input[name="login"],input[type="email"],input[type="text"]');
   return username&&username.value&&password.value?{username:username.value,password:password.value}:null;
  });
  if(login)pending=login;
 }
}
async function watchManual(browser){
 pending=undefined;manualCapture=true;
 let active=true;
 const attached=new Map();
 const binding="assistantPlanningAgattLogin";
 const hook=(trustedHosts)=>{
  if(location.protocol!=="https:"||location.port||!trustedHosts.includes(location.hostname))return;
  if(window.__assistantPlanningAgattCapture)return;
  const capture=()=>{
   const password=document.querySelector('input[type="password"]');
   const form=password&&password.form;
   const username=(form||document).querySelector('input[autocomplete="username"],input[name="username"],input[name="login"],input[type="email"],input[type="text"]');
   if(username&&password&&username.value&&password.value)
    window.assistantPlanningAgattLogin({username:username.value,password:password.value}).catch(()=>{});
  };
  window.__assistantPlanningAgattCapture=capture;
  document.addEventListener("input",capture,true);
  document.addEventListener("change",capture,true);
  document.addEventListener("submit",capture,true);
  document.addEventListener("click",capture,true);
  capture();
 };
 async function attach(page){
  if(!active||attached.has(page))return;
  attached.set(page,null);
  await page.exposeFunction(binding,login=>{
   if(active&&trusted(page.url())&&login&&typeof login.username==="string"&&typeof login.password==="string"&&login.username&&login.password)
    pending={username:login.username,password:login.password};
  });
  const script=await page.evaluateOnNewDocument(hook,TRUSTED_AGATT_HOSTS);attached.set(page,script.identifier);
  await page.evaluate(hook,TRUSTED_AGATT_HOSTS);
 }
 const onTarget=target=>{if(target.type()==="page")target.page().then(attach).catch(()=>{});};
 browser.on("targetcreated",onTarget);
 try{for(const page of await browser.pages())await attach(page);}
 catch{active=false;manualCapture=false;browser.off("targetcreated",onTarget);throw new Error("AGATT : capture de connexion indisponible.");}
 return async success=>{
  try{if(success)await save(browser);}finally{
   active=false;manualCapture=false;pending=undefined;browser.off("targetcreated",onTarget);
   for(const [page,id] of attached){
    try{await page.evaluate(()=>{
     const capture=window.__assistantPlanningAgattCapture;
     if(capture)for(const type of ["input","change","submit","click"])document.removeEventListener(type,capture,true);
     delete window.__assistantPlanningAgattCapture;
    });}catch{}
    if(id)try{await page.removeScriptToEvaluateOnNewDocument(id);}catch{}
    try{await page.removeExposedFunction(binding);}catch{}
   }
  }
 };
}
async function save(browser){
 const cookies=(await browser.cookies()).filter(allowedCookie);
 const serialized=JSON.stringify(cookies);
 if(cookies.length&&serialized!==savedSession){rt.saveSecret("agatt-session",serialized);savedSession=serialized;}
 if(pending){rt.saveSecret("agatt-login",JSON.stringify(pending));pending=undefined;}
 // Only a verified roster (or successful explicit login) clears the recovery guard.
 try{if(rt.readJson(attemptFile,{}).pending===true)rt.writeJson(attemptFile,{pending:false});}catch{/* A damaged guard must not hide a verified roster. */}
}
async function restore(browser){
 if(!rt.hasSecret("agatt-session"))return false;
 const cookies=rt.parseJson(rt.secret("agatt-session"));
 const valid=Array.isArray(cookies)?cookies.filter(c=>allowedCookie(c)&&(c.expires===undefined||c.expires<0||c.expires>Date.now()/1000)):[];
 if(!valid.length)return false;
 await browser.setCookie(...valid);
 return true;
}
async function signIn(page){
 const current=page.url();
 if(!trusted(current)||!rt.hasSecret("agatt-login"))return false;
 const expectedOrigin=new URL(current).origin;
 // Prevent repeated submissions after an invalid password, challenge, or interrupted attempt.
 if(rt.readJson(attemptFile,{}).pending===true)return false;
 const credentials=rt.parseJson(rt.secret("agatt-login"));
 if(typeof credentials?.username!=="string"||!credentials.username||typeof credentials?.password!=="string"||!credentials.password)return false;
 rt.writeJson(attemptFile,{pending:true});
 return page.evaluate(({username,password,trustedHosts,expectedOrigin})=>{
  if(location.protocol!=="https:"||location.port||location.origin!==expectedOrigin||!trustedHosts.includes(location.hostname))return false;
  if(document.querySelector('input[autocomplete="one-time-code"],input[name="otp"],input[name="totp"],iframe[src*="recaptcha"],iframe[src*="hcaptcha"],.g-recaptcha,.h-captcha'))return false;
  const passwordInput=document.querySelector('input[type="password"]');
  const form=passwordInput&&passwordInput.form;
  if(!form)return false;
  const action=new URL(form.action||location.href,location.href);
  if(action.protocol!=="https:"||action.port||action.username||action.password||action.origin!==expectedOrigin||!trustedHosts.includes(action.hostname))return false;
  const usernameInput=form.querySelector('input[autocomplete="username"],input[name="username"],input[name="login"],input[type="email"],input[type="text"]');
  if(!usernameInput||!username||!password)return false;
  for(const [input,value] of [[usernameInput,username],[passwordInput,password]]){
   Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,"value").set.call(input,value);
   input.dispatchEvent(new Event("input",{bubbles:true}));input.dispatchEvent(new Event("change",{bubbles:true}));
  }
  form.requestSubmit();return true;
 },{...credentials,trustedHosts:TRUSTED_AGATT_HOSTS,expectedOrigin});
}
async function followAuthenticatedRoster(page){
 // The login portal can redirect to the default AGATT home instead of gardeExercice.
 // Only navigate a trusted, authenticated personal roster, never a login or another agent.
 const url=page.url();
 if(!trusted(url)||new URL(url).hostname!==AGATT_HOST||new URL(url).pathname!=="/register/index.php"||require("./agatt-view").expectedView(url))return false;
 let details;
 try{details=await page.evaluate(()=>({url:location.href,login:!!document.querySelector('input[type="password"],input[autocomplete="one-time-code"],input[name="otp"],input[name="totp"]'),ids:[...new Set([...document.querySelectorAll("div.c[id]")].map(e=>(e.id.match(/^(p\d+)_\d{8}$/)||[])[1]).filter(Boolean))]}));}catch{return false;}
 const expected=rt.config().agentId;
 if(!details||details.url!==url||details.login||!Array.isArray(details.ids)||details.ids.length!==1||(expected&&details.ids[0]!==expected))return false;
 await require("./agatt-page").goToRoster(page);
 return true;
}
async function reconnect(browser){
 const {page}=await require("./agatt-page").ensureAgattPage(browser);

 if(!page)return;
 try{await restore(browser);}catch{/* A damaged saved session must not prevent password recovery. */}
 if(!await require("./agatt-page").goToRoster(page))return false;
 const deadline=Date.now()+15000;let submitted=false,redirected=false;
 // A transiently empty roster is not an authentication failure. Only a real login
 // form can permit one password attempt; an ambiguous agent must never trigger it.
 do{
  if(await planningLoaded(page))return true;
  if(submitted&&!redirected&&await followAuthenticatedRoster(page)){redirected=true;continue;}
  if(!submitted&&trusted(page.url())){
   let login=false;try{login=await page.evaluate(()=>!!document.querySelector('input[type="password"]'));}catch{}
   if(login){submitted=true;if(!await signIn(page))return false;}
  }
  if(Date.now()>=deadline)break;
  await new Promise(resolve=>setTimeout(resolve,Math.min(250,Math.max(0,deadline-Date.now()))));
 }while(true);
 return false;
}
async function planningLoaded(page){
 if(!trusted(page.url()))return false;
 try{
  const details=await page.evaluate(()=>({url:location.href,login:!!document.querySelector('input[type="password"],input[autocomplete="one-time-code"],input[name="otp"],input[name="totp"]'),ids:[...new Set([...document.querySelectorAll("div.c[id]")].map(e=>(e.id.match(/^(p\d+)_\d{8}$/)||[])[1]).filter(Boolean))]}));
  const expected=rt.config().agentId;
  return !!details&&!details.login&&trusted(details.url)&&require("./agatt-view").expectedView(details.url)&&Array.isArray(details.ids)&&details.ids.length===1&&(!expected||details.ids[0]===expected);
 }catch{return false;}
}
module.exports={observe,watchManual,save,restore,signIn,reconnect,planningLoaded,followAuthenticatedRoster,trusted,allowedCookie};
