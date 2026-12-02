/* OmniBiz Stage 3 mobile/PWA shell. Safe to include on every page. */
(() => {

  // Three-second branded launch animation with partner integrations orbiting the app icon.
  if (!document.getElementById("omnibizSplash")) {
    const splash = document.createElement("div");
    splash.id = "omnibizSplash";
    splash.setAttribute("role", "status");
    splash.setAttribute("aria-label", "OmniBiz is starting");
    splash.innerHTML = '<div class="splash-orbit"><div class="splash-ring"></div><div class="splash-core"><img src="icons/omnibiz.svg" alt=""></div><span class="splash-app" aria-hidden="true">WA</span><span class="splash-app" aria-hidden="true">♪</span><span class="splash-app" aria-hidden="true">◎</span><span class="splash-app" aria-hidden="true">f</span><span class="splash-app" aria-hidden="true">S</span><span class="splash-app" aria-hidden="true">G</span><span class="splash-app" aria-hidden="true">✦</span><span class="splash-app" aria-hidden="true">in</span></div>';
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
