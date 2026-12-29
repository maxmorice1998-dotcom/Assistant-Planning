"use strict";
const BASE = "https://formation.pompiers-14.org";
const LOGIN = BASE + "/login/formateur";
const eligible = new Set(["login_page","api_login_page","dendreo_page_missing","agenda_missing"]);
const stateName = "dendreo-reconnexion-attempt.json";

function isLogin(url) {
  try { const u=new URL(url); return !u.username && !u.password && u.origin===BASE && /^\/login(?:\/formateur)?\/?$/.test(u.pathname); }
  catch { return false; }
}

async function reconnect({browser, rt, reason, now=Date.now(), checkConnected}) {
  if (!eligible.has(reason) || !rt.hasSecret("dendreo-login")) return false;
  const last = rt.readJson(stateName, {});
  // If a submission failed or was interrupted, require a new explicit setup.
  if (last.pending === true || (Number.isFinite(last.at) && now-last.at < 900000)) return false;
  const pages = await browser.pages();
  const page = pages.find(p=>isLogin(p.url())) || await browser.newPage();
  await page.goto(LOGIN,{waitUntil:"domcontentloaded",timeout:12000});
  if (!isLogin(page.url())) return Boolean(await checkConnected());
  const form = await page.$('form[action="https://formation.pompiers-14.org/login"][method="post" i]');
  if (!form) return false;
  const challenge = await page.$('input[autocomplete="one-time-code"], iframe[src*="captcha" i], [data-sitekey], input[name="otp"]');
  if (challenge) return false;
  const user = await form.$('input[name="email"][autocomplete="username"]');
  const pass = await form.$('input[name="password"][type="password"]');
  const submit = await form.$('button[type="submit"], input[type="submit"]');
  if (!user || !pass || !submit || !isLogin(page.url())) return false;
  const data = JSON.parse(rt.secret("dendreo-login"));
  if (typeof data.username!=="string" || !data.username || typeof data.password!=="string" || !data.password) return false;
  rt.writeJson(stateName, {at:now,pending:true});
  await user.click({clickCount:3});
  await page.keyboard.press("Backspace");
  await user.type(data.username);
  await pass.click({clickCount:3});
  await page.keyboard.press("Backspace");
  await pass.type(data.password);
  if (!isLogin(page.url())) return false;
  const navigation=page.waitForNavigation({waitUntil:"domcontentloaded",timeout:10000}).catch(()=>null);
  await submit.click();
  await navigation;
  const ok=page.url().startsWith(BASE+"/") && !isLogin(page.url()) && Boolean(await checkConnected());
  if (ok) rt.writeJson(stateName,{at:now,pending:false});
  return ok;
}

module.exports = {reconnect,isLogin,stateName};
