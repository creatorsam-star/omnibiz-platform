import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "npm:@supabase/supabase-js@2";
const cors={"Access-Control-Allow-Origin":"*","Access-Control-Allow-Headers":"authorization, x-client-info, apikey, content-type","Access-Control-Allow-Methods":"POST, OPTIONS"};
const reply=(body:unknown,status=200)=>new Response(JSON.stringify(body),{status,headers:{...cors,"Content-Type":"application/json"}});
Deno.serve(async(req:Request)=>{
 if(req.method==="OPTIONS")return new Response("ok",{headers:cors});
 if(req.method!=="POST")return reply({error:"Method not allowed"},405);
 const url=Deno.env.get("SUPABASE_URL"),key=Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
 if(!url||!key)return reply({error:"Seller reviews are temporarily unavailable."},503);
 let body:any;try{body=await req.json()}catch{return reply({error:"Invalid request."},400)}
 const reference=typeof body.reference==="string"?body.reference.trim().toUpperCase():"";
 const token=typeof body.confirmation_token==="string"?body.confirmation_token.trim().toLowerCase():"";
 const rating=Number(body.rating),reviewText=typeof body.review_text==="string"?body.review_text.trim():"";
 if(!/^OB-[A-F0-9]{20}$/.test(reference)||!/^[a-f0-9]{64}$/.test(token)||!Number.isInteger(rating)||rating<1||rating>5||reviewText.length>1000)return reply({error:"Please provide a valid rating and review."},400);
 const db=createClient(url,key,{auth:{persistSession:false,autoRefreshToken:false}});
 const {data:order,error:orderError}=await db.from("orders").select("id,business_id,customer_id,customer_confirmed_at").eq("reference",reference).maybeSingle();
 if(orderError)return reply({error:"Could not verify this order."},500);
 if(!order||!order.customer_confirmed_at)return reply({error:"You can rate the seller only after confirming successful delivery."},403);
 const digest=await crypto.subtle.digest("SHA-256",new TextEncoder().encode(token));
 const tokenHash=[...new Uint8Array(digest)].map(x=>x.toString(16).padStart(2,"0")).join("");
 const {data:stored,error:tokenError}=await db.schema("private").from("order_confirmation_tokens").select("token_hash,expires_at,consumed_at").eq("order_id",order.id).maybeSingle();
 if(tokenError||!stored||stored.token_hash!==tokenHash||!stored.consumed_at||new Date(stored.expires_at).getTime()<Date.now())return reply({error:"Use the private delivery-confirmation link for this order."},403);
 const {data:existing,error:existingError}=await db.from("seller_reviews").select("id").eq("order_id",order.id).maybeSingle();
 if(existingError)return reply({error:"Could not check your previous review."},500);
 if(existing)return reply({message:"You have already rated this seller. Thank you!"},200);
 const {error:insertError}=await db.from("seller_reviews").insert({business_id:order.business_id,order_id:order.id,customer_id:order.customer_id,rating,review_text:reviewText||null});
 if(insertError)return reply({error:"Your rating could not be saved. Please try again."},500);
 return reply({message:"Thank you for rating the seller!"},201);
});