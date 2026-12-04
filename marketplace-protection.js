(() => {
 const $=id=>document.getElementById(id), money=n=>new Intl.NumberFormat("en-NG",{style:"currency",currency:"NGN",maximumFractionDigits:2}).format((Number(n)||0)/100), date=v=>v?new Date(v).toLocaleString("en-NG"):"—";
 function row(title,sub,badge){const d=document.createElement("div");d.className="protect-row";const s=document.createElement("strong");s.textContent=title;d.append(s);if(sub){const p=document.createElement("small");p.textContent=sub;d.append(p)}if(badge){const b=document.createElement("span");b.className="protect-badge";b.textContent=badge.replaceAll("_"," ");d.append(b)}return d}
 function empty(target,msg){target.replaceChildren();const p=document.createElement("div");p.className="protect-empty";p.textContent=msg;target.append(p)}
 async function load(){try{const ctx=await OmniBizCloud.context();if(!ctx)throw new Error("Sign in and open a business workspace to view these records.");const db=ctx.client,id=ctx.business.id;
 const [d,a,p,acct,ev,files,prefs]=await Promise.all([
 db.from("marketplace_disputes").select("id,order_id,category,status,created_at,description").eq("business_id",id).order("created_at",{ascending:false}).limit(30),
 db.from("marketplace_payment_allocations").select("id,order_id,gross_minor,seller_net_minor,payment_state,settlement_state,created_at").eq("business_id",id).order("created_at",{ascending:false}).limit(30),
 db.from("seller_payouts").select("id,amount_minor,status,requested_at,processed_at").eq("business_id",id).order("created_at",{ascending:false}).limit(30),
 db.from("seller_payout_accounts").select("provider,bank_name,account_name,account_last4,verification_status").eq("business_id",id).maybeSingle(),
 db.from("marketplace_dispute_events").select("id,dispute_id,actor_type,event_type,message,created_at").eq("business_id",id).order("created_at",{ascending:true}).limit(300),
 db.from("marketplace_dispute_evidence").select("id,dispute_id,content_type,file_size_bytes,created_at").eq("business_id",id).order("created_at",{ascending:true}).limit(300),
 db.from("notification_preferences").select("email_marketplace_disputes,owner_email").eq("business_id",id).maybeSingle()
 ]);
 for(const r of [d,a,p,acct,ev,files,prefs])if(r.error)throw r.error;
 const disputes=d.data||[],alloc=a.data||[],payouts=p.data||[],account=acct.data,events=ev.data||[],evidenceFiles=files.data||[];
 const alertToggle=$("disputeEmailAlerts"),alertStatus=$("disputeEmailAlertStatus"),alertEmail=$("disputeAlertEmail"),saveEmail=$("saveDisputeAlertEmail");
 if(alertToggle){
 alertEmail.value=prefs.data?.owner_email||"";
 alertToggle.checked=prefs.data?.email_marketplace_disputes===true&&!!alertEmail.value.trim();
 alertToggle.disabled=false;
 alertStatus.textContent=alertToggle.checked?"Alerts are enabled for "+alertEmail.value.trim()+".":"Set a seller email for "+ctx.business.name+" and enable alerts. Buyer replies go to the buyer email on the order.";
 const savePreferences=async()=>{
  const email=alertEmail.value.trim();
  if(email&&(!email.includes("@")||!email.split("@")[1]?.includes(".")||email.length>254)){alertStatus.textContent="Please enter a valid email address.";return false;}
  if(alertToggle.checked&&!email){alertStatus.textContent="Enter a seller email before enabling alerts.";return false;}
  alertStatus.textContent="Saving email for "+ctx.business.name+"…";
  try{
   const saved=await db.rpc("save_marketplace_dispute_notification_settings",{target_business:id,enabled:alertToggle.checked,target_email:email||null});
   if(saved.error)throw saved.error;
   const check=await db.from("notification_preferences").select("email_marketplace_disputes,owner_email").eq("business_id",id).maybeSingle();
   if(check.error)throw check.error;
   if((check.data?.owner_email||"")!==email||!!check.data?.email_marketplace_disputes!==alertToggle.checked)throw new Error("The save request completed, but the saved settings could not be confirmed. Refresh and try again.");
   alertStatus.textContent=email?(alertToggle.checked?"Saved and verified for "+ctx.business.name+": "+email+".":"Email saved for "+ctx.business.name+". Turn on the switch to receive alerts."):"Email cleared and seller alerts disabled.";
   return true;
  }catch(e){
   alertStatus.textContent=(e.message||"Could not save settings.")+" Check that you are signed in as an owner or admin of this business.";
   return false;
  }
 };
 alertToggle.onchange=async()=>{alertToggle.disabled=true;const ok=await savePreferences();if(!ok)alertToggle.checked=prefs.data?.email_marketplace_disputes===true&&!!(prefs.data?.owner_email||"");alertToggle.disabled=false;};
 if(saveEmail)saveEmail.onclick=async()=>{saveEmail.disabled=true;await savePreferences();saveEmail.disabled=false;};
}
 $("openDisputes").textContent=disputes.filter(x=>!["resolved_buyer","resolved_seller","closed"].includes(x.status)).length;
 const captured=alloc.filter(x=>x.payment_state==="captured").reduce((n,x)=>n+Number(x.gross_minor||0),0);
 $("capturedTotal").textContent=money(captured);$("capturedCount").textContent=alloc.filter(x=>x.payment_state==="captured").length+" provider-confirmed allocations";
 const paid=payouts.filter(x=>x.status==="paid").reduce((n,x)=>n+Number(x.amount_minor||0),0);$("paidPayouts").textContent=money(paid);$("payoutCount").textContent=payouts.filter(x=>x.status==="paid").length+" payout records marked paid";
 if(disputes.length){$("disputeList").replaceChildren();disputes.forEach(x=>{const card=document.createElement("div");card.className="protect-row";card.append(row(x.category+" · "+x.status,"Order "+x.order_id.slice(0,8)+" · "+date(x.created_at),x.status));const desc=document.createElement("p");desc.textContent=x.description;desc.style.cssText="white-space:pre-wrap;font-size:.9rem";card.append(desc);const attachments=evidenceFiles.filter(e=>e.dispute_id===x.id);if(attachments.length){const view=document.createElement("button");view.type="button";view.textContent="View "+attachments.length+" attached evidence file(s)";view.style.cssText="padding:9px 12px;border:1px solid #98a2b3;border-radius:8px;background:white";const links=document.createElement("div");links.style.cssText="display:grid;gap:6px;margin-top:8px";view.onclick=async()=>{view.disabled=true;view.textContent="Preparing secure links…";try{const session=await db.auth.getSession();const access=session.data?.session?.access_token;if(!access)throw new Error("Please sign in again.");const raw=window.OMNIBIZ_SUPABASE_CONFIG.url||"";const base=raw.endsWith("/")?raw.slice(0,-1):raw;const response=await fetch(base+"/functions/v1/get-marketplace-dispute-evidence",{method:"POST",headers:{apikey:window.OMNIBIZ_SUPABASE_CONFIG.anonKey,Authorization:"Bearer "+access,"Content-Type":"application/json"},body:JSON.stringify({dispute_id:x.id})});const payload=await response.json();if(!response.ok)throw new Error(payload.error||"Could not load evidence.");links.replaceChildren();payload.evidence.forEach(file=>{const a=document.createElement("a");a.href=file.url;a.target="_blank";a.rel="noopener noreferrer";a.textContent=file.content_type+" · "+(Math.ceil(file.file_size_bytes/1024))+" KB · "+date(file.created_at);links.append(a)});view.textContent="Refresh secure evidence links"}catch(e){view.textContent=e.message}finally{view.disabled=false}};card.append(view,links)}const thread=events.filter(e=>e.dispute_id===x.id);thread.forEach(e=>{const msg=document.createElement("div");msg.style.cssText="border-left:3px solid #d0d5dd;padding:7px 10px;margin:8px 0;background:#f8fafc";const who=document.createElement("strong");who.textContent=(e.actor_type||"system").replaceAll("_"," ")+" · "+date(e.created_at);const body=document.createElement("p");body.textContent=e.message||e.event_type;body.style.cssText="white-space:pre-wrap;margin:5px 0";msg.append(who,body);card.append(msg)});if(["open","under_review","awaiting_seller"].includes(x.status)){const field=document.createElement("textarea");field.rows=3;field.maxLength=5000;field.placeholder="Write a response to the buyer (3–5000 characters)";field.style.cssText="width:100%;box-sizing:border-box;padding:10px;margin-top:10px";const send=document.createElement("button");send.type="button";send.textContent="Send seller response";send.style.cssText="margin-top:8px;padding:10px 14px;background:#175cd3;color:white;border:0;border-radius:8px";send.onclick=async()=>{if(field.value.trim().length<3){send.textContent="Enter at least 3 characters";return}send.disabled=true;send.textContent="Sending…";const session=await db.auth.getSession();const access=session.data?.session?.access_token;if(!access){send.disabled=false;send.textContent="Please sign in again";return}const config=window.OMNIBIZ_SUPABASE_CONFIG||{};const base=String(config.url||"").replace(/\/$/,"");const response=await fetch(base+"/functions/v1/add-marketplace-dispute-seller-response",{method:"POST",headers:{apikey:config.anonKey,Authorization:"Bearer "+access,"Content-Type":"application/json"},body:JSON.stringify({dispute_id:x.id,message:field.value.trim()})});const result=await response.json().catch(()=>({}));if(!response.ok){send.disabled=false;send.textContent=result.error||"Could not send";return}await load()};card.append(field,send)}$("disputeList").append(card)})}else empty($("disputeList"),"No disputes have been opened.");
 if(alloc.length){$("allocationList").replaceChildren();alloc.forEach(x=>$("allocationList").append(row(money(x.gross_minor)+" gross · "+money(x.seller_net_minor)+" seller net","Order "+x.order_id.slice(0,8)+" · "+date(x.created_at),x.settlement_state+" / "+x.payment_state)))}else empty($("allocationList"),"No online payment allocations yet.");
 if(payouts.length){$("payoutList").replaceChildren();payouts.forEach(x=>$("payoutList").append(row(money(x.amount_minor),date(x.requested_at),x.status)))}else empty($("payoutList"),"No seller payouts recorded.");
 empty($("payoutAccount"),"No payout account has been registered.");if(account){$("payoutAccount").replaceChildren(row(account.bank_name||"Bank not set",(account.account_name||"Name pending")+(account.account_last4?" · •••• "+account.account_last4:""),account.verification_status));}
 $("protectStatus").textContent="Synced for "+ctx.business.name+". Financial records are read-only in this view.";
 }catch(e){$("protectStatus").textContent=e.message;empty($("disputeList"),"Could not load disputes.");empty($("allocationList"),"Could not load payment allocations.");empty($("payoutList"),"Could not load payouts.");empty($("payoutAccount"),"Could not load payout account.");}}
 load();
})();