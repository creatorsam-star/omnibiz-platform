import "jsr:@supabase/functions-js/edge-runtime.d.ts";
const json=(v:unknown,s=200)=>new Response(JSON.stringify(v),{status:s,headers:{"Content-Type":"application/json","Cache-Control":"no-store"}});
function equal(a:Uint8Array,b:Uint8Array){if(a.length!==b.length)return false;let d=0;for(let i=0;i<a.length;i++)d|=a[i]^b[i];return d===0}
function admin(){const l=Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");if(l)return{v:l,legacy:true};const x=Deno.env.get("SUPABASE_SECRET_KEYS");if(x){try{return{v:JSON.parse(x).default,legacy:false}}catch{}}throw new Error("server_key_missing")}
function headers(){const k=admin();return{apikey:k.v,...(k.legacy?{Authorization:`Bearer ${k.v}`}:{}),"Content-Type":"application/json"}}
async function rest(path:string,init:RequestInit={}){return fetch(`${Deno.env.get("SUPABASE_URL")}/rest/v1/${path}`,{...init,headers:{...headers(),...(init.headers??{})}})}
Deno.serve(async req=>{
 const url=new URL(req.url);
 if(req.method==="GET"){const mode=url.searchParams.get("hub.mode"),token=url.searchParams.get("hub.verify_token"),challenge=url.searchParams.get("hub.challenge");const expected=Deno.env.get("META_WEBHOOK_VERIFY_TOKEN");if(mode==="subscribe"&&expected&&token===expected&&challenge)return new Response(challenge,{status:200,headers:{"Content-Type":"text/plain","Cache-Control":"no-store"}});return new Response("Forbidden",{status:403})}
 if(req.method!=="POST")return new Response("Method not allowed",{status:405});
 const secret=Deno.env.get("META_APP_SECRET");if(!secret)return json({error:"webhook_secret_not_configured"},503);
 const signature=req.headers.get("x-hub-signature-256")??"";if(!signature.startsWith("sha256="))return json({error:"invalid_signature"},401);
 const raw=await req.arrayBuffer(),key=await crypto.subtle.importKey("raw",new TextEncoder().encode(secret),{name:"HMAC",hash:"SHA-256"},false,["sign"]);
 const expected=new Uint8Array(await crypto.subtle.sign("HMAC",key,raw)),hex=[...expected].map(x=>x.toString(16).padStart(2,"0")).join(""),provided=signature.slice(7).toLowerCase();
 const bytes=(s:string)=>new Uint8Array(s.match(/.{2}/g)?.map(x=>parseInt(x,16))??[]);
 if(!/^[a-f0-9]{64}$/i.test(provided)||!equal(bytes(hex),bytes(provided)))return json({error:"invalid_signature"},401);
 let payload:any;try{payload=JSON.parse(new TextDecoder().decode(raw))}catch{return json({error:"invalid_payload"},400)}
 // Persist only provider message IDs and routing metadata. Never retain message text, sender IDs,
 // phone numbers, media URLs, or raw webhook payloads.
 async function record(provider:string,accountId:string,eventType:string,eventId:string){
  if(!accountId||!eventId)return;
  const lookup=await rest(`business_integrations?select=id,business_id&provider=eq.${provider}&provider_account_id=eq.${encodeURIComponent(accountId)}&status=eq.connected&limit=1`);
  if(!lookup.ok)return;const matches=await lookup.json();if(!matches[0])return;
  await rest("integration_events",{method:"POST",headers:{Prefer:"resolution=ignore-duplicates,return=minimal"},body:JSON.stringify({business_id:matches[0].business_id,integration_id:matches[0].id,provider,event_type:eventType,outcome:"accepted",provider_event_id:eventId,occurred_at:new Date().toISOString()})});
 }
 if(payload.object==="whatsapp_business_account"){
  for(const entry of payload.entry??[])for(const change of entry.changes??[]){
   const value=change.value??{},phoneId=String(value.metadata?.phone_number_id??"");
   for(const message of (value.messages??[]).slice(0,50))await record("whatsapp_business",phoneId,"whatsapp.message.received",String(message.id??""));
  }
 }else if(payload.object==="page"||payload.object==="instagram"){
  const provider=payload.object==="page"?"facebook_pages":"instagram";
  for(const entry of payload.entry??[]){
   const accountId=String(entry.id??"");
   for(const item of (entry.messaging??[]).slice(0,50)){
    const messageId=String(item.message?.mid??"");
    await record(provider,accountId,provider==="instagram"?"instagram.message.received":"facebook.message.received",messageId);
   }
  }
 }
 return new Response("EVENT_RECEIVED",{status:200,headers:{"Content-Type":"text/plain","Cache-Control":"no-store"}});
});