import "jsr:@supabase/functions-js/edge-runtime.d.ts";
const cors={"Access-Control-Allow-Origin":Deno.env.get("APP_ORIGIN")??"*","Access-Control-Allow-Headers":"authorization, apikey, content-type","Access-Control-Allow-Methods":"POST, OPTIONS","Content-Type":"application/json","Cache-Control":"no-store"};
const json=(v:unknown,s=200)=>new Response(JSON.stringify(v),{status:s,headers:cors});
function key(){const l=Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");if(l)return{v:l,legacy:true};const x=Deno.env.get("SUPABASE_SECRET_KEYS");if(x){try{return{v:JSON.parse(x).default,legacy:false}}catch{}}throw new Error("server_key_missing")}
function h(){const k=key();return{apikey:k.v,...(k.legacy?{Authorization:`Bearer ${k.v}`}:{}),"Content-Type":"application/json"}}
async function rest(p:string,i:RequestInit={}){return fetch(`${Deno.env.get("SUPABASE_URL")}/rest/v1/${p}`,{...i,headers:{...h(),...(i.headers??{})}})}
async function decrypt(cipher:string,ivText:string){const raw=Deno.env.get("INTEGRATION_TOKEN_ENCRYPTION_KEY");if(!raw)throw new Error("encryption_key_missing");const bytes=Uint8Array.from(atob(raw),c=>c.charCodeAt(0));if(bytes.length!==32)throw new Error("encryption_key_invalid");const k=await crypto.subtle.importKey("raw",bytes,"AES-GCM",false,["decrypt"]);const out=await crypto.subtle.decrypt({name:"AES-GCM",iv:Uint8Array.from(atob(ivText),c=>c.charCodeAt(0))},k,Uint8Array.from(atob(cipher),c=>c.charCodeAt(0)));return new TextDecoder().decode(out)}
Deno.serve(async req=>{
 if(req.method==="OPTIONS")return new Response("ok",{headers:cors});
 if(req.method!=="POST")return json({error:"method_not_allowed"},405);
 try{
  const auth=req.headers.get("Authorization");if(!auth?.startsWith("Bearer "))return json({error:"sign_in_required"},401);
  const ur=await fetch(`${Deno.env.get("SUPABASE_URL")}/auth/v1/user`,{headers:{apikey:key().v,Authorization:auth}});
  if(!ur.ok)return json({error:"invalid_session"},401);const user=await ur.json();
  const b=await req.json(),businessId=String(b.business_id??""),provider=String(b.provider??"");
  if(!/^[0-9a-f-]{36}$/i.test(businessId)||!["whatsapp_business","instagram","facebook_pages","tiktok"].includes(provider))return json({error:"invalid_input"},400);
  const mr=await rest(`business_members?select=role&business_id=eq.${businessId}&user_id=eq.${user.id}&limit=1`);const members=await mr.json();
  if(!mr.ok||!members.length||!["owner","admin"].includes(members[0].role))return json({error:"owner_admin_required"},403);
  const cr=await rest(`integration_credentials?select=encrypted_access_token,access_token_iv&business_id=eq.${businessId}&provider=eq.${provider}&limit=1`);
  const rows=await cr.json();let revokeAttempted=false,revokeSucceeded=false;
  if(cr.ok&&rows[0]){
    try{
      const token=await decrypt(rows[0].encrypted_access_token,rows[0].access_token_iv);
      if(provider==="tiktok"){
        const ck=Deno.env.get("TIKTOK_CLIENT_KEY"),cs=Deno.env.get("TIKTOK_CLIENT_SECRET");
        if(ck&&cs){revokeAttempted=true;const r=await fetch("https://open.tiktokapis.com/v2/oauth/revoke/",{method:"POST",headers:{"Content-Type":"application/x-www-form-urlencoded"},body:new URLSearchParams({client_key:ck,client_secret:cs,token})});revokeSucceeded=r.ok}
      }else{
        const graph=Deno.env.get("META_GRAPH_API_VERSION")??"v24.0";
        const host=provider==="instagram"?"https://graph.instagram.com":"https://graph.facebook.com";
        const versioned=provider==="instagram"?"":`/${graph}`;
        revokeAttempted=true;const r=await fetch(`${host}${versioned}/me/permissions?access_token=${encodeURIComponent(token)}`,{method:"DELETE"});
        revokeSucceeded=r.ok;
      }
    }catch{/* local credential removal is still enforced */}
  }
  const del=await rest(`integration_credentials?business_id=eq.${businessId}&provider=eq.${provider}`,{method:"DELETE"});
  if(!del.ok)return json({error:"credential_delete_failed"},500);
  await rest(`integration_oauth_states?business_id=eq.${businessId}&provider=eq.${provider}&consumed_at=is.null`,{method:"DELETE"});
  const patch=await rest(`business_integrations?business_id=eq.${businessId}&provider=eq.${provider}`,{method:"PATCH",headers:{Prefer:"return=minimal"},body:JSON.stringify({status:"disconnected",provider_account_id:null,display_name:null,granted_scopes:[],connected_at:null,last_error_code:null,metadata:{},updated_at:new Date().toISOString()})});
  if(!patch.ok)return json({error:"integration_disconnect_failed"},500);
  return json({ok:true,provider,status:"disconnected",credentials_deleted:true,revoke_attempted:revokeAttempted,revoke_succeeded:revokeSucceeded});
 }catch(e){return json({error:e instanceof Error?e.message:"unexpected_error"},500)}
});