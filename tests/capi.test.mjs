// API de Conversiones de Meta: la compra se manda cuando el pedido queda cobrado, una sola vez, con el mismo
// event_id que la web y los datos hasheados. Supabase, Mercado Pago y Meta simulados: no toca nada real.
//   node tests/capi.test.mjs
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
let n = 0; const ok = (m) => { n++; console.log("  ✓", m); };
const resp = (code, body) => ({ getResponseCode: () => code, getContentText: () => body === undefined ? "" : JSON.stringify(body) });

function crearEntorno({ pagosMP = {}, busquedaRef = {}, token = "EAAtoken", metaCodigo = 200 } = {}) {
  const db = {
    categorias: [{ nombre: "Camping", orden: 0, visible: true }],
    productos: [{ id: 1, categoria: "Camping", nombre: "Silla", orden: 0 }, { id: 2, categoria: "Camping", nombre: "Mesa", orden: 1 }],
    variantes: [
      { id: 10, producto_id: 1, color: "Azul", talle: "", precio: 30000, precio_descuento: null, stock: true, stock_cantidad: 3, orden: 0 },
      { id: 11, producto_id: 1, color: "Rojo", talle: "", precio: 30000, precio_descuento: null, stock: true, stock_cantidad: 5, orden: 1 },
      { id: 20, producto_id: 2, color: "", talle: "", precio: 50000, precio_descuento: null, stock: true, stock_cantidad: null, orden: 0 }],
    crm_filas: [],
  };
  let nextId = 1; const telegram = [], mp = [], meta = [];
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
  const props = { FUENTE_PRODUCTOS: "supabase", SUPABASE_SECRET: "sb_secret_test", MP_ACCESS_TOKEN: "TEST-mp", TG_TOKEN: "tg", TG_CHAT: "1", META_CAPI_TOKEN: token };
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
      if (url.includes("graph.facebook.com")) { meta.push({ url, opt, cuerpo: JSON.parse(opt.payload) }); return resp(metaCodigo, metaCodigo === 200 ? { events_received: 1 } : { error: { message: "token" } }); }
      if (url.includes("supabase.co")) return sb(url, opt);
      return resp(200, {});
    }, fetchAll: () => [] },
    Utilities: { formatDate: () => "2026-12-10 12:00", getUuid: () => "u", base64Encode: () => "", computeDigest: (a, t) => [...createHash("sha256").update(String(t), "utf8").digest()].map(b => (b > 127 ? b - 256 : b)), DigestAlgorithm: {}, Charset: {} },
    ContentService: {}, DriveApp: {}, Logger: { log() {} }, MailApp: {}, ScriptApp: {},
  };
  const gs = new Function(...Object.keys(stubs), readFileSync(join(root, "crm/Codigo.gs"), "utf8") +
    "\nreturn { _stockAnotar, _stockPorEstado, _actualizarEstadoPedido, _confirmarPagoMP, _capiCompra, _capiProbar, _slugMeta, agregar, hoja, ss };")(...Object.values(stubs));
  const cant = id => db.variantes.find(v => v.id === id).stock_cantidad;
  const stockDe = id => db.variantes.find(v => v.id === id).stock;
  const libro = () => db.crm_filas.filter(f => f.hoja === "stock vendido").sort((a, b) => a.orden - b.orden).map(f => f.valores);
  const avisos = () => JSON.parse(cache.get("push_eventos") || "[]").map(e => e.t);
  return { gs, db, telegram, mp, meta, cant, stockDe, libro, avisos };
}
const sha = t => createHash("sha256").update(t, "utf8").digest("hex");
const items = (q = 1) => [{ nombre: "Silla", categoria: "Camping", color: "Azul", talle: "", qty: q }];

{
  const { gs, meta } = crearEntorno();
  gs.agregar("Pedidos", { cliente: "Ana Gómez", telefono: "11 4945-7266", monto: 30000, estado: "Pendiente",
    notas: "MercadoPago · ref: vsb-900 · email: ana@ejemplo.com" });
  gs._stockAnotar("vsb-900", items(1));
  const pago = { id: 777, status: "approved", external_reference: "vsb-900", transaction_amount: 30000 };
  assert.equal(gs._confirmarPagoMP(pago).estado, "confirmado");
  assert.equal(meta.length, 1);
  const ev = meta[0].cuerpo.data[0];
  assert.match(meta[0].url, /graph\.facebook\.com\/v[\d.]+\/1446799197056704\/events$/);
  assert.equal(meta[0].opt.headers.Authorization, "Bearer EAAtoken");
  assert.ok(!meta[0].opt.payload.includes("EAAtoken"), "el token no va en el cuerpo");
  assert.equal(ev.event_name, "Purchase"); assert.equal(ev.event_id, "pedido-vsb-900");
  assert.equal(ev.custom_data.currency, "ARS"); assert.equal(ev.custom_data.value, 30000);
  assert.deepEqual(ev.custom_data.content_ids, ["silla"]);
  ok("Mercado Pago aprobado → Purchase a Meta con event_id «pedido-<ref>», ARS, valor y el id del feed");
  assert.deepEqual(ev.user_data.em, [sha("ana@ejemplo.com")]);
  assert.deepEqual(ev.user_data.ph, [sha("541149457266")]);
  assert.deepEqual(ev.user_data.fn, [sha("ana")]);
  assert.ok(!JSON.stringify(ev).includes("ana@ejemplo.com") && !JSON.stringify(ev).includes("4945"));
  ok("email, teléfono y nombre viajan solo hasheados (SHA-256), nunca en texto");
  gs._confirmarPagoMP({ ...pago, id: 778 });
  gs._stockPorEstado("vsb-900", "En camino", "Confirmado");
  assert.equal(meta.length, 1);
  ok("otro aviso de pago o pasar a En camino no manda la compra otra vez");
}
{
  const { gs, meta } = crearEntorno();
  gs._stockAnotar("VSB-1700000000000", items(2));
  // Transferencia: la fila vive en «Pedidos externos»; la simulación no tiene esa pestaña → se usa el respaldo
  gs.agregar("Pedidos", { cliente: "Beto", monto: 60000, estado: "Pendiente", notas: "Transferencia · ref: VSB-1700000000000" });
  gs._stockPorEstado("VSB-1700000000000", "Confirmado", "Pendiente");
  assert.equal(meta.length, 1); assert.equal(meta[0].cuerpo.data[0].event_id, "pedido-VSB-1700000000000");
  assert.equal(meta[0].cuerpo.data[0].custom_data.contents[0].quantity, 2);
  ok("transferencia marcada pagada → Purchase con el número de pedido que usó la web");
  gs._stockPorEstado("VSB-1700000000000", "Entregado", "En camino");
  assert.equal(meta.length, 1);
  ok("cambios entre estados pagados no repiten el envío");
}
{
  const { gs, meta } = crearEntorno();
  const id = gs.agregar("Pedidos", { cliente: "Caro Díaz", telefono: "1155554444", monto: 45000, estado: "Pendiente", notas: "Venta por WhatsApp" });
  gs._actualizarEstadoPedido({ id, estado: "Confirmado" });
  assert.equal(meta.length, 1);
  const ev = meta[0].cuerpo.data[0];
  assert.equal(ev.action_source, "chat"); assert.equal(ev.event_source_url, undefined);
  assert.equal(ev.event_id, "pedido-crm-" + id); assert.equal(ev.custom_data.value, 45000);
  ok("venta por WhatsApp cargada a mano y marcada pagada → Purchase como venta por chat");
}
{
  const { gs, meta } = crearEntorno({ token: "" });
  gs.agregar("Pedidos", { cliente: "Ana", monto: 30000, estado: "Pendiente", notas: "MercadoPago · ref: vsb-1" });
  gs._stockAnotar("vsb-1", items(1));
  assert.equal(gs._confirmarPagoMP({ id: 1, status: "approved", external_reference: "vsb-1", transaction_amount: 30000 }).estado, "confirmado");
  assert.equal(meta.length, 0);
  ok("sin META_CAPI_TOKEN no se manda nada y el pago se confirma igual");
}
{
  const { gs, meta, cant } = crearEntorno({ metaCodigo: 400 });
  gs.agregar("Pedidos", { cliente: "Ana", monto: 30000, estado: "Pendiente", notas: "MercadoPago · ref: vsb-2" });
  gs._stockAnotar("vsb-2", items(1));
  assert.equal(gs._confirmarPagoMP({ id: 2, status: "approved", external_reference: "vsb-2", transaction_amount: 30000 }).estado, "confirmado");
  assert.equal(cant(10), 2); assert.equal(meta.length, 1);
  ok("si Meta rechaza el evento, el pago y el stock siguen normales (la falla queda en «Errores»)");
}
{
  const { gs, meta } = crearEntorno();
  assert.equal(gs._capiProbar({ codigo: "hola" }).ok, false);
  const r = gs._capiProbar({ codigo: "TEST12345" });
  assert.equal(r.ok, true); assert.equal(meta[0].cuerpo.test_event_code, "TEST12345");
  ok("capi_probar manda una compra de prueba solo a «Probar eventos» con el código TEST…");
  assert.equal(gs._slugMeta("Sillón Inflable Bestway 2 Cuerpos"), "sillon-inflable-bestway-2-cuerpos");
  ok("el id de producto coincide con el del feed y el píxel");
}
console.log(`\n${n} pruebas OK`);
