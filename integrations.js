(() => {
  const $ = (id) => document.getElementById(id);
  const endpoint = (name) => window.OMNIBIZ_SUPABASE_CONFIG.url + "/functions/v1/" + name;
  let client, currentUser, businesses = [], activeBusinessId = "";
  const feedback = (message, error = false) => {
    const el = $("integrationFeedback"); el.hidden = false; el.textContent = message;
    el.style.background = error ? "#fef3f2" : "#eff8ff"; el.style.color = error ? "#b42318" : "#1849a9";
  };
  async function invoke(name, body) {
    const { data: sessionData } = await client.auth.getSession();
    if (!sessionData.session) throw new Error("Please sign in again.");
    const response = await fetch(endpoint(name), {
      method: "POST",
      headers: { "Content-Type": "application/json", apikey: window.OMNIBIZ_SUPABASE_CONFIG.anonKey, Authorization: "Bearer " + sessionData.session.access_token },
      body: JSON.stringify(body)
    });
    const data = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(data.detail || data.error || "Request failed.");
    return data;
  }
  async function loadStatuses() {
    const { data, error } = await client.from("business_integrations").select("provider,status,display_name,last_error_code").eq("business_id", activeBusinessId);
    if (error) throw error;
    const map = Object.fromEntries((data || []).map(x => [x.provider, x]));
    ["whatsapp_business","instagram","facebook_pages","tiktok"].forEach(provider => {
      const row = map[provider], status = row?.status || "not_connected";
      const label = $("integrationBusiness").selectedOptions[0]?.textContent || "Business";
      const statusEl = document.querySelector('[data-status="' + provider + '"]');
      if (statusEl) statusEl.textContent = status === "connected" ? "Connected" + (row.display_name ? " · " + row.display_name : "") : status === "pending" ? "Setup pending" : status === "error" ? "Connection error" : status === "disconnected" ? "Disconnected" : "Not connected";
      const connect = document.querySelector('[data-connect="' + provider + '"]');
      const disconnect = document.querySelector('[data-disconnect="' + provider + '"]');
      if (connect) { connect.hidden = status === "connected"; connect.disabled = provider === "whatsapp_business"; }
      if (disconnect) disconnect.hidden = !["connected","pending","error"].includes(status);
    });
  }
  async function init() {
    try {
      const ctx = await window.OmniBizCloud.requireContext(); client = ctx.client;
      const { data: userData, error: userError } = await client.auth.getUser();
      if (userError) throw userError; currentUser = userData.user;
      const { data: memberships, error } = await client.from("business_members").select("business_id,role").eq("user_id", currentUser.id);
      if (error) throw error;
      const ids = [...new Set((memberships || []).map(x => x.business_id))];
      if (!ids.length) throw new Error("No business workspace membership was found.");
      const { data: businessRows, error: businessError } = await client.from("businesses").select("id,name").in("id", ids);
      if (businessError) throw businessError;
      businesses = businessRows || [];
      const select = $("integrationBusiness"); select.replaceChildren();
      businesses.forEach(b => { const opt = document.createElement("option"); opt.value = b.id; opt.textContent = b.name; select.append(opt); });
      activeBusinessId = localStorage.getItem("omnibiz-active-business-id") || ctx.business.id;
      if (!ids.includes(activeBusinessId)) activeBusinessId = ids[0];
      select.value = activeBusinessId;
      $("integrationUserStatus").textContent = "Signed in · " + businesses.length + " workspace(s)";
      await loadStatuses();
      select.addEventListener("change", async () => {
        activeBusinessId = select.value; localStorage.setItem("omnibiz-active-business-id", activeBusinessId);
        try { await loadStatuses(); } catch (e) { feedback(e.message, true); }
      });
    } catch (e) { $("integrationUserStatus").textContent = e.message; feedback(e.message, true); }
  }
  document.addEventListener("click", async (event) => {
    const connect = event.target.closest("[data-connect]");
    const disconnect = event.target.closest("[data-disconnect]");
    try {
      if (connect) {
        const provider = connect.dataset.connect; connect.disabled = true; connect.textContent = "Connecting…";
        const result = await invoke("integrations-oauth-start", { provider, business_id: activeBusinessId });
        if (!result.authorization_url) throw new Error("Provider did not return an authorization URL.");
        location.assign(result.authorization_url);
      } else if (disconnect) {
        const provider = disconnect.dataset.disconnect; disconnect.disabled = true;
        await invoke("integrations-disconnect", { provider, business_id: activeBusinessId });
        feedback("Integration disconnected and stored credentials deleted.");
        await loadStatuses();
      }
    } catch (e) { feedback(e.message, true); if (connect) { connect.disabled = false; connect.textContent = "Try again"; } if (disconnect) disconnect.disabled = false; }
  });
  init();
})();