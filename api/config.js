// Configuración pública de la tienda leída de las variables de Vercel (sin secretos).
// GA4_MEASUREMENT_ID = «G-XXXXXXXXXX» de Google Analytics 4. Si no existe, la web no carga nada de Google.
"use strict";
module.exports = (req, res) => {
  const ga4 = String(process.env.GA4_MEASUREMENT_ID || "").trim();
  res.setHeader("Content-Type", "application/json; charset=utf-8");
  res.setHeader("Cache-Control", "public, s-maxage=300, stale-while-revalidate=3600");
  res.status(200).send(JSON.stringify({ ga4: /^G-[A-Z0-9]{4,20}$/.test(ga4) ? ga4 : "" }));
};
