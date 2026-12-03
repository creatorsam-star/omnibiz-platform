import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "npm:@supabase/supabase-js@2";

const cors={"Access-Control-Allow-Origin":"*","Access-Control-Allow-Headers":"authorization, x-client-info, apikey, content-type","Access-Control-Allow-Methods":"POST, OPTIONS"};
const reply=(body:unknown,status=200)=>new Response(JSON.stringify(body),{status,headers:{...cors,"Content-Type":"application/json"}});
Deno.serve(async(req:Request)=>{
 if(req.method==="OPTIONS")return new Response("ok",{headers:cors});
 if(req.method!=="POST")return reply({error:"Method not allowed"},405);
 const url=Deno.env.get("SUPABASE_URL"),key=Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
 if(!url||!key)return reply({error:"Evidence access is temporarily unavailable."},503);
 const auth=req.headers.get("authorization")||"";
 const token=auth.replace(/^Bearer\s+/i,"");
 if(!token)return reply({error:"Sign in to view dispute evidence."},401);
 const db=createClient(url,key,{auth:{persistSession:false,autoRefreshToken:false}});
 const {data:userData,error:userError}=await db.auth.getUser(token);
 const user=userData?.user;
 if(userError||!user)return reply({error:"Your session is invalid. Sign in again."},401);
 let body:any;try{body=await req.json()}catch{return reply({error:"Invalid request."},400)}
 const disputeId=String(body.dispute_id||"");
 if(!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(disputeId))
   return reply({error:"Invalid dispute."},400);
 const {data:dispute,error:disputeError}=await db.from("marketplace_disputes").select("id,business_id").eq("id",disputeId).maybeSingle();
 if(disputeError||!dispute)return reply({error:"Dispute not found."},404);
 const {data:membership,error:membershipError}=await db.from("business_members").select("role").eq("business_id",dispute.business_id).eq("user_id",user.id).maybeSingle();
 if(membershipError||!membership||!["owner","admin","staff"].includes(membership.role))
   return reply({error:"You do not have permission to view this evidence."},403);
 const {data:items,error:itemsError}=await db.from("marketplace_dispute_evidence").select("id,object_path,content_type,file_size_bytes,created_at").eq("dispute_id",disputeId).eq("business_id",dispute.business_id).order("created_at",{ascending:true}).limit(10);
 if(itemsError)return reply({error:"Could not load evidence."},500);
 const evidence=[];
 for(const item of items||[]){
   const {data:link,error:linkError}=await db.storage.from("marketplace-dispute-evidence").createSignedUrl(item.object_path,120);
   if(!linkError&&link?.signedUrl)evidence.push({id:item.id,content_type:item.content_type,file_size_bytes:item.file_size_bytes,created_at:item.created_at,url:link.signedUrl});
 }
 return reply({evidence},200);
});