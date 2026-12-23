// Arreglos de la auditoría del CRM (v37): stock con avance por producto, cancelaciones de pedidos ya enviados,
// datos frescos después del lock, topes de largo en createOrder, «Link de pago vencido» y ref de MP exacta.
// Supabase, Mercado Pago y Telegram simulados: no toca nada real.
//   node tests/auditoria-crm.test.mjs
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import assert from "node:assert/strict";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
let n = 0; const ok = (m) => { n++; console.log("  ✓", m); };
const resp = (code, body) => ({ getResponseCode: () => code, getContentText: () => body === undefined ? "" : JSON.stringify(body) });
const FUNCIONES = "crearPedido, misPedidos, _stockAnotar, _stockPorEstado, _actualizarEstadoPedido, _confirmarPagoMP, " +
  "_reembolsoMP, _cancelarPendientesVencidos, _notaTieneRef, _estadoPagoWeb, agregar, hoja, TABS";

function crearEntorno({ busquedaRef = {} } = {}) {
  const db = {
    categorias: [{ nombre: "Camping", orden: 0, visible: true }],
    productos: [{ id: 1, categoria: "Camping", nombre: "Silla", orden: 0 }],
    variantes: [
      { id: 10, producto_id: 1, color: "Azul", talle: "", precio: 30000, precio_descuento: null, stock: true, stock_cantidad: 3, orden: 0 },
      { id: 11, producto_id: 1, color: "Rojo", talle: "", precio: 30000, precio_descuento: null, stock: true, stock_cantidad: 5, orden: 1 }],
    crm_filas: [],
  };
  let nextId = 1; const telegram = [];
  const fallas = new Set();   // ids de variantes cuyo próximo PATCH falla (Supabase caído a mitad del pedido)
  function sb(url, opt = {}) {
    const u = new URL(url), tabla = u.pathname.replace("/rest/v1/", ""), metodo = (opt.method || "get").toLowerCase();
    const filtros = [...u.searchParams].filter(([, v]) => v.startsWith("eq.")).map(([k, v]) => [k, v.slice(3)]);
    const T = db[tabla]; if (!T) return resp(404, { message: tabla });
    const sel = T.filter(r => filtros.every(([c, v]) => String(r[c]) === v));
    const body = opt.payload ? JSON.parse(opt.payload) : undefined;
    if (metodo === "post") { const nuevas = [].concat(body).map(f => ({ id: nextId++, ...JSON.parse(JSON.stringify(f)) })); T.push(...nuevas);
      return resp(201, (opt.headers.Prefer || "").includes("representation") ? nuevas.map(x => ({ id: x.id })) : undefined); }
    if (metodo === "patch") {
      if (tabla === "variantes" && sel.some(r => fallas.has(r.id))) { sel.forEach(r => fallas.delete(r.id)); return resp(503, { message: "caída" }); }
      sel.forEach(r => Object.assign(r, JSON.parse(JSON.stringify(body)))); return resp(204);
    }
    if (metodo === "delete") { sel.forEach(r => T.splice(T.indexOf(r), 1)); return resp(204); }
    const cols = decodeURIComponent(u.searchParams.get("select") || "");
    let data = sel.map(r => JSON.parse(JSON.stringify(r)));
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
        const r = url.match(/external_reference=([^&]+)/); if (r) return resp(200, { results: busquedaRef[decodeURIComponent(r[1])] || [] });
        return resp(200, { results: [] });
      }
      if (url.includes("supabase.co")) return sb(url, opt);
      return resp(200, {});
    }, fetchAll: () => [] },
    Utilities: { formatDate: () => "2026-12-14 12:00", getUuid: () => "u", base64Encode: () => "", computeDigest: () => [], DigestAlgorithm: {}, Charset: {} },
    ContentService: {}, DriveApp: {}, Logger: { log() {} }, MailApp: {}, ScriptApp: {},
  };
  // Cada llamada es una "ejecución" nueva de Apps Script (su propia copia en memoria), con la misma base
  const nuevaEjecucion = () => new Function(...Object.keys(stubs), readFileSync(join(root, "crm/Codigo.gs"), "utf8") +
    "\nreturn { " + FUNCIONES + " };")(...Object.values(stubs));
  const cant = id => db.variantes.find(v => v.id === id).stock_cantidad;
  const filaStock = ref => db.crm_filas.filter(f => f.hoja === "stock vendido").map(f => f.valores).find(v => v[2] === ref);
  return { gs: nuevaEjecucion(), nuevaEjecucion, db, telegram, fallas, cant, filaStock };
}
const silla = (color, q = 1) => ({ nombre: "Silla", categoria: "Camping", color, talle: "", qty: q });
const pedidos = gs => {
  const cols = gs.TABS["Pedidos"].map(c => c.k);
  return gs.hoja("Pedidos").getDataRange().getValues().slice(1).map(f => ({ estado: f[cols.indexOf("estado")], notas: f[cols.indexOf("notas")] }));
};

// ─── 1. Avance por producto: un reintento solo procesa lo que falta ───
{
  const { gs, cant, filaStock, fallas, telegram } = crearEntorno();
  gs._stockAnotar("VSB-A", [silla("Azul"), silla("Rojo")]);
  fallas.add(11);                                   // Supabase se cae justo al descontar el Rojo
  gs._stockPorEstado("VSB-A", "Confirmado");
  assert.equal(cant(10), 2); assert.equal(cant(11), 5);
  assert.equal(filaStock("VSB-A")[4], "Pendiente");
  const items = JSON.parse(filaStock("VSB-A")[3]);
  assert.equal(items[0].p, 1); assert.equal(items[0].d, 1); assert.equal(items[1].p, undefined);
  assert.ok(telegram.some(t => /No se pudo descontar/.test(t)));
  ok("falla a mitad del pedido: el Azul quedó descontado y anotado; la fila sigue Pendiente y se avisa");
  gs._stockPorEstado("VSB-A", "Confirmado");
  assert.equal(cant(10), 2); assert.equal(cant(11), 4); assert.equal(filaStock("VSB-A")[4], "Descontado");
  ok("el reintento descuenta solo el Rojo (el Azul no se descuenta dos veces)");

  fallas.add(11);                                   // ahora falla al reponer el Rojo (el Azul ya se repuso)
  gs._stockPorEstado("VSB-A", "Cancelado", "Confirmado");
  assert.equal(cant(10), 3); assert.equal(cant(11), 4); assert.equal(filaStock("VSB-A")[4], "Descontado");
  assert.equal(JSON.parse(filaStock("VSB-A")[3])[0].r, 1);
  gs._stockPorEstado("VSB-A", "Cancelado", "Confirmado");
  assert.equal(cant(10), 3); assert.equal(cant(11), 5); assert.equal(filaStock("VSB-A")[4], "Repuesto");
  gs._stockPorEstado("VSB-A", "Eliminado", "Cancelado");
  assert.equal(cant(10), 3); assert.equal(cant(11), 5);
  ok("al reponer pasa lo mismo: el reintento repone solo lo que faltaba y nunca de más");
}
{
  const { gs, cant, filaStock, fallas } = crearEntorno();
  gs._stockAnotar("VSB-B", [silla("Azul"), silla("Rojo")]);
  fallas.add(11);
  gs._stockPorEstado("VSB-B", "Confirmado");      // queda a medias: Azul descontado, Rojo no
  gs._stockPorEstado("VSB-B", "Cancelado", "Confirmado");
  assert.equal(cant(10), 3); assert.equal(cant(11), 5); assert.equal(filaStock("VSB-B")[4], "Repuesto");
  ok("descuento a medias y después cancelado: se repone solo lo que sí se había descontado");
}
{
  const { gs, cant, filaStock, db } = crearEntorno();
  db.variantes[0].stock_cantidad = 2;
  gs.agregar("Stock vendido", { ref: "VSB-VIEJO", estado: "Descontado", detalle: "",
    items: JSON.stringify([{ c: "Camping", n: "Silla", co: "Azul", t: "", q: 1, d: 1 }]) });
  gs._stockPorEstado("VSB-VIEJO", "Cancelado", "Confirmado");
  assert.equal(cant(10), 3); assert.equal(filaStock("VSB-VIEJO")[4], "Repuesto");
  ok("filas ya descontadas con el formato anterior (sin marca de avance) se reponen igual");
}

// ─── 2. Cancelado o reembolsado estando En camino / Entregado: no se repone solo ───
{
  const { gs, cant, filaStock, telegram } = crearEntorno();
  const id = gs.agregar("Pedidos", { cliente: "Ana", monto: 30000, estado: "Pendiente", notas: "MercadoPago · ref: vsb-env" });
  gs._stockAnotar("vsb-env", [silla("Azul")]);
  gs._actualizarEstadoPedido({ id, estado: "Confirmado" });
  gs._actualizarEstadoPedido({ id, estado: "Entregado" });
  assert.equal(cant(10), 2);
  gs._actualizarEstadoPedido({ id, estado: "Cancelado" });
  assert.equal(cant(10), 2); assert.equal(filaStock("vsb-env")[4], "Revisar");
  assert.match(filaStock("vsb-env")[5], /no se repuso solo/);
  assert.ok(telegram.some(t => /¿Volvió el producto\? Reponé a mano si corresponde/.test(t)));
  ok("cancelado estando Entregado: NO repone, avisa «¿Volvió el producto?» y la fila queda en Revisar");
  gs._actualizarEstadoPedido({ id, estado: "Eliminado" });
  gs._actualizarEstadoPedido({ id, estado: "Confirmado" });
  assert.equal(cant(10), 2);
  ok("una fila en Revisar no se repone ni se vuelve a descontar sola (la resuelve la oficina)");
}
{
  const { gs, cant, filaStock, telegram } = crearEntorno();
  gs.agregar("Pedidos", { cliente: "Beto", monto: 30000, estado: "Pendiente", notas: "MercadoPago · ref: vsb-cam" });
  gs._stockAnotar("vsb-cam", [silla("Rojo", 2)]);
  gs._confirmarPagoMP({ id: 1, status: "approved", external_reference: "vsb-cam", transaction_amount: 30000 });
  assert.equal(cant(11), 3);
  gs._actualizarEstadoPedido({ id: gs.hoja("Pedidos").getDataRange().getValues()[1][0], estado: "En camino" });
  gs._reembolsoMP({ id: 1, status: "refunded", external_reference: "vsb-cam", transaction_amount: 30000 });
  assert.equal(cant(11), 3); assert.equal(filaStock("vsb-cam")[4], "Revisar");
  const p = pedidos(gs)[0];
  assert.equal(p.estado, "Cancelado"); assert.match(p.notas, /Reembolsado por Mercado Pago/); assert.match(p.notas, /Reponer el stock a mano/);
  assert.ok(telegram.some(t => /¿Volvió el producto\?/.test(t)));
  ok("reembolso de MP de un pedido En camino: pasa a Cancelado, NO repone y queda anotado para revisar");
}
{
  const { gs, cant } = crearEntorno();
  gs.agregar("Pedidos", { cliente: "Caro", monto: 30000, estado: "Pendiente", notas: "MercadoPago · ref: vsb-conf" });
  gs._stockAnotar("vsb-conf", [silla("Azul")]);
  gs._confirmarPagoMP({ id: 2, status: "approved", external_reference: "vsb-conf", transaction_amount: 30000 });
  gs._reembolsoMP({ id: 2, status: "charged_back", external_reference: "vsb-conf", transaction_amount: 30000 });
  assert.equal(cant(10), 3);
  ok("contracargo de un pedido pagado pero no enviado: sigue reponiendo solo, como antes");
}

// ─── 3. Después del lock se leen datos frescos (otra ejecución pudo crear o cambiar filas) ───
{
  const { gs, nuevaEjecucion } = crearEntorno();
  gs.hoja("Pedidos").getDataRange().getValues();      // esta ejecución ya tiene su copia en memoria
  nuevaEjecucion().agregar("Pedidos", { cliente: "Dani", monto: 30000, estado: "Pendiente", notas: "MercadoPago · ref: vsb-otra" });
  const r = gs._confirmarPagoMP({ id: 3, status: "approved", external_reference: "vsb-otra", transaction_amount: 30000 });
  assert.equal(r.estado, "confirmado");
  ok("conciliación: un pedido creado por otra ejecución mientras se esperaba el lock se encuentra igual");
}

// ─── 6. createOrder: cada dato de texto del cliente tiene un largo máximo ───
{
  const { gs, db } = crearEntorno();
  const largo = (c, k) => c.repeat(k);
  const r = gs.crearPedido({ conocio: "Mercado Libre", nombre: largo("N", 500), apellido: largo("A", 500), email: "ana@test.local", telefono: largo("1", 200),
    dni: largo("2", 100), metodoEntrega: largo("E", 500), metodoPago: "transferencia", provincia: largo("P", 300), localidad: largo("L", 300),
    calle: largo("C", 500), numeroCalle: largo("9", 100), piso: largo("X", 100), cp: largo("7", 100), observaciones: largo("o", 5000),
    productos: [silla("Azul")], envioZona: "" });
  assert.equal(r.ok, true, JSON.stringify(r));
  const filas = db.crm_filas.filter(f => f.hoja === "pedidos externos").sort((a, b) => a.orden - b.orden).map(f => f.valores);
  const h = filas[0], fila = filas[1], col = k => String(fila[h.indexOf(k)]);
  assert.equal(col("nombre").length, 120); assert.equal(col("apellido").length, 120); assert.equal(col("telefono").length, 40);
  assert.equal(col("dni").length, 20); assert.equal(col("metodoEntrega").length, 120); assert.equal(col("provincia").length, 40);
  assert.equal(col("localidad").length, 60); assert.equal(col("calle").length, 80); assert.equal(col("numeroCalle").length, 12);
  assert.equal(col("piso").length, 20); assert.equal(col("cp").length, 12); assert.equal(col("observaciones").length, 300);
  assert.equal(col("email"), "ana@test.local");
  ok("createOrder recorta cada campo de texto del cliente (mismos topes que el pedido de Mercado Pago)");
}

// ─── 11. Mis compras: link de MP vencido ≠ pago rechazado ───
{
  const viejo = new Date(Date.now() - 50 * 3600000);
  const { gs } = crearEntorno();
  gs.agregar("Pedidos", { fecha: viejo, cliente: "Eva", monto: 1, estado: "Pendiente", notas: "MercadoPago · ref: vsb-vence · email: eva@test.local" });
  gs.agregar("Pedidos", { fecha: viejo, cliente: "Eva", monto: 1, estado: "Cancelado", notas: "MercadoPago · ref: vsb-rech · email: eva@test.local" });
  assert.equal(gs._cancelarPendientesVencidos(), 1);
  const m = gs.misPedidos({ email: "eva@test.local" });
  const de = ref => m.orders.find(o => o.numero === ref).estadoPago;
  assert.equal(de("vsb-vence"), "Link de pago vencido");
  assert.equal(de("vsb-rech"), "PAGO RECHAZADO");
  assert.equal(gs._estadoPagoWeb("Cancelado", "transferencia"), "PAGO RECHAZADO");
  ok("mis compras: el pedido cancelado porque venció el link dice «Link de pago vencido», no «PAGO RECHAZADO»");
}

// ─── 13. La ref de Mercado Pago se busca exacta (vsb-1 no es vsb-12) ───
{
  const { gs } = crearEntorno();
  assert.equal(gs._notaTieneRef("MercadoPago · ref: vsb-1", "vsb-1"), true);
  assert.equal(gs._notaTieneRef("MercadoPago · ref: vsb-1 · email: a@b.com", "vsb-1"), true);
  assert.equal(gs._notaTieneRef("MercadoPago · ref: vsb-12 · email: a@b.com", "vsb-1"), false);
  assert.equal(gs._notaTieneRef("MercadoPago · ref: vsb-1-b", "vsb-1"), false);
  assert.equal(gs._notaTieneRef("MercadoPago · ref: vsb-12 · ... ref: vsb-1", "vsb-1"), true);
  assert.equal(gs._notaTieneRef("cualquier nota", ""), false);
  ok("_notaTieneRef: coincide la ref exacta (con o sin email después) y nunca un prefijo");

  gs.agregar("Pedidos", { cliente: "Uno", monto: 30000, estado: "Pendiente", notas: "MercadoPago · ref: vsb-1 · email: uno@test.local" });
  gs.agregar("Pedidos", { cliente: "Doce", monto: 30000, estado: "Pendiente", notas: "MercadoPago · ref: vsb-12 · email: doce@test.local" });
  assert.equal(gs._confirmarPagoMP({ id: 50, status: "approved", external_reference: "vsb-1", transaction_amount: 30000 }).estado, "confirmado");
  assert.deepEqual(pedidos(gs).map(p => p.estado), ["Confirmado", "Pendiente"]);
  ok("el pago de vsb-1 confirma ese pedido y no el de vsb-12 (antes podía tocar el más nuevo que empezaba igual)");
  gs._reembolsoMP({ id: 50, status: "refunded", external_reference: "vsb-1", transaction_amount: 30000 });
  assert.deepEqual(pedidos(gs).map(p => p.estado), ["Cancelado", "Pendiente"]);
  ok("el reembolso de vsb-1 tampoco toca vsb-12");
}
console.log(`\n${n} pruebas OK`);
