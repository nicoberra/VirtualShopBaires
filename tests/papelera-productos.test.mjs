// Papelera de productos (crm/Codigo.gs): borrar manda a la papelera 3 días, se puede restaurar y al vencer se limpia.
// Se prueba contra una base simulada en memoria que entiende los pedidos que hace el script a Supabase.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const FOTO = (n) => "https://virtualshopbaires.com.ar/img/productos/playa/" + n + ".jpg";

function armar() {
  const base = {
    productos: [{ id: 10, categoria: "Playa", nombre: "Sombrilla 2 m", descripcion: "Reforzada", subcategoria: null, destacado: false, imagenes: [FOTO("sombrilla")], orden: 5, ventas_ml: 3 }],
    variantes: [
      { id: 101, producto_id: 10, color: "Azul", talle: null, precio: 36499, precio_descuento: null, stock: "Si", stock_cantidad: 4, sku_costo: "S1", imagen_url: FOTO("azul"), imagenes: [FOTO("azul")], orden: 1 },
      { id: 102, producto_id: 10, color: "Rojo", talle: null, precio: 36499, precio_descuento: null, stock: "Si", stock_cantidad: 2, sku_costo: "S2", imagen_url: null, imagenes: [], orden: 2 },
    ],
    crm_filas: [],
  };
  let serie = 1000, reloj = Date.UTC(2026, 10, 30, 12, 0, 0), idElegible = true;
  const pedidos = [];
  const filtrar = (tabla, q) => base[tabla].filter((f) => [...q.entries()].every(([k, v]) => {
    if (["select", "order", "offset", "limit"].includes(k)) return true;
    if (v.startsWith("eq.")) return String(f[k]) === v.slice(3);
    if (v.startsWith("in.")) return v.slice(4, -1).split(",").includes(String(f[k]));
    throw new Error("filtro no simulado: " + k + "=" + v);
  }));
  const fetch = (url, opt) => {
    const u = new URL(url), tabla = u.pathname.split("/").pop(), q = u.searchParams, metodo = String(opt.method).toLowerCase();
    pedidos.push(metodo + " " + tabla);
    const resp = (code, json) => ({ getResponseCode: () => code, getContentText: () => (json === undefined ? "" : JSON.stringify(json)) });
    if (metodo === "get") {
      let filas = filtrar(tabla, q);
      if (q.get("order")) filas = [...filas].sort((a, b) => (a.orden || 0) - (b.orden || 0));
      if ((q.get("select") || "").includes("productos(")) filas = filas.map((f) => ({ ...f, productos: base.productos.find((p) => p.id === f.producto_id) || null }));
      return resp(200, JSON.parse(JSON.stringify(filas)));
    }
    if (metodo === "delete") {
      const fuera = filtrar(tabla, q);
      base[tabla] = base[tabla].filter((f) => !fuera.includes(f));
      return resp(204);
    }
    if (metodo === "post") {
      const nuevas = JSON.parse(opt.payload).map((f) => {
        if ("id" in f && !idElegible && tabla !== "crm_filas") throw Object.assign(new Error("id"), { code: 400 });
        if (tabla === "productos" && base.productos.some((p) => p.categoria === f.categoria && p.nombre === f.nombre))
          throw Object.assign(new Error("duplicate key value violates unique constraint"), { code: 409 });
        return { ...f, id: f.id ?? ++serie };
      });
      base[tabla].push(...nuevas);
      return resp(201, nuevas);
    }
    throw new Error("método no simulado: " + metodo);
  };
  const stubs = {
    PropertiesService: { getScriptProperties: () => ({ getProperty: (k) => ({ FUENTE_PRODUCTOS: "supabase", SUPABASE_SECRET: "sb_secret_prueba" })[k] || "" }) },
    SpreadsheetApp: { openById: () => ({}) }, ContentService: {}, Logger: { log() {} }, ScriptApp: {}, DriveApp: {}, MailApp: {},
    CacheService: { getScriptCache: () => ({ get: () => null, put() {}, remove() {} }) },
    LockService: { getScriptLock: () => ({ waitLock() {}, tryLock: () => true, releaseLock() {} }) },
    Utilities: { DigestAlgorithm: {}, Charset: {} },
    UrlFetchApp: { fetch: (u, o) => { try { return fetch(u, o); } catch (e) { return { getResponseCode: () => e.code || 500, getContentText: () => String(e.message) }; } } },
    Date: class extends Date { constructor(...a) { if (a.length) super(...a); else super(reloj); } static now() { return reloj; } },
  };
  const gs = new Function(...Object.keys(stubs), readFileSync(join(root, "crm/Codigo.gs"), "utf8") +
    "\nreturn { SBP, purgarProductosPapelera, PAPELERA_PROD_MS, PAPELERA_PROD_HOJA, PAPELERA_HOJA };")(...Object.values(stubs));
  return { base, gs, pedidos, avanzar: (ms) => { reloj += ms; }, sinIdElegible: () => { idElegible = false; } };
}
const papelera = (m) => m.base.crm_filas.filter((f) => f.hoja === m.gs.PAPELERA_PROD_HOJA);

test("borrar una variante la deja en la papelera con todos sus datos y se puede restaurar igual", () => {
  const m = armar();
  const r = m.gs.SBP.ext_producto_eliminar({ row: "v102", nombre: "Sombrilla 2 m" });
  assert.deepEqual(r, { ok: true, papelera: true, dias: 3 });
  assert.deepEqual(m.base.variantes.map((v) => v.id), [101]);
  assert.equal(m.base.productos.length, 1, "el producto sigue: le queda otra variante");
  const lista = m.gs.SBP.ext_productos_papelera({});
  assert.equal(lista.items.length, 1);
  assert.equal(lista.items[0].nombre, "Sombrilla 2 m"); assert.equal(lista.items[0].color, "Rojo");
  assert.equal(lista.items[0].quedan, 3 * 24 * 3600);
  assert.equal(lista.items[0].foto, FOTO("sombrilla"), "sin foto propia muestra la del producto");
  const res = m.gs.SBP.ext_producto_restaurar({ ids: String(lista.items[0].id) });
  assert.deepEqual(res, { ok: true, restaurados: 1 });
  const v = m.base.variantes.find((x) => x.id === 102);
  assert.deepEqual(v, { id: 102, producto_id: 10, color: "Rojo", talle: null, precio: 36499, precio_descuento: null, stock: "Si", stock_cantidad: 2, sku_costo: "S2", imagen_url: null, imagenes: [], orden: 2 });
  assert.equal(papelera(m).length, 0, "al restaurar sale de la papelera");
});

test("borrar el producto entero (todas sus variantes) y restaurarlo devuelve producto y variantes", () => {
  const m = armar();
  const antes = JSON.parse(JSON.stringify(m.base));
  m.gs.SBP.ext_producto_eliminar({ row: "v101", nombre: "Sombrilla 2 m" });
  m.gs.SBP.ext_producto_eliminar({ row: "v102", nombre: "Sombrilla 2 m" });
  assert.equal(m.base.productos.length, 0); assert.equal(m.base.variantes.length, 0);
  assert.equal(m.base.crm_filas.filter((f) => f.hoja === m.gs.PAPELERA_HOJA).length, 0, "las fotos no van a la papelera de fotos mientras se pueda restaurar");
  const ids = m.gs.SBP.ext_productos_papelera({}).items.map((x) => x.id);
  assert.equal(ids.length, 2);
  assert.deepEqual(m.gs.SBP.ext_producto_restaurar({ ids: ids.join(",") }), { ok: true, restaurados: 2 });
  assert.deepEqual(m.base.productos, antes.productos);
  assert.deepEqual([...m.base.variantes].sort((a, b) => a.id - b.id), antes.variantes);
});

test("si la base no deja elegir el id, se restaura con uno nuevo y las variantes quedan unidas al producto", () => {
  const m = armar();
  m.gs.SBP.ext_producto_eliminar({ row: "v101" });
  m.gs.SBP.ext_producto_eliminar({ row: "v102" });
  m.sinIdElegible();
  const ids = m.gs.SBP.ext_productos_papelera({}).items.map((x) => x.id);
  // Una por vez, como si se restaurara en dos toques: la segunda tiene que encontrar el producto por nombre
  assert.equal(m.gs.SBP.ext_producto_restaurar({ id: ids[0] }).ok, true);
  assert.equal(m.gs.SBP.ext_producto_restaurar({ id: ids[1] }).ok, true);
  assert.equal(m.base.productos.length, 1);
  const pid = m.base.productos[0].id;
  assert.notEqual(pid, 10);
  assert.deepEqual(m.base.variantes.map((v) => v.producto_id), [pid, pid]);
  assert.deepEqual(m.base.variantes.map((v) => v.color).sort(), ["Azul", "Rojo"]);
});

test("pasados los 3 días no se puede restaurar, sale de la papelera y recién ahí sus fotos van a la papelera de fotos", () => {
  const m = armar();
  m.gs.SBP.ext_producto_eliminar({ row: "v101" });
  const id = papelera(m)[0].id;
  m.avanzar(m.gs.PAPELERA_PROD_MS - 60000);
  assert.equal(m.gs.SBP.ext_productos_papelera({}).items.length, 1, "un minuto antes todavía está");
  m.avanzar(120000);
  assert.equal(m.gs.SBP.ext_producto_restaurar({ id }).ok, false);
  assert.equal(m.base.variantes.some((v) => v.id === 101), false);
  assert.equal(m.gs.SBP.ext_productos_papelera({}).items.length, 0);
  assert.equal(papelera(m).length, 0);
  const fotos = m.base.crm_filas.filter((f) => f.hoja === m.gs.PAPELERA_HOJA).map((f) => f.valores.url);
  assert.ok(fotos.includes(FOTO("azul")), "la foto de la variante vencida pasa a la papelera de fotos");
});

test("no borra si la lista está vieja o si no se pudo guardar en la papelera", () => {
  const m = armar();
  assert.equal(m.gs.SBP.ext_producto_eliminar({ row: "v101", nombre: "Otro nombre" }).ok, false);
  assert.throws(() => m.gs.SBP.ext_producto_eliminar({ row: "v999" }));
  assert.throws(() => m.gs.SBP.ext_producto_eliminar({ row: "7" }));
  assert.equal(m.base.variantes.length, 2);
  assert.equal(m.gs.SBP.ext_producto_restaurar({ ids: "" }).ok, false);
  assert.equal(m.gs.SBP.ext_producto_restaurar({ ids: "12345" }).ok, false);
});
