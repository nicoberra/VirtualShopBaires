// Lo que el cliente tiene que ver antes de pagar: costo de envío (el mismo del checkout), horario y
// destacados con precio escritos en la portada. Corre con: node --test tests/
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";

const raiz = new URL("../", import.meta.url);
const leer = f => readFileSync(new URL(f, raiz), "utf8");
const pesos = n => "$" + Number(n).toLocaleString("es-AR");

const checkout = leer("checkout.html");
const zonas = [...checkout.matchAll(/\{\s*id:\s*"(\w+)",\s*nombre:\s*"([^"]+)",\s*precio:\s*(\d+)/g)]
  .map(m => ({ id: m[1], nombre: m[1] === "capital" ? "CABA" : m[2], precio: Number(m[3]) }));

test("el checkout define las zonas de envío", () => {
  assert.deepEqual(zonas.map(z => z.id), ["capital", "gba1", "gba2", "gba3"]);
});

test("el FAQ muestra el costo de cada zona, igual al del checkout", () => {
  const faq = leer("faq.html");
  assert.ok(faq.includes('id="envios"'), "falta el ancla #envios");
  for (const z of zonas) assert.ok(faq.includes(`${z.nombre}: ${pesos(z.precio)}`), `FAQ sin ${z.nombre} ${pesos(z.precio)}`);
  assert.ok(/Vía Cargo/.test(faq) && /Retiro en persona[^<]*gratis/i.test(faq));
});

test("cada ficha muestra el costo de envío del checkout y sus fotos tienen texto alternativo", () => {
  const fichas = readdirSync(new URL("producto/", raiz)).slice(0, 25);
  assert.ok(fichas.length > 0);
  for (const slug of fichas) {
    const html = leer(`producto/${slug}/index.html`);
    const costo = (html.match(/<em class="ben-costo">[\s\S]*?<\/em>/) || [""])[0];
    for (const z of zonas) assert.ok(costo.includes(`${z.nombre} ${pesos(z.precio)}`), `${slug}: sin ${z.nombre}`);
    const sinAlt = (html.match(/<img\b[^>]*>/g) || []).filter(i => !/\balt="[^"]+"/.test(i));
    assert.equal(sinAlt.length, 0, `${slug}: ${sinAlt.length} fotos sin texto alternativo`);
  }
});

test("la portada trae los destacados con precio escritos en el HTML", () => {
  const home = leer("index.html");
  const a = home.indexOf("<!-- destacados:inicio"), b = home.indexOf("<!-- destacados:fin");
  assert.ok(a > 0 && b > a, "faltan las marcas de destacados");
  const tarjetas = home.slice(a, b).match(/<a class="product-card pc-fija"[\s\S]*?<\/a>/g) || [];
  assert.ok(tarjetas.length >= 4, `solo ${tarjetas.length} destacados`);
  for (const t of tarjetas) {
    assert.match(t, /href="producto\/[a-z0-9-]+\/"/);
    assert.match(t, /class="price-main">(Desde )?\$[\d.]+</);
    assert.match(t, /<img [^>]*alt="[^"]+"/);
  }
  assert.ok(home.includes('id="featured-products" hidden'), "la grilla interactiva arranca oculta");
  assert.ok(home.includes('getElementById("featured-fijo")'), "falta el reemplazo por las tarjetas interactivas");
});

test("el horario al público termina 16:30 en todas las páginas", () => {
  for (const f of ["index.html", "faq.html", "contacto.html", "checkout.html", "productos.html", "nosotros.html"]) {
    const html = leer(f);
    assert.ok(!/9(:00)? (a|–) 17(:00)?\b/.test(html) && !html.includes('"closes": "17:00"'), `${f} todavía dice 17`);
    assert.ok(html.includes("16:30"), `${f} sin 16:30`);
  }
});

test("el flujo automático también sube la portada", () => {
  assert.match(leer(".github/workflows/paginas-seo.yml"), /git add -A index\.html /);
});
