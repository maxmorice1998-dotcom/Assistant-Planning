"use strict";
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const root=path.resolve(__dirname,'..');
if(!fs.existsSync(path.join(root,'DEV_ONLY')))throw Error('Isolated checkout required');
const chrome=process.env.AP_TEST_CHROME;
const read=(page)=>page.evaluate(()=>({w:innerWidth,h:innerHeight}));
test('all runtime Puppeteer connections explicitly respect native viewport',()=>{
 for(const name of ['browser-manager.js','ui-backend.js','check-dendreo-alerts.js','cleanup-dendreo-stale.js','ensure-dendreo-browser.js','sync-dendreo.js','sync.js']){
  const text=fs.readFileSync(path.join(root,name),'utf8');const matches=[...text.matchAll(/\.connect\(\{\s*([^}]+)\}/g)].filter(m=>/browserURL/.test(m[1]));assert.ok(matches.length,name);for(const match of matches)assert.match(match[1],/defaultViewport\s*:\s*null/,name);
 }
 assert.match(fs.readFileSync(path.join(root,'browser-client.js'),'utf8'),/defaultViewport\s*:\s*null/);
});
test('real Chromium reproduces old 800x600 and new browser follows native window size', {timeout:30000}, async()=>{
 assert.ok(chrome&&fs.existsSync(chrome));const puppeteer=require('puppeteer');let browser;
 const launch=async()=>{const profile=fs.mkdtempSync(path.join(root,'.viewport-fixture-'));return puppeteer.launch({executablePath:chrome,headless:true,userDataDir:profile,defaultViewport:null,args:['--window-size=1280,900','--disable-background-networking','--no-first-run']});};
 try{
  browser=await launch();let endpoint=browser.wsEndpoint();let page=(await browser.pages())[0];await page.goto('data:text/html,<html><body style="margin:0;background:navy;width:100vw;height:100vh"></body></html>');let original=await read(page);assert.ok(original.w>1000&&original.h>700,JSON.stringify(original));await browser.disconnect();
  browser=await puppeteer.connect({browserWSEndpoint:endpoint});page=(await browser.pages())[0];const old=await read(page);assert.equal(old.w,800);assert.equal(old.h,600);console.log('Old viewport: '+JSON.stringify(old));await browser.close();browser=null;
  browser=await launch();endpoint=browser.wsEndpoint();page=(await browser.pages())[0];await page.goto('data:text/html,<html><body style="margin:0;background:navy;width:100vw;height:100vh"></body></html>');original=await read(page);await browser.disconnect();
  browser=await puppeteer.connect({browserWSEndpoint:endpoint,defaultViewport:null});page=(await browser.pages())[0];const fixed=await read(page);assert.equal(fixed.w,original.w);assert.equal(fixed.h,original.h);console.log('Corrected native viewport: '+JSON.stringify(fixed));
  const cdp=await page.createCDPSession();const info=await cdp.send('Browser.getWindowForTarget');await cdp.send('Browser.setWindowBounds',{windowId:info.windowId,bounds:{width:1100,height:800}});await new Promise(r=>setTimeout(r,200));const resized=await read(page);assert.ok(resized.w>900&&resized.w<fixed.w&&resized.h<fixed.h,JSON.stringify(resized));console.log('After window resize: '+JSON.stringify(resized));await cdp.detach();
 }finally{if(browser)await browser.close().catch(()=>{});}
});