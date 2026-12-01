import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "npm:@supabase/supabase-js@2";
const cors={"Access-Control-Allow-Origin":"*","Access-Control-Allow-Headers":"authorization, apikey, content-type","Access-Control-Allow-Methods":"GET, POST, OPTIONS"};
const reply=(body:unknown,status=200)=>new Response(JSON.stringify(body),{status,headers:{...cors,"Content-Type":"application/json"}});
Deno.serve(async(req:Request)=>{
 if(req.method==="OPTIONS")return new Response("ok",{headers:cors});
 if(!["GET","POST"].includes(req.method))return reply({error:"Method not allowed"},405);
 const url=Deno.env.get("SUPABASE_URL"),service=Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
 if(!url||!service)return reply({error:"Portal is not configured"},503);
 const auth=req.headers.get("Authorization")||"";if(!auth.startsWith("Bearer "))return reply({error:"Sign in to your customer account"},401);
 const admin=createClient(url,service,{auth:{persistSession:false,autoRefreshToken:false}});
 const {data:{user},error:userError}=await admin.auth.getUser(auth.slice(7));
 if(userError||!user?.email)return reply({error:"Your sign-in link is invalid or expired"},401);
 const email=user.email.trim().toLowerCase();
 if(req.method==="POST"){
  let body:any;try{body=await req.json()}catch{return reply({error:"Invalid request"},400)}
  const {order_id,order_item_id,rating,review_text}=body||{};
  if(typeof order_id!=="string"||typeof order_item_id!=="string"||!Number.isInteger(rating)||rating<1||rating>5||String(review_text||"").length>1200)return reply({error:"Check the review details"},400);
  const {data:order,error}=await admin.from("orders").select("id,business_id,customer_id,customers!inner(id,email),order_items!inner(id,product_id,item_name)").eq("id",order_id).eq("order_items.id",order_item_id).eq("customers.email",email).maybeSingle();
  if(error||!order)return reply({error:"This order does not belong to your account"},403);
  const {data:paid}=await admin.from("payment_records").select("id").eq("order_id",order.id).eq("business_id",order.business_id).eq("status","verified").limit(1);
  if(!paid?.length)return reply({error:"Reviews are available after payment is verified"},403);
  const item=(order.order_items||[]).find((x:any)=>x.id===order_item_id);if(!item)return reply({error:"Order item not found"},404);
  const {data:review,error:insertError}=await admin.from("product_reviews").insert({business_id:order.business_id,customer_id:order.customer_id,order_id:order.id,order_item_id,product_id:item.product_id,rating,review_text:String(review_text||"").trim()||null}).select("id,moderation_status").single();
  if(insertError)return reply({error:insertError.code==="23505"?"You have already reviewed this item.":insertError.message},400);
  return reply({review});
 }
 const {data:customers,error}=await admin.from("customers").select("id,business_id,name").in("email",[...new Set([email,user.email.trim()])]);
 if(error)return reply({error:"Could not load customer profile"},500);
 if(!customers?.length)return reply({error:"No customer profile matches this email yet. Place an order with this email first."},404);
 const accounts=[];
 for(const customer of customers){
  const [{data:business},{data:orders},{data:wallet},{data:ledger}]=await Promise.all([
   admin.from("businesses").select("name,storefront_slug,currency").eq("id",customer.business_id).maybeSingle(),
   admin.from("orders").select("id,reference,status,total,created_at,order_items(id,item_name,quantity,unit_price,product_id)").eq("business_id",customer.business_id).eq("customer_id",customer.id).order("created_at",{ascending:false}).limit(50),
   admin.from("customer_loyalty_accounts").select("points_balance,lifetime_points").eq("customer_id",customer.id).maybeSingle(),
   admin.from("customer_loyalty_ledger").select("points,reason,created_at").eq("customer_id",customer.id).order("created_at",{ascending:false}).limit(20)
  ]);
  const ids=(orders||[]).map((o:any)=>o.id);const {data:payments}=ids.length?await admin.from("payment_records").select("order_id,status,method,paid_at").in("order_id",ids):{data:[]};
  accounts.push({customer:{id:customer.id,name:customer.name},business,orders:(orders||[]).map((o:any)=>({...o,payments:(payments||[]).filter((p:any)=>p.order_id===o.id)})),loyalty:wallet||{points_balance:0,lifetime_points:0},ledger:ledger||[]});
 }
 return reply({email,accounts});
});