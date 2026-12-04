(()=>{
const $=id=>document.getElementById(id),money=n=>new Intl.NumberFormat("en-NG",{style:"currency",currency:"NGN"}).format(Number(n)||0);
async function start(){
 const ctx=await OmniBizCloud.requireContext(),c=ctx.client,b=ctx.business.id;
 const [sub,plan,credits,products,orders,customers]=await Promise.all([
  c.from("business_subscriptions").select("plan_code,status,current_period_end").eq("business_id",b).maybeSingle(),
  c.from("subscription_plans").select("name,daily_ai_credits").eq("code", "free").maybeSingle(),
  c.from("ai_credit_wallets").select("balance,daily_allowance").eq("business_id",b).maybeSingle(),
  c.from("products").select("id,stock,low_stock_threshold",{count:"exact"}).eq("business_id",b),
  c.from("orders").select("id",{count:"exact",head:true}).eq("business_id",b),
  c.from("customers").select("id",{count:"exact",head:true}).eq("business_id",b)
 ]);
 for(const r of [sub,plan,credits,products,orders,customers])if(r.error)throw r.error;
 const code=sub.data?.plan_code||"free";
 const {data:currentPlan,error:planError}=await c.from("subscription_plans").select("name,daily_ai_credits").eq("code",code).maybeSingle();if(planError)throw planError;
 $("suitePlan").textContent="Plan: "+(currentPlan?.name||code);
 $("suiteCredits").textContent="AI credits: "+(credits.data?.balance??"not provisioned")+" available · "+(credits.data?.daily_allowance??currentPlan?.daily_ai_credits??0)+" daily";
 $("suiteRenewal").textContent=sub.data?.current_period_end?"Active until "+new Date(sub.data.current_period_end).toLocaleDateString("en-NG"):"No paid renewal scheduled";
 $("metricProducts").textContent=products.count??products.data?.length??0;
 $("metricOrders").textContent=orders.count??0;
 $("metricCustomers").textContent=customers.count??0;
 const low=(products.data||[]).filter(p=>Number(p.stock||0)<=Number(p.low_stock_threshold??5)).length;
 $("metricLowStock").textContent=low;
}
start().catch(e=>{["suitePlan","suiteCredits","suiteRenewal"].forEach(id=>$(id).textContent="Sign in required");$("suitePlan").textContent="Workspace unavailable: "+e.message});
})();