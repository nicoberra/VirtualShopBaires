// Carrito de compras con soporte de variantes
function formatPrecio(n) {
  return "$" + Number(n).toLocaleString("es-AR");
}
// El precio del CRM es el de contado (transferencia o efectivo). Con Mercado Pago es +10 %, redondeado al peso
// hacia arriba. Misma fórmula que el servidor (_precioMP en crm/Codigo.gs), checkout.html, api/feed.js y generar_seo.py.
const RECARGO_MP = 10;
function precioMP(n) {
  const c = Math.round((Number(n) || 0) * 100);
  return c > 0 ? Math.ceil(c * (100 + RECARGO_MP) / 10000) : 0;
}

const Cart = (() => {
  const MAX_QTY = 99;   // el servidor no cobra más de 99 por producto
  // Clave estable por categoría + nombre + variante. Antes era el número de posición del producto en el
  // catálogo, que cambia cuando se agota o se agrega otro: un carrito viejo podía sumar al producto equivocado.
  const clave = (i) => [i.categoria, i.nombre, i.color, i.talle]
    .map(x => String(x || "").trim().toLowerCase()).join("|").replace(/[^0-9a-záéíóúüñ|]+/g, "-");
  function leer() {
    try { const v = JSON.parse(localStorage.getItem("vsb_cart") || "[]"); return Array.isArray(v) ? v : []; }
    catch (e) { return []; }   // un carrito dañado no rompe la página
  }
  // Recalcula las claves y junta repetidos (carritos guardados con la clave vieja)
  function normalizar(lista) {
    const out = [];
    lista.forEach(i => {
      if (!i || !i.nombre) return;
      const k = clave(i), q = Math.min(MAX_QTY, Math.max(1, Math.floor(Number(i.qty) || 1)));
      const prev = out.find(x => x.cartKey === k);
      if (prev) prev.qty = Math.min(MAX_QTY, prev.qty + q);
      else out.push({ ...i, cartKey: k, qty: q });
    });
    return out;
  }
  let items = normalizar(leer());

  // Productos renombrados: los carritos viejos pasan al nombre nuevo (el servidor busca el precio por nombre)
  if (items.length) {
    fetch("/tools/renombres.json", { cache: "no-cache" })
      .then(r => (r.ok ? r.json() : {}))
      .then(ren => {
        let cambio = false;
        items.forEach(i => {
          let n = i.nombre, k = 0;
          while (ren[n] && k++ < 5) n = ren[n];
          if (n !== i.nombre) { i.nombre = n; cambio = true; }
        });
        if (cambio) { items = normalizar(items); save(); }
      })
      .catch(() => {});
  }

  function save() {
    localStorage.setItem("vsb_cart", JSON.stringify(items));
    updateBadge();
    renderCart();
  }

  function updateBadge() {
    const total = items.reduce((s, i) => s + i.qty, 0);
    document.querySelectorAll("#cart-label").forEach(el => {
      el.textContent = total;
    });
  }

  // ¿Sigue a la venta? Solo se decide con el catálogo ya cargado y sin error (si no, se da por disponible).
  // Los productos sin stock no aparecen en el catálogo de la web (MOSTRAR_AGOTADOS = false).
  function disponibleAhora(item) {
    if (typeof PRODUCTOS === "undefined" || !Array.isArray(PRODUCTOS) || PRODUCTOS.length < 10) return true;
    if (typeof CATALOGO_ERROR !== "undefined" && CATALOGO_ERROR) return true;
    const p = PRODUCTOS.find(x => x.nombre === item.nombre && (!item.categoria || x.categoria === item.categoria));
    if (!p || p.agotado) return false;
    if (!p.tieneVariantes || (!item.color && !item.talle)) return true;
    const v = (p.variantes || []).find(v => (v.color || null) === (item.color || null) && (v.talle || null) === (item.talle || null));
    return !v || v.stock !== false;
  }

  function renderCart() {
    const container = document.getElementById("cart-items");
    const totalEl   = document.getElementById("cart-total");
    if (!container) return;
    // Carrito vacío: sin pie de «Total $0 / Finalizar compra»
    const footer = container.closest(".cart-panel")?.querySelector(".cart-footer");
    if (footer) footer.hidden = items.length === 0;

    if (items.length === 0) {
      container.innerHTML = `<div class="cart-empty"><i class="fa-solid fa-cart-shopping" style="font-size:2rem;color:var(--gray-light);"></i><p style="margin-top:10px;font-weight:600;">Tu carrito está vacío</p><p style="font-size:0.82rem;color:var(--gray-light);margin-top:4px;">Agregá productos para empezar.</p><a href="productos.html" style="display:inline-block;margin-top:14px;background:var(--red);color:#fff;padding:10px 20px;border-radius:50px;font-weight:700;font-size:0.85rem;text-decoration:none;">Ver productos →</a></div>`;
      if (totalEl) totalEl.textContent = "$0";
      return;
    }

    // Los datos del carrito vienen del navegador (localStorage): se escapan antes de insertarlos
    const esc = t => String(t == null ? "" : t).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#39;");
    container.innerHTML = items.map(item => {
      const varInfo = [item.color, item.talle].filter(Boolean).join(" / ");
      const varHTML = varInfo ? `<div class="cart-item-variant">${esc(varInfo)}</div>` : "";
      const key = esc(String(item.cartKey).replace(/\\/g, "\\\\").replace(/'/g, "\\'"));
      const imgHTML = item.imagen
        ? `<img src="${esc(typeof fotoSrc === 'function' ? fotoSrc(item.imagen) : item.imagen)}" style="${esc(typeof fotoEstilo === 'function' ? fotoEstilo(item.imagen) : '')}" alt="${esc(item.nombre)}" onerror="typeof fotoRespaldo === 'function' && fotoRespaldo(this)" />`
        : `<i class="fa-solid fa-box-open"></i>`;
      const sinStock = !disponibleAhora(item);
      return `
        <div class="cart-item${sinStock ? ' cart-item-sinstock' : ''}">
          <div class="cart-item-img">${imgHTML}</div>
          <div class="cart-item-info">
            <h4>${esc(item.nombre)}</h4>
            ${varHTML}
            ${sinStock ? '<div class="cart-item-aviso" role="status">Se agotó: quitalo para seguir con la compra</div>' : ''}
            <div class="item-price">${formatPrecio(precioMP(item.precio))} <small class="item-price-contado">· ${formatPrecio(item.precio)} contado</small></div>
            <div class="cart-item-qty">
              <button type="button" class="qty-btn" aria-label="Restar una unidad" onclick="Cart.decQty('${key}')">−</button>
              <span aria-label="Cantidad">${Number(item.qty) || 1}</span>
              <button type="button" class="qty-btn" aria-label="Sumar una unidad" onclick="Cart.incQty('${key}')">+</button>
            </div>
          </div>
          <button type="button" class="remove-item" aria-label="Quitar del carrito" onclick="Cart.remove('${key}')">✕</button>
        </div>`;
    }).join("");

    const total = items.reduce((s, i) => s + i.precio * i.qty, 0);
    const totalMP = items.reduce((s, i) => s + precioMP(i.precio) * i.qty, 0);
    if (totalEl) {
      totalEl.textContent = formatPrecio(totalMP);
      // Debajo del total (con Mercado Pago), el de contado
      const fila = totalEl.closest(".cart-total");
      let c = document.getElementById("cart-total-contado");
      if (fila && !c) {
        fila.insertAdjacentHTML("afterend", '<div class="cart-total-contado" id="cart-total-contado"></div>');
        c = document.getElementById("cart-total-contado");
      }
      if (c) c.innerHTML = items.length ? `Con Mercado Pago · <b>${formatPrecio(total)}</b> por transferencia o efectivo` : "";
    }
  }

  // id: product id | variant: { color, talle } | precio: precio de la variante
  // Otra pestaña cambió el carrito: se toma ese (antes la última pestaña en guardar borraba lo de la otra)
  window.addEventListener("storage", e => {
    if (e.key !== "vsb_cart") return;
    items = normalizar(leer());
    updateBadge();
    renderCart();
  });

  // opciones.sinSumar: «Comprar ahora» no suma otra unidad si el producto ya estaba en el carrito
  function add(id, variant, precio, opciones) {
    const p = PRODUCTOS.find(x => x.id === id);
    if (!p) return;
    if (typeof registrarInteraccion === "function") registrarInteraccion(p, "carrito");

    const color     = variant?.color || null;
    const talle     = variant?.talle || null;
    const cartKey   = clave({ categoria: p.categoria || null, nombre: p.nombre, color, talle });
    const finalPrecio = precio !== undefined ? precio : p.precio;

    const existing = items.find(x => x.cartKey === cartKey);
    if (existing) {
      existing.precio = finalPrecio;   // el precio de hoy, no el de cuando se agregó la primera vez
      existing.id = p.id;
      if (!(opciones && opciones.sinSumar)) existing.qty = Math.min(MAX_QTY, existing.qty + 1);
    } else {
      items.push({
        id:       p.id,
        cartKey,
        nombre:   p.nombre,
        categoria: p.categoria || null,   // el servidor busca el precio real por categoría + nombre + variante
        precio:   finalPrecio,
        imagen:   p.imagen || null,
        color,
        talle,
        qty:      1,
      });
    }
    save();
    if (typeof vsbPixel === "function") vsbPixel("AddToCart", { content_ids: [vsbIdProducto(p.nombre)], contents: [{ id: vsbIdProducto(p.nombre), quantity: 1, item_price: finalPrecio }], content_name: p.nombre, content_type: "product", value: finalPrecio });
    showToast(`✓ ${p.nombre} agregado al carrito`);
  }

  function remove(cartKey) {
    items = items.filter(x => x.cartKey !== cartKey);
    save();
  }

  function incQty(cartKey) {
    const item = items.find(x => x.cartKey === cartKey);
    if (item && item.qty < MAX_QTY) { item.qty++; save(); }
  }

  function decQty(cartKey) {
    const item = items.find(x => x.cartKey === cartKey);
    if (item) {
      item.qty--;
      if (item.qty <= 0) items = items.filter(x => x.cartKey !== cartKey);
      save();
    }
  }

  function getItems() { return items; }

  function getTotal() {
    return items.reduce((s, i) => s + i.precio * i.qty, 0);
  }

  // Actualiza los precios del carrito con el catálogo recién cargado (lo que se va a cobrar)
  function actualizarPrecios(productos) {
    let cambio = false;
    items.forEach(i => {
      const p = (productos || []).find(x => x.nombre === i.nombre && (!i.categoria || x.categoria === i.categoria));
      if (!p || p.agotado) return;
      let nuevo = p.precio;
      if (p.tieneVariantes) {
        const v = (p.variantes || []).find(v => (v.color || null) === (i.color || null) && (v.talle || null) === (i.talle || null));
        nuevo = v ? v.precio : null;
      }
      if (nuevo > 0 && nuevo !== i.precio) { i.precio = nuevo; cambio = true; }
      if (i.id !== p.id) { i.id = p.id; cambio = true; }
    });
    if (cambio) save();
    return cambio;
  }

  function clear() {
    items = [];
    save();
  }

  // Init
  updateBadge();
  renderCart();

  return { add, remove, incQty, decQty, getItems, getTotal, clear, actualizarPrecios, refrescar: renderCart };
})();

// Panel del carrito
function openCart() {
  if (Cart.refrescar) Cart.refrescar();
  document.getElementById("cart-overlay").classList.add("open");
  document.getElementById("cart-panel").classList.add("open");
  document.body.style.overflow = "hidden";
}

function closeCart() {
  document.getElementById("cart-overlay").classList.remove("open");
  document.getElementById("cart-panel").classList.remove("open");
  document.body.style.overflow = "";
}

// Toast
function showToast(msg, type = "success") {
  let toast = document.getElementById("toast");
  if (!toast) {
    toast = document.createElement("div");
    toast.id = "toast";
    document.body.appendChild(toast);
  }
  toast.className = `toast ${type}`;
  toast.innerHTML = `<div class="toast-inner"><div class="toast-app">Virtual Shop Baires</div><div class="toast-msg">${msg}</div></div>`;
  toast.classList.add("show");
  clearTimeout(toast._timer);
  toast._timer = setTimeout(() => toast.classList.remove("show"), 3200);
}
