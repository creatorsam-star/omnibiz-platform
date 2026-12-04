(()=>{
const $=id=>document.getElementById(id);
const money=minor=>new Intl.NumberFormat("en-NG",{style:"currency",currency:"NGN",maximumFractionDigits:2}).format(Number(minor||0)/100);
let billingInterval="month";
function cell(tr,value){const td=document.createElement("td");td.textContent=value??"—";tr.append(td)}
function card(title,value){const el=document.createElement("article");el.className="billing-card";const label=document.createElement("span"),strong=document.createElement("strong");label.textContent=title;strong.textContent=value;el.append(label,strong);return el}
async function start(){
 const ctx=await OmniBizCloud.requireContext(),c=ctx.client,b=ctx.business.id;
 const {error:entitlementError}=await c.rpc("claim_daily_ai_credits",{p_business_id:b});if(entitlementError)throw entitlementError;
 const [sub,plans,invoices,wallet,products,orders,customers,members]=await Promise.all([
  c.from("business_subscriptions").select("id,business_id,plan_code,status,current_period_start,current_period_end,cancel_at_period_end,provider").eq("business_id",b).maybeSingle(),
  c.from("subscription_plans").select("code,name,description,currency,monthly_price_minor,annual_price_minor,daily_ai_credits,max_team_members,features,sort_order").eq("is_public",true).order("sort_order"),
  c.from("subscription_invoices").select("id,plan_code,amount_minor,currency,status,provider_reference,created_at,paid_at").eq("business_id",b).order("created_at",{ascending:false}).limit(20),
  c.from("ai_credit_wallets").select("balance,daily_allowance,plan_code").eq("business_id",b).maybeSingle(),
  c.from("products").select("id",{count:"exact",head:true}).eq("business_id",b),
  c.from("orders").select("id",{count:"exact",head:true}).eq("business_id",b),
  c.from("customers").select("id",{count:"exact",head:true}).eq("business_id",b),
  c.from("business_members").select("user_id",{count:"exact",head:true}).eq("business_id",b)
 ]);
 for(const r of [sub,plans,invoices,wallet,products,orders,customers,members])if(r.error)throw r.error;
 const subscription=sub.data,planList=plans.data||[],current=planList.find(p=>p.code===subscription?.plan_code)||planList.find(p=>p.code==="free");
 $("currentPlan").textContent=current?.name||"Free";
 $("subscriptionStatus").textContent=(subscription?.status||"active").replaceAll("_"," ").toUpperCase();
 $("creditBalance").textContent=wallet.data?String(wallet.data.balance)+" credits":"Not provisioned";
 $("billingNotice").textContent="● "+ctx.business.name+" · Subscription records are protected and can only be changed by trusted billing services.";
 const grid=$("planGrid");grid.replaceChildren();
 planList.forEach(p=>{
  const el=document.createElement("article");el.className="plan-card"+(p.code===subscription?.plan_code?" current":"");
  const name=document.createElement("h2"),description=document.createElement("p"),price=document.createElement("div"),period=document.createElement("small"),features=document.createElement("ul"),button=document.createElement("button");
  name.textContent=p.name+(p.code===subscription?.plan_code?" · Current":"");description.className="billing-muted";description.textContent=p.description;
  const selectedPrice=billingInterval==="year"?p.annual_price_minor:p.monthly_price_minor;
  price.className="plan-price";price.textContent=selectedPrice===null?"Coming soon":selectedPrice===0?"Free":money(selectedPrice);
  period.className="billing-muted";period.textContent=selectedPrice===0?"No subscription fee":selectedPrice===null?"Price not configured":(billingInterval==="year"?"Per year · 2 months free":"Per month")+" · prepaid from wallet";
  (Array.isArray(p.features)?p.features:[]).forEach(feature=>{const li=document.createElement("li");li.textContent=feature;features.append(li)});
  button.type="button";
  const currentPaidActive=Boolean(subscription&&subscription.plan_code!=="free"&&subscription.current_period_end&&new Date(subscription.current_period_end).getTime()>Date.now());
  const purchasable=selectedPrice!==null&&Number(selectedPrice)>0&&p.code!==subscription?.plan_code&&!currentPaidActive;
  button.disabled=!purchasable;
  button.textContent=p.code===subscription?.plan_code?"Your current plan":currentPaidActive?"Available after current plan ends":purchasable?"Subscribe using wallet":"Included";
  if(purchasable)button.addEventListener("click",async()=>{
   button.disabled=true;button.textContent="Processing…";
   try{
    const {data,error}=await c.rpc("subscribe_business_with_wallet",{p_business_id:b,p_plan_code:p.code,p_billing_interval:billingInterval});
    if(error)throw error;
    $("billingNotice").textContent="Subscription activated. Paid "+money(data?.[0]?.amount_minor??selectedPrice)+" from your OmniBiz wallet.";
    await start();
   }catch(e){$("billingNotice").textContent=e.message||"Could not activate subscription.";button.disabled=false;button.textContent="Subscribe using wallet"}
  });
  el.append(name,description,price,period,features,button);grid.append(el);
 });
 const tbody=$("invoiceRows");tbody.replaceChildren();
 if(!invoices.data?.length){const tr=document.createElement("tr"),td=document.createElement("td");td.colSpan=5;td.className="billing-empty";td.textContent="No subscription invoices yet.";tr.append(td);tbody.append(tr)}
 else invoices.data.forEach(inv=>{const tr=document.createElement("tr");cell(tr,new Date(inv.created_at).toLocaleDateString("en-NG"));cell(tr,planList.find(p=>p.code===inv.plan_code)?.name||inv.plan_code);cell(tr,money(inv.amount_minor));cell(tr,inv.status.toUpperCase());cell(tr,inv.provider_reference||"—");tbody.append(tr)});
 const usage=$("usageSnapshot");usage.replaceChildren();
 usage.append(card("Products",String(products.count??0)),card("Orders",String(orders.count??0)),card("Customers",String(customers.count??0)),card("Team members",String(members.count??0)),card("Daily AI allowance",String(wallet.data?.daily_allowance??current?.daily_ai_credits??0)+" credits"));
}
$("monthlyBilling").addEventListener("click",()=>{billingInterval="month";$("monthlyBilling").setAttribute("aria-pressed","true");$("annualBilling").setAttribute("aria-pressed","false");start().catch(e=>$("billingNotice").textContent=e.message)});
$("annualBilling").addEventListener("click",()=>{billingInterval="year";$("monthlyBilling").setAttribute("aria-pressed","false");$("annualBilling").setAttribute("aria-pressed","true");start().catch(e=>$("billingNotice").textContent=e.message)});
start().catch(error=>{$("billingNotice").textContent="Could not load billing information: "+error.message});
})();