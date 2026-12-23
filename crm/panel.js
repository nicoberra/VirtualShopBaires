// ============================================================
//  CRM Panel — Virtual Shop Baires
//  panel.js
// ============================================================

// ─── CONFIG ───────────────────────────────────────────────────
const CRM_URL = 'https://script.google.com/macros/s/AKfycbwovdDoOyb7WN-Hw-WpThWqpTCOWVHxuzaaTt1PH3lwiJ8ju_PigCFVgsEiRrbgE3dN/exec';
// ─────────────────────────────────────────────────────────────

// ─── COMUNICACIÓN CON EL BACKEND ─────────────────────────────

// Lecturas iguales que ya están en camino se comparten: al abrir, el CRM pedía dos veces pedidos y clientes
const _enVuelo = new Map();
function crm(params) {
  if (!/list|listar|stats/i.test(params.action || '')) return _crmLlamar(params);
  const k = JSON.stringify(params);
  if (_enVuelo.has(k)) return _enVuelo.get(k);
  const pr = _crmLlamar(params).finally(() => _enVuelo.delete(k));
  _enVuelo.set(k, pr);
  return pr;
}
function _crmLlamar(params, reintento) {
  return new Promise((resolve, reject) => {
    // Inyectar token en todas las llamadas excepto las públicas
    const PUBLIC = { loginPanel:1, verifyPanel:1, version:1, loginDispositivo:1, olvidarDispositivo:1 };
    const token = !PUBLIC[params.action] ? sessionStorage.getItem('crm_token') : null;
    const allParams = token ? { token, ...params } : { ...params };

    const cb = 'cb_' + Date.now() + Math.floor(Math.random() * 1e6);
    const qs = new URLSearchParams({ ...allParams, callback: cb, _: Date.now() });
    const s  = document.createElement('script');
    const ok = () => { delete window[cb]; s.remove(); };
    // El ingreso no espera más de 20 s; el resto, 45 s
    const espera = (params.action === 'loginPanel' || params.action === 'loginDispositivo') ? 20000 : 45000;
    const to = setTimeout(() => { ok(); reject(new Error('timeout')); }, espera);
    window[cb] = (data) => {
      clearTimeout(to); ok();
      // Sesión vencida: nunca se recarga la página (regla del dueño: nada se cierra ni se recarga solo).
      // Se vuelve a entrar en silencio con el dispositivo de confianza y se repite la llamada una vez;
      // si no se puede, aparece un aviso arriba que no tapa nada: «Sesión vencida: tocá para volver a entrar».
      if (data && data.ok === false && data.error === 'auth' && !PUBLIC[params.action]) {
        if (sessionStorage.getItem(_TOKEN_KEY) === token) sessionStorage.removeItem(_TOKEN_KEY);
        if (reintento) { _avisoSesionVencida(); resolve({ ..._RESP_SESION }); return; }
        _reloguearSilencioso(token).then(nuevo => {
          if (nuevo) _crmLlamar(params, true).then(resolve, reject);
          else { _avisoSesionVencida(); resolve({ ..._RESP_SESION }); }
        });
        return;
      }
      resolve(data);
    };
    s.onerror  = () => { clearTimeout(to); ok(); reject(new Error('red')); };
    // Si el servidor contesta algo que no es la respuesta esperada (página de error de Google,
    // cuota, implementación a medias), avisa al instante en vez de esperar el tiempo máximo
    s.onload   = () => setTimeout(() => { if (window[cb]) { clearTimeout(to); ok(); reject(new Error('servidor')); } }, 50);
    s.src = CRM_URL + '?' + qs.toString();
    document.body.appendChild(s);
  });
}

// ─── SESIÓN VENCIDA (sin recargar ni perder lo que está en pantalla) ─────
const _TOKEN_KEY = 'crm_token';
const _RESP_SESION = { ok: false, error: 'Sesión vencida: tocá el aviso de arriba para volver a entrar.', sesion: 'vencida' };
let _relogin = null, _reingreso = false;
// Mismo ingreso que confianza.js (entrarDirecto): solo si este navegador ya es de confianza
function _reloguearSilencioso(tokenViejo) {
  const actual = sessionStorage.getItem(_TOKEN_KEY);
  if (actual && actual !== tokenViejo) return Promise.resolve(true);   // otra llamada ya renovó la sesión
  if (_relogin) return _relogin;
  _relogin = (async () => {
    let llave = null, ingresos = 0;
    try { llave = localStorage.getItem('vsb_crm_dispositivo'); ingresos = Number(localStorage.getItem('vsb_crm_ingresos')) || 0; } catch (e) {}
    if (!llave || ingresos < 3) return false;
    try {
      const r = await _crmLlamar({ action: 'loginDispositivo', dispositivo: llave });
      if (r && r.ok && r.token) { sessionStorage.setItem(_TOKEN_KEY, r.token); _quitarAvisoSesion(); return true; }
      if (r && r.error === 'dispositivo') { _dispositivoRevocado(); return false; }   // lo dieron de baja: no solo venció
    } catch (e) { /* sin conexión: queda el aviso para reintentar */ }
    return false;
  })().finally(() => { _relogin = null; });
  return _relogin;
}
function _avisoSesionVencida() {
  if (document.getElementById('aviso-sesion')) return;
  const app = document.getElementById('app');
  if (app && app.style.display === 'none') return;   // ya está el ingreso a la vista (dispositivo dado de baja)
  const b = document.createElement('button');
  b.id = 'aviso-sesion'; b.type = 'button'; b.setAttribute('role', 'status');
  b.textContent = 'Sesión vencida: tocá para volver a entrar';
  Object.assign(b.style, { position: 'fixed', top: '12px', left: '50%', transform: 'translateX(-50%)', zIndex: '3000',
    padding: '10px 16px', borderRadius: '10px', border: '1px solid var(--border)', background: 'var(--bg2)', color: 'var(--text)',
    font: 'inherit', fontWeight: '600', boxShadow: '0 8px 30px rgba(0,0,0,.35)', cursor: 'pointer', maxWidth: 'calc(100% - 24px)' });
  b.onclick = _volverAEntrar;
  document.body.appendChild(b);
}
function _quitarAvisoSesion() { const b = document.getElementById('aviso-sesion'); if (b) b.remove(); }
async function _volverAEntrar() {
  const b = document.getElementById('aviso-sesion');
  if (b) { b.disabled = true; b.textContent = 'Entrando…'; }
  if (await _reloguearSilencioso(null)) { toast('Listo, volviste a entrar'); return; }
  if (b) { b.disabled = false; b.textContent = 'Sesión vencida: tocá para volver a entrar'; }
  // Sin dispositivo de confianza: el ingreso aparece ARRIBA de la pantalla actual (no se recarga ni se borra nada).
  // Tocar afuera del cuadro lo cierra y deja todo como estaba.
  const w = $('login-wrap');
  if (!w) return;
  _reingreso = true;
  Object.assign(w.style, { position: 'fixed', inset: '0', zIndex: '2500', overflow: 'auto' });
  w.onclick = e => { if (e.target === w) _terminarReingreso(); };
  if (window.loginGlass && loginGlass.reiniciar) loginGlass.reiniciar();
  if ($('login-err')) $('login-err').textContent = '';
  show('login-wrap', 'flex');
  const inp = $('login-pass'); if (inp) { inp.value = ''; inp.focus(); }
}
// Este navegador dejó de ser de confianza (baja desde «Dispositivos», cambio de clave o 60 días sin uso):
// se borran los datos del CRM de la pantalla, de la memoria y del navegador, y aparece el ingreso.
// Sin recargar la página (regla del dueño); al volver a entrar se carga todo de nuevo.
function _dispositivoRevocado() {
  try { localStorage.removeItem('vsb_crm_dispositivo'); localStorage.removeItem('vsb_crm_ingresos'); } catch (e) {}
  sessionStorage.removeItem(_TOKEN_KEY);
  lsBorrarTodo();
  _pedidos = []; _clientes = []; _productos = [];
  Object.keys(_cache).forEach(k => delete _cache[k]);
  if (typeof limpiarDatosEnPantalla === 'function') limpiarDatosEnPantalla();
  _quitarAvisoSesion();
  _terminarReingreso();
  currentSec = '';   // al volver a entrar, el Inicio se carga de cero
  hide('app');
  if (window.loginGlass && loginGlass.reiniciar) loginGlass.reiniciar();
  show('login-wrap', 'flex');
  if ($('login-err')) $('login-err').textContent = 'Este dispositivo ya no está autorizado. Entrá con la contraseña.';
  const inp = $('login-pass'); if (inp) inp.value = '';
}
function _terminarReingreso() {
  _reingreso = false;
  const w = $('login-wrap');
  if (!w) return;
  hide('login-wrap');
  w.onclick = null;
  ['position', 'inset', 'zIndex', 'overflow'].forEach(k => { w.style[k] = ''; });
}

async function crmPost(params) {
  const token = sessionStorage.getItem('crm_token');
  const allParams = token ? { token, ...params } : { ...params };
  await fetch(CRM_URL, {
    method: 'POST', mode: 'no-cors',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams(allParams).toString()
  });
  return { ok: true };
}

function fileABase64(file) {
  return new Promise((res, rej) => {
    const r = new FileReader();
    r.onload  = () => res(r.result);
    r.onerror = rej;
    r.readAsDataURL(file);
  });
}

// ─── HELPERS UI ──────────────────────────────────────────────

const $ = id => document.getElementById(id);
const val = id => ($( id) ? $(id).value.trim() : '');
const hide  = id => { const el = $(id); if (el) el.style.display = 'none'; };
const show  = (id, d='block') => { const el = $(id); if (el) el.style.display = d; };
const fmtMoney = n => '$' + Number(n || 0).toLocaleString('es-AR', {minimumFractionDigits:0});
const fmtFecha = s => { const d = parseFecha(s); return d ? d.toLocaleDateString('es-AR') : (s || '—'); };

let _toastTimer;
function toast(msg, tipo = 'ok') {
  const el = $('toast');
  el.textContent = msg;
  el.className = 'toast show ' + tipo;
  clearTimeout(_toastTimer);
  _toastTimer = setTimeout(() => el.className = 'toast', 3000);
}

function cerrarModal(e, id) {
  if (e.target.classList.contains('modal-backdrop')) hide(id);
}
// Escape cierra la ventana que esté abierta arriba de todo
document.addEventListener('keydown', e => {
  if (e.key !== 'Escape' || e.defaultPrevented) return;
  const abiertos = [...document.querySelectorAll('.modal-backdrop')].filter(m => m.style.display && m.style.display !== 'none');
  if (abiertos.length) hide(abiertos[abiertos.length - 1].id);
});

function confirmar(msg, fn) {
  $('confirm-msg').textContent = msg;
  const btn = $('confirm-btn');
  btn.onclick = () => { hide('modal-confirm'); fn(); };
  show('modal-confirm', 'flex');
}

// Escapa texto que viene de clientes/pedidos antes de meterlo en innerHTML (evita XSS)
function hx(s) {
  return String(s ?? '').replace(/[&<>"']/g, c => ({ '&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;', "'":'&#39;' }[c]));
}

function badgeEstado(estado) {
  const map = { Pendiente:'badge-pend', Confirmado:'badge-conf', 'En camino':'badge-camino', Entregado:'badge-entre', Cancelado:'badge-cancel' };
  const cls = map[estado] || 'badge-pend';
  return `<span class="badge ${cls}">${hx(estado || 'Pendiente')}</span>`;
}

// ─── AUTH ─────────────────────────────────────────────────────

async function doLogin() {
  const pass = val('login-pass');
  if (!pass) return;
  const btn = document.querySelector('#login-box button');
  if (btn) btn.disabled = true;
  $('login-err').textContent = '';
  const glass = window.loginGlass;
  if (glass) glass.cargando(true);
  const fallo = msg => {
    $('login-err').textContent = msg;
    if (glass) glass.error(); else shakeLoginBox();
  };
  try {
    const extra = window.confianza ? confianza.paramsLogin() : {};
    const data = await crm({ action: 'loginPanel', clave: pass, ...extra });
    if (data.ok && data.token) {
      if (window.confianza) confianza.ingresoOk(data);
      sessionStorage.setItem('crm_token', data.token);
      const entrar = () => {
        // Volvió a entrar después de una sesión vencida: se queda donde estaba, sin recargar nada
        if (_reingreso) { _terminarReingreso(); _quitarAvisoSesion(); toast('Listo, volviste a entrar'); return; }
        hide('login-wrap');
        show('app', 'flex');
        goTo('panel');
        prefetchAll();
      };
      if (glass) glass.exito(entrar); else entrar();
    } else {
      fallo(data.error || 'Contraseña incorrecta.');
    }
  } catch (e) {
    fallo(e && e.message === 'timeout' ? 'El servidor tardó demasiado en responder. Intentá de nuevo.'
        : e && e.message === 'servidor' ? 'El servidor respondió con un error. Probá de nuevo en un momento.'
        : 'Sin conexión. Revisá internet e intentá de nuevo.');
  } finally {
    if (btn) btn.disabled = false;
  }
}

function shakeLoginBox() {
  const box = $('login-box');
  if (!box) return;
  box.classList.remove('crm-shake');
  void box.offsetWidth;
  box.classList.add('crm-shake');
  box.addEventListener('animationend', () => box.classList.remove('crm-shake'), { once: true });
}

// Pedidos eliminados desde el CRM (quedan guardados en la planilla con estado "Eliminado", pero no se muestran)
function _sinEliminados(arr) { return arr.filter(p => String(p.estado || '').trim() !== 'Eliminado'); }
// El comprobante que sube el cliente desde la web queda en Observaciones como «Comprobante: <link>»
// Solo lo que escribe el servidor (al principio, link de Drive): un cliente no puede «inventar» un comprobante en sus notas
const _RE_COMP = /^Comprobante:\s*(https:\/\/(?:drive|docs)\.google\.com\/[^\s|]+)\s*\|?\s*/;
function _comprobante(p) {
  // Solo direcciones https: nunca se arma un enlace con otra cosa (javascript:, texto suelto, etc.)
  if (/^https:\/\//i.test(String(p.comprobante || '').trim())) return String(p.comprobante).trim();
  const m = String(p.observaciones || '').trim().match(_RE_COMP);
  return m ? m[1] : '';
}
const _notasSinComprobante = p => String(p.observaciones || '').trim().replace(_RE_COMP, '').trim();

function prefetchAll() {
  // Carga todo en paralelo al entrar — navegación instantánea después
  getData('list', 'Clientes').catch(() => {});
  crm({ action: 'ext_pedidos_listar' }).then(raw => {
    if (Array.isArray(raw)) _pedidos = _sinEliminados([...raw].reverse());
  }).catch(() => {});
  crm({ action: 'ext_productos_list' }).then(r => {
    _productos = r.rows || [];
    _cache['ext_productos_list'] = _productos;
    lsGuardar('productos', _productos);
  }).catch(() => {});
}

async function logout() {
  if (window.confianza) await confianza.olvidar();   // deja de ser de confianza
  lsBorrarTodo();
  sessionStorage.removeItem('crm_token');
  location.reload();
}

// ─── NAVEGACIÓN ───────────────────────────────────────────────

let currentSec = '';

function goTo(sec, opts) {
  document.querySelectorAll('.sec').forEach(s => s.classList.remove('active'));
  const el = $('sec-' + sec);
  if (el) el.classList.add('active');

  document.querySelectorAll('.nav-link, .mnav-btn').forEach(a => a.classList.remove('active'));
  document.querySelectorAll(`[data-sec="${sec}"]`).forEach(a => a.classList.add('active'));

  // Celular (como en el CRM de SanOu): sin barra de abajo; cada sección muestra «‹ Inicio» y su título,
  // y el botón o el gesto de «atrás» del teléfono vuelve al Inicio en lugar de salir del CRM.
  opts = opts || {};
  document.body.classList.toggle('en-sec', sec !== 'panel');
  const tit = $('sec-titulo'); if (tit) tit.textContent = SEC_TITULOS[sec] || '';
  if (esCelu() && currentSec !== sec) {
    try {
      if (sec !== 'panel' && !opts.desdeHistorial) {
        if (history.state && history.state.sec) history.replaceState({ sec }, '', location.pathname);
        else history.pushState({ sec }, '', location.pathname);
      }
    } catch (e) {}
    window.scrollTo(0, 0);
  }

  if (currentSec !== sec) {
    currentSec = sec;
    loadSection(sec);
  }
}
const SEC_TITULOS = { facturacion: 'Facturación', clientes: 'Clientes', productos: 'Productos', pedidos: 'Pedidos', comprobantes: 'Pagos', leads: 'Consultas' };
function esCelu() { try { return matchMedia('(max-width: 768px)').matches; } catch (e) { return false; } }
function volverInicio() {
  if (currentSec === 'panel') { window.scrollTo({ top: 0, behavior: 'smooth' }); return; }
  if (esCelu() && history.state && history.state.sec) { history.back(); return; }
  goTo('panel');
}
if (typeof window !== 'undefined' && window.addEventListener) window.addEventListener('popstate', () => {
  if (!esCelu()) return;
  const st = history.state;
  if (st && st.sec) { if (currentSec !== st.sec) goTo(st.sec, { desdeHistorial: true }); }
  else if (currentSec !== 'panel') goTo('panel', { desdeHistorial: true });
});
if (document.body && document.body.classList) document.body.classList.add('con-volver');

function loadSection(sec) {
  const loaders = {
    panel:        loadPanel,
    facturacion:  loadFacturacion,
    clientes:     loadClientes,
    productos:    loadProductos,
    pedidos:      loadPedidos,
    comprobantes: loadComprobantes,
    leads:        typeof loadLeads === 'function' ? loadLeads : null,
  };
  if (loaders[sec]) loaders[sec]();
}

// ─── CACHÉ DE DATOS ───────────────────────────────────────────

const _cache = {};
async function getData(action, tab, force = false) {
  const key = action + (tab ? ':' + tab : '');
  if (!force && _cache[key]) return _cache[key];
  const params = { action };
  if (tab) params.tab = tab;
  const res = sinError(await crm(params));
  const data = res.rows || res.stats || res.fotos || [];
  _cache[key] = data;
  return data;
}
function invalidate(...keys) {
  keys.forEach(k => delete _cache[k]);
}

// ─── ESCRITURAS SEGURAS Y CACHÉ LOCAL ─────────────────────────
// crmOk: falla si el backend responde ok:false (antes se mostraba "guardado" aunque fallara).
async function crmOk(params) {
  const r = await crm(params);
  if (!r || r.ok === false) throw new Error((r && r.error) || 'No se pudo guardar');
  return r;
}
// unaVez: evita que un doble clic mande dos veces la misma acción.
const _ocupado = {};
async function unaVez(clave, fn) {
  if (_ocupado[clave]) return;
  _ocupado[clave] = true;
  try { return await fn(); } finally { _ocupado[clave] = false; }
}
// Caché en localStorage: cada sección pinta al instante y se actualiza en segundo plano.
const _LS = location.pathname.includes('panel-ops') ? 'vsbops_' : 'vsbcrm_';
const LS_TTL = 40000;
function lsGuardar(k, data) { try { localStorage.setItem(_LS + k, JSON.stringify({ t: Date.now(), d: data })); } catch {} }
function lsLeer(k) { try { const o = JSON.parse(localStorage.getItem(_LS + k) || 'null'); return o && Array.isArray(o.d) ? o : null; } catch { return null; } }
function lsBorrarTodo() { try { Object.keys(localStorage).filter(k => k.startsWith(_LS)).forEach(k => localStorage.removeItem(k)); } catch {} }
// Campos de cliente que el backend guarda hoy (pestaña Clientes)
const CLI_CAMPOS_GUARDADOS = ['nombre','apellido','telefono','email','dni','direccion','cp','ciudad','provincia','cuit','iva','razon','notas'];

// ─── PANEL (DASHBOARD) ───────────────────────────────────────

// ─── AVISOS "VOLVIÓ EL STOCK" ───
// Personas que pidieron aviso de un producto que ya tiene stock: botón de WhatsApp con el mensaje armado.
let _avisos = [];
function _saludoHora() { const h = new Date().getHours(); return h < 13 ? 'Buen día' : h < 20 ? 'Buenas tardes' : 'Buenas noches'; }
async function cargarAvisosStock() {
  try {
    const r = await crmOk({ action: 'list', tab: 'Avisos' });
    _avisos = (r.rows || []).filter(a => a.estado !== 'Avisado');
    if (!_productos.length) {
      const rp = await crm({ action: 'ext_productos_list' });
      _productos = rp.rows || [];
    }
    pintarAvisosStock();
  } catch (e) { /* sin avisos todavía: la tarjeta queda oculta */ }
}
function pintarAvisosStock() {
  const card = $('avisos-card'); if (!card) return;
  const conStock = new Set(_productos.filter(p => p.stock).map(p => String(p.nombre || '').trim().toLowerCase()));
  const listos = _avisos.filter(a => conStock.has(String(a.producto || '').trim().toLowerCase()));
  const esperando = _avisos.length - listos.length;
  card.hidden = !_avisos.length;
  $('avisos-n').textContent = listos.length ? listos.length + ' para avisar' : '';
  _badge('badge-avisos', listos.length);
  $('avisos-lista').innerHTML = (listos.length ? listos.map(a => {
    const nombre = String(a.nombre || '').split(' ')[0];
    const msg = `${_saludoHora()} ${nombre}! Te escribimos de Virtual Shop Baires: volvimos a tener *${a.producto}*. ¿Te lo reservamos? Lo ves acá: https://virtualshopbaires.com.ar/productos.html?buscar=${encodeURIComponent(a.producto)}`;
    return `<div class="aviso-fila">
      <div class="aviso-info"><strong>${hx(a.nombre)}</strong><span>${hx(a.producto)}</span>
        <small>Pidió aviso el ${hx(fmtFecha(a.fecha))}${a.email ? ' · ' + hx(a.email) : ''}${a.mail ? ' · email enviado ✓' : ''}</small></div>
      <div class="aviso-acc">
        <a class="btn-wa-aviso" href="https://wa.me/${hx(String(a.whatsapp).replace(/\D/g, ''))}?text=${encodeURIComponent(msg)}" target="_blank" rel="noopener"><i class="fa-brands fa-whatsapp"></i> Avisar</a>
        <button type="button" class="btn-secondary btn-sm" onclick="marcarAvisado('${hx(a.id)}')">Ya le avisé</button>
      </div></div>`;
  }).join('') : '<p class="text-muted" style="margin:4px 0">Nadie para avisar por ahora.</p>') +
    (esperando ? `<p class="text-muted" style="margin:10px 0 0;font-size:.8rem">${esperando} ${esperando === 1 ? 'persona espera' : 'personas esperan'} productos que todavía no tienen stock.</p>` : '');
}
function marcarAvisado(id) {
  unaVez('avisado-' + id, async () => {
    try {
      await crmOk({ action: 'update', tab: 'Avisos', id, estado: 'Avisado', avisado: new Date().toLocaleString('es-AR') });
      _avisos = _avisos.filter(a => String(a.id) !== String(id));
      pintarAvisosStock(); toast('Marcado como avisado');
    } catch (e) { toast('Error: ' + e.message, 'err'); }
  });
}

// Celular: pantalla de inicio con botones grandes a cada parte del CRM, últimas ventas web y resumen del mes
function _badge(id, n) {
  const b = $(id); if (!b) return;
  const antes = b.hidden ? 0 : Number(b.textContent) || 0;
  b.hidden = !n;
  b.textContent = n > 99 ? '99+' : String(n || '');
  if (n && n !== antes) { b.classList.remove('inicio-badge-pop'); void b.offsetWidth; b.classList.add('inicio-badge-pop'); }
}
function verAvisosStock() {
  const card = $('avisos-card');
  if (!card || card.hidden) { toast('Nadie pidió aviso de stock por ahora'); return; }
  card.scrollIntoView({ behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth', block: 'start' });
}
// Clave de un pedido para guardar cambios (Mercado Pago o pedido de la web)
const _claveDe = p => p.fuente === 'mp' ? 'mp:' + p._mpId : 'row:' + (p._row || 0);
const _COBRADO = ['Confirmado', 'En camino', 'Entregado'];

// Botones grandes para el día a día: pagado / entregado / eliminar
function _botonesPedidoHTML(p) {
  const est = p.estado || 'Pendiente', k = hx(_claveDe(p));
  return `${typeof avisoComprobanteHTML === 'function' && !_COBRADO.includes(est) && est !== 'Cancelado' ? avisoComprobanteHTML(p) : ''}<div class="ped-rapidos">
    ${_COBRADO.includes(est) || est === 'Cancelado' ? '' : (typeof faltaComprobante === 'function' && faltaComprobante(p))
        ? `<button type="button" class="btn-primary btn-sm" disabled title="Falta el comprobante"><i class="fa-solid fa-circle-check"></i> Marcar pagado</button>`
        : `<button type="button" class="btn-primary btn-sm" onclick="event.stopPropagation();marcarEstado('${k}','Confirmado')"><i class="fa-solid fa-circle-check"></i> Marcar pagado</button>`}
    ${est === 'Entregado' || !_COBRADO.includes(est) ? '' : `<button type="button" class="btn-secondary btn-sm" onclick="event.stopPropagation();marcarEstado('${k}','Entregado')"><i class="fa-solid fa-box-open"></i> Marcar entregado</button>`}
    <button type="button" class="btn-danger btn-sm" onclick="event.stopPropagation();eliminarPedido('${k}')"><i class="fa-solid fa-trash"></i> Eliminar</button>
  </div>`;
}

function _detallePedidoHTML(p) {
  const comp = _comprobante(p), notas = _notasSinComprobante(p);
  return `<div class="panel-rec-cuerpo">
    ${typeof pedidoContactoHTML === 'function' ? pedidoContactoHTML(p) : ''}
    ${typeof productosPedidoHTML === 'function' ? productosPedidoHTML(p) : ''}
    ${comp ? `<div><a href="${hx(comp)}" target="_blank" rel="noopener" class="btn-secondary btn-sm" style="text-decoration:none"><i class="fa-solid fa-receipt"></i> Ver comprobante de pago</a></div>` : ''}
    ${notas ? `<div><span class="ped-label">Notas:</span> ${hx(notas)}</div>` : ''}
    ${typeof conocioTexto === 'function' && conocioTexto(p.conocio) ? `<div><span class="ped-label">Cómo nos conoció:</span> ${hx(conocioTexto(p.conocio))}</div>` : ''}
    ${typeof reembolsoParcialHTML === 'function' ? reembolsoParcialHTML(p) : ''}
    ${typeof seguimientoPedidoHTML === 'function' && _COBRADO.includes(p.estado || 'Pendiente') ? seguimientoPedidoHTML(p) : ''}
    ${_botonesPedidoHTML(p)}
  </div>`;
}

function _detalleClienteHTML(c) {
  const ped = _pedidos.length ? pedidosDeCliente(c) : [];
  const gastado = ped.filter(p => _COBRADO.includes(p.estado || 'Pendiente'))
    .reduce((s, p) => s + _num(p.total !== undefined && p.total !== '' ? p.total : p.monto), 0);
  const tel = String(c.telefono || '').replace(/\D/g, '');
  return `<div class="panel-rec-cuerpo">
    ${c.email ? `<div><span class="ped-label">Email:</span> ${hx(c.email)}</div>` : ''}
    ${c.telefono ? `<div><span class="ped-label">Teléfono:</span> ${hx(c.telefono)}${tel ? ` · <a href="https://wa.me/${tel.length <= 10 ? '549' + tel : tel}" target="_blank" rel="noopener">WhatsApp</a>` : ''}</div>` : ''}
    ${c.direccion || c.ciudad ? `<div><span class="ped-label">Dirección:</span> ${hx([c.direccion, c.ciudad].filter(Boolean).join(' · '))}</div>` : ''}
    <div><span class="ped-label">Compras:</span> ${ped.length}${gastado ? ` · ${fmtMoney(gastado)} pagado` : ''}</div>
    ${ped.slice(0, 3).map(p => `<button type="button" class="panel-rec-sub ped-link" onclick="irAPedidos('todos','','${hx(_claveDe(p) + '|' + (p.orderNumber || ''))}')">${fmtFecha(p.timestamp || p.fecha || '')} · ${hx(textoProductos(p))} · ${badgeEstado(p.estado || 'Pendiente')} <i class="fa-solid fa-chevron-right" aria-hidden="true"></i></button>`).join('')}
    <div class="ped-rapidos"><button type="button" class="btn-secondary btn-sm" data-historial><i class="fa-solid fa-clock-rotate-left"></i> Ver todo el historial</button></div>
  </div>`;
}

// Marca pagado / entregado desde los botones y actualiza lo que está a la vista
async function marcarEstado(clave, estado) {
  const p0 = _buscarPedido(clave), anterior = p0 ? (p0.estado || 'Pendiente') : '';
  await _guardarEstado(clave, estado, () => _ofrecerDeshacer(clave, estado, anterior));
}
function _refrescarTrasEstado() {
  if (currentSec === 'pedidos') filtrarPedidos();
  if (currentSec === 'panel') loadPanel();
  else if (typeof pintarBandejaHoy === 'function') pintarBandejaHoy();
}
// «Deshacer» unos segundos después de marcar pagado / entregado. Volver de pagado a «Pendiente» repone el
// stock igual que una cancelación antes del envío (lo hace el servidor, DEC-VSB-029).
function _ofrecerDeshacer(clave, estado, anterior) {
  const txt = estado === 'Confirmado' ? 'Marcado como pagado ✓' : estado === 'Entregado' ? 'Marcado como entregado ✓' : 'Estado actualizado ✓';
  if (!anterior || anterior === estado || !['Confirmado', 'Entregado'].includes(estado) || typeof avisoDeshacer !== 'function') { toast(txt); return; }
  avisoDeshacer(txt, () => _guardarEstado(clave, anterior, () =>
    toast(estado === 'Confirmado' ? 'Listo, volvió a «' + anterior + '» (el stock se repone solo)' : 'Listo, volvió a «' + anterior + '»')));
}

const _ESTADO_SIMPLE = { Pendiente: 'Falta pagar', Confirmado: 'Pagado', 'En camino': 'En camino', Entregado: 'Entregado', Cancelado: 'Cancelado' };

function _pintarVentasWeb(pedidos) {
  const t = p => { const d = parseFecha(p.timestamp || p.fecha); return d ? d.getTime() : 0; };
  const rec = [...pedidos].sort((a, b) => t(b) - t(a)).slice(0, 4);   // la más nueva arriba
  $('inicio-ventas').innerHTML = rec.length ? rec.map(p => {
    const nombre = [p.nombre, p.apellido].filter(Boolean).join(' ') || p.cliente || '—';
    const estado = p.estado || 'Pendiente';
    const total = _num(p.total !== undefined && p.total !== '' ? p.total : p.monto);
    return `<button type="button" class="inicio-venta" onclick="irAPedidos('todos','','${hx(_claveDe(p) + '|' + (p.orderNumber || ''))}')">
      <span class="inicio-venta-txt"><b>${hx(nombre)}</b>
        <small><i class="inicio-dot est-${hx(estado.toLowerCase().replace(/\s+/g, '-'))}" aria-hidden="true"></i>${hx(_ESTADO_SIMPLE[estado] || estado)} · ${hx(fmtFecha(p.timestamp || p.fecha || ''))}</small></span>
      <span class="inicio-venta-total">${total ? fmtMoney(total) : '—'}</span>
    </button>`;
  }).join('') : uiVacio('fa-inbox', 'Todavía no hay ventas', 'Las compras de la tienda van a aparecer acá.');
}

async function _pintarResumenMes() {
  const el = $('panel-resumen');
  el.innerHTML = '<div class="inicio-resumen-card skeleton" style="min-height:150px"></div>';
  try {
    const [pedidos, prodRes] = await Promise.all([
      crm({ action: 'ext_pedidos_listar', todos: 1 }).then(r => Array.isArray(sinError(r)) ? _sinEliminados(r) : []),
      crm({ action: 'productos_list' }),
    ]);
    const hoy = new Date();
    const mes = agruparFacturacion(pedidos, prodRes.rows || []).meses
      .find(b => b.d.getFullYear() === hoy.getFullYear() && b.d.getMonth() === hoy.getMonth())
      || { monto: 0, ben: 0, benParcial: false, n: 0, pendN: 0 };
    let ganancia, nota = '';
    if (!mes.n) ganancia = fmtMoney(0);
    else if (mes.benParcial && !mes.ben) { ganancia = '—'; nota = 'Faltan los costos de los productos'; }
    else { ganancia = fmtMoney(mes.ben); if (mes.benParcial) nota = 'Aproximada: faltan costos de algunos productos'; }
    const nombreMes = hoy.toLocaleDateString('es-AR', { month: 'long' });
    el.innerHTML = `<button type="button" class="inicio-resumen-card" onclick="goTo('facturacion')" aria-label="Ver facturación de ${hx(nombreMes)}">
      <span class="inicio-num"><small>Facturación</small><b class="inicio-num-fact">${fmtMoney(mes.monto)}</b></span>
      <span class="inicio-num"><small>Ganancia</small><b class="inicio-num-gan">${ganancia}</b>${nota ? `<em>${hx(nota)}</em>` : ''}</span>
      <span class="inicio-resumen-pie"><i class="fa-solid fa-bag-shopping" aria-hidden="true"></i> ${mes.n} ${mes.n === 1 ? 'venta' : 'ventas'} en ${hx(nombreMes)}${mes.pendN ? ` <span class="inicio-pend">· ${mes.pendN} sin pagar todavía</span>` : ''}</span>
    </button>`;
  } catch (e) {
    _resumenPintado = false;
    el.innerHTML = uiError(e.message, '_pintarResumenMes()');
  }
}

const _esCelu = () => typeof matchMedia === 'function' && matchMedia('(max-width: 768px)').matches;
let _resumenPintado = false;
function _inicioCelu(pedidos) {
  _pintarVentasWeb(pedidos);
  _badge('badge-pedidos', pedidos.filter(p => (p.estado || 'Pendiente') === 'Pendiente').length);
  _badge('badge-pagos', pedidos.filter(p => _comprobante(p) && (p.estado || 'Pendiente') === 'Pendiente').length);
}
// Si se achica la ventana hasta tamaño celular, el resumen se carga en ese momento
if (typeof matchMedia === 'function') matchMedia('(max-width: 768px)').addEventListener('change', e => { if (e.matches && currentSec === 'panel' && !_resumenPintado) { _resumenPintado = true; _pintarResumenMes(); } });

async function loadPanel() {
  cargarAvisosStock();
  const cards = $('panel-cards');
  // Los «cargando» solo la primera vez: al refrescar no parpadea ni se cierra lo que está desplegado
  const abiertosPanel = new Set([...document.querySelectorAll('#sec-panel details[open][data-k]')].map(d => d.dataset.k));
  if (!cards.children.length) {
    cards.innerHTML = '<div class="stat-card skeleton"></div>'.repeat(4);
    $('panel-pedidos-rec').innerHTML = uiCargando(5);
    $('panel-clientes-rec').innerHTML = uiCargando(5);
  }
  if (_esCelu()) { _resumenPintado = true; _pintarResumenMes(); }
  if (_pedidos.length) _inicioCelu(_pedidos); else $('inicio-ventas').innerHTML = uiCargando(3);

  try {
    // Clientes: fuente principal
    const clientes = await getData('list', 'Clientes');

    // Pedidos: usar cache si ya cargó (prefetchAll), si no fetchear
    let pedidos = _pedidos.length ? _pedidos : [];
    if (!pedidos.length) {
      const raw = sinError(await crm({ action: 'ext_pedidos_listar' }));
      pedidos = Array.isArray(raw) ? _sinEliminados([...raw].reverse()) : [];
      _pedidos = pedidos;
    }

    const mes = new Date(); mes.setDate(1); mes.setHours(0,0,0,0);
    const pendientes = pedidos.filter(p => (p.estado||'Pendiente') === 'Pendiente').length;
    const delMes     = pedidos.filter(p => {
      const d = parseFecha(p.timestamp || p.fecha);
      return d && d >= mes;
    });
    // Facturación = solo lo cobrado (sin pendientes ni cancelados), con montos tipo «12.500» bien leídos
    const factMes = delMes.filter(p => ESTADOS_COBRADOS.includes(p.estado || 'Pendiente'))
      .reduce((s,p) => s + _num(p.total !== undefined && p.total !== '' ? p.total : p.monto), 0);

    cards.innerHTML = `
      <div class="stat-card stat-card-link" onclick="irAClientes()">
        <div class="stat-label"><i class="fa-solid fa-users" style="color:var(--red)"></i> Clientes</div>
        <div class="stat-val">${clientes.length}</div>
      </div>
      <div class="stat-card stat-card-link" onclick="irAPedidos('todos','Pendiente')">
        <div class="stat-label"><i class="fa-solid fa-clock" style="color:#f59e0b"></i> Pendientes</div>
        <div class="stat-val text-yellow">${pendientes}</div>
        <div class="stat-sub">${pedidos.length} totales</div>
      </div>
      <div class="stat-card stat-card-link" onclick="irAPedidos('mes','')">
        <div class="stat-label"><i class="fa-solid fa-calendar-day" style="color:var(--green)"></i> Este mes</div>
        <div class="stat-val">${delMes.length}</div>
        <div class="stat-sub">pedidos</div>
      </div>
      <div class="stat-card stat-card-link" onclick="goTo('facturacion')">
        <div class="stat-label"><i class="fa-solid fa-dollar-sign" style="color:var(--green)"></i> Facturación</div>
        <div class="stat-val">${fmtMoney(factMes)}</div>
        <div class="stat-sub">cobrado este mes</div>
      </div>`;

    _inicioCelu(pedidos);

    // Pedidos recientes (formato web: nombre+apellido, total, estado)
    const tPed = p => { const d = parseFecha(p.timestamp || p.fecha); return d ? d.getTime() : 0; };
    const recPed = [...pedidos].sort((a, b) => tPed(b) - tPed(a)).slice(0, 5);   // el más nuevo arriba
    $('panel-pedidos-rec').innerHTML = recPed.length ? recPed.map(p => {
      const nombre = [p.nombre, p.apellido].filter(Boolean).join(' ') || p.cliente || '—';
      const total  = p.total ? fmtMoney(p.total) : p.monto ? fmtMoney(p.monto) : '—';
      return `<details class="panel-rec-det" data-k="${hx(_claveDe(p) + '|' + (p.orderNumber || ''))}"${abiertosPanel.has(_claveDe(p) + '|' + (p.orderNumber || '')) ? ' open' : ''}><summary class="panel-rec-item panel-rec-clickable">
        <div class="panel-rec-left">
          <div class="panel-rec-name">${hx(nombre)}</div>
          <div class="panel-rec-sub">${typeof fechaHoraPedido === 'function' ? fechaHoraPedido(p.timestamp||p.fecha||'') : fmtFecha(p.timestamp||p.fecha||'')} · ${hx(pagoVisible(p))}</div>
        </div>
        <div class="panel-rec-right">
          <div class="panel-rec-total">${total}</div>
          ${badgeEstado(p.estado||'Pendiente')}
        </div>
      </div></summary>${_detallePedidoHTML(p)}</details>`;
    }).join('') : uiVacio('fa-inbox', 'Todavía no hay pedidos', 'Los pedidos de la tienda van a aparecer acá.', { texto: 'Ir a Pedidos', onclick: "goTo('pedidos')" });

    // Clientes recientes
    const recCli = [...clientes].reverse().slice(0, 5);
    const recCliWrap = $('panel-clientes-rec');
    recCliWrap.innerHTML = '';
    if (recCli.length) {
      recCli.forEach(c => {
        const item = document.createElement('details');
        item.className = 'panel-rec-det';
        item.dataset.k = 'cli|' + (c.id || c.email || c.nombre || '');
        if (abiertosPanel.has(item.dataset.k)) item.open = true;
        item.innerHTML = `<summary class="panel-rec-item panel-rec-clickable"><div class="panel-rec-left"><div class="panel-rec-name">${hx(c.nombre||'—')}</div><div class="panel-rec-sub">${hx(c.email||c.telefono||'')}</div></div><div class="panel-rec-right" style="font-size:0.78rem;color:var(--text2)">${hx(c.ciudad||'')}</div></summary>${_detalleClienteHTML(c)}`;
        item.querySelector('[data-historial]').addEventListener('click', () => { goTo('clientes'); verHistorialCliente(c); });
        recCliWrap.appendChild(item);
      });
    } else {
      recCliWrap.innerHTML = uiVacio('fa-user', 'Todavía no hay clientes', 'Cuando alguien compre o se registre va a aparecer acá.', { texto: 'Agregar cliente', icono: 'fa-plus', onclick: "goTo('clientes');abrirModalCliente()" });
    }
    if (typeof pintarBandejaHoy === 'function') pintarBandejaHoy();

  } catch(e) {
    cards.innerHTML = `<div class="stat-card" style="grid-column:1/-1">${uiError(e.message, 'loadPanel()')}</div>`;
    $('panel-pedidos-rec').innerHTML = '';
    $('panel-clientes-rec').innerHTML = '';
    $('inicio-ventas').innerHTML = uiError(e.message, 'loadPanel()');
  }
}

// ─── FACTURACIÓN ─────────────────────────────────────────────

let _factData = null, _factTab = 'anios';

function parseDetalle(det) {
  if (!det) return [];
  return String(det).split(',').map(s => {
    const m = s.trim().match(/^(\d+)x\s+(.+)$/);
    return m ? { nombre: m[2].trim(), cantidad: +m[1] } : null;
  }).filter(Boolean);
}

const lunesDe = d => { const x = new Date(d); x.setHours(0,0,0,0); const wd=(x.getDay()+6)%7; x.setDate(x.getDate()-wd); return x; };
// Acepta «2026-11-25 14:30», ISO y también «25/11/2026 14:30» (día primero, como en Argentina)
const parseFecha = f => {
  if (f instanceof Date) return isNaN(f) ? null : f;
  const s = String(f ?? '').trim();
  if (!s) return null;
  const m = s.match(/^(\d{1,2})\/(\d{1,2})\/(\d{2,4})(?:[ ,T]+(\d{1,2}):(\d{2}))?/);
  if (m) {
    const y = +m[3] < 100 ? 2000 + +m[3] : +m[3];
    const d = new Date(y, m[2] - 1, +m[1], +(m[4] || 0), +(m[5] || 0));
    return isNaN(d) ? null : d;
  }
  const d = new Date(s.replace(' ','T')); return isNaN(d) ? null : d;
};

const _num = v => {
  if (typeof v === 'number') return v;
  let s = String(v ?? '').replace(/[^\d.,-]/g, '');
  if (s.includes(',')) s = s.replace(/\./g, '').replace(',', '.');
  else if (/^\d{1,3}(\.\d{3})+$/.test(s)) s = s.replace(/\./g, '');
  const n = parseFloat(s); return isNaN(n) ? 0 : n;
};
const ESTADOS_COBRADOS = ['Confirmado', 'En camino', 'Entregado'];

function agruparFacturacion(pedidos, productos) {
  const costos = {};
  productos.forEach(x => { const c = _num(x.costo); if (c > 0) costos[String(x.nombre).trim().toLowerCase()] = c; });
  const hayCostos = Object.keys(costos).length > 0;
  const ventas = pedidos.map(p => {
    const estado = p.estado || 'Pendiente';
    const items = parseDetalle(p.productos || p.detalle).map(it => ({ ...it, nombre: it.nombre.split(' · ')[0].trim() }));
    // Lo cobrado menos lo que Mercado Pago devolvió en reembolsos parciales
    const devuelto = _num(p.reembolsoParcial);
    const monto = Math.max(0, _num(p.total !== undefined && p.total !== '' ? p.total : p.monto) - devuelto);
    let costo = 0, costoCompleto = hayCostos && items.length > 0;
    items.forEach(it => { const c = costos[it.nombre.toLowerCase()]; if (c) costo += c * (it.cantidad || 1); else costoCompleto = false; });
    const cliente = [p.nombre, p.apellido].filter(Boolean).join(' ') || p.cliente || '—';
    // La ganancia sale de lo que pagó por los productos (subtotal − descuento), sin el envío. Los de Mercado Pago
    // no tienen subtotal: al total se le resta el envío cobrado (columna Envío o la zona del detalle, v38).
    const sub = _num(p.subtotal), base = sub > 0 ? Math.min(monto, sub - _num(p.descuento) - devuelto) : Math.max(0, monto - _num(p.envio));
    return { fecha: parseFecha(p.timestamp || p.fecha), monto, estado, beneficio: costoCompleto ? base - costo : null, items,
             cliente, numero: p.orderNumber || p.id || '', detalle: p.productos || p.detalle || '', pago: p.metodoPago || p.metodo || '' };
  }).filter(v => v.fecha && v.estado !== 'Cancelado');

  const bucket = (map, key, d, v) => {
    const b = map[key] || (map[key] = { monto:0, ben:0, benParcial:false, n:0, pendN:0, pendMonto:0, d, prod:{}, compras:[] });
    b.compras.push(v);
    if (!ESTADOS_COBRADOS.includes(v.estado)) { b.pendN++; b.pendMonto += v.monto; return; }
    b.monto += v.monto; b.n++;
    if (v.beneficio === null) b.benParcial = true; else b.ben += v.beneficio;
    v.items.forEach(it => { b.prod[it.nombre] = (b.prod[it.nombre]||0)+(it.cantidad||1); });
  };
  const por = { anios:{}, meses:{}, semanas:{} };
  ventas.forEach(v => {
    bucket(por.anios,   v.fecha.getFullYear(),                                   new Date(v.fecha.getFullYear(),0,1), v);
    bucket(por.meses,   v.fecha.getFullYear()+'-'+v.fecha.getMonth(),            new Date(v.fecha.getFullYear(), v.fecha.getMonth(), 1), v);
    const l = lunesDe(v.fecha);
    bucket(por.semanas, l.getTime(),                                             l, v);
  });
  const orden = o => Object.values(o).sort((a,b) => b.d - a.d);
  return { anios: orden(por.anios), meses: orden(por.meses), semanas: orden(por.semanas) };
}

function fmtPeriodo(tab, b) {
  if (tab === 'anios')   return String(b.d.getFullYear());
  if (tab === 'meses')   return b.d.toLocaleDateString('es-AR', { month:'long', year:'numeric' });
  const fin = new Date(b.d); fin.setDate(fin.getDate()+6);
  return b.d.toLocaleDateString('es-AR',{day:'2-digit',month:'2-digit'}) + ' – ' + fin.toLocaleDateString('es-AR',{day:'2-digit',month:'2-digit',year:'numeric'});
}

async function loadFacturacion(force=false) {
  const el = $('fact-table');
  el.innerHTML = uiCargando(6);
  try {
    const [pedidos, productoRes] = await Promise.all([
      crm({ action: 'ext_pedidos_listar', todos: 1 }).then(r => Array.isArray(sinError(r)) ? _sinEliminados(r) : []),
      crm({ action: 'productos_list' })
    ]);
    const productos = productoRes.rows || [];
    _factData = agruparFacturacion(pedidos, productos);
    renderFact();
  } catch(e) {
    el.innerHTML = uiError(e.message, 'loadFacturacion(true)');
  }
}

function factTab(tab) { _factTab = tab; renderFact(); }   // quedó de la versión con pestañas

// Facturación en una sola pantalla (como en el CRM de SanOu): mosaicos de esta semana / este mes / este año,
// beneficio, promedios y las listas por año, mes y semana. Cada fila se despliega con sus compras y productos.
const _factAbiertas = new Set();                       // filas desplegadas: quedan así aunque se actualice
const _factVerTodo = { meses: false, semanas: false };
const FACT_CORTE = 6;                                   // meses y semanas que se ven sin tocar «Ver todos»

function _factDe(lista, d) {
  return lista.find(b => b.d.getTime() === d.getTime()) || { monto: 0, ben: 0, benParcial: false, n: 0, pendN: 0, pendMonto: 0, d, prod: {}, compras: [] };
}
function _factBen(b) {
  if (!b.n || (b.benParcial && !b.ben)) return '—';
  return fmtMoney(b.ben) + (b.benParcial ? ' *' : '');
}
function _factVentas(n) { return n === 1 ? '1 venta' : n + ' ventas'; }

function renderFact() {
  if (!_factData) return;
  const el = $('fact-table'), D = _factData;
  if (!D.anios.length) {
    el.innerHTML = uiVacio('fa-chart-line', 'Todavía no hay ventas', 'Cuando entren pedidos vas a ver acá lo facturado por año, mes y semana.', { texto: 'Ir a Pedidos', onclick: "goTo('pedidos')" });
    return;
  }
  const hoy = new Date();
  const sem  = _factDe(D.semanas, lunesDe(hoy));
  const mes  = _factDe(D.meses, new Date(hoy.getFullYear(), hoy.getMonth(), 1));
  const anio = _factDe(D.anios, new Date(hoy.getFullYear(), 0, 1));

  // Promedios: desde la primera venta cobrada hasta hoy
  const tot = D.anios.reduce((t, b) => ({ monto: t.monto + b.monto, ben: t.ben + b.ben, n: t.n + b.n, parcial: t.parcial || b.benParcial }), { monto: 0, ben: 0, n: 0, parcial: false });
  let primera = null;
  D.anios.forEach(b => b.compras.forEach(v => { if (ESTADOS_COBRADOS.includes(v.estado) && (!primera || v.fecha < primera)) primera = v.fecha; }));
  const semanasT = primera ? Math.max(1, Math.ceil((hoy - lunesDe(primera)) / (7 * 864e5))) : 1;
  const mesesT   = primera ? Math.max(1, (hoy.getFullYear() - primera.getFullYear()) * 12 + hoy.getMonth() - primera.getMonth() + 1) : 1;
  const uno = n => (Math.round(n * 10) / 10).toLocaleString('es-AR');
  const hayBen = tot.n > 0 && !(tot.parcial && !tot.ben);
  const marca = tot.parcial ? ' *' : '';

  const mosaico = (icono, titulo, valor, sub, ben) => `
    <div class="fact-card${ben ? ' fact-card-ben' : ''}">
      <i class="fa-solid ${icono} fact-card-ic" aria-hidden="true"></i>
      <div class="fact-card-val">${valor}</div>
      <div class="fact-card-tit">${titulo}</div>
      <div class="fact-card-sub">${sub}</div>
    </div>`;
  const subBen = b => !b.n ? 'sin ventas' : (b.benParcial ? 'faltan costos de algunos productos' : _factVentas(b.n));
  const fila = (tab, b) => {
    const k = tab + '|' + b.d.getTime(), ab = _factAbiertas.has(k);
    return `<div class="fact-fila${ab ? ' abierta' : ''}" role="button" tabindex="0" aria-expanded="${ab}" data-k="${k}">
        <span class="fact-et"><span class="fact-et-tit"><i class="fa-solid fa-chevron-right fact-chev" aria-hidden="true"></i>${hx(fmtPeriodo(tab, b))}</span>
          <small>${_factVentas(b.n)}${b.pendN ? ' · ' + b.pendN + ' sin pagar (' + fmtMoney(b.pendMonto) + ')' : ''}</small></span>
        <span class="fact-cifras"><b>${fmtMoney(b.monto)}</b><span class="fact-ben${b.ben < 0 ? ' negativa' : ''}">${b.n ? '↑ ' + _factBen(b) : ''}</span></span>
      </div>
      <div class="fact-det" data-det="${k}"${ab ? '' : ' hidden'}>${ab ? _factDetalle(b) : ''}</div>`;
  };
  const lista = (tab, titulo, icono) => {
    const todas = D[tab], corta = tab !== 'anios' && !_factVerTodo[tab] && todas.length > FACT_CORTE;
    const filas = corta ? todas.slice(0, FACT_CORTE) : todas;
    return `<div class="fact-lista"><h3><i class="fa-solid ${icono}" aria-hidden="true"></i> ${titulo} <small>facturación · beneficio</small></h3>
      ${filas.map(b => fila(tab, b)).join('')}
      ${corta ? `<button type="button" class="btn-secondary btn-sm fact-mas" data-tab="${tab}">Ver ${tab === 'meses' ? 'todos los meses' : 'todas las semanas'} (${todas.length})</button>` : ''}
    </div>`;
  };

  el.innerHTML = `
    <h2 class="fact-sec">Facturación</h2>
    <div class="fact-cards">
      ${mosaico('fa-calendar-week', 'Esta semana', fmtMoney(sem.monto), _factVentas(sem.n))}
      ${mosaico('fa-calendar-days', 'Este mes', fmtMoney(mes.monto), _factVentas(mes.n))}
      ${mosaico('fa-calendar', 'Este año', fmtMoney(anio.monto), _factVentas(anio.n))}
    </div>
    <h2 class="fact-sec">Beneficio <small>(facturación − costo)</small></h2>
    <div class="fact-cards">
      ${mosaico('fa-arrow-trend-up', 'Esta semana', _factBen(sem), subBen(sem), true)}
      ${mosaico('fa-arrow-trend-up', 'Este mes', _factBen(mes), subBen(mes), true)}
      ${mosaico('fa-arrow-trend-up', 'Este año', _factBen(anio), subBen(anio), true)}
    </div>
    <div class="fact-prom"><h3>Promedios</h3>
      <div class="fact-prom-grid">
        <div><span>${uno(tot.n / semanasT)}</span>ventas / semana</div>
        <div><span>${uno(tot.n / mesesT)}</span>ventas / mes</div>
        <div><span>${fmtMoney(Math.round(tot.monto / semanasT))}</span>por semana</div>
        <div><span>${fmtMoney(Math.round(tot.monto / mesesT))}</span>por mes</div>
        <div><span class="fact-prom-ben">${hayBen ? fmtMoney(Math.round(tot.ben / semanasT)) + marca : '—'}</span>beneficio / semana</div>
        <div><span class="fact-prom-ben">${hayBen ? fmtMoney(Math.round(tot.ben / mesesT)) + marca : '—'}</span>beneficio / mes</div>
      </div>
      ${primera ? `<p class="fact-nota">Desde la primera venta cobrada (${primera.toLocaleDateString('es-AR')}).</p>` : ''}
    </div>
    ${lista('anios', 'Por año', 'fa-calendar')}
    ${lista('meses', 'Por mes', 'fa-calendar-days')}
    ${lista('semanas', 'Por semana', 'fa-calendar-week')}
    ${tot.parcial ? '<p class="fact-nota">* Beneficio aproximado: faltan los costos de algunos productos.</p>' : ''}`;

  el.querySelectorAll('.fact-fila').forEach(f => {
    const abrir = () => {
      const k = f.dataset.k, det = el.querySelector(`[data-det="${k}"]`), ab = det.hidden;
      if (ab && !det.innerHTML) { const [tab, t] = k.split('|'); const b = D[tab].find(x => String(x.d.getTime()) === t); if (b) det.innerHTML = _factDetalle(b); }
      det.hidden = !ab; f.classList.toggle('abierta', ab); f.setAttribute('aria-expanded', String(ab));
      if (ab) _factAbiertas.add(k); else _factAbiertas.delete(k);
    };
    f.addEventListener('click', abrir);
    f.addEventListener('keydown', ev => { if (ev.key === 'Enter' || ev.key === ' ') { ev.preventDefault(); abrir(); } });
  });
  el.querySelectorAll('.fact-mas').forEach(b => b.addEventListener('click', () => { _factVerTodo[b.dataset.tab] = true; renderFact(); }));
}

// Lo que se ve al desplegar un período: sus compras y los productos vendidos
function _factDetalle(b) {
  const prods = Object.entries(b.prod).sort((a, z) => z[1] - a[1]);
  const compras = [...(b.compras || [])].sort((a, z) => z.fecha - a.fecha);
  return `
    <div class="fact-compras-tit">Compras del período (${compras.length})</div>
    <div class="fact-compras">${compras.map(v => `
      <div class="fact-compra">
        <div class="fc-top"><strong>${hx(v.cliente)}</strong><span class="fc-monto">${fmtMoney(v.monto)}</span></div>
        <div class="fc-sub">${v.fecha.toLocaleDateString('es-AR')}${v.numero ? ' · ' + hx(v.numero) : ''}${v.pago ? ' · ' + hx(pagoVisible({ metodoPago: v.pago, estado: v.estado })) : ''} · ${badgeEstado(v.estado)}</div>
        ${v.detalle ? `<div class="fc-prod"><span class="ped-label">Productos:</span> ${hx(textoProductos({ productos: v.detalle }))}</div>` : ''}
      </div>`).join('') || '<p class="text-muted">Sin compras</p>'}</div>
    ${prods.length ? `<div class="fact-compras-tit">Productos vendidos</div>
      <div class="fact-prods">${prods.map(([n, c]) => `<div class="fact-prod-fila"><span>${hx(n)}</span><b>×${hx(c)}</b></div>`).join('')}</div>` : ''}`;
}


// ─── CLIENTES ────────────────────────────────────────────────

let _clientes = [];

function pedidosDeCliente(cli) {
  const dig = t => String(t||'').replace(/\D/g,'');
  const cliTel   = dig(cli.telefono);
  const cliEmail = (cli.email||'').toLowerCase().trim();
  const cliNom   = (cli.nombre||'').trim().toLowerCase();
  return _pedCli().filter(p => {
    if (cliEmail && (p.email||'').toLowerCase().trim() === cliEmail) return true;
    if (cliTel   && dig(p.telefono) === cliTel) return true;
    // Por nombre solo si la ficha no tiene email ni teléfono, y el nombre es exactamente el mismo
    // (antes «Ana» se llevaba los pedidos de «Ana María», «Juliana», etc.)
    const pNom = ((p.nombre||'') + ' ' + (p.apellido||'')).trim().toLowerCase().replace(/\s+/g, ' ');
    if (!cliEmail && !cliTel && cliNom && pNom === cliNom.replace(/\s+/g, ' ')) return true;
    return false;
  });
}

async function loadClientes(force=false) {
  if (!force && _clientes.length) { filtrarClientes(); return; }
  const local = !force && lsLeer('clientes');
  if (local) {
    _clientes = local.d; _cache['list:Clientes'] = _clientes; filtrarClientes();
    if (Date.now() - local.t < LS_TTL) return;
  } else {
    $('cli-table').innerHTML = uiCargando(6);
  }
  try {
    _clientes = await getData('list','Clientes',true);
    lsGuardar('clientes', _clientes);
    if (currentSec === 'clientes') filtrarClientes();
  } catch(e) {
    if (local) return;
    $('cli-table').innerHTML = uiError(e.message, 'loadClientes(true)');
  }
  // Compras de todos los tiempos (no solo los 300 pedidos más nuevos): se suma sin trabar la lista
  if (typeof cargarHistoricoPedidos === 'function' && await cargarHistoricoPedidos() && currentSec === 'clientes') filtrarClientes();
}

// Compradores que todavía no están en Clientes: se arman con los datos de su último pedido
function _clientesDePedidos() {
  const dig = t => String(t || '').replace(/\D/g, '');
  const yaEmail = new Set(_clientes.map(c => String(c.email || '').trim().toLowerCase()).filter(Boolean));
  const yaTel = new Set(_clientes.map(c => dig(c.telefono)).filter(t => t.length >= 8));
  const nuevos = new Map();
  [..._pedCli()].filter(p => p.estado !== 'Eliminado').sort((a, b) => _fechaPed(b) - _fechaPed(a)).forEach(p => {
    const email = String(p.email || '').trim().toLowerCase(), tel = dig(p.telefono);
    if (!email && tel.length < 8) return;
    if ((email && yaEmail.has(email)) || (tel.length >= 8 && yaTel.has(tel))) return;
    const clave = email || tel;
    if (nuevos.has(clave)) return;
    const dir = [p.calle, p.numeroCalle].filter(Boolean).join(' ') + (p.piso ? ', piso ' + p.piso : '');
    nuevos.set(clave, { nombre: p.nombre || p.cliente || '', apellido: p.apellido || '', email, telefono: p.telefono || '', dni: p.dni || '',
      ciudad: p.localidad || '', provincia: p.provincia || '', direccion: dir, cp: p.cp || '', origen: 'web', _dePedidos: true });
  });
  return [...nuevos.values()];
}
function _fechaPed(p) { const d = parseFecha(p.timestamp || p.fecha); return d ? d.getTime() : 0; }
function _resumenCliente(c) {
  const ped = pedidosDeCliente(c).filter(p => !['Cancelado', 'Eliminado'].includes(p.estado));
  const gastado = ped.reduce((t, p) => t + _num(p.total !== undefined && p.total !== '' ? p.total : p.monto), 0);
  const ultima = ped.reduce((m, p) => Math.max(m, _fechaPed(p)), 0);
  return { n: ped.length, gastado, ultima, pagadas: typeof comprasPagadas === 'function' ? comprasPagadas(ped) : 0 };
}

function filtrarClientes() {
  const q = val('cli-search').toLowerCase();
  const todos = [..._clientes, ..._clientesDePedidos()];
  const list = q
    ? todos.filter(c =>
        String(c.nombre||'').toLowerCase().includes(q) ||
        String(c.apellido||'').toLowerCase().includes(q) ||
        String(c.email||'').toLowerCase().includes(q) ||
        String(c.telefono||'').includes(q))
    : todos;
  renderClientes(list);
}

// Fecha de alta del cliente (columna Fecha de Clientes), como dd/mm/aaaa
function _altaCli(f) { if (!f) return '—'; const s = String(f).trim(); const m = s.match(/^(\d{4})-(\d{2})-(\d{2})/); if (m) return m[3] + '/' + m[2] + '/' + m[1]; const d = new Date(s); return isNaN(d) ? hx(s.slice(0, 10)) : d.toLocaleDateString('es-AR'); }
function renderClientes(list) {
  const el = $('cli-table');
  if (!list.length) { el.innerHTML = val('cli-search') ? uiVacio('fa-magnifying-glass', 'Sin resultados', 'No hay clientes que coincidan con la búsqueda.', { texto: 'Limpiar búsqueda', onclick: "$('cli-search').value='';filtrarClientes()" }) : uiVacio('fa-users', 'Todavía no hay clientes', 'Cuando alguien compre o se registre en la tienda va a aparecer acá.', { texto: 'Agregar cliente', icono: 'fa-plus', onclick: 'abrirModalCliente()' }); return; }
  el.innerHTML = `
    <table>
      <thead><tr><th>Nombre</th><th>Email</th><th>Teléfono</th><th>Ciudad</th><th>Compras</th><th>Gastado</th><th title="Fecha en que se registró">Alta</th><th></th></tr></thead>
      <tbody id="cli-tbody"></tbody>
    </table>`;
  const tbody = $('cli-tbody');
  list.forEach(c => {
    const res = _resumenCliente(c), numPedidos = res.n;
    const nombreCompleto = [c.nombre, c.apellido].filter(Boolean).join(' ');
    const tr = document.createElement('tr');
    tr.innerHTML = `
      <td class="td-nombre" style="cursor:pointer"><strong>${hx(nombreCompleto||'—')}</strong>${typeof etiquetaRecurrenteHTML === 'function' ? etiquetaRecurrenteHTML(res.pagadas) : ''}${c._dePedidos ? ' <span class="cli-tag" title="Compró en la web; todavía no está guardado en Clientes">de pedidos</span>' : ''}${c.ciudad ? `<div class="prod-sub">${hx(c.ciudad)}</div>` : ''}</td>
      <td>${hx(c.email||'—')}</td>
      <td>${hx(c.telefono||'—')}</td>
      <td class="hide-mobile">${hx(c.ciudad||'—')}</td>
      <td style="text-align:center">
        <span class="badge ${numPedidos > 0 ? 'badge-conf' : ''}" style="cursor:${numPedidos>0?'pointer':'default'}">${numPedidos}</span>
      </td>
      <td class="cli-gastado">${res.gastado ? fmtMoney(res.gastado) : '—'}</td>
      <td class="cli-alta" style="white-space:nowrap">${_altaCli(c.fecha || (/^r\d{13}/.test(String(c.id || "")) ? new Date(+String(c.id).slice(1, 14)).toISOString() : ""))}</td>
      <td class="td-actions">
        ${c.telefono ? `<button class="btn-icon btn-wa" title="WhatsApp"><i class="fa-brands fa-whatsapp"></i></button>` : ''}
        <button class="btn-icon" title="Ver historial"><i class="fa-solid fa-clock-rotate-left"></i></button>
        ${c._dePedidos ? `<button class="btn-icon save-btn" title="Guardar en Clientes"><i class="fa-solid fa-user-plus"></i></button>` : `<button class="btn-icon edit-btn" title="Editar"><i class="fa-solid fa-pen"></i></button>
        <button class="btn-icon del-btn" title="Borrar" style="color:var(--red)"><i class="fa-solid fa-trash"></i></button>`}
      </td>`;
    tr.querySelector('.td-nombre').addEventListener('click', () => verHistorialCliente(c));
    tr.querySelector('td:nth-child(5) .badge').addEventListener('click', () => verHistorialCliente(c));
    const waBtn = tr.querySelector('.btn-wa');
    if (waBtn) {
      waBtn.addEventListener('click', () => {
        const tel = String(c.telefono||'').replace(/\D/g,'');
        window.open('https://wa.me/' + tel, '_blank');
      });
    }
    tr.querySelector('.btn-icon:not(.btn-wa)').addEventListener('click', () => verHistorialCliente(c));
    if (c._dePedidos) tr.querySelector('.save-btn').addEventListener('click', () => guardarClienteDePedidos(c));
    else {
      tr.querySelector('.edit-btn').addEventListener('click', () => editarCliente(c));
      tr.querySelector('.del-btn').addEventListener('click', () => borrarCliente(c.id, c.nombre||''));
    }
    tbody.appendChild(tr);
  });
}

async function guardarClienteDePedidos(c) {
  const datos = { ...c }; delete datos._dePedidos;
  try {
    await crmOk({ action: 'add', tab: 'Clientes', ...datos, notas: 'compra web' });
    toast('Cliente guardado'); invalidate('list:Clientes'); loadClientes(true);
  } catch (e) { toast('Error: ' + e.message, 'err'); }
}

function verHistorialCliente(cli) {
  const ped = pedidosDeCliente(cli).filter(p => p.estado !== 'Eliminado');
  const nombreCompleto = [cli.nombre, cli.apellido].filter(Boolean).join(' ');
  const res = _resumenCliente(cli);
  $('mhist-title').textContent = `${nombreCompleto || 'Cliente'} — ${ped.length} pedido${ped.length !== 1 ? 's' : ''}`;
  const body = $('mhist-body');
  const dato = (t, v) => v ? `<div><span class="ped-label">${t}:</span> ${hx(v)}</div>` : '';
  const ficha = `<div class="cli-resumen">
      <div class="cli-kpi"><b>${res.n}</b><span>compra${res.n !== 1 ? 's' : ''}</span></div>
      <div class="cli-kpi"><b>${fmtMoney(res.gastado)}</b><span>gastado en total</span></div>
      <div class="cli-kpi"><b>${res.n ? fmtMoney(res.gastado / res.n) : '—'}</b><span>por compra</span></div>
      <div class="cli-kpi"><b>${res.ultima ? new Date(res.ultima).toLocaleDateString('es-AR') : '—'}</b><span>última compra</span></div>
    </div>
    <div class="cli-datos">
      ${dato('Email', cli.email)}${dato('Teléfono', cli.telefono)}${dato('DNI/CUIT', cli.dni || cli.cuit)}
      ${dato('Dirección', [cli.direccion, cli.ciudad, cli.provincia, cli.cp ? 'CP ' + cli.cp : ''].filter(Boolean).join(', '))}
      ${dato('Origen', cli.origen)}${dato('Notas', cli.notas)}
    </div>`;
  if (!ped.length) {
    body.innerHTML = ficha + uiVacio('fa-bag-shopping', 'Sin pedidos registrados', 'Este cliente todavía no hizo compras.');
  } else {
    const sorted = [...ped].sort((a,b) => _fechaPed(b) - _fechaPed(a));
    body.innerHTML = ficha + sorted.map(p => {
      const fd = parseFecha(p.timestamp || p.fecha);
      const fecha = fd ? fd.toLocaleDateString('es-AR',{day:'2-digit',month:'short',year:'numeric'}) : '—';
      const esEnvio = (p.metodoEntrega || p.entrega || '').toLowerCase().includes('env');
      const estadoCls = {'pendiente':'badge-pend','confirmado':'badge-conf','en camino':'badge-cam','entregado':'badge-entr','cancelado':'badge-cancel'}[(p.estado||'').toLowerCase()] || '';
      return `<div class="hist-item">
        <div class="hist-header">
          <span class="hist-num">${hx(p.orderNumber||'Pedido')}</span>
          <span class="hist-fecha">${fecha}</span>
          <span class="badge ${estadoCls}">${hx(p.estado||'—')}</span>
        </div>
        <div class="hist-productos">${hx(textoProductos(p)||'—')}</div>
        <div class="hist-meta">
          <span><i class="fa-solid fa-${esEnvio?'truck':'store-alt'}" style="margin-right:4px;color:var(--text2)"></i>${esEnvio?'Envío a domicilio':'Retiro en local'}</span>
          <span><i class="fa-solid fa-credit-card" style="margin-right:4px;color:var(--text2)"></i>${hx(pagoVisible(p)||'—')}</span>
          <span class="hist-total">${fmtMoney(_num(p.total !== undefined && p.total !== '' ? p.total : p.monto))}</span>
        </div>
      </div>`;
    }).join('');
  }
  show('modal-cli-hist', 'flex');
}

const _CLI_FIELDS = ['mcli-id','mcli-nombre','mcli-apellido','mcli-telefono','mcli-dni',
  'mcli-email','mcli-direccion','mcli-cp','mcli-ciudad','mcli-provincia',
  'mcli-cuit','mcli-iva','mcli-razon','mcli-notas'];

function abrirModalCliente() {
  $('mcli-title').textContent = 'Nuevo cliente';
  _CLI_FIELDS.forEach(id => $(id).value = '');
  show('modal-cliente', 'flex');
  setTimeout(() => $('mcli-nombre').focus(), 50);
}

function editarCliente(c) {
  $('mcli-title').textContent = 'Editar cliente';
  $('mcli-id').value        = c.id||'';
  $('mcli-nombre').value    = c.nombre||'';
  $('mcli-apellido').value  = c.apellido||'';
  $('mcli-telefono').value  = c.telefono||'';
  $('mcli-dni').value       = c.dni||'';
  $('mcli-email').value     = c.email||'';
  $('mcli-direccion').value = c.direccion||'';
  $('mcli-cp').value        = c.cp||'';
  $('mcli-ciudad').value    = c.ciudad||'';
  $('mcli-provincia').value = c.provincia||'';
  $('mcli-cuit').value      = c.cuit||'';
  $('mcli-iva').value       = c.iva||'';
  $('mcli-razon').value     = c.razon||'';
  $('mcli-notas').value     = c.notas||'';
  show('modal-cliente', 'flex');
}

async function guardarCliente() {
  return unaVez('cliente', async () => {
    const nombre = val('mcli-nombre');
    if (!nombre) { toast('El nombre es obligatorio','err'); return; }
    const id = val('mcli-id');
    const params = {
      action: id ? 'update' : 'add', tab: 'Clientes',
      nombre, apellido: val('mcli-apellido'), telefono: val('mcli-telefono'),
      dni: val('mcli-dni'), email: val('mcli-email'),
      direccion: val('mcli-direccion'), cp: val('mcli-cp'),
      ciudad: val('mcli-ciudad'), provincia: val('mcli-provincia'),
      cuit: val('mcli-cuit'), iva: val('mcli-iva'), razon: val('mcli-razon'),
      notas: val('mcli-notas')
    };
    if (id) params.id = id;
    try {
      const r = await crmOk(params);
      if (id && r.updated === false) throw new Error('No se encontró el cliente (¿lo borraron?)');
      toast(id ? 'Cliente actualizado' : 'Cliente guardado');
      hide('modal-cliente');
      // Actualizar en memoria (sin volver a descargar toda la tabla)
      const nuevoId = id || r.id;
      const datos = {};
      CLI_CAMPOS_GUARDADOS.forEach(k => { if (params[k] !== undefined) datos[k] = params[k]; });
      const i = _clientes.findIndex(c => String(c.id) === String(nuevoId));
      if (i >= 0) _clientes[i] = { ..._clientes[i], ...datos };
      else _clientes.push({ ...datos, id: nuevoId, origen: 'crm' });
      _cache['list:Clientes'] = _clientes; lsGuardar('clientes', _clientes);
      filtrarClientes();
    } catch(e) { toast('Error: ' + e.message, 'err'); }
  });
}

function borrarCliente(id, nombre) {
  if (!String(id || '').trim()) { toast('Este cliente no tiene ID: borralo desde la planilla', 'err'); return; }
  confirmar(`¿Borrar al cliente "${nombre}"?`, () => unaVez('borrar-cli-' + id, async () => {
    try {
      const r = await crmOk({ action:'delete', tab:'Clientes', id });
      if (r.deleted === false) throw new Error('No se encontró el cliente (¿ya estaba borrado?)');
      _clientes = _clientes.filter(c => String(c.id) !== String(id));
      _cache['list:Clientes'] = _clientes; lsGuardar('clientes', _clientes);
      toast('Cliente borrado');
      filtrarClientes();
    } catch(e) { toast('Error: '+e.message,'err'); }
  }));
}

// ─── PRODUCTOS (Sheet externo por categorías) ────────────────

let _productos = [], _prodCatFil = 'Todos';

async function loadProductos(force=false) {
  if (!force && _productos.length) { buildProdCats(); filtrarProductos(); return; }
  const key = 'ext_productos_list';
  // Los textos aparecen al instante desde la copia local, pero las fotos SIEMPRE esperan a la lista actual
  // (pedido del dueño, 30/11/2026: nunca mostrar fotos de productos que ya se cambiaron o borraron).
  const local = !force && lsLeer('productos');
  if (local) {
    _fotosDeCopia = true;
    _productos = local.d; _cache[key] = _productos; buildProdCats(); filtrarProductos();
  } else {
    $('prod-table').innerHTML = uiCargando(6, true);
  }
  try {
    if (force) delete _cache[key];
    const r = (!force && _cache[key] && !local) ? { rows: _cache[key] } : await crm({ action:'ext_productos_list' });
    sinError(r);
    _productos = r.rows || [];
    _cache[key] = _productos;
    lsGuardar('productos', _productos);
    _fotosDeCopia = false;
    if (currentSec === 'productos') { buildProdCats(); filtrarProductos(true); }   // mantiene la página
  } catch(e) {
    if (_fotosDeCopia) { _fotosDeCopia = false; if (currentSec === 'productos') filtrarProductos(true); }
    if (local) return;
    $('prod-table').innerHTML = uiError(e.message, 'loadProductos(true)');
  }
}

function setProdCat(cat) {
  _prodCatFil = cat;
  buildProdCats();
  filtrarProductos();
}

let _prodActual = null;

// ─── PEDIDOS ─────────────────────────────────────────────────

let _pedidos = [];
// Pedidos más viejos («Cargar más») y lista completa para Clientes: viven en pedido-contacto.js (v38)
const _pedTodos = () => typeof pedidosConMas === 'function' ? pedidosConMas() : _pedidos;
const _pedCli = () => typeof pedidosParaClientes === 'function' ? pedidosParaClientes() : _pedidos;
let _pedPeriodo = 'hoy';

// Ir a Pedidos ya filtrado (desde las tarjetas del Panel): período, estado y, si se pide, un pedido abierto
function irAPedidos(periodo, estado, claveAbierta) {
  _pedPeriodo = periodo || 'todos';
  document.querySelectorAll('#ped-periodo-chips .cat-chip').forEach(b => b.classList.toggle('cat-chip-sel', b.dataset.p === _pedPeriodo));
  if ($('ped-estado-fil')) $('ped-estado-fil').value = estado || '';
  if ($('ped-search')) $('ped-search').value = '';
  if (claveAbierta) { _pedAbiertos.add(claveAbierta); _pedFoco = claveAbierta; }
  goTo('pedidos');
  if (_pedidos.length) filtrarPedidos();
}
// Ir a Clientes mostrando todos (sin búsqueda puesta)
function irAClientes() {
  if ($('cli-search')) $('cli-search').value = '';
  goTo('clientes');
  if (_clientes.length) filtrarClientes();
}

function setPedPeriodo(p) {
  _pedPeriodo = p;
  document.querySelectorAll('#ped-periodo-chips .cat-chip').forEach(b => b.classList.toggle('cat-chip-sel', b.dataset.p === p));
  filtrarPedidos();
}

function _filtrarPorPeriodo(list) {
  if (_pedPeriodo === 'todos') return list;
  const hoy  = new Date(); hoy.setHours(0,0,0,0);
  const ayer = new Date(hoy); ayer.setDate(ayer.getDate()-1);
  const sem  = new Date(hoy); sem.setDate(sem.getDate()-6);
  return list.filter(p => {
    const d = parseFecha(p.timestamp || p.fecha);
    if (!d) return false;
    if (_pedPeriodo === 'hoy')    return d >= hoy;
    if (_pedPeriodo === 'ayer')   return d >= ayer && d < hoy;
    if (_pedPeriodo === 'semana') return d >= sem;
    if (_pedPeriodo === 'mes')    return d >= new Date(hoy.getFullYear(), hoy.getMonth(), 1);
    return true;
  });
}

function refreshCurrent() {
  const btn = $('btn-refresh-global');
  if (btn) { btn.classList.add('spinning'); setTimeout(() => btn.classList.remove('spinning'), 700); }
  const key = currentSec;
  if (key === 'pedidos')      { delete _cache['ext_pedidos_listar'];   _pedidos   = []; loadPedidos(true);   return; }
  if (key === 'clientes')     { delete _cache['list:Clientes'];  _clientes  = []; loadClientes(true);  return; }
  if (key === 'productos')    { delete _cache['ext_productos_list']; _productos = []; loadProductos(true); return; }
  if (key === 'facturacion')  { loadFacturacion(true); return; }
  if (key === 'comprobantes') { loadComprobantes(true); return; }
  if (key === 'leads')        { loadLeads(true); return; }
  if (key === 'panel')        { Object.keys(_cache).forEach(k => delete _cache[k]); _clientes = []; _pedidos = []; _productos = []; loadPanel(); return; }
}

async function refreshPedidos() {
  const btn = $('btn-refresh-ped');
  if (btn) { btn.classList.add('spinning'); setTimeout(() => btn.classList.remove('spinning'), 650); }
  delete _cache['ext_pedidos_listar'];
  _pedidos = [];
  await loadPedidos(true);
}

async function loadPedidos(force=false, silent=false) {
  if (!force && _pedidos.length) { filtrarPedidos(); return; }
  const local = !force && lsLeer('pedidos');
  if (local) {
    _pedidos = local.d; filtrarPedidos();
    if (Date.now() - local.t < LS_TTL) return;
  } else if (!silent) {
    $('ped-table').innerHTML = uiCargando(6);
  }
  try {
    const raw = sinError(await crm({ action: 'ext_pedidos_listar', paginas: 1 }));
    const pag = typeof leerPaginaPedidos === 'function' ? leerPaginaPedidos(raw) : { rows: Array.isArray(raw) ? raw : (raw && raw.rows) || [], hayMas: false };
    if (pag.hayMas && typeof _pedHayMas !== 'undefined') _pedHayMas = true;
    const nuevos = _sinEliminados([...pag.rows].reverse());
    // Sin cambios no se redibuja: antes cada 30 s se cerraba el pedido que tenías abierto
    const cambio = JSON.stringify(nuevos) !== JSON.stringify(_pedidos);
    _pedidos = nuevos;
    lsGuardar('pedidos', _pedidos);
    if (!silent || cambio) filtrarPedidos();
    return cambio;
  } catch(e) {
    if (local || silent) return;
    $('ped-table').innerHTML = uiError(e.message, 'loadPedidos(true)');
  }
}

const _pedAbiertos = new Set();
let _pedFoco = '';   // pedido que se tocó en otra lista (Inicio, bandeja): se abre, se centra y se resalta
function filtrarPedidos() {
  const q   = val('ped-search').toLowerCase();
  const est = val('ped-estado-fil');
  const ori = val('ped-origen-fil');
  let list = _filtrarPorPeriodo(_pedTodos());
  // El más nuevo arriba (los de Mercado Pago y los de transferencia vienen en listas separadas)
  if (typeof tiempoPedido === 'function') list = [...list].sort((a, b) => tiempoPedido(b) - tiempoPedido(a));
  if (est) list = list.filter(p => (p.estado||'Pendiente') === est);
  if (q)  list = list.filter(p =>
    // String(): el teléfono, el DNI o el número de pedido pueden venir como número desde la planilla
    String(p.nombre||p.cliente||'').toLowerCase().includes(q) ||
    String(p.apellido||'').toLowerCase().includes(q) ||
    String(p.email||'').toLowerCase().includes(q) ||
    String(p.productos||p.producto||p.detalle||'').toLowerCase().includes(q) ||
    String(p.orderNumber||'').toLowerCase().includes(q) ||
    String(p.telefono||'').includes(q) ||
    String(p.dni||'').includes(q));
  // Resumen de dónde vinieron las ventas del período/estado/búsqueda (antes de filtrar por origen)
  if (typeof origenResumen === 'function' && $('ped-origen-resumen')) {
    const r = origenResumen(list);
    if ($('ped-conocio-resumen') && typeof conocioResumenHTML === 'function') $('ped-conocio-resumen').innerHTML = conocioResumenHTML(list);
    $('ped-origen-resumen').innerHTML = r.length ? '<div class="ped-label" style="font-size:.8rem;margin:0 0 6px">De dónde vinieron estas ventas</div><div class="chip-row" style="padding:0">' + r.map(o =>
      `<button type="button" class="cat-chip${ori === o.grupo ? ' cat-chip-sel' : ''}" onclick="$('ped-origen-fil').value='${o.grupo}'===$('ped-origen-fil').value?'':'${o.grupo}';filtrarPedidos()">${hx(o.texto)} <strong>${o.cantidad}</strong></button>`).join(' ') + '</div>' : '';
  }
  if (ori && typeof origenVenta === 'function') list = list.filter(p => origenVenta(p.utm).grupo === ori);
  renderPedidos(list);
}

function renderPedidos(list) {
  const el = $('ped-table');
  if (!list.length) { el.innerHTML = uiVacio('fa-bag-shopping', 'No hay pedidos para mostrar', 'Probá con otro período o estado, o quitá la búsqueda.', { texto: 'Ver todos', onclick: "$('ped-search').value='';$('ped-estado-fil').value='';setPedPeriodo('todos')" }); return; }

  const t = document.createElement('table');
  const thead = t.createTHead();
  const hr = thead.insertRow();
  ['Fecha','Pedido','Cliente','Email','Total','Pago','Entrega','Origen','Estado',''].forEach(h => {
    const th = document.createElement('th'); th.textContent = h; hr.appendChild(th);
  });
  const tbody = t.createTBody();

  list.forEach(p => {
    const nombre   = [p.nombre, p.apellido].filter(Boolean).join(' ') || p.cliente || '—';
    const telefono = p.telefono || '';
    const email    = p.email || '';
    const orderNum = p.orderNumber || p.id || '';
    const total    = p.total  ? '$' + Number(p.total).toLocaleString('es-AR')
                   : p.monto  ? '$' + Number(p.monto).toLocaleString('es-AR') : '—';
    const pago     = pagoVisible(p) || '—';
    const entrega  = p.metodoEntrega || '—';
    const estado   = p.estado || 'Pendiente';

    const tr = tbody.insertRow();
    tr.className = 'ped-row-main';

    const tdFecha = tr.insertCell(); tdFecha.style.whiteSpace = 'nowrap';
    tdFecha.textContent = typeof fechaHoraPedido === 'function' ? fechaHoraPedido(p.timestamp || p.fecha || '') : fmtFecha(p.timestamp || p.fecha || '');

    const tdNum = tr.insertCell();
    tdNum.style.cssText = 'font-size:0.72rem;color:var(--text2);white-space:nowrap';
    tdNum.textContent = orderNum;

    const tdCli = tr.insertCell();
    tdCli.innerHTML = `<strong>${hx(nombre)}</strong>${telefono ? `<div style="font-size:0.78rem;color:var(--text2)">${hx(telefono)}</div>` : ''}`;

    const tdEmail = tr.insertCell(); tdEmail.style.fontSize = '0.82rem';
    tdEmail.textContent = email;

    const tdTotal = tr.insertCell();
    tdTotal.innerHTML = `<strong>${total}</strong>`;

    const tdPago = tr.insertCell(); tdPago.style.fontSize = '0.82rem';
    tdPago.textContent = pago;

    const tdEntrega = tr.insertCell(); tdEntrega.style.fontSize = '0.82rem';
    tdEntrega.textContent = entrega;

    const tdOrigen = tr.insertCell(); tdOrigen.style.fontSize = '0.82rem';
    const origen = typeof origenVenta === 'function' ? origenVenta(p.utm) : { grupo: 'sin', texto: '' };
    tdOrigen.textContent = origen.texto ? origen.texto.replace(/ \(escribió.*\)$/, '') : '—';
    if (origen.texto) tdOrigen.title = origen.texto;

    const tdEstado = tr.insertCell();
    tdEstado.innerHTML = badgeEstado(estado);

    const tdChev = tr.insertCell();
    tdChev.innerHTML = '<i class="fa-solid fa-chevron-down ped-chevron"></i>';

    const dr = tbody.insertRow();
    dr.style.display = 'none';
    const dc = dr.insertCell();
    dc.colSpan = 10;

    let dir = '';
    if (p.calle) {
      dir = p.calle + (p.numeroCalle ? ' ' + p.numeroCalle : '');
      if (p.piso)      dir += ', piso ' + p.piso;
      if (p.localidad) dir += ' · ' + p.localidad;
      if (p.provincia) dir += ', ' + p.provincia;
      if (p.cp)        dir += ' (CP ' + p.cp + ')';
    }

    dc.innerHTML = `<div class="ped-detail-box">
      ${typeof pedidoContactoHTML === 'function' ? `<div class="pc-celda">${pedidoContactoHTML(p)}</div>` : `
      ${p.dni         ? `<div><span class="ped-label">DNI/CUIT:</span> ${hx(p.dni)}</div>` : ''}
      ${dir           ? `<div><span class="ped-label">Dirección:</span> ${hx(dir)}</div>` : ''}`}
      ${typeof productosPedidoHTML === 'function' ? productosPedidoHTML(p) : (p.productos ? `<div style="flex-basis:100%"><span class="ped-label">Productos:</span> ${hx(p.productos)}</div>` : '')}
      ${_comprobante(p) ? `<div><a href="${/^https?:\/\//i.test(_comprobante(p)) ? hx(_comprobante(p)) : '#'}" target="_blank" rel="noopener" class="btn-secondary btn-sm" style="text-decoration:none"><i class="fa-solid fa-receipt"></i> Ver comprobante de pago</a></div>` : ''}
      ${_notasSinComprobante(p) ? `<div><span class="ped-label">Notas:</span> ${hx(_notasSinComprobante(p))}</div>` : ''}
      ${typeof conocioTexto === 'function' ? `<div><span class="ped-label">Cómo nos conoció:</span> ${conocioTexto(p.conocio) ? hx(conocioTexto(p.conocio)) : '<span class="text-muted">sin dato</span>'}</div>` : ''}
      ${origen.texto ? `<div><span class="ped-label">Vino de:</span> ${hx(origen.texto)}</div>` : ''}
      ${(p.subtotal && Number(p.descuento) > 0) ? `<div><span class="ped-label">Subtotal:</span> $${Number(p.subtotal).toLocaleString('es-AR')} · <span class="ped-label">Descuento:</span> -$${Number(p.descuento).toLocaleString('es-AR')}</div>` : ''}
      ${typeof reembolsoParcialHTML === 'function' ? reembolsoParcialHTML(p) : ''}
      ${typeof seguimientoPedidoHTML === 'function' && _COBRADO.includes(estado) ? seguimientoPedidoHTML(p) : ''}
      <div style="flex-basis:100%">${_botonesPedidoHTML(p)}</div>
      <div style="margin-top:4px;flex-basis:100%">
        <span class="ped-label">Estado:</span>
        <select class="sel sel-sm" onchange="cambiarEstadoPedido(this,'${hx(p.fuente === 'mp' ? 'mp:' + p._mpId : 'row:' + (p._row || 0))}')">
          ${['Pendiente','Confirmado','En camino','Entregado','Cancelado']
            // Sin pagar: no se ofrece «En camino» ni «Entregado» (primero se marca pagado; el servidor también lo exige)
            .filter(e => ['Confirmado','En camino','Entregado'].includes(estado) || !['En camino','Entregado'].includes(e))
            .map(e =>
            `<option${e===estado?' selected':''}>${e}</option>`).join('')}
        </select>
      </div>
    </div>`;

    // Se recuerda qué pedidos están abiertos: si la lista se vuelve a dibujar (pedido nuevo, cambio de estado) siguen abiertos
    const claveAb = (p.fuente === 'mp' ? 'mp:' + p._mpId : 'row:' + (p._row || 0)) + '|' + (p.orderNumber || '');
    const abrir = si => {
      dr.style.display = si ? 'table-row' : 'none';
      const ch = tdChev.querySelector('.ped-chevron');
      if (ch) ch.style.transform = si ? 'rotate(180deg)' : '';
      if (si) _pedAbiertos.add(claveAb); else _pedAbiertos.delete(claveAb);
    };
    if (_pedAbiertos.has(claveAb)) abrir(true);
    if (_pedFoco && claveAb === _pedFoco) { abrir(true); tr.dataset.foco = '1'; }
    tr.addEventListener('click', () => abrir(dr.style.display === 'none'));
  });

  el.innerHTML = '';
  el.appendChild(t);
  const foco = _pedFoco && el.querySelector('tr[data-foco]');
  if (foco) {
    // Se mantiene un momento: la lista se puede volver a dibujar al llegar (datos frescos) y tiene que seguir en foco
    clearTimeout(window._pedFocoT); window._pedFocoT = setTimeout(() => { _pedFoco = ''; }, 2500);
    requestAnimationFrame(() => {
      foco.scrollIntoView({ behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth', block: 'center' });
      foco.classList.add('ped-foco'); setTimeout(() => foco.classList.remove('ped-foco'), 2200);
    });
  }
  if (typeof botonMasPedidosHTML === 'function') el.insertAdjacentHTML('beforeend', botonMasPedidosHTML());
}

// Eliminar pedido (pruebas, duplicados): pide confirmación y lo marca "Eliminado" para que no aparezca más en el CRM
function eliminarPedido(clave) {
  const m = String(clave).match(/^(mp|row):(.*)$/);
  const tipo = m ? m[1] : 'row', ref = m ? m[2] : String(clave);
  const p = _pedTodos().find(x => tipo === 'mp' ? String(x._mpId) === ref : String(x._row) === ref);
  if (!p) { toast('No se encontró el pedido. Tocá actualizar y probá de nuevo.', 'err'); return; }
  const nombre = [p.nombre, p.apellido].filter(Boolean).join(' ') || p.cliente || 'sin nombre';
  const total = p.total || p.monto ? ' por $' + Number(p.total || p.monto).toLocaleString('es-AR') : '';
  confirmar(`¿Seguro que querés eliminar el pedido de ${nombre}${total}? Va a dejar de aparecer en el CRM.`, () => {
    // Al instante (pedido del dueño 23/12): desaparece ya y el servidor se actualiza por detrás;
    // si el servidor falla, el pedido vuelve a la lista y se avisa.
    const i1 = _pedidos.indexOf(p), i2 = typeof _pedMas !== 'undefined' ? _pedMas.indexOf(p) : -1;
    const repintar = () => { lsGuardar('pedidos', _pedidos); filtrarPedidos(); if (currentSec === 'panel') loadPanel(); else if (typeof pintarBandejaHoy === 'function') pintarBandejaHoy(); };
    _pedidos = _pedidos.filter(x => x !== p); if (typeof _pedMas !== 'undefined') _pedMas = _pedMas.filter(x => x !== p);
    repintar();
    toast('Pedido eliminado');
    unaVez('eliminar-ped-' + clave, async () => {
      try {
        if (tipo === 'mp') {
          const r = await crmOk({ action: 'update', tab: 'Pedidos', id: ref, estado: 'Eliminado' });
          if (r.updated === false) throw new Error('No se encontró el pedido');
        } else {
          await crmOk({ action: 'ext_pedido_update', row: ref, campo: 'estado', valor: 'Eliminado', orderNumber: p.orderNumber || '' });
        }
      } catch(e) {
        if (i1 >= 0) _pedidos.splice(Math.min(i1, _pedidos.length), 0, p);
        if (i2 >= 0 && typeof _pedMas !== 'undefined') _pedMas.splice(Math.min(i2, _pedMas.length), 0, p);
        repintar();
        toast('No se pudo eliminar, el pedido volvió a la lista: ' + e.message, 'err');
      }
    });
  });
}

async function cambiarEstadoPedido(sel, clave) {
  const p0 = _buscarPedido(clave);
  const anterior = p0 ? (p0.estado || 'Pendiente') : null;
  const nuevo = sel.value;
  if (!(await _guardarEstado(clave, nuevo, () => _ofrecerDeshacer(clave, nuevo, anterior))) && anterior) sel.value = anterior;
}
function _buscarPedido(clave) {
  const m = String(clave).match(/^(mp|row):(.*)$/);
  const tipo = m ? m[1] : 'row', ref = m ? m[2] : String(clave);
  return _pedTodos().find(x => tipo === 'mp' ? String(x._mpId) === ref : String(x._row) === ref);
}
async function _guardarEstado(clave, estado, alAplicar) {
  const m = String(clave).match(/^(mp|row):(.*)$/);
  const tipo = m ? m[1] : 'row', ref = m ? m[2] : String(clave);
  const p = _buscarPedido(clave);
  // Transferencia sin comprobante: no se puede marcar pagada
  // (si ya estaba cobrado, p. ej. «Deshacer» de entregado, no se pide: el servidor tampoco lo pide)
  if (estado === 'Confirmado' && p && !['Confirmado', 'En camino', 'Entregado'].includes(p.estado || 'Pendiente') && typeof faltaComprobante === 'function' && faltaComprobante(p)) { toast('Falta el comprobante de la transferencia. Adjuntalo primero.', 'err'); return false; }
  // Al instante (pedido del dueño 23/12): el cambio se ve ya y el servidor se actualiza por detrás;
  // si el servidor falla, el pedido vuelve como estaba y se avisa.
  const previo = p ? p.estado : undefined;
  if (p) { p.estado = estado; lsGuardar('pedidos', _pedidos); }
  _refrescarTrasEstado();
  if (typeof alAplicar === 'function') alAplicar();
  try {
    if (tipo === 'mp') {
      const r = await crmOk({ action: 'update', tab: 'Pedidos', id: ref, estado });
      if (r.updated === false) throw new Error('No se encontró el pedido');
    } else {
      await crmOk({ action: 'ext_pedido_update', row: ref, campo: 'estado', valor: estado, orderNumber: (p && p.orderNumber) || '' });
    }
    return true;
  } catch(e) {
    if (p) { p.estado = previo; lsGuardar('pedidos', _pedidos); _refrescarTrasEstado(); }
    toast('No se pudo guardar, quedó como estaba: ' + e.message, 'err');
    return false;
  }
}

// «Nueva venta»: pedido que no entró por la web (WhatsApp, local, Mercado Libre…). Va a la pestaña Pedidos.
function abrirModalPedido() {
  ['mped-id', 'mped-cliente', 'mped-telefono', 'mped-ncli-email', 'mped-ncli-ciudad', 'mped-detalle', 'mped-monto', 'mped-notas']
    .forEach(id => { if ($(id)) $(id).value = ''; });
  $('mped-estado').value = 'Confirmado';
  $('mped-title').textContent = 'Nueva venta';
  if ($('mped-comp-wrap')) $('mped-comp-wrap').style.display = 'none';
  _mostrarNuevoCli = false; $('nuevo-cli-wrap').style.display = 'none';
  conocioCampoPoner('mped-conocio', '');
  show('modal-pedido', 'flex');
  setTimeout(() => $('mped-cliente').focus(), 50);
}

let _mostrarNuevoCli = false;
function toggleNuevoCli() {
  _mostrarNuevoCli = !_mostrarNuevoCli;
  $('nuevo-cli-wrap').style.display = _mostrarNuevoCli ? 'block' : 'none';
}

async function guardarPedido() {
  const cliente = val('mped-cliente');
  if (!cliente) { toast('El cliente es obligatorio','err'); return; }
  const id = val('mped-id');
  let clienteid = '';
  // «¿Cómo nos conoció?»: obligatorio al cargar una venta nueva (así cuenta en el resumen por canal)
  const conocio = typeof conocioCampoValor === 'function' ? conocioCampoValor('mped-conocio') : { valor: '' };
  if (conocio.error && (!id || $('mped-conocio').value)) { toast(conocio.error, 'err'); $('mped-conocio').focus(); return; }

  // Si hay datos de nuevo cliente, crearlo primero
  if (_mostrarNuevoCli && !id) {
    try {
      const r = await crm({
        action:'add', tab:'Clientes', nombre:cliente,
        telefono: val('mped-telefono'), email: val('mped-ncli-email'), ciudad: val('mped-ncli-ciudad')
      });
      clienteid = r.id||'';
      invalidate('list:Clientes');
    } catch(e) { toast('Error al crear cliente','err'); return; }
  }

  const params = {
    action: id ? 'update' : 'add', tab: 'Pedidos',
    cliente, telefono: val('mped-telefono'), detalle: val('mped-detalle'),
    monto: val('mped-monto'), estado: $('mped-estado').value, notas: val('mped-notas')
  };
  if (id) params.id = id;
  if (clienteid) params.clienteid = clienteid;
  if (conocio.valor) params.conocio = conocio.valor;
  try {
    const r = await crm(params);
    if (!r.ok) throw new Error(r.error||'error');
    toast(id ? 'Pedido actualizado' : 'Pedido guardado');
    hide('modal-pedido');
    _mostrarNuevoCli = false;
    invalidate('list:Pedidos');
    loadPedidos(true);
  } catch(e) { toast('Error: '+e.message,'err'); }
}

// ─── SUSCRIPTORES ────────────────────────────────────────────

// ─── COMPROBANTES ────────────────────────────────────────────

async function loadComprobantes(force=false) {
  $('comp-table').innerHTML = uiCargando(5);
  try {
    // Los comprobantes de la web están en los pedidos de la web (Observaciones), no en la hoja vieja «Pedidos»
    if (force || !_pedidos.length) {
      const raw = sinError(await crm({ action: 'ext_pedidos_listar' }));
      _pedidos = Array.isArray(raw) ? _sinEliminados([...raw].reverse()) : [];
      lsGuardar('pedidos', _pedidos);
    }
    let viejos = [];
    try { viejos = (await getData('list','Pedidos',force)).filter(p => p.comprobante).reverse(); } catch(_) {}
    // Cada comprobante una sola vez: los pedidos de Mercado Pago llegan en la lista de pedidos (_mpId)
    // y también en la pestaña «Pedidos» (id); se identifica cada uno por su id y se quitan los repetidos
    const vistos = new Set();
    const conComp = [
      ..._pedidos.filter(p => _comprobante(p)).map(p => ({
        _k: p.fuente === 'mp' && p._mpId ? 'mp:' + p._mpId : 'web:' + (p.orderNumber || p._row || ''),
        fecha: p.timestamp || p.fecha, cliente: [p.nombre, p.apellido].filter(Boolean).join(' ') || p.cliente,
        numero: p.orderNumber || '', monto: p.total !== undefined && p.total !== '' ? p.total : p.monto,
        estado: p.estado || 'Pendiente', comprobante: _comprobante(p) })),
      ...viejos.map(p => ({ _k: 'mp:' + (p.id || ''), fecha: p.fecha, cliente: p.cliente, numero: p.id || '', monto: p.monto, estado: p.estado || 'Pendiente', comprobante: p.comprobante })),
    ].filter(c => {
      const k = /:$/.test(c._k) ? 'link:' + c.comprobante : c._k;   // sin id: por el link del comprobante
      if (vistos.has(k)) return false;
      vistos.add(k); return true;
    });
    if (!conComp.length) {
      $('comp-table').innerHTML = uiVacio('fa-file-image', 'Sin comprobantes subidos', 'Cuando un cliente suba el comprobante de su transferencia va a aparecer acá.', { texto: 'Ir a Pedidos', onclick: "goTo('pedidos')" });
      return;
    }
    $('comp-table').innerHTML = `
      <table>
        <thead><tr><th>Fecha</th><th>Cliente</th><th>Monto</th><th>Estado</th><th>Comprobante</th></tr></thead>
        <tbody>
          ${conComp.map(p => `
            <tr>
              <td>${fmtFecha(p.fecha)}</td>
              <td><strong>${hx(p.cliente||'—')}</strong>${p.numero ? `<div class="text-muted" style="font-size:.8em">${hx(p.numero)}</div>` : ''}</td>
              <td>${fmtMoney(_num(p.monto))}</td>
              <td>${badgeEstado(p.estado)}</td>
              <td>
                <a href="${/^https?:\/\//i.test(p.comprobante||'') ? hx(p.comprobante) : '#'}" target="_blank" rel="noopener" class="btn-secondary btn-sm" style="text-decoration:none">
                  <i class="fa-solid fa-eye"></i> Ver
                </a>
              </td>
            </tr>`).join('')}
        </tbody>
      </table>`;
  } catch(e) {
    $('comp-table').innerHTML = uiError(e.message, 'loadComprobantes(true)');
  }
}

// ─── AUTO-REFRESH PEDIDOS ─────────────────────────────────────

// Pagos de Mercado Pago: al abrir el CRM y cada 5 minutos se le pregunta a Mercado Pago qué pagos se aprobaron;
// los pedidos pagados pasan solos a «Confirmado» (por si el aviso automático de Mercado Pago no llegó).
let _mpRevisado = 0;
function _revisarPagosMP() {
  if (!sessionStorage.getItem('crm_token') || Date.now() - _mpRevisado < 5 * 60 * 1000) return;
  _mpRevisado = Date.now();
  crm({ action: 'mp_conciliar', dias: 7 }).then(r => {
    if (r && r.confirmados > 0) { toast(r.confirmados === 1 ? 'Se confirmó 1 pago de Mercado Pago ✓' : 'Se confirmaron ' + r.confirmados + ' pagos de Mercado Pago ✓'); _silentRefreshPedidos(); }
  }).catch(() => {});
}
setTimeout(_revisarPagosMP, 4000);

function _silentRefreshPedidos() {
  _revisarPagosMP();
  if (!sessionStorage.getItem('crm_token')) return;
  loadPedidos(true, true).then(cambio => {
    if (cambio && currentSec === 'panel') loadPanel();
  }).catch(() => {});
}

// ─── GESTIÓN DE PRODUCTOS Y CATEGORÍAS ───────────────────────

function abrirModalNuevoProd() {
  const cats = [...new Set(_productos.map(p => p.categoria).filter(Boolean).concat(typeof _catsBase !== 'undefined' ? _catsBase : []))].sort();
  const sel = $('np-categoria');
  sel.innerHTML = cats.map(c => `<option value="${hx(c)}">${hx(c)}</option>`).join('');
  if (_prodCatFil !== 'Todos') sel.value = _prodCatFil;
  $('np-nombre').value = '';
  $('np-precio').value = '0';
  $('np-stock').value = '1';
  $('np-marca').value = '';
  show('modal-nuevo-prod', 'flex');
  setTimeout(() => $('np-nombre').focus(), 100);
}

async function guardarNuevoProd() {
  const nombre = $('np-nombre').value.trim();
  const categoria = $('np-categoria').value;
  if (!nombre || !categoria) { toast('Completá nombre y categoría', 'err'); return; }
  if (!(Number($('np-precio').value) > 0)) { toast('Completá el precio', 'err'); return; }
  const stockTxt = $('np-stock').value.trim();
  const btn = $('np-btn-guardar');
  btn.disabled = true; btn.textContent = 'Guardando…';
  try {
    await crmOk({ action:'ext_producto_agregar', sheet: categoria, nombre,
      precio: Number($('np-precio').value)||0,
      stock:  stockTxt === '' ? 1 : Math.max(0, Number(stockTxt) || 0),
      marca:  $('np-marca').value.trim() });
    toast('Producto agregado ✓');
    hide('modal-nuevo-prod');
    delete _cache['ext_productos_list']; _productos = []; loadProductos(true);
  } catch(e) { toast('Error al agregar: ' + e.message, 'err'); }
  finally { btn.disabled = false; btn.textContent = 'Agregar producto'; }
}

function eliminarProducto(p) {
  confirmar(`¿Eliminar "${p.nombre}"? Lo podés recuperar durante 3 días desde «Papelera».`, async () => {
    try {
      await crmOk({ action:'ext_producto_eliminar', sheet: p._sheet, row: p._row, nombre: p.nombre });
      toast('Producto eliminado. Queda 3 días en «Papelera».');
      delete _cache['ext_productos_list']; _productos = []; loadProductos(true);
    } catch(e) { toast('Error al eliminar: ' + e.message, 'err'); }
  });
}

async function guardarNuevaCat() {
  const nombre = $('nueva-cat-nombre').value.trim();
  if (!nombre) { toast('Escribí un nombre', 'err'); return; }
  try {
    const r = await crm({ action:'ext_categoria_agregar', nombre });
    if (!r.ok) { toast(r.error || 'Error', 'err'); return; }
    toast('Categoría creada ✓');
    if (typeof _catsBase !== 'undefined' && !_catsBase.includes(nombre)) _catsBase.push(nombre);   // aparece aunque todavía no tenga productos
    hide('modal-editar-cats');
    delete _cache['ext_productos_list']; _productos = []; loadProductos(true);
  } catch(e) { toast('Error al crear categoría', 'err'); }
}

// Borrar una categoría (v38): sus productos van a la Papelera de productos por 3 días y hay «Deshacer».
// Se manda cuántos productos se vieron: si cambió algo desde que se cargó la lista, el servidor no borra nada.
function eliminarCategoria(cat) {
  const deCat = _productos.filter(p => (p._sheet || p.categoria) === cat);
  const n = new Set(deCat.map(p => p.nombre)).size;
  const msg = n
    ? `¿Eliminar la categoría "${cat}" con sus ${n} producto${n === 1 ? '' : 's'} (${deCat.length} variante${deCat.length === 1 ? '' : 's'})? Van a la Papelera por 3 días: los podés restaurar desde ahí o con «Deshacer».`
    : `¿Eliminar la categoría "${cat}"? Está vacía.`;
  confirmar(msg, () => unaVez('eliminar-cat-' + cat, async () => {
    try {
      const r = await crmOk({ action: 'ext_categoria_eliminar', nombre: cat, productos: String(n) });
      if (typeof _catsBase !== 'undefined') _catsBase = _catsBase.filter(c => c !== cat);
      _prodCatFil = 'Todos';
      hide('modal-editar-cats');
      delete _cache['ext_productos_list']; _productos = []; loadProductos(true);
      const ids = (r.papelera || []).join(',');
      if (!ids || typeof avisoDeshacer !== 'function') { toast('Categoría eliminada' + (ids ? ' (productos en la Papelera)' : '')); return; }
      avisoDeshacer(`Categoría «${cat}» eliminada · ${r.productos} producto${r.productos === 1 ? '' : 's'} en la Papelera`, async () => {
        try {
          await crmOk({ action: 'ext_producto_restaurar', ids });
          toast(`Categoría «${cat}» restaurada con sus productos ✓`);
          delete _cache['ext_productos_list']; _productos = []; loadProductos(true);
        } catch (e) { if (e.message !== 'auth') toast('No se pudo restaurar: ' + e.message + ' (probá desde la Papelera)', 'err'); }
      }, 10000);
    } catch(e) { if (e.message !== 'auth') toast('Error al eliminar categoría: ' + e.message, 'err'); }
  }));
}

// Cada 30 segundos si la pestaña está visible
setInterval(() => { if (!document.hidden) _silentRefreshPedidos(); }, 60000);

// Al volver a la pestaña/app después de estar en otro lado
document.addEventListener('visibilitychange', () => {
  if (!document.hidden) _silentRefreshPedidos();
});

// ─── INIT ─────────────────────────────────────────────────────

document.addEventListener('DOMContentLoaded', () => {
  if (sessionStorage.getItem('crm_token')) {
    hide('login-wrap');
    show('app', 'flex');
    goTo('panel');
  } else if (window.confianza) {
    confianza.entrarDirecto(t => sessionStorage.setItem('crm_token', t), () => {
      hide('login-wrap');
      show('app', 'flex');
      goTo('panel');
      prefetchAll();
    });
  }
});
