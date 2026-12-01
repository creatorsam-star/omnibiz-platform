import "jsr:@supabase/functions-js/edge-runtime.d.ts";
const cors={"Access-Control-Allow-Origin":Deno.env.get("APP_ORIGIN")??"*","Access-Control-Allow-Headers":"authorization, apikey, content-type","Access-Control-Allow-Methods":"POST, OPTIONS","Content-Type":"application/json","Cache-Control":"no-store"};
const json=(v:unknown,s=200)=>new Response(JSON.stringify(v),{status:s,headers:cors});
function key(){const l=Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");if(l)return{v:l,legacy:true};const x=Deno.env.get("SUPABASE_SECRET_KEYS");if(x){try{return{v:JSON.parse(x).default,legacy:false}}catch{}}throw new Error("server_key_missing")}
function h(){const k=key();return{apikey:k.v,...(k.legacy?{Authorization:`Bearer ${k.v}`}:{}),"Content-Type":"application/json"}}
async function rest(p:string,i:RequestInit={}){return fetch(`${Deno.env.get("SUPABASE_URL")}/rest/v1/${p}`,{...i,headers:{...h(),...(i.headers??{})}})}
async function crypt(value:string,mode:"encrypt"|"decrypt",ivText?:string){const raw=Deno.env.get("INTEGRATION_TOKEN_ENCRYPTION_KEY");if(!raw)throw new Error("encryption_key_missing");const bytes=Uint8Array.from(atob(raw),x=>x.charCodeAt(0));if(bytes.length!==32)throw new Error("encryption_key_invalid");const k=await crypto.subtle.importKey("raw",bytes,"AES-GCM",false,[mode]);if(mode==="encrypt"){const iv=crypto.getRandomValues(new Uint8Array(12));const out=await crypto.subtle.encrypt({name:"AES-GCM",iv},k,new TextEncoder().encode(value));return{ciphertext:btoa(String.fromCharCode(...new Uint8Array(out))),iv:btoa(String.fromCharCode(...iv))}}const out=await crypto.subtle.decrypt({name:"AES-GCM",iv:Uint8Array.from(atob(ivText!),x=>x.charCodeAt(0))},k,Uint8Array.from(atob(value),x=>x.charCodeAt(0)));return new TextDecoder().decode(out)}
Deno.serve(async req=>{
 if(req.method==="OPTIONS")return new Response("ok",{headers:cors});if(req.method!=="POST")return json({error:"method_not_allowed"},405);
 try{
  const auth=req.headers.get("Authorization");if(!auth?.startsWith("Bearer "))return json({error:"sign_in_required"},401);
  const ur=await fetch(`${Deno.env.get("SUPABASE_URL")}/auth/v1/user`,{headers:{apikey:key().v,Authorization:auth}});if(!ur.ok)return json({error:"invalid_session"},401);const user=await ur.json();
  const b=await req.json(),businessId=String(b.business_id??""),provider=String(b.provider??"");
  if(!/^[0-9a-f-]{36}$/i.test(businessId)||!["tiktok","instagram","facebook_pages","whatsapp_business"].includes(provider))return json({error:"invalid_input"},400);
  const mr=await rest(`business_members?select=role&business_id=eq.${businessId}&user_id=eq.${user.id}&limit=1`);const members=await mr.json();if(!mr.ok||!members.length||!["owner","admin"].includes(members[0].role))return json({error:"owner_admin_required"},403);
  const cr=await rest(`integration_credentials?select=*&business_id=eq.${businessId}&provider=eq.${provider}&limit=1`);const rows=await cr.json();if(!cr.ok||!rows[0])return json({error:"credentials_not_found"},404);const row=rows[0];
  const old=await crypt(row.encrypted_access_token,"decrypt",row.access_token_iv);let access=old,refresh=row.encrypted_refresh_token?await crypt(row.encrypted_refresh_token,"decrypt",row.refresh_token_iv):null,expires= null;
  if(provider==="tiktok"){
    if(!refresh)return json({error:"refresh_token_unavailable_reconnect_required"},409);
    const ck=Deno.env.get("TIKTOK_CLIENT_KEY"),cs=Deno.env.get("TIKTOK_CLIENT_SECRET");if(!ck||!cs)return json({error:"tiktok_secrets_missing"},503);
    const r=await fetch("https://open.tiktokapis.com/v2/oauth/token/",{method:"POST",headers:{"Content-Type":"application/x-www-form-urlencoded"},body:new URLSearchParams({client_key:ck,client_secret:cs,grant_type:"refresh_token",refresh_token:refresh})});const d=await r.json();if(!r.ok||d.error) return json({error:"provider_refresh_failed"},502);
    access=d.access_token;refresh=d.refresh_token??refresh;expires=d.expires_in?new Date(Date.now()+Number(d.expires_in)*1000).toISOString():null;
  }else if(provider==="instagram"){
    const r=await fetch(`https://graph.instagram.com/refresh_access_token?grant_type=ig_refresh_token&access_token=${encodeURIComponent(old)}`);const d=await r.json();if(!r.ok||d.error)return json({error:"provider_refresh_failed"},502);access=d.access_token;expires=d.expires_in?new Date(Date.now()+Number(d.expires_in)*1000).toISOString():null;
  }else{
    const id=Deno.env.get("META_APP_ID"),secret=Deno.env.get("META_APP_SECRET"),version=Deno.env.get("META_GRAPH_API_VERSION")??"v24.0";
    if(!id||!secret)return json({error:"meta_secrets_missing_reconnect_required"},503);
    const url=new URL(`https://graph.facebook.com/${version}/oauth/access_token`);url.search=new URLSearchParams({grant_type:"fb_exchange_token",client_id:id,client_secret:secret,fb_exchange_token:old}).toString();const r=await fetch(url);const d=await r.json();if(!r.ok||d.error)return json({error:"provider_refresh_failed"},502);access=d.access_token;expires=d.expires_in?new Date(Date.now()+Number(d.expires_in)*1000).toISOString():null;
  }
  const encA=await crypt(access,"encrypt") as {ciphertext:string,iv:string};const encR=refresh?await crypt(refresh,"encrypt") as {ciphertext:string,iv:string}:null;
  const up=await rest(`integration_credentials?business_id=eq.${businessId}&provider=eq.${provider}`,{method:"PATCH",headers:{Prefer:"return=minimal"},body:JSON.stringify({encrypted_access_token:encA.ciphertext,access_token_iv:encA.iv,encrypted_refresh_token:encR?.ciphertext??null,refresh_token_iv:encR?.iv??null,token_expires_at:expires,updated_at:new Date().toISOString()})});
  if(!up.ok)return json({error:"credential_update_failed"},500);
  return json({ok:true,provider,token_expires_at:expires,refreshed:true});
 }catch(e){return json({error:e instanceof Error?e.message:"unexpected_error"},500)}
});