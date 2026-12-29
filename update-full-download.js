"use strict";
// Standalone worker for a full fallback BEFORE any replacement. No runtime
// config, credentials, calendar, mail, or user profile is ever loaded.
const fs=require("fs"),path=require("path"),https=require("https"),crypto=require("crypto"),{pipeline}=require("stream/promises"),{Transform}=require("stream");
const github="https://github.com/maxmorice1998-dotcom/Assistant-Planning/releases/download/";
function expectedUrl(version){if(!/^\d+\.\d+\.\d+$/.test(version))throw new Error("VERSION");return github+"v"+version+"-transactional/AssistantPlanning-app.zip";}
function trustedAddress(value){
 const url=new URL(value),host=url.hostname.toLowerCase();
 if(url.protocol!=="https:"||url.username||url.password||(url.port&&url.port!=="443")||!(host==="github.com"&&url.pathname.startsWith("/maxmorice1998-dotcom/Assistant-Planning/releases/download/")||["objects.githubusercontent.com","release-assets.githubusercontent.com","github-releases.githubusercontent.com"].includes(host)))throw new Error("UNTRUSTED_URL");
 return url;
}
function request(url,redirects=0,get=https.get){
 return new Promise((resolve,reject)=>{
  let address;try{address=trustedAddress(url);}catch(error){reject(error);return;}
  const req=get(address,{timeout:60000,headers:{"User-Agent":"Assistant-Planning-Updater"}},res=>{
   if([301,302,303,307,308].includes(res.statusCode)){
    res.resume();if(!res.headers.location||redirects>=8){reject(new Error("REDIRECT"));return;}
    let next;try{next=new URL(res.headers.location,address).href;}catch(error){reject(error);return;}
    request(next,redirects+1,get).then(resolve,reject);return;
   }
   if(res.statusCode!==200){res.resume();reject(new Error("HTTP_"+res.statusCode));return;}
   resolve(res);
  });
  req.on("timeout",()=>req.destroy(new Error("NETWORK_TIMEOUT"))).on("error",reject);
 });
}
async function downloadFull({version,url,sha,size,destination},get=https.get,progress=()=>{}){
 if(url!==expectedUrl(version)||!/^[a-f0-9]{64}$/i.test(sha)||!Number.isSafeInteger(size)||size<=0||size>1073741824)throw new Error("MANIFEST");
 const dest=path.resolve(destination),parent=path.dirname(dest);
 if(dest!==path.join(parent,"AssistantPlanning-app.zip")||!path.basename(parent).startsWith("assistant-planning-download-"))throw new Error("DESTINATION");
 // Refuse existing entries or reparse/symlink parents. The temp directory was
 // created by the original update client and is not user data.
 const info=fs.lstatSync(parent);if(!info.isDirectory()||info.isSymbolicLink()||fs.existsSync(dest))throw new Error("DESTINATION");
 let own=false;
 try{
  const response=await request(url,0,get);let bytes=0,last=-1;const hash=crypto.createHash("sha256");
  const contentLength=Number(response.headers["content-length"]||0);
  if(contentLength&&contentLength!==size){response.destroy();throw new Error("SIZE");}
  const verifier=new Transform({transform(chunk,encoding,callback){
   bytes+=chunk.length;if(bytes>size){callback(new Error("SIZE"));return;}
   hash.update(chunk);const pct=Math.floor(bytes*100/size);if(pct>last){last=pct;try{progress(pct);}catch{}}
   callback(null,chunk);
  }});
  // Create-new is atomic; the stream owns and closes its handle on both paths.
  const output=fs.createWriteStream(dest,{flags:"wx"});
  output.once("open",()=>{own=true;});
  await pipeline(response,verifier,output);
  if(bytes!==size||hash.digest("hex")!==sha.toLowerCase())throw new Error("INTEGRITY");
  const durable=await fs.promises.open(dest,"r+");try{await durable.sync();}finally{await durable.close();}
  own=false;return {bytes};
 }catch(error){if(own){try{fs.unlinkSync(dest);}catch{}}throw error;}
}
if(require.main===module){
 const [version,url,sha,rawSize,destination]=process.argv.slice(2);
 if(process.argv.length!==7){console.error("MANIFEST");process.exitCode=2;}
 else downloadFull({version,url,sha,size:Number(rawSize),destination},https.get,p=>console.log("AP_FULL_PROGRESS "+p))
  .then(()=>console.log("AP_FULL_DOWNLOAD_OK"),()=>{console.error("AP_FULL_DOWNLOAD_FAILED");process.exitCode=1;});
}
module.exports={downloadFull,expectedUrl,trustedAddress};
