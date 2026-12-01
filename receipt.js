(() => {
 const root=document.getElementById("receipt"),id=new URLSearchParams(location.search).get("id"),KEY="omnibiz-demo-orders-v1";
 const esc=v=>String(v??"").replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
 const money=n=>new Intl.NumberFormat("en-NG",{style:"currency",currency:"NGN",maximumFractionDigits:2}).format(Number(n)||0);
 const date=v=>v?new Date(v).toLocaleString("en-NG"):"—";
 async function start(){
  if(!id)throw new Error("No order was selected.");
  const ctx=await OmniBizCloud.context();let order,business="Your business";
  if(ctx){business=ctx.business.name;const q=await ctx.client.from("orders").select("*,order_items(item_name,quantity,unit_price)").eq("id",id).eq("business_id",ctx.business.id).single();if(q.error)throw q.error;order=q.data;
  }else{const list=JSON.parse(localStorage.getItem(KEY)||"[]");order=list.find(x=>String(x.id)===id);if(!order)throw new Error("This demo order was not found on this device.");}
  const lines=order.order_items?.length?order.order_items.map(x=>({name:x.item_name,qty:x.quantity,price:x.unit_price})):[{name:order.item||"Order",qty:order.quantity||1,price:order.unitPrice??((order.amount??order.total)/(order.quantity||1))}];
  const total=order.total??order.amount??lines.reduce((s,x)=>s+x.qty*x.price,0);
  root.innerHTML=`<div class="receipt-head"><div><h1>${esc(business)}</h1><div class="receipt-meta">ORDER RECEIPT</div></div><div><strong>${esc(order.reference||"Order")}</strong><div class="receipt-meta">${esc(date(order.created_at||order.date))}</div><div class="receipt-meta">Status: ${esc(order.status)}</div></div></div>
  <p><strong>Customer:</strong> ${esc(order.customer_name||order.customer||"—")}</p><table><thead><tr><th>Item</th><th>Qty</th><th>Unit price</th><th>Amount</th></tr></thead><tbody>${lines.map(x=>`<tr><td>${esc(x.name)}</td><td>${esc(x.qty)}</td><td>${money(x.price)}</td><td>${money(x.qty*x.price)}</td></tr>`).join("")}</tbody></table><div class="receipt-total">Total: ${money(total)}</div><div class="receipt-note">Thank you for your business. This receipt records the order details only; it is not proof that payment has been received or verified.</div>`;
 }
 start().catch(e=>root.textContent="Unable to display receipt: "+e.message);
})();