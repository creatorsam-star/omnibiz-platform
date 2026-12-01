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

  function renderInstallPrompt() {
    if (isStandalone || !installPrompt || document.getElementById("omnibizInstallPrompt")) return;
    const wrap = document.createElement("aside");
    wrap.id = "omnibizInstallPrompt";
    wrap.className = "install-app-wrap";
    wrap.setAttribute("aria-label", "Install OmniBiz app");
    wrap.innerHTML = '<p><strong>Use OmniBiz like an app</strong><br><span>Install it on your phone for quick access.</span></p><button type="button" id="omnibizInstallButton">Install</button><button type="button" class="install-app-close" aria-label="Dismiss install prompt">×</button>';
    document.body.append(wrap);
    wrap.querySelector(".install-app-close").addEventListener("click", () => wrap.remove());
    wrap.querySelector("#omnibizInstallButton").addEventListener("click", async () => {
      if (!installPrompt) return;
      installPrompt.prompt();
      await installPrompt.userChoice.catch(() => null);
      installPrompt = null;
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
