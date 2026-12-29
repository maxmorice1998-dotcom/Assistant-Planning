"use strict";
const runtime=require('./runtime-config');runtime.prepare();
const state=require('./dendreo-state'); const safety=require('./planning-safety'); const deployment=require('./deployment-profile'); const {readExecutionSnapshot}=require('./sdis-utils');
const {getGuardDates,expectedSlot}=require('./sync-dendreo');
const puppeteer=require('./browser-client');
const {findDendreoPage}=require('./sync-dendreo');
async function main(){ const profile=require("./deployment-profile").assertReady(runtime.config());if(!require("./deployment-profile").usesDendreo(profile))throw new Error("Dendreo desactive.");
 const dryRun=!process.argv.includes('--real') || process.argv.includes('--dry-run');
 const cfg=runtime.readJson('dendreo-config.json',{});
 if(cfg.marker!==state.MARKER)throw new Error('Marqueur requis : [SDIS-BOT].');
 const repos=runtime.config().reposCompensatoire===true;
 console.log('Repos compensatoire courant : '+(repos?'ACTIVE':'DESACTIVE')+' — les repos bot non attendus seront supprimés.');
 cfg.dryRun=dryRun; const snapshot=safety.verifiedSnapshot(readExecutionSnapshot(),process.env.SDIS_RUN_ID); const data=await getGuardDates(cfg);
 const expectedByRoot=new Map();
 for(const g of data.guards){const s=expectedSlot(g,repos);if(s)expectedByRoot.set(s.dates[0],s);}
 for(const n of data.nights){const s=expectedSlot(n,repos);if(s)expectedByRoot.set(s.dates[0],s);}
  // Night-only rosters can have zero desired Dendreo slots when rest is disabled.
 // Retain the empty-source guard, but allow proven obsolete bot blocks to be removed.
 if(!snapshot.planning.guards.length){console.log('SECURITE : aucune garde fiable, aucune suppression.');return;}
 const from=safety.isoDate(snapshot.guardWindow.start),to=safety.isoDate(snapshot.guardWindow.end); const uncertain=new Set([...(snapshot.uncertainDates||[]).map(safety.isoDate).filter(Boolean).flatMap(d=>[d,safety.nextDay(d)]),...safety.tmjCleanupDates(snapshot)]);
 const observed=new Set((snapshot.observedDates||[]).map(safety.isoDate)); const release=dryRun?()=>{}:state.acquireWriteLock();let browser;
 try{
  browser=await puppeteer.connect({defaultViewport:null,browserURL:'http://127.0.0.1:19223'});
  const page=await findDendreoPage(browser);
  if(!page)throw new Error('Agenda Dendreo absent.');
  const events=await state.readEvents(page,from,to);
  const bots=events.filter(e=>e.botOwned&&e.indispo);
  const roots=[...new Set(bots.map(e=>state.coverageStart(e)))].sort();
  for(const root of roots){
   const group=bots.filter(e=>state.coverageStart(e)===root);
   if(!group.every(e=>e.coverageComplete===true&&safety.insideWindow(e.fullDates||e.dates,snapshot.guardWindow)&&e.dates.every(d=>!uncertain.has(d)))){console.log("SECURITE : bloc hors perimetre confirme ou ambigu conserve "+root);continue;} const expected=expectedByRoot.get(root);
   let exact=null,actions=[],decision;
   if(!expected){
    if(!group.every(e=>e.dates.every(d=>observed.has(d)))){console.log("SECURITE : annulation non prouvee, bloc conserve "+root);continue;} actions=group;decision='DELETE BOT (repos désactivé ou ancienne garde)';
   }else{
    exact=group.find(e=>state.sameSlot(e,expected));
    if(exact)actions=group.filter(e=>e!==exact);else {console.log("SECURITE : bloc a remplacer conserve "+root);continue;}
    decision=actions.length?(exact?'DELETE DUPLICATE':'DELETE OBSOLETE (bloc a reconstruire)'):'NOTHING';
   }
   // This day summary is diagnostic only. The initial agenda read covers the entire window.
   // Every deletion still performs a fresh server ownership/coverage/identity verification.
   const day=state.dayState(events,root);
   state.logDay(root,day,decision+(expected?' attendu='+JSON.stringify(expected):''));
   for(const item of actions){
    if(dryRun){await state.verifyBotDeletion(page,item,exact);console.log('VERIFIE en lecture seule : id='+item.id+' marqueur/date/non-recurrent');}
    else await state.deleteBot(page,item,exact);
   }
  }
  console.log(dryRun?'DRY RUN : 0 suppression reelle.':'Nettoyage verifie sur le serveur.');
 }finally{if(browser)await browser.disconnect();release();}
}
if(require.main===module)main().catch(e=>{console.error('Erreur nettoyage Dendreo :',e.message);process.exitCode=1;});
module.exports={main};
