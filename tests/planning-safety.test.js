"use strict";
const test=require("node:test"),assert=require("node:assert/strict"),s=require("../planning-safety");
test("24h guard is really 08:00 to 08:00 on the following day",()=>{const shift=s.classifyShift("08:00 - 08:00","G");assert.equal(shift.kind,"24h");assert.deepEqual(s.eventTimes("20270327",shift),{start:{dateTime:"2027-03-27T08:00:00",timeZone:"Europe/Paris"},end:{dateTime:"2027-03-28T08:00:00",timeZone:"Europe/Paris"}});});
test("day and night shifts differ; stage and training meetings can be short",()=>{assert.equal(s.classifyShift("08:00-20:00","J").kind,"12h_jour");const n=s.classifyShift("20:00 - 08:00","N");assert.equal(s.eventTimes("20270131",n).end.dateTime,"2027-02-01T08:00:00");assert.equal(s.classifyShift("09:00 - 12:30","S").minutes,210);assert.equal(s.classifyShift("14:00-15:00","SHR").minutes,60);});
test("unclear shifts and malformed dates never become invented events",()=>{assert.equal(s.classifyShift("09:00-12:00","G"),null);assert.equal(s.classifyShift("25:10-08:00","G"),null);assert.equal(s.classifyShift("08:00-08:00","J"),null);assert.equal(s.isoDate("20270230"),null);});
test("only fully covered blocks can be deleted; protect earliest day rest and end boundary",()=>{let w={start:"20261228",end:"20270628"};assert.equal(s.insideWindow(["2026-12-28"],w),false);assert.equal(s.insideWindow(["2027-06-28","2027-06-29"],w),false);assert.equal(s.insideWindow(["2027-06-27","2027-06-28"],w),true);assert.equal(s.insideWindow([],w),false);});
test("current run requires exact identifier, verified coverage and fresh timestamp",()=>{let now=Date.now(),a={runId:"a",coverageVerified:true,capturedAt:new Date(now).toISOString(),guardWindow:{start:"20261228",end:"20270628"},planning:{guards:[]}};assert.equal(s.verifiedSnapshot(a,"a",now),a);for(const v of [{...a,runId:"b"},{...a,coverageVerified:false},{...a,capturedAt:new Date(now-3600000).toISOString()}])assert.throws(()=>s.verifiedSnapshot(v,"a",now));assert.throws(()=>s.verifiedSnapshot(a,"",now));});
test("a year must be selected and every distinct day visible, including leap day",()=>{
 function dates(year){const out=[];for(let t=Date.UTC(year,0,1);t<Date.UTC(year+1,0,1);t+=86400000)out.push(new Date(t).toISOString().slice(0,10));return out;}
 for(const year of [2027,2028]){const full=dates(year),proof={selected:String(year),year,monthCount:12,agentCells:full.length,agentDates:full};assert.equal(s.completeYearView(proof),true);assert.equal(s.completeYearView({...proof,selected:String(year-1)}),false);assert.equal(s.completeYearView({...proof,monthCount:11}),false);assert.equal(s.completeYearView({...proof,agentDates:full.slice(1),agentCells:full.length-1}),false);assert.equal(s.completeYearView({...proof,agentDates:[...full.slice(1),full.at(-1)]}),false);}
});
test("retry only temporary preflight, not auth or MFA",()=>{assert.equal(s.retryablePreflight(new Error("Service temporairement indisponible")),true); for(const msg of ["reconnexion nécessaire","authentification 2FA","CAPTCHA","mot de passe invalide","Erreur écriture Google"]) assert.equal(s.retryablePreflight(new Error(msg)),false);});
test("multiple explicit occupations keep stable identifiers and ignore known-unknown codes",()=>{
 const r=s.resolveOccupations({id:"p1_20270112",text:"S\nSHR\nMTA"},[{code:"S",hours:"09:00-11:00"},{code:"SHR",hours:"14:00-15:00"},{code:"MTA",hours:"16:00-17:00"}]);
 assert.equal(r.uncertain,false);assert.equal(r.entries.length,2);assert.equal(r.entries[0].id,"p1_20270112");assert.equal(r.entries[1].id,"p1_20270112_SHR_1");assert.equal(r.entries[1].shift.minutes,60);
});
test("stacked ambiguous tooltip or conflicting explicit code cannot produce events",()=>{
 assert.equal(s.resolveOccupations({id:"p1_20270112",text:"S\nMTA"},[{hours:"09:00-11:00"}]).uncertain,true);
 assert.equal(s.resolveOccupations({id:"p1_20270112",text:"N"},[{code:"J",hours:"08:00-20:00"}]).uncertain,true);
});
test("monthly totals count only planned guard duration, not short stages",()=>{
 const totals=s.monthlyTotals([{date:"2027-01-12",type:"GARDE",shift:{minutes:1440}},{date:"2027-01-20",type:"GARDE",shift:{minutes:720}},{date:"2027-01-22",type:"STAGE",shift:{minutes:120}}]);
 assert.deepEqual(totals,[{month:"2027-01",guards:2,plannedMinutes:2160,occupations:3}]);
});