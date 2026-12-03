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
  await verifyReturnedDeposit();
  await verifyPendingDeposits();
 }
 async function verifyReturnedDeposit(){
  const params=new URLSearchParams(location.search);
  const reference=params.get("reference")||params.get("trxref");
  if(!reference)return;
  if(!/^OBW-[A-F0-9]{32}$/.test(reference)){say("The payment return reference is invalid. Your wallet has not been changed.");return;}
  const button=$("depositButton");
  button.disabled=true;
  say("Checking payment securely with Paystack…");
  try{
   const {data,error}=await client.functions.invoke("wallet-topup-verify",{body:{reference}});
   if(error)throw error;
   if(data?.status==="paid"||data?.verified){
    say("Payment confirmed. Your wallet balance has been updated.");
   }else if(data?.status==="failed"){
    say("Paystack reports that this payment failed. No wallet credit was made.");
   }else{
    say(data?.message||"Payment is not confirmed yet. Your wallet will only be credited after Paystack confirms it.");
   }
   await refresh();
   if(data?.status==="paid"||data?.verified||data?.status==="failed"){
    params.delete("reference");params.delete("trxref");
    const query=params.toString();
    history.replaceState({},document.title,location.pathname+(query?"?"+query:"")+location.hash);
   }
  }catch(err){
   say(err.message||"Could not verify the payment yet. Refresh this page to try again.");
  }finally{
   button.disabled=false;
  }
 }
 async function verifyPendingDeposits(){
  try{
   const {data:pending,error}=await client.from("customer_wallet_topups")
    .select("reference,status").eq("status","pending").order("created_at",{ascending:false}).limit(5);
   if(error)throw error;
   let credited=false;
   for(const item of pending||[]){
    const {data,error:verifyError}=await client.functions.invoke("wallet-topup-verify",{body:{reference:item.reference}});
    if(verifyError)continue;
    if(data?.status==="paid"||data?.verified)credited=true;
   }
   if(credited){say("A previously pending Paystack payment has been confirmed and credited.");await refresh();}
  }catch(error){console.warn("Pending wallet reconciliation could not finish:",error);}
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
 setup().catch(e=>{ $("walletStatus").textContent="Connection issue";say(e.message||"Could not load wallet.");});
})();