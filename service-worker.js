const CACHE = "omnibiz-shell-v52";
const ASSETS = [
  "./", "./index.html", "./dashboard.html", "./marketplace-protection.html", "./analytics.html", "./team.html", "./join-team.html", "./workspaces.html", "./support.html", "./inbox.html", "./products.html", "./orders.html", "./inventory.html", "./finance.html", "./billing.html", "./platform-admin.html",
  "./inventory.html", "./customers.html", "./payments.html", "./wallet.html", "./expenses.html", "./deliveries.html", "./settings.html", "./auth.html", "./ai-studio.html", "./marketing.html",
  "./setup.html", "./receipt.html", "./store.html", "./storefront-admin.html", "./track-order.html", "./customer-portal.html", "./reviews.html", "./seller-growth.html", "./integrations.html", "./account-profile.html", "./profile.html", "./styles.css", "./dashboard.css", "./marketplace.css", "./splash.css",
  "./app.js", "./dashboard.js", "./marketplace-protection.js", "./analytics.js", "./team.js", "./join-team.js", "./workspaces.js", "./support.js", "./inbox.js", "./products.js", "./orders.js",
  "./inventory.js", "./finance.js", "./billing.js", "./wallet.js", "./platform-admin.js", "./customers.js", "./payments.js", "./expenses.js", "./deliveries.js", "./settings.js", "./auth.js", "./ai-studio.js", "./marketing.js",
  "./setup.js", "./receipt.js", "./store.js", "./storefront-admin.js", "./track-order.js", "./customer-portal.js", "./reviews.js", "./seller-growth.js", "./integrations.js", "./marketplace.js", "./cloud-store.js", "./supabase-config.js",
  "./export-utils.js", "./mobile-shell.js", "./manifest.webmanifest", "./icons/omnibiz.svg"
];
self.addEventListener("install", event => {
  event.waitUntil(caches.open(CACHE).then(cache => cache.addAll(ASSETS)).then(() => self.skipWaiting()));
});
self.addEventListener("activate", event => {
  event.waitUntil(caches.keys().then(keys => Promise.all(keys.filter(key => key !== CACHE).map(key => caches.delete(key)))).then(() => self.clients.claim()));
});
self.addEventListener("fetch", event => {
  const request = event.request;
  const url = new URL(request.url);
  if (request.method !== "GET" || url.origin !== self.location.origin) return;
  if (request.mode === "navigate") {
    event.respondWith(fetch(request).then(response => {
      if (response.ok) caches.open(CACHE).then(cache => cache.put(request, response.clone()));
      return response;
    }).catch(async () => (await caches.match(request)) || (await caches.match("./index.html"))));
    return;
  }
  event.respondWith(caches.match(request).then(cached => cached || fetch(request).then(response => {
    if (response.ok) caches.open(CACHE).then(cache => cache.put(request, response.clone()));
    return response;
  })));
});
