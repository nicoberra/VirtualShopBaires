// Carrito de la tienda (js/cart.js) con un navegador simulado. No toca nada real.
//   node tests/carrito.test.mjs
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import assert from "node:assert/strict";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const src = readFileSync(join(root, "js", "cart.js"), "utf8");
let n = 0; const ok = (m) => { n++; console.log("  ✓", m); };

function cargar(carritoGuardado, PRODUCTOS) {
  const store = new Map(carritoGuardado === undefined ? [] : [["vsb_cart", carritoGuardado]]);
  const oyentes = {};
  const env = {
    localStorage: { getItem: k => store.has(k) ? store.get(k) : null, setItem: (k, v) => store.set(k, String(v)), removeItem: k => store.delete(k) },
    window: { addEventListener: (t, f) => { oyentes[t] = f; } },
    document: { getElementById: () => null, querySelectorAll: () => [], querySelector: () => null, body: { style: {}, appendChild() {} },
      createElement: () => ({ style: {}, classList: { add() {}, remove() {} }, setAttribute() {} }) },
    setTimeout: () => 0, clearTimeout() {},
    fetch: () => Promise.resolve({ ok: true, json: () => ({}) }),
    PRODUCTOS,
  };
  const Cart = new Function(...Object.keys(env), src + "\nreturn Cart;")(...Object.values(env));
  return { Cart, store, oyentes };
}
const silla = { id: 3, nombre: "Silla Director", categoria: "Camping", precio: 30000, tieneVariantes: false };
const remera = { id: 7, nombre: "Remera", categoria: "Camping", precio: 8000, tieneVariantes: true,
  variantes: [{ color: "Negro", talle: "M", precio: 8000, stock: true }, { color: "Negro", talle: "L", precio: 8500, stock: true }] };

{
  // Carrito viejo con clave por posición: «3--» era la silla; hoy el 3 es otro producto
  const viejo = JSON.stringify([{ id: 3, cartKey: "3--", nombre: "Silla Director", categoria: "Camping", precio: 30000, qty: 1, color: null, talle: null }]);
  const otro = { id: 3, nombre: "Mesa Plegable", categoria: "Camping", precio: 50000, tieneVariantes: false };
  const sillaMovida = { ...silla, id: 9 };
  const { Cart } = cargar(viejo, [otro, sillaMovida]);
  Cart.add(3);
  const its = Cart.getItems();
  assert.equal(its.length, 2); assert.equal(its.find(i => i.nombre === "Mesa Plegable").qty, 1); assert.equal(its.find(i => i.nombre === "Silla Director").qty, 1);
  ok("producto que cambió de posición → no se suma al producto equivocado");
  Cart.add(9);
  assert.equal(Cart.getItems().find(i => i.nombre === "Silla Director").qty, 2);
  ok("la misma silla con su número nuevo → suma a la que ya estaba (clave estable)");
}
{
  const { Cart } = cargar(undefined, [silla, remera]);
  Cart.add(7, { color: "Negro", talle: "M" }, 8000);
  Cart.add(7, { color: "Negro", talle: "L" }, 8500);
  assert.equal(Cart.getItems().length, 2);
  ok("variantes distintas del mismo producto → renglones separados");
  Cart.add(3, undefined, 25000);
  Cart.add(3, undefined, 30000);
  const s = Cart.getItems().find(i => i.nombre === "Silla Director");
  assert.equal(s.qty, 2); assert.equal(s.precio, 30000);
  ok("volver a agregar actualiza el precio al de hoy");
  Cart.add(3, undefined, undefined, { sinSumar: true });
  assert.equal(s.qty, 2);
  ok("«Comprar ahora» con el producto ya en el carrito → no suma otra unidad");
  for (let i = 0; i < 150; i++) Cart.incQty(s.cartKey);
  assert.equal(s.qty, 99);
  ok("tope de 99 unidades (lo mismo que cobra el servidor)");
}
{
  const { Cart } = cargar("{dañado", [silla]);
  assert.deepEqual(Cart.getItems(), []);
  ok("carrito guardado dañado → carrito vacío, la página no se rompe");
}
{
  const guardado = JSON.stringify([{ id: 1, cartKey: "1--", nombre: "Silla Director", categoria: "Camping", precio: 20000, qty: 2 },
                                   { id: 2, cartKey: "2-Negro-L", nombre: "Remera", categoria: "Camping", precio: 7000, qty: 1, color: "Negro", talle: "L" }]);
  const { Cart } = cargar(guardado, [silla, remera]);
  assert.equal(Cart.actualizarPrecios([silla, remera]), true);
  assert.equal(Cart.getTotal(), 30000 * 2 + 8500);
  ok("precios del carrito al día con el catálogo (silla $30.000, remera L $8.500)");
}
{
  const { Cart, store, oyentes } = cargar(undefined, [silla]);
  store.set("vsb_cart", JSON.stringify([{ nombre: "Silla Director", categoria: "Camping", precio: 30000, qty: 4 }]));
  oyentes.storage({ key: "vsb_cart" });
  assert.equal(Cart.getItems()[0].qty, 4);
  ok("cambio del carrito en otra pestaña → se toma ese, no se pisa");
}
console.log(`\n${n} pruebas OK`);
