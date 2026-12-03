(() => {
  let clientPromise;
  async function context() {
    if (clientPromise) return clientPromise;
    clientPromise = (async () => {
      const cfg = window.OMNIBIZ_SUPABASE_CONFIG || {};
      if (!cfg.url || !cfg.anonKey || !window.supabase) return null;
      const client = window.supabase.createClient(cfg.url, cfg.anonKey, {
        auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true }
      });
      const { data: sessionData, error: sessionError } = await client.auth.getSession();
      if (sessionError) throw sessionError;
      if (!sessionData.session) return null;
      const { data: businesses, error } = await client.from("businesses").select("id,name,currency").order("created_at");
      if (error) throw error;
      if (!businesses || !businesses.length) throw new Error("No business workspace found. Sign out and sign in again, or finish account setup.");

      // Workspace switching is a convenience only; RLS remains the security boundary.
      const requestedId = localStorage.getItem("omnibiz-active-business-id");
      const selected = businesses.find(item => item.id === requestedId) || businesses[0];
      localStorage.setItem("omnibiz-active-business-id", selected.id);
      return { client, business: selected };
    })();
    return clientPromise;
  }
  window.OmniBizCloud = {
    context,
    async requireContext() {
      const ctx = await context();
      if (!ctx) { window.location.href = "auth.html"; throw new Error("Please sign in to use your cloud workspace."); }
      return ctx;
    },
    async signOut() {
      const ctx = await context();
      if (ctx) await ctx.client.auth.signOut();
      window.location.href = "auth.html";
    }
  };
})();