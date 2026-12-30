"use strict";
const test=require("node:test"),assert=require("node:assert/strict"),model=require("../planning-model");
const today=new Date(2026,11,29,12),range=model.calendarRange(today),date=range.from,events=[{date,summary:"Garde",start:date,end:date}];
const source={planning:{entries:[{date,code:"G",shift:{kind:"24h",start:"08:00",end:"08:00"}}]},observedDates:[date.replace(/-/g,""),"20261230"],tmjOnlyDates:["20261230"],uncertainDates:["20261231"]};
const g=model.googleCalendar(events,today),d={ok:true,from:range.from,to:range.to,events:[{dates:[date],text:"Formation",startTime:"09:00",endTime:"17:00"}]},ok={status:"ok"},bad={status:"error"},off={status:"disabled"},conflict={status:"partial",stage:"Conflits Dendreo"},changes=[{service:"Dendreo",date,operation:"conflict"}];
function pick(agatt,google,dendreo,gCal=g,dCal=d){return model.selectCalendarView({dendreo:dCal,google:gCal,source,services:{agatt,google,dendreo},changes,today});}
test("calendar source priority respects selection and verified post-read",()=>{
 assert.equal(pick(ok,ok,ok).source,"dendreo");
 assert.equal(pick(ok,ok,off).source,"google");assert.equal(pick(ok,off,ok).source,"dendreo");
 assert.equal(pick(ok,bad,ok).source,"dendreo");assert.equal(pick(ok,ok,bad).source,"google");
 assert.equal(pick(ok,ok,conflict).source,"dendreo");assert.deepEqual(pick(ok,ok,conflict).conflictDates,[date]);
 assert.equal(pick(ok,bad,bad).source,"agatt");assert.equal(pick(ok,ok,off,null,null).source,"agatt");
 assert.equal(pick(bad,ok,ok),null);
 assert.equal(pick(ok,ok,ok,g,{...d,from:"2026-12-28"}).source,"google");
});
test("source display marks unverified dates, TMJ and the guard's start day",()=>{
  const v=pick(ok,bad,bad);assert.deepEqual(v.events[0].dates,[date]);assert.deepEqual(v.ignoredDates,["2026-12-30"]);assert.ok(v.unverifiedDates.includes("2026-12-31"));assert.equal(v.events[0].text,"Garde 24 h");assert.equal(v.to,"2027-01-25");
});
test("Google snapshot is restricted to the verified read and correct 28-day range",()=>{
 const view=model.googleCalendar([...events,{date:"2027-02-01",summary:"outside"}],today);
 assert.equal(view.scope,"managed");assert.equal(view.events.length,1);assert.deepEqual(view.events[0].dates,[date]);assert.equal(view.events[0].startTime,"00:00");
});
test("conflict-only classification never hides unrelated partial or error",()=>{
 const services={agatt:ok,google:ok,dendreo:conflict,mail:ok};assert.equal(model.onlyDendreoConflict(services,changes),true);
 assert.equal(model.onlyDendreoConflict({...services,google:bad},changes),false);
 assert.equal(model.onlyDendreoConflict({...services,mail:bad},changes),false);
 assert.equal(model.onlyDendreoConflict({...services,agatt:{status:"partial"}},changes),false);
 assert.equal(model.onlyDendreoConflict({...services,local:bad},changes),false);
 assert.equal(model.onlyDendreoConflict({...services,mail:{status:"pending"}},changes,true),true);
 assert.equal(model.onlyDendreoConflict(services,[...changes,{service:"AGATT",operation:"review",date}]),false);
 assert.equal(model.onlyDendreoConflict({...services,dendreo:{status:"partial",stage:"Network error"}},changes),false);
 assert.equal(model.onlyDendreoConflict(services,[]),false);
});
test("mode label never includes disabled destination",()=>{
 assert.equal(model.modeLabel("google-only"),"AGATT → Google Agenda");assert.equal(model.modeLabel("dendreo-only"),"AGATT → Dendreo");assert.equal(model.modeLabel("google-dendreo"),"AGATT → Google Agenda + Dendreo");assert.equal(model.modeLabel("",{google:off,dendreo:ok}),"AGATT → Dendreo");
});
test("an absent guard on a real Dendreo conflict stays visible as unconfirmed source only",()=>{
 const view=pick(ok,ok,conflict);
 assert.equal(view.agattConflictOverlay,true);
 assert.equal(view.events.length,2);
 assert.equal(view.events[0].sourceOnly,true);
 assert.match(view.events[0].text,/Garde 24 h AGATT/);
 assert.equal(view.events[0].indispo,false);
 assert.deepEqual(view.events[0].dates,[date]);
 assert.equal(view.events[1].text,"Formation");
 assert.equal(d.events.length,1,"original remote calendar must not be modified");
 const present=pick(ok,ok,conflict,g,{...d,events:[...d.events,{dates:[date],fullDates:[date],startTime:"00:00",endTime:"00:00",indispo:true,botOwned:true,text:"[SDIS-BOT] Garde SDIS"}]});
 assert.equal(present.agattConflictOverlay,undefined);
 assert.equal(present.events.length,2);
 const uncertain=model.withConflictGuards(d,{...source,uncertainDates:[date]}, {agatt:ok},changes,today);assert.equal(uncertain,d);
 assert.equal(model.withConflictGuards(d,source,{agatt:bad},changes,today),d);
 assert.equal(model.withConflictGuards(d,source,{agatt:ok},[],today),d);
});

test("wrong managed hours or coverage never hide the unconfirmed guard on a conflict day",()=>{
 for(const wrong of [
  {dates:[date],fullDates:[date],startTime:"08:00",endTime:"12:00"},
  {dates:[date],fullDates:["2026-12-28",date],startTime:"08:00",endTime:"08:00"},
  {dates:[date]}
 ]){
  const calendar={...d,events:[...d.events,{...wrong,botOwned:true,indispo:true,text:"[SDIS-BOT] Garde SDIS"}]};
  const v=pick(ok,ok,conflict,g,calendar);assert.equal(v.agattConflictOverlay,true);assert.equal(v.events[0].sourceOnly,true);
  assert.equal(v.events.length,3);assert.equal(calendar.events.length,2);
 }
});
test("night rest conflict never invents a second guard on the next day",()=>{
 const night={planning:{reposCompensatoire:true,entries:[{date,code:"N",shift:{kind:"12h_nuit",start:"20:00",end:"08:00"}}]},observedDates:[date,"2026-12-30"],uncertainDates:[]};
 const next="2026-12-30",cal={...d,events:[]};const v=model.withConflictGuards(cal,night,{agatt:ok},[{service:"Dendreo",date:next,operation:"conflict"}],today);
 assert.equal(v.agattConflictOverlay,true);assert.equal(v.events[0].sourceOnly,true);assert.deepEqual(v.events[0].dates,[next]);assert.match(v.events[0].text,/^Repos après garde de nuit AGATT/);
});
test("failed final slot check is reported as an unverified day, not a fictional confirmed guard",()=>{
 const changes=require("../colleague-runner").extractConfirmedChanges("DENDREO CRENEAU NON CONFIRME DATE="+date+" TYPE=HORAIRES","check-dendreo-alerts.js");
 assert.deepEqual(changes,[{service:"Dendreo",operation:"review",date,scope:"dendreo-slot",label:"Horaires non conformes"}]);
 const v=model.selectCalendarView({dendreo:d,google:g,source,services:{agatt:ok,google:ok,dendreo:{status:"partial",stage:"Controle Dendreo"}},changes,today});
 assert.equal(v.events[0].sourceOnly,true);assert.deepEqual(v.unverifiedDates,[date]);assert.deepEqual(v.conflictDates,[]);
});