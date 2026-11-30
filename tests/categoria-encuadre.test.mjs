// Encuadre de la foto de una categoría (crm/Codigo.gs): guarda la dirección de la foto con su #vsb=x,y,zoom,
// solo para fotos de la propia tienda y categorías que existen.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const FOTO = "https://virtualshopbaires.com.ar/img/productos/playa/sombrilla-1794972645317.jpg";

function armar() {
  const categorias = [{ nombre: "Playa", imagen_url: null }, { nombre: "Bazar, baño y cocina", imagen_url: null }];
  const cambios = [];
  const fetch = (url, opt) => {
    const u = new URL(url), tabla = u.pathname.split("/").pop(), metodo = String(opt.method).toLowerCase();
    const nombre = (u.searchParams.get("nombre") || "").replace(/^eq\./, "");
    const resp = (code, json) => ({ getResponseCode: () => code, getContentText: () => (json === undefined ? "" : JSON.stringify(json)) });
    if (tabla !== "categorias") return resp(404, { message: "tabla no simulada" });
    const filas = categorias.filter((c) => c.nombre === nombre);
    if (metodo === "get") return resp(200, filas);
    if (metodo === "patch") { filas.forEach((c) => Object.assign(c, JSON.parse(opt.payload))); cambios.push(nombre); return resp(204); }
    return resp(405, { message: "método no simulado" });
  };
  const stubs = {
    PropertiesService: { getScriptProperties: () => ({ getProperty: (k) => ({ FUENTE_PRODUCTOS: "supabase", SUPABASE_SECRET: "sb_secret_prueba" })[k] || "" }) },
    SpreadsheetApp: { openById: () => ({}) }, ContentService: {}, Logger: { log() {} }, ScriptApp: {}, DriveApp: {}, MailApp: {},
    CacheService: { getScriptCache: () => ({ get: () => null, put() {}, remove() {} }) },
    LockService: { getScriptLock: () => ({ waitLock() {}, tryLock: () => true, releaseLock() {} }) },
    Utilities: { DigestAlgorithm: {}, Charset: {} },
    UrlFetchApp: { fetch },
  };
  const gs = new Function(...Object.keys(stubs), readFileSync(join(root, "crm/Codigo.gs"), "utf8") + "\nreturn { SBP };")(...Object.values(stubs));
  return { gs, categorias, cambios };
}

test("guarda el encuadre de una foto de la tienda en la categoría", () => {
  const m = armar();
  const r = m.gs.SBP.ext_categoria_encuadre({ nombre: "Bazar, baño y cocina", url: FOTO + "#vsb=50,36.5,1.25" });
  assert.deepEqual(r, { ok: true, url: FOTO + "#vsb=50,36.5,1.25" });
  assert.equal(m.categorias[1].imagen_url, FOTO + "#vsb=50,36.5,1.25");
  assert.equal(m.categorias[0].imagen_url, null, "no toca las otras categorías");
  assert.equal(m.gs.SBP.ext_categoria_encuadre({ nombre: "Playa", url: FOTO }).ok, true, "sin encuadre = foto centrada");
  assert.equal(m.categorias[0].imagen_url, FOTO);
});

test("rechaza fotos de otros sitios, encuadres raros y categorías que no existen", () => {
  const m = armar();
  const malas = [
    "https://otro-sitio.com/img/productos/playa/x.jpg#vsb=50,50,1",
    "https://virtualshopbaires.com.ar/crm/panel.html#vsb=50,50,1",
    "https://virtualshopbaires.com.ar/img/../crm/secreto.jpg",
    "javascript:alert(1)",
    FOTO + "#vsb=50,50",
    FOTO + "#vsb=50,50,1;transform:rotate(9deg)",
    FOTO + '#vsb=50,50,1" onerror="x',
  ];
  malas.forEach((url) => assert.equal(m.gs.SBP.ext_categoria_encuadre({ nombre: "Playa", url }).ok, false, url));
  assert.equal(m.gs.SBP.ext_categoria_encuadre({ nombre: "No existe", url: FOTO }).ok, false);
  assert.equal(m.gs.SBP.ext_categoria_encuadre({ nombre: "", url: FOTO }).ok, false);
  assert.equal(m.cambios.length, 0, "nada de eso llega a guardarse");
});
