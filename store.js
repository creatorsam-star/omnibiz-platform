(() => {
  const $ = id => document.getElementById(id);
  const slug = new URLSearchParams(location.search).get("shop") || "";
  const cart = new Map();
  const cartParts = key => { const i=key.indexOf("::"); return i<0?{id:key,color:""}:{id:key.slice(0,i),color:key.slice(i+2)}; };
  const cartKeyFor = (id,color="") => id+"::"+color;
  const cartKey = "omnibiz-cart:" + slug;
  const config = window.OMNIBIZ_SUPABASE_CONFIG || {};
  const base = (config.url || "").replace(/\/$/, "");
  let currency = "NGN", products = [], store = {};
  const authClient = window.supabase?.createClient(config.url, config.anonKey, {auth:{persistSession:true,autoRefreshToken:true}});
  const countryNames = typeof Intl.DisplayNames === "function" ? new Intl.DisplayNames(["en"], {type:"region"}) : { of: code => code };
  const countryCodes = "AD AE AF AG AI AL AM AO AQ AR AS AT AU AW AX AZ BA BB BD BE BF BG BH BI BJ BL BM BN BO BQ BR BS BT BV BW BY BZ CA CC CD CF CG CH CI CK CL CM CN CO CR CU CV CW CX CY CZ DE DJ DK DM DO DZ EC EE EG EH ER ES ET FI FJ FK FM FO FR GA GB GD GE GF GG GH GI GL GM GN GP GQ GR GS GT GU GW GY HK HM HN HR HT HU ID IE IL IM IN IO IQ IR IS IT JE JM JO JP KE KG KH KI KM KN KP KR KW KY KZ LA LB LC LI LK LR LS LT LU LV LY MA MC MD ME MF MG MH MK ML MM MN MO MP MQ MR MS MT MU MV MW MX MY MZ NA NC NE NF NG NI NL NO NP NR NU NZ OM PA PE PF PG PH PK PL PM PN PR PS PT PW PY QA RE RO RS RU RW SA SB SC SD SE SG SH SI SJ SK SL SM SN SO SR SS ST SV SX SY SZ TC TD TF TG TH TJ TK TL TM TN TO TR TT TV TW TZ UA UG UM US UY UZ VA VC VE VG VI VN VU WF WS YE YT ZA ZM ZW".split(" ");
  const money = (n, c = currency) => new Intl.NumberFormat("en-NG", {
    style: "currency", currency: c, maximumFractionDigits: 2
  }).format(n);
  const status = message => $("storeStatus").textContent = message;
  window.addEventListener("error", event => {
    const box = $("storeStatus");
    if (box && /Connecting to store|Loading store/i.test(box.textContent)) {
      box.textContent = "The store page encountered a loading error. Please refresh; if it continues, contact the store owner.";
    }
  });

  if (!slug) { status("This store link is incomplete."); return; }
  if (!base || !config.anonKey) { status("Store connection is not configured."); return; }

  // Buyer image viewer: tap any product photo to open a full-screen gallery.
  let imageViewer, viewerImage, viewerIndex = 0, viewerGallery = [];
  function ensureImageViewer() {
    if (imageViewer) return;
    imageViewer = document.createElement("div");
    imageViewer.className = "ob-image-viewer";
    imageViewer.hidden = true;
    imageViewer.setAttribute("role", "dialog");
    imageViewer.setAttribute("aria-modal", "true");
    imageViewer.setAttribute("aria-label", "Product image gallery");
    imageViewer.innerHTML = '<button type="button" class="ob-viewer-close" aria-label="Close image viewer">×</button><button type="button" class="ob-viewer-prev" aria-label="Previous image">‹</button><img alt="Product enlarged view"><button type="button" class="ob-viewer-next" aria-label="Next image">›</button><div class="ob-viewer-count" aria-live="polite"></div>';
    document.body.append(imageViewer);
    viewerImage = imageViewer.querySelector("img");
    imageViewer.querySelector(".ob-viewer-close").addEventListener("click", closeImageViewer);
    imageViewer.querySelector(".ob-viewer-prev").addEventListener("click", () => showViewerImage(viewerIndex - 1));
    imageViewer.querySelector(".ob-viewer-next").addEventListener("click", () => showViewerImage(viewerIndex + 1));
    imageViewer.addEventListener("click", event => { if (event.target === imageViewer) closeImageViewer(); });
    document.addEventListener("keydown", event => {
      if (imageViewer.hidden) return;
      if (event.key === "Escape") closeImageViewer();
      if (event.key === "ArrowLeft") showViewerImage(viewerIndex - 1);
      if (event.key === "ArrowRight") showViewerImage(viewerIndex + 1);
    });
  }
  function showViewerImage(index) {
    if (!viewerGallery.length) return;
    viewerIndex = (index + viewerGallery.length) % viewerGallery.length;
    viewerImage.src = viewerGallery[viewerIndex];
    imageViewer.querySelector(".ob-viewer-count").textContent = (viewerIndex + 1) + " / " + viewerGallery.length;
    imageViewer.querySelector(".ob-viewer-prev").hidden = viewerGallery.length < 2;
    imageViewer.querySelector(".ob-viewer-next").hidden = viewerGallery.length < 2;
  }
  function openImageViewer(gallery, index = 0, alt = "Product image") {
    ensureImageViewer();
    viewerGallery = gallery;
    viewerImage.alt = alt;
    showViewerImage(index);
    imageViewer.hidden = false;
    document.body.classList.add("ob-viewer-open");
    imageViewer.querySelector(".ob-viewer-close").focus();
  }
  function closeImageViewer() {
    if (!imageViewer) return;
    imageViewer.hidden = true;
    document.body.classList.remove("ob-viewer-open");
  }

  function saveCart() { try { localStorage.setItem(cartKey, JSON.stringify([...cart])); } catch (_) {} }

  function subtotal() {
    return [...cart].reduce((sum, [id, qty]) => {
      const product = products.find(item => item.id === cartParts(id).id);
      return sum + (product ? product.price * qty : 0);
    }, 0);
  }

  function renderCart() {
    const box = $("cartItems");
    box.replaceChildren();
    for (const [id, qty] of cart) {
      const parts=cartParts(id), product = products.find(item => item.id === parts.id);
      if (!product) continue;
      const row = document.createElement("div");
      row.className = "cart-row";
      const left = document.createElement("div");
      const name = document.createElement("strong");
      const detail = document.createElement("small");
      name.textContent = product.name + (parts.color ? " · "+parts.color : "");
      detail.textContent = money(product.price) + " each";
      left.append(name, detail);
      const controls = document.createElement("div");
      controls.className = "cart-controls";
      const minus = document.createElement("button");
      minus.type = "button"; minus.textContent = "−";
      minus.onclick = () => change(product.id, -1, parts.color);
      const count = document.createElement("span"); count.textContent = qty;
      const plus = document.createElement("button");
      plus.type = "button"; plus.textContent = "+";
      plus.disabled = qty >= 20 || qty >= product.stock;
      plus.onclick = () => change(product.id, 1, parts.color);
      controls.append(minus, count, plus);
      const right = document.createElement("div");
      right.style.textAlign = "right";
      const lineTotal = document.createElement("div");
      lineTotal.className = "cart-line-total";
      lineTotal.textContent = money(product.price * qty);
      const remove = document.createElement("button");
      remove.type = "button";
      remove.className = "cart-remove";
      remove.textContent = "Remove";
      remove.setAttribute("aria-label", "Remove " + product.name + " from cart");
      remove.onclick = () => { cart.delete(id); saveCart(); renderCart(); };
      right.append(lineTotal, remove);
      row.append(left, controls, right);
      box.append(row);
    }
    if (!cart.size) box.textContent = "Your cart is empty.";
    const deliveryFee = Number(store.delivery_fee || 0);
    if ($("deliveryFeeAmount")) $("deliveryFeeAmount").textContent = money(deliveryFee);
    $("cartTotal").textContent = money(subtotal() + deliveryFee);
    $("checkoutButton").disabled = !cart.size || subtotal() <= 0;
  }

  function change(id, delta, color="") {
    const product = products.find(item => item.id === id), key=cartKeyFor(id,color);
    const qty = (cart.get(key) || 0) + delta;
    if (qty <= 0) cart.delete(key);
    else if (qty <= 20 && qty <= product.stock) cart.set(key, qty);
    saveCart(); renderCart();
  }

  function renderProducts() {
    const term = $("productSearch").value.trim().toLowerCase();
    const category = $("categoryFilter").value;
    const grid = $("productGrid");
    grid.replaceChildren();
    let list = products.filter(product =>
      (!category || product.category === category) &&
      (!term || (product.name + " " + product.description + " " + product.category).toLowerCase().includes(term))
    );
    const count=$("productResultCount");
    if(count){const total=products.length;count.textContent=term||category?`${list.length} of ${total} products found`:`Showing ${total} products`;}
    const clear=$("clearProductSearch");if(clear)clear.disabled=!term&&!category;
    const sort = $("sortProducts")?.value || "featured";
    if (sort === "price-low") list.sort((a,b) => a.price - b.price);
    if (sort === "price-high") list.sort((a,b) => b.price - a.price);
    if (sort === "rating") list.sort((a,b) => (b.average_rating || 0) - (a.average_rating || 0) || b.review_count - a.review_count);
    if (sort === "reviews") list.sort((a,b) => b.review_count - a.review_count || (b.average_rating || 0) - (a.average_rating || 0));
    if (!list.length) {
      const empty = document.createElement("div");
      empty.className = "store-empty";
      empty.textContent = "No matching products found.";
      grid.append(empty);
      return;
    }

    for (const product of list) {
      const card = document.createElement("article");
      card.className = "store-card";
      const cat = document.createElement("span");
      cat.className = "store-category"; cat.textContent = product.category;
      const gallery=[...(product.image_urls||[]),...(product.image_url?[product.image_url]:[])].filter((v,i,a)=>v&&a.indexOf(v)===i);
      if (gallery.length) { let selectedImage=0; const photo = document.createElement("img"); photo.className = "store-product-image"; photo.src = gallery[0]; photo.alt = product.name + " — tap to enlarge"; photo.loading = "lazy"; photo.tabIndex=0; photo.setAttribute("role","button"); photo.setAttribute("aria-label","View "+product.name+" images"); const openGallery=()=>openImageViewer(gallery,selectedImage,product.name); photo.addEventListener("click",openGallery); photo.addEventListener("keydown",event=>{if(event.key==="Enter"||event.key===" "){event.preventDefault();openGallery()}}); card.append(photo); if(gallery.length>1){const thumbs=document.createElement("div");thumbs.className="store-image-thumbnails";gallery.forEach((src,index)=>{const im=document.createElement("img");im.src=src;im.alt=product.name+" image "+(index+1);im.loading="lazy";im.tabIndex=0;im.setAttribute("role","button");im.setAttribute("aria-label","View image "+(index+1));im.onclick=()=>{selectedImage=index;photo.src=src};im.onkeydown=event=>{if(event.key==="Enter"||event.key===" "){event.preventDefault();selectedImage=index;photo.src=src}};thumbs.append(im)});card.append(thumbs)} }
      const title = document.createElement("h2"); title.textContent = product.name;
      const desc = document.createElement("p");
      desc.textContent = product.description || "Quality product from " + store.name + ".";
      const price = document.createElement("div");
      price.className = "store-price"; price.textContent = money(product.price);
      const stock = document.createElement("div");
      stock.className = "store-stock";
      stock.textContent = product.in_stock ? "In stock" : "Currently out of stock";
      const rating = document.createElement("div");
      rating.className = "store-stock";
      rating.textContent = product.review_count
        ? "★".repeat(Math.round(product.average_rating || 0)) + "☆".repeat(5 - Math.round(product.average_rating || 0)) +
          " " + product.average_rating + " / 5 · " + product.review_count + " verified review" + (product.review_count === 1 ? "" : "s")
        : "☆☆☆☆☆ · No reviews yet";
      rating.classList.add("store-rating-stars");
      card.append(cat, title, desc, price, rating);
      const views = document.createElement("small");
      views.className = "store-stock";
      views.textContent = Number(product.view_count || 0).toLocaleString() + " views";
      card.append(views);

      for (const review of (product.recent_reviews || [])) {
        const quote = document.createElement("blockquote");
        quote.className = "store-review";
        const stars = document.createElement("strong");
        stars.textContent = "★".repeat(review.rating) + "☆".repeat(5 - review.rating);
        const comment = document.createElement("p");
        comment.textContent = review.text;
        quote.append(stars, comment);
        card.append(quote);
      }

      card.append(stock);
      let colourSelect=null;
      if(Array.isArray(product.colors)&&product.colors.length){const label=document.createElement("label");label.textContent="Colour";label.style.cssText="font-size:.85rem;font-weight:600;margin:8px 0";colourSelect=document.createElement("select");colourSelect.style.cssText="width:100%;padding:9px;border:1px solid #d0d5dd;border-radius:8px";colourSelect.add(new Option("Choose colour",""));product.colors.forEach(c=>colourSelect.add(new Option(c,c)));label.append(colourSelect);card.append(label)}
      const add = document.createElement("button");
      add.className = "add-cart"; add.type = "button"; add.textContent = "Add to cart";
      add.disabled = !product.in_stock || product.price <= 0 || (!!colourSelect && !colourSelect.value);
      if(colourSelect)colourSelect.addEventListener("change",()=>{add.disabled=!product.in_stock||product.price<=0||!colourSelect.value});
      add.onclick = () => change(product.id, 1, colourSelect?.value||"");
      card.append(add);
      grid.append(card);
    }
  }


  function setupDeliveryLocation() {
    const country = $("deliveryCountry"), state = $("deliveryState");
    country.replaceChildren(new Option("Select country", ""));
    countryCodes.map(code => [code, countryNames.of(code)]).sort((a,b)=>a[1].localeCompare(b[1])).forEach(([code,name])=>country.add(new Option(name,code)));
    country.value = "NG";
    loadStates();
    country.addEventListener("change", loadStates);
    state.addEventListener("change", () => loadPopularAreas());
    $("destinationType").addEventListener("change", () => {
      $("institutionLabel").hidden = $("destinationType").value === "home";
      if (!$("institutionLabel").hidden) searchInstitutions("");
    });
    $("institutionSearch").addEventListener("input", debounce(() => searchInstitutions($("institutionSearch").value), 650));
    $("deliveryArea").addEventListener("input", debounce(() => searchAreas($("deliveryArea").value), 650));
    $("useMyLocation").addEventListener("click", useCurrentLocation);
    const buyerSearch=$("buyerLocationSearch"),buyerResults=$("buyerLocationResults");let buyerSearchTimer=null,buyerSearchController=null;function showBuyerLocationResults(items){buyerResults.replaceChildren();if(!items.length){const p=document.createElement("p");p.textContent="No matching places found. You can enter the details manually below.";buyerResults.append(p);return}items.forEach(item=>{const b=document.createElement("button");b.type="button";b.style.cssText="text-align:left;padding:10px;border:1px solid #d0d5dd;border-radius:8px;background:#fff;color:#344054";b.textContent=item.display_name;b.addEventListener("click",async()=>{const a=item.address||{},code=(a.country_code||"").toUpperCase();if(code&&countryCodes.includes(code)&&country.value!==code){country.value=code;await loadStates()}const stateName=a.state||a.region||a.province||"";let stateOption=[...state.options].find(o=>o.value.toLowerCase()===stateName.toLowerCase());if(!stateOption&&stateName){state.add(new Option(stateName,stateName));stateOption=[...state.options].find(o=>o.value===stateName)}if(stateOption)state.value=stateOption.value;$("deliveryArea").value=a.city||a.town||a.village||a.municipality||a.suburb||a.city_district||a.county||"";$("deliveryAddress").value=[a.house_number,a.road||a.pedestrian||a.footway,a.neighbourhood].filter(Boolean).join(", ");const cls=(item.type||"")+" "+(item.class||"")+" "+(item.category||"");if(/university/i.test(cls)||/university/i.test(item.display_name))$("destinationType").value="university";else if(/polytechnic/i.test(item.display_name))$("destinationType").value="polytechnic";else if(/college|school/i.test(cls)||/college/i.test(item.display_name))$("destinationType").value="college";$("institutionLabel").hidden=$("destinationType").value==="home";if(!$("institutionLabel").hidden)$("institutionSearch").value=item.name||item.display_name.split(",")[0];buyerSearch.value=item.display_name;buyerResults.replaceChildren();$("locationStatus").textContent="Location selected. Review the details before placing your order."});buyerResults.append(b)});}buyerSearch.addEventListener("input",()=>{clearTimeout(buyerSearchTimer);if(buyerSearchController)buyerSearchController.abort();const q=buyerSearch.value.trim();if(q.length<3){buyerResults.replaceChildren();return}buyerSearchTimer=setTimeout(async()=>{buyerSearchController=new AbortController();$("locationStatus").textContent="Searching delivery locations and schools…";try{const r=await fetch("https://nominatim.openstreetmap.org/search?format=jsonv2&addressdetails=1&namedetails=1&limit=8&q="+encodeURIComponent(q),{signal:buyerSearchController.signal,headers:{"Accept-Language":"en"}});if(!r.ok)throw new Error();const data=await r.json();showBuyerLocationResults(data);$("locationStatus").textContent=data.length?"Select the correct result from the list.":"No results found. Enter the details manually."}catch(e){if(e.name!=="AbortError")$("locationStatus").textContent="Search is temporarily unavailable. Enter the details manually."}},850)});

  }
  const nigeriaStates = {
    "Abia":["Umuahia","Aba","Ohafia"],"Adamawa":["Yola","Mubi","Numan"],"Akwa Ibom":["Uyo","Eket","Ikot Ekpene"],"Anambra":["Awka","Onitsha","Nnewi"],"Bauchi":["Bauchi","Azare","Misau"],"Bayelsa":["Yenagoa","Ogbia","Brass"],"Benue":["Makurdi","Gboko","Otukpo"],"Borno":["Maiduguri","Biu","Bama"],"Cross River":["Calabar","Ikom","Ogoja"],"Delta":["Asaba","Warri","Sapele","Ughelli"],"Ebonyi":["Abakaliki","Afikpo","Onueke"],"Edo":["Benin City","Auchi","Ekpoma"],"Ekiti":["Ado-Ekiti","Ikere-Ekiti","Iworoko"],"Enugu":["Enugu","Nsukka","Agbani"],"FCT":["Abuja","Gwagwalada","Kubwa","Bwari","Lugbe","Karu","Nyanya","Garki","Wuse"],"Gombe":["Gombe","Kumo","Deba"],"Imo":["Owerri","Orlu","Okigwe"],"Jigawa":["Dutse","Hadejia","Kazaure"],"Kaduna":["Kaduna","Zaria","Kafanchan"],"Kano":["Kano","Wudil","Gwarzo"],"Katsina":["Katsina","Funtua","Daura"],"Kebbi":["Birnin Kebbi","Argungu","Yauri"],"Kogi":["Lokoja","Okene","Idah"],"Kwara":["Ilorin","Offa","Jebba"],"Lagos":["Ikeja","Lekki","Victoria Island","Ikorodu","Surulere","Yaba","Ajah","Epe","Badagry"],"Nasarawa":["Lafia","Keffi","Karu"],"Niger":["Minna","Suleja","Bida"],"Ogun":["Abeokuta","Ijebu-Ode","Sagamu","Ota"],"Ondo":["Akure","Ondo","Owo"],"Osun":["Osogbo","Ile-Ife","Ilesa","Ede","Ikirun"],"Oyo":["Ibadan","Ogbomoso","Oyo","Iseyin"],"Plateau":["Jos","Bukuru","Pankshin"],"Rivers":["Port Harcourt","Obio-Akpor","Bonny","Eleme"],"Sokoto":["Sokoto","Tambuwal","Gwadabawa"],"Taraba":["Jalingo","Wukari","Bali"],"Yobe":["Damaturu","Potiskum","Gashua"],"Zamfara":["Gusau","Kaura Namoda","Talata Mafara"]
  };
  async function loadStates() {
    const state=$("deliveryState"), code=$("deliveryCountry").value;
    state.disabled=true;state.replaceChildren(new Option("Loading states…",""));
    let names = code==="NG" ? Object.keys(nigeriaStates) : [];
    if(code && code!=="NG") {
      try {
        const r=await fetch("https://countriesnow.space/api/v0.1/countries/states",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({country:countryNames.of(code)})});
        const d=await r.json();names=(d.data?.states||[]).map(x=>x.name).filter(Boolean);
      } catch(_) {}
    }
    state.replaceChildren(new Option(names.length?"Select state / province":"Type state / province in the area field",""));
    names.sort().forEach(n=>state.add(new Option(n,n)));
    state.disabled=!names.length;
    loadPopularAreas();
  }
  function loadPopularAreas() {
    const list=$("deliveryAreaOptions");list.replaceChildren();
    (nigeriaStates[$("deliveryState").value]||[]).forEach(a=>list.append(new Option(a,a)));
    searchAreas("");
  }
  function debounce(fn,ms){let timer;return(...args)=>{clearTimeout(timer);timer=setTimeout(()=>fn(...args),ms)}}
  async function nominatimSearch(q,kind) {
    const country=$("deliveryCountry").value, state=$("deliveryState").value, area=$("deliveryArea").value;
    const countryName=countryNames.of(country||"");
    const query=[q,kind==="institution"?(kind==="institution"?"university college school":""): "",area,state,countryName].filter(Boolean).join(", ");
    const url="https://nominatim.openstreetmap.org/search?format=jsonv2&limit=8&addressdetails=1&q="+encodeURIComponent(query);
    const r=await fetch(url,{headers:{Accept:"application/json"}});if(!r.ok)throw new Error("Location search unavailable");
    return await r.json();
  }
  async function searchAreas(q) {
    if(q.trim().length<2)return;
    try{const results=await nominatimSearch(q,"area"),list=$("deliveryAreaOptions");list.replaceChildren();results.forEach(x=>{const label=x.name||x.display_name.split(",")[0];list.append(new Option(label,label))})}catch(_){}
  }
  async function searchInstitutions(q) {
    if(q.trim().length<2)return;
    try{const results=await nominatimSearch(q,"institution"),list=$("institutionOptions");list.replaceChildren();results.forEach(x=>{const label=x.name||x.display_name.split(",")[0];list.append(new Option(label,label))})}catch(_){}
  }
  async function useCurrentLocation() {
    const note=$("locationStatus");
    if(!navigator.geolocation){note.textContent="Location is not supported on this device.";return}
    note.textContent="Requesting location permission…";
    navigator.geolocation.getCurrentPosition(async pos=>{
      try{
        const r=await fetch("https://nominatim.openstreetmap.org/reverse?format=jsonv2&lat="+pos.coords.latitude+"&lon="+pos.coords.longitude);
        if(!r.ok)throw new Error();
        const d=await r.json(),a=d.address||{};
        const countryEntry=countryCodes.find(c=>countryNames.of(c).toLowerCase()===String(a.country||"").toLowerCase());
        if(countryEntry){$("deliveryCountry").value=countryEntry;await loadStates()}
        const stateName=a.state||a.region||a.province||"";
        const match=[...$("deliveryState").options].find(o=>o.value.toLowerCase()===stateName.toLowerCase());
        if(match)$("deliveryState").value=match.value;
        $("deliveryArea").value=a.suburb||a.city_district||a.town||a.city||a.village||"";
        $("deliveryAddress").value=[a.house_number,a.road,a.neighbourhood].filter(Boolean).join(", ");
        note.textContent="Location found. Please confirm the details.";
      }catch(_){note.textContent="Could not identify the address. Please enter it manually."}
    },err=>{note.textContent=err.code===1?"Location permission was denied. Enter your address manually.":"Could not get your location. Enter it manually."},{enableHighAccuracy:true,timeout:12000,maximumAge:60000});
  }
  function buildDeliveryAddress() {
    const country=$("deliveryCountry"),state=$("deliveryState"),type=$("destinationType").value;
    const parts=[$("deliveryAddress").value.trim(),$("deliveryArea").value.trim(),state.value||"",country.selectedOptions[0]?.textContent||""];
    if(type!=="home")parts.push(type.toUpperCase()+": "+$("institutionSearch").value.trim());
    return parts.filter(Boolean).join(", ").slice(0,500);
  }

  async function load() {
    try {
      const response = await fetch(base + "/functions/v1/public-storefront?slug=" + encodeURIComponent(slug), {
        headers: { apikey: config.anonKey }
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || "Store unavailable");
      store = data.store;
      currency = store.currency || "NGN";
      products = data.products || [];
      document.title = store.name + " — Online store";
      $("storeName").textContent = store.name;
      $("storeIntro").textContent = store.tagline || "Browse products from " + store.name + ".";
      if (store.logo_url) { $("shopLogo").src = store.logo_url; $("shopLogo").hidden = false; }
      if (store.announcement) { $("announcement").textContent = store.announcement; $("announcement").hidden = false; }
      document.documentElement.style.setProperty("--shop-accent", store.theme_color || "#175cd3");
      for (const value of [...new Set(products.map(product => product.category || "Other"))].sort()) {
        const option = document.createElement("option");
        option.value = value; option.textContent = value;
        $("categoryFilter").append(option);
      }
      $("storePhone").textContent = store.contact_phone ? "Contact: " + store.contact_phone : "";
      setupDeliveryLocation();
      try {
        const saved = JSON.parse(localStorage.getItem(cartKey) || "[]");
        for (const [savedKey, qty] of saved) {
          const parts=cartParts(savedKey), product = products.find(item => item.id === parts.id);
          const safeQty = Math.min(20, Number(qty) || 0, Number(product?.stock) || 0);
          if (product && safeQty > 0) cart.set(cartKeyFor(product.id,parts.color), safeQty);
        }
      } catch (_) {}
      renderProducts(); renderCart();
      status("Store is open. Browse, search or filter products.");
    } catch (error) {
      status(error.message || "Could not load this store.");
    }
  }

  $("productSearch").addEventListener("input", renderProducts);
  $("clearProductSearch")?.addEventListener("click",()=>{$("productSearch").value="";$("categoryFilter").value="";renderProducts();$("productSearch").focus();});
  $("categoryFilter").addEventListener("change", renderProducts);
  $("sortProducts")?.addEventListener("change", renderProducts);
  $("applyDiscount").addEventListener("click", () => {
    $("discountNote").textContent = $("discountCode").value.trim()
      ? "Discount will be validated securely at checkout." : "Enter a discount code.";
  });
  $("checkoutForm").addEventListener("submit", async event => {
    event.preventDefault();
    if (!cart.size) return;
    const button = $("checkoutButton");
    button.disabled = true; button.textContent = "Preparing secure checkout…";
    status("Creating your order securely…");
    try {
      const payload = {
        slug,
        name: $("buyerName").value.trim(),
        email: $("buyerEmail").value.trim(),
        phone: $("buyerPhone").value.trim(),
        delivery_address: buildDeliveryAddress(),
        website: $("websiteField").value,
        payment_method: $("storePaymentMethod")?.value || "cash_on_delivery",
        discount_code: $("discountCode").value.trim(),
        items: [...cart].map(([key, quantity]) => ({ product_id: cartParts(key).id, selected_color: cartParts(key).color || null, quantity }))
      };
      const headers = { apikey: config.anonKey, "Content-Type": "application/json" };
      if (payload.payment_method === "wallet") {
        const {data:{session}} = await authClient.auth.getSession();
        if (!session) { location.href = "auth.html?mode=login&next=" + encodeURIComponent("store.html?shop=" + slug); throw new Error("Sign in, then return to your cart to pay with your OmniBiz wallet."); }
        headers.Authorization = "Bearer " + session.access_token;
      }
      const response = await fetch(base + "/functions/v1/create-storefront-order", {
        method: "POST",
        headers,
        body: JSON.stringify(payload)
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || "Could not create order.");
      const trackingUrl = "track-order.html?reference=" + encodeURIComponent(data.order_reference) + "#token=" + encodeURIComponent(data.confirmation_token);
      try { localStorage.setItem("omnibiz-confirmation:" + data.order_reference, data.confirmation_token); } catch (_) {}
      const statusBox = $("storeStatus");
      statusBox.replaceChildren();
      const success = document.createElement("p");
      success.textContent = data.payment_method === "wallet" ? "Order " + data.order_reference + " placed and paid successfully with your OmniBiz wallet." : data.payment_method === "pay_before_delivery" ? "Order " + data.order_reference + " created. Complete online payment before dispatch." : "Order " + data.order_reference + " placed successfully. Pay cash when your order is delivered.";
      const privateLink = document.createElement("a");
      privateLink.href = trackingUrl;
      privateLink.textContent = "Open your private tracking and delivery-confirmation link";
      privateLink.style.display = "inline-block";
      privateLink.style.marginTop = "8px";
      privateLink.style.fontWeight = "700";
      statusBox.append(success, privateLink);
      if (data.authorization_url) {
        const payLink = document.createElement("a");
        payLink.href = data.authorization_url;
        payLink.textContent = "Continue to secure Paystack payment";
        payLink.style.display = "inline-block";
        payLink.style.marginTop = "10px";
        payLink.style.fontWeight = "700";
        statusBox.append(payLink);
      }
      cart.clear();
      saveCart();
      renderCart();
      button.textContent = data.authorization_url ? "Redirecting to payment…" : "Order placed";
      if (data.authorization_url) location.assign(data.authorization_url);
    } catch (error) {
      status(error.message || "Checkout could not be started.");
      button.disabled = false; button.textContent = "Try checkout again";
    }
  });
  load();
})();