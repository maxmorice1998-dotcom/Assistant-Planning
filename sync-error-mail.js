"use strict";
// Gate around the existing sender; this module never sends mail itself.
const crypto=require("crypto"),fs=require("fs"),rt=require("./runtime-config"),locks=require("./operation-lock");
const WINDOW_MS=30*60*1000;
const stateName="sync-error-mail.json";
function signature(payload){
 const message=String(payload.errorMessage||"").split(/\r?\n|\s+\|\s+at\s/)[0].replace(/^Error:\s*/i,"").normalize("NFC").replace(/\s+/g," ").trim();
 const statuses=Object.entries(payload.services||{}).filter(([key,v])=>key!=="mail"&&["error","partial","blocked"].includes(v.status)).map(([key,v])=>[key,v.status,String(v.message||"").split(/\r?\n|\s+\|\s+at\s/)[0]]); const changes=[...new Set((payload.changes||[]).filter(c=>["added","updated","removed","review","conflict"].includes(c.operation)).map(c=>JSON.stringify([c.service,c.operation,c.date,["review","conflict"].includes(c.operation)?"":c.id||""])))].sort();return crypto.createHash("sha256").update(JSON.stringify([String(payload.errorStage||""),message,statuses,changes])).digest("hex");
}
async function once(payload,send){
 const file=rt.dataPath("sync-error-mail.lock");let guard;
 try{guard=locks.create(file,"error-mail");}catch(error){if(error.code==="LOCK_ACTIVE")return {sent:false,duplicate:true};throw error;}
 try{
  const hash=signature(payload),now=Date.now(),previous=rt.readJson(stateName,{});
  const at=Date.parse(previous.sentAt||"");
  if(previous.signature===hash&&Number.isFinite(at)&&now-at<WINDOW_MS)return {sent:false,duplicate:true};
  // Reserve before the network call: a timeout may occur after Gmail accepted the mail.
  const record={signature:hash,sentAt:new Date(now).toISOString(),status:"sending"};
  let reserved=false;
  const sent=await send(()=>{locks.assertParentMutation();rt.writeJson(stateName,record);reserved=true;});
  if(sent&&reserved){try{locks.assertParentMutation();rt.writeJson(stateName,{...record,status:"sent"});}catch{/* reservation remains to avoid a duplicate after acceptance */}}
  return {sent:Boolean(sent),duplicate:false};
 }finally{fs.closeSync(guard.fd);locks.release(file,guard);}
}
function reset(){rt.writeJson(stateName,{});}
module.exports={once,reset,signature,WINDOW_MS};
