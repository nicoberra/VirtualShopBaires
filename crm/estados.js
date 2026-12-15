// ============================================================
//  CRM · Estados de la interfaz (cargando / vacío / error)
//  Mismo aspecto en todas las secciones del CRM y de Operaciones.
// ============================================================
function _uiEsc(s) {
  return String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

// Silueta de la lista mientras carga (en vez de "Cargando…")
function uiCargando(filas = 5, conFoto = false) {
  const fila = `<div class="sk-fila">${conFoto ? '<span class="crm-skeleton sk-foto"></span>' : ''}
    <span class="sk-txt"><span class="crm-skeleton sk-l1"></span><span class="crm-skeleton sk-l2"></span></span>
    <span class="crm-skeleton sk-pill"></span></div>`;
  return `<div class="sk-lista" role="status" aria-label="Cargando">${fila.repeat(filas)}</div>`;
}

// Vacío: ícono + qué va acá + botón con lo siguiente que conviene hacer
function uiVacio(icono, titulo, texto, boton) {
  return `<div class="empty-state">
    <i class="fa-solid ${icono}" aria-hidden="true"></i>
    <strong class="empty-tit">${_uiEsc(titulo)}</strong>
    ${texto ? `<span class="empty-txt">${_uiEsc(texto)}</span>` : ''}
    ${boton ? `<button type="button" class="btn-secondary btn-sm empty-btn" onclick="${boton.onclick}">${boton.icono ? `<i class="fa-solid ${boton.icono}"></i> ` : ''}${_uiEsc(boton.texto)}</button>` : ''}
  </div>`;
}

// Error: mensaje claro + Reintentar (solo afecta a esa sección)
function uiError(mensaje, reintentar) {
  const msg = /timeout/i.test(String(mensaje)) ? 'El servidor tardó demasiado en responder.'
            : /failed to fetch|network|load/i.test(String(mensaje)) ? 'Revisá tu conexión a internet.'
            : String(mensaje || 'Ocurrió un error inesperado.');
  return `<div class="estado-error" role="alert">
    <i class="fa-solid fa-triangle-exclamation" aria-hidden="true"></i>
    <strong class="empty-tit">No se pudo cargar</strong>
    <span class="empty-txt">${_uiEsc(msg)}</span>
    ${reintentar ? `<button type="button" class="btn-secondary btn-sm empty-btn" onclick="${reintentar}"><i class="fa-solid fa-rotate-right"></i> Reintentar</button>` : ''}
  </div>`;
}

// Una respuesta {ok:false} del servidor es un error, no una lista vacía
function sinError(res) {
  if (res && res.ok === false) throw new Error(res.error || 'El servidor respondió con un error');
  return res;
}

// Aviso con «Deshacer» (v38): después de «Marcar pagado» / «Marcar entregado» queda unos segundos un botón para
// volver atrás. Es un aviso aparte del toast (no lo pisa). Un aviso nuevo reemplaza al anterior.
let _deshacerTimer = null;
function avisoDeshacer(mensaje, deshacer, ms = 7000) {
  let el = document.getElementById('aviso-deshacer');
  if (!el) {
    el = document.createElement('div');
    el.id = 'aviso-deshacer'; el.className = 'aviso-deshacer'; el.setAttribute('role', 'status');
    document.body.appendChild(el);
  }
  clearTimeout(_deshacerTimer);
  el.innerHTML = `<span class="aviso-deshacer-txt">${_uiEsc(mensaje)}</span>
    <button type="button" class="aviso-deshacer-btn"><i class="fa-solid fa-rotate-left" aria-hidden="true"></i> Deshacer</button>
    <span class="aviso-deshacer-barra" aria-hidden="true"></span>`;
  const barra = el.querySelector('.aviso-deshacer-barra');
  barra.style.animationDuration = ms + 'ms';
  el.classList.remove('show'); void el.offsetWidth; el.classList.add('show');
  const cerrar = () => { clearTimeout(_deshacerTimer); el.classList.remove('show'); };
  el.querySelector('.aviso-deshacer-btn').onclick = async () => {
    const b = el.querySelector('.aviso-deshacer-btn');
    b.disabled = true; b.textContent = 'Deshaciendo…';
    clearTimeout(_deshacerTimer);
    try { await deshacer(); } finally { cerrar(); }
  };
  _deshacerTimer = setTimeout(cerrar, ms);
  return cerrar;
}
