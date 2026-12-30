const runtime = require("./runtime-config"); const deployment=require("./deployment-profile");
runtime.prepare();
const fs = require("fs");
const { writeExecutionSnapshot,readExecutionSnapshot,listAllEvents } = require("./sdis-utils");
const agattView = require("./agatt-view");
const planningModel = require("./planning-model");
const puppeteer = require("./browser-client");
const { google } = require("googleapis");
const nodemailer = require("nodemailer");

const DRY_RUN = !process.argv.includes("--real") || process.argv.includes("--dry-run");
const ALERT_STATE_PATH = "last_alert.txt";

const safety = require("./planning-safety"); const googleOps=require("./calendar-operations"); const AGATT_URL = safety.AGATT_URL;

const READ_ONLY=process.argv.includes("--read-agatt"),FROM_SNAPSHOT=process.argv.includes("--google-from-snapshot");const profile=deployment.assertReady(runtime.config()),useGoogle=deployment.usesGoogle(profile)&&!READ_ONLY;
let calendar=null,CALENDAR_ID=null;


function googleSnapshot(snapshot,agent,runId,now=Date.now()){
 const source=safety.verifiedSnapshot(snapshot,runId,now);
 if(source.agentId!==agent||!Array.isArray(source.observedIds)||!Array.isArray(source.planning?.entries))throw new Error("Source AGATT de cette execution non verifiee pour Google.");
 const window=source.guardWindow,evidence=safety.observedEvidence(source,agent),observedIds=evidence.ids;
 const uncertain=new Set((source.uncertainDates||[]).map(safety.isoDate));
 const tmjOnlyDates=new Set((source.tmjOnlyDates||[]).map(safety.isoDate)),tmjDates=new Set((source.tmjDates||[]).map(safety.isoDate));
 const observedDates=evidence.dates;
 if([...tmjOnlyDates].some(d=>!d||!tmjDates.has(d))||[...tmjDates].some(d=>!d||!observedDates.has(d)||!safety.insideWindow([d],window,false)))throw new Error("Perimetre TMJ non verifie.");
 const protectedDates=safety.tmjCleanupDates(source);
 if((!observedIds.size&&!tmjOnlyDates.size)||[...observedIds].some(id=>!String(id).startsWith(agent+"_")||!safety.isoDate(getRawDateFromAgattId(id))||(uncertain.has(safety.isoDate(getRawDateFromAgattId(id)))||tmjOnlyDates.has(safety.isoDate(getRawDateFromAgattId(id))))))throw new Error("Perimetre AGATT non valide pour Google.");
 const entries=source.planning.entries;
 if(entries.some(entry=>!String(entry.id||"").startsWith(agent+"_")||!observedIds.has(entry.id)||safety.isoDate(entry.date)!==safety.sourceCellDate(entry.id,agent)||!dateInActiveWindow(getRawDateFromAgattId(entry.id),window)||!entry.shift||!safety.knownCode(entry.text)))throw new Error("Donnees AGATT incoherentes pour Google.");
 return {planning:{...source.planning,google:entries.filter(item=>item.google)},window,observedIds,protectedDates};
}
function configureGoogle(){
 const credentials=runtime.credentials(), token=runtime.token();
 const {client_secret,client_id,redirect_uris}=credentials.installed;
 const auth=new google.auth.OAuth2(client_id,client_secret,redirect_uris[0]);
 auth.setCredentials(token);runtime.bindGoogleAuth(auth);
 calendar=google.calendar({version:"v3",auth});
}
const AGENT_ID = runtime.config().agentId;
if (!/^p\d+$/.test(AGENT_ID || "")) throw new Error("Connexion AGATT non configuree.");

async function envoyerMail(sujet, message, force = false) { if(!deployment.sendsMail(profile))return;
  // Mail "Planning SDIS..." handled by the real-state watcher below.
  if (String(sujet || "").toLowerCase().includes("planning sdis")) {
    console.log("Mail de synchro AGATT gere par check-agatt-alerts.js.");
    return;
  }
  if (DRY_RUN) { console.log("TEST mail AGATT :", sujet); return; }
  if (process.env.SDIS_COMBINED_MAIL === "1") return;
  const today = new Date().toISOString().slice(0, 10);

  if (!force && fs.existsSync(ALERT_STATE_PATH)) {
    const last = fs.readFileSync(ALERT_STATE_PATH, "utf8").trim();

    if (last === today) {
      console.log("Mail déjà envoyé aujourd’hui.");
      return;
    }
  }

  const alertConfig=runtime.alert();const transporter = nodemailer.createTransport({
    service: "gmail",
    connectionTimeout: 10000, greetingTimeout: 10000, socketTimeout: 20000,
    auth: {
      user: alertConfig.smtpUser,
      pass: runtime.smtpPassword(),
    },
  });

  await transporter.sendMail({
    from: alertConfig.smtpUser,
    to: alertConfig.to,
    subject: sujet,
    text: message,
  });

  fs.writeFileSync(ALERT_STATE_PATH, today);
  console.log("Mail envoyé :", sujet);
}

function dateFromId(id) {
  const date = id.split("_")[1];

  return {
    raw: date,
    year: date.slice(0, 4),
    month: date.slice(4, 6),
    day: date.slice(6, 8),
  };
}

function formatDateFrFromRaw(raw) {
  if (!raw || raw.length !== 8) return raw;

  const year = raw.slice(0, 4);
  const month = raw.slice(4, 6);
  const day = raw.slice(6, 8);

  return `${day}/${month}/${year}`;
}

function getRawDateFromAgattId(id) {
  if (!id || !id.includes("_")) return null;
  return id.split("_")[1];
}

function activeDateWindow() {
  const start = new Date();
  start.setHours(0, 0, 0, 0);
  let monthsAhead=6;try{monthsAhead=Number(runtime.readJson("dendreo-config.json",{monthsAhead:6}).monthsAhead);}catch{}
  const end = new Date(start);
  const requested=Number.isInteger(monthsAhead)&&monthsAhead>=0&&monthsAhead<=24?monthsAhead:6;const day=end.getDate();end.setDate(1);end.setMonth(end.getMonth()+requested);end.setDate(Math.min(day,new Date(end.getFullYear(),end.getMonth()+1,0).getDate()));
  const raw = d => `${d.getFullYear()}${String(d.getMonth() + 1).padStart(2, "0")}${String(d.getDate()).padStart(2, "0")}`;
  return { start: raw(start), end: raw(end), year: end.getFullYear() };
}

function dateInActiveWindow(raw, window) {
  return Boolean(raw && /^\d{8}$/.test(raw) && raw >= window.start && raw <= window.end);
}

function classifyShift(hours,code) { return safety.classifyShift(hours,code); }

function comparableDescription(value) {
  return String(value || "").replace(/\\r\\n/g, "\n").replace(/\\n/g, "\n");
}

function typeEvenement(code) {
  if (code === "G" || code === "J" || code === "N") return "Garde SDIS ";
  if (code === "S") return "Stage SDIS ";
  if (code.includes("SHR")) return "Présence SDIS ";
  return null;
}

async function scrollTousLesBlocs(page) {
  console.log("Scroll complet...");

  await page.evaluate(async () => {
    const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));

    const scrollables = Array.from(document.querySelectorAll("*")).filter(el => {
      const style = window.getComputedStyle(el);

      return (
        el.scrollHeight > el.clientHeight &&
        ["auto", "scroll"].includes(style.overflowY)
      );
    });

    const targets = [document.scrollingElement, ...scrollables].filter(Boolean);

    for (const el of targets) {
      el.scrollTop = 0;
      await sleep(200);

      let lastTop = -1;

      while (el.scrollTop !== lastTop) {
        lastTop = el.scrollTop;
        el.scrollTop += 800;
        el.dispatchEvent(new Event("scroll", { bubbles: true }));
        await sleep(250);
      }
    }

    window.scrollTo(0, document.body.scrollHeight);
    await sleep(1000);
  });

  console.log("Scroll terminé");
}

function comparableDateTime(value) {
  return String(value || "").slice(0, 19);
}

function buildEvent(item) {
  const d = dateFromId(item.id);
  const startDay = `${d.year}-${d.month}-${d.day}`;
  const shift = item.shift || classifyShift(item.hours,item.text);
  if (!shift) throw new Error(`Horaires AGATT absents pour ${item.id}.`);
  // A 24-hour guard is displayed on its starting day only; metadata retains actual hours.
  const times = shift.kind === "24h" ? {start:{date:startDay},end:{date:safety.nextDay(startDay)}} : safety.eventTimes(startDay, shift);

  let colorId = "1";

  if (item.text === "G" || item.text === "J" || item.text === "N") colorId = "4";
  if (item.text === "S") colorId = "9";
  if (item.text.includes("SHR")) colorId = "10";

  return {
    summary: shift.kind === "24h" ? "Garde SDIS 24 h" : shift.kind === "12h_nuit" ? "Garde SDIS de nuit" : shift.kind === "12h_jour" ? "Garde SDIS de jour" : typeEvenement(item.text).trim(),
    colorId,

    description:
      `Import automatique AGATT\n` +
      `Code : ${item.text}\n` +
      `Cellule : ${item.id}`,

    ...times,

    extendedProperties: {
      private: {
        agattId: item.id,
        agattCode: item.text,
        agattShift: shift.kind,
        agattStart: shift.start,
        agattEnd: shift.end,
        source: "AGATT-SDIS",
      },
    },
  };
}

function eventNeedsUpdate(existing, eventBody, item) {
  const oldPrivate = existing.extendedProperties?.private || {};
  const newPrivate = eventBody.extendedProperties.private;
  return oldPrivate.agattCode !== item.text ||
    existing.summary !== eventBody.summary || existing.colorId !== eventBody.colorId ||
    existing.start?.date !== eventBody.start.date || existing.end?.date !== eventBody.end.date ||
    comparableDateTime(existing.start?.dateTime) !== comparableDateTime(eventBody.start.dateTime) ||
    comparableDateTime(existing.end?.dateTime) !== comparableDateTime(eventBody.end.dateTime) ||
    comparableDescription(existing.description) !== comparableDescription(eventBody.description) ||
    oldPrivate.agattShift !== newPrivate.agattShift || oldPrivate.agattStart !== newPrivate.agattStart ||
    oldPrivate.agattEnd !== newPrivate.agattEnd;
}

async function getExistingEvents(window) {
 const toUtc=raw=>new Date(Date.UTC(Number(raw.slice(0,4)),Number(raw.slice(4,6))-1,Number(raw.slice(6,8))));
 const minDate=toUtc(window.start);minDate.setUTCDate(minDate.getUTCDate()-1);
 const maxDate=toUtc(window.end);maxDate.setUTCDate(maxDate.getUTCDate()+2);
 return (await listAllEvents(calendar,{calendarId:CALENDAR_ID,timeMin:minDate.toISOString(),timeMax:maxDate.toISOString(),singleEvents:true,maxResults:2500,privateExtendedProperty:"source=AGATT-SDIS"})).data.items;
}
function buildMailResume({
  oldGuardDates,
  newGuardDates,
  addedGuardDates,
  removedGuardDates,
  created,
  updated,
  deleted,
}) {
  const lines = [];

  const oldCount = oldGuardDates.length;
  const newCount = newGuardDates.length;

  if (
    addedGuardDates.length === 0 &&
    removedGuardDates.length === 0 &&
    created === 0 &&
    updated === 0 &&
    deleted === 0
  ) {
    return {
      subject: "✅ Planning SDIS : pas de modification",
      body:
        "Planning SDIS vérifié.\n\n" +
        "Aucune modification détectée sur tes gardes.\n\n" +
        `Nombre de gardes actuel : ${newCount}`,
    };
  }

  lines.push("Planning SDIS mis à jour.");
  lines.push("");

  if (
    oldCount === newCount &&
    addedGuardDates.length > 0 &&
    removedGuardDates.length > 0
  ) {
    lines.push("🔁 Garde(s) modifiée(s) / déplacée(s) :");
    lines.push("");

    const removedSorted = [...removedGuardDates].sort();
    const addedSorted = [...addedGuardDates].sort();

    const max = Math.max(removedSorted.length, addedSorted.length);

    for (let i = 0; i < max; i++) {
      const oldDate = removedSorted[i]
        ? formatDateFrFromRaw(removedSorted[i])
        : "?";

      const newDate = addedSorted[i]
        ? formatDateFrFromRaw(addedSorted[i])
        : "?";

      lines.push(`- ${oldDate} → ${newDate}`);
    }

    lines.push("");
  } else {
    if (addedGuardDates.length > 0) {
      lines.push("➕ Garde(s) ajoutée(s) :");
      lines.push("");

      for (const date of addedGuardDates.sort()) {
        lines.push(`- ${formatDateFrFromRaw(date)}`);
      }

      lines.push("");
    }

    if (removedGuardDates.length > 0) {
      lines.push("➖ Garde(s) retirée(s) :");
      lines.push("");

      for (const date of removedGuardDates.sort()) {
        lines.push(`- ${formatDateFrFromRaw(date)}`);
      }

      lines.push("");
    }
  }

  lines.push("Résumé technique :");
  lines.push(`- Créés : ${created}`);
  lines.push(`- Mis à jour : ${updated}`);
  lines.push(`- Supprimés : ${deleted}`);
  lines.push("");
  lines.push(`Nombre de gardes avant : ${oldCount}`);
  lines.push(`Nombre de gardes maintenant : ${newCount}`);

  return {
    subject: "✅ Planning SDIS : modification détectée",
    body: lines.join("\n"),
  };
}

function eventTouchesTmjProtection(event,protectedDates){
 const data=event.extendedProperties?.private||{},root=safety.isoDate(getRawDateFromAgattId(data.agattId));
 if(root&&protectedDates.has(root))return true;
 const start=event.start?.date||event.start?.dateTime,end=event.end?.date||event.end?.dateTime;
 const first=safety.isoDate(String(start||"").slice(0,10)),last=safety.isoDate(String(end||"").slice(0,10));
 if(!first||!last||last<first)return Boolean(root&&["G","N"].includes(data.agattCode)&&protectedDates.has(safety.nextDay(root)));
 const endExclusive=Boolean(event.end?.date)||/T00:00(?::00(?:\.0+)?)?(?:Z|[+-]\d\d:\d\d)?$/.test(String(end||""));
 return [...protectedDates].some(day=>day>=first&&(endExclusive?day<last:day<=last));
}
async function syncGoogle(planning,window,observedIds,protectedDates=new Set()){ configureGoogle(); CALENDAR_ID = await runtime.resolveCalendarId(calendar);
    const existingEvents = (await getExistingEvents(window)).filter(ev=>ev.status!=="cancelled"&&googleOps.identity(ev).startsWith(AGENT_ID+"_")); for(const event of existingEvents){const id=event.extendedProperties?.private?.agattId; if(id&&String(id).split("_").length>2&&observedIds.has(String(id).split("_").slice(0,2).join("_")))observedIds.add(id);}

    const protectedRoots=new Set(existingEvents.filter(event=>eventTouchesTmjProtection(event,protectedDates)).map(event=>getRawDateFromAgattId(event.extendedProperties?.private?.agattId)));
    const oldGuardDates = existingEvents
      .filter(ev => ["G","J","N"].includes(ev.extendedProperties?.private?.agattCode))
      .map(ev => getRawDateFromAgattId(ev.extendedProperties?.private?.agattId))
      .filter(date => dateInActiveWindow(date, window))
      .filter(Boolean)
      .sort();

    const newGuardDates = planning.guards
      .map(item => getRawDateFromAgattId(item.id))
      .filter(Boolean)
      .sort();

    const oldGuardSet = new Set(oldGuardDates);
    const newGuardSet = new Set(newGuardDates);

    const addedGuardDates = newGuardDates.filter(date => !oldGuardSet.has(date));
    const removedGuardDates = oldGuardDates.filter(date => !newGuardSet.has(date)&&!protectedDates.has(safety.isoDate(date))&&!protectedRoots.has(date));

    let created = 0;
    let updated = 0;
    let deleted = 0;

    // All imported events belong to the configured agent. Never touch personal events.
    const groups=new Map();
    for(const ev of existingEvents){const id=googleOps.identity(ev);if(!id||!id.startsWith(AGENT_ID+"_"))continue;const list=groups.get(id)||[];list.push(ev);groups.set(id,list);}
    const desired=new Map(planning.google.map(item=>[item.id,{item,body:buildEvent(item)}]));
    const retained=new Map();
    // Complete the safe create/update phase before any deletion.
    for(const [id,{item,body}] of desired){
      const candidates=groups.get(id)||[];
      const keeper=candidates.find(ev=>googleOps.sameManaged(ev,body))||candidates[0];
      const operation=keeper?(googleOps.sameManaged(keeper,body)?"NOTHING":"UPDATE"):"CREATE";
      console.log("PLAN "+operation+" Google : "+id);
      if(DRY_RUN)continue;
      const result=await googleOps.upsert(calendar,CALENDAR_ID,body,keeper);
      retained.set(id,result.event);
      if(result.operation==="added"){created++;console.log("Créé :",id,item.text);}
      else if(result.operation==="updated"){updated++;console.log("Mis à jour :",id,item.text);}
      else console.log("Déjà OK :",id,item.text);
    }
    for(const [id,events] of groups){
      const date=getRawDateFromAgattId(id);
      // A missing/unverified occupation is not proof of cancellation.
      if(!dateInActiveWindow(date,window))continue;
      const wanted=desired.get(id);
      if(protectedDates.has(safety.isoDate(date))||events.some(event=>eventTouchesTmjProtection(event,protectedDates))){if(!wanted)console.log("GOOGLE EVENEMENT CONSERVE DATE="+date+" : protection TMJ.");continue;}
      if(!observedIds.has(id)){
        if(!wanted)console.log("GOOGLE EVENEMENT CONSERVE DATE="+date+" : annulation non prouvee.");
        continue;
      }
      if(wanted){
        const keep=retained.get(id);
        if(DRY_RUN){if(events.length>1)console.log("PLAN DELETE Google doublons : "+id);continue;}
        if(!keep)throw new Error("Google : aucun evenement de remplacement confirme.");
        const extras=events.filter(ev=>ev.id!==keep.id);
        if(!extras.length)continue;
        // Re-read the retained event before deleting another copy.
        for(const ev of extras){await googleOps.readVerified(calendar,CALENDAR_ID,keep.id,wanted.body);const result=await googleOps.remove(calendar,CALENDAR_ID,ev,id);if(result.operation==="removed"){deleted++;console.log("Doublon supprimé :",id,ev.extendedProperties.private.agattCode||"");}}
      }else{
        for(const ev of events){console.log("PLAN DELETE Google : "+id);if(!DRY_RUN){const result=await googleOps.remove(calendar,CALENDAR_ID,ev,id);if(result.operation==="removed"){deleted++;console.log("Supprimé :",id,ev.extendedProperties.private.agattCode||"");}else console.log("Déjà absent :",id);}}
      }
    }
    const resume = buildMailResume({
      oldGuardDates,
      newGuardDates,
      addedGuardDates,
      removedGuardDates,
      created,
      updated,
      deleted,
    });

    await envoyerMail(
      resume.subject,
      resume.body,
      true
    );

    console.log("Sync terminée sans doublons");

}
async function main(){
 if(FROM_SNAPSHOT){
  if(!useGoogle)throw new Error("Google desactive.");
  const source=googleSnapshot(readExecutionSnapshot(),AGENT_ID,process.env.SDIS_RUN_ID);
  await syncGoogle(source.planning,source.window,source.observedIds,source.protectedDates);return;
 }
 let browser,page,ownsPage=false;
 try{
  browser=await puppeteer.connect({defaultViewport:null,browserURL:"http://127.0.0.1:19222"});
  const existingPage=(await browser.pages()).find(p=>{try{return new URL(p.url()).hostname===safety.AGATT_HOST;}catch{return false;}});
  page=existingPage||await browser.newPage();ownsPage=!existingPage;
    console.log(DRY_RUN ? "TEST AGATT sans ecriture ni mail" : "Synchronisation AGATT");
    console.log("Ouverture planning AGATT...");

    const window = activeDateWindow();
    const currentUrl = await page.url();
    if (!agattView.expectedView(currentUrl)) {
      console.log("AGATT — mauvaise vue, navigation vers le planning garde/exercice");
    } else {
      console.log("AGATT — rechargement du planning pour une session AGATT valide");
    }
    await page.goto(AGATT_URL, { waitUntil: "networkidle2", timeout: 60000 });
    console.log("Page utilisée :", await page.url());
    await page.waitForSelector("body", { timeout: 10000 });
    const bodyText = await page.evaluate(() => document.body.innerText);
    if (bodyText.toLowerCase().includes("connexion") || bodyText.toLowerCase().includes("login") || bodyText.toLowerCase().includes("mot de passe")) {
      throw new Error("AGATT — session expirée, reconnexion nécessaire.");
    }
    // La fenêtre (aujourd'hui + 6 mois) peut s'étendre sur deux années civiles
    // (ex. 16/09/2026 → 16/03/2027). AGATT n'affiche qu'une année à la fois :
    // on lit chaque année présente dans la fenêtre puis on fusionne les cellules.
    const startYear = String(window.start || "").slice(0, 4);
    const endYear = String(window.year || "").match(/^\d{4}$/) ? String(window.year) : startYear;
    const years=[];for(let year=Number(startYear);year<=Number(endYear);year++)years.push(String(year));
    let rawCells = [];
    const multiObservedIds = new Set(); const verifiedYears = [];
    for (const year of years) {
      console.log("Année AGATT lue :", year);
      await page.evaluate((year) => {
        const sc = document.querySelector('select[name="annee"]');
        if (sc && sc.value !== String(year)) {
          sc.value = String(year);
          const btn = document.querySelector(".validFormulaire");
          if (btn) btn.click();
        }
      }, year);
      await page.waitForFunction((year, agent) => Array.from(document.querySelectorAll("div.c")).some(el =>
        new RegExp("^" + agent + "_" + year + "\\d{4}$").test(String(el.id || ""))),
        { timeout: 20000 }, year, AGENT_ID).catch(() => {});
      await page.waitForFunction(
        () => document.querySelectorAll("div.c").length > 0,
        { timeout: 15000 }
      ).catch(() => {});
      await scrollTousLesBlocs(page);
      const yearCells = await page.evaluate((agent, year) => Array.from(document.querySelectorAll("div.c"))
        .filter(el => el.id && new RegExp("^" + agent + "_" + year + "\\d{4}$").test(String(el.id || "")))
        .map(el => {
          let code = "";
          for (const selector of ["[data-occupation-code]", ".occupation-code", ".code-occupation", ".occupation", ".code"]) {
            const node = el.querySelector(selector);
            if (node && node.textContent.trim()) { code = node.textContent.trim(); break; }
          }
          const text = el.innerText.trim();
          if (!code && /^(G|J|N|S|SHR(?:\s*\w+)?)$/i.test(text)) code = text;
          return { id: el.id, code, text };
        }), AGENT_ID, year);
            const viewEvidence=await page.evaluate((year)=> {
        const months=["janv","fév","mars","avr","mai","juin","juil","août","sept","oct","nov","déc"];
        const text=document.body.innerText.toLowerCase();
        const monthCount=months.filter(m=>new RegExp(m+"[^\\n]{0,15}"+year,"i").test(text)).length;
        return {selected:document.querySelector('select[name="annee"]')?.value,monthCount};
      },year);
      if(!safety.completeYearView({...viewEvidence,year,agentCells:yearCells.length,agentDates:yearCells.map(item=>getRawDateFromAgattId(item.id))}))throw new Error("AGATT : annee "+year+" non verifiee. Aucune ecriture.");
      verifiedYears.push(year);
      rawCells = rawCells.concat(yearCells);
      const yearIds = await page.evaluate((agent, year) => Array.from(document.querySelectorAll("div.c")).map(el => el.id).filter(id => new RegExp("^" + agent + "_" + year + "\\d{4}$").test(id)), AGENT_ID, year);
      yearIds.forEach(id => multiObservedIds.add(id));
    }
    const finalUrl = await page.url();
    if (!agattView.expectedView(finalUrl)) {
      console.log("AGATT — changement d'année, retour vers la vue garde/exercice...");
      await page.goto(AGATT_URL, { waitUntil: "networkidle2", timeout: 60000 });
      await page.waitForSelector("body", { timeout: 10000 });
    }
    const validation = agattView.validateView(await page.url(), rawCells, window, AGENT_ID);
    if (!validation.ok) throw new Error(validation.message);
    console.log(validation.message);
        // Ambiguous stacked occupations must never be treated as cancellation.
    // Keep only explicit AGATT occupations; do not infer missing codes or hours.
    const allItems=rawCells.filter(cell=>safety.cellCodes(cell).some(safety.knownCode));
    const tmjOnlyIds=new Set(rawCells.filter(safety.tmjOnly).map(cell=>cell.id));
    const tmjIds=new Set(rawCells.filter(safety.tmjPresent).map(cell=>cell.id));
    const uncertainIds=new Set(rawCells.filter(cell=>!allItems.includes(cell)&&!tmjOnlyIds.has(cell.id)&&safety.cellCodes(cell).length).map(cell=>cell.id));
    const activeCells=allItems.filter(item=>dateInActiveWindow(getRawDateFromAgattId(item.id),window));
    const collected=await page.evaluate(async (cells)=>{
      const details=async cell=>{
        const parts=cell.id.split("_");
        try{
          const response=await fetch("../ajax/index.php",{method:"POST",headers:{"Content-Type":"application/x-www-form-urlencoded"},body:new URLSearchParams({a:"infobulleOccupations",idPersonnel:parts[0].replace(/^p/,""),date:parts[1]})});
          const doc=new DOMParser().parseFromString(await response.text(),"text/html");
          if(!response.ok)return {cell,details:[]};
          const types=[...doc.querySelectorAll(".type")],slots=[...doc.querySelectorAll(".horaires")];
          if(types.length===1&&slots.length===1)return {cell,details:[{code:types[0].getAttribute("data-occupation-code")||"",occupationType:types[0].textContent.trim(),hours:slots[0].textContent.trim()}]};
          if(!types.length||types.length!==slots.length)return {cell,details:[]};
          const used=new Set(),rows=[];
          for(const type of types){
            let parent=type.parentElement,slot=null;
            while(parent&&parent!==doc.body){const ts=parent.querySelectorAll(".type"),hs=parent.querySelectorAll(".horaires");if(ts.length===1&&hs.length===1){slot=hs[0];break;}if(ts.length>1)break;parent=parent.parentElement;}
            if(!slot||used.has(slot))return {cell,details:[]};
            used.add(slot);
            rows.push({code:type.getAttribute("data-occupation-code")||parent.getAttribute("data-occupation-code")||type.textContent.trim(),occupationType:type.textContent.trim(),hours:slot.textContent.trim()});
          }
          return {cell,details:rows};
        }catch{return {cell,details:[]};}
      };
      // Bounded concurrency: no burst of tens of authenticated requests.
      const out=[];
      for(let index=0;index<cells.length;index+=5)out.push(...await Promise.all(cells.slice(index,index+5).map(details)));
      return out;
    },activeCells);
    const items=[];
    for(const result of collected){
      const resolution=safety.resolveOccupations(result.cell,result.details);
      if(resolution.uncertain){uncertainIds.add(result.cell.id);console.log("AGATT OCCUPATION NON VERIFIEE DATE="+getRawDateFromAgattId(result.cell.id)+" : conservation, aucune modification.");continue;}
      items.push(...resolution.entries);
    }
    const activeItems=[...new Map(items.map(item=>[item.id,item])).values()];
    if(activeCells.length&&!activeItems.length)throw new Error("AGATT : aucune occupation active n a pu etre confirmee; aucune modification des agendas.");
    const statusEnabled=deployment.usesDendreo(profile)&&runtime.config().monthlyPlanningStatus===true;
    const months=[...new Set(activeItems.filter(item=>["G","J","N"].includes(item.text)).map(item=>safety.isoDate(getRawDateFromAgattId(item.id))?.slice(0,7)).filter(Boolean))];
    const monthlyStatuses=await require("./agatt-month-status").readMonthStatuses({browser,page,months,enabled:statusEnabled});
    if(statusEnabled)for(const month of months)console.log("AGATT STATUT MENSUEL "+month+" : "+(require("./agatt-month-status").label(monthlyStatuses[month])||"NON VERIFIE"));
    const planning = planningModel.buildPlanning(activeItems.map(item => ({
      planningStatus:monthlyStatuses[safety.isoDate(getRawDateFromAgattId(item.id))?.slice(0,7)]||null,
      ...item,
      date: getRawDateFromAgattId(item.id),
      code: item.text,
    })), runtime.config().reposCompensatoire === true);
    planningModel.printPlanning(planning); console.log("AGATT_GUARDS_ANALYZED="+planning.guards.length+" AGATT_OCCUPATIONS="+planning.entries.length);
    console.log(`${items.length} événements AGATT trouvés (${activeItems.length} dans la fenêtre active)`);

    if (allItems.length === 0) console.log("AGATT — planning valide mais aucune garde sur la période");

    const observedIds = new Set([...multiObservedIds].filter(id=>!uncertainIds.has(id)&&!tmjOnlyIds.has(id))); for(const item of items)if(!uncertainIds.has(item.id.split("_").slice(0,2).join("_")))observedIds.add(item.id);
    if ((!observedIds.size && !tmjOnlyIds.size) || items.some(item => !observedIds.has(item.id))) throw new Error("Perimetre AGATT invalide.");
    writeExecutionSnapshot({
      monthlyPlanningStatus:statusEnabled,monthlyStatuses,agentId:AGENT_ID,observedIds:[...observedIds].filter(id=>dateInActiveWindow(getRawDateFromAgattId(id),window)),planning: {
        entries: planning.entries,
        guards: planning.guards,
        dendreo: planning.dendreo,
        compensatoryRestDates: planning.compensatoryRestDates,
        reposCompensatoire: planning.reposCompensatoire,
      },
      guards: planning.guards
        .map(item => ({
          id: item.id,
          date: require('./dendreo-state').normalizeDate(getRawDateFromAgattId(item.id)),
          shift: item.shift?.kind || "24h",
          startTime: item.shift?.start || "",
          endTime: item.shift?.end || "",
        })),
      monthlyTotals:safety.monthlyTotals(planning.entries), guardWindow: window, capturedAt:new Date().toISOString(), coverageVerified: verifiedYears.length===years.length, verifiedYears, observedDates:[...multiObservedIds].map(getRawDateFromAgattId).filter(date=>dateInActiveWindow(date,window)), uncertainDates:[...uncertainIds].map(getRawDateFromAgattId).filter(date=>dateInActiveWindow(date,window)), tmjOnlyDates:[...tmjOnlyIds].map(getRawDateFromAgattId).filter(date=>dateInActiveWindow(date,window)), tmjDates:[...tmjIds].map(getRawDateFromAgattId).filter(date=>dateInActiveWindow(date,window)),
    });

    if(!useGoogle||READ_ONLY){console.log("AGATT : donnees verifiees; aucun acces Google.");return;}
    await syncGoogle(planning,window,observedIds,safety.tmjCleanupDates({tmjDates:[...tmjIds].map(getRawDateFromAgattId)}));
 }catch(err){
    console.error(err&&err.message||err);
    try{await envoyerMail("Erreur bot SDIS","Erreur du bot SDIS :\n\n"+err.message,true);}catch{}
    throw err;
 }finally{
    try{if(ownsPage&&page)await page.close();}catch{}
    try{if(browser)await browser.disconnect();}catch{}
 }
}
module.exports={main,buildEvent,googleSnapshot};if(require.main===module)main().catch(err=>{console.error(err&&err.message||err);process.exitCode=1;});
