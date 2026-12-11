/* Interfaz de carrito, checkout, producto y resultado de pago.
   Todo el contenido dinámico se inserta con textContent (sin innerHTML). */
document.addEventListener("DOMContentLoaded", () => {
  "use strict";

  const cart = window.TriniCart;
  const page = document.body.dataset.page;

  function el(tag, className, text) {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text !== undefined) node.textContent = text;
    return node;
  }

  /* ---------------- CARRITO ---------------- */
  async function renderCart() {
    const list = document.getElementById("cart-list");
    const summary = document.getElementById("cart-summary");
    let lines;
    try {
      lines = await cart.lines();
    } catch {
      list.replaceChildren(el("p", "loading-message", "No pudimos cargar tu carrito. Intenta nuevamente."));
      return;
    }

    if (lines.length === 0) {
      const empty = el("div", "cart-empty");
      empty.append(el("h2", null, "Tu carrito está vacío"), el("p", null, "Aún no has agregado productos."));
      const link = el("a", "shop-button", "Ir a la tienda");
      link.href = "tienda.html";
      empty.append(link);
      list.replaceChildren(empty);
      summary.hidden = true;
      return;
    }

    summary.hidden = false;
    list.replaceChildren(...lines.map(({ product, quantity, subtotal }) => {
      const row = el("article", "cart-item");

      const img = el("img");
      img.src = product.imagen;
      img.alt = product.nombre;

      const info = el("div", "cart-item__info");
      info.append(el("span", "product-category", product.categoria), el("h3", null, product.nombre),
        el("p", "cart-item__unit", cart.formatPrice(product.precio)));

      const qty = el("div", "qty");
      const minus = el("button", null, "−");
      const plus = el("button", null, "+");
      minus.type = plus.type = "button";
      minus.setAttribute("aria-label", `Quitar una unidad de ${product.nombre}`);
      plus.setAttribute("aria-label", `Agregar una unidad de ${product.nombre}`);
      plus.disabled = quantity >= cart.MAX_QTY;
      minus.addEventListener("click", () => { cart.setQty(product.id, quantity - 1); renderCart(); });
      plus.addEventListener("click", () => { cart.setQty(product.id, quantity + 1); renderCart(); });
      qty.append(minus, el("span", null, String(quantity)), plus);

      const side = el("div", "cart-item__side");
      const del = el("button", "link-btn", "Eliminar");
      del.type = "button";
      del.addEventListener("click", () => { cart.remove(product.id); renderCart(); });
      side.append(el("strong", null, cart.formatPrice(subtotal)), del);

      row.append(img, info, qty, side);
      return row;
    }));

    document.getElementById("cart-total").textContent =
      cart.formatPrice(lines.reduce((s, l) => s + l.subtotal, 0));
  }

  /* ---------------- CHECKOUT ---------------- */
  async function initCheckout() {
    const form = document.getElementById("checkout-form");
    const errorBox = document.getElementById("checkout-error");
    const button = document.getElementById("pay-btn");
    const list = document.getElementById("checkout-items");
    const lines = await cart.lines().catch(() => []);

    if (lines.length === 0) { window.location.replace("carrito.html"); return; }

    list.replaceChildren(...lines.map(({ product, quantity, subtotal }) => {
      const li = el("li");
      li.append(el("span", null, `${product.nombre} × ${quantity}`), el("strong", null, cart.formatPrice(subtotal)));
      return li;
    }));
    document.getElementById("checkout-total").textContent =
      cart.formatPrice(lines.reduce((s, l) => s + l.subtotal, 0));

    form.addEventListener("submit", async (event) => {
      event.preventDefault();
      errorBox.textContent = "";
      if (!form.reportValidity()) return;

      const data = new FormData(form);
      button.disabled = true;
      button.textContent = "Conectando con Mercado Pago...";

      try {
        const response = await fetch("/api/checkout", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            items: cart.get().map(({ id, quantity }) => ({ id, quantity })), // sin precios
            website: data.get("website"),
            buyer: {
              name: data.get("name"), email: data.get("email"), phone: data.get("phone"),
              address: data.get("address"), notes: data.get("notes")
            }
          })
        });
        const result = await response.json().catch(() => ({}));
        if (!response.ok) throw new Error(result.error || "No pudimos iniciar el pago.");

        // Solo redirigimos a dominios oficiales de Mercado Pago.
        const url = new URL(result.url);
        const trusted = url.protocol === "https:" &&
          /(^|\.)mercado(pago|libre)\.[a-z.]+$/.test(url.hostname);
        if (!trusted) throw new Error("Respuesta de pago inesperada.");

        sessionStorage.setItem("triniOrder", result.orderId);
        window.location.assign(url.href);
      } catch (error) {
        errorBox.textContent = error.message;
        button.disabled = false;
        button.textContent = "Pagar con Mercado Pago";
      }
    });
  }

  /* ---------------- PRODUCTO ---------------- */
  async function initProduct() {
    const box = document.getElementById("product-detail");
    const id = Number(new URLSearchParams(location.search).get("id"));
    let product;
    try {
      const catalog = await cart.loadCatalog();
      product = catalog.find((p) => Number(p.id) === id);
    } catch { /* se muestra mensaje abajo */ }

    if (!product) {
      box.replaceChildren(el("p", "loading-message", "Producto no encontrado."));
      return;
    }
    document.title = `${product.nombre} | TRINI`;

    const img = el("img");
    img.src = product.imagen;
    img.alt = product.nombre;
    const imageBox = el("div", "product-image");
    imageBox.append(img);

    const info = el("div", "detail-info");
    const add = el("button", "add-cart-btn", "Agregar al carrito");
    add.type = "button";
    add.addEventListener("click", () => {
      cart.add(product.id, 1);
      add.textContent = "¡Agregado!";
      setTimeout(() => { add.textContent = "Agregar al carrito"; }, 1200);
    });
    const goCart = el("a", "details-btn", "Ver carrito");
    goCart.href = "carrito.html";
    const actions = el("div", "product-actions");
    actions.append(add, goCart);

    info.append(el("span", "product-category", product.categoria), el("h1", null, product.nombre),
      el("p", "product-description", product.descripcion),
      el("p", "product-price", cart.formatPrice(product.precio)), actions);
    box.replaceChildren(imageBox, info);
  }

  /* ---------------- RESULTADO DE PAGO ---------------- */
  async function initResult() {
    const title = document.getElementById("result-title");
    const text = document.getElementById("result-text");
    const params = new URLSearchParams(location.search);
    const ref = params.get("external_reference") || sessionStorage.getItem("triniOrder") || "";
    const hint = params.get("collection_status") || params.get("status") || "";

    const messages = {
      paid: ["¡Pago recibido!", "Gracias por tu compra. Te contactaremos pronto para coordinar la entrega."],
      pending: ["Estamos confirmando tu pago", "Esto puede tardar unos minutos. Te avisaremos cuando esté listo."],
      failed: ["No pudimos procesar el pago", "Puedes intentarlo nuevamente. Tu carrito sigue guardado."],
      review: ["Estamos revisando tu pago", "Nos pondremos en contacto contigo a la brevedad."]
    };
    const show = (key) => { [title.textContent, text.textContent] = messages[key]; };

    if (hint === "approved" || hint === "pending" || hint === "in_process") cart.clear();

    const fetchStatus = async () => {
      if (!/^[0-9a-f-]{36}$/i.test(ref)) return null;
      try {
        const r = await fetch(`/api/order/${encodeURIComponent(ref)}`);
        return r.ok ? (await r.json()).status : null;
      } catch { return null; }
    };

    for (let attempt = 0; attempt < 6; attempt++) {
      const status = await fetchStatus();
      if (status === "paid") { cart.clear(); show("paid"); return; }
      if (status === "review") { cart.clear(); show("review"); return; }
      if (status === "rejected" || status === "cancelled") { show("failed"); return; }
      show(hint === "failure" || hint === "rejected" ? "failed" : "pending");
      if (hint === "failure" || hint === "rejected") return;
      await new Promise((resolve) => setTimeout(resolve, 3000));
    }
  }

  if (page === "cart") { renderCart(); window.addEventListener("trini:cart", () => {}); }
  if (page === "checkout") initCheckout();
  if (page === "product") initProduct();
  if (page === "result") initResult();
});
