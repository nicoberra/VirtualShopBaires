const selectedVariants = {};
const WA_NUMBER = "5491149457266";

// Encuadre de fotos elegido en el CRM: viaja en la URL como "#vsb=x,y,zoom"
// (el navegador ignora lo que va después de #). Sin encuadre: la foto entera, sin recortes.
// Foto recién subida desde el CRM: la tienda tarda 1-2 min en publicarla. Ya no se muestra desde GitHub
// (el repositorio es privado): si todavía no está, fotoRespaldo la vuelve a pedir sola.
function fotoSrc(url) { return String(url || "").split("#")[0]; }
// Si una foto de la tienda falla igual (p. ej. quedó guardado el "no encontrado"), se prueba la de GitHub
// Tarjetas y grillas: miniatura WebP de 600 px (si no existe, vercel.json devuelve la original)
function fotoChica(url) { return fotoSrc(typeof urlMiniatura === "function" ? urlMiniatura(url) : url); }
// Si una foto de la tienda falla (recién subida y todavía sin publicar), se reintenta la misma dirección
// sin caché cada 20 s, hasta 4 veces (cubre los 1-2 min que tarda en publicarse).
function fotoRespaldo(img) {
  const m = /^(https:\/\/virtualshopbaires\.com\.ar\/img\/[^?#]+)/.exec(img.getAttribute("src") || "");
  const n = +(img.dataset.reintentos || 0);
  if (!m || n >= 4) return false;
  img.dataset.reintentos = n + 1;
  setTimeout(() => { img.src = m[1] + "?r=" + Date.now(); }, 20000);
  return true;
}
function fotoEstilo(url) {
  const m = /#vsb=(\d+(?:\.\d+)?),(\d+(?:\.\d+)?),(\d+(?:\.\d+)?)/.exec(String(url || ""));
  if (!m) return "";
  const x = Math.min(100, +m[1]), y = Math.min(100, +m[2]), z = Math.min(4, Math.max(1, +m[3]));
  return `object-fit:cover;object-position:${x}% ${y}%;transform:scale(${z});transform-origin:${x}% ${y}%;`;
}
// Fotos con fondo (escena, pileta, pasto): llenan todo el cuadrado de la tarjeta. Las de fondo blanco o
// transparente se ven enteras. Solo se revisan las fotos que no son cuadradas (las cuadradas ya llenan).
const _fotoLlena = new Map();
function _evaluarFoto(img) {
  if (img.style.objectFit) return;                       // encuadre elegido a mano en el CRM
  const w = img.naturalWidth, h = img.naturalHeight;
  img.classList.remove("foto-llena");
  if (!w || !h || Math.abs(w / h - 1) < 0.03) return;
  const url = img.currentSrc || img.src;
  if (_fotoLlena.has(url)) { img.classList.toggle("foto-llena", _fotoLlena.get(url)); return; }
  const t = new Image();
  t.crossOrigin = "anonymous";
  t.onload = () => {
    let llena = false;
    try {
      const N = 32, c = document.createElement("canvas"); c.width = c.height = N;
      const x = c.getContext("2d", { willReadFrequently: true }); x.drawImage(t, 0, 0, N, N);
      const d = x.getImageData(0, 0, N, N).data; let n = 0, claro = 0;
      for (let i = 0; i < N; i++) for (const [px, py] of [[i, 0], [i, N - 1], [0, i], [N - 1, i]]) {
        const k = (py * N + px) * 4; n++;
        if (d[k + 3] < 20 || (d[k] > 232 && d[k + 1] > 232 && d[k + 2] > 232)) claro++;
      }
      llena = claro / n < 0.5;
    } catch (e) {}
    _fotoLlena.set(url, llena);
    if ((img.currentSrc || img.src) === url) img.classList.toggle("foto-llena", llena);
  };
  t.src = url;
}
document.addEventListener("load", (e) => {
  const t = e.target;
  // Tarjetas del catálogo y ventana del producto
  const caja = t && t.tagName === "IMG" && t.closest ? t.closest(".product-img, .modal-img") : null;
  if (caja) {
    if (caja.classList.contains("product-img")) _evaluarFoto(t);
    // Regla del dueño: nunca franjas blancas. Lo que la foto no llena se cubre con la misma foto desenfocada.
    caja.style.setProperty("--foto-fondo", `url("${(t.currentSrc || t.src).replace(/"/g, "%22")}")`);
    caja.classList.add("con-fondo");
    // Foto vertical (9:16): en la ventana del producto llena todo el espacio, sin bandas
    if (caja.classList.contains("modal-img")) caja.classList.toggle("foto-vertical", t.naturalHeight / (t.naturalWidth || 1) >= 1.5);
  }
}, true);
function ponerFoto(imgEl, url) { imgEl.src = fotoSrc(url); imgEl.style.cssText = fotoEstilo(url); }

// Interés de los clientes para ordenar por popularidad: ver la ficha, agregar al carrito,
// marcar favorito. Una vez por producto y tipo en cada visita; sin datos personales.
function registrarInteraccion(p, tipo) {
  try {
    if (!p || typeof SUPABASE_URL === "undefined") return;
    const k = "vsb_int_" + tipo + "_" + favClave(p);
    if (sessionStorage.getItem(k)) return;
    sessionStorage.setItem(k, "1");
    fetch(SUPABASE_URL + "/rest/v1/interacciones", {
      method: "POST", keepalive: true,
      headers: { apikey: SUPABASE_PUB, "Content-Type": "application/json", Prefer: "return=minimal" },
      body: JSON.stringify({ categoria: String(p.categoria || "").slice(0, 80), nombre: String(p.nombre || "").slice(0, 200), tipo })
    }).catch(() => {});
  } catch (e) {}
}

function getFavoritos() { try { return JSON.parse(localStorage.getItem("vsb_favoritos") || "[]"); } catch (e) { return []; } }
// Clave estable (categoría + nombre): el id numérico cambia cuando cambia el catálogo.
// Los favoritos viejos guardados con id se siguen reconociendo.
function favClave(p) { return (String(p.categoria || "") + "|" + String(p.nombre || "")).toLowerCase().trim(); }
function esFavorito(p, favs) { favs = favs || getFavoritos(); return favs.includes(favClave(p)) || favs.includes(p.id); }
function isFavorito(id) { const p = PRODUCTOS.find(x => x.id === id); return !!p && esFavorito(p); }
function toggleFavorito(id, btn) {
  const p = PRODUCTOS.find(x => x.id === id);
  if (!p) return;
  const clave = favClave(p);
  let favs = getFavoritos();
  const ya = esFavorito(p, favs);
  favs = favs.filter(f => f !== clave && f !== id);
  if (!ya) {
    favs.push(clave);
    registrarInteraccion(p, "favorito");
    btn.classList.add("fav-active");
    btn.innerHTML = '<i class="fa-solid fa-heart"></i>';
    btn.title = "Quitar de favoritos";
    btn.setAttribute("aria-label", "Quitar de favoritos"); btn.setAttribute("aria-pressed", "true");
    showToast("❤️ Guardado en favoritos");
  } else {
    btn.classList.remove("fav-active");
    btn.innerHTML = '<i class="fa-regular fa-heart"></i>';
    btn.title = "Guardar en favoritos";
    btn.setAttribute("aria-label", "Guardar en favoritos"); btn.setAttribute("aria-pressed", "false");
    showToast("Quitado de favoritos");
  }
  localStorage.setItem("vsb_favoritos", JSON.stringify(favs));
  if (typeof vsbActividadCambio === "function") vsbActividadCambio(true);
}

function formatPrecio(n) {
  return "$" + n.toLocaleString("es-AR");
}
// El precio cargado en el CRM es el de contado (transferencia o efectivo). La tienda publica el precio con
// Mercado Pago: contado +10 %, redondeado al peso hacia arriba (misma fórmula que js/cart.js y el servidor).
const RECARGO_MP_PCT = 10;
function vsbPrecioMP(n) {
  const c = Math.round((Number(n) || 0) * 100);
  return c > 0 ? Math.ceil(c * (100 + RECARGO_MP_PCT) / 10000) : 0;
}
function formatPrecioMP(n) { return formatPrecio(vsbPrecioMP(n)); }

function getProductUrl(pid) {
  const url = new URL(window.location.href);
  url.pathname = url.pathname.replace(/[^/]*$/, '') + 'productos.html';
  url.search = '?id=' + pid;
  url.hash = '';
  return url.toString();
}

function getWAText(nombre, color, talle, precio, pid) {
  let msg = `Hola! 👋 Quiero consultar sobre *${nombre}*`;
  if (color) msg += ` · Color: ${color}`;
  if (talle) msg += ` · Talle: ${talle}`;
  if (precio) msg += `\n💰 Precio: ${formatPrecioMP(precio)} con Mercado Pago · ${formatPrecio(precio)} por transferencia o efectivo`;
  if (pid) msg += `\n🔗 ${getProductUrl(pid)}`;
  msg += `\n\n¿Tienen stock disponible?`;
  return encodeURIComponent(msg);
}

const MAX_BOTONES_VARIANTE = 8;

function escAttrVar(s) {
  return String(s).replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

// Con muchas opciones se usa un desplegable en vez de botones
function variantSelectHTML(pid, type, valores, actual) {
  return `<select class="variant-select" data-type="${type}" aria-label="Elegí ${type}"
            onclick="event.stopPropagation()"
            onchange="event.stopPropagation(); selectVariantSelect(${pid},'${type}',this.value)">
      <option value="">Elegí una opción (${valores.length})</option>
      ${valores.map(v => `<option value="${escAttrVar(v)}"${actual === v ? ' selected' : ''}>${escAttrVar(v)}</option>`).join('')}
    </select>`;
}

function selectVariantSelect(pid, type, value) {
  if (!selectedVariants[pid]) selectedVariants[pid] = {};
  selectedVariants[pid][type] = value || null;
  document.querySelectorAll(`.product-card[data-id="${pid}"] .variant-select[data-type="${type}"], #product-modal .variant-select[data-type="${type}"]`)
    .forEach(s => { s.value = value || ''; });
  updateVariantState(pid);
  const modal = document.getElementById('product-modal');
  if (modal && modal.classList.contains('open')) updateModalVariantState(pid);
}

// Fotos que muestra el detalle: las de la variante elegida (si tiene varias propias) o las del producto
function _fotosDetalle(p) {
  const sel = selectedVariants[p.id] || {};
  const v = (sel.color && p.variantes) ? p.variantes.find(x => x.color === sel.color && x.imagenes && x.imagenes.length > 1) : null;
  if (v) return v.imagenes;
  return (p.imagenes && p.imagenes.length) ? p.imagenes : (p.imagen ? [p.imagen] : []);
}

function _galeriaModalHTML(p, imgs) {
  return imgs.length
    ? `<img src="${fotoSrc(imgs[0])}" alt="${p.nombre}" id="modal-img-main" onerror="fotoRespaldo(this)" />
       ${imgs.length > 1 ? `
         <button type="button" class="modal-img-prev" aria-label="Foto anterior" onclick="modalGaleria(${p.id},-1)"><i class="fa-solid fa-chevron-left" aria-hidden="true"></i></button>
         <button type="button" class="modal-img-next" aria-label="Foto siguiente" onclick="modalGaleria(${p.id},1)"><i class="fa-solid fa-chevron-right" aria-hidden="true"></i></button>
         <div class="modal-img-dots" id="modal-img-dots">
           ${imgs.map((_,i) => `<button type="button" class="modal-dot${i===0?' active':''}" aria-label="Ver foto ${i+1} de ${imgs.length}" onclick="modalGaleriaGo(${p.id},${i})"></button>`).join('')}
         </div>` : ''}
       `
    : `<i class="fa-solid fa-box-open" style="font-size:5rem; color:var(--red);" id="modal-img-main"></i>`;
}

// Muestra la foto de la variante elegida (si tiene imagen propia); con varias, el detalle pasa a mostrar las suyas
function mostrarImagenVariante(pid) {
  const p = PRODUCTOS.find(x => x.id === pid);
  const sel = selectedVariants[pid] || {};
  if (!p || !p.tieneVariantes || !sel.color) return;
  const v = p.variantes.find(x => x.color === sel.color && (x.imagen || (x.imagenes && x.imagenes.length)));
  if (!v) return;
  const principal = (v.imagenes && v.imagenes[0]) || v.imagen;
  const cardImg = document.querySelector(`.product-card[data-id="${pid}"] .product-img img`);
  if (cardImg) ponerFoto(cardImg, principal);
  const modal = document.getElementById('product-modal');
  const cont = modal && modal.classList.contains('open') ? modal.querySelector('.modal-img') : null;
  if (cont && v.imagenes && v.imagenes.length > 1) {
    const badge = cont.querySelector('.badge-offer, .badge-new');
    _galeriaIdx = 0;
    cont.innerHTML = _galeriaModalHTML(p, v.imagenes);
    if (badge) cont.appendChild(badge);
    return;
  }
  const modalImg = document.getElementById('modal-img-main');
  if (modalImg && modalImg.tagName === 'IMG') modalImg.src = fotoSrc(principal);
}

function isVariantComplete(pid) {
  const p = PRODUCTOS.find(x => x.id === pid);
  if (!p || !p.tieneVariantes) return true;
  const sel = selectedVariants[pid] || {};
  if (p.colores.length > 0 && !sel.color) return false;
  if (p.talles.length  > 0 && !sel.talle) return false;
  return true;
}

// ─── ESTADO DE COMPRA (uno solo para tarjeta, detalle y "Comprar ahora") ────
// listo: se puede comprar · elegir: falta color/talle · sinstock: no hay disponibilidad real
const _COLORES = /^(azul|rojo|roja|verde|negro|negra|blanco|blanca|gris|amarillo|amarilla|naranja|rosa|rosado|violeta|lila|celeste|marr[oó]n|beige|dorado|plateado|bord[oó]|turquesa|fucsia|multicolor(es)?|transparente|crema|natural|nude|coral|menta|[uú]nico|surtido|varios)\b/i;
// Texto del botón de la tarjeta cuando falta elegir: «Elegir color», «Elegir modelo», «Elegir talle»…
function textoElegir(p) {
  if (!p) return "Elegir opción";
  if ((p.colores || []).length > 1) return "Elegir " + etiquetaVariante(p).toLowerCase();
  if ((p.talles || []).length > 1) return "Elegir talle";
  return "Elegir opción";
}

function etiquetaVariante(p) {
  if (p.categoria === "Autos a escala") return "Modelo";
  const vals = (p.colores || []).filter(Boolean);
  return vals.length && vals.every(v => _COLORES.test(String(v).trim())) ? "Color" : "Opción";
}

// Descripción legible: "a - b - c" se muestra como lista; el texto no cambia
function _escHTML(t) { return String(t).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;"); }
let _descN = 0;
// Garantía legal (Ley 24.240): una línea «Garantía: sin garantía / 30 días…» de un producto nuevo se muestra corregida.
const _GARANTIA_LEGAL = "Garantía: 6 meses de garantía legal por fallas de fabricación (o la del fabricante si es mayor).";
function corregirGarantia(t) {
  return String(t || "").split("\n").map(l => /^\s*Garant[ií]a\s*:/i.test(l) && !/6 meses/i.test(l) &&
    /sin garant|\b(1|un) mes\b|\b\d{1,3} d[ií]as\b|no la brinda|no da garant|no tiene garant/i.test(l) ? _GARANTIA_LEGAL : l).join("\n");
}
function descripcionHTML(texto) {
  const t = corregirGarantia(texto).trim();
  if (!t) return "";
  let cuerpo;
  if (/^- /m.test(t) && /\n/.test(t)) {
    // Formato nuevo: bloques separados por línea en blanco; "Título:" y listas con "- "
    cuerpo = t.split(/\n{2,}/).map(bloque => {
      const lineas = bloque.split("\n").map(x => x.trim()).filter(Boolean);
      let html = "", items = [];
      const cerrar = () => { if (items.length) { html += `<ul>${items.map(x => `<li>${_escHTML(x)}</li>`).join("")}</ul>`; items = []; } };
      lineas.forEach(l => {
        if (l.startsWith("- ")) items.push(l.slice(2));
        else if (/^[^.]{2,40}:$/.test(l)) { cerrar(); html += `<p class="desc-tit">${_escHTML(l)}</p>`; }
        else if (/^Garantía:/i.test(l)) { cerrar(); html += `<p class="desc-garantia">${_escHTML(l)}</p>`; }
        else { cerrar(); html += `<p>${_escHTML(l)}</p>`; }
      });
      cerrar();
      return html;
    }).join("");
  } else {
    const partes = t.split(/\s+-\s+/).map(x => x.trim()).filter(Boolean);
    cuerpo = (partes.length >= 3 && partes.every(x => x.length < 160))
      ? `<p>${_escHTML(partes[0])}</p><ul>${partes.slice(1).map(x => `<li>${_escHTML(x)}</li>`).join("")}</ul>`
      : t.split(/\n{2,}/).map(x => `<p>${_escHTML(x).replace(/\n/g, "<br>")}</p>`).join("");
  }
  const larga = t.length > 360;
  // id único por ficha: en inflables hay varias fichas a la vez y el botón abría la descripción de otra
  const idDesc = "modal-desc-" + (++_descN);
  return `<div class="modal-desc${larga ? " modal-desc-corta" : ""}" id="${idDesc}">${cuerpo}</div>` +
    (larga ? `<button type="button" class="modal-desc-mas" aria-controls="${idDesc}" aria-expanded="false"
               onclick="const d=document.getElementById('${idDesc}');const a=d.classList.toggle('modal-desc-corta');this.setAttribute('aria-expanded',String(!a));this.textContent=a?'Ver descripción completa':'Ver menos'">Ver descripción completa</button>` : "");
}

// Precio de contado (transferencia o efectivo) = el del CRM. Se deja precioTransferencia() porque la usan otras páginas.
function precioTransferencia(precio) { return Number(precio) || 0; }
function formatPrecioExacto(n) {
  const x = Number(n), dec = Math.round(x * 100) % 100 !== 0;
  return "$" + x.toLocaleString("es-AR", { minimumFractionDigits: dec ? 2 : 0, maximumFractionDigits: 2 });
}
// Garantías de compra en la ficha: mismos datos que faq.html (envíos, pagos, cambios). Si cambian ahí, cambiar acá.
const BENEFICIOS_HTML = `<ul class="beneficios" aria-label="Envío, pagos y cambios">
  <li><i class="fa-solid fa-truck-fast" aria-hidden="true"></i><span><b>Envío a todo el país</b>AMBA en 24 a 48 h hábiles · Interior en 3 a 7 días hábiles · <a href="faq.html#envios" style="color:var(--red,#CC1212);font-weight:700;white-space:nowrap;">Ver costo por zona</a></span></li>
  <li><i class="fa-solid fa-credit-card" aria-hidden="true"></i><span><b>Pagá como prefieras</b>Mercado Pago con tarjeta o en cuotas · Precio de contado por transferencia o efectivo</span></li>
  <li><i class="fa-solid fa-rotate-left" aria-hidden="true"></i><span><b>Garantía y devoluciones</b>6 meses de garantía · 10 días para arrepentirte</span></li>
  <li><i class="fa-brands fa-whatsapp" aria-hidden="true"></i><span><b>Te asesoramos por WhatsApp</b>Antes y después de tu compra</span></li>
</ul>`;
function htmlTransfer(precio) {
  return `<div class="precio-transfer"><span class="precio-mp-txt">con Mercado Pago</span> · <strong>${formatPrecio(Number(precio) || 0)}</strong> por transferencia o efectivo</div>`;
}
// Cambia el precio y su línea de transferencia juntos (tarjeta o detalle)
function ponerPrecio(el, precio) {
  if (!el) return;
  el.textContent = formatPrecioMP(precio);
  const caja = el.closest('.product-info, .modal-info');
  const t = caja && caja.querySelector('.precio-transfer');
  if (t) t.outerHTML = htmlTransfer(precio);
}

function nombreVisible(p) {
  return String(p.nombre || "").replace(/\s*\[[^\]]*\]\s*/g, " ").replace(/\s{2,}/g, " ").trim();
}
function _escAttr(s) { return String(s).replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/</g, "&lt;"); }

// Botón principal de la tarjeta: si falta elegir opción, abre el detalle (nunca queda "mudo")
function accionTarjeta(pid) {
  const e = estadoCompra(pid);
  if (e.estado === "elegir") return openProductModal(pid);
  if (e.estado === "listo") return addToCartWithVariant(pid);
}

function varianteElegida(p) {
  const sel = selectedVariants[p.id] || {};
  return p.variantes.find(v => (!p.colores.length || v.color === sel.color) && (!p.talles.length || v.talle === sel.talle)) || null;
}
function estadoCompra(pid) {
  const p = PRODUCTOS.find(x => x.id === pid);
  if (!p) return { estado: "sinstock" };
  if (!p.tieneVariantes) return { estado: p.disponible === false ? "sinstock" : "listo" };
  if (!p.variantes.some(v => v.stock)) return { estado: "sinstock" };       // ninguna opción disponible
  if (!isVariantComplete(pid)) {
    const falta = [p.colores.length > 1 ? "una opción" : "", p.talles.length > 1 ? "el talle" : ""].filter(Boolean).join(" y ");
    return { estado: "elegir", falta };
  }
  const v = varianteElegida(p);
  return (v && v.stock) ? { estado: "listo", variante: v } : { estado: "sinstock", variante: v, opcion: true };
}
// Sin stock (todo el producto, no una opción): botón para preguntar por WhatsApp cuándo vuelve a entrar
function hayStock(p) { return estadoCompra(p.id).estado !== "sinstock"; }
function _waAvisame(p) {
  return "https://wa.me/5491149457266?text=" + encodeURIComponent(`Hola! Quería saber cuándo vuelve a entrar: ${p.nombre} (${p.categoria})`);
}
function precioUltimoHTML(p) {
  return p.ultimoPrecio ? `<span class="precio-ultimo">Último precio: ${formatPrecioMP(p.ultimoPrecio)}</span>` : "";
}
function btnAvisameHTML(p) {
  return `<button type="button" class="btn-avisame" onclick="event.stopPropagation();abrirAvisoStock(${p.id})"><i class="fa-regular fa-bell" aria-hidden="true"></i> Avisame cuándo entra</button>`;
}
// Formulario "Te avisamos cuando vuelva": se guarda en el sistema; cuando vuelve el stock llega un email
// (si lo dejó) y en el CRM aparece para avisarle por WhatsApp. Si no se puede guardar, ofrece WhatsApp.
function abrirAvisoStock(pid) {
  const p = PRODUCTOS.find(x => x.id === pid);
  if (!p) return;
  let dlg = document.getElementById("aviso-stock");
  if (!dlg) {
    dlg = document.createElement("dialog");
    dlg.id = "aviso-stock"; dlg.className = "aviso-stock";
    document.body.appendChild(dlg);
    dlg.addEventListener("click", e => { if (e.target === dlg) dlg.close(); });
  }
  let prev = {};
  try { prev = JSON.parse(localStorage.getItem("vsb_aviso_datos") || "{}"); const u = JSON.parse(localStorage.getItem("vsb_user") || "null"); if (u) { prev.nombre = prev.nombre || u.nombre; prev.email = prev.email || u.email; } } catch (e) {}
  dlg.innerHTML = `
    <form method="dialog" class="aviso-form" novalidate>
      <button type="button" class="aviso-cerrar" aria-label="Cerrar" onclick="this.closest('dialog').close()">&times;</button>
      <div class="aviso-ico" aria-hidden="true"><i class="fa-regular fa-bell"></i></div>
      <h3>Te avisamos cuando vuelva</h3>
      <p class="aviso-prod">${_escAttr(nombreVisible(p))}</p>
      <label>Nombre<input name="nombre" autocomplete="given-name" required value="${_escAttr(prev.nombre || "")}"></label>
      <label>WhatsApp<input name="whatsapp" type="tel" inputmode="tel" autocomplete="tel" placeholder="11 2345 6789" required value="${_escAttr(prev.whatsapp || "")}"></label>
      <label>Email <small>(opcional: te mandamos un único aviso cuando vuelva este producto)</small><input name="email" type="email" inputmode="email" autocomplete="email" value="${_escAttr(prev.email || "")}"></label>
      <label class="aviso-ofertas"><input type="checkbox" name="ofertas"> <span>Además, quiero recibir ofertas e ingresos por email</span></label>
      <input name="vsb_hp_campo" tabindex="-1" autocomplete="new-password" data-lpignore="true" data-1p-ignore class="aviso-trampa" aria-hidden="true">
      <p class="aviso-error" role="alert" hidden></p>
      <button type="submit" class="aviso-enviar">Avisame</button>
    </form>`;
  const form = dlg.querySelector("form"), err = dlg.querySelector(".aviso-error"), btn = dlg.querySelector(".aviso-enviar");
  form.addEventListener("submit", async (e) => {
    e.preventDefault();
    const d = Object.fromEntries(new FormData(form));
    let wa = String(d.whatsapp || "").replace(/\D/g, "").replace(/^0/, "");
    if (wa.length === 10) wa = "549" + wa;                       // 11 2345 6789 → 5491123456789
    const mal = msg => { err.textContent = msg; err.hidden = false; };
    if (String(d.nombre || "").trim().length < 2) return mal("Escribí tu nombre.");
    if (!/^\d{10,15}$/.test(wa)) return mal("Revisá el WhatsApp (con código de área).");
    if (d.email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(d.email)) return mal("Revisá el email.");
    err.hidden = true; btn.disabled = true; btn.textContent = "Guardando…";
    try { localStorage.setItem("vsb_aviso_datos", JSON.stringify({ nombre: d.nombre, whatsapp: d.whatsapp, email: d.email })); } catch (ex) {}
    try {
      const r = await fetch(CATALOGO_URL.split("?")[0], { method: "POST", redirect: "follow",
        body: JSON.stringify({ action: "aviso_stock", nombre: String(d.nombre).trim(), whatsapp: wa, email: String(d.email || "").trim(), producto: p.nombre, categoria: p.categoria, website: d.vsb_hp_campo || "" }) });
      const j = await r.json();
      if (!j.ok) throw new Error(j.error || "No se pudo guardar");
      // Ofertas e ingresos: solo si tildó la casilla y dejó email
      if (d.ofertas && d.email) fetch(CATALOGO_URL.split("?")[0], { method: "POST", redirect: "follow",
        body: JSON.stringify({ action: "suscribir", email: String(d.email).trim(), nombre: String(d.nombre).trim(), origen: "aviso de stock" }) }).catch(() => {});
      form.innerHTML = `<div class="aviso-ico ok" aria-hidden="true"><i class="fa-solid fa-check"></i></div><h3>¡Listo!</h3>
        <p class="aviso-prod">Te avisamos apenas vuelva a entrar${d.email ? " (te llega un email)" : ""}.</p>
        <button type="button" class="aviso-enviar" onclick="this.closest('dialog').close()">Seguir mirando</button>`;
    } catch (ex) {
      btn.disabled = false; btn.textContent = "Avisame";
      err.innerHTML = `No pudimos guardarlo. <a href="${_waAvisame(p)}" target="_blank" rel="noopener">Pedilo por WhatsApp</a>.`; err.hidden = false;
    }
  });
  dlg.showModal();
  setTimeout(() => { const i = dlg.querySelector('input[name="' + (prev.nombre ? "whatsapp" : "nombre") + '"]'); if (i && !prev.whatsapp) i.focus(); }, 50);
}
function _waConsulta(p) {
  return "https://wa.me/5491149457266?text=" + encodeURIComponent("Hola! Quería consultar por: " + p.nombre);
}
function htmlEstadoCompra(p, e) {
  if (e.estado === "listo") return "";
  if (e.estado === "elegir") return `<i class="fa-solid fa-hand-pointer" aria-hidden="true"></i> Elegí ${e.falta} para comprar`;
  return `<i class="fa-solid fa-circle-info" aria-hidden="true"></i> ${e.opcion ? "Esta opción no tiene stock" : "Sin stock por el momento"} · ` +
         `<a href="${_waConsulta(p)}" target="_blank" rel="noopener" onclick="event.stopPropagation()">Consultanos</a>`;
}
// Aplica el estado a un contenedor (tarjeta o detalle): ambos botones y el mensaje juntos
function pintarEstadoCompra(root, pid) {
  if (!root) return;
  const p = PRODUCTOS.find(x => x.id === pid);
  const e = estadoCompra(pid), ok = e.estado === "listo";
  const enTarjeta = root.classList.contains("product-card");
  root.querySelectorAll(".btn-add, .btn-wa-product").forEach(b => {
    const activo = ok || (enTarjeta && e.estado === "elegir" && b.classList.contains("btn-add"));
    b.disabled = !activo;
    b.classList.toggle("btn-variant-disabled", !activo);
    b.dataset.ready = ok ? "true" : "false";
    if (enTarjeta && b.classList.contains("btn-wa-product")) b.hidden = !ok;
  });
  const add = root.querySelector(".btn-add");
  if (add) add.innerHTML = e.estado === "sinstock"
    ? '<i class="fa-solid fa-ban" aria-hidden="true"></i> Sin stock'
    : (enTarjeta && e.estado === "elegir")
      ? '<i class="fa-solid fa-sliders" aria-hidden="true"></i> ' + textoElegir(p)
      : '<i class="fa-solid fa-cart-plus" aria-hidden="true"></i> Agregar al carrito';
  const msg = root.querySelector(".compra-estado");
  const mostrar = !ok && !(enTarjeta && e.estado === "elegir");
  if (msg && p) { msg.innerHTML = mostrar ? htmlEstadoCompra(p, e) : ""; msg.hidden = !mostrar; msg.dataset.estado = e.estado; }
}

function selectVariant(pid, type, value, btn) {
  const p = PRODUCTOS.find(x => x.id === pid);
  if (!selectedVariants[pid]) selectedVariants[pid] = {};
  selectedVariants[pid][type] = value;

  // Si la otra dimensión seleccionada ya no es válida para esta nueva selección, limpiarla
  if (p && p.tieneVariantes) {
    const otroTipo = type === 'color' ? 'talle' : 'color';
    const otroValor = selectedVariants[pid][otroTipo];
    if (otroValor) {
      const combinacionValida = p.variantes.some(v =>
        v[type] === value && v[otroTipo] === otroValor && v.stock
      );
      if (!combinacionValida) {
        selectedVariants[pid][otroTipo] = null;
        // Desmarcar visualmente el botón de la otra dimensión
        const card = document.querySelector(`.product-card[data-id="${pid}"]`);
        if (card) {
          card.querySelectorAll(`[data-type="${otroTipo}"] .variant-btn`)
            .forEach(b => b.classList.remove('selected'));
        }
        const modal = document.getElementById('product-modal');
        if (modal && modal.classList.contains('open')) {
          modal.querySelectorAll(`[data-type="${otroTipo}"] .variant-btn`)
            .forEach(b => b.classList.remove('selected'));
        }
      }
    }
  }

  btn.closest('.variant-options').querySelectorAll('.variant-btn')
    .forEach(b => { b.classList.remove('selected'); b.setAttribute('aria-pressed', 'false'); });
  btn.classList.add('selected');
  btn.setAttribute('aria-pressed', 'true');
  updateVariantState(pid);
}

function updateVariantState(pid) {
  const p = PRODUCTOS.find(x => x.id === pid);
  if (!p || !p.tieneVariantes) return;
  const sel      = selectedVariants[pid] || {};
  const complete = isVariantComplete(pid);

  const variant = complete ? p.variantes.find(v =>
    (!p.colores.length || v.color === sel.color) &&
    (!p.talles.length  || v.talle === sel.talle)
  ) : null;

  mostrarImagenVariante(pid);

  const card = document.querySelector(`.product-card[data-id="${pid}"]`);
  if (!card) return;

  // Deshabilitar talles que no existen para el color seleccionado (y viceversa)
  if (sel.color && p.talles.length > 0) {
    const tallesDisponibles = p.variantes
      .filter(v => v.color === sel.color && v.stock)
      .map(v => v.talle);
    card.querySelectorAll('[data-type="talle"] .variant-btn').forEach(btn => {
      const noDisponible = !tallesDisponibles.includes(btn.textContent.trim());
      btn.classList.toggle('btn-variant-disabled', noDisponible);
      btn.disabled = noDisponible;
    });
  }
  if (sel.talle && p.colores.length > 0) {
    const coloresDisponibles = p.variantes
      .filter(v => v.talle === sel.talle && v.stock)
      .map(v => v.color);
    card.querySelectorAll('[data-type="color"] .variant-btn').forEach(btn => {
      const noDisponible = !coloresDisponibles.includes(btn.textContent.trim());
      btn.classList.toggle('btn-variant-disabled', noDisponible);
      btn.disabled = noDisponible;
    });
  }

  const priceEl = card.querySelector('.price-main');

  // Mostrar precio parcial: si solo hay un talle seleccionado, buscar precio de ese talle
  // (útil cuando el precio varía por talle y el color no importa para el precio)
  if (!complete && priceEl) {
    let parcialVariant = null;
    if (sel.talle && !sel.color) {
      parcialVariant = p.variantes.find(v => v.talle === sel.talle && v.stock);
    } else if (sel.color && !sel.talle) {
      parcialVariant = p.variantes.find(v => v.color === sel.color && v.stock);
    }
    if (parcialVariant) ponerPrecio(priceEl, parcialVariant.precio);
  }

  if (complete && variant) {
    if (priceEl) ponerPrecio(priceEl, variant.precio);

    // Actualizar precio tachado
    const oldPriceEl = card.querySelector('.price-old');
    if (variant.precioOriginal) {
      if (oldPriceEl) {
        oldPriceEl.textContent = formatPrecioMP(variant.precioOriginal);
      } else {
        priceEl?.insertAdjacentHTML('afterend', `<span class="price-old">${formatPrecioMP(variant.precioOriginal)}</span>`);
      }
    } else {
      if (oldPriceEl) oldPriceEl.remove();
    }

  }
  pintarEstadoCompra(card, pid);
}

function addToCartWithVariant(pid, opciones) {
  const p = PRODUCTOS.find(x => x.id === pid);
  if (!p) return;
  if (p.tieneVariantes) {
    if (!isVariantComplete(pid)) return;
    const sel = selectedVariants[pid] || {};
    const variant = p.variantes.find(v =>
      (!p.colores.length || v.color === sel.color) &&
      (!p.talles.length  || v.talle === sel.talle)
    );
    if (!variant || !variant.stock) return;
    Cart.add(pid, sel, variant.precio, opciones);
  } else {
    Cart.add(pid, undefined, undefined, opciones);
  }
}

function buyWithWA(pid) {
  const p = PRODUCTOS.find(x => x.id === pid);
  if (!p) return false;
  const card  = document.querySelector(`.product-card[data-id="${pid}"]`);
  const waBtn = card?.querySelector('.btn-wa-product');
  if (!waBtn || estadoCompra(pid).estado !== 'listo') { avisarEstadoCompra(card, pid); return false; }
  addToCartWithVariant(pid, { sinSumar: true });   // «Comprar ahora» dos veces no lleva 2 unidades
  window.location.href = 'checkout.html';
  return false;
}

// Si algo impide comprar, se muestra y se resalta el motivo (nunca un clic "mudo")
function avisarEstadoCompra(root, pid) {
  pintarEstadoCompra(root, pid);
  const msg = root && root.querySelector('.compra-estado');
  if (!msg) return;
  msg.classList.remove('compra-estado-aviso'); void msg.offsetWidth; msg.classList.add('compra-estado-aviso');
}

function cardImgNav(btn, dir) {
  const card = btn.closest('.product-card');
  const pid = parseInt(card.dataset.id);
  const p = PRODUCTOS.find(x => x.id === pid);
  if (!p) return;
  const imgs = (p.imagenes && p.imagenes.length > 0) ? p.imagenes : (p.imagen ? [p.imagen] : []);
  if (imgs.length < 2) return;
  const imgEl = card.querySelector('.product-img img');
  if (!imgEl) return;
  let idx = (parseInt(imgEl.dataset.idx || '0') + dir + imgs.length) % imgs.length;
  imgEl.onerror = function() { this.style.display = 'none'; this.parentElement.classList.add('img-fallback'); };
  ponerFoto(imgEl, imgs[idx]);
  imgEl.dataset.idx = String(idx);
  card.querySelectorAll('.card-img-dot').forEach((d, i) => d.classList.toggle('active', i === idx));
}

function renderProductCard(p) {
  // Pre-seleccionar opciones únicas antes de renderizar
  if (p.tieneVariantes) {
    if (!selectedVariants[p.id]) selectedVariants[p.id] = {};
    if (p.colores.length === 1) selectedVariants[p.id].color = p.colores[0];
    if (p.talles.length  === 1) selectedVariants[p.id].talle = p.talles[0];
  }

  const hasVariants     = p.tieneVariantes;
  const alreadyComplete = hasVariants && isVariantComplete(p.id);
  const sel             = selectedVariants[p.id] || {};

  const currentVariant = alreadyComplete ? p.variantes.find(v =>
    (!p.colores.length || v.color === sel.color) &&
    (!p.talles.length  || v.talle === sel.talle)
  ) : null;

  const inStock        = currentVariant ? currentVariant.stock : true;
  const displayPrice   = currentVariant ? currentVariant.precio : p.precio;
  const displayOldPrice = currentVariant ? currentVariant.precioOriginal : p.precioOriginal;
  const btnDisabled    = hasVariants && (!alreadyComplete || !inStock);

  const badgeHTML = (p.badge === "new" || p.badge === "nuevo")
    ? `<span class="badge-new">NUEVO</span>`
    : (p.badge === "offer" || p.badge === "oferta")
    ? `<span class="badge-offer">OFERTA</span>`
    : "";

  const oldPriceHTML = displayOldPrice
    ? `<span class="price-old">${formatPrecioMP(displayOldPrice)}</span>`
    : "";

  const imgs = (p.imagenes && p.imagenes.length > 0) ? p.imagenes : (p.imagen ? [p.imagen] : []);
  const hasMultiImgs = imgs.length > 1;
  const imgHTML = imgs.length > 0
    ? `<img src="${fotoChica(imgs[0])}" style="${fotoEstilo(imgs[0])}" alt="${_escAttr(nombreVisible(p))}" loading="lazy" decoding="async" data-idx="0" onerror="if(fotoRespaldo(this))return;this.src='';this.style.display='none';this.parentElement.classList.add('img-fallback')" />`
    : `<i class="fa-solid fa-box-open" style="font-size:3rem; color:var(--red);"></i>`;
  const carouselHTML = hasMultiImgs
    ? `<button type="button" class="card-arrow card-arrow-prev" aria-label="Foto anterior" tabindex="-1" onclick="event.stopPropagation();cardImgNav(this,-1)">&#8249;</button><button type="button" class="card-arrow card-arrow-next" aria-label="Foto siguiente" tabindex="-1" onclick="event.stopPropagation();cardImgNav(this,1)">&#8250;</button><div class="card-img-dots">${imgs.map((_,i)=>`<span class="card-img-dot${i===0?' active':''}"></span>`).join('')}</div>`
    : '';

  const descHTML = p.descripcion
    ? `<p class="product-desc product-desc-short">${_escHTML(p.descripcion)}</p>`
    : "";

  let variantesHTML = "";
  if (hasVariants) {
    if (p.colores.length > MAX_BOTONES_VARIANTE) {
      variantesHTML += `
        <div class="variant-group" onclick="event.stopPropagation()">
          <span class="variant-label">${etiquetaVariante(p)}:</span>
          ${variantSelectHTML(p.id, 'color', p.colores, sel.color)}
        </div>`;
    } else if (p.colores.length > 1) {
      variantesHTML += `
        <div class="variant-group" onclick="event.stopPropagation()">
          <span class="variant-label">${etiquetaVariante(p)}:</span>
          <div class="variant-options" data-type="color">
            ${p.colores.map(c => `
              <button class="variant-btn${sel.color === c ? ' selected' : ''}"
                      onclick="event.stopPropagation(); selectVariant(${p.id},'color','${c.replace(/'/g,"\\'")}',this)">
                ${_escHTML(c)}
              </button>`).join("")}
          </div>
        </div>`;
    }
    if (p.talles.length > 1) {
      variantesHTML += `
        <div class="variant-group" onclick="event.stopPropagation()">
          <span class="variant-label">Talle:</span>
          <div class="variant-options" data-type="talle">
            ${p.talles.map(t => `
              <button class="variant-btn${sel.talle === t ? ' selected' : ''}"
                      onclick="event.stopPropagation(); selectVariant(${p.id},'talle','${t.replace(/'/g,"\\'")}',this)">
                ${_escHTML(t)}
              </button>`).join("")}
          </div>
        </div>`;
    }
  }

  const ec = estadoCompra(p.id), puede = ec.estado === "listo", elegir = ec.estado === "elegir";
  const agotado = ec.estado === "sinstock" && !ec.opcion;   // nada para comprar: va el botón "Avisame cuándo entra"
  const hintHTML = `<div class="compra-estado" role="status" data-estado="${ec.estado}"${(puede || elegir || agotado) ? " hidden" : ""}>${(puede || elegir || agotado) ? "" : htmlEstadoCompra(p, ec)}</div>`;
  const nom = nombreVisible(p);

  const addBtnHTML = agotado ? btnAvisameHTML(p) : `
    <button type="button" class="btn-add${(puede || elegir) ? '' : ' btn-variant-disabled'}"
            onclick="accionTarjeta(${p.id})" data-ready="${puede}" ${(puede || elegir) ? '' : 'disabled'}>
      ${ec.estado === "sinstock" ? '<i class="fa-solid fa-ban" aria-hidden="true"></i> Sin stock'
        : elegir ? '<i class="fa-solid fa-sliders" aria-hidden="true"></i> ' + textoElegir(p)
        : '<i class="fa-solid fa-cart-plus" aria-hidden="true"></i> Agregar al carrito'}
    </button>`;

  const waBtnHTML = "";   // tarjeta con un solo botón; «Comprar ahora» está en el detalle del producto

  const isFav = isFavorito(p.id);
  const favBtn = `<button type="button" class="fav-btn${isFav ? ' fav-active' : ''}" onclick="event.stopPropagation();toggleFavorito(${p.id},this)" title="${isFav ? 'Quitar de favoritos' : 'Guardar en favoritos'}" aria-label="${isFav ? 'Quitar de favoritos' : 'Guardar en favoritos'}" aria-pressed="${isFav}"><i class="fa-${isFav ? 'solid' : 'regular'} fa-heart" aria-hidden="true"></i></button>`;
  const opciones = p.tieneVariantes && p.variantes.length > 1 ? `<span class="card-opciones">${p.variantes.length} opciones</span>` : "";

  // Tarjeta compacta: categoría, nombre (2 líneas), precio y acciones. Descripción y variantes van al detalle.
  return `
    <article class="product-card${agotado ? ' agotado' : ''}" data-id="${p.id}" onclick="openProductModal(${p.id})"
             tabindex="0" aria-label="${_escAttr(nom)}"
             onkeydown="if((event.key==='Enter'||event.key===' ')&&event.target===this){event.preventDefault();openProductModal(${p.id})}">
      <div class="product-img">${imgHTML}${carouselHTML}${badgeHTML}${favBtn}</div>
      <div class="product-info">
        <div class="product-info-top">
          <div class="category">${_escHTML(p.categoria || "")}${opciones}</div>
          <h3 title="${_escAttr(nom)}">${_escHTML(nom)}</h3>
        </div>
        <div class="product-info-bottom" onclick="event.stopPropagation()">
          <div class="product-price">
            ${p.agotado ? `<span class="price-main price-agotado">Sin stock</span>${precioUltimoHTML(p)}` : `<span class="price-main">${formatPrecioMP(displayPrice)}</span>
            ${oldPriceHTML}`}
          </div>
          ${p.agotado ? "" : htmlTransfer(displayPrice)}
          ${hintHTML}
          <div class="card-actions">
            ${addBtnHTML}
            ${waBtnHTML}
          </div>
        </div>
      </div>
    </article>`;
}

// ─── MODAL DE PRODUCTO ───────────────────────────────────────────────────────

function openProductModal(pid) {
  const p = PRODUCTOS.find(x => x.id === pid);
  if (!p) { if (typeof showToast === "function") showToast("Ese producto ya no está disponible", "error"); return; }
  registrarInteraccion(p, "vista");
  if (typeof vsbVista === "function") vsbVista(p.categoria, p.nombre);
  if (typeof vsbPixel === "function") vsbPixel("ViewContent", { content_ids: [vsbIdProducto(p.nombre)], contents: [{ id: vsbIdProducto(p.nombre), quantity: 1, item_price: p.precio }], content_name: p.nombre, content_category: p.categoria || "", content_type: "product", value: p.precio });

  // Sincronizar estado de variantes con la tarjeta
  if (p.tieneVariantes && !selectedVariants[pid]) selectedVariants[pid] = {};
  if (p.tieneVariantes && p.colores.length === 1) selectedVariants[pid].color = p.colores[0];
  if (p.tieneVariantes && p.talles.length  === 1) selectedVariants[pid].talle = p.talles[0];

  const sel             = selectedVariants[pid] || {};
  const alreadyComplete = p.tieneVariantes && isVariantComplete(pid);
  const currentVariant  = alreadyComplete ? p.variantes.find(v =>
    (!p.colores.length || v.color === sel.color) &&
    (!p.talles.length  || v.talle === sel.talle)
  ) : null;

  const displayPrice    = currentVariant ? currentVariant.precio : p.precio;
  const displayOldPrice = currentVariant ? currentVariant.precioOriginal : p.precioOriginal;
  const inStock         = currentVariant ? currentVariant.stock : true;
  const btnDisabled     = p.tieneVariantes && (!alreadyComplete || !inStock);

  const imgHTML = _galeriaModalHTML(p, _fotosDetalle(p));

  const badgeHTML = (p.badge === "oferta" || p.badge === "offer")
    ? `<span class="badge-offer" style="position:absolute;top:12px;left:12px;">OFERTA</span>`
    : (p.badge === "nuevo" || p.badge === "new")
    ? `<span class="badge-new" style="position:absolute;top:12px;left:12px;">NUEVO</span>`
    : "";

  let variantesHTML = "";
  if (p.tieneVariantes) {
    if (p.colores.length > MAX_BOTONES_VARIANTE) {
      variantesHTML += `
        <div class="variant-group">
          <span class="variant-label">${etiquetaVariante(p)}:</span>
          ${variantSelectHTML(pid, 'color', p.colores, sel.color)}
        </div>`;
    } else if (p.colores.length > 1) {
      variantesHTML += `
        <div class="variant-group">
          <span class="variant-label">${etiquetaVariante(p)}:</span>
          <div class="variant-options" data-type="color">
            ${p.colores.map(c => `
              <button type="button" class="variant-btn${sel.color === c ? ' selected' : ''}" aria-pressed="${sel.color === c}"
                      onclick="selectVariantModal(${pid},'color','${c.replace(/'/g,"\\'")}',this)">
                ${_escHTML(c)}
              </button>`).join("")}
          </div>
        </div>`;
    }
    if (p.talles.length > 1) {
      variantesHTML += `
        <div class="variant-group">
          <span class="variant-label">Talle:</span>
          <div class="variant-options" data-type="talle">
            ${p.talles.map(t => `
              <button class="variant-btn${sel.talle === t ? ' selected' : ''}"
                      onclick="selectVariantModal(${pid},'talle','${t.replace(/'/g,"\\'")}',this)">
                ${_escHTML(t)}
              </button>`).join("")}
          </div>
        </div>`;
    }
  }

  const ec = estadoCompra(pid), puede = ec.estado === "listo";
  const agotado = ec.estado === "sinstock" && !ec.opcion;
  const hintHTML = `<div class="compra-estado" role="status" data-estado="${ec.estado}"${(puede || agotado) ? " hidden" : ""}>${agotado ? "" : htmlEstadoCompra(p, ec)}</div>`;

  const oldPriceHTML = displayOldPrice
    ? `<span class="price-old" id="modal-old-price">${formatPrecioMP(displayOldPrice)}</span>` : "";

  const addBtnHTML = agotado ? btnAvisameHTML(p) : `
    <button type="button" class="btn-add${puede ? '' : ' btn-variant-disabled'}" id="modal-btn-add"
            onclick="addToCartFromModal(${pid})" data-ready="${puede}" ${puede ? '' : 'disabled'}>
      ${ec.estado === "sinstock" ? '<i class="fa-solid fa-ban" aria-hidden="true"></i> Sin stock' : '<i class="fa-solid fa-cart-plus" aria-hidden="true"></i> Agregar al carrito'}
    </button>`;

  const waBtnHTML = agotado ? "" : `<button type="button" class="btn-wa-product${puede ? '' : ' btn-variant-disabled'}" id="modal-btn-wa"
               onclick="return buyWithWAModal(${pid})" data-ready="${puede}" ${puede ? '' : 'disabled'}>
         <i class="fa-solid fa-bolt" aria-hidden="true"></i> Comprar ahora
       </button>`;

  const modal = document.getElementById('product-modal');
  modal.innerHTML = `
    <div class="modal-box" onclick="event.stopPropagation()">
      <button type="button" class="modal-close" onclick="closeProductModal()" aria-label="Cerrar"><i class="fa-solid fa-xmark" aria-hidden="true"></i></button>
      <div class="modal-img" style="position:relative;">${imgHTML}${badgeHTML}</div>
      <div class="modal-info">
        <div class="category" style="font-size:0.75rem;color:var(--red);font-weight:700;text-transform:uppercase;letter-spacing:.5px;margin-bottom:6px;">${p.categoria}</div>
        <h2 class="modal-nombre" id="modal-nombre">${nombreVisible(p)}</h2>
        <!-- Orden de compra: nombre → precio → opciones → botones; la descripción va después -->
        <div class="modal-price">
          ${p.agotado ? `<span class="price-main price-agotado" id="modal-price">Sin stock por el momento</span>${precioUltimoHTML(p)}` : `<span class="price-main" id="modal-price">${formatPrecioMP(displayPrice)}</span>
          ${oldPriceHTML}`}
        </div>
        ${p.agotado ? "" : htmlTransfer(displayPrice)}
        <div class="modal-variantes" id="modal-variantes">${variantesHTML}</div>
        ${hintHTML}
        <div class="modal-actions">
          ${addBtnHTML}
          ${waBtnHTML}
        </div>
        ${descripcionHTML(p.descripcion)}
        ${BENEFICIOS_HTML}
      </div>
    </div>`;

  if (!modal.classList.contains('open')) _modalOrigen = document.activeElement;
  modal.setAttribute('role', 'dialog');
  modal.setAttribute('aria-modal', 'true');
  modal.setAttribute('aria-labelledby', 'modal-nombre');
  modal.classList.add('open');
  document.body.style.overflow = 'hidden';
  mostrarImagenVariante(pid);
  setTimeout(() => { const c = modal.querySelector('.modal-close'); if (c) c.focus(); }, 60);
}

// Detalle accesible: Escape cierra, el foco no se escapa y vuelve a la tarjeta al cerrar
let _modalOrigen = null;
document.addEventListener('keydown', e => {
  const modal = document.getElementById('product-modal');
  if (!modal || !modal.classList.contains('open')) return;
  if (e.key === 'Escape') { e.preventDefault(); closeProductModal(); return; }
  if (e.key !== 'Tab') return;
  const f = [...modal.querySelectorAll('button:not([disabled]), a[href], select, input, [tabindex]:not([tabindex="-1"])')].filter(x => x.offsetParent !== null);
  if (!f.length) return;
  const primero = f[0], ultimo = f[f.length - 1];
  if (e.shiftKey && document.activeElement === primero) { e.preventDefault(); ultimo.focus(); }
  else if (!e.shiftKey && document.activeElement === ultimo) { e.preventDefault(); primero.focus(); }
});

function selectVariantModal(pid, type, value, btn) {
  selectVariant(pid, type, value, btn);           // actualiza selectedVariants y la tarjeta
  updateModalVariantState(pid);                    // actualiza el modal
}

function updateModalVariantState(pid) {
  const p   = PRODUCTOS.find(x => x.id === pid);
  if (!p)   return;
  const sel      = selectedVariants[pid] || {};
  const complete = isVariantComplete(pid);
  const variant  = complete ? p.variantes.find(v =>
    (!p.colores.length || v.color === sel.color) &&
    (!p.talles.length  || v.talle === sel.talle)
  ) : null;

  const priceEl    = document.getElementById('modal-price');
  const oldPriceEl = document.getElementById('modal-old-price');

  // Deshabilitar variantes no disponibles en el modal
  if (sel.color && p.talles.length > 0) {
    const tallesDisponibles = p.variantes.filter(v => v.color === sel.color && v.stock).map(v => v.talle);
    document.querySelectorAll('#product-modal [data-type="talle"] .variant-btn').forEach(btn => {
      const noDisponible = !tallesDisponibles.includes(btn.textContent.trim());
      btn.classList.toggle('btn-variant-disabled', noDisponible);
      btn.disabled = noDisponible;
    });
  }
  if (sel.talle && p.colores.length > 0) {
    const coloresDisponibles = p.variantes.filter(v => v.talle === sel.talle && v.stock).map(v => v.color);
    document.querySelectorAll('#product-modal [data-type="color"] .variant-btn').forEach(btn => {
      const noDisponible = !coloresDisponibles.includes(btn.textContent.trim());
      btn.classList.toggle('btn-variant-disabled', noDisponible);
      btn.disabled = noDisponible;
    });
  }

  // Mostrar precio parcial en modal también
  if (!complete && priceEl) {
    let parcialVariant = null;
    if (sel.talle && !sel.color) {
      parcialVariant = p.variantes.find(v => v.talle === sel.talle && v.stock);
    } else if (sel.color && !sel.talle) {
      parcialVariant = p.variantes.find(v => v.color === sel.color && v.stock);
    }
    if (parcialVariant) ponerPrecio(priceEl, parcialVariant.precio);
  }

  if (complete && variant) {
    if (priceEl) ponerPrecio(priceEl, variant.precio);
    if (variant.precioOriginal) {
      if (oldPriceEl) oldPriceEl.textContent = formatPrecioMP(variant.precioOriginal);
      else priceEl?.insertAdjacentHTML('afterend', `<span class="price-old" id="modal-old-price">${formatPrecioMP(variant.precioOriginal)}</span>`);
    } else { if (oldPriceEl) oldPriceEl.remove(); }

  }
  pintarEstadoCompra(document.querySelector('#product-modal .modal-box'), pid);
}

function addToCartFromModal(pid) {
  addToCartWithVariant(pid);
  closeProductModal();
}

function buyWithWAModal(pid) {
  if (estadoCompra(pid).estado !== 'listo') { avisarEstadoCompra(document.querySelector('#product-modal .modal-box'), pid); return false; }
  addToCartWithVariant(pid, { sinSumar: true });   // «Comprar ahora» dos veces no lleva 2 unidades
  window.location.href = 'checkout.html';
  return false;
}

function closeProductModal() {
  document.getElementById('product-modal').classList.remove('open');
  document.body.style.overflow = '';
  _galeriaIdx = 0;
  if (_modalOrigen && document.contains(_modalOrigen)) _modalOrigen.focus({ preventScroll: true });
  _modalOrigen = null;
}

// ─── GALERÍA DE IMÁGENES EN MODAL ────────────────────────────────────────────

let _galeriaIdx = 0;

function modalGaleria(pid, dir) {
  const p = PRODUCTOS.find(x => x.id === pid);
  if (!p) return;
  const imgs = _fotosDetalle(p);
  if (imgs.length <= 1) return;
  _galeriaIdx = (_galeriaIdx + dir + imgs.length) % imgs.length;
  _actualizarGaleria(imgs);
}

function modalGaleriaGo(pid, idx) {
  const p = PRODUCTOS.find(x => x.id === pid);
  if (!p) return;
  const imgs = _fotosDetalle(p);
  _galeriaIdx = idx;
  _actualizarGaleria(imgs);
}

function _actualizarGaleria(imgs) {
  const imgEl  = document.getElementById('modal-img-main');
  const dotsEl = document.getElementById('modal-img-dots');
  if (imgEl && imgEl.tagName === 'IMG') imgEl.src = fotoSrc(imgs[_galeriaIdx]);
  if (dotsEl) {
    dotsEl.querySelectorAll('.modal-dot').forEach((d, i) =>
      d.classList.toggle('active', i === _galeriaIdx)
    );
  }
}
