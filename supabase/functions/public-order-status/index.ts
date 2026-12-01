import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "npm:@supabase/supabase-js@2";

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "GET, OPTIONS",
};
const reply = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...cors, "Content-Type": "application/json" } });
const attempts = new Map<string, { count: number; until: number }>();

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "GET") return reply({ error: "Method not allowed" }, 405);
  const ip = req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || "unknown";
  const now = Date.now();
  const bucket = attempts.get(ip);
  if (bucket && bucket.until > now && bucket.count >= 20) return reply({ error: "Too many lookups. Please wait a minute." }, 429);
  if (!bucket || bucket.until <= now) attempts.set(ip, { count: 1, until: now + 60_000 });
  else bucket.count++;

  const reference = new URL(req.url).searchParams.get("reference")?.trim().toUpperCase() || "";
  if (!/^OB-[A-F0-9]{20}$/.test(reference)) return reply({ error: "Enter a valid order reference." }, 400);
  const url = Deno.env.get("SUPABASE_URL");
  const key = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if (!url || !key) return reply({ error: "Order tracking is temporarily unavailable." }, 503);
  const db = createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });
  const { data, error } = await db.from("orders")
    .select("reference,status,total,created_at,delivery_status,courier_name,tracking_code,dispatched_at,delivered_at,payment_records(status,method,paid_at)")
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
  });
})const reply = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...cors, "Content-Type": "application/json" } });
Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "GET") return reply({ error: "Method not allowed" }, 405);
  const url = Deno.env.get("SUPABASE_URL");
  const key = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if (!url || !key) return reply({ error: "Order tracking is temporarily unavailable." }, 503);
  const db = createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });
  const ip = req.headers.get("cf-connecting-ip") || req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || "unknown";
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(ip));
  const keyHash = [...new Uint8Array(digest)].map((x) => x.toString(16).padStart(2, "0")).join("");
  const { data: allowed, error: rateError } = await db.rpc("consume_edge_rate_limit", {
    p_scope: "public_order_status", p_key_hash: keyHash, p_limit: 20, p_window_seconds: 60,
  });
  if (rateError) return reply({ error: "Order tracking is temporarily unavailable." }, 503);
  if (!allowed) return reply({ error: "Too many lookups. Please wait a minute." }, 429);
  const reference = new URL(req.url).searchParams.get("reference")?.trim().toUpperCase() || "";
  if (!/^OB-[A-F0-9]{20}$/.test(reference)) return reply({ error: "Enter a valid order reference." }, 400);
  const { data, error } = await db.from("orders")
    .select("reference,status,total,created_at,delivery_status,courier_name,tracking_code,dispatched_at,delivered_at,payment_records(status,method,paid_at)")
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
  });
});