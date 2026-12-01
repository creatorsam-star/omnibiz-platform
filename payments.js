const KEY="omnibiz-payment-records-v1";
const form=document.getElementById("paymentForm"),rows=document.getElementById("paymentRows");
let records=(()=>{try{const v=JSON.parse(localStorage.getItem(KEY)||"[]");return Array.isArray(v)?v:[]}catch{return[]} })();
const money=n=>new Intl.NumberFormat("en-NG",{style:"currency",currency:"NGN"}).format(n);
function save(){localStorage.setItem(KEY,JSON.stringify(records));render()}
function td(value){const e=document.createElement("td");e.textContent=value||"—";return e}
function render(){
 document.getElementById("paymentCount").textContent=records.length+" record"+(records.length===1?"":"s");
 document.getElementById("paymentTotal").textContent=money(records.reduce((s,r)=>s+r.amount,0));
 rows.replaceChildren();
 if(!records.length){const tr=document.createElement("tr"),cell=td("No payment records yet.");cell.colSpan=6;cell.className="empty-state";tr.append(cell);rows.append(tr);return}
 records.forEach(r=>{const tr=document.createElement("tr");tr.append(td(r.date),td(r.payer),td(r.method),td(r.reference),td(money(r.amount)));const action=td("");const btn=document.createElement("button");btn.className="remove-button";btn.textContent="Remove";btn.type="button";btn.addEventListener("click",()=>{records=records.filter(x=>x.id!==r.id);save()});action.append(btn);tr.append(action);rows.append(tr)})
}
form.elements.date.value=new Date().toISOString().slice(0,10);
form.addEventListener("submit",e=>{e.preventDefault();const d=new FormData(form),amount=Number(d.get("amount"));if(!Number.isFinite(amount)||amount<=0)return;records.unshift({id:crypto.randomUUID?crypto.randomUUID():String(Date.now()),payer:String(d.get("payer")).trim(),amount,method:String(d.get("method")),reference:String(d.get("reference")).trim(),date:String(d.get("date"))});save();form.reset();form.elements.date.value=new Date().toISOString().slice(0,10)});
render();