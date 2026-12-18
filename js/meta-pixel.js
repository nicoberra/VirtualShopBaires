/* Medición de Virtual Shop Baires: píxel de Meta + Google Analytics 4 (si hay ID configurado).
 * Eventos: PageView (todas las páginas), ViewContent (ver producto), AddToCart, InitiateCheckout,
 * Contact (botones y links de WhatsApp) y Purchase (con valor en ARS).
 * - El id de cada producto (content_ids / item_id) es su slug: el mismo que el feed
 *   /api/feed/virtualshopbaires.csv, el feed de Google y la dirección /producto/<slug>/.
 * - La compra lleva eventID «pedido-<id>»: el CRM manda la misma compra por la API de Conversiones
 *   con ese mismo id, así Meta no la cuenta dos veces.
 * - GA4: el ID se lee de la variable GA4_MEASUREMENT_ID de Vercel (vía /api/config). Si no existe,
 *   no se carga nada de Google.
 * El ID del píxel es público (no es una clave secreta). */
(function () {
  var META_PIXEL_ID = '1446799197056704'; // píxel propio de la cuenta de anuncios (portfolio Virtual Shop Baires, 2026-11-18)

  // Mismo slug que tools/generar_seo.py y api/_lib/catalogo.js
  window.vsbIdProducto = function (nombre) {
    var t = String(nombre || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '')
      .replace(/[^a-z0-9\s]/g, '').replace(/\s+/g, ' ').trim().replace(/\s+/g, '-').replace(/-+/g, '-').replace(/^-|-$/g, '');
    if (t.length > 70) { t = t.slice(0, 70); var i = t.lastIndexOf('-'); if (i > 0) t = t.slice(0, i); }
    return t || 'producto';
  };

  var hayPixel = /^\d{6,20}$/.test(META_PIXEL_ID);
  if (hayPixel) {
    !function (f, b, e, v, n, t, s) {
      if (f.fbq) return; n = f.fbq = function () { n.callMethod ? n.callMethod.apply(n, arguments) : n.queue.push(arguments); };
      if (!f._fbq) f._fbq = n; n.push = n; n.loaded = !0; n.version = '2.0'; n.queue = [];
      t = b.createElement(e); t.async = !0; t.src = v; s = b.getElementsByTagName(e)[0]; s.parentNode.insertBefore(t, s);
    }(window, document, 'script', 'https://connect.facebook.net/en_US/fbevents.js');
    fbq('init', META_PIXEL_ID);
    fbq('track', 'PageView');
  }

  /* ---------- Google Analytics 4 (solo si hay ID) ---------- */
  var gaCola = [];            // eventos que llegan antes de saber si hay GA4
  var gaEstado = 'esperando'; // esperando | activo | apagado
  function gaEnviar(nombre, params) {
    if (gaEstado === 'activo') { try { window.gtag('event', nombre, params); } catch (e) {} }
    else if (gaEstado === 'esperando') gaCola.push([nombre, params]);
  }
  function gaIniciar(id) {
    if (!/^G-[A-Z0-9]{4,20}$/.test(id || '')) { gaEstado = 'apagado'; gaCola = []; return; }
    var s = document.createElement('script'); s.async = true;
    s.src = 'https://www.googletagmanager.com/gtag/js?id=' + encodeURIComponent(id);
    document.head.appendChild(s);
    window.dataLayer = window.dataLayer || [];
    window.gtag = function () { window.dataLayer.push(arguments); };
    window.gtag('js', new Date());
    window.gtag('config', id);
    gaEstado = 'activo';
    gaCola.forEach(function (x) { window.gtag('event', x[0], x[1]); }); gaCola = [];
  }
  try {
    var guardado = JSON.parse(sessionStorage.getItem('vsb_cfg') || 'null');
    if (guardado && typeof guardado.ga4 === 'string') gaIniciar(guardado.ga4);
    else fetch('/api/config', { credentials: 'omit' }).then(function (r) { return r.ok ? r.json() : {}; })
      .then(function (c) { var id = (c && c.ga4) || ''; try { sessionStorage.setItem('vsb_cfg', JSON.stringify({ ga4: id })); } catch (e) {} gaIniciar(id); })
      .catch(function () { gaIniciar(''); });
  } catch (e) { gaIniciar(''); }

  // Evento de Meta → evento de comercio de GA4
  var GA_NOMBRE = { ViewContent: 'view_item', AddToCart: 'add_to_cart', InitiateCheckout: 'begin_checkout',
    Purchase: 'purchase', Contact: 'generate_lead' };
  // Mismo id que el feed de Google (api/_lib/catalogo.js idGoogle): máx. 50 caracteres.
  function idGoogle(id) {
    var s = String(id || '');
    if (s.length <= 50) return s;
    var h = 0x811c9dc5;
    for (var i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 0x01000193) >>> 0; }
    var x = h.toString(16); while (x.length < 8) x = '0' + x;
    return s.slice(0, 41).replace(/-+$/, '') + '-' + x;
  }
  function gaItems(d) {
    var c = d.contents || [];
    if (!c.length && d.content_ids) c = d.content_ids.map(function (id) { return { id: id, quantity: 1 }; });
    return c.map(function (x) {
      var it = { item_id: idGoogle(x.id), quantity: Number(x.quantity) || 1 };
      if (x.item_price !== undefined) it.price = Number(x.item_price) || 0;
      if (x.name) it.item_name = x.name; else if (c.length === 1 && d.content_name) it.item_name = d.content_name;
      if (c.length === 1 && d.content_category) it.item_category = d.content_category;
      return it;
    });
  }

  // vsbPixel(evento, datos, idEvento): idEvento sirve para no contar dos veces la misma compra.
  window.vsbPixel = function (evento, datos, idEvento) {
    var d = {};
    try {
      var o = datos || {};
      for (var k in o) if (Object.prototype.hasOwnProperty.call(o, k)) d[k] = o[k];
      if (d.value !== undefined) { d.value = Math.round(Number(d.value) || 0); d.currency = 'ARS'; }
      if (hayPixel && window.fbq) {
        if (idEvento) fbq('track', evento, d, { eventID: String(idEvento) });
        else fbq('track', evento, d);
      }
    } catch (e) {}
    try {
      var nombre = GA_NOMBRE[evento]; if (!nombre) return;
      var p = {};
      if (d.value !== undefined) { p.value = d.value; p.currency = 'ARS'; }
      if (evento !== 'Contact') p.items = gaItems(d);
      else p.method = d.content_name || 'whatsapp';
      if (evento === 'Purchase' && idEvento) p.transaction_id = String(idEvento).replace(/^pedido-/, '');
      gaEnviar(nombre, p);
    } catch (e) {}
  };

  // Pasos del checkout (dónde se corta la compra): GA4 con su nombre y Meta como evento propio
  // (o estándar si se pasa metaEstandar, ej. AddPaymentInfo). Sin datos personales.
  window.vsbEvento = function (nombreGA, params, nombreMeta, metaEstandar) {
    var p = params || {};
    try { if (nombreMeta && hayPixel && window.fbq) fbq(metaEstandar ? 'track' : 'trackCustom', nombreMeta, p); } catch (e) {}
    try { gaEnviar(nombreGA, p); } catch (e) {}
  };

  // Contact: cualquier botón o link que abra WhatsApp (una vez cada 3 s como mucho, por los dobles clics)
  var ultimoContacto = 0;
  function contacto(origen) {
    var ahora = Date.now(); if (ahora - ultimoContacto < 3000) return; ultimoContacto = ahora;
    window.vsbPixel('Contact', { content_name: origen || 'whatsapp' });
  }
  window.vsbContacto = contacto;
  document.addEventListener('click', function (ev) {
    var a = ev.target && ev.target.closest && ev.target.closest('a[href*="wa.me"], a[href*="whatsapp.com"], a[href^="whatsapp:"], [data-contacto="whatsapp"]');
    if (a) contacto('whatsapp');
  }, true);
  // Botones que abren WhatsApp por código (window.open / location): se mira la dirección que abren
  try {
    var abrir = window.open;
    window.open = function (url) {
      if (/wa\.me|whatsapp\.com/i.test(String(url || ''))) contacto('whatsapp');
      return abrir.apply(window, arguments);
    };
  } catch (e) {}
})();
