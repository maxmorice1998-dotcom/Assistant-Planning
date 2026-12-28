"use strict";
const {AGATT_URL:target,TRUSTED_AGATT_HOSTS}=require("./planning-safety");
function trusted(value) {
  try { const u=new URL(value); return u.protocol==="https:"&&TRUSTED_AGATT_HOSTS.includes(u.hostname); }
  catch { return false; }
}
async function ensureAgattPage(browser) {
  const pages=await browser.pages();
  const existing=pages.find(page=>trusted(page.url()));
  if(existing) return {page:existing,created:false};
  const page=pages.find(p=>p.url()==="about:blank"||!p.url())||await browser.newPage();
  return {page,created:true};
}
async function goToRoster(page) {
  await page.goto(target,{waitUntil:"domcontentloaded",timeout:30000});
  return trusted(page.url());
}
module.exports={target,trusted,ensureAgattPage,goToRoster};
