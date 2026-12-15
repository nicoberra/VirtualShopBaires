// Direcciones de productos que ya no tienen página (se agotaron, se borraron o cambiaron de nombre).
// vercel.json manda acá /producto/<slug>/ solo cuando NO existe la página (los rewrites corren después
// de buscar el archivo). Responde 301 al destino que ya resolvió tools/generar_seo.py en
// tools/slugs-historicos.json: el producto con su nombre nuevo, su categoría o el catálogo.
"use strict";
const SITIO = "https://virtualshopbaires.com.ar";
let slugs = {};
try { slugs = require("../tools/slugs-historicos.json").slugs || {}; } catch (e) {}

module.exports = (req, res) => {
  const slug = String((req.query && req.query.slug) || "").toLowerCase().replace(/[^a-z0-9-]/g, "").slice(0, 120);
  const e = slugs[slug];
  let destino = "/productos.html";
  // Si figura activo pero llegó acá, falta su página en el deploy: no se redirige a sí mismo (evita un bucle)
  if (e && !e.activo && typeof e.destino === "string" && /^\/[a-z0-9\/.?=%-]*$/i.test(e.destino)
      && e.destino !== `/producto/${slug}/`) destino = e.destino;
  else if (e && e.activo && e.categoria && /^[a-z0-9-]+$/.test(e.categoria)) destino = `/${e.categoria}/`;
  res.setHeader("Cache-Control", "public, s-maxage=3600");
  res.setHeader("Location", SITIO + destino);
  res.status(301).send(`Este producto se movió: ${SITIO}${destino}`);
};
