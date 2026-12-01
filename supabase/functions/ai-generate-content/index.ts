import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "npm:@supabase/supabase-js@2";
const cors={"Access-Control-Allow-Origin":"*","Access-Control-Allow-Headers":"authorization, apikey, content-type","Access-Control-Allow-Methods":"POST, OPTIONS"};
const reply=(body:unknown,status=200)=>new Response(JSON.stringify(body),{status,headers:{...cors,"Content-Type":"application/json"}});
const types:Record<string,string>={social_caption:"Write a compelling social media caption",product_description:"Write a clear, persuasive product description",ad_copy:"Write concise advertisement copy",customer_email:"Write a helpful customer email"};
Deno.serve(async(req:Request)=>{
 if(req.method==="OPTIONS")return new Response("ok",{headers:cors});
 if(req.method!=="POST")return reply({error:"Method not allowed"},405);
 const url=Deno.env.get("SUPABASE_URL"),anon=Deno.env.get("SUPABASE_ANON_KEY"),service=Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
 const apiUrl=Deno.env.get("AI_API_URL"),apiKey=Deno.env.get("AI_API_KEY"),model=Deno.env.get("AI_MODEL");
 if(!url||!anon||!service)return reply({error:"Server configuration unavailable"},503);
 if(!apiUrl||!apiKey||!model)return reply({error:"AI generation is not enabled yet. An administrator must configure AI_API_URL, AI_API_KEY and AI_MODEL in Supabase Function Secrets. No credits have been charged."},503);
 let endpoint:string;try{const parsed=new URL(apiUrl);if(!["https:","http:"].includes(parsed.protocol))throw new Error();endpoint=parsed.toString()}catch{return reply({error:"AI provider endpoint configuration is invalid. No credits have been charged."},503);}
 const authorization=req.headers.get("Authorization")||"";
 if(!authorization.startsWith("Bearer "))return reply({error:"Sign in required"},401);
 const client=createClient(url,anon,{global:{headers:{Authorization:authorization}},auth:{persistSession:false,autoRefreshToken:false}});
 const {data:{user},error:userError}=await client.auth.getUser();
 if(userError||!user)return reply({error:"Invalid or expired session"},401);
 let body:any;try{body=await req.json()}catch{return reply({error:"Invalid JSON"},400)}
 const businessId=typeof body.business_id==="string"?body.business_id:"";
 const prompt=typeof body.prompt==="string"?body.prompt.trim():"";
 const contentType=typeof body.content_type==="string"?body.content_type:"";
 const tone=typeof body.tone==="string"?body.tone.slice(0,80):"Friendly and persuasive";
 if(!/^[0-9a-f-]{36}$/i.test(businessId)||prompt.length<5||prompt.length>2000||!types[contentType])return reply({error:"Provide a valid workspace, prompt (5–2,000 characters) and content type."},400);
 const {data:membership,error:memberError}=await client.from("business_members").select("role").eq("business_id",businessId).eq("user_id",user.id).maybeSingle();
 if(memberError||!membership||!["owner","admin","staff"].includes(membership.role))return reply({error:"Your workspace role cannot generate AI content."},403);
 const idempotencyKey=crypto.randomUUID();
 const admin=createClient(url,service,{auth:{persistSession:false,autoRefreshToken:false}});
 const refund=async(reason:string)=>{const r=await admin.rpc("refund_ai_credit_reservation",{p_business_id:businessId,p_idempotency_key:idempotencyKey,p_reason:reason});return !r.error&&!!r.data?.refunded};
 const charged=await client.rpc("consume_ai_credits",{p_business_id:businessId,p_amount:1,p_usage_type:"text_"+contentType,p_idempotency_key:idempotencyKey});
 if(charged.error)return reply({error:"Could not reserve an AI credit."},500);
 if(!charged.data?.ok)return reply({error:"Not enough AI credits. Claim today's free credits in Settings.",balance:charged.data?.balance??0},402);
 let providerResponse:Response;
 try{providerResponse=await fetch(endpoint,{method:"POST",headers:{"Authorization":"Bearer "+apiKey,"Content-Type":"application/json"},body:JSON.stringify({model,messages:[{role:"system",content:"You are a practical marketing assistant for small businesses. "+types[contentType]+". Use the requested tone: "+tone+". Be truthful; do not invent product specifications, prices, guarantees or contact details."},{role:"user",content:prompt}],temperature:0.7,max_tokens:700}),signal:AbortSignal.timeout(45000)})}
 catch{const refunded=await refund("provider_unreachable");return reply({error:refunded?"The AI provider could not be reached. Your credit was refunded.":"The AI provider could not be reached. Please contact support to check your credit balance."},502)}
 const result=await providerResponse.json().catch(()=>({}));
 if(!providerResponse.ok){const refunded=await refund("provider_http_"+providerResponse.status);return reply({error:refunded?"The AI provider returned an error. Your credit was refunded.":"The AI provider returned an error. Please contact support to check your credit balance.",provider_status:providerResponse.status},502)}
 const content=result?.choices?.[0]?.message?.content;
 if(typeof content!=="string"||!content.trim()){const refunded=await refund("provider_empty_response");return reply({error:refunded?"The AI provider returned an empty response. Your credit was refunded.":"The AI provider returned an empty response. Please contact support to check your credit balance."},502)}
 const refreshed=await client.from("ai_credit_wallets").select("balance").eq("business_id",businessId).maybeSingle();
 return reply({content:content.trim(),balance:refreshed.data?.balance??null,model});
});