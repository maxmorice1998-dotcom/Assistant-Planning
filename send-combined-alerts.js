"use strict";
const fs=require("fs"),path=require("path"),runtime=require("./runtime-config"),{google}=require("googleapis"),oauth=require("./google-oauth-v2");
runtime.prepare();
const payloadPath=String(process.env.SDIS_RUN_MAIL||"").trim();
function writeStatus(status,message,extra={}){try{require("./operation-lock").assertParentMutation();runtime.writeJson("mail-status.json",{status,message,runId:String(process.env.SDIS_RUN_ID||""),...extra,updatedAt:new Date().toISOString()});}catch{}}
function readPayload(){try{if(!payloadPath)return null;return runtime.parseJson(fs.readFileSync(payloadPath,"utf8"));}catch{return null;}}
function cleanup(){try{require("./operation-lock").assertParentMutation();}catch{return;}try{if(payloadPath)fs.unlinkSync(payloadPath);}catch{}try{fs.unlinkSync(path.join(runtime.dataDir,".combined-mail-queue.jsonl"));}catch{}}
function dateFr(value){const m=String(value||"").match(/^(\d{4})-(\d{2})-(\d{2})$/);return m?`${m[3]}/${m[2]}/${m[1]}`:"";}
function label(operation){if(operation==="review")return "à vérifier";return operation==="added"?"ajoutée":operation==="removed"?"supprimée":operation==="updated"?"modifiée":operation==="conflict"?"en conflit":"";}
function escapeHtml(value){return String(value||"").replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));}
function calendarMail(calendar,conflictDates=new Set()){
 const first=new Date(calendar.from+"T12:00:00Z"),days=[],text=[],details=[];
 const kind=calendar.source==="google"?"Google Agenda":calendar.source==="agatt"?"AGATT":"Dendreo",scoped=kind!=="Dendreo";
 const heading=`${kind} - 28 prochains jours : du ${dateFr(calendar.from)} au ${dateFr(calendar.to)}`;
 const note=kind==="Google Agenda"?"Uniquement les occupations synchronisées par Assistant Planning. Les rendez-vous personnels ne sont pas affichés ; une journée vide ne prouve pas une disponibilité.":kind==="AGATT"?"Planning source AGATT, sans confirmation des agendas destinataires. Les journées vides ne prouvent pas une disponibilité.":"Indisponibilités en rouge, événements prévus en bleu.";
 const overlayNote=calendar.events.some(e=>e.sourceOnly===true)?" Cr\u00e9neaux AGATT non confirm\u00e9s en orange.":"";
const unverified=new Set(calendar.unverifiedDates||[]),ignored=new Set(calendar.ignoredDates||[]);
 for(let index=0;index<28;index++){
  const day=new Date(first);day.setUTCDate(first.getUTCDate()+index);
  const iso=day.toISOString().slice(0,10);
  const caption=new Intl.DateTimeFormat("fr-FR",{weekday:"short",day:"2-digit",month:"2-digit",timeZone:"UTC"}).format(day);
  const events=calendar.events.filter(e=>Array.isArray(e.dates)&&e.dates.includes(iso)).sort((a,b)=>Number(b.sourceOnly===true)-Number(a.sourceOnly===true)||String(a.startTime||"").localeCompare(String(b.startTime||"")));
  const conflict=conflictDates.has(iso),uncertainty=unverified.has(iso)?"Non vérifié":ignored.has(iso)?"TMJ ignorée":"",empty=uncertainty||(scoped?"Aucune occupation affichée":"Libre");
  const descriptions=events.map(e=>{
   const hours=e.startTime==="00:00"&&e.endTime==="00:00"?"Toute la journée":`${e.startTime||""} – ${e.endTime||""}`;
   const span=e.dates.length>1?`\nSur plusieurs jours : du ${dateFr(e.dates[0])} au ${dateFr(e.dates[e.dates.length-1])}`:"";
   const title=String((e.botOwned===true&&e.indispo===true?require("./agatt-month-status").displayParts(e.text).title:e.text)||"Événement sans intitulé").replace(/\[SDIS-BOT\]|📅|❌/g,"").trim();
   const short=e.sourceOnly?(/^Repos\b/i.test(title)?"Repos AGATT":"Garde AGATT"):e.indispo?(/^Garde\b/i.test(title)?"Garde":"Indispo"):(title.match(/\b(?:PSC|MAC SST|SST|GQS|EPI|SSIAP)\b/i)?.[0]||"Évén.");
   return {sourceOnly:e.sourceOnly===true,unavailable:e.indispo,short,hours,text:`${hours}\n${title||"Événement sans intitulé"}${span}`};
  });
  text.push(`${caption}${conflict?" — CONFLIT":""}\n${descriptions.length?(uncertainty?uncertainty+"\n":"")+descriptions.map(e=>e.text).join("\n\n"):empty}`);
  if(descriptions.length)details.push(`<div style="margin-top:16px"><strong>${escapeHtml(caption)}${conflict?" — CONFLIT":""}</strong>${descriptions.map(e=>`<div style="margin-top:4px;padding:10px 12px;border-radius:8px;background:${e.sourceOnly?"#ffebc7":e.unavailable?"#fce8e6":"#d2e3fc"}">${escapeHtml(e.text).replace(/\n/g,"<br>")}</div>`).join("")}</div>`);
  const badges=descriptions.map(e=>{
   const color=e.sourceOnly?"#bc6c00":e.unavailable?"#d93025":"#1a73e8";
   const short=escapeHtml(e.sourceOnly?e.short.replace(/ AGATT$/,""):e.short);
   return `<div class="event" style="margin-top:6px;padding:6px;background:${e.sourceOnly?"#ffebc7":e.unavailable?"#fce8e6":"#d2e3fc"};border-left:3px solid ${color}"><div class="event-full"><strong>${escapeHtml(e.short)}</strong><br>${escapeHtml(e.hours)}</div><div class="event-short" style="display:none;max-height:0;overflow:hidden;mso-hide:all">${short}</div></div>`;
  }).join("");
  days.push(`<td width="14%" valign="top" class="day" style="padding:6px;border:1px solid ${conflict?"#ea8600":"#dadce0"}"><strong class="date" style="font-size:12px">${escapeHtml(caption)}</strong>${conflict?'<div class="conflict" style="color:#a44700;font-weight:bold">CONFLIT</div>':""}${badges&&uncertainty?'<div style="font-size:10px;color:#92400e">'+escapeHtml(uncertainty)+'</div>':""}${badges||'<div class="free" style="margin-top:6px;color:#666">'+escapeHtml(empty)+'</div>'}</td>`);
 }
 const rows=[];for(let index=0;index<28;index+=7)rows.push("<tr>"+days.slice(index,index+7).join("")+"</tr>");
 const css='@media only screen and (max-width:600px){.day{padding:3px!important}.date{font-size:11px!important;line-height:1.2!important}.event{padding:3px 1px!important;border-left-width:2px!important}.event-full{display:none!important}.event-short{display:block!important;max-height:none!important;font-size:11px!important;line-height:15px!important;overflow:hidden!important;text-overflow:ellipsis;white-space:nowrap}.conflict{font-size:9px!important;overflow:hidden}.free{font-size:10px!important}.heading{font-size:18px!important}}';
 return {subject:"Assistant Planning - calendrier "+kind,body:`Synchronisation terminée.\n\n${heading}\n${note}${overlayNote}\n\n${text.join("\n\n")}`,html:`<!doctype html><html lang="fr"><head><meta name="viewport" content="width=device-width, initial-scale=1"><style>${css}</style></head><body style="margin:0;padding:8px;font-family:Arial,sans-serif;color:#202124"><div style="max-width:980px;margin:auto"><p>Synchronisation terminée.</p><h2 class="heading">${escapeHtml(heading)}</h2><p>${escapeHtml(note+overlayNote)} Détails sous le calendrier.</p><table cellpadding="0" cellspacing="0" width="100%" style="table-layout:fixed;font-size:12px;border-collapse:collapse;overflow-wrap:anywhere">${rows.join("")}</table><h3>Détails du calendrier</h3>${details.join("")||"Aucun événement prévu."}</div></body></html>`};
}
function humanText(value){
 const pairs=[[/\bverifiee\b/gi,"vérifiée"],[/\bverifiees\b/gi,"vérifiées"],[/\bverifie\b/gi,"vérifié"],[/\bverifiez\b/gi,"Vérifiez"],[/\bjournee\(s\)/gi,"journée(s)"],[/\bignoree\(s\)/gi,"ignorée(s)"],[/\bevenements\b/gi,"événements"],[/\bconserves\b/gi,"conservés"],[/\bconservees\b/gi,"conservées"],[/\breporte\b/gi,"reporté"],[/\boccu[p]ations signalees\b/gi,"occupations signalées"],[/\bnon confirmes\b/gi,"non confirmés"],[/\bnon confirmees\b/gi,"non confirmées"],[/\bnon connecte\b/gi,"non connecté"],[/\ba preparer\b/gi,"à préparer"],[/\bnon authentifie\b/gi,"non authentifié"],[/\breessayez\b/gi,"réessayez"],[/\bapres\b/gi,"après"],[/\bdetail\b/gi,"détail"],[/\breseau\b/gi,"réseau"],[/\bdelai\b/gi,"délai"],[/\bexecute\b/gi,"exécuté"]];
 let text=String(value||"").trim();for(const [r,replacement] of pairs)text=text.replace(r,replacement);return text;
}
function safeDate(d){const text=String(d||"");if(!/^\d{4}-\d{2}-\d{2}$/.test(text))return false;const date=new Date(text+"T12:00:00Z");return Number.isFinite(date.getTime())&&date.toISOString().slice(0,10)===text;}
function validCalendar(c){if(!c||c.ok!==true||!safeDate(c.from)||!safeDate(c.to)||!Array.isArray(c.events)||!c.events.every(e=>e&&Array.isArray(e.dates)&&e.dates.length&&e.dates.every(safeDate)))return false;const end=new Date(c.from+"T12:00:00Z");end.setUTCDate(end.getUTCDate()+27);return end.toISOString().slice(0,10)===c.to;}
function changeRows(payload){
 const seen=new Set(),rows=[];
 for(const x of Array.isArray(payload?.changes)?payload.changes:[]){if(!x||!safeDate(x.date)||!label(x.operation)||!["Google Agenda","Dendreo","AGATT"].includes(x.service))continue;
 const key=[x.service,x.date,x.operation,x.operation==="conflict"||x.operation==="review"?"":String(x.label||"")].join("|");if(seen.has(key))continue;seen.add(key);rows.push(x);}
 return rows.sort((a,b)=>a.date.localeCompare(b.date)||a.service.localeCompare(b.service)||a.operation.localeCompare(b.operation));
}
function compose(payload){
 payload=payload||{ok:false};const services=payload.services||{},changes=changeRows(payload),agattVerified=!services.agatt||["ok","partial"].includes(services.agatt.status),dendreoVerified=!services.dendreo||["ok","partial","error"].includes(services.dendreo.status),direct=agattVerified&&dendreoVerified&&validCalendar(payload.calendar)?{...payload.calendar,source:"dendreo"}:null;
 const fallback=payload.calendarView;
 const safeFallback=agattVerified&&validCalendar(fallback)&&((fallback.source==="google"&&fallback.scope==="managed"&&services.google?.status==="ok")||(fallback.source==="agatt"&&fallback.scope==="source"&&["ok","partial"].includes(services.agatt?.status)&&Array.isArray(fallback.unverifiedDates)&&Array.isArray(fallback.ignoredDates)&&fallback.unverifiedDates.every(safeDate)&&fallback.ignoredDates.every(safeDate)))?fallback:null;
 const calendar=direct||safeFallback;
 const partial=payload.ok===false;const conflictOnly=partial&&require("./planning-model").onlyDendreoConflict(services,changes,true);const mode=require("./planning-model").modeLabel(payload.syncMode,services);const conflictDates=new Set(changes.filter(x=>x.operation==="conflict").map(x=>x.date));
 // The calendar is a display; overlapping holidays, leave, and events do not prove a synchronization conflict.
 const conflicts=[...conflictDates].sort(),sourceBlocked=services.agatt&&["error","blocked"].includes(services.agatt.status);
 const required=[services.google,services.dendreo].filter(v=>v&&v.status!=="disabled"),destinationsBlocked=required.length>0&&required.every(v=>["error","blocked","pending"].includes(v.status));
 const title=conflictOnly?"Terminée avec conflit":partial?(sourceBlocked||destinationsBlocked?"Synchronisation interrompue":"Synchronisation partielle"):(conflicts.length?"Planning à vérifier":"Planning à jour");
 const headline=partial?(sourceBlocked?"Aucun changement n’a été effectué faute de planning AGATT vérifié.":destinationsBlocked?"Aucun agenda destinataire n’a pu être confirmé. Vérifiez les services signalés avant de relancer.":"Les actions confirmées sont conservées. Vérifiez les points signalés."):"La synchronisation s’est déroulée normalement.";
 const subject=conflictOnly?"Assistant Planning - ATTENTION : CONFLIT":partial?"Assistant Planning - synchronisation incomplète":conflicts.length?"Assistant Planning - ATTENTION : CONFLIT":"Assistant Planning - compte rendu";
 const text=[],html=[];
 if(conflicts.length){text.push("ATTENTION : CONFLIT\nDates concernées : "+conflicts.map(dateFr).join(", ")+".");html.push('<div style="background:#fff5e3;border:1px solid #e8ba72;border-radius:12px;padding:12px 14px;margin:0 0 12px;color:#764200"><strong style="font-size:19px">Conflit de planning</strong><p style="margin:5px 0 0;line-height:1.55">Dates concernées : '+escapeHtml(conflicts.map(dateFr).join(", "))+". Vérifiez les occupations avant toute modification.</p></div>");}
 text.push(title+"\n"+headline+(mode?"\nMode : "+mode:""));
 const statuses={ok:["Vérifié","#166534","#e8f5e9"],partial:["À vérifier","#92400e","#fff3db"],error:["Non synchronisé","#991b1b","#fce8e6"],blocked:["Non exécuté","#475569","#eef2f6"],pending:["Non exécuté","#475569","#eef2f6"],skipped:["Ignoré","#475569","#eef2f6"]};
 const names={agatt:"AGATT",google:"Google Agenda",dendreo:"Dendreo",local:"Enregistrement local"};
 const rows=[];
 for(const [key,name] of Object.entries(names)){const value=services[key];if(!value||value.status==="disabled")continue;const dendreoConflict=key==="dendreo"&&value.status==="partial"&&value.stage==="Conflits Dendreo"&&changes.some(x=>x.service==="Dendreo"&&x.operation==="conflict");const state=dendreoConflict?statuses.ok:(statuses[value.status]||statuses.blocked);
 let message=humanText(value.message),action=humanText(value.action);
 if(value.status==="ok"&&key==="agatt"){message="Planning vérifié."+(Number.isInteger(value.tmjIgnored)&&value.tmjIgnored>0?" "+value.tmjIgnored+" journées TMJ ignorées.":"");}
 if(value.status==="ok"&&key==="google")message="Agenda vérifié.";
 if(value.status==="ok"&&key==="dendreo")message="Agenda vérifié.";
 if(dendreoConflict){message="Agenda v\u00e9rifi\u00e9. Conflit de planning : les indisponibilit\u00e9s existantes sont conserv\u00e9es. Le nettoyage est report\u00e9 par s\u00e9curit\u00e9.";action="Seules les dates signal\u00e9es ci-dessus n\u00e9cessitent une v\u00e9rification.";}
 if(action&&message.includes(action))action="";
 rows.push('<div style="margin:0 0 6px;padding:9px 12px;border:1px solid #dfe5ec;border-radius:10px;background:#ffffff"><strong style="color:#172b48;font-size:15px">'+escapeHtml(name)+'</strong> <span style="display:inline-block;background:'+state[2]+';color:'+state[1]+';font-size:12px;font-weight:bold;border-radius:6px;padding:3px 7px;margin-left:4px">'+state[0]+'</span><div style="font-size:13px;line-height:1.45;color:#42546a;margin-top:4px">'+escapeHtml(message)+(action?'<br><strong>'+escapeHtml(action)+'</strong>':"")+'</div></div>');
 text.push(name+" : "+state[0]+(message?" — "+message:"")+(action?"\n"+action:""));
 }
 if(rows.length)html.push('<h2 style="font-size:17px;margin:19px 0 9px;color:#172b48">État des services</h2>'+rows.join(""));
 const monthly=Object.entries(payload.monthlyStatuses||{}).filter(([m,v])=>require("./agatt-month-status").monthRange(m)&&require("./agatt-month-status").label(v)).sort(([a],[b])=>a.localeCompare(b)).slice(0,7);
 if(monthly.length&&agattVerified){const names={previsionnelNonValide:"Prévisionnel non validé",previsionnelValide:"Prévisionnel validé",moisEnCours:"Mois en cours",realiseNonValide:"Réalisé non validé",realiseValide:"Réalisé validé"};const rows=monthly.map(([m,v])=>new Intl.DateTimeFormat("fr-FR",{month:"long",year:"numeric",timeZone:"UTC"}).format(new Date(m+"-01T12:00:00Z"))+" : "+names[v]);text.push("Statut mensuel AGATT\n"+rows.join("\n"));html.push('<h2 style="font-size:17px;margin:19px 0 9px;color:#172b48">Statut mensuel AGATT</h2><div style="font-size:13px;line-height:1.55;border:1px solid #dfe5ec;border-radius:10px;padding:10px 12px">'+rows.map(escapeHtml).join("<br>")+"</div>");}
 const summary=payload.summary||{};const summaryItems=[];
 if(services.agatt?.status==="ok"||services.agatt?.status==="partial")if(Number.isSafeInteger(summary.guardsAnalyzed))summaryItems.push(["Gardes analysées",summary.guardsAnalyzed]);
 if(services.google?.status==="ok"||services.google?.status==="partial")if(Number.isSafeInteger(summary.googleUnchanged))summaryItems.push(["Événements Google inchangés",summary.googleUnchanged]);
 if(services.dendreo?.status==="ok"||services.dendreo?.status==="partial")if(Number.isSafeInteger(summary.alreadyUpToDate))summaryItems.push(["Indisponibilités Dendreo inchangées",summary.alreadyUpToDate]);
 if(summaryItems.length){text.push("BILAN\n"+summaryItems.map(([k,v])=>k+" : "+v).join("\n"));html.push('<h2 style="font-size:17px;margin:19px 0 9px;color:#172b48">Bilan de la synchronisation</h2><table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="border-collapse:collapse;background:#eef3f8;border-radius:10px">'+summaryItems.map(([k,v])=>'<tr><th align="left" style="padding:7px 12px;color:#42546a;font-size:13px;font-weight:normal;border-bottom:1px solid #dde5ed">'+escapeHtml(k)+'</th><td align="right" style="padding:7px 12px;font-size:16px;font-weight:bold;color:#172b48;border-bottom:1px solid #dde5ed">'+v+'</td></tr>').join("")+'</table>');}
 const guards=changes.filter(x=>x.service==="Google Agenda"&&["added","updated","removed"].includes(x.operation)).map(x=>{const code=String(x.label||"").toUpperCase(),noun=code==="S"?"stage":code.startsWith("SHR")?"présence":"garde";return dateFr(x.date)+" : "+noun+" "+(noun==="stage"?label(x.operation).replace(/e$/,""):label(x.operation))+".";});
 const googleStatus=services.google?.status;
 if(googleStatus!=="disabled"){
  const heading=googleStatus?"OCCUPATIONS AGATT DANS GOOGLE AGENDA":"GARDES AGATT";
  const confirmed=googleStatus==="ok"||(!googleStatus&&payload.ok!==false);
  const lines=guards.length?guards.join("\n"):(confirmed?"Aucune modification.":"Aucune action Google Agenda confirm\u00e9e.");
  text.push(heading+"\n"+lines);
  html.push('<h2 aria-label="'+escapeHtml(heading)+'" style="font-size:17px;margin:15px 0 7px;color:#172b48">'+escapeHtml(googleStatus?"Occupations AGATT dans Google Agenda":"Gardes AGATT")+'</h2><div style="padding:12px 14px;background:#f4f7fa;border-radius:10px;font-size:14px;line-height:1.6">'+escapeHtml(lines).replace(/\n/g,"<br>")+'</div>');
 }
 const dendreoChanges=changes.filter(x=>x.service==="Dendreo"&&["added","updated","removed"].includes(x.operation));
 if(dendreoChanges.length&&partial){const lines=dendreoChanges.map(x=>dateFr(x.date)+" : "+label(x.operation));text.push("ACTIONS DENDREO CONFIRMÉES\n"+lines.join("\n"));html.push('<h2 style="font-size:17px;margin:19px 0 9px;color:#172b48">Actions Dendreo confirmées</h2><p style="line-height:1.6">'+lines.map(escapeHtml).join("<br>")+'</p>');}
 const review=changes.filter(x=>x.operation==="review").map(x=>dateFr(x.date)+" : "+(x.scope==="dendreo-slot"?String(x.label||"Créneau Dendreo non confirmé")+" ; vérification nécessaire.":"occupation non confirmée, événement conservé."));
 if(review.length){text.push("POINTS À VÉRIFIER\n"+[...new Set(review)].join("\n"));html.push('<div style="margin-top:16px;padding:12px;background:#fff3db;border-radius:10px;color:#764200"><strong>Points à vérifier</strong><p style="margin:6px 0 0;line-height:1.6">'+[...new Set(review)].map(escapeHtml).join("<br>")+'</p></div>');}
 if(partial&&!rows.length&&payload.errorStage){const detail=humanText(payload.errorStage+" : "+String(payload.errorMessage||""));text.push(detail);html.push('<p>'+escapeHtml(detail)+'</p>');}
 let calendarCss="";
 if(!direct&&services.dendreo&&services.dendreo.status!=="disabled"){const note="Calendrier Dendreo non disponible : aucune lecture vérifiée pour cette synchronisation. Les données précédentes ne sont pas présentées comme actualisées.";text.push(note);html.push('<div style="margin-top:16px;padding:14px;background:#eef2f6;border-radius:10px;font-size:13px;color:#42546a">'+escapeHtml(note)+'</div>');}
 if(calendar){const view=calendarMail(calendar,conflictDates);text.push(view.body.replace(/^Synchronisation terminée\.\n\n/,""));const content=view.html.match(/<div style="max-width:980px;margin:auto">([\s\S]*)<\/div><\/body>/)?.[1];const css=view.html.match(/<style>([\s\S]*?)<\/style>/)?.[1];calendarCss=css||"";if(content)html.push('<div style="margin-top:22px;border-top:1px solid #dfe5ec;padding-top:8px">'+content.replace("<p>Synchronisation terminée.</p>","")+'</div>');}

 const duration=Number.isFinite(payload.durationMs)&&payload.durationMs>=0?Math.round(payload.durationMs/1000)+" s":null;
 if(duration)text.push("Durée : "+duration);text.push("Assistant Planning · Développé par Morice Maxime");
 const hero='<div style="background:#172b48;color:#ffffff;border-radius:13px;padding:16px;margin-bottom:12px"><div style="font-size:11px;letter-spacing:1px;font-weight:bold;color:#d5e0ef">ASSISTANT PLANNING · COMPTE RENDU</div><h1 style="font-size:24px;line-height:1.2;margin:9px 0 6px;color:#ffffff">'+title+'</h1><p style="font-size:14px;line-height:1.55;color:#e3eaf3;margin:0">'+headline+(mode?'<br><strong>'+escapeHtml(mode)+'</strong>':"")+(duration?'<br><span style="font-size:12px;color:#d5e0ef">Durée : '+duration+'</span>':"")+'</p></div>';
 return {subject,body:text.join("\n\n"),html:'<!doctype html><html lang="fr"><head><meta charset="UTF-8"><meta name="viewport" content="width=device-width, initial-scale=1"><style>'+calendarCss+'</style></head><body style="margin:0;padding:12px;background:#f4f6f9;font-family:Arial,sans-serif;color:#172b48"><div style="max-width:780px;margin:0 auto;background:#ffffff;padding:15px;border-radius:14px">'+hero+html.join("")+'<div style="margin-top:24px;padding-top:12px;border-top:1px solid #dce3ec;font-size:11px;color:#64748b;text-align:center">Assistant Planning · Développé par Morice Maxime</div></div></body></html>'};
}function validMailbox(email){return typeof email==="string"&&/^[a-z0-9.!#$%&'*+/=?^_`{|}~-]+@[a-z0-9-]+(?:\.[a-z0-9-]+)+$/i.test(email);}
function rawMail(mail,email){
 if(!validMailbox(email))throw new Error("Destinataire Google non verifie.");
 const subject=Buffer.from(mail.subject,"utf8").toString("base64");
 if(mail.html){
  const boundary="AssistantPlanningCalendar";
  const headers=["From: "+email,"To: "+email,"Subject: =?UTF-8?B?"+subject+"?=","MIME-Version: 1.0",`Content-Type: multipart/alternative; boundary="${boundary}"`];
  const parts=[["text/plain",mail.body],["text/html",mail.html]].map(([type,body])=>`--${boundary}\r\nContent-Type: ${type}; charset=UTF-8\r\nContent-Transfer-Encoding: base64\r\n\r\n${Buffer.from(body,"utf8").toString("base64").match(/.{1,76}/g).join("\r\n")}`);
  return Buffer.from(headers.join("\r\n")+"\r\n\r\n"+parts.join("\r\n")+`\r\n--${boundary}--\r\n`,"utf8").toString("base64url");
 }
 const headers=["From: "+email,"To: "+email,"Subject: =?UTF-8?B?"+subject+"?=","MIME-Version: 1.0","Content-Type: text/plain; charset=UTF-8"];
 return Buffer.from(headers.join("\r\n")+"\r\n\r\n"+mail.body,"utf8").toString("base64").replace(/\+/g,"-").replace(/\//g,"_").replace(/=+$/g,"");
}
async function send(mail,beforeSend=()=>{}){if(!require("./deployment-profile").sendsMail(require("./deployment-profile").assertReady(runtime.config())))return false;
 const {auth}=await oauth.authorizedClient();if(typeof oauth.requireGmailSendScope==="function")await oauth.requireGmailSendScope(auth);
 const profile=await google.oauth2({version:"v2",auth}).userinfo.get();
 const email=String(profile.data&&profile.data.email||"").trim();
 if(profile.data?.verified_email===false||!validMailbox(email))return false;
 const expected=String(runtime.config().googleEmail||runtime.alert?.()?.smtpUser||"").trim().toLowerCase();
 if(!validMailbox(expected)||expected!==email.toLowerCase())throw new Error("Compte Google différent ou non confirmé. Aucun compte rendu envoyé.");
 require("./operation-lock").assertParentMutation();beforeSend();
 require("./operation-lock").assertParentMutation();await google.gmail({version:"v1",auth}).users.messages.send({userId:"me",requestBody:{raw:rawMail(mail,email)}});
 return true;
}
async function main(){
 const payload=readPayload();if(payload?.runId!==String(process.env.SDIS_RUN_ID||"")){writeStatus("error","Rapport non conforme a cette execution.");return;}
 if(!payload){writeStatus("skipped","Mail ignoré : aucun résultat.");cleanup();return;}
 if(process.argv.includes("--dry-run")){writeStatus("skipped","Mail ignoré en mode test.");cleanup();return;}
 try{
  const result=payload.ok===false?await require("./sync-error-mail").once(payload,beforeSend=>send(compose(payload),beforeSend)):{sent:await send(compose(payload))};
  writeStatus(result.sent?"sent":"skipped",result.sent?"Mail envoye via Google.":result.duplicate?"Alerte identique deja traitee : mail ignore.":"Mail ignore : autorisation Google absente.",{duplicate:result.duplicate===true});

 }
 catch(error){writeStatus("error","Mail ignoré : "+require("./diagnostic-report").safeMessage(error&&error.message||"erreur d'envoi").slice(0,300));}
 finally{cleanup();}
}
if(require.main===module)main().catch(()=>{writeStatus("error","Mail ignoré : erreur inattendue.");cleanup();});
else module.exports={compose,send,rawMail};
