"use strict";

// Modèle métier unique : AGATT est la source de vérité.
// Les cellules inconnues (par exemple TMJ) restent visibles dans le diagnostic
// mais ne deviennent ni un événement Google ni une indisponibilité Dendreo.
function normalizeCode(value) {
  const text = String(value || "").trim().toUpperCase().replace(/\s+/g, " ");
  if (text === "G") return "G";
  if (text === "J") return "J";
  if (text === "N") return "N";
  if (text === "S") return "S";
  if (/^SHR(?:\s|$)/.test(text)) return text;
  return "";
}

function entryType(code) {
  const value = normalizeCode(code);
  if (["G", "J", "N"].includes(value)) return "GARDE";
  if (value === "S") return "STAGE";
  if (value.startsWith("SHR")) return "PRESENCE";
  return "AUTRE";
}

function nextDate(date) {
  const value = String(date || "").replace(/^(\d{4})(\d{2})(\d{2})$/, "$1-$2-$3");
  const d = new Date(`${value}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + 1);
  return d.toISOString().slice(0, 10);
}

function normalizeDate(value) {
  return String(value || "").replace(/^(\d{4})(\d{2})(\d{2})$/, "$1-$2-$3");
}

function dendreoDates(entry, reposCompensatoire) {
  const slot = dendreoSlot(entry, reposCompensatoire);
  return slot ? slot.dates : [];
}

function dendreoSlot(entry, reposCompensatoire) {
  if (entry.type && entry.type !== "GARDE") return null;
  const shift = entry.shift?.kind || entry.shift;
  const date = entry.date;
  if (shift === "12h_nuit") {
    if (!reposCompensatoire) return null;
    const restDate = nextDate(date);
    return { date: restDate, dates: [restDate], startTime: "08:00", endTime: "20:00", kind: "REPOS COMPENSATOIRE" };
  }
  if (shift === "24h") {
    if (reposCompensatoire) return { date, dates: [date, nextDate(date)], startTime: "08:00", endTime: "08:00", kind: "GARDE 24H + REPOS" };
    return { date, dates: [date], startTime: "00:00", endTime: "00:00", kind: "GARDE 24H" };
  }
  return { date, dates: [date], startTime: "08:00", endTime: "20:00", kind: "GARDE 12H JOUR" };
}

function expectedDendreoSlots(guards, reposCompensatoire) {
  return (Array.isArray(guards) ? guards : []).map(guard => ({
    guard,
    slot: dendreoSlot(guard, reposCompensatoire),
  })).filter(item => item.slot);
}

function buildPlanning(items, reposCompensatoire) {
  const entries = (Array.isArray(items) ? items : [])
    .map(item => {
      const code = normalizeCode(item.code || item.text);
      const date = normalizeDate(item.date);
      return {
        ...item,
        code,
        date,
        type: entryType(code),
        google: Boolean(code),
      };
    })
    .filter(item => item.date && item.type !== "AUTRE")
    .sort((a, b) => a.date.localeCompare(b.date) || a.id.localeCompare(b.id));

  const guards = entries.filter(item => item.type === "GARDE");
  const compensatoryRestDates = reposCompensatoire
    ? guards.flatMap(item => {
        const shift = item.shift?.kind || item.shift;
        if (shift === "24h" || shift === "12h_nuit") return [nextDate(item.date)];
        return [];
      })
    : [];

  const dendreoById = new Map(expectedDendreoSlots(guards, reposCompensatoire).map(item => [item.guard.id, item.slot]));
  const finalEntries = entries.map(item => ({
    ...item,
    dendreoDates: dendreoById.get(item.id)?.dates || [],
  }));
  return {
    entries: finalEntries,
    google: finalEntries.filter(item => item.google),
    guards,
    dendreo: guards.map(item => ({
      ...item,
      dendreoDates: dendreoById.get(item.id)?.dates || [],
      dendreoSlot: dendreoById.get(item.id),
      type: "GARDE",
    })).filter(item => item.dendreoDates.length),
    compensatoryRestDates: [...new Set(compensatoryRestDates)].sort(),
    reposCompensatoire: reposCompensatoire === true,
  };
}

function printPlanning(planning) {
  console.log(`PLANNING SOURCE AGATT : ${planning.entries.length} jour(s) reconnus`);
  for (const item of planning.entries) {
    const dendreo = item.type === "GARDE" ? (item.dendreoSlot ? `${item.dendreoSlot.date} ${item.dendreoSlot.startTime}-${item.dendreoSlot.endTime}` : "AUCUNE") : "AUCUNE";
    console.log(`AGATT date=${item.date} type=${item.type}`);
    console.log(`ACTION DENDREO date=${dendreo === "AUCUNE" ? "AUCUNE" : dendreo} action=${dendreo === "AUCUNE" ? "AUCUNE" : "A DETERMINER"}`);
  }
  for (const item of planning.dendreo) {
    if (item.dendreoSlot.kind === "REPOS COMPENSATOIRE") {
      console.log(`ACTION DENDREO date=${item.dendreoSlot.date} action=REPOS COMPENSATOIRE 08:00-20:00 (garde AGATT ${item.date})`);
    }
  }
  if (planning.compensatoryRestDates.length) {
    console.log(`REPOS COMPENSATOIRE : ${planning.compensatoryRestDates.join(",")}`);
  } else {
    console.log("REPOS COMPENSATOIRE : aucun");
  }
}

function validDay(value){
 const day=normalizeDate(value);if(!/^\d{4}-\d{2}-\d{2}$/.test(day))return "";
 const d=new Date(day+"T12:00:00Z");return Number.isFinite(d.getTime())&&d.toISOString().slice(0,10)===day?day:"";
}
function calendarRange(today=new Date()){
 const from=today.getFullYear()+"-"+String(today.getMonth()+1).padStart(2,"0")+"-"+String(today.getDate()).padStart(2,"0");
 const days=Array.from({length:28},(_,index)=>{const d=new Date(from+"T12:00:00Z");d.setUTCDate(d.getUTCDate()+index);return d.toISOString().slice(0,10);});
 return {from,to:days[27],days};
}
function modeLabel(mode,services={}){
 if(!["google-only","dendreo-only","google-dendreo"].includes(mode)){
  const g=services.google&&services.google.status!=="disabled",d=services.dendreo&&services.dendreo.status!=="disabled";
  mode=g&&d?"google-dendreo":g?"google-only":d?"dendreo-only":"";
 }
 return mode==="google-only"?"AGATT → Google Agenda":mode==="dendreo-only"?"AGATT → Dendreo":mode==="google-dendreo"?"AGATT → Google Agenda + Dendreo":"";
}
function onlyDendreoConflict(services={},changes=[],beforeMail=false){
 if(services.agatt?.status!=="ok"||services.dendreo?.status!=="partial"||services.dendreo?.stage!=="Conflits Dendreo")return false;
 if(!Array.isArray(changes)||!changes.some(c=>c?.service==="Dendreo"&&c.operation==="conflict"&&validDay(c.date))||changes.some(c=>c?.operation==="review"))return false;
 return Object.entries(services).every(([key,v])=>key==="dendreo"||["ok","disabled","skipped"].includes(v?.status)||(beforeMail&&key==="mail"&&v?.status==="pending"));
}
function dayClock(value){if(/^\d{4}-\d{2}-\d{2}$/.test(String(value||"")))return "00:00";if(/^\d{2}:\d{2}$/.test(String(value||"")))return value;const d=new Date(value);return Number.isFinite(d.getTime())?new Intl.DateTimeFormat("fr-FR",{hour:"2-digit",minute:"2-digit",hourCycle:"h23",timeZone:"Europe/Paris"}).format(d):"";}
function googleCalendar(events,today=new Date()){
 if(!Array.isArray(events))return null;const range=calendarRange(today),allowed=new Set(range.days);
 const rows=events.filter(e=>e&&allowed.has(validDay(e.date))).map(e=>({dates:[validDay(e.date)],text:String(e.summary||"Occupation AGATT").slice(0,200),startTime:dayClock(e.start),endTime:dayClock(e.end),indispo:false}));
 return {ok:true,source:"google",from:range.from,to:range.to,events:rows,scope:"managed"};
}
function sourceCalendar(snapshot,today=new Date()){
 if(!snapshot||!Array.isArray(snapshot.planning?.entries)||!Array.isArray(snapshot.observedDates)||!snapshot.observedDates.length)return null;
 const range=calendarRange(today),allowed=new Set(range.days),observed=new Set(snapshot.observedDates.map(validDay)),uncertain=new Set((snapshot.uncertainDates||[]).map(validDay));
 const ignoredDates=range.days.filter(d=>(snapshot.tmjOnlyDates||[]).map(validDay).includes(d));
 const unverifiedDates=range.days.filter(d=>!observed.has(d)||uncertain.has(d));
 const events=snapshot.planning.entries.filter(e=>e&&allowed.has(validDay(e.date))).map(e=>{
  const code=normalizeCode(e.code),type=entryType(code),shift=e.shift?.kind||"";
  const text=type==="GARDE"?shift==="24h"?"Garde 24 h":shift==="12h_nuit"?"Garde de nuit":shift==="12h_jour"?"Garde de jour":"Garde":type==="STAGE"?"Stage":type==="PRESENCE"?"Présence":"Occupation AGATT";
  return {dates:[validDay(e.date)],text,startTime:dayClock(e.shift?.start),endTime:dayClock(e.shift?.end),indispo:false};
 });
 return {ok:true,source:"agatt",from:range.from,to:range.to,events,unverifiedDates,ignoredDates,scope:"source"};
}
/* Overlay only: never claim an AGATT guard was written to Dendreo if the server refused it. */
function withConflictGuards(calendar,snapshot,services,changes,today=new Date()){
 if(!calendar||!Array.isArray(calendar.events)||!["ok","partial"].includes(services?.agatt?.status))return calendar;
 const conflictDates=new Set((changes||[]).filter(c=>c?.service==="Dendreo"&&(c.operation==="conflict"||(c.operation==="review"&&c.scope==="dendreo-slot"))).map(c=>validDay(c.date)).filter(Boolean));
 if(!conflictDates.size||!Array.isArray(snapshot?.planning?.entries)||!Array.isArray(snapshot.observedDates))return calendar;
 const observed=new Set(snapshot.observedDates.map(validDay)),uncertain=new Set((snapshot.uncertainDates||[]).map(validDay));
 const seen=new Set(),overlay=[];
 for(const e of snapshot.planning.entries){
  const sourceDay=validDay(e?.date),code=normalizeCode(e?.code);
  if(!sourceDay||!observed.has(sourceDay)||uncertain.has(sourceDay)||entryType(code)!=="GARDE")continue;
  const slot=dendreoSlot({...e,date:sourceDay},snapshot.planning.reposCompensatoire===true);
  if(!slot)continue;
  const day=slot.date;
  if(day<calendar.from||day>calendar.to||!conflictDates.has(day))continue;
  // Only an exact, same-root and same-hours managed slot confirms the expected occupation.
  if(calendar.events.some(x=>x?.botOwned===true&&x.indispo===true&&Array.isArray(x.fullDates)&&x.fullDates.length===slot.dates.length&&x.fullDates.every((d,i)=>d===slot.dates[i])&&x.startTime===slot.startTime&&x.endTime===slot.endTime))continue;
  const rest=code==="N"&&slot.kind==="REPOS COMPENSATOIRE";
  const start=rest?slot.startTime:dayClock(e.shift?.start),end=rest?slot.endTime:dayClock(e.shift?.end),key=[day,code,start,end].join("|");
  if(seen.has(key))continue;seen.add(key);
  const title=rest?"Repos après garde de nuit AGATT":code==="G"?"Garde 24 h AGATT":code==="J"?"Garde de jour AGATT":"Garde de nuit AGATT";
  overlay.push({dates:[day],text:title+" · Dendreo non confirmé",startTime:start,endTime:end,indispo:false,sourceOnly:true});
 }
 return overlay.length?{...calendar,events:[...overlay,...calendar.events],agattConflictOverlay:true}:calendar;
}
function monthStatuses(source){
 if(source?.monthlyPlanningStatus!==true||!source.monthlyStatuses||typeof source.monthlyStatuses!=="object")return {};
 const known=require("./agatt-month-status");
 return Object.fromEntries(Object.entries(source.monthlyStatuses).filter(([month,value])=>known.monthRange(month)&&known.label(value)).slice(0,7));
}
function selectCalendarView({dendreo,google,source,services,changes,today=new Date()}){
 if(!["ok","partial"].includes(services?.agatt?.status))return null;
 const range=calendarRange(today),valid=c=>c?.ok===true&&c.from===range.from&&c.to===range.to&&Array.isArray(c.events);
 const conflictDates=[...new Set((changes||[]).filter(c=>c?.service==="Dendreo"&&c.operation==="conflict").map(c=>validDay(c.date)).filter(Boolean))].sort();
 if(["ok","partial"].includes(services.dendreo?.status)&&valid(dendreo))return {...withConflictGuards(dendreo,source,services,changes,today),source:"dendreo",conflictDates,unverifiedDates:[...new Set((changes||[]).filter(c=>c?.service==="Dendreo"&&c.operation==="review"&&c.scope==="dendreo-slot").map(c=>validDay(c.date)).filter(Boolean))].sort(),monthlyStatuses:monthStatuses(source)};
 if(services.google?.status==="ok"&&valid(google))return {...google,source:"google",conflictDates,monthlyStatuses:monthStatuses(source)};
 const fallback=sourceCalendar(source,today);return fallback?{...fallback,conflictDates,monthlyStatuses:monthStatuses(source)}:null;
}
module.exports = { normalizeCode, entryType, dendreoDates, dendreoSlot, expectedDendreoSlots, buildPlanning, printPlanning, calendarRange, modeLabel, onlyDendreoConflict, googleCalendar, sourceCalendar, withConflictGuards, selectCalendarView, monthStatuses };
