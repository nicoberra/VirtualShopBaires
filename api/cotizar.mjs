// POST /api/cotizar/  → total de un carrito con los precios reales del catálogo.
// No escribe nada ni usa claves secretas. Es la base de la «puerta única» de la etapa 1 (docs/ESCALABILIDAD.md).
import { leerCatalogo, calcularPedido, DESCUENTO_TRANSFERENCIA_PCT } from './_lib/precios.mjs';

const MAX_BYTES = 20000, MAX_ITEMS = 60;
const json = (cuerpo, estado = 200) => new Response(JSON.stringify(cuerpo), {
  status: estado, headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' },
});

export async function POST(request) {
  let texto = '';
  try { texto = await request.text(); } catch (e) {}
  if (!texto || texto.length > MAX_BYTES) return json({ ok: false, error: 'Pedido vacío o demasiado grande' }, 400);
  let p = null;
  try { p = JSON.parse(texto); } catch (e) {}
  let items = p && (p.productos || p.items);
  if (typeof items === 'string') { try { items = JSON.parse(items); } catch (e) { items = null; } }
  if (!Array.isArray(items) || !items.length) return json({ ok: false, error: 'Carrito vacío' }, 400);
  if (items.length > MAX_ITEMS) return json({ ok: false, error: 'Demasiados productos en un solo pedido' }, 400);

  let cat;
  try { cat = await leerCatalogo(); } catch (e) { return json({ ok: false, error: 'No pudimos leer los precios. Probá de nuevo en un momento.' }, 503); }

  const esTransf = ['transferencia', 'efectivo'].includes(String(p.metodoPago || '').toLowerCase());
  const calc = calcularPedido(cat, items, p.envioZona || p.envio, esTransf ? DESCUENTO_TRANSFERENCIA_PCT : 0);
  return json({ ok: true, ...calc });
}

export function GET() { return json({ ok: false, error: 'Usá POST' }, 405); }
