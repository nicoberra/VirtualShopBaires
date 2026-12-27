// «Pestaña que te llama» (js/mejoras-ui.js) con un navegador simulado. No toca nada real.
//   node tests/pestana.test.mjs
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import assert from "node:assert/strict";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const src = readFileSync(join(root, "js", "mejoras-ui.js"), "utf8");
let n = 0; const ok = (m) => { n++; console.log("  ✓", m); };

// Navegador mínimo: alcanza para arrancar el archivo y manejar la visibilidad de la pestaña
function cargar({ ruta = "/productos.html", titulo = "Sillas | Virtual Shop Baires", carrito, compu = true, Cart } = {}) {
  const local = new Map(carrito === undefined ? [] : [["vsb_cart", carrito]]), sesion = new Map();
  const oyentes = { document: {}, window: {} }, relojes = [];
  const nodo = (tag) => {
    const e = { tag, hijos: [], parentNode: null, style: {}, attrs: {}, clases: new Set(),
      classList: { add: c => e.clases.add(c), remove: c => e.clases.delete(c) },
      setAttribute: (k, v) => { e.attrs[k] = v; }, getAttribute: k => e.attrs[k], addEventListener() {},
      appendChild(h) { if (h.parentNode) h.parentNode.removeChild(h); h.parentNode = e; e.hijos.push(h); return h; },
      removeChild(h) { e.hijos = e.hijos.filter(x => x !== h); h.parentNode = null; return h; },
      insertBefore(h) { return e.appendChild(h); }, querySelector: () => null, querySelectorAll: () => [] };
    return e;
  };
  const head = nodo("head"), body = nodo("body");
  const iconos = [["icon", "/favicon.ico?v=4"], ["icon", "/img/favicon-96.png?v=4"]].map(([rel, href]) => {
    const l = nodo("link"); l.rel = rel; l.href = href; return head.appendChild(l);
  });
  const document = { title: titulo, hidden: false, readyState: "complete", head, body, documentElement: nodo("html"),
    createElement: nodo, getElementById: () => null, querySelector: () => null,
    querySelectorAll: (sel) => sel === 'link[rel~="icon"]' ? head.hijos.filter(x => x.tag === "link" && x.rel === "icon") : [],
    addEventListener: (t, f) => { oyentes.document[t] = f; } };
  const almacen = (m) => ({ getItem: k => m.has(k) ? m.get(k) : null, setItem: (k, v) => m.set(k, String(v)), removeItem: k => m.delete(k) });
  const window = { location: { pathname: ruta, hostname: "virtualshopbaires.com.ar", search: "", href: "https://virtualshopbaires.com.ar" + ruta },
    matchMedia: (q) => ({ matches: /pointer: fine/.test(q) ? compu : false, addEventListener() {}, addListener() {} }),
    addEventListener: (t, f) => { oyentes.window[t] = f; }, requestAnimationFrame: (f) => { f(); return 0; } };
  const env = { window, document, location: window.location, navigator: { userAgent: "prueba" },
    localStorage: almacen(local), sessionStorage: almacen(sesion),
    setTimeout: (f, ms) => { relojes.push({ f, ms }); return relojes.length; }, clearTimeout: (id) => { if (relojes[id - 1]) relojes[id - 1].f = null; },
    ...(Cart ? { Cart } : {}), Image: function () {}, fetch: () => Promise.resolve({ ok: true, json: () => ({}) }), console };
  new Function(...Object.keys(env), src)(...Object.values(env));
  const correr = (ms) => relojes.splice(0).forEach(r => { if (r.f && (ms === undefined || r.ms <= ms)) r.f(); else if (r.f) relojes.push(r); });
  const ocultar = () => { document.hidden = true; oyentes.document.visibilitychange(); };
  const mostrar = () => { document.hidden = false; oyentes.document.visibilitychange(); };
  const iconosAhora = () => head.hijos.filter(x => x.tag === "link" && x.rel === "icon").map(x => x.href);
  const avisos = () => body.hijos.filter(x => x.attrs.class === "vsb-volviste" || x.className === "vsb-volviste");
  return { document, oyentes, ocultar, mostrar, correr, iconosAhora, avisos, iconos, sesion };
}

{
  const t = cargar({ carrito: JSON.stringify([{ id: 1, qty: 2 }]) });
  assert.ok(t.oyentes.document.visibilitychange, "no se registró el aviso de visibilidad");
  t.ocultar();
  assert.equal(t.document.title, "Sillas | Virtual Shop Baires");
  ok("al ocultarse no cambia en el acto (las mediciones de salida llevan el título real)");
  t.correr(200);
  assert.equal(t.document.title, "¡Volvé! Tu carrito te espera 🛒");
  assert.equal(t.iconosAhora().length, 1); assert.match(t.iconosAhora()[0], /^data:image\/svg\+xml,/);
  ok("con productos en el carrito → título del carrito e ícono temporal");
  t.mostrar();
  assert.equal(t.document.title, "Sillas | Virtual Shop Baires");
  assert.deepEqual(t.iconosAhora(), ["/favicon.ico?v=4", "/img/favicon-96.png?v=4"]);
  ok("al volver → título e íconos originales, en el mismo orden");
  assert.equal(t.avisos().length, 1); assert.equal(t.avisos()[0].textContent, "¡Volviste! 👋 Tu carrito sigue acá");
  ok("al volver en compu → cartelito de bienvenida");
  t.correr(); t.correr();
  assert.equal(t.avisos().length, 0);
  ok("el cartelito se va solo");
  t.ocultar(); t.correr(200); t.mostrar();
  assert.equal(t.document.title, "Sillas | Virtual Shop Baires"); assert.equal(t.avisos().length, 0);
  ok("segunda vuelta en la misma visita → restaura, pero no repite el cartelito");
}
{
  const t = cargar({ carrito: "[]", titulo: "Mesa Plegable | Virtual Shop Baires" });
  t.ocultar(); t.correr(200);
  assert.equal(t.document.title, "¡Volvé! Te estamos esperando 👀");
  t.document.title = "Otra cosa cambió el título";
  t.mostrar();
  assert.equal(t.document.title, "Otra cosa cambió el título");
  ok("carrito vacío → la otra frase; si algo más cambió el título mientras tanto, no se pisa");
}
{
  const t = cargar({ carrito: "{roto" });
  t.ocultar(); t.correr(200);
  assert.equal(t.document.title, "¡Volvé! Te estamos esperando 👀");
  t.mostrar();
  ok("carrito guardado ilegible → se trata como vacío, sin romper");
}
{
  const t = cargar();
  t.ocultar(); t.mostrar(); t.correr(200);
  assert.equal(t.document.title, "Sillas | Virtual Shop Baires"); assert.equal(t.iconosAhora().length, 2); assert.equal(t.avisos().length, 0);
  ok("ida y vuelta al instante → no cambia nada ni saluda");
}
{
  const t = cargar({ compu: false });
  t.ocultar(); t.correr(200);
  assert.equal(t.document.title, "¡Volvé! Te estamos esperando 👀");
  t.mostrar();
  assert.equal(t.document.title, "Sillas | Virtual Shop Baires"); assert.equal(t.avisos().length, 0);
  ok("en celular → restaura el título, sin cartelito");
}
{
  // Con cart.js cargado manda lo que muestra el contador, no lo que quedó guardado
  const t = cargar({ carrito: JSON.stringify([{ id: 1 }]), Cart: { getItems: () => [] } });
  t.ocultar(); t.correr(200);
  assert.equal(t.document.title, "¡Volvé! Te estamos esperando 👀");
  t.mostrar();
  const t2 = cargar({ carrito: "[]", Cart: { getItems: () => [{ id: 4, qty: 1 }] } });
  t2.ocultar(); t2.correr(200);
  assert.equal(t2.document.title, "¡Volvé! Tu carrito te espera 🛒");
  ok("con el carrito de la página cargado → se usa ese (el mismo que ve la persona)");
}
for (const ruta of ["/checkout.html", "/checkout/", "/gracias.html", "/order-status.html", "/crm/panel.html", "/admin/index.html"]) {
  const t = cargar({ ruta, carrito: JSON.stringify([{ id: 1 }]) });
  if (t.oyentes.document.visibilitychange) { t.ocultar(); t.correr(200); }
  assert.equal(t.document.title, "Sillas | Virtual Shop Baires"); assert.equal(t.iconosAhora().length, 2);
}
ok("checkout, pago, seguimiento del pedido y CRM → no se activa");

console.log(`\n${n} pruebas OK`);
