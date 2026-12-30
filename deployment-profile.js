"use strict";
const DEFAULT_AGATT="https://agatt-prod.sdis14.fr/register/index.php?a=gardeExercice";
const DEFAULT_DENDREO="https://formation.pompiers-14.org/";

function automaticSchedule(cfg={}) {
 const autoSyncMode=cfg.autoSyncMode===undefined||cfg.autoSyncMode===null||cfg.autoSyncMode===""?"daily":cfg.autoSyncMode;
 const autoSyncTime=cfg.autoSyncTime===undefined||cfg.autoSyncTime===null||cfg.autoSyncTime===""?"07:00":cfg.autoSyncTime;
 if(!["daily","startup","both","manual"].includes(autoSyncMode))throw new Error("Choisir un declenchement de synchronisation automatique valide.");
 if(typeof autoSyncTime!=="string"||! /^(?:[01]\d|2[0-3]):[0-5]\d$/.test(autoSyncTime))throw new Error("Choisir une heure entre 00:00 et 23:59.");
 return {autoSyncMode,autoSyncTime};
}
function synchronizationKey(cfg={},context={}){
 const p=profile(cfg),google=usesGoogle(cfg),dendreo=usesDendreo(cfg);
 if(!p.compatible)return "";
 const key=[p.syncMode,p.agattUrl,String(cfg.agentId||""),google?String(cfg.googleEmail||"").trim().toLowerCase():"",google?String(context.calendarId||""):"",dendreo?p.dendreoBaseUrl:"",dendreo?String(cfg.dendreoUrl||""):"",dendreo&&cfg.reposCompensatoire===true,context.monthsAhead??6,dendreo&&cfg.monthlyPlanningStatus===true,dendreo?String(context.marker||""):"",dendreo?String(context.label||""):""];
 return require("crypto").createHash("sha256").update(JSON.stringify(key)).digest("hex");
}
function automaticSkipReason(cfg,previous,now=Date.now(),key=synchronizationKey(cfg)){
 const {autoSyncMode}=automaticSchedule(cfg);
 if(autoSyncMode==="manual")return "manual"; if(autoSyncMode!=="both")return "";
 const stamp=Date.parse(previous?.time||"");
 if(previous?.ok===true&&previous.dryRun===false&&previous.syncMode===mode(cfg)&&typeof key==="string"&&/^[a-f0-9]{64}$/.test(key)&&previous.profileKey===key&&Number.isFinite(stamp)&&now>=stamp&&now-stamp<5*60*1000)return "recent";
 return "";
}
function mode(cfg={}) {if(cfg.syncMode===undefined||cfg.syncMode===null||cfg.syncMode==="")return "google-dendreo";if(!["google-only","dendreo-only","google-dendreo"].includes(cfg.syncMode))throw new Error("Mode de synchronisation non valide.");return cfg.syncMode;}
function usesDendreo(cfg={}) {return mode(cfg)!=="google-only";}
function usesGoogle(cfg={}) {return mode(cfg)!=="dendreo-only";} function sendsMail(cfg={}) {return mode(cfg)==="google-dendreo";}
function validEndpoint(raw,kind) {
 const u=new URL(String(raw||"").trim());
 if(u.protocol!=="https:"||u.username||u.password||u.hash||u.port||!u.hostname.includes(".")||/^(?:\d+\.|localhost$)/i.test(u.hostname))throw new Error("Adresse HTTPS officielle requise, sans identifiant ni code.");
 if(kind==="agatt") {
  if(u.hostname==="agatt-prod.sdis14.fr"&&u.pathname==="/"&&!u.search){u.pathname="/register/index.php";u.search="?a=gardeExercice";}
  if(u.search&&(u.pathname!=="/register/index.php"||u.searchParams.get("a")!=="gardeExercice"||[...u.searchParams.keys()].some(k=>k!=="a")))throw new Error("Adresse du planning individuel AGATT requise.");
  return u.href;
 }
 if(u.search)throw new Error("Adresse Dendreo sans parametres ni code.");
 // Only the explicit origin is accepted by the current extranet adapter.
 return u.hostname==="formation.pompiers-14.org"?u.origin+"/":u.href;
}
function profile(cfg={}) {
 const agattUrl=validEndpoint(cfg.agattUrl||DEFAULT_AGATT,"agatt"),dendreoUrl=validEndpoint(cfg.dendreoBaseUrl||DEFAULT_DENDREO,"dendreo");
 // Other endpoints must undergo adapter validation before they can be activated.
 const compatible=agattUrl===DEFAULT_AGATT&&(!usesDendreo(cfg)||dendreoUrl===DEFAULT_DENDREO);
 return {syncMode:mode(cfg),agattUrl,dendreoBaseUrl:dendreoUrl,compatible,monthlyPlanningStatus:cfg.monthlyPlanningStatus===true,...require("./support-report").preferences(cfg),...automaticSchedule(cfg)};
}
function fromSettings(req={},old={}) {
 if(!["google-only","dendreo-only","google-dendreo"].includes(req.syncMode))throw new Error("Choisir un mode de synchronisation.");
 const p=profile({...old,syncMode:req.syncMode,agattUrl:(req.agattUrl===undefined?old.agattUrl:req.agattUrl)||DEFAULT_AGATT,dendreoBaseUrl:(req.dendreoBaseUrl===undefined?old.dendreoBaseUrl:req.dendreoBaseUrl)||DEFAULT_DENDREO});
 // New URL is saved as a pending deployment profile, never receives the credentials or data from SDIS14.
 return {...old,...require("./support-report").fromSettings(req,old),...automaticSchedule({...old,...(Object.hasOwn(req,"autoSyncMode")?{autoSyncMode:req.autoSyncMode}:{}),...(Object.hasOwn(req,"autoSyncTime")?{autoSyncTime:req.autoSyncTime}:{})}),syncMode:p.syncMode,agattUrl:p.agattUrl,dendreoBaseUrl:p.dendreoBaseUrl,profileConfigured:true,monthlyPlanningStatus:(p.agattUrl===(old.agattUrl||DEFAULT_AGATT))&&(p.dendreoBaseUrl===(old.dendreoBaseUrl||DEFAULT_DENDREO))&&(Object.hasOwn(req,"monthlyPlanningStatus")?req.monthlyPlanningStatus===true:old.monthlyPlanningStatus===true)};
}
function assertReady(cfg) {const p=profile(cfg); if(!p.compatible)throw new Error("Autre organisme : compatibilite a valider. Aucun identifiant transmis, aucune synchronisation.");return p;}
function isDendreoUrl(value,agendaOnly=false){
 try{const u=new URL(String(value));return !u.username&&!u.password&&u.origin===new URL(DEFAULT_DENDREO).origin&&(!agendaOnly||/^\/formateurs\/[^/]+\/agenda\/?$/.test(u.pathname));}catch{return false;}
}
function matchesDendreoAgenda(url,expected) {
 if(!isDendreoUrl(url,true)||!isDendreoUrl(expected,true))return false;
 const a=new URL(url),b=new URL(expected);
 return a.origin===b.origin&&a.pathname.replace(/\/$/,"")===b.pathname.replace(/\/$/,"");
}
module.exports={automaticSchedule,automaticSkipReason,synchronizationKey,matchesDendreoAgenda,isDendreoUrl,DEFAULT_AGATT,DEFAULT_DENDREO,mode,usesDendreo,usesGoogle,sendsMail,validEndpoint,profile,fromSettings,assertReady};
