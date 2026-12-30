"use strict";
const fs = require("fs");
const path = require("path");
const {spawnSync} = require("child_process");
const root = __dirname;
const testDir = process.env.SDIS_COLLEAGUES_TEST_DIR; if(fs.existsSync(path.join(root,"DEV_ONLY"))&&!testDir)throw new Error("Version de developpement : uniquement tests isoles.");
if (testDir && !path.resolve(testDir).startsWith(root + path.sep)) throw new Error("Dossier de test hors programme.");
const dataDir = testDir || path.join(process.env.LOCALAPPDATA || "", "SDIS-Bot-Collegues");
if (!process.env.LOCALAPPDATA && !testDir) throw new Error("Profil Windows indisponible.");
const ports = Object.freeze({agatt:19222, dendreo:19223});
let cachedBrowserExecutable;
function dataPath(name) {
 if(typeof name!=="string"||!name||name==="."||name===".."||/[\\/:*?"<>|\x00-\x1f]/.test(name)||/[. ]$/.test(name)||path.basename(name)!==name)throw new Error("Nom de fichier invalide.");
 return path.join(dataDir,name);
}
function parseJson(text) {
 return JSON.parse(String(text).replace(/^\uFEFF/,""));
}
function mergeOAuthTokens(previous,incoming){
 const merged={...(previous||{})};
 for(const [key,value] of Object.entries(incoming||{})){if(value!==undefined&&value!==null&&value!=="")merged[key]=value;}
 if(!merged.refresh_token&&previous&&previous.refresh_token)merged.refresh_token=previous.refresh_token;
 if(!merged.scope&&previous&&previous.scope)merged.scope=previous.scope;
 return merged;
}
function replaceFileAtomically(target,contents) {
 const tmp=target+"."+process.pid+".tmp";
 try{
  fs.writeFileSync(tmp,contents,"utf8");
  for(let n=0;;n++){try{fs.renameSync(tmp,target);break;}catch(error){if(!["EPERM","EACCES","EBUSY"].includes(error.code)||n>=8)throw error;Atomics.wait(new Int32Array(new SharedArrayBuffer(4)),0,0,20*(n+1));}}
 }catch(error){try{fs.unlinkSync(tmp);}catch{}throw error;}
}
function writeJson(name,value){return replaceFileAtomically(dataPath(name),JSON.stringify(value,null,2));}
function readJson(name,fallback) {
 try {return parseJson(fs.readFileSync(dataPath(name),"utf8"));}
 catch(e){if(e.code==="ENOENT")return fallback;throw new Error("Configuration illisible : "+name);}
}
function readProgramJson(name,fallback) {
 if(path.basename(name)!==name) throw new Error("Nom de fichier invalide.");
 try {return parseJson(fs.readFileSync(path.join(root,name),"utf8"));}
 catch(e){if(e.code==="ENOENT")return fallback;throw new Error("Configuration programme illisible : "+name);}
}
function initialize(){
 fs.mkdirSync(dataDir,{recursive:true});
 for(const name of ["colleague-config.json","alert.json","dendreo-config.json"]) {
  if(!fs.existsSync(dataPath(name))) {
   const defaults=path.join(root,name);
   writeJson(name,fs.existsSync(defaults)?parseJson(fs.readFileSync(defaults,"utf8")):{});
  }
 }
 let dendreo=null;try{dendreo=readJson("dendreo-config.json",{});}catch{}let dendreoChanged=false;if(dendreo&&typeof dendreo==="object"&&!Array.isArray(dendreo)){
 if(!String(dendreo.marker||"").trim()){dendreo.marker="[SDIS-BOT]";dendreoChanged=true;}
 if(!String(dendreo.label||"").trim()){dendreo.label="Garde SDIS";dendreoChanged=true;}
 if(!Number.isFinite(Number(dendreo.monthsAhead))||Number(dendreo.monthsAhead)<=0){dendreo.monthsAhead=6;dendreoChanged=true;}
 if(dendreoChanged)writeJson("dendreo-config.json",dendreo);}
 // Le mode d'exécution est choisi explicitement par l'appelant (--dry-run ou --real).
 // Ne jamais modifier ici la configuration persistée pour imposer un mode global.
 fs.mkdirSync(path.join(dataDir,"secrets"),{recursive:true});
}
function config(){initialize();return readJson("colleague-config.json",{});}
function profile(kind){if(!ports[kind])throw new Error("Navigateur inconnu.");return path.join(dataDir,"profiles",kind);}
function secretPath(name){
 if(!["smtp","google-token","google-client-secret","agatt-session","agatt-login","dendreo-login"].includes(name))throw new Error("Secret inconnu.");
 return path.join(dataDir,"secrets",name+".dpapi");
}
function bridge(mode,input){
 const result=spawnSync(path.join(root,"SDIS-Collegues-Bridge.exe"),[mode],{
  input,encoding:"utf8",windowsHide:true,timeout:20000,maxBuffer:2*1024*1024
 });
 if(result.error||result.status!==0)throw new Error("Protection Windows indisponible pour ce profil.");
 return result.stdout;
}
function saveSecret(name,value,options={}){
 initialize();
 if(name==="google-token"){
  const incoming=parseJson(value);let previous={};
  if(!options.replace&&hasSecret(name)){try{previous=parseJson(secret(name));}catch{} }
  value=JSON.stringify({...mergeOAuthTokens(previous,incoming),_oauthClientId:readProgramJson("google-oauth-config.json",{}).clientId});
 }
 const encrypted=bridge("--protect",value);
 replaceFileAtomically(secretPath(name),encrypted);
}
function secret(name){
 initialize(); const file=secretPath(name);
 if(!fs.existsSync(file))throw new Error("Connexion à configurer dans l'application.");
 return bridge("--unprotect",fs.readFileSync(file,"utf8"));
}
function hasSecret(name){return fs.existsSync(secretPath(name));}
function oauthConfigured(){return Boolean(String(readProgramJson("google-oauth-config.json",{}).clientId||"").trim());}
function credentials(){
 const cfg=readProgramJson("google-oauth-config.json",{});
 if(!cfg.clientId) throw new Error("OAuth Google non configure.");
 // OAuth Desktop application credentials ship with the application; user tokens remain DPAPI protected.
 const clientSecret=String(cfg.clientSecret||"").trim();
 if(!clientSecret)throw new Error("Installation Google incomplète. Contactez votre distributeur.");
 return {installed:{client_id:String(cfg.clientId),client_secret:clientSecret,redirect_uris:["http://127.0.0.1"]}};
}
function googleConnectionPending(){
 try{const state=readJson("google-connection-state.json",undefined);return state!==undefined&&!(state&&state.schema===1&&state.pending===false);}catch{return true;}
}
function token(){
 if(googleConnectionPending())throw new Error("Reconnecter Google : connexion precedente interrompue.");
 const saved=parseJson(secret("google-token"));
 if(saved._oauthClientId!==readProgramJson("google-oauth-config.json",{}).clientId)throw new Error("Reconnecter Google.");
 delete saved._oauthClientId;return saved;
}
function calendarId(){
 const id=String(readJson("google-calendar.json",{}).calendarId||"").trim();
 if(!id)throw new Error("Calendrier SDIS-BOT non configure.");
 return id;
}
async function resolveCalendarId(api){
 const current=String(readJson("google-calendar.json",{}).calendarId||"").trim();
 const cfg=readProgramJson("google-oauth-config.json",{});
 const marker=String(cfg.calendarMarker||"[SDIS-BOT]");
 const marked=entry=>(String(entry?.description||"")+" "+String(entry?.summary||"")).includes(marker);
 const writable=entry=>["writer","owner"].includes(entry?.accessRole);
 // A successful calendars.get proves read access only. Verify the current
 // target against the user's calendar list, including its access role.
 if(current&&typeof api.calendarList?.get==="function"){
  try{
   const r=await api.calendarList.get({calendarId:current});
   if(marked(r.data)&&writable(r.data))return current;
  }catch(e){if(![403,404,410].includes(e?.response?.status))throw e;}
 }
 const candidates=new Map(),seen=new Set();let pageToken,unverifiedAccess=false;
 do{
  const r=await api.calendarList.list({minAccessRole:"writer",showDeleted:false,showHidden:true,maxResults:250,pageToken});
  if(!r?.data||r.data.items!=null&&!Array.isArray(r.data.items))throw new Error("Liste des calendriers Google invalide.");
  for(const entry of r.data.items||[]){
   if(!entry||!marked(entry)||!String(entry.id||"").trim())continue;
   if(!writable(entry)){if(!["reader","freeBusyReader"].includes(entry.accessRole))unverifiedAccess=true;continue;}
   candidates.set(String(entry.id).trim(),entry);
  }
  pageToken=r.data.nextPageToken;
  if(pageToken){if(typeof pageToken!=="string"||seen.has(pageToken)||seen.size>=100)throw new Error("Pagination des calendriers Google invalide.");seen.add(pageToken);}
 }while(pageToken);
 if(candidates.has(current))return current;
 if(unverifiedAccess)throw new Error("Droits d’accès au calendrier Google non confirmés.");
 if(candidates.size>1)throw new Error("Plusieurs calendriers SDIS-BOT : aucune selection automatique.");
 if(candidates.size===1){const [id,chosen]=candidates.entries().next().value;writeJson("google-calendar.json",{calendarId:id,summary:String(chosen.summary||"")});return id;}
 throw new Error("Calendrier SDIS-BOT inaccessible pour ce compte Google.");
}
function alert(){initialize();const value=readJson("alert.json",{});delete value.smtpPass;return value;}
function smtpPassword(){return secret("smtp");}
function bindGoogleAuth(auth){
 auth.on("tokens",fresh=>{try{const previous=token();saveSecret("google-token",JSON.stringify(mergeOAuthTokens(previous,fresh)));}catch{} });
 return auth;
}
function browserExe(){
 if(cachedBrowserExecutable)return cachedBrowserExecutable;
 const bundled=path.join(root,"runtime","browser");
 function find(dir,depth=0){
  if(depth>5||!fs.existsSync(dir))return null;
  for(const entry of fs.readdirSync(dir,{withFileTypes:true})){
   const file=path.join(dir,entry.name);
   if(entry.isFile()&&entry.name==="chrome.exe")return file;
   if(entry.isDirectory()){const found=find(file,depth+1);if(found)return found;}
  }
 }
 const found=find(bundled);if(found){cachedBrowserExecutable=found;return found;}
 throw new Error("Navigateur absent du package. Demandez une version complète au distributeur.");
}
function verifyBrowser(kind) {
 if(!ports[kind])throw new Error("Connexion indisponible.");
 const powershell=path.join(process.env.SystemRoot,"System32","WindowsPowerShell","v1.0","powershell.exe");
 const result=spawnSync(powershell,["-NoProfile","-NonInteractive","-ExecutionPolicy","Bypass","-File",
  path.join(root,"verify-browser.ps1"),"-Port",String(ports[kind]),"-Profile",profile(kind)],
  {encoding:"utf8",windowsHide:true,timeout:15000});
 if(result.error||result.status!==0){
  // Le détail technique reste disponible dans le journal de diagnostic.
  // L'interface ne doit pas exposer les ports internes ni les autres applications.
  const label=kind==="agatt"?"AGATT":(kind==="dendreo"?"Dendreo":"service");
  const error=new Error(`La connexion ${label} n'est pas disponible. Ouvrez-la depuis l'assistant puis réessayez.`);
  error.code="BROWSER_UNAVAILABLE";
  error.browserCheck=result.error?"process_error":`exit_${result.status}`;
  throw error;
 }
}
let prepared=false;
function prepare(){
 if(prepared)return;prepared=true;initialize();process.chdir(dataDir);

}
module.exports={root,dataDir,ports,dataPath,parseJson,mergeOAuthTokens,readJson,readProgramJson,writeJson,initialize,config,profile,saveSecret,secret,
 hasSecret,oauthConfigured,credentials,googleConnectionPending,token,calendarId,resolveCalendarId,alert,smtpPassword,bindGoogleAuth,browserExe,verifyBrowser,prepare};
