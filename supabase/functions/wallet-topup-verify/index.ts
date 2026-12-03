import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "npm:@supabase/supabase-js@2";

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const reply = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...cors, "Content-Type": "application/json" } });

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return reply({ error: "Method not allowed" }, 405);
  const url = Deno.env.get("SUPABASE_URL"), anon = Deno.env.get("SUPABASE_ANON_KEY");
  const service = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY"), paystackKey = Deno.env.get("PAYSTACK_SECRET_KEY");
  if (!url || !anon || !service || !paystackKey) return reply({ error: "Payment verification is not configured." }, 503);
  const auth = req.headers.get("Authorization") || "";
  const token = auth.replace(/^Bearer\s+/i, "");
  if (!token || token === auth) return reply({ error: "Sign in to verify this deposit." }, 401);
  const userClient = createClient(url, anon, { auth: { persistSession: false, autoRefreshToken: false } });
  const { data: { user }, error: authError } = await userClient.auth.getUser(token);
  if (authError || !user || !user.email_confirmed_at) return reply({ error: "A verified, signed-in account is required." }, 401);
  let body: any;
  try { body = await req.json(); } catch { return reply({ error: "Invalid request." }, 400); }
  const reference = typeof body.reference === "string" ? body.reference.trim() : "";
  if (!/^OBW-[A-F0-9]{32}$/.test(reference)) return reply({ error: "Invalid deposit reference." }, 400);
  // Explicitly forward the service-role JWT so Postgres receives the
  // service_role claim required by the restricted wallet-credit RPC.
  const admin = createClient(url, service, {
    auth: { persistSession: false, autoRefreshToken: false },
    global: { headers: { Authorization: "Bearer " + service } },
  });
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(user.id));
  const keyHash = [...new Uint8Array(digest)].map(x => x.toString(16).padStart(2, "0")).join("");
  const { data: allowed, error: rateError } = await admin.rpc("consume_edge_rate_limit", {
    p_scope: "wallet_topup_verify", p_key_hash: keyHash, p_limit: 10, p_window_seconds: 60
  });
  if (rateError) return reply({ error: "Verification is temporarily unavailable." }, 503);
  if (!allowed) return reply({ error: "Too many checks. Wait a minute and retry." }, 429);
  const { data: topup, error: readError } = await admin.from("customer_wallet_topups")
    .select("id,user_id,amount_minor,currency,reference,status,paid_at")
    .eq("reference", reference).eq("user_id", user.id).maybeSingle();
  if (readError) return reply({ error: "Could not find this deposit." }, 500);
  if (!topup) return reply({ error: "Deposit not found for this account." }, 404);
  if (topup.status === "paid") return reply({ verified: true, status: "paid", already_credited: true });
  if (topup.status !== "pending") return reply({ verified: false, status: topup.status }, 409);
  const response = await fetch("https://api.paystack.co/transaction/verify/" + encodeURIComponent(reference), {
    headers: { Authorization: "Bearer " + paystackKey }
  });
  const result = await response.json().catch(() => ({})), data = result?.data;
  if (!response.ok || !result?.status) return reply({ error: "Paystack could not verify this transaction yet. Try again shortly.", status: "pending" }, 502);
  if (data?.status === "failed" || data?.status === "abandoned" || data?.status === "reversed") {
    await admin.from("customer_wallet_topups").update({ status: "failed" }).eq("id", topup.id).eq("status", "pending");
    return reply({ verified: false, status: "failed" });
  }
  if (data?.status !== "success") return reply({ verified: false, status: "pending", message: "Paystack has not confirmed successful payment yet." });
  if (data?.reference !== reference || data?.currency !== "NGN" || topup.currency !== "NGN" ||
      Number(data?.amount) !== Number(topup.amount_minor)) {
    console.error("Wallet verification mismatch", { topupId: topup.id, reference });
    return reply({ error: "Payment details did not match this deposit. Contact support." }, 409);
  }
  const { error: creditError } = await admin.rpc("credit_customer_wallet", {
    p_user_id: user.id, p_amount_minor: topup.amount_minor, p_reference: reference,
    p_description: "Paystack wallet deposit"
  });
  if (creditError) {
    console.error("Verified deposit credit failed", { topupId: topup.id, message: creditError.message });
    return reply({ error: "Payment is verified, but wallet credit needs retry. Contact support with your reference." }, 500);
  }
  const { error: markError } = await admin.from("customer_wallet_topups")
    .update({ status: "paid", paid_at: data.paid_at || new Date().toISOString() })
    .eq("id", topup.id).eq("status", "pending");
  if (markError) return reply({ error: "Wallet credit was processed; deposit status will be reconciled automatically." }, 500);
  return reply({ verified: true, status: "paid", credited: true });
});