// Visitas de la web para la oficina (pedido 21/12/2026): conteo diario por fuente, sin datos personales.
// Caché y planilla simuladas; no toca Google ni producción.
//   node tests/visitas.test.mjs
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import assert from "node:assert/strict";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const src  = readFileSync(join(root, "crm", "Codigo.gs"), "utf8");
const HOJAS = {};
const fakeSheet = (name) => ({
  getName: () => name, getLastRow: () => HOJAS[name].length, setFrozenRows() {},
  appendRow: (v) => { HOJAS[name].push(v.slice()); },
  getDataRange: () => ({ getValues: () => HOJAS[name].map(r => r.slice()) }),
  getRange: (r, c, nr, nc) => ({ setValues: (vals) => { vals.forEach((fila, i) => fila.forEach((v, j) => { HOJAS[name][r - 1 + i][c - 1 + j] = v; })); } }),
});
const fakeSS = {
  getSheets: () => Object.keys(HOJAS).map(fakeSheet),
  getSheetByName: (n) => (HOJAS[n] ? fakeSheet(n) : null),
  insertSheet: (n) => { HOJAS[n] = []; return fakeSheet(n); },
};
const CACHE = {};
const cache = {
  get: (k) => (k in CACHE ? CACHE[k] : null), put: (k, v) => { CACHE[k] = String(v); }, remove: (k) => { delete CACHE[k]; },
  getAll: (ks) => Object.fromEntries(ks.filter(k => k in CACHE).map(k => [k, CACHE[k]])),
  putAll: (o) => Object.assign(CACHE, o), removeAll: (ks) => ks.forEach(k => delete CACHE[k]),
};
let lockLibre = true;
const pad = (n) => String(n).padStart(2, "0");
const stubs = {
  PropertiesService: { getScriptProperties: () => ({ getProperty: () => "" }) },
  SpreadsheetApp: { openById: () => fakeSS },
  CacheService: { getScriptCache: () => cache },
  LockService: { getScriptLock: () => ({ waitLock() {}, tryLock: () => lockLibre, releaseLock() {} }) },
  UrlFetchApp: { fetch: () => { throw new Error("sin red en tests"); } },
  Utilities: { formatDate: (d) => `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}`,
    getUuid: () => "x", base64Encode: () => "", base64Decode: () => "", newBlob: () => ({}),
    computeDigest: (a, s) => Array.from(String(s)).map(ch => ch.charCodeAt(0) % 128), DigestAlgorithm: { MD5: "MD5" }, Charset: { UTF_8: "UTF8" } },
  ContentService: {}, DriveApp: {}, Logger: { log() {} }, MailApp: {},
};
const api = new Function(...Object.keys(stubs), src +
  "\nreturn { tiendaVisita, visitasResumen, _visVolcar, SYSTEM_TABS, DATOS_HOJAS };")(...Object.values(stubs));

let n = 0; const ok = (m) => { n++; console.log("  ✓", m); };
const hoy = stubs.Utilities.formatDate(new Date());

assert.ok(api.SYSTEM_TABS.includes("Visitas") && api.DATOS_HOJAS.visitas);
ok("la pestaña Visitas no se toma como categoría de productos y vive en Supabase");

// Tres visitas: Instagram nueva desde anuncio, Google, una fuente rara → «otros»
api.tiendaVisita({ f: "instagram", n: "1", pago: "1" });
assert.equal(HOJAS.Visitas.length, 2, "la primera visita del día vuelca enseguida (no había volcado previo)");
api.tiendaVisita({ f: "google", n: "0", pago: "0" });
api.tiendaVisita({ f: "<script>", n: "0" });
assert.equal(HOJAS.Visitas[1][1], 1, "las siguientes esperan al volcado de los 10 minutos");
ok("cada visita se suma en la caché sin tomar el lock de los pedidos; se pasa a la planilla cada 10 minutos");

let r = api.visitasResumen({ dias: "7" });
assert.equal(r.ok, true);
assert.equal(r.dias.length, 7);
assert.equal(r.hasta, hoy);
const d = r.dias[6];
assert.deepEqual([d.visitas, d.nuevos, d.desdeAnuncios], [3, 1, 1]);
assert.equal(d.fuentes.instagram, 1); assert.equal(d.fuentes.google, 1); assert.equal(d.fuentes.otros, 1);
assert.equal(r.totales.visitas, 3);
assert.equal(r.dias[0].visitas, 0);
assert.equal(r.inicioMedicion, hoy);
ok("el resumen vuelca lo pendiente y devuelve los N días (con ceros), totales y fuentes; una fuente desconocida va a «otros»");

assert.equal(HOJAS.Visitas.length, 2, "un solo renglón por día");
api.tiendaVisita({ f: "directo", n: "1" });
CACHE.vis_volcado = "0";
api.tiendaVisita({ f: "directo" });
assert.equal(HOJAS.Visitas.length, 2);
assert.equal(HOJAS.Visitas[1][1], 5);
ok("los volcados siguientes suman sobre el mismo renglón del día (no lo pisan ni lo duplican)");

lockLibre = false;
CACHE.vis_volcado = "0";
api.tiendaVisita({ f: "tiktok" });
assert.equal(HOJAS.Visitas[1][1], 5, "con un pedido en curso no vuelca…");
lockLibre = true;
r = api.visitasResumen({});
assert.equal(r.dias.length, 30);
assert.equal(r.dias[29].visitas, 6, "…pero no se pierde: entra en el volcado siguiente");
ok("si hay un pedido usando el lock, el volcado espera y no se pierde ninguna visita");

assert.equal(api.visitasResumen({ dias: "999" }).dias.length, 90);
ok("como mucho 90 días por consulta");

assert.ok(/'visitas_resumen':1/.test(src), "visitas_resumen está entre las acciones que piden el token del panel");
assert.ok(!/'visita':1/.test(src), "la acción pública «visita» no pide token (la manda la tienda)");
ok("el resumen pide el token del panel (el mismo que usa la oficina); la visita es pública");

// Tope contra el inflado: más de 300 por minuto no suman
const antes = api.visitasResumen({}).totales.visitas;
for (let i = 0; i < 320; i++) api.tiendaVisita({ f: "facebook" });
assert.ok(api.visitasResumen({}).totales.visitas - antes <= 300);
ok("tope de 300 visitas por minuto para que no se puedan inflar los números");

console.log(`\n${n} pruebas OK`);
