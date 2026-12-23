// Stock que se descuenta solo al cobrar, link de MP que vence a las 48 h y «En camino/Entregado» solo pagos
// (DEC-VSB-029). Supabase y Mercado Pago simulados: no toca nada real.
//   node tests/stock.test.mjs
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import assert from "node:assert/strict";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
let n = 0; const ok = (m) => { n++; console.log("  ✓", m); };
const resp = (code, body) => ({ getResponseCode: () => code, getContentText: () => body === undefined ? "" : JSON.stringify(body) });

function crearEntorno({ pagosMP = {}, busquedaRef = {} } = {}) {
  const db = {
    categorias: [{ nombre: "Camping", orden: 0, visible: true }],
    productos: [{ id: 1, categoria: "Camping", nombre: "Silla", orden: 0 }, { id: 2, categoria: "Camping", nombre: "Mesa", orden: 1 }],
    variantes: [
      { id: 10, producto_id: 1, color: "Azul", talle: "", precio: 30000, precio_descuento: null, stock: true, stock_cantidad: 3, orden: 0 },
      { id: 11, producto_id: 1, color: "Rojo", talle: "", precio: 30000, precio_descuento: null, stock: true, stock_cantidad: 5, orden: 1 },
      { id: 20, producto_id: 2, color: "", talle: "", precio: 50000, precio_descuento: null, stock: true, stock_cantidad: null, orden: 0 }],
    crm_filas: [],
  };
  let nextId = 1; const telegram = [], mp = [];
  function sb(url, opt = {}) {
    const u = new URL(url), tabla = u.pathname.replace("/rest/v1/", ""), metodo = (opt.method || "get").toLowerCase();
    const filtros = [...u.searchParams].filter(([, v]) => v.startsWith("eq.")).map(([k, v]) => [k, v.slice(3)]);
    const T = db[tabla]; if (!T) return resp(404, { message: tabla });
    const sel = T.filter(r => filtros.every(([c, v]) => String(r[c]) === v));
    const body = opt.payload ? JSON.parse(opt.payload) : undefined;
    if (metodo === "post") { const nuevas = [].concat(body).map(f => ({ id: nextId++, ...JSON.parse(JSON.stringify(f)) })); T.push(...nuevas);
      return resp(201, (opt.headers.Prefer || "").includes("representation") ? nuevas.map(x => ({ id: x.id })) : undefined); }
    if (metodo === "patch") { sel.forEach(r => Object.assign(r, JSON.parse(JSON.stringify(body)))); return resp(204); }
    if (metodo === "delete") { sel.forEach(r => T.splice(T.indexOf(r), 1)); return resp(204); }
    const cols = decodeURIComponent(u.searchParams.get("select") || "");
    let data = sel.map(r => ({ ...r }));
    if (tabla === "productos" && cols.includes("variantes(")) data.forEach(p => { p.variantes = db.variantes.filter(v => v.producto_id === p.id).map(v => ({ ...v })); });
    if (tabla === "crm_filas") data.sort((a, b) => a.orden - b.orden || a.id - b.id);
    const desde = Number(u.searchParams.get("offset") || 0), lim = Number(u.searchParams.get("limit") || 1e9);
    return resp(200, data.slice(desde, desde + lim));
  }
  const props = { FUENTE_PRODUCTOS: "supabase", SUPABASE_SECRET: "sb_secret_test", MP_ACCESS_TOKEN: "TEST-mp", TG_TOKEN: "tg", TG_CHAT: "1" };
  const cache = new Map();
  const lock = () => ({ waitLock() {}, tryLock: () => true, releaseLock() {} });
  const stubs = {
    PropertiesService: { getScriptProperties: () => ({ getProperty: k => props[k] || "", setProperty: (k, v) => { props[k] = v; } }) },
    SpreadsheetApp: { openById: () => ({ getSheets: () => [], getSheetByName: () => null }) },
    CacheService: { getScriptCache: () => ({ get: k => cache.has(k) ? cache.get(k) : null, put: (k, v) => cache.set(k, v), remove: k => cache.delete(k) }) },
    LockService: { getScriptLock: lock, getUserLock: lock },
    UrlFetchApp: { fetch: (url, opt = {}) => {
      if (url.includes("api.telegram.org")) { telegram.push(decodeURIComponent(String(opt.payload && (opt.payload.text || JSON.stringify(opt.payload))))); return resp(200, {}); }
      if (url.startsWith("https://api.mercadopago.com")) {
        mp.push({ url, opt });
        if (url.includes("/checkout/preferences")) return resp(201, { init_point: "https://mp/pagar" });
        const m = url.match(/payments\/(\d+)/); if (m) return pagosMP[m[1]] ? resp(200, pagosMP[m[1]]) : resp(404, {});
        const r = url.match(/external_reference=([^&]+)/); if (r) return resp(200, { results: busquedaRef[decodeURIComponent(r[1])] || [] });
        return resp(200, { results: [] });
      }
      if (url.includes("supabase.co")) return sb(url, opt);
      return resp(200, {});
    }, fetchAll: () => [] },
    Utilities: { formatDate: () => "2026-12-10 12:00", getUuid: () => "u", base64Encode: () => "", computeDigest: () => [], DigestAlgorithm: {}, Charset: {} },
    ContentService: {}, DriveApp: {}, Logger: { log() {} }, MailApp: {}, ScriptApp: {},
  };
  const gs = new Function(...Object.keys(stubs), readFileSync(join(root, "crm/Codigo.gs"), "utf8") +
    "\nreturn { crearPreferencia, _stockAnotar, _stockMover, _stockPorEstado, _actualizarEstadoPedido, _confirmarPagoMP, _reembolsoMP, _cancelarPendientesVencidos, _fechaMP, agregar, hoja, ss };")(...Object.values(stubs));
  const cant = id => db.variantes.find(v => v.id === id).stock_cantidad;
  const stockDe = id => db.variantes.find(v => v.id === id).stock;
  const libro = () => db.crm_filas.filter(f => f.hoja === "stock vendido").sort((a, b) => a.orden - b.orden).map(f => f.valores);
  const avisos = () => JSON.parse(cache.get("push_eventos") || "[]").map(e => e.t);
  return { gs, db, telegram, mp, cant, stockDe, libro, avisos };
}
const items = (q = 1) => [{ nombre: "Silla", categoria: "Camping", color: "Azul", talle: "", qty: q }];

{
  const { gs, cant, libro } = crearEntorno();
  gs._stockAnotar("VSB-1", items(2));
  assert.equal(cant(10), 3); assert.equal(libro()[1][4], "Pendiente");
  ok("al crear el pedido solo se anotan los productos: el stock no se toca hasta cobrar");
  gs._stockPorEstado("VSB-1", "Confirmado");
  assert.equal(cant(10), 1); assert.equal(libro()[1][4], "Descontado"); assert.match(libro()[1][5], /3 → 1/);
  ok("al marcarlo pagado se descuentan las unidades de ESA variante (3 → 1)");
  gs._stockPorEstado("VSB-1", "En camino"); gs._stockPorEstado("VSB-1", "Entregado");
  assert.equal(cant(10), 1); assert.equal(cant(11), 5);
  ok("En camino / Entregado después de pagado no vuelven a descontar; el Rojo no se toca");
  gs._stockPorEstado("VSB-1", "Cancelado");
  assert.equal(cant(10), 3); assert.equal(libro()[1][4], "Repuesto");
  ok("cancelado después de pagado → se reponen las unidades");
  gs._stockPorEstado("VSB-1", "Eliminado");
  assert.equal(cant(10), 3);
  ok("reponer dos veces no suma de más");
}
{
  const { gs, cant, stockDe, telegram } = crearEntorno();
  gs._stockAnotar("VSB-2", items(3));
  gs._stockPorEstado("VSB-2", "Confirmado");
  assert.equal(cant(10), 0); assert.equal(stockDe(10), false);
  assert.ok(telegram.some(t => /Se agotó/.test(t)));
  ok("si llega a 0 queda sin stock (deja de verse en la tienda) y avisa por Telegram");
  gs._stockAnotar("VSB-3", items(2));
  gs._stockPorEstado("VSB-3", "Confirmado");
  assert.equal(cant(10), 0); assert.ok(telegram.some(t => /pero había 0/.test(t)));
  ok("si se vendió más de lo que había, queda en 0 y avisa para revisar");
}
{
  const { gs, cant, libro } = crearEntorno();
  gs._stockAnotar("VSB-4", [{ nombre: "Mesa", categoria: "Camping", color: "", talle: "", qty: 1 }]);
  gs._stockPorEstado("VSB-4", "Confirmado");
  assert.equal(cant(20), null); assert.match(libro()[1][5], /sin cantidad cargada/);
  ok("variante sin cantidad cargada (solo con/sin stock) no se toca");
  gs._stockAnotar("VSB-5", items(1));
  gs._stockPorEstado("VSB-5", "Cancelado");
  assert.equal(cant(10), 3);
  ok("cancelado antes de pagar → no hay nada que reponer");
  gs._stockPorEstado("VSB-5", "Confirmado");
  assert.equal(cant(10), 2);
  ok("pedido recuperado y pagado después → descuenta");
}
{
  const pagos = { "777": { id: 777, status: "approved", external_reference: "vsb-900", transaction_amount: 30000 },
                  "778": { id: 778, status: "refunded", external_reference: "vsb-900", transaction_amount: 30000 } };
  const { gs, cant, db } = crearEntorno({ pagosMP: pagos });
  gs.agregar("Pedidos", { cliente: "Ana", monto: 30000, estado: "Pendiente", notas: "MercadoPago · ref: vsb-900" });
  gs._stockAnotar("vsb-900", items(1));
  assert.equal(gs._confirmarPagoMP(pagos["777"]).estado, "confirmado");
  assert.equal(cant(10), 2);
  ok("pago de Mercado Pago aprobado → confirma y descuenta");
  gs._reembolsoMP(pagos["778"]);
  assert.equal(cant(10), 3);
  ok("reembolso total de Mercado Pago → cancela y repone");
}
{
  const { gs, db, cant } = crearEntorno();
  const id = gs.agregar("Pedidos", { cliente: "Beto", monto: 30000, estado: "Pendiente", notas: "MercadoPago · ref: vsb-901" });
  gs._stockAnotar("vsb-901", items(1));
  let r = gs._actualizarEstadoPedido({ id, estado: "Entregado" });
  assert.equal(r.ok, false); assert.match(r.error, /todavía no está pago/);
  r = gs._actualizarEstadoPedido({ id, estado: "En camino" });
  assert.equal(r.ok, false); assert.equal(cant(10), 3);
  ok("pedido sin pagar → no se puede pasar a En camino ni a Entregado");
  assert.equal(gs._actualizarEstadoPedido({ id, estado: "Confirmado" }).updated, true);
  assert.equal(cant(10), 2);
  assert.equal(gs._actualizarEstadoPedido({ id, estado: "Entregado" }).ok, true);
  ok("marcado pagado desde el CRM → descuenta; después sí puede pasar a Entregado");
}
{
  const viejo = new Date(Date.now() - 50 * 3600000), nuevo = new Date(Date.now() - 2 * 3600000);
  const { gs, db } = crearEntorno({ busquedaRef: { "vsb-b": [{ status: "pending" }] } });
  gs.agregar("Pedidos", { fecha: viejo, cliente: "A", monto: 1, estado: "Pendiente", notas: "MercadoPago · ref: vsb-a" });
  gs.agregar("Pedidos", { fecha: viejo, cliente: "B", monto: 1, estado: "Pendiente", notas: "MercadoPago · ref: vsb-b" });
  gs.agregar("Pedidos", { fecha: nuevo, cliente: "C", monto: 1, estado: "Pendiente", notas: "MercadoPago · ref: vsb-c" });
  gs.agregar("Pedidos", { fecha: viejo, cliente: "D", monto: 1, estado: "Pendiente", notas: "Venta por WhatsApp" });
  assert.equal(gs._cancelarPendientesVencidos(), 1);
  const est = gs.hoja("Pedidos").getDataRange().getValues().slice(1).map(f => [f[2], f[6], f[7]]);
  assert.deepEqual(est.map(e => e[1]), ["Cancelado", "Pendiente", "Pendiente", "Pendiente"]);
  assert.match(est[0][2], /venció el link de pago \(48 h\)/);
  ok("Pendiente de MP con más de 48 h y sin pago → Cancelado; con pago en proceso, reciente o cargado a mano → no se toca");
}
{
  const { gs, mp } = crearEntorno();
  assert.equal(gs._fechaMP(Date.UTC(2026, 11, 10, 18, 0, 0)), "2026-12-10T15:00:00.000-03:00");
  const r = gs.crearPreferencia({ conocio: "Redes sociales · Instagram", items: JSON.stringify([{ nombre: "Silla", categoria: "Camping", color: "Azul", qty: 1 }]), email: "a@b.com", nombre: "Ana", ref: "vsb-777" });
  assert.equal(r.ok, true);
  const pref = JSON.parse(mp.find(x => x.url.includes("/checkout/preferences")).opt.payload);
  assert.equal(pref.expires, true);
  const horas = (new Date(pref.expiration_date_to) - new Date(pref.expiration_date_from)) / 3600000;
  assert.ok(horas > 47.9 && horas < 48.1);
  ok("el link de Mercado Pago vence a las 48 h (hora de Argentina)");
}
{
  const pagos = { "555": { id: 555, status: "approved", external_reference: "vsb-555", transaction_amount: 33000 } };
  const { gs, telegram, avisos } = crearEntorno({ pagosMP: pagos });
  gs.crearPreferencia({ conocio: "Redes sociales · Instagram", items: JSON.stringify([{ nombre: "Silla", categoria: "Camping", color: "Azul", qty: 1 }]), email: "a@b.com", nombre: "Ana", ref: "vsb-555" });
  assert.equal(avisos().length, 0); assert.equal(telegram.filter(t => /Nuevo pedido/.test(t)).length, 1);
  ok("pedido de Mercado Pago armado y sin pagar: no manda notificación al celular (un solo Telegram)");
  assert.equal(gs._confirmarPagoMP(pagos["555"]).estado, "confirmado");
  assert.notEqual(gs._confirmarPagoMP(pagos["555"]).estado, "confirmado");
  assert.equal(avisos().filter(t => /Venta pagada/.test(t)).length, 1);
  ok("al pagarse llega UNA sola notificación «Venta pagada», aunque Mercado Pago avise dos veces");
}
console.log(`\n${n} pruebas OK`);
