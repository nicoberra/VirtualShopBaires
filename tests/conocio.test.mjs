// «¿Cómo nos conociste?» (pedido del dueño, 23/12/2026): obligatoria en la primera compra de cada persona
// (por email o teléfono); si ya respondió antes, no se pregunta y se usa esa respuesta. También se elige al
// cargar una venta a mano en el CRM, y el CRM resume las ventas por canal.
// Planilla simulada; no toca Google ni producción.   node tests/conocio.test.mjs
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import { createRequire } from "node:module";
import assert from "node:assert/strict";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const require = createRequire(import.meta.url);
const src  = readFileSync(join(root, "crm", "Codigo.gs"), "utf8");
const COLS_WEB = ["timestamp","orderNumber","nombre","apellido","email","telefono","dni","metodoEntrega","metodoPago",
  "provincia","localidad","calle","numeroCalle","piso","cp","productos","subtotal","descuento","total","observaciones","estado","utm","conocio"];
const HOJAS = { "Pedidos externos": [COLS_WEB], Pedidos: [] };
const fakeSheet = (name) => ({ getName: () => name, getLastRow: () => HOJAS[name].length,
  getDataRange: () => ({ getValues: () => HOJAS[name].map(r => r.slice()) }) });
const fakeSS = { getSheets: () => Object.keys(HOJAS).map(fakeSheet), getSheetByName: (n) => (HOJAS[n] ? fakeSheet(n) : null) };
const cache = new Map();
const stubs = {
  PropertiesService: { getScriptProperties: () => ({ getProperty: () => "" }) },
  SpreadsheetApp: { openById: () => fakeSS },
  CacheService: { getScriptCache: () => ({ get: k => cache.get(k) ?? null, put: (k, v) => cache.set(k, v), remove: k => cache.delete(k) }) },
  LockService: { getScriptLock: () => ({ waitLock() {}, tryLock: () => true, releaseLock() {} }) },
  UrlFetchApp: { fetch: () => { throw new Error("sin red en tests"); } },
  Utilities: { formatDate: () => "", getUuid: () => "x", base64Encode: () => "", base64Decode: () => "", newBlob: () => ({}),
    computeDigest: (a, s) => [...String(s)].map(c => c.charCodeAt(0) % 256), DigestAlgorithm: { MD5: "MD5" }, Charset: { UTF_8: "UTF8" } },
  ContentService: {}, DriveApp: {}, Logger: { log() {} }, MailApp: {},
};
const api = new Function(...Object.keys(stubs),
  src + "\nreturn { _conocioLimpio, _conocioPrevio, _conocioPedido, conocioConsultar, _mapaPedidos, TABS };")(...Object.values(stubs));
const COLS_P = api.TABS["Pedidos"].map(c => c.k);
HOJAS.Pedidos.push(COLS_P);
const filaP = (o) => COLS_P.map(k => o[k] ?? "");
const filaW = (o) => COLS_WEB.map(k => o[k] ?? "");

let n = 0; const ok = (m) => { n++; console.log("  ✓", m); };

// ── Valores válidos (mismo formato en checkout, CRM y servidor)
assert.equal(api._conocioLimpio("Mercado Libre"), "Mercado Libre");
assert.equal(api._conocioLimpio("web / google"), "Web / Google");
assert.equal(api._conocioLimpio("Redes sociales · tiktok"), "Redes sociales · TikTok");
assert.equal(api._conocioLimpio("Redes sociales · Otra"), "Redes sociales · Otra");
assert.equal(api._conocioLimpio("Otros ·   en la   radio "), "Otros · en la radio");
ok("opciones válidas → texto normalizado");
assert.equal(api._conocioLimpio("Redes sociales"), "");
assert.equal(api._conocioLimpio("Redes sociales · MySpace"), "");
assert.equal(api._conocioLimpio("Otros"), "");
assert.equal(api._conocioLimpio("Otros · x"), "");
assert.equal(api._conocioLimpio("Televisión"), "");
assert.equal(api._conocioLimpio(""), "");
ok("incompleto o inventado → vacío (redes sin red, otros sin texto, opción que no existe)");
assert.equal(api._conocioLimpio("Otros · <b>hola</b>"), "Otros · b hola /b");
assert.equal(api._conocioLimpio("Otros · " + "a".repeat(300)).length, "Otros · ".length + 80);
ok("sin < > y texto de «Otros» cortado a 80 caracteres");

// ── La columna existe en las dos pestañas
assert.ok(COLS_P.includes("conocio"));
assert.equal(api._mapaPedidos(["Timestamp", "Cómo nos conoció"]).conocio, 1);
assert.equal(api._mapaPedidos(COLS_WEB).conocio, COLS_WEB.indexOf("conocio"));
ok("columna «conocio» en Pedidos y reconocida en Pedidos externos");

// ── Primera compra: se pregunta y es obligatoria
assert.deepEqual(api.conocioConsultar({ email: "nueva@x.com", telefono: "11 2222 3333" }), { ok: true, pedir: true });
assert.ok(api._conocioPedido({ email: "nueva@x.com", telefono: "1122223333", conocio: "" }).error);
assert.ok(api._conocioPedido({ email: "nueva@x.com", telefono: "1122223333", conocio: "Redes sociales" }).error);
assert.deepEqual(api._conocioPedido({ email: "nueva@x.com", telefono: "1122223333" }), { valor: "" });   // checkout viejo
assert.deepEqual(api._conocioPedido({ email: "nueva@x.com", conocio: "Redes sociales · Instagram" }), { valor: "Redes sociales · Instagram" });
ok("cliente nuevo: se pregunta, sin respuesta no hay pedido y con respuesta se guarda (el checkout viejo, que no manda el campo, sigue andando)");
assert.deepEqual(api.conocioConsultar({ email: "mal", telefono: "12" }), { ok: true, pedir: true });
ok("sin email ni teléfono válidos → se pregunta");

// ── Ya respondió en un pedido por transferencia: no se pregunta y se usa esa respuesta (por teléfono también)
HOJAS["Pedidos externos"].push(filaW({ timestamp: "2026-12-20 10:00", email: "ana@x.com", telefono: "+54 9 11 4444-3333", estado: "Pendiente", conocio: "Mercado Libre" }));
assert.deepEqual(api.conocioConsultar({ email: "ana@x.com" }), { ok: true, pedir: false });
assert.deepEqual(api.conocioConsultar({ email: "otro@x.com", telefono: "11 4444 3333" }), { ok: true, pedir: false });
assert.deepEqual(api._conocioPedido({ email: "ANA@x.com", conocio: "Facebook" }), { valor: "Mercado Libre" });
ok("ya respondió (mismo email o teléfono) → no se pregunta y se usa la primera respuesta");

// ── Mercado Pago y ventas cargadas a mano también cuentan; gana la respuesta más vieja
HOJAS.Pedidos.push(filaP({ fecha: new Date(2026, 11, 1), cliente: "Beto", telefono: "1166667777", notas: "MercadoPago · ref: vsb-2 · email: beto@x.com", estado: "Pendiente", conocio: "Web / Google" }));
HOJAS.Pedidos.push(filaP({ fecha: new Date(2026, 10, 1), cliente: "Beto", telefono: "11 6666 7777", notas: "Venta por WhatsApp", estado: "Entregado", conocio: "Conocidos" }));
assert.equal(api._conocioPrevio("beto@x.com", ""), "Web / Google");
assert.equal(api._conocioPrevio("", "1166667777"), "Conocidos");
assert.equal(api._conocioPrevio("beto@x.com", "1166667777"), "Conocidos");
ok("pedido de Mercado Pago y venta cargada a mano: se toma la respuesta más vieja");

// ── Pedido eliminado (prueba/duplicado) no cuenta; pedido viejo sin respuesta → se pregunta una vez
HOJAS["Pedidos externos"].push(filaW({ timestamp: "2026-12-21 10:00", email: "prueba@x.com", estado: "Eliminado", conocio: "Facebook" }));
HOJAS["Pedidos externos"].push(filaW({ timestamp: "2026-11-21 10:00", email: "vieja@x.com", estado: "Entregado", conocio: "" }));
assert.deepEqual(api.conocioConsultar({ email: "prueba@x.com" }), { ok: true, pedir: true });
assert.deepEqual(api.conocioConsultar({ email: "vieja@x.com" }), { ok: true, pedir: true });
ok("pedido eliminado no cuenta; clienta de antes de la pregunta → se le pregunta una vez");

// ── Muchas consultas seguidas del mismo dato: se deja de buscar y se pregunta (no se filtra nada)
for (let i = 0; i < 25; i++) api.conocioConsultar({ email: "ana@x.com" });
assert.deepEqual(api.conocioConsultar({ email: "ana@x.com" }), { ok: true, pedir: true });
ok("tope de consultas: después de 20 en 10 min responde «preguntar»");

// ── Las dos rutas del checkout mandan la respuesta y el servidor la exige en las dos (ERR-VSB-025)
const ck = readFileSync(join(root, "checkout.html"), "utf8");
assert.match(ck, /conocio: conocioValor\(\)/);
assert.match(ck, /conocio:\s+payload\.conocio/);
assert.equal((src.match(/var conocio = _conocioPedido\(p\);/g) || []).length, 2);
assert.match(src, /conocio:\s+conocio\.valor/);
assert.match(src, /if \(col === 'conocio'\)\s+return conocio\.valor;/);
ok("transferencia y Mercado Pago: el checkout la manda y el servidor la valida y la guarda");

// ── CRM: texto del detalle y resumen por canal (solo ventas cobradas)
const crm = require(join(root, "crm", "conocio.js"));
assert.equal(crm.conocioTexto("Redes sociales · TikTok"), "Redes sociales (TikTok)");
assert.equal(crm.conocioTexto("Redes sociales · Otra"), "Redes sociales (otra red)");
assert.equal(crm.conocioTexto("Otros · la radio"), "Otros: la radio");
assert.equal(crm.conocioTexto(""), "");
ok("detalle del pedido: «Redes sociales (TikTok)», «Otros: la radio»");
const r = crm.conocioResumen([
  { estado: "Confirmado", conocio: "Redes sociales · Instagram" },
  { estado: "Entregado",  conocio: "Redes sociales · Instagram" },
  { estado: "En camino",  conocio: "Redes sociales · TikTok" },
  { estado: "Entregado",  conocio: "Mercado Libre" },
  { estado: "Confirmado", conocio: "" },
  { estado: "Pendiente",  conocio: "Facebook" },
  { estado: "Cancelado",  conocio: "Facebook" },
]);
assert.equal(r.total, 5); assert.equal(r.sinDato, 1);
assert.deepEqual(r.canales.map(c => [c.canal, c.cantidad, c.pct]), [["Redes sociales", 3, 75], ["Mercado Libre", 1, 25]]);
assert.deepEqual(r.canales[0].detalle, [{ red: "Instagram", cantidad: 2 }, { red: "TikTok", cantidad: 1 }]);
ok("resumen: solo ventas cobradas, por canal con % y las redes abiertas por red");
assert.equal(crm.conocioResumenHTML([{ estado: "Pendiente", conocio: "Facebook" }]), "");
assert.match(crm.conocioResumenHTML([{ estado: "Entregado", conocio: "Otros · <script>" }]), /Otros <strong>1<\/strong>/);
ok("sin ventas cobradas no se muestra; el HTML no deja pasar etiquetas");

// ── Venta cargada a mano: el CRM la lista como «Cargado a mano», no como Mercado Pago
assert.match(src, /metodoPago:\s+aMano \? 'Cargado a mano' : 'mercadopago'/);
// Desde el 23/12 el CRM es el diseño nuevo (crm/nuevo); el anterior queda de respaldo en panel-anterior.html
const panelViejo = readFileSync(join(root, "crm", "panel-anterior.html"), "utf8");
assert.match(panelViejo, /onclick="abrirModalPedido\(\)"/);
assert.match(panelViejo, /id="mped-conocio"/);
const panelNuevo = readFileSync(join(root, "crm", "nuevo", "panel.js"), "utf8");
assert.match(panelNuevo, /¿Cómo nos conoció\?/);
assert.match(panelNuevo, /pdConocioRedWrap/);
ok("CRM: botón «Nueva venta» con el campo «¿Cómo nos conoció?»");

console.log(`\n${n} pruebas OK`);
