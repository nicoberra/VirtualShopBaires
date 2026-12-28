// Pagos de Mercado Pago en el CRM (pedido del dueño 28/12/2026) con Mercado Pago SIMULADO (no toca nada real):
// aprobado, en proceso, rechazado y en dos partes (dos tarjetas: el caso real que quedó «sin pagar»). También el
// botón «Confirmar pago» (consulta por pedido), la corrección de los que ya estaban trabados y el borrado
// automático de los cancelados a los 7 días. Nunca se descuenta el stock dos veces ni se repiten avisos.
//   node tests/pagos-mp.test.mjs
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import { createHash } from "node:crypto";
import assert from "node:assert/strict";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
let n = 0; const ok = (m) => { n++; console.log("  ✓", m); };
const resp = (code, body) => ({ getResponseCode: () => code, getContentText: () => body === undefined ? "" : JSON.stringify(body) });
const FUNCIONES = "manejar, mpWebhook, mpPedidoEstado, mpRevisarPendientes, conciliarPagosMP, canceladosAuto, _canceladosBarrer, " +
  "_confirmarPagoMP, _stockAnotar, _actualizarEstadoPedido, extPedidoActualizar, agregar, hoja, extPedidosListar";
const COLS_WEB = ["timestamp", "orderNumber", "nombre", "apellido", "email", "telefono", "dni", "metodoEntrega", "metodoPago",
  "provincia", "localidad", "calle", "numeroCalle", "piso", "cp", "productos", "subtotal", "descuento", "total", "observaciones", "estado", "utm"];

function crearEntorno({ pagosMP = {}, refundFalla = false, ahora = null } = {}) {
  const reloj = { t: ahora };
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
      formatDate: (d, zona, f) => { const x = new Date(new Date(d).getTime() - 3 * 3600000).toISOString();   // hora de Argentina
        return f === "yyyy-MM-dd" ? x.slice(0, 10) : f === "yyyy-MM-dd HH:mm" ? x.slice(0, 16).replace("T", " ") : "18/12/2026 12:00"; },
      getUuid: () => "u", base64Encode: () => "",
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
  const mpFila = (ref) => db.crm_filas.find(f => f.hoja === "pedidos" && String(f.valores[7] || "").includes("ref: " + ref)).valores;
  return { gs, db, telegram, mails, mpLlamadas, fila, cant, webFila, mpFila, col, pagosMP, cache, props, reloj };
}
const web = (numero, extra = {}) => COLS_WEB.map(k => ({ timestamp: "2026-12-17 10:00", orderNumber: numero, nombre: "Ana", apellido: "Pérez",
  email: "ana@mail.com", metodoPago: "transferencia", total: 45000, estado: "Pendiente", ...extra }[k] ?? ""));
const silla = (q = 1) => [{ nombre: "Silla", categoria: "Camping", color: "Azul", talle: "", qty: q }];
const pedidoMP = (gs, ref, estado, extra = {}) => gs.agregar("Pedidos", { cliente: "Ana Pérez", monto: 30000, estado, detalle: "1x Silla · Azul",
  notas: "MercadoPago · ref: " + ref + " · email: ana@mail.com" + (extra.notas || ""), seguimiento: extra.seguimiento || "" }, true);


const P = (id, ref, status, monto, extra = {}) => ({ id, status, external_reference: ref, transaction_amount: monto, date_created: "2026-12-28T09:4" + String(id).slice(-1) + ":00.000-03:00", ...extra });
const webhook = (gs, id) => gs.mpWebhook({ action: "mp_webhook", type: "payment", "data.id": String(id) }, null);
const enLista = (gs, ref) => gs.extPedidosListar({ todos: 1 }).find(x => x.orderNumber === ref);
const EST = 6, NOTAS = 7;

// ─── 1. Aprobado: se marca pagado solo, una sola vez ───
{
  const pagosMP = { 9001: P(9001, "vsb-ok", "approved", 30000) };
  const { gs, mpFila, cant, telegram } = crearEntorno({ pagosMP });
  pedidoMP(gs, "vsb-ok", "Pendiente"); gs._stockAnotar("vsb-ok", silla(1));
  assert.equal(webhook(gs, 9001).estado, "confirmado");
  assert.equal(mpFila("vsb-ok")[EST], "Confirmado"); assert.equal(cant(), 2);
  assert.equal(enLista(gs, "vsb-ok").pagoMP, "");
  ok("aprobado por el total: queda Confirmado (pagado) solo y descuenta el stock");
  const avisos = telegram.length;
  assert.match(webhook(gs, 9001).estado, /duplicado|ya_confirmado/);
  assert.equal(gs.mpPedidoEstado({ id: enLista(gs, "vsb-ok")._mpId }).pagado, true);
  assert.equal(cant(), 2); assert.equal(telegram.length, avisos);
  ok("el mismo aviso otra vez y la consulta desde el CRM no descuentan de nuevo ni repiten avisos");
  assert.equal(gs._actualizarEstadoPedido({ id: enLista(gs, "vsb-ok")._mpId, estado: "Entregado" }).ok, true);
  ok("un pedido pagado pasa a Entregado sin ningún cartel");
}

// ─── 2. En proceso: lo dice, y cuando se aprueba se confirma ───
{
  const pagosMP = { 9002: P(9002, "vsb-proc", "in_process", 30000) };
  const { gs, mpFila, cant, telegram } = crearEntorno({ pagosMP });
  pedidoMP(gs, "vsb-proc", "Pendiente"); gs._stockAnotar("vsb-proc", silla(1));
  assert.equal(webhook(gs, 9002).estado, "pago_en_proceso");
  assert.equal(mpFila("vsb-proc")[EST], "Pendiente"); assert.equal(cant(), 3);
  assert.equal(enLista(gs, "vsb-proc").pagoMP, "Pago en proceso");
  assert.equal(telegram.filter(t => /Pago MP/.test(t)).length, 0);
  ok("en proceso: sigue sin pagar, el CRM dice «Pago en proceso», no toca el stock ni avisa");
  const r = gs._actualizarEstadoPedido({ id: enLista(gs, "vsb-proc")._mpId, estado: "Entregado" });
  assert.equal(r.ok, false); assert.match(r.error, /«Confirmar pago»/); assert.doesNotMatch(r.error, /Confirmado\)/);
  ok("sin pagar no pasa a Entregado, y el cartel nombra el botón «Confirmar pago»");
  const c = gs.mpPedidoEstado({ id: enLista(gs, "vsb-proc")._mpId });
  assert.equal(c.pagado, false); assert.equal(c.aprobadoMP, false); assert.match(c.texto, /en proceso/);
  ok("«Confirmar pago» en uno de Mercado Pago que no figura aprobado: el servidor avisa que está en proceso");
  pagosMP[9002].status = "approved";
  assert.equal(webhook(gs, 9002).estado, "confirmado");
  assert.equal(mpFila("vsb-proc")[EST], "Confirmado"); assert.equal(cant(), 2);
  assert.doesNotMatch(mpFila("vsb-proc")[NOTAS], /estado MP/);
  ok("cuando Mercado Pago lo aprueba queda pagado y se borra la marca de «en proceso»");
}

// ─── 3. Rechazado: lo dice; otro intento aprobado lo confirma ───
{
  const pagosMP = { 9003: P(9003, "vsb-rech", "rejected", 30000, { status_detail: "cc_rejected_insufficient_amount" }) };
  const { gs, mpFila, cant } = crearEntorno({ pagosMP });
  pedidoMP(gs, "vsb-rech", "Pendiente"); gs._stockAnotar("vsb-rech", silla(1));
  assert.equal(webhook(gs, 9003).estado, "pago_rechazado");
  assert.equal(mpFila("vsb-rech")[EST], "Pendiente"); assert.equal(cant(), 3);
  assert.equal(enLista(gs, "vsb-rech").pagoMP, "Pago rechazado");
  const c = gs.mpPedidoEstado({ id: enLista(gs, "vsb-rech")._mpId });
  assert.equal(c.pagado, false); assert.match(c.texto, /rechazado/); assert.equal(c.pagos[0].detalle, "cc_rejected_insufficient_amount");
  ok("rechazado: sigue sin pagar y el CRM dice «Pago rechazado»");
  pagosMP[9004] = P(9004, "vsb-rech", "approved", 30000);
  assert.equal(gs.mpPedidoEstado({ id: enLista(gs, "vsb-rech")._mpId }).pagado, true);   // el aviso no llegó: lo encuentra la consulta
  assert.equal(mpFila("vsb-rech")[EST], "Confirmado"); assert.equal(cant(), 2);
  assert.equal(webhook(gs, 9003).estado, "ignorado");   // el rechazo viejo llega de nuevo: no pisa nada
  assert.equal(mpFila("vsb-rech")[EST], "Confirmado"); assert.doesNotMatch(mpFila("vsb-rech")[NOTAS], /estado MP/);
  ok("si el aviso no llega, la consulta al abrir el pedido lo confirma; un rechazo viejo no lo deshace");
}

// ─── 4. Pago en dos partes (dos tarjetas): el caso real ───
{
  const pagosMP = { 197805397644: P(197805397644, "vsb-dos", "approved", 239250), 196654959135: P(196654959135, "vsb-dos", "approved", 239250) };
  const { gs, mpFila, cant, telegram } = crearEntorno({ pagosMP });
  gs.agregar("Pedidos", { cliente: "Lucía G.", monto: 478499, estado: "Pendiente", detalle: "1x Silla · Azul", notas: "MercadoPago · ref: vsb-dos · email: l@mail.com" }, true);
  gs._stockAnotar("vsb-dos", silla(1));
  assert.equal(webhook(gs, 197805397644).estado, "monto_distinto");
  assert.equal(mpFila("vsb-dos")[EST], "Pendiente"); assert.equal(cant(), 3);
  assert.equal(enLista(gs, "vsb-dos").pagoMP, "Pagó $239.250 de $478.499");
  ok("primera tarjeta: todavía falta la otra mitad, sigue sin pagar y dice cuánto pagó");
  const r = webhook(gs, 196654959135);
  assert.equal(r.estado, "confirmado"); assert.equal(r.pagos, 2); assert.equal(r.total, 478500);
  assert.equal(mpFila("vsb-dos")[EST], "Confirmado"); assert.equal(cant(), 2);
  assert.match(mpFila("vsb-dos")[NOTAS], /pagado en 2 pagos \(total \$478\.500\)/); assert.doesNotMatch(mpFila("vsb-dos")[NOTAS], /⚠/);
  assert.equal(telegram.filter(t => /Pago MP aprobado \(en 2 pagos\)/.test(t)).length, 1);
  ok("segunda tarjeta: suma las dos, queda pagado, descuenta el stock una vez y avisa una vez");
  webhook(gs, 197805397644); webhook(gs, 196654959135);
  assert.equal(cant(), 2); assert.doesNotMatch(mpFila("vsb-dos")[NOTAS], /DUPLICADO/);
  ok("los avisos repetidos de las dos tarjetas no lo marcan como pago duplicado");
}

// ─── 5. Pedido que ya estaba trabado (notas viejas con las dos advertencias) ───
{
  const pagosMP = { 7001: P(7001, "vsb-viejo", "approved", 239250), 7002: P(7002, "vsb-viejo", "approved", 239250),
    7003: P(7003, "vsb-sinpago", "rejected", 30000), 7005: P(7005, "vsb-menos", "approved", 100) };
  const { gs, mpFila, cant, telegram, cache } = crearEntorno({ pagosMP });
  gs.agregar("Pedidos", { cliente: "Lucía G.", monto: 478499, estado: "Pendiente", detalle: "1x Silla · Azul",
    notas: "MercadoPago · ref: vsb-viejo · email: l@mail.com · pago MP 7001 aprobado ⚠ PAGÓ $239.250 DE $478.499 · pago MP 7002 aprobado ⚠ PAGÓ $239.250 DE $478.499" }, true);
  gs._stockAnotar("vsb-viejo", silla(1));
  pedidoMP(gs, "vsb-sinpago", "Pendiente"); pedidoMP(gs, "vsb-nada", "Pendiente");
  pedidoMP(gs, "vsb-menos", "Pendiente", { notas: " · pago MP 7005 aprobado ⚠ PAGÓ $100 DE $30.000" });
  pedidoMP(gs, "vsb-entregado", "Entregado");
  cache.set("mp_ok_7001", "1"); cache.set("mp_ok_7002", "1");   // la marca de «ya procesado» no frena la revisión
  const r = gs.mpRevisarPendientes({});
  assert.equal(r.revisados, 4); assert.equal(r.corregidos, 1);
  const viejo = r.lista.find(x => x.ref === "vsb-viejo");
  assert.equal(viejo.antes, "Pendiente"); assert.equal(viejo.ahora, "Confirmado"); assert.equal(viejo.mercadoPago, "aprobado");
  assert.equal(mpFila("vsb-viejo")[EST], "Confirmado"); assert.equal(cant(), 2);
  assert.match(mpFila("vsb-viejo")[NOTAS], /pagado en 2 pagos/); assert.doesNotMatch(mpFila("vsb-viejo")[NOTAS], /⚠/);
  assert.equal((mpFila("vsb-viejo")[NOTAS].match(/pago MP 7001/g) || []).length, 1);
  ok("revisión de los que ya figuraban sin pagar: corrige el que Mercado Pago muestra aprobado (dos pagos)");
  assert.equal(mpFila("vsb-sinpago")[EST], "Pendiente"); assert.equal(mpFila("vsb-nada")[EST], "Pendiente"); assert.equal(mpFila("vsb-menos")[EST], "Pendiente");
  assert.match(r.lista.find(x => x.ref === "vsb-sinpago").mercadoPago, /rechazado/);
  assert.match(r.lista.find(x => x.ref === "vsb-nada").mercadoPago, /ningún pago/);
  assert.match(r.lista.find(x => x.ref === "vsb-menos").mercadoPago, /pagó \$100 de \$30\.000/);
  assert.equal(mpFila("vsb-entregado")[EST], "Entregado");
  ok("no toca los rechazados, los que no tienen pago, los que pagaron de menos ni los entregados");
  const avisos = telegram.length, r2 = gs.mpRevisarPendientes({});
  assert.equal(r2.corregidos, 0); assert.equal(cant(), 2); assert.equal(telegram.length, avisos);
  ok("revisar de nuevo no cambia nada: ni stock ni avisos repetidos");
}

// ─── 6. Lo que NO tiene que confirmar ───
{
  const pagosMP = { 8001: P(8001, "vsb-a", "approved", 15000), 8002: P(8002, "vsb-otra", "approved", 15000),
    8003: P(8003, "vsb-b", "approved", 15000), 8004: P(8004, "vsb-b", "refunded", 15000, { transaction_amount_refunded: 15000 }) };
  const { gs, mpFila, cant } = crearEntorno({ pagosMP });
  pedidoMP(gs, "vsb-a", "Pendiente", { notas: " · pago MP 8002 aprobado ⚠ PAGÓ $15.000 DE $30.000" }); gs._stockAnotar("vsb-a", silla(1));
  assert.equal(gs._confirmarPagoMP(pagosMP[8001]).estado, "monto_distinto");
  assert.equal(mpFila("vsb-a")[EST], "Pendiente");
  ok("un pago anotado que en Mercado Pago es de OTRA compra no suma");
  pedidoMP(gs, "vsb-b", "Pendiente", { notas: " · pago MP 8004 aprobado ⚠ PAGÓ $15.000 DE $30.000" });
  assert.equal(gs._confirmarPagoMP(pagosMP[8003]).estado, "monto_distinto");
  assert.equal(mpFila("vsb-b")[EST], "Pendiente"); assert.equal(cant(), 3);
  assert.match(mpFila("vsb-b")[NOTAS], /⚠ PAGÓ \$15\.000 DE \$30\.000/);
  assert.equal((mpFila("vsb-b")[NOTAS].match(/⚠/g) || []).length, 1);
  ok("una parte que después se devolvió no suma: sigue sin pagar, con una sola advertencia");
}

// ─── 7. Las acciones nuevas piden sesión del CRM ───
{
  const { gs, cache } = crearEntorno();
  const llamar = (p) => JSON.parse(gs.manejar({ parameter: p }).getContent());
  for (const a of ["mp_pedido_estado", "mp_revisar_pendientes", "cancelados_auto"]) assert.equal(llamar({ action: a }).error, "auth");
  cache.set("panel_tok", "1");
  assert.equal(llamar({ action: "cancelados_auto", token: "tok" }).ok, true);
  ok("consultar un pago, revisar los pendientes y el borrado de cancelados solo andan con sesión del CRM");
}

// ─── 8. Cancelados: se borran solos a los 7 días de cancelados ───
{
  const { gs, fila, mpFila, webFila, cant, props, db } = crearEntorno();
  const DIA = 86400000, CANC = 18;   // columna «Cancelado el» de la pestaña Pedidos
  fila("pedidos externos", COLS_WEB, 0);
  fila("pedidos externos", web("VSB-C1", { estado: "Cancelado" }), 1);
  fila("pedidos externos", web("VSB-P1", { estado: "Pendiente" }), 2);
  fila("pedidos externos", web("VSB-E1", { estado: "Entregado" }), 3);
  pedidoMP(gs, "vsb-c2", "Cancelado"); pedidoMP(gs, "vsb-p2", "Pendiente"); pedidoMP(gs, "vsb-e2", "Entregado"); pedidoMP(gs, "vsb-k2", "Confirmado");
  const colW = () => db.crm_filas.find(f => f.hoja === "pedidos externos" && f.orden === 0).valores.indexOf("canceladoEl");
  const ms = v => new Date(v && v.$d ? v.$d : v).getTime();

  let r = gs.canceladosAuto({});
  assert.equal(r.activo, false); assert.equal(r.borrados.length, 0);
  assert.deepEqual(r.lista.map(x => x.pedido).sort(), ["VSB-C1", "vsb-c2"]);
  assert.ok(Math.abs(ms(mpFila("vsb-c2")[CANC]) - Date.now()) < 60000);
  assert.ok(Math.abs(ms(webFila("VSB-C1")[colW()]) - Date.now()) < 60000);
  ok("a los que ya estaban cancelados les anota la fecha de hoy (desde ahí corre la semana) y dice cuáles borraría");

  // Cancelados hace 8 días, pero todavía sin activar: no se borra nada
  const hace8 = { $d: new Date(Date.now() - 8 * DIA).toISOString() };
  mpFila("vsb-c2")[CANC] = hace8; webFila("VSB-C1")[colW()] = hace8;
  r = gs.canceladosAuto({});
  assert.equal(r.borrados.length, 0); assert.equal(mpFila("vsb-c2")[EST], "Cancelado"); assert.equal(webFila("VSB-C1")[COLS_WEB.indexOf("estado")], "Cancelado");
  ok("sin activar no borra nada, aunque ya hayan pasado los 7 días");

  // Un cancelado de hace 6 días no se borra todavía
  pedidoMP(gs, "vsb-c6", "Cancelado"); gs.canceladosAuto({});
  mpFila("vsb-c6")[CANC] = { $d: new Date(Date.now() - 6 * DIA).toISOString() };
  const stockAntes = cant(), clientes = db.crm_filas.filter(f => f.hoja === "clientes").length;
  r = gs.canceladosAuto({ activar: "1" });
  assert.equal(r.activo, true); assert.equal(props.BORRAR_CANCELADOS, "1");
  assert.deepEqual(r.borrados.map(x => x.pedido).sort(), ["VSB-C1", "vsb-c2"]);
  assert.equal(mpFila("vsb-c2")[EST], "Eliminado"); assert.equal(webFila("VSB-C1")[COLS_WEB.indexOf("estado")], "Eliminado");
  assert.equal(mpFila("vsb-c6")[EST], "Cancelado"); assert.deepEqual(r.lista.map(x => x.pedido), ["vsb-c6"]);
  ok("activado: borra los que llevan 7 días cancelados y deja el de 6 días");
  assert.equal(mpFila("vsb-p2")[EST], "Pendiente"); assert.equal(mpFila("vsb-e2")[EST], "Entregado"); assert.equal(mpFila("vsb-k2")[EST], "Confirmado");
  assert.equal(webFila("VSB-P1")[COLS_WEB.indexOf("estado")], "Pendiente"); assert.equal(webFila("VSB-E1")[COLS_WEB.indexOf("estado")], "Entregado");
  assert.equal(cant(), stockAntes); assert.equal(db.crm_filas.filter(f => f.hoja === "clientes").length, clientes);
  ok("nunca toca pendientes, pagados ni entregados, y no cambia el stock ni los clientes");
  assert.equal(gs.extPedidosListar({ todos: 1 }).find(x => x.orderNumber === "vsb-c6").seBorraEl.length, 10);
  ok("con el borrado activado, cada cancelado informa qué día se borra");

  // La fecha es la de la cancelación, no la de la compra: cancelar desde el CRM la anota y des-cancelar la borra
  const id = gs.extPedidosListar({ todos: 1 }).find(x => x.orderNumber === "vsb-p2")._mpId;
  gs._actualizarEstadoPedido({ id, estado: "Cancelado" });
  assert.ok(Math.abs(ms(mpFila("vsb-p2")[CANC]) - Date.now()) < 60000);
  gs._actualizarEstadoPedido({ id, estado: "Pendiente" });
  assert.equal(mpFila("vsb-p2")[CANC], "");
  const filaP1 = db.crm_filas.findIndex(f => f.hoja === "pedidos externos" && f.valores[1] === "VSB-P1") - db.crm_filas.findIndex(f => f.hoja === "pedidos externos") + 1;
  assert.equal(gs.extPedidoActualizar({ row: String(filaP1), campo: "estado", valor: "Cancelado", orderNumber: "VSB-P1" }).ok, true);
  assert.ok(Math.abs(ms(webFila("VSB-P1")[colW()]) - Date.now()) < 60000);
  gs.extPedidoActualizar({ row: String(filaP1), campo: "estado", valor: "Pendiente", orderNumber: "VSB-P1" });
  assert.equal(webFila("VSB-P1")[colW()], "");
  ok("al cancelar desde el CRM se guarda la fecha de ese momento; si el pedido vuelve a Pendiente, se borra");
}

console.log("\n" + n + " pruebas OK");
