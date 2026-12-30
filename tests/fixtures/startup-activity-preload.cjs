"use strict";
const fs=require("fs"),path=require("path"),Module=require("module");
const root=path.resolve(__dirname,"../.."),rt=require(path.join(root,"runtime-config")),data=path.resolve(process.env.SDIS_COLLEAGUES_TEST_DIR||"");
if(!data.startsWith(root+path.sep)||!fs.existsSync(path.join(data,"FIXTURE_ONLY"))||!fs.existsSync(path.join(root,"DEV_ONLY")))throw Error("Isolated startup fixture required");
const call=s=>fs.appendFileSync(path.join(data,"startup-calls"),s+"\n"),opened=new Set(),existing=new Set((process.env.AP_STARTUP_EXISTING||"").split(",").filter(Boolean));
const delay=Number(process.env.AP_STARTUP_DELAY||0),state=process.env.AP_STARTUP_STATE||"success",wait=ms=>new Promise(r=>setTimeout(r,ms));let cookieRestored=false,rosterNavigated=false;
const hasSecret=rt.hasSecret;rt.hasSecret=name=>name==="agatt-session"?process.env.AP_STARTUP_COOKIE==="1":hasSecret(name);
rt.browserExe=()=>"synthetic-browser-only";rt.verifyBrowser=kind=>{if(!opened.has(kind)&&!existing.has(kind))throw Error("No synthetic browser");};
function verifyLock(expected=null){const lock=JSON.parse(fs.readFileSync(rt.dataPath("sync.lock"),"utf8"));if(lock.pid!==process.pid||!(expected?[expected]:["status","settings"]).includes(lock.type))throw Error("Missing current operation guard");}
const browser={
 status:async kind=>{verifyLock();call("status."+kind);if(delay)await wait(delay);if(!opened.has(kind)&&!existing.has(kind))return {connected:false,available:false,temporary:true,reconnect:false,lastConfirmed:true,reason:"saved_session_unverified"};
 if(kind==="agatt"&&state==="agatt-retry-after-startup"&&fs.readFileSync(path.join(data,"startup-calls"),"utf8").split(/\r?\n/).filter(c=>c==="headless.agatt").length<=1)return {connected:false,available:true,temporary:true,reconnect:false,reason:"planning_unavailable"};if(kind==="agatt"&&["agatt-planning-stale","agatt-planning-stuck"].includes(state)&&(!rosterNavigated||state==="agatt-planning-stuck"))return {connected:false,available:true,temporary:true,reconnect:false,lastConfirmed:true,reason:"planning_unavailable"};if(kind==="agatt"&&process.env.AP_STARTUP_COOKIE==="1"&&opened.has(kind)&&!cookieRestored)return {connected:false,available:true,reconnect:true,reason:"auth_page"};
 if(state==="dendreo-expired"&&kind==="dendreo")return {connected:false,available:true,reconnect:true,reason:"login_page"};if(state==="agatt-wrong"&&kind==="agatt")return {connected:false,available:true,reconnect:false,reason:"wrong_agent"};return {connected:true,available:true,reconnect:false,reason:kind==="agatt"?"planning_loaded":"extranet_authenticated"};},
 open:async(kind,options)=>{verifyLock();if(!options||options.background!==true)throw Error("Visible browser forbidden");call("headless."+kind);opened.add(kind);return "Session persistante ouverte en arriere-plan.";},
 closeDedicated:async kind=>{verifyLock();if(!opened.has(kind))throw Error("Cannot close preexisting session");call("close."+kind);opened.delete(kind);return true;},reconnectAgatt:async()=>{throw Error("Password submission forbidden");},reconnectDendreo:async()=>{throw Error("Password submission forbidden");}
};
const original=Module._load;
Module._load=function(name,parent,isMain){if(name==="./browser-manager")return browser;
 if(name==="./google-oauth-v2")return {status:async()=>{verifyLock("status");call("status.google");if(delay)await wait(delay);return state==="google-offline"?{connected:false,temporary:true,reason:"temporary_error"}:{connected:true,configured:true,gmailScope:true};},connectGoogle:async()=>{throw Error("Visible Google connection forbidden");}};
 if(name==="./update-client")return {updateInProgress:()=>false,recoveryPending:()=>false,check:async()=>{call("update.check");return {available:false};},install:async()=>{throw Error("No install in startup test");}};
 if(name==="puppeteer")return {connect:async()=>({pages:async()=>state==="dendreo-other-view"?[{url:()=>"https://formation.pompiers-14.org/"}]:[{url:()=>"https://formation.pompiers-14.org/formateurs/42/agenda"}],disconnect:async()=>call("cookie.disconnect")})};
 if(name==="./agatt-session")return {restore:async()=>{call("cookie.restore");cookieRestored=true;return true;},signIn:async()=>{throw Error("Password submission forbidden");}};
 if(name==="./agatt-page")return {ensureAgattPage:async()=>({page:{}}),goToRoster:async()=>{call("cookie.roster");rosterNavigated=true;return true;}};
 if(name==="./dendreo-state")return {readEvents:async(page,from,to)=>{verifyLock("settings");call("calendar.read");return [{id:"fixture",dates:[from],text:"Formation fictive",startTime:"09:00",endTime:"16:00",indispo:false,botOwned:false}];}};
 if(name==="./sync-dendreo")return {findDendreoPage:async()=>{verifyLock("settings");call("calendar.page");return {};}};
 if(name==="./colleague-runner")throw Error("No synchronization during startup verification");return original.call(this,name,parent,isMain);};
const originalTimeout=global.setTimeout;global.setTimeout=(fn,ms,...rest)=>originalTimeout(fn,[350,700,1100,1500,2000].includes(ms)?5:ms,...rest);
if(process.env.AP_CHANGE_MODE_BEFORE_STATUS){const op=require(path.join(root,"operation-lock")),create=op.create;let changed=false;op.create=(lock,type,...args)=>{if(type==="status"&&!changed){changed=true;rt.writeJson("colleague-config.json",{...rt.config(),syncMode:process.env.AP_CHANGE_MODE_BEFORE_STATUS});call("mode.changed");}return create(lock,type,...args);};}
