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
  if (userError || !user?.email || !user.email_confirmed_at) {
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

    if (action === "confirm_delivery") {
      const orderId = String(body.order_id || "");
      if (!/^[0-9a-f-]{36}$/i.test(orderId)) {
        return reply({ error: "Select a valid order." }, 400);
      }
      const { data: matched, error: matchError } = await admin
        .from("customers")
        .select("id,business_id")
        .ilike("email", emailPattern);
      if (matchError) return reply({ error: "Could not verify your customer account" }, 500);
      if (!matched?.length) return reply({ error: "No customer profile matches this email" }, 404);

      const { data: order, error: orderError } = await admin.from("orders")
        .select("id,customer_id,reference,delivery_status,customer_confirmed_at")
        .eq("id", orderId)
        .in("customer_id", matched.map((customer: any) => customer.id))
        .maybeSingle();
      if (orderError || !order) return reply({ error: "This order does not belong to your account" }, 404);
      if (order.customer_confirmed_at) {
        return reply({ confirmed: true, already_confirmed: true, confirmed_at: order.customer_confirmed_at });
      }
      if (order.delivery_status !== "delivered") {
        return reply({ error: "You can confirm receipt only after the seller marks the order delivered." }, 409);
      }

      const { data: confirmedAt, error: confirmError } = await admin.rpc(
        "confirm_order_delivery_by_customer",
        { target_order: order.id, target_customer: order.customer_id },
      );
      if (confirmError) {
        console.error("Customer delivery confirmation failed", { orderId: order.id, error: confirmError.message });
        return reply({ error: "We could not confirm this delivery. Please refresh and try again." }, 409);
      }
      return reply({ confirmed: true, confirmed_at: confirmedAt, reference: order.reference });
    }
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
      .select("id,business_id,customer_id,status,customers!inner(id,email),order_items!inner(id,product_id,item_name)")
      .eq("id", order_id)
      .eq("order_items.id", order_item_id)
      .ilike("customers.email", emailPattern)
      .maybeSingle();
    if (orderError || !order) {
      return reply({ error: "This order does not belong to your account" }, 403);
    }

    if (!["completed", "successful"].includes(String(order.status || "").toLowerCase())) {
      return reply({ error: "You can review this product after confirming that your order was delivered." }, 403);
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

  const groups = new Map<string, any[]>();
  for (const customer of customers) {
    const group = groups.get(customer.business_id) || [];
    group.push(customer);
    groups.set(customer.business_id, group);
  }

  const accounts = [];
  for (const [businessId, group] of groups) {
    const customerIds = group.map((customer: any) => customer.id);
    const [
      { data: business, error: businessError },
      { data: orders, error: ordersError },
      { data: loyaltyRows, error: walletError },
      { data: ledgerRows, error: ledgerError },
      { data: supportTickets, error: supportError },
    ] = await Promise.all([
      admin.from("businesses").select("name,storefront_slug,currency")
        .eq("id", businessId).maybeSingle(),
      admin.from("orders")
        .select("id,reference,status,subtotal,total,delivery_fee,delivery_status,delivered_at,customer_confirmed_at,courier_name,tracking_code,created_at")
        .eq("business_id", businessId)
        .in("customer_id", customerIds)
        .order("created_at", { ascending: false })
        .limit(100),
      admin.from("customer_loyalty_accounts")
        .select("points_balance,lifetime_points")
        .in("customer_id", customerIds),
      admin.from("customer_loyalty_ledger")
        .select("points,reason,created_at")
        .in("customer_id", customerIds)
        .order("created_at", { ascending: false }).limit(50),
      admin.from("support_tickets")
        .select("id,subject,description,status,priority,created_at,updated_at")
        .eq("business_id", businessId)
        .in("customer_id", customerIds)
        .order("updated_at", { ascending: false })
        .limit(50),
    ]);

    if (businessError || ordersError || walletError || ledgerError || supportError) {
      console.error("Customer portal account query failed", {
        business: businessError?.message || null,
        orders: ordersError?.message || null,
        wallet: walletError?.message || null,
        ledger: ledgerError?.message || null,
        support: supportError?.message || null,
      });
      return reply({ error: "Some customer account information could not be loaded" }, 500);
    }

    const orderIds = (orders || []).map((order: any) => order.id);
    const ticketIds = (supportTickets || []).map((ticket: any) => ticket.id);
    const [
      { data: orderItems, error: orderItemsError },
      { data: supportMessages, error: supportMessagesError },
    ] = await Promise.all([
      orderIds.length
        ? admin.from("order_items")
          .select("id,order_id,item_name,quantity,unit_price,product_id")
          .in("order_id", orderIds)
        : Promise.resolve({ data: [], error: null }),
      ticketIds.length
        ? admin.from("support_ticket_messages")
          .select("id,ticket_id,message,sender_type,is_public,created_at")
          .in("ticket_id", ticketIds)
          .eq("is_public", true)
          .order("created_at", { ascending: true })
        : Promise.resolve({ data: [], error: null }),
    ]);
    if (orderItemsError || supportMessagesError) {
      console.error("Customer portal detail query failed", {
        orderItems: orderItemsError?.message || null,
        supportMessages: supportMessagesError?.message || null,
      });
      return reply({ error: "Some order or support details could not be loaded" }, 500);
    }

    const { data: payments, error: paymentsError } = orderIds.length
      ? await admin.from("payment_records")
        .select("order_id,status,method,paid_at")
        .in("order_id", orderIds)
      : { data: [], error: null };
    if (paymentsError) return reply({ error: "Could not load order payment information" }, 500);

    accounts.push({
      business_id: businessId,
      customer: {
        id: group[0].id,
        name: group[0].name,
        customer_profile_count: group.length,
      },
      business,
      support_tickets: (supportTickets || []).map((ticket: any) => ({
        ...ticket,
        support_ticket_messages: (supportMessages || []).filter((message: any) =>
          message.ticket_id === ticket.id),
      })),
      orders: (orders || []).map((order: any) => ({
        ...order,
        order_items: (orderItems || []).filter((item: any) => item.order_id === order.id),
        payments: (payments || []).filter((payment: any) => payment.order_id === order.id),
      })),
      loyalty: {
        points_balance: (loyaltyRows || []).reduce((sum: number, row: any) => sum + Number(row.points_balance || 0), 0),
        lifetime_points: (loyaltyRows || []).reduce((sum: number, row: any) => sum + Number(row.lifetime_points || 0), 0),
      },
      ledger: ledgerRows || [],
    });
  }

  return reply({ email: user.email, accounts });
});
