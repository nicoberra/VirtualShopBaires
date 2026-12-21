// Cupón GRACIAS10 (tarjeta de los paquetes de Mercado Libre, pedido del dueño 21/12/2026):
// 10% en la primera compra en la web, uno por persona (mail, teléfono o DNI) y se suma al 10% de transferencia.
// Planilla simulada; no toca Google ni producción.   node tests/cupon.test.mjs
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import assert from "node:assert/strict";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const src  = readFileSync(join(root, "crm", "Codigo.gs"), "utf8");
const COLS_WEB = ["timestamp","orderNumber","nombre","apellido","email","telefono","dni","metodoEntrega","metodoPago",
  "provincia","localidad","calle","numeroCalle","piso","cp","productos","subtotal","descuento","total","observaciones","estado","utm"];
const HOJAS = {
  Camping: [["Producto","Precio","Stock","Color","Talle/Medida","Descripcion"], ["Silla Plegable Director", 30000, true, "", "", "desc"]],
  "Pedidos externos": [COLS_WEB],
  Pedidos: [],
};
const fakeSheet = (name) => ({ getName: () => name, getLastRow: () => HOJAS[name].length,
  getDataRange: () => ({ getValues: () => HOJAS[name].map(r => r.slice()) }) });
const fakeSS = { getSheets: () => Object.keys(HOJAS).map(fakeSheet), getSheetByName: (n) => (HOJAS[n] ? fakeSheet(n) : null) };
const stubs = {
  PropertiesService: { getScriptProperties: () => ({ getProperty: () => "" }) },
  SpreadsheetApp: { openById: () => fakeSS },
  CacheService: { getScriptCache: () => ({ get: () => null, put() {}, remove() {} }) },
  LockService: { getScriptLock: () => ({ waitLock() {}, tryLock: () => true, releaseLock() {} }) },
  UrlFetchApp: { fetch: () => { throw new Error("sin red en tests"); } },
  Utilities: { formatDate: () => "", getUuid: () => "x", base64Encode: () => "", base64Decode: () => "", newBlob: () => ({}),
    computeDigest: () => [1, 2, 3], DigestAlgorithm: { MD5: "MD5" }, Charset: { UTF_8: "UTF8" } },
  ContentService: {}, DriveApp: {}, Logger: { log() {} }, MailApp: {},
};
const api = new Function(...Object.keys(stubs),
  src + "\nreturn { _calcularPedidoServidor, _yaComproEnLaWeb, _cuponWeb, TABS, CUPONES_WEB };")(...Object.values(stubs));
const COLS_P = api.TABS["Pedidos"].map(c => c.k);
HOJAS.Pedidos.push(COLS_P);
const filaP = (o) => COLS_P.map(k => o[k] ?? "");
const filaW = (o) => COLS_WEB.map(k => o[k] ?? "");

let n = 0; const ok = (m) => { n++; console.log("  ✓", m); };

// Descuentos que se suman, cada uno redondeado aparte (igual que el checkout)
let r = api._calcularPedidoServidor([{ nombre: "Silla Plegable Director", categoria: "Camping", cantidad: 1 }], "", [10, 10]);
assert.equal(r.descuento, 6000); assert.equal(r.total, 24000);
ok("transferencia 10% + cupón 10% → $24.000 de $30.000");
r = api._calcularPedidoServidor([{ nombre: "Silla Plegable Director", categoria: "Camping", cantidad: 1 }], "", 10);
assert.equal(r.total, 27000);
ok("un número sigue funcionando como antes (10% → $27.000)");

// Cliente nuevo
assert.deepEqual(api._cuponWeb({ cupon: " gracias10 ", email: "nuevo@x.com", telefono: "11 5555-0000", dni: "30111222" }), { pct: 10, codigo: "GRACIAS10" });
ok("cliente nuevo: el código se acepta (minúsculas y espacios también)");
assert.ok(api._cuponWeb({ cupon: "OTRO", email: "a@b.com" }).error);
ok("código inexistente → error");
assert.deepEqual(api._cuponWeb({ email: "a@b.com" }), { pct: 0, codigo: "" });
ok("sin código → sin descuento ni error");

// Ya compró por transferencia (mismo teléfono con otro formato)
HOJAS["Pedidos externos"].push(filaW({ email: "otra@x.com", telefono: "+54 9 11 4444-3333", dni: "", estado: "Pendiente" }));
assert.ok(api._yaComproEnLaWeb("distinto@x.com", "1144443333", ""));
assert.ok(api._cuponWeb({ cupon: "GRACIAS10", email: "distinto@x.com", telefono: "11 4444 3333" }).error);
ok("ya tiene un pedido por transferencia (mismo teléfono) → rechazado");

// Pedido de transferencia cancelado: no cuenta
HOJAS["Pedidos externos"].push(filaW({ email: "cancelo@x.com", telefono: "", dni: "", estado: "Cancelado" }));
assert.equal(api._yaComproEnLaWeb("cancelo@x.com", "", ""), false);
ok("pedido cancelado → puede usar el cupón");

// Mercado Pago: pagado cuenta (por DNI); link sin pagar no
HOJAS.Pedidos.push(filaP({ cliente: "Ana", telefono: "", notas: "MercadoPago · ref: vsb-1 · email: ana@x.com", estado: "Pagado", dni: "28999888" }));
HOJAS.Pedidos.push(filaP({ cliente: "Beto", telefono: "1166667777", notas: "MercadoPago · ref: vsb-2 · email: beto@x.com", estado: "Pendiente" }));
assert.ok(api._yaComproEnLaWeb("", "", "28.999.888"));
assert.ok(api._yaComproEnLaWeb("ana@x.com", "", ""));
ok("compra pagada con Mercado Pago (por DNI o mail) → rechazado");
assert.equal(api._yaComproEnLaWeb("beto@x.com", "1166667777", ""), false);
ok("link de Mercado Pago sin pagar → no cuenta como compra");

// Pedido cargado a mano en el CRM (venta de Mercado Libre / WhatsApp): no cuenta
HOJAS.Pedidos.push(filaP({ cliente: "Caro", telefono: "1177778888", notas: "Venta Mercado Libre", estado: "Entregado" }));
assert.equal(api._yaComproEnLaWeb("", "1177778888", ""), false);
ok("compra de Mercado Libre cargada en el CRM → igual puede usar el cupón");

console.log(`\n${n} pruebas OK`);
