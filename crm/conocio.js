// ============================================================
//  CRM · «¿Cómo nos conoció?»
//  La respuesta la da el cliente en el checkout (solo en su primera compra) o la elige el dueño al
//  cargar un pedido a mano. Se guarda como «Mercado Libre», «Redes sociales · Instagram» u
//  «Otros · <texto>» (mismo formato que _conocioLimpio en Codigo.gs).
//  Acá: canal de cada pedido, resumen de ventas por canal y el campo del formulario «Nueva venta».
// ============================================================
const CONOCIO_OPCIONES = ['Mercado Libre', 'Redes sociales', 'Web / Google', 'Facebook', 'Conocidos', 'Otros'];
const CONOCIO_REDES = ['Instagram', 'TikTok', 'YouTube', 'Otra'];
// Cuentan como venta los pedidos cobrados (un link de pago sin pagar o un pedido cancelado no es una venta)
const _CONOCIO_VENTA = ['Confirmado', 'En camino', 'Entregado'];

function _conocioPartes(v) {
  const s = String(v == null ? '' : v).trim(), i = s.indexOf(' · ');
  return { base: (i < 0 ? s : s.slice(0, i)).trim(), extra: i < 0 ? '' : s.slice(i + 3).trim() };
}
// conocioCanal('Redes sociales · TikTok') → 'Redes sociales' ('' si no hay dato)
function conocioCanal(v) {
  const b = _conocioPartes(v).base.toLowerCase();
  return CONOCIO_OPCIONES.find(o => o.toLowerCase() === b) || '';
}
// Texto para el detalle del pedido: «Redes sociales (TikTok)», «Otros: la radio», «Mercado Libre»
function conocioTexto(v) {
  const c = conocioCanal(v), x = _conocioPartes(v).extra;
  if (!c) return '';
  if (c === 'Redes sociales') return x ? `Redes sociales (${x === 'Otra' ? 'otra red' : x})` : c;
  if (c === 'Otros') return x ? `Otros: ${x}` : c;
  return c;
}

// Ventas cobradas de la lista, por canal. Las redes se abren por red.
// → { total, sinDato, canales: [{ canal, cantidad, pct, detalle: [{ red, cantidad }] }] }
function conocioResumen(lista) {
  const n = {}, redes = {};
  let total = 0, sinDato = 0;
  (lista || []).forEach(p => {
    if (!p || !_CONOCIO_VENTA.includes(p.estado || 'Pendiente')) return;
    total++;
    const c = conocioCanal(p.conocio);
    if (!c) { sinDato++; return; }
    n[c] = (n[c] || 0) + 1;
    if (c === 'Redes sociales') {
      const x = _conocioPartes(p.conocio).extra, red = CONOCIO_REDES.find(r => r.toLowerCase() === x.toLowerCase()) || 'Otra';
      redes[red] = (redes[red] || 0) + 1;
    }
  });
  const conDato = total - sinDato;
  const canales = CONOCIO_OPCIONES.filter(c => n[c]).map(c => ({
    canal: c, cantidad: n[c], pct: conDato ? Math.round(n[c] * 100 / conDato) : 0,
    detalle: c === 'Redes sociales' ? CONOCIO_REDES.filter(r => redes[r]).map(r => ({ red: r === 'Otra' ? 'otra red' : r, cantidad: redes[r] })) : [],
  })).sort((a, b) => b.cantidad - a.cantidad);
  return { total, sinDato, canales };
}

function conocioResumenHTML(lista) {
  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const r = conocioResumen(lista);
  if (!r.total) return '';
  const chips = r.canales.map(c =>
    `<span class="cat-chip conocio-chip">${esc(c.canal)} <strong>${c.cantidad}</strong> <span class="conocio-pct">${c.pct}%</span>` +
    (c.detalle.length ? ` <span class="conocio-det">(${c.detalle.map(d => esc(d.red) + ' ' + d.cantidad).join(' · ')})</span>` : '') + '</span>').join(' ');
  const sin = r.sinDato ? ` <span class="cat-chip conocio-chip conocio-sin" title="Ventas de antes de que existiera la pregunta">Sin dato <strong>${r.sinDato}</strong></span>` : '';
  return `<div class="ped-label" style="font-size:.8rem;margin:0 0 6px">Cómo nos conocieron · ${r.total} ${r.total === 1 ? 'venta cobrada' : 'ventas cobradas'} en este período</div>` +
    `<div class="chip-row" style="padding:0">${chips}${sin}</div>`;
}

// ─── Campo del formulario «Nueva venta» (ids: <id>, <id>-red-wrap, <id>-red, <id>-otro-wrap, <id>-otro) ───
function conocioCampoCambio(id) {
  const g = s => document.getElementById(id + s), c = g('') && g('').value;
  if (g('-red-wrap')) g('-red-wrap').hidden = c !== 'Redes sociales';
  if (g('-otro-wrap')) g('-otro-wrap').hidden = c !== 'Otros';
}
// Valor para guardar, o { error } si falta completar algo
function conocioCampoValor(id) {
  const g = s => document.getElementById(id + s), c = g('') ? g('').value : '';
  if (!c) return { error: 'Elegí cómo nos conoció el cliente.' };
  if (c === 'Redes sociales') {
    const red = g('-red') ? g('-red').value : '';
    return red ? { valor: c + ' · ' + red } : { error: 'Elegí en qué red social nos conoció.' };
  }
  if (c === 'Otros') {
    const t = (g('-otro') ? g('-otro').value : '').replace(/\s+/g, ' ').trim().slice(0, 80);
    return t.length >= 2 ? { valor: c + ' · ' + t } : { error: 'Escribí cómo nos conoció (en «Otros»).' };
  }
  return { valor: c };
}
function conocioCampoPoner(id, v) {
  const g = s => document.getElementById(id + s), c = conocioCanal(v), x = _conocioPartes(v).extra;
  if (g('')) g('').value = c;
  if (g('-red')) g('-red').value = c === 'Redes sociales' ? (CONOCIO_REDES.find(r => r.toLowerCase() === x.toLowerCase()) || '') : '';
  if (g('-otro')) g('-otro').value = c === 'Otros' ? x : '';
  conocioCampoCambio(id);
}

if (typeof module !== 'undefined') module.exports = { CONOCIO_OPCIONES, CONOCIO_REDES, conocioCanal, conocioTexto, conocioResumen, conocioResumenHTML };
