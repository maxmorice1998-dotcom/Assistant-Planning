"use strict";
const test=require("node:test"),assert=require("node:assert/strict"),state=require("../dendreo-state"),deployment=require("../deployment-profile");
const event={id:"100000000123",start:"2027-01-30T08:00:00",end:"2027-02-02T08:00:00",title:"[SDIS-BOT] Garde",isIndispo:true};
test("an event crossing a query boundary keeps its real coverage",()=>{
 const [clipped]=state.normalizeEvents([event],"2027-01-31","2027-02-01");
 assert.deepEqual(clipped.dates,["2027-01-31","2027-02-01"]);
 assert.deepEqual(clipped.fullDates,["2027-01-30","2027-01-31","2027-02-01","2027-02-02"]);
 assert.equal(clipped.coverageComplete,false);assert.equal(state.coverageStart(clipped),"2027-01-30");
 assert.equal(state.sameCoverage(clipped,clipped.dates),false);
});
test("clipped events cannot even enter a delete verification",async()=>{
 const [clipped]=state.normalizeEvents([event],"2027-01-31","2027-02-01");
 await assert.rejects(state.verifyBotDeletion({url(){assert.fail("should not open original event");}},clipped),/couverture Dendreo partielle/);
});
test("a manual occurrence mentioning the bot marker is not bot-owned",()=>{
 const [row]=state.normalizeEvents([{...event,title:"note manuelle [SDIS-BOT]"}],"2027-01-01","2027-02-28");
 assert.equal(row.botOwned,false); assert.equal(row.coverageComplete,true);
});
test("Dendreo links use exact HTTPS origin and actual agenda path",()=>{
 const good="https://formation.pompiers-14.org/formateurs/42/agenda";
 assert.equal(deployment.isDendreoUrl(good,true),true);
 for(const u of ["http://formation.pompiers-14.org/formateurs/42/agenda","https://formation.pompiers-14.org.evil.test/agenda","https://evil.test/?next=https://formation.pompiers-14.org/agenda","https://user@formation.pompiers-14.org/agenda","https://formation.pompiers-14.org/login?next=/agenda"]){assert.equal(deployment.isDendreoUrl(u,true),false);}
});
test("readEvents refuses unknown origins before opening the DOM",async()=>{
 await assert.rejects(state.readEvents({url:()=>"https://evil.test/agenda",waitForFunction(){assert.fail("unwanted DOM");}},"2027-01-12","2027-01-12"),/Agenda Dendreo non verifie/);
});
test("same coverage but different hours is not an exact duplicate",()=>{
 const [row]=state.normalizeEvents([event],"2027-01-01","2027-02-28");
 assert.equal(state.sameSlot(row,{dates:row.fullDates,startTime:"09:00",endTime:"08:00"}),false);
 assert.equal(state.sameSlot(row,{dates:row.fullDates,startTime:"08:00",endTime:"08:00"}),true);
});test("agenda identity matches exact trainer ID, not merely the organization domain",()=>{
 const a="https://formation.pompiers-14.org/formateurs/42/agenda";
 assert.equal(deployment.matchesDendreoAgenda(a,a),true);assert.equal(deployment.matchesDendreoAgenda(a+"/",a),true);
 assert.equal(deployment.matchesDendreoAgenda(a.replace("/42/","/43/"),a),false);
 assert.equal(deployment.matchesDendreoAgenda(a,""),false);
});test("Dendreo real feed prepends a cross marker; only that exact prefix is accepted",()=>{
 const [real]=state.normalizeEvents([{...event,title:"\u274c [SDIS-BOT] Garde",isIndispo:true}],"2027-01-01","2027-02-28");
 assert.equal(real.botOwned,true);assert.equal(real.indispoId,"123");
 for(const title of ["Note [SDIS-BOT]","\u274c Note [SDIS-BOT]","[SDIS-BOT]fake","X [SDIS-BOT]"]){
  const [manual]=state.normalizeEvents([{...event,title}],"2027-01-01","2027-02-28");assert.equal(manual.botOwned,false,title);
 }
});
test("reject non-trainer agendas even on same Dendreo domain",()=>{
 assert.equal(deployment.isDendreoUrl("https://formation.pompiers-14.org/entreprises/42/agenda",true),false);
 assert.equal(deployment.isDendreoUrl("https://formation.pompiers-14.org/agenda",true),false);
});
test("an exact Dendreo keeper must still exist, not merely another event",async()=>{
 const rt=require("../runtime-config"),cfg=rt.config;rt.config=()=>({dendreoUrl:"https://formation.pompiers-14.org/formateurs/42/agenda"});
 const rows=[event,{...event,id:"100000000456"},{...event,id:"100000000789",start:"2027-01-30T09:00:00"}];
 const [target,keeper]=state.normalizeEvents(rows,"2027-01-01","2027-02-28");
 for(const altered of [[rows[0],rows[2]],[rows[0],{...rows[1],start:"2027-01-30T10:00:00"}]]){
  let reads=0;
  const page={url:()=>rt.config().dendreoUrl,waitForFunction:async()=>{},evaluate:async()=>{if(++reads!==1)assert.fail("edit or delete never allowed");return altered;}};
  try{await assert.rejects(state.deleteBot(page,target,keeper),/conserver absent ou modifie/);}finally{}
 }
 rt.config=cfg;
});
test("Dendreo refuses deletion when the bot block was renamed after planning, even with same ID and hours",async()=>{
 const rt=require("../runtime-config"),cfg=rt.config;rt.config=()=>({dendreoUrl:"https://formation.pompiers-14.org/formateurs/42/agenda"});
 const [target]=state.normalizeEvents([event],"2027-01-01","2027-02-28");let reads=0;
 const page={url:()=>rt.config().dendreoUrl,waitForFunction:async()=>{},evaluate:async()=>{if(++reads===1)return [{...event,title:"[SDIS-BOT] Ne pas supprimer"}];return "https://formation.pompiers-14.org/formateurs/42/events/123";}};
 try{await assert.rejects(state.verifyBotDeletion(page,target),/modifi|absent/);assert.equal(reads,1);}finally{rt.config=cfg;}
});
test("malformed Dendreo times cannot silently become midnight or validate a reversed timed event",()=>{
 for(const row of [{...event,start:"2027-01-30T25:00:00"},{...event,start:"2027-01-30Tbad"},{...event,end:"2027-02-02T08:99:00"},{...event,start:"2027-01-30T08:00:00",end:"2027-01-30T07:00:00"}])assert.throws(()=>state.normalizeEvents([row],"2027-01-01","2027-02-28"),/horaire|date|chronolog/i);
});
test("an ambiguous reused Dendreo ID is rejected even when its first occurrence is outside the requested window",()=>{
 assert.throws(()=>state.normalizeEvents([{...event,start:"2026-12-01T08:00:00",end:"2026-12-01T12:00:00"},event],"2027-01-01","2027-02-28"),/Identifiant Dendreo ambigu/);
});

test("edit form must retain the exact title of the verified bot event, excluding the calendar's cross prefix",async()=>{const rt=require("../runtime-config"),cfg=rt.config;rt.config=()=>({dendreoUrl:"https://formation.pompiers-14.org/formateurs/42/agenda"});const row={...event,title:"\u274c [SDIS-BOT] Garde"};const [target]=state.normalizeEvents([row],"2027-01-01","2027-02-28");const backup={};for(const k of ["location","window","fetch","DOMParser"]){backup[k]=global[k];}try{global.location=new URL(rt.config().dendreoUrl);global.window={config_agenda:{events_url:rt.config().dendreoUrl.replace("/agenda","/events")}};global.fetch=async()=>({ok:true,text:async()=>"fixture form"});let title="[SDIS-BOT] Garde";global.DOMParser=class{parseFromString(){const fields={id_event:"123",titre:title,date_debut:"30/01/2027",date_fin:"02/02/2027",heure_debut:"08:00",heure_fin:"08:00",recurrent:"0"};return {querySelector:s=>({value:fields[/name="([^"]+)"/.exec(s)[1]]})};}};const page={url:()=>rt.config().dendreoUrl,waitForFunction:async()=>{},evaluate:async(fn,args)=>args.from?[row]:fn(args)};assert.match((await state.verifyBotDeletion(page,target)).url,/events\/123$/);title="[SDIS-BOT] Renamed";await assert.rejects(state.verifyBotDeletion(page,target),/formulaire/);}finally{for(const k of Object.keys(backup)){if(backup[k]===undefined)delete global[k];else global[k]=backup[k];}rt.config=cfg;}});
