(() => {
  const $ = id => document.getElementById(id);
  const cfg = window.OMNIBIZ_SUPABASE_CONFIG || {};
  const base = (cfg.url || "").replace(/\/$/, "");
  const client = window.supabase?.createClient(cfg.url, cfg.anonKey, {
    auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true }
  });
  if (!client) {
    $("portalStatus").textContent = "Account service is not configured.";
    return;
  }

  const money = (n, c = "NGN") => new Intl.NumberFormat("en-NG", {
    style: "currency", currency: c, maximumFractionDigits: 2
  }).format(Number(n) || 0);
  const status = value => $("portalStatus").textContent = value;
  const el = (tag, cls, value) => {
    const node = document.createElement(tag);
    if (cls) node.className = cls;
    if (value !== undefined) node.textContent = value;
    return node;
  };

  async function api(session, payload) {
    const response = await fetch(base + "/functions/v1/customer-portal", {
      method: "POST",
      headers: {
        apikey: cfg.anonKey,
        Authorization: "Bearer " + session.access_token,
        "Content-Type": "application/json"
      },
      body: JSON.stringify(payload)
    });
    const data = await response.json();
    if (!response.ok) throw new Error(data.error || "Request failed");
    return data;
  }

  function addReviewForm(box, order, item, session) {
    const form = el("form", "portal-review");
    const label = el("label", null, "Review " + item.item_name);
    const rating = el("select");
    [["5", "5 — Excellent"], ["4", "4 — Good"], ["3", "3 — Okay"], ["2", "2 — Poor"], ["1", "1 — Very poor"]]
      .forEach(([value, text]) => {
        const option = el("option", null, text);
        option.value = value;
        rating.append(option);
      });
    const comment = el("textarea");
    comment.maxLength = 1200;
    comment.placeholder = "Share your experience (optional)";
    const button = el("button", null, "Submit review");
    button.type = "submit";
    form.append(label, rating, comment, button);
    form.addEventListener("submit", async event => {
      event.preventDefault();
      button.disabled = true;
      try {
        await api(session, {
          order_id: order.id,
          order_item_id: item.id,
          rating: Number(rating.value),
          review_text: comment.value
        });
        form.replaceChildren(el("p", null, "Review submitted for moderation. Thank you!"));
      } catch (error) {
        label.textContent = error.message;
        button.disabled = false;
      }
    });
    box.append(form);
  }

  function addOrderProblemForm(box, account, order, session) {
    const form = el("form", "portal-review");
    form.append(el("strong", null, "Haven't received it or something is wrong?"));
    const category = el("select");
    [
      ["not_received", "I have not received this order"],
      ["missing_items", "Some items are missing"],
      ["wrong_item", "I received the wrong item"],
      ["damaged_item", "The item arrived damaged"],
      ["other", "Other problem"]
    ].forEach(([value, label]) => {
      const option = el("option", null, label);
      option.value = value;
      category.append(option);
    });
    const details = el("textarea");
    details.placeholder = "Explain what happened (at least 10 characters)";
    details.minLength = 10;
    details.maxLength = 5000;
    details.required = true;
    const send = el("button", null, "Report a problem");
    send.type = "submit";
    form.append(category, details, send);
    form.addEventListener("submit", async event => {
      event.preventDefault();
      if (details.value.trim().length < 10) {
        status("Please add at least 10 characters explaining the problem.");
        return;
      }
      send.disabled = true;
      try {
        await api(session, {
          action: "create_support_ticket",
          business_id: account.business_id,
          subject: "Order issue · " + order.reference,
          description: "Order reference: " + order.reference +
            "\nIssue type: " + category.options[category.selectedIndex].text +
            "\nDetails: " + details.value.trim()
        });
        form.replaceChildren(el("p", null,
          "Your report has been sent to the seller's support inbox. Do not confirm receipt unless you have physically received the goods."));
        status("Your order problem report was submitted.");
      } catch (error) {
        status(error.message);
        send.disabled = false;
      }
    });
    box.append(form);
  }

  function addSupportSection(section, account, session) {\n    section.id = "customerInbox";
    const title = el("h3", null, "Customer support");
    const intro = el("p", null, "Ask the business a question or reply to an existing support request.");
    section.append(title, intro);

    const create = el("form", "portal-review");
    create.append(el("strong", null, "Create a support request"));
    const subject = el("input");
    subject.placeholder = "Subject";
    subject.maxLength = 180;
    subject.required = true;
    const description = el("textarea");
    description.placeholder = "Describe how we can help";
    description.maxLength = 5000;
    description.required = true;
    const send = el("button", null, "Send support request");
    send.type = "submit";
    create.append(subject, description, send);
    create.addEventListener("submit", async event => {
      event.preventDefault();
      send.disabled = true;
      try {
        await api(session, {
          action: "create_support_ticket",
          business_id: account.business_id,
          subject: subject.value.trim(),
          description: description.value.trim()
        });
        await load();
        status("Your support request has been sent.");
      } catch (error) {
        status(error.message);
        send.disabled = false;
      }
    });
    section.append(create);

    const tickets = account.support_tickets || [];
    if (!tickets.length) {
      section.append(el("p", null, "You do not have any support requests yet."));
      return;
    }
    for (const ticket of tickets) {
      const card = el("article", "portal-order");
      card.append(
        el("strong", null, ticket.subject),
        el("small", null, ticket.status.replaceAll("_", " ").toUpperCase() +
          " · Updated " + new Date(ticket.updated_at).toLocaleString()),
        el("p", null, ticket.description)
      );
      for (const message of ticket.support_ticket_messages || []) {
        const row = el("div", "portal-review");
        row.append(
          el("strong", null, message.sender_type === "customer" ? "You" : "Business team"),
          el("p", null, message.message),
          el("small", null, new Date(message.created_at).toLocaleString())
        );
        card.append(row);
      }
      const reply = el("form", "portal-review");
      const input = el("textarea");
      input.placeholder = "Write a reply…";
      input.maxLength = 5000;
      input.required = true;
      const button = el("button", null, "Send reply");
      button.type = "submit";
      reply.append(input, button);
      reply.addEventListener("submit", async event => {
        event.preventDefault();
        button.disabled = true;
        try {
          await api(session, {
            action: "reply_support_ticket",
            ticket_id: ticket.id,
            message: input.value.trim()
          });
          await load();
          status("Your reply has been sent.");
        } catch (error) {
          status(error.message);
          button.disabled = false;
        }
      });
      card.append(reply);
      section.append(card);
    }
  }

  async function load() {
    const { data: { session } } = await client.auth.getSession();
    if (!session) {
      $("loginCard").hidden = false;
      $("account").hidden = true;
      return;
    }
    $("loginCard").hidden = true;
    $("account").hidden = false;
    $("accountEmail").textContent = session.user.email || "";
    $("welcome").textContent = "Welcome";
    status("Loading your orders and support requests…");
    try {
      const response = await fetch(base + "/functions/v1/customer-portal", {
        headers: { apikey: cfg.anonKey, Authorization: "Bearer " + session.access_token }
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || "Could not load account");
      const root = $("accounts");
      root.replaceChildren();

      for (const account of data.accounts || []) {
        const section = el("section", "portal-card");
        section.append(el("h2", null, account.business?.name || "Your store"));

        const grid = el("div", "portal-grid");
        for (const [label, value] of [
          ["Available points", account.loyalty?.points_balance],
          ["Lifetime points", account.loyalty?.lifetime_points]
        ]) {
          const box = el("div", "portal-stat");
          box.append(el("span", null, label), el("strong", null, Number(value || 0).toLocaleString()));
          grid.append(box);
        }
        section.append(grid, el("h3", null, "Order history"));

        if (!(account.orders || []).length) section.append(el("p", null, "No orders yet."));
        for (const order of account.orders || []) {
          const box = el("article", "portal-order");
          const received = ["completed", "successful"].includes(String(order.status || "").toLowerCase()) ||
            Boolean(order.customer_confirmed_at);
          const delivery = String(order.delivery_status || "not_required").toLowerCase();
          const deliveryLabel = delivery === "delivered"
            ? (order.customer_confirmed_at ? "Receipt confirmed by you" : "Seller marked delivered — awaiting your confirmation")
            : delivery === "not_required" ? "No delivery required" : "Delivery: " + delivery.replaceAll("_", " ");
          box.append(
            el("strong", null, order.reference + " · " + money(order.total, account.business?.currency || "NGN")),
            el("small", null, new Date(order.created_at).toLocaleString() + " · " +
              order.status.toUpperCase() + " · " + deliveryLabel)
          );
          const payment = (order.payments || [])[0];
          box.append(el("p", null, "Payment: " + String(payment?.status || "unpaid").replaceAll("_", " ").toUpperCase() +
            (payment?.method ? " · " + String(payment.method).replaceAll("_", " ") : "")));
          box.append(el("p", null, "Delivery fee: " + money(order.delivery_fee || 0, account.business?.currency || "NGN")));
          if (order.courier_name) box.append(el("p", null, "Courier: " + order.courier_name));
          if (order.tracking_code) box.append(el("p", null, "Tracking code: " + order.tracking_code));
          if (order.delivered_at) box.append(el("small", null, "Seller marked delivered: " + new Date(order.delivered_at).toLocaleString()));
          if (order.customer_confirmed_at) {
            box.append(el("p", null, "You confirmed receipt: " + new Date(order.customer_confirmed_at).toLocaleString()));
          } else if (delivery === "delivered") {
            box.append(el("p", "portal-review", "Important: the seller's delivery update is not proof that you received the goods. Confirm only after the goods are physically with you."));
            const confirmButton = el("button", null, "I have received my order");
            confirmButton.type = "button";
            confirmButton.addEventListener("click", async () => {
              if (!window.confirm("Confirm that you have physically received all items in this order?")) return;
              confirmButton.disabled = true;
              confirmButton.textContent = "Confirming…";
              try {
                await api(session, { action: "confirm_delivery", order_id: order.id });
                await load();
                status("Receipt confirmed. Thank you.");
              } catch (error) {
                status(error.message);
                confirmButton.disabled = false;
                confirmButton.textContent = "I have received my order";
              }
            });
            box.append(confirmButton);
          } else if (delivery !== "not_required") {
            box.append(el("p", null, "You can confirm receipt here after the seller updates the delivery status to delivered."));
          }
          if (String(order.status || "").toLowerCase() !== "cancelled") addOrderProblemForm(box, account, order, session);
          for (const item of order.order_items || []) {
            box.append(el("p", null, item.item_name + " × " + item.quantity));
            if (received) addReviewForm(box, order, item, session);
          }
          section.append(box);
        }

        addSupportSection(section, account, session);
        root.append(section);
      }
      status(data.accounts?.length ? "" : "No customer profile matches this email yet. Place an order using this email first.");
    } catch (error) {
      status(error.message);
    }
  }

  $("loginForm").addEventListener("submit", async event => {
    event.preventDefault();
    const button = $("loginButton");
    button.disabled = true;
    try {
      const { error } = await client.auth.signInWithOtp({
        email: $("email").value.trim(),
        options: { emailRedirectTo: new URL("customer-portal.html", location.href).toString(), shouldCreateUser: true }
      });
      if (error) throw error;
      $("loginStatus").textContent = "If the email can receive sign-in links, a secure link has been sent. Check your inbox and spam folder.";
    } catch (error) {
      $("loginStatus").textContent = error.message;
    } finally {
      button.disabled = false;
    }
  });

  $("signOut").addEventListener("click", async () => {
    await client.auth.signOut();
    location.reload();
  });
  load();
})();
