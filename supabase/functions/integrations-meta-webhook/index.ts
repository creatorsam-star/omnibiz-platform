import "jsr:@supabase/functions-js/edge-runtime.d.ts";
const json=(v:unknown,s=200)=>new Response(JSON.stringify(v),{status:s,headers:{"Content-Type":"application/json","Cache-Control":"no-store"}});
function equal(a:Uint8Array,b:Uint8Array){if(a.length!==b.length)return false;let d=0;for(let i=0;i<a.length;i++)d|=a[i]^b[i];return d===0}
Deno.serve(async req=>{
 const url=new URL(req.url);
 if(req.method==="GET"){
  const mode=url.searchParams.get("hub.mode"),token=url.searchParams.get("hub.verify_token"),challenge=url.searchParams.get("hub.challenge");
  const expected=Deno.env.get("META_WEBHOOK_VERIFY_TOKEN");
  if(mode==="subscribe"&&expected&&token===expected&&challenge)return new Response(challenge,{status:200,headers:{"Content-Type":"text/plain","Cache-Control":"no-store"}});
  return new Response("Forbidden",{status:403});
 }
 if(req.method!=="POST")return new Response("Method not allowed",{status:405});
 const secret=Deno.env.get("META_APP_SECRET");if(!secret)return json({error:"webhook_secret_not_configured"},503);
 const signature=req.headers.get("x-hub-signature-256")??"";
 if(!signature.startsWith("sha256="))return json({error:"invalid_signature"},401);
 const raw=await req.arrayBuffer();
 const key=await crypto.subtle.importKey("raw",new TextEncoder().encode(secret),{name:"HMAC",hash:"SHA-256"},false,["sign"]);
 const expected=new Uint8Array(await crypto.subtle.sign("HMAC",key,raw));
 const hex=[...expected].map(x=>x.toString(16).padStart(2,"0")).join("");
 const supplied=signature.slice(7).toLowerCase();
 const bytes=(s:string)=>new Uint8Array(s.match(/.{2}/g)?.map(x=>parseInt(x,16))??[]);
 if(!/^[a-f0-9]{64}$/i.test(supplied)||!equal(bytes(hex),bytes(supplied)))return json({error:"invalid_signature"},401);
 // Acknowledge verified notifications. Provider-specific event routing is intentionally separate
 // until WABA/Page/Instagram assets are selected and linked to a business integration.
 try{JSON.parse(new TextDecoder().decode(raw))}catch{return json({error:"invalid_payload"},400)}
 return new Response("EVENT_RECEIVED",{status:200,headers:{"Content-Type":"text/plain","Cache-Control":"no-store"}});
});