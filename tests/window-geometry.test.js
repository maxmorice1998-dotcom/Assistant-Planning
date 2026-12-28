"use strict";
const test=require("node:test"),assert=require("node:assert/strict"),{normalizeWindowBounds,windowArguments,clampWindowBounds}=require("../browser-manager");
for(const scale of [1,1.25,1.5,2])for(const work of [{x:0,y:0,width:1920,height:1100},{x:-1280,y:-800,width:1280,height:760},{x:1200,y:100,width:800,height:550}]){
 test("physical clamp at "+scale+" for "+JSON.stringify(work),()=>{
  const desired={x:work.x+work.width-30,y:work.y+work.height-30,width:1600,height:1150,scale,work};
  const b=clampWindowBounds(desired);
  assert.ok(b.x>=work.x&&b.y>=work.y&&b.x+b.width<=work.x+work.width&&b.y+b.height<=work.y+work.height);
  assert.deepEqual(windowArguments(desired).at(1),"--window-size="+Math.floor(b.width/scale)+","+Math.floor(b.height/scale));
 });
}
test("invalid inputs cannot inject window commands or exceed the bounded coordinate range",()=>{
 const b=normalizeWindowBounds({x:"--foo",y:1e99,width:-10,height:1e20,scale:Infinity});
 assert.equal(b.x,0); assert.equal(b.y,32768);assert.equal(b.width,1);assert.equal(b.height,32768);assert.equal(b.scale,4);
});
