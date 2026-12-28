"use strict";
const test=require("node:test"),assert=require("node:assert/strict"),{safeMessage}=require("../diagnostic-report");
test("synthetic OAuth and cookie values never enter user reports",()=>{
 for(const s of ['Bearer SYNTHETIC_ABC','{"access_token":"SYNTHETIC_ABC"}','password = "SYNTHETIC_ABC value"','https://example.test/?code=SYNTHETIC_ABC&state=state&x=1','Cookie: a=1; b=SYNTHETIC_ABC','api_key=SYNTHETIC_ABC'])assert.ok(!safeMessage(s).includes("SYNTHETIC_ABC"),s);
 assert.match(safeMessage("HTTP 403 service indisponible"),/HTTP 403/);
});
