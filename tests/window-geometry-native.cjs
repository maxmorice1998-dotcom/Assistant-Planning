"use strict";
const fs=require("fs"),path=require("path"),cp=require("child_process"),puppeteer=require("puppeteer"),net=require("net");
const root=path.resolve(__dirname,".."),manager=require("../browser-manager");
if(!fs.existsSync(path.join(root,"DEV_ONLY")))throw Error("Isolated checkout only");
const chrome=process.env.AP_FIXTURE_CHROME;if(!chrome||!chrome.startsWith(root+path.sep))throw Error("Fixture browser required");
const ps=path.join(process.env.SystemRoot,"System32","WindowsPowerShell","v1.0","powershell.exe");
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
function measure(pid){
 const script=`$ErrorActionPreference='Stop'
Add-Type @'
using System;using System.Runtime.InteropServices;
public static class GeometryProof {
 [StructLayout(LayoutKind.Sequential)] public struct Rect {public int L,T,R,B;}
 [StructLayout(LayoutKind.Sequential)] public struct MI {public int Size;public Rect Monitor,Work;public int Flags;}
 [DllImport("user32.dll")] public static extern IntPtr SetThreadDpiAwarenessContext(IntPtr context);
 [DllImport("user32.dll")] public static extern bool GetWindowRect(IntPtr h,out Rect r);
 [DllImport("user32.dll")] public static extern IntPtr MonitorFromWindow(IntPtr h,uint flags);
 [DllImport("user32.dll",CharSet=CharSet.Auto)] public static extern bool GetMonitorInfo(IntPtr h,ref MI info);
 [DllImport("user32.dll")] public static extern uint GetDpiForWindow(IntPtr h);
}
'@
[GeometryProof]::SetThreadDpiAwarenessContext([IntPtr](-4))|Out-Null
$h=(Get-Process -Id ${pid}).MainWindowHandle
if($h -eq 0){throw 'No visible fixture window'}
$r=New-Object GeometryProof+Rect
if(![GeometryProof]::GetWindowRect($h,[ref]$r)){throw 'GetWindowRect failed'}
$m=New-Object GeometryProof+MI;$m.Size=[Runtime.InteropServices.Marshal]::SizeOf($m)
if(![GeometryProof]::GetMonitorInfo([GeometryProof]::MonitorFromWindow($h,2),[ref]$m)){throw 'monitor info failed'}
@{x=$r.L;y=$r.T;width=($r.R-$r.L);height=($r.B-$r.T);dpi=[GeometryProof]::GetDpiForWindow($h);work=@{x=$m.Work.L;y=$m.Work.T;width=($m.Work.R-$m.Work.L);height=($m.Work.B-$m.Work.T)}}|ConvertTo-Json -Compress`;
 const r=cp.spawnSync(ps,["-NoProfile","-NonInteractive","-Command",script],{encoding:"utf8",timeout:10000,windowsHide:true});
 if(r.status!==0)throw Error(r.stderr||"Native geometry measurement failed");
 return JSON.parse(r.stdout);
}
async function available(port){return new Promise((resolve,reject)=>{const s=net.connect({host:"127.0.0.1",port});s.on("connect",()=>{s.destroy();reject(Error("Fixture port in use"));});s.on("error",()=>resolve());});}
async function run(){
 let nextPort=Number(process.env.AP_GEOMETRY_PORT||21354);
 for(const scale of (process.env.AP_GEOMETRY_SCALES||"1,1.25,1.5,2").split(",").map(Number)){const port=nextPort++;await available(port);
  const dir=fs.mkdtempSync(path.join(root,".geometry-fixture-"));fs.writeFileSync(path.join(dir,"FIXTURE_ONLY"),"Synthetic browser only");
  const login=path.join(dir,"login.html"),url=require("url").pathToFileURL(login).href;fs.writeFileSync(login,'<html><meta name="viewport" content="width=device-width, initial-scale=1"><h1>Connexion fictive</h1><form><label>Identifiant <input type="email"></label><label>Mot de passe <input type="password"></label><button>Connexion</button></form></html>');const child=cp.spawn(chrome,["--app="+url,"--remote-debugging-address=127.0.0.1","--remote-debugging-port="+port,"--user-data-dir="+dir,"--host-resolver-rules=MAP * ~NOTFOUND","--disable-background-networking","--disable-component-update","--disable-sync","--no-proxy-server","--no-first-run","--force-device-scale-factor="+scale],{stdio:"ignore",windowsHide:false});
  let browser;
  try{
   for(let i=0;i<180;i++){try{browser=await puppeteer.connect({browserURL:"http://127.0.0.1:"+port});break;}catch{await sleep(200);}}
   if(!browser)throw Error("Fixture browser unavailable");
   const page=(await browser.pages())[0];await page.goto(url,{waitUntil:"domcontentloaded"});
   let before;for(let i=0;i<20;i++){try{before=measure(child.pid);break;}catch{await sleep(200);}}
   if(!before)throw Error("No dedicated visible window");
   const w=before.work,desired={x:w.x+w.width-100,y:w.y+w.height-100,width:w.width+500,height:w.height+400,scale,work:w};
   const result=await manager.focusGoogleWindowSoon(dir,desired);
   if(result!==0)throw Error("Native placement returned "+result);
   const after=measure(child.pid);
   if(after.x<w.x||after.y<w.y||after.x+after.width>w.x+w.width||after.y+after.height>w.y+w.height)throw Error("Window overflow: "+JSON.stringify(after));
   const fields=await page.evaluate(()=>[...document.querySelectorAll("input,button")].every(e=>{const r=e.getBoundingClientRect();return r.left>=0&&r.top>=0&&r.right<=innerWidth&&r.bottom<=innerHeight;}));
   if(!fields)throw Error("Synthetic login controls inaccessible");
   console.log(JSON.stringify({scaleForced:scale,actualMonitorDpi:after.dpi,work:w,before,after,fields,result}));
  }finally{if(browser)try{await browser.close();}catch{}if(child.exitCode===null)try{child.kill();}catch{};await sleep(500);}
 }
}
run().catch(e=>{console.error(e);process.exitCode=1;});
