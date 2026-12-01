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
  $("show-login").addEventListener("click", () => setMode("login"));
  $("show-signup").addEventListener("click", () => setMode("signup"));

  form.addEventListener("submit", async (event) => {
    event.preventDefault();
    if (!client && !configure()) {
      setMessage("Cloud accounts are not active yet. Add the Supabase Project URL and publishable/anon key to supabase-config.js after creating your project.");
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
        const { data, error } = await client.auth.signUp({
          email, password, options: { data: { full_name: fullName } }
        });
        if (error) throw error;
        if (!data.session) {
          setMessage("Account created. Check your email to confirm it, then return here to sign in and create your business workspace.");
          return;
        }
        const { error: businessError } = await client.rpc("create_business", {
          business_name: businessName, business_currency: "NGN"
        });
        if (businessError) throw businessError;
        window.location.href = "dashboard.html";
      } else {
        const { error } = await client.auth.signInWithPassword({ email, password });
        if (error) throw error;
        window.location.href = "dashboard.html";
      }
    } catch (error) {
      setMessage(error.message || "Something went wrong. Please try again.");
    } finally {
      submit.disabled = false;
    }
  });

  if (configure()) {
    client.auth.getSession().then(({ data }) => {
      if (data.session) setMessage("You are already signed in. Open your dashboard.");
      else setMessage("Cloud authentication is ready. Sign in or create an account.");
    });
  } else {
    setMessage("Setup required: add your Supabase Project URL and publishable/anon key to supabase-config.js. Do not use a service_role key.");
  }
})();
