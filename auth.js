(() => {
  const $ = (id) => document.getElementById(id);
  const form = $("auth-form");
  const message = $("auth-message");
  let mode = "login";
  let client = null;

  function setMessage(text) { message.textContent = text; }
  function configure() {
    const config = window.OMNIBIZ_SUPABASE_CONFIG || {};
    if (!config.url || !config.anonKey || !window.supabase) return false;
    client = window.supabase.createClient(config.url, config.anonKey, {
      auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true }
    });
    return true;
  }
  function setMode(next) {
    mode = next;
    const signup = mode === "signup";
    $("form-title").textContent = signup ? "Create your OmniBiz account" : "Welcome back";
    $("form-description").textContent = signup ? "Set up your account and business workspace." : "Sign in to manage your business from one place.";
    $("name-label").hidden = $("full-name").hidden = !signup;
    $("business-label").hidden = $("business-name").hidden = !signup;
    $("full-name").required = $("business-name").required = signup;
    $("submit-button").textContent = signup ? "Create account" : "Sign in";
    $("show-login").setAttribute("aria-pressed", String(!signup));
    $("show-signup").setAttribute("aria-pressed", String(signup));
    $("password").autocomplete = signup ? "new-password" : "current-password";
    setMessage(signup ? "Create an account using your email address." : "Enter your email and password to sign in.");
  }
  async function finishOnboarding() {
    const pendingName = localStorage.getItem("omnibiz-pending-business-name");
    const { data: businesses, error } = await client.from("businesses").select("id").limit(1);
    if (error) throw error;
    if (!businesses.length) {
      if (!pendingName) {
        setMessage("Your account is signed in, but no business workspace exists. Sign up again or contact support to finish setup.");
        return false;
      }
      const { error: createError } = await client.rpc("create_business", {
        business_name: pendingName, business_currency: "NGN"
      });
      if (createError) throw createError;
    }
    localStorage.removeItem("omnibiz-pending-business-name");
    const params = new URLSearchParams(window.location.search);
    const next = params.get("next") || localStorage.getItem("omnibiz-pending-next") || "";
    const match = next.match(/^join-team\.html\?token=([a-f0-9]{64})$/);
    localStorage.removeItem("omnibiz-pending-next");
    window.location.href = match ? "join-team.html?token=" + match[1] : "dashboard.html";
    return true;
  }

  $("show-login").addEventListener("click", () => setMode("login"));
  $("show-signup").addEventListener("click", () => setMode("signup"));
  form.addEventListener("submit", async (event) => {
    event.preventDefault();
    if (!client && !configure()) {
      setMessage("Cloud accounts are not active yet. Add your Supabase Project URL and publishable/anon key to supabase-config.js. Never use a service_role key.");
      return;
    }
    const email = $("email").value.trim();
    const password = $("password").value;
    const submit = $("submit-button");
    submit.disabled = true;
    try {
      if (mode === "signup") {
        const fullName = $("full-name").value.trim();
        const businessName = $("business-name").value.trim();
        localStorage.setItem("omnibiz-pending-business-name", businessName);
        const { data, error } = await client.auth.signUp({
          email, password, options: { data: { full_name: fullName } }
        });
        if (error) throw error;
        if (!data.session) {
          setMessage("Account created. Confirm your email using the message Supabase sends. Then return here and sign in; OmniBiz will finish creating your business workspace.");
          return;
        }
      } else {
        const { error } = await client.auth.signInWithPassword({ email, password });
        if (error) throw error;
      }
      await finishOnboarding();
    } catch (error) {
      setMessage(error.message || "Something went wrong. Please try again.");
    } finally {
      submit.disabled = false;
    }
  });

  if (configure()) {
    client.auth.getSession().then(async ({ data, error }) => {
      if (error) return setMessage(error.message);
      if (data.session) {
        try { await finishOnboarding(); }
        catch (e) { setMessage("Signed in, but workspace setup needs attention: " + (e.message || "Please try again.")); }
      } else {
        setMessage("Supabase configuration detected. Sign in or create your account.");
      }
    });
  } else {
    setMessage("Setup required: add your Supabase Project URL and publishable/anon key to supabase-config.js. Do not use a service_role key.");
  }
})();