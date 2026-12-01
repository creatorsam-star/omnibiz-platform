import "jsr:@supabase/functions-js/edge-runtime.d.ts";

const cors = {
  "Access-Control-Allow-Origin": Deno.env.get("APP_ORIGIN") ?? "*",
  "Access-Control-Allow-Headers": "authorization, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Content-Type": "application/json; charset=utf-8",
  "Cache-Control": "no-store",
};
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: cors });
const b64 = (bytes: Uint8Array) => btoa(String.fromCharCode(...bytes));
const hex = (bytes: Uint8Array) => [...bytes].map(x => x.toString(16).padStart(2, "0")).join("");
const sha256 = async (value: string) => hex(new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value))));
function adminKey() {
  const legacy = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if (legacy) return { key: legacy, legacy: true };
  const keys = Deno.env.get("SUPABASE_SECRET_KEYS");
  if (keys) {
    try { return { key: JSON.parse(keys).default as string, legacy: false }; } catch { /* fail below */ }
  }
  throw new Error("Supabase server secret key is not configured");
}
function adminHeaders() {
  const { key, legacy } = adminKey();
  return { apikey: key, ...(legacy ? { Authorization: `Bearer ${key}` } : {}), "Content-Type": "application/json" };
}
async function rest(path: string, init: RequestInit = {}) {
  const url = Deno.env.get("SUPABASE_URL");
  if (!url) throw new Error("SUPABASE_URL missing");
  return fetch(`${url}/rest/v1/${path}`, { ...init, headers: { ...adminHeaders(), ...(init.headers ?? {}) } });
}
async function encrypt(value: string) {
  const raw = Deno.env.get("INTEGRATION_TOKEN_ENCRYPTION_KEY");
  if (!raw) throw new Error("INTEGRATION_TOKEN_ENCRYPTION_KEY is not configured");
  const keyBytes = Uint8Array.from(atob(raw), c => c.charCodeAt(0));
  if (keyBytes.length !== 32) throw new Error("INTEGRATION_TOKEN_ENCRYPTION_KEY must be base64-encoded 32 bytes");
  const key = await crypto.subtle.importKey("raw", keyBytes, "AES-GCM", false, ["encrypt"]);
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const ciphertext = await crypto.subtle.encrypt({ name: "AES-GCM", iv }, key, new TextEncoder().encode(value));
  return { ciphertext: b64(new Uint8Array(ciphertext)), iv: b64(iv) };
}
async function caller(req: Request) {
  const auth = req.headers.get("Authorization");
  if (!auth?.startsWith("Bearer ")) throw new Error("Sign in required");
  const key = adminKey().key;
  const response = await fetch(`${Deno.env.get("SUPABASE_URL")}/auth/v1/user`, {
    headers: { apikey: key, Authorization: auth },
  });
  if (!response.ok) throw new Error("Invalid or expired session");
  return await response.json() as { id: string };
}
async function assertOwnerAdmin(userId: string, businessId: string) {
  const r = await rest(`business_members?select=role&business_id=eq.${encodeURIComponent(businessId)}&user_id=eq.${encodeURIComponent(userId)}&limit=1`);
  if (!r.ok) throw new Error("Could not verify business membership");
  const rows = await r.json();
  if (!rows.length || !["owner", "admin"].includes(rows[0].role)) throw new Error("Only a business owner or admin can manage integrations");
}
const providers = ["whatsapp_business", "instagram", "facebook_pages", "tiktok"];
Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return json({ error: "method_not_allowed" }, 405);
  try {
    const user = await caller(req);
    const body = await req.json();
    const provider = String(body.provider ?? "");
    const businessId = String(body.business_id ?? "");
    const prepareOnly = body.prepare_only === true;
    if (!providers.includes(provider) || !/^[0-9a-f-]{36}$/i.test(businessId)) return json({ error: "invalid_provider_or_business" }, 400);
    await assertOwnerAdmin(user.id, businessId);
    // Validate encryption is configured before starting an authorization that cannot safely be completed.
    await encrypt("configuration-check");
    const state = b64(crypto.getRandomValues(new Uint8Array(32))).replaceAll("+", "-").replaceAll("/", "_").replaceAll("=", "");
    const stateHash = await sha256(state);
    let authorizeUrl: URL | null = null;
    let embeddedAppId: string | null = null;
    let embeddedConfigId: string | null = null;
    let redirectUri = "";
    const params = new URLSearchParams();
    if (provider === "tiktok") {
      const clientKey = Deno.env.get("TIKTOK_CLIENT_KEY");
      redirectUri = Deno.env.get("TIKTOK_REDIRECT_URI") ?? "";
      if (!clientKey || !redirectUri) return json({ error: "provider_not_configured", missing: ["TIKTOK_CLIENT_KEY", "TIKTOK_REDIRECT_URI"] }, 503);
      authorizeUrl = new URL("https://www.tiktok.com/v2/auth/authorize/");
      params.set("client_key", clientKey);
      params.set("response_type", "code");
      params.set("scope", "user.info.basic,video.publish,video.upload");
      params.set("redirect_uri", redirectUri);
      params.set("state", state);
    } else if (provider === "instagram") {
      const clientId = Deno.env.get("INSTAGRAM_APP_ID");
      redirectUri = Deno.env.get("INSTAGRAM_REDIRECT_URI") ?? "";
      if (!clientId || !redirectUri) return json({ error: "provider_not_configured", missing: ["INSTAGRAM_APP_ID", "INSTAGRAM_REDIRECT_URI"] }, 503);
      authorizeUrl = new URL("https://www.instagram.com/oauth/authorize");
      params.set("client_id", clientId);
      params.set("redirect_uri", redirectUri);
      params.set("response_type", "code");
      params.set("scope", "instagram_business_basic,instagram_business_manage_messages,instagram_business_manage_comments");
      params.set("state", state);
      params.set("enable_fb_login", "0");
      params.set("force_authentication", "1");
    } else if (provider === "whatsapp_business") {
      const appId = Deno.env.get("META_APP_ID");
      const configId = Deno.env.get("META_EMBEDDED_SIGNUP_CONFIG_ID");
      const appSecret = Deno.env.get("META_APP_SECRET");
      if (!appId || !appSecret || !configId) return json({ error: "embedded_signup_not_configured", missing: [!appId ? "META_APP_ID" : null, !appSecret ? "META_APP_SECRET" : null, !configId ? "META_EMBEDDED_SIGNUP_CONFIG_ID" : null].filter(Boolean), detail: "WhatsApp Business uses Meta Embedded Signup v5 in the Facebook JavaScript SDK." }, 503);
      // Embedded Signup returns its code through FB.login and asset IDs through postMessage.
      // The state row is consumed by integrations-whatsapp-complete, not by a redirect callback.
      redirectUri = "embedded_signup_v5";
      embeddedAppId = appId;
      embeddedConfigId = configId;
    } else {
      const clientId = Deno.env.get("META_APP_ID");
      redirectUri = Deno.env.get("META_REDIRECT_URI") ?? "";
      if (!clientId || !redirectUri) return json({ error: "provider_not_configured", missing: ["META_APP_ID", "META_REDIRECT_URI"] }, 503);
      authorizeUrl = new URL(`https://www.facebook.com/${Deno.env.get("META_GRAPH_API_VERSION") ?? "v26.0"}/dialog/oauth`);
      params.set("client_id", clientId);
      params.set("redirect_uri", redirectUri);
      params.set("response_type", "code");
      params.set("state", state);
      params.set("scope", "pages_show_list,pages_read_engagement,pages_manage_metadata,pages_messaging");
    }
    if (provider !== "whatsapp_business") {
      if (!authorizeUrl) return json({ error: "provider_authorization_url_missing" }, 500);
      authorizeUrl.search = params.toString();
    }
    const expiresAt = new Date(Date.now() + 10 * 60 * 1000).toISOString();
    const saved = await rest("integration_oauth_states", {
      method: "POST",
      headers: { Prefer: "return=minimal" },
      body: JSON.stringify({ state_hash: stateHash, business_id: businessId, initiated_by: user.id, provider, redirect_uri: redirectUri, expires_at: expiresAt }),
    });
    if (!saved.ok) return json({ error: "oauth_state_storage_failed" }, 500);
    const pending = provider === "whatsapp_business" && prepareOnly ? null : await rest("business_integrations?on_conflict=business_id,provider", {
      method: "POST",
      headers: { Prefer: "resolution=merge-duplicates,return=minimal" },
      body: JSON.stringify({ business_id: businessId, provider, status: "pending", connected_by: user.id, provider_account_id: null, display_name: null, granted_scopes: [], connected_at: null, last_error_code: null, metadata: {} }),
    });
    if (pending && !pending.ok) return json({ error: "integration_record_failed" }, 500);
    if (provider === "whatsapp_business") {
      if (!embeddedAppId || !embeddedConfigId) return json({ error: "embedded_signup_configuration_missing" }, 500);
      return json({ embedded_signup: true, app_id: embeddedAppId, config_id: embeddedConfigId, state, graph_version: Deno.env.get("META_GRAPH_API_VERSION") ?? "v26.0", expires_at: expiresAt });
    }
    if (!authorizeUrl) return json({ error: "provider_authorization_url_missing" }, 500);
    return json({ authorization_url: authorizeUrl.toString(), expires_at: expiresAt });
  } catch (e) {
    const message = e instanceof Error ? e.message : "unexpected_error";
    return json({ error: message }, message.includes("Sign in") || message.includes("session") ? 401 : message.includes("Only a business") ? 403 : 500);
  }
});
