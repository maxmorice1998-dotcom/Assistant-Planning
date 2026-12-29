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
 const present=pick(ok,ok,conflict,g,{...d,events:[...d.events,{dates:[date],indispo:true,botOwned:true,text:"[SDIS-BOT] Garde SDIS"}]});
 assert.equal(present.agattConflictOverlay,undefined);
 assert.equal(present.events.length,2);
 const uncertain=model.withConflictGuards(d,{...source,uncertainDates:[date]}, {agatt:ok},changes,today);assert.equal(uncertain,d);
 assert.equal(model.withConflictGuards(d,source,{agatt:bad},changes,today),d);
 assert.equal(model.withConflictGuards(d,source,{agatt:ok},[],today),d);
});
