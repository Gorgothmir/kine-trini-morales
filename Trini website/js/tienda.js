
document.addEventListener("DOMContentLoaded", () => {

  const productGrid = document.getElementById("product-grid");
  const productTotal = document.getElementById("product-total");
  const cartCount = document.getElementById("cart-count");
  const filterButtons = document.querySelectorAll(".filter-btn");

  let products = [];
  let currentCategory = "Todos";

  const formatPrice = TriniCart.formatPrice;
  const updateCartCount = TriniCart.updateBadge;

  function renderProducts(category = "Todos") {

    currentCategory = category;

    const filteredProducts = category === "Todos"
      ? products
      : products.filter(product =>
          category === "Destacados"
            ? product.destacado
            : product.categoria === category
        );

    productTotal.textContent =
      `${filteredProducts.length} productos`;

    productGrid.innerHTML = "";

    if (filteredProducts.length === 0) {
      productGrid.innerHTML =
        '<p class="loading-message">No hay productos disponibles.</p>';
      return;
    }

    filteredProducts.forEach(product => {

      const card = document.createElement("article");
      card.className = "product-card";

      const imageBox = document.createElement("div");
      imageBox.className = "product-image";

      const image = document.createElement("img");
      image.src = product.imagen;
      image.alt = product.nombre;
      image.loading = "lazy";

      imageBox.appendChild(image);

      const info = document.createElement("div");
      info.className = "product-info";

      const categoryLabel = document.createElement("span");
      categoryLabel.className = "product-category";
      categoryLabel.textContent = product.categoria;

      const name = document.createElement("h3");
      name.textContent = product.nombre;

      const description = document.createElement("p");
      description.className = "product-description";
      description.textContent = product.descripcion;

      const price = document.createElement("p");
      price.className = "product-price";
      price.textContent = formatPrice(product.precio);

      const actions = document.createElement("div");
      actions.className = "product-actions";

      const details = document.createElement("a");
      details.className = "details-btn";
      details.href = `producto.html?id=${encodeURIComponent(product.id)}`;
      details.textContent = "Ver producto";

      const addButton = document.createElement("button");
      addButton.className = "add-cart-btn";
      addButton.textContent = "Agregar al carrito";

      addButton.addEventListener("click", () => {
        addToCart(product);
        addButton.textContent = "¡Agregado!";
        updateCartCount();

        setTimeout(() => {
          addButton.textContent = "Agregar al carrito";
        }, 1200);
      });

      actions.append(details, addButton);
      info.append(categoryLabel, name, description, price, actions);
      card.append(imageBox, info);

      productGrid.appendChild(card);
    });
  }

  function addToCart(product) {
    TriniCart.add(product.id, 1);
  }

  filterButtons.forEach(button => {

    button.addEventListener("click", () => {

      filterButtons.forEach(btn =>
        btn.classList.remove("active")
      );

      button.classList.add("active");

      renderProducts(button.dataset.category);
    });

  });

  async function loadProducts() {

    try {

      const response = await fetch("../data/productos.json");

      if (!response.ok) {
        throw new Error("No se pudo cargar el catálogo.");
      }

      products = await response.json();

      renderProducts(currentCategory);

    } catch (error) {

      productGrid.innerHTML =
        '<p class="loading-message">No pudimos cargar los productos. Intenta nuevamente.</p>';

      productTotal.textContent = "Catálogo no disponible";

      console.error(error);

    }

  }

  updateCartCount();
  loadProducts();

});
