(() => {
  const $ = (id) => document.getElementById(id);
  const form = $("auth-form");
  const message = $("auth-message");
  let mode = "login";
  let client = null;

  function setMessage(text) { message.textContent = text; }
  function safeNext(value) {
    const match = String(value || "").match(/^join-team\.html\?token=([a-f0-9]{64})$/);
    return match ? "join-team.html?token=" + match[1] : "";
  }
  function getNext() {
    const params = new URLSearchParams(window.location.search);
    return safeNext(params.get("next")) || safeNext(localStorage.getItem("omnibiz-pending-next"));
  }
  function authRedirectUrl() {
    const url = new URL("auth.html", window.location.href);
    const next = getNext();
    if (next) url.searchParams.set("next", next);
    return url.toString();
  }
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
    const next = getNext();
    if (next) {
      localStorage.removeItem("omnibiz-pending-next");
      window.location.href = next;
      return true;
    }

    const { data: userData, error: userError } = await client.auth.getUser();
    if (userError) throw userError;
    const metadata = userData.user?.user_metadata || {};
    const pendingName = localStorage.getItem("omnibiz-pending-business-name");
    const businessName = pendingName || String(metadata.business_name || "").trim();

    const { data: businesses, error } = await client.from("businesses").select("id").limit(1);
    if (error) throw error;
    if (!businesses.length) {
      if (!businessName) {
        setMessage("Your account is signed in, but no business workspace exists. Create a workspace or contact support.");
        return false;
      }
      const { error: createError } = await client.rpc("create_business", {
        business_name: businessName, business_currency: "NGN"
      });
      if (createError) throw createError;
    }
    localStorage.removeItem("omnibiz-pending-business-name");
    localStorage.removeItem("omnibiz-pending-next");
    window.location.href = "dashboard.html";
    return true;
  }

  const initialNext = getNext();
  if (initialNext) localStorage.setItem("omnibiz-pending-next", initialNext);

  $("show-login").addEventListener("click", () => setMode("login"));
  $("show-signup").addEventListener("click", () => setMode("signup"));
  form.addEventListener("submit", async (event) => {
    event.preventDefault();
    if (!client && !configure()) {
      setMessage("Cloud accounts are not active yet. Check the Supabase project URL and publishable key in supabase-config.js. Never use a service_role key.");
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
          email,
          password,
          options: {
            emailRedirectTo: authRedirectUrl(),
            data: { full_name: fullName, business_name: businessName }
          }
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
    setMessage("Setup required: check the Supabase Project URL and publishable key in supabase-config.js. Do not use a service_role key.");
  }
})();