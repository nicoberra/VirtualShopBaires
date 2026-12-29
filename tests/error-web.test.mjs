// Aviso de errores del navegador en el checkout (acción pública error_web del servidor).
//   node tests/error-web.test.mjs
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import { createHash, randomUUID } from "node:crypto";
import vm from "node:vm";
import assert from "node:assert/strict";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
let n = 0; const ok = (m) => { n++; console.log("  ✓", m); };

function cargar() {
  const cache = new Map(), hojas = {};
  const hoja = (nombre) => { const filas = []; return hojas[nombre] = { filas, appendRow: r => filas.push(r.slice()), setFrozenRows() {}, getLastRow: () => filas.length }; };
  const libro = { getSheetByName: x => hojas[x] || null, insertSheet: x => hoja(x) };
  const stubs = {
    PropertiesService: { getScriptProperties: () => ({ getProperty: () => "" }) },
    SpreadsheetApp: { openById: () => libro },
    CacheService: { getScriptCache: () => ({ get: k => cache.has(k) ? cache.get(k) : null, put: (k, v) => cache.set(k, v), remove: k => cache.delete(k) }) },
    LockService: { getScriptLock: () => ({ waitLock() {}, tryLock: () => true, releaseLock() {} }) },
    Utilities: {
      computeDigest: (alg, s) => [...createHash(alg === "MD5" ? "md5" : "sha256").update(String(s)).digest()].map(b => b > 127 ? b - 256 : b),
      DigestAlgorithm: { MD5: "MD5", SHA_256: "SHA_256" }, Charset: { UTF_8: "utf8" },
      getUuid: () => randomUUID(), formatDate: () => "", base64Encode: s => Buffer.from(String(s)).toString("base64"),
    },
    UrlFetchApp: {}, ContentService: {}, DriveApp: {}, Logger: { log() {} }, MailApp: {}, ScriptApp: {},
  };
  const gs = new Function(...Object.keys(stubs), readFileSync(join(root, "crm/Codigo.gs"), "utf8") + "\nreturn { errorWeb };")(...Object.values(stubs));
  return { gs, hojas };
}

{
  const { gs, hojas } = cargar();
  assert.equal(gs.errorWeb({ mensaje: "" }).ok, true);
  assert.equal(hojas.Errores, undefined);
  ok("sin mensaje no se anota nada");

  gs.errorWeb({ mensaje: "Cannot read properties of undefined (reading 'qty') de juan.perez@gmail.com tel 11 4945-7266 dni 30.123.456",
    archivo: "https://virtualshopbaires.com.ar/js/cart.js?v=11", linea: "120", pagina: "/checkout.html?email=juan@x.com#paso2", nav: "Chrome en Android" });
  const f = hojas.Errores.filas[1];
  assert.equal(f[1], "web /checkout.html");
  assert.match(f[2], /Cannot read properties/); assert.match(f[2], /\(cart\.js:120\)/); assert.match(f[2], /Chrome en Android/);
  assert.ok(!/gmail|juan|4945|7266|30\.123|email=/.test(f[1] + f[2]));
  ok("anota el error con archivo y línea, sin mails, números largos ni lo que venga después del ? de la página");

  gs.errorWeb({ mensaje: "x".repeat(900), archivo: "a".repeat(300) + ".js", pagina: "/checkout.html" });
  assert.ok(hojas.Errores.filas[2][2].length <= 200 + 60);
  ok("recorta mensajes y nombres larguísimos");

  for (let i = 0; i < 40; i++) gs.errorWeb({ mensaje: "error " + i, pagina: "/checkout.html" });
  assert.equal(hojas.Errores.filas.length - 1, 30);
  assert.equal(gs.errorWeb({ mensaje: "otro más", pagina: "/checkout.html" }).limite, true);
  ok("tope de 30 por hora: después no anota más");
}

{
  const h = readFileSync(join(root, "checkout.html"), "utf8");
  const destino = (h.match(/var DESTINO = "([^"]+)"/) || [])[1], crm = (h.match(/const CRM_URL = "([^"]+)"/) || [])[1];
  assert.ok(destino); assert.equal(destino, crm);
  assert.ok(h.indexOf('var DESTINO = "') < h.indexOf("js/meta-pixel.js"));
  ok("el checkout avisa a la misma dirección que usa para comprar, y el aviso se instala antes que cualquier otro script");

  // El script del navegador, corrido con un navegador de mentira
  const src = (h.match(/<script>\s*\/\/ Aviso de errores del checkout[\s\S]*?<\/script>/) || [""])[0].replace(/^<script>|<\/script>$/g, "");
  const enviados = [], oyentes = {}, ses = {};
  const win = { addEventListener: (t, f) => { oyentes[t] = f; } };
  const ctx = { window: win, navigator: { userAgent: "Mozilla/5.0 (iPhone) Safari/604.1", sendBeacon: (u, c) => { enviados.push([u, JSON.parse(c)]); return true; } },
    location: { origin: "https://virtualshopbaires.com.ar", pathname: "/checkout.html" },
    sessionStorage: { getItem: k => ses[k] || null, setItem: (k, v) => { ses[k] = v; } }, fetch: () => Promise.resolve() };
  vm.runInNewContext(src, ctx);
  const O = "https://virtualshopbaires.com.ar";
  const err = (name, message, donde) => ({ name, message, stack: `${name}: ${message}\n    at f (${donde})` });
  oyentes.error({ message: "Script error." });
  oyentes.error({ message: "boom", filename: "chrome-extension://abc/x.js", lineno: 1 });
  oyentes.unhandledrejection({ reason: err("TypeError", "Failed to fetch", O + "/checkout.html:10:2") });
  oyentes.unhandledrejection({ reason: err("TypeError", "x is null", "chrome-extension://abc/x.js:1:1") });
  oyentes.unhandledrejection({ reason: "el mail juan@x.com ya existe" });
  oyentes.unhandledrejection({ reason: { message: "objeto suelto con datos" } });
  assert.equal(enviados.length, 0);
  ok("no avisa por extensiones, otros sitios, cortes de conexión ni rechazos que no son errores de nuestro código");

  const e1 = { message: "Uncaught ReferenceError: x is not defined", filename: O + "/checkout.html", lineno: 900, error: { name: "ReferenceError", message: "x is not defined" } };
  oyentes.error(e1); oyentes.error(e1);
  assert.equal(enviados.length, 1);
  assert.deepEqual(enviados[0][1], { action: "error_web", mensaje: "Uncaught ReferenceError: x is not defined", archivo: "checkout.html", linea: 900, pagina: "/checkout.html", nav: "Safari en iOS" });
  ok("avisa una sola vez el mismo error, con mensaje, archivo, línea, página y tipo de navegador (nada más)");

  oyentes.unhandledrejection({ reason: err("Error", "El mail juan.perez@gmail.com ya tiene cuenta, DNI 30.123.456", O + "/js/cart.js?v=11:120:9") });
  assert.equal(enviados.length, 2);
  assert.equal(enviados[1][1].mensaje, "Promesa sin atender: Error"); assert.equal(enviados[1][1].archivo, "cart.js"); assert.equal(enviados[1][1].linea, 120);
  ok("de un error armado por nuestro código manda solo el tipo, el archivo y la línea: nunca su texto");

  oyentes.unhandledrejection({ reason: err("SyntaxError", 'Unexpected token j, "juan@x.com tel 11 4945-7266 https://a.b/c?token=abc" is not valid JSON', O + "/checkout.html:700:5") });
  const m3 = enviados[2][1].mensaje;
  assert.match(m3, /^Promesa sin atender: Unexpected token/); assert.ok(!/juan|4945|7266|token=/.test(m3)); assert.match(m3, /\[mail\]/); assert.match(m3, /\[n\]/);
  ok("del texto que escribe el navegador tapa mails, números (aunque vengan separados) y lo que sigue al ? de una dirección");

  oyentes.error({ target: { tagName: "SCRIPT", src: O + "/js/cart.js?v=11" } });
  oyentes.error({ message: "otro", filename: O + "/checkout.html", lineno: 1 });
  assert.equal(enviados.length, 3);
  ok("máximo 3 avisos por visita");
}

{
  // Archivo que no carga: solo los nuestros
  const h = readFileSync(join(root, "checkout.html"), "utf8");
  const src = (h.match(/<script>\s*\/\/ Aviso de errores del checkout[\s\S]*?<\/script>/) || [""])[0].replace(/^<script>|<\/script>$/g, "");
  const enviados = [], oyentes = {};
  vm.runInNewContext(src, { window: { addEventListener: (t, f) => { oyentes[t] = f; } }, navigator: { userAgent: "Chrome/130 Android", sendBeacon: (u, c) => { enviados.push(JSON.parse(c)); return true; } },
    location: { origin: "https://virtualshopbaires.com.ar", pathname: "/checkout.html" }, sessionStorage: { getItem: () => null, setItem() {} }, fetch: () => Promise.resolve() });
  oyentes.error({ target: { tagName: "SCRIPT", src: "https://connect.facebook.net/en_US/fbevents.js" } });
  oyentes.error({ target: { tagName: "SCRIPT", src: "https://virtualshopbaires.com.ar/js/cart.js?v=11" } });
  assert.equal(enviados.length, 1); assert.equal(enviados[0].mensaje, "No cargó el archivo"); assert.equal(enviados[0].archivo, "cart.js"); assert.equal(enviados[0].nav, "Chrome en Android");
  ok("avisa si no carga un archivo nuestro (no los de terceros)");
}

console.log(`\n${n} pruebas OK`);
