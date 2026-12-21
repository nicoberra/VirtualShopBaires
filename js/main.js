// Botón volver arriba
window.addEventListener("scroll", () => {
  const btn = document.getElementById("back-to-top");
  if (btn) btn.classList.toggle("visible", window.scrollY > 300);
}, { passive: true });

// Mobile: celular único que desliza de derecha a izquierda + swipe manual
(function () {
  if (window.innerWidth > 480) return;
  const frames = Array.from(document.querySelectorAll('.hero-phone-frame'));
  if (!frames.length) return;
  const heroGrid = document.getElementById('hero-video-grid');
  if (heroGrid && getComputedStyle(heroGrid).display === 'none') return;   // en el celular los videos van más abajo (index.html)
  let idx = 0;
  let busy = false;

  function playVideo(vid) {
    if (!vid) return;
    vid.load();
    vid.currentTime = 0;
    vid.play().catch(() => {});
  }

  function goTo(newIdx) {
    if (busy) return;
    busy = true;
    if (heroGrid) heroGrid.classList.add('mobile-init-done');
    const oldIdx = idx;
    idx = (newIdx + frames.length) % frames.length;
    const outFrame = frames[oldIdx];
    const inFrame  = frames[idx];
    playVideo(inFrame.querySelector('video'));
    outFrame.classList.remove('mobile-active');
    outFrame.classList.add('mobile-exit');
    inFrame.classList.add('mobile-active');
    setTimeout(() => {
      outFrame.classList.remove('mobile-exit');
      busy = false;
    }, 560);
  }

  function advance() { goTo(idx + 1); }

  // El primer frame ya está visible por CSS (:not(.mobile-init-done) :first-child)
  playVideo(frames[0].querySelector('video'));

  // Auto-avance
  let autoTimer = null;
  function resetAuto() {
    clearInterval(autoTimer);
    if (!window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
      autoTimer = setInterval(advance, 4500);
    }
  }
  resetAuto();

  // Swipe horizontal para cambiar el celular manualmente
  let swipeStartX = null;
  const swipeTarget = heroGrid || document.querySelector('.hero-video-grid') || frames[0].parentElement;

  swipeTarget.addEventListener('touchstart', function(e) {
    swipeStartX = e.touches[0].clientX;
  }, { passive: true });

  swipeTarget.addEventListener('touchend', function(e) {
    if (swipeStartX === null) return;
    const diff = swipeStartX - e.changedTouches[0].clientX;
    if (Math.abs(diff) > 40) {
      goTo(diff > 0 ? idx + 1 : idx - 1);
      resetAuto();
    }
    swipeStartX = null;
  }, { passive: true });
})();

// Header: se oculta al bajar, reaparece al subir
(function () {
  const header = document.querySelector("header");
  if (!header) return;
  let lastY = window.scrollY;
  window.addEventListener("scroll", () => {
    const y = window.scrollY;
    if (y > lastY && y > 90) {
      header.classList.add("header--hidden");
    } else {
      header.classList.remove("header--hidden");
    }
    lastY = y;
  }, { passive: true });
})();

// Hamburger → dropdown nav
document.addEventListener("DOMContentLoaded", () => {
  const hamburger = document.getElementById("hamburger");
  const dropdownNav = document.getElementById("header-dropdown-nav");

  // En compu (>= 1024px) el menú está siempre a la vista
  const navFijo = window.matchMedia("(min-width: 1024px)");
  function navAccesible() { if (dropdownNav) dropdownNav.setAttribute("aria-hidden", navFijo.matches || dropdownNav.classList.contains("open") ? "false" : "true"); }
  navAccesible();
  navFijo.addEventListener("change", navAccesible);

  if (hamburger && dropdownNav) {
    function setMenuOpen(open) {
      dropdownNav.classList.toggle("open", open);
      hamburger.classList.toggle("open", open);
      hamburger.setAttribute("aria-expanded", open ? "true" : "false");
      navAccesible();
    }

    hamburger.addEventListener("click", (e) => {
      e.stopPropagation();
      setMenuOpen(!dropdownNav.classList.contains("open"));
    });

    // Cerrar al hacer click fuera
    document.addEventListener("click", (e) => {
      if (!dropdownNav.contains(e.target) && !hamburger.contains(e.target)) {
        setMenuOpen(false);
      }
    });

    // Cerrar con Escape
    document.addEventListener("keydown", (e) => {
      if (e.key === "Escape" && dropdownNav.classList.contains("open")) {
        setMenuOpen(false);
        hamburger.focus();
      }
    });

    // Cerrar al elegir un ítem
    dropdownNav.querySelectorAll("a").forEach(a => {
      a.addEventListener("click", () => setMenuOpen(false));
    });
  }

  // Buscador
  const searchForm = document.getElementById("search-form");
  if (searchForm) {
    searchForm.addEventListener("submit", (e) => {
      e.preventDefault();
      const q = document.getElementById("search-input").value.trim();
      if (q) window.location.href = `productos.html?buscar=${encodeURIComponent(q)}`;
    });
  }

  // Año dinámico copyright
  document.querySelectorAll(".copyright-year").forEach(el => {
    el.textContent = new Date().getFullYear();
  });

  // Animación de conteo para métricas ML
  (function () {
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const counters = document.querySelectorAll(".ml-stat-num[data-target]");
    if (!counters.length) return;

    function fmtNum(n, target) {
      const s = Math.round(n).toString().replace(/\B(?=(\d{3})+(?!\d))/g, ".");
      return s + (target >= n ? "" : "");
    }

    const observer = new IntersectionObserver((entries) => {
      entries.forEach(entry => {
        if (!entry.isIntersecting) return;
        const el = entry.target;
        const target = parseInt(el.dataset.target, 10);
        const suffix = el.dataset.suffix || "";
        const duration = 1400;
        const startTime = performance.now();

        function tick(now) {
          const elapsed = now - startTime;
          const progress = Math.min(elapsed / duration, 1);
          const eased = 1 - Math.pow(1 - progress, 3);
          const current = Math.round(eased * target);
          el.textContent = current.toString().replace(/\B(?=(\d{3})+(?!\d))/g, ".") + suffix;
          if (progress < 1) requestAnimationFrame(tick);
        }
        requestAnimationFrame(tick);
        observer.unobserve(el);
      });
    }, { threshold: 0.6 });

    counters.forEach(el => observer.observe(el));
  })();

  // ===== CAROUSEL CATEGORÍAS INTERACTIVO =====
  (function () {
    const wrap = document.getElementById("cat-carousel-wrap");
    const track = document.getElementById("cat-track");
    const btnPrev = document.getElementById("cat-prev");
    const btnNext = document.getElementById("cat-next");
    if (!wrap || !track) return;

    const SPEED = 0.9;
    const CARD_W = 160;
    const isTouch = ('ontouchstart' in window);
    let autoPlay = true;
    let resumeTimer = null;

    function halfWidth() { return track.scrollWidth / 2; }
    function pauseAndResume(ms) {
      autoPlay = false;
      clearTimeout(resumeTimer);
      resumeTimer = setTimeout(() => { autoPlay = true; }, ms);
    }

    if (isTouch) {
      // ─── MOBILE: transform-based (scrollLeft no funciona en iOS RAF) ───
      let offset = 0;
      let dragging = false;
      let touchStartX = 0;
      let startOffset = 0;

      function loop(val) {
        const h = halfWidth();
        if (!h) return val;
        val = val % h;
        return val < 0 ? val + h : val;
      }

      function mobileTick() {
        if (autoPlay && !dragging) {
          offset = loop(offset + SPEED);
          track.style.transform = "translateX(-" + offset + "px)";
        }
        requestAnimationFrame(mobileTick);
      }
      requestAnimationFrame(mobileTick);

      wrap.addEventListener("touchstart", function(e) {
        dragging = true;
        autoPlay = false;
        touchStartX = e.touches[0].pageX;
        startOffset = offset;
      }, { passive: true });

      wrap.addEventListener("touchmove", function(e) {
        var dx = touchStartX - e.touches[0].pageX;
        offset = loop(startOffset + dx);
        track.style.transform = "translateX(-" + offset + "px)";
      }, { passive: true });

      wrap.addEventListener("touchend", function() {
        dragging = false;
        pauseAndResume(1500);
      }, { passive: true });

    } else {
      // ─── DESKTOP: scrollLeft-based ────────────────────────────────────
      let isDragging = false;
      let dragStartX = 0;
      let dragScrollStart = 0;

      function tick() {
        if (autoPlay && !isDragging) {
          wrap.scrollLeft += SPEED;
          if (wrap.scrollLeft >= halfWidth()) wrap.scrollLeft -= halfWidth();
        }
        requestAnimationFrame(tick);
      }
      requestAnimationFrame(tick);

      wrap.addEventListener("mouseenter", () => { autoPlay = false; });
      wrap.addEventListener("mouseleave", () => { if (!isDragging) autoPlay = true; });

      wrap.addEventListener("mousedown", (e) => {
        isDragging = true; autoPlay = false;
        dragStartX = e.pageX; dragScrollStart = wrap.scrollLeft;
        wrap.classList.add("is-dragging"); e.preventDefault();
      });
      window.addEventListener("mousemove", (e) => {
        if (!isDragging) return;
        let next = dragScrollStart + (dragStartX - e.pageX);
        const hw = halfWidth();
        if (next < 0) next += hw; if (next >= hw) next -= hw;
        wrap.scrollLeft = next;
      });
      window.addEventListener("mouseup", () => {
        if (!isDragging) return;
        isDragging = false;
        wrap.classList.remove("is-dragging");
        pauseAndResume(1200);
      });
      wrap.addEventListener("click", (e) => {
        if (Math.abs(wrap.scrollLeft - dragScrollStart) > 5) e.preventDefault();
      }, true);

      if (btnPrev) btnPrev.addEventListener("click", () => {
        let next = wrap.scrollLeft - CARD_W;
        const hw = halfWidth(); if (next < 0) next += hw;
        wrap.scrollLeft = next; pauseAndResume(1500);
      });
      if (btnNext) btnNext.addEventListener("click", () => {
        let next = wrap.scrollLeft + CARD_W;
        const hw = halfWidth(); if (next >= hw) next -= hw;
        wrap.scrollLeft = next; pauseAndResume(1500);
      });
    }
  })();
});

// Mostrar botón de cuenta en el header si el usuario está registrado
(function() {
  const user = JSON.parse(localStorage.getItem('vsb_user') || 'null');
  const btn = document.getElementById('header-user-btn');
  if (!btn) return;
  if (user && user.nombre) {
    btn.style.display = 'flex';
    btn.title = 'Hola, ' + user.nombre + ' — Mi cuenta';
  }
})();

// Origen de la visita, para saber de dónde vino cada venta. Se guarda 30 días en el navegador y viaja
// con el pedido y con los leads (columna UTM). Corre antes de que se limpie la barra de direcciones (abajo).
//  1. utm_… del link (anuncios, mensajes automáticos de Instagram, grupos de WhatsApp…)
//  2. marcas de clic de los anuncios y buscadores (gclid, fbclid, ttclid, srsltid…)
//  3. la página de la que llegó (Google, Instagram, Facebook, TikTok, ChatGPT, otra web)
//  4. sin nada de eso: «directo» (escribió la dirección, un favorito o un link sin datos, como WhatsApp)
// Un origen con etiquetas (1 o 2) no lo pisa una visita sin etiquetas, y «directo» nunca pisa a otro.
const _UTM_CLAVE = "vsb_utm";
// Páginas de las que se vuelve sin que sea un origen nuevo: la propia tienda y el pago
const _ORIGEN_PROPIO = /(^|\.)(virtualshopbaires\.com\.ar|vercel\.app|localhost|mercadopago\.com(\.ar)?|mpago\.la)$/i;
const _ORIGEN_REFERER = [
  [/gemini\.google\.|bard\.google\./i, "gemini", "ia"],
  [/googleadservices\.|doubleclick\.net|googlesyndication\./i, "google", "cpc"],
  [/(^|\.)google\.|googlequicksearchbox|com\.google\.android/i, "google", "organic"],
  [/(^|\.)bing\.com/i, "bing", "organic"],
  [/(^|\.)yahoo\./i, "yahoo", "organic"],
  [/duckduckgo\./i, "duckduckgo", "organic"],
  [/instagram\.com|com\.instagram/i, "instagram", "social"],
  [/(^|\.)facebook\.com|(^|\.)fb\.com|(^|\.)fb\.me|messenger\.com|com\.facebook/i, "facebook", "social"],
  [/tiktok\.com|com\.zhiliaoapp|musical\.ly/i, "tiktok", "social"],
  [/youtube\.com|youtu\.be/i, "youtube", "social"],
  [/whatsapp\.com|(^|\.)wa\.me|com\.whatsapp/i, "whatsapp", "social"],
  [/(^|\.)t\.co$|twitter\.com|(^|\.)x\.com/i, "x", "social"],
  [/pinterest\./i, "pinterest", "social"],
  [/chatgpt\.com|openai\.com/i, "chatgpt", "ia"],
  [/perplexity\.ai/i, "perplexity", "ia"],
  [/claude\.ai/i, "claude", "ia"],
  [/copilot\.microsoft\.com/i, "copilot", "ia"],
];
// Devuelve { utm_source, utm_medium, … } y si venía etiquetado. Sin datos: {} (lo resuelve quien llama).
function vsbOrigenVisita(search, referrer) {
  const q = new URLSearchParams(search || ""), u = {};
  ["source", "medium", "campaign", "content", "term"].forEach(k => {
    const v = (q.get("utm_" + k) || "").trim();
    if (v) u["utm_" + k] = v.slice(0, 100);
  });
  const ref = String(referrer || "");
  let host = "";
  try { host = new URL(ref).hostname.replace(/^www\./i, ""); } catch (e) {}
  if (/^android-app:/i.test(ref)) host = ref.replace(/^android-app:\/\//i, "").split("/")[0];
  const deAfuera = host && !_ORIGEN_PROPIO.test(host);
  let etiquetado = Object.keys(u).length > 0;
  if (!u.utm_source) {
    const clic = [
      [/^(gclid|gbraid|wbraid|gad_source|gad_campaignid)$/i, "google", "cpc"],
      [/^srsltid$/i, "google", "organic"],            // fichas gratis de Google (Shopping / búsqueda)
      [/^ttclid$/i, "tiktok", "cpc"],
      [/^msclkid$/i, "bing", "cpc"],
      [/^fbclid$/i, /instagram/i.test(ref) ? "instagram" : "facebook", "social"],
      [/^igshid$/i, "instagram", "social"],
    ].find(([re]) => [...q.keys()].some(k => re.test(k)));
    if (clic) { u.utm_source = clic[1]; if (!u.utm_medium) u.utm_medium = clic[2]; etiquetado = true; }
  }
  if (!u.utm_source && deAfuera) {
    const r = _ORIGEN_REFERER.find(([re]) => re.test(host));
    u.utm_source = r ? r[1] : (host.split(".").filter(p => !/^(m|l|lm|web|mobile|com|ar|net|org|www)$/i.test(p))[0] || host);
    if (!u.utm_medium) u.utm_medium = r ? r[2] : "referral";
  }
  return { u, etiquetado };
}
(function () {
  try {
    const { u, etiquetado } = vsbOrigenVisita(window.location.search, document.referrer);
    let prev = null;
    try { prev = JSON.parse(localStorage.getItem(_UTM_CLAVE) || "null"); } catch (e) {}
    const vigente = prev && Date.now() - prev.t < 30 * 864e5;
    if (Object.keys(u).length) {
      if (etiquetado || !vigente || !prev.e) localStorage.setItem(_UTM_CLAVE, JSON.stringify({ ...u, e: etiquetado ? 1 : 0, t: Date.now() }));
    } else if (!vigente) {
      localStorage.setItem(_UTM_CLAVE, JSON.stringify({ utm_source: "directo", utm_medium: "directo", e: 0, t: Date.now() }));
    }
  } catch (e) {}
})();
// vsbUtm() → "utm_source=instagram&utm_campaign=oferta" · vsbUtm("obj") → { utm_source: "instagram", … }
function vsbUtm(formato) {
  try {
    const u = JSON.parse(localStorage.getItem(_UTM_CLAVE) || "null");
    if (!u || !(Date.now() - u.t < 30 * 864e5)) return formato === "obj" ? {} : "";
    delete u.t; delete u.e;
    return formato === "obj" ? u : new URLSearchParams(u).toString();
  } catch (e) { return formato === "obj" ? {} : ""; }
}

// Limpia de la barra de direcciones los códigos de seguimiento que agregan Google, Meta, etc.
// (?srsltid=…, gclid, fbclid, utm_…). No recarga la página ni toca los parámetros propios
// de la tienda (cat, buscar, id, order, email, ref…).
(function() {
  const RASTREO = /^(srsltid|gclid|gbraid|wbraid|gad_source|gad_campaignid|fbclid|msclkid|ttclid|igshid|utm_[a-z]+)$/i;
  function limpiar() {
    try {
      const url = new URL(window.location.href);
      const claves = [...url.searchParams.keys()].filter(k => RASTREO.test(k));
      if (!claves.length) return;
      claves.forEach(k => url.searchParams.delete(k));
      history.replaceState(history.state, '', url.pathname + (url.search || '') + url.hash);
    } catch (e) {}
  }
  if (document.readyState === 'complete') setTimeout(limpiar, 800);
  else window.addEventListener('load', () => setTimeout(limpiar, 800));
})();

// Menú: botón "Categorías" que despliega la lista (al pasar el mouse en compu, al tocar en celular)
document.addEventListener("DOMContentLoaded", () => {
  const fila = document.querySelector("#header-dropdown-nav > .container");
  if (!fila || fila.querySelector(".nav-cats-btn")) return;
  const vieja = document.querySelector("#header-dropdown-nav .dropdown-cats-section");
  if (vieja) vieja.remove();   // reemplaza la lista fija de la portada

  const ICONO = { "Mascotas": "🐾", "Fitness y musculacion": "💪", "Pilates y Yoga": "🧘", "Muebles para el hogar": "🪑",
    "Bazar, baño y cocina": "🍳", "Camping": "⛺", "Playa": "🏖️", "Herramientas": "🔧", "Inflables": "🛟",
    "Juguetes": "🧸", "Autos a escala": "🏎️", "Jardin y aire libre": "🌿" };
  const CORTO = { "Bazar, baño y cocina": "Bazar y cocina", "Muebles para el hogar": "Muebles",
    "Fitness y musculacion": "Fitness", "Jardin y aire libre": "Jardín" };
  const EXTERNAS = { "Herramientas": "https://sanou.com.ar" };
  // Foto de cada categoría (la misma del carrusel de la portada); la del CRM tiene prioridad
  const FOTO = {
    "Herramientas": "/Productos/Herramientas/categoria-web.webp",   // externa: es la única con foto fija
  };
  const fotoDe = c => {
    if (FOTO[c]) return FOTO[c];
    if (typeof PRODUCTOS !== "undefined") { const dc = PRODUCTOS.filter(x => x.categoria === c && x.imagen); const p = dc.find(x => !/mlstatic/.test(x.imagen)) || dc[0]; if (p && typeof fotoSrc === "function") return fotoSrc(p.imagen); }
    return "";
  };
  // Solo categorías con algo en stock (cuando el catálogo ya cargó); las externas siempre
  const conStock = c => EXTERNAS[c] || typeof PRODUCTOS === "undefined" || !PRODUCTOS.length || typeof hayStock !== "function" ||
    PRODUCTOS.some(p => p.categoria === c && hayStock(p));
  let ultimas = [];
  const BASE = ["Mascotas", "Fitness y musculacion", "Pilates y Yoga", "Muebles para el hogar",
    "Bazar, baño y cocina", "Camping", "Playa"];

  const btn = document.createElement("button");
  btn.type = "button";
  btn.className = "nav-cats-btn";
  btn.setAttribute("aria-expanded", "false");
  btn.setAttribute("aria-controls", "nav-cats-panel");
  btn.innerHTML = 'Categorías <i class="fa-solid fa-chevron-down" aria-hidden="true"></i>';
  const panel = document.createElement("div");
  panel.className = "nav-cats-panel";
  panel.id = "nav-cats-panel";
  panel.innerHTML = '<div class="nav-cats-inner"><div class="nav-cats-grid"></div></div>';
  const grid = panel.querySelector(".nav-cats-grid");

  const productos = [...fila.querySelectorAll("a")].find(a => /productos\.html$/.test(a.getAttribute("href") || ""));
  (productos || fila.firstElementChild).after(btn);
  fila.appendChild(panel);

  const esc = s => String(s).replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/</g, "&lt;");
  function pintar(cats) {
    ultimas = cats;
    const lista = [...new Set([...cats, ...Object.keys(EXTERNAS)])].filter(conStock);
    grid.innerHTML = lista.map(c => {
      const ext = EXTERNAS[c];
      const href = ext || "productos.html?cat=" + encodeURIComponent(c).replace(/%20/g, "+");
      const foto = fotoDe(c);
      return `<a href="${esc(href)}" class="nav-cat${foto ? " nav-cat-foto" : ""}"${ext ? ' target="_blank" rel="noopener"' : ""} tabindex="-1">` +
             (foto ? `<span class="nav-cat-img" aria-hidden="true"><img src="${esc(typeof fotoSrc === "function" ? fotoSrc((typeof urlMiniatura === "function" ? urlMiniatura(foto) : foto)) : String(foto).split("#")[0])}" style="${typeof fotoEstilo === "function" ? fotoEstilo(foto) : ""}" alt="" loading="lazy" decoding="async" onerror="this.parentElement.textContent='${ICONO[c] || "🛍️"}'"></span>`
                   : `<span aria-hidden="true">${ICONO[c] || "🛍️"}</span>`) +
             `<span class="nav-cat-nombre">${esc(CORTO[c] || c)}</span></a>`;
    }).join("");
    grid.querySelectorAll("a").forEach(a => { a.tabIndex = btn.getAttribute("aria-expanded") === "true" ? 0 : -1; });
  }
  // Cuando termina de cargar el catálogo: se sacan las categorías sin stock y se completan fotos
  let espera = 0;
  const revisarCatalogo = setInterval(() => {
    espera++;
    if ((typeof PRODUCTOS !== "undefined" && PRODUCTOS.length) || espera > 40) { clearInterval(revisarCatalogo); if (espera <= 40) pintar(ultimas); }
  }, 500);
  pintar(BASE);
  if (typeof SUPABASE_URL !== "undefined") {
    fetch(`${SUPABASE_URL}/rest/v1/categorias?select=nombre,imagen_url&visible=eq.true&order=orden`, { headers: { apikey: SUPABASE_PUB } })
      .then(r => r.ok ? r.json() : null)
      .then(f => { if (Array.isArray(f) && f.length) { f.forEach(x => { if (x.imagen_url) FOTO[x.nombre] = x.imagen_url; }); pintar(f.map(x => x.nombre)); abrir(btn.getAttribute("aria-expanded") === "true"); } })
      .catch(() => {});
  }

  function abrir(si) {
    btn.setAttribute("aria-expanded", si ? "true" : "false");
    panel.classList.toggle("open", si);
    grid.querySelectorAll("a").forEach(a => { a.tabIndex = si ? 0 : -1; });
  }
  btn.addEventListener("click", () => abrir(btn.getAttribute("aria-expanded") !== "true"));

  // Compu (mouse): se abre al pasar por encima y se cierra al salir
  const conMouse = window.matchMedia("(hover: hover) and (pointer: fine)");
  let t = null;
  const entrar = () => { if (!conMouse.matches) return; clearTimeout(t); abrir(true); };
  const salir = () => { if (!conMouse.matches) return; clearTimeout(t); t = setTimeout(() => abrir(false), 250); };
  [btn, panel].forEach(el => { el.addEventListener("mouseenter", entrar); el.addEventListener("mouseleave", salir); });

  // Al cerrar el menú principal, se cierra también
  const nav = document.getElementById("header-dropdown-nav");
  new MutationObserver(() => { if (!nav.classList.contains("open")) abrir(false); }).observe(nav, { attributes: true, attributeFilter: ["class"] });
  panel.addEventListener("keydown", e => { if (e.key === "Escape") { e.stopPropagation(); abrir(false); btn.focus(); } });
});

// ─── ACTIVIDAD DEL CLIENTE: productos que mira y favoritos (se ven en «Mi cuenta») ───
// Se guardan en este navegador; con la cuenta abierta también en la cuenta, para verlos desde otro dispositivo.
// vsb_vistos = [{ k: "categoría|nombre", n: veces, t: última vez (ms) }] · vsb_fav_t = último cambio de favoritos.
const VSB_API_CUENTA = "https://script.google.com/macros/s/AKfycbwovdDoOyb7WN-Hw-WpThWqpTCOWVHxuzaaTt1PH3lwiJ8ju_PigCFVgsEiRrbgE3dN/exec";
function vsbLeerLista(k) { try { const v = JSON.parse(localStorage.getItem(k) || "[]"); return Array.isArray(v) ? v : []; } catch (e) { return []; } }
function vsbClaveProd(cat, nombre) { return (String(cat || "") + "|" + String(nombre || "")).toLowerCase().trim(); }
// Una vista por producto cada 30 minutos (abrir y cerrar la misma ficha no infla la cuenta)
function vsbVista(cat, nombre) {
  try {
    if (!nombre) return;
    const k = vsbClaveProd(cat, nombre), ahora = Date.now();
    const lista = vsbLeerLista("vsb_vistos").filter(v => v && v.k);
    const y = lista.find(v => v.k === k);
    if (y && ahora - (Number(y.t) || 0) < 30 * 60 * 1000) return;
    if (y) { y.n = (Number(y.n) || 1) + 1; y.t = ahora; } else lista.push({ k, n: 1, t: ahora });
    lista.sort((a, b) => (Number(b.t) || 0) - (Number(a.t) || 0));
    localStorage.setItem("vsb_vistos", JSON.stringify(lista.slice(0, 60)));
    localStorage.setItem("vsb_act_pend", "1");
  } catch (e) {}
}
function vsbSesionCuenta() { try { const u = JSON.parse(localStorage.getItem("vsb_user") || "null"); return u && u.token ? u : null; } catch (e) { return null; } }
// Manda lo de este navegador a la cuenta y se queda con lo que devuelve (favoritos: gana el cambio más nuevo)
async function vsbSincronizarActividad(conCompras) {
  const u = vsbSesionCuenta();
  if (!u) return null;
  const r = await fetch(VSB_API_CUENTA, { method: "POST", redirect: "follow", body: JSON.stringify({
    action: "mi_actividad", token: u.token, compras: !!conCompras,
    favoritos: vsbLeerLista("vsb_favoritos"), favT: Number(localStorage.getItem("vsb_fav_t")) || 0, vistos: vsbLeerLista("vsb_vistos")
  }) }).then(x => x.json());
  if (r && r.ok) {
    try {
      localStorage.setItem("vsb_favoritos", JSON.stringify(r.favoritos || []));
      localStorage.setItem("vsb_fav_t", String(r.favT || 0));
      localStorage.setItem("vsb_vistos", JSON.stringify(r.vistos || []));
      localStorage.setItem("vsb_act_sync", String(Date.now()));
      localStorage.removeItem("vsb_act_pend");
    } catch (e) {}
  }
  return r;
}
// Cambió algo (un favorito): se sube a la cuenta a los pocos segundos
let _vsbActTimer = 0;
function vsbActividadCambio(favoritos) {
  try { if (favoritos) localStorage.setItem("vsb_fav_t", String(Date.now())); localStorage.setItem("vsb_act_pend", "1"); } catch (e) {}
  if (!vsbSesionCuenta()) return;
  clearTimeout(_vsbActTimer);
  _vsbActTimer = setTimeout(() => vsbSincronizarActividad(false).catch(() => {}), 4000);
}
// Lo visto se sube de a poco: como mucho cada 30 minutos, si hay algo nuevo y la cuenta está abierta
window.addEventListener("load", () => {
  try {
    if (!vsbSesionCuenta() || !localStorage.getItem("vsb_act_pend") || /mi-cuenta\.html$/.test(location.pathname)) return;
    if (Date.now() - (Number(localStorage.getItem("vsb_act_sync")) || 0) < 30 * 60 * 1000) return;
    setTimeout(() => vsbSincronizarActividad(false).catch(() => {}), 2500);
  } catch (e) {}
});
// Visita del día para las estadísticas de la oficina: un aviso por navegador y por día, sin datos personales
// (solo la fuente, si es la primera vez y si vino de un anuncio). No cuenta bots, previews ni la compu local.
function vsbFuenteVisita(u) {
  const s = String(u.utm_source || "").toLowerCase(), m = String(u.utm_medium || "").toLowerCase();
  if (!s) return "directo";
  if (/^(ig|instagram)/.test(s)) return "instagram";
  if (/^(fb|facebook|meta|messenger)/.test(s)) return "facebook";
  if (/google|^g$|youtube/.test(s)) return "google";
  if (/tiktok/.test(s)) return "tiktok";
  if (/whatsapp|^wa$/.test(s)) return "whatsapp";
  if (/mail|newsletter/.test(s) || m === "email") return "email";
  if (m === "ia" || /chatgpt|openai|perplexity|claude|copilot|gemini/.test(s)) return "ia";
  return "otros";
}
(function () {
  try {
    if (!/(^|\.)virtualshopbaires\.com\.ar$/i.test(location.hostname)) return;
    if (navigator.webdriver || /bot|crawl|spider|slurp|lighthouse|headless|preview|facebookexternalhit/i.test(navigator.userAgent)) return;
    const hoy = new Date().toLocaleDateString("en-CA", { timeZone: "America/Argentina/Buenos_Aires" });
    const ult = localStorage.getItem("vsb_visita_d");
    if (ult === hoy) return;
    localStorage.setItem("vsb_visita_d", hoy);
    const { u } = vsbOrigenVisita(location.search, document.referrer);
    const pago = /^(cpc|ppc|paid|ads?|paid_social|display)$/i.test(u.utm_medium || "") ? "1" : "0";
    const q = new URLSearchParams({ action: "visita", f: vsbFuenteVisita(u), n: ult ? "0" : "1", pago }).toString();
    if (!(navigator.sendBeacon && navigator.sendBeacon(VSB_API_CUENTA + "?" + q)))
      fetch(VSB_API_CUENTA + "?" + q, { method: "POST", mode: "no-cors", keepalive: true }).catch(() => {});
  } catch (e) {}
})();
