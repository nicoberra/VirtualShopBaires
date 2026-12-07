// ============================================================
//  CRM · Menú inferior del celular
//  Mueve los botones del menú a una barra flotante abajo y dibuja
//  una "píldora" roja que se desliza hasta la sección activa.
//  Lo comparten panel.html y panel-ops.html (no toca la lógica de goTo).
// ============================================================
(function () {
  const barra = document.getElementById('mobile-nav-scroll');
  if (!barra) return;

  // Fuera del encabezado fijo, así se ubica respecto de la pantalla
  document.body.appendChild(barra);
  barra.classList.add('mnav-abajo');
  barra.setAttribute('role', 'navigation');
  barra.setAttribute('aria-label', 'Secciones');

  const pildora = document.createElement('span');
  pildora.className = 'mnav-pildora';
  pildora.setAttribute('aria-hidden', 'true');
  barra.prepend(pildora);

  let primera = true;
  function ubicar() {
    const activo = barra.querySelector('.mnav-btn.active');
    barra.querySelectorAll('.mnav-btn').forEach(b => b.setAttribute('aria-current', b === activo ? 'page' : 'false'));
    if (!activo || !barra.offsetWidth) { pildora.style.opacity = '0'; return; }
    if (primera) pildora.style.transition = 'none';   // al abrir, sin deslizarse desde la izquierda
    pildora.style.opacity = '1';
    pildora.style.width = activo.offsetWidth + 'px';
    pildora.style.transform = `translateX(${activo.offsetLeft}px)`;
    if (primera) { pildora.offsetWidth; pildora.style.transition = ''; primera = false; }
  }

  // goTo() cambia la clase "active" de los botones: con eso alcanza para mover la píldora
  new MutationObserver(ubicar).observe(barra, { subtree: true, attributes: true, attributeFilter: ['class'] });
  window.addEventListener('resize', ubicar);
  if (document.fonts && document.fonts.ready) document.fonts.ready.then(ubicar);
  ubicar();
})();

// ============================================================
//  Celular: con una ventana abierta (editar producto, confirmar…)
//  la lista de atrás queda quieta. En el iPhone, al deslizar dentro
//  de la ventana o al tocar un casillero, la página de atrás se movía
//  y al cerrar aparecías en otra parte. Ahora se traba mientras haya
//  una ventana abierta y al cerrarla vuelve exactamente a donde estabas.
// ============================================================
(function () {
  const celu = window.matchMedia('(max-width: 768px)');
  let trabada = false, y = 0, pendiente = false;
  const hayVentana = () => [...document.querySelectorAll('.modal-backdrop')]
    .some(m => m.style.display && m.style.display !== 'none' && m.getClientRects().length);
  const revisar = () => {
    pendiente = false;
    const abrir = celu.matches && hayVentana();
    if (abrir && !trabada) {
      y = window.scrollY; trabada = true;
      document.documentElement.classList.add('ventana-abierta');
    } else if (!abrir && trabada) {
      trabada = false;
      document.documentElement.classList.remove('ventana-abierta');
      if (Math.abs(window.scrollY - y) > 1) window.scrollTo(0, y);
    }
  };
  new MutationObserver(() => { if (!pendiente) { pendiente = true; requestAnimationFrame(revisar); } })
    .observe(document.body, { subtree: true, childList: true, attributes: true, attributeFilter: ['style'] });
})();
