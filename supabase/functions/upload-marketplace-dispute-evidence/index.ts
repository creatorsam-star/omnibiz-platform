import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "npm:@supabase/supabase-js@2";
import { notifyMarketplaceDispute } from "../_shared/marketplace-dispute-notifications.ts";

const BUCKET = "marketplace-dispute-evidence";
const MAX_BYTES = 10 * 1024 * 1024;
const TYPES: Record<string,string> = {
  "image/jpeg":"jpg", "image/png":"png", "image/webp":"webp",
  "application/pdf":"pdf", "video/mp4":"mp4"
};
const cors = {
  "Access-Control-Allow-Origin":"*",
  "Access-Control-Allow-Headers":"authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods":"POST, OPTIONS"
};
const reply = (body:unknown,status=200) => new Response(JSON.stringify(body), {
  status, headers:{...cors,"Content-Type":"application/json"}
});
const hex = (bytes:Uint8Array) => [...bytes].map(x=>x.toString(16).padStart(2,"0")).join("");

function signatureMatches(type:string,b:Uint8Array) {
  if(type==="image/jpeg") return b[0]===0xff && b[1]===0xd8 && b[2]===0xff;
  if(type==="image/png") return b.length>=8 && [137,80,78,71,13,10,26,10].every((v,i)=>b[i]===v);
  if(type==="image/webp") return b.length>=12 && String.fromCharCode(...b.slice(0,4))==="RIFF" && String.fromCharCode(...b.slice(8,12))==="WEBP";
  if(type==="application/pdf") return String.fromCharCode(...b.slice(0,5))==="%PDF-";
  if(type==="video/mp4") return b.length>=12 && String.fromCharCode(...b.slice(4,8))==="ftyp";
  return false;
}

Deno.serve(async (req:Request) => {
  if(req.method==="OPTIONS") return new Response("ok",{headers:cors});
  if(req.method!=="POST") return reply({error:"Method not allowed"},405);
  const url=Deno.env.get("SUPABASE_URL"), key=Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if(!url||!key) return reply({error:"Evidence upload is temporarily unavailable."},503);
  const db=createClient(url,key,{auth:{persistSession:false,autoRefreshToken:false}});
  const ip=req.headers.get("cf-connecting-ip")||req.headers.get("x-forwarded-for")?.split(",")[0]?.trim()||"unknown";
  const ipHash=hex(new Uint8Array(await crypto.subtle.digest("SHA-256",new TextEncoder().encode(ip))));
  const {data:allowed,error:rateError}=await db.rpc("consume_edge_rate_limit",{
    p_scope:"marketplace_dispute_evidence",p_key_hash:ipHash,p_limit:12,p_window_seconds:900
  });
  if(rateError) return reply({error:"Evidence upload is temporarily unavailable."},503);
  if(!allowed) return reply({error:"Too many uploads. Please wait and try again."},429);

  let form:FormData;
  try { form=await req.formData(); } catch { return reply({error:"Invalid upload form."},400); }
  const reference=String(form.get("reference")||"").trim().toUpperCase();
  const token=String(form.get("confirmation_token")||"").trim();
  const file=form.get("file");
  if(!/^OB-[A-F0-9]{20}$/.test(reference)||!/^[a-f0-9]{64}$/i.test(token)||!(file instanceof File))
    return reply({error:"Use the private order tracking link to attach evidence."},400);
  if(file.size<1||file.size>MAX_BYTES) return reply({error:"Each file must be 10 MB or smaller."},413);
  const type=file.type.toLowerCase();
  if(!TYPES[type]) return reply({error:"Allowed files: JPG, PNG, WebP, PDF or MP4."},415);
  const bytes=new Uint8Array(await file.arrayBuffer());
  if(!signatureMatches(type,bytes)) return reply({error:"The file content does not match its file type."},415);

  const tokenHash=hex(new Uint8Array(await crypto.subtle.digest("SHA-256",new TextEncoder().encode(token))));
  // Resolve by public reference, then validate the private token against that exact order.
  const {data:order,error:orderError}=await db.from("orders").select("id,business_id").eq("reference",reference).maybeSingle();
  if(orderError||!order) return reply({error:"Order not found."},404);
  const {data:valid,error:validError}=await db.rpc("validate_order_dispute_token",{
    target_order:order.id,target_hash:tokenHash
  });
  if(validError||!valid||valid.length===0) return reply({error:"Your private tracking link is invalid or expired."},403);
  const {data:dispute,error:disputeError}=await db.from("marketplace_disputes")
    .select("id,status,business_id").eq("order_id",order.id).maybeSingle();
  if(disputeError||!dispute) return reply({error:"Open a dispute before attaching evidence."},409);
  if(dispute.status!=="open"&&dispute.status!=="under_review"&&dispute.status!=="awaiting_buyer")
    return reply({error:"This dispute is no longer accepting evidence."},409);
  const {count}=await db.from("marketplace_dispute_evidence").select("id",{count:"exact",head:true}).eq("dispute_id",dispute.id);
  if((count||0)>=10) return reply({error:"A dispute can contain up to 10 evidence files."},409);

  const objectPath=`${dispute.id}/buyer/${crypto.randomUUID()}.${TYPES[type]}`;
  const {error:uploadError}=await db.storage.from(BUCKET).upload(objectPath,bytes,{
    contentType:type,upsert:false,cacheControl:"0"
  });
  if(uploadError) return reply({error:"The file could not be stored. Please retry."},500);
  const {data:record,error:insertError}=await db.from("marketplace_dispute_evidence").insert({
    dispute_id:dispute.id,business_id:dispute.business_id,uploaded_by_type:"buyer",
    uploaded_by:null,object_path:objectPath,content_type:type,file_size_bytes:file.size
  }).select("id").single();
  if(insertError) {
    await db.storage.from(BUCKET).remove([objectPath]);
    return reply({error:"The evidence record could not be saved."},500);
  }
  const {data:event,error:eventError}=await db.from("marketplace_dispute_events").insert({
    dispute_id:dispute.id,business_id:dispute.business_id,actor_type:"buyer",
    event_type:"evidence_added",message:"Buyer attached evidence.",metadata:{evidence_id:record.id}
  }).select("id").single();
  if(eventError) console.error("Evidence event could not be recorded",eventError.message);
  else if(event?.id) await notifyMarketplaceDispute(db,event.id);
  return reply({message:"Evidence attached successfully.",evidence_id:record.id},201);
});