"use strict";
const test=require("node:test"),assert=require("node:assert/strict");
const {compose,rawMail}=require("../send-combined-alerts");
const calendar={ok:true,from:"2026-09-18",to:"2026-10-15",events:[
 {dates:["2026-10-02","2026-10-03"],text:"[SDIS-BOT] Garde + repos compensatoire",startTime:"00:00",endTime:"00:00",indispo:true},
 {dates:["2026-10-03"],text:"Formation <PSC> & réunion",startTime:"09:00",endTime:"17:00",indispo:false}
]};
test("email shows the final 28 days including both days of an unavailability",()=>{
 const mail=compose({ok:true,calendar,changes:[{service:"Dendreo",operation:"removed",date:"2026-10-02"},{service:"Dendreo",operation:"added",date:"2026-10-02"},{service:"Dendreo",operation:"conflict",date:"2026-10-03"}]});
 assert.equal((mail.html.match(/<td /g)||[]).length,28);assert.equal((mail.html.match(/<tr>/g)||[]).length,4);
 assert.equal((mail.body.match(/Garde \+ repos compensatoire/g)||[]).length,2);
 assert.match(mail.body,/du 02\/10\/2026 au 03\/10\/2026/);assert.match(mail.body,/09:00 – 17:00/);
 assert.match(mail.html,/CONFLIT/);assert.match(mail.html,/#fce8e6/);assert.match(mail.html,/#d2e3fc/);
 assert.match(mail.html,/Formation &lt;PSC&gt; &amp; réunion/);
 assert.doesNotMatch(mail.body,/INDISPONIBILITÉS DENDREO|indisponibilité créée|indisponibilité supprimée/);
 assert.match(mail.body,/15\/10/);assert.doesNotMatch(mail.body,/16\/10/);
});
test("Gmail message contains readable text and HTML alternatives with intact accents",()=>{
 const mail=compose({ok:true,calendar});const raw=Buffer.from(rawMail(mail,"test@example.com"),"base64url").toString("utf8");
 assert.match(raw,/multipart\/alternative/);assert.match(raw,/Content-Type: text\/plain/);assert.match(raw,/Content-Type: text\/html/);
 const bodies=[...raw.matchAll(/Content-Transfer-Encoding: base64\r\n\r\n([A-Za-z0-9+/=\r\n]+?)(?=\r\n--)/g)].map(m=>Buffer.from(m[1],"base64").toString("utf8"));
 assert.deepEqual(bodies,[mail.body,mail.html]);
});
test("recap precedes the calendar and conflicts are prominent in both mail formats",()=>{
 const mail=compose({ok:true,calendar,changes:[
  {service:"Dendreo",operation:"added",date:"2026-10-02"},
  {service:"Google Agenda",operation:"added",date:"2026-10-02"},
  {service:"Dendreo",operation:"removed",date:"2026-10-01"},
  {service:"Dendreo",operation:"added",date:"2026-10-02"},
  {service:"Dendreo",operation:"conflict",date:"2026-10-03"}
 ]});
 assert.match(mail.body,/GARDES AGATT\n02\/10\/2026 : garde ajoutée\./);
 assert.doesNotMatch(mail.body,/INDISPONIBILITÉS DENDREO|indisponibilité créée|indisponibilité supprimée/);
 assert.doesNotMatch(mail.html,/INDISPONIBILITÉS DENDREO|indisponibilité créée|indisponibilité supprimée/);
 assert.ok(mail.body.indexOf("GARDES AGATT")<mail.body.indexOf("28 prochains jours"));
 assert.ok(mail.html.indexOf("GARDES AGATT")<mail.html.indexOf("<table"));
 assert.match(mail.subject,/ATTENTION : CONFLIT/);
 assert.match(mail.body,/^ATTENTION : CONFLIT\nDates concernées : 03\/10\/2026\./);
 assert.match(mail.html,/font-size:19px">Conflit de planning/);
 const clear=compose({ok:true,calendar:{...calendar,events:[]},changes:[]});
 assert.doesNotMatch(clear.subject,/CONFLIT/);
 assert.match(clear.body,/GARDES AGATT\nAucune modification\./);
});
test("partial synchronization displays a verified calendar without claiming success",()=>{
 const mail=compose({ok:false,calendar,services:{agatt:{status:"ok",tmjIgnored:14},google:{status:"ok"},dendreo:{status:"partial",message:"Conflits Dendreo"}},changes:[{service:"Dendreo",date:"2026-10-03",operation:"conflict"},{service:"Dendreo",date:"2026-10-03",operation:"conflict"}],summary:{guardsAnalyzed:20,googleUnchanged:20,alreadyUpToDate:19}});
 assert.match(mail.subject,/incomplète/);assert.match(mail.html,/Synchronisation partielle/);assert.match(mail.html,/14 journées TMJ ignorées/);
 assert.equal((mail.html.match(/<td width="14%"/g)||[]).length,28);assert.equal((mail.body.match(/Dates concernées : 03\/10\/2026\./g)||[]).length,1);assert.equal((mail.html.match(/Dates concernées : 03\/10\/2026\./g)||[]).length,1);
 assert.match(mail.body,/Gardes analysées : 20/);assert.doesNotMatch(mail.body,/Synchronisation terminée/);
 assert.doesNotMatch(mail.html,/Développé par Morice Maxime/);assert.doesNotMatch(mail.body,/Développé par Morice Maxime/);assert.match(mail.html,/Conflit de planning/);
});
test("source failure renders a clear professional HTML with no fake or stale calendar",()=>{
 const mail=compose({ok:false,calendar,services:{agatt:{status:"error",message:"planning non connecte",action:"Reconnectez AGATT."},google:{status:"blocked"},dendreo:{status:"blocked"}}});
 assert.match(mail.html,/Synchronisation interrompue/);assert.match(mail.body,/planning non connecté/);assert.match(mail.body,/Calendrier Dendreo non disponible/);assert.doesNotMatch(mail.html,/<td width="14%"/);
 assert.match(mail.html,/Aucun changement n’a été effectué/);assert.match(mail.body,/Non exécuté/);
});
test("verified calendar is not invented if the range is invalid or read failed",()=>{
 for(const bad of [{...calendar,from:"2026-02-31"},{...calendar,to:"2026-10-20"},null]){
 const mail=compose({ok:false,calendar:bad,services:{agatt:{status:"ok"},dendreo:{status:"error",message:"Impossible de lire Dendreo"}}});assert.match(mail.html,/Calendrier Dendreo non disponible/);assert.doesNotMatch(mail.html,/<td width="14%"/);}
});
test("a known date conflict is visible even if the refused block does not exist in Dendreo",()=>{
 const mail=compose({ok:false,calendar:{...calendar,events:[calendar.events[1]]},services:{dendreo:{status:"partial"}},changes:[{service:"Dendreo",date:"2026-10-03",operation:"conflict"}]});
 assert.match(mail.html,/class="conflict"[^>]*>CONFLIT/);assert.match(mail.html,/Formation &lt;PSC&gt; &amp; réunion/);
});
test("the HTML report is always escaped, with a corresponding plain text MIME part",()=>{
 const mail=compose({ok:false,services:{agatt:{status:"error",message:"<script>alert(1)</script>",action:"Réessayez & contrôlez."}}});
 assert.doesNotMatch(mail.html,/<script>/);assert.match(mail.html,/&lt;script&gt;/);const raw=Buffer.from(rawMail(mail,"test@example.com"),"base64url").toString("utf8");assert.match(raw,/multipart\/alternative/);
});
test("selected A layout keeps a 7-column calendar on mobile with complete details",()=>{
 const mail=compose({ok:true,calendar});
 assert.match(mail.html,/@media only screen and \(max-width:600px\)/);
 assert.match(mail.html,/name="viewport"/);assert.match(mail.html,/Détails du calendrier/);
 assert.equal((mail.html.match(/<td /g)||[]).length,28);
 assert.match(mail.html,/Formation &lt;PSC&gt; &amp; réunion/);
 assert.ok(Buffer.byteLength(mail.html,"utf8")<100000);
 assert.match(mail.html,/mso-hide:all">Garde<\/div>/);
 assert.match(mail.html,/mso-hide:all">PSC<\/div>/);
});
test("a stage update is not called a guard and uncertain dates are reported separately",()=>{
 const mail=compose({ok:true,calendar,changes:[{service:"Google Agenda",operation:"updated",date:"2026-10-04",label:"S"},{service:"AGATT",operation:"review",date:"2026-10-05"}]});
 assert.match(mail.body,/04\/10\/2026 : stage modifié/);
 assert.match(mail.body,/POINTS À VÉRIFIER/);
 assert.match(mail.body,/05\/10\/2026 : occupation non confirmée/);
});
test("calendar overlap between leave and school holidays is not a synchronization conflict",()=>{
 const synthetic={...calendar,events:[{dates:["2026-10-02","2026-10-03"],text:"Leave",startTime:"00:00",endTime:"00:00",indispo:true},{dates:["2026-10-02","2026-10-03"],text:"School holidays",startTime:"00:00",endTime:"00:00",indispo:false},{dates:["2026-10-10"],text:"Formation SST",startTime:"09:00",endTime:"17:00",indispo:false}]};
 const dendreo={status:"partial",stage:"Conflits Dendreo",message:"Conflits Dendreo : blocs existants conserves, nettoyage reporte."};
 const result=compose({ok:false,services:{agatt:{status:"ok"},google:{status:"ok"},dendreo},calendar:synthetic,changes:[{service:"Dendreo",date:"2026-10-10",operation:"conflict"},{service:"Dendreo",date:"2026-10-10",operation:"conflict"}]});
 assert.match(result.body,/Dendreo : V\u00e9rifi\u00e9 \u2014 Agenda v\u00e9rifi\u00e9/);assert.match(result.body,/Dates concern\u00e9es : 10\/10\/2026\./);assert.equal((result.html.match(/class="conflict"/g)||[]).length,1);assert.equal((result.html.match(/class="day"/g)||[]).length,28);
 const other=compose({ok:false,calendar:synthetic,services:{dendreo:{status:"partial",stage:"Synchronisation Dendreo",message:"Network error"}}});assert.match(other.body,/Dendreo : \u00c0 v\u00e9rifier \u2014 Network error/);assert.doesNotMatch(other.html,/Conflit de planning|class="conflict"/);
 const success=compose({ok:true,calendar:synthetic,services:{dendreo:{status:"ok"}}});assert.match(success.body,/Dendreo : V\u00e9rifi\u00e9/);assert.doesNotMatch(success.html,/Conflit de planning|class="conflict"/);
});
test("only a genuine Dendreo planning conflict has the explicit result instead of generic incomplete mail",()=>{
 const services={agatt:{status:"ok"},google:{status:"ok"},dendreo:{status:"partial",stage:"Conflits Dendreo"},mail:{status:"pending"}},changes=[{service:"Dendreo",operation:"conflict",date:"2026-10-10"}];
 const r=compose({ok:false,syncMode:"google-dendreo",services,changes,calendar});
 assert.match(r.html,/Terminée avec conflit/);assert.match(r.body,/Mode : AGATT → Google Agenda \+ Dendreo/);assert.match(r.subject,/ATTENTION : CONFLIT/);
 const broken=compose({ok:false,syncMode:"google-dendreo",services:{...services,google:{status:"error"}},changes,calendar});
 assert.match(broken.html,/Synchronisation partielle/);assert.match(broken.subject,/incomplète/);
});

test("a failed AGATT read never displays a calendar even if an inconsistent report contains one",()=>{
 const mail=compose({ok:false,calendar,services:{agatt:{status:"error"},google:{status:"blocked"},dendreo:{status:"ok"}}});
 assert.match(mail.body,/Calendrier Dendreo non disponible/);assert.doesNotMatch(mail.html,/<td width="14%"/);
});
test("Dendreo outage keeps the independently verified Google managed calendar, clearly scoped",()=>{
 const google={...calendar,source:"google",scope:"managed",events:[{dates:["2026-10-02"],text:"Garde de jour",startTime:"08:00",endTime:"20:00"}]};
 const mail=compose({ok:false,calendar:null,calendarView:google,services:{agatt:{status:"ok"},google:{status:"ok"},dendreo:{status:"error"}}});
 assert.match(mail.body,/Calendrier Dendreo non disponible/);assert.match(mail.body,/Google Agenda - 28 prochains jours/);assert.match(mail.body,/Uniquement les occupations synchronisées/);assert.doesNotMatch(mail.body,/\bLibre\b/);assert.match(mail.html,/Garde de jour/);
});
test("source-only fallback distinguishes ignored and unverified days and never claims availability",()=>{
 const agatt={...calendar,source:"agatt",scope:"source",events:[],unverifiedDates:["2026-09-22"],ignoredDates:["2026-09-23"]};
 const mail=compose({ok:false,calendar:null,calendarView:agatt,services:{agatt:{status:"partial"},google:{status:"error"},dendreo:{status:"error"}}});
 assert.match(mail.body,/AGATT - 28 prochains jours/);assert.match(mail.body,/22\/09[^\n]*\nNon vérifié/);assert.match(mail.body,/23\/09[^\n]*\nTMJ ignorée/);assert.doesNotMatch(mail.body,/\bLibre\b/);
});
test("a fallback calendar cannot show an unverified or disabled destination as actual",()=>{
 const google={...calendar,source:"google",scope:"managed"};
 for(const state of ["error","partial","disabled","pending"]){const mail=compose({ok:false,calendarView:google,services:{agatt:{status:"ok"},google:{status:state},dendreo:{status:"error"}}});assert.doesNotMatch(mail.body,/Google Agenda - 28 prochains jours/);}
});
test("confirmed monthly status is displayed separately and managed decorations are hidden",()=>{
 const data={...calendar,events:[{dates:["2026-10-02"],text:"❌ [SDIS-BOT] Garde SDIS - Prévisionnelle (Congé payé)\nFORMATEUR Fictif",startTime:"00:00",endTime:"00:00",indispo:true,botOwned:true}]};
 const payload={ok:true,services:{agatt:{status:"ok"},dendreo:{status:"ok"}},calendar:data,monthlyStatuses:{"2026-10":"previsionnelNonValide","wrong":"secret"}};
 const mail=compose(payload);assert.match(mail.body,/Statut mensuel AGATT/);assert.match(mail.body,/octobre 2026 : Prévisionnel non validé/);assert.match(mail.body,/Garde SDIS - Prévisionnelle/);assert.doesNotMatch(mail.body,/FORMATEUR Fictif|secret/);
 const blocked=compose({...payload,ok:false,services:{agatt:{status:"error"},dendreo:{status:"blocked"}}});assert.doesNotMatch(blocked.body,/Statut mensuel AGATT/);
});