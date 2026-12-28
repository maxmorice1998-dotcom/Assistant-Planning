"use strict";
// Legacy Gmail diagnostics intentionally disabled: no consent-based transport existed.
// Do not initialize Gmail, inspect old pending archives or delete local files.
async function main(){return {sent:false,disabled:true};}
if(require.main===module)main().catch(()=>{});
else module.exports={main};