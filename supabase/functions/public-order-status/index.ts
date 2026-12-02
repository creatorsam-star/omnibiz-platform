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
  if (req.method === "GET") {
    reference = new URL(req.url).searchParams.get("reference")?.trim().toUpperCase() || "";
  } else {
    let body: any;
    try { body = await req.json(); } catch { return reply({ error: "Invalid request." }, 400); }
    reference = typeof body?.reference === "string" ? body.reference.trim().toUpperCase() : "";
  }
  if (!/^OB-[A-F0-9]{20}$/.test(reference)) return reply({ error: "Enter a valid order reference." }, 400);

  if (req.method === "POST") {
    const { data: order, error } = await db.from("orders")
      .select("id,business_id,reference,status,delivery_status,customer_confirmed_at")
      .eq("reference", reference).maybeSingle();
    if (error) return reply({ error: "Could not confirm this delivery right now." }, 500);
    if (!order) return reply({ error: "Order not found." }, 404);
    if (order.customer_confirmed_at) {
      return reply({ confirmed: true, already_confirmed: true, confirmed_at: order.customer_confirmed_at });
    }
    if (order.delivery_status !== "delivered") {
      return reply({ error: "You can confirm receipt after the seller marks this order as delivered." }, 409);
    }

    const confirmedAt = new Date().toISOString();
    const { data: updated, error: updateError } = await db.from("orders")
      .update({ customer_confirmed_at: confirmedAt, status: "completed" })
      .eq("id", order.id).eq("business_id", order.business_id)
      .eq("delivery_status", "delivered").is("customer_confirmed_at", null)
      .select("customer_confirmed_at").maybeSingle();
    if (updateError) return reply({ error: "Could not save your confirmation. Please try again." }, 500);
    if (!updated) {
      const { data: latest } = await db.from("orders").select("customer_confirmed_at")
        .eq("id", order.id).maybeSingle();
      if (latest?.customer_confirmed_at) {
        return reply({ confirmed: true, already_confirmed: true, confirmed_at: latest.customer_confirmed_at });
      }
      return reply({ error: "This order is not ready for confirmation." }, 409);
    }

    const { error: activityError } = await db.from("order_activity").insert({
      business_id: order.business_id,
      order_id: order.id,
      event_type: "other",
      description: "Customer confirmed successful delivery",
      metadata: { confirmed_at: confirmedAt, source: "customer_order_tracking" },
    });
    if (activityError) console.error("Could not write delivery confirmation activity", activityError.message);
    return reply({ confirmed: true, confirmed_at: updated.customer_confirmed_at, seller_notified: !activityError });
  }

  const { data, error } = await db.from("orders")
    .select("reference,status,total,created_at,delivery_status,courier_name,tracking_code,dispatched_at,delivered_at,customer_confirmed_at,payment_records(status,method,paid_at)")
    .eq("reference", reference).maybeSingle();
  if (error) return reply({ error: "Could not check this order right now." }, 500);
  if (!data) return reply({ error: "Order not found. Check the reference and try again." }, 404);

  const payment = Array.isArray(data.payment_records) ? data.payment_records[0] : data.payment_records;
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
  });
});
