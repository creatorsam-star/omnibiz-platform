const STORAGE_KEY = "omnibiz-demo-products-v1";
const form = document.getElementById("productForm");
const rows = document.getElementById("productRows");
const count = document.getElementById("productCount");
let products = loadProducts();

function loadProducts() {
  try {
    const saved = JSON.parse(localStorage.getItem(STORAGE_KEY) || "[]");
    return Array.isArray(saved) ? saved : [];
  } catch {
    return [];
  }
}

function saveProducts() {
  localStorage.setItem(STORAGE_KEY, JSON.stringify(products));
  renderProducts();
}

function formatNaira(value) {
  return new Intl.NumberFormat("en-NG", { style: "currency", currency: "NGN", maximumFractionDigits: 2 }).format(value);
}

function renderProducts() {
  count.textContent = products.length + (products.length === 1 ? " product" : " products");
  if (!products.length) {
    rows.innerHTML = '<tr><td colspan="4" class="empty-state">No products yet. Add your first product above.</td></tr>';
    return;
  }
  rows.replaceChildren();
  products.forEach((product) => {
    const row = document.createElement("tr");
    const nameCell = document.createElement("td");
    const priceCell = document.createElement("td");
    const stockCell = document.createElement("td");
    const actionCell = document.createElement("td");
    const remove = document.createElement("button");
    nameCell.textContent = product.name;
    priceCell.textContent = formatNaira(product.price);
    stockCell.textContent = product.stock;
    remove.type = "button";
    remove.className = "remove-button";
    remove.textContent = "Remove";
    remove.setAttribute("aria-label", "Remove " + product.name);
    remove.addEventListener("click", () => {
      products = products.filter((item) => item.id !== product.id);
      saveProducts();
    });
    actionCell.append(remove);
    row.append(nameCell, priceCell, stockCell, actionCell);
    rows.append(row);
  });
}

form.addEventListener("submit", (event) => {
  event.preventDefault();
  const data = new FormData(form);
  const name = String(data.get("name")).trim();
  const price = Number(data.get("price"));
  const stock = Number(data.get("stock"));
  if (!name || !Number.isFinite(price) || price < 0 || !Number.isInteger(stock) || stock < 0) return;
  products.unshift({ id: (crypto.randomUUID ? crypto.randomUUID() : String(Date.now())), name, price, stock });
  saveProducts();
  form.reset();
  document.getElementById("productName").focus();
});

document.getElementById("clearProducts").addEventListener("click", () => {
  if (!products.length || !window.confirm("Remove all demo products from this browser?")) return;
  products = [];
  saveProducts();
});

renderProducts();
