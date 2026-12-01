/* OmniBiz Stage 3 mobile/PWA shell. Safe to include on every page. */
(() => {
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
