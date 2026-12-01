const menuToggle = document.getElementById("menuToggle");
const mainNav = document.getElementById("mainNav");

menuToggle?.addEventListener("click", () => {
  const isOpen = mainNav.classList.toggle("open");
  menuToggle.setAttribute("aria-expanded", String(isOpen));
});

mainNav?.querySelectorAll("a").forEach((link) => {
  link.addEventListener("click", () => {
    mainNav.classList.remove("open");
    menuToggle?.setAttribute("aria-expanded", "false");
  });
});

document.getElementById("demoButton")?.addEventListener("click", () => {
  const roadmap = document.querySelector(".roadmap");
  if (roadmap) roadmap.scrollIntoView({ behavior: "smooth", block: "center" });
});
\n\nif ("serviceWorker" in navigator && location.protocol.startsWith("http")) {\n  window.addEventListener("load", () => navigator.serviceWorker.register("./service-worker.js").catch(() => {}));\n}\n