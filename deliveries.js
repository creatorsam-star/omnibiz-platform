(() => {
 const $=id=>document.getElementById(id),list=$("deliveryList"),mode=$("deliveryMode");
 let allOrders=[],activeFilter="all";
 const statuses=[["pending","Pending"],["preparing","Preparing"],["dispatched","Dispatched"],["delivered","Delivered (awaiting buyer confirmation)"],["failed","Delivery failed"],["returned","Returned"],["not_required","Not required"]];
 const money=n=>new Intl.NumberFormat("en-NG",{style:"currency",currency:"NGN",maximumFractionDigits:2}).format(Number(n)||0);
 const el=(tag,cls,txt)=>{const x=document.createElement(tag);if(cls)x.className=cls;if(txt!==undefined)x.textContent=txt;return x};
 function field(label,value,type="text",wide=false){const wrap=el("label",wide?"wide":"",label),input=type==="textarea"?el("textarea"):el("input");if(type!=="textarea")input.type=type;input.value=value||"";wrap.append(input);return {wrap,input}}
 async function load(){try{
  const ctx=await OmniBizCloud.requireContext();window.__deliveryContext=ctx;mode.textContent="● Connected to "+ctx.business.name;
  const {data,error}=await ctx.client.from("orders").select("id,reference,status,total,delivery_status,delivery_address,delivery_note,courier_name,tracking_code,dispatched_at,delivered_at,customer_confirmed_at,created_at,customers(name,phone,email)").eq("business_id",ctx.business.id).neq("delivery_status","not_required").order("created_at",{ascending:false});
  if(error)throw error;allOrders=data||[];renderOrders(ctx);
 }catch(e){mode.textContent=e.message;list.replaceChildren(el("div","delivery-empty","Could not load deliveries. Please sign in and try again."))}}
 function renderOrders(ctx){list.replaceChildren();const filtered=allOrders.filter(o=>activeFilter==="all"||(activeFilter==="successful"?!!o.customer_confirmed_at:(o.delivery_status==="delivered"&&!o.customer_confirmed_at)));if(!filtered.length){list.append(el("div","delivery-empty",activeFilter==="successful"?"No customer-confirmed successful orders yet.":"No pending confirmation orders."));return}filtered.forEach(order=>renderCard(ctx,order))}
 $("deliveryFilters")?.addEventListener("click",e=>{const b=e.target.closest("button[data-filter]");if(!b)return;activeFilter=b.dataset.filter;document.querySelectorAll("#deliveryFilters button").forEach(x=>x.setAttribute("aria-pressed",String(x===b)));renderOrders(window.__deliveryContext)});
 function renderCard(ctx,o){
  const card=el("article","delivery-card"),head=el("div","delivery-head"),title=el("div");
  title.append(el("h2",null,o.reference+" · "+(o.customers?.name||"Customer")),el("div","delivery-meta","Order total: "+money(o.total)+" · Order status: "+String(o.status).toUpperCase()));
  title.append(el("div","delivery-meta","Phone: "+(o.customers?.phone||"Not provided")+" · Placed: "+new Date(o.created_at).toLocaleDateString()));
  head.append(title,el("span","status",o.customer_confirmed_at?"SUCCESSFUL · BUYER CONFIRMED":(o.delivery_status==="delivered"?"AWAITING BUYER CONFIRMATION":String(o.delivery_status||"pending").toUpperCase())));card.append(head);
  if(o.customer_confirmed_at){const confirmed=el("p","delivery-meta","Buyer confirmed receipt: "+new Date(o.customer_confirmed_at).toLocaleString());confirmed.style.color="#067647";confirmed.style.fontWeight="700";card.append(confirmed)}else{card.append(el("p","delivery-meta","Seller has updated delivery status. Waiting for the buyer to confirm physical receipt."))}
  const trackingLink=el("a","delivery-meta","Open customer tracking page");
  trackingLink.href="track-order.html?reference="+encodeURIComponent(o.reference);
  trackingLink.target="_blank";trackingLink.rel="noopener noreferrer";
  trackingLink.style.display="inline-block";trackingLink.style.marginTop="8px";
  card.append(trackingLink);
  const fields=el("div","delivery-fields"),status=el("label",null,"Delivery status"),select=el("select");
  statuses.forEach(([v,l])=>{const op=el("option",null,l);op.value=v;op.selected=(o.delivery_status||"pending")===v;select.append(op)});select.disabled=!!o.customer_confirmed_at;status.append(select);
  const courier=field("Courier / delivery partner",o.courier_name),tracking=field("Tracking code",o.tracking_code),address=field("Delivery address",o.delivery_address,"text",true),note=field("Delivery note",o.delivery_note,"textarea",true);
  fields.append(status,courier.wrap,tracking.wrap,address.wrap,note.wrap);card.append(fields);
  const actions=el("div","delivery-actions"),save=el("button",null,"Save delivery update"),feedback=el("span"),notify=el("a","button button-small","Notify on WhatsApp");if(o.customer_confirmed_at){save.disabled=true;feedback.textContent="Customer-confirmed orders are locked as successful."}
  const makeWhatsAppLink=()=>{let phone=String(o.customers?.phone||"").replace(/\D/g,"");if(phone.startsWith("0")&&phone.length===11)phone="234"+phone.slice(1);const message="Hello "+(o.customers?.name||"")+", your OmniBiz order "+o.reference+" delivery update: "+select.options[select.selectedIndex].text+". "+(courier.input.value.trim()?"Courier: "+courier.input.value.trim()+". ":"")+(tracking.input.value.trim()?"Tracking code: "+tracking.input.value.trim()+". ":"")+"Thank you.";notify.href=phone?"https://wa.me/"+phone+"?text="+encodeURIComponent(message):"#";notify.target="_blank";notify.rel="noopener noreferrer";notify.setAttribute("aria-disabled",phone?"false":"true");notify.style.opacity=phone?"1":".45"};
  makeWhatsAppLink();select.addEventListener("change",makeWhatsAppLink);courier.input.addEventListener("input",makeWhatsAppLink);tracking.input.addEventListener("input",makeWhatsAppLink);
  save.onclick=async()=>{save.disabled=true;feedback.textContent="Saving…";try{
    const next=select.value,payload={delivery_status:next,courier_name:courier.input.value.trim()||null,tracking_code:tracking.input.value.trim()||null,delivery_address:address.input.value.trim()||null,delivery_note:note.input.value.trim()||null};
    if(next==="dispatched"&&!o.dispatched_at)payload.dispatched_at=new Date().toISOString();
    if(next==="delivered"&&!o.delivered_at)payload.delivered_at=new Date().toISOString();
    if(next==="preparing"||next==="pending"){payload.dispatched_at=null;payload.delivered_at=null}
    if(next==="dispatched")payload.delivered_at=null;
    const {error}=await ctx.client.from("orders").update(payload).eq("id",o.id).eq("business_id",ctx.business.id);
    if(error)throw error;feedback.textContent="Saved. Customer tracking is updated.";head.querySelector(".status").textContent=next==="delivered"?"AWAITING BUYER CONFIRMATION":next.toUpperCase();if(next==="dispatched"||next==="delivered"){const notice=await ctx.client.functions.invoke("send-business-notification",{body:{business_id:ctx.business.id,order_id:o.id,event_type:next==="dispatched"?"order_dispatched":"order_delivered"}});if(notice.error)feedback.textContent+=" Email alert not sent: "+(notice.data?.error||notice.error.message);else if(notice.data?.sent)feedback.textContent+=" Email alert sent.";else if(notice.data?.skipped)feedback.textContent+=" Email alert disabled in settings."; }
  }catch(e){feedback.textContent="Could not save: "+e.message}finally{save.disabled=false}
  };
  notify.addEventListener("click",e=>{if(!o.customers?.phone){e.preventDefault();feedback.textContent="Add a customer phone number before sending a WhatsApp update."}});
  actions.append(save,notify,feedback);card.append(actions);list.append(card);
 }
 load();
})();