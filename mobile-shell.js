/* OmniBiz Stage 3 mobile/PWA shell. Safe to include on every page. */
(() => {

  // Three-second branded launch animation with partner integrations orbiting the app icon.
  if (!document.getElementById("omnibizSplash")) {
    const splash = document.createElement("div");
    splash.id = "omnibizSplash";
    splash.setAttribute("role", "status");
    splash.setAttribute("aria-label", "OmniBiz is starting");
    splash.innerHTML = '<div class="splash-orbit"><div class="splash-ring"></div><div class="splash-core"><img src="icons/omnibiz.svg" alt=""></div><span class="splash-app" aria-hidden="true">WA</span><span class="splash-app" aria-hidden="true">♪</span><span class="splash-app" aria-hidden="true">◎</span><span class="splash-app" aria-hidden="true">f</span><span class="splash-app" aria-hidden="true">S</span><span class="splash-app" aria-hidden="true">G</span><span class="splash-app" aria-hidden="true">$</span><span class="splash-app" aria-hidden="true">D</span></div>';
    document.body.append(splash);
    window.setTimeout(() => {
      splash.classList.add("is-leaving");
      window.setTimeout(() => splash.remove(), 400);
    }, 3000);
  }

  if ("serviceWorker" in navigator && /^https?:$/.test(location.protocol)) {
    window.addEventListener("load", () => {
      navigator.serviceWorker.register("./service-worker.js").catch(() => {});
    }, { once: true });
  }

  // Recover an unfinished product upload anywhere in the installed app.
  async function offerProductDraftRecovery() {
    if (/products\.html$/i.test(location.pathname) || !window.supabase || !window.OMNIBIZ_SUPABASE_CONFIG) return;
    try {
      const cfg=window.OMNIBIZ_SUPABASE_CONFIG;
      const client=window.supabase.createClient(cfg.url,cfg.anonKey,{auth:{persistSession:true,autoRefreshToken:true}});
      const {data:{session}}=await client.auth.getSession();
      if(!session)return;
      const {data:businesses,error}=await client.from("businesses").select("id");
      if(error||!businesses?.length)return;
      const allowed=new Set(businesses.map(b=>b.id));
      const db=await new Promise((resolve,reject)=>{const req=indexedDB.open("omnibiz-product-draft-v1",1);req.onupgradeneeded=()=>req.result.createObjectStore("drafts");req.onsuccess=()=>resolve(req.result);req.onerror=()=>reject(req.error)});
      const tx=db.transaction("drafts","readonly"),store=tx.objectStore("drafts");
      const keys=await new Promise((resolve,reject)=>{const req=store.getAllKeys();req.onsuccess=()=>resolve(req.result);req.onerror=()=>reject(req.error)});
      const drafts=await Promise.all(keys.filter(k=>String(k).startsWith("business:")).map(key=>new Promise((resolve,reject)=>{const readTx=db.transaction("drafts","readonly"),req=readTx.objectStore("drafts").get(key);req.onsuccess=()=>resolve({key,draft:req.result});req.onerror=()=>reject(req.error)})));
      db.close();
      const found=drafts.filter(x=>x.draft?.business_id&&allowed.has(x.draft.business_id)).sort((a,b)=>(b.draft.updatedAt||0)-(a.draft.updatedAt||0))[0];
      if(!found||document.getElementById("omnibizDraftRecovery"))return;
      const wrap=document.createElement("div");wrap.id="omnibizDraftRecovery";wrap.setAttribute("role","dialog");wrap.setAttribute("aria-modal","true");wrap.setAttribute("aria-labelledby","omnibizDraftTitle");
      wrap.style.cssText="position:fixed;inset:0;z-index:10020;background:#10182899;display:grid;place-items:center;padding:18px";
      const card=document.createElement("section");card.style.cssText="width:min(440px,100%);background:#fff;border-radius:18px;padding:22px;box-shadow:0 20px 60px #10182840";
      const title=document.createElement("h2");title.id="omnibizDraftTitle";title.textContent="Unfinished product upload";
      const copy=document.createElement("p");copy.textContent="You have a product upload saved on this phone. Would you like to continue uploading the same product and its photos, or cancel it and start a different product?";
      copy.style.cssText="color:#475467;line-height:1.6";
      const actions=document.createElement("div");actions.style.cssText="display:flex;gap:10px;flex-wrap:wrap;margin-top:18px";
      const resume=document.createElement("button");resume.type="button";resume.textContent="Continue upload";resume.style.cssText="flex:1;padding:12px;border:0;border-radius:9px;background:#175cd3;color:white;font-weight:700";
      const cancel=document.createElement("button");cancel.type="button";cancel.textContent="Cancel upload";cancel.style.cssText="flex:1;padding:12px;border:1px solid #d0d5dd;border-radius:9px;background:white;color:#344054;font-weight:700";
      resume.onclick=()=>{try{localStorage.setItem("omnibiz-active-business-id",found.draft.business_id)}catch{}location.href="products.html?resumeDraft=1"};
      cancel.onclick=async()=>{cancel.disabled=true;try{const d=await new Promise((resolve,reject)=>{const req=indexedDB.open("omnibiz-product-draft-v1",1);req.onsuccess=()=>resolve(req.result);req.onerror=()=>reject(req.error)});const tx=d.transaction("drafts","readwrite");tx.objectStore("drafts").delete(found.key);await new Promise((resolve,reject)=>{tx.oncomplete=resolve;tx.onerror=()=>reject(tx.error)});d.close();wrap.remove()}catch{cancel.disabled=false;copy.textContent="Could not cancel the saved upload. Please try again."}};
      actions.append(resume,cancel);card.append(title,copy,actions);wrap.append(card);document.body.append(wrap);
    } catch (error) { console.warn("OmniBiz draft recovery:",error); }
  }
  window.addEventListener("load",offerProductDraftRecovery,{once:true});

  let installPrompt = null;
  const isStandalone = window.matchMedia("(display-mode: standalone)").matches ||
    window.navigator.standalone === true;
  const dismissedThisSession = () => {
    try { return sessionStorage.getItem("omnibiz-install-dismissed") === "1"; }
    catch { return false; }
  };

  function renderInstallPrompt() {
    if (isStandalone || dismissedThisSession() || !installPrompt ||
        document.getElementById("omnibizInstallPrompt")) return;
    const wrap = document.createElement("aside");
    wrap.id = "omnibizInstallPrompt";
    wrap.className = "install-app-wrap";
    wrap.setAttribute("aria-label", "Install OmniBiz app");
    wrap.setAttribute("role", "region");
    wrap.innerHTML = '<p><strong>Use OmniBiz like an app</strong><br><span>Install it on your phone for quick access.</span></p><button type="button" id="omnibizInstallButton">Install</button><button type="button" class="install-app-close" aria-label="Dismiss install prompt">×</button>';
    document.body.append(wrap);

    wrap.querySelector(".install-app-close").addEventListener("click", () => {
      try { sessionStorage.setItem("omnibiz-install-dismissed", "1"); } catch {}
      wrap.remove();
    });
    wrap.querySelector("#omnibizInstallButton").addEventListener("click", async () => {
      if (!installPrompt) return;
      const promptEvent = installPrompt;
      installPrompt = null;
      try {
        await promptEvent.prompt();
        await promptEvent.userChoice;
      } catch {
        // The browser may reject the prompt if its install state changed.
      }
      wrap.remove();
    });
  }

  window.addEventListener("beforeinstallprompt", event => {
    event.preventDefault();
    installPrompt = event;
    renderInstallPrompt();
  });

  window.addEventListener("appinstalled", () => {
    installPrompt = null;
    document.getElementById("omnibizInstallPrompt")?.remove();
  });
})();
