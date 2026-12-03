(() => {
  const $ = (id) => document.getElementById(id);
  const form = $("auth-form");
  const message = $("auth-message");
  let mode = "login";
  let client = null;
  const recoveryMode = new URLSearchParams(window.location.hash.slice(1)).get("type") === "recovery" || new URLSearchParams(window.location.search).get("recovery") === "1";

  function setMessage(text) { message.textContent = text; }
  function safeNext(value) {
    if (String(value || "") === "wallet.html") return "wallet.html";
    const storeMatch = String(value || "").match(/^store\\.html\\?shop=([a-z0-9-]{3,40})$/);
    if (storeMatch) return "store.html?shop=" + storeMatch[1];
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
    const signup = mode === "signup", recovery = mode === "recovery";
    $("form-title").textContent = recovery ? "Choose a new password" : signup ? "Create your OmniBiz account" : "Welcome back";
    $("form-description").textContent = recovery ? "Enter a new password for your OmniBiz account." : signup ? "Set up your account and business workspace." : "Sign in to manage your business from one place.";
    $("name-label").hidden = $("full-name").hidden = !signup;
    $("business-label").hidden = $("business-name").hidden = !signup;
    $("phone-label").hidden = $("phone-number").hidden = !signup;
    $("age-label").hidden = $("age").hidden = !signup;
    $("full-name").required = $("business-name").required = $("phone-number").required = $("age").required = signup;
    $("email").hidden = $("email").previousElementSibling.hidden = recovery;
    $("email").required = !recovery;
    $("password").hidden = $("password").previousElementSibling.hidden = false;
    $("submit-button").textContent = recovery ? "Update password" : signup ? "Create account" : "Sign in";
    $("show-login").hidden = $("show-signup").hidden = recovery;
    $("forgot-password").hidden = signup || recovery;
    $("show-login").setAttribute("aria-pressed", String(!signup && !recovery));
    $("show-signup").setAttribute("aria-pressed", String(signup));
    $("password").autocomplete = signup || recovery ? "new-password" : "current-password";
    setMessage(recovery ? "Choose a strong password you have not used elsewhere." : signup ? "Create an account using your email address." : "Enter your email and password to sign in.");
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
  $("forgot-password").addEventListener("click", async () => {
    if (!client && !configure()) return setMessage("Supabase is not configured yet.");
    const email = $("email").value.trim();
    if (!email) return setMessage("Enter your email address first, then tap Forgot password again.");
    const button = $("forgot-password"); button.disabled = true;
    try {
      const { error } = await client.auth.resetPasswordForEmail(email, { redirectTo: authRedirectUrl() + (authRedirectUrl().includes("?") ? "&" : "?") + "recovery=1" });
      if (error) throw error;
      setMessage("If an account exists for that email, Supabase will send a password-reset link. Check your inbox and spam folder.");
    } catch (error) { setMessage(error.message || "Could not send the reset email."); }
    finally { button.disabled = false; }
  });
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
      if (mode === "recovery") {
        const { error } = await client.auth.updateUser({ password });
        if (error) throw error;
        localStorage.removeItem("omnibiz-pending-next");
        await client.auth.signOut();
        setMode("login");
        setMessage("Your password has been updated. You can now sign in with your new password.");
        return;
      }
      if (mode === "signup") {
        const fullName = $("full-name").value.trim();
        const businessName = $("business-name").value.trim();
        const phoneNumber = $("phone-number").value.trim();
        const age = Number($("age").value);
        if (!Number.isInteger(age) || age < 1 || age > 120) throw new Error("Enter a valid age between 1 and 120.");
        if (phoneNumber.replace(/\D/g, "").length < 7) throw new Error("Enter a valid phone number.");
        localStorage.setItem("omnibiz-pending-business-name", businessName);
        const { data, error } = await client.auth.signUp({
          email,
          password,
          options: {
            emailRedirectTo: authRedirectUrl(),
            data: { full_name: fullName, business_name: businessName, phone_number: phoneNumber, age }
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

  const requestedMode = new URLSearchParams(window.location.search).get("mode");
  if (recoveryMode) setMode("recovery");
  else if (requestedMode === "signup") setMode("signup");
  if (configure()) {
    client.auth.getSession().then(async ({ data, error }) => {
      if (recoveryMode) return;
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