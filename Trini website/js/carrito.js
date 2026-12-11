/* Carrito TRINI: guarda solo {id, quantity}. Los precios se leen del catálogo
   para mostrar; el cobro real lo calcula el servidor. */
(() => {
  "use strict";

  const KEY = "triniCart";
  const MAX_QTY = 10;

  const clp = new Intl.NumberFormat("es-CL", {
    style: "currency", currency: "CLP", maximumFractionDigits: 0
  });

  function read() {
    try {
      const raw = JSON.parse(localStorage.getItem(KEY));
      if (!Array.isArray(raw)) return [];
      const merged = new Map();
      for (const item of raw) {
        const id = Number(item && item.id);
        const qty = Number(item && item.quantity);
        if (Number.isInteger(id) && id > 0 && Number.isInteger(qty) && qty > 0) {
          merged.set(id, Math.min(MAX_QTY, (merged.get(id) || 0) + qty));
        }
      }
      return [...merged].map(([id, quantity]) => ({ id, quantity }));
    } catch {
      return [];
    }
  }

  function write(items) {
    try { localStorage.setItem(KEY, JSON.stringify(items)); } catch { /* sin almacenamiento */ }
    updateBadge();
    window.dispatchEvent(new Event("trini:cart"));
  }

  function count() {
    return read().reduce((total, item) => total + item.quantity, 0);
  }

  function updateBadge() {
    const badge = document.getElementById("cart-count");
    if (badge) badge.textContent = count();
  }

  function add(id, qty = 1) {
    const items = read();
    const found = items.find((i) => i.id === Number(id));
    if (found) found.quantity = Math.min(MAX_QTY, found.quantity + qty);
    else items.push({ id: Number(id), quantity: Math.min(MAX_QTY, qty) });
    write(items);
  }

  function setQty(id, qty) {
    const q = Math.max(0, Math.min(MAX_QTY, Number(qty) || 0));
    write(read().map((i) => (i.id === Number(id) ? { ...i, quantity: q } : i)).filter((i) => i.quantity > 0));
  }

  const remove = (id) => setQty(id, 0);
  const clear = () => write([]);

  let catalogPromise;
  function loadCatalog() {
    if (!catalogPromise) {
      catalogPromise = fetch("../data/productos.json")
        .then((r) => { if (!r.ok) throw new Error("catálogo"); return r.json(); });
    }
    return catalogPromise;
  }

  async function lines() {
    const catalog = await loadCatalog();
    const byId = new Map(catalog.map((p) => [Number(p.id), p]));
    const valid = read().filter((i) => byId.has(i.id));
    if (valid.length !== read().length) write(valid); // limpia productos que ya no existen
    return valid.map((i) => {
      const product = byId.get(i.id);
      return { product, quantity: i.quantity, subtotal: product.precio * i.quantity };
    });
  }

  window.addEventListener("storage", updateBadge);
  document.addEventListener("DOMContentLoaded", updateBadge);

  window.TriniCart = {
    MAX_QTY, formatPrice: (n) => clp.format(n),
    get: read, count, add, setQty, remove, clear, loadCatalog, lines, updateBadge
  };
})();
