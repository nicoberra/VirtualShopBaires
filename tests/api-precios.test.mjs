// La puerta de Vercel (api/_lib/precios.mjs) tiene que calcular EXACTAMENTE lo mismo que crm/Codigo.gs.
// Se cargan las dos versiones con el mismo catálogo simulado y se comparan carrito por carrito.
// No toca la red ni datos reales.
//   node tests/api-precios.test.mjs
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import assert from "node:assert/strict";
import { armarCatalogo, calcularPedido, detalleItems, leerCatalogo, _olvidarCatalogo, ZONAS_ENVIO, DESCUENTO_TRANSFERENCIA_PCT } from "../api/_lib/precios.mjs";
import { POST as cotizar } from "../api/cotizar.mjs";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const src  = readFileSync(join(root, "crm", "Codigo.gs"), "utf8");

// ── Catálogo simulado (formato de Supabase) ─────────────────────────────────
const CATEGORIAS = [{ nombre: "Autos a escala" }, { nombre: "Camping" }, { nombre: "Bazar, baño y cocina" }];
const PRODUCTOS = [
  { categoria: "Autos a escala", nombre: "Auto Chevrolet Blazer", variantes: [
    { color: "Rojo", talle: "", precio: 25000, precio_descuento: null },
    { color: "Azul", talle: "", precio: 25000, precio_descuento: 19990 } ] },
  { categoria: "Autos a escala", nombre: "Camión Maisto Mack", variantes: [{ color: "Único", talle: "", precio: 14499.5, precio_descuento: 0 }] },
  { categoria: "Camping", nombre: "Remera Trekking", variantes: [
    { color: "Negro", talle: "M", precio: 8000, precio_descuento: null },
    { color: "Negro", talle: "L", precio: 8500, precio_descuento: null } ] },
  { categoria: "Camping", nombre: "Silla Plegable Director", variantes: [{ color: "", talle: "", precio: 30000, precio_descuento: null }] },
  { categoria: "Bazar, baño y cocina", nombre: "Afilador 3 en 1 (¡nuevo!)", variantes: [{ color: "", talle: "", precio: 9999, precio_descuento: null }] },
  { categoria: "Oculta", nombre: "Producto de categoría no visible", variantes: [{ color: "", talle: "", precio: 1000, precio_descuento: null }] },
  { categoria: "Camping", nombre: "Sin precio", variantes: [{ color: "", talle: "", precio: 0, precio_descuento: null }] },
];
const respuesta = (cuerpo) => ({ getResponseCode: () => 200, getContentText: () => JSON.stringify(cuerpo) });

// ── Codigo.gs con servicios de Google simulados y productos «en Supabase» ───
const stubs = {
  PropertiesService: { getScriptProperties: () => ({ getProperty: (k) => (k === "FUENTE_PRODUCTOS" ? "supabase" : "") }) },
  SpreadsheetApp: { openById: () => ({ getSheets: () => [], getSheetByName: () => null }) },
  CacheService: { getScriptCache: () => ({ get: () => null, put() {}, remove() {} }) },
  LockService: { getScriptLock: () => ({ waitLock() {}, tryLock: () => true, releaseLock() {} }) },
  UrlFetchApp: { fetch: (url) => respuesta(String(url).includes("/categorias") ? CATEGORIAS : PRODUCTOS) },
  Utilities: { formatDate: () => "", getUuid: () => "x", base64Encode: () => "", base64Decode: () => "", newBlob: () => ({}) },
  ContentService: {}, DriveApp: {}, Logger: { log() {} }, MailApp: {},
};
const gs = new Function(...Object.keys(stubs),
  src + "\nreturn { _calcularPedidoServidor, _detalleItems, ZONAS_ENVIO_SRV, DESCUENTO_TRANSFERENCIA_PCT };")(...Object.values(stubs));

const cat = armarCatalogo({ categorias: CATEGORIAS.map(c => c.nombre), productos: PRODUCTOS });
let n = 0;
const ok = (m) => { n++; console.log("  ✓", m); };

// ── Las constantes no se pueden desfasar ────────────────────────────────────
assert.deepEqual(ZONAS_ENVIO, gs.ZONAS_ENVIO_SRV);
assert.equal(DESCUENTO_TRANSFERENCIA_PCT, gs.DESCUENTO_TRANSFERENCIA_PCT);
ok("zonas de envío y descuento por transferencia iguales en los dos servidores");

// ── Mismos carritos, mismo resultado ────────────────────────────────────────
const CARRITOS = [
  ["precio manipulado ($1)", [{ nombre: "Auto Chevrolet Blazer", categoria: "Autos a escala", color: "Rojo", cantidad: 2, precio: 1 }], "", 0],
  ["variante con precio de oferta", [{ nombre: "Auto Chevrolet Blazer", categoria: "Autos a escala", color: "azul", qty: 1 }], "capital", 0],
  ["talle", [{ nombre: "Remera Trekking", color: "Negro", talle: "L", quantity: 3 }], "gba2", 10],
  ["variante que no existe → primera del producto", [{ nombre: "Remera Trekking", color: "Verde", talle: "XXL", qty: 1 }], "", 0],
  ["sin categoría, con acentos y signos", [{ nombre: "afilador 3 en 1 nuevo", qty: 1 }, { nombre: "CAMION MAISTO MACK", qty: 2 }], "gba3", 10],
  ["categoría mal escrita", [{ nombre: "Silla Plegable Director", categoria: "camping ", qty: 1 }], "GBA1", 0],
  ["categoría equivocada → busca en todas", [{ nombre: "Silla Plegable Director", categoria: "No existe", qty: 1 }], "", 0],
  ["producto que no está en el catálogo", [{ nombre: "Inventado", qty: 1 }, { nombre: "Remera Trekking", talle: "M", qty: 1 }], "capital", 10],
  ["categoría oculta y producto sin precio", [{ nombre: "Producto de categoría no visible", qty: 1 }, { nombre: "Sin precio", qty: 1 }], "", 0],
  ["cantidades raras", [{ nombre: "Remera Trekking", qty: 500 }, { nombre: "Remera Trekking", qty: -3 }, { nombre: "Remera Trekking", qty: "abc" }, { nombre: "" }], "", 0],
  ["decimales y descuento", [{ nombre: "Camión Maisto Mack", qty: 3 }], "capital", 10],
  ["zona de envío desconocida", [{ nombre: "Silla Plegable Director", qty: 1 }], "marte", 0],
  ["carrito vacío", [], "capital", 10],
];
for (const [nombre, items, envio, pct] of CARRITOS) {
  const viejo = gs._calcularPedidoServidor(JSON.parse(JSON.stringify(items)), envio, pct);
  const nuevo = calcularPedido(cat, JSON.parse(JSON.stringify(items)), envio, pct);
  assert.deepEqual(JSON.parse(JSON.stringify(nuevo)), JSON.parse(JSON.stringify(viejo)), nombre);
  assert.equal(detalleItems(nuevo.items), gs._detalleItems(viejo.items), nombre + " (texto del pedido)");
  ok("igual que Codigo.gs: " + nombre + " → $" + nuevo.total);
}

// ── Lectura del catálogo: 60 s en memoria y aguanta una caída de la base ────
_olvidarCatalogo();
let llamadas = 0, estado = 200;
const fetchFalso = async (url) => { llamadas++; return { status: estado, json: async () => (String(url).includes("/categorias") ? CATEGORIAS : PRODUCTOS) }; };
const c1 = await leerCatalogo(fetchFalso, 1000);
await leerCatalogo(fetchFalso, 30000);
assert.equal(llamadas, 2); ok("catálogo: dos lecturas a la base y después 60 s sin volver a pedirlo");
await leerCatalogo(fetchFalso, 70000);
assert.equal(llamadas, 4); ok("catálogo: pasado el minuto se vuelve a leer");
estado = 500;
assert.equal(await leerCatalogo(fetchFalso, 200000), await leerCatalogo(fetchFalso, 200001)); ok("catálogo: si la base no responde se usa el último bueno");
_olvidarCatalogo();
await assert.rejects(() => leerCatalogo(fetchFalso, 1)); ok("catálogo: sin ninguno guardado, avisa el error");
assert.ok(c1.Camping.length);

// ── /api/cotizar: entradas inválidas (sin red) ──────────────────────────────
const pedir = async (cuerpo) => { const r = await cotizar(new Request("https://x/api/cotizar/", { method: "POST", body: cuerpo })); return { estado: r.status, ...(await r.json()) }; };
assert.equal((await pedir("")).estado, 400);
assert.equal((await pedir("{mal json")).estado, 400);
assert.equal((await pedir(JSON.stringify({ productos: [] }))).estado, 400);
assert.equal((await pedir(JSON.stringify({ productos: Array(61).fill({ nombre: "x" }) }))).estado, 400);
assert.equal((await pedir("x".repeat(20001))).estado, 400);
ok("/api/cotizar rechaza pedidos vacíos, mal formados, enormes o con demasiados productos");

// con catálogo cargado en memoria (sin red) responde el total
estado = 200; await leerCatalogo(fetchFalso, Date.now());
const r = await pedir(JSON.stringify({ productos: JSON.stringify([{ nombre: "Silla Plegable Director", qty: 2, precio: 1 }]), envioZona: "capital", metodoPago: "Transferencia" }));
assert.equal(r.estado, 200); assert.equal(r.subtotal, 60000); assert.equal(r.descuento, 6000); assert.equal(r.total, 59500);
ok("/api/cotizar: 2 sillas por transferencia con envío a Capital → $59.500 (precio del navegador ignorado)");

console.log(`\n${n} pruebas OK (precios en Vercel = precios en Codigo.gs)`);
