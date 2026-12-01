import "jsr:@supabase/functions-js/edge-runtime.d.ts";
const cors={"Access-Control-Allow-Origin":Deno.env.get("APP_ORIGIN")??"*","Access-Control-Allow-Headers":"authorization, apikey, content-type","Access-Control-Allow-Methods":"POST, OPTIONS","Content-Type":"application/json","Cache-Control":"no-store"};
const json=(v:unknown,s=200)=>new Response(JSON.stringify(v),{status:s,headers:cors});
function key(){const l=Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");if(l)return{v:l,legacy:true};const x=Deno.env.get("SUPABASE_SECRET_KEYS");if(x){try{return{v:JSON.parse(x).default,legacy:false}}catch{}}throw new Error("server_key_missing")}
function h(){const k=key();return{apikey:k.v,...(k.legacy?{Authorization:`Bearer ${k.v}`}:{}),"Content-Type":"application/json"}}
async function rest(p:string,i:RequestInit={}){return fetch(`${Deno.env.get("SUPABASE_URL")}/rest/v1/${p}`,{...i,headers:{...h(),...(i.headers??{})}})}
async function decrypt(c:string,v:string){const raw=Deno.env.get("INTEGRATION_TOKEN_ENCRYPTION_KEY");if(!raw)throw new Error("encryption_key_missing");const k=await crypto.subtle.importKey("raw",Uint8Array.from(atob(raw),x=>x.charCodeAt(0)),"AES-GCM",false,["decrypt"]);const out=await crypto.subtle.decrypt({name:"AES-GCM",iv:Uint8Array.from(atob(v),x=>x.charCodeAt(0))},k,Uint8Array.from(atob(c),x=>x.charCodeAt(0)));return new TextDecoder().decode(out)}
async function encrypt(value:string){const raw=Deno.env.get("INTEGRATION_TOKEN_ENCRYPTION_KEY");if(!raw)throw new Error("encryption_key_missing");const k=await crypto.subtle.importKey("raw",Uint8Array.from(atob(raw),x=>x.charCodeAt(0)),"AES-GCM",false,["encrypt"]);const iv=crypto.getRandomValues(new Uint8Array(12));const out=await crypto.subtle.encrypt({name:"AES-GCM",iv},k,new TextEncoder().encode(value));return{ciphertext:btoa(String.fromCharCode(...new Uint8Array(out))),iv:btoa(String.fromCharCode(...iv))}}
Deno.serve(async req=>{
 if(req.method==="OPTIONS")return new Response("ok",{headers:cors});if(req.method!=="POST")return json({error:"method_not_allowed"},405);
 try{
  const auth=req.headers.get("Authorization");if(!auth?.startsWith("Bearer "))return json({error:"sign_in_required"},401);
  const ur=await fetch(`${Deno.env.get("SUPABASE_URL")}/auth/v1/user`,{headers:{apikey:key().v,Authorization:auth}});if(!ur.ok)return json({error:"invalid_session"},401);const user=await ur.json();
  const b=await req.json(),businessId=String(b.business_id??""),action=String(b.action??"list");
  if(!/^[0-9a-f-]{36}$/i.test(businessId)||!["list","select"].includes(action))return json({error:"invalid_input"},400);
  const mr=await rest(`business_members?select=role&business_id=eq.${businessId}&user_id=eq.${user.id}&limit=1`);const members=await mr.json();if(!mr.ok||!members.length||!["owner","admin"].includes(members[0].role))return json({error:"owner_admin_required"},403);
  const cr=await rest(`integration_credentials?select=encrypted_access_token,access_token_iv&business_id=eq.${businessId}&provider=eq.facebook_pages&limit=1`);const creds=await cr.json();if(!cr.ok||!creds[0])return json({error:"facebook_authorization_missing"},404);
  const userToken=await decrypt(creds[0].encrypted_access_token,creds[0].access_token_iv),version=Deno.env.get("META_GRAPH_API_VERSION")??"v24.0";
  const response=await fetch(`https://graph.facebook.com/${version}/me/accounts?fields=id,name,tasks,access_token&limit=100&access_token=${encodeURIComponent(userToken)}`);
  const payload=await response.json();if(!response.ok||payload.error)return json({error:"facebook_page_list_failed"},502);
  const pages=payload.data??[];
  if(action==="list")return json({pages:pages.map((p:any)=>({id:p.id,name:p.name,tasks:p.tasks??[]}))});
  const selected=pages.find((p:any)=>String(p.id)===String(b.page_id));
  if(!selected||!selected.access_token)return json({error:"page_not_available_to_authorizing_user"},404);
  const pageToken=await encrypt(selected.access_token);
  const update=await rest(`integration_credentials?business_id=eq.${businessId}&provider=eq.facebook_pages`,{method:"PATCH",headers:{Prefer:"return=minimal"},body:JSON.stringify({provider_account_id:String(selected.id),encrypted_access_token:pageToken.ciphertext,access_token_iv:pageToken.iv,encrypted_refresh_token:null,refresh_token_iv:null,updated_at:new Date().toISOString()})});
  if(!update.ok)return json({error:"page_token_storage_failed"},500);
  const graphVersion=Deno.env.get("META_GRAPH_API_VERSION")??"v26.0";
  const subscribed=await fetch(`https://graph.facebook.com/${graphVersion}/${selected.id}/subscribed_apps?subscribed_fields=messages,messaging_postbacks&access_token=${encodeURIComponent(selected.access_token)}`,{method:"POST"});
  const webhookSubscribed=subscribed.ok,connectionStatus=webhookSubscribed?"connected":"pending";
  const status=await rest(`business_integrations?business_id=eq.${businessId}&provider=eq.facebook_pages`,{method:"PATCH",headers:{Prefer:"return=minimal"},body:JSON.stringify({status:connectionStatus,provider_account_id:String(selected.id),display_name:selected.name,connected_at:webhookSubscribed?new Date().toISOString():null,last_error_code:webhookSubscribed?null:"webhook_subscription_required",metadata:{page_tasks:selected.tasks??[],webhook_subscribed:webhookSubscribed},updated_at:new Date().toISOString()})});
  if(!status.ok)return json({error:"page_status_update_failed"},500);
  return json({ok:true,page:{id:selected.id,name:selected.name},status:connectionStatus,webhook_subscribed:webhookSubscribed});
 }catch(e){return json({error:e instanceof Error?e.message:"unexpected_error"},500)}
});