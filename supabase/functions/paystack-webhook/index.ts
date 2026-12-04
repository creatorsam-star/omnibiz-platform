import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "npm:@supabase/supabase-js@2";
import { verifyPaystackSignature, verifyLegacyPaystackSignature } from "./signature.ts";

const reply = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });

async function sendLoggedEmail(admin: any, details: { businessId: string; orderId: string; eventType: string; recipient: string; subject: string; html: string; brevoKey: string; brevoFrom: string }): Promise<boolean> {
  const { data: prior, error: lookupError } = await admin.from("notification_events")
    .select("id,status").eq("business_id", details.businessId).eq("order_id", details.orderId)
    .eq("event_type", details.eventType).eq("recipient_email", details.recipient)
    .order("created_at", { ascending: false }).limit(1).maybeSingle();
  if (lookupError || prior?.status === "sent") return !lookupError;
  let eventId = prior?.id;
  if (eventId) {
    const { error } = await admin.from("notification_events").update({ status: "queued", error_message: null })
      .eq("id", eventId);
    if (error) return false;
  } else {
    const { data, error } = await admin.from("notification_events").insert({
      business_id: details.businessId, order_id: details.orderId, event_type: details.eventType,
      recipient_email: details.recipient, channel: "email", status: "queued"
    }).select("id").single();
    if (error || !data) return false;
    eventId = data.id;
  }
  try {
    const response = await fetch("https://api.brevo.com/v3/smtp/email", {
      method: "POST", headers: { accept: "application/json", "api-key": details.brevoKey, "content-type": "application/json" },
      body: JSON.stringify({ sender: (() => { const m = details.brevoFrom.match(/^(.*?)\s*<([^<>]+)>$/); return m ? { name: m[1].trim() || "OmniBiz", email: m[2].trim() } : { name: "OmniBiz", email: details.brevoFrom.trim() }; })(), to: [{ email: details.recipient }], subject: details.subject, htmlContent: details.html })
    });
    const result = await response.json().catch(() => ({}));
    await admin.from("notification_events").update(response.ok
      ? { status: "sent", provider_reference: result.messageId || null, sent_at: new Date().toISOString(), error_message: null }
      : { status: "failed", error_message: String(result.message || "Email provider rejected the message").slice(0, 500) }
    ).eq("id", eventId);
    return response.ok;
  } catch (error) {
    await admin.from("notification_events").update({ status: "failed", error_message: String(error).slice(0, 500) }).eq("id", eventId);
    return false;
  }
}

Deno.serve(async (req: Request) => {
  if (req.method !== "POST") return reply({ error: "Method not allowed" }, 405);
  const signingSecret = Deno.env.get("PAYSTACK_WEBHOOK_SECRET");
  const paystackKey = Deno.env.get("PAYSTACK_SECRET_KEY");
  const url = Deno.env.get("SUPABASE_URL");
  const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if (!paystackKey || !url || !serviceKey) return reply({ error: "Webhook not configured" }, 503);
  const raw = await req.text();
  const signature = req.headers.get("Paystack-Signature") || "";
  const legacySignature = req.headers.get("X-Paystack-Signature") || "";
  const modernValid = signingSecret
    ? await verifyPaystackSignature(raw, signature, signingSecret)
    : false;
  const legacyValid = await verifyLegacyPaystackSignature(raw, legacySignature, paystackKey);
  if (!modernValid && !legacyValid) return reply({ error: "Invalid signature" }, 401);
  let event: any;
  try { event = JSON.parse(raw); } catch { return reply({ error: "Invalid payload" }, 400); }
  if (event.event !== "charge.success") return reply({ received: true });
  const reference = event.data?.reference;
  if (typeof reference !== "string") return reply({ error: "Missing reference" }, 400);

  const admin = createClient(url, serviceKey, { auth: { persistSession: false, autoRefreshToken: false } });
  const { data: payment, error } = await admin.from("payment_records").select("id,business_id,order_id,amount,status").eq("reference", reference).in("status", ["pending", "verified"]).maybeSingle();
  if (error) return reply({ error: "Could not locate payment record" }, 500);
  if (!payment) {
    const { data: topup, error: topupError } = await admin.from("customer_wallet_topups")
      .select("id,user_id,amount_minor,status,reference").eq("reference", reference).maybeSingle();
    if (topupError) return reply({ error: "Could not locate wallet deposit" }, 500);
    if (!topup) return reply({ received: true, ignored: true });
    if (topup.status === "paid") return reply({ received: true, wallet_credited: true });
    if (topup.status !== "pending") return reply({ received: true, ignored: true });
    const verifyResponse = await fetch("https://api.paystack.co/transaction/verify/" + encodeURIComponent(reference), {
      headers: { Authorization: `Bearer ${paystackKey}` }
    });
    const verified = await verifyResponse.json().catch(() => ({}));
    const data = verified.data;
    if (!verifyResponse.ok || !verified.status || data?.status !== "success") {
      if (data?.status === "failed" || data?.status === "abandoned") {
        await admin.from("customer_wallet_topups").update({ status: "failed" }).eq("id", topup.id).eq("status", "pending");
      }
      return reply({ error: "Paystack has not confirmed a successful wallet deposit yet" }, verifyResponse.ok ? 400 : 502);
    }
    if (data?.currency !== "NGN" || Number(data?.amount) !== Number(topup.amount_minor) ||
        data?.reference !== reference) {
      console.error("Wallet top-up amount/reference mismatch", { topupId: topup.id, reference });
      return reply({ error: "Wallet deposit verification did not match the expected amount" }, 400);
    }
    const { error: creditError } = await admin.rpc("credit_customer_wallet", {
      p_user_id: topup.user_id, p_amount_minor: topup.amount_minor,
      p_reference: reference, p_description: "Paystack wallet deposit"
    });
    if (creditError) return reply({ error: "Payment verified but wallet credit failed; retry webhook" }, 500);
    const { error: markError } = await admin.from("customer_wallet_topups")
      .update({ status: "paid", paid_at: data.paid_at || new Date().toISOString() })
      .eq("id", topup.id).eq("status", "pending");
    if (markError) return reply({ error: "Wallet credited but deposit status update failed; retry webhook" }, 500);
    return reply({ received: true, wallet_credited: true });
  }
  const syncOrderAfterPayment = async () => {
    if (!payment.order_id) return null;
    const { data: order, error: readOrderError } = await admin.from("orders")
      .select("status,notes").eq("id", payment.order_id).eq("business_id", payment.business_id).maybeSingle();
    if (readOrderError || !order) return readOrderError || new Error("Related order not found");
    if (order.status === "pending") {
      const { error: orderSyncError } = await admin.from("orders")
        .update({ status: "processing" })
        .eq("id", payment.order_id).eq("business_id", payment.business_id).eq("status", "pending");
      return orderSyncError || null;
    }
    if (order.status === "cancelled" && !String(order.notes || "").includes("Payment received after stock reservation expired")) {
      const warning = "Payment received after stock reservation expired. Contact customer to arrange fulfilment or refund.";
      const { error: noteError } = await admin.from("orders")
        .update({ notes: [order.notes, warning].filter(Boolean).join("\\n") })
        .eq("id", payment.order_id).eq("business_id", payment.business_id);
      return noteError || null;
    }
    return null;
  };
  const alreadyVerified = payment.status === "verified";
  if (alreadyVerified) {
    const syncError = await syncOrderAfterPayment();
    if (syncError) return reply({ error: "Payment is verified but order status could not be synchronized; retry webhook" }, 500);
  } else {
    const verifyResponse = await fetch("https://api.paystack.co/transaction/verify/" + encodeURIComponent(reference), { headers: { Authorization: `Bearer ${paystackKey}` } });
    const verified = await verifyResponse.json().catch(() => ({}));
    const data = verified.data;
    const expectedKobo = Math.round(Number(payment.amount) * 100);
    if (!verifyResponse.ok || !verified.status || data?.status !== "success" || data?.currency !== "NGN" || Number(data?.amount) !== expectedKobo || data?.reference !== reference) {
      await admin.from("payment_records").update({ status: "failed" }).eq("id", payment.id).neq("status", "verified");
      return reply({ error: "Transaction verification did not match the expected order amount" }, 400);
    }
    const { error: updateError } = await admin.from("payment_records").update({ status: "verified", method: data.channel === "card" ? "card" : data.channel === "bank_transfer" ? "bank_transfer" : "other", paid_at: data.paid_at || new Date().toISOString() }).eq("id", payment.id).neq("status", "verified");
    if (updateError) return reply({ error: "Payment verified but record update failed; retry webhook" }, 500);
    const syncError = await syncOrderAfterPayment();
    if (syncError) return reply({ error: "Payment verified but order status could not be synchronized; retry webhook" }, 500);
  }

  // Notifications are idempotent and can be retried safely when Paystack retries its webhook.
  const brevoKey = Deno.env.get("BREVO_API_KEY");
  const brevoFrom = Deno.env.get("BREVO_FROM_EMAIL");
  if (brevoKey && brevoFrom && payment.order_id) {
    const [{ data: prefs }, { data: business }, { data: order }] = await Promise.all([
      admin.from("notification_preferences").select("email_payment_received,email_customer_receipt,owner_email").eq("business_id", payment.business_id).maybeSingle(),
      admin.from("businesses").select("name").eq("id", payment.business_id).maybeSingle(),
      admin.from("orders").select("reference,total,status,notes,customers(name,email),order_items(item_name,quantity,unit_price)").eq("id", payment.order_id).maybeSingle()
    ]);
    if (business && order) {
      const safe = (v: unknown) => String(v ?? "").replace(/[&<>"']/g, x => ({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[x]!));
      const amount = Number(order.total).toLocaleString("en-NG", { minimumFractionDigits: 2 });
      const recipient = prefs?.owner_email || "";
      if (prefs?.email_payment_received !== false && recipient) {
        const ownerHtml = "<h2>Payment confirmed</h2><p>Your OmniBiz business received a verified payment.</p><p>Order: " + safe(order.reference) + "</p><p>Amount: NGN " + safe(amount) + "</p>" + (order.status === "cancelled" ? "<p>Attention: this payment arrived after the stock reservation expired. Contact the customer to arrange fulfilment or a refund.</p>" : "");
        await sendLoggedEmail(admin, { businessId: payment.business_id, orderId: payment.order_id, eventType: "payment_received", recipient, subject: "Payment received · " + business.name, html: ownerHtml, brevoKey, brevoFrom });
      }
      const customer = Array.isArray(order.customers) ? order.customers[0] : order.customers;
      if (prefs?.email_customer_receipt !== false && customer?.email) {
        const lines = (order.order_items || []).map((line: any) =>
          "<tr><td style='padding:9px;border-bottom:1px solid #eaecf0'>" + safe(line.item_name) + "</td><td style='padding:9px;text-align:center;border-bottom:1px solid #eaecf0'>" + safe(line.quantity) + "</td><td style='padding:9px;text-align:right;border-bottom:1px solid #eaecf0'>NGN " + safe((Number(line.unit_price) * Number(line.quantity)).toLocaleString("en-NG", { minimumFractionDigits: 2 })) + "</td></tr>"
        ).join("");
        const trackingUrl = "https://omnibiz-platform.philipssamuel127.workers.dev/track-order.html?reference=" + encodeURIComponent(order.reference);
        const latePayment = order.status === "cancelled";
        const receiptHtml = "<div style='font-family:Arial,sans-serif;max-width:620px;margin:auto;color:#101828'><h2>Payment receipt</h2><p>Hello " + safe(customer.name || "there") + ",</p><p>We have verified your payment for order <strong>" + safe(order.reference) + "</strong>.</p><table style='width:100%;border-collapse:collapse'><thead><tr><th style='text-align:left;padding:9px'>Item</th><th>Qty</th><th style='text-align:right'>Amount</th></tr></thead><tbody>" + lines + "</tbody></table><p style='text-align:right;font-size:18px'><strong>Total paid: NGN " + safe(amount) + "</strong></p><p>Payment reference: " + safe(reference) + "</p>" + (latePayment ? "<p style='padding:12px;background:#fff4e5;border-radius:8px'>Your payment arrived after the stock reservation expired. The store has been alerted and will contact you to arrange fulfilment or a refund.</p>" : "<p>Your payment has been confirmed. Thank you for your order.</p>") + "<p><a href='" + trackingUrl + "'>Track your order</a></p><p style='font-size:12px;color:#667085'>This receipt confirms payment received by the payment provider. Keep your order reference private.</p></div>";
        await sendLoggedEmail(admin, { businessId: payment.business_id, orderId: payment.order_id, eventType: "customer_receipt", recipient: customer.email, subject: "Your payment receipt · " + order.reference, html: receiptHtml, brevoKey, brevoFrom });
      }
    }
  }
  return reply({ received: true, verified: true, order_updated: !!payment.order_id });
});