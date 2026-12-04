import { createClient } from "npm:@supabase/supabase-js@2";

const escapeHtml = (value: unknown) => String(value ?? "").replace(/[&<>"']/g, (c) =>
  ({ "&":"&amp;", "<":"&lt;", ">":"&gt;", '"':"&quot;", "'":"&#39;" }[c]!)
);

export async function notifyMarketplaceDispute(admin: ReturnType<typeof createClient>, eventId: string) {
  try {
    const { data: event, error: eventError } = await admin.from("marketplace_dispute_events")
      .select("id,dispute_id,actor_type,event_type,message,created_at")
      .eq("id", eventId).maybeSingle();
    if (eventError || !event) return;

    const { data: dispute, error: disputeError } = await admin.from("marketplace_disputes")
      .select("id,business_id,order_id,category,status")
      .eq("id", event.dispute_id).maybeSingle();
    if (disputeError || !dispute) return;

    const [{ data: business }, { data: prefs }, { data: order }] = await Promise.all([
      admin.from("businesses").select("name").eq("id", dispute.business_id).maybeSingle(),
      admin.from("notification_preferences").select("owner_email,email_marketplace_disputes").eq("business_id", dispute.business_id).maybeSingle(),
      admin.from("orders").select("id,reference,customers(name,email)").eq("id", dispute.order_id).maybeSingle()
    ]);

    const customer = Array.isArray(order?.customers) ? order.customers[0] : order?.customers;
    const isSellerReply = event.event_type === "seller_response";
    const recipient = isSellerReply ? (customer?.email || null) : (prefs?.owner_email || null);
    const emailEvent = isSellerReply ? "marketplace_dispute_seller_response"
      : event.event_type === "evidence_added" ? "marketplace_dispute_evidence_added"
      : event.event_type === "opened" ? "marketplace_dispute_opened"
      : "marketplace_dispute_admin_update";
    const subject = isSellerReply
      ? "A seller replied to your OmniBiz dispute"
      : emailEvent === "marketplace_dispute_opened" ? "A buyer opened a marketplace dispute"
      : emailEvent === "marketplace_dispute_evidence_added" ? "New evidence was added to a marketplace dispute"
      : "Marketplace dispute update";

    const apiKey = Deno.env.get("BREVO_API_KEY");
    const from = Deno.env.get("BREVO_FROM_EMAIL");
    let status = "skipped";
    let errorMessage: string | null = null;
    let providerReference: string | null = null;
    let sentAt: string | null = null;

    if (!isSellerReply && prefs?.email_marketplace_disputes === false) errorMessage = "Marketplace dispute email notifications are disabled.";
    else if (!recipient) errorMessage = "No notification recipient email is configured.";
    else if (!apiKey || !from) errorMessage = "Email provider is not configured.";
    else {
      status = "queued";
      const html = "<div style='font-family:Arial,sans-serif;max-width:620px;margin:auto;color:#101828'>" +
        "<h2>" + escapeHtml(subject) + "</h2>" +
        "<p>" + (isSellerReply ? "The seller has responded to your dispute." : "There is an update on a marketplace dispute for your store.") + "</p>" +
        "<p><strong>Store:</strong> " + escapeHtml(business?.name || "OmniBiz seller") + "</p>" +
        "<p><strong>Order:</strong> " + escapeHtml(order?.reference || "Order") + "</p>" +
        "<p><strong>Issue:</strong> " + escapeHtml(dispute.category.replaceAll("_", " ")) + "</p>" +
        "<p><strong>Status:</strong> " + escapeHtml(dispute.status.replaceAll("_", " ")) + "</p>" +
        "<p><strong>Update:</strong></p><blockquote style='border-left:3px solid #d0d5dd;padding:8px 12px;margin:8px 0'>" +
        escapeHtml(event.message || event.event_type) + "</blockquote>" +
        "<p>Sign in to OmniBiz to review the dispute securely. Do not reply to this automated email.</p></div>";

      const senderMatch = from.match(/^(.*?)\\s*<([^<>]+)>$/);
      const sender = senderMatch
        ? { name: senderMatch[1].trim() || "OmniBiz", email: senderMatch[2].trim() }
        : { name: "OmniBiz", email: from.trim() };
      const response = await fetch("https://api.brevo.com/v3/smtp/email", {
        method: "POST",
        headers: { "api-key": apiKey, "Content-Type": "application/json", Accept: "application/json" },
        body: JSON.stringify({
          sender,
          to: [{ email: recipient }],
          subject,
          htmlContent: html,
          tags: ["omnibiz", "marketplace-dispute"]
        })
      });
      const result = await response.json().catch(() => ({}));
      if (response.ok) {
        status = "sent";
        providerReference = result.messageId || null;
        sentAt = new Date().toISOString();
      } else {
        status = "failed";
        errorMessage = String(result.message || result.code || "Brevo rejected the message").slice(0, 500);
      }
    }

    const row = {
      business_id: dispute.business_id,
      order_id: dispute.order_id,
      event_type: emailEvent,
      recipient_email: recipient,
      channel: "email",
      status,
      provider_reference: providerReference,
      error_message: errorMessage,
      sent_at: sentAt,
      source_event_id: event.id
    };
    const { error: logError } = await admin.from("notification_events")
      .upsert(row, { onConflict: "source_event_id,channel", ignoreDuplicates: true });
    if (logError) console.error("Marketplace notification log failed", logError.message);
  } catch (error) {
    console.error("Marketplace dispute notification failed", String(error));
  }
}
