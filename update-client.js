"use strict";
const fs=require("fs"),path=require("path"),os=require("os"),https=require("https"),crypto=require("crypto");
const {spawn}=require("child_process");
const rt=require("./runtime-config"),operationLock=require("./operation-lock");
function log(result,message){try{fs.mkdirSync(rt.dataDir,{recursive:true});fs.appendFileSync(rt.dataPath("assistant-planning.log"),`[${new Date().toLocaleTimeString("fr-FR")}] [UPDATE] ${result} - ${String(message||"").replace(/[\r\n]+/g," ").slice(0,500)}\n`,"utf8");}catch{}}
let progressState={},progressWritten=0;
function report(options,event){progressState={...progressState,...event,updatedAt:new Date().toISOString()};const now=Date.now();if(!event.downloaded||now-progressWritten>=300||event.downloaded===event.total){try{rt.writeJson("update-progress.json",progressState);progressWritten=now;}catch{}}try{options&&options.progress&&options.progress(event);}catch{}}
function version(){try{return String(rt.readProgramJson("app-version.json",{}).version||"0.0.0");}catch{return "0.0.0";}}
function compare(a,b){const x=String(a).split(".").map(Number),y=String(b).split(".").map(Number);for(let i=0;i<3;i++)if((x[i]||0)!==(y[i]||0))return (x[i]||0)>(y[i]||0)?1:-1;return 0;}
const TRANSACTION_CHANNEL_URL="https://github.com/maxmorice1998-dotcom/Assistant-Planning/releases/download/transactional-channel/update-manifest.json",TRANSACTION_CHANNEL="transactional-stable";
function validVersion(value){return /^\d+\.\d+\.\d+$/.test(String(value||""))&&String(value)!=="0.0.0"&&String(value).split(".").every(x=>Number.isSafeInteger(Number(x)));}
function config(){return rt.readProgramJson("update-config.json",{});}
function packageUrl(target){return "https://github.com/maxmorice1998-dotcom/Assistant-Planning/releases/download/v"+target+"-transactional/AssistantPlanning-app.zip";}
function deltaUrl(from,target){return "https://github.com/maxmorice1998-dotcom/Assistant-Planning/releases/download/v"+target+"-transactional/AssistantPlanning-delta-"+from+".zip";}
function chooseDelta(candidates,current,target,fullSize){
 if(!Array.isArray(candidates)||candidates.length>30||!/^\d+\.\d+\.\d+$/.test(current)||!/^\d+\.\d+\.\d+$/.test(target)||compare(target,current)<=0)return null;
 const matches=candidates.filter(d=>d&&d.fromVersion===current);
 if(matches.length!==1)return null;
 const d=matches[0];
 if(d.url!==deltaUrl(current,target)||!/^[a-f0-9]{64}$/i.test(String(d.sha256||""))||!Number.isSafeInteger(d.size)||d.size<=0||d.size>=fullSize*0.7)return null;
 return {fromVersion:current,url:d.url,sha256:String(d.sha256).toLowerCase(),size:d.size};
}
function stageDelta(pkg,dest,info,delta,options){
 return new Promise((resolve,reject)=>{
  const ps=path.join(process.env.SystemRoot||"C:\\Windows","System32","WindowsPowerShell","v1.0","powershell.exe");
  const child=spawn(ps,["-NoProfile","-NonInteractive","-ExecutionPolicy","Bypass","-File",path.join(__dirname,"delta-stage.ps1"),"-Package",pkg,"-InstallRoot",__dirname,"-Destination",dest,"-FromVersion",delta.fromVersion,"-ToVersion",info.version,"-ExpectedSha",delta.sha256,"-ExpectedSize",String(delta.size)],{cwd:__dirname,windowsHide:true,stdio:["ignore","pipe","ignore"]});
  let result="",pending="",timedOut=false;
  const timer=setTimeout(()=>{timedOut=true;child.kill();},600000);
  child.stdout.on("data",chunk=>{
   pending+=chunk.toString();let split;
   while((split=pending.indexOf("\n"))>=0){const line=pending.slice(0,split).trim();pending=pending.slice(split+1);
    const m=/^DELTA_PROGRESS (\d{1,3})$/.exec(line);if(m&&Number(m[1])<=100)report(options,{stage:"Reconstruction et contrôle de la version complète",percent:Number(m[1])});
    else if(line)result=line;
   }
   if(pending.length>2048)pending=pending.slice(-2048);
  });
  child.once("error",error=>{clearTimeout(timer);reject(error);});
  child.once("close",code=>{clearTimeout(timer);if(!timedOut&&code===0&&(pending.trim()||result.trim())==="DELTA_STAGE_OK")resolve();else reject(new Error("Reconstruction différentielle non validée."));});
 });
}
async function verifiedDownload(url,pkg,sha,size,options){
 await download(url,pkg,{...options,expectedSize:size,trusted:true});
 if(fs.statSync(pkg).size!==size)throw new Error("Taille du package différente du manifeste.");
 const actual=(await sha256(pkg)).toLowerCase();
 if(actual!==sha.toLowerCase())throw new Error("SHA-256 du package invalide.");
 return actual;
}
function response(url,timeout,redirects=0,trusted=false,noCache=false){return new Promise((resolve,reject)=>{
 let address;try{address=new URL(url);if(address.protocol!=="https:"||address.username||address.password)throw new Error("Lien de mise à jour non sécurisé.");if(trusted){const host=address.hostname.toLowerCase(),github=host==="github.com"&&address.pathname.startsWith("/maxmorice1998-dotcom/Assistant-Planning/releases/download/"),cdn=["objects.githubusercontent.com","release-assets.githubusercontent.com","github-releases.githubusercontent.com"].includes(host);if((!github&&!cdn)||(address.port&&address.port!=="443"))throw new Error("Redirection hors canal transactionnel.");}}catch(e){reject(e);return;}
 const headers={"User-Agent":"Assistant-Planning-Updater"};if(noCache&&redirects===0)headers["Cache-Control"]="no-cache";
 const req=https.get(address,{timeout,headers},res=>{
  if([301,302,303,307,308].includes(res.statusCode)){
   res.resume();
   if(!res.headers.location||redirects>=8){reject(new Error("Redirection de mise à jour invalide."));return;}
   let target;try{target=new URL(res.headers.location,address).href;}catch(e){reject(e);return;}
   response(target,timeout,redirects+1,trusted).then(resolve,reject);return;
  }
  if(res.statusCode!==200){res.resume();reject(new Error("HTTP "+res.statusCode));return;}
  resolve(res);
 });
 req.on("timeout",()=>req.destroy(new Error("Délai de mise à jour dépassé."))).on("error",reject);
});}
async function fetchJson(url,trusted=false,noCache=false){const res=await response(url,10000,0,trusted,noCache);let chunks=[],size=0;for await(const chunk of res){size+=chunk.length;if(size>1048576)throw new Error("Manifest trop volumineux.");chunks.push(chunk);}return rt.parseJson(Buffer.concat(chunks).toString("utf8"));}
async function check(){const current=version();if(!validVersion(current))return {available:false,currentVersion:current,warning:true,message:"Version installée non identifiée. Vérification manuelle requise."};const cfg=config(),url=String(cfg.manifestUrl||"").trim();if(url!==TRANSACTION_CHANNEL_URL||cfg.channel!==TRANSACTION_CHANNEL)return {available:false,currentVersion:current,warning:true,message:"Canal transactionnel non configure. Aucune mise a jour legacy lancee."};try{const manifestRequest=new URL(TRANSACTION_CHANNEL_URL);manifestRequest.searchParams.set("_ap_nonce",crypto.randomBytes(16).toString("hex"));const m=await fetchJson(manifestRequest.href,true,true),app=m.app||{},target=String(m.version||app.version||""),downloadUrl=String(app.url||""),sha256=String(app.sha256||"").toLowerCase(),size=Number(app.size||0)||null;if(m.channel!==TRANSACTION_CHANNEL||!/^\d+\.\d+\.\d+$/.test(target)||downloadUrl!==packageUrl(target)||!(/^[a-f0-9]{64}$/.test(sha256))||(!Number.isSafeInteger(size)||size<=0||size>1073741824))throw new Error("Manifest de mise a jour invalide.");const previous=recoveryState(),failed=failedState(),blockedFailure=!!failed&&(failed.invalid===true||String(failed.expectedVersion)===target),blocked=blockedFailure||previous&&(recoveryPending()||(previous.stage==="recovered"&&String(previous.expectedVersion)===target));const available=!blocked&&compare(target,current)>0&&/^https:\/\//i.test(downloadUrl)&&/^[a-f0-9]{64}$/.test(sha256);return {available,channel:TRANSACTION_CHANNEL,currentVersion:current,warning:!!blocked,message:blocked?(blockedFailure?failureMessage(failed):recoveryMessage()):"",version:available?target:current,downloadUrl:available?downloadUrl:"",sha256:available?sha256:"",size:available?size:null,delta:available?chooseDelta(m.deltas,current,target,size):null};}catch(e){log("ERREUR",e.message);return {available:false,currentVersion:current,temporary:true};}}
function sha256(file){return new Promise((resolve,reject)=>{const h=crypto.createHash("sha256");fs.createReadStream(file).on("data",x=>h.update(x)).on("error",reject).on("end",()=>resolve(h.digest("hex")));});}
async function download(url,target,options={}){
 const res=await response(url,60000,0,!!options.trusted);let n=0,total=Number(res.headers["content-length"]||0)||null;const limit=Number.isSafeInteger(options.expectedSize)&&options.expectedSize>0?options.expectedSize:1073741824;if(total!==null&&total>limit){res.destroy();throw new Error("Package plus volumineux que la taille autorisee.");}
 res.on("data",chunk=>{n+=chunk.length;if(n>limit){res.destroy(new Error("Package plus volumineux que la taille autorisee."));return;}report(options,{stage:options.downloadLabel||"Téléchargement du package complet",downloaded:n,total});});
 try{await require("stream/promises").pipeline(res,fs.createWriteStream(target));if(total!==null&&n!==total)throw new Error("Téléchargement incomplet.");}
 catch(error){try{fs.unlinkSync(target);}catch{}throw error;}
}
function lockActive(file){if(!fs.existsSync(file))return false;return !operationLock.removeIfOrphaned(file);}
function recoveryState(){
 try{
  const state=rt.parseJson(fs.readFileSync(rt.dataPath("update-recovery.json"),"utf8"));
  return state&&typeof state==="object"&&!Array.isArray(state)&&typeof state.stage==="string"&&state.stage.trim()?state:{stage:"manual-required"};
 }catch(error){return error?.code==="ENOENT"?null:{stage:"manual-required"};}
}
function recoveryPending(){const state=recoveryState();return !!state&&!["completed","recovered","failed-before-replace"].includes(state.stage);}
function failedState(){
 try{
  const state=rt.parseJson(fs.readFileSync(rt.dataPath("update-failed.json"),"utf8"));
  return state&&typeof state==="object"&&!Array.isArray(state)&&state.stage==="failed-before-replace"&&validVersion(state.expectedVersion)&&typeof state.errorCode==="string"&&state.errorCode.trim()?state:{invalid:true};
 }catch(error){return error?.code==="ENOENT"?null:{invalid:true};}
}
function failureMessage(state){if(state.invalid===true)return "Journal de mise à jour illisible. Version actuelle conservée. Vérification manuelle requise.";const reasons={FULL_FALLBACK_FAILED:"Téléchargement de secours impossible",DISK_SPACE:"Espace disque insuffisant",HEALTH_FAILED:"Demarrage non confirme",HEALTH_TIMEOUT:"Demarrage trop lent",PACKAGE_INTEGRITY:"Package endommage",PACKAGE_INCOMPLETE:"Package incomplet",VERSION_MISMATCH:"Version incompatible",LEGACY_LOCAL_DATA:"Donnees locales a sauvegarder",PACKAGE_PATH_TOO_LONG:"Chemin Windows trop long"};return (reasons[state.errorCode]||"Controle de mise a jour echoue")+". Version actuelle conservee. Nouvelle tentative automatique suspendue.";}
function recoveryMessage(){const state=recoveryState();return recoveryPending()?"Mise a jour interrompue : restauration manuelle requise. Ne supprimez aucun dossier de sauvegarde.":state&&state.stage==="recovered"?"La mise a jour precedente a echoue. Ancienne version restauree ; nouvelle tentative automatique suspendue.":"";}
function updateInProgress(){return lockActive(rt.dataPath("update.lock"));}
function ensureSyncIdle(){
 const sync=rt.dataPath("sync.lock");
 // Explicit worker lease check even when the parent lock is missing. The
 // integrated operation-lock also enforces this, and never removes a live worker.
 // A predecessor without workerActive can only fail closed on presence.
 if(typeof operationLock.workerActive==="function"?operationLock.workerActive(sync):fs.existsSync(rt.dataPath("sync-worker.lock")))throw new Error("Une synchronisation est toujours en cours (traitement en arrière-plan).");
 operationLock.ensureAvailable(sync,"sync");
}
function acquireLock(file){operationLock.ensureAvailable(file,"update");return operationLock.create(file,"update");}
function winQuote(value){const s=String(value);return '"'+s.replace(/(\\*)"/g,'$1$1\\"').replace(/(\\*)$/,'$1$1')+'"';}
function launchUpdater(packageFile,lockFile,expected,expectedSha,expectedSize,options={}){
 const temp=fs.mkdtempSync(path.join(os.tmpdir(),"assistant-planning-updater-")),script=path.join(temp,"updater.ps1"),handoff=path.join(temp,"handoff.cmdline");
 fs.copyFileSync(path.join(__dirname,"update-helper.ps1"),script);fs.copyFileSync(path.join(__dirname,"recover-update.ps1"),path.join(temp,"recover-update.ps1"));if(options.deltaStage||options.deltaMode)fs.copyFileSync(path.join(__dirname,"delta-stage.ps1"),path.join(temp,"delta-stage.ps1"));
 const ps=path.join(process.env.SystemRoot||"C:\\Windows","System32","WindowsPowerShell","v1.0","powershell.exe");
 const installedLauncher=path.join(__dirname,"AssistantPlanning-UpdateLauncher.exe");
 if(!fs.existsSync(installedLauncher))throw new Error("Lanceur de mise à jour absent.");
 let launcher=installedLauncher,launchArgs=[handoff];
 if(options.interactive===true){
  const pid=String(process.env.SDIS_ASSISTANT_UI_PID||""),ticks=String(process.env.SDIS_ASSISTANT_UI_START_TICKS||"");
  if(!/^\d+$/.test(pid)||Number(pid)<=0||!/^\d{15,20}$/.test(ticks)||path.resolve(process.env.SDIS_ASSISTANT_EXE||".").toLowerCase()!==path.resolve(__dirname,"SDIS-Collegues.exe").toLowerCase())throw new Error("Fenêtre de mise à jour non identifiée.");
  launcher=path.join(temp,"AssistantPlanning-UpdateLauncher.exe");fs.copyFileSync(installedLauncher,launcher);
  const descriptor=path.join(temp,"presentation.json");
  fs.writeFileSync(descriptor,JSON.stringify({token:crypto.randomBytes(16).toString("hex"),installRoot:__dirname,dataRoot:rt.dataDir,version:expected,createdAt:new Date().toISOString(),parentPid:pid,parentStartTicks:ticks}),{encoding:"utf8",flag:"wx"});
  launchArgs.push(descriptor);
 }
 const args=["-NoProfile","-NonInteractive","-ExecutionPolicy","Bypass","-File",script,"-Package",packageFile,"-InstallRoot",__dirname,"-Exe",path.join(__dirname,"SDIS-Collegues.exe"),"-UpdateLock",lockFile,"-ExpectedVersion",expected,"-TempRoot",temp,"-ExpectedSha256",expectedSha,"-ExpectedSize",String(expectedSize)];if(options.deltaStage)args.push("-PreparedStage",options.deltaStage,"-DeltaFromVersion",options.deltaFromVersion);else if(options.deltaMode)args.push("-DeltaFromVersion",options.deltaFromVersion,"-FullPackageUrl",options.fullPackageUrl,"-FullPackageSha256",options.fullPackageSha256,"-FullPackageSize",String(options.fullPackageSize));
 fs.writeFileSync(handoff,[ps,...args].map(winQuote).join(" "),"utf8");
 const worker=spawn(launcher,launchArgs,{cwd:temp,windowsHide:true,stdio:"ignore"});
 if(!worker.pid)throw new Error("Le lanceur de mise à jour n'a pas démarré.");
 let helperPid=0,code="";
 for(let i=0;i<100;i++){
  try{helperPid=Number(fs.readFileSync(handoff+".pid","utf8"))||0;}catch{}
  try{code=fs.readFileSync(handoff+".error","utf8").trim();}catch{}
  if(helperPid||code)break;Atomics.wait(new Int32Array(new SharedArrayBuffer(4)),0,0,50);
 }
 if(!helperPid)throw new Error(code==="PRESENTATION"?"La fenêtre de suivi n'a pas pu démarrer. Aucune mise à jour appliquée.":"Le helper de mise à jour n'a pas démarré"+(code?" (Windows "+code+")":"")+".");
 fs.writeFileSync(lockFile,JSON.stringify({pid:helperPid,date:new Date().toISOString(),type:"update"}),"utf8");
 worker.once("error",error=>{try{const own=operationLock.read(lockFile);if(own&&own.pid===helperPid)fs.unlinkSync(lockFile);}catch{}log("ERREUR",error.message);});worker.unref();
}
async function preparePackage(info,temp,options={},materialize=stageDelta,current=version(),deferMaterialization=false){const pkg=path.join(temp,"AssistantPlanning-app.zip");let actual,selected=pkg,usedDelta=false,deltaStage="";
 const delta=chooseDelta([info.delta],current,info.version,info.size);
 if(delta){
  const deltaFile=path.join(temp,"AssistantPlanning-delta-"+delta.fromVersion+".zip"),stage=path.join(temp,"prepared-stage");
  try{
   report(options,{stage:"Téléchargement des fichiers modifiés",percent:0});
   actual=await verifiedDownload(delta.url,deltaFile,delta.sha256,delta.size,{...options,downloadLabel:"Téléchargement des fichiers modifiés"});
   if(!deferMaterialization){
    report(options,{stage:"Reconstruction et contrôle de la version complète",downloaded:undefined,total:undefined,percent:0});
    await materialize(deltaFile,stage,info,delta,options);deltaStage=stage;
   }
   selected=deltaFile;usedDelta=true;
  }catch(error){
   // Fall back before handoff only, after the materializer has closed.
   if(path.dirname(stage)!==temp)throw error;
   try{fs.rmSync(stage,{recursive:true,force:true});}catch{}
   try{fs.unlinkSync(deltaFile);}catch{}
   report(options,{stage:"Téléchargement complet nécessaire",downloaded:undefined,total:undefined,percent:0});
   log("AVERTISSEMENT","Delta non validé, téléchargement complet.");
  }
 }
 if(!usedDelta)actual=await verifiedDownload(info.downloadUrl,pkg,info.sha256,info.size,options);
 return {actual,selected,usedDelta,deltaStage,delta,deltaMode:usedDelta&&deferMaterialization};}
async function install(info,options={}){if(!info)info=await check();if(!info.available)throw new Error(info.temporary?"Mise à jour indisponible":"Aucune mise à jour disponible.");const lock=rt.dataPath("update.lock");let guard,temp="",handedOff=false,progressStarted=false;try{guard=acquireLock(lock);ensureSyncIdle();if(!validVersion(version()))throw new Error("Version installée non identifiée. Vérification manuelle requise.");const recovery=rt.dataPath("update-recovery.json");if(recoveryPending())throw new Error(recoveryMessage());const previous=recoveryState(),failed=failedState();if(failed&&(failed.invalid===true||String(failed.expectedVersion)===String(info.version)))throw new Error(failureMessage(failed));if(previous&&previous.stage==="recovered"&&String(previous.expectedVersion)===String(info.version))throw new Error("Nouvelle tentative suspendue apres restauration.");if(info.channel!==TRANSACTION_CHANNEL||!/^\d+\.\d+\.\d+$/.test(String(info.version))||compare(info.version,version())<=0||info.downloadUrl!==packageUrl(info.version)||!/^[a-f0-9]{64}$/i.test(String(info.sha256))||!Number.isSafeInteger(info.size)||info.size<=0||info.size>1073741824)throw new Error("Manifest transactionnel incompatible.");progressState={};temp=fs.mkdtempSync(path.join(os.tmpdir(),"assistant-planning-download-"));const pkg=path.join(temp,"AssistantPlanning-app.zip");progressStarted=true;report(options,{stage:"Nouvelle version détectée",version:info.version,currentVersion:info.currentVersion});if(info.size&&typeof fs.statfsSync==="function"){let disk;try{disk=fs.statfsSync(temp);}catch{}if(disk&&Number(disk.bavail)*Number(disk.bsize)<info.size+8388608)throw new Error("Espace disque insuffisant pour telecharger la mise a jour.");}const {actual,selected,usedDelta,deltaStage,delta,deltaMode}=await preparePackage(info,temp,options,stageDelta,version(),true);report(options,{stage:"Vérification du téléchargement",downloaded:undefined,total:undefined});log("OK","SHA-256 valide pour "+info.version);report(options,{stage:"SHA-256 valide",percent:100});report(options,{stage:"Préparation de la mise à jour",percent:0});ensureSyncIdle();launchUpdater(selected,lock,info.version,actual,fs.statSync(selected).size,{...options,deltaStage,deltaMode,deltaFromVersion:usedDelta?delta.fromVersion:"",fullPackageUrl:info.downloadUrl,fullPackageSha256:info.sha256,fullPackageSize:info.size});handedOff=true;log("OK","updater temporaire lancé");setTimeout(()=>process.exit(0),250);return {ok:true,started:true,usedDelta};}catch(e){
 let owned=false;
 if(guard){try{operationLock.assertOwned(lock,guard,"update");owned=true;}catch{}
  // Only the operation that has actually begun may publish a failure.
  // Never overwrite the progress owned by another updater.
  if(owned&&progressStarted)report(options,{stage:"Mise à jour interrompue",error:e.message});
  try{fs.closeSync(guard.fd);}catch{}if(owned)operationLock.release(lock,guard);guard=undefined;
 }
 log("ERREUR",e.message);throw e;
}finally{try{if(guard)fs.closeSync(guard.fd);}catch{}if(temp&&!handedOff){try{fs.rmSync(temp,{recursive:true,force:true});}catch{}}}}
module.exports={version,check,install,compare,sha256,fetchJson,download,updateInProgress,recoveryPending,recoveryMessage,TRANSACTION_CHANNEL_URL,TRANSACTION_CHANNEL,chooseDelta,deltaUrl,preparePackage};
