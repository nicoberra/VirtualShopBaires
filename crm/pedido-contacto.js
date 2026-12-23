// ============================================================
//  Datos del cliente en un pedido — compartido por panel.html y panel-ops.html
//  WhatsApp directo al chat, dirección de envío y cada dato con su botón de copiar.
// ============================================================

// Número para wa.me: Argentina con 549 + característica + número (sin 0 ni 15)
function telWhatsApp(t) {
  let d = String(t || '').replace(/\D/g, '').replace(/^00/, '');
  if (!d) return '';
  const original = d;
  if (d.startsWith('54')) d = d.slice(2);
  d = d.replace(/^0/, '');
  if (d.length === 11 && d.startsWith('9')) d = d.slice(1);
  if (d.length === 12) {
    for (let a = 2; a <= 4; a++) if (d.substr(a, 2) === '15') { d = d.slice(0, a) + d.slice(a + 2); break; }
  }
  return d.length === 10 ? '549' + d : original;
}

function _datosPedido(p) {
  const nombre = [p.nombre, p.apellido].filter(Boolean).join(' ') || p.cliente || '';
  let calle = '', zona = '';
  if (p.calle) {
    calle = p.calle + (p.numeroCalle ? ' ' + p.numeroCalle : '') + (p.piso ? ', piso/depto ' + p.piso : '');
    zona = [p.localidad, p.provincia].filter(Boolean).join(', ') + (p.cp ? ' (CP ' + p.cp + ')' : '');
  } else if (p.direccion) {
    calle = String(p.direccion);
  }
  const ref = p.orderNumber || p.id || '';
  return {
    nombre, ref,
    campos: [
      ['Nombre', nombre],
      ['Teléfono', p.telefono || ''],
      ['DNI', p.dni || ''],
      ['Email', p.email || ''],
      ['Dirección', calle],
      ['Ciudad', zona],
      ['Cómo lo recibe', p.metodoEntrega || ''],
      ['Nota del cliente', p.obs || ''],
    ].filter(c => String(c[1]).trim()),
  };
}

// Texto para pegar en el envío o en un mensaje
function _textoPedido(p) {
  const d = _datosPedido(p);
  return d.campos.map(c => c[0] + ': ' + c[1])
    .concat(d.ref ? ['Pedido: ' + d.ref] : [], p.productos ? ['Productos: ' + p.productos] : [])
    .join('\n');
}

// Texto para la mensajería (pedido del dueño 23/12): solo datos de la persona y de la dirección, sin lo que compró.
// Un dato por renglón, en el orden en que lo piden las mensajerías.
function _textoMensajeria(p) {
  const nombre = [p.nombre, p.apellido].filter(Boolean).join(' ') || p.cliente || '';
  const dir = p.calle ? (p.calle + (p.numeroCalle ? ' ' + p.numeroCalle : '')) : String(p.direccion || '');
  return [
    ['Nombre y apellido', nombre],
    ['DNI', p.dni],
    ['Teléfono', p.telefono],
    ['Email', p.email],
    ['Dirección', dir],
    ['Piso / depto', p.piso],
    ['Localidad', p.localidad],
    ['Provincia', p.provincia],
    ['Código postal', p.cp],
    ['Entrega', p.metodoEntrega],
    ['Nota del cliente', p.obs],
  ].filter(c => String(c[1] == null ? '' : c[1]).trim()).map(c => c[0] + ': ' + String(c[1]).trim()).join('\n');
}

function pedidoContactoHTML(p) {
  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const d = _datosPedido(p);
  const wa = telWhatsApp(p.telefono);
  const primer = (d.nombre.split(/\s+/)[0] || '').replace(/^./, c => c.toUpperCase());
  const msg = `Hola ${primer}! Te escribimos de Virtual Shop Baires por tu pedido${d.ref ? ' ' + d.ref : ''}.`;
  const sinDir = !d.campos.some(c => c[0] === 'Dirección');
  const envio = /env[ií]o/i.test((p.metodoEntrega || '') + ' ' + (p.productos || ''));
  const filas = d.campos.map(([k, v]) => `
      <div class="pc-fila">
        <span class="pc-k">${esc(k)}</span>
        <span class="pc-v">${esc(v)}</span>
        <button type="button" class="pc-copiar" data-copiar="${esc(v)}" aria-label="Copiar ${esc(k.toLowerCase())}"><i class="fa-regular fa-copy" aria-hidden="true"></i><span>Copiar</span></button>
      </div>`).join('');
  return `<div class="pc-bloque" onclick="event.stopPropagation()">
      <div class="pc-acciones">
        ${wa ? `<a class="pc-btn pc-wa" href="https://wa.me/${wa}?text=${encodeURIComponent(msg)}" target="_blank" rel="noopener"><i class="fa-brands fa-whatsapp" aria-hidden="true"></i> Escribirle por WhatsApp</a>` : ''}
        <button type="button" class="pc-btn pc-todo pc-mensajeria" data-copiar="${esc(_textoMensajeria(p))}"><i class="fa-solid fa-truck-fast" aria-hidden="true"></i> Copiar para mensajería</button>
        <button type="button" class="pc-btn pc-todo" data-copiar="${esc(_textoPedido(p))}"><i class="fa-regular fa-clipboard" aria-hidden="true"></i> Copiar todo</button>
      </div>
      ${p.direccionDeFicha ? '<p class="pc-aviso">Esta dirección la sacamos de su ficha. Confirmala con el cliente antes de enviar.</p>' : ''}
      ${sinDir && envio ? '<p class="pc-aviso">Falta la dirección. Pedísela por WhatsApp.</p>' : ''}
      <div class="pc-lista">${filas}</div>
    </div>`;
}

async function _copiarTexto(t) {
  try { await navigator.clipboard.writeText(t); return true; } catch (e) {
    const a = document.createElement('textarea');
    a.value = t; a.setAttribute('readonly', ''); a.style.cssText = 'position:fixed;opacity:0;top:0';
    document.body.appendChild(a); a.select();
    let ok = false; try { ok = document.execCommand('copy'); } catch (e2) {}
    a.remove();
    return ok;
  }
}

document.addEventListener('click', async e => {
  const b = e.target.closest && e.target.closest('.pc-bloque [data-copiar]');
  if (!b) return;
  e.preventDefault();
  const ok = await _copiarTexto(b.dataset.copiar);
  if (typeof toast === 'function') toast(ok ? (b.classList.contains('pc-mensajeria') ? 'Datos para la mensajería copiados ✓ Ya los podés pegar' : b.classList.contains('pc-todo') ? 'Copiado todo ✓ Ya lo podés pegar' : 'Copiado ✓') : 'No se pudo copiar', ok ? 'ok' : 'err');
  if (ok) {
    // El botón dice "Copiado" un ratito: se ve qué se copió
    const txt = b.querySelector('span'), antes = txt ? txt.textContent : '';
    b.classList.add('pc-ok'); if (txt) txt.textContent = 'Copiado';
    setTimeout(() => { b.classList.remove('pc-ok'); if (txt) txt.textContent = antes; }, 1400);
  }
}, true);   // en captura: el bloque frena el clic para que no se cierre la tarjeta

// ─── Productos del pedido con su foto ─────────────────────────
// Lee «1x Nombre · Color, 2x Otro» (o el formato viejo en JSON) y busca la foto en la lista de productos del CRM
function _itemsPedido(p) {
  const t = String(p.productos || p.detalle || '').trim();
  if (!t) return [];
  if (t.startsWith('[')) {
    try { return JSON.parse(t).map(i => ({ cant: Number(i.qty || i.cantidad) || 1, nombre: String(i.nombre || '').trim(), variante: [i.color, i.talle].filter(Boolean).join(' / ') })); } catch (e) { return []; }
  }
  return t.split(/,\s*(?=\d+\s*x\s)/i).map(s => {
    const m = s.trim().replace(/,\s*Env[ií]o.*$/i, '').match(/^(\d+)\s*x\s+(.+)$/i);
    if (!m) return null;
    const [nombre, ...resto] = m[2].split(' · ');
    return { cant: +m[1], nombre: nombre.trim(), variante: resto.join(' · ').trim() };
  }).filter(Boolean);
}
// Resumen en una línea para listas: los pedidos viejos guardaban los productos en JSON y se veía el código crudo
function textoProductos(p) {
  const t = String((p && (p.productos || p.producto || p.detalle)) || '').trim();
  if (!t.startsWith('[')) return t;
  const items = _itemsPedido({ productos: t });
  return items.length ? items.map(i => i.cant + '× ' + i.nombre + (i.variante ? ' · ' + i.variante : '')).join(', ') : t;
}
function _fotoItem(it) {
  const lista = typeof _productos !== 'undefined' && Array.isArray(_productos) ? _productos : [];
  const n = it.nombre.toLowerCase();
  const mismos = lista.filter(x => String(x.nombre || '').trim().toLowerCase() === n);
  if (!mismos.length) return '';
  const color = it.variante.split(' / ')[0].trim().toLowerCase();
  const v = (color && mismos.find(x => String(x.color || '').trim().toLowerCase() === color && x.imagen)) || mismos.find(x => x.imagen) || {};
  return v.imagen || mismos[0].fotoProducto || '';
}
function productosPedidoHTML(p) {
  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const items = _itemsPedido(p);
  if (!items.length) return p.productos ? `<div style="flex-basis:100%"><span class="ped-label">Productos:</span> ${esc(p.productos)}</div>` : '';
  return `<div class="ped-items">${items.map(it => {
    const foto = _fotoItem(it);
    const img = typeof prodThumb === 'function' ? prodThumb(foto, 56)
      : foto ? `<img class="prod-thumb" src="${esc(foto)}" alt="" loading="lazy" style="width:56px;height:56px">` : '';
    return `<div class="ped-item">${img}<div class="ped-item-txt"><b>${it.cant}× ${esc(it.nombre)}</b>${it.variante ? `<small>${esc(it.variante)}</small>` : ''}</div></div>`;
  }).join('')}</div>`;
}

// Momento del pedido en milisegundos (para ordenar: el más nuevo arriba)
function tiempoPedido(p) {
  const t = String((p && (p.timestamp || p.fecha)) == null ? '' : (p.timestamp || p.fecha)).trim();
  const m = t.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})(?:[ ,T]+(\d{1,2}):(\d{2}))?/);
  const d = m ? new Date(+m[3], m[2] - 1, +m[1], +(m[4] || 0), +(m[5] || 0)) : new Date(t.replace(' ', 'T'));
  return t && !isNaN(d) ? d.getTime() : 0;
}

// Fecha con hora: «26/11/2026 · 14:35 hs»
function fechaHoraPedido(s) {
  const t = String(s == null ? '' : s).trim();
  let d = null, m = t.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})(?:[ ,T]+(\d{1,2}):(\d{2}))?/);
  if (m) d = new Date(+m[3], m[2] - 1, +m[1], +(m[4] || 0), +(m[5] || 0));
  else if (t) d = new Date(t.replace(' ', 'T'));
  if (!d || isNaN(d)) return t || '—';
  const hora = /\d{1,2}:\d{2}/.test(t) ? ' · ' + String(d.getHours()).padStart(2, '0') + ':' + String(d.getMinutes()).padStart(2, '0') + ' hs' : '';
  return d.toLocaleDateString('es-AR') + hora;
}

// ─── Comprobante obligatorio en las transferencias ────────────
// Medio de pago como se muestra en el CRM. Un pedido de Mercado Pago se crea ANTES de pagar: mientras
// Mercado Pago no confirme el cobro figura «En espera de pago», para no dar a entender que ya pagó.
function pagoVisible(p) {
  const m = String((p && (p.metodoPago || p.metodo || p.pago)) || '').trim();
  if (!/mercado\s*pago|^mp$/i.test(m)) return m;
  const estado = (p && p.estado) || 'Pendiente';
  return ['Confirmado', 'En camino', 'Entregado', 'Cancelado', 'Eliminado'].includes(estado) ? 'Mercado Pago' : 'En espera de pago';
}
function esTransferencia(p) { return p && p.fuente !== 'mp' && /transfer/i.test(String(p.metodoPago || p.metodo || '')); }
function faltaComprobante(p) { return esTransferencia(p) && typeof _comprobante === 'function' && !_comprobante(p); }
// Aviso + botón para adjuntar el comprobante que el cliente mandó por WhatsApp
function avisoComprobanteHTML(p) {
  if (!faltaComprobante(p)) return '';
  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  return `<div class="ped-falta-comp" onclick="event.stopPropagation()">
    <span><i class="fa-solid fa-triangle-exclamation" aria-hidden="true"></i> Falta el comprobante de la transferencia. Sin comprobante no se puede marcar como pagado.</span>
    <button type="button" class="btn-secondary btn-sm" data-adjuntar-row="${Number(p._row) || 0}" data-adjuntar-num="${esc(p.orderNumber || '')}"><i class="fa-solid fa-paperclip" aria-hidden="true"></i> Adjuntar comprobante</button>
  </div>`;
}
// Las fotos se achican a 1600 px antes de subir (suben rápido aunque el celular saque fotos enormes)
function _archivoParaSubir(file) {
  return new Promise((resolve, reject) => {
    const leer = (blob, mime) => { const r = new FileReader(); r.onload = () => resolve({ base64: r.result, mime }); r.onerror = () => reject(new Error('No se pudo leer el archivo')); r.readAsDataURL(blob); };
    if (!/^image\/(jpeg|png|webp)$/.test(file.type)) return leer(file, file.type || 'application/pdf');
    const img = new Image(), url = URL.createObjectURL(file);
    img.onload = () => {
      const k = Math.min(1, 1600 / Math.max(img.naturalWidth, img.naturalHeight));
      const c = document.createElement('canvas'); c.width = Math.round(img.naturalWidth * k); c.height = Math.round(img.naturalHeight * k);
      c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
      URL.revokeObjectURL(url);
      c.toBlob(b => b ? leer(b, 'image/jpeg') : leer(file, file.type), 'image/jpeg', 0.85);
    };
    img.onerror = () => { URL.revokeObjectURL(url); leer(file, file.type); };
    img.src = url;
  });
}
function adjuntarComprobante(row, numero) {
  const inp = document.createElement('input');
  inp.type = 'file'; inp.accept = 'image/*,application/pdf';
  inp.onchange = async () => {
    const file = inp.files && inp.files[0];
    if (!file) return;
    if (!/^(image\/(jpeg|png|webp|heic)|application\/pdf)$/.test(file.type)) { toast('Elegí una foto o un PDF', 'err'); return; }
    toast('Subiendo comprobante…');
    try {
      const a = await _archivoParaSubir(file);
      if (a.base64.length > 6500000) { toast('El archivo es muy grande (máx. 4 MB)', 'err'); return; }
      const r = await crmEnviar({ action: 'ext_pedido_comprobante', row: String(row), orderNumber: numero, fileBase64: a.base64, fileMimeType: a.mime });
      if (!r || r.ok === false) throw new Error((r && r.error) || 'No se pudo subir');
      const p = _pedidos.find(x => x.fuente !== 'mp' && String(x._row) === String(row) && String(x.orderNumber || '') === String(numero));
      if (p) {
        const obs = String(p.observaciones || '').trim();
        p.observaciones = 'Comprobante: ' + r.url + (obs ? ' | ' + obs : '');
        if (typeof lsGuardar === 'function') lsGuardar('pedidos', _pedidos);
      }
      toast('Comprobante adjuntado ✓ Ya podés marcarlo como pagado');
      if (typeof filtrarPedidos === 'function') filtrarPedidos();
      if (typeof currentSec !== 'undefined' && currentSec === 'panel' && typeof loadPanel === 'function') loadPanel();
    } catch (e) { toast('Error al subir el comprobante: ' + e.message, 'err'); }
  };
  inp.click();
}
document.addEventListener('click', e => {
  const b = e.target.closest && e.target.closest('[data-adjuntar-row]');
  if (!b) return;
  e.preventDefault(); e.stopPropagation();
  adjuntarComprobante(b.dataset.adjuntarRow, b.dataset.adjuntarNum);
}, true);

// ─── Número de seguimiento del envío (v38) ───────────────────
// Se carga en el detalle del pedido (Panel y Operaciones) y el cliente lo ve en «Mis compras» y en el seguimiento.
// Link solo si lo que se guardó ES el link del correo (https): no se arman links inventados.
function linkSeguimiento(s) { s = String(s == null ? '' : s).trim(); return /^https:\/\/[^\s"'<>]+$/i.test(s) ? s : ''; }
// Formato internacional de la UPU terminado en AR (ej. «RR123456789AR»): lo emite el Correo Argentino
function correoDeSeguimiento(s) { return /^[A-Z]{2}\d{9}AR$/i.test(String(s == null ? '' : s).replace(/\s/g, '')) ? 'Correo Argentino' : ''; }
function _clavePedidoSeg(p) { return p.fuente === 'mp' ? 'mp:' + p._mpId : 'row:' + (p._row || 0); }
function seguimientoPedidoHTML(p) {
  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const s = String(p.seguimiento || ''), link = linkSeguimiento(s), correo = correoDeSeguimiento(s);
  const id = 'seg-' + _clavePedidoSeg(p).replace(/[^\w]/g, '-');
  return `<div class="ped-seguimiento" onclick="event.stopPropagation()">
    <label class="ped-label" for="${id}"><i class="fa-solid fa-truck-fast" aria-hidden="true"></i> Nº de seguimiento:</label>
    <input type="text" id="${id}" class="inline-input ped-seg-input" maxlength="200" value="${esc(s)}" placeholder="Código o link del correo"
      autocomplete="off" data-seg-clave="${esc(_clavePedidoSeg(p))}" data-seg-num="${esc(p.orderNumber || '')}">
    <button type="button" class="btn-secondary btn-sm" data-seg-guardar>Guardar</button>
    ${link ? `<a class="ped-seg-link" href="${esc(link)}" target="_blank" rel="noopener noreferrer">Ver el envío</a>` : correo ? `<span class="text-muted">${correo}</span>` : ''}
  </div>`;
}
async function guardarSeguimiento(clave, numero, valor) {
  const m = String(clave).match(/^(mp|row):(.*)$/);
  if (!m) return;
  const p = (typeof pedidosConMas === 'function' ? pedidosConMas() : _pedidos).find(x => m[1] === 'mp' ? String(x._mpId) === m[2] : x.fuente !== 'mp' && String(x._row) === m[2]);
  if (p && String(p.seguimiento || '') === valor) { toast('Ya estaba guardado'); return; }
  try {
    const r = m[1] === 'mp'
      ? await crmOk({ action: 'update', tab: 'Pedidos', id: m[2], seguimiento: valor })
      : await crmOk({ action: 'ext_pedido_update', row: m[2], campo: 'seguimiento', valor, orderNumber: numero });
    if (r.updated === false) throw new Error('No se encontró el pedido (tocá actualizar)');
    if (p) p.seguimiento = valor;
    if (typeof lsGuardar === 'function') lsGuardar('pedidos', _pedidos);
    toast(valor ? 'Número de seguimiento guardado ✓ El cliente ya lo ve en «Mis compras»' : 'Número de seguimiento borrado');
    if (typeof filtrarPedidos === 'function' && typeof currentSec !== 'undefined' && currentSec === 'pedidos') filtrarPedidos();
  } catch (e) { toast('No se guardó el seguimiento: ' + e.message, 'err'); }
}
document.addEventListener('click', e => {
  const b = e.target.closest && e.target.closest('[data-seg-guardar]');
  if (!b) return;
  e.preventDefault(); e.stopPropagation();
  const inp = b.parentElement.querySelector('[data-seg-clave]');
  if (inp) guardarSeguimiento(inp.dataset.segClave, inp.dataset.segNum, inp.value.trim());
}, true);
document.addEventListener('keydown', e => {
  const inp = e.target.closest && e.target.closest('[data-seg-clave]');
  if (!inp || e.key !== 'Enter') return;
  e.preventDefault();
  guardarSeguimiento(inp.dataset.segClave, inp.dataset.segNum, inp.value.trim());
});

// Reembolso parcial de Mercado Pago (el pedido sigue en su estado; el stock no se repone solo)
function reembolsoParcialHTML(p) {
  const n = Number(p && p.reembolsoParcial) || 0;
  return n > 0 ? `<div class="ped-reembolso"><i class="fa-solid fa-rotate-left" aria-hidden="true"></i> Reembolso parcial de Mercado Pago: <b>$${n.toLocaleString('es-AR')}</b> (ya se descuenta de la facturación)</div>` : '';
}

// ─── Más de 300 pedidos (v38) ─────────────────────────────────
// La lista de Pedidos trae los 300 más nuevos (rápido); «Cargar pedidos más viejos» suma de a 300.
// Clientes y la cantidad de compras usan la lista completa, que se trae aparte una vez (sin trabar la pantalla).
const PEDIDOS_PAGINA = 300;
let _pedMas = [], _pedSaltar = PEDIDOS_PAGINA, _pedHayMas = false, _pedHistorico = null, _pedHistoricoT = 0;
const _clavePedUnica = p => _clavePedidoSeg(p) + '|' + (p.orderNumber || '');
function unirPedidos(...listas) {
  const vistos = new Set(), out = [];
  listas.forEach(l => (l || []).forEach(p => { const k = _clavePedUnica(p); if (!vistos.has(k)) { vistos.add(k); out.push(p); } }));
  return out;
}
const _sinElim = arr => arr.filter(p => String(p.estado || '').trim() !== 'Eliminado');
function pedidosConMas() { return _pedMas.length ? unirPedidos(_pedidos, _pedMas) : _pedidos; }
function pedidosParaClientes() { return _pedHistorico ? unirPedidos(_pedidos, _pedMas, _pedHistorico) : pedidosConMas(); }
// Lo que devuelve ext_pedidos_listar: la lista de siempre o, con paginas=1, { rows, total, hayMas }
function leerPaginaPedidos(r) {
  if (Array.isArray(r)) return { rows: r, hayMas: r.length >= PEDIDOS_PAGINA, total: r.length };
  if (r && r.ok !== false && Array.isArray(r.rows)) return { rows: r.rows, hayMas: !!r.hayMas, total: Number(r.total) || r.rows.length };
  throw new Error((r && r.error) || 'No se pudieron leer los pedidos');
}
async function cargarHistoricoPedidos() {
  if (_pedHistorico && Date.now() - _pedHistoricoT < 10 * 60000) return false;
  try {
    const r = await crm({ action: 'ext_pedidos_listar', todos: 1 });
    if (!Array.isArray(r)) return false;
    _pedHistorico = _sinElim([...r].reverse()); _pedHistoricoT = Date.now();
    return true;
  } catch (e) { return false; }   // sin conexión: quedan los 300 más nuevos
}
async function cargarMasPedidos(btn) {
  if (btn) { btn.disabled = true; btn.textContent = 'Cargando…'; }
  try {
    const pag = leerPaginaPedidos(await crm({ action: 'ext_pedidos_listar', paginas: 1, saltar: _pedSaltar, limite: PEDIDOS_PAGINA }));
    _pedSaltar += pag.rows.length;
    _pedHayMas = pag.hayMas && pag.rows.length > 0;
    _pedMas = unirPedidos(_pedMas, _sinElim([...pag.rows].reverse()));
    toast(pag.rows.length ? 'Se sumaron ' + pag.rows.length + ' pedidos más viejos' : 'No hay pedidos más viejos');
    if (typeof filtrarPedidos === 'function') filtrarPedidos();
  } catch (e) {
    if (btn) { btn.disabled = false; btn.textContent = 'Cargar pedidos más viejos'; }
    if (e.message !== 'auth') toast('No se pudieron traer más pedidos: ' + e.message, 'err');
  }
}
function botonMasPedidosHTML() {
  return _pedHayMas ? `<div class="ped-mas"><button type="button" class="btn-secondary" onclick="cargarMasPedidos(this)"><i class="fa-solid fa-clock-rotate-left" aria-hidden="true"></i> Cargar pedidos más viejos</button></div>` : '';
}

// ─── Clientes que vuelven a comprar (v38) ─────────────────────
const _ESTADOS_PAGOS = ['Confirmado', 'En camino', 'Entregado'];
function comprasPagadas(pedidos) { return (pedidos || []).filter(p => _ESTADOS_PAGOS.includes(String(p.estado || '').trim())).length; }
function etiquetaRecurrenteHTML(n) { return n >= 2 ? ` <span class="cli-recurrente" title="Compró ${n} veces (pagadas)">Recurrente · ${n} compras</span>` : ''; }

// ─── Dispositivo dado de baja (v38) ───────────────────────────
// Si el servidor dice que este navegador ya no es de confianza (lo dieron de baja, cambió la clave o venció),
// se borran de la pantalla y de la memoria los datos de clientes y pedidos. No se recarga la página.
const _CONTENEDORES_DATOS = ['ped-table', 'cli-table', 'prod-table', 'comp-table', 'fact-table', 'inicio-ventas', 'panel-resumen',
  'panel-cards', 'panel-pedidos-rec', 'panel-clientes-rec', 'avisos-lista', 'panel-ops-cards', 'panel-ops-pedidos-rec',
  'panel-ops-buscar-res', 'bandeja-hoy', 'leads-resumen', 'leads-table', 'fotos-grid', 'hist-body'];
function limpiarDatosEnPantalla() {
  _CONTENEDORES_DATOS.forEach(id => { const el = document.getElementById(id); if (el) el.innerHTML = ''; });
  const bandeja = document.getElementById('bandeja-hoy'); if (bandeja) bandeja.hidden = true;
  document.querySelectorAll('.modal-backdrop').forEach(m => { m.style.display = 'none'; });
  const av = document.getElementById('avisos-card'); if (av) av.hidden = true;
  _pedMas = []; _pedHistorico = null; _pedHayMas = false; _pedSaltar = PEDIDOS_PAGINA;
  if (typeof _bandejaDatos !== 'undefined') { _bandejaDatos.stock = []; _bandejaDatos.arrep = []; _bandejaDatos.t = 0; }
}
