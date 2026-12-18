// De dónde vino cada venta: detección en la tienda (js/main.js) y texto/grupo en el CRM (crm/origen-venta.js).
//   node tests/origen-venta.test.mjs
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import { createRequire } from "node:module";
import assert from "node:assert/strict";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const require = createRequire(import.meta.url);
let n = 0; const ok = (m) => { n++; console.log("  ✓", m); };

// Solo el bloque del origen de main.js (desde la clave hasta vsbUtm), con un navegador simulado
const main = readFileSync(join(root, "js", "main.js"), "utf8");
const ini = main.indexOf('const _UTM_CLAVE'), fin = main.indexOf("\n}\n", main.indexOf("function vsbUtm(")) + 3;
const bloque = main.slice(ini, fin);
function visitar(store, search, referrer, ahora = Date.now()) {
  const env = {
    localStorage: { getItem: k => store.has(k) ? store.get(k) : null, setItem: (k, v) => store.set(k, String(v)) },
    window: { location: { search } }, document: { referrer },
    Date: { now: () => ahora },
  };
  return new Function(...Object.keys(env), bloque + "\nreturn { vsbUtm, vsbOrigenVisita };")(...Object.values(env));
}
const origen = (search, referrer) => visitar(new Map(), search, referrer).vsbOrigenVisita(search, referrer).u;

console.log("Tienda: detección del origen");
assert.deepEqual(origen("?utm_source=instagram&utm_campaign=oferta", ""), { utm_source: "instagram", utm_campaign: "oferta" }); ok("utm del link");
assert.deepEqual(origen("?gclid=abc", "https://www.google.com/"), { utm_source: "google", utm_medium: "cpc" }); ok("anuncio de Google (gclid)");
assert.deepEqual(origen("?srsltid=xyz", "https://www.google.com/"), { utm_source: "google", utm_medium: "organic" }); ok("ficha gratis de Google (srsltid)");
assert.deepEqual(origen("", "https://www.google.com.ar/"), { utm_source: "google", utm_medium: "organic" }); ok("búsqueda de Google");
assert.deepEqual(origen("", "android-app://com.google.android.googlequicksearchbox/"), { utm_source: "google", utm_medium: "organic" }); ok("app de Google en Android");
assert.deepEqual(origen("?fbclid=1", "https://l.instagram.com/"), { utm_source: "instagram", utm_medium: "social" }); ok("Instagram con fbclid");
assert.deepEqual(origen("?fbclid=1", "https://lm.facebook.com/"), { utm_source: "facebook", utm_medium: "social" }); ok("Facebook con fbclid");
assert.deepEqual(origen("", "https://www.tiktok.com/"), { utm_source: "tiktok", utm_medium: "social" }); ok("TikTok");
assert.deepEqual(origen("", "https://chatgpt.com/"), { utm_source: "chatgpt", utm_medium: "ia" }); ok("ChatGPT");
assert.deepEqual(origen("", "https://ar.search.yahoo.com/"), { utm_source: "yahoo", utm_medium: "organic" }); ok("Yahoo");
assert.deepEqual(origen("", "https://www.ofertasdelsur.com.ar/nota"), { utm_source: "ofertasdelsur", utm_medium: "referral" }); ok("otra página");
assert.deepEqual(origen("", "https://virtualshopbaires.com.ar/playa/"), {}); ok("la propia tienda no es un origen");
assert.deepEqual(origen("", "https://www.mercadopago.com.ar/checkout"), {}); ok("volver del pago no es un origen");
assert.deepEqual(origen("", ""), {}); ok("sin datos: lo decide quien llama");

console.log("Tienda: qué se guarda");
{
  const s = new Map();
  visitar(s, "", "");
  assert.equal(visitar(s, "", "").vsbUtm(), "utm_source=directo&utm_medium=directo"); ok("primera visita sin datos → directo");
  visitar(s, "", "https://www.google.com/");
  assert.equal(visitar(s, "", "").vsbUtm(), "utm_source=google&utm_medium=organic"); ok("Google pisa a directo");
  visitar(s, "?utm_source=instagram&utm_campaign=oferta", "");
  visitar(s, "", "https://www.google.com/");
  assert.equal(visitar(s, "", "").vsbUtm(), "utm_source=instagram&utm_campaign=oferta"); ok("una visita sin etiquetas no pisa una campaña");
  visitar(s, "", "");
  assert.equal(visitar(s, "", "").vsbUtm(), "utm_source=instagram&utm_campaign=oferta"); ok("directo no pisa a otro origen");
  const viejo = Date.now() + 31 * 864e5;
  visitar(s, "", "", viejo);
  assert.equal(visitar(s, "", "", viejo).vsbUtm(), "utm_source=directo&utm_medium=directo"); ok("a los 30 días vence");
  assert.equal(JSON.stringify(visitar(s, "", "").vsbUtm("obj")).includes('"e"'), false); ok("la marca interna no viaja con el pedido");
}

console.log("CRM: texto y grupo");
const { origenVenta, origenResumen } = require(join(root, "crm", "origen-venta.js"));
assert.deepEqual(origenVenta("utm_source=google&utm_medium=cpc"), { grupo: "buscadores", texto: "Google · anuncio" }); ok("Google anuncio");
assert.deepEqual(origenVenta("utm_source=google&utm_medium=organic"), { grupo: "buscadores", texto: "Google · búsqueda" }); ok("Google búsqueda");
assert.deepEqual(origenVenta("utm_source=instagram&utm_campaign=oferta"), { grupo: "redes", texto: "Instagram · campaña «oferta»" }); ok("Instagram con campaña");
assert.deepEqual(origenVenta("utm_source=facebook&utm_medium=paid"), { grupo: "redes", texto: "Facebook · anuncio" }); ok("anuncio de Facebook");
assert.equal(origenVenta("utm_source=directo&utm_medium=directo").grupo, "directo"); ok("directo");
assert.deepEqual(origenVenta("utm_source=whatsapp&utm_medium=difusion&utm_campaign=playa"), { grupo: "whatsapp", texto: "WhatsApp · grupo «playa»" }); ok("grupo de WhatsApp");
assert.deepEqual(origenVenta("utm_source=ig&utm_medium=paid&utm_campaign=Verano"), { grupo: "redes", texto: "Instagram · anuncio · campaña «Verano»" }); ok("anuncio de Meta en Instagram");
assert.deepEqual(origenVenta("utm_source=fb&utm_medium=paid"), { grupo: "redes", texto: "Facebook · anuncio" }); ok("anuncio de Meta en Facebook");
assert.deepEqual(origenVenta("utm_source=chatgpt&utm_medium=ia"), { grupo: "ia", texto: "ChatGPT" }); ok("ChatGPT");
assert.deepEqual(origenVenta("utm_source=ofertasdelsur&utm_medium=referral"), { grupo: "otra", texto: "Otra página: ofertasdelsur" }); ok("otra página");
assert.deepEqual(origenVenta(""), { grupo: "sin", texto: "" }); ok("pedidos viejos sin dato");
assert.deepEqual(origenResumen([{ utm: "utm_source=google&utm_medium=cpc" }, { utm: "utm_source=google" }, { utm: "utm_source=tiktok&utm_medium=social" }, {}])
  .map(o => [o.grupo, o.cantidad]), [["buscadores", 2], ["redes", 1], ["sin", 1]]); ok("resumen por origen");

console.log(`\n${n} pruebas OK`);
