(() => {
 const $=id=>document.getElementById(id),cfg=window.OMNIBIZ_SUPABASE_CONFIG||{};
 const money=n=>new Intl.NumberFormat("en-NG",{style:"currency",currency:"NGN"}).format(Number(n||0));
 let client=null,user=null;
 const say=t=>$("walletMessage").textContent=t;
 async function setup(){
  if(!window.supabase||!cfg.url||!cfg.anonKey)throw new Error("Wallet connection is unavailable.");
  client=window.supabase.createClient(cfg.url,cfg.anonKey,{auth:{persistSession:true,autoRefreshToken:true,detectSessionInUrl:true}});
  const {data:{session},error}=await client.auth.getSession();if(error)throw error;
  if(!session){$("walletStatus").textContent="Sign in required";$("walletRows").innerHTML='<tr><td colspan="4">Please <a href="auth.html?mode=login&next=wallet.html">sign in</a> to access your wallet.</td></tr>'; $("depositButton").disabled=true;return;}
  user=session.user;$("walletStatus").textContent="● Secure account";
  await refresh();
 }
 async function refresh(){
  const [{data:wallet,error:we},{data:tx,error:te},{data:topups,error:tu}]=await Promise.all([
   client.rpc("get_customer_wallet"),
   client.from("customer_wallet_transactions").select("id,entry_type,amount_minor,direction,reference,description,created_at").order("created_at",{ascending:false}).limit(30),
   client.from("customer_wallet_topups").select("id,amount_minor,reference,status,created_at,paid_at").order("created_at",{ascending:false}).limit(20)
  ]);
  if(we)throw we;if(te)throw te;if(tu)throw tu;
  const topupRows=$("topupRows");topupRows.replaceChildren();
  if(!topups?.length){const tr=document.createElement("tr"),td=document.createElement("td");td.colSpan=4;td.textContent="No deposits started yet.";td.className="empty-state";tr.append(td);topupRows.append(tr);}
  else topups.forEach(item=>{const tr=document.createElement("tr");[new Date(item.created_at).toLocaleString(),money(Number(item.amount_minor)/100),item.reference,String(item.status||"pending").toUpperCase()].forEach(v=>{const td=document.createElement("td");td.textContent=v;tr.append(td)});topupRows.append(tr);});
  const w=Array.isArray(wallet)?wallet[0]:wallet;
  $("walletBalance").textContent=money(Number(w?.balance_minor||0)/100);
  $("walletCurrency").textContent=w?.currency||"NGN";
  const rows=$("walletRows");rows.replaceChildren();
  if(!tx?.length){const tr=document.createElement("tr"),td=document.createElement("td");td.colSpan=4;td.textContent="No wallet activity yet.";td.className="empty-state";tr.append(td);rows.append(tr);return;}
  tx.forEach(item=>{const tr=document.createElement("tr");[new Date(item.created_at).toLocaleString(),item.description||item.entry_type,item.reference,(item.direction==="debit"?"−":"+")+money(Number(item.amount_minor)/100)].forEach(v=>{const td=document.createElement("td");td.textContent=v;tr.append(td)});rows.append(tr)});
 }
 $("depositForm").addEventListener("submit",async e=>{
  e.preventDefault();if(!user)return;
  const amount=Number($("depositAmount").value),button=$("depositButton");
  if(!Number.isInteger(amount)||amount<100||amount>5000000){say("Enter an amount from ₦100 to ₦5,000,000.");return;}
  button.disabled=true;button.textContent="Preparing secure payment…";say("");
  try{
   const {data:{session},error}=await client.auth.getSession();if(error||!session)throw new Error("Your session expired. Sign in again.");
   const response=await fetch(cfg.url+"/functions/v1/wallet-topup-initialize",{method:"POST",headers:{apikey:cfg.anonKey,Authorization:"Bearer "+session.access_token,"Content-Type":"application/json"},body:JSON.stringify({amount})});
   const result=await response.json();if(!response.ok)throw new Error(result.error||"Could not start deposit.");
   location.href=result.authorization_url;
  }catch(err){say(err.message||"Deposit could not be started.");button.disabled=false;button.textContent="Continue to secure payment";}
 });
 const params=new URLSearchParams(location.search);
 if(params.has("reference")){say("Payment submitted. Your wallet will update after Paystack confirms it.");setTimeout(()=>refresh().catch(()=>{}),2500);setTimeout(()=>refresh().catch(()=>{}),7000);}
 setup().catch(e=>{ $("walletStatus").textContent="Connection issue";say(e.message||"Could not load wallet.");});
})();