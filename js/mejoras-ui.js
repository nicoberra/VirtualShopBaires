/**
 * mejoras-ui.js — Virtual Shop Baires
 * Mejoras de rendimiento y UX (WebP, reduced-motion, cart feedback).
 * Bloque aislado y reversible — no toca lógica de datos ni flags de stock.
 */
(function () {
  'use strict';

  /* ----------------------------------------------------------------
   * WebP swap: logo.png → logo.webp donde el browser lo soporte
   * ---------------------------------------------------------------- */
  function swapLogoWebP() {
    var test = new Image();
    test.onload = function () {
      if (test.width !== 1) return;
      document.querySelectorAll('img[src*="logo.png"]').forEach(function (img) {
        img.src = img.src.replace('logo.png', 'logo.webp');
      });
    };
    test.src =
      'data:image/webp;base64,UklGRiQAAABXRUJQVlA4IBgAAAAwAQCdASoBAAEA' +
      'AkA4JZACdAEO/gHOAAA=';
  }

  /* ----------------------------------------------------------------
   * Reduced motion: pausar videos del hero y animaciones del topbar
   * ---------------------------------------------------------------- */
  function handleReducedMotion() {
    var mq = window.matchMedia('(prefers-reduced-motion: reduce)');

    function applyMotionPref(reduced) {
      document.querySelectorAll('.hero-vid').forEach(function (vid) {
        if (reduced) {
          vid.pause();
          vid.removeAttribute('autoplay');
        } else if (vid.offsetParent !== null) {
          // Solo si se ve: en el celular la grilla está oculta y así no se bajan ~9 MB de video
          vid.play().catch(function () {});
        }
      });

      var camion = document.querySelector('.topbar-camion');
      if (camion) {
        camion.style.animationPlayState = reduced ? 'paused' : '';
      }
    }

    applyMotionPref(mq.matches);
    if (mq.addEventListener) {
      mq.addEventListener('change', function (e) { applyMotionPref(e.matches); });
    }
  }

  /* ----------------------------------------------------------------
   * Cart button bounce: bounce del botón al agregar producto
   * ---------------------------------------------------------------- */
  function setupCartFeedback() {
    var btn   = document.querySelector('.cart-action-btn');
    var label = document.getElementById('cart-label');
    if (!btn || !label) return;

    var prev = label.textContent.trim();

    var observer = new MutationObserver(function () {
      var curr = label.textContent.trim();
      var prevNum = parseInt(prev, 10) || 0;
      var currNum = parseInt(curr, 10) || 0;

      if (currNum > prevNum) {
        btn.classList.remove('vsb-adding');
        void btn.offsetWidth; // forzar reflow para reiniciar animación
        btn.classList.add('vsb-adding');
        btn.addEventListener('animationend', function () {
          btn.classList.remove('vsb-adding');
        }, { once: true });
      }
      prev = curr;
    });

    observer.observe(label, { childList: true, characterData: true, subtree: true });
  }

  /* ----------------------------------------------------------------
   * Init
   * ---------------------------------------------------------------- */
  /* ----------------------------------------------------------------
   * Ojito para ver la contraseña: si lo tocás se ve, si lo volvés a
   * tocar se oculta. Sirve también para los campos que se crean después
   * (ventana de ingreso / registro de cuenta).
   * ---------------------------------------------------------------- */
  var OJO = '<svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3"/></svg>';
  var OJO_TACHADO = '<svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M17.9 17.9A10.4 10.4 0 0 1 12 19c-6.4 0-10-7-10-7a18.5 18.5 0 0 1 5.1-5.9M9.9 5.2A9.6 9.6 0 0 1 12 5c6.4 0 10 7 10 7a18.6 18.6 0 0 1-2.2 3.2M14.1 14.1a3 3 0 1 1-4.2-4.2"/><path d="M2 2l20 20"/></svg>';

  function estiloOjo() {
    if (document.getElementById('vsb-ojo-css')) return;
    var st = document.createElement('style');
    st.id = 'vsb-ojo-css';
    st.textContent =
      '.vsb-pass{position:relative;display:block}' +
      '.vsb-pass>input{width:100%;padding-right:48px!important;box-sizing:border-box}' +
      '.vsb-ojo{position:absolute;right:4px;top:50%;transform:translateY(-50%);width:40px;height:40px;display:flex;align-items:center;justify-content:center;' +
      'background:none;border:0;border-radius:8px;color:#5b6475;cursor:pointer;padding:0;margin:0}' +
      '.vsb-ojo:hover{color:#0E1E46;background:rgba(14,30,70,.06)}' +
      '.vsb-ojo:focus-visible{outline:2px solid #0E1E46;outline-offset:1px}';
    document.head.appendChild(st);
  }

  function ponerOjo(input) {
    if (input.dataset.ojo) return;
    input.dataset.ojo = '1';
    var caja = document.createElement('span');
    caja.className = 'vsb-pass';
    input.parentNode.insertBefore(caja, input);
    caja.appendChild(input);
    var b = document.createElement('button');
    b.type = 'button';
    b.className = 'vsb-ojo';
    b.setAttribute('aria-label', 'Mostrar contraseña');
    b.setAttribute('aria-pressed', 'false');
    b.innerHTML = OJO;
    b.addEventListener('click', function () {
      var ver = input.type === 'password';
      input.type = ver ? 'text' : 'password';
      b.innerHTML = ver ? OJO_TACHADO : OJO;
      b.setAttribute('aria-label', ver ? 'Ocultar contraseña' : 'Mostrar contraseña');
      b.setAttribute('aria-pressed', ver ? 'true' : 'false');
    });
    caja.appendChild(b);
  }

  function setupOjoContrasena() {
    estiloOjo();
    var buscar = function (raiz) {
      if (raiz.querySelectorAll) raiz.querySelectorAll('input[type="password"]').forEach(ponerOjo);
    };
    buscar(document);
    if (window.MutationObserver) {
      new MutationObserver(function (cambios) {
        cambios.forEach(function (c) { c.addedNodes.forEach(function (n) { if (n.nodeType === 1) buscar(n); }); });
      }).observe(document.body, { childList: true, subtree: true });
    }
  }

  /* ----------------------------------------------------------------
   * Enlaces legales en el pie de todas las páginas (Ley 24.240 y Res. 424/2020):
   * botón de arrepentimiento bien visible + defensa del consumidor
   * ---------------------------------------------------------------- */
  function enlacesLegales() {
    document.querySelectorAll('.footer-bottom').forEach(function (fb) {
      if (fb.querySelector('.pie-legal')) return;
      var d = document.createElement('div');
      d.className = 'pie-legal';
      d.innerHTML = '<a href="/arrepentimiento.html" class="pie-arrepentimiento">Botón de arrepentimiento</a>' +
        '<a href="/faq.html#garantia">Garantía y devoluciones</a>' +
        '<a href="https://www.argentina.gob.ar/produccion/defensadelconsumidor/formulario" target="_blank" rel="noopener">Defensa de las y los consumidores</a>';
      fb.appendChild(d);
    });
  }

  function init() {
    enlacesLegales();
    swapLogoWebP();
    handleReducedMotion();
    setupCartFeedback();
    setupOjoContrasena();
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})();
