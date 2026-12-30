"use strict";
const {AGATT_URL}=require("./planning-safety");
const STATUS=Object.freeze({
 previsionnelNonValide:{text:"PRÉVISIONNEL NON VALIDÉ",label:"Prévisionnelle"},
 previsionnelValide:{text:"PRÉVISIONNEL VALIDÉ",label:"Planning validé"},
 moisEnCours:{text:"MOIS EN COURS",label:"Mois en cours"},
 realiseNonValide:{text:"RÉALISÉ NON VALIDÉ",label:"Réalisé non validé"},
 realiseValide:{text:"RÉALISÉ VALIDÉ",label:"Réalisé validé"}
});
const normalize=s=>String(s||"").normalize("NFC").trim().replace(/\s+/g," ").toUpperCase();
function parseStatus(nodes){
 if(!Array.isArray(nodes)||nodes.length!==1)return null;
 const n=nodes[0],parts=String(n?.className||"").split(/\s+/);
 if(!parts.includes("statut"))return null;
 const known=Object.keys(STATUS).filter(k=>parts.includes(k));
 return known.length===1&&normalize(n.label)===STATUS[known[0]].text?known[0]:null;
}
function monthRange(month){
 if(!/^\d{4}-(0[1-9]|1[0-2])$/.test(month))return null;
 const [y,m]=month.split("-").map(Number),last=new Date(Date.UTC(y,m,0)).getUTCDate();
 return {start:month.replace("-","")+"01",end:month.replace("-","")+String(last).padStart(2,"0")};
}
function collectiveUrl(href,month){
 try{const base=new URL(AGATT_URL),u=new URL(href,base),r=monthRange(month);if(!r||u.origin!==base.origin||u.pathname!==base.pathname||u.hash||u.username||u.password||u.searchParams.get("a")!=="gardeMois"||[...u.searchParams.keys()].sort().join(",")!=="a,d,f")return null;
 if(!/^\d{8}$/.test(u.searchParams.get("d"))||!/^\d{8}$/.test(u.searchParams.get("f")))return null;
 u.searchParams.set("d",r.start);u.searchParams.set("f",r.end);return u.href;
 }catch{return null;}
}
function label(status){return STATUS[status]?.label||"";}
function title(base,status){const text=label(status);return text?base+" - "+text:base;}
/* Dendreo's calendar feed adds a cross, its leave type and the trainer's
 * display name. Only this verified format is a decoration. The edit form
 * must still confirm the exact undecorated title before any mutation. */
function displayParts(actual){
 const raw=String(actual||"").trim(),cross=/^\u274c(?:\ufe0f)?\s+/.test(raw);
 const text=raw.replace(/^\u274c(?:\ufe0f)?\s+/,"");
 const m=cross&&text.match(/^(\[SDIS-BOT\](?: [^\r\n]+)?) \(Congé payé\)\r?\n([^\r\n]{1,120})$/);
 return m?{title:m[1],decoration:text.slice(m[1].length)}:{title:text,decoration:""};
}
function verifiedManagedTitle(actual,base){
 const text=displayParts(actual).title;
 return text===base||Object.keys(STATUS).some(status=>text===title(base,status));
}
async function readMonthStatuses({browser,page,months,enabled}){
 if(enabled!==true||!months.length)return {};
 const out={};let owned;
 try{
  const href=await page.evaluate(()=>[...document.querySelectorAll('a[href]')].find(e=>e.innerText.trim()==="Collectif")?.href||"");
  if(!collectiveUrl(href,months[0]))return out;
  owned=await browser.newPage();await owned.setCacheEnabled(false);
  for(const month of [...new Set(months)].sort().slice(0,7)){
   try{const url=collectiveUrl(href,month);if(!url)continue;
    await owned.goto(url,{waitUntil:"domcontentloaded",timeout:12000});
    if(owned.url()!==url)continue;
    await owned.waitForSelector("span.statut",{timeout:3000}).catch(()=>{});
    const labelNodes=await owned.evaluate(()=>Array.from(document.querySelectorAll("span.statut")).filter(e=>e.getClientRects().length).map(e=>({label:e.innerText.trim(),className:e.className})));
    const value=parseStatus(labelNodes);if(value)out[month]=value;
   }catch{/* An unavailable optional status must not stop synchronization. */}
  }
 }catch{}finally{if(owned)try{await owned.close();}catch{}}
 return out;
}
module.exports={STATUS,parseStatus,monthRange,collectiveUrl,label,title,displayParts,verifiedManagedTitle,readMonthStatuses};
