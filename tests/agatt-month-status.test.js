"use strict";
const test=require("node:test"),assert=require("node:assert/strict"),s=require("../agatt-month-status");
test("real class and text pairs match; contradictory or unknown status remains unknown",()=>{
 for(const [k,v] of Object.entries(s.STATUS))assert.equal(s.parseStatus([{className:"statut "+k,label:v.text}]),k);
 assert.equal(s.parseStatus([{className:"statut previsionnelNonValide",label:"PRÉVISIONNEL VALIDÉ"}]),null);
 assert.equal(s.parseStatus([]),null);assert.equal(s.parseStatus([{className:"statut realiseValide",label:"RÉALISÉ VALIDÉ"},{className:"statut previsionnelNonValide",label:"PRÉVISIONNEL NON VALIDÉ"}]),null);
});
test("whole calendar month verified, including leap year",()=>{assert.deepEqual(s.monthRange("2028-02"),{start:"20280201",end:"20280229"});assert.equal(s.monthRange("2027-13"),null);});
test("collective navigation restricts origin, path, action and parameters",()=>{let good="https://agatt-prod.sdis14.fr/register/index.php?a=gardeMois&d=20261201&f=20261231";assert.equal(s.collectiveUrl(good,"2027-02"),good.replace("20261201","20270201").replace("20261231","20270228"));for(const bad of [good.replace("agatt-prod.sdis14.fr","evil.test"),good+"&agent=12",good.replace("gardeMois","gardeExercice")])assert.equal(s.collectiveUrl(bad,"2027-02"),null);});
test("no collective access by default; no non-bot title eligible",async()=>{assert.deepEqual(await s.readMonthStatuses({browser:{newPage(){assert.fail("no consent")}},page:{evaluate(){assert.fail("no consent")}},months:["2027-01"],enabled:false}),{});assert.equal(s.verifiedManagedTitle("☃ [SDIS-BOT] Garde","[SDIS-BOT] Garde"),false);assert.equal(s.verifiedManagedTitle("[SDIS-BOT] Garde - Personnalisée","[SDIS-BOT] Garde"),false);assert.equal(s.verifiedManagedTitle("❌ [SDIS-BOT] Garde - Prévisionnelle","[SDIS-BOT] Garde"),true);});
test("isolated monthly navigation returns only known status, closes its tab on error",async()=>{let url="",closed=0;let req=[];let page={evaluate:async()=>"?a=gardeMois&d=20261201&f=20261231"};const owned={setCacheEnabled:async v=>assert.equal(v,false),goto:async u=>{url=u;req.push(u);if(u.includes("20270201"))throw Error("offline")},url:()=>url,waitForSelector:async()=>{},evaluate:async()=>[{className:"statut previsionnelNonValide",label:"PRÉVISIONNEL NON VALIDÉ"}],close:async()=>closed++};assert.deepEqual(await s.readMonthStatuses({browser:{newPage:async()=>owned},page,months:["2027-01","2027-02"],enabled:true}),{"2027-01":"previsionnelNonValide"});assert.equal(req.length,2);assert.equal(closed,1);});
test("accept exact provider decoration but reject custom or ambiguous managed titles",()=>{
 const base="[SDIS-BOT] Garde SDIS",raw="❌ "+base+" (Congé payé)\nFORMATEUR Fictif";
 assert.equal(s.displayParts(raw).title,base);
 assert.equal(s.verifiedManagedTitle(raw,base),true);
 assert.equal(s.verifiedManagedTitle("❌ "+base+" - Personnalisée (Congé payé)\nFORMATEUR Fictif",base),false);
 assert.equal(s.verifiedManagedTitle(base+" (Congé payé)\nFORMATEUR Fictif",base),false);
 assert.equal(s.verifiedManagedTitle("❌ "+base+" (Autre)\nFORMATEUR Fictif",base),false);
});test("dashboard projection exposes only known states after opt-in",()=>{
 const model=require("../planning-model"),source={monthlyPlanningStatus:true,monthlyStatuses:{"2027-01":"previsionnelNonValide","2027-02":"invented","bad":"realiseValide"}};
 assert.deepEqual(model.monthStatuses(source),{"2027-01":"previsionnelNonValide"});
 assert.deepEqual(model.monthStatuses({...source,monthlyPlanningStatus:false}),{});
});