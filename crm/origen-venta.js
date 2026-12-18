// ============================================================
//  CRM · De dónde vino cada venta
//  Lee la columna UTM del pedido: la manda la tienda (js/main.js → vsbOrigenVisita) o se elige
//  a mano en «Nuevo pedido» (utm_medium=manual). Devuelve un grupo para filtrar y sumar, y un
//  texto claro para mostrar.
// ============================================================
const ORIGEN_GRUPOS = [
  ['buscadores', 'Google y buscadores'],
  ['redes',      'Redes sociales'],
  ['whatsapp',   'WhatsApp'],
  ['ia',         'ChatGPT y otras IA'],
  ['directo',    'Entró directo'],
  ['otra',       'Otras páginas'],
  ['persona',    'En persona / recomendación'],
  ['sin',        'Sin dato'],
];
const _ORIGEN_NOMBRE = {
  google: 'Google', bing: 'Bing', yahoo: 'Yahoo', duckduckgo: 'DuckDuckGo',
  instagram: 'Instagram', facebook: 'Facebook', tiktok: 'TikTok', youtube: 'YouTube', x: 'X (Twitter)',
  pinterest: 'Pinterest', whatsapp: 'WhatsApp', chatgpt: 'ChatGPT', gemini: 'Gemini', perplexity: 'Perplexity',
  claude: 'Claude', copilot: 'Copilot', mercadolibre: 'Mercado Libre', local: 'En persona', recomendacion: 'Recomendación',
  directo: 'Directo', otro: 'Otro',
  // Lo que pone Meta en {{site_source_name}} en los links de los anuncios
  fb: 'Facebook', ig: 'Instagram', msg: 'Messenger', an: 'Audience Network (Meta)', threads: 'Threads',
};
const _ORIGEN_REDES = /^(instagram|ig|facebook|fb|meta|msg|an|tiktok|youtube|x|twitter|pinterest|threads|linkedin)$/i;
const _ORIGEN_BUSCADORES = /^(google|bing|yahoo|duckduckgo|ecosia)$/i;
const _ORIGEN_IA = /^(chatgpt|gemini|perplexity|claude|copilot)$/i;
const _ORIGEN_ANUNCIO = /^(cpc|ppc|paid|paid_?social|paidsocial|ads?|anuncios?|display|cpm)$/i;

function _origenPartes(utm) {
  const out = {};
  String(utm || '').replace(/^\?/, '').split('&').forEach(par => {
    const i = par.indexOf('='); if (i <= 0) return;
    let v = par.slice(i + 1);
    try { v = decodeURIComponent(v.replace(/\+/g, ' ')); } catch (e) {}
    out[par.slice(0, i).toLowerCase().replace(/^utm_/, '')] = v.trim();
  });
  return out;
}

// origenVenta('utm_source=google&utm_medium=cpc') → { grupo: 'buscadores', texto: 'Google · anuncio' }
function origenVenta(utm) {
  const u = _origenPartes(utm);
  const src = String(u.source || '').toLowerCase(), med = String(u.medium || '').toLowerCase();
  if (!src) return { grupo: 'sin', texto: '' };
  const nombre = _ORIGEN_NOMBRE[src] || (src.charAt(0).toUpperCase() + src.slice(1));
  const camp = u.campaign ? ` · campaña «${u.campaign}»` : '';

  if (med === 'manual') {
    const grupo = src === 'whatsapp' ? 'whatsapp' : _ORIGEN_REDES.test(src) ? 'redes'
      : (src === 'local' || src === 'recomendacion') ? 'persona' : src === 'directo' ? 'directo' : 'otra';
    return { grupo, texto: `${nombre} (cargado a mano)` };
  }
  if (src === 'directo') return { grupo: 'directo', texto: 'Entró directo (escribió la dirección, un favorito o un link sin datos)' };
  if (src === 'whatsapp') {
    // Los mensajes de los grupos (whatsapp/generar.py) llevan utm_medium=difusion y el grupo en utm_campaign
    if (med === 'difusion' || med === 'grupo') return { grupo: 'whatsapp', texto: 'WhatsApp · grupo' + (u.campaign ? ` «${u.campaign}»` : '') };
    return { grupo: 'whatsapp', texto: 'WhatsApp' + camp };
  }
  if (_ORIGEN_BUSCADORES.test(src)) {
    const tipo = _ORIGEN_ANUNCIO.test(med) ? 'anuncio' : med === 'shopping' ? 'Shopping' : 'búsqueda';
    return { grupo: 'buscadores', texto: `${nombre} · ${tipo}${camp}` };
  }
  if (_ORIGEN_REDES.test(src)) return { grupo: 'redes', texto: nombre + (_ORIGEN_ANUNCIO.test(med) ? ' · anuncio' : '') + camp };
  if (_ORIGEN_IA.test(src) || med === 'ia') return { grupo: 'ia', texto: nombre + camp };
  if (med === 'referral' || /\./.test(src)) return { grupo: 'otra', texto: `Otra página: ${u.source}${camp}` };
  return { grupo: 'otra', texto: nombre + (u.medium ? ` · ${u.medium}` : '') + camp };
}

// Cuántas ventas hay de cada origen en la lista que se está viendo (solo los grupos con alguna)
function origenResumen(lista) {
  const n = {};
  (lista || []).forEach(p => { const g = origenVenta(p.utm).grupo; n[g] = (n[g] || 0) + 1; });
  return ORIGEN_GRUPOS.filter(([g]) => n[g]).map(([g, txt]) => ({ grupo: g, texto: txt, cantidad: n[g] }));
}

if (typeof module !== 'undefined') module.exports = { origenVenta, origenResumen, ORIGEN_GRUPOS };
