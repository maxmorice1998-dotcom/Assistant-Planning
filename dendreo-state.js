"use strict";
const fs = require('fs');
const runtime = require('./runtime-config'); const deployment=require('./deployment-profile');
const { writeExecutionSnapshot } = require('./sdis-utils');
const operationLock = require('./operation-lock');
const MARKER = '[SDIS-BOT]';
// Dendreo ajoute exactement U+274C puis un espace au titre des indisponibilités.
function isBotTitle(text) { return /^(?:\u274c(?:\ufe0f)?\s+)?\[SDIS-BOT\](?:\s|$)/.test(String(text||"").trim()); }

function normalizeDate(value) {
  const s = String(value || '').trim();
  const m = /^(\d{4})-?(\d{2})-?(\d{2})$/.exec(s);
  if (!m) throw new Error(`Date AGATT invalide : ${s}`);
  const iso = `${m[1]}-${m[2]}-${m[3]}`;
  if (new Date(iso + 'T12:00:00Z').toISOString().slice(0, 10) !== iso) throw new Error(`Date invalide : ${s}`);
  return iso;
}
function nextDate(date) {
  const d = new Date(normalizeDate(date) + 'T12:00:00Z');
  d.setUTCDate(d.getUTCDate() + 1);
  return d.toISOString().slice(0, 10);
}
function addDaysDate(date, days) {
  const d = new Date(normalizeDate(date) + 'T12:00:00Z');
  d.setUTCDate(d.getUTCDate() + Number(days || 0));
  return d.toISOString().slice(0, 10);
}
function dateRange(date, days) {
  const out = [];
  let x = date;
  for (let i = 0; i < Number(days || 1); i++) { out.push(x); x = nextDate(x); }
  return out;
}
function coverageStart(item) {
  const d = Array.isArray(item && (item.fullDates||item.dates)) ? (item.fullDates||item.dates) : [];
  return d.length ? d[0] : null;
}
function sameCoverage(item, expected) {
  const d = Array.isArray(item && (item.fullDates||item.dates)) ? (item.fullDates||item.dates) : null;
  return Boolean(d && Array.isArray(expected) && d.length === expected.length && d.every((v, i) => v === expected[i]));
}
function sameSlot(item, expected) {
  return Boolean(sameCoverage(item, expected.dates) && item.startTime === expected.startTime && item.endTime === expected.endTime);
}
function normalizeGuards(rows) {
  const map = new Map();
  for (const row of rows) {
    const date = normalizeDate(row.date);
    const shift = row.shift || '24h';
    if (!['24h', '12h_jour', '12h_nuit'].includes(shift)) throw new Error(`Garde ambiguë : ${date} ${shift}`);
    console.log(`AGATT reçue=${row.date} date=${date} shift=${shift}`);
    // Une nuit ne doit jamais écraser une garde de jour de la même date.
    if (!map.has(date) || map.get(date).shift === '12h_nuit') map.set(date, {...row, date, shift});
  }
  const all = [...map.values()].sort((a,b)=>a.date.localeCompare(b.date));
  return {guards:all.filter(g=>g.shift !== '12h_nuit'), nights:all.filter(g=>g.shift === '12h_nuit')};
}
function eventDateParts(value){
 const raw=String(value||""),m=/^(\d{4}-\d{2}-\d{2})(?:T(\d{2}):(\d{2})(?::(\d{2})(?:\.(\d+))?)?(?:Z|([+-])(\d{2}):(\d{2}))?)?$/.exec(raw);
 if(!m||(m[2]!==undefined&&(Number(m[2])>23||Number(m[3])>59||Number(m[4]||0)>59||Number(m[7]||0)>23||Number(m[8]||0)>59)))throw new Error("Date ou horaire Dendreo invalide.");
 const date=normalizeDate(m[1]),seconds=Number(m[2]||0)*3600+Number(m[3]||0)*60+Number(m[4]||0)+Number("0."+(m[5]||"0"));
 return {date,time:m[2]===undefined?"00:00":m[2]+":"+m[3],seconds,dateOnly:m[2]===undefined};
}
function normalizeEvents(rows, from, to) {
  if (!Array.isArray(rows)) throw new Error('Réponse Dendreo invalide : liste attendue.');
  const found = new Map();
  for (const ev of rows) {
    const id=String(ev?.id||""),start=String(ev?.start||"");
    if(!id||!start)throw new Error("Événement Dendreo sans identifiant/date fiable.");
    const begin=eventDateParts(start),first=begin.date,end=String(ev.end||""),finish=end?eventDateParts(end):begin,last=finish.date;
    if(end&&first===last&&finish.seconds<begin.seconds)throw new Error("Horaires Dendreo inversés.");
    const exclusive=Boolean(end&&(finish.dateOnly||finish.seconds===0));
    if(last<first)throw new Error("Dates Dendreo inversees."); const dates = [],fullDates=[];
    for (let d = first, n=0; d <= last; d=nextDate(d)) {
      if (++n > 3700) throw new Error('Durée Dendreo incohérente.');
      if (exclusive && d === last) break;
      fullDates.push(d); if (d >= from && d <= to) dates.push(d);
    }
    const text = String(ev.title || '');
    const indispo = (ev.extendedProps?.isIndispo ?? ev.isIndispo) === true;
    const startTime=begin.time,endTime=finish.time;
    if(indispo&&isBotTitle(text)&&(!end||!fullDates.length||first===last&&finish.seconds<=begin.seconds))throw new Error("Durée ou horaire Dendreo non confirmé pour un bloc géré.");
    const item = {id,eventIds:[id],dates,fullDates,coverageComplete:dates.length===fullDates.length,startTime,endTime,text,indispo,botOwned:isBotTitle(text),
      singleDay:first === dates[0] && nextDate(first) === last && !!exclusive,
      indispoId:/^100000000\d+$/.test(id) ? id.slice(9) : ''};
    if (found.has(id) && JSON.stringify(found.get(id)) !== JSON.stringify(item)) throw new Error(`Identifiant Dendreo ambigu : ${id}`);
    found.set(id,item);
  }
  return [...found.values()].filter(e=>e.dates.length);
}
async function readEvents(page, from, to) {
  if(!deployment.matchesDendreoAgenda(page.url(),runtime.config().dendreoUrl))throw new Error("Agenda Dendreo non verifie."); normalizeDate(from); normalizeDate(to);
  await page.waitForFunction(()=>window.calendar&&window.config_agenda?.events_url || document.querySelector('.fc'), {timeout:20000});
  // Lire la même source que FullCalendar, sans cache DOM, navigateur ou snapshot.
  // Ancien extranet : window.config_agenda.events_url. Nouvel extranet : endpoint /events dérivé de l'URL de la page.
  const rows = await page.evaluate(async ({from,end,expectedPath})=>{if(location.pathname.replace(/\/$/,"")!==expectedPath)throw new Error("Agenda change pendant la lecture.");
    let url;
    if (window.config_agenda && window.config_agenda.events_url) {
      url = new URL(window.config_agenda.events_url, location.href);
    } else {
      const base=location.origin+location.pathname.replace(/\/agenda\/?$/,'')+'/events';
      url=new URL(base);
      url.search=new URLSearchParams({mode:'filter_agenda',agendaType:'agenda_principal',agendaMode:'principal',showAgendaAdfs:'true',hideAgendaElearning:'false',showEntrepriseEvents:'false',showParticipantEvents:'false',showContactEvents:'false',typeAgendaEvents:'me_or_groups'});
    }
    if (url.origin !== location.origin||url.pathname.replace(/\/$/,'')!==expectedPath.replace(/\/agenda$/,'')+'/events') throw new Error('Source Dendreo hors agenda.');
    url.searchParams.set('start',from+'T00:00:00');
    url.searchParams.set('end',end+'T00:00:00');
    const response = await fetch(url,{cache:'no-store',credentials:'same-origin',redirect:'error',signal:AbortSignal.timeout(25000)});
    const text=await response.text();
    if (!response.ok) throw new Error(`Lecture Dendreo HTTP ${response.status}`);
    if (!/json/i.test(String(response.headers.get('content-type')||'')) || /^\s*</.test(text)) throw new Error('DENDREO_LOGIN_REQUIRED');
    try{return JSON.parse(text);}catch{throw new Error('DENDREO_LOGIN_REQUIRED');}
  },{from,end:nextDate(to),expectedPath:new URL(runtime.config().dendreoUrl).pathname.replace(/\/$/,"")});
  return normalizeEvents(rows,from,to);
}
function dayState(events,date) {
  const all=events.filter(e=>e.dates.includes(date));
  return {all,bots:all.filter(e=>e.botOwned && e.indispo),manual:all.filter(e=>!e.botOwned)};
}
function logDay(date,state,decision) {
  console.log(`DENDREO date=${date} événements=${JSON.stringify(state.all.map(e=>({id:e.id,bot:e.botOwned,indispo:e.indispo})))} bot=${state.bots.length} manuel=${state.manual.length} décision=${decision}`);
}
async function verifyBotDeletion(page,item,preserveOne=false) {
  if (!item.botOwned || !item.indispo || !/^\d+$/.test(item.indispoId)) throw new Error('Suppression sans appartenance/identifiant certain interdite.');
  if(item.coverageComplete!==true)throw new Error("Suppression bloquee : couverture Dendreo partielle."); const dates=Array.isArray(item.fullDates)&&item.fullDates.length?item.fullDates:[];
  if(!dates.length||dates.length>7)throw new Error('Suppression : plage Dendreo invalide.');
  const keeper=preserveOne||null;if(keeper&&(!keeper.botOwned||!keeper.indispo||keeper.id===item.id||!keeper.coverageComplete))throw new Error("Conservation du creneau exact non confirmee.");const allDates=[...dates,...(keeper?keeper.fullDates:[])].sort();const date=allDates[0],endDate=allDates.at(-1);
  const before=await readEvents(page,date,endDate);
  if(keeper&&!before.some(e=>e.id===keeper.id&&e.botOwned&&e.indispo&&e.coverageComplete&&e.text===keeper.text&&sameSlot(e,{dates:keeper.fullDates,startTime:keeper.startTime,endTime:keeper.endTime})))throw new Error("Creneau exact a conserver absent ou modifie : suppression interdite.");
  if (!before.some(e=>e.id===item.id && e.botOwned && e.indispo && e.coverageComplete && e.text===item.text && sameSlot(e,{dates,startTime:item.startTime,endTime:item.endTime}))) throw new Error('Événement à supprimer modifié ou absent.');
  const verification=await page.evaluate(async ({item,marker,expectedOrigin,expectedPath,expectedTitle})=>{ if(location.pathname.replace(/\/$/,"")!==expectedPath)throw new Error("Agenda change avant suppression.");
    const start=item.dates[0], end=item.dates[item.dates.length-1];
    const eventsBase=String(window.config_agenda?.events_url || location.origin+location.pathname.replace(/\/agenda\/?$/,'')+'/events').replace(/\/$/,'');
    const editUrl=new URL(eventsBase+"/"+item.indispoId+"/edit",location.href);if(location.origin!==expectedOrigin||editUrl.origin!==expectedOrigin||editUrl.pathname!==expectedPath.replace(/\/agenda$/,"")+"/events/"+item.indispoId+"/edit")throw new Error("Formulaire edit hors origine."); const r=await fetch(editUrl,{cache:"no-store",credentials:"same-origin",redirect:"error",signal:AbortSignal.timeout(20000)});
    if(!r.ok)throw new Error(`GET edit HTTP ${r.status}`);
    const doc=new DOMParser().parseFromString(await r.text(),'text/html');
    const val=name=>doc.querySelector(`[name="${name}"]`)?.value;
    const fr=date=>date.split('-').reverse().join('/');
    const rec=String(val('recurrent')??'').trim();
    const formStart=val('date_debut')||val('date');
    const formEnd=val('date_fin');
    const dateOk=formStart===fr(start) && (formEnd===fr(end)||(!formEnd&&start===end)); const startTime=String(val('heure_debut')||'').slice(0,5),endTime=String(val('heure_fin')||'').slice(0,5);const timesOk=startTime===item.startTime&&endTime===item.endTime;
    const title=String(val('titre')||'').trim();
    const mismatch=val('id_event')!==item.indispoId || title!==expectedTitle || !(title===marker||title.startsWith(marker+" ")) || !dateOk || !timesOk || (rec!=='' && rec!=='0' && rec.toLowerCase()!=='false');
    if(mismatch)throw new Error("Suppression bloquee : formulaire id/marqueur/date/horaires/recurrence non confirme.");
    const url=new URL(`${eventsBase}/${item.indispoId}`,location.href);
    if(url.origin!==location.origin)throw new Error('Suppression hors origine interdite.');
    return url.href;
  },{item,marker:MARKER,expectedTitle:require("./agatt-month-status").displayParts(item.text).title,expectedOrigin:new URL(deployment.DEFAULT_DENDREO).origin,expectedPath:new URL(runtime.config().dendreoUrl).pathname.replace(/\/$/,"")});
  return {before, dates:allDates, url:verification};
}
async function deleteBot(page,item,preserveOne=false) {
  const {before,dates,url}=await verifyBotDeletion(page,item,preserveOne);
  assertWriteLock();operationLock.assertParentMutation();
  writeExecutionSnapshot({dendreoWrites:true,dendreo:null});
  assertWriteLock();operationLock.assertParentMutation();
  await page.evaluate(async ({url,expectedPath})=>{if(location.origin!==new URL(url).origin||location.pathname.replace(/\/$/,"")!==expectedPath)throw new Error("Suppression hors agenda."); return new Promise((resolve,reject)=>jQuery.ajax({url,type:'DELETE',timeout:20000,success:()=>resolve(true),error:x=>reject(new Error(`DELETE HTTP ${x.status}`))}));},{url,expectedPath:new URL(runtime.config().dendreoUrl).pathname.replace(/\/$/,"")});
  const after=await readEvents(page,dates[0],dates[dates.length-1]);
  if(after.some(e=>e.id===item.id))throw new Error(`DELETE non confirmé : ${item.id}`);
  for(const e of before.filter(e=>e.id!==item.id))if(!after.some(a=>a.id===e.id && a.text===e.text&&sameSlot(a,{dates:e.fullDates,startTime:e.startTime,endTime:e.endTime})))throw new Error('État voisin modifié pendant suppression.');
  console.log(`VÉRIFIÉ DELETE date=${item.dates[0]} id=${item.id} absent du serveur`);
}

async function updateBotStatus(page,item,slot,baseTitle){
 const status=require("./agatt-month-status"),desired=status.title(baseTitle,slot.planningStatus),strip=t=>status.displayParts(t).title;
 if(!slot.planningStatus||!status.label(slot.planningStatus)||!status.verifiedManagedTitle(item.text,baseTitle)||!sameSlot(item,slot)||!item.coverageComplete||strip(item.text)===desired)throw new Error("Modification du statut Dendreo non justifiée.");
 let proof;try{proof=await verifyBotDeletion(page,item);}catch(error){error.code="STATUS_PRECHECK";throw error;}
 const {before,dates,url}=proof;
 const actualEndDate=item.endTime==="00:00"?nextDate(item.fullDates.at(-1)):item.fullDates.at(-1);
 assertWriteLock();operationLock.assertParentMutation();
 writeExecutionSnapshot({dendreoWrites:true,dendreo:null});
 assertWriteLock();operationLock.assertParentMutation();
 await page.evaluate(async ({url,item,slot,title,actualEndDate,expectedPath,originalTitle})=>{
  const target=new URL(url),expected=expectedPath.replace(/\/agenda$/,"")+"/events/"+item.indispoId;
  if(location.origin!==target.origin||location.pathname.replace(/\/$/,"")!==expectedPath||target.pathname!==expected)throw new Error("Modification Dendreo hors agenda.");
  const r=await fetch(url+"/edit",{cache:"no-store",credentials:"same-origin",redirect:"error",signal:AbortSignal.timeout(20000)});
  if(!r.ok)throw new Error("Formulaire de modification Dendreo indisponible.");
  const doc=new DOMParser().parseFromString(await r.text(),"text/html"),val=n=>doc.querySelector('[name="'+n+'"]')?.value;
  const fr=date=>date.split("-").reverse().join("/"),old=originalTitle;
  const first=item.fullDates[0],last=item.fullDates.at(-1),start=val("date_debut")||val("date"),end=val("date_fin"),rec=String(val("recurrent")??"").trim(),type=val("type"),description=val("description");
  if(val("id_event")!==item.indispoId||String(val("titre")||"").trim()!==old||start!==fr(first)||(end?end!==fr(last):first!==last)||String(val("heure_debut")||"").slice(0,5)!==item.startTime||String(val("heure_fin")||"").slice(0,5)!==item.endTime||!["","0","false"].includes(rec.toLowerCase())||!type||typeof description!=="string")throw new Error("Modification Dendreo bloquée : événement ou formulaire modifié.");
  // Native agenda uses PUT for edit, same event id, same validated coverage, type and description.
  const body=new URLSearchParams({id_event:item.indispoId,titre:title,description,type,date_debut:fr(slot.startDate),date_fin:fr(actualEndDate),heure_debut:slot.startTime,heure_fin:slot.endTime,recurrent:"0"});
  const result=await fetch(url,{method:"PUT",credentials:"same-origin",redirect:"error",body,signal:AbortSignal.timeout(25000),headers:{"X-Requested-With":"XMLHttpRequest"}});
  if(!result.ok)throw new Error("Modification du statut Dendreo HTTP "+result.status);
 },{url,item,slot,title:desired,actualEndDate,originalTitle:strip(item.text),expectedPath:new URL(runtime.config().dendreoUrl).pathname.replace(/\/$/,"")});
 const after=await readEvents(page,dates[0],dates.at(-1));const current=after.find(e=>e.id===item.id);
 if(!current||!current.indispo||!current.botOwned||!current.coverageComplete||!sameSlot(current,slot)||strip(current.text)!==desired||status.displayParts(current.text).decoration!==status.displayParts(item.text).decoration||after.length!==before.length)throw new Error("Statut Dendreo non confirmé : aucun nouvel essai automatique.");
 for(const neighbor of before.filter(e=>e.id!==item.id))if(!after.some(e=>e.id===neighbor.id&&e.text===neighbor.text&&e.indispo===neighbor.indispo&&e.botOwned===neighbor.botOwned&&sameSlot(e,{dates:neighbor.fullDates,startTime:neighbor.startTime,endTime:neighbor.endTime})))throw new Error("Événement voisin modifié pendant le changement de statut.");
 console.log("VERIFIE UPDATE DATE="+slot.startDate+" statut="+status.label(slot.planningStatus));
}

let writeGuard=null;
function assertWriteLock(){return operationLock.assertOwned(runtime.dataPath(".dendreo-write.lock"),writeGuard,"dendreo-write");}
function acquireWriteLock() {
  const file=runtime.dataPath('.dendreo-write.lock');
  const created=operationLock.create(file,'dendreo-write',{ownerNames:['node.exe'],phase:'dendreo'},{logFile:runtime.dataPath('assistant-planning.log')});
  writeGuard=created;return ()=>{try{fs.closeSync(created.fd);}catch{}operationLock.release(file,created);if(writeGuard===created)writeGuard=null;};
}
module.exports={MARKER,isBotTitle,normalizeDate,nextDate,addDaysDate,dateRange,coverageStart,sameCoverage,sameSlot,normalizeGuards,normalizeEvents,readEvents,dayState,logDay,verifyBotDeletion,deleteBot,updateBotStatus,acquireWriteLock,assertWriteLock};
