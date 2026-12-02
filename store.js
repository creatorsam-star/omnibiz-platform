(() => {
  const $ = id => document.getElementById(id);
  const slug = new URLSearchParams(location.search).get("shop") || "";
  const cart = new Map();
  const cartKey = "omnibiz-cart:" + slug;
  const config = window.OMNIBIZ_SUPABASE_CONFIG || {};
  const base = (config.url || "").replace(/\/$/, "");
  let currency = "NGN", products = [], store = {};
  const money = (n, c = currency) => new Intl.NumberFormat("en-NG", {
    style: "currency", currency: c, maximumFractionDigits: 2
  }).format(n);
  const status = message => $("storeStatus").textContent = message;

  if (!slug) { status("This store link is incomplete."); return; }
  if (!base || !config.anonKey) { status("Store connection is not configured."); return; }

  function saveCart() { try { localStorage.setItem(cartKey, JSON.stringify([...cart])); } catch (_) {} }

  function subtotal() {
    return [...cart].reduce((sum, [id, qty]) => {
      const product = products.find(item => item.id === id);
      return sum + (product ? product.price * qty : 0);
    }, 0);
  }

  function renderCart() {
    const box = $("cartItems");
    box.replaceChildren();
    for (const [id, qty] of cart) {
      const product = products.find(item => item.id === id);
      if (!product) continue;
      const row = document.createElement("div");
      row.className = "cart-row";
      const left = document.createElement("div");
      const name = document.createElement("strong");
      const detail = document.createElement("small");
      name.textContent = product.name;
      detail.textContent = money(product.price) + " each";
      left.append(name, detail);
      const controls = document.createElement("div");
      controls.className = "cart-controls";
      const minus = document.createElement("button");
      minus.type = "button"; minus.textContent = "−";
      minus.onclick = () => change(id, -1);
      const count = document.createElement("span"); count.textContent = qty;
      const plus = document.createElement("button");
      plus.type = "button"; plus.textContent = "+";
      plus.disabled = qty >= 20 || qty >= product.stock;
      plus.onclick = () => change(id, 1);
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
    $("cartTotal").textContent = money(subtotal());
    $("checkoutButton").disabled = !cart.size || subtotal() <= 0;
  }

  function change(id, delta) {
    const product = products.find(item => item.id === id);
    const qty = (cart.get(id) || 0) + delta;
    if (qty <= 0) cart.delete(id);
    else if (qty <= 20 && qty <= product.stock) cart.set(id, qty);
    saveCart();
    renderCart();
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
      if (product.image_url) { const photo = document.createElement("img"); photo.className = "store-product-image"; photo.src = product.image_url; photo.alt = product.name; photo.loading = "lazy"; card.append(photo); }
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
      const add = document.createElement("button");
      add.className = "add-cart"; add.type = "button"; add.textContent = "Add to cart";
      add.disabled = !product.in_stock || product.price <= 0;
      add.onclick = () => change(product.id, 1);
      card.append(add);
      grid.append(card);
    }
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
      try {
        const saved = JSON.parse(localStorage.getItem(cartKey) || "[]");
        for (const [id, qty] of saved) {
          const product = products.find(item => item.id === id);
          const safeQty = Math.min(20, Number(qty) || 0, Number(product?.stock) || 0);
          if (product && safeQty > 0) cart.set(id, safeQty);
        }
      } catch (_) {}
      renderProducts(); renderCart();
      status("Store is open. Browse, search or filter products.");
    } catch (error) {
      status(error.message || "Could not load this store.");
    }
  }

  $("productSearch").addEventListener("input", renderProducts);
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
        delivery_address: $("deliveryAddress").value.trim(),
        website: $("websiteField").value,
        discount_code: $("discountCode").value.trim(),
        items: [...cart].map(([product_id, quantity]) => ({ product_id, quantity }))
      };
      const response = await fetch(base + "/functions/v1/create-storefront-order", {
        method: "POST",
        headers: { apikey: config.anonKey, "Content-Type": "application/json" },
        body: JSON.stringify(payload)
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || "Could not create order.");
      status("Order " + data.order_reference + " placed successfully. Pay cash when your order is delivered.");
      cart.clear();
      saveCart();
      renderCart();
      button.textContent = "Order placed";
    } catch (error) {
      status(error.message || "Checkout could not be started.");
      button.disabled = false; button.textContent = "Try checkout again";
    }
  });
  load();
})();