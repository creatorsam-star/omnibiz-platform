(() => {
 const $=id=>document.getElementById(id);
 const config=window.OMNIBIZ_SUPABASE_CONFIG||{};
 const money=(v,c)=>{try{return new Intl.NumberFormat("en-NG",{style:"currency",currency:c||"NGN",maximumFractionDigits:2}).format(v)}catch{return "₦"+Number(v).toLocaleString("en-NG")}};
 const slug=new URLSearchParams(location.search).get("slug")||"";
 async function load(){
  if(!slug){$("profileStatus").textContent="This profile link is incomplete.";return;}
  const base=(config.url||"").replace(/\/$/,"");
  if(!base||!config.anonKey){$("profileStatus").textContent="Profile service is not configured.";return;}
  try{
   const res=await fetch(base+"/functions/v1/public-profile?slug="+encodeURIComponent(slug),{headers:{apikey:config.anonKey}});
   const data=await res.json();if(!res.ok)throw new Error(data.error||"Profile unavailable.");
   const p=data.profile||{},b=data.business;
   $("profileAvatar").src=p.avatar_url||"icons/omnibiz.svg";
   $("profileName").textContent=p.full_name||"OmniBiz member";
   $("profileBio").textContent=p.bio||"";
   $("profileViews").textContent=Number(p.view_count||0).toLocaleString()+" profile views";
   if(b?.storefront_enabled&&b.storefront_slug){const a=document.createElement("a");a.href="store.html?shop="+encodeURIComponent(b.storefront_slug);a.textContent="Visit "+b.name+"'s store";$("profileLinks").append(a);}
   $("productsHeading").textContent=b?"Products from "+b.name:"Uploaded products";
   const grid=$("profileProducts"),products=Array.isArray(data.products)?data.products:[];
   if(!products.length){const empty=document.createElement("div");empty.className="profile-state";empty.textContent="No public products have been uploaded yet.";grid.append(empty);}
   products.forEach(item=>{const card=document.createElement("article");card.className="profile-product";if(item.image_url){const img=document.createElement("img");img.src=item.image_url;img.alt=item.name;img.loading="lazy";card.append(img);}else{const ph=document.createElement("div");ph.className="placeholder";ph.textContent="🛍️";card.append(ph);}const info=document.createElement("div");info.className="profile-product-info";const title=document.createElement("h3");title.textContent=item.name;const price=document.createElement("strong");price.textContent=money(item.price,b?.currency);const views=document.createElement("small");views.textContent=Number(item.view_count||0).toLocaleString()+" views";info.append(title,price,views);card.append(info);grid.append(card);});
   $("profileContent").hidden=false;$("profileStatus").hidden=true;
  }catch(e){$("profileStatus").textContent=e.message||"Could not load this profile. Please refresh.";}
 }
 load();
})();