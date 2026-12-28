"use strict";
const rt=require("./runtime-config");
const fs=require("fs");
function log(message){try{fs.mkdirSync(rt.dataDir,{recursive:true});fs.appendFileSync(rt.dataPath("assistant-planning.log"),`${new Date().toISOString()} [AUTO] ${message}\n`,"utf8");}catch{}}
async function main(){
 if(require("./update-client").recoveryPending()){log("Restauration requise : synchronisation reportee.");return;}
 log("Démarrage de la synchronisation automatique.");
 try{
  const result=await require("./colleague-runner").run({dryRun:false,background:true}); if(result.skipped){log(result.skipped==="manual"?"Synchronisation automatique desactivee.":result.skipped==="update"?"Mise a jour en cours : synchronisation reportee.":"Synchronisation recente deja terminee : doublon evite.");return;}
  log(result.ok?"SUCC\u00c8S : synchronisation termin\u00e9e.":result.status==="partial"?"PARTIEL : "+result.message:"ERREUR : "+result.message);
  if(!result.ok)process.exitCode=1;
 }catch(error){
  if(error&&error.code==="LOCK_ACTIVE")return; // Un autre déclencheur possède déjà le verrou du moteur.
  log("ERREUR : "+require("./diagnostic-report").safeMessage(error));
  // Le moteur possède déjà la gestion des mails d'erreur : aucun second envoi ici.
  process.exitCode=1;
 }
}
main();
