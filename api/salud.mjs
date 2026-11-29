// GET /api/salud/  → dice si la puerta de Vercel está viva y qué le falta configurar.
// Nunca muestra valores: solo si cada clave está cargada o no.
const CLAVES = ['MP_ACCESS_TOKEN', 'SUPABASE_SERVICE_ROLE_KEY'];

export function GET() {
  const falta = CLAVES.filter(k => !process.env[k]);
  return new Response(JSON.stringify({ ok: true, servicio: 'vsb-api', etapa: 1, lista: falta.length === 0, falta }), {
    headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' },
  });
}
