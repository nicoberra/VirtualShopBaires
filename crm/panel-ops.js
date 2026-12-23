// ============================================================
//  CRM Panel Operaciones — Virtual Shop Baires
//  panel-ops.js  (solo Clientes, Productos, Pedidos)
// ============================================================

// ─── CONFIG ──────────────────────────────────────────────────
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
    const token = !PUBLIC[params.action] ? sessionStorage.getItem('ops_crm_token') : null;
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
const _TOKEN_KEY = 'ops_crm_token';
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
  try { localStorage.removeItem('ops_auth'); } catch (e) {}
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
  await fetch(CRM_URL, {
    method: 'POST', mode: 'no-cors',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams(params).toString()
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
const val = id => ($(id) ? $(id).value.trim() : '');
const hide  = id => { const el = $(id); if (el) el.style.display = 'none'; };
const show  = (id, d='block') => { const el = $(id); if (el) el.style.display = d; };
const fmtMoney = n => '$' + Number(n || 0).toLocaleString('es-AR', {minimumFractionDigits:0});
const fmtFecha = s => {
  const t = String(s ?? '').trim(), m = t.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})/);
  const d = m ? new Date(+m[3], m[2] - 1, +m[1]) : new Date(t.replace(' ','T'));
  return t && !isNaN(d) ? d.toLocaleDateString('es-AR') : (t || '—');
};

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
      sessionStorage.setItem('ops_crm_token', data.token);
      localStorage.removeItem('ops_auth'); // limpiar credencial vieja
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
  sessionStorage.removeItem('ops_crm_token');
  localStorage.removeItem('ops_auth');
  localStorage.removeItem('vsb_nav_from_crm');
  location.reload();
}

// ─── NAVEGACIÓN ───────────────────────────────────────────────

let currentSec = '';

function goTo(sec) {
  document.querySelectorAll('.sec').forEach(s => s.classList.remove('active'));
  const el = $('sec-' + sec);
  if (el) el.classList.add('active');

  document.querySelectorAll('.nav-link, .mnav-btn').forEach(a => a.classList.remove('active'));
  document.querySelectorAll(`[data-sec="${sec}"]`).forEach(a => a.classList.add('active'));

  if (currentSec !== sec) {
    currentSec = sec;
    loadSection(sec);
  }
}

function loadSection(sec) {
  const loaders = {
    panel:     loadPanel,
    clientes:  loadClientes,
    productos: loadProductos,
    pedidos:   loadPedidos,
  };
  if (loaders[sec]) loaders[sec]();
}

// Buscador de productos del Panel (Operaciones): busca en la lista ya cargada y muestra precio y stock.
// Al tocar un resultado se abre en la sección Productos con ese nombre buscado.
function panelBuscarProductos() {
  const campo = $('panel-ops-buscar'), caja = $('panel-ops-buscar-res');
  if (!campo || !caja) return;
  const q = String(campo.value || '').trim().toLowerCase();
  if (q.length < 2) { caja.hidden = true; caja.innerHTML = ''; return; }
  caja.hidden = false;
  if (!_productos.length) { caja.innerHTML = '<p class="text-muted panel-ops-buscar-msj">Cargando productos…</p>'; return; }
  const palabras = q.split(/\s+/);
  const lista = _productos.filter(p => {
    const t = [p.nombre, p.color, p.talle, p.marca, p.sku, p.categoria].join(' ').toLowerCase();
    return palabras.every(w => t.includes(w));
  });
  if (!lista.length) { caja.innerHTML = `<p class="text-muted panel-ops-buscar-msj">No hay productos con «${hx(campo.value.trim())}».</p>`; return; }
  const MAX = 8;
  caja.innerHTML = lista.slice(0, MAX).map((p, i) => {
    const variante = [p.color, p.talle].filter(Boolean).join(' · ');
    const hay = p.stock !== false && p.cantidad !== 0;
    const stock = !hay ? 'Sin stock' : (p.cantidad === '' || p.cantidad === undefined || p.cantidad === null) ? 'Con stock' : 'Stock: ' + p.cantidad;
    return `<button type="button" class="panel-ops-prod" data-i="${i}">
      ${typeof prodThumb === 'function' ? prodThumb(p.imagen, 52) : ''}
      <span class="panel-ops-prod-txt"><strong>${hx(p.nombre || '—')}</strong>
        <span class="text-muted">${hx([variante, p.categoria, p.sku ? 'SKU ' + p.sku : ''].filter(Boolean).join(' · '))}</span></span>
      <span class="panel-ops-prod-der"><span class="panel-ops-prod-precio">${fmtMoney(typeof _precioCobrado === 'function' ? _precioCobrado(p) : p.precio)}</span>
        <span class="panel-ops-prod-stock${hay ? '' : ' sin'}">${hx(stock)}</span></span>
    </button>`;
  }).join('') + (lista.length > MAX ? `<button type="button" class="btn-secondary btn-sm panel-ops-buscar-mas">Ver los ${lista.length} resultados en Productos</button>` : '');
  const abrir = nombre => {
    _prodCatFil = 'Todos';
    const s = $('prod-search'); if (s) s.value = nombre;
    goTo('productos');
    if (typeof filtrarProductos === 'function') filtrarProductos();
  };
  caja.querySelectorAll('.panel-ops-prod').forEach(b => b.addEventListener('click', () => abrir(lista[Number(b.dataset.i)].nombre || '')));
  const mas = caja.querySelector('.panel-ops-buscar-mas');
  if (mas) mas.addEventListener('click', () => abrir(campo.value.trim()));
}

async function loadPanel() {
  // En Operaciones el Panel muestra solo las compras, en grande (sin clientes)
  const cards = $('panel-ops-cards');
  cards.innerHTML = '<div class="stat-card skeleton"></div>'.repeat(3);
  $('panel-ops-pedidos-rec').innerHTML = uiCargando(6);
  try {
    const [productos, pedidos] = await Promise.all([
      getData('ext_productos_list', null, false),
      _pedidos.length ? Promise.resolve(_pedidos) : crm({ action: 'ext_pedidos_listar' }).then(r => Array.isArray(sinError(r)) ? _sinEliminados([...r].reverse()) : []),
    ]);
    if (!_productos.length && productos.length) _productos = productos;
    if (!_pedidos.length   && pedidos.length)   _pedidos   = pedidos;
    panelBuscarProductos();

    const pendientes = pedidos.filter(p => !p.estado || p.estado === 'Pendiente').length;
    const enCamino   = pedidos.filter(p => p.estado === 'En camino').length;

    cards.innerHTML = `
      <div class="stat-card stat-card-link" onclick="goTo('pedidos')"><div class="stat-label">Pedidos pendientes</div><div class="stat-val">${pendientes}</div></div>
      <div class="stat-card stat-card-link" onclick="goTo('pedidos')"><div class="stat-label">En camino</div><div class="stat-val">${enCamino}</div></div>
      <div class="stat-card stat-card-link" onclick="goTo('productos')"><div class="stat-label">Productos</div><div class="stat-val">${productos.length}</div></div>`;

    // Compras recientes: nombre, qué compró, cuándo y cómo paga, total y estado
    const recPed = pedidos.slice(0, 8);
    const pedWrap = $('panel-ops-pedidos-rec');
    pedWrap.innerHTML = '';
    if (recPed.length) {
      recPed.forEach(p => {
        const nombre = [p.nombre, p.apellido].filter(Boolean).join(' ') || p.cliente || '—';
        const est    = p.estado || 'Pendiente';
        const cls    = est === 'Entregado' ? 'badge-entre' : est === 'En camino' ? 'badge-camino' : 'badge-pend';
        const total  = p.total ? fmtMoney(p.total) : p.monto ? fmtMoney(p.monto) : '';
        const cuando = typeof fechaHoraPedido === 'function' ? fechaHoraPedido(p.timestamp || p.fecha || '') : '';
        const pago   = typeof pagoVisible === 'function' ? pagoVisible(p) : (p.metodoPago || '');
        const item   = document.createElement('div');
        item.className = 'panel-rec-item panel-rec-clickable';
        item.innerHTML = `<div class="panel-rec-left"><div class="panel-rec-name">${hx(nombre)}</div>` +
          `<div class="panel-rec-sub">${hx(textoProductos(p))}</div>` +
          `<div class="panel-rec-sub panel-ops-cuando">${hx([cuando, pago].filter(Boolean).join(' · '))}</div></div>` +
          `<div class="panel-rec-right">${total ? `<div class="panel-rec-total">${hx(total)}</div>` : ''}<span class="badge ${cls}">${hx(est)}</span></div>`;
        item.addEventListener('click', () => goTo('pedidos'));
        pedWrap.appendChild(item);
      });
    } else {
      pedWrap.innerHTML = uiVacio('fa-inbox', 'Todavía no hay pedidos', 'Los pedidos de la tienda van a aparecer acá.', { texto: 'Ir a Pedidos', onclick: "goTo('pedidos')" });
    }
    if (typeof pintarBandejaHoy === 'function') pintarBandejaHoy();
  } catch(e) {
    cards.innerHTML = `<div class="stat-card" style="grid-column:1/-1">${uiError(e.message, 'loadPanel()')}</div>`;
    $('panel-ops-pedidos-rec').innerHTML = '';
  }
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
    // (antes «Ana» se llevaba los pedidos de «Ana María», «Juliana», etc.; igual que panel.js)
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

function filtrarClientes() {
  const q = val('cli-search').toLowerCase();
  const list = q
    ? _clientes.filter(c =>
        String(c.nombre||'').toLowerCase().includes(q) ||
        String(c.apellido||'').toLowerCase().includes(q) ||
        String(c.email||'').toLowerCase().includes(q) ||
        String(c.telefono||'').includes(q))
    : _clientes;
  renderClientes(list);
}

// Fecha de alta del cliente (columna Fecha de Clientes), como dd/mm/aaaa
function _altaCli(f) { if (!f) return '—'; const s = String(f).trim(); const m = s.match(/^(\d{4})-(\d{2})-(\d{2})/); if (m) return m[3] + '/' + m[2] + '/' + m[1]; const d = new Date(s); return isNaN(d) ? hx(s.slice(0, 10)) : d.toLocaleDateString('es-AR'); }
function renderClientes(list) {
  const el = $('cli-table');
  if (!list.length) { el.innerHTML = val('cli-search') ? uiVacio('fa-magnifying-glass', 'Sin resultados', 'No hay clientes que coincidan con la búsqueda.', { texto: 'Limpiar búsqueda', onclick: "$('cli-search').value='';filtrarClientes()" }) : uiVacio('fa-users', 'Todavía no hay clientes', 'Cuando alguien compre o se registre en la tienda va a aparecer acá.', { texto: 'Agregar cliente', icono: 'fa-plus', onclick: 'abrirModalCliente()' }); return; }
  el.innerHTML = `
    <table>
      <thead><tr><th>Nombre</th><th>Email</th><th>Teléfono</th><th>Ciudad</th><th>Compras</th><th title="Fecha en que se registró">Alta</th><th></th></tr></thead>
      <tbody id="cli-tbody"></tbody>
    </table>`;
  const tbody = $('cli-tbody');
  list.forEach(c => {
    const pedCli = pedidosDeCliente(c).filter(p => !['Cancelado', 'Eliminado'].includes(p.estado)), numPedidos = pedCli.length;
    const nombreCompleto = [c.nombre, c.apellido].filter(Boolean).join(' ');
    const tr = document.createElement('tr');
    tr.innerHTML = `
      <td class="td-nombre" style="cursor:pointer"><strong>${hx(nombreCompleto||'—')}</strong>${typeof etiquetaRecurrenteHTML === 'function' ? etiquetaRecurrenteHTML(comprasPagadas(pedCli)) : ''}${c.ciudad ? `<div class="prod-sub">${hx(c.ciudad)}</div>` : ''}</td>
      <td>${hx(c.email||'—')}</td>
      <td>${hx(c.telefono||'—')}</td>
      <td class="hide-mobile">${hx(c.ciudad||'—')}</td>
      <td style="text-align:center">
        <span class="badge ${numPedidos > 0 ? 'badge-conf' : ''}" style="cursor:${numPedidos>0?'pointer':'default'}">${numPedidos}</span>
      </td>
      <td class="cli-alta" style="white-space:nowrap">${_altaCli(c.fecha || (/^r\d{13}/.test(String(c.id || "")) ? new Date(+String(c.id).slice(1, 14)).toISOString() : ""))}</td>
      <td class="td-actions">
        ${c.telefono ? `<button class="btn-icon btn-wa" title="WhatsApp"><i class="fa-brands fa-whatsapp"></i></button>` : ''}
        <button class="btn-icon" title="Ver historial"><i class="fa-solid fa-clock-rotate-left"></i></button>
        <button class="btn-icon edit-btn" title="Editar"><i class="fa-solid fa-pen"></i></button>
        <button class="btn-icon del-btn" title="Borrar" style="color:var(--red)"><i class="fa-solid fa-trash"></i></button>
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
    tr.querySelector('.edit-btn').addEventListener('click', () => editarCliente(c));
    tr.querySelector('.del-btn').addEventListener('click', () => borrarCliente(c.id, c.nombre||''));
    tbody.appendChild(tr);
  });
}

function verHistorialCliente(cli) {
  const ped = pedidosDeCliente(cli);
  const nombreCompleto = [cli.nombre, cli.apellido].filter(Boolean).join(' ');
  $('mhist-title').textContent = `${nombreCompleto} — ${ped.length} pedido${ped.length !== 1 ? 's' : ''}`;
  const body = $('mhist-body');
  if (!ped.length) {
    body.innerHTML = uiVacio('fa-bag-shopping', 'Sin pedidos registrados', 'Este cliente todavía no hizo compras.');
  } else {
    const sorted = [...ped].sort((a,b) => new Date(b.fecha||0) - new Date(a.fecha||0));
    body.innerHTML = sorted.map(p => {
      const fecha = p.fecha ? new Date(p.fecha).toLocaleDateString('es-AR',{day:'2-digit',month:'short',year:'numeric'}) : '—';
      const esEnvio = (p.entrega||'').toLowerCase().includes('env');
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
          <span class="hist-total">$${Number(p.total||0).toLocaleString('es-AR')}</span>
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

function setPedPeriodo(p) {
  _pedPeriodo = p;
  document.querySelectorAll('#ped-periodo-chips .cat-chip').forEach(b => b.classList.toggle('cat-chip-sel', b.dataset.p === p));
  filtrarPedidos();
}

// Igual que panel.js: acepta «2026-11-25 14:30», ISO y también «25/11/2026 14:30» (día primero, como en Argentina)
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
  if (currentSec === 'pedidos')   { delete _cache['ext_pedidos_listar'];   _pedidos   = []; loadPedidos(true);   return; }
  if (currentSec === 'clientes')  { delete _cache['list:Clientes'];  _clientes  = []; loadClientes(true);  return; }
  if (currentSec === 'productos') { delete _cache['ext_productos_list']; _productos = []; loadProductos(true); return; }
  if (currentSec === 'panel')     { Object.keys(_cache).forEach(k => delete _cache[k]); _clientes = []; _pedidos = []; _productos = []; loadPanel(); return; }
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
  let list = _filtrarPorPeriodo(_pedTodos());
  // El más nuevo arriba (los de Mercado Pago y los de transferencia vienen en listas separadas)
  if (typeof tiempoPedido === 'function') list = [...list].sort((a, b) => tiempoPedido(b) - tiempoPedido(a));
  if (est) list = list.filter(p => (p.estado||'Pendiente') === est);
  if (q)  list = list.filter(p =>
    String(p.nombre||p.cliente||'').toLowerCase().includes(q) ||
    String(p.apellido||'').toLowerCase().includes(q) ||
    String(p.email||'').toLowerCase().includes(q) ||
    String(p.productos||p.producto||p.detalle||'').toLowerCase().includes(q) ||
    String(p.orderNumber||'').toLowerCase().includes(q) ||
    String(p.telefono||'').includes(q) ||
    String(p.dni||'').includes(q));
  renderPedidos(list);
}

function renderPedidos(list) {
  const el = $('ped-table');
  if (!list.length) { el.innerHTML = uiVacio('fa-bag-shopping', 'No hay pedidos para mostrar', 'Probá con otro período o estado, o quitá la búsqueda.', { texto: 'Ver todos', onclick: "$('ped-search').value='';$('ped-estado-fil').value='';setPedPeriodo('todos')" }); return; }

  const t = document.createElement('table');
  const thead = t.createTHead();
  const hr = thead.insertRow();
  ['Fecha','Pedido','Cliente','Email','Total','Pago','Entrega','Estado',''].forEach(h => {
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

    const tdEstado = tr.insertCell();
    tdEstado.innerHTML = badgeEstado(estado);

    const tdChev = tr.insertCell();
    tdChev.innerHTML = '<i class="fa-solid fa-chevron-down ped-chevron"></i>';

    const dr = tbody.insertRow();
    dr.style.display = 'none';
    const dc = dr.insertCell();
    dc.colSpan = 9;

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
      ${typeof conocioTexto === 'function' && conocioTexto(p.conocio) ? `<div><span class="ped-label">Cómo nos conoció:</span> ${hx(conocioTexto(p.conocio))}</div>` : ''}
      ${(p.subtotal && Number(p.descuento) > 0) ? `<div><span class="ped-label">Subtotal:</span> $${Number(p.subtotal).toLocaleString('es-AR')} · <span class="ped-label">Descuento:</span> -$${Number(p.descuento).toLocaleString('es-AR')}</div>` : ''}
      ${typeof avisoComprobanteHTML === 'function' && !['Confirmado', 'En camino', 'Entregado', 'Cancelado', 'Eliminado'].includes(p.estado || 'Pendiente') ? `<div style="flex-basis:100%">${avisoComprobanteHTML(p)}</div>` : ''}
      ${typeof reembolsoParcialHTML === 'function' ? reembolsoParcialHTML(p) : ''}
      ${typeof seguimientoPedidoHTML === 'function' && ['Confirmado', 'En camino', 'Entregado'].includes(estado) ? seguimientoPedidoHTML(p) : ''}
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
    if (e.message !== 'auth') toast('No se pudo guardar, quedó como estaba: ' + e.message, 'err');
    return false;
  }
}
function _refrescarTrasEstado() {
  if (currentSec === 'pedidos') filtrarPedidos();
  if (currentSec === 'panel') loadPanel();
  else if (typeof pintarBandejaHoy === 'function') pintarBandejaHoy();
}
// «Deshacer» unos segundos después de pasar a pagado / entregado (igual que en el Panel). Volver de pagado a
// «Pendiente» repone el stock igual que una cancelación antes del envío (lo hace el servidor, DEC-VSB-029).
function _ofrecerDeshacer(clave, estado, anterior) {
  const txt = estado === 'Confirmado' ? 'Marcado como pagado ✓' : estado === 'Entregado' ? 'Marcado como entregado ✓' : 'Estado actualizado ✓';
  if (!anterior || anterior === estado || !['Confirmado', 'Entregado'].includes(estado) || typeof avisoDeshacer !== 'function') { toast(txt); return; }
  avisoDeshacer(txt, () => _guardarEstado(clave, anterior, () =>
    toast(estado === 'Confirmado' ? 'Listo, volvió a «' + anterior + '» (el stock se repone solo)' : 'Listo, volvió a «' + anterior + '»')));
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

// ─── AUTO-REFRESH PEDIDOS ─────────────────────────────────────

// Pagos de Mercado Pago: al abrir el CRM y cada 5 minutos se le pregunta a Mercado Pago qué pagos se aprobaron;
// los pedidos pagados pasan solos a «Confirmado» (por si el aviso automático de Mercado Pago no llegó).
let _mpRevisado = 0;
function _revisarPagosMP() {
  if (!sessionStorage.getItem('ops_crm_token') || Date.now() - _mpRevisado < 5 * 60 * 1000) return;
  _mpRevisado = Date.now();
  crm({ action: 'mp_conciliar', dias: 7 }).then(r => {
    if (r && r.confirmados > 0) { toast(r.confirmados === 1 ? 'Se confirmó 1 pago de Mercado Pago ✓' : 'Se confirmaron ' + r.confirmados + ' pagos de Mercado Pago ✓'); _silentRefreshPedidos(); }
  }).catch(() => {});
}
setTimeout(_revisarPagosMP, 4000);

function _silentRefreshPedidos() {
  _revisarPagosMP();
  if (!sessionStorage.getItem('ops_crm_token')) return;
  loadPedidos(true, true).then(cambio => {
    if (cambio && currentSec === 'panel') loadPanel();
  }).catch(() => {});
}

setInterval(() => { if (!document.hidden) _silentRefreshPedidos(); }, 60000);

document.addEventListener('visibilitychange', () => {
  if (!document.hidden) _silentRefreshPedidos();
});

// ─── INIT ─────────────────────────────────────────────────────

document.addEventListener('DOMContentLoaded', () => {
  if (localStorage.getItem('vsb_nav_from_crm') === '1') {
    const btn = $('btn-volver-crm');
    if (btn) btn.style.display = 'flex';
  }
  if (sessionStorage.getItem('ops_crm_token')) {
    hide('login-wrap');
    show('app', 'flex');
    goTo('panel');
  } else if (window.confianza) {
    confianza.entrarDirecto(t => sessionStorage.setItem('ops_crm_token', t), () => {
      hide('login-wrap');
      show('app', 'flex');
      goTo('panel');
      prefetchAll();
    });
  }
});
