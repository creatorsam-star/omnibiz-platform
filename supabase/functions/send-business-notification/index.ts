import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "npm:@supabase/supabase-js@2";

const cors={"Access-Control-Allow-Origin":"*","Access-Control-Allow-Headers":"authorization, x-client-info, apikey, content-type","Access-Control-Allow-Methods":"POST, OPTIONS"};
const reply=(body:unknown,status=200)=>new Response(JSON.stringify(body),{status,headers:{...cors,"Content-Type":"application/json"}});
const escapeHtml=(v:unknown)=>String(v??"").replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]!));
const subjects:Record<string,string>={order_created:"New order received",payment_received:"Payment confirmed",order_dispatched:"Order dispatched",order_delivered:"Order delivered"};
const preference:Record<string,string>={order_created:"email_order_created",payment_received:"email_payment_received",order_dispatched:"email_order_dispatched",order_delivered:"email_order_delivered"};

Deno.serve(async(req:Request)=>{
 if(req.method==="OPTIONS")return new Response("ok",{headers:cors});
 if(req.method!=="POST")return reply({error:"Method not allowed"},405);
 const url=Deno.env.get("SUPABASE_URL"),anon=Deno.env.get("SUPABASE_ANON_KEY"),service=Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
 const brevoKey=Deno.env.get("BREVO_API_KEY"),from=Deno.env.get("BREVO_FROM_EMAIL");
 if(!url||!anon||!service)return reply({error:"Server configuration unavailable"},503);
 if(!brevoKey||!from)return reply({error:"Email notifications are not configured. Add BREVO_API_KEY and BREVO_FROM_EMAIL in Supabase Function Secrets."},503);
 const authorization=req.headers.get("Authorization")||"";
 if(!authorization.startsWith("Bearer "))return reply({error:"Sign in required"},401);
 const userClient=createClient(url,anon,{global:{headers:{Authorization:authorization}},auth:{persistSession:false,autoRefreshToken:false}});
 const {data:{user},error:userError}=await userClient.auth.getUser();
 if(userError||!user)return reply({error:"Invalid session"},401);
 let body:any;try{body=await req.json()}catch{return reply({error:"Invalid JSON"},400)}
 const businessId=typeof body.business_id==="string"?body.business_id:"";
 const orderId=typeof body.order_id==="string"?body.order_id:"";
 const eventType=typeof body.event_type==="string"?body.event_type:"";
 if(!/^[0-9a-f-]{36}$/i.test(businessId)||!/^[0-9a-f-]{36}$/i.test(orderId)||!preference[eventType])return reply({error:"Invalid notification request"},400);
 const {data:allowed,error:roleError}=await userClient.rpc("has_business_role",{target_business:businessId,allowed_roles:["owner","admin"]});
 if(roleError||!allowed)return reply({error:"Owner or admin access required"},403);
 const admin=createClient(url,service,{auth:{persistSession:false,autoRefreshToken:false}});
 const [{data:prefs,error:prefsError},{data:business,error:businessError},{data:order,error:orderError}]=await Promise.all([
  admin.from("notification_preferences").select("*").eq("business_id",businessId).maybeSingle(),
  admin.from("businesses").select("name").eq("id",businessId).maybeSingle(),
  admin.from("orders").select("id,reference,status,total,customer:customers(name,email)").eq("id",orderId).eq("business_id",businessId).maybeSingle()
 ]);
 if(prefsError||businessError||orderError)return reply({error:"Could not load notification details"},500);
 if(!business||!order)return reply({error:"Order or business not found"},404);
 if(prefs&&prefs[preference[eventType]]===false)return reply({sent:false,skipped:true,reason:"This notification is disabled."});
 const recipient=(prefs?.owner_email||user.email||"").trim();
 if(!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(recipient))return reply({error:"Set a valid notification email in Business Settings."},400);
 const customer=Array.isArray(order.customer)?order.customer[0]:order.customer;
 const subject=subjects[eventType]+" · "+business.name;
 const details=[["Business",business.name],["Order",order.reference],["Customer",customer?.name||"Customer"],["Order status",order.status],["Amount","NGN "+Number(order.total).toLocaleString("en-NG",{minimumFractionDigits:2})]];
 const rows=details.map(([k,v])=>"<tr><td style='padding:8px;color:#667085'>"+escapeHtml(k)+"</td><td style='padding:8px;font-weight:600'>"+escapeHtml(v)+"</td></tr>").join("");
 const log=await admin.from("notification_events").insert({business_id:businessId,order_id:orderId,event_type:eventType,recipient_email:recipient,channel:"email",status:"queued"}).select("id").single();
 if(log.error)return reply({error:"Could not create notification log"},500);
 const senderMatch=from.match(/^(.*?)\s*<([^<>]+)>$/);const sender=senderMatch?{name:senderMatch[1].trim()||"OmniBiz",email:senderMatch[2].trim()}:{name:"OmniBiz",email:from.trim()};const response=await fetch("https://api.brevo.com/v3/smtp/email",{method:"POST",headers:{accept:"application/json","api-key":brevoKey,"content-type":"application/json"},body:JSON.stringify({sender,to:[{email:recipient}],subject,htmlContent:"<div style='font-family:Arial,sans-serif;max-width:600px;margin:auto;color:#101828'><h2>"+escapeHtml(subject)+"</h2><p>An update from your OmniBiz workspace.</p><table style='width:100%;border-collapse:collapse'>"+rows+"</table><p style='color:#667085;font-size:12px'>This is an automated business notification.</p></div>"})});
 const result=await response.json().catch(()=>({}));
 if(!response.ok){await admin.from("notification_events").update({status:"failed",error_message:String(result.message||"Email provider rejected the request").slice(0,500)}).eq("id",log.data.id);return reply({error:"Email could not be sent. Check your Brevo sender setup and credentials."},502)}
 await admin.from("notification_events").update({status:"sent",provider_reference:result.messageId||null,sent_at:new Date().toISOString()}).eq("id",log.data.id);
 // Send order dispatch/delivery updates to the customer contact on the order as well.
 const customerEmail=String(customer?.email||"").trim();
 let customerNotified=false;
 if(customerEmail && ["order_dispatched","order_delivered"].includes(eventType) && customerEmail.toLowerCase()!==recipient.toLowerCase()){
  const {data:priorCustomer}=await admin.from("notification_events").select("id,status").eq("business_id",businessId).eq("order_id",orderId).eq("event_type",eventType).eq("recipient_email",customerEmail).order("created_at",{ascending:false}).limit(1).maybeSingle();
  if(priorCustomer?.status==="sent"){customerNotified=true}
  else {
   let customerEventId=priorCustomer?.id;
   if(customerEventId){await admin.from("notification_events").update({status:"queued",error_message:null}).eq("id",customerEventId)}
   else {const {data:newEvent}=await admin.from("notification_events").insert({business_id:businessId,order_id:orderId,event_type:eventType,recipient_email:customerEmail,channel:"email",status:"queued"}).select("id").single();customerEventId=newEvent?.id}
   if(customerEventId){
    const customerSubject=eventType==="order_dispatched"?"Your order has been dispatched":"Seller marked your order delivered";
    const customerPortalUrl="https://omnibiz-platform.philipssamuel127.workers.dev/customer-portal.html";
    const customerHtml=eventType==="order_delivered"
      ? "<div style='font-family:Arial,sans-serif;max-width:600px;margin:auto;color:#101828'><h2>Seller marked your order delivered</h2><p>Hello "+escapeHtml(customer?.name||"there")+",</p><p>The seller has marked order <strong>"+escapeHtml(order.reference)+"</strong> from "+escapeHtml(business.name)+" as delivered.</p><p><strong>This is not your receipt confirmation.</strong> Please confirm only after you have physically received all the goods.</p><p><a href='"+customerPortalUrl+"' style='display:inline-block;padding:12px 18px;background:#175cd3;color:white;text-decoration:none;border-radius:8px'>Open My Orders and confirm receipt</a></p><p>If you have not received the goods, do not confirm receipt. Contact the seller or use the order support options.</p></div>"
      : "<div style='font-family:Arial,sans-serif;max-width:600px;margin:auto;color:#101828'><h2>"+escapeHtml(customerSubject)+"</h2><p>Hello "+escapeHtml(customer?.name||"there")+",</p><p>Your order <strong>"+escapeHtml(order.reference)+"</strong> from "+escapeHtml(business.name)+" has been dispatched.</p><p>Thank you for shopping with us.</p><p><a href='"+customerPortalUrl+"'>Open My Orders</a></p></div>";
    const customerResponse=await fetch("https://api.brevo.com/v3/smtp/email",{method:"POST",headers:{accept:"application/json","api-key":brevoKey,"content-type":"application/json"},body:JSON.stringify({sender,to:[{email:customerEmail}],subject:customerSubject+" · "+business.name,htmlContent:customerHtml})});
    const customerResult=await customerResponse.json().catch(()=>({}));
    await admin.from("notification_events").update(customerResponse.ok?{status:"sent",provider_reference:customerResult.messageId||null,sent_at:new Date().toISOString(),error_message:null}:{status:"failed",error_message:String(customerResult.message||"Customer email provider rejected the request").slice(0,500)}).eq("id",customerEventId);
    customerNotified=customerResponse.ok;
   }
  }
 }
 return reply({sent:true,event_id:log.data.id,customer_notified:customerNotified});
});