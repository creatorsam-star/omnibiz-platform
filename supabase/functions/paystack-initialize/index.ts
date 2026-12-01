import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "npm:@supabase/supabase-js@2";

const cors = { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Headers": "authorization, apikey, content-type", "Access-Control-Allow-Methods": "POST, OPTIONS" };
const reply = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { ...cors, "Content-Type": "application/json" } });

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return reply({ error: "Method not allowed" }, 405);
  const paystackKey = Deno.env.get("PAYSTACK_SECRET_KEY");
  if (!paystackKey) return reply({ error: "Payments are not configured yet. Ask the business owner to finish Paystack setup." }, 503);
  const url = Deno.env.get("SUPABASE_URL");
  const anon = Deno.env.get("SUPABASE_ANON_KEY");
  if (!url || !anon) return reply({ error: "Server configuration incomplete" }, 500);
  const auth = req.headers.get("Authorization") || "";
  if (!auth.startsWith("Bearer ")) return reply({ error: "Sign in is required" }, 401);
  const userClient = createClient(url, anon, { global: { headers: { Authorization: auth } }, auth: { persistSession: false, autoRefreshToken: false } });
  const { data: userData, error: userError } = await userClient.auth.getUser();
  if (userError || !userData.user) return reply({ error: "Invalid or expired session" }, 401);
  let body: { order_id?: string; email?: string };
  try { body = await req.json(); } catch { return reply({ error: "Invalid JSON body" }, 400); }
  if (!body.order_id || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(body.email || "")) return reply({ error: "A valid order_id and customer email are required" }, 400);

  const { data: order, error: orderError } = await userClient.from("orders").select("id,business_id,total,reference,status").eq("id", body.order_id).maybeSingle();
  if (orderError || !order) return reply({ error: "Order not found or access denied" }, 404);
  if (!["pending", "processing"].includes(String(order.status).toLowerCase())) return reply({ error: "Only pending or processing orders can receive a payment link" }, 409);
  if (!Number.isFinite(Number(order.total)) || Number(order.total) <= 0) return reply({ error: "Order total must be greater than zero" }, 400);
  const { data: verifiedPayment, error: verifiedPaymentError } = await userClient.from("payment_records")
    .select("id").eq("order_id", order.id).eq("business_id", order.business_id).eq("status", "verified").limit(1).maybeSingle();
  if (verifiedPaymentError) return reply({ error: "Could not confirm the order payment status" }, 500);
  if (verifiedPayment) return reply({ error: "This order already has a verified payment" }, 409);
  const { data: membership, error: memberError } = await userClient.from("business_members").select("role").eq("business_id", order.business_id).eq("user_id", userData.user.id).maybeSingle();
  if (memberError || !membership || !["owner", "admin", "staff"].includes(membership.role)) return reply({ error: "You are not allowed to collect payment for this order" }, 403);

  const amountKobo = Math.round(Number(order.total) * 100);
  if (!Number.isSafeInteger(amountKobo) || amountKobo <= 0) return reply({ error: "Invalid order amount" }, 400);
  const reference = "ob_" + crypto.randomUUID().replaceAll("-", "");
  const { error: pendingError } = await userClient.from("payment_records").insert({
    business_id: order.business_id, order_id: order.id, payer_name: body.email,
    amount: Number(order.total), method: "other", reference, status: "pending"
  });
  if (pendingError) return reply({ error: "Could not create pending payment record" }, 500);

  const response = await fetch("https://api.paystack.co/transaction/initialize", {
    method: "POST",
    headers: { Authorization: `Bearer ${paystackKey}`, "Content-Type": "application/json" },
    body: JSON.stringify({ email: body.email, amount: amountKobo, currency: "NGN", reference, channels: ["card", "bank_transfer"], metadata: { omnibiz_order_id: order.id, omnibiz_business_id: order.business_id } })
  });
  const result = await response.json().catch(() => ({}));
  if (!response.ok || !result.status || !result.data?.authorization_url) {
    await userClient.from("payment_records").update({ status: "failed" }).eq("reference", reference);
    return reply({ error: "Paystack could not start checkout" }, 502);
  }
  return reply({ authorization_url: result.data.authorization_url, reference });
});