"use strict";
const fs=require("fs"),path=require("path"),Module=require("module");
const root=path.resolve(__dirname,"../.."),rt=require(path.join(root,"runtime-config"));
if(!process.env.SDIS_COLLEAGUES_TEST_DIR||!path.resolve(process.env.SDIS_COLLEAGUES_TEST_DIR).startsWith(root+path.sep))throw new Error("Isolation required");
rt.initialize();rt.config=()=>({agentId:"p1",syncMode:"dendreo-only",profileConfigured:true,dendreoUrl:"https://formation.pompiers-14.org/formateurs/42/agenda",reposCompensatoire:false,monthlyPlanningStatus:JSON.parse(fs.readFileSync(rt.dataPath("snapshot.json"),"utf8")).monthlyPlanningStatus===true});rt.prepare=()=>{};
const file=rt.dataPath("fake-dendreo.json"),read=()=>JSON.parse(fs.readFileSync(file,"utf8")),write=v=>fs.writeFileSync(file,JSON.stringify(v)),call=k=>fs.appendFileSync(rt.dataPath("dendreo-actions"),k+"\n");
const page={url:()=>rt.config().dendreoUrl,waitForFunction:async()=>{},evaluate:async(fn,args)=>{
 if(args.from){fs.appendFileSync(rt.dataPath("dendreo-reads"),args.from+" "+args.end+"\n");if(process.env.FAKE_DENDREO_FAULT==="parent-lock-lost"){const lock=rt.dataPath("sync.lock"),m=JSON.parse(fs.readFileSync(lock,"utf8"));m.nonce="fixture-other-owner";fs.writeFileSync(lock,JSON.stringify(m));}if(process.env.FAKE_DENDREO_FAULT==="lock-lost"){const lock=rt.dataPath(".dendreo-write.lock"),m=JSON.parse(fs.readFileSync(lock,"utf8"));m.nonce="fixture-other-owner";fs.writeFileSync(lock,JSON.stringify(m));}return read();}
 if(args.reason){
  call("create "+args.start);if(process.env.FAKE_DENDREO_FAULT==="create")throw new Error("offline");
  if(process.env.FAKE_DENDREO_FAULT==="conflict")throw new Error("HTTP 403 creneau existant");
  const rows=read();if(process.env.FAKE_DENDREO_FAULT==="neighbor-moved")for(const item of rows){if(item.id==="neighbor"){item.start=args.start+"T11:00:00";item.end=args.start+"T12:00:00";}}rows.push({id:"100000000777",start:args.start+"T"+args.startTime+":00",end:args.end+"T"+args.endTime+":00",title:args.reason,isIndispo:true});write(rows);if(process.env.FAKE_DENDREO_FAULT==="crash-after-create"){fs.writeFileSync(rt.dataPath("accepted-before-crash"),String(process.pid));process.kill(process.pid,"SIGKILL");}return;
 }
 if(args.title&&args.slot&&args.item){call("update "+args.item.id);const rows=read();const current=rows.find(e=>e.id===args.item.id);if(!current)throw Error("missing original event");current.title=args.title;write(rows);return;}
 if(args.item){call("verify "+args.item.id);return rt.config().dendreoUrl.replace("/agenda","/events/")+args.item.indispoId;}
 if(args.url){const id="100000000"+args.url.split("/").at(-1);call("delete "+id);write(read().filter(e=>e.id!==id));if(process.env.FAKE_DENDREO_FAULT==="crash-after-delete"){fs.writeFileSync(rt.dataPath("accepted-delete-before-crash"),String(process.pid));process.kill(process.pid,"SIGKILL");}return;}
 throw new Error("Unexpected browser action");
}};
const load=Module._load;
Module._load=function(name,parent,isMain){if(name==="googleapis")return {};if(name==="./browser-client")return {connect:async()=>({pages:async()=>[page],disconnect:async()=>{}})};return load.call(this,name,parent,isMain);};
