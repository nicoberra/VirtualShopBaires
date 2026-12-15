/* Service Worker — Virtual Shop Baires (Tienda) */
const CACHE_NAME = 'vsb-store-v52';
const CACHE_FOTOS = 'vsb-fotos-v1';     // imágenes aparte, con tope de entradas
const MAX_FOTOS = 150;

// Recursos que no llevan ?v= en las páginas
const PRECACHE_FIJOS = [];
// Las páginas piden los JS/CSS con ?v= (ej. js/productos.js?v=26). Para que el precache guarde LAS MISMAS
// direcciones (y no una copia que nadie pide), se leen de productos.html al instalar: así no hay que
// tocar este archivo cada vez que se sube un ?v=.
const PAGINA_MOLDE = '/productos.html';

// Dominios que NUNCA se cachean (datos dinámicos, pagos, APIs)
const NETWORK_ONLY_DOMAINS = [
  'script.google.com',
  'googleapis.com',
  'mercadopago.com',
  'sdk.mercadopago.com',
  'http2.mlstatic.com',
  'www.mercadopago.com',
  'supabase.co/rest/',     // precios y stock: siempre los de ahora (antes se podían ver precios viejos)
  'supabase.co/functions/',
  'docs.google.com',
];

function isNetworkOnly(url) {
  return NETWORK_ONLY_DOMAINS.some(d => url.includes(d));
}

async function recursosDeLaPagina() {
  try {
    const html = await (await fetch(PAGINA_MOLDE, { cache: 'no-cache' })).text();
    const urls = [...html.matchAll(/(?:src|href)="\/?((?:js|css)\/[^"?#]+\.(?:js|css)\?v=[^"#]+)"/g)].map(m => '/' + m[1]);
    // logo.png también va con ?v= en las páginas; js/mejoras-ui.js lo cambia por logo.webp con el mismo ?v=
    const logo = html.match(/src="\/?(logo\.png\?v=[^"#]+)"/);
    if (logo) urls.push('/' + logo[1], '/' + logo[1].replace('logo.png', 'logo.webp'));
    return [...new Set(urls)];
  } catch (e) {
    return [];
  }
}

// ─── Install: pre-cachear app shell (las mismas URLs con ?v= que piden las páginas) ─────────────
self.addEventListener('install', event => {
  event.waitUntil((async () => {
    const cache = await caches.open(CACHE_NAME);
    const urls = [...PRECACHE_FIJOS, ...await recursosDeLaPagina()];
    // uno por uno: si falla uno, los demás igual quedan guardados
    await Promise.all(urls.map(u => cache.add(u).catch(() => {})));
  })());
  self.skipWaiting();
});

// ─── Activate: limpiar caches viejos ──────────────────────────────────────────
self.addEventListener('activate', event => {
  event.waitUntil(
    caches.keys().then(keys =>
      Promise.all(
        keys.filter(k => k !== CACHE_NAME && k !== CACHE_FOTOS).map(k => caches.delete(k))
      )
    )
  );
  self.clients.claim();
});

// Tope de fotos guardadas: se borran las más viejas (cache.keys() respeta el orden en que se guardaron)
let _recortando = null, _otraVez = false;
function recortarFotos() {
  if (_recortando) { _otraVez = true; return _recortando; }   // llegaron fotos mientras recortaba: se repite al terminar
  _recortando = caches.open(CACHE_FOTOS).then(async cache => {
    const keys = await cache.keys();
    const sobran = keys.length - MAX_FOTOS;
    for (let i = 0; i < sobran; i++) await cache.delete(keys[i]);
  }).catch(() => {}).finally(() => {
    _recortando = null;
    if (_otraVez) { _otraVez = false; recortarFotos(); }
  });
  return _recortando;
}

function esImagen(request, url) {
  return request.destination === 'image' || /\.(png|jpe?g|webp|gif|svg|ico)(\?|$)/i.test(url);
}

// ─── Fetch: estrategia por tipo de recurso ────────────────────────────────────
self.addEventListener('fetch', event => {
  const { request } = event;
  const url = request.url;

  // Solo GET
  if (request.method !== 'GET') return;

  // APIs dinámicas: siempre red (nunca cachear)
  if (isNetworkOnly(url)) return;

  // Navegación (HTML): red primero, caída a caché
  if (request.mode === 'navigate') {
    event.respondWith(
      fetch(request)
        .catch(() => caches.match(request).then(r => r || caches.match('/')))
    );
    return;
  }

  // Datos .json (renombres, fotos): red primero (antes podían llegar viejos); sin conexión, la copia guardada
  if (/\.json(\?|$)/.test(url)) {
    event.respondWith(
      fetch(request).then(response => {
        if (response && response.status === 200 && response.type !== 'opaque') {
          const copia = response.clone();
          caches.open(CACHE_NAME).then(cache => cache.put(request, copia));
        }
        return response;
      }).catch(() => caches.match(request))
    );
    return;
  }

  // Recursos estáticos (CSS, JS, imágenes, fuentes): caché primero, actualizar en background
  const destino = esImagen(request, url) ? CACHE_FOTOS : CACHE_NAME;
  event.respondWith(
    caches.match(request).then(cached => {
      const networkFetch = fetch(request).then(response => {
        if (response && response.status === 200 && response.type !== 'opaque') {
          const copia = response.clone();
          caches.open(destino).then(cache => cache.put(request, copia))
            .then(() => { if (destino === CACHE_FOTOS) return recortarFotos(); })
            .catch(() => {});
        }
        return response;
      }).catch(() => cached);

      return cached || networkFetch;
    })
  );
});
