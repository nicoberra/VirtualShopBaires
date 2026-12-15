// CRM v38 («v38-crm-completo»): más de 300 pedidos, conciliación de MP paginada, reembolsos parciales,
// ranking solo con ventas cobradas, borrar categoría a la papelera, Deshacer «pagado» (stock), número de
// seguimiento, bandeja «Para hacer hoy», Turnstile opcional y el botón de arrepentimiento.
// Supabase, Mercado Pago, Telegram, Cloudflare y el correo simulados: no toca nada real.
//   node tests/crm-v38.test.mjs
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import { createHash } from "node:crypto";
import vm from "node:vm";
import assert from "node:assert/strict";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
let n = 0; const ok = (m) => { n++; console.log("  ✓", m); };
const resp = (code, body) => ({ getResponseCode: () => code, getContentText: () => body === undefined ? "" : JSON.stringify(body) });
const FUNCIONES = "manejar, extPedidosListar, conciliarPagosMP, _reembolsoMP, _rankVentas, SBP, arrepentimientoCrear, " +
  "stockRevisarListar, stockMarcarRevisado, _stockAnotar, _stockPorEstado, _actualizarEstadoPedido, agregar, hoja, TABS, " +
  "_turnstileError, _limpiarSeguimiento, extPedidoActualizar, misPedidos, _envioPedidoMP, _reembolsoParcialDeNotas, actualizar";

// Encabezados reales de «Pedidos externos» (los que escribe crearPedido)
const COLS_WEB = ["timestamp", "orderNumber", "nombre", "apellido", "email", "telefono", "dni", "metodoEntrega", "metodoPago",
  "provincia", "localidad", "calle", "numeroCalle", "piso", "cp", "productos", "subtotal", "descuento", "total", "observaciones", "estado", "utm"];

function crearEntorno({ props: extra = {}, pagosMP = [], turnstile = null } = {}) {
  const db = {
    categorias: [{ id: 1, nombre: "Camping", orden: 0, visible: true, imagen: "https://x/camping.jpg" }, { id: 2, nombre: "Playa", orden: 1, visible: true }],
    productos: [{ id: 1, categoria: "Camping", nombre: "Silla", orden: 0, imagenes: [] }, { id: 2, categoria: "Camping", nombre: "Carpa", orden: 1, imagenes: [] },
                { id: 3, categoria: "Playa", nombre: "Sombrilla", orden: 0, imagenes: [] }],
    variantes: [
      { id: 10, producto_id: 1, color: "Azul", talle: "", precio: 30000, precio_descuento: null, stock: true, stock_cantidad: 3, orden: 0, imagenes: [] },
      { id: 11, producto_id: 1, color: "Rojo", talle: "", precio: 30000, precio_descuento: null, stock: true, stock_cantidad: 5, orden: 1, imagenes: [] },
      { id: 12, producto_id: 2, color: "", talle: "", precio: 90000, precio_descuento: null, stock: true, stock_cantidad: 2, orden: 0, imagenes: [] },
      { id: 13, producto_id: 3, color: "", talle: "", precio: 20000, precio_descuento: null, stock: true, stock_cantidad: 1, orden: 0, imagenes: [] }],
    crm_filas: [],
  };
  let nextId = 100; const telegram = [], mails = [], mpPedidos = [], cf = [];
  function sb(url, opt = {}) {
    const u = new URL(url), tabla = u.pathname.replace("/rest/v1/", ""), metodo = (opt.method || "get").toLowerCase();
    const filtros = [...u.searchParams].filter(([, v]) => v.startsWith("eq.")).map(([k, v]) => [k, v.slice(3)]);
    const T = db[tabla]; if (!T) return resp(404, { message: tabla });
    const sel = T.filter(r => filtros.every(([c, v]) => String(r[c]) === v));
    const body = opt.payload ? JSON.parse(opt.payload) : undefined;
    if (metodo === "post") { const nuevas = [].concat(body).map(f => ({ id: nextId++, ...JSON.parse(JSON.stringify(f)) })); T.push(...nuevas);
      return resp(201, (opt.headers.Prefer || "").includes("representation") ? nuevas.map(x => ({ ...x })) : undefined); }
    if (metodo === "patch") { sel.forEach(r => Object.assign(r, JSON.parse(JSON.stringify(body)))); return resp(204); }
    if (metodo === "delete") {
      sel.forEach(r => T.splice(T.indexOf(r), 1));
      if (tabla === "productos") db.variantes = db.variantes.filter(v => db.productos.some(p => p.id === v.producto_id));   // ON DELETE CASCADE
      return resp(204);
    }
    const cols = decodeURIComponent(u.searchParams.get("select") || "");
    let data = sel.map(r => JSON.parse(JSON.stringify(r)));
    if (tabla === "productos" && cols.includes("variantes(")) data.forEach(p => { p.variantes = db.variantes.filter(v => v.producto_id === p.id).map(v => ({ ...v })); });
    if (tabla === "crm_filas") data.sort((a, b) => a.orden - b.orden || a.id - b.id);
    const desde = Number(u.searchParams.get("offset") || 0), lim = Number(u.searchParams.get("limit") || 1e9);
    return resp(200, data.slice(desde, desde + lim));
  }
  function mp(url) {
    const u = new URL(url);
    if (u.pathname === "/v1/payments/search") {
      const st = u.searchParams.get("status"), off = Number(u.searchParams.get("offset") || 0), lim = Number(u.searchParams.get("limit") || 30);
      const ref = u.searchParams.get("external_reference");
      const todos = pagosMP.filter(p => (!st || p.status === st) && (!ref || p.external_reference === ref));
      mpPedidos.push({ status: st, offset: off });
      return resp(200, { results: todos.slice(off, off + lim), paging: { total: todos.length, offset: off, limit: lim } });
    }
    return resp(200, {});
  }
  const props = { FUENTE_PRODUCTOS: "supabase", SUPABASE_SECRET: "sb_secret_test", MP_ACCESS_TOKEN: "TEST-mp", TG_TOKEN: "tg", TG_CHAT: "1", ...extra };
  const cache = new Map();
  const lock = () => ({ waitLock() {}, tryLock: () => true, releaseLock() {} });
  const stubs = {
    PropertiesService: { getScriptProperties: () => ({ getProperty: k => props[k] || "", setProperty: (k, v) => { props[k] = v; } }) },
    SpreadsheetApp: { openById: () => ({ getSheets: () => [], getSheetByName: () => null }) },
    CacheService: { getScriptCache: () => ({ get: k => cache.has(k) ? cache.get(k) : null, put: (k, v) => cache.set(k, v), remove: k => cache.delete(k) }) },
    LockService: { getScriptLock: lock, getUserLock: lock },
    UrlFetchApp: { fetch: (url, opt = {}) => {
      if (url.includes("api.telegram.org")) { telegram.push(String(opt.payload && opt.payload.text)); return resp(200, {}); }
      if (url.startsWith("https://api.mercadopago.com")) return mp(url);
      if (url.includes("challenges.cloudflare.com")) { cf.push(opt.payload); return resp(200, { success: turnstile ? turnstile(opt.payload.response) : true }); }
      if (url.includes("supabase.co")) return sb(url, opt);
      return resp(200, {});
    }, fetchAll: () => [] },
    Utilities: {
      formatDate: (d, tz, f) => f === "yyyyMMdd" ? "20261215" : "2026-12-15 12:00", getUuid: () => "u", base64Encode: () => "",
      computeDigest: (alg, s) => [...createHash(alg === "SHA_256" ? "sha256" : "md5").update(String(s)).digest()].map(b => b > 127 ? b - 256 : b),
      DigestAlgorithm: { MD5: "MD5", SHA_256: "SHA_256" }, Charset: {} },
    ContentService: { createTextOutput: t => ({ setMimeType() { return this; }, getContent: () => t }), MimeType: { JSON: "json", JAVASCRIPT: "js" } },
    DriveApp: {}, Logger: { log() {} }, ScriptApp: {},
    MailApp: { sendEmail: m => mails.push(m), getRemainingDailyQuota: () => 100 },
  };
  const nuevaEjecucion = () => new Function(...Object.keys(stubs), readFileSync(join(root, "crm/Codigo.gs"), "utf8") +
    "\nreturn { " + FUNCIONES + " };")(...Object.values(stubs));
  const fila = (hoja, valores, orden) => db.crm_filas.push({ id: nextId++, hoja, orden: orden ?? db.crm_filas.length, valores });
  const cant = id => db.variantes.find(v => v.id === id).stock_cantidad;
  const filaStock = ref => db.crm_filas.filter(f => f.hoja === "stock vendido").map(f => f.valores).find(v => v[2] === ref);
  return { gs: nuevaEjecucion(), nuevaEjecucion, db, telegram, mails, mpPedidos, cf, cache, fila, cant, filaStock, props };
}
const silla = (color, q = 1) => ({ nombre: "Silla", categoria: "Camping", color, talle: "", qty: q });
// Pedido web en «Pedidos externos» (fila de la base)
const web = (i, extra = {}) => COLS_WEB.map(k => ({ timestamp: `2026-${String(1 + Math.floor(i / 28) % 12).padStart(2, "0")}-${String(1 + i % 28).padStart(2, "0")} 10:${String(i % 60).padStart(2, "0")}`,
  orderNumber: "VSB-" + i, nombre: "Cliente " + i, email: `c${i}@mail.com`, metodoPago: "transferencia", total: 1000 + i, estado: "Pendiente", ...extra }[k] ?? ""));

// ─── 1. Más de 300 pedidos: páginas con «Cargar más» ───
{
  const { gs, fila } = crearEntorno();
  fila("pedidos externos", COLS_WEB, 0);
  for (let i = 0; i < 650; i++) fila("pedidos externos", web(i), i + 1);
  const viejo = gs.extPedidosListar({});
  assert.ok(Array.isArray(viejo)); assert.equal(viejo.length, 300);
  ok("sin parámetros nuevos responde como antes (lista de los 300 más nuevos): los paneles viejos siguen andando");
  const p1 = gs.extPedidosListar({ paginas: 1 });
  assert.equal(p1.ok, true); assert.equal(p1.total, 650); assert.equal(p1.rows.length, 300); assert.equal(p1.hayMas, true);
  const p2 = gs.extPedidosListar({ paginas: 1, saltar: 300 });
  const p3 = gs.extPedidosListar({ paginas: 1, saltar: 600 });
  assert.equal(p2.rows.length, 300); assert.equal(p3.rows.length, 50); assert.equal(p3.hayMas, false);
  const todos = [...p3.rows, ...p2.rows, ...p1.rows].map(p => p.orderNumber);
  assert.equal(new Set(todos).size, 650);
  assert.equal(gs.extPedidosListar({ todos: 1 }).length, 650);
  ok("con paginas=1 se recorren los 650 pedidos de a 300, sin repetir ni saltear ninguno (todos=1 sigue trayendo todo)");
}

// ─── 2. Conciliación de MP paginada ───
{
  const pagosMP = [];
  for (let i = 0; i < 230; i++) pagosMP.push({ id: 5000 + i, status: "approved", external_reference: "vsb-" + i, transaction_amount: 100, transaction_amount_refunded: 0 });
  const { gs, mpPedidos } = crearEntorno({ pagosMP });
  const r = gs.conciliarPagosMP(null, 48);
  assert.equal(r.revisados, 230);
  const aprobados = mpPedidos.filter(x => x.status === "approved").map(x => x.offset);
  assert.ok(aprobados.includes(0) && aprobados.includes(100) && aprobados.includes(200));
  ok("revisa los 230 pagos aprobados del período en páginas de 100 (antes solo los 100 más nuevos)");
}

// ─── 3. Reembolso parcial: queda anotado, sin cancelar ni reponer, con aviso ───
{
  const { gs, telegram, cant, filaStock } = crearEntorno();
  const id = gs.agregar("Pedidos", { cliente: "Ana", monto: 66000, estado: "Pendiente", detalle: "2x Silla · Azul, Envío GBA 1",
    notas: "MercadoPago · ref: vsb-par · email: ana@mail.com" }, true);
  gs._stockAnotar("vsb-par", [silla("Azul", 2)]);
  gs._actualizarEstadoPedido({ id, estado: "Confirmado" });
  assert.equal(cant(10), 1);
  const pago = { id: 777, status: "approved", external_reference: "vsb-par", transaction_amount: 66000, transaction_amount_refunded: 30000, payer: { email: "ana@mail.com" } };
  const y = gs._reembolsoMP(pago);
  assert.equal(y.estado, "reembolso_parcial");
  gs._reembolsoMP(pago);   // el mismo aviso de nuevo (webhook repetido): no se duplica
  const ped = gs.extPedidosListar({ todos: 1 }).find(p => p.fuente === "mp");
  assert.equal(ped.estado, "Confirmado");
  assert.equal(ped.reembolsoParcial, 30000);
  assert.equal(cant(10), 1); assert.equal(filaStock("vsb-par")[4], "Descontado");
  assert.equal(telegram.filter(t => /Reembolso parcial/i.test(t) && /stock NO se repone solo/.test(t)).length, 1);
  ok("reembolso parcial: sigue Confirmado, el stock no se mueve, avisa por Telegram una vez y el CRM recibe el monto devuelto");
  assert.equal(ped.envio, 7000);
  assert.equal(gs._envioPedidoMP("", "1x Silla, Envío Capital"), 5500);
  assert.equal(gs._envioPedidoMP(4321, "1x Silla, Envío Capital"), 4321);
  assert.equal(gs._envioPedidoMP("", "1x Silla"), 0);
  assert.equal(gs._reembolsoParcialDeNotas("reembolso parcial MP 1 $100 | reembolso parcial MP 1 $250 | reembolso parcial MP 2 $50"), 300);
  ok("pedidos de MP: el envío cobrado se informa aparte (columna Envío o zona del detalle) para no contarlo como ganancia");
}

// ─── 4. Ranking: solo ventas cobradas ───
{
  const { gs } = crearEntorno();
  const hoy = new Date().toISOString();
  const v = gs._rankVentas([
    { productos: "2x Silla", estado: "Entregado", timestamp: hoy },
    { productos: "5x Silla", estado: "Pendiente", timestamp: hoy },
    { productos: "4x Silla", estado: "", timestamp: hoy },
    { productos: "3x Silla", estado: "Cancelado", timestamp: hoy },
    { productos: "6x Silla", estado: "Eliminado", timestamp: hoy },
    { productos: "1x Silla", estado: "Confirmado", timestamp: hoy },
  ], ["silla"], new Date(Date.now() - 86400000));
  assert.equal(v["silla"], 3);
  ok("el ranking cuenta solo Confirmado / En camino / Entregado (sin Pendientes sin pagar, Cancelados ni Eliminados)");
}

// ─── 6. Borrar una categoría: a la papelera, con Deshacer ───
{
  const { gs, db } = crearEntorno();
  const sinConteo = gs.SBP.ext_categoria_eliminar({ nombre: "Camping" });
  assert.equal(sinConteo.ok, false); assert.match(sinConteo.error, /tiene 2 productos/);
  assert.equal(db.productos.filter(p => p.categoria === "Camping").length, 2);
  ok("sin confirmar cuántos productos tiene (o con una lista vieja) no se borra nada");
  const r = gs.SBP.ext_categoria_eliminar({ nombre: "Camping", productos: "2" });
  assert.equal(r.ok, true); assert.equal(r.productos, 2); assert.equal(r.papelera.length, 3);
  assert.equal(db.productos.filter(p => p.categoria === "Camping").length, 0);
  assert.equal(db.categorias.some(c => c.nombre === "Camping"), false);
  assert.equal(db.crm_filas.filter(f => f.hoja === "papelera-productos").length, 3);
  ok("con la confirmación: las 3 variantes de los 2 productos quedan en la papelera y recién ahí se borra la categoría");
  const back = gs.SBP.ext_producto_restaurar({ ids: r.papelera.join(",") });
  assert.equal(back.ok, true);
  const cat = db.categorias.find(c => c.nombre === "Camping");
  assert.ok(cat); assert.equal(cat.imagen, "https://x/camping.jpg");
  assert.deepEqual(db.productos.filter(p => p.categoria === "Camping").map(p => p.nombre).sort(), ["Carpa", "Silla"]);
  assert.equal(db.variantes.filter(v => [10, 11, 12].includes(v.id)).length, 3);
  ok("«Deshacer» (restaurar) vuelve a crear la categoría con su foto y devuelve productos y variantes");
  assert.equal(gs.SBP.ext_categoria_eliminar({ nombre: "Vacía" }).ok, true);
  ok("una categoría vacía se borra sin pedir nada más");
}

// ─── 8. Deshacer «Marcar pagado»: repone como una cancelación antes del envío ───
{
  const { gs, cant, filaStock } = crearEntorno();
  const id = gs.agregar("Pedidos", { cliente: "Beto", monto: 30000, estado: "Pendiente", notas: "MercadoPago · ref: vsb-und" }, true);
  gs._stockAnotar("vsb-und", [silla("Rojo", 2)]);
  gs._actualizarEstadoPedido({ id, estado: "Confirmado" });
  assert.equal(cant(11), 3);
  gs._actualizarEstadoPedido({ id, estado: "Pendiente" });          // «Deshacer»
  assert.equal(cant(11), 5); assert.equal(filaStock("vsb-und")[4], "Repuesto");
  gs._actualizarEstadoPedido({ id, estado: "Confirmado" });         // se vuelve a marcar pagado
  assert.equal(cant(11), 3);
  ok("Deshacer «pagado» repone el stock (igual que cancelar antes del envío) y volver a marcarlo lo descuenta de nuevo");
  gs._actualizarEstadoPedido({ id, estado: "Entregado" });
  gs._actualizarEstadoPedido({ id, estado: "Confirmado" });         // Deshacer «entregado»: el stock no cambia
  assert.equal(cant(11), 3);
  ok("Deshacer «entregado» (vuelve a Confirmado) no mueve el stock");
}
{
  const { gs, cant, filaStock } = crearEntorno();
  const id = gs.agregar("Pedidos", { cliente: "Caro", monto: 30000, estado: "Pendiente", notas: "MercadoPago · ref: vsb-env2" }, true);
  gs._stockAnotar("vsb-env2", [silla("Azul")]);
  gs._actualizarEstadoPedido({ id, estado: "Confirmado" });
  gs._actualizarEstadoPedido({ id, estado: "En camino" });
  gs._actualizarEstadoPedido({ id, estado: "Pendiente" });
  assert.equal(cant(10), 2); assert.equal(filaStock("vsb-env2")[4], "Revisar");
  const lista = gs.stockRevisarListar();
  assert.deepEqual(lista.rows.map(r => r.ref), ["vsb-env2"]);
  assert.equal(gs.stockMarcarRevisado({ ref: "vsb-env2" }).ok, true);
  assert.equal(filaStock("vsb-env2")[4], "Revisado");
  assert.equal(gs.stockRevisarListar().rows.length, 0);
  gs._actualizarEstadoPedido({ id, estado: "Confirmado" });
  assert.equal(cant(10), 2);
  ok("si ya había salido, volver a Pendiente no repone: queda «Revisar» en la bandeja y «Ya lo revisé» lo saca sin mover stock");
}

// ─── 9. Número de seguimiento ───
{
  const { gs, fila } = crearEntorno();
  assert.equal(gs._limpiarSeguimiento("  rr123456789ar "), "rr123456789ar");
  assert.equal(gs._limpiarSeguimiento("=HYPERLINK(\"x\")"), "HYPERLINKx");
  assert.equal(gs._limpiarSeguimiento("<script>alert(1)</script>"), "scriptalert1/script");
  assert.equal(gs._limpiarSeguimiento("https://www.correoargentino.com.ar/seguimiento?id=RR1"), "https://www.correoargentino.com.ar/seguimiento?id=RR1");
  assert.equal(gs._limpiarSeguimiento("http://inseguro.com/x"), "");
  assert.equal(gs._limpiarSeguimiento("javascript:alert(1)"), "javascript:alert1");
  ok("el seguimiento se limpia: sin fórmulas ni HTML, links solo https");
  fila("pedidos externos", COLS_WEB, 0);
  fila("pedidos externos", web(1, { email: "ana@mail.com", estado: "En camino" }), 1);
  const r = gs.extPedidoActualizar({ row: 2, campo: "seguimiento", valor: "RR123456789AR", orderNumber: "VSB-1" });
  assert.notEqual(r.ok, false);
  const w = gs.extPedidosListar({ todos: 1 }).find(p => p.orderNumber === "VSB-1");
  assert.equal(w.seguimiento, "RR123456789AR");
  const mis = gs.misPedidos({ email: "ana@mail.com" });
  assert.equal(mis.orders.find(o => o.numero === "VSB-1").seguimiento, "RR123456789AR");
  ok("pedido web: se guarda en una columna nueva de «Pedidos externos» y el cliente lo ve en «Mis compras»");
  const id = gs.agregar("Pedidos", { cliente: "Ana", monto: 5000, estado: "Confirmado", notas: "MercadoPago · ref: vsb-seg · email: ana@mail.com" }, true);
  gs.actualizar("Pedidos", { id, seguimiento: "https://seguimiento.andreani.com/envio/123" });
  const m = gs.extPedidosListar({ todos: 1 }).find(p => p.fuente === "mp");
  assert.equal(m.seguimiento, "https://seguimiento.andreani.com/envio/123");
  assert.equal(gs.misPedidos({ email: "ana@mail.com" }).orders.find(o => o.numero === "vsb-seg").seguimiento, "https://seguimiento.andreani.com/envio/123");
  ok("pedido de MP: columna Seguimiento en «Pedidos» y visible en «Mis compras»");
}

// ─── 10. Bandeja «Para hacer hoy» (crm/bandeja-hoy.js, funciones puras) ───
{
  const ctx = vm.createContext({ document: { addEventListener() {} }, Date });
  vm.runInContext(readFileSync(join(root, "crm/bandeja-hoy.js"), "utf8") + "\nthis.bandejaGrupos = bandejaGrupos;", ctx);
  const ahora = Date.UTC(2026, 11, 15, 12);
  const hace = h => ahora - h * 3600000;
  const tiempo = p => p.t || 0;
  const comprobante = p => p.comp || "";
  const pedidos = [
    { orderNumber: "A", estado: "Confirmado", t: hace(5) },
    { orderNumber: "B", estado: "En camino", t: hace(5) },
    { orderNumber: "C", estado: "Pendiente", metodoPago: "Transferencia", comp: "https://drive.google.com/x", t: hace(2) },
    { orderNumber: "D", estado: "Pendiente", metodoPago: "Transferencia", t: hace(2) },
    { orderNumber: "E", fuente: "mp", _mpId: "1", estado: "Pendiente", t: hace(30) },
    { orderNumber: "F", fuente: "mp", _mpId: "2", estado: "Pendiente", t: hace(10) },
    { orderNumber: "G", fuente: "mp", _mpId: "3", estado: "Pendiente", t: hace(50) },
    { orderNumber: "H", estado: "Eliminado", t: hace(1) },
  ];
  const { grupos, total } = ctx.bandejaGrupos(pedidos, [{ ref: "vsb-x", fecha: "hoy" }],
    [{ id: "r1", codigo: "ARR-1", estado: "Nuevo" }, { id: "r2", codigo: "ARR-2", estado: "Resuelto" }], ahora, { tiempo, comprobante });
  const de = id => (grupos.find(g => g.id === id) || { items: [] }).items.map(x => x.orderNumber || x.ref || x.codigo);
  assert.deepEqual(de("enviar"), ["A"]);
  assert.deepEqual(de("transferencias"), ["C"]);
  assert.deepEqual(de("mpVence"), ["E"]);
  assert.equal(grupos.find(g => g.id === "mpVence").items[0]._horasQuedan, 18);
  assert.deepEqual(de("stock"), ["vsb-x"]);
  assert.deepEqual(de("arrepentimientos"), ["ARR-1"]);
  assert.equal(total, 5);
  ok("junta pagados sin enviar, transferencias con comprobante, links de MP por vencer (<24 h), stock a revisar y arrepentimientos «Nuevo»");
  assert.equal(ctx.bandejaGrupos([], [], [], ahora, { tiempo, comprobante }).total, 0);
  ok("sin pendientes la bandeja queda vacía (no se muestra)");
}

// ─── 7. Turnstile: solo si existe TURNSTILE_SECRET ───
{
  const sin = crearEntorno();
  assert.equal(sin.gs._turnstileError({ cf_token: "x" }), "");
  assert.equal(sin.cf.length, 0);
  ok("sin TURNSTILE_SECRET no se consulta a Cloudflare y todo sigue igual");
  const con = crearEntorno({ props: { TURNSTILE_SECRET: "0x-test" }, turnstile: t => t === "bueno" });
  assert.equal(con.gs._turnstileError({ cf_token: "bueno" }), "");
  assert.match(con.gs._turnstileError({ cf_token: "malo" }), /No pudimos verificar/);
  assert.equal(con.gs._turnstileError({}), "");
  ok("con TURNSTILE_SECRET: token válido pasa, inválido se rechaza; sin token pasa (TURNSTILE_EXIGIR=false hasta que el checkout lo mande)");
}

// ─── Extra: botón de arrepentimiento ───
{
  const { gs, db, telegram, mails, fila } = crearEntorno();
  fila("pedidos externos", COLS_WEB, 0);
  fila("pedidos externos", web(7, { email: "ana@mail.com" }), 1);
  const cuerpo = { action: "arrepentimiento", nombre: "Ana Pérez", email: "Ana@Mail.com", telefono: "11 5555-5555", pedido: "VSB-7", motivo: "No me sirvió", website: "", cf_token: "" };
  const salida = gs.manejar({ parameter: {}, postData: { contents: JSON.stringify(cuerpo) } });
  const r = JSON.parse(salida.getContent());
  assert.equal(r.ok, true); assert.match(r.codigo, /^ARR-20261215-[A-HJ-NP-Z2-9]{4}$/);
  const f = db.crm_filas.filter(x => x.hoja === "arrepentimientos");
  assert.equal(f.length, 2);   // encabezados + la fila
  const cols = gs.TABS["Arrepentimientos"].map(c => c.k), v = f[1].valores;
  assert.equal(v[cols.indexOf("codigo")], r.codigo); assert.equal(v[cols.indexOf("estado")], "Nuevo");
  assert.equal(v[cols.indexOf("email")], "ana@mail.com");
  assert.match(v[cols.indexOf("vinculo")], /Pedido web VSB-7 \(mismo email\)/);
  assert.ok(telegram.some(t => t.startsWith("↩️ Pedido de arrepentimiento " + r.codigo)));
  assert.equal(mails.length, 1); assert.equal(mails[0].to, "ana@mail.com"); assert.ok(mails[0].htmlBody.includes(r.codigo));
  ok("POST con JSON (text/plain) por manejar(): guarda la fila «Nuevo» con código ARR-AAAAMMDD-XXXX, vincula el pedido, avisa por Telegram y manda el email");
  const lista = JSON.parse(gs.manejar({ parameter: { action: "list", tab: "Arrepentimientos" } }).getContent());
  assert.equal(lista.error, "auth");
  ok("la lista de arrepentimientos solo se ve con sesión del CRM");
  gs.actualizar("Arrepentimientos", { id: v[0], estado: "Resuelto" });
  assert.equal(db.crm_filas.filter(x => x.hoja === "arrepentimientos")[1].valores[cols.indexOf("estado")], "Resuelto");
  ok("«Resuelto» desde el CRM cambia el estado (y sale de la bandeja)");

  assert.equal(gs.arrepentimientoCrear({ ...cuerpo, website: "bot" }).ok, false);
  assert.match(gs.arrepentimientoCrear({ ...cuerpo, email: "no-es-mail" }).error, /email/);
  assert.match(gs.arrepentimientoCrear({ ...cuerpo, nombre: "" }).error, /nombre/);
  ok("campo trampa, email sin formato o sin nombre: se rechaza sin guardar");
  const larga = gs.arrepentimientoCrear({ ...cuerpo, email: "b@mail.com", nombre: "=" + "x".repeat(500), motivo: "y".repeat(2000), pedido: "VSB-<b>1" });
  assert.equal(larga.ok, true);
  const u = db.crm_filas.filter(x => x.hoja === "arrepentimientos").pop().valores;
  assert.equal(u[cols.indexOf("nombre")].length, 120); assert.ok(!u[cols.indexOf("nombre")].startsWith("="));
  assert.equal(u[cols.indexOf("motivo")].length, 500); assert.equal(u[cols.indexOf("pedido")], "VSB-b1");
  assert.equal(u[cols.indexOf("vinculo")], "No se encontró ese número de pedido");
  ok("los textos se recortan (nombre 120, motivo 500), sin fórmulas, y un número inexistente queda anotado para la oficina");
  assert.equal(gs.arrepentimientoCrear({ ...cuerpo, email: "b@mail.com" }).ok, true);
  assert.equal(gs.arrepentimientoCrear({ ...cuerpo, email: "b@mail.com" }).ok, true);
  assert.equal(gs.arrepentimientoCrear({ ...cuerpo, email: "b@mail.com" }).ok, false);
  ok("límite: 3 pedidos por hora por email");
  const conCF = crearEntorno({ props: { TURNSTILE_SECRET: "0x-test" }, turnstile: t => t === "ok" });
  assert.match(conCF.gs.arrepentimientoCrear({ ...cuerpo, cf_token: "falso" }).error, /No pudimos verificar/);
  assert.equal(conCF.gs.arrepentimientoCrear({ ...cuerpo, cf_token: "ok" }).ok, true);
  ok("con TURNSTILE_SECRET también se valida el cf_token de arrepentimiento.html");
}

console.log(`\n${n} pruebas OK`);
