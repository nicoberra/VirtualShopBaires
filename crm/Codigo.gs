/* ============================================================
   CRM — Virtual Shop Baires
   Google Apps Script — pegar TODO en un archivo Codigo.gs

   Publicar como: Aplicación Web
     Ejecutar como: Yo
     Quién tiene acceso: Cualquiera
   ============================================================ */

// ─── CONFIGURACIÓN ───────────────────────────────────────────
// Ya está puesto el ID de tu planilla — no lo toques
var SHEET_ID = '1sufFbmZQzjG8i8FP-XybYReqeQgsHFjhSV2KEMaNTnA';

// Productos y Pedidos externos están en pestañas de la misma planilla CRM
var PRODUCTOS_SHEET_ID = SHEET_ID;
var PEDIDOS_SHEET_ID   = SHEET_ID;

// Tabs de categorías en el Sheet de Productos (en orden)
var CAT_TABS = ['Juguetes','Belleza','Piletas ','Inflables','Bazar, baño y cocina',
                'Muebles para el hogar','Camping','Playa','Mascotas',
                'Pilates y Yoga','Fitness y musculacion'];

// Para fotos de productos (GitHub repo de la tienda)
var GH_TOKEN  = PropertiesService.getScriptProperties().getProperty('GH_TOKEN') || '';
var GH_REPO   = 'nicoberra/VirtualShopBaires';
var GH_BRANCH = 'main';

// Para comprobantes de pago (carpeta de Google Drive)
// Creá una carpeta en Drive → copiá el ID de la URL
var COMPROB_FOLDER_ID = '';   // ← PEGAR ID DE CARPETA DRIVE AQUÍ (opcional)

// Mercado Pago Checkout Pro
// Obtené el Access Token en: mercadopago.com.ar/developers → Tu aplicación → Credenciales
var MP_ACCESS_TOKEN = PropertiesService.getScriptProperties().getProperty('MP_ACCESS_TOKEN') || '';

// Avisos por Telegram cuando entra un pedido (opcional).
// Se leen de Propiedades del script (TG_TOKEN y TG_CHAT) para no publicarlos en el repo.
var TG_TOKEN = PropertiesService.getScriptProperties().getProperty('TG_TOKEN') || '';
var TG_CHAT  = PropertiesService.getScriptProperties().getProperty('TG_CHAT')  || '';

// Datos bancarios para transferencia (se muestran en el checkout)
var BANK_ALIAS   = 'virtualshopbairescvu';
var BANK_CBU     = '0000003100000091453220';
var BANK_TITULAR = 'BR TRADE SRL';
var BANK_BANCO   = 'Mercado Pago CVU';
var BANK_CUIT    = '30-71077182-7';
// ─────────────────────────────────────────────────────────────

// Estructura de cada pestaña: k = clave API, h = título en la hoja
var TABS = {
  // Productos de cada pedido web o de Mercado Pago, para descontar el stock al cobrar (DEC-VSB-029)
  'Stock vendido': [
    { k:'id',      h:'ID'       },
    { k:'fecha',   h:'Fecha'    },
    { k:'ref',     h:'Pedido'   },
    { k:'items',   h:'Productos'},
    { k:'estado',  h:'Estado'   },
    { k:'detalle', h:'Detalle'  }
  ],
  // Pedidos de aviso "Avisame cuándo entra" (uno por persona y producto)
  'Avisos': [
    { k:'id',        h:'ID'        },
    { k:'fecha',     h:'Fecha'     },
    { k:'nombre',    h:'Nombre'    },
    { k:'whatsapp',  h:'WhatsApp'  },
    { k:'email',     h:'Email'     },
    { k:'producto',  h:'Producto'  },
    { k:'categoria', h:'Categoría' },
    { k:'estado',    h:'Estado'    },
    { k:'mail',      h:'Mail enviado' },
    { k:'avisado',   h:'Avisado'   }
  ],
  'Clientes': [
    { k:'id',       h:'ID'        },
    { k:'fecha',    h:'Fecha'     },
    { k:'nombre',   h:'Nombre'    },
    { k:'telefono', h:'Teléfono'  },
    { k:'email',    h:'Email'     },
    { k:'ciudad',   h:'Ciudad'    },
    { k:'notas',    h:'Notas'     },
    { k:'origen',   h:'Origen'    },
    { k:'clave',    h:'Clave'     },
    // Columnas agregadas al final (2026-10-13): la ficha del CRM ya las pedía y se perdían
    { k:'apellido',  h:'Apellido'      },
    { k:'dni',       h:'DNI'           },
    { k:'direccion', h:'Dirección'     },
    { k:'cp',        h:'CP'            },
    { k:'provincia', h:'Provincia'     },
    { k:'cuit',      h:'CUIT'          },
    { k:'iva',       h:'Condición IVA' },
    { k:'razon',     h:'Razón social'  }
  ],
  'Pedidos': [
    { k:'id',          h:'ID'           },
    { k:'fecha',       h:'Fecha'        },
    { k:'cliente',     h:'Cliente'      },
    { k:'telefono',    h:'Teléfono'     },
    { k:'detalle',     h:'Detalle'      },
    { k:'monto',       h:'Monto'        },
    { k:'estado',      h:'Estado'       },
    { k:'notas',       h:'Notas'        },
    { k:'comprobante', h:'Comprobante'  },
    { k:'clienteid',   h:'ClienteID'    },
    { k:'utm',         h:'UTM'          },  // origen de la visita (utm_campaign=oferta, etc.)
    // Agregadas al final (2026-11-24): los pedidos con Mercado Pago no guardaban adónde enviar
    { k:'direccion',   h:'Dirección'    },
    { k:'dni',         h:'DNI'          },
    { k:'entrega',     h:'Entrega'      },
    { k:'obs',         h:'Notas cliente' },
    // Agregadas al final (v38): costo del envío cobrado (no es ganancia) y número de seguimiento del correo
    { k:'envio',       h:'Envío'        },
    { k:'seguimiento', h:'Seguimiento'  },
    // Agregada al final (v44): «¿Cómo nos conociste?» del checkout o del pedido cargado a mano en el CRM
    { k:'conocio',     h:'Cómo nos conoció' },
    // Agregada al final (v46): cuándo se canceló (los cancelados se borran solos a los 7 días de esa fecha)
    { k:'canceladoel', h:'Cancelado el' }
  ],
  // Botón de arrepentimiento (ley de defensa del consumidor): un pedido por fila, con código ARR-…
  'Arrepentimientos': [
    { k:'id',       h:'ID'       },
    { k:'fecha',    h:'Fecha'    },
    { k:'codigo',   h:'Código'   },
    { k:'nombre',   h:'Nombre'   },
    { k:'email',    h:'Email'    },
    { k:'telefono', h:'Teléfono' },
    { k:'pedido',   h:'Pedido'   },
    { k:'motivo',   h:'Motivo'   },
    { k:'estado',   h:'Estado'   },
    { k:'vinculo',  h:'Pedido encontrado' }
  ],
  'Suscriptores': [
    { k:'id',     h:'ID'     },
    { k:'fecha',  h:'Fecha'  },
    { k:'email',  h:'Email'  },
    { k:'nombre', h:'Nombre' },
    { k:'origen', h:'Origen' }
  ]
};

var PRODUCTOS_COLS = ['Nombre','Categoría','Precio','Stock','Costo','Destacado'];

// ─── PUNTO DE ENTRADA ────────────────────────────────────────

function doGet(e)  { return manejar(e); }
function doPost(e) { return manejar(e); }

function manejar(e) {
  var p = (e && e.parameter) ? e.parameter : {};

  // Handle raw JSON POST body (checkout sends body: JSON.stringify(payload))
  if (!p.action && e && e.postData && e.postData.contents) {
    try {
      var bd = JSON.parse(e.postData.contents);
      if (bd && bd.action) p = bd;
    } catch(ex) {}
  }

  var out;
  try {
    var accion = p.action || 'list';
    var tab    = p.tab    || 'Clientes';
    if (['list','add','update','delete'].indexOf(accion) >= 0 && !TABS[tab])
      throw 'Pestaña inválida: ' + tab;

    // Acciones que requieren token de admin
    var ADMIN_ACTIONS = {
      'list':1,'add':1,'update':1,'delete':1,
      'productos_list':1,'productos_save':1,'productos_add':1,
      'fotos_list':1,'foto_subir':1,'foto_borrar':1,'fotos_orden':1,
      'ext_productos_list':1,'ext_producto_update':1,'ext_producto_guardar':1,'variante_foto_subir':1,'variante_fotos_set':1,'ext_producto_agregar':1,'ext_variantes_set':1,
      'gh_estado':1,'sb_estado':1,'producto_foto_subir':1,'producto_fotos_set':1,'ext_variante_agregar':1,
      'ext_producto_eliminar':1,'ext_categoria_agregar':1,'ext_categoria_eliminar':1,
      'ext_categorias_list':1,'ext_categoria_foto':1,'fotos_papelera':1,
      'ext_productos_papelera':1,'ext_producto_restaurar':1,'ext_categoria_encuadre':1,
      'ext_pedidos_list':1,'ext_pedidos_listar':1,'ext_pedido_update':1,
      'push_suscribir':1,'push_desuscribir':1,'push_probar':1,
      'leads_list':1, 'mp_conciliar':1, 'ext_pedido_comprobante':1,
      'mp_pedido_estado':1, 'mp_revisar_pendientes':1, 'cancelados_auto':1,
      'stock_revisar':1, 'stock_revisado':1, 'capi_probar':1, 'visitas_resumen':1,
      // Viejas, sin uso en la web (la tienda usa registerUser / loginUser): públicas dejaban tomar la ficha de otro
      'registrar':1, 'login':1, 'comprobante_subir':1
    };
    if (ADMIN_ACTIONS[accion]) {
      var tok = String(p.token || '').trim();
      if (!tok || CacheService.getScriptCache().get('panel_' + tok) !== '1')
        return responder({ ok:false, error:'auth' }, p.callback);
    }

    if      (SBP[accion] && _productosEnSupabase()) out = SBP[accion](p);   // productos en Supabase
    else if (accion === 'list')            out = { ok:true, rows:  listar(tab) };
    else if (accion === 'add')             out = { ok:true, id:    agregar(tab, p) };
    else if (accion === 'update')          out = (tab === 'Pedidos' && p.estado !== undefined) ? _actualizarEstadoPedido(p) : { ok:true, updated: actualizar(tab, p) };
    else if (accion === 'delete')          out = { ok:true, deleted: borrar(tab, p.id) };
    else if (accion === 'registrar')       out = registrar(p);
    else if (accion === 'login')           out = login(p);
    else if (accion === 'suscribir')       out = { ok:true, id: suscribir(p) };
    else if (accion === 'push_clave')      out = pushClave();
    else if (accion === 'push_suscribir')  out = pushSuscribir(p);
    else if (accion === 'push_desuscribir') out = pushDesuscribir(p);
    else if (accion === 'push_probar')     out = pushProbar(p);
    else if (accion === 'push_pendientes') out = pushPendientes(p);
    else if (accion === 'productos_list')  out = { ok:true, rows: productosListar() };
    else if (accion === 'productos_save')  out = { ok:true, saved: productosGuardar(p) };
    else if (accion === 'productos_add')   out = { ok:true, id: productosAgregar(p) };
    else if (accion === 'fotos_list')      out = { ok:true, fotos: fotosListar(p) };
    else if (accion === 'foto_subir')      out = { ok:true, foto:    fotoSubir(p) };
    else if (accion === 'foto_borrar')     out = { ok:true, borrada: fotoBorrar(p) };
    else if (accion === 'fotos_orden')     out = { ok:true, ordenado: fotosOrdenar(p) };
    else if (accion === 'comprobante_subir') out = { ok:true, url: comprobanteSubir(p) };
    else if (accion === 'mp_preferencia')       out = crearPreferencia(p);
    else if (accion === 'ext_productos_list')    out = { ok:true, rows: extProductosListar(p) };
    else if (accion === 'ext_producto_update')   out = extProductoActualizar(p);
    else if (accion === 'ext_producto_agregar')  out = extProductoAgregar(p);
    else if (accion === 'ext_variantes_set')     out = extVariantesSet(p);
    else if (accion === 'gh_estado')             out = { ok:true, gh: !!GH_TOKEN };
    else if (accion === 'sb_estado')             out = sbEstado();
    else if (accion === 'producto_foto_subir')   out = productoFotoSubir(p);
    else if (accion === 'producto_fotos_set')    out = productoFotosSet(p);
    else if (accion === 'ext_variante_agregar')  out = extVarianteAgregar(p);
    else if (accion === 'ext_producto_eliminar') out = extProductoEliminar(p);
    else if (accion === 'ext_categoria_agregar') out = extCategoriaAgregar(p);
    else if (accion === 'ext_categoria_eliminar') out = extCategoriaEliminar(p);
    else if (accion === 'ext_pedidos_list')     { var lpe = extPedidosListar(p); out = Array.isArray(lpe) ? { ok:true, rows: lpe } : lpe; }
    else if (accion === 'ext_pedidos_listar')   out = extPedidosListar(p);
    else if (accion === 'ext_pedido_update')    out = extPedidoActualizar(p);
    else if (accion === 'ext_pedido_comprobante') out = extPedidoComprobante(p);
    else if (accion === 'leads_list')           out = leadsListar();
    else if (accion === 'createOrder')          out = crearPedido(p);
    else if (accion === 'conocio_consultar')    out = conocioConsultar(p);   // checkout: ¿le preguntamos «¿Cómo nos conociste?»?
    else if (accion === 'stock_revisar')        out = stockRevisarListar();
    else if (accion === 'stock_revisado')       out = stockMarcarRevisado(p);
    else if (accion === 'arrepentimiento')      out = arrepentimientoCrear(p);
    else if (accion === 'capi_probar')          out = _capiProbar(p);
    else if (accion === 'version')              out = { ok:true, version: 'v48-errores-de-la-tienda' };
    else if (accion === 'aviso_stock')          out = avisoStockGuardar(p);
    else if (accion === 'loginPanel')           out = loginPanel(p);
    else if (accion === 'verifyPanel')          out = verifyPanel(p);
    else if (accion === 'loginDispositivo')     out = loginDispositivo(p);
    else if (accion === 'olvidarDispositivo')   out = olvidarDispositivo(p);
    else if (accion === 'ranking_actualizar')   out = actualizarRanking(p);
    else if (accion === 'mp_webhook')           out = mpWebhook(p, e);
    else if (accion === 'mp_conciliar')         out = conciliarDesdeCRM(p);
    else if (accion === 'mp_pedido_estado')     out = mpPedidoEstado(p);
    else if (accion === 'mp_revisar_pendientes') out = mpRevisarPendientes(p);
    else if (accion === 'cancelados_auto')      out = canceladosAuto(p);
    else if (accion === 'mis_pedidos')          out = tiendaMisPedidos(p);
    else if (accion === 'mi_actividad')         out = tiendaMiActividad(p);
    else if (accion === 'visita')               out = tiendaVisita(p);
    else if (accion === 'error_web')            out = errorWeb(p);
    else if (accion === 'visitas_resumen')      out = visitasResumen(p);
    else if (accion === 'catalogo')             out = catalogoPublico();
    // Cuentas de clientes y seguimiento (antes en otro script: ahora todo vive acá)
    else if (accion === 'registerUser')         out = tiendaRegistrar(p);
    else if (accion === 'loginUser')            out = tiendaLogin(p);
    else if (accion === 'changePassword')       out = tiendaCambiarClave(p);
    else if (accion === 'verifyEmail')          out = tiendaVerificarEmail(p);
    else if (accion === 'forgotPassword')       out = tiendaOlvideClave(p);
    else if (accion === 'resetPassword')        out = tiendaNuevaClave(p);
    else if (accion === 'subscribe')            out = { ok:true, id: suscribir(p) };
    else if (accion === 'getMyOrders')          out = tiendaMisPedidos(p);
    else if (accion === 'getOrder')             out = tiendaPedido(p);
    else if (accion === 'cancelOrder')          out = tiendaCancelarPedido(p);
    else if (accion === 'uploadProof')          out = tiendaComprobante(p);
    else throw 'Acción desconocida: ' + accion;

  } catch(err) {
    out = { ok:false, error: String(err) };
    _registrarError(accion, err);
  }
  if (CAMBIAN_CATALOGO[accion]) _catalogoInvalidar();   // la tienda ve los cambios al instante
  return responder(out, p.callback);
}

function responder(obj, callback) {
  var json = JSON.stringify(obj);
  if (callback)
    return ContentService.createTextOutput(callback + '(' + json + ');')
      .setMimeType(ContentService.MimeType.JAVASCRIPT);
  return ContentService.createTextOutput(json)
    .setMimeType(ContentService.MimeType.JSON);
}

// ─── TELEGRAM ────────────────────────────────────────────────

// Un aviso que no sale queda anotado en «Errores» (sin volver a avisar por Telegram: evita el bucle
// _registrarError → avisarTelegram → _registrarError).
var _TG_FALLANDO = false;
function avisarTelegram(texto) {
  if (!TG_TOKEN || !TG_CHAT || _TG_FALLANDO) return;
  var error = '';
  try {
    var r = UrlFetchApp.fetch('https://api.telegram.org/bot' + TG_TOKEN + '/sendMessage', {
      method: 'post', muteHttpExceptions: true,
      payload: { chat_id: TG_CHAT, text: texto, disable_web_page_preview: 'true' }
    });
    var code = r && typeof r.getResponseCode === 'function' ? r.getResponseCode() : 200;
    if (code >= 300) error = 'Telegram respondió ' + code;
  } catch(e) { error = String(e); }
  if (error) {
    _TG_FALLANDO = true;
    try { _registrarError('telegram', error + ' · aviso: ' + String(texto).slice(0, 120)); } finally { _TG_FALLANDO = false; }
  }
}

// ─── NOTIFICACIONES PUSH (CRM instalado en celular o compu) ──
// Web Push estándar con VAPID (ES256). El aviso va sin contenido: el dispositivo se despierta,
// el service worker pide el detalle con push_pendientes y muestra la notificación.
// Las claves VAPID se crean solas acá la primera vez (la privada nunca sale del servidor).
var PUSH_MAX = 30, PUSH_TTL_EVENTOS = 21600;
var PUSH_HOSTS = /^https:\/\/(fcm\.googleapis\.com|[a-z0-9.-]*push\.services\.mozilla\.com|web\.push\.apple\.com|[a-z0-9.-]+\.notify\.windows\.com)\//;

// Curva P-256. Las constantes se crean al usarse (si BigInt faltara, solo fallan los avisos).
var _EC = null;
function _ec() {
  if (_EC) return _EC;
  var B = BigInt;
  return _EC = {
    Z: B(0), U: B(1), D: B(2), T: B(3), C: B(4), O: B(8),
    p:  B('0xffffffff00000001000000000000000000000000ffffffffffffffffffffffff'),
    n:  B('0xffffffff00000000ffffffffffffffffbce6faada7179e84f3b9cac2fc632551'),
    gx: B('0x6b17d1f2e12c4247f8bce6e563a440f277037d812deb33a0f4a13945d898c296'),
    gy: B('0x4fe342e2fe1a7f9b8ee7eb4a7c0f9e162bce33576b315ececbb6406837bf51f5')
  };
}
function _pmod(a, m) { var r = a % m; return r < _ec().Z ? r + m : r; }
function _pinv(a, m) {               // inverso modular (Euclides extendido)
  var E = _ec(), x0 = E.Z, x1 = E.U, r0 = m, r1 = _pmod(a, m);
  while (r1 !== E.Z) { var q = r0 / r1, t = r0 - q * r1; r0 = r1; r1 = t; t = x0 - q * x1; x0 = x1; x1 = t; }
  return _pmod(x0, m);
}
// Puntos en coordenadas jacobianas [X, Y, Z]; a = -3
function _pdbl(P) {
  var E = _ec(), p = E.p, X = P[0], Y = P[1], Z = P[2];
  if (Y === E.Z || Z === E.Z) return [E.Z, E.U, E.Z];
  var d = _pmod(Y * Y, p), s = _pmod(E.C * X * d, p), z2 = _pmod(Z * Z, p);
  var m = _pmod(E.T * (X - z2) * (X + z2), p);
  var x3 = _pmod(m * m - E.D * s, p);
  return [x3, _pmod(m * (s - x3) - E.O * d * d, p), _pmod(E.D * Y * Z, p)];
}
function _padd(P, Q) {
  var E = _ec(), p = E.p;
  if (P[2] === E.Z) return Q; if (Q[2] === E.Z) return P;
  var z1 = _pmod(P[2] * P[2], p), z2 = _pmod(Q[2] * Q[2], p);
  var u1 = _pmod(P[0] * z2, p), u2 = _pmod(Q[0] * z1, p);
  var s1 = _pmod(P[1] * z2 * Q[2], p), s2 = _pmod(Q[1] * z1 * P[2], p);
  if (u1 === u2) return s1 === s2 ? _pdbl(P) : [E.Z, E.U, E.Z];
  var h = _pmod(u2 - u1, p), r = _pmod(s2 - s1, p), h2 = _pmod(h * h, p), h3 = _pmod(h2 * h, p);
  var x3 = _pmod(r * r - h3 - E.D * u1 * h2, p);
  return [x3, _pmod(r * (u1 * h2 - x3) - s1 * h3, p), _pmod(h * P[2] * Q[2], p)];
}
function _pmul(k) {                  // k·G, devuelve [x, y] afín
  var E = _ec(), R = [E.Z, E.U, E.Z], A = [E.gx, E.gy, E.U];
  while (k > E.Z) { if (k % E.D === E.U) R = _padd(R, A); A = _pdbl(A); k = k / E.D; }
  var zi = _pinv(R[2], E.p), zi2 = _pmod(zi * zi, E.p);
  return [_pmod(R[0] * zi2, E.p), _pmod(R[1] * zi2 * zi, E.p)];
}
function _bytesU(b) { return b.map(function(x) { return x < 0 ? x + 256 : x; }); }
function _bytesHex(b) { return _bytesU(b).map(function(x) { return ('0' + x.toString(16)).slice(-2); }).join(''); }
function _bigBytes(n) { var h = n.toString(16); while (h.length < 64) h = '0' + h; var o = []; for (var i = 0; i < 64; i += 2) o.push(parseInt(h.substr(i, 2), 16)); return o; }
function _b64url(bytes) {
  return Utilities.base64EncodeWebSafe(bytes.map(function(x) { return x > 127 ? x - 256 : x; })).replace(/=+$/, '');
}
function _b64urlTxt(s) { return _b64url(_bytesU(Utilities.newBlob(s).getBytes())); }
function _shaBytes(s) { return _bytesU(Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, String(s), Utilities.Charset.UTF_8)); }
// 512 bits de azar del servidor + la clave + el mensaje (sesgo despreciable al reducir mod n)
function _azar512(extra) {
  var a = _shaBytes('a' + Utilities.getUuid() + Utilities.getUuid() + Date.now() + extra);
  var b = _shaBytes('b' + Utilities.getUuid() + Utilities.getUuid() + Math.random() + extra);
  return BigInt('0x' + _bytesHex(a.concat(b)));
}

function _pushClaves() {
  var pr = PropertiesService.getScriptProperties();
  var d = pr.getProperty('PUSH_VAPID_PRIVADA'), pub = pr.getProperty('PUSH_VAPID_PUBLICA');
  if (d && pub) return { d: BigInt('0x' + d), pub: pub };
  var lock = LockService.getScriptLock(); lock.waitLock(10000);
  try {
    d = pr.getProperty('PUSH_VAPID_PRIVADA'); pub = pr.getProperty('PUSH_VAPID_PUBLICA');
    if (d && pub) return { d: BigInt('0x' + d), pub: pub };
    var E = _ec(), k = _pmod(_azar512('clave'), E.n - E.U) + E.U, Q = _pmul(k);
    pub = _b64url([4].concat(_bigBytes(Q[0]), _bigBytes(Q[1])));
    pr.setProperty('PUSH_VAPID_PRIVADA', k.toString(16));
    pr.setProperty('PUSH_VAPID_PUBLICA', pub);
    return { d: k, pub: pub };
  } finally { lock.releaseLock(); }
}
function _es256(texto, d) {          // firma ECDSA P-256 + SHA-256 en formato JWS (r||s)
  var E = _ec(), n = E.n, e = BigInt('0x' + _bytesHex(_shaBytes(texto)));
  for (;;) {
    var k = _pmod(_azar512(d.toString(16) + e.toString(16)), n - E.U) + E.U;
    var r = _pmod(_pmul(k)[0], n); if (r === E.Z) continue;
    var s = _pmod(_pinv(k, n) * (e + r * d), n); if (s === E.Z) continue;
    return _b64url(_bigBytes(r).concat(_bigBytes(s)));
  }
}
function _vapidJwt(aud, cl) {
  var h = _b64urlTxt(JSON.stringify({ typ:'JWT', alg:'ES256' }));
  var c = _b64urlTxt(JSON.stringify({ aud: aud, exp: Math.floor(Date.now() / 1000) + 12 * 3600, sub: 'https://virtualshopbaires.com.ar' }));
  return h + '.' + c + '.' + _es256(h + '.' + c, cl.d);
}

function _pushHoja() {
  var libro = ss(), sh = libro.getSheetByName('Push');
  if (!sh) {
    sh = libro.insertSheet('Push');
    sh.appendRow(['Endpoint (hash)', 'Endpoint', 'Creado', 'Último uso', 'Panel', 'Navegador', 'Secreto (hash)', 'Clave (hash)']);
    sh.setFrozenRows(1);
  }
  return sh;
}
function _pushValido(ep) { return typeof ep === 'string' && ep.length < 1000 && PUSH_HOSTS.test(ep); }
// Una suscripción vale mientras no cambie PANEL_PASS (igual que los dispositivos de confianza)
function _pushVigente(fila) { return fila[7] === _claveHashPanel(); }

function pushClave() { return { ok:true, clave: _pushClaves().pub }; }

function pushSuscribir(p) {
  var ep = String(p.endpoint || '');
  if (!_pushValido(ep)) return { ok:false, error:'endpoint' };
  var lock = LockService.getScriptLock(); lock.waitLock(10000);
  try {
    var sh = _pushHoja(), h = _sha256(ep), datos = sh.getDataRange().getValues();
    var panel = p.panel === 'ops' ? 'ops' : 'crm', nav = String(p.navegador || '').slice(0, 120);
    var secreto = (Utilities.getUuid() + Utilities.getUuid()).replace(/-/g, ''), clave = _claveHashPanel();
    for (var i = datos.length - 1; i >= 1; i--) {
      if (datos[i][0] === h) {
        [[4, new Date()], [5, panel], [6, nav], [7, _sha256(secreto)], [8, clave]].forEach(function(c) { sh.getRange(i + 1, c[0]).setValue(c[1]); });
        return { ok:true, secreto: secreto };
      }
    }
    sh.appendRow([h, ep, new Date(), new Date(), panel, nav, _sha256(secreto), clave]);
    var sobran = sh.getLastRow() - 1 - PUSH_MAX;
    if (sobran > 0) sh.deleteRows(2, sobran);          // quedan los más nuevos
    return { ok:true, secreto: secreto };
  } finally { lock.releaseLock(); }
}

function pushDesuscribir(p) {
  var h = _sha256(String(p.endpoint || '')), sh = _pushHoja(), datos = sh.getDataRange().getValues();
  for (var i = datos.length - 1; i >= 1; i--) if (datos[i][0] === h) sh.deleteRow(i + 1);
  return { ok:true };
}

// El service worker pide el detalle de los avisos. Solo responde a un dispositivo suscripto
// con su secreto (lo recibió al activar, con la sesión del panel) y si PANEL_PASS no cambió.
function pushPendientes(p) {
  var h = _sha256(String(p.endpoint || '')), hs = _sha256(String(p.secreto || ''));
  var datos = _pushHoja().getDataRange().getValues(), esta = false;
  for (var i = 1; i < datos.length; i++) if (datos[i][0] === h && datos[i][6] === hs && _pushVigente(datos[i])) { esta = true; break; }
  if (!esta) return { ok:false, error:'endpoint' };
  var cache = CacheService.getScriptCache(), ev = [];
  try { ev = JSON.parse(cache.get('push_eventos') || '[]'); } catch (e) {}
  // Cada aviso se entrega UNA vez por dispositivo: el celular puede atender dos avisos a la vez (dos procesos
  // del service worker) y los dos tomaban la misma novedad → la venta llegaba repetida. Ahora el servidor
  // reparte: a cada consulta le da la novedad más vieja que ese dispositivo todavía no recibió, y la anota.
  var desde = Number(p.desde) || (Date.now() - 15 * 60 * 1000);
  var lk = LockService.getScriptLock();
  if (!lk.tryLock(5000)) return { ok:true, eventos: ev.filter(function(e) { return e.ts > desde; }) };
  try {
    var kEnt = 'push_ent_' + String(h).slice(0, 40), entregados = [];
    try { entregados = JSON.parse(cache.get(kEnt) || '[]'); } catch (e) {}
    var sig = ev.filter(function(e) { return e.ts > desde && entregados.indexOf(e.id) < 0; })
                .sort(function(x, y) { return x.ts - y.ts; })[0];
    if (sig) { entregados.push(sig.id); cache.put(kEnt, JSON.stringify(entregados.slice(-40)), PUSH_TTL_EVENTOS); }
    return { ok:true, eventos: sig ? [sig] : [], uno: true };
  } finally { lk.releaseLock(); }
}

// Guarda el aviso y despierta a todos los dispositivos suscriptos. Nunca frena la venta.
// clave (opcional): el mismo aviso (por ejemplo «pedido_VSB-123») no sale dos veces aunque la venta se reintente
function avisarPush(titulo, cuerpo, seccion, clave) {
  try {
    var cache = CacheService.getScriptCache(), ev = [];
    if (clave) {
      var kAv = 'push_av_' + _md5(String(clave));
      if (cache.get(kAv)) return;
      cache.put(kAv, '1', PUSH_TTL_EVENTOS);
    }
    // Lock corto para leer y escribir la lista: dos avisos simultáneos no se pisan (auditoría v37).
    // Si esta ejecución ya tiene el lock (pago de MP, stock) se usa ese; si no se consigue en 3 s, se guarda igual.
    var lk = null, propio = false;
    try {
      lk = LockService.getScriptLock();
      if (!(typeof lk.hasLock === 'function' && lk.hasLock())) propio = !!lk.tryLock(3000);
    } catch (e) {}
    try {
      try { ev = JSON.parse(cache.get('push_eventos') || '[]'); } catch (e) {}
      ev.push({ id: Utilities.getUuid().slice(0, 8), ts: Date.now(), t: String(titulo).slice(0, 80), b: String(cuerpo || '').slice(0, 240), s: seccion || 'pedidos' });
      cache.put('push_eventos', JSON.stringify(ev.slice(-20)), PUSH_TTL_EVENTOS);
    } finally { if (propio) { try { lk.releaseLock(); } catch (e) {} } }

    var sh = _pushHoja(), datos = sh.getDataRange().getValues(), subs = [];
    var muertos = {};
    for (var i = 1; i < datos.length; i++) {
      if (!_pushVigente(datos[i])) muertos[datos[i][0]] = 1;
      else if (_pushValido(datos[i][1])) subs.push(datos[i]);
    }
    var cl = subs.length ? _pushClaves() : null, jwts = {};
    var reqs = subs.map(function(s) {
      var aud = s[1].match(/^https:\/\/[^\/]+/)[0];
      if (!jwts[aud]) jwts[aud] = _vapidJwt(aud, cl);
      return { url: s[1], method: 'post', muteHttpExceptions: true, payload: '',
               headers: { TTL: '86400', Urgency: 'high', Authorization: 'vapid t=' + jwts[aud] + ', k=' + cl.pub } };
    });
    var res = reqs.length ? UrlFetchApp.fetchAll(reqs) : [];
    res.forEach(function(r, j) {
      var c = r.getResponseCode();
      if (c === 404 || c === 410) muertos[subs[j][0]] = 1;           // el navegador la dio de baja
      else if (c >= 400) _registrarError('push', c + ' ' + String(r.getContentText()).slice(0, 200));
    });
    if (Object.keys(muertos).length) {
      var d2 = sh.getDataRange().getValues();
      for (var k = d2.length - 1; k >= 1; k--) if (muertos[d2[k][0]]) sh.deleteRow(k + 1);
    }
  } catch (e) { try { _registrarError('push', String(e)); } catch (x) {} }
}

function pushProbar(p) {
  // venta=1: simula el aviso de una venta (mismo texto y formato que una real) sin crear ningún pedido
  if (p && String(p.venta) === '1') {
    var n = 'PRUEBA-' + Date.now();
    avisarPush('🛒 Nueva venta en la web', 'Venta de prueba · ' + _pesos(42999.1) + ' · transferencia · Pedido ' + n, 'pedidos', 'pedido_' + n);
    return { ok:true, pedido: n };
  }
  avisarPush('🔔 Notificaciones activadas', 'Desde ahora te aviso acá cada venta nueva.', 'panel');
  return { ok:true };
}

// ─── HOJA HELPERS ────────────────────────────────────────────

// Abre la planilla única. Los datos del CRM (pedidos, clientes, cuentas, etc.) viven en Supabase:
// ss() devuelve un "libro" donde esas pestañas leen y escriben en la tabla crm_filas, y el resto
// (pestañas viejas de productos) sigue yendo a la planilla real.
var _LIBRO = null;
function ss() {
  if (!_datosEnSupabase()) return SpreadsheetApp.openById(SHEET_ID);
  return _LIBRO || (_LIBRO = _libroSB());
}

// ─── DATOS DEL CRM EN SUPABASE (tabla crm_filas) ─────────────
// Cada fila de una pestaña es una fila de crm_filas (encabezado incluido, con orden 0), así toda la lógica
// que ya funcionaba con la planilla sigue igual. La primera vez copia sola los datos de la planilla
// (que queda intacta como respaldo). Volver atrás: propiedad FUENTE_DATOS = planilla.
var DATOS_HOJAS = { 'arrepentimientos':1, 'stock vendido':1, 'avisos':1,'clientes':1, 'pedidos':1, 'suscriptores':1, 'pedidos externos':1, 'usuarios':1, 'dispositivos':1, 'push':1, 'errores':1, 'actividad':1, 'visitas':1 };
var _DATOS_SB = null;
function _datosEnSupabase() {
  if (_DATOS_SB === null) _DATOS_SB = !!SB_KEY && PropertiesService.getScriptProperties().getProperty('FUENTE_DATOS') !== 'planilla';
  return _DATOS_SB;
}
function _celdaA(v) {
  if (v instanceof Date) return isNaN(v.getTime()) ? '' : { $d: v.toISOString() };
  return (v === undefined || v === null) ? '' : v;
}
function _celdaDe(v) {
  if (v && typeof v === 'object' && v.$d) return new Date(v.$d);
  return (v === undefined || v === null) ? '' : v;
}
var _ORDEN_SEQ = 0;
function _ordenNuevo() { return Date.now() * 1000 + (_ORDEN_SEQ++ % 1000); }

function _libroSB() {
  var real = null, hojas = {};
  var R = function() { return real || (real = SpreadsheetApp.openById(SHEET_ID)); };
  var hoja = function(n) { var k = String(n).trim().toLowerCase(); return hojas[k] || (hojas[k] = new _HojaSB(String(n).trim(), k)); };
  return {
    getSheetByName: function(n) {
      if (!DATOS_HOJAS[String(n).trim().toLowerCase()]) return R().getSheetByName(n);
      var h = hoja(n); return h._existe() ? h : null;
    },
    insertSheet: function(n) {
      if (!DATOS_HOJAS[String(n).trim().toLowerCase()]) return R().insertSheet(n);
      var h = hoja(n); h._existe(); return h;
    },
    // Solo las pestañas que siguen en la planilla (las de datos están en Supabase)
    getSheets: function() { return R().getSheets().filter(function(s) { return !DATOS_HOJAS[String(s.getName()).trim().toLowerCase()]; }); },
    deleteSheet: function(s) { return R().deleteSheet(s); },
    getId: function() { return SHEET_ID; },
    // Descarta la copia en memoria de una pestaña: la próxima lectura vuelve a Supabase (datos frescos)
    olvidar: function(n) { var h = hojas[String(n).trim().toLowerCase()]; if (h) h._f = null; }
  };
}

function _HojaSB(nombre, clave) { this._n = nombre; this._k = clave; this._f = null; }
_HojaSB.prototype._q = function() { return 'crm_filas?hoja=eq.' + encodeURIComponent(this._k); };
_HojaSB.prototype._leer = function() {
  var todas = [], desde = 0;
  for (;;) {
    var parte = _sbOk(_sb('get', this._q() + '&select=id,orden,valores&order=orden.asc,id.asc&limit=1000&offset=' + desde), 'Leer ' + this._n) || [];
    todas = todas.concat(parte);
    if (parte.length < 1000) break;
    desde += 1000;
  }
  return todas.map(function(r) { return { id: r.id, orden: Number(r.orden) || 0, v: (r.valores || []).map(_celdaDe) }; });
};
// true si la pestaña tiene filas (si está vacía en Supabase, primero trae lo que haya en la planilla)
_HojaSB.prototype._existe = function() {
  if (this._f) return this._f.length > 0;
  if (this._k === 'errores') {           // solo se agregan filas: no hace falta traerla entera
    var hay = _sbOk(_sb('get', this._q() + '&select=id&limit=1'), 'Leer ' + this._n) || [];
    if (hay.length) return true;
  }
  this._f = this._leer();
  if (!this._f.length && this._migrar()) this._f = this._leer();
  return this._f.length > 0;
};
_HojaSB.prototype._migrar = function() {
  var cache = CacheService.getScriptCache(), marca = 'mig_' + this._k;
  if (cache.get(marca)) return false;
  var lock = LockService.getUserLock();
  if (!lock.tryLock(25000)) return false;
  try {
    if ((_sbOk(_sb('get', this._q() + '&select=id&limit=1'), 'Leer ' + this._n) || []).length) return true;   // ya la copió otra ejecución
    var libro = SpreadsheetApp.openById(SHEET_ID), k = this._k, sh = null;
    libro.getSheets().forEach(function(s) { if (!sh && String(s.getName()).trim().toLowerCase() === k) sh = s; });
    var datos = sh ? sh.getDataRange().getValues() : [];
    while (datos.length > 1 && datos[datos.length - 1].every(function(c) { return c === '' || c === null; })) datos.pop();
    if (!datos.length || (datos.length === 1 && datos[0].every(function(c) { return c === ''; }))) { cache.put(marca, '1', 21600); return false; }
    var filas = datos.map(function(fila, i) { return { hoja: k, orden: i, valores: fila.map(_celdaA) }; });
    for (var i = 0; i < filas.length; i += 500)
      _sbOk(_sb('post', 'crm_filas', filas.slice(i, i + 500), 'return=minimal'), 'Copiar ' + this._n);
    cache.put(marca, '1', 21600);
    return true;
  } finally { lock.releaseLock(); }
};
_HojaSB.prototype._todas = function() { if (!this._f) { this._existe(); } return this._f; };
_HojaSB.prototype._ancho = function() { return this._todas().reduce(function(m, f) { return Math.max(m, f.v.length); }, 0); };
_HojaSB.prototype._guardarFila = function(f) {
  _sbOk(_sb('patch', 'crm_filas?id=eq.' + f.id, { valores: f.v.map(_celdaA) }, 'return=minimal'), 'Guardar ' + this._n);
};
_HojaSB.prototype._filaN = function(r) {            // fila r (1 = encabezado); crea las que falten
  var f = this._todas();
  while (f.length < r) this.appendRow([]);
  return f[r - 1];
};
_HojaSB.prototype.getName = function() { return this._n; };
_HojaSB.prototype.getLastRow = function() { return this._todas().length; };
_HojaSB.prototype.getLastColumn = function() { return this._ancho(); };
_HojaSB.prototype.getDataRange = function() { return this.getRange(1, 1, Math.max(1, this.getLastRow()), Math.max(1, this.getLastColumn())); };
_HojaSB.prototype.appendRow = function(valores) {
  var orden = (this._f && !this._f.length) ? 0 : _ordenNuevo();
  var r = _sbOk(_sb('post', 'crm_filas?select=id', { hoja: this._k, orden: orden, valores: (valores || []).map(_celdaA) }, 'return=representation'), 'Agregar en ' + this._n);
  if (this._f) this._f.push({ id: r[0].id, orden: orden, v: (valores || []).map(function(x) { return _celdaDe(_celdaA(x)); }) });
  return this;
};
_HojaSB.prototype.deleteRow = function(r) {
  var f = this._todas()[r - 1];
  if (!f) return this;
  _sbOk(_sb('delete', 'crm_filas?id=eq.' + f.id, undefined, 'return=minimal'), 'Borrar en ' + this._n);
  this._f.splice(r - 1, 1);
  return this;
};
_HojaSB.prototype.deleteRows = function(r, n) {
  var ids = this._todas().slice(r - 1, r - 1 + n).map(function(f) { return f.id; });
  if (ids.length) _sbOk(_sb('delete', 'crm_filas?id=in.(' + ids.join(',') + ')', undefined, 'return=minimal'), 'Borrar en ' + this._n);
  this._f.splice(r - 1, ids.length);
  return this;
};
_HojaSB.prototype.setFrozenRows = function() { return this; };
_HojaSB.prototype.getRange = function(r, c, nr, nc) {
  var h = this; nr = nr || 1; nc = nc || 1;
  var leer = function(texto) {
    var f = h._todas(), out = [];
    for (var i = 0; i < nr; i++) {
      var fila = f[r - 1 + i] ? f[r - 1 + i].v : [], o = [];
      for (var j = 0; j < nc; j++) {
        var x = fila[c - 1 + j]; x = (x === undefined || x === null) ? '' : x;
        o.push(texto ? (x instanceof Date ? Utilities.formatDate(x, 'GMT-3', 'dd/MM/yyyy HH:mm:ss') : String(x)) : x);
      }
      out.push(o);
    }
    return out;
  };
  var escribir = function(m) {
    for (var i = 0; i < nr; i++) {
      var f = h._filaN(r + i);
      // Releer la fila justo antes de guardar: la copia de esta ejecución puede ser vieja y pisaría
      // lo que otro cambió mientras tanto (pago confirmado por el webhook, comprobante, estado de la oficina)
      // Una sola relectura por guardado: si se guardan varios campos seguidos (actualizar), no relee cada uno
      if (f.id && nr === 1 && !(f._leida && Date.now() - f._leida < 1500)) {   // los masivos no relee
        var fresca = _sbOk(_sb('get', 'crm_filas?id=eq.' + f.id + '&select=valores'), 'Leer ' + h._n) || [];
        if (fresca[0]) f.v = (fresca[0].valores || []).map(_celdaDe);
        f._leida = Date.now();
      }
      for (var j = 0; j < nc; j++) {
        while (f.v.length < c - 1 + j) f.v.push('');
        f.v[c - 1 + j] = _celdaDe(_celdaA(m(i, j)));
      }
      h._guardarFila(f);
    }
  };
  var rango = {
    getValues: function() { return leer(false); },
    getDisplayValues: function() { return leer(true); },
    getValue: function() { return leer(false)[0][0]; },
    setValue: function(v) { escribir(function() { return v; }); return rango; },
    setValues: function(vals) { escribir(function(i, j) { return vals[i][j]; }); return rango; },
    setFontWeight: function() { return rango; },
    setNumberFormat: function() { return rango; },
    setBackground: function() { return rango; }
  };
  return rango;
};

// Devuelve una pestaña por nombre, la crea si no existe
function hoja(tab) {
  var spreadsheet = ss();
  var sh = spreadsheet.getSheetByName(tab);
  var titulos = TABS[tab].map(function(c) { return c.h; });

  if (!sh) {
    sh = spreadsheet.insertSheet(tab);
    sh.appendRow(titulos);
    sh.getRange(1,1,1,titulos.length).setFontWeight('bold');
    sh.setFrozenRows(1);
  } else if (sh.getLastColumn() < titulos.length) {
    sh.getRange(1,1,1,titulos.length).setValues([titulos]).setFontWeight('bold');
  }
  return sh;
}

// Devuelve la pestaña Productos (misma planilla)
function hojaProductos() {
  var spreadsheet = ss();
  var sh = spreadsheet.getSheetByName('Productos');
  if (!sh) {
    sh = spreadsheet.insertSheet('Productos');
    sh.appendRow(PRODUCTOS_COLS);
    sh.getRange(1,1,1,PRODUCTOS_COLS.length).setFontWeight('bold');
    sh.setFrozenRows(1);
  }
  return sh;
}

// ─── CRUD GENÉRICO ───────────────────────────────────────────

function listar(tab) {
  var sh = hoja(tab);
  var cols = TABS[tab];
  var datos = sh.getDataRange().getValues();
  var filas = [];

  for (var i = 1; i < datos.length; i++) {
    if (!datos[i][0] && !datos[i][2]) continue;
    var o = {};
    for (var c = 0; c < cols.length; c++) {
      if (cols[c].k === 'clave') continue;  // nunca exponer contraseña
      var v = datos[i][c];
      o[cols[c].k] = (v instanceof Date)
        ? Utilities.formatDate(v, 'GMT-3', 'yyyy-MM-dd HH:mm')
        : v;
    }
    filas.push(o);
  }
  return filas;
}

// Limpia el teléfono: saca símbolos que Sheets tomaría como fórmula
function limpiarTel(raw) {
  return String(raw || '')
    .replace(/[^\d+()\-\s]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/^[+\-=@]+\s*/, '');
}

function agregar(tab, p, sinAviso) {
  var sh = hoja(tab);
  var cols = TABS[tab];
  if (p.telefono) p.telefono = limpiarTel(p.telefono);
  if (tab === 'Pedidos' && p.conocio !== undefined) p.conocio = _conocioLimpio(p.conocio);

  // Clientes: deduplicar por email → teléfono → nombre
  if (tab === 'Clientes') {
    var idx = {};
    for (var c = 0; c < cols.length; c++) idx[cols[c].k] = c;
    var datos = sh.getDataRange().getValues();
    var dig = function(x) { return String(x||'').replace(/\D/g,''); };
    var m = -1;

    for (var i = 1; i < datos.length && m < 0; i++) {
      if (p.email && String(datos[i][idx.email]).trim().toLowerCase() === String(p.email).trim().toLowerCase())
        m = i;
      else if (!p.email && p.telefono && dig(datos[i][idx.telefono]) && dig(datos[i][idx.telefono]) === dig(p.telefono))
        m = i;
      else if (!p.email && !p.telefono && p.nombre && String(datos[i][idx.nombre]).trim().toLowerCase() === String(p.nombre).trim().toLowerCase())
        m = i;
    }

    if (m >= 0) {
      // Ya existe: solo se completan los campos vacíos. Una compra (o alguien con un email ajeno)
      // no puede pisar lo que la oficina cargó: notas, teléfono, dirección…
      for (var c2 = 0; c2 < cols.length; c2++) {
        var k = cols[c2].k;
        if (k !== 'id' && k !== 'fecha' && p[k] && !String(datos[m][c2] == null ? '' : datos[m][c2]).trim())
          sh.getRange(m+1, c2+1).setValue(p[k]);
      }
      return String(datos[m][0]);
    }
  }

  var id = 'r' + Date.now() + Math.floor(Math.random()*1000);
  var fila = cols.map(function(c) {
    if (c.k === 'id')    return id;
    if (c.k === 'fecha') return p.fecha || new Date();
    return p[c.k] || '';
  });
  sh.appendRow(fila);

  // sinAviso: los pedidos de Mercado Pago avisan una sola vez, cuando se pagan (pedido del dueño, 14/12/2026)
  if (tab === 'Pedidos' && !sinAviso) {
    avisarTelegram('🧾 Nuevo pedido\n👤 ' + (p.cliente||'—') + '\n💰 ' + _pesos(p.monto));
    avisarPush('🧾 Nueva venta cargada', (p.cliente||'Sin nombre') + ' · ' + _pesos(p.monto), 'pedidos');
  }

  return id;
}

function actualizar(tab, p) {
  if (!String(p.id || '').trim()) return false;
  var sh = hoja(tab);
  var cols = TABS[tab];
  if (p.telefono) p.telefono = limpiarTel(p.telefono);
  if (tab === 'Pedidos' && p.seguimiento !== undefined) p.seguimiento = _limpiarSeguimiento(p.seguimiento);
  if (tab === 'Pedidos' && p.conocio !== undefined) p.conocio = _conocioLimpio(p.conocio);
  var datos = sh.getDataRange().getValues();

  for (var i = 1; i < datos.length; i++) {
    if (String(datos[i][0]) === String(p.id)) {
      for (var c = 0; c < cols.length; c++)
        if (cols[c].k !== 'id' && p[cols[c].k] !== undefined)
          sh.getRange(i+1, c+1).setValue(p[cols[c].k]);
      return true;
    }
  }
  return false;
}

function borrar(tab, id) {
  if (!String(id || '').trim()) return false;   // sin id podría borrar la primera fila sin id
  var sh = hoja(tab);
  var datos = sh.getDataRange().getValues();
  for (var i = 1; i < datos.length; i++) {
    if (String(datos[i][0]) === String(id)) {
      sh.deleteRow(i+1);
      return true;
    }
  }
  return false;
}

// ─── CUENTAS DE CLIENTES (login desde la web) ────────────────

function idxClientes() {
  var cols = TABS['Clientes'], idx = {};
  for (var c = 0; c < cols.length; c++) idx[cols[c].k] = c;
  return idx;
}

function buscarPorEmail(datos, idx, email) {
  var e = String(email||'').trim().toLowerCase();
  if (!e) return -1;
  for (var i = 1; i < datos.length; i++)
    if (String(datos[i][idx.email]).trim().toLowerCase() === e) return i;
  return -1;
}

function clienteDeFila(datos, idx, i) {
  return {
    id:       datos[i][idx.id],
    nombre:   datos[i][idx.nombre],
    email:    datos[i][idx.email],
    telefono: datos[i][idx.telefono],
    ciudad:   datos[i][idx.ciudad]
  };
}

function registrar(p) {
  var sh = hoja('Clientes');
  var idx = idxClientes();
  var datos = sh.getDataRange().getValues();
  if (!p.email || !p.clave) return { ok:false, error:'Faltan datos.' };
  var errReg = _antiabusoRegistro(p);
  if (errReg) return { ok:false, error: errReg };

  var m = buscarPorEmail(datos, idx, p.email);
  if (m >= 0) {
    if (datos[m][idx.clave]) return { ok:false, error:'Ya existe una cuenta con ese email. Iniciá sesión.' };
    sh.getRange(m+1, idx.clave+1).setValue(_hashClave(p.clave));
    ['nombre','telefono','ciudad'].forEach(function(k) {
      if (p[k]) sh.getRange(m+1, idx[k]+1).setValue(p[k]);
    });
    if (!datos[m][idx.origen]) sh.getRange(m+1, idx.origen+1).setValue('web');
    return { ok:true, cliente: clienteDeFila(sh.getDataRange().getValues(), idx, m) };
  }

  var id = 'r' + Date.now() + Math.floor(Math.random()*1000);
  var cols = TABS['Clientes'];
  sh.appendRow(cols.map(function(col) {
    if (col.k==='id')     return id;
    if (col.k==='fecha')  return new Date();
    if (col.k==='origen') return 'web';
    if (col.k==='notas')  return 'cuenta web';
    if (col.k==='clave')  return _hashClave(p.clave);
    return p[col.k] || '';
  }));
  return { ok:true, cliente:{ id:id, nombre:p.nombre||'', email:p.email||'', telefono:p.telefono||'', ciudad:p.ciudad||'' } };
}

function login(p) {
  var sh = hoja('Clientes');
  var idx = idxClientes();
  var datos = sh.getDataRange().getValues();
  var m = buscarPorEmail(datos, idx, p.email);
  if (m < 0)                    return { ok:false, error:'No encontramos una cuenta con ese email.' };
  if (!datos[m][idx.clave])     return { ok:false, error:'Esa cuenta todavía no tiene contraseña.' };
  var emailL = String(p.email).trim().toLowerCase();
  if (!_limite('login_' + emailL, 10, 900)) return { ok:false, error:'Demasiados intentos. Esperá 15 minutos.' };
  if (_bloqueado('login_' + emailL, 5)) return { ok:false, error: MSJ_BLOQUEO };
  var v = _verificarClave(datos[m][idx.clave], p.clave);
  if (!v.ok) { _falloSumar('login_' + emailL, 900); return { ok:false, error:'Contraseña incorrecta.' }; }
  _falloLimpiar('login_' + emailL);
  if (v.actualizar) sh.getRange(m+1, idx.clave+1).setValue(_hashClave(p.clave));   // migra la clave vieja
  return { ok:true, cliente: clienteDeFila(datos, idx, m) };
}

// ─── SUSCRIPTORES ────────────────────────────────────────────

function suscribir(p) {
  var sh = hoja('Suscriptores');
  var datos = sh.getDataRange().getValues();
  var e = String(p.email||'').trim().toLowerCase();
  if (!e) return '';
  // Límite contra envíos masivos: 5 por email cada hora y 200 en total cada hora
  if (!_limite('sus_' + e, 5, 3600) || !_limite('sus_global_' + Math.floor(Date.now() / 3600000), 200, 3600)) return '';
  for (var i = 1; i < datos.length; i++)
    if (String(datos[i][2]).trim().toLowerCase() === e) return String(datos[i][0]);
  var id = 's' + Date.now();
  sh.appendRow([id, new Date(), p.email, p.nombre||'', p.origen||'web']);
  return id;
}

// ─── PRODUCTOS (pestaña en la misma planilla) ────────────────

function esVerdadero(v) {
  return v === true ||
    String(v).trim().toUpperCase() === 'TRUE' ||
    String(v).trim().toLowerCase() === 'si';
}

// Lee la pestaña «Productos» buscando cada columna por su nombre (la planilla tuvo las columnas en otro orden:
// Nombre, Categoria, Precio, SKU_costo, Stock, Destacado; leer por posición daba «todo sin stock»).
function productosListar() {
  var sh = hojaProductos();
  var datos = sh.getDataRange().getValues();
  var enc = (datos[0] || []).map(function(h) { return _sinTildes(String(h || '').trim().toLowerCase()); });
  var col = function(nombres, porDefecto) {
    for (var k = 0; k < nombres.length; k++) { var j = enc.indexOf(nombres[k]); if (j >= 0) return j; }
    return porDefecto;
  };
  var cNom = col(['nombre'], 0), cCat = col(['categoria'], 1), cPre = col(['precio'], 2), cStock = col(['stock'], 3),
      cCosto = col(['costo', 'sku_costo', 'sku'], 4), cDest = col(['destacado'], 5), cCant = col(['cantidad', 'cantidad en stock', 'unidades'], -1);
  var out = [];
  for (var i = 1; i < datos.length; i++) {
    var nombre = String(datos[i][cNom]).trim();
    if (!nombre) continue;
    var hay = esVerdadero(datos[i][cStock]);
    var cant = cCant >= 0 ? datos[i][cCant] : '';
    var conCant = cant !== '' && cant !== null && !isNaN(Number(cant));
    out.push({
      nombre:    nombre,
      categoria: String(datos[i][cCat]||'').trim(),
      precio:    datos[i][cPre],
      stock:     conCant ? Number(cant) : hay,
      cantidad:  conCant ? Number(cant) : '',
      en_stock:  conCant ? Number(cant) > 0 : hay,
      costo:     datos[i][cCosto],
      destacado: esVerdadero(datos[i][cDest])
    });
  }
  return out;
}
function _sinTildes(t) { return String(t).normalize ? String(t).normalize('NFD').replace(/[\u0300-\u036f]/g, '') : String(t); }

function productosGuardar(p) {
  var sh = hojaProductos();
  var datos = sh.getDataRange().getValues();
  for (var i = 1; i < datos.length; i++) {
    if (String(datos[i][0]).trim() === String(p.nombre).trim()) {
      if (p.categoria !== undefined) sh.getRange(i+1,2).setValue(p.categoria);
      if (p.precio    !== undefined) sh.getRange(i+1,3).setValue(Number(String(p.precio).replace(/[^\d.]/g,''))||0);
      if (p.stock     !== undefined) sh.getRange(i+1,4).setValue(esVerdadero(p.stock));
      if (p.costo     !== undefined) sh.getRange(i+1,5).setValue(Number(String(p.costo).replace(/[^\d.]/g,''))||0);
      if (p.destacado !== undefined) sh.getRange(i+1,6).setValue(esVerdadero(p.destacado));
      return true;
    }
  }
  return false;
}

// Agregar un producto nuevo desde el panel
function productosAgregar(p) {
  var sh = hojaProductos();
  if (!p.nombre) return false;
  sh.appendRow([
    String(p.nombre).trim(),
    String(p.categoria||'').trim(),
    Number(String(p.precio||0).replace(/[^\d.]/g,''))||0,
    esVerdadero(p.stock !== undefined ? p.stock : true),
    Number(String(p.costo||0).replace(/[^\d.]/g,''))||0,
    esVerdadero(p.destacado||false)
  ]);
  return true;
}

// ─── FOTOS DE PRODUCTOS (GitHub repo) ────────────────────────

function ghApi(method, path, payload) {
  if (!GH_TOKEN) return { code:503, json:{ message:'GH_TOKEN no configurado' } };
  var opt = {
    method: method,
    muteHttpExceptions: true,
    headers: {
      Authorization:        'Bearer ' + GH_TOKEN,
      Accept:               'application/vnd.github+json',
      'X-GitHub-Api-Version': '2022-11-28',
      'User-Agent':         'CRM-VSB'
    }
  };
  if (payload) { opt.contentType='application/json'; opt.payload=JSON.stringify(payload); }
  var res  = UrlFetchApp.fetch('https://api.github.com/repos/'+GH_REPO+'/'+path, opt);
  var txt  = res.getContentText();
  var json = null;
  try { json = txt ? JSON.parse(txt) : null; } catch(e) {}
  return { code: res.getResponseCode(), json: json };
}

function encPath(p) {
  return p.split('/').map(function(s){ return encodeURIComponent(s); }).join('/');
}

function ghDir(prefix) {
  var r = ghApi('get','contents/'+encPath(prefix));
  return (r.code===200 && Array.isArray(r.json)) ? r.json : [];
}

function ordenFotos(a,b) {
  var na=parseInt((String(a).match(/^(\d+)/)||[0,0])[1],10);
  var nb=parseInt((String(b).match(/^(\d+)/)||[0,0])[1],10);
  return (na-nb) || String(a).localeCompare(String(b));
}

function ordenarSegun(actuales, guardado) {
  var res = [];
  if (guardado && guardado.length)
    guardado.forEach(function(n){ if(actuales.indexOf(n)>=0 && res.indexOf(n)<0) res.push(n); });
  return res.concat(actuales.filter(function(n){ return res.indexOf(n)<0; }).sort(ordenFotos));
}

function fotosListar(p) {
  var pre = String(p.carpeta||'').trim();
  if (!pre || !GH_TOKEN) return [];
  var files = ghDir(pre).filter(function(x){
    return x.type==='file' && /\.(webp|jpe?g|png|gif|avif)$/i.test(x.name);
  });
  var actuales = files.map(function(x){ return x.name; });
  var man = manifestCargar();
  var names = ordenarSegun(actuales, man.manifest[pre]||null);
  manifestGuardarKey(man, pre, names);
  return names;
}

function fotosOrdenar(p) {
  if (!GH_TOKEN) return false;
  var pre   = String(p.carpeta||'').trim();
  var orden = String(p.orden||'').split(',').map(function(s){ return s.trim(); }).filter(String);
  if (!pre || !orden.length) return false;
  var man = manifestCargar();
  man.manifest[pre] = orden;
  var payload = { message:'Orden fotos: '+pre, content:Utilities.base64Encode(JSON.stringify(man.manifest)), branch:GH_BRANCH };
  if (man.sha) payload.sha = man.sha;
  var r = ghApi('put','contents/fotos.json',payload);
  return (r.code>=200 && r.code<300);
}

function fotoSubir(p) {
  if (!GH_TOKEN) return false;
  var pre = String(p.carpeta||'').trim();
  if (!pre || !p.data) return false;
  var files = ghDir(pre).filter(function(x){ return x.type==='file'; });
  var maxN = 0;
  files.forEach(function(x){ var m=x.name.match(/^(\d+)\./); if(m) maxN=Math.max(maxN,parseInt(m[1],10)); });
  var filename = (maxN+1)+'.jpg';
  var r = ghApi('put','contents/'+encPath(pre+'/'+filename),{
    message: 'Foto nueva '+filename,
    content: String(p.data).replace(/^data:[^,]*,/,''),
    branch:  GH_BRANCH
  });
  if (r.code>=200 && r.code<300) { fotosListar({carpeta:pre}); return filename; }
  return false;
}

function fotoBorrar(p) {
  if (!GH_TOKEN) return false;
  var pre = String(p.carpeta||'').trim();
  var fn  = String(p.filename||'').trim();
  if (!pre || !fn) return false;
  var path = 'contents/'+encPath(pre+'/'+fn);
  var g = ghApi('get',path);
  if (g.code!==200 || !g.json || !g.json.sha) return false;
  var r = ghApi('delete',path,{ message:'Borrar foto '+fn, sha:g.json.sha, branch:GH_BRANCH });
  if (r.code>=200 && r.code<300) { fotosListar({carpeta:pre}); return true; }
  return false;
}

// ─── FOTOS DE LA TIENDA (images-manifest.json del repo) ─────
// La web toma las fotos de images-manifest.json: { categoria: { nombre: [urls] } }

var STORE_MANIFEST = 'images-manifest.json';
var STORE_IMG_DIR  = 'img/productos';
var STORE_BASE_URL = 'https://virtualshopbaires.com.ar/';

function _normKey(s) {
  return String(s||'').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g,'')
    .replace(/[^a-z0-9\s]/g,'').replace(/\s+/g,' ').trim();
}
function _buscarClave(obj, nombre) {
  if (!obj) return null;
  if (obj[nombre] !== undefined) return nombre;
  var n = _normKey(nombre);
  var ks = Object.keys(obj);
  for (var i = 0; i < ks.length; i++) if (_normKey(ks[i]) === n) return ks[i];
  return null;
}
function _slug(s) {
  return _normKey(s).replace(/\s+/g,'-').slice(0, 60) || 'producto';
}

function storeManifestLeer() {
  var r = ghApi('get', 'contents/' + STORE_MANIFEST + '?ref=' + GH_BRANCH);
  if (r.code !== 200 || !r.json) throw 'No se pudo leer el manifest (' + r.code + ')';
  var txt = Utilities.newBlob(Utilities.base64Decode(String(r.json.content).replace(/\n/g,''))).getDataAsString('UTF-8');
  return { data: JSON.parse(txt), sha: r.json.sha };
}

function storeManifestGuardar(man, mensaje) {
  var txt = JSON.stringify(man.data, null, 2);
  var r = ghApi('put', 'contents/' + STORE_MANIFEST, {
    message: mensaje,
    content: Utilities.base64Encode(txt, Utilities.Charset.UTF_8),
    sha: man.sha,
    branch: GH_BRANCH
  });
  if (r.code < 200 || r.code >= 300) throw 'No se pudo guardar el manifest (' + r.code + ')';
}

function _fotosDe(man, categoria, nombre) {
  var catKey = _buscarClave(man.data, categoria) || categoria;
  if (!man.data[catKey]) man.data[catKey] = {};
  var key = _buscarClave(man.data[catKey], nombre) || nombre;
  var v = man.data[catKey][key];
  var urls = Array.isArray(v) ? v.slice() : (v ? [v] : []);
  return { catKey: catKey, key: key, urls: urls };
}

// Sube una foto al repo y la agrega a las fotos del producto en la tienda
function productoFotoSubir(p) {
  if (!GH_TOKEN) return { ok:false, error:'Falta GH_TOKEN en las propiedades del script' };
  var categoria = String(p.categoria||'').trim(), nombre = String(p.nombre||'').trim();
  if (!categoria || !nombre || !p.data) return { ok:false, error:'Faltan categoría, nombre o foto' };

  var lock = LockService.getScriptLock();
  lock.waitLock(30000);
  try {
    var ruta = STORE_IMG_DIR + '/' + _slug(categoria) + '/' + _slug(nombre) + '-' + new Date().getTime() + '.jpg';
    var up = ghApi('put', 'contents/' + encPath(ruta), {
      message: 'Foto de producto: ' + nombre,
      content: String(p.data).replace(/^data:[^,]*,/, ''),
      branch:  GH_BRANCH
    });
    if (up.code < 200 || up.code >= 300) return { ok:false, error:'No se pudo subir la foto (' + up.code + ')' };

    var url = STORE_BASE_URL + ruta;
    var man = storeManifestLeer();
    var f = _fotosDe(man, categoria, nombre);
    f.urls.push(url);
    man.data[f.catKey][f.key] = f.urls;
    storeManifestGuardar(man, 'Fotos: ' + nombre);
    return { ok:true, url: url, fotos: f.urls };
  } catch (e) {
    return { ok:false, error: String(e) };
  } finally {
    lock.releaseLock();
  }
}

// Agrega una variante nueva debajo de una fila del producto (copia esa fila)
function extVarianteAgregar(p) {
  var sheetName = String(p.sheet||'').trim();
  var row = parseInt(p.row, 10);
  var color = String(p.color||'').trim();
  if (!sheetName || !row || !color) return { ok:false, error:'Faltan parámetros (sheet, row, color)' };

  var lock = LockService.getScriptLock();
  lock.waitLock(30000);
  try {
    var sh = ss().getSheetByName(sheetName);
    if (!sh) return { ok:false, error:'Hoja no encontrada: ' + sheetName };
    var lastCol = sh.getLastColumn();
    var idx = _headerIdx(sh.getRange(1, 1, 1, lastCol).getValues()[0]);
    if (idx['color'] === undefined) return { ok:false, error:'La hoja no tiene columna Color' };

    var nombre = String(sh.getRange(row, 1).getValue()).trim();
    if (p.nombre && String(p.nombre).trim() !== nombre)
      return { ok:false, error:'La fila ' + row + ' no coincide con "' + p.nombre + '". Recargá los productos.' };

    // Mismo color ya cargado en el producto
    var data = sh.getRange(2, 1, sh.getLastRow() - 1, lastCol).getValues();
    for (var i = 0; i < data.length; i++) {
      if (String(data[i][0]).trim() === nombre && String(data[i][idx['color']]).trim().toLowerCase() === color.toLowerCase())
        return { ok:false, error:'Ya existe la variante "' + color + '"' };
    }

    var img = '';
    if (p.data) {
      if (!GH_TOKEN) return { ok:false, error:'Falta GH_TOKEN para subir la foto' };
      var ruta = STORE_IMG_DIR + '/' + _slug(sheetName) + '/' + _slug(nombre + ' ' + color) + '-' + new Date().getTime() + '.jpg';
      var up = ghApi('put', 'contents/' + encPath(ruta), {
        message: 'Foto de variante: ' + nombre + ' - ' + color,
        content: String(p.data).replace(/^data:[^,]*,/, ''),
        branch:  GH_BRANCH
      });
      if (up.code < 200 || up.code >= 300) return { ok:false, error:'No se pudo subir la foto (' + up.code + ')' };
      img = STORE_BASE_URL + ruta;
    }

    sh.insertRowsAfter(row, 1);
    sh.getRange(row, 1, 1, lastCol).copyTo(sh.getRange(row + 1, 1, 1, lastCol));
    var nueva = row + 1;
    sh.getRange(nueva, idx['color'] + 1).setValue(color);
    if (idx['imagen_url'] !== undefined) sh.getRange(nueva, idx['imagen_url'] + 1).setValue(img);
    if (p.precio !== undefined && p.precio !== '' && idx['precio'] !== undefined)
      sh.getRange(nueva, idx['precio'] + 1).setValue(Number(String(p.precio).replace(/[^\d.,]/g,'').replace(',','.')) || 0);
    if (p.sku !== undefined && idx['sku_costo'] !== undefined) {
      var c = sh.getRange(nueva, idx['sku_costo'] + 1);
      c.setNumberFormat('@'); c.setValue(String(p.sku).trim());
    }
    if (idx['stock'] !== undefined) sh.getRange(nueva, idx['stock'] + 1).setValue(true);
    return { ok:true, row: nueva, imagen: img };
  } catch (e) {
    return { ok:false, error: String(e) };
  } finally {
    lock.releaseLock();
  }
}

// Reemplaza la lista de fotos del producto (ordenar, elegir principal o quitar)
function productoFotosSet(p) {
  if (!GH_TOKEN) return { ok:false, error:'Falta GH_TOKEN en las propiedades del script' };
  var categoria = String(p.categoria||'').trim(), nombre = String(p.nombre||'').trim();
  var urls;
  try { urls = JSON.parse(p.urls || '[]'); } catch(e) { return { ok:false, error:'urls inválidas' }; }
  if (!categoria || !nombre || !Array.isArray(urls)) return { ok:false, error:'Faltan parámetros' };

  var lock = LockService.getScriptLock();
  lock.waitLock(30000);
  try {
    var man = storeManifestLeer();
    var f = _fotosDe(man, categoria, nombre);
    if (urls.length) man.data[f.catKey][f.key] = urls.length === 1 ? urls[0] : urls;
    else delete man.data[f.catKey][f.key];
    storeManifestGuardar(man, 'Fotos: ' + nombre);
    return { ok:true, fotos: urls };
  } catch (e) {
    return { ok:false, error: String(e) };
  } finally {
    lock.releaseLock();
  }
}

function manifestCargar() {
  var g = manifestCargar_raw();
  return g;
}
function manifestCargar_raw() {
  var g = ghApi('get','contents/fotos.json');
  var manifest={}, sha=null;
  if (g.code===200 && g.json && g.json.content) {
    sha = g.json.sha;
    try {
      manifest = JSON.parse(Utilities.newBlob(Utilities.base64Decode(g.json.content)).getDataAsString());
    } catch(e) {}
  }
  return { manifest:manifest, sha:sha };
}

function manifestGuardarKey(man, key, names) {
  if (!GH_TOKEN) return;
  var antes = JSON.stringify(man.manifest[key]||null);
  if (names && names.length) man.manifest[key] = names; else delete man.manifest[key];
  if (antes === JSON.stringify(man.manifest[key]||null)) return;
  var payload = { message:'Fotos: '+key, content:Utilities.base64Encode(JSON.stringify(man.manifest)), branch:GH_BRANCH };
  if (man.sha) payload.sha = man.sha;
  ghApi('put','contents/fotos.json',payload);
}

// ─── MERCADO PAGO ────────────────────────────────────────────

// ─── UTILIDADES DE SEGURIDAD ─────────────────────────────────

var CRM_EXEC_URL = 'https://script.google.com/macros/s/AKfycbwovdDoOyb7WN-Hw-WpThWqpTCOWVHxuzaaTt1PH3lwiJ8ju_PigCFVgsEiRrbgE3dN/exec';

function _hex(bytes) {
  return bytes.map(function(b) { return ('0' + (b & 0xff).toString(16)).slice(-2); }).join('');
}
function _md5(s) {
  return _hex(Utilities.computeDigest(Utilities.DigestAlgorithm.MD5, String(s), Utilities.Charset.UTF_8));
}
function _sha256(s) {
  return _hex(Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, String(s), Utilities.Charset.UTF_8));
}

// Contraseñas: se guardan como "s1$<sal>$<hash>" (SHA-256 iterado con sal por usuario).
// Las claves viejas en texto plano siguen funcionando y se convierten solas al próximo login.
var CLAVE_ITERACIONES = 1000;
function _hashClave(clave, sal) {
  sal = sal || _md5(Utilities.getUuid() + Math.random()).slice(0, 16);
  var h = String(clave);
  for (var i = 0; i < CLAVE_ITERACIONES; i++) h = _sha256(sal + ':' + h);
  return 's1$' + sal + '$' + h;
}
// Devuelve { ok, actualizar } — actualizar=true si la clave guardada estaba en texto plano.
function _verificarClave(guardada, clave) {
  guardada = String(guardada || '');
  if (!guardada) return { ok:false, actualizar:false };
  if (guardada.indexOf('s1$') === 0) {
    var sal = guardada.split('$')[1];
    return { ok: _hashClave(clave, sal) === guardada, actualizar:false };
  }
  var ok = guardada === String(clave);
  return { ok: ok, actualizar: ok };
}

// Límite de pedidos: true si todavía se permite. Ventana deslizante en CacheService.
function _limite(clave, max, segundos) {
  var c = CacheService.getScriptCache();
  var k = 'rl_' + _md5(clave);
  var n = parseInt(c.get(k) || '0', 10);
  if (n >= max) return false;
  c.put(k, String(n + 1), segundos);
  return true;
}
// Antiabuso común para endpoints públicos que crean pedidos o pagos.
function _antiabuso(p, tipo) {
  if (String(p.website || '').trim()) return 'No se pudo procesar el pedido.';   // honeypot: lo completan los bots
  var email = String(p.email || '').trim().toLowerCase();
  if (email && !_limite(tipo + '_mail_' + email, 5, 600))
    return 'Hiciste muchos intentos seguidos. Esperá unos minutos y probá de nuevo.';
  if (!_limite(tipo + '_global_' + Math.floor(Date.now() / 60000), 60, 120))
    return 'Estamos recibiendo muchos pedidos en este momento. Probá de nuevo en un minuto.';
  return '';
}
// ─── TURNSTILE (Cloudflare) EN EL SERVIDOR ───────────────────
// Se valida con siteverify SOLO si existe la propiedad del script TURNSTILE_SECRET (este código no la crea).
//  - Sin TURNSTILE_SECRET: no se consulta nada y todo sigue igual que antes.
//  - Con TURNSTILE_SECRET y un token en el pedido (cf_token / turnstileToken / cf-turnstile-response):
//    si Cloudflare dice que no es válido, el pedido se rechaza.
//  - TURNSTILE_EXIGIR = true además rechaza los pedidos SIN token. Dejarlo en false hasta que el checkout
//    (y arrepentimiento.html) manden el token en todos los envíos; si no, se frenarían todas las compras.
var TURNSTILE_EXIGIR = false;
var MSJ_TURNSTILE = 'No pudimos verificar que seas una persona. Recargá la página e intentá de nuevo.';
function _turnstileToken(p) {
  return String(p.cf_token || p.turnstileToken || p['cf-turnstile-response'] || '').trim();
}
// Devuelve '' si está bien, o el mensaje de error para el cliente.
function _turnstileError(p) {
  var secreto = PropertiesService.getScriptProperties().getProperty('TURNSTILE_SECRET') || '';
  if (!secreto) return '';
  var token = _turnstileToken(p);
  if (!token) return TURNSTILE_EXIGIR ? MSJ_TURNSTILE : '';
  if (token.length > 2048) return MSJ_TURNSTILE;
  try {
    var r = UrlFetchApp.fetch('https://challenges.cloudflare.com/turnstile/v0/siteverify', {
      method: 'post', muteHttpExceptions: true, payload: { secret: secreto, response: token }
    });
    var j = null;
    try { j = JSON.parse(r.getContentText()); } catch (ex) { j = null; }
    if (r.getResponseCode() === 200 && j && j.success === true) return '';
    if (r.getResponseCode() !== 200 || !j) {
      // Cloudflare caído: no se frena la venta, pero queda anotado
      _registrarError('turnstile', 'siteverify respondió ' + r.getResponseCode());
      return '';
    }
    return MSJ_TURNSTILE;
  } catch (e) {
    _registrarError('turnstile', e);
    return '';
  }
}

// Bloqueo tras intentos FALLIDOS (los ingresos correctos no cuentan y limpian el contador).
function _fallosClave(clave) { return 'fl_' + _md5(clave); }
function _bloqueado(clave, max) {
  return parseInt(CacheService.getScriptCache().get(_fallosClave(clave)) || '0', 10) >= max;
}
function _falloSumar(clave, segundos) {
  var c = CacheService.getScriptCache(), k = _fallosClave(clave);
  c.put(k, String(parseInt(c.get(k) || '0', 10) + 1), segundos);
}
function _falloLimpiar(clave) { CacheService.getScriptCache().remove(_fallosClave(clave)); }
var MSJ_BLOQUEO = 'Por seguridad bloqueamos los intentos por 15 minutos. Si olvidaste la contraseña, escribinos por WhatsApp.';

// Antiabuso para crear cuentas: honeypot + 5 por email cada 10 min + 30 por minuto en total.
function _antiabusoRegistro(p) {
  if (String(p.website || '').trim()) return 'No se pudo crear la cuenta.';
  var email = String(p.email || '').trim().toLowerCase();
  if (!_limite('registro_' + email, 5, 600)) return 'Demasiados intentos. Esperá unos minutos.';
  if (!_limite('registro_global_' + Math.floor(Date.now() / 60000), 30, 120))
    return 'Estamos recibiendo muchos registros. Probá de nuevo en un minuto.';
  return '';
}

// Clave de idempotencia. Formato nuevo: el checkout manda idPedido (uno por intento de compra)
// y el mismo id devuelve el mismo pedido. Formato viejo (sin id): mismo carrito del mismo email.
// En los dos casos dura 10 min.
function _claveIdem(tipo, p, items) {
  var id = String(p.idPedido || '').trim();
  if (/^[\w-]{8,64}$/.test(id)) return 'idem_' + tipo + '_id_' + _md5(id);
  var norm = (items || []).map(function(i) {
    return [_normKey(i.nombre || i.title || ''), String(i.color||'').toLowerCase(), String(i.talle||'').toLowerCase(),
            parseInt(i.cantidad || i.quantity || i.qty || 1, 10)].join('|');
  }).sort().join(';');
  return 'idem_' + tipo + '_' + _md5([String(p.email||'').trim().toLowerCase(), String(p.nombre||'').trim().toLowerCase(),
    norm, String(p.metodoPago||''), String(p.envioZona || p.envio || '')].join('#'));
}

// ─── ERRORES CENTRALIZADOS ───────────────────────────────────
// Registra en la pestaña "Errores" y avisa por Telegram como máximo una vez cada 15 min por tipo.
var ERRORES_ESPERADOS = /^(Pestaña inválida|Acción desconocida)/;
function _registrarError(accion, err) {
  try {
    var msg = String(err && err.message || err).slice(0, 500);
    if (ERRORES_ESPERADOS.test(msg)) return;
    var spreadsheet = ss();
    var sh = spreadsheet.getSheetByName('Errores');
    if (!sh) {
      sh = spreadsheet.insertSheet('Errores');
      sh.appendRow(['Fecha', 'Acción', 'Error']);
      sh.setFrozenRows(1);
    }
    sh.appendRow([new Date(), String(accion || ''), msg]);
    var k = 'err_tg_' + _md5(String(accion) + msg.slice(0, 80));
    var c = CacheService.getScriptCache();
    if (!c.get(k)) {
      c.put(k, '1', 900);
      avisarTelegram((/^web /.test(String(accion)) ? '⚠️ Error en la tienda (' : '⚠️ Error en el CRM (') + (accion || '—') + ')\n' + msg.slice(0, 300));
    }
  } catch(e) {}
}

// ─── ERRORES DEL NAVEGADOR EN LA TIENDA ──────────────────────
// El checkout avisa cuando se le rompe algo (error de JavaScript o un archivo que no cargó), para enterarnos
// antes de perder ventas. Sin datos personales: llega solo el mensaje técnico, el archivo, la línea y la página;
// acá se recorta, se tapan mails y números largos por las dudas y se anota en «Errores» (que avisa por Telegram
// una vez cada 15 minutos por tipo de error). Tope de 30 por hora en total: es público y no puede inundar.
function _errWebLimpio(s, n) {
  return String(s == null ? '' : s).replace(/[\w.+-]+@[\w-]+\.[\w.-]+/g, '[mail]')
    .replace(/(https?:\/\/[^\s?#"')]+)[?#][^\s"')]*/g, '$1')            // lo que sigue al ? o # de una dirección
    .replace(/\d[\d\s.\-()]{4,}\d/g, '[n]')                                    // números largos, también separados
    .replace(/[A-Za-z0-9_\-]{24,}/g, '[clave]')                                // cadenas con pinta de clave o token
    .replace(/[\u0000-\u001f<>]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, n);
}
function errorWeb(p) {
  p = p || {};
  var msg = _errWebLimpio(p.mensaje, 200);
  if (!msg) return { ok:true };
  if (!_limite('errweb_' + Math.floor(Date.now() / 3600000), 30, 3600)) return { ok:true, limite:true };
  var pagina = _errWebLimpio(String(p.pagina || '').split(/[?#]/)[0], 60) || '/';
  var archivo = _errWebLimpio(String(p.archivo || '').split(/[?#]/)[0].split('/').pop(), 40);
  var linea = parseInt(p.linea, 10) || 0;
  var nav = _errWebLimpio(p.nav, 40);
  _registrarError('web ' + pagina, msg + (archivo ? ' (' + archivo + (linea ? ':' + linea : '') + ')' : '') + (nav ? ' · ' + nav : ''));
  return { ok:true };
}

// ─── PRECIOS EN EL SERVIDOR ──────────────────────────────────
// Nunca se confía en el precio que manda el navegador: el precio de cada
// producto se busca en la planilla (misma regla que la tienda: columna
// "descuento" si tiene un número > 0, si no la columna Precio) y el envío
// se calcula con la tabla de zonas del servidor.

var ZONAS_ENVIO_SRV = {
  capital: { nombre:'Capital', precio:5500 },
  gba1:    { nombre:'GBA 1',   precio:7000 },
  gba2:    { nombre:'GBA 2',   precio:9000 },
  gba3:    { nombre:'GBA 3',   precio:15000 }
};
// El precio del CRM es el de contado (transferencia o efectivo). Con Mercado Pago se cobra +10 %,
// redondeado al peso hacia arriba. Misma fórmula que precioMP() en js/cart.js, checkout.html, api/feed.js y generar_seo.py.
var RECARGO_MP_PCT = 10;
function _precioMP(n) {
  var c = Math.round((Number(n) || 0) * 100);
  return c > 0 ? Math.ceil(c * (100 + RECARGO_MP_PCT) / 10000) : 0;
}
// $42.999 (formato argentino, sin centavos) para Telegram y las notificaciones
function _pesos(n) {
  var v = Math.round(Number(n) || 0), s = String(Math.abs(v)).replace(/\B(?=(\d{3})+(?!\d))/g, '.');
  return (v < 0 ? '-$' : '$') + s;
}

// Acepta números y texto en formato argentino: "12.500", "$ 12.500,50", "12500.5"
function _numPrecio(v) {
  if (v === null || v === undefined || v === '') return null;
  if (typeof v === 'number') return isNaN(v) ? null : v;
  var s = String(v).replace(/[^\d.,]/g,'');
  if (s.indexOf(',') >= 0)                 s = s.replace(/\./g,'').replace(',','.');  // 12.500,50 → 12500.50
  else if (/^\d{1,3}(\.\d{3})+$/.test(s))  s = s.replace(/\./g,'');                  // 12.500    → 12500
  var n = parseFloat(s);
  return isNaN(n) ? null : n;
}

// Pestañas de catálogo (todas menos las del sistema). Se lee una vez por ejecución.
// ¿Los productos ya viven en Supabase? Se activa con la propiedad FUENTE_PRODUCTOS=supabase
// (junto con la tienda y el CRM, para que todo funcione igual).
var SB_PUBLICO_URL = 'https://dtsixnqwwrbwybulpuxo.supabase.co';
var SB_PUBLICO_KEY = 'sb_publishable_nGmdSmwKGuiF5LG9fbA8dw_auHYFgCM';   // pública por diseño (solo lectura vía RLS)
function _productosEnSupabase() {
  return PropertiesService.getScriptProperties().getProperty('FUENTE_PRODUCTOS') === 'supabase';
}
function _sbLeerCatalogo() {
  var sel = 'categoria,nombre,descripcion,subcategoria,destacado,imagenes,orden,variantes(color,talle,precio,precio_descuento,stock,imagen_url,orden)';
  var h = { apikey: SB_PUBLICO_KEY };
  var rc = UrlFetchApp.fetch(SB_PUBLICO_URL + '/rest/v1/categorias?select=nombre&visible=eq.true&order=orden', { headers: h, muteHttpExceptions: true });
  var rp = UrlFetchApp.fetch(SB_PUBLICO_URL + '/rest/v1/productos?select=' + encodeURIComponent(sel) + '&order=orden', { headers: h, muteHttpExceptions: true });
  if (rc.getResponseCode() !== 200 || rp.getResponseCode() !== 200) throw 'Supabase no respondió (' + rc.getResponseCode() + '/' + rp.getResponseCode() + ')';
  return { categorias: JSON.parse(rc.getContentText()).map(function(c) { return c.nombre; }), productos: JSON.parse(rp.getContentText()) };
}

function _nuevoCacheCatalogo() {
  if (_productosEnSupabase()) {
    var d = _sbLeerCatalogo(), cache = { _tabs: {} };
    d.categorias.forEach(function(c) { cache._tabs[c] = true; cache[c] = []; });
    d.productos.forEach(function(p) {
      if (!cache[p.categoria]) return;
      (p.variantes || []).forEach(function(v) {      // la clave pública solo ve variantes con stock
        var desc = v.precio_descuento === null ? null : Number(v.precio_descuento);
        cache[p.categoria].push({ nombre: p.nombre, n: _normKey(p.nombre), color: String(v.color || '').trim().toLowerCase(),
          talle: String(v.talle || '').trim().toLowerCase(), precio: (desc && desc > 0) ? desc : Number(v.precio) });
      });
    });
    return cache;
  }
  var tabs = {};
  ss().getSheets().forEach(function(sh) {
    var n = sh.getName();
    if (SYSTEM_TABS.indexOf(n) < 0) tabs[n] = true;
  });
  return { _tabs: tabs };
}

// Filas {nombre, color, talle, precio} de una pestaña, leídas una sola vez por ejecución.
function _catalogoHoja(cache, tabName) {
  if (cache[tabName]) return cache[tabName];
  var rows = [];
  var sh = ss().getSheetByName(tabName);
  if (sh && sh.getLastRow() >= 2) {
    var data = sh.getDataRange().getValues();
    var idx  = _headerIdx(data[0]);
    var hD   = String(data[0][3]||'').trim().toLowerCase();
    var hE   = String(data[0][4]||'').trim().toLowerCase();
    for (var r = 1; r < data.length; r++) {
      var nombre = String(data[r][0]||'').trim();
      if (!nombre) continue;
      var base = _numPrecio(data[r][1]);
      var desc = idx['descuento'] !== undefined ? _numPrecio(data[r][idx['descuento']]) : null;
      rows.push({
        nombre: nombre,
        n:      _normKey(nombre),
        color:  hD === 'color' ? String(data[r][3]||'').trim().toLowerCase() : '',
        talle:  hE.indexOf('talle') >= 0 ? String(data[r][4]||'').trim().toLowerCase() : '',
        precio: (desc !== null && desc > 0) ? desc : base
      });
    }
  }
  cache[tabName] = rows;
  return rows;
}

// Busca el precio real de un producto (y variante). Si no viene categoría, recorre todas las pestañas.
function _precioCatalogo(cache, categoria, nombre, color, talle) {
  var n = _normKey(nombre);
  var c = String(color||'').trim().toLowerCase();
  var t = String(talle||'').trim().toLowerCase();
  var tabs = [];
  if (categoria) {
    var real = _buscarClave(cache._tabs, String(categoria).trim());
    if (real) tabs.push(real);
  }
  if (!tabs.length) tabs = Object.keys(cache._tabs);

  for (var i = 0; i < tabs.length; i++) {
    var rows = _catalogoHoja(cache, tabs[i]).filter(function(r) { return r.n === n; });
    if (!rows.length) continue;
    var exactas = rows.filter(function(r) { return (!c || r.color === c) && (!t || r.talle === t); });
    // Si pidieron un color o talle que ya no está (agotado: la clave pública no lo ve), no se cobra el precio de otra variante
    if (!exactas.length && (c || t)) continue;
    var row = exactas[0] || rows[0];
    if (row.precio !== null && row.precio > 0) return { precio: row.precio, categoria: tabs[i] };
  }
  // La tienda puede mandar la categoría con otro nombre (alias): si no está en esa, se busca en todas
  if (categoria && tabs.length < Object.keys(cache._tabs).length) return _precioCatalogo(cache, '', nombre, color, talle);
  return null;
}

// ─── ¿CÓMO NOS CONOCISTE? (v44) ──────────────────────────────
// Pregunta obligatoria del checkout, solo en la primera compra de cada persona (por email o teléfono): si ya
// respondió en un pedido anterior (web o cargado a mano en el CRM), se usa esa respuesta y no se pregunta.
// Se guarda como «Mercado Libre», «Redes sociales · Instagram» u «Otros · <texto>».
var CONOCIO_OPCIONES = ['Mercado Libre', 'Redes sociales', 'Web / Google', 'Facebook', 'Conocidos', 'Otros'];
var CONOCIO_REDES = ['Instagram', 'TikTok', 'YouTube', 'Otra'];
function _conocioLimpio(v) {
  var s = String(v == null ? '' : v).replace(/[\u0000-\u001f<>]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 140);
  if (!s) return '';
  var i = s.indexOf(' · '), base = (i < 0 ? s : s.slice(0, i)).trim(), extra = i < 0 ? '' : s.slice(i + 3).trim();
  var igual = function(a, b) { return String(a).toLowerCase() === String(b).toLowerCase(); };
  var op = CONOCIO_OPCIONES.filter(function(o) { return igual(o, base); })[0];
  if (!op) return '';
  if (op === 'Redes sociales') {
    var red = CONOCIO_REDES.filter(function(r) { return igual(r, extra); })[0];
    return red ? op + ' · ' + red : '';
  }
  if (op === 'Otros') {
    extra = extra.slice(0, 80).trim();
    return extra.length >= 2 ? op + ' · ' + extra : '';
  }
  return op;
}
function _msFechaPedido(f) {
  if (f instanceof Date) return f.getTime();
  if (f && typeof f === 'object' && f.$d) f = f.$d;
  var m = /^(\d{4})-(\d{2})-(\d{2})(?:[ T](\d{2}):(\d{2}))?/.exec(String(f || ''));
  return m ? new Date(+m[1], +m[2] - 1, +m[3], +(m[4] || 0), +(m[5] || 0)).getTime() : 9e15;
}
// Respuesta más vieja que dio esta persona (por email o teléfono), o '' si nunca respondió.
// Cuentan todos los pedidos menos los eliminados (pruebas y duplicados).
function _conocioPrevio(email, telefono) {
  var em = String(email || '').trim().toLowerCase(), tel = _soloDig(telefono).slice(-10);
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(em)) em = '';
  if (tel.length < 8) tel = '';
  if (!em && !tel) return '';
  var coincide = function(e, t) {
    return (em && String(e || '').trim().toLowerCase() === em) || (tel && _soloDig(t).slice(-10) === tel);
  };
  var borrado = function(est) { return /elimin/i.test(String(est || '')); };
  var mejor = null;
  var ver = function(valor, cuando) {
    var v = _conocioLimpio(valor); if (!v) return;
    var t = _msFechaPedido(cuando);
    if (!mejor || t < mejor.t) mejor = { v: v, t: t };
  };
  var ssO = ss();
  var sh = ssO.getSheetByName('Pedidos externos') || ssO.getSheetByName('Pedidos Externos');
  if (sh && sh.getLastRow() >= 2) {
    var d = sh.getDataRange().getValues(), ix = _mapaPedidos(d[0]);
    if (ix.conocio !== undefined) {
      var col = function(r, k) { return ix[k] === undefined ? '' : d[r][ix[k]]; };
      for (var r = 1; r < d.length; r++)
        if (!borrado(col(r, 'estado')) && coincide(col(r, 'email'), col(r, 'telefono'))) ver(col(r, 'conocio'), col(r, 'timestamp'));
    }
  }
  var shM = ssO.getSheetByName('Pedidos');
  if (shM && shM.getLastRow() >= 2) {
    var cols = TABS['Pedidos'].map(function(c) { return c.k; });
    var dm = shM.getDataRange().getValues();
    var iN = cols.indexOf('notas'), iE = cols.indexOf('estado'), iT = cols.indexOf('telefono'), iC = cols.indexOf('conocio'), iF = cols.indexOf('fecha');
    for (var m = 1; m < dm.length; m++) {
      if (borrado(dm[m][iE]) || !dm[m][iC]) continue;
      var emM = (String(dm[m][iN] || '').match(/email: ([^\s·]+)/) || [])[1] || '';
      if (coincide(emM, dm[m][iT])) ver(dm[m][iC], dm[m][iF]);
    }
  }
  return mejor ? mejor.v : '';
}
// Para el pedido: { valor } o { error } (el pedido no se crea y el checkout muestra la pregunta)
function _conocioPedido(p) {
  var previo = _conocioPrevio(p.email, p.telefono);
  if (previo) return { valor: previo };
  // Checkout viejo (abierto antes de la v44, no manda el campo): el pedido entra igual, sin el dato
  if (p.conocio === undefined || p.conocio === null) return { valor: '' };
  var v = _conocioLimpio(p.conocio);
  if (!v) return { error: 'Contanos cómo nos conociste (está en «Tus datos») y volvé a tocar el botón.' };
  return { valor: v };
}
// Pública: solo dice si hay que preguntar (sí/no), nunca la respuesta guardada. Ante cualquier duda o abuso, pregunta.
function conocioConsultar(p) {
  var em = String(p.email || '').trim().toLowerCase(), tel = _soloDig(p.telefono);
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(em) && tel.length < 8) return { ok:true, pedir:true };
  if (!_limite('conocio_' + _md5(em + '|' + tel.slice(-10)), 20, 600) || !_limite('conocio_todos', 600, 600)) return { ok:true, pedir:true };
  try { return { ok:true, pedir: !_conocioPrevio(em, tel) }; }
  catch (e) { return { ok:true, pedir:true }; }
}

// ─── CUPONES (v40) ───────────────────────────────────────────
// GRACIAS10: va en la tarjeta de los paquetes de Mercado Libre. 10% en la PRIMERA compra en la web,
// uno por persona (mail, teléfono o DNI) y se suma al 10% de transferencia (decisiones del dueño, 21/12).
var CUPONES_WEB = { 'GRACIAS10': 10 };
function _soloDig(v) { return String(v == null ? '' : v).replace(/\D/g, ''); }
// ¿Esta persona ya tiene un pedido en la web? Cuentan los de transferencia/efectivo no cancelados y los de
// Mercado Pago ya pagados o en curso (un link de MP sin pagar no cuenta). Los pedidos cargados a mano en el CRM
// (Mercado Libre, WhatsApp) no cuentan: el cupón es justamente para esos clientes.
function _yaComproEnLaWeb(email, telefono, dni) {
  var em = String(email || '').trim().toLowerCase();
  var tel = _soloDig(telefono).slice(-10), doc = _soloDig(dni);
  if (tel.length < 8) tel = '';
  if (doc.length < 7) doc = '';
  var coincide = function(e, t, d) {
    if (em && String(e || '').trim().toLowerCase() === em) return true;
    if (tel && _soloDig(t).slice(-10) === tel) return true;
    if (doc && _soloDig(d) === doc) return true;
    return false;
  };
  var anulado = function(est) { return /cancel|elimin|rechaz|anul/i.test(String(est || '')); };
  var ssO = ss();
  var sh = ssO.getSheetByName('Pedidos externos') || ssO.getSheetByName('Pedidos Externos');
  if (sh && sh.getLastRow() >= 2) {
    var d = sh.getDataRange().getValues(), ix = _mapaPedidos(d[0]);
    var col = function(r, k) { return ix[k] === undefined ? '' : d[r][ix[k]]; };
    for (var r = 1; r < d.length; r++) {
      if (anulado(col(r, 'estado'))) continue;
      if (coincide(col(r, 'email'), col(r, 'telefono'), col(r, 'dni'))) return true;
    }
  }
  var shM = ssO.getSheetByName('Pedidos');
  if (shM && shM.getLastRow() >= 2) {
    var cols = TABS['Pedidos'].map(function(c) { return c.k; });
    var dm = shM.getDataRange().getValues();
    var iN = cols.indexOf('notas'), iE = cols.indexOf('estado'), iT = cols.indexOf('telefono'), iD = cols.indexOf('dni');
    for (var m = 1; m < dm.length; m++) {
      var notas = String(dm[m][iN] || '');
      if (!/MercadoPago/i.test(notas)) continue;                 // solo pedidos de la web
      var est = String(dm[m][iE] || '').trim();
      if (anulado(est) || /^pendiente$/i.test(est)) continue;    // link sin pagar o cancelado: no cuenta
      var emM = (notas.match(/email: ([^\s·]+)/) || [])[1] || '';
      if (coincide(emM, dm[m][iT], iD >= 0 ? dm[m][iD] : '')) return true;
    }
  }
  return false;
}
// Devuelve { pct, codigo } o { error } (con el pedido sin crear: el checkout saca el código y deja seguir)
function _cuponWeb(p) {
  var cod = String(p.cupon || '').toUpperCase().replace(/\s+/g, '').slice(0, 20);
  if (!cod) return { pct: 0, codigo: '' };
  if (!CUPONES_WEB[cod]) return { error: 'El código ' + cod + ' no existe. Lo sacamos: tocá «Reintentar» para seguir sin el código.' };
  if (!_limite('cupon_' + _md5(String(p.email || '') + '|' + _soloDig(p.telefono)), 15, 600))
    return { error: 'Demasiados intentos con el código. Esperá unos minutos.' };
  if (_yaComproEnLaWeb(p.email, p.telefono, p.dni))
    return { error: 'El código ' + cod + ' es solo para tu primera compra en la web y ya tenés una. Lo sacamos: tocá «Reintentar» para seguir sin el código.' };
  return { pct: CUPONES_WEB[cod], codigo: cod };
}

// Recalcula un pedido completo con precios del servidor.
// items: [{nombre, categoria?, color?, talle?, cantidad|qty}]  envioId: capital|gba1|gba2|gba3|''
// descuentoPct: número (0 o 10) o lista de porcentajes que se suman, cada uno redondeado aparte como el checkout
// conMP: true → cada producto al precio con Mercado Pago (contado + 10 %, al peso hacia arriba)
function _calcularPedidoServidor(items, envioId, descuentoPct, conMP) {
  var cache = _nuevoCacheCatalogo();
  var out = { items:[], subtotal:0, noVerificados:[], envio:0, envioNombre:'' };

  (items || []).forEach(function(i) {
    var nombre = String(i.nombre || i.title || '').trim();
    if (!nombre) return;
    var qty = parseInt(i.cantidad || i.quantity || i.qty || 1, 10);
    if (isNaN(qty) || qty < 1) qty = 1;
    if (qty > 99) qty = 99;
    var hit = _precioCatalogo(cache, i.categoria, nombre, i.color, i.talle);
    if (!hit) { out.noVerificados.push(nombre); return; }
    var precio = conMP ? _precioMP(hit.precio) : hit.precio;
    out.items.push({ nombre:nombre, categoria:hit.categoria, color:String(i.color||''), talle:String(i.talle||''), qty:qty, precio:precio });
    out.subtotal += precio * qty;
  });

  var z = ZONAS_ENVIO_SRV[String(envioId||'').trim().toLowerCase()];
  if (z) { out.envio = z.precio; out.envioNombre = z.nombre; }

  // misma fórmula de redondeo que el checkout
  out.descuento = [].concat(descuentoPct || 0).reduce(function(acc, pct) {
    return acc + Math.round(out.subtotal * (Number(pct) || 0) / 100 * 100) / 100;
  }, 0);
  out.total     = Math.round((out.subtotal - out.descuento + out.envio) * 100) / 100;
  return out;
}

// ─── ORIGEN DE LA VISITA (UTM) ───────────────────────────────
// La tienda guarda los utm_… con los que llegó la visita (por ejemplo el link del mensaje
// automático de Instagram: utm_campaign=oferta) y los manda con el pedido. Se guardan en la
// columna UTM como "utm_source=instagram&utm_campaign=oferta": solo esas 5 claves y texto simple.
var UTM_CLAVES = ['utm_source', 'utm_medium', 'utm_campaign', 'utm_content', 'utm_term'];
function _utmLimpio(txt) {
  var s = String(txt || '').slice(0, 600), out = [], vistas = {};
  if (!s) return '';
  s.replace(/^\?/, '').split('&').forEach(function(par) {
    var i = par.indexOf('='); if (i <= 0) return;
    var k = par.slice(0, i).toLowerCase(), v = par.slice(i + 1);
    try { v = decodeURIComponent(v.replace(/\+/g, ' ')); } catch(e) { return; }
    v = v.replace(/[^\w\-. áéíóúñü@]/gi, '').trim().slice(0, 100);
    if (UTM_CLAVES.indexOf(k) < 0 || !v || vistas[k]) return;
    vistas[k] = 1;
    out.push(k + '=' + encodeURIComponent(v));
  });
  return out.join('&');
}
function _utmAviso(txt) {
  var u = _utmLimpio(txt);
  if (!u) return '';
  var c = (u.match(/utm_campaign=([^&]+)/) || [])[1], f = (u.match(/utm_source=([^&]+)/) || [])[1];
  return '\n📣 Vino de: ' + [f, c].filter(Boolean).map(decodeURIComponent).join(' · ');
}

// ─── LEADS ("Avisame cuando entra" de ofertas.html) ──────────
// La tienda solo puede insertar en public.leads; acá se leen con la clave secreta para el CRM.
function leadsListar() {
  var r = _sb('get', 'leads?select=id,creado,actualizado,nombre,whatsapp,categorias,utm_source,utm_medium,utm_campaign,utm_content,utm_term,origen,veces&order=actualizado.desc&limit=5000');
  if (r.code === 404 || /42P01|does not exist|Could not find/i.test(r.text))
    return { ok:false, error:'Falta crear la tabla de leads en Supabase (supabase/15-leads-y-recien-ingresados.sql).' };
  return { ok:true, rows: _sbOk(r, 'Leads') || [] };
}

function _detalleItems(items) {
  return items.map(function(i) {
    return i.qty + 'x ' + i.nombre + (i.color ? ' · ' + i.color : '') + (i.talle ? ' / ' + i.talle : '');
  }).join(', ');
}

// ─── MERCADO PAGO ────────────────────────────────────────────

// "Calle 123, piso/depto 4B · Localidad, Provincia (CP 1234)"
function _direccionPedido(p) {
  var s = function(x, n) { return String(x || '').trim().slice(0, n); };
  var calle = s(p.calle, 80);
  if (!calle) return '';
  var d = calle + (s(p.numeroCalle, 12) ? ' ' + s(p.numeroCalle, 12) : '') + (s(p.piso, 20) ? ', piso/depto ' + s(p.piso, 20) : '');
  var zona = [s(p.localidad, 60), s(p.provincia, 40)].filter(String).join(', ');
  return d + (zona ? ' · ' + zona : '') + (s(p.cp, 12) ? ' (CP ' + s(p.cp, 12) + ')' : '');
}

function crearPreferencia(p) {
  if (!MP_ACCESS_TOKEN) return { ok:false, error:'MP_ACCESS_TOKEN no configurado en Codigo.gs' };

  var items = [];
  try { items = JSON.parse(p.items || '[]'); } catch(e) { return { ok:false, error:'items inválidos' }; }
  if (!items.length) return { ok:false, error:'Carrito vacío' };

  // Mismo carrito reenviado (doble clic, reintento tras timeout) → mismo link de pago
  var cacheMP = CacheService.getScriptCache();
  var idem = _claveIdem('mp', p, items);
  var previo = cacheMP.get(idem);
  if (previo) { try { return JSON.parse(previo); } catch(e) {} }
  var abuso = _antiabuso(p, 'mp') || _turnstileError(p);
  if (abuso) return { ok:false, error: abuso };

  // Lock corto: dos clics simultáneos no crean dos links de pago ni dos pedidos Pendiente
  var lockMP = LockService.getScriptLock();
  var conLockMP = lockMP.tryLock(15000);
  try {
    if (conLockMP) {
      previo = cacheMP.get(idem);
      if (previo) { try { return JSON.parse(previo); } catch(e) {} }
    }
    return _crearPreferenciaCuerpo(p, items, cacheMP, idem);
  } finally {
    if (conLockMP) lockMP.releaseLock();
  }
}

function _crearPreferenciaCuerpo(p, items, cacheMP, idem) {
  // Precios y envío calculados en el servidor; el precio del navegador se ignora.
  var conocio = _conocioPedido(p);
  if (conocio.error) return { ok:false, error: conocio.error, conocio: 'falta' };
  var cupon = _cuponWeb(p);
  if (cupon.error) return { ok:false, error: cupon.error, cupon: 'rechazado' };
  var calc = _calcularPedidoServidor(items, p.envio, 0, true);   // Mercado Pago: contado + 10 %
  if (calc.noVerificados.length)
    return { ok:false, error:'Estos productos ya no están disponibles: ' + calc.noVerificados.join(', ') + '. Quitalos del carrito e intentá de nuevo.' };
  if (!calc.items.length || calc.total <= 0) return { ok:false, error:'Carrito vacío' };

  var itemsMP = calc.items.map(function(i) {
    return {
      title:       (i.nombre + (i.color ? ' · ' + i.color : '') + (i.talle ? ' / ' + i.talle : '')).slice(0, 256),
      quantity:    i.qty,
      // Con cupón, el descuento va en el precio de cada producto (Mercado Pago no acepta ítems negativos)
      unit_price:  cupon.pct ? Math.round(i.precio * (1 - cupon.pct / 100) * 100) / 100 : i.precio,
      currency_id: 'ARS'
    };
  });
  if (calc.envio > 0)
    itemsMP.push({ title:'Envío a domicilio · ' + calc.envioNombre, quantity:1, unit_price:calc.envio, currency_id:'ARS' });

  var ref = String(p.ref || ('vsb-' + Date.now())).replace(/[^\w\-]/g,'').slice(0, 60) || ('vsb-' + Date.now());

  var payload = {
    items: itemsMP,
    back_urls: {
      success: 'https://virtualshopbaires.com.ar/gracias.html?ref=' + ref,
      failure: 'https://virtualshopbaires.com.ar/checkout.html?mp=error',
      pending: 'https://virtualshopbaires.com.ar/gracias.html?ref=' + ref + '&estado=pendiente'
    },
    auto_return: 'approved',
    statement_descriptor: 'Virtual Shop Baires',
    external_reference: ref,
    notification_url: CRM_EXEC_URL + '?action=mp_webhook',
    // El link de pago vence a las 48 h (pedido del dueño, DEC-VSB-029); después el pedido se cancela solo
    expires: true,
    expiration_date_from: _fechaMP(Date.now() - 60000),
    expiration_date_to:   _fechaMP(Date.now() + MP_VENCE_HORAS * 3600000)
  };
  if (p.email) payload.payer = { email: String(p.email) };

  var res = UrlFetchApp.fetch('https://api.mercadopago.com/checkout/preferences', {
    method: 'post',
    muteHttpExceptions: true,
    contentType: 'application/json',
    headers: { Authorization: 'Bearer ' + MP_ACCESS_TOKEN },
    payload: JSON.stringify(payload)
  });

  var json = null;
  try { json = JSON.parse(res.getContentText()); } catch(e) {}
  if (res.getResponseCode() !== 201 || !json || !json.init_point)
    return { ok:false, error: (json && json.message) || 'Error MP (' + res.getResponseCode() + ')' };

  // Guardar pedido como Pendiente en Sheets (con el total calculado en el servidor: lo mismo que cobra MP)
  var total   = Math.round(itemsMP.reduce(function(a, it) { return a + it.unit_price * it.quantity; }, 0) * 100) / 100;
  var detalle = _detalleItems(calc.items) + (calc.envio > 0 ? ', Envío ' + calc.envioNombre : '');
  agregar('Pedidos', {
    cliente:  String(p.nombre  || '').slice(0, 120),
    telefono: String(p.telefono || '').slice(0, 40),
    detalle:  detalle,
    monto:    total,
    estado:   'Pendiente',
    notas:    'MercadoPago · ref: ' + ref + (p.email ? ' · email: ' + String(p.email).trim().toLowerCase().slice(0, 120) : '') +
              (cupon.codigo ? ' · cupón: ' + cupon.codigo + ' (' + cupon.pct + '%)' : ''),
    utm:      _utmLimpio(p.utm),
    direccion: _direccionPedido(p),
    dni:      String(p.dni || '').slice(0, 20),
    entrega:  String(p.entrega || '').slice(0, 120),
    obs:      String(p.obs || '').slice(0, 300),
    envio:    calc.envio || '',  // el envío cobrado no es ganancia (facturación del CRM)
    conocio:  conocio.valor
  }, true);

  _stockAnotar(ref, calc.items);
  _clienteDesdeCompra(p);
  avisarTelegram('💳 Nuevo pedido MP\n👤 ' + (p.nombre||'—') + '\n💰 ' + _pesos(total) + '\nRef: ' + ref + _utmAviso(p.utm));
  var res = { ok:true, url: json.init_point, ref: ref, total: total };
  cacheMP.put(idem, JSON.stringify(res), 600);
  return res;
}

// ─── COMPROBANTES DE PAGO (Google Drive) ─────────────────────

// ─── PRODUCTOS EXTERNOS (Sheet separado por categorías) ──────

function _headerIdx(headers) {
  var idx = {};
  headers.forEach(function(h, i) { idx[String(h||'').trim().toLowerCase()] = i; });
  return idx;
}

var SYSTEM_TABS = ['Clientes','Pedidos','Suscriptores','Productos','Pedidos externos','Pedidos Externos','Dispositivos','Actividad','Visitas'];

// ─── CATÁLOGO PÚBLICO (la tienda lo lee de acá, no de la planilla) ─
// Así la planilla puede ser PRIVADA: este script la lee como dueño y entrega solo
// las pestañas listadas en "Categorias", sin columnas internas (costo, SKU, proveedor).
// Formato igual al de la API gviz de Sheets, para que js/sheets.js lo use sin cambios.
var CATALOGO_NO_PUBLICAR = /sku|costo|proveedor|compra|ganancia|margen/i;
var CATALOGO_PROHIBIDAS  = SYSTEM_TABS.concat(['Usuarios', 'Errores', 'Categorias']);
var CAMBIAN_CATALOGO = {
  'ext_producto_update':1, 'ext_producto_guardar':1, 'variante_foto_subir':1, 'variante_fotos_set':1, 'ext_producto_agregar':1, 'ext_variantes_set':1, 'ext_variante_agregar':1,
  'ext_producto_eliminar':1, 'ext_categoria_agregar':1, 'ext_categoria_eliminar':1, 'ext_categoria_foto':1,
  'ext_producto_restaurar':1, 'ext_categoria_encuadre':1,
  'producto_foto_subir':1, 'producto_fotos_set':1, 'productos_save':1, 'productos_add':1
};
var CATALOGO_CACHE_SEG = 300;

function _catalogoInvalidar() {
  try { CacheService.getScriptCache().remove('catalogo_meta'); } catch(e) {}
}

function _catalogoArmar() {
  var spreadsheet = ss();
  var hc = spreadsheet.getSheetByName('Categorias');
  var cats = [];
  if (hc && hc.getLastRow() >= 1) {
    hc.getRange(1, 1, hc.getLastRow(), 1).getValues().forEach(function(r) {
      var v = String(r[0] || '').trim();
      if (v && v.toLowerCase() !== 'nombre') cats.push(v);
    });
  }
  var hojas = {};
  cats.forEach(function(tab) {
    if (CATALOGO_PROHIBIDAS.indexOf(tab) >= 0) return;
    var sh = spreadsheet.getSheetByName(tab);
    if (!sh || sh.getLastRow() < 1 || sh.getLastColumn() < 1) return;
    var datos = sh.getDataRange().getValues();
    var head = datos[0].map(function(h) { return String(h || '').trim(); });
    var ocultas = head.map(function(h) { return CATALOGO_NO_PUBLICAR.test(h); });
    var cols = head.map(function(h, i) { return { label: ocultas[i] ? '' : h }; });
    var rows = [];
    for (var r = 1; r < datos.length; r++) {
      if (!String(datos[r][0] || '').trim()) continue;
      rows.push({ c: datos[r].map(function(v, i) {
        if (ocultas[i] || v === '' || v === null) return null;
        if (v instanceof Date) return { v: Utilities.formatDate(v, 'GMT-3', 'yyyy-MM-dd') };
        return { v: v };
      }) });
    }
    hojas[tab] = { cols: cols, rows: rows };
  });
  return { ok: true, generado: new Date().toISOString(), categorias: cats, hojas: hojas };
}

// Respuesta cacheada 5 min en trozos (CacheService admite 100 KB por clave).
// ─── SUPABASE (base de datos rápida) ─────────────────────────
// Claves en Propiedades del script: SUPABASE_URL y SUPABASE_SECRET (sb_secret_… o la
// service_role vieja eyJ…). La clave secreta NUNCA va al navegador ni al repo.
var SB_URL = (PropertiesService.getScriptProperties().getProperty('SUPABASE_URL') || 'https://dtsixnqwwrbwybulpuxo.supabase.co').replace(/\/+$/, '');
var SB_KEY = PropertiesService.getScriptProperties().getProperty('SUPABASE_SECRET') || '';

function _sb(metodo, ruta, cuerpo, prefer) {
  if (!SB_URL || !SB_KEY) throw 'Falta SUPABASE_SECRET en Propiedades del script';
  var headers = { apikey: SB_KEY };
  if (/^eyJ/.test(SB_KEY)) headers.Authorization = 'Bearer ' + SB_KEY;   // clave vieja (JWT)
  if (prefer) headers.Prefer = prefer;
  var opt = { method: metodo, muteHttpExceptions: true, headers: headers, contentType: 'application/json' };
  if (cuerpo !== undefined) opt.payload = JSON.stringify(cuerpo);
  var r = UrlFetchApp.fetch(SB_URL + '/rest/v1/' + ruta, opt);
  var txt = r.getContentText(), j = null;
  try { j = txt ? JSON.parse(txt) : null; } catch(e) {}
  return { code: r.getResponseCode(), json: j, text: txt };
}
function _sbOk(r, que) {
  if (r.code < 200 || r.code >= 300) throw (que || 'Supabase') + ' (' + r.code + '): ' + String(r.text).slice(0, 300);
  return r.json;
}

function sbEstado() {
  if (!SB_URL || !SB_KEY) return { ok:false, error:'Faltan SUPABASE_URL / SUPABASE_SECRET en Propiedades del script' };
  var r = _sb('get', 'productos?select=id');
  return { ok: r.code === 200, codigo: r.code, productos: Array.isArray(r.json) ? r.json.length : null,
           error: r.code === 200 ? '' : String(r.text).slice(0, 200) };
}

// ─── PRODUCTOS DEL CRM EN SUPABASE (con FUENTE_PRODUCTOS=supabase) ──────
// El CRM entra solo con su clave de siempre: este script guarda en Supabase con
// SUPABASE_SECRET, que nunca sale del servidor. Mismas acciones y mismo formato de
// filas que con la planilla, así la pantalla del CRM no cambia.
// Cada fila se identifica como "v<id de variante>": una lista vieja de la planilla
// (números de fila) se rechaza en vez de tocar otro producto.
function _sbVid(row) {
  var m = /^v(\d+)$/.exec(String(row || '').trim());
  if (!m) throw 'La lista de productos está desactualizada: tocá actualizar y volvé a intentar.';
  return Number(m[1]);
}
function _sbR(r, que) {
  if (r.code >= 200 && r.code < 300) return r.json;
  if (/duplicate key|unique/i.test(r.text)) throw 'Ya existe un producto con ese nombre en esa categoría';
  throw que + ' (' + r.code + '): ' + String(r.text).slice(0, 200);
}
function _sbVariante(vid) {
  var v = _sbR(_sb('get', 'variantes?select=id,producto_id,orden,productos(categoria,nombre)&id=eq.' + vid), 'Variante');
  if (!v || !v.length) throw 'La lista de productos está desactualizada: tocá actualizar y volvé a intentar.';
  return v[0];
}
function _sbFotoGH(categoria, nombre, data) {   // las fotos se siguen guardando en el repo de la tienda
  if (!GH_TOKEN) throw 'Falta GH_TOKEN para subir la foto';
  var ruta = STORE_IMG_DIR + '/' + _slug(categoria) + '/' + _slug(nombre) + '-' + new Date().getTime() + '.jpg';
  var up = ghApi('put', 'contents/' + encPath(ruta), { message: 'Foto de producto: ' + nombre,
    content: String(data).replace(/^data:[^,]*,/, ''), branch: GH_BRANCH });
  if (up.code < 200 || up.code >= 300) throw 'No se pudo subir la foto (' + up.code + ')';
  return STORE_BASE_URL + ruta;
}
function _sbImagenesSet(categoria, nombre, urls) {
  _sbR(_sb('patch', 'productos?categoria=eq.' + encodeURIComponent(categoria) + '&nombre=eq.' + encodeURIComponent(nombre),
    { imagenes: urls }, 'return=minimal'), 'Fotos');
}
var _SB_CAMPOS_VARIANTE = { precio:'precio', descuento:'precio_descuento', stock:'stock', cantidad:'stock_cantidad', stock_cantidad:'stock_cantidad', color:'color', marca:'color',
  'talle/medida':'talle', talle:'talle', sku_costo:'sku_costo', sku:'sku_costo', imagen_url:'imagen_url' };
var _SB_CAMPOS_PRODUCTO = { descripcion:'descripcion', destacado:'destacado', producto:'nombre', nombre:'nombre', subcategoria:'subcategoria' };

function _sbValorCampo(campo, valor) {
  if (campo === 'stock' || campo === 'destacado') return esVerdadero(valor);
  if (campo === 'cantidad' || campo === 'stock_cantidad') {   // unidades en stock; vacío = sin contar
    if (valor === undefined || valor === null || String(valor).trim() === '') return null;
    var n = Math.floor(Number(String(valor).replace(',', '.')));
    if (!isFinite(n) || n < 0) throw 'La cantidad de stock tiene que ser un número de 0 en adelante';
    return Math.min(n, 1000000);
  }
  if (campo === 'precio') {   // un precio vacío o en 0 publicaría el producto gratis
    var pr = _numPrecio(valor);
    if (!(pr > 0)) throw 'El precio tiene que ser mayor a $0';
    return pr;
  }
  if (campo === 'descuento') { valor = _numPrecio(valor); return valor > 0 ? valor : null; }
  return String(valor === undefined || valor === null ? '' : valor).trim();
}

// Stock y cantidad siempre de acuerdo: con unidades = con stock; 0 = sin stock.
// Apagar el stock deja la cantidad en 0; prenderlo sin número borra un 0 viejo (queda "sin contar").
function _sbStockCoherente(cv, vid) {
  if (cv.stock_cantidad !== undefined && cv.stock_cantidad !== null) cv.stock = cv.stock_cantidad > 0;
  else if (cv.stock === false && cv.stock_cantidad === undefined) cv.stock_cantidad = 0;
  return function() {
    if (cv.stock === true && cv.stock_cantidad === undefined)
      _sbR(_sb('patch', 'variantes?id=eq.' + vid + '&stock_cantidad=eq.0', { stock_cantidad: null }, 'return=minimal'), 'Guardar');
  };
}

var SBP = {
  // Lo lee la oficina (lista «más stock»): un renglón por producto. «stock» = unidades reales (suma de las variantes
  // con stock que tienen la cantidad cargada); true si hay stock pero nadie cargó las unidades; 0 si no hay.
  productos_list: function() {
    var sel = 'id,categoria,nombre,destacado,orden,variantes(id,precio,stock,stock_cantidad,sku_costo,orden)';
    var prods = [];
    for (var desde = 0; ; desde += 1000) {   // Supabase entrega hasta 1000 por pedido
      var pag = _sbR(_sb('get', 'productos?select=' + encodeURIComponent(sel) + '&order=orden,id&offset=' + desde + '&limit=1000'), 'Productos');
      prods = prods.concat(pag);
      if (pag.length < 1000) break;
    }
    var filas = prods.map(function(p) {
      var vs = (p.variantes || []).sort(function(a, b) { return a.orden - b.orden || a.id - b.id; });
      var con = vs.filter(function(v) { return !!v.stock; });
      var contadas = con.filter(function(v) { return v.stock_cantidad !== null && v.stock_cantidad !== undefined; });
      var unidades = contadas.reduce(function(t, v) { return t + (Number(v.stock_cantidad) || 0); }, 0);
      var precios = (con.length ? con : vs).map(function(v) { return Number(v.precio) || 0; }).filter(function(n) { return n > 0; });
      var sku = ''; vs.forEach(function(v) { if (!sku && v.sku_costo) sku = String(v.sku_costo); });
      return { nombre: p.nombre, categoria: p.categoria, precio: precios.length ? Math.min.apply(null, precios) : 0,
        stock: !con.length ? 0 : (contadas.length ? unidades : true),
        cantidad: (con.length && contadas.length) ? unidades : '',
        en_stock: con.length > 0, variantes: vs.length, sku: sku, costo: '', destacado: !!p.destacado };
    });
    return { ok: true, rows: filas };
  },

  ext_productos_list: function() {
    var sel = 'id,categoria,nombre,descripcion,subcategoria,destacado,imagenes,orden,' +
              'variantes(id,color,talle,precio,precio_descuento,stock,stock_cantidad,sku_costo,imagen_url,imagenes,orden)';
    var prods = [];
    for (var desde = 0; ; desde += 1000) {   // Supabase entrega hasta 1000 por pedido
      var pag = _sbR(_sb('get', 'productos?select=' + encodeURIComponent(sel) + '&order=orden,id&offset=' + desde + '&limit=1000'), 'Productos');
      prods = prods.concat(pag);
      if (pag.length < 1000) break;
    }
    var filas = [];
    prods.forEach(function(p) {
      (p.variantes || []).sort(function(a, b) { return a.orden - b.orden || a.id - b.id; }).forEach(function(v) {
        filas.push({ _sheet: p.categoria, _row: 'v' + v.id, categoria: p.categoria, nombre: p.nombre,
          precio: Number(v.precio), stock: !!v.stock, cantidad: (v.stock_cantidad === null || v.stock_cantidad === undefined) ? '' : Number(v.stock_cantidad), color: v.color || '', marca: '', talle: v.talle || '',
          descripcion: p.descripcion || '', destacado: !!p.destacado,
          descuento: v.precio_descuento === null ? '' : Number(v.precio_descuento),
          subcategoria: p.subcategoria || '', sku: v.sku_costo || '', imagen: v.imagen_url || (p.imagenes || [])[0] || '',
          imagenes: (v.imagenes && v.imagenes.length) ? v.imagenes : (v.imagen_url ? [v.imagen_url] : []) });
      });
    });
    return { ok: true, rows: filas };
  },

  // Suma una foto a UNA variante (no toca la galería del producto). La primera de la lista es la principal.
  variante_foto_subir: function(p) {
    if (!p.data) return { ok: false, error: 'Falta la foto' };
    var v = _sbVariante(_sbVid(p.row));
    var url = _sbFotoGH(v.productos.categoria, v.productos.nombre + ' ' + String(p.color || '').trim(), p.data);
    var fila = _sbR(_sb('get', 'variantes?select=imagenes,imagen_url&id=eq.' + v.id), 'Foto de la variante')[0] || {};
    var fotos = (fila.imagenes && fila.imagenes.length) ? fila.imagenes.slice() : (fila.imagen_url ? [fila.imagen_url] : []);
    fotos.push(url);
    _sbR(_sb('patch', 'variantes?id=eq.' + v.id, { imagenes: fotos, imagen_url: fotos[0] }, 'return=minimal'), 'Foto de la variante');
    return { ok: true, url: url, fotos: fotos };
  },

  // Fotos de UNA variante en el orden elegido (quitar, elegir la principal, encuadre, sumar de la galería)
  variante_fotos_set: function(p) {
    var urls;
    try { urls = JSON.parse(p.urls || '[]'); } catch (e) { return { ok: false, error: 'Datos inválidos' }; }
    if (!Array.isArray(urls) || urls.length > 30) return { ok: false, error: 'Lista de fotos inválida' };
    urls = urls.map(function(u) { return String(u || '').trim(); }).filter(function(u) { return /^https:\/\/[^\s"<>]+$/.test(u); });
    var v = _sbVariante(_sbVid(p.row));
    var lock = LockService.getScriptLock(); lock.waitLock(20000);
    try {
      var fila = _sbR(_sb('get', 'variantes?select=imagenes,imagen_url&id=eq.' + v.id), 'Fotos de la variante')[0] || {};
      var antes = (fila.imagenes || []).concat(fila.imagen_url ? [fila.imagen_url] : []);
      _sbR(_sb('patch', 'variantes?id=eq.' + v.id, { imagenes: urls, imagen_url: urls[0] || null }, 'return=minimal'), 'Fotos de la variante');
      _papeleraAnotar(antes, urls, { categoria: v.productos.categoria, nombre: v.productos.nombre, vid: v.id });
    } finally { lock.releaseLock(); }
    return { ok: true, fotos: urls };
  },

  // Guarda varios campos de una variante y de su producto en un solo pedido (la ficha "Editar producto")
  ext_producto_guardar: function(p) {
    var cambiosV = {}, cambiosP = {};
    try { cambiosV = JSON.parse(p.variante || '{}') || {}; cambiosP = JSON.parse(p.producto || '{}') || {}; }
    catch (e) { return { ok: false, error: 'Datos inválidos' }; }
    var v = _sbVariante(_sbVid(p.row)), cv = {}, cp = {};
    for (var k in cambiosV) {
      var campo = String(k).trim().toLowerCase();
      if (!_SB_CAMPOS_VARIANTE[campo]) return { ok: false, error: 'Campo no encontrado: ' + campo };
      var val = _sbValorCampo(campo, cambiosV[k]);
      cv[_SB_CAMPOS_VARIANTE[campo]] = (val === '' && _SB_CAMPOS_VARIANTE[campo] === 'sku_costo') ? null : val;
    }
    for (var k2 in cambiosP) {
      var campo2 = String(k2).trim().toLowerCase();
      if (!_SB_CAMPOS_PRODUCTO[campo2]) return { ok: false, error: 'Campo no encontrado: ' + campo2 };
      var val2 = _sbValorCampo(campo2, cambiosP[k2]);
      if (_SB_CAMPOS_PRODUCTO[campo2] === 'nombre' && !val2) throw 'El nombre no puede quedar vacío';
      cp[_SB_CAMPOS_PRODUCTO[campo2]] = val2;
    }
    var despues = _sbStockCoherente(cv, v.id);
    if (Object.keys(cv).length) { _sbR(_sb('patch', 'variantes?id=eq.' + v.id, cv, 'return=minimal'), 'Guardar'); despues(); }
    if (Object.keys(cp).length) _sbR(_sb('patch', 'productos?id=eq.' + v.producto_id, cp, 'return=minimal'), 'Guardar');
    return { ok: true };
  },

  ext_producto_update: function(p) {
    var campo = String(p.campo || '').trim().toLowerCase(), v = _sbVariante(_sbVid(p.row)), valor = _sbValorCampo(campo, p.valor);
    var cuerpo = {};
    if (_SB_CAMPOS_VARIANTE[campo]) {
      cuerpo[_SB_CAMPOS_VARIANTE[campo]] = (valor === '' && _SB_CAMPOS_VARIANTE[campo] === 'sku_costo') ? null : valor;
      if (_SB_CAMPOS_VARIANTE[campo] === 'imagen_url') {   // la principal es la primera de la lista
        var fv = _sbR(_sb('get', 'variantes?select=imagenes&id=eq.' + v.id), 'Foto')[0] || {}, lista = (fv.imagenes || []).slice();
        if (valor) { if (lista.length) lista[0] = valor; else lista = [valor]; } else lista = [];
        cuerpo.imagenes = lista;
      }
      var luego = _sbStockCoherente(cuerpo, v.id);
      _sbR(_sb('patch', 'variantes?id=eq.' + v.id, cuerpo, 'return=minimal'), 'Guardar'); luego();
    } else if (_SB_CAMPOS_PRODUCTO[campo]) {
      if (_SB_CAMPOS_PRODUCTO[campo] === 'nombre' && !valor) throw 'El nombre no puede quedar vacío';
      cuerpo[_SB_CAMPOS_PRODUCTO[campo]] = valor;
      _sbR(_sb('patch', 'productos?id=eq.' + v.producto_id, cuerpo, 'return=minimal'), 'Guardar');
    } else return { ok: false, error: 'Campo no encontrado: ' + campo };
    return { ok: true };
  },

  ext_producto_agregar: function(p) {
    var categoria = String(p.sheet || '').trim(), nombre = String(p.nombre || '').trim();
    if (!categoria || !nombre) return { ok: false, error: 'Faltan categoría o nombre' };
    if (!(_numPrecio(p.precio) > 0)) return { ok: false, error: 'Falta el precio (tiene que ser mayor a $0)' };
    var nuevo = _sbR(_sb('post', 'productos?select=id', { categoria: categoria, nombre: nombre, orden: 999999 }, 'return=representation'), 'Agregar producto')[0];
    _sbR(_sb('post', 'variantes', { producto_id: nuevo.id, color: String(p.marca || p.color || '').trim(),
      precio: _numPrecio(p.precio) || 0, stock: (_numPrecio(p.stock) || 0) > 0 || esVerdadero(p.stock),
      stock_cantidad: /^\d+$/.test(String(p.stock || '').trim()) ? Number(p.stock) : null }, 'return=minimal'), 'Agregar producto');
    return { ok: true, id: nuevo.id };
  },

  ext_variante_agregar: function(p) {
    var v = _sbVariante(_sbVid(p.row)), color = String(p.color || '').trim();
    if (!color) return { ok: false, error: 'Falta el color' };
    if (p.nombre && v.productos && v.productos.nombre !== String(p.nombre).trim())
      throw 'La lista de productos está desactualizada: tocá actualizar y volvé a intentar.';
    var hermanas = _sbR(_sb('get', 'variantes?select=color,orden&producto_id=eq.' + v.producto_id), 'Variantes');
    if (hermanas.some(function(h) { return String(h.color).trim().toLowerCase() === color.toLowerCase(); }))
      return { ok: false, error: 'Ya existe la variante "' + color + '"' };
    var img = p.data ? _sbFotoGH(v.productos.categoria, v.productos.nombre + ' ' + color, p.data) : null;
    var orden = hermanas.reduce(function(m, h) { return Math.max(m, h.orden); }, -1) + 1;
    _sbR(_sb('post', 'variantes', { producto_id: v.producto_id, color: color, precio: _numPrecio(p.precio) || Number(v.precio) || 0, stock: true,
      sku_costo: String(p.sku || '').trim() || null, imagen_url: img, imagenes: img ? [img] : [], orden: orden }, 'return=minimal'), 'Agregar variante');
    return { ok: true, imagen: img || '' };
  },

  ext_producto_eliminar: function(p) {
    var v = _sbVariante(_sbVid(p.row));
    if (p.nombre && v.productos && v.productos.nombre !== String(p.nombre).trim())
      return { ok: false, error: 'La lista de productos está desactualizada: tocá actualizar y volvé a intentar.' };
    // Se guarda entero en la papelera ANTES de borrar (si eso falla, no se borra nada): se puede recuperar 3 días
    var varianteEntera = _sbR(_sb('get', 'variantes?select=*&id=eq.' + v.id), 'Eliminar')[0];
    if (!varianteEntera) return { ok: false, error: 'La lista de productos está desactualizada: tocá actualizar y volvé a intentar.' };
    var productoEntero = _sbR(_sb('get', 'productos?select=*&id=eq.' + v.producto_id), 'Eliminar')[0] || null;
    var t = new Date().getTime();
    _sbR(_sb('post', 'crm_filas', [{ hoja: PAPELERA_PROD_HOJA, orden: t, valores: { borrado: t,
      categoria: v.productos.categoria, nombre: v.productos.nombre, variante: varianteEntera, producto: productoEntero } }],
      'return=minimal'), 'Papelera');
    _sbR(_sb('delete', 'variantes?id=eq.' + v.id, undefined, 'return=minimal'), 'Eliminar');
    var quedan = _sbR(_sb('get', 'variantes?select=id&producto_id=eq.' + v.producto_id), 'Eliminar');
    if (!quedan.length) _sbR(_sb('delete', 'productos?id=eq.' + v.producto_id, undefined, 'return=minimal'), 'Eliminar');
    // Sus fotos NO se tocan mientras esté en la papelera: recién al vencer pasan a la papelera de fotos
    return { ok: true, papelera: true, dias: PAPELERA_PROD_DIAS };
  },

  // Productos borrados hace menos de 3 días (el CRM los muestra con "Restaurar")
  ext_productos_papelera: function() {
    try { purgarProductosPapelera(); } catch (e) { _registrarError('papelera_productos', e); }
    var ahora = new Date().getTime();
    var items = _papeleraProdLeer().map(function(f) {
      var d = f.valores || {}, va = d.variante || {};
      var fotos = _papeleraProdFotos(d);
      return { id: f.id, categoria: d.categoria || '', nombre: d.nombre || '', color: va.color || '', talle: va.talle || '',
               precio: va.precio == null ? '' : va.precio, foto: fotos[0] || '', borrado: Number(d.borrado) || 0,
               quedan: Math.max(0, Math.round((Number(d.borrado) + PAPELERA_PROD_MS - ahora) / 1000)) };
    }).filter(function(x) { return x.quedan > 0; });
    return { ok: true, items: items, dias: PAPELERA_PROD_DIAS };
  },

  // Devuelve a la tienda uno o varios borrados (ids de la papelera separados por coma)
  ext_producto_restaurar: function(p) {
    var ids = String(p.ids || p.id || '').split(',').map(function(x) { return parseInt(x, 10); }).filter(function(x) { return x > 0; });
    if (!ids.length) return { ok: false, error: 'Falta qué restaurar' };
    var lock = LockService.getScriptLock(); lock.waitLock(20000);
    try {
      var ahora = new Date().getTime(), hechos = 0;
      var filas = _papeleraProdLeer().filter(function(f) { return ids.indexOf(Number(f.id)) >= 0; });
      if (!filas.length) return { ok: false, error: 'Ya no está en la papelera: pasaron los 3 días o ya se restauró.' };
      filas.sort(function(a, b) { return (Number(((a.valores || {}).variante || {}).orden) || 0) - (Number(((b.valores || {}).variante || {}).orden) || 0); });
      if (filas.some(function(f) { return Number((f.valores || {}).borrado) + PAPELERA_PROD_MS <= ahora; }))
        return { ok: false, error: 'Pasaron los 3 días: ya no se puede restaurar.' };
      filas.forEach(function(f) {
        var d = f.valores || {};
        _papeleraProdRestaurar(d);
        _papeleraBorrarFilas([f.id]);
        hechos++;
      });
      return { ok: true, restaurados: hechos };
    } finally { lock.releaseLock(); }
  },

  ext_categoria_agregar: function(p) {
    var nombre = String(p.nombre || '').trim();
    if (!nombre) return { ok: false, error: 'Falta el nombre' };
    _sbR(_sb('post', 'categorias', { nombre: nombre, orden: 999, visible: true }, 'return=minimal'), 'Crear categoría');
    return { ok: true };
  },

  // Borrar una categoría ya no borra sus productos para siempre (v38): cada variante va a la papelera de
  // productos (3 días, «Restaurar» la devuelve y vuelve a crear la categoría si hace falta). Si tiene productos,
  // el CRM tiene que mandar cuántos vio (productos=N): con una lista vieja o sin ese dato no se borra nada.
  ext_categoria_eliminar: function(p) {
    var nombre = String(p.nombre || '').trim();
    if (!nombre) return { ok: false, error: 'Falta el nombre' };
    var lock = LockService.getScriptLock(); lock.waitLock(20000);
    try {
      var cat = _sbR(_sb('get', 'categorias?select=*&nombre=eq.' + encodeURIComponent(nombre)), 'Eliminar categoría')[0] || null;
      var prods = _sbR(_sb('get', 'productos?select=' + encodeURIComponent('*,variantes(*)') + '&categoria=eq.' + encodeURIComponent(nombre)), 'Eliminar categoría') || [];
      // Se cuentan los que el CRM muestra (con al menos una variante); los vacíos no se ven en la tienda ni en el CRM
      var visibles = prods.filter(function(pr) { return (pr.variantes || []).length; }).length;
      if (visibles && String(p.productos || '') !== String(visibles))
        return { ok: false, error: 'La categoría «' + nombre + '» tiene ' + visibles + ' producto' + (visibles === 1 ? '' : 's') +
          '. Tocá actualizar y confirmá de nuevo (van a la papelera por ' + PAPELERA_PROD_DIAS + ' días).' };
      var t = new Date().getTime(), filas = [];
      prods.forEach(function(pr) {
        var producto = {};
        for (var k in pr) if (k !== 'variantes') producto[k] = pr[k];
        (pr.variantes || []).forEach(function(va, i) {
          filas.push({ hoja: PAPELERA_PROD_HOJA, orden: t + filas.length, valores: { borrado: t, categoria: nombre, nombre: pr.nombre,
            variante: va, producto: producto, categoriaFila: cat, porCategoria: true } });
        });
      });
      // Primero a la papelera (si eso falla, no se borra nada)
      var ids = filas.length ? (_sbR(_sb('post', 'crm_filas?select=id', filas, 'return=representation'), 'Papelera') || []).map(function(x) { return x.id; }) : [];
      if (prods.length) _sbR(_sb('delete', 'productos?categoria=eq.' + encodeURIComponent(nombre), undefined, 'return=minimal'), 'Eliminar categoría');
      _sbR(_sb('delete', 'categorias?nombre=eq.' + encodeURIComponent(nombre), undefined, 'return=minimal'), 'Eliminar categoría');
      return { ok: true, papelera: ids, productos: prods.length, variantes: filas.length, dias: PAPELERA_PROD_DIAS };
    } finally { lock.releaseLock(); }
  },

  // Fotos de las categorías (el carrusel que gira en la portada de la tienda)
  ext_categorias_list: function() {
    var r = _sb('get', 'categorias?select=nombre,imagen_url&order=orden,nombre');
    if (r.code !== 200) r = _sb('get', 'categorias?select=nombre&order=orden,nombre');   // todavía sin la columna
    return { ok: true, categorias: _sbR(r, 'Categorías') };
  },

  // Encuadre de la foto de una categoría (moverla y acercarla a mano desde el CRM): guarda la dirección de la
  // foto con su #vsb=x,y,zoom. Solo fotos de la propia tienda.
  ext_categoria_encuadre: function(p) {
    var nombre = String(p.nombre || '').trim(), url = String(p.url || '').trim();
    if (!nombre || !url) return { ok: false, error: 'Faltan parámetros' };
    var corte = url.indexOf('#'), base = corte < 0 ? url : url.slice(0, corte), enc = corte < 0 ? '' : url.slice(corte + 1);
    var ruta = base.indexOf(STORE_BASE_URL) === 0 ? base.slice(STORE_BASE_URL.length) : '';
    if (!/^img\/[A-Za-z0-9._\-\/]+\.(jpe?g|png|webp|gif|avif)$/i.test(ruta) || ruta.indexOf('..') >= 0)
      return { ok: false, error: 'Solo se pueden usar fotos de la tienda' };
    if (enc && !/^vsb=\d+(\.\d+)?,\d+(\.\d+)?,\d+(\.\d+)?$/.test(enc)) return { ok: false, error: 'Encuadre inválido' };
    if (!_sbR(_sb('get', 'categorias?select=nombre&nombre=eq.' + encodeURIComponent(nombre)), 'Categoría').length)
      return { ok: false, error: 'No existe esa categoría' };
    _sbR(_sb('patch', 'categorias?nombre=eq.' + encodeURIComponent(nombre), { imagen_url: url }, 'return=minimal'), 'Categoría');
    return { ok: true, url: url };
  },

  ext_categoria_foto: function(p) {
    var nombre = String(p.nombre || '').trim();
    if (!nombre) return { ok: false, error: 'Falta la categoría' };
    if (!_sbR(_sb('get', 'categorias?select=nombre&nombre=eq.' + encodeURIComponent(nombre)), 'Categoría').length)
      return { ok: false, error: 'No existe esa categoría' };
    var url = null;
    if (p.data) {   // sin foto = volver a la de siempre
      if (!GH_TOKEN) return { ok: false, error: 'Falta GH_TOKEN para subir la foto' };
      var ruta = STORE_IMG_DIR + '/categorias/' + _slug(nombre) + '-' + new Date().getTime() + '.jpg';
      var up = ghApi('put', 'contents/' + encPath(ruta), { message: 'Foto de categoría: ' + nombre,
        content: String(p.data).replace(/^data:[^,]*,/, ''), branch: GH_BRANCH });
      if (up.code < 200 || up.code >= 300) return { ok: false, error: 'No se pudo subir la foto (' + up.code + ')' };
      url = STORE_BASE_URL + ruta;
    }
    var r = _sb('patch', 'categorias?nombre=eq.' + encodeURIComponent(nombre), { imagen_url: url }, 'return=representation');
    if (r.code >= 400 && /imagen_url/.test(r.text)) return { ok: false, error: 'Falta preparar Supabase para las fotos de categoría' };
    if (!_sbR(r, 'Foto de categoría').length) return { ok: false, error: 'No existe esa categoría' };
    return { ok: true, url: url || '' };
  },

  // Fotos: se guardan en el repo y en el manifest como siempre, y además en Supabase
  // Las fotos viven en Supabase (productos.imagenes): se suma la nueva a las que ya tiene
  producto_foto_subir: function(p) {
    var categoria = String(p.categoria || '').trim(), nombre = String(p.nombre || '').trim();
    if (!categoria || !nombre || !p.data) return { ok: false, error: 'Faltan categoría, nombre o foto' };
    var act = _sbR(_sb('get', 'productos?select=imagenes&categoria=eq.' + encodeURIComponent(categoria) +
      '&nombre=eq.' + encodeURIComponent(nombre)), 'Fotos');
    if (!act.length) return { ok: false, error: 'La lista de productos está desactualizada: tocá actualizar y volvé a intentar.' };
    var previas = act[0].imagenes || [];
    if (!previas.length) {   // todavía no estaban en Supabase: se parte de las del manifest (las que ve la tienda)
      try { previas = _fotosDe(storeManifestLeer(), categoria, nombre).urls || []; } catch (e) { previas = []; }
    }
    var url = _sbFotoGH(categoria, nombre, p.data);
    var fotos = previas.concat([url]);
    _sbImagenesSet(categoria, nombre, fotos);
    return { ok: true, url: url, fotos: fotos };
  },
  ext_variantes_set: function() {   // ya no se usa desde el CRM: que no escriba en la planilla vieja
    return { ok: false, error: 'Acción no disponible con los productos en Supabase' };
  },
  producto_fotos_set: function(p) {
    var urls;
    try { urls = JSON.parse(p.urls || '[]'); } catch (e) { return { ok: false, error: 'urls inválidas' }; }
    if (!Array.isArray(urls) || !String(p.categoria || '').trim() || !String(p.nombre || '').trim()) return { ok: false, error: 'Faltan parámetros' };
    var categoria = String(p.categoria).trim(), nombre = String(p.nombre).trim();
    var lock = LockService.getScriptLock(); lock.waitLock(20000);
    try {
      var act = _sbR(_sb('get', 'productos?select=imagenes&categoria=eq.' + encodeURIComponent(categoria) +
        '&nombre=eq.' + encodeURIComponent(nombre)), 'Fotos');
      _sbImagenesSet(categoria, nombre, urls);
      _papeleraAnotar(act.length ? (act[0].imagenes || []) : [], urls, { categoria: categoria, nombre: nombre });
    } finally { lock.releaseLock(); }
    try { productoFotosSet(p); } catch (e) { _registrarError('manifest_fotos', e); }   // el manifest viejo queda igual que Supabase (respaldo)
    return { ok: true, fotos: urls };
  },

  // Fotos quitadas hace menos de 5 minutos de este producto (se pueden recuperar desde la ficha)
  fotos_papelera: function(p) {
    var categoria = String(p.categoria || '').trim(), nombre = String(p.nombre || '').trim();
    try { purgarFotosPapelera(); } catch (e) { _registrarError('papelera_fotos', e); }   // de paso, borra las vencidas (por si no está el activador)
    var ahora = new Date().getTime();
    var fotos = [];
    _papeleraLeer().forEach(function(f) {
      var d = f.valores || {};
      if (d.categoria !== categoria || d.nombre !== nombre) return;
      var quedan = Math.round((Number(d.quitada) + PAPELERA_MS - ahora) / 1000);
      if (quedan > 0) fotos.push({ url: d.original || d.url, vid: d.vid || null, quedan: quedan });
    });
    return { ok: true, fotos: fotos };
  }
};

// Ejecutar UNA vez desde el editor (30/11/2026). Las fotos de las categorías eran recortes cuadrados y cortaban
// cabezas; pasan a ser la foto entera del producto con su encuadre (altura del recorte), para poder moverlas
// a mano desde el CRM (ventana Categorías → Encuadrar).
function categoriasFotosEnteras() {
  var M = {
    "Autos a escala": ["img/productos/autos-a-escala/auto-burago-escala-124-lamborghini-huracan-performante-naran-1794838425062.jpg", 64],
    "Bazar, baño y cocina": ["img/productos/bazar-bano-y-cocina/organizador-soporte-cuelga-porta-escobas-ganchos-escobero-gr-1794979760684.jpg", 30],
    "Camping": ["img/productos/camping/carpa-4-personas-escape-outdoor-210cm-x-210cm-x-130cm-verde1-1794838960530.jpg", 64],
    "Fitness y musculacion": ["img/productos/fitness-y-musculacion/rueda-abdominales-doble-silicona-2-en-1-alfombra-31-1794838765925.jpg", 52],
    "Inflables": ["img/productos/inflables/inflable-salvavidas-montable-infantil-bestway-flamingo-138m--1794884334491.jpg", 46],
    "Jardin y aire libre": ["img/productos/jardin-y-aire-libre/par-de-sogas-para-colgar-columpios-negro-con-costuras-naranj-1794979995165.jpg", 79],
    "Juguetes": ["img/productos/juguetes/lego-technic-auto-bugatti-bolide-42151-cantidad-de-piezas-90-1794980030832.jpg", 48],
    "Mascotas": ["img/productos/mascotas/arnes-perros-senior-golden-labrador-ovejero-l-m-pet-dog-1794860753591.jpg", 36],
    "Muebles para el hogar": ["img/productos/muebles-para-el-hogar/mesa-baja-ratona-hierro-cano-y-mdf-living-nordico-80x40-cm-g-1794979682175.jpg", 52],
    "Pilates y Yoga": ["img/productos/pilates-y-yoga/yoga-colchoneta-neoprene-15-mm-fitness-gym-fitness-mat-bolso-1794855936329.jpg", 40],
    "Playa": ["img/productos/playa/sombrilla-playa-2-m-reforzada-soporte-arena-1794972645317.jpg", 46],
    "Salud": ["img/productos/salud/masajeador-espalda-estirador-spine-alivia-corregidor-dolores-1794979954098.jpg", 58],
    "Varios": ["img/productos/varios/aro-led-3-colores-25-ring-anillo-maquillaje-selfie-3-soporte-1794979875359.jpg", 48]
  };
  var hechas = [], fallas = [];
  Object.keys(M).forEach(function(nombre) {
    var url = STORE_BASE_URL + M[nombre][0] + '#vsb=50,' + M[nombre][1] + ',1';
    var r = _sb('patch', 'categorias?nombre=eq.' + encodeURIComponent(nombre), { imagen_url: url }, 'return=minimal');
    (r.code >= 200 && r.code < 300 ? hechas : fallas).push(nombre);
  });
  _catalogoInvalidar();
  var txt = 'Fotos enteras en ' + hechas.length + ' categorías' + (fallas.length ? ' | FALLARON: ' + fallas.join(', ') : '');
  Logger.log(txt);
  return txt;
}

// ─── PAPELERA DE PRODUCTOS ───────────────────────────────────
// Un producto (o una variante) borrado desde el CRM queda 3 días en la papelera con todos sus datos y se
// puede restaurar. Mientras tanto no aparece en la tienda y sus fotos no se tocan. Al vencer, sus fotos
// pasan a la papelera de fotos (que las borra a los 5 minutos si nadie más las usa).
var PAPELERA_PROD_HOJA = 'papelera-productos';
var PAPELERA_PROD_DIAS = 3;
var PAPELERA_PROD_MS = PAPELERA_PROD_DIAS * 24 * 60 * 60 * 1000;

function _papeleraProdLeer() {
  return _sbR(_sb('get', 'crm_filas?select=id,valores&hoja=eq.' + PAPELERA_PROD_HOJA + '&order=orden'), 'Papelera') || [];
}
function _papeleraProdFotos(d) {
  var va = d.variante || {};
  return (va.imagenes || []).concat(va.imagen_url ? [va.imagen_url] : []).concat((d.producto && d.producto.imagenes) || []);
}
// Vuelve a crear una fila borrada. Primero con su mismo id; si la base no deja elegirlo, con uno nuevo.
function _sbReinsertar(tabla, fila) {
  var r = _sb('post', tabla, [fila], 'return=representation');
  if (r.code < 200 || r.code >= 300) {
    var sinId = {};
    for (var k in fila) if (k !== 'id') sinId[k] = fila[k];
    r = _sb('post', tabla, [sinId], 'return=representation');
  }
  return _sbR(r, 'Restaurar')[0];
}
function _papeleraProdRestaurar(d) {
  var va = d.variante, pr = d.producto;
  if (!va) throw 'La papelera no tiene los datos de ese producto';
  // Si se había borrado la categoría entera, primero vuelve la categoría (con su foto y su orden)
  if (d.porCategoria && d.categoria && !_sbR(_sb('get', 'categorias?select=nombre&nombre=eq.' + encodeURIComponent(d.categoria)), 'Restaurar').length)
    _sbReinsertar('categorias', d.categoriaFila || { nombre: d.categoria, orden: 999, visible: true });
  // El producto puede seguir existiendo (se había borrado solo una variante) o haberse vuelto a crear
  var prodId = null;
  var porId = _sbR(_sb('get', 'productos?select=id&id=eq.' + Number(va.producto_id)), 'Restaurar');
  if (porId.length) prodId = porId[0].id;
  if (!prodId) {
    var porNombre = _sbR(_sb('get', 'productos?select=id&categoria=eq.' + encodeURIComponent(d.categoria) +
      '&nombre=eq.' + encodeURIComponent(d.nombre)), 'Restaurar');
    if (porNombre.length) prodId = porNombre[0].id;
  }
  if (!prodId) {
    if (!pr) throw 'La papelera no tiene los datos de ese producto';
    prodId = _sbReinsertar('productos', pr).id;
  }
  var copia = {};
  for (var k in va) copia[k] = va[k];
  copia.producto_id = prodId;
  _sbReinsertar('variantes', copia);
}
// Saca de la papelera lo que ya pasó los 3 días. Corre al abrir la papelera en el CRM y con la copia diaria.
function purgarProductosPapelera() {
  var limite = new Date().getTime() - PAPELERA_PROD_MS;
  var vencidas = _papeleraProdLeer().filter(function(f) { return f.valores && Number(f.valores.borrado) <= limite; }).slice(0, 30);
  vencidas.forEach(function(f) {
    var d = f.valores, va = d.variante || {};
    try { _papeleraAnotar(_papeleraProdFotos(d), [], { categoria: d.categoria, nombre: d.nombre, vid: va.id }); } catch (e) { _registrarError('papelera_productos', e); }
    _papeleraBorrarFilas([f.id]);
  });
  return { vencidas: vencidas.length };
}

// ─── PAPELERA DE FOTOS ───────────────────────────────────────
// Una foto quitada de un producto o de una variante queda 5 minutos en la papelera (el CRM la
// muestra con "Recuperar"). Pasado ese tiempo, si ningún producto, variante, descripción ni
// categoría la usa, se borra del repo para siempre. La limpieza corre sola cada 5 minutos
// (instalarPapeleraFotos, una vez desde el editor) y también al abrir una ficha en el CRM.
var PAPELERA_HOJA = 'papelera-fotos';
var PAPELERA_MS = 5 * 60 * 1000;
var PAPELERA_RUTA = /^img\/productos\/[A-Za-z0-9._\-\/]+\.(jpe?g|png|webp|gif|avif)$/i;

function _fotoBase(u) { return String(u || '').split('#')[0].split('?')[0].trim(); }
// Solo se borran archivos de img/productos de la propia tienda
function _rutaRepo(u) {
  var b = _fotoBase(u);
  if (b.indexOf(STORE_BASE_URL) !== 0) return '';
  var r = b.slice(STORE_BASE_URL.length);
  return (PAPELERA_RUTA.test(r) && r.indexOf('..') < 0) ? r : '';
}
function _papeleraLeer() {
  return _sbR(_sb('get', 'crm_filas?select=id,valores&hoja=eq.' + PAPELERA_HOJA + '&order=orden'), 'Papelera') || [];
}
function _papeleraBorrarFilas(ids) {
  if (ids.length) _sbR(_sb('delete', 'crm_filas?id=in.(' + ids.join(',') + ')', undefined, 'return=minimal'), 'Papelera');
}
// Anota las fotos que se quitaron y saca de la papelera las que volvieron a usarse
function _papeleraAnotar(antes, despues, dato) {
  var ahora = (despues || []).map(_fotoBase), quitadas = [], vistas = {};
  (antes || []).forEach(function(u) {
    var b = _fotoBase(u);
    if (ahora.indexOf(b) < 0 && _rutaRepo(b) && !vistas[b]) { vistas[b] = 1; quitadas.push({ base: b, original: String(u) }); }
  });
  var filas = _papeleraLeer();
  _papeleraBorrarFilas(filas.filter(function(f) {
    var b = f.valores && f.valores.url;
    return ahora.indexOf(b) >= 0 || vistas[b];
  }).map(function(f) { return f.id; }));
  if (!quitadas.length) return;
  var t = new Date().getTime();
  _sbR(_sb('post', 'crm_filas', quitadas.map(function(q) {
    return { hoja: PAPELERA_HOJA, orden: t, valores: { url: q.base, original: q.original, quitada: t,
      categoria: dato.categoria, nombre: dato.nombre, vid: dato.vid || null } };
  }), 'return=minimal'), 'Papelera');
}
// Todas las fotos que la tienda usa hoy (ante cualquier duda, se considera en uso)
function _fotosEnUso() {
  var uso = {};
  var marcar = function(u) { var b = _fotoBase(u); if (b) uso[b] = 1; };
  var enTexto = /https:\/\/virtualshopbaires\.com\.ar\/img\/[^\s"'<>)]+/g;
  for (var desde = 0; ; desde += 1000) {
    var pag = _sbR(_sb('get', 'productos?select=descripcion,imagenes,variantes(imagen_url,imagenes)&offset=' + desde + '&limit=1000'), 'Fotos en uso');
    pag.forEach(function(p) {
      (p.imagenes || []).forEach(marcar);
      (String(p.descripcion || '').match(enTexto) || []).forEach(marcar);
      (p.variantes || []).forEach(function(v) { marcar(v.imagen_url); (v.imagenes || []).forEach(marcar); });
    });
    if (pag.length < 1000) break;
  }
  (_sbR(_sb('get', 'categorias?select=imagen_url'), 'Fotos en uso') || []).forEach(function(c) { marcar(c.imagen_url); });
  return uso;
}
function purgarFotosPapelera() {
  var lock = LockService.getScriptLock();
  if (!lock.tryLock(2000)) return { borradas: 0, ocupado: true };
  try {
    var limite = new Date().getTime() - PAPELERA_MS;
    var vencidas = _papeleraLeer().filter(function(f) { return f.valores && Number(f.valores.quitada) <= limite; }).slice(0, 15);
    if (!vencidas.length) return { borradas: 0 };
    var enUso = _fotosEnUso(), hechas = [], borradas = 0;
    vencidas.forEach(function(f) {
      var ruta = _rutaRepo(f.valores.url);
      if (ruta && !enUso[_fotoBase(f.valores.url)] && GH_TOKEN) {
        var path = 'contents/' + encPath(ruta);
        var g = ghApi('get', path + '?ref=' + GH_BRANCH);
        if (g.code === 200 && g.json && g.json.sha) {
          var d = ghApi('delete', path, { message: 'Foto borrada (papelera): ' + ruta.split('/').pop(), sha: g.json.sha, branch: GH_BRANCH });
          if (d.code < 200 || d.code >= 300) return;   // se reintenta en la próxima pasada
          borradas++;
        } else if (g.code !== 404) return;
      }
      hechas.push(f.id);
    });
    _papeleraBorrarFilas(hechas);
    return { borradas: borradas };
  } finally { lock.releaseLock(); }
}
// Ejecutar UNA vez a mano desde el editor de Apps Script: limpia la papelera cada 5 minutos.
function instalarPapeleraFotos() {
  ScriptApp.getProjectTriggers().forEach(function(t) {
    if (t.getHandlerFunction() === 'purgarFotosPapelera') ScriptApp.deleteTrigger(t);
  });
  ScriptApp.newTrigger('purgarFotosPapelera').timeBased().everyMinutes(5).create();
  return 'Papelera de fotos instalada: se limpia cada 5 minutos';
}

// ─── RANKING DE PRODUCTOS (más vendidos y con más interés, arriba) ────
// Puntaje = unidades vendidas (últimos 180 días) × 10 + carritos × 3 + favoritos × 2 + vistas × 1
// + unidades vendidas en Mercado Libre (productos.ventas_ml, se carga desde los Excels de ML).
// (interacciones de los últimos 60 días). Ordena "productos.orden" en Supabase: la tienda
// ya lista por ese orden, así que vale para "Todos" y para cada categoría.
// Pública pero inofensiva: solo recalcula, y como mucho una vez por hora.
var RANK_PESOS = { venta: 10, carrito: 3, favorito: 2, vista: 1, ml: 1 };
var RANK_DIAS_VENTAS = 180, RANK_DIAS_INTERES = 60;

function _rankFecha(s) {
  var d = (s instanceof Date) ? s : new Date(String(s || '').replace(' ', 'T'));
  return isNaN(d) ? null : d;
}
function _rankEsPrueba(o) {
  return /borrar|prueba|test\b|@test\./i.test([o.nombre, o.apellido, o.email, o.observaciones, o.cliente].join(' '));
}
// Unidades vendidas por nombre normalizado. Los nombres más largos se buscan primero,
// así "Silla X4 Azul" no suma también a "Silla".
function _rankVentas(pedidos, nombres, desde) {
  var orden = nombres.slice().sort(function(a, b) { return b.length - a.length; });
  var ventas = {};
  pedidos.forEach(function(o) {
    // Solo ventas de verdad: sin Pendientes (sin pagar; vacío = Pendiente), Cancelados ni Eliminados (v38)
    var est = String(o.estado || '').trim().toLowerCase();
    if (!est || /pendiente|cancel|elimin/.test(est) || _rankEsPrueba(o)) return;
    var f = _rankFecha(o.timestamp || o.fecha);
    if (f && f < desde) return;
    var txt = ' ' + _normKey(o.productos || o.detalle || o.producto || '') + ' ';
    orden.forEach(function(n) {
      if (!n) return;
      var re = new RegExp(' (\\d{1,3})x ' + n.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '(?= )', 'g');
      txt = txt.replace(re, function(_, q) { ventas[n] = (ventas[n] || 0) + Number(q); return ' '; });
    });
  });
  return ventas;
}
function _rankPuntajes(prods, ventas, interacciones) {
  var porNombre = {};
  prods.forEach(function(p) { var k = _normKey(p.nombre); (porNombre[k] = porNombre[k] || []).push(p); });
  var pts = {};
  prods.forEach(function(p) { pts[p.id] = (ventas[_normKey(p.nombre)] || 0) * RANK_PESOS.venta + (Number(p.ventas_ml) || 0) * RANK_PESOS.ml; });
  (interacciones || []).forEach(function(i) {
    var lista = porNombre[_normKey(i.nombre)];
    if (!lista) return;
    var p = lista.length > 1 ? (lista.filter(function(x) { return _normKey(x.categoria) === _normKey(i.categoria); })[0] || lista[0]) : lista[0];
    pts[p.id] += RANK_PESOS[i.tipo] || 0;
  });
  return pts;
}
// Nuevo orden: mayor puntaje primero; empates (y sin datos) mantienen el orden que tenían
function _rankOrden(prods, pts) {
  return prods.slice().sort(function(a, b) {
    return (pts[b.id] - pts[a.id]) || (Number(a.orden) - Number(b.orden)) || (a.id - b.id);
  });
}

function actualizarRanking(p) {
  var cache = CacheService.getScriptCache();
  if (cache.get('ranking_hecho')) return { ok: true, omitido: 'Ya se actualizó en la última hora' };
  if (!_productosEnSupabase() || !SB_KEY) return { ok: false, error: 'El ranking necesita los productos en Supabase' };
  var lock = LockService.getScriptLock();
  if (!lock.tryLock(5000)) return { ok: true, omitido: 'Ya se está actualizando' };
  try {
    var prods = [];
    for (var desde = 0; ; desde += 1000) {
      var pag = _sbR(_sb('get', 'productos?select=id,categoria,nombre,orden,ventas_ml&order=orden,id&offset=' + desde + '&limit=1000'), 'Productos');
      prods = prods.concat(pag);
      if (pag.length < 1000) break;
    }
    var ahora = Date.now();
    var nombres = prods.map(function(x) { return _normKey(x.nombre); });
    var pedRank = extPedidosListar({ todos: 1 });
    if (!Array.isArray(pedRank)) throw new Error(pedRank && pedRank.error || 'No se pudieron leer los pedidos');   // no armar el ranking sin ventas
    var ventas = _rankVentas(pedRank, nombres, new Date(ahora - RANK_DIAS_VENTAS * 86400000));

    var interacciones = [], desdeI = new Date(ahora - RANK_DIAS_INTERES * 86400000).toISOString();
    for (var o = 0; o < 50000; o += 1000) {
      var r = _sb('get', 'interacciones?select=categoria,nombre,tipo&creado=gte.' + encodeURIComponent(desdeI) + '&order=id&offset=' + o + '&limit=1000');
      if (r.code !== 200 || !Array.isArray(r.json)) break;     // si la tabla todavía no existe, sigue solo con ventas
      interacciones = interacciones.concat(r.json);
      if (r.json.length < 1000) break;
    }
    var pts = _rankPuntajes(prods, ventas, interacciones);
    var nuevo = _rankOrden(prods, pts);
    var cambios = [];
    nuevo.forEach(function(x, i) { if (Number(x.orden) !== i) cambios.push({ id: x.id, categoria: x.categoria, nombre: x.nombre, orden: i }); });
    // Un PATCH por producto (el id es identidad: no se puede "upsertear"), de a 50 en paralelo
    var hdr = { apikey: SB_KEY, Prefer: 'return=minimal' };
    if (/^eyJ/.test(SB_KEY)) hdr.Authorization = 'Bearer ' + SB_KEY;
    for (var c = 0; c < cambios.length; c += 50) {
      var reqs = cambios.slice(c, c + 50).map(function(x) {
        return { url: SB_URL + '/rest/v1/productos?id=eq.' + x.id, method: 'patch', headers: hdr,
                 contentType: 'application/json', payload: JSON.stringify({ orden: x.orden }), muteHttpExceptions: true };
      });
      UrlFetchApp.fetchAll(reqs).forEach(function(r) {
        if (r.getResponseCode() >= 300) throw 'Orden (' + r.getResponseCode() + '): ' + r.getContentText().slice(0, 200);
      });
    }
    // Interacciones viejas: ya no suman, se borran para que la tabla no crezca
    _sb('delete', 'interacciones?creado=lt.' + encodeURIComponent(new Date(ahora - 180 * 86400000).toISOString()), undefined, 'return=minimal');

    cache.put('ranking_hecho', '1', 3600);
    _catalogoInvalidar();
    var top = nuevo.filter(function(x) { return pts[x.id] > 0; }).slice(0, 10).map(function(x) { return x.nombre + ' (' + pts[x.id] + ')'; });
    return { ok: true, productos: prods.length, conPuntaje: nuevo.filter(function(x) { return pts[x.id] > 0; }).length,
             interacciones: interacciones.length, movidos: cambios.length, top: top };
  } finally { lock.releaseLock(); }
}

// Copia TODOS los productos de la planilla a Supabase. Ejecutar a mano desde el editor
// (elegir migrarProductosASupabase → Ejecutar). Se puede repetir: reemplaza lo que haya.
function migrarProductosASupabase() {
  // Una vez que los productos viven en Supabase, la planilla queda vieja: no se copia encima.
  if (_productosEnSupabase()) throw 'Los productos ya se editan en Supabase: no se vuelven a copiar desde la planilla.';
  // Supabase ya tiene productos (unificados, con SKU): copiar encima los borraría.
  var hay = _sb('get', 'productos?limit=1&select=id');
  if (hay.code === 200 && hay.json && hay.json.length) throw 'Supabase ya tiene los productos cargados: no se copia encima desde la planilla.';
  var lock = LockService.getScriptLock(); lock.waitLock(30000);
  try {
    var cat = _catalogoArmar();                       // pestañas listadas en "Categorias"
    var permitidas = {}; cat.categorias.forEach(function(c, i) { permitidas[c] = i; });
    var filas = extProductosListar({}).filter(function(p) { return permitidas[p._sheet] !== undefined || permitidas[p.categoria] !== undefined; });

    // Fotos de la tienda (images-manifest.json público del sitio)
    var manifest = {};
    try { manifest = JSON.parse(UrlFetchApp.fetch('https://virtualshopbaires.com.ar/images-manifest.json', { muteHttpExceptions: true }).getContentText()); } catch(e) {}
    var fotosDe = function(categoria, nombre) {
      var ck = _buscarClave(manifest, categoria); if (!ck) return [];
      var k = _buscarClave(manifest[ck], nombre); if (!k) return [];
      var v = manifest[ck][k]; return (Array.isArray(v) ? v : [v]).filter(function(u) { return /^https?:/.test(String(u)); });
    };

    // 1) Categorías (con el orden de la pestaña Categorias)
    var cats = cat.categorias.map(function(c, i) { return { nombre: c, orden: i, visible: true }; });
    _sbOk(_sb('post', 'categorias?on_conflict=nombre', cats, 'resolution=merge-duplicates,return=minimal'), 'categorías');

    // 2) Agrupar filas en productos con variantes
    var grupos = {}, orden = [];
    filas.forEach(function(p) {
      var categoria = String(p.categoria || p._sheet).trim(), nombre = String(p.nombre).trim();
      var k = categoria + '|' + nombre;
      if (!grupos[k]) { grupos[k] = { categoria: categoria, nombre: nombre, filas: [] }; orden.push(k); }
      grupos[k].filas.push(p);
    });

    // 3) Empezar de cero (borra productos y, en cascada, sus variantes)
    _sbOk(_sb('delete', 'productos?id=gt.0', undefined, 'return=minimal'), 'borrar productos');

    // 4) Productos
    var ids = {}, cuerpo = orden.map(function(k, i) {
      var g = grupos[k], f0 = g.filas[0];
      return {
        categoria: g.categoria, nombre: g.nombre,
        descripcion: (g.filas.filter(function(x) { return x.descripcion; })[0] || {}).descripcion || '',
        subcategoria: f0.subcategoria || null,
        destacado: g.filas.some(function(x) { return x.destacado; }),
        imagenes: fotosDe(g.categoria, g.nombre), orden: i
      };
    });
    for (var i = 0; i < cuerpo.length; i += 200) {
      var res = _sbOk(_sb('post', 'productos?select=id,categoria,nombre', cuerpo.slice(i, i + 200), 'return=representation'), 'productos');
      res.forEach(function(r) { ids[r.categoria + '|' + r.nombre] = r.id; });
    }

    // 5) Variantes
    var vars = [];
    orden.forEach(function(k) {
      grupos[k].filas.forEach(function(f, j) {
        var precio = _numPrecio(f.precio) || 0, desc = _numPrecio(f.descuento);
        vars.push({
          producto_id: ids[k], color: String(f.color || f.marca || '').trim(), talle: String(f.talle || '').trim(),
          precio: precio, precio_descuento: (desc && desc > 0) ? desc : null, stock: !!f.stock,
          sku_costo: f.sku ? String(f.sku) : null, imagen_url: f.imagen || null, orden: j
        });
      });
    });
    for (var v = 0; v < vars.length; v += 300)
      _sbOk(_sb('post', 'variantes', vars.slice(v, v + 300), 'return=minimal'), 'variantes');

    var resumen = 'Listo: ' + cats.length + ' categorías, ' + orden.length + ' productos, ' + vars.length + ' variantes copiados a Supabase.';
    Logger.log(resumen);
    return resumen;
  } finally { lock.releaseLock(); }
}

function catalogoPublico() {
  if (_productosEnSupabase()) {   // mismo formato de siempre, armado desde Supabase
    var d = _sbLeerCatalogo();
    var cols = ['producto','precio','stock','color','talle/medida','descripcion','destacado','subcategoria','','','imagen_url','descuento'].map(function(l) { return { label: l }; });
    var hojas = {};
    d.categorias.forEach(function(c) { hojas[c] = { cols: cols, rows: [] }; });
    var cel = function(x) { return (x === null || x === undefined || x === '') ? null : { v: x }; };
    d.productos.forEach(function(p) {
      if (!hojas[p.categoria]) return;
      (p.variantes || []).sort(function(a, b) { return a.orden - b.orden; }).forEach(function(v) {
        hojas[p.categoria].rows.push({ c: [cel(p.nombre), cel(Number(v.precio)), { v: !!v.stock }, cel(v.color), cel(v.talle), cel(p.descripcion),
          { v: !!p.destacado }, cel(p.subcategoria), null, null, cel(v.imagen_url), cel(v.precio_descuento === null ? null : Number(v.precio_descuento))] });
      });
    });
    return { ok: true, generado: new Date().toISOString(), fuente: 'supabase', categorias: d.categorias, hojas: hojas };
  }
  var cache = CacheService.getScriptCache();
  try {
    var meta = cache.get('catalogo_meta');
    if (meta) {
      var n = parseInt(meta, 10), claves = [];
      for (var i = 0; i < n; i++) claves.push('catalogo_' + i);
      var partes = cache.getAll(claves);
      if (claves.every(function(k) { return partes[k] !== undefined && partes[k] !== null; }))
        return JSON.parse(claves.map(function(k) { return partes[k]; }).join(''));
    }
  } catch(e) {}
  var data = _catalogoArmar();
  try {
    var txt = JSON.stringify(data), TROZO = 90000, put = {}, cant = Math.ceil(txt.length / TROZO);
    for (var j = 0; j < cant; j++) put['catalogo_' + j] = txt.substr(j * TROZO, TROZO);
    cache.putAll(put, CATALOGO_CACHE_SEG);
    cache.put('catalogo_meta', String(cant), CATALOGO_CACHE_SEG);
  } catch(e) {}
  return data;
}

function extProductosListar(p) {
  var filtCat = String(p.categoria||'').trim();
  var ssP = ss();
  var result = [];

  // Descubrir tabs de categorías dinámicamente (excluye tabs del sistema)
  var tabNames = ssP.getSheets()
    .map(function(sh) { return sh.getName(); })
    .filter(function(n) { return SYSTEM_TABS.indexOf(n) < 0; });

  tabNames.forEach(function(tabName) {
    var catKey = tabName.trim();
    if (filtCat && filtCat !== catKey) return;
    var sh = ssP.getSheetByName(tabName);
    if (!sh || sh.getLastRow() < 2) return;
    var data = sh.getDataRange().getValues();
    var disp = sh.getDataRange().getDisplayValues();
    var idx  = _headerIdx(data[0]);

    for (var r = 1; r < data.length; r++) {
      var nombre = String(data[r][0]||'').trim();
      if (!nombre) continue;

      var precio    = data[r][1];
      var stockRaw  = data[r][2];
      var colD      = String(data[r][3]||'').trim();
      var colE      = String(data[r][4]||'').trim();

      // Detectar si col D es Color o Marca
      var hD = String(data[0][3]||'').trim().toLowerCase();
      var color = (hD === 'color') ? colD : '';
      var marca = (hD === 'marca') ? colD : '';

      // Talle (col E si hay talle/medida, sino es descripcion)
      var hE = String(data[0][4]||'').trim().toLowerCase();
      var talle       = (hE.indexOf('talle') >= 0) ? colE : '';
      var colDescIdx  = (hE.indexOf('talle') >= 0) ? 5 : 4;
      var descripcion = String(data[r][colDescIdx]||'').trim();

      // Destacado y descuento: buscar por header
      var destacado = false, descuento = '';
      if (idx['destacado'] !== undefined) destacado = esVerdadero(data[r][idx['destacado']]);
      if (idx['descuento'] !== undefined) descuento = data[r][idx['descuento']];

      // Subcategorías
      var subcategoria = '';
      if (idx['subcategorias'] !== undefined) subcategoria = String(data[r][idx['subcategorias']]||'').trim();

      // Display value: Sheets guarda SKUs como "4.6" como fecha
      var sku = '';
      if (idx['sku_costo'] !== undefined) sku = String(disp[r][idx['sku_costo']]||'').trim();
      else if (idx['sku'] !== undefined) sku = String(disp[r][idx['sku']]||'').trim();

      result.push({
        _sheet:      tabName,
        _row:        r + 1,
        categoria:   catKey,
        nombre:      nombre,
        precio:      precio,
        stock:       esVerdadero(stockRaw),
        color:       color,
        marca:       marca,
        talle:       talle,
        descripcion: descripcion,
        destacado:   destacado,
        descuento:   descuento,
        subcategoria:subcategoria,
        sku:         sku,
        imagen:      idx['imagen_url'] !== undefined ? String(data[r][idx['imagen_url']]||'').trim() : ''
      });
    }
  });
  return result;
}

function extProductoActualizar(p) {
  var sheetName = String(p.sheet||'').trim();
  var row       = parseInt(p.row, 10);
  var campo     = String(p.campo||'').trim().toLowerCase();
  var valor     = p.valor;

  if (!sheetName || !row || !campo)
    return { ok:false, error:'Faltan parámetros (sheet, row, campo)' };

  var sh  = ss().getSheetByName(sheetName);
  if (!sh) return { ok:false, error:'Hoja no encontrada: ' + sheetName };

  var headers = sh.getRange(1, 1, 1, sh.getLastColumn()).getValues()[0];
  var colIdx  = -1;
  for (var i = 0; i < headers.length; i++) {
    if (String(headers[i]||'').trim().toLowerCase() === campo) { colIdx = i + 1; break; }
  }
  if (colIdx < 0) return { ok:false, error:'Campo no encontrado: ' + campo };

  if (campo === 'precio' || campo === 'descuento') {
    valor = Number(String(valor).replace(/[^\d.,]/g,'').replace(',','.')) || 0;
  } else if (campo === 'stock' || campo === 'destacado') {
    valor = (valor === true || valor === 'true');
  }

  var celda = sh.getRange(row, colIdx);
  if (campo === 'sku_costo' || campo === 'sku') {
    celda.setNumberFormat('@');
    valor = String(valor == null ? '' : valor).trim();
  }
  celda.setValue(valor);
  return { ok:true };
}

// Convierte una fila en N variantes: la fila original queda como la primera
// y debajo se insertan copias con su color e imagen propios.
function extVariantesSet(p) {
  var sheetName = String(p.sheet||'').trim();
  var row = parseInt(p.row, 10);
  var vars;
  try { vars = JSON.parse(p.variantes || '[]'); } catch(e) { return { ok:false, error:'variantes inválidas' }; }
  if (!sheetName || !row || !vars.length) return { ok:false, error:'Faltan parámetros (sheet, row, variantes)' };

  var lock = LockService.getScriptLock();
  lock.waitLock(30000);
  try {
    var sh = ss().getSheetByName(sheetName);
    if (!sh) return { ok:false, error:'Hoja no encontrada: ' + sheetName };
    var lastCol = sh.getLastColumn();
    var headers = sh.getRange(1, 1, 1, lastCol).getValues()[0];
    var idx = _headerIdx(headers);
    var cColor = idx['color'], cImg = idx['imagen_url'], cNombre = 0;
    if (cColor === undefined) return { ok:false, error:'La hoja no tiene columna Color' };

    var nombre = String(sh.getRange(row, cNombre + 1).getValue()).trim();
    if (p.nombre && String(p.nombre).trim() !== nombre)
      return { ok:false, error:'La fila ' + row + ' no coincide con "' + p.nombre + '"' };

    var setVar = function(r, v) {
      sh.getRange(r, cColor + 1).setValue(String(v.color || '').trim());
      if (cImg !== undefined && v.img) sh.getRange(r, cImg + 1).setValue(String(v.img));
    };

    setVar(row, vars[0]);
    if (vars.length > 1) {
      sh.insertRowsAfter(row, vars.length - 1);
      var base = sh.getRange(row, 1, 1, lastCol);
      for (var i = 1; i < vars.length; i++) {
        base.copyTo(sh.getRange(row + i, 1, 1, lastCol));
        setVar(row + i, vars[i]);
      }
    }
    return { ok:true, filas: vars.length };
  } finally {
    lock.releaseLock();
  }
}

function extProductoAgregar(p) {
  var sheetName = String(p.sheet||p.categoria||'').trim();
  if (!sheetName || !p.nombre) return { ok:false, error:'Faltan nombre o categoría' };
  var sh = ss().getSheetByName(sheetName);
  if (!sh) return { ok:false, error:'Categoría no encontrada: ' + sheetName };
  var headers = sh.getRange(1, 1, 1, Math.max(sh.getLastColumn(),1)).getValues()[0];
  var row = headers.map(function(h) {
    var hk = String(h||'').trim().toLowerCase();
    if (hk === 'nombre')                       return String(p.nombre||'').trim();
    if (hk === 'precio')                       return Number(String(p.precio||0).replace(/[^\d.]/g,''))||0;
    if (hk === 'stock')                        return Number(String(p.stock||1).replace(/[^\d.]/g,''))||0;
    if (hk === 'color')                        return String(p.color||'').trim();
    if (hk === 'marca')                        return String(p.marca||p.color||'').trim();
    if (hk.indexOf('talle') >= 0 || hk.indexOf('medida') >= 0) return String(p.talle||'').trim();
    if (hk.indexOf('descripci') >= 0)          return String(p.descripcion||'').trim();
    if (hk === 'destacado')                    return false;
    if (hk === 'descuento')                    return 0;
    if (hk.indexOf('subcategor') >= 0)         return String(p.subcategoria||'').trim();
    return '';
  });
  sh.appendRow(row);
  return { ok:true, row: sh.getLastRow() };
}

function extProductoEliminar(p) {
  var sheetName = String(p.sheet||'').trim();
  var row = parseInt(p.row, 10);
  if (!sheetName || !row) return { ok:false, error:'Faltan parámetros' };
  var sh = ss().getSheetByName(sheetName);
  if (!sh) return { ok:false, error:'Hoja no encontrada: ' + sheetName };
  if (row < 2 || row > sh.getLastRow()) return { ok:false, error:'Fila fuera de rango' };
  // Confirmar que la fila sigue siendo ese producto (si alguien agregó o borró filas, la posición cambia)
  if (p.nombre && String(sh.getRange(row, 1).getValue()).trim() !== String(p.nombre).trim())
    return { ok:false, error:'La lista cambió desde que la abriste. Tocá actualizar y volvé a intentar.' };
  sh.deleteRow(row);
  return { ok:true };
}

function extCategoriaAgregar(p) {
  var nombre = String(p.nombre||'').trim();
  if (!nombre) return { ok:false, error:'Falta el nombre' };
  var ssP = ss();
  if (ssP.getSheetByName(nombre)) return { ok:false, error:'Ya existe esa categoría' };
  var sh = ssP.insertSheet(nombre);
  sh.appendRow(['Nombre','Precio','Stock','Marca','Descripcion','Destacado']);
  sh.getRange(1,1,1,6).setFontWeight('bold');
  sh.setFrozenRows(1);
  return { ok:true };
}

function extCategoriaEliminar(p) {
  var nombre = String(p.nombre||'').trim();
  if (!nombre) return { ok:false, error:'Falta el nombre' };
  var ssP = ss();
  var sh = ssP.getSheetByName(nombre);
  if (!sh) return { ok:false, error:'Hoja no encontrada' };
  // Con la planilla (modo viejo) no hay papelera: solo se borra una categoría vacía
  if (sh.getLastRow() > 1) return { ok:false, error:'La categoría todavía tiene productos: eliminalos primero (van a la papelera).' };
  ssP.deleteSheet(sh);
  return { ok:true };
}

// ─── Columnas de "Pedidos externos" ──────────────────────────
// La pestaña puede tener encabezados del sistema viejo ("Fecha", "N° Pedido", "Estado pedido"…)
// o los del CRM ("timestamp", "orderNumber", "estado"…). Se busca cada campo por sus alias.
var PED_ALIAS = {
  timestamp:     ['timestamp', 'fecha'],
  orderNumber:   ['ordernumber', 'npedido', 'nropedido'],
  nombre:        ['nombre'],
  apellido:      ['apellido'],
  email:         ['email'],
  telefono:      ['telefono'],
  dni:           ['dni', 'dnicuit'],
  metodoEntrega: ['metodoentrega'],
  metodoPago:    ['metodopago'],
  provincia:     ['provincia'],
  localidad:     ['localidad'],
  calle:         ['calle'],
  numeroCalle:   ['numerocalle', 'numero'],
  piso:          ['piso', 'pisodpto'],
  cp:            ['cp'],
  productos:     ['productos'],
  subtotal:      ['subtotal'],
  descuento:     ['descuento'],
  total:         ['total'],
  observaciones: ['observaciones'],
  estado:        ['estado', 'estadopedido'],
  utm:           ['utm'],
  conocio:       ['conocio', 'comonosconocio'],
  seguimiento:   ['seguimiento', 'numeroseguimiento', 'nseguimiento', 'tracking'],
  canceladoEl:   ['canceladoel']
};
function _normH(h) { return _normKey(h).replace(/\s+/g, ''); }
// Devuelve { campo: índice de columna (0-based) } según los encabezados reales de la pestaña.
function _mapaPedidos(headers) {
  var hs = headers.map(_normH), idx = {};
  Object.keys(PED_ALIAS).forEach(function(k) {
    var al = PED_ALIAS[k];
    for (var i = 0; i < al.length; i++) { var j = hs.indexOf(al[i]); if (j >= 0) { idx[k] = j; break; } }
  });
  return idx;
}

var PEDIDOS_POR_PAGINA = 300;
// Envío de un pedido de Mercado Pago: la columna Envío (pedidos desde v38) o, en los viejos, la zona que figura
// en el detalle («…, Envío GBA 1») con la tabla de zonas actual. Sin envío o zona desconocida: 0.
function _envioPedidoMP(guardado, detalle) {
  var n = _numPrecio(guardado);
  if (n !== null && n >= 0 && String(guardado) !== '') return n;
  var m = /(?:^|,\s*)Envío\s+(.+?)\s*$/.exec(String(detalle || ''));
  if (!m) return 0;
  var z = Object.keys(ZONAS_ENVIO_SRV).filter(function(k) { return ZONAS_ENVIO_SRV[k].nombre === m[1]; })[0];
  return z ? ZONAS_ENVIO_SRV[z].precio : 0;
}
// Reembolsos parciales de MP anotados en las notas («reembolso parcial MP <pago> $<devuelto>»). MP informa el
// total devuelto de cada pago (acumulado): se toma el mayor de cada pago y se suman los pagos.
function _reembolsoParcialDeNotas(notas) {
  var porPago = {}, re = /reembolso parcial MP (\d+) \$([\d.]+)/g, m;
  while ((m = re.exec(String(notas || '')))) porPago[m[1]] = Math.max(porPago[m[1]] || 0, Number(m[2]) || 0);
  return Object.keys(porPago).reduce(function(t, k) { return t + porPago[k]; }, 0);
}

function extPedidosListar(p) {
  try {
    var ssO  = ss();
    var sh   = ssO.getSheetByName('Pedidos externos') || ssO.getSheetByName('Pedidos Externos');
    // Sin pedidos web igual se listan los de Mercado Pago (antes la lista salía vacía)
    var data = sh ? sh.getDataRange().getValues() : [];
    if (!data.length) data = [[]];

    var headers = data[0].map(function(h) { return String(h||'').trim(); });
    var mapa    = _mapaPedidos(headers);
    var fmtV    = function(v) { return (v instanceof Date) ? Utilities.formatDate(v, 'GMT-3', 'yyyy-MM-dd HH:mm') : v; };
    var result  = [];
    var borraSolos = _canceladosActivo();   // con el borrado automático activado, cada cancelado dice qué día se borra
    for (var r = 1; r < data.length; r++) {
      if (!data[r][0]) continue;
      var obj = { _row: r + 1, fuente: 'web' };
      headers.forEach(function(h, i) { obj[h] = fmtV(data[r][i]); });
      // nombres estándar (timestamp, orderNumber, estado…) sin importar el encabezado real
      Object.keys(mapa).forEach(function(k) { obj[k] = fmtV(data[r][mapa[k]]); });
      if (borraSolos && /^cancelado$/i.test(String(obj.estado || '').trim()) && mapa.canceladoEl !== undefined) obj.seBorraEl = _seBorraEl(data[r][mapa.canceladoEl]);
      result.push(obj);
    }

    // Pedidos viejos sin dirección: se usa la de la ficha del cliente (por email o teléfono), si tiene
    var fichas = null;
    var deFicha = function(email, tel) {
      if (!fichas) {
        fichas = { email: {}, tel: {} };
        var shC = ssO.getSheetByName('Clientes');
        if (shC && shC.getLastRow() >= 2) {
          var cc = TABS['Clientes'].map(function(c) { return c.k; }), dc = shC.getDataRange().getValues();
          for (var q = 1; q < dc.length; q++) {
            var f = {}; cc.forEach(function(k, i) { f[k] = dc[q][i]; });
            if (!String(f.direccion || '').trim()) continue;
            if (f.email) fichas.email[String(f.email).trim().toLowerCase()] = f;
            var tq = String(f.telefono || '').replace(/\D/g, '').slice(-8);
            if (tq.length === 8) fichas.tel[tq] = f;
          }
        }
      }
      var t8 = String(tel || '').replace(/\D/g, '').slice(-8);
      return fichas.email[String(email || '').trim().toLowerCase()] || (t8.length === 8 ? fichas.tel[t8] : null) || null;
    };

    // Pedidos de Mercado Pago (pestaña Pedidos): mismo formato para verlos en la misma lista
    var shM = ssO.getSheetByName('Pedidos');
    if (shM && shM.getLastRow() >= 2) {
      var cols = TABS['Pedidos'].map(function(c) { return c.k; });
      var dm = shM.getDataRange().getValues();
      for (var m = 1; m < dm.length; m++) {
        var id = dm[m][cols.indexOf('id')];
        if (!id) continue;
        var notas = String(dm[m][cols.indexOf('notas')] || '');
        var f = dm[m][cols.indexOf('fecha')];
        // Sin «MercadoPago» en las notas: venta cargada a mano en el CRM (WhatsApp, local, Mercado Libre…)
        var aMano = !/MercadoPago/i.test(notas);
        result.push({
          fuente:        'mp',
          manual:        aMano,
          _mpId:         String(id),
          orderNumber:   (notas.match(/ref: ([\w\-]+)/) || [])[1] || String(id),
          timestamp:     (f instanceof Date) ? Utilities.formatDate(f, 'GMT-3', 'yyyy-MM-dd HH:mm') : String(f || ''),
          nombre:        dm[m][cols.indexOf('cliente')],
          telefono:      dm[m][cols.indexOf('telefono')],
          email:         (notas.match(/email: ([^\s·]+)/) || [])[1] || '',
          productos:     dm[m][cols.indexOf('detalle')],
          total:         dm[m][cols.indexOf('monto')],
          metodoPago:    aMano ? 'Cargado a mano' : 'mercadopago',
          estado:        dm[m][cols.indexOf('estado')] || 'Pendiente',
          observaciones: notas,
          comprobante:   dm[m][cols.indexOf('comprobante')],
          utm:           dm[m][cols.indexOf('utm')] || '',
          direccion:     dm[m][cols.indexOf('direccion')] || '',
          dni:           dm[m][cols.indexOf('dni')] || '',
          metodoEntrega: dm[m][cols.indexOf('entrega')] || '',
          obs:           dm[m][cols.indexOf('obs')] || '',
          envio:         _envioPedidoMP(dm[m][cols.indexOf('envio')], dm[m][cols.indexOf('detalle')]),
          seguimiento:   dm[m][cols.indexOf('seguimiento')] || '',
          conocio:       dm[m][cols.indexOf('conocio')] || '',
          reembolsoParcial: _reembolsoParcialDeNotas(notas),
          // Sin cobrar: «Pago en proceso», «Pago rechazado» o «Pagó $X de $Y» según lo último que informó Mercado Pago
          pagoMP:        aMano ? '' : _pagoMPDeNotas(notas, dm[m][cols.indexOf('estado')]),
          seBorraEl:     (borraSolos && String(dm[m][cols.indexOf('estado')] || '').trim() === 'Cancelado') ? _seBorraEl(dm[m][cols.indexOf('canceladoel')]) : ''
        });
        var ult = result[result.length - 1];
        if (!ult.direccion) {
          var fc = deFicha(ult.email, ult.telefono);
          if (fc) {
            ult.direccion = String(fc.direccion).trim() + ([fc.ciudad, fc.provincia].filter(function(x) { return String(x || '').trim(); }).length ? ' · ' + [fc.ciudad, fc.provincia].filter(function(x) { return String(x || '').trim(); }).join(', ') : '') + (fc.cp ? ' (CP ' + fc.cp + ')' : '');
            ult.direccionDeFicha = true;
            if (!ult.dni && fc.dni) ult.dni = fc.dni;
          }
        }
      }
    }

    // Más viejos primero (el panel los da vuelta). Sin "todos", solo los 300 más recientes.
    result.sort(function(a, b) { return String(a.timestamp || '') < String(b.timestamp || '') ? -1 : 1; });
    if (p && p.todos) return result;
    // Páginas («Cargar más» del CRM, v38): saltar = cuántos de los más nuevos ya tiene el CRM; limite = cuántos más.
    // Con paginas=1 responde { ok, rows, total, hayMas }; sin eso, la lista de siempre (los paneles viejos siguen andando).
    var limite = Math.max(1, Math.min(1000, parseInt(p && p.limite, 10) || PEDIDOS_POR_PAGINA));
    var saltar = Math.max(0, parseInt(p && p.saltar, 10) || 0);
    var fin = Math.max(0, result.length - saltar), ini = Math.max(0, fin - limite);
    var pagina = result.slice(ini, fin);
    return (p && p.paginas) ? { ok:true, rows: pagina, total: result.length, hayMas: ini > 0 } : pagina;
  } catch(ex) {
    // Un error no es «no hay ventas»: el CRM muestra el error y conserva lo que ya tenía
    _registrarError('ext_pedidos_listar', ex);
    return { ok:false, error:'No se pudieron leer los pedidos. Probá de nuevo en unos segundos.' };
  }
}

// Largo máximo de cada dato de texto que manda el cliente (mismos topes que el pedido de Mercado Pago)
var LARGOS_PEDIDO = { nombre:120, apellido:120, email:120, telefono:40, dni:20, metodoEntrega:120, metodoPago:40,
                      provincia:40, localidad:60, calle:80, numeroCalle:12, piso:20, cp:12, observaciones:300 };
function _recortarPedido(p) {
  Object.keys(LARGOS_PEDIDO).forEach(function(k) {
    if (p[k] !== undefined && p[k] !== null) p[k] = String(p[k]).slice(0, LARGOS_PEDIDO[k]);
  });
  return p;
}

function crearPedido(p) {
  try {
    var COLS = ['timestamp','orderNumber','nombre','apellido','email','telefono','dni',
                'metodoEntrega','metodoPago','provincia','localidad','calle','numeroCalle',
                'piso','cp','productos','subtotal','descuento','total','observaciones','estado','utm','conocio'];
    _recortarPedido(p);   // nadie llena la planilla con textos gigantes (auditoría v37)

    var prodsIdem = [];
    try { prodsIdem = (typeof p.productos === 'string') ? JSON.parse(p.productos) : (p.productos || []); } catch(ex) {}
    var cacheP = CacheService.getScriptCache();
    var idem   = _claveIdem('pedido', p, prodsIdem);
    var previo = cacheP.get(idem);
    if (previo) { try { return JSON.parse(previo); } catch(ex) {} }
    var abuso = _antiabuso(p, 'pedido') || _turnstileError(p);
    if (abuso) return { ok:false, error: abuso };
    // «Comprobante: <link>» solo lo escribe tiendaComprobante: en las notas del cliente se neutraliza
    p.observaciones = String(p.observaciones || '').replace(/comprobante\s*:/ig, 'Comprobante (nota del cliente) -');

    // Lock corto: dos envíos idénticos simultáneos no crean dos pedidos
    var lock = LockService.getScriptLock();
    var conLock = lock.tryLock(15000);
    if (conLock) {
      previo = cacheP.get(idem);
      if (previo) { lock.releaseLock(); try { return JSON.parse(previo); } catch(ex) {} }
    }
    try {

    var ssO = ss();
    var sh  = ssO.getSheetByName('Pedidos externos') || ssO.getSheetByName('Pedidos Externos');
    if (!sh) {
      sh = ssO.insertSheet('Pedidos externos');
      sh.appendRow(COLS);
      sh.getRange(1, 1, 1, COLS.length).setFontWeight('bold');
      sh.setFrozenRows(1);
    }

    var orderNum = 'VSB-' + new Date().getTime() + Math.floor(Math.random() * 10);
    var now = Utilities.formatDate(new Date(), 'GMT-3', 'yyyy-MM-dd HH:mm');

    // Subtotal, descuento, envío y total se recalculan con precios del servidor (igual que Mercado Pago):
    // si algún producto ya no está o no se pudo verificar el precio, el pedido NO se crea con el total del navegador.
    var productosStr = '';
    var prods = [];
    try { prods = (typeof p.productos === 'string') ? JSON.parse(p.productos) : p.productos; } catch(ex) { prods = []; }
    if (!Array.isArray(prods) || !prods.length) return { ok:false, error:'Carrito vacío' };
    var esTransf = ['transferencia','efectivo'].indexOf(String(p.metodoPago||'').toLowerCase()) >= 0;
    var conocio = _conocioPedido(p);
    if (conocio.error) return { ok:false, error: conocio.error, conocio: 'falta' };
    var cupon = _cuponWeb(p);
    if (cupon.error) return { ok:false, error: cupon.error, cupon: 'rechazado' };
    if (cupon.codigo) p.observaciones = ('Cupón ' + cupon.codigo + ' (' + cupon.pct + '%)' + (p.observaciones ? ' | ' + p.observaciones : '')).slice(0, 2000);
    var calc;
    try { calc = _calcularPedidoServidor(prods, p.envioZona, [cupon.pct], !esTransf); }   // transferencia/efectivo: precio de contado
    catch(ex) {
      _registrarError('createOrder', 'No se pudieron verificar los precios: ' + ex);
      return { ok:false, error:'No pudimos confirmar los precios en este momento. Esperá unos segundos e intentá de nuevo.' };
    }
    if (calc.noVerificados.length)
      return { ok:false, error:'Estos productos ya no están disponibles: ' + calc.noVerificados.join(', ') + '. Quitalos del carrito e intentá de nuevo.' };
    if (!calc.items.length || calc.total <= 0) return { ok:false, error:'Carrito vacío' };
    productosStr = _detalleItems(calc.items);
    p.subtotal   = calc.subtotal;
    p.descuento  = calc.descuento;
    p.total      = calc.total;

    var valorDe = function(col) {
      if (col === 'timestamp')   return now;
      if (col === 'orderNumber') return orderNum;
      if (col === 'estado')      return 'Pendiente';
      if (col === 'productos')   return productosStr;
      if (col === 'utm')         return _utmLimpio(p.utm);
      if (col === 'conocio')     return conocio.valor;
      return (p[col] !== undefined && p[col] !== null) ? p[col] : '';
    };
    // Escribir cada dato en la columna que corresponde según los encabezados reales
    // (la pestaña puede tener el formato viejo: "Fecha", "N° Pedido", "Estado pedido"…)
    var headersP = sh.getRange(1, 1, 1, Math.max(1, sh.getLastColumn())).getValues()[0];
    var mapaP = _mapaPedidos(headersP);
    var faltan = COLS.filter(function(c) { return mapaP[c] === undefined; });
    if (faltan.length) {   // columnas que la pestaña no tiene: se agregan al final
      sh.getRange(1, headersP.length + 1, 1, faltan.length).setValues([faltan]);
      faltan.forEach(function(c, i) { mapaP[c] = headersP.length + i; });
      headersP = headersP.concat(faltan);
    }
    var row = headersP.map(function() { return ''; });
    COLS.forEach(function(c) { row[mapaP[c]] = valorDe(c); });

    sh.appendRow(row);
    _stockAnotar(orderNum, calc.items);
    _clienteDesdeCompra(p);

    var res = {
      ok:          true,
      orderNumber: orderNum,
      total:       p.total || 0,
      claveComprobante: _claveComprobante(orderNum, p.email),
      bankData: {
        alias:   BANK_ALIAS,
        cbu:     BANK_CBU,
        titular: BANK_TITULAR,
        banco:   BANK_BANCO,
        cuit:    BANK_CUIT
      }
    };
    cacheP.put(idem, JSON.stringify(res), 600);

    } finally {
      if (conLock) lock.releaseLock();
    }

    avisarTelegram('🛒 Nuevo pedido: ' + orderNum +
      '\n' + (p.nombre||'') + ' ' + (p.apellido||'') +
      '\n' + (p.email||'') + ' · ' + (p.telefono||'') +
      '\nTotal: ' + _pesos(p.total) + ' · ' + (p.metodoPago||'') + ' · ' + (p.metodoEntrega||'') + _utmAviso(p.utm));
    avisarPush('🛒 Nueva venta en la web', ((p.nombre||'') + ' ' + (p.apellido||'')).trim() +
      ' · ' + _pesos(p.total) + (p.metodoPago ? ' · ' + p.metodoPago : '') + ' · Pedido ' + orderNum, 'pedidos', 'pedido_' + orderNum);

    return res;
  } catch(err) {
    _registrarError('createOrder', err);
    return { ok:false, error: String(err) };
  }
}

// ─── MERCADO PAGO: CONFIRMACIÓN AUTOMÁTICA ───────────────────
// Apps Script no expone los encabezados HTTP, así que no se puede validar la firma
// x-signature. En su lugar, cada aviso se RECONSULTA a la API de Mercado Pago con el
// MP_ACCESS_TOKEN: solo un pago real, aprobado y de esta cuenta confirma un pedido.

function _mpGet(path) {
  var r = UrlFetchApp.fetch('https://api.mercadopago.com' + path, {
    method: 'get', muteHttpExceptions: true,
    headers: { Authorization: 'Bearer ' + MP_ACCESS_TOKEN }
  });
  var j = null;
  try { j = JSON.parse(r.getContentText()); } catch(e) {}
  return { code: r.getResponseCode(), json: j };
}

// Marca como Confirmado el pedido de la pestaña Pedidos cuya nota tiene "ref: <external_reference>".
// Idempotente: si ya está confirmado o el pago ya se procesó, no hace nada.
// ─── STOCK: se descuenta solo al cobrar (DEC-VSB-029) ────────
// Al crear un pedido (web o MP) se anotan sus productos en «Stock vendido». Cuando el pedido pasa a
// pagado (Confirmado, En camino o Entregado) se descuentan las unidades de cada variante en Supabase;
// si después se cancela, se elimina o se reembolsa, se reponen. Cada pedido se descuenta y se repone
// una sola vez. Las variantes sin cantidad cargada (solo con/sin stock) no se tocan: el dueño también
// puede seguir cambiando el stock a mano desde el CRM. Al llegar a 0 la variante queda sin stock y
// deja de verse en la tienda (DEC-VSB-023).
var MP_VENCE_HORAS = 48;
var ESTADOS_COBRADOS = ['Confirmado', 'En camino', 'Entregado'];
function _fechaMP(ms) {   // formato de MP con la hora de Argentina: 2026-12-10T15:00:00.000-03:00
  return new Date(ms - 3 * 3600000).toISOString().replace('Z', '-03:00');
}
function _conLock(fn) {
  var l = LockService.getScriptLock();
  if (typeof l.hasLock === 'function' && l.hasLock()) return fn();
  l.waitLock(20000);
  try { return fn(); } finally { l.releaseLock(); }
}
function _stockActivo() { return !!SB_KEY && _productosEnSupabase(); }

function _stockAnotar(ref, items) {
  if (!ref || !items || !items.length || !_stockActivo()) return;
  try {
    agregar('Stock vendido', { ref: String(ref), estado: 'Pendiente', detalle: '',
      items: JSON.stringify(items.map(function(i) { return { c: i.categoria || '', n: i.nombre, co: i.color || '', t: i.talle || '', q: i.qty }; })) });
  } catch(ex) { _registrarError('stock_anotar', ex); }
}

// ─── API de Conversiones de Meta (Purchase desde el servidor) ───────────────────────────────
// Muchas ventas se cierran por transferencia o WhatsApp: cuando un pedido pasa a pagado (Mercado Pago
// aprobado o transferencia marcada como pagada) se manda la compra a Meta desde acá, con el MISMO
// event_id que usa la web («pedido-<ref>»), así Meta la cuenta una sola vez.
// El token va en Propiedades del script como META_CAPI_TOKEN (nunca en el código). Sin token no se manda nada.
// META_CAPI_TEST_CODE (opcional): código de «Probar eventos» del Administrador de eventos; mientras exista,
// los eventos van solo a la herramienta de prueba (no cuentan en los anuncios). Borrarlo al terminar de probar.
var META_PIXEL_ID = '1446799197056704';
var META_API_VERSION = 'v21.0';

function _sha256(t) {
  t = String(t || '').trim().toLowerCase();
  if (!t) return null;
  return Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, t, Utilities.Charset.UTF_8)
    .map(function(b) { return ('0' + (b & 0xff).toString(16)).slice(-2); }).join('');
}

// Teléfono en formato internacional sin signos (Argentina: 54 + 9 + área + número)
function _telMeta(t) {
  var d = String(t || '').replace(/\D/g, '');
  if (!d) return null;
  d = d.replace(/^0+/, '');
  if (d.indexOf('54') !== 0) d = '54' + d;
  return d.length >= 11 ? d : null;
}

// Mismo slug que js/meta-pixel.js (vsbIdProducto), tools/generar_seo.py y los feeds
function _slugMeta(s) {
  var t = String(s || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '')
    .replace(/[^a-z0-9\s]/g, '').replace(/\s+/g, ' ').trim().replace(/\s+/g, '-').replace(/-+/g, '-').replace(/^-|-$/g, '');
  if (t.length > 70) { t = t.slice(0, 70); var i = t.lastIndexOf('-'); if (i > 0) t = t.slice(0, i); }
  return t || 'producto';
}

// Arma y manda el evento. datos: { ref, valor, email, telefono, nombre, apellido, ciudad, cp, items:[{n,q,precio}] }
function _capiEnviar(datos, codigoPrueba) {
  var props = PropertiesService.getScriptProperties();
  var token = props.getProperty('META_CAPI_TOKEN');
  if (!token) return { ok:false, motivo:'sin_token' };
  var test = codigoPrueba || props.getProperty('META_CAPI_TEST_CODE') || '';
  var ud = {};
  var em = _sha256(datos.email); if (em) ud.em = [em];
  var tel = _telMeta(datos.telefono); if (tel) ud.ph = [_sha256(tel)];
  var fn = _sha256(datos.nombre); if (fn) ud.fn = [fn];
  var ln = _sha256(datos.apellido); if (ln) ud.ln = [ln];
  var ct = _sha256(String(datos.ciudad || '').replace(/\s+/g, '')); if (ct) ud.ct = [ct];
  var zp = _sha256(String(datos.cp || '').replace(/\s+/g, '')); if (zp) ud.zp = [zp];
  ud.country = [_sha256('ar')];
  ud.external_id = [_sha256(datos.email || datos.telefono || datos.ref)];
  var items = (datos.items || []).filter(function(i) { return i && i.n; });
  var ev = {
    event_name: 'Purchase',
    event_time: Math.floor(Date.now() / 1000),
    event_id: 'pedido-' + datos.ref,
    action_source: datos.canal || 'website',   // 'chat' = venta cerrada por WhatsApp y cargada a mano en el CRM
    user_data: ud,
    custom_data: {
      currency: 'ARS',
      value: Math.round(Number(datos.valor) || 0),
      content_type: 'product',
      content_ids: items.map(function(i) { return _slugMeta(i.n); }),
      contents: items.map(function(i) { var c = { id: _slugMeta(i.n), quantity: Number(i.q) || 1 }; if (i.precio) c.item_price = Number(i.precio); return c; }),
      num_items: items.reduce(function(s, i) { return s + (Number(i.q) || 1); }, 0),
      order_id: String(datos.ref)
    }
  };
  if (ev.action_source === 'website') ev.event_source_url = 'https://virtualshopbaires.com.ar/checkout.html';
  var cuerpo = { data: [ev] };
  if (test) cuerpo.test_event_code = test;
  var r = UrlFetchApp.fetch('https://graph.facebook.com/' + META_API_VERSION + '/' + META_PIXEL_ID + '/events', {
    method: 'post', contentType: 'application/json', muteHttpExceptions: true,
    headers: { Authorization: 'Bearer ' + token },
    payload: JSON.stringify(cuerpo)
  });
  var code = r.getResponseCode(), txt = r.getContentText();
  if (code !== 200) {
    _registrarError('capi', 'Meta respondió ' + code + ': ' + txt.slice(0, 300));
    return { ok:false, motivo:'meta_' + code, detalle: txt.slice(0, 300) };
  }
  return { ok:true, prueba: !!test, respuesta: txt.slice(0, 200) };
}

// Datos de un pedido para Meta, buscándolo por su referencia: transferencia (pestaña «Pedidos externos», orderNumber
// VSB-…) o Mercado Pago (pestaña «Pedidos», nota «ref: vsb-…»). Los productos salen de «Stock vendido».
function _capiDatosPedido(ref) {
  ref = String(ref || '');
  if (!ref) return null;
  var d = null, libro = ss();
  var shE = libro.getSheetByName('Pedidos externos') || libro.getSheetByName('Pedidos Externos');
  if (shE && shE.getLastRow() > 1) {
    var vE = shE.getDataRange().getValues(), m = _mapaPedidos(vE[0]);
    var cel = function(f, k) { return m[k] !== undefined ? f[m[k]] : ''; };
    for (var i = vE.length - 1; i >= 1 && m.orderNumber !== undefined; i--) {
      if (String(vE[i][m.orderNumber]) !== ref) continue;
      d = { ref: ref, valor: _numPrecio(cel(vE[i], 'total')) || 0, email: cel(vE[i], 'email'), telefono: cel(vE[i], 'telefono'),
            nombre: cel(vE[i], 'nombre'), apellido: cel(vE[i], 'apellido'), ciudad: cel(vE[i], 'localidad'), cp: cel(vE[i], 'cp') };
      break;
    }
  }
  if (!d) {
    var cols = TABS['Pedidos'].map(function(c) { return c.k; });
    var vP = hoja('Pedidos').getDataRange().getValues();
    for (var j = vP.length - 1; j >= 1; j--) {
      var notas = String(vP[j][cols.indexOf('notas')] || '');
      if (!_notaTieneRef(notas, ref)) continue;
      var partes = String(vP[j][cols.indexOf('cliente')] || '').trim().split(/\s+/);
      d = { ref: ref, valor: _numPrecio(vP[j][cols.indexOf('monto')]) || 0, telefono: vP[j][cols.indexOf('telefono')],
            email: (notas.match(/email: ([^\s·]+)/) || [])[1] || '', nombre: partes[0] || '', apellido: partes.slice(1).join(' ') };
      break;
    }
  }
  if (!d) return null;
  try {
    var shS = libro.getSheetByName('Stock vendido');
    if (shS) {
      var cS = TABS['Stock vendido'].map(function(c) { return c.k; }), vS = shS.getDataRange().getValues();
      for (var k = vS.length - 1; k >= 1; k--) if (String(vS[k][cS.indexOf('ref')]) === ref) {
        d.items = JSON.parse(vS[k][cS.indexOf('items')] || '[]'); break;
      }
    }
  } catch (ex) {}
  return d;
}

// Manda la compra a Meta una sola vez por pedido (además Meta descarta repetidos con el mismo event_id por 48 h).
// Nunca frena ni rompe el cambio de estado: cualquier falla queda en «Errores».
function _capiCompra(ref, extra) {
  try {
    if (!ref || !PropertiesService.getScriptProperties().getProperty('META_CAPI_TOKEN')) return null;
    var cache = CacheService.getScriptCache(), k = 'capi_' + String(ref).slice(0, 200);
    if (cache.get(k)) return { ok:true, motivo:'ya_enviado' };
    var datos = (extra && extra.datos) || _capiDatosPedido(ref);
    if (!datos || !(Number(datos.valor) > 0)) return { ok:false, motivo:'sin_datos' };
    var r = _capiEnviar(datos);
    if (r.ok) cache.put(k, '1', 21600);
    return r;
  } catch (e) { _registrarError('capi', e); return { ok:false, motivo:'error' }; }
}

// Prueba desde el CRM (acción de admin «capi_probar»): manda una compra ficticia de $1 SOLO a la herramienta
// «Probar eventos» del Administrador de eventos, con el código que se pase. No cuenta como venta real.
function _capiProbar(p) {
  var codigo = String(p.codigo || '').trim();
  if (!/^TEST\w{2,20}$/.test(codigo)) return { ok:false, error:'Pasá el código de «Probar eventos» (empieza con TEST).' };
  return _capiEnviar({ ref: 'prueba-' + Date.now(), valor: 1, email: '', telefono: '',
    items: [{ n: 'Prueba API de Conversiones', q: 1, precio: 1 }] }, codigo);
}

// Un estado nuevo de un pedido: pagado → descontar; cancelado o eliminado → reponer (si se había descontado).
// Si el pedido ya había salido (En camino / Entregado) NO se repone solo: el producto puede no haber vuelto.
// Se avisa por Telegram y la fila de «Stock vendido» queda en «Revisar» (auditoría v37).
var ESTADOS_ENVIADOS = ['En camino', 'Entregado'];
function _stockPorEstado(ref, estado, anterior) {
  estado = String(estado || '').trim();
  var ant = String(anterior || '').trim();
  if (ESTADOS_COBRADOS.indexOf(estado) >= 0) {
    var movS = _stockMover(ref, 'descontar');
    if (ESTADOS_COBRADOS.indexOf(ant) < 0) _capiCompra(ref);   // pasó a pagado: la compra va a Meta (API de Conversiones)
    return movS;
  }
  // Volver a «Pendiente» desde un estado pagado (el «Deshacer» de «Marcar pagado», v38) = cancelación antes de
  // cobrar: se repone igual que al cancelar. Si ya había salido (En camino / Entregado), queda para revisar.
  if (estado === 'Cancelado' || estado === 'Eliminado' || (estado === 'Pendiente' && ESTADOS_COBRADOS.indexOf(ant) >= 0)) {
    return _stockMover(ref, ESTADOS_ENVIADOS.indexOf(ant) >= 0 ? 'revisar' : 'reponer', ant);
  }
  return null;
}

// Olvida la copia en memoria de esas pestañas (Supabase): la próxima lectura trae los datos frescos.
// Se usa después de tomar el LockService, porque otra ejecución pudo cambiarlas mientras se esperaba.
function _olvidarHojas(nombres) {
  if (_LIBRO && typeof _LIBRO.olvidar === 'function') (nombres || []).forEach(function(n) { _LIBRO.olvidar(n); });
}

// Estados de la fila de «Stock vendido»: Pendiente → Descontado → Repuesto (o Revisar si se canceló ya enviado).
// Cada producto guarda su avance en el JSON (p = procesado al descontar, d = se descontó de verdad,
// r = repuesto): si Supabase falla a mitad de un pedido, un reintento solo procesa lo que falta.
function _stockMover(ref, accion, anterior) {
  if (!ref || !_stockActivo()) return null;
  try {
    return _conLock(function() {
      _olvidarHojas(['Stock vendido']);   // otra ejecución pudo descontar o reponer mientras se esperaba el lock
      var sh = ss().getSheetByName('Stock vendido');
      if (!sh) return null;
      var cols = TABS['Stock vendido'].map(function(c) { return c.k; });
      var cRef = cols.indexOf('ref'), cItems = cols.indexOf('items'), cEst = cols.indexOf('estado'), cDet = cols.indexOf('detalle');
      var datos = sh.getDataRange().getValues();
      for (var i = datos.length - 1; i >= 1; i--) {
        if (String(datos[i][cRef]) !== String(ref)) continue;
        var est = String(datos[i][cEst] || '');
        var items = [];
        try { items = JSON.parse(datos[i][cItems] || '[]'); } catch(ex) { _registrarError('stock_' + accion, ref + ': productos ilegibles en «Stock vendido»'); }
        // Descontados de verdad que todavía no se repusieron (incluye un descuento que quedó a medias)
        var pendientes = items.filter(function(it) { return it.d && !it.r; });
        if (est === 'Revisar' || est === 'Revisado') return null;              // la oficina lo resuelve a mano
        if (accion === 'descontar') {
          if (est === 'Descontado') return null;                               // ya se descontó: nunca dos veces
          if (est === 'Repuesto') items.forEach(function(it) { delete it.p; delete it.d; delete it.r; });   // se vuelve a cobrar: ciclo nuevo
        } else {
          if (est === 'Repuesto') return null;                                 // ya se repuso
          if (est !== 'Descontado' && !pendientes.length) return null;         // cancelado antes de pagar: no hay nada que reponer
        }
        var nombreIt = function(it) { return it.q + 'x ' + it.n + (it.co ? ' · ' + it.co : '') + (it.t ? ' / ' + it.t : ''); };
        var celdaDet = function(txt) { return String(datos[i][cDet] || '') + (datos[i][cDet] ? ' | ' : '') + txt; };

        if (accion === 'revisar') {
          if (!pendientes.length) return null;                                 // no se había descontado nada
          var lista = pendientes.map(nombreIt);
          sh.getRange(i + 1, cEst + 1, 1, 2).setValues([['Revisar',
            celdaDet('⚠ Cancelado estando «' + (anterior || 'enviado') + '»: no se repuso solo (' + lista.join(', ') + ')')]]);
          avisarTelegram('📦 Pedido ' + ref + ' cancelado estando «' + (anterior || 'enviado') + '».\n' +
            '¿Volvió el producto? Reponé a mano si corresponde:\n' + lista.join('\n'));
          return { ok:true, accion:'revisar', items: lista };
        }

        var avisos = [], resumen = [];
        items.forEach(function(it) {
          if (accion === 'descontar' ? it.p : (!it.d || it.r)) return;        // ya procesado / no hay nada que reponer
          var r = _stockVariante(it, accion === 'descontar' ? -it.q : it.q);
          if (accion === 'descontar') { it.d = r.cambiado ? 1 : 0; it.p = 1; } else it.r = 1;
          sh.getRange(i + 1, cItems + 1).setValue(JSON.stringify(items));      // avance guardado producto por producto
          resumen.push(nombreIt(it) + ': ' + r.texto);
          if (r.aviso) avisos.push(r.aviso);
        });
        sh.getRange(i + 1, cItems + 1).setValue(JSON.stringify(items));
        sh.getRange(i + 1, cEst + 1, 1, 2).setValues([[accion === 'descontar' ? 'Descontado' : 'Repuesto',
          celdaDet((accion === 'descontar' ? 'Descontado: ' : 'Repuesto: ') + resumen.join(', '))]]);
        if (avisos.length) {
          avisarTelegram('📦 Stock (pedido ' + ref + ')\n' + avisos.join('\n'));
          avisarPush('📦 Stock', avisos.join(' · ').slice(0, 180), 'productos');
        }
        return { ok:true, accion: accion, items: resumen };
      }
      return null;
    });
  } catch(ex) {
    _registrarError('stock_' + accion, ref + ': ' + ex);
    avisarTelegram('⚠️ No se pudo ' + (accion === 'descontar' ? 'descontar' : accion === 'revisar' ? 'revisar' : 'reponer') + ' el stock del pedido ' + ref +
      '. Lo que ya se movió quedó anotado: si se reintenta, solo se procesa lo que falta. Revisalo en el CRM.');
    return null;
  }
}

// Suma (o resta) unidades a una variante en Supabase. Devuelve { cambiado, texto, aviso }.
function _stockVariante(it, delta) {
  var q = 'productos?select=id,variantes(id,color,talle,stock,stock_cantidad,orden)&nombre=eq.' + encodeURIComponent(it.n) +
          (it.c ? '&categoria=eq.' + encodeURIComponent(it.c) : '');
  var prods = _sbR(_sb('get', q), 'Stock') || [];
  if (prods.length !== 1) return { cambiado:false, texto:'no se encontró el producto', aviso:'⚠ No encontré «' + it.n + '» para ajustar el stock' };
  var co = String(it.co || '').trim().toLowerCase(), t = String(it.t || '').trim().toLowerCase();
  var vs = prods[0].variantes || [];
  var v = vs.filter(function(x) { return String(x.color || '').trim().toLowerCase() === co && String(x.talle || '').trim().toLowerCase() === t; })[0];
  if (!v && !co && !t && vs.length === 1) v = vs[0];
  if (!v) return { cambiado:false, texto:'no se encontró la variante', aviso:'⚠ No encontré la variante de «' + it.n + '» para ajustar el stock' };
  if (v.stock_cantidad === null || v.stock_cantidad === undefined || v.stock_cantidad === '')
    return { cambiado:false, texto:'sin cantidad cargada (no se toca)' };
  var antes = Number(v.stock_cantidad) || 0, despues = Math.max(0, antes + delta);
  _sbR(_sb('patch', 'variantes?id=eq.' + v.id, { stock_cantidad: despues, stock: despues > 0 }, 'return=minimal'), 'Stock');
  var nombre = it.n + (it.co ? ' · ' + it.co : '') + (it.t ? ' / ' + it.t : '');
  var aviso = '';
  if (delta < 0 && antes + delta < 0) aviso = '⚠ Se vendieron ' + (-delta) + ' de «' + nombre + '» pero había ' + antes + ': revisá el stock';
  else if (delta < 0 && despues === 0) aviso = '🔴 Se agotó «' + nombre + '» (ya no se ve en la tienda)';
  return { cambiado:true, texto: antes + ' → ' + despues, aviso: aviso };
}

// Filas de «Stock vendido» en «Revisar» (pedido cancelado ya enviado): la bandeja «Para hacer hoy» del CRM.
function stockRevisarListar() {
  var sh = ss().getSheetByName('Stock vendido');
  if (!sh || sh.getLastRow() < 2) return { ok:true, rows: [] };
  var cols = TABS['Stock vendido'].map(function(c) { return c.k; }), datos = sh.getDataRange().getValues(), out = [];
  for (var i = 1; i < datos.length; i++) {
    if (String(datos[i][cols.indexOf('estado')] || '').trim() !== 'Revisar') continue;
    var f = datos[i][cols.indexOf('fecha')];
    out.push({ ref: String(datos[i][cols.indexOf('ref')] || ''), detalle: String(datos[i][cols.indexOf('detalle')] || '').slice(-400),
               fecha: (f instanceof Date) ? Utilities.formatDate(f, 'GMT-3', 'yyyy-MM-dd HH:mm') : String(f || '') });
  }
  return { ok:true, rows: out };
}
// «Listo, ya lo revisé»: la fila pasa a «Revisado» (tampoco se mueve sola después; el stock lo ajustó la oficina a mano)
function stockMarcarRevisado(p) {
  var ref = String(p.ref || '').trim();
  if (!ref) return { ok:false, error:'Falta el pedido' };
  return _conLock(function() {
    _olvidarHojas(['Stock vendido']);
    var sh = ss().getSheetByName('Stock vendido');
    if (!sh) return { ok:false, error:'No hay filas de stock' };
    var cols = TABS['Stock vendido'].map(function(c) { return c.k; }), datos = sh.getDataRange().getValues();
    var cRef = cols.indexOf('ref'), cEst = cols.indexOf('estado'), cDet = cols.indexOf('detalle');
    for (var i = datos.length - 1; i >= 1; i--) {
      if (String(datos[i][cRef]) !== ref || String(datos[i][cEst] || '').trim() !== 'Revisar') continue;
      var det = String(datos[i][cDet] || '');
      sh.getRange(i + 1, cEst + 1, 1, 2).setValues([['Revisado', det + (det ? ' | ' : '') + '✓ Revisado a mano desde el CRM']]);
      return { ok:true };
    }
    return { ok:false, error:'Ese pedido ya no está para revisar (tocá actualizar).' };
  });
}

// ─── BOTÓN DE ARREPENTIMIENTO (ley de defensa del consumidor) ─
// Acción pública 'arrepentimiento' (arrepentimiento.html la manda por POST con JSON). Guarda una fila en
// «Arrepentimientos» (mismo mecanismo que las demás pestañas del CRM), da un código ARR-AAAAMMDD-XXXX,
// avisa por Telegram y le manda al cliente un email con el código. Apps Script no ve la IP del visitante:
// el límite es por email (3 por hora) y en total (30 por minuto).
var ARR_LETRAS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';   // sin 0/O ni 1/I/L para que se dicte sin errores
function _sinFormula(s) { return String(s == null ? '' : s).replace(/^[=+\-@\s]+/, ''); }
function _arrCodigo(usados) {
  var dia = Utilities.formatDate(new Date(), 'GMT-3', 'yyyyMMdd');
  for (var n = 0; n < 50; n++) {
    var x = '';
    for (var i = 0; i < 4; i++) x += ARR_LETRAS.charAt(Math.floor(Math.random() * ARR_LETRAS.length));
    var c = 'ARR-' + dia + '-' + x;
    if (!usados[c]) return c;
  }
  throw 'No se pudo generar el código de arrepentimiento';
}
// ¿Existe el pedido? Devuelve un texto para la oficina (nunca se le dice al cliente si existe o no).
function _arrVincular(numero, email) {
  numero = String(numero || '').trim();
  if (!numero) return '';
  var w = _buscarPedidoWeb(numero, email);
  if (w) return 'Pedido web ' + String(w.d[w.ix.orderNumber]) + ' (mismo email)';
  var libro = ss(), shW = libro.getSheetByName('Pedidos externos') || libro.getSheetByName('Pedidos Externos');
  if (shW && shW.getLastRow() >= 2) {
    var d = shW.getDataRange().getValues(), ix = _mapaPedidos(d[0]);
    for (var r = 1; ix.orderNumber !== undefined && r < d.length; r++)
      if (String(d[r][ix.orderNumber]).trim().toLowerCase() === numero.toLowerCase())
        return 'Pedido web ' + String(d[r][ix.orderNumber]) + ' (⚠ con otro email)';
  }
  var shM = libro.getSheetByName('Pedidos');
  if (shM && shM.getLastRow() >= 2) {
    var cols = TABS['Pedidos'].map(function(c) { return c.k; }), dm = shM.getDataRange().getValues();
    for (var m = dm.length - 1; m >= 1; m--) {
      var notas = String(dm[m][cols.indexOf('notas')] || '');
      if (!_notaTieneRef(notas, numero) && !_notaTieneRef(notas, numero.toLowerCase())) continue;
      var mismo = ((notas.match(/email: ([^\s·]+)/) || [])[1] || '').toLowerCase() === email;
      return 'Pedido MP ' + numero + ' · ID ' + dm[m][0] + (mismo ? ' (mismo email)' : ' (⚠ con otro email)');
    }
  }
  return 'No se encontró ese número de pedido';
}
function arrepentimientoCrear(p) {
  if (String(p.website || '').trim()) return { ok:false, error:'No se pudo enviar el pedido.' };   // campo trampa
  var email  = String(p.email || '').trim().toLowerCase().slice(0, 120);
  var nombre = _sinFormula(String(p.nombre || '').trim()).slice(0, 120);
  var tel    = limpiarTel(String(p.telefono || '').slice(0, 40)).slice(0, 40);
  var pedido = String(p.pedido || '').trim().replace(/[^\w\-]/g, '').slice(0, 60);
  var motivo = _sinFormula(String(p.motivo || '').trim()).slice(0, 500);
  if (!nombre) return { ok:false, error:'Escribí tu nombre.' };
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return { ok:false, error:'Revisá el email: no tiene un formato válido.' };
  if (!_limite('arrep_mail_' + email, 3, 3600)) return { ok:false, error:'Ya recibimos tu pedido. Si necesitás algo más, escribinos por WhatsApp.' };
  if (!_limite('arrep_global_' + Math.floor(Date.now() / 60000), 30, 120)) return { ok:false, error:'Estamos recibiendo muchos pedidos. Probá de nuevo en un minuto.' };
  var tse = _turnstileError(p);
  if (tse) return { ok:false, error: tse };

  var codigo;
  _conLock(function() {
    _olvidarHojas(['Arrepentimientos']);
    var sh = hoja('Arrepentimientos'), cols = TABS['Arrepentimientos'].map(function(c) { return c.k; });
    var usados = {};
    sh.getDataRange().getValues().slice(1).forEach(function(f) { usados[String(f[cols.indexOf('codigo')])] = 1; });
    codigo = _arrCodigo(usados);
    var vinculo = '';
    try { vinculo = _arrVincular(pedido, email); } catch (e) { _registrarError('arrepentimiento', e); }
    agregar('Arrepentimientos', { codigo: codigo, nombre: nombre, email: email, telefono: tel, pedido: pedido,
      motivo: motivo, estado: 'Nuevo', vinculo: vinculo });
  });

  avisarTelegram('↩️ Pedido de arrepentimiento ' + codigo + '\n👤 ' + nombre + '\n✉️ ' + email + (tel ? ' · ' + tel : '') +
    (pedido ? '\n🧾 Pedido ' + pedido : '') + (motivo ? '\n💬 ' + motivo.slice(0, 300) : '') + '\nResolvelo desde el CRM (Para hacer hoy).');
  avisarPush('↩️ Pedido de arrepentimiento', nombre + (pedido ? ' · Pedido ' + pedido : '') + ' · ' + codigo, 'pedidos');
  try {
    MailApp.sendEmail({ to: email, name: 'Virtual Shop Baires',
      subject: 'Recibimos tu pedido de arrepentimiento · ' + codigo,
      htmlBody: '<div style="font-family:Arial,sans-serif;max-width:440px;color:#222">' +
        '<p>Hola ' + _escHtmlGs(nombre) + ',</p>' +
        '<p>Recibimos tu pedido de arrepentimiento' + (pedido ? ' de la compra <b>' + _escHtmlGs(pedido) + '</b>' : '') + '. Tu código de identificación es:</p>' +
        '<p style="font-size:24px;font-weight:bold;letter-spacing:2px;margin:18px 0">' + codigo + '</p>' +
        '<p>Guardalo: te vamos a contactar para coordinar la devolución. Si tenés dudas, respondé este email o escribinos por WhatsApp.</p>' +
        '<p>Virtual Shop Baires</p></div>' });
  } catch (e) { _registrarError('arrepentimiento_email', e); }
  return { ok:true, codigo: codigo };
}

// Cambio de estado desde el CRM en la pestaña Pedidos (Mercado Pago o cargados a mano)
function _actualizarEstadoPedido(p) {
  var estado = String(p.estado || '').trim();
  var sh = hoja('Pedidos');
  var cols = TABS['Pedidos'].map(function(c) { return c.k; });
  var cEstado = cols.indexOf('estado'), cNotas = cols.indexOf('notas');
  var datos = sh.getDataRange().getValues(), fila = null;
  for (var i = 1; i < datos.length; i++) if (String(datos[i][0]) === String(p.id)) { fila = datos[i]; break; }
  if (!fila) return { ok:true, updated:false };
  var actual = String(fila[cEstado] || '').trim() || 'Pendiente';
  // En camino y Entregado solo para pedidos ya pagos (pedido del dueño, DEC-VSB-029)
  if ((estado === 'En camino' || estado === 'Entregado') && ESTADOS_COBRADOS.indexOf(actual) < 0)
    return { ok:false, error:'Este pedido todavía no está pago. Primero tocá «Confirmar pago».', falta:'pago' };
  // Fecha de cancelación: se anota al cancelar y se borra si el pedido vuelve a otro estado
  if ((estado === 'Cancelado') !== (actual === 'Cancelado')) p.canceladoel = estado === 'Cancelado' ? new Date() : ''; else delete p.canceladoel;
  var updated = actualizar('Pedidos', p);
  var ref = (String(fila[cNotas] || '').match(/ref: ([\w\-]+)/) || [])[1];
  if (updated && ref && estado !== actual) _stockPorEstado(ref, estado, actual);
  // Venta cargada a mano (WhatsApp, sin ref de la web) que pasa a pagada: también va a Meta, como venta por chat
  if (updated && !ref && ESTADOS_COBRADOS.indexOf(estado) >= 0 && ESTADOS_COBRADOS.indexOf(actual) < 0) {
    var partes = String(fila[cols.indexOf('cliente')] || '').trim().split(/\s+/);
    _capiCompra('crm-' + fila[0], { datos: { ref: 'crm-' + fila[0], canal: 'chat', valor: _numPrecio(fila[cols.indexOf('monto')]) || 0,
      telefono: fila[cols.indexOf('telefono')], nombre: partes[0] || '', apellido: partes.slice(1).join(' ') } });
  }
  return { ok:true, updated: updated };
}

// ¿La nota es de ESTE pedido? «ref: vsb-1» no tiene que coincidir con «ref: vsb-12» (auditoría v37).
// Mismo criterio que indexOf, pero exige que después de la ref no siga otra letra, número, _ o -.
function _notaTieneRef(notas, ref) {
  var s = String(notas || ''), k = 'ref: ' + String(ref || ''), i = s.indexOf(k);
  if (!ref) return false;
  while (i >= 0) {
    if (!/[\w\-]/.test(s.charAt(i + k.length))) return true;
    i = s.indexOf(k, i + 1);
  }
  return false;
}

// Total aprobado (menos lo devuelto) de una compra pagada en partes (dos tarjetas, o tarjeta + dinero en cuenta:
// Mercado Pago crea un pago por cada medio, los dos con la misma referencia). Suma el pago que llega más los ya
// anotados en el pedido, cada uno consultado a Mercado Pago por su número: así no cuenta uno devuelto o anulado.
function _mpAprobadoDeNotas(ref, pago, notas) {
  var neto = function(x) { return Math.max(0, (Number(x.transaction_amount) || 0) - (Number(x.transaction_amount_refunded) || 0)); };
  var total = neto(pago), n = 1, vistos = {};
  vistos[String(pago.id)] = 1;
  String(notas || '').replace(/pago MP (\d+)/g, function(todo, id) {
    if (vistos[id]) return todo;
    vistos[id] = 1;
    var r = _mpGet('/v1/payments/' + id), x = r.code === 200 ? r.json : null;
    if (x && x.status === 'approved' && String(x.external_reference || '') === ref) { total += neto(x); n++; }
    return todo;
  });
  return { total: Math.round(total * 100) / 100, pagos: n };
}

// forzar = true: lo pide el CRM para UN pedido (al abrirlo o con «Confirmar pago»); no se saltea por la marca de
// «ya procesado», así un pago en partes que quedó a medias se vuelve a sumar.
function _confirmarPagoMP(pago, forzar) {
  if (!pago || pago.status !== 'approved') return { ok:true, estado:'ignorado' };
  var ref = String(pago.external_reference || '');
  if (!ref) return { ok:true, estado:'sin_ref' };

  var cache = CacheService.getScriptCache();
  var kPago = 'mp_ok_' + pago.id;
  if (!forzar && cache.get(kPago)) return { ok:true, estado:'duplicado' };

  var lock = LockService.getScriptLock();
  lock.waitLock(20000);
  try {
    if (!forzar && cache.get(kPago)) return { ok:true, estado:'duplicado' };   // otro aviso del mismo pago lo confirmó mientras esperaba
    _olvidarHojas(['Pedidos', 'Stock vendido']);   // releer: otra ejecución pudo cambiarlas mientras se esperaba el lock
    var sh = hoja('Pedidos');
    var cols = TABS['Pedidos'].map(function(c) { return c.k; });
    var cEstado = cols.indexOf('estado'), cNotas = cols.indexOf('notas'), cMonto = cols.indexOf('monto');
    var datos = sh.getDataRange().getValues();
    for (var i = datos.length - 1; i >= 1; i--) {
      var notas = String(datos[i][cNotas] || '');
      if (!_notaTieneRef(notas, ref)) continue;
      var estAct = String(datos[i][cEstado] || '').trim();
      var anotado = notas.indexOf('pago MP ' + pago.id) >= 0;
      // Ya anotado: no se repite nada. La excepción es un pago en partes que todavía no llegó al total y sigue
      // Pendiente: se vuelve a sumar (puede haber llegado la otra parte).
      var aMedias = anotado && (estAct === '' || estAct === 'Pendiente') && /⚠ PAGÓ/.test(notas);
      if (anotado && !aMedias) {
        cache.put(kPago, '1', 21600);
        return { ok:true, estado:'ya_confirmado' };
      }
      if (['Confirmado', 'En camino', 'Entregado'].indexOf(estAct) >= 0) {
        // Otro pago aprobado para un pedido que ya estaba pagado con Mercado Pago = el cliente pagó dos veces
        var otroPago = /pago MP \d+ aprobado/.test(notas);
        sh.getRange(i + 1, cNotas + 1).setValue(notas + ' · pago MP ' + pago.id + ' aprobado' + (otroPago ? ' ⚠ PAGO DUPLICADO: devolver' : ''));
        cache.put(kPago, '1', 21600);
        if (otroPago) avisarTelegram('⚠️ Pago MP DUPLICADO (el pedido ya estaba pagado)\n👤 ' + (datos[i][cols.indexOf('cliente')] || '—') +
          '\n💰 $' + (Number(pago.transaction_amount) || 0) + '\nRef: ' + ref + '\nPago: ' + pago.id);
        return { ok:true, estado: otroPago ? 'pago_duplicado' : 'ya_confirmado' };
      }
      // Cancelado o eliminado: se anota el pago y se avisa, sin cambiar el estado (lo decide la oficina)
      // Pago que llega después de que el cliente canceló (pagó con el link viejo): se le devuelve solo
      if (estAct === 'Cancelado' && _esCancelClienteNota(notas)) {
        var dv = _mpEnviar('post', '/v1/payments/' + pago.id + '/refunds', {}, 'vsb-cancel-' + pago.id);
        var dvOk = dv.code === 200 || dv.code === 201;
        sh.getRange(i + 1, cNotas + 1).setValue(notas + ' · pago MP ' + pago.id + ' aprobado después de cancelar' +
          (dvOk ? ' · 💸 Reembolsado por Mercado Pago (reembolso MP ' + pago.id + ')' : ' · ⚠ NO se pudo devolver solo: devolverlo a mano'));
        cache.put(kPago, '1', 21600);
        avisarTelegram((dvOk ? '💸 Se devolvió solo un pago' : '⚠️ HAY QUE DEVOLVER un pago') + ' que llegó después de que el cliente canceló\n👤 ' +
          (datos[i][cols.indexOf('cliente')] || '—') + '\n💰 $' + (Number(pago.transaction_amount) || 0) + '\nRef: ' + ref + '\nPago: ' + pago.id);
        return { ok:true, estado: dvOk ? 'devuelto_por_cancelacion' : 'devolver_a_mano' };
      }
      if (estAct === 'Cancelado' || estAct === 'Eliminado') {
        sh.getRange(i + 1, cNotas + 1).setValue(notas + ' · pago MP ' + pago.id + ' aprobado (el pedido estaba ' + estAct + ')');
        cache.put(kPago, '1', 21600);
        avisarTelegram('⚠️ Pago MP aprobado de un pedido ' + estAct + '\n👤 ' + (datos[i][cols.indexOf('cliente')] || '—') + '\n💰 ' + _pesos(pago.transaction_amount) + '\nRef: ' + ref);
        return { ok:true, estado:'pago_en_pedido_' + estAct.toLowerCase() };
      }
      var monto = Number(datos[i][cMonto]) || 0;
      var pagado = Number(pago.transaction_amount) || 0;
      // Este pago solo no alcanza (o ya estaba anotado a medias): se suma lo aprobado de TODOS los pagos de la compra
      var suma = (aMedias || (monto && pagado + 1 < monto)) ? _mpAprobadoDeNotas(ref, pago, notas) : { total: pagado, pagos: 1 };
      var falta = !!(monto && suma.total + 1 < monto);
      var aviso = falta ? ' ⚠ PAGÓ ' + _pesos(suma.total) + ' DE ' + _pesos(monto) : '';
      // Una sola advertencia de importe por pedido (la más nueva) y sin la marca de «en proceso / rechazado»
      var base = notas.replace(/ ⚠ PAGÓ \S+ DE \S+/g, '').replace(/ · estado MP: [^·]*/g, '');
      var nuevaNota = base + (anotado ? '' : ' · pago MP ' + pago.id + ' aprobado') + aviso +
        (!falta && suma.pagos > 1 ? ' · pagado en ' + suma.pagos + ' pagos (total ' + _pesos(suma.total) + ')' : '');
      if (falta && nuevaNota === notas) return { ok:true, estado:'monto_distinto', total: suma.total, pagos: suma.pagos };   // sigue igual: no se repite el aviso
      if (!falta) { sh.getRange(i + 1, cEstado + 1).setValue('Confirmado'); _stockMover(ref, 'descontar'); }
      sh.getRange(i + 1, cNotas + 1).setValue(nuevaNota);
      if (!falta) { _capiCompra(ref); cache.put(kPago, '1', 21600); }   // compra aprobada → Meta, con el mismo event_id que gracias.html
      var enPartes = suma.pagos > 1 ? ' (en ' + suma.pagos + ' pagos)' : '';
      avisarTelegram((falta ? '⚠️ Pago MP con monto distinto' : '✅ Pago MP aprobado' + enPartes) +
        '\n👤 ' + (datos[i][cols.indexOf('cliente')] || '—') + '\n💰 ' + _pesos(suma.total) + (falta ? ' de ' + _pesos(monto) +
        '\nSi está pagando con dos tarjetas, la otra parte llega enseguida y se confirma solo.' : '') + '\nRef: ' + ref);
      avisarPush(falta ? '⚠️ Pago con monto distinto' : '✅ Venta pagada con Mercado Pago',
        (datos[i][cols.indexOf('cliente')] || 'Cliente') + ' · ' + _pesos(suma.total) + (falta ? ' de ' + _pesos(monto) : ''), 'pedidos', 'pagomp_' + pago.id);
      return { ok:true, estado: falta ? 'monto_distinto' : 'confirmado', total: suma.total, pagos: suma.pagos };
    }
    // Pago aprobado de la tienda sin pedido (borrado o con la referencia editada): avisar una sola vez
    if (/^vsb-/i.test(ref)) {
      var props = PropertiesService.getScriptProperties(), kAviso = 'mp_sin_pedido_' + pago.id;
      if (!props.getProperty(kAviso)) {
        props.setProperty(kAviso, '1');
        _registrarError('mp_webhook', 'Pago MP ' + pago.id + ' aprobado sin pedido (ref ' + ref + ')');
        avisarTelegram('⚠️ Pago MP aprobado SIN PEDIDO en el CRM\n💰 ' + _pesos(pago.transaction_amount) + '\nRef: ' + ref + '\nPago: ' + pago.id);
      }
      cache.put(kPago, '1', 21600);
    }
    return { ok:true, estado:'pedido_no_encontrado' };
  } finally {
    lock.releaseLock();
  }
}

// Recibe las notificaciones de Mercado Pago (notification_url de la preferencia).
function mpWebhook(p, e) {
  if (!MP_ACCESS_TOKEN) return { ok:true };
  var body = {};
  try { if (e && e.postData && e.postData.contents) body = JSON.parse(e.postData.contents); } catch(ex) {}
  var tipo = String(p.type || p.topic || body.type || body.topic || '');
  var id   = String(p['data.id'] || (body.data && body.data.id) || p.id || '');
  if (tipo !== 'payment' || !/^\d+$/.test(id)) return { ok:true };

  var r = _mpGet('/v1/payments/' + id);
  if (r.code !== 200 || !r.json) { _registrarError('mp_webhook', 'No se pudo consultar el pago ' + id + ' (' + r.code + ')'); return { ok:true }; }
  var conf = _confirmarPagoMP(r.json);
  var reemb = _reembolsoMP(r.json);
  if (!reemb && conf.estado === 'ignorado') {   // todavía no aprobado o rechazado: queda dicho en el pedido
    try { return _anotarEstadoMP(r.json) || conf; } catch (ex) { _registrarError('mp_estado', ex); }
  }
  return reemb || conf;
}

// ─── ESTADO DEL PAGO DE MERCADO PAGO EN EL PEDIDO ────────────
var MP_EN_PROCESO = ['pending', 'in_process', 'authorized', 'in_mediation'];
function _mpEstadoTexto(pago) {
  var st = String(pago && pago.status || '');
  if (MP_EN_PROCESO.indexOf(st) >= 0) return 'en proceso';
  if (st === 'rejected' || st === 'cancelled') return 'rechazado';
  return '';
}
// Pago que Mercado Pago todavía no aprobó o que rechazó: queda una marca en las notas del pedido («estado MP: …»)
// para que el CRM lo diga. Una sola marca por pedido (la del último aviso); se borra sola al aprobarse el pago.
// Solo en pedidos Pendientes y sin ningún pago aprobado anotado. No cambia el estado, el stock ni avisa a nadie.
function _anotarEstadoMP(pago) {
  var txt = _mpEstadoTexto(pago), ref = String(pago && pago.external_reference || '');
  if (!txt || !ref) return null;
  var lock = LockService.getScriptLock();
  if (!lock.tryLock(15000)) return null;
  try {
    _olvidarHojas(['Pedidos']);
    var sh = hoja('Pedidos');
    var cols = TABS['Pedidos'].map(function(c) { return c.k; });
    var cEstado = cols.indexOf('estado'), cNotas = cols.indexOf('notas');
    var datos = sh.getDataRange().getValues();
    for (var i = datos.length - 1; i >= 1; i--) {
      var notas = String(datos[i][cNotas] || '');
      if (!_notaTieneRef(notas, ref)) continue;
      var est = String(datos[i][cEstado] || '').trim();
      if ((est && est !== 'Pendiente') || /pago MP \d+ aprobado/.test(notas)) return { ok:true, estado:'ignorado' };
      var nueva = notas.replace(/ · estado MP: [^·]*/g, '') + ' · estado MP: ' + txt + ' (id ' + pago.id + ')';
      if (nueva !== notas) sh.getRange(i + 1, cNotas + 1).setValue(nueva);
      return { ok:true, estado: txt === 'rechazado' ? 'pago_rechazado' : 'pago_en_proceso' };
    }
  } finally { lock.releaseLock(); }
  return { ok:true, estado:'sin_pedido' };
}
// Lo que el CRM muestra al lado del medio de pago de un pedido de Mercado Pago sin cobrar
function _pagoMPDeNotas(notas, estado) {
  var s = String(notas || ''), e = String(estado || '').trim();
  if (e && e !== 'Pendiente') return '';
  var m = /⚠ PAGÓ (\S+) DE (\S+)/.exec(s);
  if (m) return 'Pagó ' + m[1] + ' de ' + m[2];
  m = / · estado MP: (en proceso|rechazado)/.exec(s);
  return m ? (m[1] === 'rechazado' ? 'Pago rechazado' : 'Pago en proceso') : '';
}
function _pedidoMPPor(campo, valor) {   // fila de la pestaña Pedidos por id o por referencia de Mercado Pago
  var sh = hoja('Pedidos');
  var cols = TABS['Pedidos'].map(function(c) { return c.k; });
  var datos = sh.getDataRange().getValues();
  for (var i = datos.length - 1; i >= 1; i--) {
    var notas = String(datos[i][cols.indexOf('notas')] || '');
    if (campo === 'id' ? String(datos[i][0]) !== String(valor) : !_notaTieneRef(notas, valor)) continue;
    return { id: String(datos[i][0]), notas: notas, ref: (notas.match(/ref: ([\w\-]+)/) || [])[1] || '',
      estado: String(datos[i][cols.indexOf('estado')] || '').trim() || 'Pendiente',
      monto: Number(datos[i][cols.indexOf('monto')]) || 0, cliente: String(datos[i][cols.indexOf('cliente')] || ''),
      fecha: datos[i][cols.indexOf('fecha')], esMP: /MercadoPago/i.test(notas) };
  }
  return null;
}
// Consulta a Mercado Pago TODOS los pagos de una compra (por su referencia), confirma el pedido si lo aprobado
// alcanza el total y devuelve cómo quedó. Es lo que usa el CRM al abrir un pedido o al tocar «Confirmar pago»,
// y la revisión de cada 30 minutos. Nunca descuenta el stock dos veces ni repite avisos (ver _confirmarPagoMP).
function _revisarPedidoMP(ref) {
  var antes = _pedidoMPPor('ref', ref);
  if (!antes) return { ok:false, error:'No encontré el pedido: tocá actualizar.' };
  var b = _mpGet('/v1/payments/search?external_reference=' + encodeURIComponent(ref));
  if (b.code !== 200 || !b.json) return { ok:false, error:'No pude consultar a Mercado Pago. Probá de nuevo en un momento.' };
  var pagos = (b.json.results || []).filter(function(x) { return String(x.external_reference || '') === ref; });
  pagos.sort(function(x, y) { return String(x.date_created || '') < String(y.date_created || '') ? -1 : 1; });
  var aprobados = pagos.filter(function(x) { return x.status === 'approved'; });
  if (antes.estado === 'Pendiente') {
    aprobados.forEach(function(x) { _confirmarPagoMP(x, true); });
    if (!aprobados.length && pagos.length) _anotarEstadoMP(pagos[pagos.length - 1]);   // el intento más nuevo
  }
  var ahora = (antes.estado === 'Pendiente' && pagos.length) ? (_pedidoMPPor('ref', ref) || antes) : antes;
  var cobrado = ESTADOS_COBRADOS.indexOf(ahora.estado) >= 0;
  var aprobado = aprobados.reduce(function(t, x) { return t + Math.max(0, (Number(x.transaction_amount) || 0) - (Number(x.transaction_amount_refunded) || 0)); }, 0);
  var ultimo = pagos.length ? pagos[pagos.length - 1] : null;
  var texto = !pagos.length ? 'no tiene ningún pago' :
    aprobados.length ? (aprobado + 1 >= ahora.monto ? 'aprobado' : 'pagó ' + _pesos(aprobado) + ' de ' + _pesos(ahora.monto)) :
    (_mpEstadoTexto(ultimo) === 'en proceso' ? 'el pago está en proceso' : _mpEstadoTexto(ultimo) === 'rechazado' ? 'el pago fue rechazado' : 'el pago figura como «' + ultimo.status + '»');
  return { ok:true, mp:true, estado: ahora.estado, pagado: cobrado, cambio: antes.estado !== ahora.estado, aprobadoMP: aprobados.length > 0 && aprobado + 1 >= ahora.monto,
    texto: texto, pagoMP: _pagoMPDeNotas(ahora.notas, ahora.estado), monto: ahora.monto, aprobado: aprobado,
    pagos: pagos.map(function(x) { return { id: String(x.id), estado: x.status, detalle: x.status_detail || '', monto: Number(x.transaction_amount) || 0,
      creado: x.date_created || '', aprobado: x.date_approved || '', medio: x.payment_method_id || '', tipo: x.payment_type_id || '' }; }) };
}
function mpPedidoEstado(p) {
  if (!MP_ACCESS_TOKEN) return { ok:false, error:'Mercado Pago no está configurado.' };
  _olvidarHojas(['Pedidos']);   // lo más nuevo: el aviso de Mercado Pago pudo llegar recién
  var f = _pedidoMPPor('id', p.id);
  if (!f) return { ok:false, error:'No encontré el pedido: tocá actualizar.' };
  if (!f.esMP || !f.ref) return { ok:true, mp:false, estado: f.estado, pagado: ESTADOS_COBRADOS.indexOf(f.estado) >= 0 };
  if (!_limite('mp_ped_' + f.id, 12, 60)) return { ok:false, error:'Esperá unos segundos y probá de nuevo.' };
  return _revisarPedidoMP(f.ref);
}
// Pedidos de Mercado Pago que siguen sin cobrar: se le pregunta a Mercado Pago por cada uno y se corrigen SOLO los
// que figuran aprobados por el total. Devuelve la lista con lo que encontró (el CRM y la revisión automática).
function _pendientesMP(max, diasMax) {
  var sh = hoja('Pedidos');
  var cols = TABS['Pedidos'].map(function(c) { return c.k; });
  var datos = sh.getDataRange().getValues(), refs = [];
  var desde = diasMax ? Date.now() - diasMax * 86400000 : 0;
  for (var i = datos.length - 1; i >= 1 && refs.length < max; i--) {
    var notas = String(datos[i][cols.indexOf('notas')] || ''), m = /MercadoPago · ref: (vsb-[\w\-]+)/.exec(notas);
    var est = String(datos[i][cols.indexOf('estado')] || '').trim();
    if (!m || (est && est !== 'Pendiente')) continue;
    var f = datos[i][cols.indexOf('fecha')], t = f instanceof Date ? f.getTime() : new Date(f).getTime();
    if (desde && t && !isNaN(t) && t < desde) continue;
    refs.push(m[1]);
  }
  return refs;
}
function mpRevisarPendientes(p) {
  if (!MP_ACCESS_TOKEN) return { ok:false, error:'Mercado Pago no está configurado.' };
  var lista = [];
  _pendientesMP(25, 0).forEach(function(ref) {
    var antes = _pedidoMPPor('ref', ref), r = _revisarPedidoMP(ref);
    lista.push({ cliente: antes ? antes.cliente : '', ref: ref, monto: antes ? antes.monto : 0, antes: antes ? antes.estado : '',
      ahora: r.ok ? r.estado : (antes ? antes.estado : ''), corregido: !!(r.ok && r.cambio), mercadoPago: r.ok ? r.texto : 'sin respuesta',
      pagos: r.ok ? r.pagos : [] });
  });
  return { ok:true, revisados: lista.length, corregidos: lista.filter(function(x) { return x.corregido; }).length, lista: lista };
}

// ─── CANCELADOS: SE BORRAN SOLOS A LOS 7 DÍAS DE CANCELADOS ──
// «Borrar» es lo mismo que el tacho del CRM: el pedido pasa a «Eliminado» y deja de verse. No se toca el stock
// (al cancelar ya se repuso), la facturación (un cancelado no cuenta) ni la ficha del cliente. Solo se tocan
// pedidos cuyo estado es exactamente «Cancelado». Queda apagado hasta que el dueño lo active (BORRAR_CANCELADOS).
var CANCELADOS_DIAS = 7;
function _canceladosActivo() { return PropertiesService.getScriptProperties().getProperty('BORRAR_CANCELADOS') === '1'; }
function _fechaMs(v) {
  if (v instanceof Date) return isNaN(v.getTime()) ? 0 : v.getTime();
  var t = v ? new Date(v).getTime() : 0;
  return isNaN(t) ? 0 : t;
}
function _seBorraEl(fecha) {
  var t = _fechaMs(fecha);
  return t ? Utilities.formatDate(new Date(t + CANCELADOS_DIAS * 86400000), 'GMT-3', 'yyyy-MM-dd') : '';
}
// Columna «canceladoEl» de los pedidos web (se agrega al final la primera vez) y su valor para una fila
function _colCancelWeb(sh) {
  var headers = sh.getRange(1, 1, 1, Math.max(1, sh.getLastColumn())).getValues()[0];
  var mapa = _mapaPedidos(headers);
  if (mapa.canceladoEl !== undefined) return mapa.canceladoEl + 1;
  sh.getRange(1, headers.length + 1).setValue('canceladoEl');
  return headers.length + 1;
}
function _fechaCancelWeb(sh, row, valor) { sh.getRange(row, _colCancelWeb(sh)).setValue(valor); }
// Recorre las dos pestañas de pedidos. Al cancelado sin fecha le anota la de ahora (desde ahí corre la semana: así
// quedan cubiertas todas las formas de cancelar, y los que ya estaban cancelados arrancan hoy); al que dejó de
// estar cancelado se la borra; y, si está activado, pasa a «Eliminado» los que llevan 7 días cancelados.
function _canceladosBarrer() {
  var ahora = Date.now(), plazo = CANCELADOS_DIAS * 86400000, activo = _canceladosActivo();
  var lista = [], borrados = [];
  var fmt = function(t) { return Utilities.formatDate(new Date(t), 'GMT-3', 'yyyy-MM-dd HH:mm'); };
  var lock = LockService.getScriptLock();
  if (!lock.tryLock(15000)) return { lista: lista, borrados: borrados, ocupado: true };
  try {
    _olvidarHojas(['Pedidos', 'Pedidos externos']);
    var paso = function(sh, i, cEstado, cFecha, estado, fechaCelda, item, alBorrar) {
      if (!/^cancelado$/i.test(estado)) {
        if (fechaCelda !== '' && fechaCelda !== undefined && fechaCelda !== null && !/^eliminado$/i.test(estado)) sh.getRange(i + 1, cFecha + 1).setValue('');
        return;
      }
      var t = _fechaMs(fechaCelda);
      if (!t) { t = ahora; sh.getRange(i + 1, cFecha + 1).setValue(new Date(ahora)); }
      item.canceladoEl = fmt(t); item.seBorraEl = fmt(t + plazo);
      if (activo && t + plazo <= ahora) { sh.getRange(i + 1, cEstado + 1).setValue('Eliminado'); if (alBorrar) alBorrar(); borrados.push(item); }
      else lista.push(item);
    };
    // Pedidos (Mercado Pago y cargados a mano)
    var sh = hoja('Pedidos');
    var cols = TABS['Pedidos'].map(function(c) { return c.k; });
    var cE = cols.indexOf('estado'), cF = cols.indexOf('canceladoel'), cN = cols.indexOf('notas');
    var d = sh.getDataRange().getValues();
    for (var i = 1; i < d.length; i++) {
      if (!d[i][0]) continue;
      (function(i) {
        var notas = String(d[i][cN] || '');
        paso(sh, i, cE, cF, String(d[i][cE] || '').trim(), d[i][cF],
          { cliente: String(d[i][cols.indexOf('cliente')] || ''), pedido: (notas.match(/ref: ([\w\-]+)/) || [])[1] || String(d[i][0]),
            fecha: d[i][cols.indexOf('fecha')] instanceof Date ? fmt(d[i][cols.indexOf('fecha')].getTime()) : String(d[i][cols.indexOf('fecha')] || ''),
            total: Number(d[i][cols.indexOf('monto')]) || 0 },
          function() { sh.getRange(i + 1, cN + 1).setValue(notas + ' · Borrado solo: ' + CANCELADOS_DIAS + ' días cancelado'); });
      })(i);
    }
    // Pedidos web (transferencia y efectivo)
    var shW = ss().getSheetByName('Pedidos externos') || ss().getSheetByName('Pedidos Externos');
    if (shW && shW.getLastRow() >= 2) {
      var cFW = _colCancelWeb(shW) - 1;
      var dw = shW.getDataRange().getValues(), mapa = _mapaPedidos(dw[0]);
      if (mapa.estado !== undefined) for (var r = 1; r < dw.length; r++) {
        if (!dw[r][0]) continue;
        var val = function(k) { return mapa[k] === undefined ? '' : dw[r][mapa[k]]; };
        paso(shW, r, mapa.estado, cFW, String(dw[r][mapa.estado] || '').trim(), dw[r][cFW],
          { cliente: [val('nombre'), val('apellido')].filter(function(x) { return String(x || '').trim(); }).join(' '), pedido: String(val('orderNumber') || ''),
            fecha: val('timestamp') instanceof Date ? fmt(val('timestamp').getTime()) : String(val('timestamp') || ''), total: _numPrecio(val('total')) || 0 });
      }
    }
  } finally { lock.releaseLock(); }
  return { lista: lista, borrados: borrados };
}
// Desde el CRM: muestra qué pedidos se borrarían y cuándo; con activar=1 / activar=0 lo prende o lo apaga.
function canceladosAuto(p) {
  var v = String(p && p.activar !== undefined ? p.activar : '');
  if (v === '1' || v === '0') PropertiesService.getScriptProperties().setProperty('BORRAR_CANCELADOS', v);
  var r = _canceladosBarrer();
  return { ok:true, activo: _canceladosActivo(), dias: CANCELADOS_DIAS, borrados: r.borrados, lista: r.lista, ocupado: !!r.ocupado };
}

// Reembolso total o contracargo: el pedido pasa a Cancelado con la nota (así no cuenta en facturación).
// Reembolso parcial: se anota y se avisa, sin cambiar el estado. Idempotente por pago.
function _reembolsoMP(pago) {
  if (!pago) return null;
  var st = String(pago.status || ''), devuelto = Number(pago.transaction_amount_refunded) || 0;
  var total = st === 'refunded' || st === 'charged_back';
  var parcial = !total && st === 'approved' && devuelto > 0;
  if (!total && !parcial) return null;
  var ref = String(pago.external_reference || '');
  if (!ref) return { ok:true, estado:'sin_ref' };
  var marca = (st === 'charged_back' ? 'contracargo MP ' : total ? 'reembolso MP ' : 'reembolso parcial MP ') + pago.id + (parcial ? ' $' + devuelto : '');
  var lock = LockService.getScriptLock();
  lock.waitLock(20000);
  try {
    _olvidarHojas(['Pedidos', 'Stock vendido']);   // releer: otra ejecución pudo cambiarlas mientras se esperaba el lock
    var sh = hoja('Pedidos');
    var cols = TABS['Pedidos'].map(function(c) { return c.k; });
    var cEstado = cols.indexOf('estado'), cNotas = cols.indexOf('notas');
    var datos = sh.getDataRange().getValues();
    for (var i = datos.length - 1; i >= 1; i--) {
      var notas = String(datos[i][cNotas] || '');
      if (!_notaTieneRef(notas, ref)) continue;
      if (notas.indexOf(marca) >= 0) return { ok:true, estado:'ya_anotado' };
      var texto = st === 'charged_back' ? 'Contracargo de Mercado Pago' : total ? 'Reembolsado por Mercado Pago' : 'Reembolso parcial de $' + devuelto + ' por Mercado Pago';
      var revisar = false;
      if (total) {
        // Si ya estaba En camino o Entregado, el stock no se repone solo: se avisa para revisar a mano
        var estAnt = String(datos[i][cEstado] || '').trim();
        sh.getRange(i + 1, cEstado + 1).setValue('Cancelado');
        var mov = _stockPorEstado(ref, 'Cancelado', estAnt);
        revisar = !!(mov && mov.accion === 'revisar');
      }
      sh.getRange(i + 1, cNotas + 1).setValue(notas + ' · 💸 ' + texto + ' (' + marca + ')' +
        (revisar ? ' · ⚠ ya estaba enviado: ¿volvió el producto? Reponer el stock a mano' : ''));
      var cliente = datos[i][cols.indexOf('cliente')] || 'Cliente';
      avisarTelegram('💸 ' + texto + '\n👤 ' + cliente + '\n💰 ' + _pesos(total ? pago.transaction_amount : devuelto) +
        (parcial ? ' de $' + (Number(pago.transaction_amount) || 0) + '\nEl pedido sigue en su estado y el stock NO se repone solo: si volvió algún producto, cargalo a mano.' : '') + '\nRef: ' + ref);
      avisarPush('💸 ' + texto, cliente + ' · Ref ' + ref, 'pedidos');
      return { ok:true, estado: total ? 'reembolsado' : 'reembolso_parcial' };
    }
  } finally { lock.releaseLock(); }
  return { ok:true, estado:'sin_pedido' };
}

// Conciliación: confirma pagos aprobados de las últimas 48 h que no llegaron por webhook.
// Se ejecuta sola cada 30 min después de correr instalarConciliacion() una vez.
// Desde el CRM (al abrirlo): revisa los últimos días. No más de una vez cada 3 minutos.
function conciliarDesdeCRM(p) {
  var cache = CacheService.getScriptCache();
  if (cache.get('mp_conc_crm')) return { ok:true, estado:'reciente', confirmados:0 };
  cache.put('mp_conc_crm', '1', 180);
  var dias = Math.max(1, Math.min(15, parseInt(p && p.dias, 10) || 7));
  var r = conciliarPagosMP(null, dias * 24);
  if (r && r.ok === false) return r;
  return { ok:true, revisados: r.revisados, confirmados: r.confirmados, reembolsos: r.reembolsos,
    vencidos: r.vencidos || 0, canceladosBorrados: r.canceladosBorrados || 0 };
}

// Búsqueda de pagos de MP de a 100 (lo máximo por pedido) hasta cubrir todo el período (v38: antes solo los 100
// más nuevos). Tope de páginas para no pasar el tiempo de Apps Script: si se corta, queda anotado en «Errores».
var MP_PAGINA = 100, MP_MAX_PAGINAS = 20;
function _mpBuscarTodos(filtro) {
  var todos = [], cortado = false;
  for (var pag = 0; ; pag++) {
    if (pag >= MP_MAX_PAGINAS) { cortado = true; break; }
    var r = _mpGet('/v1/payments/search?' + filtro + '&limit=' + MP_PAGINA + '&offset=' + (pag * MP_PAGINA));
    if (r.code !== 200 || !r.json) return { ok:false, code: r.code, results: todos };
    var res = r.json.results || [];
    todos = todos.concat(res);
    var total = r.json.paging && Number(r.json.paging.total);
    if (res.length < MP_PAGINA || (total && todos.length >= total)) break;
  }
  if (cortado) _registrarError('conciliarPagosMP', 'Más de ' + (MP_PAGINA * MP_MAX_PAGINAS) + ' pagos en el período: se revisaron los más nuevos');
  return { ok:true, results: todos, cortado: cortado };
}

function conciliarPagosMP(e, horas) {
  if (!MP_ACCESS_TOKEN) return { ok:false, error:'MP_ACCESS_TOKEN no configurado' };
  var desde = new Date(Date.now() - (Number(horas) || 48) * 3600 * 1000).toISOString();
  var hasta = new Date().toISOString();
  var rango = function(campo, d) { return '&range=' + campo + '&begin_date=' + encodeURIComponent(d) + '&end_date=' + encodeURIComponent(hasta); };
  var r = _mpBuscarTodos('sort=date_created&criteria=desc&status=approved' + rango('date_created', desde));
  if (!r.ok) { _registrarError('conciliarPagosMP', 'Búsqueda de pagos falló (' + r.code + ')'); return { ok:false }; }
  var res = { revisados:0, confirmados:0, reembolsos:0 };
  var deMP = function(pago) { return String(pago.external_reference || '').indexOf('vsb-') === 0; };
  // Pagos ya anotados en algún pedido: no hace falta volver a abrir la pestaña Pedidos por cada uno
  var anotados = {};
  try {
    var shP = hoja('Pedidos'), cN = TABS['Pedidos'].map(function(c) { return c.k; }).indexOf('notas');
    shP.getDataRange().getValues().slice(1).forEach(function(f) {
      String(f[cN] || '').replace(/pago MP (\d+)/g, function(_, id) { anotados[id] = 1; return _; });
    });
  } catch (ex) { _registrarError('conciliarPagosMP', ex); }
  var vistos = {};
  r.results.forEach(function(pago) {
    if (!deMP(pago)) return;
    vistos[pago.id] = 1;
    res.revisados++;
    if (!anotados[String(pago.id)]) {
      var x = _confirmarPagoMP(pago);
      if (x.estado === 'confirmado' || x.estado === 'monto_distinto') res.confirmados++;
    }
    if (Number(pago.transaction_amount_refunded) > 0) {
      var y = _reembolsoMP(pago);
      if (y && y.estado === 'reembolso_parcial') res.reembolsos++;
    }
  });
  var desde15 = new Date(Date.now() - 15 * 86400 * 1000).toISOString();
  // Reembolsos parciales de pagos más viejos que el período: el pago sigue «approved» pero cambió hace poco
  var rp = _mpBuscarTodos('sort=date_last_updated&criteria=desc&status=approved' + rango('date_last_updated', desde15));
  (rp.results || []).forEach(function(pago) {
    if (!deMP(pago) || vistos[pago.id] || !(Number(pago.transaction_amount_refunded) > 0)) return;
    var y = _reembolsoMP(pago);
    if (y && y.estado === 'reembolso_parcial') res.reembolsos++;
  });
  ['refunded', 'charged_back'].forEach(function(st) {
    var r2 = _mpBuscarTodos('sort=date_last_updated&criteria=desc&status=' + st + rango('date_last_updated', desde15));
    if (!r2.ok) { _registrarError('conciliarPagosMP', 'Búsqueda de ' + st + ' falló (' + r2.code + ')'); return; }
    r2.results.forEach(function(pago) {
      if (!deMP(pago) || String(pago.status) !== st) return;
      var y = _reembolsoMP(pago);
      if (y && y.estado === 'reembolsado') res.reembolsos++;
    });
  });
  try { res.vencidos = _cancelarPendientesVencidos(); } catch(ex) { _registrarError('mp_vencidos', ex); }
  // Pedidos de Mercado Pago que siguen sin cobrar (últimos 15 días): se le pregunta a Mercado Pago por cada uno.
  // Cubre el aviso que no llegó, el pago en partes que quedó a medias y el «en proceso / rechazado» al día.
  try {
    _pendientesMP(12, 15).forEach(function(ref) {
      var x = _revisarPedidoMP(ref);
      if (x && x.ok && x.cambio && x.pagado) res.confirmados++;
    });
  } catch(ex) { _registrarError('mp_pendientes', ex); }
  try { res.canceladosBorrados = _canceladosBarrer().borrados.length; } catch(ex) { _registrarError('cancelados', ex); }
  return res;
}

// Pedidos de Mercado Pago que siguen Pendiente después de que venció el link (48 h + 1 h de margen):
// si MP no tiene ningún pago aprobado ni en proceso para esa referencia, pasan a Cancelado con una nota.
function _cancelarPendientesVencidos() {
  var limite = Date.now() - (MP_VENCE_HORAS + 1) * 3600000, n = 0;
  var lock = LockService.getScriptLock();
  if (!lock.tryLock(20000)) return 0;
  try {
    _olvidarHojas(['Pedidos']);   // releer: otra ejecución pudo confirmar un pago mientras se esperaba el lock
    var sh = hoja('Pedidos');
    var cols = TABS['Pedidos'].map(function(c) { return c.k; });
    var cEstado = cols.indexOf('estado'), cNotas = cols.indexOf('notas'), cFecha = cols.indexOf('fecha');
    var datos = sh.getDataRange().getValues();
    for (var i = 1; i < datos.length && n < 20; i++) {
      var notas = String(datos[i][cNotas] || ''), m = /MercadoPago · ref: (vsb-[\w\-]+)/.exec(notas);
      if (!m || String(datos[i][cEstado] || '').trim() !== 'Pendiente' || /pago MP \d+/.test(notas)) continue;
      var f = datos[i][cFecha], t = f instanceof Date ? f.getTime() : new Date(f).getTime();
      if (!t || isNaN(t) || t > limite) continue;
      var r = _mpGet('/v1/payments/search?external_reference=' + encodeURIComponent(m[1]));
      if (r.code !== 200 || !r.json) continue;                       // sin respuesta de MP: no se toca
      var vivo = (r.json.results || []).some(function(x) { return ['approved', 'pending', 'in_process', 'authorized'].indexOf(String(x.status)) >= 0; });
      if (vivo) continue;
      sh.getRange(i + 1, cEstado + 1).setValue('Cancelado');
      sh.getRange(i + 1, cNotas + 1).setValue(notas + ' · Cancelado solo: venció el link de pago (' + MP_VENCE_HORAS + ' h)');
      n++;
    }
  } finally { lock.releaseLock(); }
  return n;
}

// Ejecutar UNA vez a mano desde el editor de Apps Script (pide autorización).
function instalarConciliacion() {
  ScriptApp.getProjectTriggers().forEach(function(t) {
    if (t.getHandlerFunction() === 'conciliarPagosMP') ScriptApp.deleteTrigger(t);
  });
  ScriptApp.newTrigger('conciliarPagosMP').timeBased().everyMinutes(30).create();
  return 'Conciliación instalada: cada 30 minutos';
}

// ─── MIS COMPRAS (página pública por email) ──────────────────
// Devuelve solo lo necesario para listar: nunca dirección, DNI ni teléfono.
function _estadoPagoWeb(estado, metodo, notas) {
  var e = String(estado || '').toLowerCase();
  // Pedido de MP que se canceló solo porque venció el link: no es un pago rechazado (auditoría v37)
  if (e === 'cancelado' && /venció el link de pago/.test(String(notas || ''))) return 'Link de pago vencido';
  // Cancelado por el cliente desde la web: devuelto por MP, devolución por banco pendiente o sin cobrar
  if (e === 'cancelado' && _esCancelClienteNota(notas)) {
    if (/Reembolsado por Mercado Pago|devoluci[oó]n hecha/i.test(String(notas))) return 'PAGO DEVUELTO';
    if (/DEVOLVER \$/.test(String(notas))) return 'DEVOLUCIÓN EN CURSO';
    return 'PEDIDO CANCELADO';
  }
  if (/Reembolsado por Mercado Pago|Contracargo de Mercado Pago/.test(String(notas || ''))) return 'PAGO REEMBOLSADO';
  if (e === 'cancelado') return 'PAGO RECHAZADO';
  if (e === 'confirmado' || e === 'en camino' || e === 'entregado') return 'PAGO CONFIRMADO';
  return 'PENDIENTE DE PAGO';
}

// ─── CUENTAS DE CLIENTES DE LA TIENDA (pestaña Usuarios) ─────
// El navegador manda SHA-256(clave+email); acá se guarda con sal: "s1$<sal>$<hash>".
// Los hashes viejos sin "s1$" siguen entrando y se convierten solos.
function _hojaUsuarios() {
  var spreadsheet = ss();
  var sh = spreadsheet.getSheetByName('Usuarios');
  if (!sh) {
    sh = spreadsheet.insertSheet('Usuarios');
    sh.appendRow(['Fecha registro', 'Email', 'Nombre', 'Hash contraseña', 'Email confirmado']);
    sh.setFrozenRows(1);
  }
  return sh;
}
function _buscarUsuario(sh, email) {
  var datos = sh.getDataRange().getValues();
  for (var i = 1; i < datos.length; i++)
    if (String(datos[i][1] || '').trim().toLowerCase() === email) return { fila: i + 1, datos: datos[i] };
  return null;
}
function tiendaRegistrar(p) {
  var email = String(p.email || '').trim().toLowerCase(), nombre = String(p.nombre || '').trim().slice(0, 80);
  var hash = String(p.hash || '').trim();
  if (!nombre || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || !hash) return { ok:false, error:'Nombre, email y contraseña requeridos' };
  var errReg = _antiabusoRegistro(p);
  if (errReg) return { ok:false, error: errReg };
  var lock = LockService.getScriptLock(); lock.waitLock(15000);
  try {
    var sh = _hojaUsuarios(), u = _buscarUsuario(sh, email);
    if (u && u.datos[4]) return { ok:false, error:'email_taken' };
    if (u) { sh.getRange(u.fila, 3).setValue(nombre); sh.getRange(u.fila, 4).setValue(_hashClave(hash)); }
    else {
      sh.appendRow([Utilities.formatDate(new Date(), 'GMT-3', 'dd/MM/yyyy HH:mm'), email, nombre, _hashClave(hash), '']);
      try { agregar('Clientes', { nombre: nombre, email: email, origen: 'web', notas: 'cuenta web' }); } catch (ex) { _registrarError('cliente_cuenta', ex); }
    }
  } finally { lock.releaseLock(); }
  // La cuenta queda activa cuando confirma el código que le llega al email
  var aviso = _codigoEnviar(email, nombre, 'cuenta');
  return { ok:true, verificar:true, email: email, aviso: aviso };
}
function tiendaLogin(p) {
  var email = String(p.email || '').trim().toLowerCase(), hash = String(p.hash || '').trim();
  if (!email || !hash) return { ok:false, error:'Faltan datos' };
  if (String(p.website || '').trim()) return { ok:false, error:'No se pudo iniciar sesión.' };   // honeypot
  if (!_limite('login_tienda_' + email, 10, 900)) return { ok:false, error:'Demasiados intentos. Esperá 15 minutos.' };
  if (_bloqueado('login_tienda_' + email, 5)) return { ok:false, error: MSJ_BLOQUEO };
  var sh = _hojaUsuarios(), u = _buscarUsuario(sh, email);
  if (!u) return { ok:false, error:'Usuario no encontrado' };
  var v = _verificarClave(u.datos[3], hash);
  if (!v.ok) { _falloSumar('login_tienda_' + email, 900); return { ok:false, error:'Contraseña incorrecta' }; }
  _falloLimpiar('login_tienda_' + email);
  if (v.actualizar) { var nh = _hashClave(hash); sh.getRange(u.fila, 4).setValue(nh); u.datos[3] = nh; }
  if (!u.datos[4]) {
    var aviso = _codigoEnviar(email, u.datos[2], 'cuenta');
    return { ok:true, verificar:true, nombre: u.datos[2], email: email, aviso: aviso };
  }
  return { ok:true, nombre: u.datos[2], email: email, token: _sesionCrear(u) };
}
function tiendaCambiarClave(p) {
  var email = String(p.email || '').trim().toLowerCase();
  var viejo = String(p.oldHash || '').trim(), nuevo = String(p.newHash || '').trim();
  if (!email || !viejo || !nuevo) return { ok:false, error:'Faltan datos' };
  if (!_limite('cambio_tienda_' + email, 10, 900)) return { ok:false, error:'Demasiados intentos. Esperá 15 minutos.' };
  var sh = _hojaUsuarios(), u = _buscarUsuario(sh, email);
  if (!u) return { ok:false, error:'Usuario no encontrado' };
  if (_bloqueado('login_tienda_' + email, 5)) return { ok:false, error: MSJ_BLOQUEO };
  if (!_verificarClave(u.datos[3], viejo).ok) { _falloSumar('login_tienda_' + email, 900); return { ok:false, error:'Contraseña actual incorrecta' }; }
  _falloLimpiar('login_tienda_' + email);
  var nh = _hashClave(nuevo);
  sh.getRange(u.fila, 4).setValue(nh); u.datos[3] = nh;
  return u.datos[4] ? { ok:true, token: _sesionCrear(u) } : { ok:true };
}

// ─── SESIÓN DE CLIENTES DE LA TIENDA ─────────────────────────
// La cuenta se confirma con un código que llega al email: así nadie ve compras ajenas creando una cuenta
// con un email que no es suyo. La sesión es un token firmado que dura 60 días y deja de valer si cambia
// la contraseña. Mis compras, el seguimiento y subir comprobantes la piden.
var SESION_DIAS = 60;
var _SECRETO_MEM = '';
function _secretoSesion() {
  if (_SECRETO_MEM) return _SECRETO_MEM;
  var props = PropertiesService.getScriptProperties();
  var s = props.getProperty('SESION_SECRETO') || '';
  if (!s) {
    s = _sha256(Utilities.getUuid() + ':' + Utilities.getUuid() + ':' + Date.now());
    if (props.setProperty) props.setProperty('SESION_SECRETO', s);
  }
  return (_SECRETO_MEM = s);
}
function _firma(datos) { var s = _secretoSesion(); return _sha256(s + ':' + datos + ':' + s).slice(0, 40); }
function _sesionCrear(u) {
  var email = String(u.datos[1]).trim().toLowerCase(), exp = Date.now() + SESION_DIAS * 86400000;
  return 'ses1.' + encodeURIComponent(email) + '.' + exp + '.' + _firma(email + ':' + exp + ':' + String(u.datos[3]).slice(-12));
}
// Email de una sesión válida (cuenta confirmada y contraseña sin cambiar), o ''
function _sesionEmail(token) {
  // "ses1.<email>.<vence>.<firma>": el email tiene puntos, así que se lee desde el final
  var t = String(token || '').split('.');
  if (t.length < 4 || t[0] !== 'ses1') return '';
  var firma = t.pop(), exp = Number(t.pop()), email = '';
  try { email = decodeURIComponent(t.slice(1).join('.')).trim().toLowerCase(); } catch (e) { return ''; }
  if (!email || !(exp > Date.now())) return '';
  var u = _buscarUsuario(_hojaUsuarios(), email);
  if (!u || !u.datos[4]) return '';
  return _firma(email + ':' + exp + ':' + String(u.datos[3]).slice(-12)) === firma ? email : '';
}
function _claveComprobante(numero, email) {
  return _firma('comp:' + String(numero || '').trim().toLowerCase() + ':' + String(email || '').trim().toLowerCase()).slice(0, 24);
}

// Código de 6 números por email (30 minutos, 5 intentos, hasta 4 envíos por hora)
function _codigoEnviar(email, nombre, motivo) {
  if (!_limite('codigo_envio_' + email, 4, 3600)) return 'Ya te mandamos varios códigos. Esperá un rato y revisá también el correo no deseado.';
  try { if (MailApp.getRemainingDailyQuota() < 1) return 'No pudimos mandar el email ahora. Escribinos por WhatsApp.'; } catch (e) {}
  var codigo = String(100000 + Math.floor(Math.random() * 900000));
  CacheService.getScriptCache().put('codigo_' + _md5(email), _sha256(codigo + ':' + email), 1800);
  _falloLimpiar('codigo_' + email);
  var clave = motivo === 'clave';
  try {
    MailApp.sendEmail({ to: email, name: 'Virtual Shop Baires',
      subject: codigo + ' es tu código de Virtual Shop Baires',
      htmlBody: '<div style="font-family:Arial,sans-serif;max-width:440px;color:#222">' +
        '<p>Hola' + (nombre ? ' ' + _escHtmlGs(nombre) : '') + ',</p>' +
        '<p>' + (clave ? 'Para elegir una contraseña nueva' : 'Para confirmar tu cuenta y ver tus compras') + ', ingresá este código en la web:</p>' +
        '<p style="font-size:30px;font-weight:bold;letter-spacing:6px;margin:18px 0">' + codigo + '</p>' +
        '<p style="color:#666;font-size:13px">Vence en 30 minutos. Si no lo pediste vos, ignorá este email: tu cuenta sigue igual.</p>' +
        '<p>Virtual Shop Baires</p></div>' });
  } catch (e) { _registrarError('codigo_email', e); return 'No pudimos mandar el email. Probá de nuevo en un rato.'; }
  return '';
}
function _codigoError(email, codigo) {
  if (_bloqueado('codigo_' + email, 5)) return 'Demasiados intentos. Pedí un código nuevo.';
  var c = CacheService.getScriptCache(), k = 'codigo_' + _md5(email), guardado = c.get(k);
  if (!guardado) return 'El código venció. Pedí uno nuevo.';
  if (guardado !== _sha256(String(codigo || '').replace(/\D/g, '') + ':' + email)) { _falloSumar('codigo_' + email, 1800); return 'El código no es correcto.'; }
  c.remove(k); _falloLimpiar('codigo_' + email);
  return '';
}
function _usuarioConfirmar(sh, u) {
  if (u.datos[4]) return;
  var f = Utilities.formatDate(new Date(), 'GMT-3', 'dd/MM/yyyy HH:mm');
  sh.getRange(u.fila, 5).setValue(f); u.datos[4] = f;
}
function tiendaVerificarEmail(p) {
  var email = String(p.email || '').trim().toLowerCase(), hash = String(p.hash || '').trim();
  if (!email || !p.codigo || !hash) return { ok:false, error:'Faltan datos' };
  var sh = _hojaUsuarios(), u = _buscarUsuario(sh, email);
  if (!u) return { ok:false, error:'No encontramos esa cuenta.' };
  if (_bloqueado('login_tienda_' + email, 5)) return { ok:false, error: MSJ_BLOQUEO };
  // Se confirma junto con la contraseña: si alguien re-registró este email con otra clave antes de que el
  // dueño confirme, el código no le sirve a nadie para quedarse con la cuenta (el dueño usa "olvidé mi contraseña")
  if (!_verificarClave(u.datos[3], hash).ok) {
    _falloSumar('login_tienda_' + email, 900);
    return { ok:false, error:'La contraseña no coincide. Si no la recordás, usá «¿Olvidaste tu contraseña?».' };
  }
  var err = _codigoError(email, p.codigo);
  if (err) return { ok:false, error: err };
  _usuarioConfirmar(sh, u);
  return { ok:true, nombre: u.datos[2], email: email, token: _sesionCrear(u) };
}
// Igual con o sin cuenta: no revela qué emails están registrados
function tiendaOlvideClave(p) {
  var email = String(p.email || '').trim().toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return { ok:false, error:'Revisá el email.' };
  if (String(p.website || '').trim()) return { ok:true };
  var u = _buscarUsuario(_hojaUsuarios(), email);
  if (u) { var err = _codigoEnviar(email, u.datos[2], 'clave'); if (err) return { ok:false, error: err }; }
  return { ok:true };
}
function tiendaNuevaClave(p) {
  var email = String(p.email || '').trim().toLowerCase(), hash = String(p.hash || '').trim();
  if (!email || !hash || !p.codigo) return { ok:false, error:'Faltan datos' };
  var sh = _hojaUsuarios(), u = _buscarUsuario(sh, email);
  if (!u) return { ok:false, error:'El código no es correcto.' };
  var err = _codigoError(email, p.codigo);
  if (err) return { ok:false, error: err };
  var nh = _hashClave(hash);
  sh.getRange(u.fila, 4).setValue(nh); u.datos[3] = nh;
  _falloLimpiar('login_tienda_' + email);
  _usuarioConfirmar(sh, u);   // el código llegó a su email: la cuenta queda confirmada
  return { ok:true, nombre: u.datos[2], email: email, token: _sesionCrear(u) };
}
function tiendaMisPedidos(p) {
  var email = _sesionEmail(p.token);
  if (!email) return { ok:false, error:'sesion' };
  return misPedidos({ email: email });
}

// ─── ACTIVIDAD DE LA CUENTA (v41): resumen de compras, favoritos y productos vistos ─────────
// Los favoritos y lo visto se guardan en el navegador y, con la cuenta abierta, también acá (pestaña
// Actividad, en Supabase) para verlos desde cualquier dispositivo. Favoritos: gana el cambio más nuevo
// (favT, ms); si ese navegador nunca sincronizó (favT 0) se suman a los de la cuenta. Vistos: por
// producto se queda con la mayor cantidad y la fecha más nueva (mandar lo mismo dos veces no suma).
var ACT_MAX_FAVS = 200, ACT_MAX_VISTOS = 60;
function _actClave(v) {
  if (typeof v === 'number' && isFinite(v)) return v;                   // favoritos viejos guardados por id
  return String(v == null ? '' : v).replace(/[\u0000-\u001f<>"`]/g, '').trim().slice(0, 220);
}
function _actFavs(a) {
  var vistos = {}, out = [];
  (Array.isArray(a) ? a : []).forEach(function(v) {
    var k = _actClave(v);
    if (k === '' || vistos[String(k)] || out.length >= ACT_MAX_FAVS) return;
    vistos[String(k)] = 1; out.push(k);
  });
  return out;
}
function _actVistos(a) {
  var por = {};
  (Array.isArray(a) ? a : []).forEach(function(v) {
    if (!v || typeof v !== 'object') return;
    var k = String(_actClave(v.k)); if (!k) return;
    var n = Math.min(9999, Math.max(1, Math.floor(Number(v.n) || 1)));
    var t = Math.min(Date.now() + 60000, Math.max(0, Number(v.t) || 0));
    var y = por[k];
    por[k] = y ? { k: k, n: Math.max(y.n, n), t: Math.max(y.t, t) } : { k: k, n: n, t: t };
  });
  return Object.keys(por).map(function(k) { return por[k]; })
    .sort(function(x, y) { return y.t - x.t; }).slice(0, ACT_MAX_VISTOS);
}
function _actLeerJSON(s) { try { var v = JSON.parse(String(s || '')); return Array.isArray(v) ? v : []; } catch (e) { return []; } }
function _actPagado(o) { return o.estadoPago === 'PAGO CONFIRMADO'; }

function tiendaMiActividad(p) {
  var email = _sesionEmail(p.token);
  if (!email) return { ok:false, error:'sesion' };
  if (!_limite('act_' + email, 30, 600)) return { ok:false, error:'Demasiadas consultas. Esperá unos minutos.' };

  var libro = ss(), sh = libro.getSheetByName('Actividad');
  if (!sh) {
    sh = libro.insertSheet('Actividad');
    sh.appendRow(['Email', 'Favoritos', 'Favoritos (cambio)', 'Vistos', 'Actualizado']);
    sh.setFrozenRows(1);
  }
  var d = sh.getDataRange().getValues(), fila = 0;
  for (var r = 1; r < d.length; r++) if (String(d[r][0] || '').trim().toLowerCase() === email) { fila = r + 1; break; }
  var favs = fila ? _actFavs(_actLeerJSON(d[fila - 1][1])) : [];
  var favT = fila ? (Number(d[fila - 1][2]) || 0) : 0;
  var vistosAntes = fila ? _actVistos(_actLeerJSON(d[fila - 1][3])) : [];

  var favsAntes = JSON.stringify(favs), favTAntes = favT;
  if (Array.isArray(p.favoritos)) {
    var tCli = Number(p.favT) || 0, enviados = _actFavs(p.favoritos);
    // Un reloj adelantado no bloquea los cambios de los otros dispositivos: la fecha se toma como «ahora»
    if (tCli > favT) { favs = enviados; favT = Math.min(tCli, Date.now()); }
    else if (!tCli && enviados.length) {
      var unidos = _actFavs(favs.concat(enviados));
      if (unidos.length !== favs.length) { favs = unidos; favT = Date.now(); }
    }
  }
  var vistos = _actVistos(vistosAntes.concat(Array.isArray(p.vistos) ? p.vistos : []));
  if (JSON.stringify(favs) !== favsAntes || favT !== favTAntes || JSON.stringify(vistos) !== JSON.stringify(vistosAntes)) {
    var nueva = [email, JSON.stringify(favs), favT, JSON.stringify(vistos), new Date()];
    if (fila) sh.getRange(fila, 1, 1, 5).setValues([nueva]); else sh.appendRow(nueva);
  }

  // Compras (solo si las pide «Mi cuenta»; las sincronizaciones de fondo no gastan el límite de consultas):
  // las mismas que «Mis compras»; lo gastado cuenta solo los pedidos con el pago confirmado
  if (!p.compras) return { ok: true, favoritos: favs, favT: favT, vistos: vistos };
  var mp = misPedidos({ email: email }), compras = mp.ok ? mp.orders : [];
  var pagadas = compras.filter(_actPagado);
  var gastado = pagadas.reduce(function(acc, o) { return acc + (Number(o.total) || 0); }, 0);
  return {
    ok: true, favoritos: favs, favT: favT, vistos: vistos,
    resumen: { compras: pagadas.length, pedidos: compras.length, gastado: Math.round(gastado), ultima: compras.length ? compras[0].fecha : '' },
    compras: compras.slice(0, 3).map(function(o) {
      return { numero: o.numero, fecha: o.fecha, productos: o.productos, total: o.total, estadoPedido: o.estadoPedido, estadoPago: o.estadoPago };
    }),
    comprasError: mp.ok ? '' : (mp.error || '')
  };
}

// ─── VISITAS DE LA WEB (estadísticas para la oficina) ────────
// La tienda avisa una vez por navegador y por día: solo la fuente, si es la primera vez y si vino de un anuncio.
// Nada de IP, email ni identificadores. Se cuentan en la caché (sin el lock del script, para no demorar
// los pedidos) y se pasan a la pestaña Visitas cada 10 minutos o cuando la oficina pide el resumen.
var VIS_FUENTES = ['instagram', 'facebook', 'google', 'tiktok', 'whatsapp', 'email', 'ia', 'otros', 'directo'];
var VIS_ENC = ['Fecha', 'Visitas', 'Nuevos', 'Desde anuncios'].concat(VIS_FUENTES).concat(['Actualizado']);
function _visFuente(f) { f = String(f || '').trim().toLowerCase(); return VIS_FUENTES.indexOf(f) >= 0 ? f : 'otros'; }
function _visDia(t) { return Utilities.formatDate(t ? new Date(t) : new Date(), 'America/Argentina/Buenos_Aires', 'yyyy-MM-dd'); }
function _visFecha(v) {
  if (v instanceof Date) return Utilities.formatDate(v, 'America/Argentina/Buenos_Aires', 'yyyy-MM-dd');
  var s = String(v || '').trim(), m = s.match(/^(\d{4}-\d{2}-\d{2})/);
  return m ? m[1] : '';
}
function _visClaves(dia) {
  return ['v', 'n', 'p'].concat(VIS_FUENTES.map(function(f) { return 'f_' + f; })).map(function(k) { return 'vis_' + dia + '_' + k; });
}

function tiendaVisita(p) {
  // Tope contra el inflado de números: 300 visitas por minuto (la web real está muy por debajo)
  if (!_limite('vis_global_' + Math.floor(Date.now() / 60000), 300, 120)) return { ok: true };
  var c = CacheService.getScriptCache(), dia = _visDia();
  var suma = ['vis_' + dia + '_v', 'vis_' + dia + '_f_' + _visFuente(p.f)];
  if (String(p.n) === '1') suma.push('vis_' + dia + '_n');
  if (String(p.pago) === '1') suma.push('vis_' + dia + '_p');
  var antes = c.getAll(suma), nuevo = {};
  suma.forEach(function(k) { nuevo[k] = String((parseInt(antes[k] || '0', 10) || 0) + 1); });
  c.putAll(nuevo, 21600);
  if (Date.now() - (Number(c.get('vis_volcado')) || 0) > 600000) _visVolcar();
  return { ok: true };
}

// Pasa lo acumulado en la caché (hoy y ayer, por si cruzó la medianoche) a la pestaña Visitas
function _visVolcar() {
  var lock = LockService.getScriptLock();
  if (!lock.tryLock(100)) return false;                       // hay un pedido o un volcado en curso: se hace después
  try {
    var c = CacheService.getScriptCache();
    c.put('vis_volcado', String(Date.now()), 21600);
    var dias = [_visDia(), _visDia(Date.now() - 864e5)], deltas = {};
    dias.forEach(function(dia) {
      var claves = _visClaves(dia), val = c.getAll(claves), hay = false, d = {};
      claves.forEach(function(k) { var n = parseInt(val[k] || '0', 10) || 0; d[k.slice(('vis_' + dia + '_').length)] = n; if (n) hay = true; });
      if (hay) { c.removeAll(claves); deltas[dia] = d; }
    });
    if (!Object.keys(deltas).length) return true;
    var libro = ss(), sh = libro.getSheetByName('Visitas');
    if (!sh) { sh = libro.insertSheet('Visitas'); sh.appendRow(VIS_ENC); sh.setFrozenRows(1); }
    var datos = sh.getDataRange().getValues();
    Object.keys(deltas).forEach(function(dia) {
      var d = deltas[dia], fila = 0;
      for (var r = 1; r < datos.length; r++) if (_visFecha(datos[r][0]) === dia) { fila = r + 1; break; }
      var prev = fila ? datos[fila - 1] : [];
      var n = function(i) { return Number(prev[i]) || 0; };
      var nueva = [dia, n(1) + d.v, n(2) + d.n, n(3) + d.p]
        .concat(VIS_FUENTES.map(function(f, i) { return n(4 + i) + (d['f_' + f] || 0); }))
        .concat([new Date()]);
      if (fila) sh.getRange(fila, 1, 1, nueva.length).setValues([nueva]);
      else { sh.appendRow(nueva); datos.push(nueva); }
    });
    return true;
  } catch (e) {
    return false;
  } finally { lock.releaseLock(); }
}

// Solo lectura, para la oficina (mismo token del panel): visitas por día y por fuente de los últimos N días
function visitasResumen(p) {
  var dias = Math.max(1, Math.min(90, parseInt(p.dias, 10) || 30));
  _visVolcar();
  var sh = ss().getSheetByName('Visitas'), porDia = {};
  var datos = sh ? sh.getDataRange().getValues() : [];
  for (var r = 1; r < datos.length; r++) {
    var f = _visFecha(datos[r][0]);
    if (f) porDia[f] = datos[r];
  }
  var lista = [], tot = { visitas: 0, nuevos: 0, desdeAnuncios: 0, fuentes: {} }, inicio = '';
  VIS_FUENTES.forEach(function(f) { tot.fuentes[f] = 0; });
  Object.keys(porDia).sort().some(function(f) { inicio = f; return true; });
  for (var i = dias - 1; i >= 0; i--) {
    var dia = _visDia(Date.now() - i * 864e5), fila = porDia[dia] || [];
    var n = function(k) { return Number(fila[k]) || 0; };
    var item = { fecha: dia, visitas: n(1), nuevos: n(2), desdeAnuncios: n(3), fuentes: {} };
    VIS_FUENTES.forEach(function(f, j) { item.fuentes[f] = n(4 + j); tot.fuentes[f] += n(4 + j); });
    tot.visitas += item.visitas; tot.nuevos += item.nuevos; tot.desdeAnuncios += item.desdeAnuncios;
    lista.push(item);
  }
  return {
    ok: true, desde: lista[0].fecha, hasta: lista[lista.length - 1].fecha, inicioMedicion: inicio,
    dias: lista, totales: tot,
    nota: 'Una visita = un navegador por día (no cuenta bots ni el panel). Fuente según utm_source, el clic del anuncio o la página de donde vino; «directo» sin origen. «Desde anuncios» = utm_medium cpc/paid/ads o gclid/ttclid/msclkid. Hora de Buenos Aires.'
  };
}

// ─── SEGUIMIENTO DE UN PEDIDO (order-status.html) ────────────
// Busca por número + email (los dos tienen que coincidir). No devuelve dirección ni DNI.
function _buscarPedidoWeb(numero, email) {
  var sh = ss().getSheetByName('Pedidos externos') || ss().getSheetByName('Pedidos Externos');
  if (!sh || sh.getLastRow() < 2) return null;
  var d = sh.getDataRange().getValues(), ix = _mapaPedidos(d[0]);
  if (ix.orderNumber === undefined || ix.email === undefined) return null;
  for (var r = 1; r < d.length; r++) {
    if (String(d[r][ix.orderNumber]).trim().toLowerCase() === String(numero).trim().toLowerCase() && String(d[r][ix.email] || '').trim().toLowerCase() === email)
      return { sh: sh, fila: r + 1, d: d[r], ix: ix, headers: d[0] };
  }
  return null;
}
function tiendaPedido(p) {
  var email = _sesionEmail(p.token);
  if (!email) return { ok:false, error:'sesion' };
  var numero = String(p.order || '').trim();
  if (!numero) return { ok:false, error:'Faltan parámetros' };
  if (!_limite('seguimiento_' + email, 30, 600)) return { ok:false, error:'Demasiadas consultas. Esperá unos minutos.' };
  var w = _buscarPedidoWeb(numero, email);
  if (w) {
    var c = function(k) { return w.ix[k] === undefined ? '' : w.d[w.ix[k]]; };
    var est = c('estado');
    var f = c('timestamp');
    return { ok:true, order: {
      numero: numero, fecha: (f instanceof Date) ? Utilities.formatDate(f, 'GMT-3', 'yyyy-MM-dd HH:mm') : f,
      nombre: c('nombre'), apellido: c('apellido'), email: email, metodoEntrega: c('metodoEntrega'),
      total: c('total'), estadoPago: _estadoPagoWeb(est, c('metodoPago'), c('observaciones')), estadoPedido: est,
      productos: [], urlComprobante: '', numeroSeguimiento: _limpiarSeguimiento(c('seguimiento')),
      cancelable: _cancelablePorCliente(est, c('seguimiento'))
    } };
  }
  var m = misPedidos({ email: email });   // pedidos de Mercado Pago (por referencia)
  var o = (m.orders || []).filter(function(x) { return String(x.numero).toLowerCase() === numero.toLowerCase(); })[0];
  if (!o) return { ok:false, error:'Pedido no encontrado' };
  return { ok:true, order: { numero: o.numero, fecha: o.fecha, email: email, metodoEntrega: o.metodoEntrega, total: o.total,
    estadoPago: o.estadoPago, estadoPedido: o.estadoPedido, productos: [], urlComprobante: '', numeroSeguimiento: o.seguimiento || '',
    cancelable: !!o.cancelable } };
}

// ─── CANCELACIÓN POR EL CLIENTE (Mis compras y seguimiento, pedido del dueño 18/12/2026) ─────
// El cliente puede cancelar su pedido mientras NO salió: estado Pendiente o Confirmado y sin número de seguimiento.
// En camino / Entregado (o con seguimiento cargado) ya no se puede: ni se muestra el botón ni lo acepta el servidor.
// Mercado Pago: primero se devuelven los pagos aprobados y se anulan los que están en proceso; si la devolución
// falla, el pedido NO cambia y se avisa a la tienda. Transferencia o efectivo ya cobrados: el pedido queda
// Cancelado con la nota «DEVOLVER $…» y aviso al dueño (la devolución por banco se hace a mano).
var ESTADOS_CANCELABLES = ['', 'Pendiente', 'Confirmado'];
function _cancelablePorCliente(estado, seguimiento) {
  return ESTADOS_CANCELABLES.indexOf(String(estado == null ? '' : estado).trim()) >= 0 && !String(seguimiento == null ? '' : seguimiento).trim();
}
function _esCancelClienteNota(notas) { return /cancelado por el cliente/i.test(String(notas || '')); }

function _mpEnviar(metodo, path, cuerpo, idem) {
  var r = UrlFetchApp.fetch('https://api.mercadopago.com' + path, {
    method: metodo, muteHttpExceptions: true, contentType: 'application/json',
    headers: { Authorization: 'Bearer ' + MP_ACCESS_TOKEN, 'X-Idempotency-Key': idem },
    payload: JSON.stringify(cuerpo || {})
  });
  var j = null;
  try { j = JSON.parse(r.getContentText()); } catch (e) {}
  return { code: r.getResponseCode(), json: j };
}

// Devuelve TODOS los pagos aprobados de la referencia y anula los que siguen en proceso.
// Busca por referencia y además mira los ids anotados en el pedido (por si la búsqueda de MP todavía no los trae).
function _mpAnularPagosRef(ref, notas) {
  var res = { ok:true, devueltos:[], anulados:[] };
  if (!ref) return res;
  if (!MP_ACCESS_TOKEN) return { ok:false, error:'MP_ACCESS_TOKEN no configurado', devueltos:[], anulados:[] };
  var pagos = {}, b = _mpGet('/v1/payments/search?external_reference=' + encodeURIComponent(ref) + '&limit=50');
  if (b.code !== 200 || !b.json) return { ok:false, error:'no se pudo buscar los pagos (' + b.code + ')', devueltos:[], anulados:[] };
  (b.json.results || []).forEach(function(pg) { if (pg && pg.id) pagos[pg.id] = pg; });
  (String(notas || '').match(/pago MP \d+/g) || []).forEach(function(m) {
    var id = m.replace(/\D/g, '');
    if (pagos[id]) return;
    var g = _mpGet('/v1/payments/' + id);
    if (g.code === 200 && g.json) pagos[id] = g.json;
  });
  Object.keys(pagos).forEach(function(id) {
    var pg = pagos[id], st = String(pg.status || '');
    if (String(pg.external_reference || '') !== ref) return;   // nunca tocar un pago de otro pedido
    if (st === 'approved') {
      var d = _mpEnviar('post', '/v1/payments/' + id + '/refunds', {}, 'vsb-cancel-' + id);
      if (d.code === 200 || d.code === 201) res.devueltos.push({ id: id, monto: Number(pg.transaction_amount) || 0 });
      else { res.ok = false; res.error = 'MP no aceptó la devolución del pago ' + id + ' (' + d.code + (d.json && d.json.message ? ': ' + d.json.message : '') + ')'; }
    } else if (st === 'pending' || st === 'in_process' || st === 'authorized') {
      var c = _mpEnviar('put', '/v1/payments/' + id, { status: 'cancelled' }, 'vsb-anular-' + id);
      if (c.code === 200) res.anulados.push(id);
      else _registrarError('cancelar_pedido', 'No se pudo anular el pago en proceso ' + id + ' (' + c.code + ')');
    }
  });
  return res;
}

function _noCancelable(estado) {
  var e = String(estado || '').trim();
  if (e === 'Cancelado') return { ok:false, error:'Este pedido ya está cancelado.' };
  return { ok:false, error:'Este pedido ya fue enviado y no se puede cancelar desde la web. Si necesitás devolverlo, escribinos por WhatsApp o usá el botón de arrepentimiento.' };
}
function _fechaAR() { return Utilities.formatDate(new Date(), 'GMT-3', 'dd/MM/yyyy HH:mm'); }

// Pedido por transferencia / efectivo (pestaña «Pedidos externos»)
function _cancelarPedidoWeb(numero, email) {
  var w = _buscarPedidoWeb(numero, email);
  if (!w) return null;
  var c = function(k) { return w.ix[k] === undefined ? '' : w.d[w.ix[k]]; };
  var est = String(c('estado') || '').trim();
  if (String(est) === 'Eliminado') return null;
  if (!_cancelablePorCliente(est, c('seguimiento'))) return _noCancelable(est);
  if (w.ix.estado === undefined) return { ok:false, error:'No pudimos cancelar el pedido. Escribinos por WhatsApp.' };
  var cobrado = est === 'Confirmado', total = _numPrecio(c('total')) || 0;
  var medio = /efectivo/i.test(String(c('metodoPago') || '')) ? 'efectivo' : 'transferencia';
  var nota = 'Cancelado por el cliente desde la web (' + _fechaAR() + ')' + (cobrado ? ' · ⚠ DEVOLVER $' + total + ' (' + medio + ')' : '');
  w.sh.getRange(w.fila, w.ix.estado + 1).setValue('Cancelado');
  if (w.ix.observaciones !== undefined) {
    var obs = String(c('observaciones') || '');
    w.sh.getRange(w.fila, w.ix.observaciones + 1).setValue(((obs ? obs + ' | ' : '') + nota).slice(0, 5000));
  }
  _stockPorEstado(c('orderNumber') || numero, 'Cancelado', est);
  return { ok:true, numero: String(c('orderNumber') || numero), devolucion: cobrado ? medio : 'nada', monto: total,
    cliente: [c('nombre'), c('apellido')].join(' ').trim() };
}

// Pedido de Mercado Pago (pestaña «Pedidos», el email y la ref van en las notas)
function _cancelarPedidoMP(numero, email) {
  var sh = ss().getSheetByName('Pedidos');
  if (!sh || sh.getLastRow() < 2) return null;
  var cols = TABS['Pedidos'].map(function(x) { return x.k; });
  var cEstado = cols.indexOf('estado'), cNotas = cols.indexOf('notas'), cSeg = cols.indexOf('seguimiento');
  var datos = sh.getDataRange().getValues();
  for (var i = datos.length - 1; i >= 1; i--) {
    var notas = String(datos[i][cNotas] || '');
    if (((notas.match(/email: ([^\s·]+)/) || [])[1] || '').toLowerCase() !== email) continue;
    var ref = (notas.match(/ref: ([\w\-]+)/) || [])[1] || '';
    if (String(ref || datos[i][cols.indexOf('id')]).toLowerCase() !== numero.toLowerCase()) continue;
    var est = String(datos[i][cEstado] || '').trim();
    if (est === 'Eliminado') continue;
    if (!_cancelablePorCliente(est, cSeg >= 0 ? datos[i][cSeg] : '')) return _noCancelable(est);
    var cliente = datos[i][cols.indexOf('cliente')] || 'Cliente';
    var pg = _mpAnularPagosRef(ref, notas);
    if (!pg.ok) {
      _registrarError('cancelar_pedido', 'Ref ' + ref + ': ' + pg.error);
      avisarTelegram('⚠️ ' + cliente + ' quiso cancelar el pedido ' + ref + ' desde la web, pero no se pudo devolver el pago: ' + pg.error +
        (pg.devueltos.length ? '\nYa se devolvió: ' + pg.devueltos.map(function(x) { return x.id + ' ($' + x.monto + ')'; }).join(', ') : '') +
        '\nEl pedido NO se canceló: revisalo en Mercado Pago y en el CRM.');
      return { ok:false, error:'No pudimos devolver el pago automáticamente. Ya le avisamos a la tienda y te vamos a contactar.' };
    }
    var texto = ' · 🚫 Cancelado por el cliente desde la web (' + _fechaAR() + ')';
    pg.devueltos.forEach(function(x) { texto += ' · 💸 Reembolsado por Mercado Pago (reembolso MP ' + x.id + ')'; });
    pg.anulados.forEach(function(id) { texto += ' · pago MP ' + id + ' anulado'; });
    sh.getRange(i + 1, cEstado + 1).setValue('Cancelado');
    sh.getRange(i + 1, cNotas + 1).setValue(notas + texto);
    if (ref) _stockPorEstado(ref, 'Cancelado', est);
    var monto = pg.devueltos.reduce(function(s, x) { return s + x.monto; }, 0);
    return { ok:true, numero: ref || String(datos[i][cols.indexOf('id')]), devolucion: pg.devueltos.length ? 'mercadopago' : 'nada',
      monto: monto, cliente: cliente };
  }
  return null;
}

function tiendaCancelarPedido(p) {
  var email = _sesionEmail(p.token);
  if (!email) return { ok:false, error:'sesion' };
  var numero = String(p.order || '').trim().replace(/[^\w\-]/g, '').slice(0, 60);
  if (!numero) return { ok:false, error:'Faltan datos' };
  if (!_limite('cancelar_' + email, 6, 3600)) return { ok:false, error:'Demasiados intentos. Esperá un rato o escribinos por WhatsApp.' };
  var r = _conLock(function() {
    _olvidarHojas(['Pedidos externos', 'Pedidos', 'Stock vendido']);   // releer: la oficina pudo cambiarlo recién
    return _cancelarPedidoWeb(numero, email) || _cancelarPedidoMP(numero, email);
  });
  if (!r) return { ok:false, error:'Pedido no encontrado' };
  if (!r.ok) return r;

  var plata = r.devolucion === 'mercadopago' ? 'Mercado Pago devolvió $' + r.monto + ' (automático)'
            : r.devolucion === 'nada' ? 'No estaba cobrado: no hay nada que devolver'
            : '⚠ HAY QUE DEVOLVER $' + r.monto + ' por ' + r.devolucion + ' (pedile el CBU/alias al cliente)';
  avisarTelegram('🚫 Pedido cancelado por el cliente\n👤 ' + r.cliente + '\n✉️ ' + email + '\n🧾 ' + r.numero + '\n💰 ' + plata);
  avisarPush('🚫 Pedido cancelado por el cliente', r.cliente + ' · ' + r.numero, 'pedidos');
  var pesos = '$' + String(Math.round(Number(r.monto) || 0)).replace(/\B(?=(\d{3})+(?!\d))/g, '.');   // $45.000
  var detalle = r.devolucion === 'mercadopago' ? 'Mercado Pago ya te devolvió ' + pesos + ' al mismo medio con el que pagaste. Según tu banco o tarjeta, puede tardar unos días en verse.'
              : r.devolucion === 'nada' ? 'No se te cobró nada.'
              : 'Te vamos a contactar para devolverte ' + pesos + ' por ' + r.devolucion + '.';
  var msj = 'Cancelamos tu pedido. ' + detalle;
  try {
    MailApp.sendEmail({ to: email, name: 'Virtual Shop Baires', subject: 'Cancelamos tu pedido ' + r.numero,
      htmlBody: '<div style="font-family:Arial,sans-serif;max-width:440px;color:#222">' +
        '<p>Hola' + (r.cliente && r.cliente !== 'Cliente' ? ' ' + _escHtmlGs(String(r.cliente).split(' ')[0]) : '') + ',</p>' +
        '<p>Cancelamos tu pedido <b>' + _escHtmlGs(r.numero) + '</b>, como pediste desde la web.</p>' +
        '<p>' + _escHtmlGs(detalle) + '</p>' +
        '<p>Si fue un error o tenés dudas, respondé este email o escribinos por WhatsApp al +54 9 11 4945-7266.</p>' +
        '<p>Virtual Shop Baires</p></div>' });
  } catch (e) { _registrarError('cancelar_email', e); }
  return { ok:true, numero: r.numero, devolucion: r.devolucion, mensaje: msj };
}

// ¿La fila del pedido ya tiene comprobante? («Comprobante: <link>» al principio de Observaciones, o una columna de comprobante con link)
function _filaTieneComprobante(headers, fila, mapa) {
  var obs = mapa.observaciones !== undefined ? String(fila[mapa.observaciones] || '').trim() : '';
  if (/^Comprobante:\s*https:\/\//.test(obs)) return true;
  for (var i = 0; i < headers.length; i++)
    if (_normH(headers[i]).indexOf('comprobante') >= 0 && /^https:\/\//.test(String(fila[i] || '').trim())) return true;
  return false;
}

// Desde el CRM: adjuntar el comprobante que el cliente mandó por WhatsApp.
// Queda en la misma carpeta privada y con el mismo formato que cuando lo sube el cliente.
function extPedidoComprobante(p) {
  var row = parseInt(p.row, 10);
  if (!row || row < 2 || !p.fileBase64) return { ok:false, error:'Faltan datos' };
  var datos = String(p.fileBase64).replace(/^data:[^;]+;base64,/, '');
  if (datos.length > 7000000) return { ok:false, error:'El archivo es muy grande (máx. 5 MB).' };
  var mime = String(p.fileMimeType || 'image/jpeg');
  if (!/^(image\/(jpeg|png|webp|heic)|application\/pdf)$/.test(mime)) return { ok:false, error:'Subí una imagen o un PDF.' };
  var sh = ss().getSheetByName('Pedidos externos') || ss().getSheetByName('Pedidos Externos');
  if (!sh) return { ok:false, error:'Hoja no encontrada' };
  var headers = sh.getRange(1, 1, 1, sh.getLastColumn()).getValues()[0], mapa = _mapaPedidos(headers);
  if (mapa.observaciones === undefined || mapa.orderNumber === undefined) return { ok:false, error:'La hoja de pedidos no tiene la columna Observaciones' };
  var numero = String(sh.getRange(row, mapa.orderNumber + 1).getValue() || '');
  if (!numero || numero !== String(p.orderNumber || ''))
    return { ok:false, error:'El pedido cambió de lugar en la planilla. Tocá actualizar y volvé a intentar.' };
  var carpetas = DriveApp.getFoldersByName('VSB-Comprobantes');
  var carpeta = carpetas.hasNext() ? carpetas.next() : DriveApp.createFolder('VSB-Comprobantes');
  var url = carpeta.createFile(Utilities.newBlob(Utilities.base64Decode(datos), mime, numero.replace(/[^\w\-]/g, '') + '-comprobante-crm')).getUrl();
  var lock = LockService.getScriptLock();
  if (!lock.tryLock(10000)) return { ok:false, error:'El sistema está ocupado. Probá de nuevo en unos segundos.' };
  try {
    var obs = String(sh.getRange(row, mapa.observaciones + 1).getValue() || '').replace(/^Comprobante:\s*\S+\s*\|?\s*/, '');
    sh.getRange(row, mapa.observaciones + 1).setValue(('Comprobante: ' + url + (obs ? ' | ' + obs : '')).slice(0, 5000));
  } finally { lock.releaseLock(); }
  return { ok:true, url: url };
}

// ─── TAREA DIARIA (activador «backupDiario») ────────────────
// Ya NO hace copias de la planilla (pedido del dueño, 14/12/2026: «no la hagas más, quiero una sola»).
// Los datos del CRM viven en Supabase. Solo vacía la papelera vieja de productos.
function backupDiario() {
  try { if (_productosEnSupabase()) purgarProductosPapelera(); } catch (e) { _registrarError('tarea_diaria', e); }
  return 'Sin copias: solo se limpió la papelera de productos';
}

// Comprobante de transferencia: se guarda PRIVADO en Drive (carpeta "VSB-Comprobantes")
// y el link queda en las observaciones del pedido para verlo desde el CRM.
function tiendaComprobante(p) {
  var numero = String(p.orderNumber || '').trim(), email = _sesionEmail(p.token);
  // Sin sesión: solo con la clave que dio el pedido recién hecho (pantalla de confirmación del checkout)
  if (!email) {
    email = String(p.email || '').trim().toLowerCase();
    if (!email || !p.clave || String(p.clave) !== _claveComprobante(numero, email)) return { ok:false, error:'sesion' };
  }
  if (!numero || !p.fileBase64) return { ok:false, error:'Faltan datos requeridos' };
  var datos = String(p.fileBase64).replace(/^data:[^;]+;base64,/, '');
  if (datos.length > 7000000) return { ok:false, error:'El archivo es muy grande (máx. 5 MB).' };
  var mime = String(p.fileMimeType || 'image/jpeg');
  if (!/^(image\/(jpeg|png|webp|heic)|application\/pdf)$/.test(mime)) return { ok:false, error:'Subí una imagen o un PDF.' };
  if (!_limite('comprobante_' + email, 5, 3600)) return { ok:false, error:'Demasiados intentos. Esperá un rato.' };
  var w = _buscarPedidoWeb(numero, email);
  if (!w) return { ok:false, error:'Pedido no encontrado' };
  var carpetas = DriveApp.getFoldersByName('VSB-Comprobantes');
  var carpeta = carpetas.hasNext() ? carpetas.next() : DriveApp.createFolder('VSB-Comprobantes');
  var archivo = carpeta.createFile(Utilities.newBlob(Utilities.base64Decode(datos), mime, numero + '-comprobante'));
  var url = archivo.getUrl();
  if (w.ix.observaciones !== undefined) {
    var obs = String(w.d[w.ix.observaciones] || '');
    w.sh.getRange(w.fila, w.ix.observaciones + 1).setValue(('Comprobante: ' + url + (obs ? ' | ' + obs : '')).slice(0, 5000));
  }
  avisarTelegram('📎 Comprobante subido\nPedido ' + numero + '\n' + url);
  avisarPush('📎 Comprobante de pago recibido', 'Pedido ' + numero, 'pedidos', 'comp_' + numero + '_' + Math.floor(Date.now() / 600000));
  return { ok:true, message:'Comprobante recibido. Te avisaremos cuando confirmemos el pago.' };
}

function misPedidos(p) {
  var email = String(p.email || '').trim().toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return { ok:false, error:'Email inválido' };
  if (!_limite('mis_' + email, 20, 600) || !_limite('mis_global_' + Math.floor(Date.now() / 60000), 120, 120))
    return { ok:false, error:'Demasiadas consultas. Esperá unos minutos.' };

  var orders = [];
  var ssO = ss();

  // Pedidos de la web (transferencia / efectivo)
  var sh = ssO.getSheetByName('Pedidos externos') || ssO.getSheetByName('Pedidos Externos');
  if (sh && sh.getLastRow() >= 2) {
    var d = sh.getDataRange().getValues();
    var ix = _mapaPedidos(d[0]);
    var col = function(r, k) { return ix[k] === undefined ? '' : d[r][ix[k]]; };
    for (var r = 1; r < d.length; r++) {
      if (String(col(r, 'email') || '').trim().toLowerCase() !== email) continue;
      var estado = col(r, 'estado');
      if (String(estado).trim() === 'Eliminado') continue;
      orders.push({
        numero:        col(r, 'orderNumber'),
        fecha:         col(r, 'timestamp'),
        productos:     col(r, 'productos'),
        total:         col(r, 'total'),
        metodoPago:    col(r, 'metodoPago'),
        metodoEntrega: col(r, 'metodoEntrega'),
        estadoPedido:  estado,
        estadoPago:    _estadoPagoWeb(estado, col(r, 'metodoPago'), col(r, 'observaciones')),
        seguimiento:   _limpiarSeguimiento(col(r, 'seguimiento')),
        cancelable:    _cancelablePorCliente(estado, col(r, 'seguimiento'))
      });
    }
  }

  // Pedidos de Mercado Pago (pestaña Pedidos, el email va en las notas)
  var shM = ssO.getSheetByName('Pedidos');
  if (shM && shM.getLastRow() >= 2) {
    var cols = TABS['Pedidos'].map(function(c) { return c.k; });
    var dm = shM.getDataRange().getValues();
    for (var m = 1; m < dm.length; m++) {
      var notas = String(dm[m][cols.indexOf('notas')] || '');
      if (((notas.match(/email: ([^\s·]+)/) || [])[1] || '').toLowerCase() !== email) continue;
      var refM = (notas.match(/ref: ([\w\-]+)/) || [])[1] || dm[m][cols.indexOf('id')];
      var est = dm[m][cols.indexOf('estado')];
      if (String(est).trim() === 'Eliminado') continue;
      orders.push({
        numero:        refM,
        fecha:         dm[m][cols.indexOf('fecha')],
        productos:     dm[m][cols.indexOf('detalle')],
        total:         dm[m][cols.indexOf('monto')],
        metodoPago:    'mercadopago',
        metodoEntrega: '',
        estadoPedido:  est,
        estadoPago:    _estadoPagoWeb(est, 'mercadopago', notas),
        seguimiento:   _limpiarSeguimiento(dm[m][cols.indexOf('seguimiento')]),
        cancelable:    _cancelablePorCliente(est, dm[m][cols.indexOf('seguimiento')])
      });
    }
  }

  orders.forEach(function(o) { if (o.fecha instanceof Date) o.fecha = o.fecha.toISOString(); });
  orders.sort(function(a, b) { return String(b.fecha) > String(a.fecha) ? 1 : -1; });
  return { ok:true, orders: orders.slice(0, 50) };
}

// Número de seguimiento del envío (v38): un código (letras, números, espacios, guiones) o el link https del correo.
// Se guarda como texto corto; nunca nada que se pueda tomar como fórmula ni como HTML.
function _limpiarSeguimiento(v) {
  var s = String(v == null ? '' : v).replace(/[\u0000-\u001f<>"'`]/g, '').replace(/\s+/g, ' ').trim().slice(0, 200);
  if (/^https?:\/\//i.test(s)) return /^https:\/\/[^\s]+$/i.test(s) ? s : '';
  return s.replace(/[^\wÁÉÍÓÚÑáéíóúñ .:#\/\-]/g, '').replace(/^[=+\-@]+/, '').slice(0, 60).trim();
}

function extPedidoActualizar(p) {
  var row   = parseInt(p.row, 10);
  var campo = String(p.campo||'').trim().toLowerCase();
  var valor = p.valor;

  if (!row || !campo) return { ok:false, error:'Faltan parámetros (row, campo)' };
  if (campo === 'seguimiento') valor = _limpiarSeguimiento(valor);

  var sh = ss().getSheetByName('Pedidos externos') || ss().getSheetByName('Pedidos Externos');
  if (!sh) return { ok:false, error:'Hoja no encontrada' };

  var headers = sh.getRange(1, 1, 1, sh.getLastColumn()).getValues()[0];
  var mapa    = _mapaPedidos(headers);
  if (campo === 'seguimiento' && mapa.seguimiento === undefined) {   // la pestaña todavía no tiene la columna: va al final
    sh.getRange(1, headers.length + 1).setValue('seguimiento');
    headers = headers.concat(['seguimiento']);
    mapa = _mapaPedidos(headers);
  }
  var canon   = Object.keys(PED_ALIAS).filter(function(k) { return k.toLowerCase() === campo; })[0];
  var colIdx  = (canon && mapa[canon] !== undefined) ? mapa[canon] + 1 : -1;
  if (colIdx < 0) {
    for (var i = 0; i < headers.length; i++) {
      if (_normH(headers[i]) === _normH(campo)) { colIdx = i + 1; break; }
    }
  }
  if (colIdx < 0) return { ok:false, error:'Campo no encontrado: ' + campo };

  // Confirmar que la fila es ese pedido
  if (p.orderNumber && mapa.orderNumber !== undefined &&
      String(sh.getRange(row, mapa.orderNumber + 1).getValue()) !== String(p.orderNumber))
    return { ok:false, error:'El pedido cambió de lugar en la planilla. Tocá actualizar y volvé a intentar.' };

  // Transferencia: no se puede marcar pagada sin comprobante cargado (lo sube el cliente o se adjunta desde el CRM).
  // «En camino» y «Entregado» también cuentan como cobrado: desde un pedido sin pagar piden el comprobante igual.
  var COBRADOS = ['Confirmado', 'En camino', 'Entregado'];
  if (canon === 'estado' && COBRADOS.indexOf(String(valor).trim()) >= 0 && mapa.metodoPago !== undefined) {
    var filaV = sh.getRange(row, 1, 1, sh.getLastColumn()).getValues()[0];
    var yaCobrado = mapa.estado !== undefined && COBRADOS.indexOf(String(filaV[mapa.estado] || '').trim()) >= 0;
    if (!yaCobrado && /transfer/i.test(String(filaV[mapa.metodoPago] || '')) && !_filaTieneComprobante(headers, filaV, mapa))
      return { ok:false, error:'Falta el comprobante de la transferencia. Tocá «Confirmar pago» para adjuntarlo.', falta:'comprobante' };
  }

  // Lock: si el dueño y la oficina cambian el mismo pedido a la vez, no se pisan
  var lock = LockService.getScriptLock();
  if (!lock.tryLock(10000)) return { ok:false, error:'El sistema está ocupado. Probá de nuevo en unos segundos.' };
  try {
    if (p.orderNumber && mapa.orderNumber !== undefined &&
        String(sh.getRange(row, mapa.orderNumber + 1).getValue()) !== String(p.orderNumber))
      return { ok:false, error:'El pedido cambió de lugar en la planilla. Tocá actualizar y volvé a intentar.' };
    var anterior = canon === 'estado' ? String(sh.getRange(row, colIdx).getValue() || '').trim() : '';
    sh.getRange(row, colIdx).setValue(valor);
    // Fecha de cancelación: se anota al cancelar y se borra si el pedido vuelve a otro estado
    var esCanc = /^cancelado$/i.test(String(valor).trim());
    if (canon === 'estado' && esCanc !== /^cancelado$/i.test(anterior)) {
      try { _fechaCancelWeb(sh, row, esCanc ? new Date() : ''); } catch (exF) { _registrarError('cancelado_fecha', exF); }
    }
    if (canon === 'estado' && mapa.orderNumber !== undefined) _stockPorEstado(sh.getRange(row, mapa.orderNumber + 1).getValue(), valor, anterior);
  } finally { lock.releaseLock(); }
  return { ok:true };
}

// ─── COMPROBANTES DE PAGO (Google Drive) ─────────────────────

function comprobanteSubir(p) {
  if (!p.data) return '';

  // Si no hay carpeta Drive configurada, guardar URL inline en el pedido
  if (!COMPROB_FOLDER_ID) {
    if (p.pedidoId) actualizar('Pedidos', { id:p.pedidoId, comprobante:'[imagen subida sin Drive]' });
    return '';
  }

  var data = String(p.data);
  var mime = (data.match(/^data:([^;]+)/)||[])[1] || 'image/jpeg';
  var ext  = mime.indexOf('png')>=0 ? 'png' : (mime.indexOf('pdf')>=0 ? 'pdf' : 'jpg');
  var blob = Utilities.newBlob(
    Utilities.base64Decode(data.replace(/^data:[^,]*,/,'')),
    mime,
    'comprobante_' + Utilities.formatDate(new Date(),'GMT-3','yyyyMMdd_HHmmss') + '.' + ext
  );
  // Privado (v38): antes quedaba «cualquiera con el enlace». El CRM lo abre con la cuenta dueña del Drive,
  // igual que los comprobantes que sube el cliente desde la tienda (carpeta VSB-Comprobantes, también privados).
  var file = DriveApp.getFolderById(COMPROB_FOLDER_ID).createFile(blob);
  var url = 'https://drive.google.com/file/d/' + file.getId() + '/view';
  if (p.pedidoId) actualizar('Pedidos', { id:p.pedidoId, comprobante:url });
  avisarTelegram('📎 Comprobante subido' + (p.pedidoId ? ' (pedido '+p.pedidoId+')' : ''));
  avisarPush('📎 Comprobante de pago recibido', p.pedidoId ? 'Pedido ' + p.pedidoId : 'Revisalo en Comprobantes', 'comprobantes');
  return url;
}

// ─── LOGIN DEL PANEL CRM ─────────────────────────────────────

function loginPanel(p) {
  var stored = PropertiesService.getScriptProperties().getProperty('PANEL_PASS');
  if (!stored) return { ok:false, error:'Contraseña no configurada. Agregá PANEL_PASS en las propiedades del script.' };

  // Navegadores RECONOCIDOS (ya entraron bien antes y tienen su llave secreta): cuentan solo
  // sus propios errores, así nadie de afuera puede dejar al dueño sin poder entrar.
  // Navegadores desconocidos: máx 10 claves equivocadas en 15 min EN TOTAL entre todos
  // (no por navegador: así no se puede adivinar la clave rotando navegadores).
  var cache = CacheService.getScriptCache();
  var dev = p.dispositivo ? _dispositivoValido(p.dispositivo) : null;
  var contador = dev ? 'panel_login_d_' + String(dev.datos[0]).slice(0, 16) : 'panel_login';
  if (_bloqueado(contador, 10)) return { ok:false, error: dev
    ? 'Demasiados intentos fallidos desde este navegador. Esperá 15 minutos.'
    : 'Demasiados intentos fallidos. Esperá 15 minutos o entrá desde un navegador donde ya hayas ingresado antes.' };

  if (String(p.clave || '') !== String(stored)) {
    _falloSumar(contador, 900);
    return { ok:false, error:'Contraseña incorrecta.' };
  }

  // Éxito: limpiar contador y emitir token
  _falloLimpiar(contador);
  if (dev) { try { dev.sh.getRange(dev.fila, 6).setValue(_ingresosDispositivo(dev) + 1); } catch (e) {} }
  var token = Utilities.getUuid();
  cache.put('panel_' + token, '1', SESION_PANEL_SEG);
  var out = { ok:true, token: token };
  // Desde el 1er ingreso correcto el navegador queda reconocido (llave secreta). El ingreso
  // automático sin clave lo decide el navegador recién a partir del 3er ingreso.
  if (String(p.confiar || '') === '1' && !dev) {
    try { out.dispositivo = _crearDispositivo(p.navegador); } catch (e) { _registrarError('dispositivo', e); }
  }
  return out;
}

// ─── DISPOSITIVOS DE CONFIANZA DEL PANEL ─────────────────────
// Un navegador de confianza guarda una llave larga y aleatoria (nunca la contraseña).
// En la pestaña "Dispositivos" solo queda el hash de la llave. Se invalida sola si cambia
// PANEL_PASS, si no se usa en DISP_DIAS días, o con "Salir" en ese navegador.
// Pedido del dueño (28/12/2026): la sesión queda abierta en el celu y en la compu a la vez y se renueva sola;
// se cierra solo con «Salir», al cambiar la clave o a los 90 días sin usar ese navegador. Por eso el navegador
// queda reconocido desde el primer ingreso correcto con la clave (antes: desde el tercero) y vence a los 90 días.
// El pase de cada ingreso dura 6 h (lo máximo que guarda CacheService); al vencer, el navegador pide otro con su llave.
var DISP_DIAS = 90, DISP_MAX = 30, DISP_INGRESOS_PARA_CONFIAR = 1, SESION_PANEL_SEG = 21600;
// Ingresos con clave de una llave (filas creadas antes de esta columna ya eran de confianza)
function _ingresosDispositivo(d) {
  var v = d.datos[5];
  return (v === '' || v === undefined || v === null) ? DISP_INGRESOS_PARA_CONFIAR : (Number(v) || 0);
}
function _hojaDispositivos() {
  var sh = ss().getSheetByName('Dispositivos');
  if (!sh) {
    sh = ss().insertSheet('Dispositivos');
    sh.appendRow(['Llave (hash)', 'Creado', 'Último uso', 'Clave (hash)', 'Navegador', 'Ingresos con clave']);
    sh.setFrozenRows(1);
  }
  return sh;
}
function _claveHashPanel() {
  return _sha256('vsb-panel:' + (PropertiesService.getScriptProperties().getProperty('PANEL_PASS') || ''));
}
function _crearDispositivo(navegador) {
  var llave = (Utilities.getUuid() + Utilities.getUuid()).replace(/-/g, '').toLowerCase();
  var lock = LockService.getScriptLock(); lock.waitLock(15000);
  try {
    var sh = _hojaDispositivos();
    sh.appendRow([_sha256(llave), new Date(), new Date(), _claveHashPanel(), String(navegador || '').slice(0, 120), 1]);
    _podarDispositivos(sh);
  } finally { lock.releaseLock(); }
  return llave;
}
// Tope de navegadores reconocidos (DISP_MAX). Antes salían los más viejos por fecha de alta, así que un celu o
// una compu de uso diario podía quedar afuera solo por ser el primero que se registró. Ahora salen primero los
// que ya no valen (vencidos o de una clave anterior) y después los que hace más que no se usan. El que se acaba
// de crear (última fila) nunca se toca.
function _podarDispositivos(sh) {
  var sobran = sh.getLastRow() - 1 - DISP_MAX;
  if (sobran <= 0) return;
  var datos = sh.getDataRange().getValues(), clave = _claveHashPanel(), limite = Date.now() - DISP_DIAS * 86400000, cand = [];
  for (var i = 1; i < datos.length - 1; i++) {
    var uso = new Date(datos[i][2]).getTime() || 0;
    cand.push({ fila: i + 1, uso: uso, muerto: (uso < limite || String(datos[i][3]) !== clave) ? 1 : 0 });
  }
  cand.sort(function (a, b) { return (b.muerto - a.muerto) || (a.uso - b.uso); });
  cand.slice(0, sobran).map(function (c) { return c.fila; })
      .sort(function (a, b) { return b - a; })               // de abajo hacia arriba: no se corren las filas
      .forEach(function (f) { sh.deleteRow(f); });
}
function _buscarDispositivo(llave) {
  if (!/^[a-f0-9]{64}$/.test(String(llave || ''))) return null;
  var h = _sha256(llave), sh = _hojaDispositivos(), datos = sh.getDataRange().getValues();
  for (var i = 1; i < datos.length; i++) if (String(datos[i][0]) === h) return { sh: sh, fila: i + 1, datos: datos[i] };
  return null;
}
// Llave de navegador válida (existe, no venció y es de la contraseña actual) o null
function _dispositivoValido(llave) {
  var d = _buscarDispositivo(llave);
  if (!d) return null;
  var vencido = new Date(d.datos[2]).getTime() < Date.now() - DISP_DIAS * 86400000;
  return (vencido || String(d.datos[3]) !== _claveHashPanel()) ? null : d;
}
function loginDispositivo(p) {
  if (!_limite('disp_global_' + Math.floor(Date.now() / 60000), 60, 120))
    return { ok:false, error:'Demasiados intentos. Probá de nuevo en un minuto.' };
  var d = _buscarDispositivo(p.dispositivo);
  if (!d) return { ok:false, error:'dispositivo' };
  var vencido = new Date(d.datos[2]).getTime() < Date.now() - DISP_DIAS * 86400000;
  if (vencido || String(d.datos[3]) !== _claveHashPanel()) {
    d.sh.deleteRow(d.fila);
    return { ok:false, error:'dispositivo' };
  }
  if (_ingresosDispositivo(d) < DISP_INGRESOS_PARA_CONFIAR) return { ok:false, error:'pocos_ingresos' };
  d.sh.getRange(d.fila, 3).setValue(new Date());
  var token = Utilities.getUuid();
  CacheService.getScriptCache().put('panel_' + token, '1', SESION_PANEL_SEG);
  return { ok:true, token: token };
}
function olvidarDispositivo(p) {
  var d = _buscarDispositivo(p.dispositivo);
  if (d) d.sh.deleteRow(d.fila);
  return { ok:true };
}

function verifyPanel(p) {
  if (!p.token) return { ok:false };
  var val = CacheService.getScriptCache().get('panel_' + p.token);
  return { ok: val === '1' };
}


// ─── CLIENTES AUTOMÁTICOS ────────────────────────────────────
// Cada compra (transferencia, efectivo o Mercado Pago) suma o completa al cliente en la pestaña Clientes.
// agregar() ya deduplica por email → teléfono → nombre y solo completa los campos vacíos. Nunca frena la compra.
function _clienteDesdeCompra(p) {
  try {
    var email = String(p.email || '').trim().toLowerCase().slice(0, 120);
    var tel = String(p.telefono || '').slice(0, 40);
    var nombre = String(p.nombre || '').trim().slice(0, 80);
    if (!email && !tel) return;
    var dir = [p.calle, p.numeroCalle].filter(String).join(' ') + (p.piso ? ', piso ' + p.piso : '');
    agregar('Clientes', {
      nombre: nombre, apellido: String(p.apellido || '').trim().slice(0, 80), email: email, telefono: tel,
      dni: String(p.dni || '').slice(0, 20), ciudad: String(p.localidad || '').slice(0, 80), provincia: String(p.provincia || '').slice(0, 60),
      direccion: dir.trim().slice(0, 160), cp: String(p.cp || '').slice(0, 12), origen: 'web', notas: 'compra web'
    });
  } catch (e) { _registrarError('cliente_compra', e); }
}

// ─── AVISOS "VOLVIÓ EL STOCK" ────────────────────────────────
// La tienda guarda el pedido de aviso; cuando el producto vuelve a tener stock se manda un email
// (si dejó email) y en el CRM aparece para avisarle por WhatsApp con un toque.
function avisoStockGuardar(p) {
  if (String(p.website || '').trim()) return { ok:true };                       // trampa para robots
  var nombre = String(p.nombre || '').trim().slice(0, 80);
  var wa = String(p.whatsapp || '').replace(/\D/g, '');
  var email = String(p.email || '').trim().toLowerCase().slice(0, 120);
  var producto = String(p.producto || '').trim().slice(0, 200);
  var categoria = String(p.categoria || '').trim().slice(0, 80);
  if (nombre.length < 2) return { ok:false, error:'Escribí tu nombre.' };
  if (!/^\d{10,15}$/.test(wa)) return { ok:false, error:'Revisá el WhatsApp: con código de área, sin 0 ni 15.' };
  if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return { ok:false, error:'Revisá el email.' };
  if (!producto) return { ok:false, error:'Falta el producto.' };
  if (!_limite('aviso_' + wa, 8, 3600) || !_limite('aviso_global_' + Math.floor(Date.now() / 600000), 60, 700))
    return { ok:false, error:'Demasiados pedidos seguidos. Probá en un rato.' };
  var lock = LockService.getScriptLock(); lock.waitLock(15000);
  try {
    var sh = hoja('Avisos'), d = sh.getDataRange().getValues(), cols = TABS['Avisos'].map(function(c) { return c.k; });
    var iW = cols.indexOf('whatsapp'), iP = cols.indexOf('producto'), iE = cols.indexOf('estado'), iM = cols.indexOf('email');
    for (var i = 1; i < d.length; i++) {
      if (String(d[i][iW]).replace(/\D/g, '') === wa && String(d[i][iP]).trim().toLowerCase() === producto.toLowerCase() && String(d[i][iE]) !== 'Avisado') {
        if (email && !d[i][iM]) sh.getRange(i + 1, iM + 1).setValue(email);
        return { ok:true, repetido:true };
      }
    }
    agregar('Avisos', { nombre: nombre, whatsapp: wa, email: email, producto: producto, categoria: categoria, estado: 'Esperando' });
  } finally { lock.releaseLock(); }
  return { ok:true };
}

// Se ejecuta sola cada 30 minutos (ver instalarAvisosStock). Manda el email a quien lo dejó.
function revisarAvisosStock() {
  var cat = _sbLeerCatalogo(), conStock = {};
  cat.productos.forEach(function(pr) { if ((pr.variantes || []).length) conStock[_normKey(pr.nombre)] = true; });   // la clave pública solo ve variantes con stock
  var sh = hoja('Avisos'), d = sh.getDataRange().getValues(), cols = TABS['Avisos'].map(function(c) { return c.k; });
  var ix = {}; cols.forEach(function(k, i) { ix[k] = i; });
  var enviados = 0;
  for (var i = 1; i < d.length; i++) {
    var fila = d[i];
    if (String(fila[ix.estado]) === 'Avisado' || fila[ix.mail] || !fila[ix.email]) continue;
    if (!conStock[_normKey(fila[ix.producto])]) continue;
    if (MailApp.getRemainingDailyQuota() < 2) break;
    var nombre = String(fila[ix.nombre] || '').split(' ')[0];
    var producto = String(fila[ix.producto]);
    var link = 'https://virtualshopbaires.com.ar/productos.html?buscar=' + encodeURIComponent(producto);
    try {
      MailApp.sendEmail({
        to: String(fila[ix.email]),
        subject: '¡Volvió a entrar! ' + producto,
        name: 'Virtual Shop Baires',
        htmlBody: '<div style="font-family:Arial,sans-serif;font-size:15px;color:#1a1a2e;max-width:520px">' +
          '<p>Hola ' + _escHtmlGs(nombre) + ',</p>' +
          '<p>Te avisamos que volvimos a tener <strong>' + _escHtmlGs(producto) + '</strong>.</p>' +
          '<p><a href="' + link + '" style="display:inline-block;background:#CC1212;color:#fff;padding:12px 20px;border-radius:10px;text-decoration:none;font-weight:bold">Verlo en la tienda</a></p>' +
          '<p>Si querés reservarlo, respondé este email o escribinos por WhatsApp al <a href="https://wa.me/5491149457266">11 4945-7266</a>.</p>' +
          '<p>¡Gracias!<br>Virtual Shop Baires</p></div>'
      });
      sh.getRange(i + 1, ix.mail + 1).setValue(new Date());
      enviados++;
    } catch (e) { _registrarError('aviso_mail', e); }
  }
  return enviados;
}
function _escHtmlGs(t) { return String(t || '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;'); }

// Ejecutar UNA vez a mano desde el editor (▶ Ejecutar): activa la revisión automática cada 30 minutos.
// Google pide permiso para enviar emails desde esta cuenta.
function instalarAvisosStock() {
  ScriptApp.getProjectTriggers().forEach(function(t) { if (t.getHandlerFunction() === 'revisarAvisosStock') ScriptApp.deleteTrigger(t); });
  ScriptApp.newTrigger('revisarAvisosStock').timeBased().everyMinutes(30).create();
  return 'Avisos de stock activados (cada 30 minutos). Emails disponibles hoy: ' + MailApp.getRemainingDailyQuota();
}
