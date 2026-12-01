import "jsr:@supabase/functions-js/edge-runtime.d.ts";
const cors={"Access-Control-Allow-Origin":Deno.env.get("APP_ORIGIN")??"*","Access-Control-Allow-Headers":"authorization, apikey, content-type","Access-Control-Allow-Methods":"POST, OPTIONS","Content-Type":"application/json","Cache-Control":"no-store"};
const json=(v:unknown,s=200)=>new Response(JSON.stringify(v),{status:s,headers:cors});
function key(){const l=Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");if(l)return{v:l,legacy:true};const x=Deno.env.get("SUPABASE_SECRET_KEYS");if(x){try{return{v:JSON.parse(x).default,legacy:false}}catch{}}throw new Error("server_key_missing")}
function h(){const k=key();return{apikey:k.v,...(k.legacy?{Authorization:`Bearer ${k.v}`}:{}),"Content-Type":"application/json"}}
async function rest(p:string,i:RequestInit={}){return fetch(`${Deno.env.get("SUPABASE_URL")}/rest/v1/${p}`,{...i,headers:{...h(),...(i.headers??{})}})}
async function encrypt(value:string){const raw=Deno.env.get("INTEGRATION_TOKEN_ENCRYPTION_KEY");if(!raw)throw new Error("encryption_key_missing");const bytes=Uint8Array.from(atob(raw),x=>x.charCodeAt(0));if(bytes.length!==32)throw new Error("encryption_key_invalid");const k=await crypto.subtle.importKey("raw",bytes,"AES-GCM",false,["encrypt"]);const iv=crypto.getRandomValues(new Uint8Array(12));const out=await crypto.subtle.encrypt({name:"AES-GCM",iv},k,new TextEncoder().encode(value));return{ciphertext:btoa(String.fromCharCode(...new Uint8Array(out))),iv:btoa(String.fromCharCode(...iv))}}
Deno.serve(async req=>{
 if(req.method==="OPTIONS")return new Response("ok",{headers:cors});if(req.method!=="POST")return json({error:"method_not_allowed"},405);
 try{
  const auth=req.headers.get("Authorization");if(!auth?.startsWith("Bearer "))return json({error:"sign_in_required"},401);
  const ur=await fetch(`${Deno.env.get("SUPABASE_URL")}/auth/v1/user`,{headers:{apikey:key().v,Authorization:auth}});if(!ur.ok)return json({error:"invalid_session"},401);const user=await ur.json();
  const b=await req.json(),businessId=String(b.business_id??""),state=String(b.state??""),code=String(b.code??"");
  if(!/^[0-9a-f-]{36}$/i.test(businessId)||state.length<32||state.length>256||code.length<8||code.length>4096)return json({error:"invalid_input"},400);
  const mr=await rest(`business_members?select=role&business_id=eq.${businessId}&user_id=eq.${user.id}&limit=1`);const members=await mr.json();if(!mr.ok||!members.length||!["owner","admin"].includes(members[0].role))return json({error:"owner_admin_required"},403);
  const hash=Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256",new TextEncoder().encode(state)))).map(x=>x.toString(16).padStart(2,"0")).join("");
  const sr=await rest(`integration_oauth_states?select=*&state_hash=eq.${hash}&provider=eq.whatsapp_business&business_id=eq.${businessId}&limit=1`);const states=await sr.json();const s=states[0];
  if(!sr.ok||!s||s.initiated_by!==user.id||s.consumed_at||s.redirect_uri!=="embedded_signup_v5"||new Date(s.expires_at).getTime()<Date.now())return json({error:"oauth_state_invalid_or_expired"},400);
  const messagingIds=Array.isArray(b.messaging_account_ids)?b.messaging_account_ids.map(String):[];
  const wabaId=String(b.waba_id??messagingIds[0]??"");
  const phoneId=String(b.phone_number_id??"");
  if(!wabaId)return json({error:"whatsapp_business_account_id_missing",detail:"Embedded Signup did not return a messaging account ID. Retry the signup and finish the flow."},422);
  const appId=Deno.env.get("META_APP_ID"),appSecret=Deno.env.get("META_APP_SECRET"),version=Deno.env.get("META_GRAPH_API_VERSION")??"v26.0";
  if(!appId||!appSecret)return json({error:"meta_app_secrets_missing"},503);
  const consumed=await rest(`integration_oauth_states?id=eq.${s.id}&consumed_at=is.null&expires_at=gt.${encodeURIComponent(new Date().toISOString())}`,{method:"PATCH",headers:{Prefer:"return=representation"},body:JSON.stringify({consumed_at:new Date().toISOString()})});
  if(!consumed.ok||!(await consumed.json()).length)return json({error:"oauth_state_already_used"},409);

  const url=new URL(`https://graph.facebook.com/${version}/oauth/access_token`);url.search=new URLSearchParams({client_id:appId,client_secret:appSecret,code}).toString();
  const tokenResponse=await fetch(url,{headers:{"Cache-Control":"no-store"}});const tokenData=await tokenResponse.json();
  if(!tokenResponse.ok||tokenData.error||!tokenData.access_token)return json({error:"embedded_signup_code_exchange_failed"},502);
  const enc=await encrypt(tokenData.access_token),expires=tokenData.expires_in?new Date(Date.now()+Number(tokenData.expires_in)*1000).toISOString():null;
  const credential=await rest("integration_credentials?on_conflict=business_id,provider",{method:"POST",headers:{Prefer:"resolution=merge-duplicates,return=minimal"},body:JSON.stringify({business_id:businessId,provider:"whatsapp_business",provider_account_id:phoneId||wabaId,encrypted_access_token:enc.ciphertext,access_token_iv:enc.iv,encrypted_refresh_token:null,refresh_token_iv:null,granted_scopes:[],token_expires_at:expires,updated_at:new Date().toISOString()})});
  if(!credential.ok)return json({error:"encrypted_credential_storage_failed"},500);
  const subscribe=await fetch(`https://graph.facebook.com/${version}/${wabaId}/subscribed_apps?access_token=${encodeURIComponent(tokenData.access_token)}`,{method:"POST"});
  const webhookSubscribed=subscribe.ok;
  const status=phoneId&&webhookSubscribed?"connected":"pending";
  const seed=await rest("business_integrations?on_conflict=business_id,provider",{method:"POST",headers:{Prefer:"resolution=merge-duplicates,return=minimal"},body:JSON.stringify({business_id:businessId,provider:"whatsapp_business",status:"pending",connected_by:user.id})});
  if(!seed.ok)return json({error:"integration_record_storage_failed"},500);
  const update=await rest(`business_integrations?business_id=eq.${businessId}&provider=eq.whatsapp_business`,{method:"PATCH",headers:{Prefer:"return=minimal"},body:JSON.stringify({status,provider_account_id:phoneId||wabaId,display_name:phoneId?"WhatsApp Business phone":"WhatsApp Business account",connected_by:user.id,connected_at:phoneId?new Date().toISOString():null,last_error_code:!phoneId?"phone_number_selection_required":!webhookSubscribed?"webhook_subscription_required":null,metadata:{waba_id:wabaId,phone_number_id:phoneId||null,embedded_signup_version:"v5",webhook_subscribed:webhookSubscribed},updated_at:new Date().toISOString()})});
  if(!update.ok)return json({error:"integration_status_update_failed"},500);
  return json({ok:true,status,waba_id:wabaId,phone_number_id:phoneId||null,phone_selection_required:!phoneId,webhook_subscribed:webhookSubscribed});
 }catch(e){return json({error:e instanceof Error?e.message:"unexpected_error"},500)}
});