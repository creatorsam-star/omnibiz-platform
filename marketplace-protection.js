(() => {
 const $=id=>document.getElementById(id), money=n=>new Intl.NumberFormat("en-NG",{style:"currency",currency:"NGN",maximumFractionDigits:2}).format((Number(n)||0)/100), date=v=>v?new Date(v).toLocaleString("en-NG"):"—";
 function row(title,sub,badge){const d=document.createElement("div");d.className="protect-row";const s=document.createElement("strong");s.textContent=title;d.append(s);if(sub){const p=document.createElement("small");p.textContent=sub;d.append(p)}if(badge){const b=document.createElement("span");b.className="protect-badge";b.textContent=badge.replaceAll("_"," ");d.append(b)}return d}
 function empty(target,msg){target.replaceChildren();const p=document.createElement("div");p.className="protect-empty";p.textContent=msg;target.append(p)}
 async function load(){try{const ctx=await OmniBizCloud.context();if(!ctx)throw new Error("Sign in and open a business workspace to view these records.");const db=ctx.client,id=ctx.business.id;
 const [d,a,p,acct]=await Promise.all([
 db.from("marketplace_disputes").select("id,order_id,category,status,created_at,description").eq("business_id",id).order("created_at",{ascending:false}).limit(30),
 db.from("marketplace_payment_allocations").select("id,order_id,gross_minor,seller_net_minor,payment_state,settlement_state,created_at").eq("business_id",id).order("created_at",{ascending:false}).limit(30),
 db.from("seller_payouts").select("id,amount_minor,status,requested_at,processed_at").eq("business_id",id).order("created_at",{ascending:false}).limit(30),
 db.from("seller_payout_accounts").select("provider,bank_name,account_name,account_last4,verification_status").eq("business_id",id).maybeSingle()
 ]);
 for(const r of [d,a,p,acct])if(r.error)throw r.error;
 const disputes=d.data||[],alloc=a.data||[],payouts=p.data||[],account=acct.data;
 $("openDisputes").textContent=disputes.filter(x=>!["resolved_buyer","resolved_seller","closed"].includes(x.status)).length;
 const captured=alloc.filter(x=>x.payment_state==="captured").reduce((n,x)=>n+Number(x.gross_minor||0),0);
 $("capturedTotal").textContent=money(captured);$("capturedCount").textContent=alloc.filter(x=>x.payment_state==="captured").length+" provider-confirmed allocations";
 const paid=payouts.filter(x=>x.status==="paid").reduce((n,x)=>n+Number(x.amount_minor||0),0);$("paidPayouts").textContent=money(paid);$("payoutCount").textContent=payouts.filter(x=>x.status==="paid").length+" payout records marked paid";
 if(disputes.length){$("disputeList").replaceChildren();disputes.forEach(x=>$("disputeList").append(row(x.category+" · "+x.status,"Order "+x.order_id.slice(0,8)+" · "+date(x.created_at),x.status)))}else empty($("disputeList"),"No disputes have been opened.");
 if(alloc.length){$("allocationList").replaceChildren();alloc.forEach(x=>$("allocationList").append(row(money(x.gross_minor)+" gross · "+money(x.seller_net_minor)+" seller net","Order "+x.order_id.slice(0,8)+" · "+date(x.created_at),x.settlement_state+" / "+x.payment_state)))}else empty($("allocationList"),"No online payment allocations yet.");
 if(payouts.length){$("payoutList").replaceChildren();payouts.forEach(x=>$("payoutList").append(row(money(x.amount_minor),date(x.requested_at),x.status)))}else empty($("payoutList"),"No seller payouts recorded.");
 empty($("payoutAccount"),"No payout account has been registered.");if(account){$("payoutAccount").replaceChildren(row(account.bank_name||"Bank not set",(account.account_name||"Name pending")+(account.account_last4?" · •••• "+account.account_last4:""),account.verification_status));}
 $("protectStatus").textContent="Synced for "+ctx.business.name+". Financial records are read-only in this view.";
 }catch(e){$("protectStatus").textContent=e.message;empty($("disputeList"),"Could not load disputes.");empty($("allocationList"),"Could not load payment allocations.");empty($("payoutList"),"Could not load payouts.");empty($("payoutAccount"),"Could not load payout account.");}}
 load();
})();