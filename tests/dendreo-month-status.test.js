"use strict";
const test=require("node:test"),assert=require("node:assert/strict"),state=require("../dendreo-state"),rt=require("../runtime-config"),deploy=require("../deployment-profile");
const agatt=require("../agatt-month-status");
test("option explicitly granted, preserved through mode change, revoked and reset for new SDIS",()=>{
 const base={syncMode:"google-dendreo",agattUrl:deploy.DEFAULT_AGATT,dendreoBaseUrl:deploy.DEFAULT_DENDREO};
 assert.equal(deploy.profile(base).monthlyPlanningStatus,false);
 let next=deploy.fromSettings({...base,monthlyPlanningStatus:true},base);assert.equal(next.monthlyPlanningStatus,true);
 next=deploy.fromSettings({syncMode:"google-only"},next);assert.equal(next.monthlyPlanningStatus,true);
 next=deploy.fromSettings({...base,monthlyPlanningStatus:false},next);assert.equal(next.monthlyPlanningStatus,false);
 assert.equal(deploy.fromSettings({...base,agattUrl:"https://another.example.test/",monthlyPlanningStatus:true},base).monthlyPlanningStatus,false);
});
async function fixture({renameRace=false,refuse=false,neighborChange=false,edited=false,unknown=false,timed=false,decorated=false,formDiffers=false}={}){
 const fs=require("fs"),path=require("path"),root=path.resolve(__dirname,".."),local=fs.mkdtempSync(path.join(root,".rename-test-"));
 const previous=rt.dataPath,oldConfig=rt.config;rt.dataPath=n=>path.join(local,n);const agenda="https://formation.pompiers-14.org/formateurs/42/agenda";rt.config=()=>({dendreoUrl:agenda});
 const saved={};for(const k of ["location","window","fetch","DOMParser"])saved[k]=global[k];
 let row={id:"100000000123",start:timed?"2027-01-30T08:00:00":"2027-01-30T00:00:00",end:timed?"2027-01-30T20:00:00":"2027-01-31T00:00:00",title:edited?"[SDIS-BOT] Garde - Personnalisée":"❌ [SDIS-BOT] Garde",isIndispo:true};
 const suffix=decorated?" (Congé payé)\nFORMATEUR Fictif":"";if(decorated)row.title+=suffix;let other={id:"42",start:"2027-01-30T08:00:00",end:"2027-01-30T09:00:00",title:"Manual",isIndispo:false},getCount=0,putCount=0;
 const [item]=state.normalizeEvents([row],"2027-01-30","2027-01-30"),slot={dates:["2027-01-30"],startDate:"2027-01-30",endDate:"2027-01-31",startTime:timed?"08:00":"00:00",endTime:timed?"20:00":"00:00",planningStatus:unknown?"bogus":"previsionnelNonValide"};
 let release;try{global.location=new URL(agenda);global.window={config_agenda:{events_url:agenda.replace("/agenda","/events")}};
 global.fetch=async (url,options)=>{if(options.method==="PUT"){putCount++;assert.match(String(url),/events\/123$/);const b=options.body;assert.equal(b.get("id_event"),"123");assert.equal(b.get("titre"),"[SDIS-BOT] Garde - Prévisionnelle");assert.equal(b.get("description"),"Note conservée");assert.equal(b.get("type"),"conge_paye");assert.equal(b.get("date_debut"),"30/01/2027");assert.equal(b.get("date_fin"),timed?"30/01/2027":"31/01/2027");assert.equal(b.get("heure_debut"),timed?"08:00":"00:00");assert.equal(b.get("heure_fin"),timed?"20:00":"00:00");if(refuse)return {ok:false,status:403};row={...row,title:"❌ "+b.get("titre")+suffix};if(neighborChange)other={...other,title:"Changed"};return {ok:true,status:200};}
 getCount++;assert.match(String(url),/events\/123\/edit$/);return {ok:true,text:async()=>"form"}};
 global.DOMParser=class{parseFromString(){const fields={id_event:"123",titre:renameRace&&getCount>1?"[SDIS-BOT] Garde - change":formDiffers?String(row.title).replace(/^❌\s+/,""):agatt.displayParts(row.title).title,date:"30/01/2027",heure_debut:timed?"08:00":"00:00",heure_fin:timed?"20:00":"00:00",recurrent:"0",type:"conge_paye",description:"Note conservée"};return {querySelector:s=>({value:fields[/name="([^"]+)"/.exec(s)[1]]})};}};
 const page={url:()=>agenda,waitForFunction:async()=>{},evaluate:async(fn,args)=>args.from?[row,other]:fn(args)};
 release=state.acquireWriteLock();
 if(edited||unknown||renameRace||refuse||neighborChange||formDiffers)await assert.rejects(state.updateBotStatus(page,item,slot,"[SDIS-BOT] Garde"));
 else await state.updateBotStatus(page,item,slot,"[SDIS-BOT] Garde");
 assert.equal(putCount,edited||unknown||renameRace||formDiffers?0:1);return {putCount};
 }finally{if(release)release();rt.dataPath=previous;rt.config=oldConfig;for(const k of Object.keys(saved)){if(saved[k]===undefined)delete global[k];else global[k]=saved[k]}if(path.dirname(path.resolve(local))!==root)throw Error("wrong test path");fs.rmSync(local,{recursive:true,force:true});}
}
test("native PUT retains exact id, dates, description and neighboring manual event",()=>fixture());
test("changed title during readback is never overwritten",()=>fixture({renameRace:true}));
test("custom title is preserved",()=>fixture({edited:true}));
test("unknown status cannot trigger write",()=>fixture({unknown:true}));
test("Dendreo refuses update; no fallback delete or create",()=>fixture({refuse:true}));
test("neighbor mutation surfaces as failed postcondition",()=>fixture({neighborChange:true}));
test("timed guard title update keeps the end date on the same day",()=>fixture({timed:true}));
test("real feed decoration is removed only for exact form proof and retained after PUT",()=>fixture({decorated:true}));
test("a form whose title includes the suffix is not the exact original title",()=>fixture({decorated:true,formDiffers:true}));