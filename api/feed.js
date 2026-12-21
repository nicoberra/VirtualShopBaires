// Feeds de productos CON STOCK, en vivo desde la misma base que la tienda.
//   /api/feed/virtualshopbaires.csv → catálogo de Meta (Facebook / Instagram)
//   /api/feed/google.xml            → Google Merchant Center (los mismos productos)
// Las direcciones lindas llegan acá por los rewrites de vercel.json (?formato=meta|google).
// El id de cada producto es su slug: el mismo que mandan el píxel (content_ids) y GA4 (item_id).
// En Google los slugs de más de 50 caracteres van acortados con idGoogle() (GA4 usa el mismo).
"use strict";
const { catalogoConStock, idGoogle, SITIO } = require("./_lib/catalogo.js");
// Fotos cuadradas 1080x1080 (persona usando el producto) solo para el catálogo de Meta: los anuncios
// de catálogo muestran 1:1 y las verticales de la web quedaban chicas sobre fondo oscuro.
// Las carga tools/fotos_cuadradas.py en img/catalogo-cuadradas/<id>.jpg.
const CUADRADAS = new Set(require("./_lib/fotos-cuadradas.json"));
const fotosMeta = p => CUADRADAS.has(p.id)
  ? [`${SITIO}/img/catalogo-cuadradas/${p.id}.jpg`].concat(p.fotos)
  : p.fotos;

// El precio del CRM es el de contado; la web publica el de Mercado Pago (+10 %, al peso hacia arriba) y el
// feed tiene que coincidir con la ficha. Misma fórmula que js/cart.js, checkout.html, generar_seo.py y el servidor.
const precioMP = n => { const c = Math.round((Number(n) || 0) * 100); return c > 0 ? Math.ceil(c * 110 / 10000) : 0; };
const pesos = n => `${precioMP(n).toFixed(2)} ARS`;
const limpio = (s, max) => String(s || "").replace(/\s+/g, " ").trim().slice(0, max);

function csvCampo(v) {
  const s = String(v === null || v === undefined ? "" : v);
  return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

function feedMeta(lista) {
  const cols = ["id", "title", "description", "availability", "condition", "price", "sale_price", "link",
    "image_link", "additional_image_link", "brand", "product_type"];
  const filas = [cols.join(",")];
  for (const p of lista) {
    const conOferta = p.precioOriginal && p.precioOriginal > p.precio;
    filas.push([
      p.id, limpio(p.nombre, 150), limpio(p.descripcion, 5000), "in stock", "new",
      pesos(conOferta ? p.precioOriginal : p.precio), conOferta ? pesos(p.precio) : "",
      p.link, fotosMeta(p)[0] || "", fotosMeta(p).slice(1, 10).join(","), p.marca,
      p.subcategoria ? `${p.categoria} > ${p.subcategoria}` : p.categoria,
    ].map(csvCampo).join(","));
  }
  return filas.join("\n") + "\n";
}

const xml = s => String(s || "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

function feedGoogle(lista) {
  const items = lista.map(p => {
    const conOferta = p.precioOriginal && p.precioOriginal > p.precio;
    return [
      "    <item>",
      `      <g:id>${xml(idGoogle(p.id))}</g:id>`,
      `      <g:title>${xml(limpio(p.nombre, 150))}</g:title>`,
      `      <g:description>${xml(limpio(p.descripcion, 5000))}</g:description>`,
      `      <g:link>${xml(p.link)}</g:link>`,
      `      <g:image_link>${xml(p.fotos[0] || "")}</g:image_link>`,
      ...p.fotos.slice(1, 10).map(f => `      <g:additional_image_link>${xml(f)}</g:additional_image_link>`),
      "      <g:availability>in_stock</g:availability>",
      "      <g:condition>new</g:condition>",
      `      <g:price>${pesos(conOferta ? p.precioOriginal : p.precio)}</g:price>`,
      conOferta ? `      <g:sale_price>${pesos(p.precio)}</g:sale_price>` : "",
      `      <g:brand>${xml(p.marca)}</g:brand>`,
      "      <g:identifier_exists>no</g:identifier_exists>",
      `      <g:product_type>${xml(p.subcategoria ? `${p.categoria} > ${p.subcategoria}` : p.categoria)}</g:product_type>`,
      "    </item>",
    ].filter(Boolean).join("\n");
  });
  return `<?xml version="1.0" encoding="UTF-8"?>
<rss version="2.0" xmlns:g="http://base.google.com/ns/1.0">
  <channel>
    <title>Virtual Shop Baires</title>
    <link>https://virtualshopbaires.com.ar/</link>
    <description>Productos con stock de Virtual Shop Baires</description>
${items.join("\n")}
  </channel>
</rss>
`;
}

module.exports = async (req, res) => {
  const formato = String((req.query && req.query.formato) || "meta");
  try {
    const lista = await catalogoConStock();
    if (lista.length < 50) throw new Error(`solo ${lista.length} productos`); // no publicar un feed casi vacío por un error
    // 15 min en la CDN; si la base no responde se sigue sirviendo el último feed bueno hasta 1 día
    res.setHeader("Cache-Control", "public, s-maxage=900, stale-while-revalidate=86400, stale-if-error=86400");
    res.setHeader("X-Productos", String(lista.length));
    if (formato === "google") {
      res.setHeader("Content-Type", "application/xml; charset=utf-8");
      return res.status(200).send(feedGoogle(lista));
    }
    res.setHeader("Content-Type", "text/csv; charset=utf-8");
    return res.status(200).send(feedMeta(lista));
  } catch (e) {
    res.setHeader("Cache-Control", "no-store");
    return res.status(503).send("Feed no disponible por un momento: " + String(e && e.message || e));
  }
};

module.exports.feedMeta = feedMeta;
module.exports.feedGoogle = feedGoogle;
