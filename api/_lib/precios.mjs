// Precios y totales calculados en el servidor (Vercel).
// Es la misma lógica que crm/Codigo.gs (_precioCatalogo y _calcularPedidoServidor): el precio que manda
// el navegador se ignora y se usa el del catálogo. tests/api-precios.test.mjs compara las dos versiones
// con los mismos carritos: si cambia una regla en Codigo.gs, esa prueba avisa.

export const SB_PUBLICO_URL = 'https://dtsixnqwwrbwybulpuxo.supabase.co';
export const SB_PUBLICO_KEY = 'sb_publishable_nGmdSmwKGuiF5LG9fbA8dw_auHYFgCM';   // pública por diseño (solo lectura)

export const ZONAS_ENVIO = {
  capital: { nombre: 'Capital', precio: 5500 },
  gba1:    { nombre: 'GBA 1',   precio: 7000 },
  gba2:    { nombre: 'GBA 2',   precio: 9000 },
  gba3:    { nombre: 'GBA 3',   precio: 15000 },
};
export const DESCUENTO_TRANSFERENCIA_PCT = 10;   // mismo valor que en checkout.html y Codigo.gs

export function normKey(s) {
  return String(s || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '')
    .replace(/[^a-z0-9\s]/g, '').replace(/\s+/g, ' ').trim();
}

function buscarClave(obj, nombre) {
  if (!obj) return null;
  if (obj[nombre] !== undefined) return nombre;
  const n = normKey(nombre);
  for (const k of Object.keys(obj)) if (normKey(k) === n) return k;
  return null;
}

// { categorias: ['Playa', …], productos: [{ categoria, nombre, variantes: [{ color, talle, precio, precio_descuento }] }] }
// → índice por categoría con una fila por variante (la clave pública solo ve variantes con stock)
export function armarCatalogo(datos) {
  const cat = { _tabs: {} };
  (datos.categorias || []).forEach(c => { cat._tabs[c] = true; cat[c] = []; });
  (datos.productos || []).forEach(p => {
    if (!cat[p.categoria]) return;
    (p.variantes || []).forEach(v => {
      const desc = v.precio_descuento === null || v.precio_descuento === undefined ? null : Number(v.precio_descuento);
      cat[p.categoria].push({
        nombre: p.nombre, n: normKey(p.nombre),
        color: String(v.color || '').toLowerCase(), talle: String(v.talle || '').toLowerCase(),
        precio: (desc && desc > 0) ? desc : Number(v.precio),
      });
    });
  });
  return cat;
}

// Precio real de un producto (y variante). Sin categoría, busca en todas.
export function precioCatalogo(cat, categoria, nombre, color, talle) {
  const n = normKey(nombre);
  const c = String(color || '').trim().toLowerCase();
  const t = String(talle || '').trim().toLowerCase();
  let tabs = [];
  if (categoria) {
    const real = buscarClave(cat._tabs, String(categoria).trim());
    if (real) tabs.push(real);
  }
  if (!tabs.length) tabs = Object.keys(cat._tabs);

  for (const tab of tabs) {
    const filas = (cat[tab] || []).filter(r => r.n === n);
    if (!filas.length) continue;
    const exactas = filas.filter(r => (!c || r.color === c) && (!t || r.talle === t));
    const fila = exactas[0] || filas[0];
    if (fila.precio !== null && fila.precio > 0) return { precio: fila.precio, categoria: tab };
  }
  return null;
}

// items: [{ nombre, categoria?, color?, talle?, cantidad|quantity|qty }]   envioId: capital|gba1|gba2|gba3|''
export function calcularPedido(cat, items, envioId, descuentoPct) {
  const out = { items: [], subtotal: 0, noVerificados: [], envio: 0, envioNombre: '' };

  (items || []).forEach(i => {
    const nombre = String(i.nombre || i.title || '').trim();
    if (!nombre) return;
    let qty = parseInt(i.cantidad || i.quantity || i.qty || 1, 10);
    if (isNaN(qty) || qty < 1) qty = 1;
    if (qty > 99) qty = 99;
    const hit = precioCatalogo(cat, i.categoria, nombre, i.color, i.talle);
    if (!hit) { out.noVerificados.push(nombre); return; }
    out.items.push({ nombre, color: String(i.color || ''), talle: String(i.talle || ''), qty, precio: hit.precio });
    out.subtotal += hit.precio * qty;
  });

  const z = ZONAS_ENVIO[String(envioId || '').trim().toLowerCase()];
  if (z) { out.envio = z.precio; out.envioNombre = z.nombre; }

  // misma fórmula de redondeo que el checkout
  out.descuento = Math.round(out.subtotal * (descuentoPct || 0) / 100 * 100) / 100;
  out.total     = Math.round((out.subtotal - out.descuento + out.envio) * 100) / 100;
  return out;
}

export function detalleItems(items) {
  return items.map(i => i.qty + 'x ' + i.nombre + (i.color ? ' · ' + i.color : '') + (i.talle ? ' / ' + i.talle : '')).join(', ');
}

// Catálogo desde Supabase con la clave pública. Se guarda 60 s en memoria: a 1.000 pedidos por día
// son unas pocas lecturas por hora en vez de dos por cada pedido.
const VIDA_MS = 60000;
let _guardado = null;
export async function leerCatalogo(fetchImpl = fetch, ahora = Date.now()) {
  if (_guardado && ahora - _guardado.t < VIDA_MS) return _guardado.cat;
  const sel = 'categoria,nombre,variantes(color,talle,precio,precio_descuento)';
  const h = { apikey: SB_PUBLICO_KEY };
  const [rc, rp] = await Promise.all([
    fetchImpl(SB_PUBLICO_URL + '/rest/v1/categorias?select=nombre&visible=eq.true&order=orden', { headers: h }),
    fetchImpl(SB_PUBLICO_URL + '/rest/v1/productos?select=' + encodeURIComponent(sel) + '&order=orden', { headers: h }),
  ]);
  if (rc.status !== 200 || rp.status !== 200) {
    if (_guardado) return _guardado.cat;            // si la base no responde, sirve el último catálogo bueno
    throw new Error('Catálogo no disponible (' + rc.status + '/' + rp.status + ')');
  }
  const cat = armarCatalogo({ categorias: (await rc.json()).map(c => c.nombre), productos: await rp.json() });
  _guardado = { t: ahora, cat };
  return cat;
}
export function _olvidarCatalogo() { _guardado = null; }   // solo para las pruebas
