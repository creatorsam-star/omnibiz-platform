import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "npm:@supabase/supabase-js@2";
import { notifyMarketplaceDispute } from "./notify.ts";
import { isSellerDisputeResponse } from "../marketplace-dispute-shared/validation.ts";

const cors={"Access-Control-Allow-Origin":"*","Access-Control-Allow-Headers":"authorization, x-client-info, apikey, content-type","Access-Control-Allow-Methods":"POST, OPTIONS"};
const reply=(body:unknown,status=200)=>new Response(JSON.stringify(body),{status,headers:{...cors,"Content-Type":"application/json"}});
Deno.serve(async(req:Request)=>{
 if(req.method==="OPTIONS")return new Response("ok",{headers:cors});
 if(req.method!=="POST")return reply({error:"Method not allowed"},405);
 const url=Deno.env.get("SUPABASE_URL"),serviceKey=Deno.env.get("SUPABASE_SERVICE_ROLE_KEY"),anonKey=Deno.env.get("SUPABASE_ANON_KEY");
 if(!url||!serviceKey||!anonKey)return reply({error:"Dispute replies are temporarily unavailable."},503);
 const authorization=req.headers.get("authorization")||"";
 const token=authorization.replace(/^Bearer\s+/i,"");
 if(!token)return reply({error:"Sign in to reply to this dispute."},401);
 const admin=createClient(url,serviceKey,{auth:{persistSession:false,autoRefreshToken:false}});
 const {data:userData,error:userError}=await admin.auth.getUser(token);
 const user=userData?.user;
 if(userError||!user)return reply({error:"Your session is invalid. Sign in again."},401);
 let body:any;try{body=await req.json()}catch{return reply({error:"Invalid request."},400)}
 const disputeId=String(body.dispute_id||"");
 const message=String(body.message||"").trim();
 if(!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(disputeId))
  return reply({error:"Invalid dispute."},400);
 if(!isSellerDisputeResponse(message))return reply({error:"Response must be between 3 and 5000 characters."},400);
 const digest=await crypto.subtle.digest("SHA-256",new TextEncoder().encode(user.id));
 const userHash=[...new Uint8Array(digest)].map(x=>x.toString(16).padStart(2,"0")).join("");
 const {data:allowed,error:rateError}=await admin.rpc("consume_edge_rate_limit",{p_scope:"marketplace_seller_dispute_reply",p_key_hash:userHash,p_limit:10,p_window_seconds:900});
 if(rateError)return reply({error:"Dispute replies are temporarily unavailable."},503);
 if(!allowed)return reply({error:"Too many replies. Please wait and try again."},429);
 const client=createClient(url,anonKey,{global:{headers:{Authorization:"Bearer "+token}},auth:{persistSession:false,autoRefreshToken:false}});
 const {data:eventId,error}=await client.rpc("add_marketplace_dispute_seller_response",{target_dispute:disputeId,target_message:message});
 if(error)return reply({error:error.message||"Could not send your response."},403);
 await notifyMarketplaceDispute(admin,String(eventId));
 return reply({message:"Your response has been sent.",event_id:eventId},201);
});
