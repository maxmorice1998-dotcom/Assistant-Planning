"use strict";
const crypto=require("node:crypto");const {assertParentMutation}=require("./operation-lock");
const SOURCE="AGATT-SDIS";
function identity(event){return event?.extendedProperties?.private?.source===SOURCE?String(event.extendedProperties.private.agattId||""):"";}
function assertOwned(existing,agattId){
 if(!existing?.id||!existing?.etag||!agattId||identity(existing)!==agattId)throw new Error("Google : evenement non identifie ou version absente; mis en securite.");
}
function stamp(existing){return {headers:{"If-Match":existing.etag}};}
function httpCode(error){return Number(error?.response?.status||error?.code||0);}
function stableEventId(agattId,generation=0){return "agatt"+crypto.createHash("sha256").update(generation?String(agattId)+":"+generation:String(agattId)).digest("hex");}
const formatters=new Map();
function comparableTime(value,zone){
 const raw=String(value?.dateTime||"");
 if(!raw)return "";
 if(!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:Z|[+-]\d{2}:\d{2})?$/.test(raw))return null;
 if(!/(?:Z|[+-]\d{2}:\d{2})$/.test(raw))return value.timeZone&&value.timeZone!==zone?null:raw.slice(0,19);
 const instant=new Date(raw);if(!Number.isFinite(instant.getTime()))return null;
 try{
  let fmt=formatters.get(zone);
  if(!fmt){fmt=new Intl.DateTimeFormat("en-CA",{timeZone:zone,year:"numeric",month:"2-digit",day:"2-digit",hour:"2-digit",minute:"2-digit",second:"2-digit",hourCycle:"h23"});formatters.set(zone,fmt);}
  const p=Object.fromEntries(fmt.formatToParts(instant).map(x=>[x.type,x.value]));
  return p.year+"-"+p.month+"-"+p.day+"T"+p.hour+":"+p.minute+":"+p.second;
 }catch{return null;}
}
function sameTime(actual,desired){
 const zone=desired?.timeZone||"Europe/Paris",a=comparableTime(actual,zone),b=comparableTime(desired,zone);
 return a!==null&&b!==null&&a===b;
}
function sameManaged(actual,body){
 if(!actual||actual.status==="cancelled"||identity(actual)!==identity(body))return false;
 const a=actual.extendedProperties?.private||{},b=body.extendedProperties?.private||{};
 return actual.summary===body.summary&&String(actual.colorId||"")===String(body.colorId||"")&&String(actual.description||"").replace(/\\r\\n|\r\n/g,"\n")===String(body.description||"").replace(/\\r\\n|\r\n/g,"\n")
 &&String(actual.start?.date||"")===String(body.start?.date||"")&&String(actual.end?.date||"")===String(body.end?.date||"")
 &&sameTime(actual.start,body.start)&&sameTime(actual.end,body.end)
 &&["agattCode","agattShift","agattStart","agattEnd"].every(k=>String(a[k]||"")===String(b[k]||""));
}
async function readVerified(api,calendarId,eventId,body){
 const actual=(await api.events.get({calendarId,eventId})).data;
 if(actual?.id!==eventId||!actual?.etag||!sameManaged(actual,body))throw new Error("Google : ecriture non confirmee; ne pas supprimer les autres blocs.");
 return actual;
}
async function upsert(api,calendarId,body,existing){
 const agattId=identity(body);
 if(!agattId)throw new Error("Google : identifiant AGATT absent.");
 if(existing){
  assertOwned(existing,agattId);
  if(sameManaged(existing,body))return {operation:"unchanged",event:existing};
  const requestBody={...body,extendedProperties:{...existing.extendedProperties,private:{...existing.extendedProperties?.private,...body.extendedProperties.private}}};
  // Calendar PATCH preserves unspecified nested fields. The date and dateTime
  // representations are mutually exclusive; explicitly clear the opposite mode.
  // Never PUT a partial resource or recreate an event, and keep the original ETag.
  if((existing.start?.date||existing.end?.date)&&body.start?.dateTime){requestBody.start={...body.start,date:null};requestBody.end={...body.end,date:null};}
  if((existing.start?.dateTime||existing.end?.dateTime)&&body.start?.date){requestBody.start={...body.start,dateTime:null,timeZone:null};requestBody.end={...body.end,dateTime:null,timeZone:null};}
  assertParentMutation();try{await api.events.patch({calendarId,eventId:existing.id,requestBody,sendUpdates:"none"},stamp(existing));}
  catch(error){if(httpCode(error)===412)throw new Error("Google : evenement modifie pendant la synchronisation, preserve.");throw error;}
  return {operation:"updated",event:await readVerified(api,calendarId,existing.id,body)};
 }
 // A previously cancelled event can retain its identifier at Google. Only advance
 // to another deterministic generation after an explicit tombstone, never on a timeout.
 for(let generation=0;generation<8;generation++){
  const eventId=stableEventId(agattId,generation);
  assertParentMutation();try{await api.events.insert({calendarId,requestBody:{...body,id:eventId}});}
  catch(error){
   if(httpCode(error)!==409)throw error;
   let actual;
   try{actual=(await api.events.get({calendarId,eventId})).data;}
   catch(readError){if(httpCode(readError)===410)continue;throw readError;}
   if(actual?.status==="cancelled"){if(actual.id!==eventId)throw new Error("Google : annulation non confirmee, evenement conserve.");continue;}
   if(actual?.id!==eventId||!actual?.etag||!sameManaged(actual,body))throw new Error("Google : identifiant deja utilise, evenement conserve.");
   return {operation:"unchanged",event:actual};
  }
  return {operation:"added",event:await readVerified(api,calendarId,eventId,body)};
 }
 throw new Error("Google : trop de versions annulees; verification manuelle.");
}
async function remove(api,calendarId,existing,agattId){
 assertOwned(existing,agattId);
 let result="removed";
 assertParentMutation();try{await api.events.delete({calendarId,eventId:existing.id},stamp(existing));}
 catch(error){const status=httpCode(error);if(status===412)throw new Error("Google : evenement modifie pendant la synchronisation, conserve.");if(status===404||status===410)result="already-absent";else throw error;}
 // Verify the exact remote ID, never attempt DELETE again if the outcome is uncertain.
 try{const actual=(await api.events.get({calendarId,eventId:existing.id})).data;if(actual?.id===existing.id&&actual.status==="cancelled")return {operation:result};}
 catch(error){if([404,410].includes(httpCode(error)))return {operation:result};throw error;}
 throw new Error("Google : suppression non confirmee; aucune nouvelle tentative automatique.");
}
module.exports={identity,assertOwned,stableEventId,sameManaged,readVerified,upsert,remove};
