// Catálogo con stock, leído en vivo de la MISMA base que usa la tienda (js/sheets.js → Supabase).
// Lo usan los feeds de Meta y de Google Merchant: un producto que se agota sale solo del feed
// y vuelve solo cuando entra stock. La clave es la publishable (pública por diseño: solo ve
// categorías visibles y variantes con stock; nunca costos ni SKU).
"use strict";

const SITIO = "https://virtualshopbaires.com.ar";
const SUPABASE_URL = "https://dtsixnqwwrbwybulpuxo.supabase.co";
const SUPABASE_PUB = "sb_publishable_nGmdSmwKGuiF5LG9fbA8dw_auHYFgCM";

// Pestaña de la base → dirección de su página de categoría (igual que tools/generar_seo.py)
const CAT_SLUG = {
  "Autos a escala": "autos-a-escala", "Inflables": "inflables", "Juguetes": "juguetes",
  "Fitness y musculacion": "fitness", "Camping": "camping", "Playa": "playa",
  "Muebles para el hogar": "muebles", "Bazar, baño y cocina": "bazar-bano-y-cocina",
  "Mascotas": "mascotas", "Pilates y Yoga": "pilates-y-yoga",
};
// Marcas: solo si el nombre las menciona (nunca se inventan; igual que el generador)
const MARCAS = ["Maisto", "Bburago", "Burago", "Bestway", "Intex", "Sluban", "Playmobil", "Lego", "Hot Wheels",
  "Samsonite", "Klimber", "Roots", "Oneskate"];

// Garantía legal (Ley 24.240): una línea «Garantía: sin garantía / 30 días…» de un producto nuevo se muestra corregida.
const _GARANTIA_LEGAL = "Garantía: 6 meses de garantía legal por fallas de fabricación (o la del fabricante si es mayor).";
function corregirGarantia(t) {
  return String(t || "").split("\n").map(l => /^\s*Garant[ií]a\s*:/i.test(l) && !/6 meses/i.test(l) &&
    /sin garant|\b(1|un) mes\b|\b\d{1,3} d[ií]as\b|no la brinda|no da garant|no tiene garant/i.test(l) ? _GARANTIA_LEGAL : l).join("\n");
}

// Mismo slug que tools/generar_seo.py (norm + slugify, 70 caracteres) y que js/meta-pixel.js
function norm(s) {
  return String(s || "").toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "")
    .replace(/[^a-z0-9\s]/g, "").replace(/\s+/g, " ").trim();
}
function slugify(s, largo = 70) {
  let t = norm(s).replace(/\s+/g, "-").replace(/-+/g, "-").replace(/^-|-$/g, "");
  if (t.length > largo) { t = t.slice(0, largo); const i = t.lastIndexOf("-"); if (i > 0) t = t.slice(0, i); }
  return t || "producto";
}

// Google Merchant acepta ids de hasta 50 caracteres. Los slugs más largos se acortan a 41 + «-» +
// 8 hex de un hash FNV-1a del slug completo (siempre el mismo resultado). Igual en js/meta-pixel.js (GA4).
function idGoogle(id) {
  const s = String(id || "");
  if (s.length <= 50) return s;
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 0x01000193) >>> 0; }
  return s.slice(0, 41).replace(/-+$/, "") + "-" + h.toString(16).padStart(8, "0");
}

async function pedir(ruta) {
  const c = new AbortController(); const t = setTimeout(() => c.abort(), 15000);
  try {
    const r = await fetch(SUPABASE_URL + ruta, { headers: { apikey: SUPABASE_PUB }, signal: c.signal });
    if (!r.ok) throw new Error("Supabase " + r.status);
    return await r.json();
  } finally { clearTimeout(t); }
}

// Devuelve los productos a la venta hoy (al menos una variante con stock y precio > 0)
async function catalogoConStock() {
  const sel = "categoria,nombre,descripcion,subcategoria,imagenes,orden,variantes(color,talle,precio,precio_descuento,stock,imagen_url,imagenes,orden)";
  const [cats, prods] = await Promise.all([
    pedir("/rest/v1/categorias?select=nombre&visible=eq.true&order=orden"),
    pedir("/rest/v1/productos?select=" + encodeURIComponent(sel) + "&order=orden"),
  ]);
  const visibles = new Set(cats.map(c => c.nombre));
  const usados = new Set();
  const lista = [];
  for (const p of prods) {
    if (!visibles.has(p.categoria)) continue;
    const vars = (p.variantes || []).filter(v => v.stock && Number(v.precio) > 0)
      .map(v => {
        const desc = v.precio_descuento === null || v.precio_descuento === undefined || v.precio_descuento === "" ? null : Number(v.precio_descuento);
        return { color: v.color || null, talle: v.talle || null, precio: desc !== null && desc > 0 ? desc : Number(v.precio),
                 precioOriginal: desc !== null && desc > 0 ? Number(v.precio) : null,
                 fotos: [].concat(v.imagenes || [], v.imagen_url ? [v.imagen_url] : []) };
      });
    if (!vars.length) continue;
    const nombre = String(p.nombre).trim();
    let id = slugify(nombre), base = id, n = 2;
    while (usados.has(id)) id = `${base}-${n++}`;
    usados.add(id);
    const masBarata = vars.reduce((a, b) => (b.precio < a.precio ? b : a));
    const fotos = [...new Set([].concat(p.imagenes || [], ...vars.map(v => v.fotos)))].filter(u => /^https:\/\//.test(u));
    const marca = MARCAS.find(m => new RegExp("\\b" + m + "\\b", "i").test(nombre)) || "Virtual Shop Baires";
    const catSlug = CAT_SLUG[p.categoria] || null;
    lista.push({
      id, nombre, categoria: p.categoria, subcategoria: p.subcategoria || "", catSlug,
      descripcion: corregirGarantia(p.descripcion).trim() || nombre,
      precio: masBarata.precio, precioOriginal: masBarata.precioOriginal,
      fotos, marca,
      link: `${SITIO}/producto/${id}/`,
      variantes: vars.length,
    });
  }
  return lista;
}

module.exports = { catalogoConStock, slugify, norm, idGoogle, SITIO, CAT_SLUG };
