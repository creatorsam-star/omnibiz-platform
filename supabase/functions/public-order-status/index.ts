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
    .select("reference,status,total,created_at,delivery_status,delivery_address,courier_name,tracking_code,dispatched_at,delivered_at,payment_records(status,method,paid_at)")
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
    paid_at: payment?.paid_at || null,\n    delivery_status: data.delivery_status,\n    courier_name: data.courier_name || null,\n    tracking_code: data.tracking_code || null,\n    dispatched_at: data.dispatched_at || null,\n    delivered_at: data.delivered_at || null,
  });
});