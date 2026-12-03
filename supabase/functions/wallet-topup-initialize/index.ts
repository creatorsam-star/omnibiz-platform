import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "npm:@supabase/supabase-js@2";
const cors={"Access-Control-Allow-Origin":"*","Access-Control-Allow-Headers":"authorization, x-client-info, apikey, content-type","Access-Control-Allow-Methods":"POST, OPTIONS"};
const reply=(body:unknown,status=200)=>new Response(JSON.stringify(body),{status,headers:{...cors,"Content-Type":"application/json"}});
Deno.serve(async(req:Request)=>{
 if(req.method==="OPTIONS") return new Response("ok",{headers:cors});
 if(req.method!=="POST") return reply({error:"Method not allowed"},405);
 const url=Deno.env.get("SUPABASE_URL"),anon=Deno.env.get("SUPABASE_ANON_KEY"),service=Deno.env.get("SUPABASE_SERVICE_ROLE_KEY"),secret=Deno.env.get("PAYSTACK_SECRET_KEY");
 if(!url||!anon||!service||!secret) return reply({error:"Wallet deposits are not configured."},503);
 const auth=req.headers.get("Authorization")||"";
 const token=auth.replace(/^Bearer\s+/i,"");
 if(!token||token===auth) return reply({error:"Sign in to deposit money."},401);
 const userClient=createClient(url,anon,{auth:{persistSession:false,autoRefreshToken:false}});
 const {data:{user},error:userError}=await userClient.auth.getUser(token);
 if(userError||!user) return reply({error:"Your session is invalid. Sign in again."},401);
 let body:any; try{body=await req.json()}catch{return reply({error:"Invalid request."},400)}
 const naira=Number(body.amount);
 if(!Number.isFinite(naira)||!Number.isInteger(naira*100)||naira<100||naira>5000000) return reply({error:"Enter an amount between ₦100 and ₦5,000,000."},400);
 const amountMinor=Math.round(naira*100);
 const admin=createClient(url,service,{auth:{persistSession:false,autoRefreshToken:false}});
 if(!user.email||!user.email_confirmed_at) return reply({error:"Verify your email address before making wallet deposits."},403);
 const keyDigest=await crypto.subtle.digest("SHA-256",new TextEncoder().encode(user.id));
 const userKey=[...new Uint8Array(keyDigest)].map(x=>x.toString(16).padStart(2,"0")).join("");
 const {data:allowed,error:rateError}=await admin.rpc("consume_edge_rate_limit",{p_scope:"wallet_topup",p_key_hash:userKey,p_limit:5,p_window_seconds:60});
 if(rateError) return reply({error:"Wallet deposits are temporarily unavailable."},503);
 if(!allowed) return reply({error:"Too many deposit attempts. Wait a minute and retry."},429);
 const reference="OBW-"+crypto.randomUUID().replaceAll("-","").toUpperCase();
 const {error:insertError}=await admin.from("customer_wallet_topups").insert({user_id:user.id,amount_minor:amountMinor,reference,status:"pending"});
 if(insertError) return reply({error:"Could not prepare wallet deposit."},500);
 const response=await fetch("https://api.paystack.co/transaction/initialize",{
  method:"POST",headers:{Authorization:"Bearer "+secret,"Content-Type":"application/json"},
  body:JSON.stringify({email:user.email,amount:amountMinor,currency:"NGN",reference,metadata:{purpose:"omnibiz_customer_wallet_topup",user_id:user.id},callback_url:"https://omnibiz-platform.philipssamuel127.workers.dev/wallet.html"})
 });
 const result=await response.json().catch(()=>({}));
 if(!response.ok||!result.status||!result.data?.authorization_url){
  await admin.from("customer_wallet_topups").update({status:"failed"}).eq("reference",reference).eq("status","pending");
  return reply({error:"Paystack could not start the deposit. Please retry."},502);
 }
 return reply({authorization_url:result.data.authorization_url,reference,amount:naira},200);
});