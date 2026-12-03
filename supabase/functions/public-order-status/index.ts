import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "npm:@supabase/supabase-js@2";

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
};
const reply = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...cors, "Content-Type": "application/json" } });

async function hashIp(ip: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(ip));
  return [...new Uint8Array(digest)].map((x) => x.toString(16).padStart(2, "0")).join("");
}

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (!["GET", "POST"].includes(req.method)) return reply({ error: "Method not allowed" }, 405);

  const url = Deno.env.get("SUPABASE_URL");
  const key = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if (!url || !key) return reply({ error: "Order tracking is temporarily unavailable." }, 503);

  const db = createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });
  const ip = req.headers.get("cf-connecting-ip") ||
    req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || "unknown";
  const { data: allowed, error: rateError } = await db.rpc("consume_edge_rate_limit", {
    p_scope: req.method === "POST" ? "public_delivery_confirmation" : "public_order_status",
    p_key_hash: await hashIp(ip),
    p_limit: req.method === "POST" ? 8 : 20,
    p_window_seconds: 60,
  });
  if (rateError) return reply({ error: "Order tracking is temporarily unavailable." }, 503);
  if (!allowed) return reply({ error: "Too many attempts. Please wait a minute." }, 429);

  let reference = "";
  let confirmationToken = "";
  if (req.method === "GET") {
    reference = new URL(req.url).searchParams.get("reference")?.trim().toUpperCase() || "";
  } else {
    let body: any;
    try { body = await req.json(); } catch { return reply({ error: "Invalid request." }, 400); }
    reference = typeof body?.reference === "string" ? body.reference.trim().toUpperCase() : "";
    confirmationToken = typeof body?.confirmation_token === "string" ? body.confirmation_token.trim().toLowerCase() : "";
  }
  if (!/^OB-[A-F0-9]{20}$/.test(reference)) return reply({ error: "Enter a valid order reference." }, 400);

  if (req.method === "POST") {
    const { data: order, error } = await db.from("orders")
      .select("id,reference,status,delivery_status,customer_confirmed_at")
      .eq("reference", reference).maybeSingle();
    if (error) return reply({ error: "Could not confirm this delivery right now." }, 500);
    if (!order) return reply({ error: "Order not found." }, 404);
    if (order.customer_confirmed_at) {
      return reply({ confirmed: true, already_confirmed: true, confirmed_at: order.customer_confirmed_at });
    }
    if (order.delivery_status !== "delivered") {
      return reply({ error: "You can confirm receipt after the seller marks this order as delivered." }, 409);
    }
    if (!/^[a-f0-9]{64}$/.test(confirmationToken)) {
      return reply({ error: "Use the private customer confirmation link provided after checkout." }, 403);
    }
    const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(confirmationToken));
    const tokenHash = [...new Uint8Array(digest)].map((x) => x.toString(16).padStart(2, "0")).join("");
    const { data: confirmedAt, error: confirmError } = await db.rpc("confirm_order_delivery_with_token", {
      target_order: order.id,
      target_hash: tokenHash,
    });
    if (confirmError) {
      return reply({ error: "This private confirmation link is invalid, expired or already used." }, 403);
    }
    return reply({ confirmed: true, confirmed_at: confirmedAt, seller_notified: true });
  }

  const { data, error } = await db.from("orders")
    .select("id,reference,status,total,created_at,delivery_status,courier_name,tracking_code,dispatched_at,delivered_at,customer_confirmed_at,payment_records(status,method,paid_at)")
    .eq("reference", reference).maybeSingle();
  if (error) return reply({ error: "Could not check this order right now." }, 500);
  if (!data) return reply({ error: "Order not found. Check the reference and try again." }, 404);

  const payment = Array.isArray(data.payment_records) ? data.payment_records[0] : data.payment_records;
  const {data:sellerReview}=await db.from("seller_reviews").select("id").eq("order_id",data.id).maybeSingle();
  return reply({
    reference: data.reference,
    order_status: data.status,
    total: Number(data.total),
    created_at: data.created_at,
    payment_status: payment?.status || "unpaid",
    payment_method: payment?.method || null,
    paid_at: payment?.paid_at || null,
    delivery_status: data.delivery_status,
    courier_name: data.courier_name || null,
    tracking_code: data.tracking_code || null,
    dispatched_at: data.dispatched_at || null,
    delivered_at: data.delivered_at || null,
    customer_confirmed_at: data.customer_confirmed_at || null,
    seller_reviewed: Boolean(sellerReview),
  });
});
