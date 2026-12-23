/* Service Worker — VSB CRM / Operaciones */
const CACHE_NAME = 'vsb-crm-v49';

const PRECACHE_URLS = [
  '/crm/panel.css',
  '/crm/icon-crm.png?v=3',
];

// Dominios que NUNCA se cachean
const NETWORK_ONLY_DOMAINS = [
  'script.google.com',
  'googleapis.com',
  'cdnjs.cloudflare.com',
  'supabase.co/rest/',     // datos del CRM: siempre los de ahora
  'supabase.co/functions/',
];

function isNetworkOnly(url) {
  return NETWORK_ONLY_DOMAINS.some(d => url.includes(d));
}

self.addEventListener('install', event => {
  event.waitUntil(
    caches.open(CACHE_NAME).then(cache =>
      cache.addAll(PRECACHE_URLS).catch(() => {})
    )
  );
  self.skipWaiting();
});

self.addEventListener('activate', event => {
  event.waitUntil(
    caches.keys().then(keys =>
      Promise.all(
        // El estado de las notificaciones (secreto y avisos ya mostrados) sobrevive a las actualizaciones:
        // si se borraba, los avisos de los últimos minutos se volvían a mostrar
        keys.filter(k => k !== CACHE_NAME && k !== ESTADO_PUSH).map(k => caches.delete(k))
      )
    )
  );
  self.clients.claim();
});

self.addEventListener('fetch', event => {
  const { request } = event;
  const url = request.url;

  if (request.method !== 'GET') return;

  // APIs dinámicas: siempre red
  if (isNetworkOnly(url)) return;

  // Navegación HTML: siempre la versión nueva del servidor. GitHub Pages manda max-age=600 y el
  // navegador reusaba la página vieja hasta 10 minutos (los cambios "no aparecían"): no-store lo evita.
  if (request.mode === 'navigate') {
    event.respondWith(
      fetch(request, { cache: 'no-store' }).catch(() =>
        caches.match(request).then(r => r || caches.match('/crm/panel.html'))
      )
    );
    return;
  }

  // Recursos estáticos del CRM: caché primero, actualizar en background
  event.respondWith(
    caches.match(request).then(cached => {
      const networkFetch = fetch(request).then(response => {
        if (response && response.status === 200 && response.type !== 'opaque') {
          caches.open(CACHE_NAME).then(cache => cache.put(request, response.clone()));
        }
        return response;
      }).catch(() => cached);

      return cached || networkFetch;
    })
  );
});

// ─── NOTIFICACIONES DE VENTAS ───────────────────────────────
// El aviso llega vacío; acá se pide el detalle al servidor y se muestra.
const CRM_URL = 'https://script.google.com/macros/s/AKfycbwovdDoOyb7WN-Hw-WpThWqpTCOWVHxuzaaTt1PH3lwiJ8ju_PigCFVgsEiRrbgE3dN/exec';
const ESTADO_PUSH = 'vsb-push-estado';

async function estadoAvisos(nuevo) {
  const c = await caches.open(ESTADO_PUSH);
  if (nuevo !== undefined) return c.put('/mostrados', new Response(JSON.stringify(nuevo)));
  const r = await c.match('/mostrados');
  try { return r ? JSON.parse(await r.text()) : null; } catch (e) { return null; }
}

// Cada aviso que llega muestra UNA sola novedad (la más vieja que todavía no se mostró) y nunca
// repite una ya mostrada: así una venta llega una sola vez aunque entren dos avisos juntos.
async function mostrarAvisos() {
  const sub = await self.registration.pushManager.getSubscription();
  const est = (await estadoAvisos()) || { desde: Date.now() - 10 * 60 * 1000, ids: [] };
  let eventos = [], hayServidor = false;
  try {
    const c = await caches.open(ESTADO_PUSH), g = await c.match('/secreto');
    const secreto = g ? await g.text() : '';
    // El servidor entrega cada novedad una sola vez a este dispositivo (aunque dos avisos se atiendan a la vez)
    const r = await fetch(CRM_URL + '?action=push_pendientes&endpoint=' + encodeURIComponent(sub ? sub.endpoint : '') +
                          '&secreto=' + encodeURIComponent(secreto) + '&desde=' + (est.desde || 0) + '&_=' + Date.now());
    const d = await r.json();
    if (d && d.ok) { eventos = d.eventos || []; hayServidor = true; }
  } catch (e) {}
  const vistos = new Set(est.ids || []);
  // Lo que ya está en la pantalla tampoco se repite
  try { (await self.registration.getNotifications()).forEach(n => { if (/^vsb-(?!silencio)/.test(n.tag || '')) vistos.add(n.tag.slice(4)); }); } catch (e) {}
  const pendientes = eventos.filter(e => e.ts > (est.desde || 0) && !vistos.has(e.id)).sort((a, b) => a.ts - b.ts);
  let e = pendientes[0];
  if (!e && !hayServidor) e = { id: 'gen' + Date.now(), ts: Date.now(), t: '🛒 Novedad en la tienda', b: 'Abrí el CRM para ver el detalle.', s: 'pedidos' };
  if (!e) {
    // Ya se mostró todo: el navegador exige mostrar algo, así que se muestra en silencio y se cierra enseguida
    const tag = 'vsb-silencio';
    await self.registration.showNotification('Virtual Shop', { tag, silent: true, renotify: false });
    const abiertas = await self.registration.getNotifications({ tag });
    abiertas.forEach(n => n.close());
    return;
  }
  vistos.add(e.id);
  await estadoAvisos({ desde: est.desde || 0, ids: [...vistos].slice(-60) });
  await self.registration.showNotification(e.t, {
    body: e.b, tag: 'vsb-' + e.id, icon: '/crm/icon-crm.png?v=3', badge: '/crm/icon-crm.png?v=3',
    vibrate: [180, 80, 180], renotify: true, data: { s: e.s || 'pedidos' }
  });
}

// Los avisos se atienden de a uno (si llegan dos juntos no se pisan)
let colaAvisos = Promise.resolve();
self.addEventListener('push', event => {
  colaAvisos = colaAvisos.then(mostrarAvisos).catch(() => {});
  event.waitUntil(colaAvisos);
});

self.addEventListener('notificationclick', event => {
  event.notification.close();
  event.waitUntil((async () => {
    const lista = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    const abierta = lista.find(c => new URL(c.url).pathname.startsWith('/crm/'));
    if (abierta) { await abierta.focus(); return; }
    await self.clients.openWindow('/crm/panel.html');
  })());
});
