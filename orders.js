const STORAGE_KEY = "omnibiz-demo-orders-v1";
const form = document.getElementById("orderForm");
const rows = document.getElementById("orderRows");
const count = document.getElementById("orderCount");
let orders = readOrders();

function readOrders() {
  try {
    const data = JSON.parse(localStorage.getItem(STORAGE_KEY) || "[]");
    return Array.isArray(data) ? data : [];
  } catch { return []; }
}
function saveOrders() {
  localStorage.setItem(STORAGE_KEY, JSON.stringify(orders));
  renderOrders();
}
function naira(amount) {
  return new Intl.NumberFormat("en-NG", {style:"currency",currency:"NGN",maximumFractionDigits:2}).format(amount);
}
function makeCell(value) {
  const cell = document.createElement("td");
  cell.textContent = value;
  return cell;
}
function renderOrders() {
  count.textContent = orders.length + (orders.length === 1 ? " order" : " orders");
  if (!orders.length) {
    rows.innerHTML = '<tr><td colspan="6" class="empty-state">No orders yet. Create your first order above.</td></tr>';
    return;
  }
  rows.replaceChildren();
  orders.forEach((order) => {
    const row = document.createElement("tr");
    row.append(makeCell(order.reference), makeCell(order.customer), makeCell(order.item), makeCell(naira(order.amount)));
    const statusCell = document.createElement("td");
    const select = document.createElement("select");
    select.className = "status-select";
    ["Pending","Processing","Completed","Cancelled"].forEach((status) => {
      const option = document.createElement("option");
      option.value = status; option.textContent = status; option.selected = order.status === status;
      select.append(option);
    });
    select.setAttribute("aria-label", "Status for " + order.reference);
    select.addEventListener("change", () => {
      order.status = select.value;
      saveOrders();
    });
    statusCell.append(select);
    const actionCell = document.createElement("td");
    const remove = document.createElement("button");
    remove.type = "button"; remove.className = "remove-button"; remove.textContent = "Remove";
    remove.addEventListener("click", () => {
      orders = orders.filter((entry) => entry.id !== order.id);
      saveOrders();
    });
    actionCell.append(remove);
    row.append(statusCell, actionCell);
    rows.append(row);
  });
}
form.addEventListener("submit", (event) => {
  event.preventDefault();
  const data = new FormData(form);
  const customer = String(data.get("customer")).trim();
  const item = String(data.get("item")).trim();
  const amount = Number(data.get("amount"));
  const status = String(data.get("status"));
  if (!customer || !item || !Number.isFinite(amount) || amount < 0) return;
  const id = crypto.randomUUID ? crypto.randomUUID() : String(Date.now());
  orders.unshift({id, reference:"ORD-" + Date.now().toString().slice(-7), customer, item, amount, status});
  saveOrders();
  form.reset();
  document.getElementById("customerName").focus();
});
document.getElementById("clearOrders").addEventListener("click", () => {
  if (!orders.length || !window.confirm("Remove all demo orders from this browser?")) return;
  orders = [];
  saveOrders();
});
renderOrders();
