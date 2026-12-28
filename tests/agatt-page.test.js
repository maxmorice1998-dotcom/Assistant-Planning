"use strict";
const test=require("node:test");
const assert=require("node:assert/strict");
const {ensureAgattPage,goToRoster,target}=require("../agatt-page");
test("réutilise l'onglet AGATT ou la connexion SDIS sans le remplacer",async()=>{
  const page={url:()=>"https://auth.sdis14.fr/"};
  assert.deepEqual(await ensureAgattPage({pages:async()=>[page]}),{page,created:false});
});
test("réutilise un onglet vide et n'envoie que vers le planning attendu",async()=>{
  let url="";
  const page={url:()=>url,goto:async next=>{url=next}};
  assert.deepEqual(await ensureAgattPage({pages:async()=>[page]}),{page,created:true});
  assert.equal(await goToRoster(page),true);
  assert.equal(url,target);
});
test("ne remplace pas un onglet étranger et refuse une redirection externe",async()=>{
  const other={url:()=>"https://example.test/"};
  const page={url:()=>"https://example.test/",goto:async()=>{}};
  assert.deepEqual(await ensureAgattPage({pages:async()=>[other],newPage:async()=>page}),{page,created:true});
  assert.equal(await goToRoster(page),false);
});
