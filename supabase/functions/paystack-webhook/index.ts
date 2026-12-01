import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "npm:@supabase/supabase-js@2";

const reply = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
const hex = (bytes: ArrayBuffer) => [...new Uint8Array(bytes)].map(b => b.toString(16).padStart(2, "0")).join("");
const safeEqual = (a: string, b: string) => {
  if (a.length !== b.length) return false;
  let diff = 0; for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
};
async function verifySignature(raw: string, header: string, secret: string): Promise<boolean> {
  const parts = header.split(",");
  const timestamp = parts.find(x => x.startsWith("t="))?.slice(2);
  const signatures = parts.filter(x => x.startsWith("v1=")).map(x => x.slice(3).split(":").at(-1) || "");
  const t = Number(timestamp);
  if (!Number.isFinite(t) || Math.abs(Date.now() / 1000 - t) > 300 || !signatures.length) return false;
  const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(secret), { name: "HMAC", hash: "SHA-512" }, false, ["sign"]);
  const digest = hex(await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(timestamp + "." + raw)));
  return signatures.some(s => /^[a-f0-9]{128}$/.test(s) && safeEqual(digest, s));
}

Deno.serve(async (req: Request) => {
  if (req.method !== "POST") return reply({ error: "Method not allowed" }, 405);
  const signingSecret = Deno.env.get("PAYSTACK_WEBHOOK_SECRET");
  const paystackKey = Deno.env.get("PAYSTACK_SECRET_KEY");
  const url = Deno.env.get("SUPABASE_URL");
  const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if (!signingSecret || !paystackKey || !url || !serviceKey) return reply({ error: "Webhook not configured" }, 503);
  const raw = await req.text();
  const signature = req.headers.get("Paystack-Signature") || "";
  if (!await verifySignature(raw, signature, signingSecret)) return reply({ error: "Invalid signature" }, 401);
  let event: any;
  try { event = JSON.parse(raw); } catch { return reply({ error: "Invalid payload" }, 400); }
  if (event.event !== "charge.success") return reply({ received: true });
  const reference = event.data?.reference;
  if (typeof reference !== "string") return reply({ error: "Missing reference" }, 400);

  const admin = createClient(url, serviceKey, { auth: { persistSession: false, autoRefreshToken: false } });
  const { data: payment, error } = await admin.from("payment_records").select("id,business_id,order_id,amount,status").eq("reference", reference).maybeSingle();
  if (error) return reply({ error: "Could not locate payment record" }, 500);
  if (!payment) return reply({ received: true, ignored: true });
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
  if (payment.status === "verified") {
    const syncError = await syncOrderAfterPayment();
    if (syncError) return reply({ error: "Payment is verified but order status could not be synchronized; retry webhook" }, 500);
    return reply({ received: true, duplicate: true });
  }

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
  // Email alerts are optional. A mail-provider outage must never undo a verified payment.
  const resendKey = Deno.env.get("RESEND_API_KEY");
  const resendFrom = Deno.env.get("RESEND_FROM_EMAIL");
  if (resendKey && resendFrom && payment.order_id) {
    const [{ data: prefs }, { data: business }, { data: order }] = await Promise.all([
      admin.from("notification_preferences").select("email_payment_received,email_customer_receipt,owner_email").eq("business_id", payment.business_id).maybeSingle(),
      admin.from("businesses").select("name").eq("id", payment.business_id).maybeSingle(),
      admin.from("orders").select("reference,total,status,notes,customers(name,email),order_items(item_name,quantity,unit_price)").eq("id", payment.order_id).maybeSingle()
    ]);
    const recipient = prefs?.owner_email || "";
    if (prefs?.email_payment_received !== false && recipient && business && order) {
      const log = await admin.from("notification_events").insert({ business_id: payment.business_id, order_id: payment.order_id, event_type: "payment_received", recipient_email: recipient, channel: "email", status: "queued" }).select("id").single();
      if (!log.error) {
        const safe = (v: unknown) => String(v ?? "").replace(/[&<>"']/g, x => ({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[x]!));
        const sent = await fetch("https://api.resend.com/emails", { method: "POST", headers: { Authorization: "Bearer " + resendKey, "Content-Type": "application/json" }, body: JSON.stringify({ from: resendFrom, to: [recipient], subject: "Payment received · " + business.name, html: "<h2>Payment confirmed</h2><p>Your OmniBiz business received a verified payment.</p><p>Order: " + safe(order.reference) + "</p><p>Amount: NGN " + safe(Number(order.total).toLocaleString("en-NG", { minimumFractionDigits: 2 })) + "</p>" }) });
        const mail = await sent.json().catch(() => ({}));
        await admin.from("notification_events").update(sent.ok ? { status: "sent", provider_reference: mail.id || null, sent_at: new Date().toISOString() } : { status: "failed", error_message: String(mail.message || "Email provider rejected the request").slice(0, 500) }).eq("id", log.data.id);
      }
    }
    // Send the customer a receipt only after Paystack verification succeeds.
    const customer = Array.isArray(order?.customers) ? order.customers[0] : order?.customers;
    if (prefs?.email_customer_receipt !== false && customer?.email) {
      const receiptLog = await admin.from("notification_events").insert({
        business_id: payment.business_id, order_id: payment.order_id, event_type: "customer_receipt",
        recipient_email: customer.email, channel: "email", status: "queued"
      }).select("id").single();
      if (!receiptLog.error) {
        const safe = (v: unknown) => String(v ?? "").replace(/[&<>"']/g, x => ({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[x]!));
        const lines = (order.order_items || []).map((line: any) =>
          "<tr><td style='padding:9px;border-bottom:1px solid #eaecf0'>" + safe(line.item_name) + "</td><td style='padding:9px;text-align:center;border-bottom:1px solid #eaecf0'>" + safe(line.quantity) + "</td><td style='padding:9px;text-align:right;border-bottom:1px solid #eaecf0'>NGN " + safe((Number(line.unit_price) * Number(line.quantity)).toLocaleString("en-NG", { minimumFractionDigits: 2 })) + "</td></tr>"
        ).join("");
        const trackingUrl = "https://creatorsam-star.github.io/omnibiz-platform/track-order.html?reference=" + encodeURIComponent(order.reference);
        const latePayment = order.status === "cancelled";
        const receiptHtml = "<div style='font-family:Arial,sans-serif;max-width:620px;margin:auto;color:#101828'><h2>Payment receipt</h2><p>Hello " + safe(customer.name || "there") + ",</p><p>We have verified your payment for order <strong>" + safe(order.reference) + "</strong>.</p><table style='width:100%;border-collapse:collapse'><thead><tr><th style='text-align:left;padding:9px'>Item</th><th>Qty</th><th style='text-align:right'>Amount</th></tr></thead><tbody>" + lines + "</tbody></table><p style='text-align:right;font-size:18px'><strong>Total paid: NGN " + safe(Number(order.total).toLocaleString("en-NG", { minimumFractionDigits: 2 })) + "</strong></p><p>Payment reference: " + safe(reference) + "</p>" + (latePayment ? "<p style='padding:12px;background:#fff4e5;border-radius:8px'>Your payment arrived after the stock reservation expired. The store has been alerted and will contact you to arrange fulfilment or a refund.</p>" : "<p>Your payment has been confirmed. Thank you for your order.</p>") + "<p><a href='" + trackingUrl + "'>Track your order</a></p><p style='font-size:12px;color:#667085'>This receipt confirms payment received by the payment provider. Keep your order reference private.</p></div>";
        const receiptResponse = await fetch("https://api.resend.com/emails", {
          method: "POST", headers: { Authorization: "Bearer " + resendKey, "Content-Type": "application/json" },
          body: JSON.stringify({ from: resendFrom, to: [customer.email], subject: "Your payment receipt · " + order.reference, html: receiptHtml })
        });
        const receiptResult = await receiptResponse.json().catch(() => ({}));
        await admin.from("notification_events").update(receiptResponse.ok
          ? { status: "sent", provider_reference: receiptResult.id || null, sent_at: new Date().toISOString() }
          : { status: "failed", error_message: String(receiptResult.message || "Email provider rejected the receipt").slice(0, 500) }
        ).eq("id", receiptLog.data.id);
      }
    }
  }
  return reply({ received: true, verified: true, order_updated: !!payment.order_id });
});