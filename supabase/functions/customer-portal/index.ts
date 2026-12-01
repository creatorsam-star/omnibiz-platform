import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "npm:@supabase/supabase-js@2";
import { escapeIlikePattern } from "./helpers.ts";

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, apikey, content-type",
  "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
};
const reply = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { ...cors, "Content-Type": "application/json" },
  });

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (!["GET", "POST"].includes(req.method)) {
    return reply({ error: "Method not allowed" }, 405);
  }

  const url = Deno.env.get("SUPABASE_URL");
  const service = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if (!url || !service) return reply({ error: "Portal is not configured" }, 503);

  const auth = req.headers.get("Authorization") || "";
  if (!auth.startsWith("Bearer ")) {
    return reply({ error: "Sign in to your customer account" }, 401);
  }

  const admin = createClient(url, service, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const { data: { user }, error: userError } = await admin.auth.getUser(auth.slice(7));
  if (userError || !user?.email) {
    return reply({ error: "Your sign-in link is invalid or expired" }, 401);
  }

  // Escape PostgREST ILIKE wildcards so an email is always matched literally.
  const emailPattern = escapeIlikePattern(user.email.trim().toLowerCase());

  if (req.method === "POST") {
    let body: any;
    try {
      body = await req.json();
    } catch {
      return reply({ error: "Invalid request" }, 400);
    }

    const action = String(body?.action || "");
    if (action === "create_support_ticket" || action === "reply_support_ticket") {
      const { data: matched, error: matchError } = await admin
        .from("customers")
        .select("id,business_id")
        .ilike("email", emailPattern);
      if (matchError) return reply({ error: "Could not verify customer account" }, 500);
      if (!matched?.length) {
        return reply({ error: "No customer profile matches this email" }, 404);
      }

      if (action === "create_support_ticket") {
        const businessId = String(body.business_id || "");
        const customer = matched.find((x: any) => x.business_id === businessId);
        const subject = String(body.subject || "").trim();
        const description = String(body.description || "").trim();
        if (!customer) return reply({ error: "This business is not linked to your account" }, 403);
        if (subject.length < 3 || subject.length > 180 ||
          description.length < 3 || description.length > 5000) {
          return reply({ error: "Enter a subject and describe your issue" }, 400);
        }

        const { data: ticket, error } = await admin.from("support_tickets").insert({
          business_id: businessId,
          customer_id: customer.id,
          customer_user_id: user.id,
          subject,
          description,
          priority: "normal",
          created_by: user.id,
        }).select("id,subject,status,created_at").single();
        if (error) return reply({ error: "Could not create your support request" }, 500);
        return reply({ ticket }, 201);
      }

      const ticketId = String(body.ticket_id || "");
      const message = String(body.message || "").trim();
      if (!ticketId || message.length < 1 || message.length > 5000) {
        return reply({ error: "Write a message before sending" }, 400);
      }
      const { data: ticket, error: ticketError } = await admin
        .from("support_tickets")
        .select("id,business_id,customer_id,customer_user_id")
        .eq("id", ticketId)
        .in("customer_id", matched.map((x: any) => x.id))
        .maybeSingle();
      if (ticketError || !ticket) return reply({ error: "Support request not found" }, 404);

      // Legacy tickets without an account binding may be claimed only by the
      // authenticated owner of the matching customer email, and only once.
      if (ticket.customer_user_id && ticket.customer_user_id !== user.id) {
        return reply({ error: "Support request not found" }, 404);
      }
      if (!ticket.customer_user_id) {
        const { data: claimed, error: claimError } = await admin
          .from("support_tickets")
          .update({ customer_user_id: user.id })
          .eq("id", ticket.id)
          .is("customer_user_id", null)
          .select("id")
          .maybeSingle();
        if (claimError || !claimed) {
          return reply({ error: "Support request not found" }, 404);
        }
      }

      const { data: sent, error: sendError } = await admin.from("support_ticket_messages").insert({
        ticket_id: ticket.id,
        business_id: ticket.business_id,
        sender_id: user.id,
        sender_type: "customer",
        is_public: true,
        message,
      }).select("id,created_at").single();
      if (sendError) return reply({ error: "Could not send your reply" }, 500);

      const { error: updateError } = await admin.from("support_tickets")
        .update({ updated_at: new Date().toISOString(), status: "open" })
        .eq("id", ticket.id);
      if (updateError) {
        return reply({ error: "Reply sent, but ticket status could not be refreshed" }, 500);
      }
      return reply({ message: sent }, 201);
    }

    const { order_id, order_item_id, rating, review_text } = body || {};
    if (typeof order_id !== "string" || typeof order_item_id !== "string" ||
      !Number.isInteger(rating) || rating < 1 || rating > 5 ||
      (review_text != null && typeof review_text !== "string") ||
      String(review_text || "").length > 1200) {
      return reply({ error: "Check the review details" }, 400);
    }

    const { data: order, error: orderError } = await admin.from("orders")
      .select("id,business_id,customer_id,customers!inner(id,email),order_items!inner(id,product_id,item_name)")
      .eq("id", order_id)
      .eq("order_items.id", order_item_id)
      .ilike("customers.email", emailPattern)
      .maybeSingle();
    if (orderError || !order) {
      return reply({ error: "This order does not belong to your account" }, 403);
    }

    const { data: paid, error: paymentError } = await admin.from("payment_records")
      .select("id")
      .eq("order_id", order.id)
      .eq("business_id", order.business_id)
      .eq("status", "verified")
      .limit(1);
    if (paymentError) return reply({ error: "Could not verify payment status" }, 500);
    if (!paid?.length) {
      return reply({ error: "Reviews are available after payment is verified" }, 403);
    }

    const item = (order.order_items || []).find((x: any) => x.id === order_item_id);
    if (!item) return reply({ error: "Order item not found" }, 404);

    const { data: review, error: insertError } = await admin.from("product_reviews").insert({
      business_id: order.business_id,
      customer_id: order.customer_id,
      order_id: order.id,
      order_item_id,
      product_id: item.product_id,
      rating,
      review_text: String(review_text || "").trim() || null,
    }).select("id,moderation_status").single();
    if (insertError) {
      return reply({
        error: insertError.code === "23505"
          ? "You have already reviewed this item."
          : "Could not submit your review",
      }, 400);
    }
    return reply({ review }, 201);
  }

  const { data: customers, error: customerError } = await admin.from("customers")
    .select("id,business_id,name")
    .ilike("email", emailPattern);
  if (customerError) return reply({ error: "Could not load customer profile" }, 500);
  if (!customers?.length) {
    return reply({
      error: "No customer profile matches this email yet. Place an order with this email first.",
    }, 404);
  }

  const accounts = [];
  for (const customer of customers) {
    const [
      { data: business, error: businessError },
      { data: orders, error: ordersError },
      { data: wallet, error: walletError },
      { data: ledger, error: ledgerError },
      { data: supportTickets, error: supportError },
    ] = await Promise.all([
      admin.from("businesses").select("name,storefront_slug,currency")
        .eq("id", customer.business_id).maybeSingle(),
      admin.from("orders")
        .select("id,reference,status,total,created_at,order_items(id,item_name,quantity,unit_price,product_id)")
        .eq("business_id", customer.business_id)
        .eq("customer_id", customer.id)
        .order("created_at", { ascending: false })
        .limit(50),
      admin.from("customer_loyalty_accounts")
        .select("points_balance,lifetime_points")
        .eq("customer_id", customer.id).maybeSingle(),
      admin.from("customer_loyalty_ledger")
        .select("points,reason,created_at")
        .eq("customer_id", customer.id)
        .order("created_at", { ascending: false }).limit(20),
      admin.from("support_tickets")
        .select("id,subject,description,status,priority,created_at,updated_at,support_ticket_messages(id,message,sender_type,is_public,created_at)")
        .eq("business_id", customer.business_id)
        .eq("customer_id", customer.id)
        .eq("support_ticket_messages.is_public", true)
        .order("updated_at", { ascending: false })
        .limit(30),
    ]);

    if (businessError || ordersError || walletError || ledgerError || supportError) {
      console.error("Customer portal account query failed", {
        business: !!businessError,
        orders: !!ordersError,
        wallet: !!walletError,
        ledger: !!ledgerError,
        support: !!supportError,
      });
      return reply({ error: "Some customer account information could not be loaded" }, 500);
    }

    const ids = (orders || []).map((o: any) => o.id);
    const { data: payments, error: paymentsError } = ids.length
      ? await admin.from("payment_records")
        .select("order_id,status,method,paid_at")
        .in("order_id", ids)
      : { data: [], error: null };
    if (paymentsError) return reply({ error: "Could not load order payment information" }, 500);

    accounts.push({
      business_id: customer.business_id,
      customer: { id: customer.id, name: customer.name },
      business,
      support_tickets: supportTickets || [],
      orders: (orders || []).map((o: any) => ({
        ...o,
        payments: (payments || []).filter((p: any) => p.order_id === o.id),
      })),
      loyalty: wallet || { points_balance: 0, lifetime_points: 0 },
      ledger: ledger || [],
    });
  }

  return reply({ email: user.email, accounts });
});
