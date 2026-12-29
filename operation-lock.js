"use strict";
const fs=require("fs"),path=require("path"),crypto=require("crypto"); const issued=new WeakSet();
const WORKER_NAME="sync-worker.lock";
function read(file){try{return JSON.parse(fs.readFileSync(file,"utf8"));}catch{return null;}}
function alive(pid){const n=Number(pid);if(!Number.isInteger(n)||n<=0)return false;try{process.kill(n,0);return true;}catch(error){return error.code==="EPERM";}}
function existsConservative(file){try{return Boolean(fs.lstatSync(file));}catch(e){if(e.code==="ENOENT")return false;return true;}}
function regular(file){try{const s=fs.lstatSync(file);return s.isFile()&&!s.isSymbolicLink();}catch{return false;}}
function validMeta(meta,type){return !!meta&&Number.isInteger(meta.pid)&&meta.pid>0&&meta.type===type&&typeof meta.date==="string"&&Number.isFinite(Date.parse(meta.date))&&typeof meta.nonce==="string"&&/^[a-f0-9]{48}$/i.test(meta.nonce);}
function isSync(file){return path.basename(file).toLowerCase()==="sync.lock";}
function workerActive(syncFile){
 const file=path.join(path.dirname(syncFile),WORKER_NAME);
 if(!existsConservative(file))return false;
 if(!regular(file))return true;
 const meta=read(file);
 return !validMeta(meta,"sync-worker")||alive(meta.pid);
}
function removeIfOrphaned(file){
 if(isSync(file)&&workerActive(file))return false;
 const candidate=regular(file)?read(file):null;
 if(!candidate||!Number.isInteger(candidate.pid)||candidate.pid<=0||alive(candidate.pid))return false;
 if(path.basename(file).toLowerCase()===WORKER_NAME&&!validMeta(candidate,"sync-worker"))return false;
 // Serialize orphan removal so two recovering processes never unlink a newly created lock.
 // An interrupted reaper is conservatively refused rather than deleting an unproven owner.
 const claim=file+".reap";let fd;
 try{fd=fs.openSync(claim,"wx");}catch{return false;}
 try{
  if(isSync(file)&&workerActive(file))return false;
  const meta=regular(file)?read(file):null;
  if(!meta||!Number.isInteger(meta.pid)||meta.pid<=0||alive(meta.pid))return false;
  // A malformed worker is never automatically removed, by any claimant.
  if(path.basename(file).toLowerCase()===WORKER_NAME&&!validMeta(meta,"sync-worker"))return false;
  try{fs.unlinkSync(file);return true;}catch(e){return e.code==="ENOENT";}
 }finally{try{fs.closeSync(fd);}catch{}try{fs.unlinkSync(claim);}catch{}}
}
function busyMessage(file,type){const meta=read(file);return type==="update"?"Une mise \u00e0 jour est d\u00e9j\u00e0 en cours.":meta?.type==="status"?"Une v\u00e9rification des connexions est toujours en cours. R\u00e9essayez dans quelques instants.":meta?.type==="settings"?"Une connexion ou une modification des param\u00e8tres est d\u00e9j\u00e0 en cours.":"Une synchronisation est d\u00e9j\u00e0 en cours.";}
function activeError(file,type){const error=new Error(busyMessage(file,type));error.code="LOCK_ACTIVE";return error;}
function checkWorker(file,type){if(isSync(file)&&workerActive(file))throw activeError(file,type);}
function create(file,type,options={}){
 fs.mkdirSync(path.dirname(file),{recursive:true});checkWorker(file,type);
 if(existsConservative(file))removeIfOrphaned(file);checkWorker(file,type);
 if(existsConservative(file+".reap"))throw activeError(file,type);
 let fd;try{fd=fs.openSync(file,"wx");}catch(error){if(error.code==="EEXIST")error.code="LOCK_ACTIVE";throw error;}
 const meta=Object.freeze({pid:process.pid,date:new Date().toISOString(),type,nonce:crypto.randomBytes(24).toString("hex")});
 try{fs.writeFileSync(fd,JSON.stringify(meta),"utf8");const guard=Object.freeze({fd,meta,file:path.resolve(file)});issued.add(guard);return guard;}
 catch(error){try{fs.closeSync(fd);}catch{}try{fs.unlinkSync(file);}catch{}throw error;}
}
function ensureAvailable(file,type){checkWorker(file,type);if(existsConservative(file+".reap"))throw activeError(file,type);if(!existsConservative(file))return true;if(removeIfOrphaned(file)){checkWorker(file,type);return true;}throw new Error(busyMessage(file,type));}
function assertOwned(file,guard,type){const m=read(file);if(!guard||!issued.has(guard)||guard.file!==path.resolve(file)||guard.meta.pid!==process.pid||guard.meta.type!==type||!m||m.pid!==process.pid||m.type!==type||m.nonce!==guard.meta.nonce||m.date!==guard.meta.date)throw new Error(busyMessage(file,type));return true;}
function release(file,guard){if(isSync(file)&&workerActive(file))return false;if(guard){try{assertOwned(file,guard,guard.meta.type);}catch{return false;}issued.delete(guard);}try{fs.unlinkSync(file);return true;}catch(e){return e.code==="ENOENT";}}
let childGuard=null;
function requiresParent(){return process.env.SDIS_PARENT_SYNC_REQUIRED==="1"||Boolean(process.env.SDIS_PARENT_SYNC_GUARD);}
function parentLost(){return new Error("Synchronisation interrompue : autorisation du processus parent non confirmee.");}
function assertParentRun(){
 if(!requiresParent())return true;let expected;try{expected=JSON.parse(process.env.SDIS_PARENT_SYNC_GUARD||"");}catch{throw parentLost();}
 const rt=require("./runtime-config"),file=rt.dataPath("sync.lock"),m=regular(file)?read(file):null;
 if(!validMeta(expected,"sync")||process.ppid!==expected.pid||!alive(expected.pid)||!m||m.type!==expected.type||m.pid!==expected.pid||m.date!==expected.date||m.nonce!==expected.nonce)throw parentLost();
 return true;
}
function assertParentMutation(){
 if(!requiresParent())return true;
 assertParentRun();
 const file=require("./runtime-config").dataPath(WORKER_NAME);
 assertOwned(file,childGuard,"sync-worker");
 return assertParentRun();
}
function beginParentWorker(){
 if(!requiresParent()||childGuard)return;
 assertParentRun();const file=require("./runtime-config").dataPath(WORKER_NAME),guard=create(file,"sync-worker");childGuard=guard;
 const finish=()=>{try{fs.closeSync(guard.fd);}catch{}release(file,guard);if(childGuard===guard)childGuard=null;};
 try{assertParentMutation();}catch(e){finish();throw e;}
 process.once("exit",finish);
}
module.exports={read,alive,removeIfOrphaned,create,ensureAvailable,assertOwned,busyMessage,release,workerActive,assertParentRun,assertParentMutation};
// The runner explicitly preloads this module in every child. Retain the lease for
// the complete process lifetime, including in-flight remote requests and errors.
if(requiresParent())beginParentWorker();
