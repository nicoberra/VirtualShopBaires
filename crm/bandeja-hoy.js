/* ============================================================
   «Para hacer hoy» — bandeja arriba del Panel y de Operaciones (v38)
   Junta lo que necesita una acción de la oficina:
     · pedidos pagados que todavía no salieron (Confirmado)
     · transferencias con comprobante esperando que se confirme el pago
     · links de Mercado Pago a punto de vencer (vencen a las 48 h sin pago)
     · stock para revisar (pedido cancelado que ya había salido: no se repuso solo)
     · pedidos de arrepentimiento nuevos (botón de arrepentimiento de la tienda)
   bandejaGrupos() no toca la página: se prueba con node (tests/crm-v38.test.mjs).
   ============================================================ */

const BANDEJA_MP_VENCE_H = 48;   // igual que MP_VENCE_HORAS en Codigo.gs
const BANDEJA_MP_AVISO_H = 24;   // se muestra cuando le quedan menos de estas horas
const BANDEJA_MAX = 5;           // ítems visibles por grupo (el resto, «Ver N más»)

function bandejaGrupos(pedidos, stockRevisar, arrepentimientos, ahora, ayudas) {
  ayudas = ayudas || {};
  ahora = Number(ahora) || Date.now();
  const tiempo = ayudas.tiempo || (typeof tiempoPedido === 'function' ? tiempoPedido : () => 0);
  const comprobante = ayudas.comprobante || (typeof _comprobante === 'function' ? _comprobante : () => '');
  const esTransf = ayudas.esTransferencia || (typeof esTransferencia === 'function' ? esTransferencia
    : p => p && p.fuente !== 'mp' && /transfer/i.test(String(p.metodoPago || p.metodo || '')));
  const est = p => String((p && p.estado) || '').trim() || 'Pendiente';
  const lista = (pedidos || []).filter(p => p && est(p) !== 'Eliminado');
  const viejoPrimero = (a, b) => tiempo(a) - tiempo(b);

  const enviar = lista.filter(p => est(p) === 'Confirmado').sort(viejoPrimero);
  const transferencias = lista.filter(p => est(p) === 'Pendiente' && esTransf(p) && comprobante(p)).sort(viejoPrimero);
  const mpVence = lista.filter(p => {
    if (p.fuente !== 'mp' || est(p) !== 'Pendiente') return false;
    const t = tiempo(p);
    if (!t) return false;
    const quedan = BANDEJA_MP_VENCE_H - (ahora - t) / 3600000;
    return quedan > 0 && quedan <= BANDEJA_MP_AVISO_H;
  }).map(p => Object.assign({}, p, { _horasQuedan: Math.max(1, Math.round(BANDEJA_MP_VENCE_H - (ahora - tiempo(p)) / 3600000)) }))
    .sort((a, b) => a._horasQuedan - b._horasQuedan);
  const stock = (stockRevisar || []).filter(s => s && s.ref);
  const arrep = (arrepentimientos || []).filter(a => a && String(a.estado || '').trim() === 'Nuevo');

  const grupos = [
    { id: 'arrepentimientos', titulo: 'Pedidos de arrepentimiento', icono: 'fa-rotate-left', items: arrep },
    { id: 'enviar', titulo: 'Pagados sin enviar', icono: 'fa-truck-fast', items: enviar },
    { id: 'transferencias', titulo: 'Transferencias con comprobante para confirmar', icono: 'fa-receipt', items: transferencias },
    { id: 'mpVence', titulo: 'Links de Mercado Pago por vencer', icono: 'fa-hourglass-half', items: mpVence },
    { id: 'stock', titulo: 'Stock para revisar', icono: 'fa-boxes-stacked', items: stock },
  ].filter(g => g.items.length);
  return { grupos, total: grupos.reduce((s, g) => s + g.items.length, 0) };
}

// ─── En la página ─────────────────────────────────────────────
const _bandejaDatos = { stock: [], arrep: [], t: 0, mas: {} };
const _bEsc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const _bNombre = p => [p.nombre, p.apellido].filter(Boolean).join(' ') || p.cliente || 'Sin nombre';
const _bClave = p => p.fuente === 'mp' ? 'mp:' + p._mpId : 'row:' + (p._row || 0);
const _bTotal = p => { const n = Number(String(p.total !== undefined && p.total !== '' ? p.total : p.monto || 0).replace(/[^\d,.-]/g, '').replace(/\.(?=\d{3}(\D|$))/g, '').replace(',', '.')) || 0; return n ? '$' + n.toLocaleString('es-AR') : ''; };

function _bandejaItemHTML(g, x) {
  if (g.id === 'arrepentimientos') {
    return `<div class="bandeja-item" role="group">
      <span class="bandeja-item-txt"><b>${_bEsc(x.codigo)} · ${_bEsc(x.nombre)}</b>
        <small>${_bEsc([x.pedido ? 'Pedido ' + x.pedido : 'Sin número de pedido', x.vinculo, x.email, x.telefono].filter(Boolean).join(' · '))}${x.motivo ? '<br>' + _bEsc(String(x.motivo).slice(0, 160)) : ''}</small></span>
      <button type="button" class="btn-secondary btn-sm" data-bandeja-arrep="${_bEsc(x.id)}" data-bandeja-cod="${_bEsc(x.codigo)}"><i class="fa-solid fa-check" aria-hidden="true"></i> Resuelto</button>
    </div>`;
  }
  if (g.id === 'stock') {
    return `<div class="bandeja-item" role="group">
      <span class="bandeja-item-txt"><b>Pedido ${_bEsc(x.ref)}</b><small>${_bEsc(x.fecha || '')} · Se canceló después de salir: si el producto volvió, sumalo a mano en Productos.</small></span>
      <button type="button" class="btn-secondary btn-sm" data-bandeja-stock="${_bEsc(x.ref)}"><i class="fa-solid fa-check" aria-hidden="true"></i> Ya lo revisé</button>
    </div>`;
  }
  const sub = g.id === 'mpVence' ? `Vence en ${x._horasQuedan} h si no paga` : g.id === 'transferencias' ? 'Mirá el comprobante y marcalo pagado' : 'Pagado · falta enviarlo';
  const cuando = typeof fechaHoraPedido === 'function' ? fechaHoraPedido(x.timestamp || x.fecha || '') : '';
  return `<button type="button" class="bandeja-item" data-bandeja-ped="${_bEsc(_bClave(x))}" data-bandeja-num="${_bEsc(x.orderNumber || '')}">
    <span class="bandeja-item-txt"><b>${_bEsc(_bNombre(x))}${_bTotal(x) ? ' · ' + _bTotal(x) : ''}</b><small>${_bEsc([sub, cuando].filter(Boolean).join(' · '))}</small></span>
    <i class="fa-solid fa-chevron-right" aria-hidden="true"></i>
  </button>`;
}

function _bandejaPintar() {
  const el = document.getElementById('bandeja-hoy');
  if (!el) return;
  const pedidos = typeof _pedidos !== 'undefined' ? _pedidos : [];
  const { grupos, total } = bandejaGrupos(pedidos, _bandejaDatos.stock, _bandejaDatos.arrep);
  if (!total) { el.hidden = true; el.innerHTML = ''; return; }
  el.hidden = false;
  el.innerHTML = `<h2 class="bandeja-tit"><i class="fa-solid fa-list-check" aria-hidden="true"></i> Para hacer hoy <small>${total} ${total === 1 ? 'cosa' : 'cosas'}</small></h2>
    <div class="bandeja-grupos">${grupos.map(g => {
      const todos = _bandejaDatos.mas[g.id], vis = todos ? g.items : g.items.slice(0, BANDEJA_MAX);
      return `<section class="bandeja-grupo" aria-label="${_bEsc(g.titulo)}">
        <h3><i class="fa-solid ${g.icono}" aria-hidden="true"></i> ${_bEsc(g.titulo)} <span class="bandeja-n">${g.items.length}</span></h3>
        ${vis.map(x => _bandejaItemHTML(g, x)).join('')}
        ${g.items.length > vis.length ? `<button type="button" class="btn-secondary btn-sm bandeja-mas" data-bandeja-mas="${g.id}">Ver ${g.items.length - vis.length} más</button>` : ''}
      </section>`;
    }).join('')}</div>`;
}

// Trae del servidor lo que no está en la lista de pedidos (stock para revisar y arrepentimientos).
// Como mucho una vez por minuto, salvo que se pida forzar (después de resolver algo).
async function pintarBandejaHoy(forzar) {
  _bandejaPintar();
  if (!forzar && Date.now() - _bandejaDatos.t < 60000) return;
  _bandejaDatos.t = Date.now();
  const [st, ar] = await Promise.all([
    crm({ action: 'stock_revisar' }).catch(e => ({ ok: false, error: e.message })),
    crm({ action: 'list', tab: 'Arrepentimientos' }).catch(e => ({ ok: false, error: e.message })),
  ]);
  // Si falla (sin conexión, backend viejo), queda lo que ya había: no se borra nada de la pantalla
  if (st && st.ok !== false && Array.isArray(st.rows)) _bandejaDatos.stock = st.rows;
  if (ar && ar.ok !== false && Array.isArray(ar.rows)) _bandejaDatos.arrep = ar.rows;
  _bandejaPintar();
}

function _bandejaAbrirPedido(clave, num) {
  if (typeof irAPedidos === 'function') { irAPedidos('todos', '', clave + '|' + num); return; }
  // Operaciones: mismo recorrido a mano (todos los períodos, sin filtro de estado, buscando el número y abierto)
  const q = document.getElementById('ped-search');
  if (q) q.value = num || '';
  const est = document.getElementById('ped-estado-fil');
  if (est) est.value = '';
  if (typeof _pedAbiertos !== 'undefined' && _pedAbiertos.add) _pedAbiertos.add(clave + '|' + num);
  if (typeof _pedFoco !== 'undefined') _pedFoco = clave + '|' + num;
  goTo('pedidos');
  if (typeof setPedPeriodo === 'function') setPedPeriodo('todos');
  else if (typeof filtrarPedidos === 'function' && typeof _pedidos !== 'undefined' && _pedidos.length) filtrarPedidos();
}

document.addEventListener('click', async e => {
  const t = e.target.closest && e.target.closest('[data-bandeja-ped],[data-bandeja-arrep],[data-bandeja-stock],[data-bandeja-mas]');
  if (!t || !t.closest('#bandeja-hoy')) return;
  e.preventDefault();
  if (t.dataset.bandejaMas) { _bandejaDatos.mas[t.dataset.bandejaMas] = true; _bandejaPintar(); return; }
  if (t.dataset.bandejaPed) { _bandejaAbrirPedido(t.dataset.bandejaPed, t.dataset.bandejaNum || ''); return; }
  t.disabled = true;
  try {
    if (t.dataset.bandejaArrep) {
      await crmOk({ action: 'update', tab: 'Arrepentimientos', id: t.dataset.bandejaArrep, estado: 'Resuelto' });
      _bandejaDatos.arrep = _bandejaDatos.arrep.map(a => String(a.id) === t.dataset.bandejaArrep ? Object.assign({}, a, { estado: 'Resuelto' }) : a);
      toast('Arrepentimiento ' + (t.dataset.bandejaCod || '') + ' marcado como resuelto ✓');
    } else if (t.dataset.bandejaStock) {
      await crmOk({ action: 'stock_revisado', ref: t.dataset.bandejaStock });
      _bandejaDatos.stock = _bandejaDatos.stock.filter(s => s.ref !== t.dataset.bandejaStock);
      toast('Listo, quedó como revisado ✓');
    }
    _bandejaPintar();
  } catch (err) {
    t.disabled = false;
    if (err.message !== 'auth') toast('No se pudo guardar: ' + err.message, 'err');
  }
});
