const CUSTOMER_KEY = "omnibiz-demo-customers-v1";
const ORDER_KEY = "omnibiz-demo-orders-v1";
const form = document.getElementById("customerForm");
const rows = document.getElementById("customerRows");
const count = document.getElementById("customerCount");
const search = document.getElementById("customerSearch");
const details = document.getElementById("customerDetails");
let customers = readList(CUSTOMER_KEY);
let orders = readList(ORDER_KEY);

function readList(key) {
  try { const value = JSON.parse(localStorage.getItem(key) || "[]"); return Array.isArray(value) ? value : []; }
  catch { return []; }
}
function saveCustomers() {
  localStorage.setItem(CUSTOMER_KEY, JSON.stringify(customers));
  renderCustomers();
}
function cell(value) {
  const td = document.createElement("td");
  td.textContent = value || "—";
  return td;
}
function matchingOrders(customer) {
  const email = (customer.email || "").trim().toLowerCase();
  const phone = (customer.phone || "").replace(/\D/g, "");
  return orders.filter((order) => {
    if ((order.customer || "").trim().toLowerCase() === customer.name.trim().toLowerCase()) return true;
    return false;
  });
}
function renderCustomers() {
  const term = search.value.trim().toLowerCase();
  const visible = customers.filter((customer) => [customer.name,customer.phone,customer.email].join(" ").toLowerCase().includes(term));
  count.textContent = customers.length + (customers.length === 1 ? " customer" : " customers");
  rows.replaceChildren();
  if (!visible.length) {
    const tr = document.createElement("tr"); const td = cell(customers.length ? "No matching customers found." : "No customers yet. Add your first customer above.");
    td.colSpan = 5; td.className = "empty-state"; tr.append(td); rows.append(tr); return;
  }
  visible.forEach((customer) => {
    const tr = document.createElement("tr");
    tr.append(cell(customer.name),cell(customer.phone),cell(customer.email),cell(String(matchingOrders(customer).length)));
    const action = document.createElement("td");
    const view = document.createElement("button"); view.type="button"; view.className="text-button"; view.textContent="View";
    view.addEventListener("click", () => showDetails(customer));
    const remove = document.createElement("button"); remove.type="button"; remove.className="remove-button"; remove.textContent="Remove";
    remove.addEventListener("click", () => {
      if (!window.confirm("Remove " + customer.name + " from this browser?")) return;
      customers = customers.filter((item) => item.id !== customer.id); saveCustomers();
      if (details.dataset.customerId === customer.id) details.hidden = true;
    });
    action.append(view,document.createTextNode(" · "),remove); tr.append(action); rows.append(tr);
  });
}
function showDetails(customer) {
  details.hidden = false;
  details.dataset.customerId = customer.id;
  document.getElementById("detailName").textContent = customer.name;
  document.getElementById("detailContact").textContent = [customer.phone,customer.email,customer.notes].filter(Boolean).join(" · ") || "No extra contact details";
  const list = document.getElementById("historyList");
  list.replaceChildren();
  const history = matchingOrders(customer);
  if (!history.length) {
    const p = document.createElement("p"); p.className="empty-state"; p.textContent="No orders recorded for this customer yet."; list.append(p);
  } else {
    history.forEach((order) => {
      const item = document.createElement("div"); item.className="history-item";
      const left = document.createElement("div"); const title = document.createElement("strong"); title.textContent=order.item;
      const sub = document.createElement("small"); sub.textContent=order.reference + " · " + order.status;
      left.append(title,sub);
      const amount = document.createElement("strong"); amount.textContent=new Intl.NumberFormat("en-NG",{style:"currency",currency:"NGN",maximumFractionDigits:2}).format(order.amount);
      item.append(left,amount); list.append(item);
    });
  }
  details.scrollIntoView({behavior:"smooth",block:"start"});
}
form.addEventListener("submit", (event) => {
  event.preventDefault();
  const data = new FormData(form);
  const name = String(data.get("name")).trim();
  const email = String(data.get("email")).trim();
  const phone = String(data.get("phone")).trim();
  const notes = String(data.get("notes")).trim();
  if (!name) return;
  const duplicate = customers.some((c) => c.name.toLowerCase() === name.toLowerCase() && (c.email || "").toLowerCase() === email.toLowerCase());
  if (duplicate) { window.alert("This customer appears to already exist."); return; }
  customers.unshift({id:crypto.randomUUID ? crypto.randomUUID() : String(Date.now()),name,phone,email,notes});
  saveCustomers(); form.reset(); document.getElementById("customerFullName").focus();
});
search.addEventListener("input", renderCustomers);
document.getElementById("closeDetails").addEventListener("click", () => { details.hidden = true; });
renderCustomers();
