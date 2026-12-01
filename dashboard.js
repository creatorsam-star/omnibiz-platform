(() => {
  const KEYS = {
    products: "omnibiz-demo-products-v1",
    orders: "omnibiz-demo-orders-v1",
    customers: "omnibiz-demo-customers-v1",
    payments: "omnibiz-payment-records-v1"
  };
  function read(key) {
    try {
      const value = JSON.parse(localStorage.getItem(key) || "[]");
      return Array.isArray(value) ? value : [];
    } catch { return []; }
  }
  const money = value => new Intl.NumberFormat("en-NG", {
    style: "currency", currency: "NGN", maximumFractionDigits: 2
  }).format(Number(value) || 0);
  const products = read(KEYS.products);
  const orders = read(KEYS.orders);
  const customers = read(KEYS.customers);
  const payments = read(KEYS.payments);
  const totalUnits = products.reduce((sum, item) => sum + (Number(item.stock) || 0), 0);
  const pending = orders.filter(order => ["Pending", "Processing"].includes(order.status)).length;
  const paymentTotal = payments.reduce((sum, item) => sum + (Number(item.amount) || 0), 0);

  document.getElementById("totalProducts").textContent = products.length;
  document.getElementById("stockSummary").textContent = totalUnits + " units in stock";
  document.getElementById("totalOrders").textContent = orders.length;
  document.getElementById("pendingOrders").textContent = pending + " pending or processing";
  document.getElementById("totalCustomers").textContent = customers.length;
  document.getElementById("totalPayments").textContent = money(paymentTotal);
  document.getElementById("paymentCount").textContent = payments.length + " records · manual tracking";

  const orderBody = document.getElementById("recentOrders");
  orderBody.replaceChildren();
  if (!orders.length) {
    const row = document.createElement("tr");
    const cell = document.createElement("td");
    cell.colSpan = 4; cell.className = "empty-state"; cell.textContent = "No orders recorded yet.";
    row.append(cell); orderBody.append(row);
  } else {
    orders.slice(0, 6).forEach(order => {
      const row = document.createElement("tr");
      [order.reference || "—", order.customer || "—", money(order.amount), order.status || "—"].forEach(value => {
        const cell = document.createElement("td"); cell.textContent = value; row.append(cell);
      });
      orderBody.append(row);
    });
  }

  const lowStock = document.getElementById("lowStock");
  lowStock.replaceChildren();
  const lowItems = products.filter(item => Number(item.stock) <= 5).sort((a,b) => Number(a.stock)-Number(b.stock)).slice(0, 8);
  if (!lowItems.length) {
    const item = document.createElement("li");
    item.className = "empty-state";
    item.textContent = products.length ? "No low-stock products (threshold: 5 units)." : "No products recorded yet.";
    lowStock.append(item);
  } else {
    lowItems.forEach(product => {
      const item = document.createElement("li");
      const name = document.createElement("span"); name.textContent = product.name || "Unnamed product";
      const stock = document.createElement("strong"); stock.className = "stock-warning";
      stock.textContent = (Number(product.stock) || 0) + " left";
      item.append(name, stock); lowStock.append(item);
    });
  }
})();