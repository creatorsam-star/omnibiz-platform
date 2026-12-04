import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "npm:@supabase/supabase-js@2";

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const reply = (body: unknown, status = 200) => new Response(JSON.stringify(body), {
  status, headers: { ...cors, "Content-Type": "application/json" },
});
const cleanEmail = (value: string) => value.replace(/[\\%_]/g, "\\$&").toLowerCase();

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return reply({ error: "Method not allowed" }, 405);
  const url = Deno.env.get("SUPABASE_URL");
  const key = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if (!url || !key) return reply({ error: "Inbox is not configured" }, 503);
  const auth = req.headers.get("Authorization") || "";
  if (!auth.startsWith("Bearer ")) return reply({ error: "Sign in to use your inbox" }, 401);
  const admin = createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });
  const { data: { user }, error: authError } = await admin.auth.getUser(auth.slice(7));
  if (authError || !user?.email || !user.email_confirmed_at) return reply({ error: "Your session is invalid or your email is not confirmed" }, 401);

  let body: Record<string, unknown>;
  try { body = await req.json(); } catch { return reply({ error: "Invalid request" }, 400); }
  const action = String(body.action || "");
  const { data: memberships, error: membershipError } = await admin.from("business_members")
    .select("business_id,role").eq("user_id", user.id);
  if (membershipError) { console.error("Inbox seller membership lookup failed", membershipError); return reply({ error: "Could not verify seller access" }, 500); }
  const businessIds = (memberships || []).map((m: any) => m.business_id);
  const sellerRole = (id: string) => (memberships || []).some((m: any) => m.business_id === id && ["owner","admin","staff","viewer"].includes(m.role));
  const sellerCanWrite = (id: string) => (memberships || []).some((m: any) => m.business_id === id && ["owner","admin","staff"].includes(m.role));

  if (action === "list") {
    const [sellerOrders, customerRows, notifications] = await Promise.all([
      businessIds.length ? admin.from("orders").select("id,reference,business_id,customer_id,status,total,delivery_fee,delivery_status,created_at,customers(name,email),businesses(name),order_items(item_name,quantity,unit_price,products(image_url,image_urls))").in("business_id", businessIds).order("created_at", { ascending: false }).limit(100) : Promise.resolve({ data: [], error: null }),
      admin.from("customers").select("id,business_id").ilike("email", cleanEmail(user.email)),
      admin.from("marketplace_notifications").select("id,business_id,order_id,conversation_id,notification_type,title,body,created_at,read_at").eq("recipient_user_id", user.id).order("created_at", { ascending: false }).limit(100),
    ]);
    if (sellerOrders.error || customerRows.error || notifications.error) return reply({ error: "Could not load inbox" }, 500);
    const customerIds = (customerRows.data || []).map((c: any) => c.id);
    if (customerIds.length) {
      const links = customerIds.map((customer_id: string) => ({ customer_id, user_id: user.id }));
      const linked = await admin.from("marketplace_customer_accounts").upsert(links, { onConflict: "customer_id" });
      if (linked.error) return reply({ error: "Could not link your customer account" }, 500);
    }
    let buyerOrders: any[] = [];
    if (customerIds.length) {
      const r = await admin.from("orders").select("id,reference,business_id,customer_id,status,total,delivery_fee,delivery_status,created_at,customers(name,email),businesses(name),order_items(item_name,quantity,unit_price,products(image_url,image_urls))").in("customer_id", customerIds).order("created_at", { ascending: false }).limit(100);
      if (r.error) return reply({ error: "Could not load your purchases" }, 500);
      buyerOrders = r.data || [];
    }
    const normalizeOrder = (o: any) => ({ ...o, customers: Array.isArray(o.customers) ? (o.customers[0] || null) : o.customers, businesses: Array.isArray(o.businesses) ? (o.businesses[0] || null) : o.businesses, viewer_role: "buyer" });
    const orderMap = new Map<string, any>();
    for (const o of [...(sellerOrders.data || []).map((x: any) => ({ ...normalizeOrder(x), viewer_role: "seller" })), ...buyerOrders.map(normalizeOrder)]) {
      const prev = orderMap.get(o.id);
      orderMap.set(o.id, prev?.viewer_role === "seller" ? prev : o);
    }
    const orders = [...orderMap.values()];
    const { data: conversations, error: conversationError } = await admin.from("marketplace_conversations")
      .select("id,order_id,business_id,buyer_user_id,updated_at").or("buyer_user_id.eq."+user.id+(businessIds.length?",business_id.in.("+businessIds.join(",")+")":"")).order("updated_at", { ascending: false }).limit(100);
    if (conversationError) return reply({ error: "Could not load conversations" }, 500);
    const allowedConversations = (conversations || []).filter((c: any) => c.buyer_user_id === user.id || sellerRole(c.business_id));
    return reply({ orders, conversations: allowedConversations, notifications: notifications.data || [], user_id: user.id });
  }

  if (action === "open_conversation") {
    const orderId = String(body.order_id || "");
    if (!/^[0-9a-f-]{36}$/i.test(orderId)) return reply({ error: "Choose a valid order" }, 400);
    const { data: order, error } = await admin.from("orders").select("id,business_id,customer_id,reference,customers(email)").eq("id", orderId).maybeSingle();
    if (error || !order) return reply({ error: "Order not found" }, 404);
    const isSeller = sellerRole(order.business_id);
    const customerRelation = Array.isArray(order.customers) ? order.customers[0] : order.customers;
    const customerEmail = customerRelation?.email || "";
    const isBuyer = customerEmail && customerEmail.toLowerCase() === user.email.toLowerCase();
    if (!isSeller && !isBuyer) return reply({ error: "You are not a participant in this order" }, 403);
    let buyerUserId = user.id;
    if (isSeller && !isBuyer) {
      const { data: accountLink, error: linkError } = await admin.from("marketplace_customer_accounts").select("user_id").eq("customer_id", order.customer_id).maybeSingle();
      if (linkError) return reply({ error: "Could not verify the buyer's account link" }, 500);
      if (accountLink?.user_id) {
        buyerUserId = accountLink.user_id;
      } else {
        // Resolve an existing account only when Supabase Auth confirms the exact checkout email.
        // Never create or trust an account from an unverified checkout address.
        let verifiedBuyer: any = null;
        for (let page = 1; page <= 20 && !verifiedBuyer; page++) {
          const usersPage = await admin.auth.admin.listUsers({ page, perPage: 1000 });
          if (usersPage.error) {
            console.error("Inbox verified buyer lookup failed", usersPage.error);
            return reply({ error: "Could not verify the buyer's email account" }, 500);
          }
          verifiedBuyer = (usersPage.data.users || []).find((candidate: any) =>
            candidate.email?.toLowerCase() === customerEmail.toLowerCase() && !!candidate.email_confirmed_at
          ) || null;
          if ((usersPage.data.users || []).length < 1000) break;
        }
        if (!verifiedBuyer) return reply({ error: "No OmniBiz account with this verified email was found yet. The buyer can create an account and verify the checkout email; they do not need to sign in before you open the conversation." }, 409);
        buyerUserId = verifiedBuyer.id;
        const savedLink = await admin.from("marketplace_customer_accounts").upsert(
          { customer_id: order.customer_id, user_id: buyerUserId }, { onConflict: "customer_id" }
        );
        if (savedLink.error) return reply({ error: "Could not save the verified buyer link" }, 500);
      }
    }
    const { data: conversation, error: createError } = await admin.from("marketplace_conversations").upsert({
      business_id: order.business_id, order_id: order.id, customer_id: order.customer_id, buyer_user_id: buyerUserId,
    }, { onConflict: "order_id,buyer_user_id", ignoreDuplicates: true }).select("id,order_id,business_id,buyer_user_id").maybeSingle();
    let selected = conversation;
    if (!selected) {
      const existing = await admin.from("marketplace_conversations").select("id,order_id,business_id,buyer_user_id").eq("order_id", order.id).eq("buyer_user_id", buyerUserId).maybeSingle();
      selected = existing.data;
    }
    if (createError && !selected) return reply({ error: "Could not open this conversation" }, 500);
    if (!selected || !(selected.buyer_user_id === user.id || isSeller)) return reply({ error: "Conversation access denied" }, 403);
    const msgs = await admin.from("marketplace_messages").select("id,conversation_id,sender_id,body,attachment_path,created_at,read_at").eq("conversation_id", selected.id).order("created_at", { ascending: true }).limit(200);
    if (msgs.error) return reply({ error: "Could not load messages" }, 500);
    await admin.from("marketplace_messages").update({ read_at: new Date().toISOString() }).eq("conversation_id", selected.id).neq("sender_id", user.id).is("read_at", null);
    return reply({ conversation: selected, messages: msgs.data || [], order });
  }

  if (action === "send_message") {
    const conversationId = String(body.conversation_id || "");
    const message = String(body.message || "").trim();
    const attachmentPath = String(body.attachment_path || "");
    if (!/^[0-9a-f-]{36}$/i.test(conversationId) || message.length < 1 || message.length > 4000) return reply({ error: "Write a message of 1–4,000 characters" }, 400);
    if (attachmentPath && !(attachmentPath.startsWith(conversationId + "/" + user.id + "/") && /\.(jpg|jpeg|png|webp)$/i.test(attachmentPath))) return reply({ error: "Invalid image attachment" }, 400);
    const { data: c } = await admin.from("marketplace_conversations").select("id,business_id,buyer_user_id,order_id").eq("id", conversationId).maybeSingle();
    if (!c || !(c.buyer_user_id === user.id || sellerCanWrite(c.business_id))) return reply({ error: "Conversation not found" }, 404);
    if (attachmentPath) {
      const fileName = attachmentPath.split("/").pop() || "";
      const stored = await admin.storage.from("marketplace-message-attachments").list(conversationId + "/" + user.id, { search: fileName, limit: 10 });
      if (stored.error || !(stored.data || []).some((file: any) => file.name === fileName)) return reply({ error: "Upload the image before sending it" }, 400);
    }
    const { data: sent, error } = await admin.from("marketplace_messages").insert({ conversation_id: c.id, sender_id: user.id, body: message, attachment_path: attachmentPath || null }).select("id,conversation_id,sender_id,body,attachment_path,created_at,read_at").single();
    if (error) return reply({ error: "Message could not be sent" }, 500);
    await admin.from("marketplace_conversations").update({ updated_at: new Date().toISOString() }).eq("id", c.id);
    return reply({ message: sent }, 201);
  }

  if (action === "mark_notification_read") {
    const id = String(body.notification_id || "");
    const { data, error } = await admin.from("marketplace_notifications").update({ read_at: new Date().toISOString() }).eq("id", id).eq("recipient_user_id", user.id).select("id").maybeSingle();
    if (error || !data) return reply({ error: "Notification not found" }, 404);
    return reply({ success: true });
  }
  return reply({ error: "Unknown inbox action" }, 400);
});
