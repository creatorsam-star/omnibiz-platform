(() => {
  const $ = (id) => document.getElementById(id);
  const config = window.OMNIBIZ_SUPABASE_CONFIG || {};
  const base = (config.url || "").replace(/\/$/, "");
  const grid = $("marketGrid");
  const status = $("marketStatus");
  let products = [], activeCategory = "", query = "";
  const formatMoney = (amount, currency) => {
    try { return new Intl.NumberFormat("en-NG", { style: "currency", currency: currency || "NGN", maximumFractionDigits: 2 }).format(amount); }
    catch (_) { return "₦" + Number(amount).toLocaleString("en-NG"); }
  };
  const safeText = (value) => String(value || "").trim();
  function renderCategories(categories) {
    const box = $("marketCategories"); box.replaceChildren();
    const all = document.createElement("button");
    all.className = "category-chip active"; all.textContent = "All products"; all.dataset.category = "";
    box.append(all);
    categories.forEach((category) => {
      const button = document.createElement("button");
      button.className = "category-chip"; button.textContent = category; button.dataset.category = category;
      box.append(button);
    });
    box.addEventListener("click", (event) => {
      const button = event.target.closest("button[data-category]");
      if (!button) return;
      activeCategory = button.dataset.category;
      box.querySelectorAll(".category-chip").forEach((item) => item.classList.toggle("active", item === button));
      render();
    });
  }
  function render() {
    const term = query.toLowerCase();
    let shown = products.filter((p) => (!activeCategory || p.category === activeCategory) &&
      (!term || [p.name,p.description,p.category,p.seller_name].join(" ").toLowerCase().includes(term)));
    const sort = $("marketSort").value;
    if (sort === "price-low") shown.sort((a,b) => a.price-b.price);
    if (sort === "price-high") shown.sort((a,b) => b.price-a.price);
    if (sort === "name") shown.sort((a,b) => a.name.localeCompare(b.name));
    $("marketResultCount").textContent = query || activeCategory ? shown.length + " matching products" : shown.length + " products available";
    grid.replaceChildren();
    if (!shown.length) {
      const empty = document.createElement("div"); empty.className = "market-empty";
      empty.textContent = products.length ? "No products match your search. Try another word or category." : "No published products yet. Sellers' products will appear here when they publish their storefront listings.";
      grid.append(empty); return;
    }
    shown.forEach((p) => {
      const card = document.createElement("article"); card.className = "market-product-card";
      const link = document.createElement("a"); link.className = "market-product-image"; link.href = "store.html?shop=" + encodeURIComponent(p.seller_slug);
      const gallery=[...(p.image_urls||[]),...(p.image_url?[p.image_url]:[])].filter((v,i,a)=>v&&a.indexOf(v)===i);
      if (gallery.length) { const img = document.createElement("img"); img.src = gallery[0]; img.alt = safeText(p.name); img.loading = "lazy"; link.append(img); }
      else { const placeholder = document.createElement("span"); placeholder.textContent = "🛍️"; link.append(placeholder); }
      const details = document.createElement("div"); details.className = "market-product-info";
      const category = document.createElement("span"); category.className = "market-product-category"; category.textContent = safeText(p.category);
      const name = document.createElement("h3"); name.textContent = safeText(p.name);
      const seller = document.createElement("p"); seller.className = "market-seller-name";
      if (p.seller_profile_slug) { const sellerLink = document.createElement("a"); sellerLink.href = "profile.html?slug=" + encodeURIComponent(p.seller_profile_slug); sellerLink.textContent = "Sold by " + safeText(p.seller_name); seller.append(sellerLink); }
      else seller.textContent = "Sold by " + safeText(p.seller_name);
      const price = document.createElement("strong"); price.className = "market-product-price"; price.textContent = formatMoney(p.price,p.currency);
      const colours = document.createElement("small"); colours.className = "market-product-colours"; colours.textContent = Array.isArray(p.colors)&&p.colors.length ? "Colours: "+p.colors.join(", ") : "";
      const stock = document.createElement("small"); stock.className = p.in_stock ? "market-in-stock" : "market-out-stock"; stock.textContent = p.in_stock ? "In stock" : "Out of stock";
      const action = document.createElement("a"); action.className = "market-view-button"; action.href = link.href; action.textContent = "View in store";
      details.append(category,name,seller,price,colours,stock,action); card.append(link,details); grid.append(card);
    });
  }
  function syncSearch(value) {
    query = value.trim();
    $("marketSearch").value = value;
    $("marketSearchMobile").value = value;
    render();
  }
  function bindSearch(formId,inputId) {
    $(formId).addEventListener("submit",(event)=>{event.preventDefault();syncSearch($(inputId).value);$("allProducts").scrollIntoView({behavior:"smooth"});});
    $(inputId).addEventListener("input",()=>syncSearch($(inputId).value));
  }
  bindSearch("marketSearchForm","marketSearch");
  bindSearch("marketSearchFormMobile","marketSearchMobile");
  $("marketSort").addEventListener("change",render);

  async function updateAccountNavigation() {
    const signIn = $("marketAuthLink");
    const sell = $("marketSellLink");
    const workspace = $("marketWorkspaceLink");
    const profile = $("marketProfileLink");
    const signOut = $("marketSignOut");
    if (!window.supabase || !config.url || !config.anonKey) return;
    try {
      const client = window.supabase.createClient(config.url, config.anonKey, {
        auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true }
      });
      const { data } = await client.auth.getSession();
      const signedIn = Boolean(data.session);
      signIn.hidden = signedIn;
      sell.hidden = signedIn;
      workspace.hidden = !signedIn;
      if (profile) profile.hidden = !signedIn;
      signOut.hidden = !signedIn;
      signOut.addEventListener("click", async () => {
        signOut.disabled = true;
        const { error } = await client.auth.signOut();
        if (error) {
          signOut.disabled = false;
          status.textContent = "Could not sign out. Please try again.";
          return;
        }
        window.location.reload();
      });
    } catch (error) {
      console.warn("OmniBiz account navigation:", error);
    }
  }

  async function load() {
    if (!base || !config.anonKey) { status.textContent = "Marketplace connection is not configured yet."; return; }
    try {
      const response = await fetch(base + "/functions/v1/public-marketplace", { headers: { apikey: config.anonKey } });
      if (!response.ok) throw new Error("Marketplace service returned " + response.status);
      const data = await response.json();
      products = Array.isArray(data.products) ? data.products : [];
      renderCategories(Array.isArray(data.categories) ? data.categories : []);
      status.textContent = products.length ? "" : "The marketplace is ready. Products will appear here as sellers publish them.";
      render();
    } catch (error) {
      status.textContent = "We couldn't load products right now. Please refresh and try again.";
      console.error("OmniBiz marketplace:", error);
    }
  }
  updateAccountNavigation();
  load();
})();