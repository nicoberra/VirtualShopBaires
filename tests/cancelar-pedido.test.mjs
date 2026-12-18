// Cancelación del pedido por el cliente (Mis compras / seguimiento, pedido del dueño 18/12/2026):
// se puede cancelar solo mientras no salió (Pendiente o Confirmado y sin seguimiento). Mercado Pago: se devuelve
// el pago aprobado y se anula el que está en proceso ANTES de marcar el pedido. Transferencia cobrada: queda
// «DEVOLVER $…» para la oficina. Supabase, Mercado Pago, Telegram y el correo simulados: no toca nada real.
//   node tests/cancelar-pedido.test.mjs
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import { createHash } from "node:crypto";
import assert from "node:assert/strict";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
let n = 0; const ok = (m) => { n++; console.log("  ✓", m); };
const resp = (code, body) => ({ getResponseCode: () => code, getContentText: () => body === undefined ? "" : JSON.stringify(body) });
const FUNCIONES = "manejar, misPedidos, tiendaPedido, tiendaCancelarPedido, _confirmarPagoMP, _reembolsoMP, _stockAnotar, " +
  "_actualizarEstadoPedido, agregar, hoja, extPedidosListar";
const COLS_WEB = ["timestamp", "orderNumber", "nombre", "apellido", "email", "telefono", "dni", "metodoEntrega", "metodoPago",
  "provincia", "localidad", "calle", "numeroCalle", "piso", "cp", "productos", "subtotal", "descuento", "total", "observaciones", "estado", "utm"];

function crearEntorno({ pagosMP = {}, refundFalla = false } = {}) {
  const db = {
    categorias: [{ id: 1, nombre: "Camping", orden: 0, visible: true }],
    productos: [{ id: 1, categoria: "Camping", nombre: "Silla", orden: 0, imagenes: [] }],
    variantes: [{ id: 10, producto_id: 1, color: "Azul", talle: "", precio: 30000, precio_descuento: null, stock: true, stock_cantidad: 3, orden: 0, imagenes: [] }],
    crm_filas: [],
  };
  let nextId = 100; const telegram = [], mails = [], mpLlamadas = [];
  function sb(url, opt = {}) {
    const u = new URL(url), tabla = u.pathname.replace("/rest/v1/", ""), metodo = (opt.method || "get").toLowerCase();
    const filtros = [...u.searchParams].filter(([, v]) => v.startsWith("eq.")).map(([k, v]) => [k, v.slice(3)]);
    const T = db[tabla]; if (!T) return resp(404, { message: tabla });
    const sel = T.filter(r => filtros.every(([c, v]) => String(r[c]) === v));
    const body = opt.payload ? JSON.parse(opt.payload) : undefined;
    if (metodo === "post") { const nuevas = [].concat(body).map(f => ({ id: nextId++, ...JSON.parse(JSON.stringify(f)) })); T.push(...nuevas);
      return resp(201, (opt.headers.Prefer || "").includes("representation") ? nuevas.map(x => ({ ...x })) : undefined); }
    if (metodo === "patch") { sel.forEach(r => Object.assign(r, JSON.parse(JSON.stringify(body)))); return resp(204); }
    if (metodo === "delete") { sel.forEach(r => T.splice(T.indexOf(r), 1)); return resp(204); }
    const cols = decodeURIComponent(u.searchParams.get("select") || "");
    let data = sel.map(r => JSON.parse(JSON.stringify(r)));
    if (tabla === "productos" && cols.includes("variantes(")) data.forEach(p => { p.variantes = db.variantes.filter(v => v.producto_id === p.id).map(v => ({ ...v })); });
    if (tabla === "crm_filas") data.sort((a, b) => a.orden - b.orden || a.id - b.id);
    const desde = Number(u.searchParams.get("offset") || 0), lim = Number(u.searchParams.get("limit") || 1e9);
    return resp(200, data.slice(desde, desde + lim));
  }
  function mp(url, opt = {}) {
    const u = new URL(url), metodo = (opt.method || "get").toLowerCase();
    mpLlamadas.push({ metodo, path: u.pathname, idem: opt.headers && opt.headers["X-Idempotency-Key"], body: opt.payload });
    if (u.pathname === "/v1/payments/search") {
      const ref = u.searchParams.get("external_reference");
      return resp(200, { results: Object.values(pagosMP).filter(p => p.external_reference === ref) });
    }
    const reemb = u.pathname.match(/^\/v1\/payments\/(\d+)\/refunds$/);
    if (reemb && metodo === "post") {
      if (refundFalla) return resp(400, { message: "insufficient_amount" });
      const p = pagosMP[reemb[1]]; p.status = "refunded"; p.transaction_amount_refunded = p.transaction_amount;
      return resp(201, { id: 1, status: "approved" });
    }
    const pago = u.pathname.match(/^\/v1\/payments\/(\d+)$/);
    if (pago && metodo === "put") { pagosMP[pago[1]].status = JSON.parse(opt.payload).status; return resp(200, pagosMP[pago[1]]); }
    if (pago) return pagosMP[pago[1]] ? resp(200, pagosMP[pago[1]]) : resp(404, {});
    return resp(200, {});
  }
  const props = { FUENTE_PRODUCTOS: "supabase", SUPABASE_SECRET: "sb_secret_test", MP_ACCESS_TOKEN: "TEST-mp", TG_TOKEN: "tg", TG_CHAT: "1" };
  const cache = new Map();
  const lock = () => ({ waitLock() {}, tryLock: () => true, releaseLock() {}, hasLock: () => false });
  const stubs = {
    PropertiesService: { getScriptProperties: () => ({ getProperty: k => props[k] || "", setProperty: (k, v) => { props[k] = v; } }) },
    SpreadsheetApp: { openById: () => ({ getSheets: () => [], getSheetByName: () => null }) },
    CacheService: { getScriptCache: () => ({ get: k => cache.has(k) ? cache.get(k) : null, put: (k, v) => cache.set(k, v), remove: k => cache.delete(k) }) },
    LockService: { getScriptLock: lock, getUserLock: lock },
    UrlFetchApp: { fetch: (url, opt = {}) => {
      if (url.includes("api.telegram.org")) { telegram.push(String(opt.payload && opt.payload.text)); return resp(200, {}); }
      if (url.startsWith("https://api.mercadopago.com")) return mp(url, opt);
      if (url.includes("supabase.co")) return sb(url, opt);
      return resp(200, {});
    }, fetchAll: () => [] },
    Utilities: {
      formatDate: () => "18/12/2026 12:00", getUuid: () => "u", base64Encode: () => "",
      computeDigest: (alg, s) => [...createHash(alg === "SHA_256" ? "sha256" : "md5").update(String(s)).digest()].map(b => b > 127 ? b - 256 : b),
      DigestAlgorithm: { MD5: "MD5", SHA_256: "SHA_256" }, Charset: {} },
    ContentService: { createTextOutput: t => ({ setMimeType() { return this; }, getContent: () => t }), MimeType: { JSON: "json", JAVASCRIPT: "js" } },
    DriveApp: {}, Logger: { log() {} }, ScriptApp: {},
    MailApp: { sendEmail: m => mails.push(m), getRemainingDailyQuota: () => 100 },
  };
  // Sesión simulada: el token «tok-<email>» vale para ese email (la firma real se prueba en seguridad.test.mjs)
  const gs = new Function(...Object.keys(stubs), readFileSync(join(root, "crm/Codigo.gs"), "utf8") +
    "\n_sesionEmail = function(t) { t = String(t || ''); return t.indexOf('tok-') === 0 ? t.slice(4) : ''; };" +
    "\nreturn { " + FUNCIONES + " };")(...Object.values(stubs));
  const fila = (hojaN, valores, orden) => db.crm_filas.push({ id: nextId++, hoja: hojaN, orden: orden ?? db.crm_filas.length, valores });
  const cant = () => db.variantes[0].stock_cantidad;
  const webFila = (numero) => db.crm_filas.find(f => f.hoja === "pedidos externos" && f.valores[1] === numero).valores;
  const col = (v, k) => v[COLS_WEB.indexOf(k)];
  return { gs, db, telegram, mails, mpLlamadas, fila, cant, webFila, col, pagosMP };
}
const web = (numero, extra = {}) => COLS_WEB.map(k => ({ timestamp: "2026-12-17 10:00", orderNumber: numero, nombre: "Ana", apellido: "Pérez",
  email: "ana@mail.com", metodoPago: "transferencia", total: 45000, estado: "Pendiente", ...extra }[k] ?? ""));
const silla = (q = 1) => [{ nombre: "Silla", categoria: "Camping", color: "Azul", talle: "", qty: q }];
const pedidoMP = (gs, ref, estado, extra = {}) => gs.agregar("Pedidos", { cliente: "Ana Pérez", monto: 30000, estado, detalle: "1x Silla · Azul",
  notas: "MercadoPago · ref: " + ref + " · email: ana@mail.com" + (extra.notas || ""), seguimiento: extra.seguimiento || "" }, true);

// ─── 1. Transferencia sin pagar ───
{
  const { gs, fila, webFila, col, telegram, mails, mpLlamadas } = crearEntorno();
  fila("pedidos externos", COLS_WEB, 0);
  fila("pedidos externos", web("VSB-100"), 1);
  const lista = gs.misPedidos({ email: "ana@mail.com" }).orders;
  assert.equal(lista[0].cancelable, true);
  assert.equal(gs.tiendaPedido({ token: "tok-ana@mail.com", order: "VSB-100" }).order.cancelable, true);
  ok("pedido Pendiente: «Mis compras» y el seguimiento lo marcan como cancelable");
  const r = gs.tiendaCancelarPedido({ token: "tok-ana@mail.com", order: "VSB-100" });
  assert.equal(r.ok, true); assert.equal(r.devolucion, "nada"); assert.match(r.mensaje, /No se te cobró nada/);
  assert.equal(col(webFila("VSB-100"), "estado"), "Cancelado");
  assert.match(col(webFila("VSB-100"), "observaciones"), /Cancelado por el cliente/);
  assert.equal(mpLlamadas.length, 0);
  assert.ok(telegram.some(t => /cancelado por el cliente/i.test(t) && /no hay nada que devolver/.test(t)));
  assert.equal(mails.length, 1); assert.match(mails[0].subject, /Cancelamos tu pedido VSB-100/);
  ok("sin pagar: queda Cancelado con la nota, avisa a la tienda y le manda el email al cliente; no toca Mercado Pago");
  const o = gs.misPedidos({ email: "ana@mail.com" }).orders[0];
  assert.equal(o.estadoPago, "PEDIDO CANCELADO"); assert.equal(o.cancelable, false);
  const r2 = gs.tiendaCancelarPedido({ token: "tok-ana@mail.com", order: "VSB-100" });
  assert.equal(r2.ok, false); assert.match(r2.error, /ya está cancelado/);
  ok("ya cancelado: se ve «Pedido cancelado», sin botón, y cancelar de nuevo no hace nada");
}

// ─── 2. Transferencia ya cobrada: stock repuesto + «DEVOLVER» para la oficina ───
{
  const { gs, fila, webFila, col, telegram, cant } = crearEntorno();
  fila("pedidos externos", COLS_WEB, 0);
  fila("pedidos externos", web("VSB-200", { estado: "Confirmado", observaciones: "Comprobante: https://drive/x" }), 1);
  gs._stockAnotar("VSB-200", silla(2));

  const r0 = gs.misPedidos({ email: "ana@mail.com" });
  assert.equal(r0.orders[0].cancelable, true);
  const r = gs.tiendaCancelarPedido({ token: "tok-ana@mail.com", order: "vsb-200" });
  assert.equal(r.ok, true); assert.equal(r.devolucion, "transferencia"); assert.match(r.mensaje, /devolverte \$45\.000 por transferencia/);
  const obs = col(webFila("VSB-200"), "observaciones");
  assert.match(obs, /^Comprobante: https:\/\/drive\/x \| Cancelado por el cliente/);
  assert.match(obs, /DEVOLVER \$45000 \(transferencia\)/);
  assert.ok(telegram.some(t => /HAY QUE DEVOLVER \$45000 por transferencia/.test(t)));
  assert.equal(gs.misPedidos({ email: "ana@mail.com" }).orders[0].estadoPago, "DEVOLUCIÓN EN CURSO");
  ok("transferencia cobrada: el comprobante queda primero, nota «DEVOLVER $45000», aviso al dueño y el cliente ve «Devolución en curso»");

}

// ─── 3. Ya enviado: no se puede (ni con seguimiento cargado) ───
{
  const { gs, fila, webFila, col } = crearEntorno();
  fila("pedidos externos", [...COLS_WEB, "seguimiento"], 0);
  fila("pedidos externos", [...web("VSB-300", { estado: "En camino" }), ""], 1);
  fila("pedidos externos", [...web("VSB-301", { estado: "Entregado" }), ""], 2);
  fila("pedidos externos", [...web("VSB-302", { estado: "Confirmado" }), "RR123456789AR"], 3);
  const lista = gs.misPedidos({ email: "ana@mail.com" }).orders;
  assert.ok(lista.every(o => o.cancelable === false));
  for (const num of ["VSB-300", "VSB-301", "VSB-302"]) {
    const r = gs.tiendaCancelarPedido({ token: "tok-ana@mail.com", order: num });
    assert.equal(r.ok, false); assert.match(r.error, /ya fue enviado/);
  }
  assert.equal(col(webFila("VSB-300"), "estado"), "En camino");
  assert.equal(col(webFila("VSB-301"), "estado"), "Entregado");
  assert.equal(col(webFila("VSB-302"), "estado"), "Confirmado");
  ok("En camino, Entregado o con número de seguimiento: sin botón y el servidor lo rechaza aunque lo fuercen");
}

// ─── 4. Pedido ajeno o sin sesión ───
{
  const { gs, fila, webFila, col } = crearEntorno();
  fila("pedidos externos", COLS_WEB, 0);
  fila("pedidos externos", web("VSB-400"), 1);
  assert.equal(gs.tiendaCancelarPedido({ order: "VSB-400" }).error, "sesion");
  assert.equal(gs.tiendaCancelarPedido({ token: "tok-otro@mail.com", order: "VSB-400" }).error, "Pedido no encontrado");
  assert.equal(col(webFila("VSB-400"), "estado"), "Pendiente");
  const out = JSON.parse(gs.manejar({ parameter: { action: "cancelOrder", order: "VSB-400", token: "tok-otro@mail.com" } }).getContent());
  assert.equal(out.ok, false);
  ok("sin sesión o con la cuenta de otra persona no se puede cancelar (también por la acción pública cancelOrder)");
}

// ─── 5. Mercado Pago pagado: devuelve el pago y después cancela ───
{
  const pagosMP = { "9001": { id: 9001, status: "approved", external_reference: "vsb-mp1", transaction_amount: 30000 } };
  const { gs, telegram, mpLlamadas, cant, mails } = crearEntorno({ pagosMP });
  pedidoMP(gs, "vsb-mp1", "Pendiente");
  gs._stockAnotar("vsb-mp1", silla(1));
  gs._confirmarPagoMP(pagosMP["9001"]);
  assert.equal(cant(), 2);
  const r = gs.tiendaCancelarPedido({ token: "tok-ana@mail.com", order: "VSB-MP1" });
  assert.equal(r.ok, true); assert.equal(r.devolucion, "mercadopago");
  const reemb = mpLlamadas.find(x => x.metodo === "post" && /refunds/.test(x.path));
  assert.equal(reemb.path, "/v1/payments/9001/refunds"); assert.equal(reemb.idem, "vsb-cancel-9001");
  assert.equal(cant(), 3);
  const o = gs.misPedidos({ email: "ana@mail.com" }).orders[0];
  assert.equal(o.estadoPedido, "Cancelado"); assert.equal(o.estadoPago, "PAGO DEVUELTO"); assert.equal(o.cancelable, false);
  assert.match(mails.at(-1).htmlBody, /Mercado Pago ya te devolvió \$30\.000/);
  ok("pagado con MP: pide la devolución total (con clave de idempotencia), cancela, repone el stock y el cliente ve «Pago devuelto»");
  const tg = telegram.length;
  assert.equal(gs._reembolsoMP({ ...pagosMP["9001"], status: "refunded" }).estado, "ya_anotado");
  assert.equal(telegram.length, tg);
  ok("cuando después llega el aviso del reembolso de MP no se duplica la nota ni el Telegram");
}

// ─── 6. MP: si la devolución falla, el pedido NO se cancela ───
{
  const pagosMP = { "9002": { id: 9002, status: "approved", external_reference: "vsb-mp2", transaction_amount: 30000 } };
  const { gs, telegram } = crearEntorno({ pagosMP, refundFalla: true });
  pedidoMP(gs, "vsb-mp2", "Confirmado", { notas: " · pago MP 9002 aprobado" });
  const r = gs.tiendaCancelarPedido({ token: "tok-ana@mail.com", order: "vsb-mp2" });
  assert.equal(r.ok, false); assert.match(r.error, /No pudimos devolver el pago/);
  assert.equal(gs.misPedidos({ email: "ana@mail.com" }).orders[0].estadoPedido, "Confirmado");
  assert.ok(telegram.some(t => /no se pudo devolver el pago/.test(t) && /NO se canceló/.test(t)));
  ok("si Mercado Pago rechaza la devolución, el pedido sigue Confirmado y se avisa a la tienda");
}

// ─── 7. MP sin pagar: anula el pago en proceso; si después paga con el link viejo, se devuelve solo ───
{
  const pagosMP = { "9003": { id: 9003, status: "in_process", external_reference: "vsb-mp3", transaction_amount: 30000 },
                    "9004": { id: 9004, status: "approved", external_reference: "otro-ref", transaction_amount: 1 } };
  const { gs, mpLlamadas, telegram } = crearEntorno({ pagosMP });
  pedidoMP(gs, "vsb-mp3", "Pendiente", { notas: " · pago MP 9004 raro" });
  const r = gs.tiendaCancelarPedido({ token: "tok-ana@mail.com", order: "vsb-mp3" });
  assert.equal(r.ok, true); assert.equal(r.devolucion, "nada");
  assert.equal(pagosMP["9003"].status, "cancelled");
  assert.ok(!mpLlamadas.some(x => /9004/.test(x.path) && x.metodo !== "get"));
  ok("sin pagar: anula el pago en proceso y nunca toca un pago de otro pedido");
  const tardio = { id: 9005, status: "approved", external_reference: "vsb-mp3", transaction_amount: 30000 };
  pagosMP["9005"] = tardio;
  assert.equal(gs._confirmarPagoMP(tardio).estado, "devuelto_por_cancelacion");
  assert.ok(mpLlamadas.some(x => x.path === "/v1/payments/9005/refunds"));
  const o = gs.misPedidos({ email: "ana@mail.com" }).orders[0];
  assert.equal(o.estadoPedido, "Cancelado"); assert.equal(o.estadoPago, "PAGO DEVUELTO");
  assert.ok(telegram.some(t => /Se devolvió solo un pago/.test(t)));
  ok("si paga después de cancelar (link viejo), el pago se devuelve solo y el pedido sigue Cancelado");
}

// ─── 8. MP en camino: no ───
{
  const pagosMP = { "9006": { id: 9006, status: "approved", external_reference: "vsb-mp4", transaction_amount: 30000 } };
  const { gs, mpLlamadas } = crearEntorno({ pagosMP });
  pedidoMP(gs, "vsb-mp4", "En camino", { notas: " · pago MP 9006 aprobado" });
  const r = gs.tiendaCancelarPedido({ token: "tok-ana@mail.com", order: "vsb-mp4" });
  assert.equal(r.ok, false); assert.match(r.error, /ya fue enviado/);
  assert.equal(mpLlamadas.length, 0); assert.equal(pagosMP["9006"].status, "approved");
  ok("pedido de MP En camino: no se cancela ni se toca el pago");
}

console.log(`\n${n} pruebas OK`);
