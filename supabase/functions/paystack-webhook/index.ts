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
      admin.from("notification_preferences").select("email_payment_received,owner_email").eq("business_id", payment.business_id).maybeSingle(),
      admin.from("businesses").select("name").eq("id", payment.business_id).maybeSingle(),
      admin.from("orders").select("reference,total").eq("id", payment.order_id).maybeSingle()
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
  }
  return reply({ received: true, verified: true, order_updated: !!payment.order_id });
});