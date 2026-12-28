"use strict";
const test=require("node:test");
const assert=require("node:assert/strict");
const {reconnect,isLogin}=require("../dendreo-reconnect");

function fixture({challenge=false, succeeds=true, host="formation.pompiers-14.org"}={}) {
  let url="https://"+host+"/login/formateur", sent=0, read=0, record={};
  const field={click:async()=>{},type:async()=>{}};
  const form={$:async selector=>selector.startsWith("button") ? {click:async()=>{
    sent++;
    if(succeeds)url="https://"+host+"/formateurs/1/agenda";
  }} : field};
  const page={url:()=>url,goto:async()=>{}, keyboard:{press:async()=>{}}, waitForNavigation:async()=>{},
    $:async selector=>selector.startsWith("form")?form:challenge?{}:null};
  const rt={hasSecret:()=>true,secret:()=>{read++;return '{"username":"test@example.test","password":"fixture"}';},
    readJson:()=>record,writeJson:(_,value)=>{record=value;}};
  return {tryLogin:(reason="login_page",now=2_000_000)=>reconnect({browser:{pages:async()=>[page],newPage:async()=>page},rt,reason,now,checkConnected:async()=>succeeds}),
    counts:()=>[sent,read],state:()=>record};
}

test("reconnecte et confirme une session Dendreo avant de signaler le succès",async()=>{
  const f=fixture();
  assert.equal(await f.tryLogin(),true);
  assert.equal(f.state().pending,false);
  assert.equal(await f.tryLogin(),false);
  assert.deepEqual(f.counts(),[1,1]);
});
test("pas de nouvelle tentative après refus ou état incertain",async()=>{
  const f=fixture({succeeds:false});
  assert.equal(await f.tryLogin(),false);
  assert.equal(f.state().pending,true);
  assert.equal(await f.tryLogin("login_page",10_000_000),false);
  assert.deepEqual(f.counts(),[1,1]);
});
test("pas d'identifiants envoyés sur une page tierce ou un défi",async()=>{
  for(const opt of [{challenge:true},{host:"example.test"}]){
    const f=fixture(opt);
    await f.tryLogin();
    assert.deepEqual(f.counts(),[0,0]);
  }
  assert.equal(isLogin("https://formation.pompiers-14.org.example.test/login"),false);
});
test("pas de connexion forcée sur un incident temporaire",async()=>{
  const f=fixture();
  assert.equal(await f.tryLogin("temporary_error"),false);
  assert.deepEqual(f.counts(),[0,0]);
});
