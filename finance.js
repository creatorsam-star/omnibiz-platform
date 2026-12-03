(()=>{
const $=id=>document.getElementById(id),money=n=>new Intl.NumberFormat("en-NG",{style:"currency",currency:"NGN",maximumFractionDigits:2}).format(Number(n)||0);
let ctx,data;
const start=()=>{const p=$("period").value;if(p==="all")return null;const d=new Date();d.setHours(0,0,0,0);d.setDate(d.getDate()-Number(p)+1);return d};
const inPeriod=(v,s)=>!s||new Date(v)>=s;
function empty(el,n,msg){const tr=document.createElement("tr"),td=document.createElement("td");td.colSpan=n;td.textContent=msg;td.className="finance-empty";tr.append(td);el.replaceChildren(tr)}
function row(el,vals){const tr=document.createElement("tr");vals.forEach(v=>{const td=document.createElement("td");td.textContent=v;tr.append(td)});el.append(tr)}
async function load(){
 ctx=await OmniBizCloud.context();if(!ctx){$("financeNotice").textContent="Sign in to a cloud workspace to use finance records. Local demo records are not included.";return}
 const c=ctx.client,b=ctx.business.id;
 const [p,e,o,s,po,sp,cu]=await Promise.all([
 c.from("payment_records").select("id,order_id,amount,method,status,paid_at,created_at,reference").eq("business_id",b),
 c.from("expenses").select("id,description,amount,expense_date,reference").eq("business_id",b),
 c.from("orders").select("id,reference,status,total,created_at,customer_id").eq("business_id",b).order("created_at",{ascending:false}),
 c.from("suppliers").select("id,name").eq("business_id",b).order("name"),
 c.from("purchase_orders").select("id,reference,supplier_id,status,received_at,ordered_at").eq("business_id",b),
 c.from("supplier_payments").select("id,supplier_id,purchase_order_id,amount,payment_method,paid_at,reference,reversed_at,reversed_by,reversal_reason").eq("business_id",b),
 c.from("customers").select("id,name").eq("business_id",b)
 ]);
 for(const x of [p,e,o,s,po,sp,cu])if(x.error)throw x.error;
 const poIds=(po.data||[]).map(x=>x.id),orderIds=(o.data||[]).map(x=>x.id);
 const [pi,oi]=await Promise.all([
 poIds.length?c.from("purchase_order_items").select("purchase_order_id,quantity,unit_cost").in("purchase_order_id",poIds):Promise.resolve({data:[],error:null}),
 orderIds.length?c.from("order_items").select("order_id,item_name,quantity,line_total,unit_cost").in("order_id",orderIds):Promise.resolve({data:[],error:null})
 ]);
 if(pi.error)throw pi.error;if(oi.error)throw oi.error;
 data={payments:p.data||[],expenses:e.data||[],orders:o.data||[],suppliers:s.data||[],pos:po.data||[],supplierPayments:sp.data||[],customers:cu.data||[],poItems:pi.data||[],orderItems:oi.data||[],start:start()};
 $("financeNotice").textContent="● Cloud synced · "+ctx.business.name+" · NGN. Only verified customer payments count as receipts.";
 const ss=$("supplierSelect"),ps=$("purchaseOrderSelect");ss.replaceChildren();ps.replaceChildren();
 const option=(el,v,t)=>{const x=document.createElement("option");x.value=v;x.textContent=t;el.append(x)};
 option(ss,"","Choose supplier");data.suppliers.forEach(x=>option(ss,x.id,x.name));option(ps,"","Not linked to one order");
 data.pos.filter(x=>x.status==="received").forEach(x=>option(ps,x.id,(data.suppliers.find(s=>s.id===x.supplier_id)?.name||"Supplier")+" · "+x.reference));
 $("supplierPaymentForm").elements.paid_at.value=new Date().toISOString().slice(0,10);
 render();
}
function render(){
 const d=data,s=d.start,paid=d.payments.filter(x=>x.status==="verified"&&inPeriod(x.paid_at||x.created_at,s)),ex=d.expenses.filter(x=>inPeriod(x.expense_date+"T23:59:59",s)),supplierOut=d.supplierPayments.filter(x=>!x.reversed_at&&inPeriod(x.paid_at,s));
 const revenue=paid.reduce((a,x)=>a+Number(x.amount),0),expense=ex.reduce((a,x)=>a+Number(x.amount),0),supOut=supplierOut.reduce((a,x)=>a+Number(x.amount),0);
 $("inflow").textContent=money(revenue);$("inflowCount").textContent=paid.length+" verified payments";$("expenseTotal").textContent=money(expense);$("expenseCount").textContent=ex.length+" records";$("supplierOutflow").textContent=money(supOut);$("supplierPaymentCount").textContent=supplierOut.length+" payments";$("netCash").textContent=money(revenue-expense-supOut);
 const paidOrders={};d.payments.filter(x=>x.status==="verified"&&x.order_id).forEach(x=>paidOrders[x.order_id]=(paidOrders[x.order_id]||0)+Number(x.amount));
 const due=d.orders.filter(o=>o.status!=="cancelled").map(o=>({...o,due:Math.max(0,Number(o.total)-Number(paidOrders[o.id]||0))})).filter(o=>o.due>.009).sort((a,b)=>b.due-a.due);
 $("receivables").textContent=money(due.reduce((a,x)=>a+x.due,0));$("receivableCount").textContent=due.length+" unpaid orders";
 const poValue={};d.poItems.forEach(x=>poValue[x.purchase_order_id]=(poValue[x.purchase_order_id]||0)+Number(x.quantity)*Number(x.unit_cost));
 const purchaseBySupplier={},paymentBySupplier={};
 d.pos.filter(x=>x.status==="received").forEach(x=>purchaseBySupplier[x.supplier_id]=(purchaseBySupplier[x.supplier_id]||0)+(poValue[x.id]||0));
 d.supplierPayments.filter(x=>!x.reversed_at).forEach(x=>paymentBySupplier[x.supplier_id]=(paymentBySupplier[x.supplier_id]||0)+Number(x.amount));
 const balances=d.suppliers.map(x=>({name:x.name,buy:purchaseBySupplier[x.id]||0,paid:paymentBySupplier[x.id]||0,due:(purchaseBySupplier[x.id]||0)-(paymentBySupplier[x.id]||0)})).filter(x=>x.buy||x.paid);
 $("payables").textContent=money(balances.reduce((a,x)=>a+Math.max(0,x.due),0));$("payableCount").textContent=balances.filter(x=>x.due>.009).length+" suppliers with balance";
 const sb=$("supplierBalances");sb.replaceChildren();if(!balances.length)empty(sb,4,"No supplier balances yet.");else balances.sort((a,b)=>b.due-a.due).forEach(x=>row(sb,[x.name,money(x.buy),money(x.paid),money(x.due)]));
 const history=$("supplierPaymentHistory");
 if(history){
  history.replaceChildren();
  const recent=[...d.supplierPayments].sort((a,b)=>new Date(b.paid_at)-new Date(a.paid_at)).slice(0,30);
  if(!recent.length)empty(history,6,"No supplier payments recorded yet.");
  else recent.forEach(x=>{
   const tr=document.createElement("tr"),supplier=d.suppliers.find(s=>s.id===x.supplier_id);
   const values=[new Date(x.paid_at).toLocaleDateString("en-NG"),supplier?.name||"Supplier",money(x.amount),x.reference||"—",x.reversed_at?"Reversed":"Recorded"];
   values.forEach(v=>{const td=document.createElement("td");td.textContent=v;tr.append(td)});
   const action=document.createElement("td");
   if(x.reversed_at){action.textContent="—";action.title=x.reversal_reason||"Reversed"}
   else{
    const button=document.createElement("button");button.type="button";button.className="text-button";button.textContent="Reverse";
    button.onclick=async()=>{
     const reason=window.prompt("Reason for reversing this supplier payment (5–500 characters):");
     if(reason===null)return;
     button.disabled=true;
     try{const result=await ctx.client.rpc("reverse_supplier_payment",{p_payment_id:x.id,p_reason:reason});if(result.error)throw result.error;await load();$("financeNotice").textContent="Supplier payment reversed. Original record retained in the audit trail."}
     catch(error){$("financeNotice").textContent="Could not reverse payment: "+error.message;button.disabled=false}
    };
    action.append(button);
   }
   tr.append(action);history.append(tr);
  });
 }
 const customerMap=new Map(d.customers.map(x=>[x.id,x.name])),cb=$("customerBalances");cb.replaceChildren();if(!due.length)empty(cb,4,"No outstanding customer balances.");else due.slice(0,30).forEach(x=>row(cb,[x.reference,customerMap.get(x.customer_id)||"—",money(x.total),money(x.due)]));
 const saleIds=new Set(d.orders.filter(o=>(o.status==="completed"||d.payments.some(p=>p.status==="verified"&&p.order_id===o.id))&&(inPeriod(o.created_at,s)||d.payments.some(p=>p.status==="verified"&&p.order_id===o.id&&inPeriod(p.paid_at||p.created_at,s)))).map(o=>o.id)),sales=d.orderItems.filter(x=>saleIds.has(x.order_id)),known=sales.filter(x=>x.unit_cost!==null&&x.unit_cost!==undefined),cost=known.reduce((a,x)=>a+Number(x.quantity)*Number(x.unit_cost),0),value=known.reduce((a,x)=>a+Number(x.line_total||0),0),gp=value-cost;
 $("grossProfit").textContent=money(gp);$("costCoverage").textContent=known.length+" of "+sales.length+" sales lines have saved cost";$("operatingResult").textContent=money(gp-expense);
 const movements=[...paid.map(x=>({date:x.paid_at||x.created_at,type:"Customer receipt",detail:x.reference||x.method,amount:Number(x.amount)})),...ex.map(x=>({date:x.expense_date,type:"Expense",detail:x.description,amount:-Number(x.amount)})),...supplierOut.map(x=>({date:x.paid_at,type:"Supplier payment",detail:x.reference||d.suppliers.find(s=>s.id===x.supplier_id)?.name||"Supplier",amount:-Number(x.amount)}))].sort((a,b)=>new Date(b.date)-new Date(a.date));
 const mb=$("cashMovements");mb.replaceChildren();if(!movements.length)empty(mb,4,"No cash movements in this period.");else movements.slice(0,30).forEach(x=>row(mb,[new Date(x.date).toLocaleDateString("en-NG"),x.type,x.detail||"—",money(x.amount)]));
}
$("supplierPaymentForm").addEventListener("submit",async ev=>{
 ev.preventDefault();if(!ctx)return;const form=ev.currentTarget,d=new FormData(form),amount=Number(d.get("amount")),supplier=$("supplierSelect").value;
 if(!supplier||!Number.isFinite(amount)||amount<=0){$("financeNotice").textContent="Choose a supplier and enter a positive amount.";return}
 const u=await ctx.client.auth.getUser();if(u.error||!u.data.user)throw new Error("Please sign in again.");
 const payload={business_id:ctx.business.id,supplier_id:supplier,purchase_order_id:$("purchaseOrderSelect").value||null,amount,payment_method:d.get("payment_method"),paid_at:new Date(d.get("paid_at")+"T12:00:00").toISOString(),reference:String(d.get("reference")||"").trim()||null,notes:String(d.get("notes")||"").trim()||null,created_by:u.data.user.id};
 const btn=form.querySelector("button");btn.disabled=true;try{const r=await ctx.client.from("supplier_payments").insert(payload);if(r.error)throw r.error;form.reset();await load();$("financeNotice").textContent="Supplier payment saved."}catch(e){$("financeNotice").textContent="Could not save payment: "+e.message}finally{btn.disabled=false}
});
$("period").addEventListener("change",()=>{data.start=start();render()});
$("exportFinance").addEventListener("click",()=>{if(!data)return;const rows=[...data.payments.map(x=>({type:"customer_payment",date:x.paid_at||x.created_at,status:x.status,reference:x.reference||"",amount:x.status==="verified"?x.amount:0})),...data.expenses.map(x=>({type:"expense",date:x.expense_date,status:"recorded",reference:x.reference||x.description,amount:-Number(x.amount)})),...data.supplierPayments.map(x=>({type:"supplier_payment",date:x.paid_at,status:x.reversed_at?"reversed":"recorded",reference:x.reference||"",amount:x.reversed_at?0:-Number(x.amount),original_amount:Number(x.amount),reversal_reason:x.reversal_reason||""}))];OmniBizExport.csv("omnibiz-finance.csv",rows)});
load().catch(e=>{$("financeNotice").textContent="Could not load finance: "+e.message});
})();