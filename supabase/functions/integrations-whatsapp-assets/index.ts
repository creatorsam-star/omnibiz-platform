import "jsr:@supabase/functions-js/edge-runtime.d.ts";
const cors={"Access-Control-Allow-Origin":Deno.env.get("APP_ORIGIN")??"*","Access-Control-Allow-Headers":"authorization, apikey, content-type","Access-Control-Allow-Methods":"POST, OPTIONS","Content-Type":"application/json","Cache-Control":"no-store"};
const json=(v:unknown,s=200)=>new Response(JSON.stringify(v),{status:s,headers:cors});
function key(){const l=Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");if(l)return{v:l,legacy:true};const x=Deno.env.get("SUPABASE_SECRET_KEYS");if(x){try{return{v:JSON.parse(x).default,legacy:false}}catch{}}throw new Error("server_key_missing")}
function h(){const k=key();return{apikey:k.v,...(k.legacy?{Authorization:`Bearer ${k.v}`}:{}),"Content-Type":"application/json"}}
async function rest(p:string,i:RequestInit={}){return fetch(`${Deno.env.get("SUPABASE_URL")}/rest/v1/${p}`,{...i,headers:{...h(),...(i.headers??{})}})}
async function decrypt(c:string,v:string){const raw=Deno.env.get("INTEGRATION_TOKEN_ENCRYPTION_KEY");if(!raw)throw new Error("encryption_key_missing");const k=await crypto.subtle.importKey("raw",Uint8Array.from(atob(raw),x=>x.charCodeAt(0)),"AES-GCM",false,["decrypt"]);const out=await crypto.subtle.decrypt({name:"AES-GCM",iv:Uint8Array.from(atob(v),x=>x.charCodeAt(0))},k,Uint8Array.from(atob(c),x=>x.charCodeAt(0)));return new TextDecoder().decode(out)}
Deno.serve(async req=>{
 if(req.method==="OPTIONS")return new Response("ok",{headers:cors});if(req.method!=="POST")return json({error:"method_not_allowed"},405);
 try{
  const auth=req.headers.get("Authorization");if(!auth?.startsWith("Bearer "))return json({error:"sign_in_required"},401);
  const ur=await fetch(`${Deno.env.get("SUPABASE_URL")}/auth/v1/user`,{headers:{apikey:key().v,Authorization:auth}});if(!ur.ok)return json({error:"invalid_session"},401);const user=await ur.json();
  const b=await req.json(),businessId=String(b.business_id??""),action=String(b.action??"list");
  if(!/^[0-9a-f-]{36}$/i.test(businessId)||!["list","select"].includes(action))return json({error:"invalid_input"},400);
  const mr=await rest(`business_members?select=role&business_id=eq.${businessId}&user_id=eq.${user.id}&limit=1`);const members=await mr.json();if(!mr.ok||!members.length||!["owner","admin"].includes(members[0].role))return json({error:"owner_admin_required"},403);
  const cr=await rest(`integration_credentials?select=encrypted_access_token,access_token_iv&business_id=eq.${businessId}&provider=eq.whatsapp_business&limit=1`);const creds=await cr.json();if(!cr.ok||!creds[0])return json({error:"whatsapp_embedded_signup_authorization_missing"},404);
  const ir=await rest(`business_integrations?select=id,metadata&business_id=eq.${businessId}&provider=eq.whatsapp_business&limit=1`);const integrations=await ir.json();const integration=integrations[0];const wabaId=String(integration?.metadata?.waba_id??"");
  if(!wabaId)return json({error:"whatsapp_waba_id_missing"},409);
  const token=await decrypt(creds[0].encrypted_access_token,creds[0].access_token_iv),version=Deno.env.get("META_GRAPH_API_VERSION")??"v26.0";
  const pr=await fetch(`https://graph.facebook.com/${version}/${wabaId}/phone_numbers?fields=id,display_phone_number,verified_name&limit=100&access_token=${encodeURIComponent(token)}`);const pp=await pr.json();if(!pr.ok||pp.error)return json({error:"whatsapp_phone_list_failed"},502);
  const assets=[{waba_id:wabaId,phone_numbers:(pp.data??[]).map((p:any)=>({id:p.id,display_phone_number:p.display_phone_number,verified_name:p.verified_name}))}];
  if(action==="list")return json({assets});
  const match=assets.flatMap(a=>a.phone_numbers.map((p:any)=>({...p,waba_id:a.waba_id}))).find((p:any)=>String(p.id)===String(b.phone_number_id)&&String(p.waba_id)===wabaId);
  if(!match)return json({error:"phone_number_not_available_to_business"},404);
  const up=await rest(`integration_credentials?business_id=eq.${businessId}&provider=eq.whatsapp_business`,{method:"PATCH",headers:{Prefer:"return=minimal"},body:JSON.stringify({provider_account_id:String(match.id),updated_at:new Date().toISOString()})});if(!up.ok)return json({error:"credential_account_update_failed"},500);
  const subscribe=await fetch(`https://graph.facebook.com/${version}/${match.waba_id}/subscribed_apps?access_token=${encodeURIComponent(token)}`,{method:"POST"});
  const webhookSubscribed=subscribe.ok,connectionStatus=webhookSubscribed?"connected":"pending";
  const status=await rest(`business_integrations?business_id=eq.${businessId}&provider=eq.whatsapp_business`,{method:"PATCH",headers:{Prefer:"return=minimal"},body:JSON.stringify({status:connectionStatus,provider_account_id:String(match.id),display_name:match.verified_name||match.display_phone_number,connected_at:webhookSubscribed?new Date().toISOString():null,last_error_code:webhookSubscribed?null:"webhook_subscription_required",metadata:{waba_id:String(match.waba_id),phone_number_id:String(match.id),embedded_signup_version:"v5",webhook_subscribed:webhookSubscribed},updated_at:new Date().toISOString()})});if(!status.ok)return json({error:"integration_status_update_failed"},500);
  return json({ok:true,status:connectionStatus,webhook_subscribed:webhookSubscribed,phone_number:{id:match.id,display_phone_number:match.display_phone_number,verified_name:match.verified_name}});
 }catch(e){return json({error:e instanceof Error?e.message:"unexpected_error"},500)}
});