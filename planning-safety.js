"use strict";
const AGATT_HOST = "agatt-prod.sdis14.fr";
const AUTH_HOST = "auth.sdis14.fr";
const AGATT_URL = "https://" + AGATT_HOST + "/register/index.php?a=gardeExercice";
const TRUSTED_AGATT_HOSTS = Object.freeze([AGATT_HOST, AUTH_HOST]);
function classifyShift(hours, code) {
  const match=String(hours||"").trim().match(/^(\d{1,2})[:h](\d{2})\s*[-–—à]\s*(\d{1,2})[:h](\d{2})$/i);
  if(!match)return null;
  const [sh,sm,eh,em]=match.slice(1).map(Number);
  if(sh>23||eh>23||sm>59||em>59)return null;
  const start=sh*60+sm,end=eh*60+em;
  const startText=String(sh).padStart(2,"0")+":"+String(sm).padStart(2,"0"),endText=String(eh).padStart(2,"0")+":"+String(em).padStart(2,"0");
  const guard=["G","J","N"].includes(String(code||"").toUpperCase());
  if(start===end) return guard&&String(code).toUpperCase()==="G"?{kind:"24h",start:startText,end:endText,minutes:1440}:null;
  const duration=(end-start+1440)%1440;
  if(!guard)return {kind:"occupation",start:startText,end:endText,minutes:duration};
  if(duration<600||duration>840)return null;
  const night=end<start||start>=960||end<=600;
  return {kind:night?"12h_nuit":"12h_jour",start:startText,end:endText,minutes:duration};
}
function isoDate(raw) {
  const value=String(raw||"").replace(/^(\d{4})(\d{2})(\d{2})$/,"$1-$2-$3");
  if(!/^\d{4}-\d{2}-\d{2}$/.test(value))return null;
  const d=new Date(value+"T12:00:00Z");
  return Number.isNaN(d.getTime())||d.toISOString().slice(0,10)!==value?null:value;
}
function nextDay(raw) {
  const d=new Date(isoDate(raw)+"T12:00:00Z");d.setUTCDate(d.getUTCDate()+1);return d.toISOString().slice(0,10);
}
function eventTimes(raw,shift) {
  const date=isoDate(raw);if(!date||!shift)throw new Error("Date ou horaires AGATT non verifies.");
  const endDate=shift.kind==="24h"||shift.end<=shift.start?nextDay(date):date;
  return {start:{dateTime:date+"T"+shift.start+":00",timeZone:"Europe/Paris"},end:{dateTime:endDate+"T"+shift.end+":00",timeZone:"Europe/Paris"}};
}
function insideWindow(dates,window,margin=true) {
  const from=isoDate(window?.start),to=isoDate(window?.end);
  if(!from||!to||!Array.isArray(dates)||!dates.length)return false;
  // Never delete the first-day block: it may be the rest period from a previous-day shift.
  const earliest=margin?nextDay(from):from;
  return dates.every(d=>{const day=isoDate(d);return day&&day>=earliest&&day<=to;});
}
function verifiedSnapshot(snapshot,runId,now=Date.now()) {
  const from=isoDate(snapshot?.guardWindow?.start),to=isoDate(snapshot?.guardWindow?.end);
  const stamp=Date.parse(snapshot?.capturedAt||"");
  if(!runId||snapshot?.runId!==runId||snapshot?.coverageVerified!==true||!from||!to||from>to||
     !Number.isFinite(stamp)||stamp>now+30000||now-stamp>30*60*1000||!Array.isArray(snapshot?.planning?.guards))throw new Error("Source AGATT de cette execution non verifiee : aucune modification Dendreo.");
  return snapshot;
}
function sourceCellDate(id,agent){
 if(typeof id!=="string"||!/^p\d+$/.test(agent||""))return null;
 const match=/^(p\d+)_(\d{8})(?:_[A-Z0-9]+_\d+)?$/.exec(id);
 return match&&match[1]===agent?isoDate(match[2]):null;
}
function observedEvidence(snapshot,agent){
 if(!Array.isArray(snapshot?.observedDates)||!Array.isArray(snapshot?.observedIds))throw new Error("Perimetre des dates AGATT non verifie.");
 const dates=new Set(snapshot.observedDates.map(isoDate)),ids=new Set(snapshot.observedIds);
 const uncertain=new Set((snapshot.uncertainDates||[]).map(isoDate)),tmjOnly=new Set((snapshot.tmjOnlyDates||[]).map(isoDate));
 if(dates.has(null)||[...dates].some(d=>!insideWindow([d],snapshot.guardWindow,false)))throw new Error("Dates observees AGATT hors perimetre.");
 for(const id of ids){
  const date=sourceCellDate(id,agent);
  if(!date||!dates.has(date)||uncertain.has(date)||tmjOnly.has(date))throw new Error("Cellule AGATT sans preuve de lecture pour sa date.");
 }
 return {dates,ids};
}
function completeYearView({selected,year,monthCount,agentCells,agentDates}) {
 if(String(selected)!==String(year)||Number(monthCount)!==12||!Array.isArray(agentDates)||Number(agentCells)!==agentDates.length)return false;
 const y=Number(year);
 if(!Number.isInteger(y)||y<1900||y>2200)return false;
 const from=Date.UTC(y,0,1),to=Date.UTC(y+1,0,1),expected=(to-from)/86400000;
 const found=new Set(agentDates.map(isoDate));
 if(found.size!==expected||found.has(null)||agentDates.length!==expected)return false;
 for(let time=from;time<to;time+=86400000)if(!found.has(new Date(time).toISOString().slice(0,10)))return false;
 return true;
}
function retryablePreflight(error) {
  const message=String(error?.message||"");
  if(/authentif|reconnexion|mot de passe|captcha|2fa|otp|identifiant|connexion requise/i.test(message))return false;
  return /temporairement|ECONNRESET|ETIMEDOUT|EAI_AGAIN|ERR_CONNECTION_RESET|ERR_NETWORK_CHANGED|503|502|504/i.test(message);
}
function knownCode(value) {
 const text=String(value||"").trim().toUpperCase().replace(/\s+/g," ");
 return /^(G|J|N|S|SHR(?: .*|))$/.test(text)?text:"";
}
function cellCodes(cell) {
 const codes=String(cell?.text||"").split(/[\r\n]+/).map(x=>x.trim()).filter(Boolean);
 const primary=String(cell?.code||"").trim();
 if(primary&&!codes.includes(primary))codes.unshift(primary);
 return codes.length?codes:[primary].filter(Boolean);
}
// TMJ is the explicitly verified AGATT accounting marker "Taux Moyen Journalier",
 // not a shift/cancellation. Do not generalize to other unknown codes.
function tmjCode(value){return String(value||"").trim().toUpperCase()==="TMJ";}
function tmjOnly(cell){const shown=cellCodes(cell);return shown.length>0&&shown.every(tmjCode);}
function tmjPresent(cell){return cellCodes(cell).some(tmjCode);}
function tmjCleanupDates(snapshot){return new Set((snapshot.tmjDates||[]).map(isoDate).filter(Boolean).flatMap(d=>[d,nextDay(d)]));}
function resolveOccupations(cell,details) {
 const shown=cellCodes(cell), known=shown.map(knownCode).filter(Boolean),tmj=shown.some(tmjCode);
 if(tmjOnly(cell))return {entries:[],uncertain:false};
 if(tmj&&shown.some(code=>!knownCode(code)&&!tmjCode(code)))return {entries:[],uncertain:true};
 if(!known.length)return {entries:[],uncertain:shown.length>0};
 if(!Array.isArray(details)||!details.length)return {entries:[],uncertain:true};
 const rows=[];
 if(details.length===1&&shown.length===1){const explicit=knownCode(details[0].code); if(String(details[0].code||"").trim()&&explicit!==known[0])return {entries:[],uncertain:true};rows.push({...details[0],code:known[0]});}
 else {
  let tmjRows=0;
  for(const detail of details){
   const code=knownCode(detail.code);
   if(!code){
    if(tmj){
     const isTmj=tmjCode(detail.code)||[detail.code,detail.occupationType].some(value=>String(value||"").trim().toUpperCase()==="TAUX MOYEN JOURNALIER");
     if(!isTmj||!/^00[:h]00\s*[-–—]\s*00[:h]00$/i.test(String(detail.hours||"").trim()))return {entries:[],uncertain:true};
     tmjRows++;continue;
    }
    const label=String(detail.code||"").trim().toUpperCase().replace(/\s+/g," ");if(!label||!shown.some(x=>String(x).trim().toUpperCase().replace(/\s+/g," ")===label))return {entries:[],uncertain:true};continue;
   }
   if(!known.includes(code))return {entries:[],uncertain:true};
   rows.push({...detail,code});
  }
  if(tmj&&tmjRows!==1)return {entries:[],uncertain:true};
  if(known.some(code=>!rows.some(r=>r.code===code)))return {entries:[],uncertain:true};
 }
 if(rows.filter(row=>["G","J","N"].includes(row.code)).length>1)return {entries:[],uncertain:true};
 const entries=rows.map(row=>({...row,shift:classifyShift(row.hours,row.code)}));
 if(entries.some(entry=>!entry.shift))return {entries:[],uncertain:true};
 entries.sort((a,b)=>a.shift.start.localeCompare(b.shift.start)||a.code.localeCompare(b.code));
 const counts=new Map();
 return {entries:entries.map((row,index)=>{const count=(counts.get(row.code)||0)+1;counts.set(row.code,count);return {...row,id:index===0?cell.id:cell.id+"_"+row.code.replace(/[^A-Z0-9]/g,"")+"_"+count,text:row.code};}),uncertain:false};
}
function monthlyTotals(entries) {
 const out={};
 for(const entry of entries||[]){const d=isoDate(entry.date);if(!d||!entry.shift||!Number.isFinite(entry.shift.minutes))continue;const month=d.slice(0,7);if(!out[month])out[month]={month,guards:0,plannedMinutes:0,occupations:0};const value=out[month];value.occupations++;if(entry.type==="GARDE"){value.guards++;value.plannedMinutes+=entry.shift.minutes;}}
 return Object.values(out).sort((a,b)=>a.month.localeCompare(b.month));
}
module.exports={knownCode,cellCodes,tmjCode,tmjOnly,tmjPresent,tmjCleanupDates,resolveOccupations,monthlyTotals,AGATT_HOST,AUTH_HOST,AGATT_URL,TRUSTED_AGATT_HOSTS,classifyShift,isoDate,nextDay,eventTimes,insideWindow,verifiedSnapshot,sourceCellDate,observedEvidence,completeYearView,retryablePreflight};
