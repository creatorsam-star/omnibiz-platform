import "jsr:@supabase/functions-js/edge-runtime.d.ts";

const headers = { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store", "Referrer-Policy": "no-referrer", "X-Content-Type-Options": "nosniff" };
const page = (title: string, message: string, status = 200) => new Response(`<!doctype html><html><head><meta name="viewport" content="width=device-width,initial-scale=1"><title>${title}</title></head><body style="font:16px system-ui;max-width:560px;margin:12vh auto;padding:24px;color:#172033"><h2>${title}</h2><p>${message}</p><p>You can close this window and return to OmniBiz.</p></body></html>`, { status, headers });
const hex = (bytes: Uint8Array) => [...bytes].map(x => x.toString(16).padStart(2, "0")).join("");
const sha256 = async (value: string) => hex(new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value))));
function adminKey() {
  const legacy = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if (legacy) return { key: legacy, legacy: true };
  const keys = Deno.env.get("SUPABASE_SECRET_KEYS");
  if (keys) { try { return { key: JSON.parse(keys).default as string, legacy: false }; } catch { /* no-op */ } }
  throw new Error("Supabase server secret key missing");
}
function adminHeaders() {
  const { key, legacy } = adminKey();
  return { apikey: key, ...(legacy ? { Authorization: `Bearer ${key}` } : {}), "Content-Type": "application/json" };
}
async function rest(path: string, init: RequestInit = {}) {
  return fetch(`${Deno.env.get("SUPABASE_URL")}/rest/v1/${path}`, { ...init, headers: { ...adminHeaders(), ...(init.headers ?? {}) } });
}
async function encrypt(value: string) {
  const raw = Deno.env.get("INTEGRATION_TOKEN_ENCRYPTION_KEY");
  if (!raw) throw new Error("Token encryption key is not configured");
  const bytes = Uint8Array.from(atob(raw), c => c.charCodeAt(0));
  if (bytes.length !== 32) throw new Error("Token encryption key must be base64 for 32 bytes");
  const key = await crypto.subtle.importKey("raw", bytes, "AES-GCM", false, ["encrypt"]);
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const out = await crypto.subtle.encrypt({ name: "AES-GCM", iv }, key, new TextEncoder().encode(value));
  return { ciphertext: btoa(String.fromCharCode(...new Uint8Array(out))), iv: btoa(String.fromCharCode(...iv)) };
}
async function tokenResponse(url: string, body: URLSearchParams) {
  const r = await fetch(url, { method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded", "Cache-Control": "no-store" }, body });
  const data = await r.json();
  if (!r.ok || data.error) throw new Error("provider_token_exchange_failed");
  return data;
}
Deno.serve(async (req) => {
  if (req.method !== "GET") return page("Invalid request", "Use the provider authorization redirect.", 405);
  const u = new URL(req.url);
  const state = u.searchParams.get("state") ?? "";
  const code = u.searchParams.get("code") ?? "";
  if (u.searchParams.has("error")) return page("Authorization cancelled", "The provider did not authorize this connection.");
  if (!state || !code || state.length > 512) return page("Authorization failed", "The callback is missing required information.", 400);
  try {
    const stateHash = await sha256(state);
    const sr = await rest(`integration_oauth_states?select=*&state_hash=eq.${stateHash}&limit=1`);
    if (!sr.ok) throw new Error("oauth_state_lookup_failed");
    const rows = await sr.json();
    const s = rows[0];
    if (!s || s.consumed_at || new Date(s.expires_at).getTime() < Date.now()) return page("Authorization expired", "Please restart the connection from OmniBiz.", 400);
    const consumed = await rest(`integration_oauth_states?id=eq.${s.id}&consumed_at=is.null&expires_at=gt.${encodeURIComponent(new Date().toISOString())}`, {
      method: "PATCH", headers: { Prefer: "return=representation" }, body: JSON.stringify({ consumed_at: new Date().toISOString() }),
    });
    if (!consumed.ok || !(await consumed.json()).length) return page("Authorization already used", "Please restart the connection from OmniBiz.", 400);
    const provider = s.provider as string;
    let accessToken = "";
    let refreshToken: string | null = null;
    let accountId = "";
    let displayName = "";
    let scopes: string[] = [];
    let expiresAt: string | null = null;
    if (provider === "tiktok") {
      const clientKey = Deno.env.get("TIKTOK_CLIENT_KEY") ?? "";
      const clientSecret = Deno.env.get("TIKTOK_CLIENT_SECRET") ?? "";
      if (!clientKey || !clientSecret || s.redirect_uri !== Deno.env.get("TIKTOK_REDIRECT_URI")) throw new Error("provider_configuration_mismatch");
      const data = await tokenResponse("https://open.tiktokapis.com/v2/oauth/token/", new URLSearchParams({
        client_key: clientKey, client_secret: clientSecret, code, grant_type: "authorization_code", redirect_uri: s.redirect_uri,
      }));
      accessToken = data.access_token; refreshToken = data.refresh_token ?? null; accountId = data.open_id ?? "";
      scopes = String(data.scope ?? "").split(",").filter(Boolean);
      expiresAt = data.expires_in ? new Date(Date.now() + Number(data.expires_in) * 1000).toISOString() : null;
      const profile = await fetch("https://open.tiktokapis.com/v2/user/info/?fields=open_id,display_name", { headers: { Authorization: `Bearer ${accessToken}` } });
      if (profile.ok) { const p = await profile.json(); displayName = p.data?.user?.display_name ?? ""; }
    } else if (provider === "instagram") {
      const clientId = Deno.env.get("INSTAGRAM_APP_ID") ?? "";
      const clientSecret = Deno.env.get("INSTAGRAM_APP_SECRET") ?? "";
      if (!clientId || !clientSecret || s.redirect_uri !== Deno.env.get("INSTAGRAM_REDIRECT_URI")) throw new Error("provider_configuration_mismatch");
      const data = await tokenResponse("https://api.instagram.com/oauth/access_token", new URLSearchParams({
        client_id: clientId, client_secret: clientSecret, grant_type: "authorization_code", redirect_uri: s.redirect_uri, code,
      }));
      accessToken = data.access_token; accountId = String(data.user_id ?? data.id ?? ""); displayName = data.username ?? "";
      scopes = String(data.permissions ?? "").split(",").filter(Boolean);
      const long = await fetch(`https://graph.instagram.com/access_token?grant_type=ig_exchange_token&client_secret=${encodeURIComponent(clientSecret)}&access_token=${encodeURIComponent(accessToken)}`);
      if (long.ok) { const l = await long.json(); accessToken = l.access_token ?? accessToken; expiresAt = l.expires_in ? new Date(Date.now() + Number(l.expires_in) * 1000).toISOString() : null; }
      const profile = await fetch(`https://graph.instagram.com/me?fields=id,username&access_token=${encodeURIComponent(accessToken)}`);
      if (profile.ok) { const p = await profile.json(); accountId = String(p.id ?? accountId); displayName = p.username ?? displayName; }
    } else {
      const clientId = Deno.env.get("META_APP_ID") ?? "";
      const clientSecret = Deno.env.get("META_APP_SECRET") ?? "";
      const version = Deno.env.get("META_GRAPH_API_VERSION") ?? "v24.0";
      if (!clientId || !clientSecret || s.redirect_uri !== Deno.env.get("META_REDIRECT_URI")) throw new Error("provider_configuration_mismatch");
      const exchange = new URL(`https://graph.facebook.com/${version}/oauth/access_token`);
      exchange.search = new URLSearchParams({ client_id: clientId, client_secret: clientSecret, redirect_uri: s.redirect_uri, code }).toString();
      const r = await fetch(exchange, { headers: { "Cache-Control": "no-store" } });
      const data = await r.json();
      if (!r.ok || data.error) throw new Error("provider_token_exchange_failed");
      accessToken = data.access_token; expiresAt = data.expires_in ? new Date(Date.now() + Number(data.expires_in) * 1000).toISOString() : null;
      if (provider === "facebook_pages") {
        const longUrl = new URL(`https://graph.facebook.com/${version}/oauth/access_token`);
        longUrl.search = new URLSearchParams({ grant_type: "fb_exchange_token", client_id: clientId, client_secret: clientSecret, fb_exchange_token: accessToken }).toString();
        const longResponse = await fetch(longUrl, { headers: { "Cache-Control": "no-store" } });
        const longData = await longResponse.json();
        if (!longResponse.ok || longData.error) throw new Error("long_lived_meta_token_exchange_failed");
        accessToken = longData.access_token;
        expiresAt = longData.expires_in ? new Date(Date.now() + Number(longData.expires_in) * 1000).toISOString() : expiresAt;
      }
      const me = await fetch(`https://graph.facebook.com/${version}/me?fields=id,name&access_token=${encodeURIComponent(accessToken)}`);
      if (me.ok) { const p = await me.json(); accountId = String(p.id ?? ""); displayName = p.name ?? ""; }
      scopes = String(data.scope ?? "").split(",").filter(Boolean);
    }
    if (!accessToken || !accountId) throw new Error("provider_account_identity_missing");
    const encA = await encrypt(accessToken);
    const encR = refreshToken ? await encrypt(refreshToken) : null;
    const cred = await rest("integration_credentials?on_conflict=business_id,provider", {
      method: "POST", headers: { Prefer: "resolution=merge-duplicates,return=minimal" },
      body: JSON.stringify({
        business_id: s.business_id, provider, provider_account_id: accountId,
        encrypted_access_token: encA.ciphertext, access_token_iv: encA.iv,
        encrypted_refresh_token: encR?.ciphertext ?? null, refresh_token_iv: encR?.iv ?? null,
        granted_scopes: scopes, token_expires_at: expiresAt, updated_at: new Date().toISOString(),
      }),
    });
    if (!cred.ok) throw new Error("encrypted_credential_storage_failed");
    const complete = provider === "instagram" || provider === "tiktok";
    const integ = await rest(`business_integrations?business_id=eq.${s.business_id}&provider=eq.${provider}`, {
      method: "PATCH", headers: { Prefer: "return=minimal" },
      body: JSON.stringify({
        status: complete ? "connected" : "pending",
        provider_account_id: accountId,
        display_name: displayName || provider,
        granted_scopes: scopes,
        connected_by: s.initiated_by,
        connected_at: complete ? new Date().toISOString() : null,
        last_error_code: complete ? null : "account_selection_or_embedded_signup_pending",
        metadata: { authorization_received: true, account_selection_required: !complete },
        updated_at: new Date().toISOString(),
      }),
    });
    if (!integ.ok) throw new Error("integration_status_update_failed");
    return page(complete ? "OmniBiz connection authorized" : "Authorization received — setup still required",
      complete
        ? `${provider} authorization was saved securely. Return to OmniBiz. Some API actions may still require provider review.`
        : `${provider} user authorization was received and encrypted. A Page/WABA selection or Embedded Signup confirmation is still required before OmniBiz can mark this integration connected.`);
  } catch (e) {
    const safe = e instanceof Error ? e.message : "unexpected_error";
    return page("Connection not completed", `OmniBiz could not complete this provider connection (${safe}). Restart the connection from your business integrations page.`, 400);
  }
});
