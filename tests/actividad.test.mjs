// Actividad de la cuenta (pedido del dueño 21/12/2026): resumen de compras, lo gastado, lo más visto y favoritos,
// guardados en la cuenta para verlos desde cualquier dispositivo. Planilla simulada; no toca Google ni producción.
//   node tests/actividad.test.mjs
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import assert from "node:assert/strict";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const src  = readFileSync(join(root, "crm", "Codigo.gs"), "utf8");
const COLS_WEB = ["timestamp","orderNumber","nombre","apellido","email","telefono","dni","metodoEntrega","metodoPago",
  "provincia","localidad","calle","numeroCalle","piso","cp","productos","subtotal","descuento","total","observaciones","estado","utm"];
const HOJAS = { "Pedidos externos": [COLS_WEB], Pedidos: [] };
let escrituras = 0;
const fakeSheet = (name) => ({
  getName: () => name, getLastRow: () => HOJAS[name].length, setFrozenRows() {},
  appendRow: (v) => { escrituras++; HOJAS[name].push(v.slice()); },
  getDataRange: () => ({ getValues: () => HOJAS[name].map(r => r.slice()) }),
  getRange: (r, c, nr, nc) => ({ setValues: (vals) => { escrituras++; vals.forEach((fila, i) => fila.forEach((v, j) => { HOJAS[name][r - 1 + i][c - 1 + j] = v; })); } }),
});
const fakeSS = {
  getSheets: () => Object.keys(HOJAS).map(fakeSheet),
  getSheetByName: (n) => (HOJAS[n] ? fakeSheet(n) : null),
  insertSheet: (n) => { HOJAS[n] = []; return fakeSheet(n); },
};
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
// La sesión se simula: "tok-ana" es la cuenta de ana@x.com; cualquier otro token está vencido
const api = new Function(...Object.keys(stubs), src +
  "\n_sesionEmail = function(t) { return t === 'tok-ana' ? 'ana@x.com' : ''; };" +
  "\nreturn { tiendaMiActividad, TABS, SYSTEM_TABS, DATOS_HOJAS };")(...Object.values(stubs));
HOJAS.Pedidos.push(api.TABS["Pedidos"].map(c => c.k));
const filaW = (o) => COLS_WEB.map(k => o[k] ?? "");

let n = 0; const ok = (m) => { n++; console.log("  ✓", m); };
const act = (o) => api.tiendaMiActividad(Object.assign({ token: "tok-ana" }, o));

assert.ok(api.SYSTEM_TABS.includes("Actividad") && api.DATOS_HOJAS.actividad);
ok("la pestaña Actividad no se toma como categoría de productos y vive en Supabase");

assert.deepEqual(api.tiendaMiActividad({ token: "otro" }), { ok: false, error: "sesion" });
ok("sin sesión válida → error «sesion» (no se ve la actividad de nadie)");

// Primer celular: favoritos viejos (sin fecha de cambio) y dos productos vistos
let r = act({ favoritos: ["inflables|pileta 3 anillos", 57], favT: 0,
  vistos: [{ k: "inflables|pileta 3 anillos", n: 3, t: 1000 }, { k: "playa|sombrilla", n: 1, t: 2000 }] });
assert.deepEqual(r.favoritos, ["inflables|pileta 3 anillos", 57]);
assert.ok(r.favT > 0);
assert.equal(r.vistos.length, 2);
assert.equal(r.resumen, undefined);
ok("favoritos que ya tenía en el celular se suben a la cuenta (también los viejos guardados por número)");
const favT1 = r.favT;

// La compu, sin nada guardado: recibe lo de la cuenta
r = act({ favoritos: [], favT: 0, vistos: [] });
assert.deepEqual(r.favoritos, ["inflables|pileta 3 anillos", 57]);
assert.equal(r.vistos.length, 2);
ok("otro dispositivo vacío recibe los favoritos y lo visto de la cuenta");

// En la compu saca uno (cambio más nuevo) → gana la compu
r = act({ favoritos: [57], favT: favT1 + 5000, vistos: [] });
assert.deepEqual(r.favoritos, [57]);
// El celular manda su lista vieja con la fecha vieja → no pisa
r = act({ favoritos: ["inflables|pileta 3 anillos", 57], favT: favT1, vistos: [] });
assert.deepEqual(r.favoritos, [57]);
ok("favoritos: gana el cambio más nuevo; una lista vieja no vuelve a poner lo que sacó");

// Mandar lo mismo dos veces no suma vistas
r = act({ vistos: [{ k: "inflables|pileta 3 anillos", n: 3, t: 1000 }] });
assert.equal(r.vistos.find(v => v.k === "inflables|pileta 3 anillos").n, 3);
r = act({ vistos: [{ k: "inflables|pileta 3 anillos", n: 5, t: 9000 }] });
const v = r.vistos.find(v => v.k === "inflables|pileta 3 anillos");
assert.equal(v.n, 5); assert.equal(v.t, 9000);
assert.equal(r.vistos[0].k, "inflables|pileta 3 anillos");
ok("vistos: repetir la misma sincronización no infla la cuenta; queda la mayor cantidad y lo último visto primero");

// Datos raros: se limpian y se limitan
const muchos = Array.from({ length: 300 }, (_, i) => "cat|p" + i);
r = act({ favoritos: muchos.concat(["<script>x"]), favT: Date.now() + 30000, vistos: [{ k: "a|<b>", n: -4, t: 1 }, null, "x"] });
assert.equal(r.favoritos.length, 200);
assert.ok(r.vistos.every(v => !/[<>]/.test(v.k) && v.n >= 1));
r = act({ favT: Date.now() + 10 * 864e5, favoritos: ["cat|p1"] });
assert.deepEqual(r.favoritos, ["cat|p1"]); assert.ok(r.favT <= Date.now());
r = act({ favT: Date.now() + 1000, favoritos: ["cat|p2"] });
assert.deepEqual(r.favoritos, ["cat|p2"]);
ok("se limitan a 200 favoritos y sin < >; un reloj adelantado no deja bloqueados los cambios de otro dispositivo");

// Una sola fila por cuenta
assert.equal(HOJAS.Actividad.filter(f => f[0] === "ana@x.com").length, 1);
const antes = escrituras; act({ vistos: [] }); assert.equal(escrituras, antes);
ok("una fila por cuenta, y si no cambió nada no se escribe");

// Compras: solo con compras:true; lo gastado suma solo lo pagado
HOJAS["Pedidos externos"].push(
  filaW({ timestamp: "2026-12-01T10:00:00.000Z", orderNumber: "VSB-1", email: "ana@x.com", productos: "Pileta x1", total: 30000, metodoPago: "transferencia", estado: "Entregado" }),
  filaW({ timestamp: "2026-12-10T10:00:00.000Z", orderNumber: "VSB-2", email: "ANA@x.com", productos: "Sombrilla x1", total: 12000, metodoPago: "transferencia", estado: "Pendiente" }),
  filaW({ timestamp: "2026-12-05T10:00:00.000Z", orderNumber: "VSB-3", email: "ana@x.com", productos: "Silla x2", total: 8000, metodoPago: "transferencia", estado: "Cancelado" }),
  filaW({ timestamp: "2026-12-06T10:00:00.000Z", orderNumber: "VSB-4", email: "otro@x.com", productos: "Mesa", total: 99000, metodoPago: "transferencia", estado: "Entregado" }),
);
r = act({ compras: true });
assert.deepEqual(r.resumen, { compras: 1, pedidos: 3, gastado: 30000, ultima: "2026-12-10T10:00:00.000Z" });
assert.deepEqual(r.compras.map(o => o.numero), ["VSB-2", "VSB-3", "VSB-1"]);
assert.ok(r.compras.every(o => !("seguimiento" in o) && !("cancelable" in o)));
ok("gastado = solo pedidos pagados ($30.000; no cuenta el pendiente ni el cancelado ni pedidos de otra persona)");

console.log(`\n${n} pruebas OK`);
