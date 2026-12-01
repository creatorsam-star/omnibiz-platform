(() => {
 const $=id=>document.getElementById(id),slug=new URLSearchParams(location.search).get("shop")||"",cart=new Map();
 const status=t=>$("storeStatus").textContent=t;
 const config=window.OMNIBIZ_SUPABASE_CONFIG||{};
 const base=(config.url||"").replace(/\/$/,"");
 const money=(n,c="NGN")=>new Intl.NumberFormat("en-NG",{style:"currency",currency:c,maximumFractionDigits:2}).format(n);
 let currency="NGN",products=[];
 if(!slug){status("This store link is incomplete. Ask the business for its correct store address.");return}
 if(!base||!config.anonKey){status("Store connection is not configured.");return}
 function renderCart(){
  const box=$("cartItems");box.replaceChildren();let total=0,count=0;
  for(const [id,qty] of cart){const p=products.find(x=>x.id===id);if(!p)continue;total+=p.price*qty;count+=qty;
   const row=document.createElement("div");row.className="cart-row";const left=document.createElement("div");const title=document.createElement("strong");title.textContent=p.name;const detail=document.createElement("small");detail.textContent=money(p.price,currency)+" each";left.append(title,detail);
   const controls=document.createElement("div");controls.className="cart-controls";const minus=document.createElement("button");minus.type="button";minus.textContent="−";minus.setAttribute("aria-label","Remove one "+p.name);minus.onclick=()=>change(id,-1);const number=document.createElement("span");number.textContent=String(qty);const plus=document.createElement("button");plus.type="button";plus.textContent="+";plus.setAttribute("aria-label","Add one "+p.name);plus.disabled=qty>=20||qty>=p.stock;plus.onclick=()=>change(id,1);controls.append(minus,number,plus);row.append(left,controls);box.append(row);
  }
  if(!count)box.textContent="Your cart is empty.";
  $("cartTotal").textContent=money(total,currency);$("checkoutButton").disabled=count===0;
 }
 function change(id,delta){const p=products.find(x=>x.id===id);const next=(cart.get(id)||0)+delta;if(next<=0)cart.delete(id);else if(next<=20&&next<=p.stock)cart.set(id,next);renderCart()}
 async function load(){try{
  const r=await fetch(base+"/functions/v1/public-storefront?slug="+encodeURIComponent(slug),{headers:{apikey:config.anonKey}});
  const data=await r.json();if(!r.ok)throw new Error(data.error||"Store unavailable");
  currency=data.store.currency||"NGN";products=data.products||[];$("storeName").textContent=data.store.name;$("storeIntro").textContent="Browse products from "+data.store.name+".";
  const grid=$("productGrid");grid.replaceChildren();
  if(!products.length){grid.innerHTML='<div class="store-empty">No products are available yet. Please check back later.</div>';status("Store is open.");return}
  for(const p of products){const card=document.createElement("article");card.className="store-card";const title=document.createElement("h2");title.textContent=p.name;const desc=document.createElement("p");desc.textContent=p.description||"Quality product from "+data.store.name+".";const price=document.createElement("div");price.className="store-price";price.textContent=money(p.price,currency);const stock=document.createElement("div");stock.className="store-stock";stock.textContent=p.in_stock?"In stock":"Currently out of stock";const add=document.createElement("button");add.className="add-cart";add.type="button";add.textContent="Add to cart";add.disabled=!p.in_stock||p.price<=0;add.onclick=()=>{const q=cart.get(p.id)||0;if(q<20&&q<p.stock)cart.set(p.id,q+1);renderCart()};card.append(title,desc,price,stock,add);grid.append(card)}
  renderCart();status("Store is open. Add products to your cart to order.");
 }catch(e){status(e.message)}}
 $("checkoutForm").addEventListener("submit",async e=>{
  e.preventDefault();if(!cart.size)return;
  const button=$("checkoutButton");button.disabled=true;button.textContent="Preparing secure checkout…";status("Creating your order securely…");
  try{
   const payload={slug,name:$("buyerName").value.trim(),email:$("buyerEmail").value.trim(),phone:$("buyerPhone").value.trim(),delivery_address:$("deliveryAddress").value.trim(),website:$("websiteField").value,items:[...cart].map(([product_id,quantity])=>({product_id,quantity}))};
   const r=await fetch(base+"/functions/v1/create-storefront-order",{method:"POST",headers:{apikey:config.anonKey,"Content-Type":"application/json"},body:JSON.stringify(payload)});
   const data=await r.json();if(!r.ok)throw new Error(data.error||"Could not create order.");
   status("Order "+data.order_reference+" created. Redirecting to secure Paystack checkout…");
   location.assign(data.authorization_url);
  }catch(err){status(err.message);button.disabled=false;button.textContent="Try checkout again"}
 });
 load();
})();