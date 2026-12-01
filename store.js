(() => {
 const $=id=>document.getElementById(id),slug=new URLSearchParams(location.search).get("shop")||"";
 const status=t=>$("storeStatus").textContent=t;
 if(!slug){status("This store link is incomplete. Ask the business for its correct store address.");return}
 const config=window.OMNIBIZ_SUPABASE_CONFIG||{};
 if(!config.url||!config.anonKey){status("Store connection is not configured.");return}
 const endpoint=config.url.replace(/\/$/,"")+"/functions/v1/public-storefront?slug="+encodeURIComponent(slug);
 const money=(n,c)=>new Intl.NumberFormat("en-NG",{style:"currency",currency:c||"NGN",maximumFractionDigits:2}).format(n);
 async function load(){try{const r=await fetch(endpoint,{headers:{apikey:config.anonKey}});const data=await r.json();if(!r.ok)throw new Error(data.error||"Store unavailable");$("storeName").textContent=data.store.name;$("storeIntro").textContent="Browse products from "+data.store.name+".";const grid=$("productGrid");grid.replaceChildren();if(!data.products.length){grid.innerHTML='<div class="store-empty">No products are available yet. Please check back later.</div>';status("Store is open.");return}for(const p of data.products){const card=document.createElement("article");card.className="store-card";const title=document.createElement("h2");title.textContent=p.name;const desc=document.createElement("p");desc.textContent=p.description||"Quality product from "+data.store.name+".";const price=document.createElement("div");price.className="store-price";price.textContent=money(p.price,data.store.currency);const stock=document.createElement("div");stock.className="store-stock";stock.textContent=p.in_stock?"In stock":"Currently out of stock";card.append(title,desc,price,stock);grid.append(card)}status("Store is open. Online ordering and checkout are coming next.")}catch(e){status(e.message)}}
 load();
})();