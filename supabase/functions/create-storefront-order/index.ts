import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "npm:@supabase/supabase-js@2";

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const requestCounts = new Map<string, { count: number; resetAt: number }>();
const reply = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...cors, "Content-Type": "application/json" } });

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return reply({ error: "Method not allowed" }, 405);

  const forwarded = req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || "unknown";
  const now = Date.now();
  const bucket = requestCounts.get(forwarded);
  if (bucket && bucket.resetAt > now && bucket.count >= 6) return reply({ error: "Too many checkout attempts. Please wait a minute and try again." }, 429);
  if (!bucket || bucket.resetAt <= now) requestCounts.set(forwarded, { count: 1, resetAt: now + 60_000 });
  else bucket.count += 1;

  const paystackKey = Deno.env.get("PAYSTACK_SECRET_KEY");
  const url = Deno.env.get("SUPABASE_URL");
  const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if (!paystackKey || !url || !serviceKey) return reply({ error: "Online checkout is not configured yet." }, 503);

  let body: any;
  try { body = await req.json(); } catch { return reply({ error: "Invalid JSON body" }, 400); }
  const slug = typeof body.slug === "string" ? body.slug.trim().toLowerCase() : "";
  const name = typeof body.name === "string" ? body.name.trim() : "";
  const email = typeof body.email === "string" ? body.email.trim().toLowerCase() : "";
  const phone = typeof body.phone === "string" ? body.phone.trim() : "";
  const deliveryAddress = typeof body.delivery_address === "string" ? body.delivery_address.trim() : "";
  const items = Array.isArray(body.items) ? body.items : [];
  if (typeof body.website === "string" && body.website.trim()) return reply({ error: "Invalid request." }, 400);
  if (!/^[a-z0-9][a-z0-9-]{2,39}$/.test(slug)) return reply({ error: "Invalid store address" }, 400);
  if (name.length < 2 || name.length > 160) return reply({ error: "Enter your full name (2–160 characters)." }, 400);
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || email.length > 254) return reply({ error: "Enter a valid email address." }, 400);
  if (phone.length > 40) return reply({ error: "Phone number is too long." }, 400);
  if (deliveryAddress.length > 500) return reply({ error: "Delivery address is too long." }, 400);
  if (!items.length || items.length > 15) return reply({ error: "Your cart must contain 1–15 different products." }, 400);

  const quantities = new Map<string, number>();
  for (const item of items) {
    if (typeof item.product_id !== "string" || !/^[0-9a-f-]{36}$/i.test(item.product_id)) return reply({ error: "Invalid product in cart." }, 400);
    const qty = Number(item.quantity);
    if (!Number.isInteger(qty) || qty < 1 || qty > 20) return reply({ error: "Each product quantity must be between 1 and 20." }, 400);
    if (quantities.has(item.product_id)) return reply({ error: "Duplicate products in cart are not allowed." }, 400);
    quantities.set(item.product_id, qty);
  }

  const db = createClient(url, serviceKey, { auth: { persistSession: false, autoRefreshToken: false } });
  const { data: business, error: businessError } = await db.from("businesses")
    .select("id,name,currency,storefront_enabled")
    .eq("storefront_slug", slug).eq("storefront_enabled", true).maybeSingle();
  if (businessError) return reply({ error: "Could not validate this store." }, 500);
  if (!business) return reply({ error: "This store is unavailable." }, 404);
  if (business.currency !== "NGN") return reply({ error: "Online checkout currently supports Nigerian naira stores only." }, 400);

  const productIds = [...quantities.keys()];
  const { data: products, error: productError } = await db.from("products")
    .select("id,business_id,name,price,cost_price,stock,is_active,is_published")
    .eq("business_id", business.id).in("id", productIds)
    .eq("is_active", true).eq("is_published", true);
  if (productError) return reply({ error: "Could not validate your cart." }, 500);
  if (!products || products.length !== productIds.length) return reply({ error: "One or more products are no longer available. Refresh the store and try again." }, 409);

  let total = 0;
  for (const p of products) {
    const qty = quantities.get(p.id)!;
    if (Number(p.stock) < qty) return reply({ error: p.name + " does not have enough stock." }, 409);
    const unit = Number(p.price);
    if (!Number.isFinite(unit) || unit <= 0) return reply({ error: p.name + " cannot currently be purchased online." }, 400);
    total += unit * qty;
  }
  const amountKobo = Math.round(total * 100);
  if (!Number.isSafeInteger(amountKobo) || amountKobo <= 0) return reply({ error: "Invalid cart total." }, 400);

  const { data: customer, error: customerError } = await db.from("customers")
    .insert({ business_id: business.id, name, email, phone: phone || null })
    .select("id").single();
  if (customerError || !customer) return reply({ error: "Could not save customer details. Please try again." }, 500);

  const reference = "OB-" + crypto.randomUUID().replaceAll("-", "").slice(0, 20).toUpperCase();
  const { data: order, error: orderError } = await db.from("orders").insert({
    business_id: business.id, customer_id: customer.id, reference,
    status: "pending", subtotal: total, total, notes: "Placed through online storefront.",
    delivery_address: deliveryAddress || null, delivery_status: deliveryAddress ? "pending" : "not_required"
  }).select("id,reference,total").single();
  if (orderError || !order) {
    await db.from("customers").delete().eq("id", customer.id).eq("business_id", business.id);
    return reply({ error: "Could not create your order. Please try again." }, 500);
  }

  const orderItems = products.map((p: any) => ({
    order_id: order.id, product_id: p.id, item_name: p.name,
    quantity: quantities.get(p.id)!, unit_price: Number(p.price), unit_cost: p.cost_price === null ? null : Number(p.cost_price)
  }));
  const { error: itemsError } = await db.from("order_items").insert(orderItems);
  if (itemsError) {
    await db.from("orders").update({ status: "cancelled" }).eq("id", order.id);
    return reply({ error: "Could not save your order items. Please contact the store owner." }, 500);
  }

  const { error: reservationError } = await db.rpc("reserve_storefront_order_stock", { target_order: order.id });
  if (reservationError) {
    await db.from("orders").update({ status: "cancelled" }).eq("id", order.id);
    return reply({ error: "One or more products just sold out. Your order was not charged; refresh the store and try again." }, 409);
  }

  const { error: paymentError } = await db.from("payment_records").insert({
    business_id: business.id, order_id: order.id, payer_name: name,
    amount: total, method: "other", reference, status: "pending"
  });
  if (paymentError) {
    await db.from("orders").update({ status: "cancelled" }).eq("id", order.id);
    return reply({ error: "Could not prepare payment for this order." }, 500);
  }

  const requestOrigin = req.headers.get("origin") || "";
  let callbackUrl: string | undefined;
  try {
    const parsedOrigin = new URL(requestOrigin);
    if (parsedOrigin.protocol === "https:" && parsedOrigin.hostname === "creatorsam-star.github.io") {
      callbackUrl = parsedOrigin.origin + "/omnibiz-platform/track-order.html?reference=" + encodeURIComponent(reference);
    }
  } catch { /* A callback URL is optional when running on an unrecognised preview host. */ }

  const payResponse = await fetch("https://api.paystack.co/transaction/initialize", {
    method: "POST",
    headers: { Authorization: "Bearer " + paystackKey, "Content-Type": "application/json" },
    body: JSON.stringify({
      email, amount: amountKobo, currency: "NGN", reference,
      channels: ["card", "bank_transfer"],
      ...(callbackUrl ? { callback_url: callbackUrl } : {}),
      metadata: { omnibiz_order_id: order.id, omnibiz_business_id: business.id, source: "omnibiz_storefront" }
    })
  });
  const payResult = await payResponse.json().catch(() => ({}));
  if (!payResponse.ok || !payResult.status || !payResult.data?.authorization_url) {
    await db.from("payment_records").update({ status: "failed" }).eq("reference", reference);
    await db.from("orders").update({ status: "cancelled" }).eq("id", order.id);
    return reply({ error: "Payment provider could not start checkout. Please try again or contact the store." }, 502);
  }

  return reply({
    order_reference: order.reference,
    authorization_url: payResult.data.authorization_url,
    message: "Order created. Complete payment on the secure Paystack page."
  }, 201);
});