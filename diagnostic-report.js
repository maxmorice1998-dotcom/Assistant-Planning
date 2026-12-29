"use strict";
// No file access, archive collection or transport in the retired diagnostic path.
const SECRET_KEYS=/(?:token|secret|smtp[_ -]?pass(?:word)?|password|passwd|cookie|authorization|bearer|code[_ -]?verifier|oauth.?code|session|private.?key|api[_ -]?key)/i;
const SECRET_VALUE=/(eyJ[a-z0-9_-]{10,}|AIza[0-9A-Za-z_-]{20,}|ya29\.[0-9A-Za-z_-]+|Bearer\s+[A-Za-z0-9._-]+)/ig;
function sanitize(value){
 return String(value||"Erreur inconnue.")
 .replace(SECRET_VALUE,"[REDACTED]")
 .replace(/(https?:\/\/)[^\s\/@]+@/ig,"$1[REDACTED]@")
 .replace(/((?:proxy-authorization|authorization)\s*[:=]\s*)(?:Basic|Bearer|Digest)\s+[^\r\n]+/ig,"$1[REDACTED]")
 .replace(/((?:authorization|cookie|set-cookie)\s*:\s*)[^\r\n]+/ig,"$1[REDACTED]")
 .replace(/(["']?(?:access[_ -]?token|refresh[_ -]?token|client[_ -]?secret|token|secret|smtp[_ -]?pass(?:word)?|password|passwd|code[_ -]?verifier|oauth.?code|private.?key|(?:x-)?api[_ -]?key|session|cookie|authorization)["']?\s*[:=]\s*)(?:"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'|[^&\s,;}]+)/ig,"$1[REDACTED]")
 .replace(/([?&](?:code|state|key|(?:access[_-]?|refresh[_-]?)?token|(?:client[_-]?)?secret|(?:x[_-]?)?api[_-]?key|password|passwd|session|code[_-]?verifier)=)[^&\s#]+/ig,"$1[REDACTED]");
}
function redact(value,key=""){
 if(SECRET_KEYS.test(key))return "[REDACTED]";
 if(Array.isArray(value))return value.map(v=>redact(v,key));
 if(value&&typeof value==="object"){const out={};for(const [k,v] of Object.entries(value))out[k]=redact(v,k);return out;}
 return typeof value==="string"?sanitize(value).slice(0,5000):value;
}
function safeMessage(value){return sanitize(value?.message||value).slice(0,1000);}
function normalize(value){return safeMessage(value).toLowerCase().replace(/\d+/g,"#").replace(/\s+/g," ").trim();}
function shouldReport(message,kind){const text=String(message||"").toLowerCase();if(kind==="user-action")return false;if(/reconnexion n[ée]cessaire|autorisation gmail requise|service temporairement inaccessible|fen[êe]tre.*ferm|annul[ée]e|aucun compte google|synchronisation en cours|mise [àa] jour en cours|aucune mise [àa] jour/.test(text))return false;return true;}
// Privacy hotfix: legacy remote diagnostics and sensitive zip collection are disabled.
function reportError(){return {sent:false,disabled:true};}
function flushPending(){return {sent:false,disabled:true};}
module.exports={redact,safeMessage,normalize,reportError,flushPending,shouldReport};
// Former --csharp-error invocations intentionally do nothing, including argument parsing.
