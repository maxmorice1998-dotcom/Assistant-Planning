"use strict";
const test=require("node:test"),assert=require("node:assert/strict"),{listAllEvents}=require("../sdis-utils");
test("Google read failure or malformed page is never accepted as an empty calendar",async()=>{
 for(const page of [{}, {data:{}},{data:{items:null}},{data:{items:{}}}]){
  await assert.rejects(listAllEvents({events:{list:async()=>page}},{}),/Lecture Google invalide/);
 }
});
test("Google repeated pagination fails before mutation",async()=>{
 let reads=0;await assert.rejects(listAllEvents({events:{list:async()=>{reads++;return {data:{items:[],nextPageToken:"loop"}};}}},{}),/Pagination Google/);assert.equal(reads,2);
});
