import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "npm:@supabase/supabase-js@2";
const cors={"Access-Control-Allow-Origin":"*","Access-Control-Allow-Headers":"authorization, x-client-info, apikey, content-type","Access-Control-Allow-Methods":"POST, OPTIONS"};
const reply=(body:unknown,status=200)=>new Response(JSON.stringify(body),{status,headers:{...cors,"Content-Type":"application/json"}});
async function sendStorefrontOrderNotifications(db: any, input: any) {
  const apiKey = Deno.env.get("BREVO_API_KEY");
  const fromValue = Deno.env.get("BREVO_FROM_EMAIL");
  if (!apiKey || !fromValue) return;
  const { data: prefs, error } = await db.from("notification_preferences")
    .select("owner_email,email_order_created,email_customer_receipt")
    .eq("business_id", input.businessId).maybeSingle();
  if (error) { console.error("Could not load storefront notification preferences", { orderId: input.orderId }); return; }
  const senderMatch = fromValue.match(/^(.*?)\s*<([^<>]+)>$/);
  const sender = senderMatch ? { name: senderMatch[1].trim() || "OmniBiz", email: senderMatch[2].trim() } : { name: "OmniBiz", email: fromValue.trim() };
  const esc = (v: unknown) => String(v ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
  const send = async (eventType: string, recipient: string, subject: string, htmlContent: string) => {
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(recipient)) return;
    const { data: log, error: logError } = await db.from("notification_events").insert({
      business_id: input.businessId, order_id: input.orderId, event_type: eventType,
      recipient_email: recipient, channel: "email", status: "queued"
    }).select("id").single();
    if (logError || !log) return;
    try {
      const response = await fetch("https://api.brevo.com/v3/smtp/email", {
        method: "POST",
        headers: { accept: "application/json", "api-key": apiKey, "content-type": "application/json" },
        body: JSON.stringify({ sender, to: [{ email: recipient }], subject, htmlContent })
      });
      const result = await response.json().catch(() => ({}));
      await db.from("notification_events").update(response.ok
        ? { status: "sent", provider_reference: result.messageId || null, sent_at: new Date().toISOString() }
        : { status: "failed", error_message: String(result.message || "Brevo rejected email").slice(0, 500) }
      ).eq("id", log.id);
    } catch (e) {
      await db.from("notification_events").update({ status: "failed", error_message: String(e).slice(0, 500) }).eq("id", log.id);
    }
  };
  const owner = String(prefs?.owner_email || "").trim();
  const total = "NGN " + Number(input.amount).toLocaleString("en-NG", { minimumFractionDigits: 2 });
  const delivery = "NGN " + Number(input.deliveryFee || 0).toLocaleString("en-NG", { minimumFractionDigits: 2 });
  const details = "<p>Order: <strong>" + esc(input.reference) + "</strong></p><p>Customer: " + esc(input.customerName) + "</p><p>Delivery / transport: " + esc(delivery) + "</p><p>Total: " + esc(total) + "</p><p>Payment: " + esc(input.paymentMethod.replaceAll("_", " ")) + "</p>";
  if (owner && prefs?.email_order_created !== false) await send("order_created", owner, "New storefront order · " + input.businessName, "<h2>New order received</h2>" + details);
  if (input.customerEmail && prefs?.email_customer_receipt !== false && input.customerEmail.toLowerCase() !== owner.toLowerCase()) {
    await send("customer_receipt", input.customerEmail, "Your order confirmation · " + input.businessName, "<h2>Thank you for your order</h2><p>Hello " + esc(input.customerName) + ", your order was received.</p>" + details + "<p>Keep this reference for tracking: " + esc(input.reference) + "</p>");
  }
}

Deno.serve(async(req:Request)=>{
if(req.method==="OPTIONS")return new Response("ok",{headers:cors});
if(req.method!=="POST")return reply({error:"Method not allowed"},405);
const url=Deno.env.get("SUPABASE_URL"),key=Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
if(!url||!key)return reply({error:"Order checkout is not configured yet."},503);
const db=createClient(url,key,{auth:{persistSession:false,autoRefreshToken:false}});
const anonKey=Deno.env.get("SUPABASE_ANON_KEY")||"";
const authHeader=req.headers.get("Authorization")||"";
const bearer=authHeader.replace(/^Bearer\s+/i,"");
let buyerUser:any=null,walletClient:any=null;
if(bearer&&anonKey){
 walletClient=createClient(url,anonKey,{global:{headers:{Authorization:authHeader}},auth:{persistSession:false,autoRefreshToken:false}});
 const {data:{user}}=await walletClient.auth.getUser(bearer);
 buyerUser=user||null;
}
const ip=req.headers.get("cf-connecting-ip")||req.headers.get("x-forwarded-for")?.split(",")[0]?.trim()||"unknown";
const digest=await crypto.subtle.digest("SHA-256",new TextEncoder().encode(ip));
const keyHash=[...new Uint8Array(digest)].map(x=>x.toString(16).padStart(2,"0")).join("");
const {data:allowed,error:rateError}=await db.rpc("consume_edge_rate_limit",{p_scope:"storefront_checkout",p_key_hash:keyHash,p_limit:6,p_window_seconds:60});
if(rateError)return reply({error:"Checkout is temporarily unavailable. Please retry shortly."},503);
if(!allowed)return reply({error:"Too many checkout attempts. Wait a minute and retry."},429);
let body:any;try{body=await req.json()}catch{return reply({error:"Invalid JSON"},400)}const paymentMethod=String(body.payment_method||"cash_on_delivery");if(!["cash_on_delivery","wallet","pay_before_delivery"].includes(paymentMethod))return reply({error:"Unsupported payment method."},400);if(paymentMethod==="pay_before_delivery"&&!/^sk_(test|live)_/.test(Deno.env.get("PAYSTACK_SECRET_KEY")||""))return reply({error:"Online checkout is disabled until a valid Paystack test or live secret key is configured."},503);if(paymentMethod==="wallet"&&!buyerUser)return reply({error:"Sign in to pay with your OmniBiz wallet."},401);if(paymentMethod==="wallet"&&!buyerUser.email_confirmed_at)return reply({error:"Verify your email address before paying with your OmniBiz wallet."},403);const slug=String(body.slug||"").trim().toLowerCase(),name=String(body.name||"").trim(),email=String(body.email||"").trim().toLowerCase(),phone=String(body.phone||"").trim(),address=String(body.delivery_address||"").trim(),code=String(body.discount_code||"").trim().toUpperCase(),items=Array.isArray(body.items)?body.items:[];if(body.website)return reply({error:"Invalid request"},400);if(!/^[a-z0-9][a-z0-9-]{2,39}$/.test(slug)||name.length<2||name.length>160||!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)||email.length>254||phone.length>40||address.length>500)return reply({error:"Check your store, name, email, phone and delivery details."},400);if(code&&!/^[A-Z0-9_-]{3,24}$/.test(code))return reply({error:"Invalid discount code format."},400);if(!items.length||items.length>15)return reply({error:"Cart must contain 1–15 products."},400);const quantities=new Map<string,{quantity:number;color:string}>();for(const item of items){if(typeof item.product_id!=="string"||!/^[0-9a-f-]{36}$/i.test(item.product_id))return reply({error:"Invalid product."},400);const q=Number(item.quantity);if(!Number.isInteger(q)||q<1||q>20||quantities.has(item.product_id))return reply({error:"Invalid quantity or duplicate product."},400);const selectedColor=typeof item.selected_color==="string"?item.selected_color.trim():"";quantities.set(item.product_id,{quantity:q,color:selectedColor})}const {data:b,error:be}=await db.from("businesses").select("id,name,currency,storefront_delivery_fee").eq("storefront_slug",slug).eq("storefront_enabled",true).maybeSingle();if(be)return reply({error:"Could not validate store."},500);if(!b)return reply({error:"Store unavailable."},404);if(b.currency!=="NGN")return reply({error:"Online checkout currently supports NGN stores only."},400);const ids=[...quantities.keys()],{data:ps,error:pe}=await db.from("products").select("id,business_id,name,price,cost_price,stock,colors").eq("business_id",b.id).in("id",ids).eq("is_active",true).eq("is_published",true);if(pe)return reply({error:"Could not validate cart."},500);if(!ps||ps.length!==ids.length)return reply({error:"A product is no longer available. Refresh the store."},409);let subtotal=0;for(const p of ps){const selection=quantities.get(p.id)!,q=selection.quantity,price=Number(p.price);if(selection.color&&!(Array.isArray(p.colors)&&p.colors.includes(selection.color)))return reply({error:"Selected colour is not available for "+p.name+"."},409);if(Array.isArray(p.colors)&&p.colors.length&&!selection.color)return reply({error:"Choose a colour for "+p.name+"."},400);if(Number(p.stock)<q)return reply({error:p.name+" does not have enough stock."},409);if(!Number.isFinite(price)||price<=0)return reply({error:p.name+" cannot be purchased online."},400);subtotal+=price*q}let discount=0,applied:string|null=null;if(code){const {data:d,error:de}=await db.rpc("redeem_storefront_discount",{target_business:b.id,target_code:code,target_subtotal:subtotal});if(de)return reply({error:de.message},400);discount=Number(d.discount_amount)||0;applied=String(d.code)}const deliveryFee=Number(b.storefront_delivery_fee||0);if(!Number.isFinite(deliveryFee)||deliveryFee<0||deliveryFee>1000000)return reply({error:"This store has an invalid delivery fee. Please contact the seller."},503);const total=Math.max(0,Math.round((subtotal-discount+deliveryFee)*100)/100),kobo=Math.round(total*100);if(!Number.isSafeInteger(kobo)||kobo<=0)return reply({error:"Order total must be greater than zero."},400);let createdCustomer=false;const escapedEmail=email.replace(/[\\%_]/g,"\\$&");let {data:c,error:ce}=await db.from("customers").select("id").eq("business_id",b.id).ilike("email",escapedEmail).limit(1).maybeSingle();if(ce)return reply({error:"Could not check customer history."},500);if(!c){const created=await db.from("customers").insert({business_id:b.id,name,email,phone:phone||null}).select("id").single();c=created.data;ce=created.error;if(ce||!c)return reply({error:"Could not save customer details."},500);createdCustomer=true;}const reference="OB-"+crypto.randomUUID().replaceAll("-","").slice(0,20).toUpperCase();const {data:o,error:oe}=await db.from("orders").insert({business_id:b.id,customer_id:c.id,reference,status:"pending",subtotal,total,delivery_fee:deliveryFee,discount_code:applied,discount_amount:discount,notes:"Placed through online storefront.",delivery_address:address||null,delivery_status:address?"pending":"not_required"}).select("id,reference").single();if(oe||!o){if(createdCustomer)await db.from("customers").delete().eq("id",c.id).eq("business_id",b.id);return reply({error:"Could not create order."},500)}const lines=ps.map((p:any)=>{const selection=quantities.get(p.id)!;return {order_id:o.id,product_id:p.id,item_name:p.name+(selection.color?" ("+selection.color+")":""),selected_color:selection.color||null,quantity:selection.quantity,unit_price:Number(p.price),unit_cost:p.cost_price===null?null:Number(p.cost_price)}});const {error:ie}=await db.from("order_items").insert(lines);if(ie){await db.from("orders").update({status:"cancelled"}).eq("id",o.id);return reply({error:"Could not save order items."},500)}const {error:re}=await db.rpc("reserve_storefront_order_stock",{target_order:o.id});if(re){await db.from("orders").update({status:"cancelled"}).eq("id",o.id);return reply({error:"Stock changed during checkout. Refresh and try again."},409)}const {error:pr}=await db.from("payment_records").insert({business_id:b.id,order_id:o.id,payer_name:name,amount:total,method:paymentMethod==="pay_before_delivery"?"card":"cash",reference,status:"pending"});if(pr){await db.from("orders").update({status:"cancelled"}).eq("id",o.id);return reply({error:"Could not prepare payment."},500)}
if(paymentMethod==="wallet"){
 const {error:debitError}=await walletClient.rpc("debit_customer_wallet",{p_amount_minor:kobo,p_reference:"OBW-ORDER-"+o.id,p_order_id:o.id,p_description:"Marketplace order "+o.reference});
 if(debitError){await db.from("orders").update({status:"cancelled"}).eq("id",o.id);await db.from("payment_records").update({status:"failed"}).eq("order_id",o.id);return reply({error:debitError.message?.includes("Insufficient")?"Your wallet balance is too low. Deposit money or choose cash on delivery.":"Wallet payment could not be completed."},402);}
 const {error:paidError}=await db.from("payment_records").update({method:"wallet",status:"verified",paid_at:new Date().toISOString()}).eq("order_id",o.id);
 if(paidError){
  await db.from("orders").update({status:"cancelled"}).eq("id",o.id);
  await db.from("payment_records").update({status:"failed"}).eq("order_id",o.id);
  return reply({error:"Wallet payment could not be recorded. The order was cancelled and a wallet refund was initiated. Reference "+o.reference},500);
 }
 const {error:orderUpdateError}=await db.from("orders").update({status:"processing"}).eq("id",o.id);
 if(orderUpdateError){
  await db.from("orders").update({status:"cancelled"}).eq("id",o.id);
  await db.from("payment_records").update({status:"failed"}).eq("order_id",o.id);
  return reply({error:"Order processing failed. The order was cancelled and a wallet refund was initiated. Reference "+o.reference},500);
 }
}
const confirmationToken=[...crypto.getRandomValues(new Uint8Array(32))].map(x=>x.toString(16).padStart(2,"0")).join("");const tokenDigest=await crypto.subtle.digest("SHA-256",new TextEncoder().encode(confirmationToken));const tokenHash=[...new Uint8Array(tokenDigest)].map(x=>x.toString(16).padStart(2,"0")).join("");const {error:tokenError}=await db.rpc("store_order_confirmation_token",{target_order:o.id,target_hash:tokenHash});if(tokenError){await db.from("orders").update({status:"cancelled"}).eq("id",o.id);await db.from("payment_records").update({status:"failed"}).eq("order_id",o.id);return reply({error:"Could not prepare your private delivery confirmation link. The order was cancelled; please try again."},500)}let authorizationUrl:string|null=null;
if(paymentMethod==="pay_before_delivery"){
 const paystackSecret=Deno.env.get("PAYSTACK_SECRET_KEY")!;
 const callbackUrl="https://omnibiz-platform.philipssamuel127.workers.dev/track-order.html?order_reference="+encodeURIComponent(o.reference);
 let initResponse:Response;
 try{
  initResponse=await fetch("https://api.paystack.co/transaction/initialize",{method:"POST",headers:{Authorization:"Bearer "+paystackSecret,"Content-Type":"application/json"},body:JSON.stringify({email,amount:kobo,reference,currency:"NGN",channels:["card","bank_transfer"],callback_url:callbackUrl,metadata:{order_id:o.id,order_reference:o.reference,business_id:b.id,source:"omnibiz_storefront"}})});
 }catch{
  await db.from("orders").update({status:"cancelled"}).eq("id",o.id);
  await db.from("payment_records").update({status:"failed"}).eq("order_id",o.id);
  return reply({error:"Could not connect to the payment provider. Your order was cancelled; please try again."},502);
 }
 const initialized=await initResponse.json().catch(()=>({}));
 const candidate=initialized?.data?.authorization_url;
 if(!initResponse.ok||!initialized?.status||typeof candidate!=="string"||!candidate.startsWith("https://checkout.paystack.com/")){
  await db.from("orders").update({status:"cancelled"}).eq("id",o.id);
  await db.from("payment_records").update({status:"failed"}).eq("order_id",o.id);
  return reply({error:"Paystack could not start checkout. Your order was cancelled; please try again."},502);
 }
 authorizationUrl=candidate;
}
try { await sendStorefrontOrderNotifications(db, { businessId: b.id, orderId: o.id, reference: o.reference, businessName: b.name, customerName: name, customerEmail: email, amount: total, deliveryFee, paymentMethod }); } catch (e) { console.error("Storefront order notification failed", { orderId: o.id, error: String(e) }); }
const message=paymentMethod==="wallet"?"Order placed and paid with your OmniBiz wallet.":paymentMethod==="pay_before_delivery"?"Order created. Complete payment securely before the seller dispatches it.":"Order placed. Pay cash when your order is delivered.";
return reply({order_reference:o.reference,confirmation_token:confirmationToken,payment_method:paymentMethod,authorization_url:authorizationUrl,message},201)});