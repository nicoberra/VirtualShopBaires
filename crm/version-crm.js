// ============================================================
//  Versión nueva del CRM — compartido por panel.html y panel-ops.html
//  El CRM queda abierto días enteros (sobre todo instalado en la compu) y no veía los cambios.
//  Cada tanto compara los archivos de esta página con los publicados:
//   - si hay versión nueva y no estás editando nada, al volver a la ventana se actualiza sola;
//   - si estás editando, aparece un cartel para actualizar cuando quieras;
//   - el botón ↻ también la trae.
// ============================================================
(() => {
  const propios = doc => [...doc.querySelectorAll('script[src], link[rel="stylesheet"][href]')]
    .map(e => e.getAttribute('src') || e.getAttribute('href'))
    .filter(u => u && !/^https?:|^\/\//.test(u))
    .sort();
  // Ojo: este archivo corre ANTES de que se lean los scripts que van debajo en el HTML, así que la lista de
  // la página se arma en cada revisión (no al cargar). Hay versión nueva solo si la publicada trae un archivo
  // (o un ?v=) que esta página no tiene; que la página tenga de más (scripts agregados por JS) no cuenta.
  let hayNueva = false, revisando = false, descartada = '';

  async function revisar() {
    if (revisando) return;
    revisando = true;
    try {
      const r = await fetch(location.pathname + '?v=' + Date.now(), { cache: 'no-store' });
      if (r.ok) {
        const html = await r.text();
        const nuevos = propios(new DOMParser().parseFromString(html, 'text/html'));
        const actuales = new Set(propios(document));
        // Si cerraste el aviso, no vuelve a salir por esa misma versión (solo si después se publica otra)
        const firma = nuevos.join('|');
        if (nuevos.length && nuevos.some(u => !actuales.has(u))) { hayNueva = true; if (firma !== descartada) avisar(firma); }
      }
    } catch (e) { /* sin conexión: se revisa la próxima vez */ }
    revisando = false;
  }

  // Seguro recargar: sin fichas o ventanas abiertas, sin escribir en un campo y sin fotos subiéndose
  function seguro() {
    if (typeof _fotosPendientes === 'function' && _fotosPendientes() > 0) return false;
    const abierta = [...document.querySelectorAll('.modal-backdrop')].some(m => m.style.display === 'flex' || m.classList.contains('show'));
    const a = document.activeElement;
    const escribiendo = a && /^(INPUT|TEXTAREA|SELECT)$/.test(a.tagName) && a.type !== 'button' && a.id !== 'ped-search';
    // Tampoco con un pedido, un cliente o un detalle desplegado: nada se cierra solo
    const desplegado = (typeof _pedAbiertos !== 'undefined' && _pedAbiertos.size > 0) || !!document.querySelector('details[open]');
    return !abierta && !escribiendo && !desplegado;
  }
  function actualizar() { location.reload(); }

  // Aviso chico, abajo a la izquierda (no tapa los otros avisos ni lo que estás haciendo) y se puede cerrar
  function avisar(firma) {
    if (document.getElementById('crm-version-nueva')) return;
    const b = document.createElement('div');
    b.id = 'crm-version-nueva';
    b.setAttribute('role', 'status');
    b.innerHTML = '<span><i class="fa-solid fa-wand-magic-sparkles" aria-hidden="true"></i> Versión nueva</span>' +
      '<button type="button" class="cv-act">Actualizar</button>' +
      '<button type="button" class="cv-x" aria-label="Cerrar este aviso" title="Cerrar: se actualiza la próxima vez que abras el CRM">&times;</button>';
    b.querySelector('.cv-act').addEventListener('click', actualizar);
    b.querySelector('.cv-x').addEventListener('click', () => { descartada = firma || ''; b.remove(); });
    document.body.appendChild(b);
  }

  // El ↻ trae la versión nueva si la hay
  ['refreshCurrent', 'refreshPedidos'].forEach(n => {
    const orig = window[n];
    if (typeof orig === 'function') window[n] = function () { if (hayNueva && seguro()) return actualizar(); return orig.apply(this, arguments); };
  });

  // Se actualiza sola únicamente al VOLVER después de más de 5 minutos sin mirar el CRM y sin nada abierto.
  // Ir un momento a WhatsApp y volver no recarga nada: en ese caso queda el cartel para actualizar cuando quieras.
  let ocultoDesde = 0;
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) { ocultoDesde = Date.now(); return; }
    const lejos = ocultoDesde && Date.now() - ocultoDesde > 5 * 60 * 1000;
    if (hayNueva && lejos && seguro()) return actualizar();
    revisar();
  });
  setTimeout(revisar, 15000);
  setInterval(() => { if (!document.hidden) revisar(); }, 10 * 60 * 1000);

  const s = document.createElement('style');
  s.textContent = `
    #crm-version-nueva { position: fixed; z-index: 400; left: 14px; bottom: calc(14px + env(safe-area-inset-bottom, 0px)); display: flex; align-items: center; gap: 6px;
      max-width: calc(100vw - 28px); padding: 5px 5px 5px 12px; border-radius: 999px; background: rgba(17, 24, 39, .94); color: #fff; font-size: .8rem; font-weight: 600;
      box-shadow: 0 8px 20px rgba(0,0,0,.2); animation: crmVer .3s cubic-bezier(.22,1,.36,1); }
    #crm-version-nueva span { white-space: nowrap; }
    #crm-version-nueva button { min-height: 32px; border: 0; border-radius: 999px; color: #fff; font: inherit; cursor: pointer; }
    #crm-version-nueva .cv-act { padding: 0 12px; background: var(--red, #e11d2a); font-weight: 800; }
    #crm-version-nueva .cv-x { width: 32px; padding: 0; background: transparent; font-size: 1.15rem; line-height: 1; opacity: .8; }
    #crm-version-nueva .cv-x:hover { opacity: 1; background: rgba(255,255,255,.12); }
    @keyframes crmVer { from { opacity: 0; transform: translateY(8px); } }
    @media (prefers-reduced-motion: reduce) { #crm-version-nueva { animation: none; } }`;
  document.head.appendChild(s);
})();
