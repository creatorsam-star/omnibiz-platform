import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "npm:@supabase/supabase-js@2";
import { notifyMarketplaceDispute } from "../_shared/marketplace-dispute-notifications.ts";
const cors={"Access-Control-Allow-Origin":"*","Access-Control-Allow-Headers":"authorization, x-client-info, apikey, content-type","Access-Control-Allow-Methods":"POST, OPTIONS"};
const reply=(body:unknown,status=200)=>new Response(JSON.stringify(body),{status,headers:{...cors,"Content-Type":"application/json"}});
Deno.serve(async(req:Request)=>{
 if(req.method==="OPTIONS")return new Response("ok",{headers:cors});
 if(req.method!=="POST")return reply({error:"Method not allowed"},405);
 const url=Deno.env.get("SUPABASE_URL"),key=Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
 if(!url||!key)return reply({error:"Dispute support is temporarily unavailable."},503);
 const db=createClient(url,key,{auth:{persistSession:false,autoRefreshToken:false}});
 const ip=req.headers.get("cf-connecting-ip")||req.headers.get("x-forwarded-for")?.split(",")[0]?.trim()||"unknown";
 const digest=await crypto.subtle.digest("SHA-256",new TextEncoder().encode(ip));
 const ipHash=[...new Uint8Array(digest)].map(x=>x.toString(16).padStart(2,"0")).join("");
 const {data:allowed,error:rateError}=await db.rpc("consume_edge_rate_limit",{p_scope:"marketplace_dispute_open",p_key_hash:ipHash,p_limit:5,p_window_seconds:300});
 if(rateError)return reply({error:"Dispute support is temporarily unavailable."},503);
 if(!allowed)return reply({error:"Too many attempts. Please wait and try again."},429);
 let body:any;try{body=await req.json()}catch{return reply({error:"Invalid request."},400)}
 const reference=String(body.reference||"").trim().toUpperCase(),token=String(body.confirmation_token||"").trim();
 const category=String(body.category||"other"),description=String(body.description||"").trim();
 if(!/^OB-[A-F0-9]{20}$/.test(reference)||!/^[a-f0-9]{64}$/i.test(token))return reply({error:"Use the private order tracking link to report a problem."},400);
 if(!["not_received","wrong_item","damaged_item","missing_items","seller_non_delivery","buyer_misconduct","payment_issue","other"].includes(category)||description.length<10||description.length>5000)return reply({error:"Choose a problem type and describe it in at least 10 characters."},400);
 const {data:order,error:orderError}=await db.from("orders").select("id,status").eq("reference",reference).maybeSingle();
 if(orderError||!order)return reply({error:"Order not found."},404);
 const tokenBytes=await crypto.subtle.digest("SHA-256",new TextEncoder().encode(token));
 const tokenHash=[...new Uint8Array(tokenBytes)].map(x=>x.toString(16).padStart(2,"0")).join("");
 const {data,error}=await db.rpc("open_marketplace_dispute_with_token",{target_order:order.id,target_hash:tokenHash,target_category:category,target_description:description});
 if(error){
  if(error.code==="23505"||/duplicate key/i.test(error.message||""))return reply({error:"A dispute has already been opened for this order. Contact OmniBiz support if you need to add more information."},409);
  if(/Invalid or expired private order token/i.test(error.message||""))return reply({error:"Your private tracking link is invalid or has expired."},403);
  if(/Cancelled orders/i.test(error.message||""))return reply({error:"A cancelled order cannot be disputed."},409);
  return reply({error:"We could not open the dispute. Please retry or contact support."},400);
 }
 const disputeId=data?.[0]?.dispute_id;
 if(disputeId){
  const {data:event}=await db.from("marketplace_dispute_events").select("id").eq("dispute_id",disputeId).eq("event_type","opened").order("created_at",{ascending:false}).limit(1).maybeSingle();
  if(event?.id)await notifyMarketplaceDispute(db,event.id);
 }
 return reply({message:"Your dispute has been submitted. OmniBiz support will review the case.",dispute_id:disputeId,status:"open"},201);
});