// ============================================================
//  CONFIGURACIÓN GOOGLE SHEETS + GOOGLE DRIVE
//
//  ESTRUCTURA DEL GOOGLE SHEET:
//
//  1. Pestaña "Categorias":
//       A: nombre de cada categoría (una por fila)
//
//  2. Una pestaña por categoría (mismo nombre). Columnas:
//       A: nombre
//       B: descripcion
//       C: precio
//       D: precio_original  (opcional)
//       E: badge            (nuevo | oferta | vacío)
//       F: destacado        (si | vacío)
//       G: disponible       (no para ocultarlo | vacío)
//
//  ESTRUCTURA DEL GOOGLE DRIVE:
//       📁 Carpeta raíz (DRIVE_FOLDER_ID)
//         📁 Mascotas          ← mismo nombre que la pestaña
//           🖼️ Cama para perro.jpg   ← mismo nombre que columna A del sheet
//           🖼️ Comedero.jpg
//         📁 Piletas
//           🖼️ Pileta inflable.jpg
//
//  APPS SCRIPT:
//  En tu Google Sheet → Extensiones → Apps Script → pegá el código
//  de apps-script.gs y publicalo como app web pública.
//  Luego pegá la URL en APPS_SCRIPT_URL abajo.
// ============================================================

const STOCK_ACTIVO = true; // false = todos sin stock (pausar ventas sin tocar el Sheet)
const MOSTRAR_AGOTADOS = false; // false = los productos sin stock no aparecen en la web (pedido del dueño 2026-11-16)

const SHEET_ID        = "1sufFbmZQzjG8i8FP-XybYReqeQgsHFjhSV2KEMaNTnA";
const DRIVE_FOLDER_ID = "1xBYFnxDn-uTjoyFGc0thzOF_WS16jUz5";
const APPS_SCRIPT_URL = "https://script.google.com/macros/s/AKfycbxS-UBfke2GiPSuEwhPTbivnbP4b3S3GAYm22qXPtxe68ORtHdRgaQnTDD13EK-jjgV_w/exec";

let PRODUCTOS  = [];
var CATALOGO_ERROR = false;   // true si no se pudo cargar: las páginas no pisan el aviso de error
let CATEGORIAS = ["Todos"];
let IMAGE_MAP  = {};   // { "Categoria": { "Nombre producto": "fileId" } }

// ---------------------------------------------------------------------------
//  CACHE localStorage
// ---------------------------------------------------------------------------
const _CACHE_DATA   = 'vsb_data_v20';
const _CACHE_IMAGES = 'vsb_images_v7';
const _TTL_DATA     = 5 * 60 * 1000;    // 5 minutos: los cambios del CRM se ven rápido
const _TTL_IMAGES   = 60 * 60 * 1000;   // 1 hora

function _readCache(key, ttl) {
  try {
    const s = localStorage.getItem(key);
    if (!s) return null;
    const obj = JSON.parse(s);
    if (Date.now() - obj.ts > ttl) return null;
    return obj.data;
  } catch { return null; }
}

function _writeCache(key, data) {
  try { localStorage.setItem(key, JSON.stringify({ ts: Date.now(), data })); } catch {}
}

// ---------------------------------------------------------------------------
//  IMÁGENES LOCALES (manifest estático en el repo)
// ---------------------------------------------------------------------------

// images-manifest.json pesa ~230 KB y desde 2026-10 las fotos salen de Supabase. Solo hace falta para los
// pocos productos que todavía no tienen galería en Supabase: tools/generar_seo.py arma
// images-manifest-min.json (unos KB) con esos. El completo se baja únicamente si igual falta alguna foto
// o si Supabase no respondió. Las fotos de Supabase siempre tienen prioridad.
let _manifestCargado = false, _manifestMinCargado = false;
async function _sumarManifest(url) {
  // Sin copia guardada en el navegador: una lista vieja de fotos mostraba imágenes que ya no existen
  try {
    const res = await _fetchWithTimeout(url, 8000);
    if (!res.ok) throw new Error("HTTP " + res.status);
    const man = await res.json();
    Object.entries(man || {}).forEach(([cat, m]) => { IMAGE_MAP[cat] = Object.assign({}, m, IMAGE_MAP[cat] || {}); });
  } catch (e) {
    console.warn("No se pudo cargar " + url + ":", e.message);
  }
}
async function cargarImagenes(completo = true) {
  if (_manifestCargado) return;
  if (completo) { _manifestCargado = true; return _sumarManifest("images-manifest.json"); }
  if (_manifestMinCargado) return;
  _manifestMinCargado = true;
  return _sumarManifest("images-manifest-min.json");
}

// ---------------------------------------------------------------------------
//  MINIATURAS (tarjetas y grillas)
//  tools/miniaturas.py crea img/min/productos/<carpeta>/<nombre>.webp (600 px, ~50 KB) de cada foto
//  img/productos/<carpeta>/<nombre>.jpg (~200 KB). Si la miniatura todavía no existe en el servidor,
//  vercel.json reescribe esa dirección a la foto original: nunca queda rota.
//  Uso en tarjetas:  fotoSrc(urlMiniatura(url))   (el encuadre "#vsb=..." se conserva)
//  Fotos recién subidas (menos de 30 min, la hora va en el nombre) se devuelven sin cambio para que
//  fotoSrc las siga mostrando desde GitHub mientras se publican.
// ---------------------------------------------------------------------------
function urlMiniatura(url) {
  const s = String(url || "");
  const i = s.indexOf("#"), base = i < 0 ? s : s.slice(0, i), enc = i < 0 ? "" : s.slice(i);
  const m = /^(https:\/\/virtualshopbaires\.com\.ar\/|\/)?img\/productos\/(.+-(\d{13}))\.jpg$/i.exec(base);
  if (!m || Date.now() - Number(m[3]) < 30 * 60 * 1000) return s;
  return (m[1] || "") + "img/min/productos/" + m[2] + ".webp" + enc;
}

// Normaliza un string: minúsculas, sin tildes, sin caracteres especiales
function _normalizeStr(s) {
  return s.toLowerCase()
    .normalize("NFD").replace(/[̀-ͯ]/g, "")
    .replace(/[^a-z0-9\s]/g, "")
    .replace(/\s+/g, " ")
    .trim();
}

// Busca una clave en un mapa ignorando mayúsculas, tildes, '/', '-', '!', etc.
function _findKey(map, name) {
  if (!map) return null;
  if (map[name] !== undefined) return name;
  const norm = _normalizeStr(name);
  return Object.keys(map).find(k => _normalizeStr(k) === norm) || null;
}

// Convierte un path con espacios/tildes a URL segura
function _encodePath(p) {
  return p.split('/').map(encodeURIComponent).join('/');
}

// Devuelve la URL de la imagen principal (primera) de un producto.
function getImagenDrive(categoria, nombre) {
  const catKey = _findKey(IMAGE_MAP, categoria);
  const catMap = catKey ? IMAGE_MAP[catKey] : null;
  if (!catMap) return null;
  const key = _findKey(catMap, nombre);
  if (!key) return null;
  const val = catMap[key];
  const raw = Array.isArray(val) ? val[0] : (typeof val === "string" ? val : null);
  return raw || null;
}

// Devuelve un array con todas las URLs de imágenes de un producto.
function getImagenesDrive(categoria, nombre) {
  const catKey = _findKey(IMAGE_MAP, categoria);
  const catMap = catKey ? IMAGE_MAP[catKey] : null;
  if (!catMap) return [];
  const key = _findKey(catMap, nombre);
  if (!key) return [];
  const val = catMap[key];
  return Array.isArray(val) ? val : (typeof val === "string" ? [val] : []);
}

// ---------------------------------------------------------------------------
//  GOOGLE SHEETS
// ---------------------------------------------------------------------------

function _fetchWithTimeout(url, ms = 12000) {
  const ctrl = new AbortController();
  const id = setTimeout(() => ctrl.abort(), ms);
  return fetch(url, { signal: ctrl.signal }).finally(() => clearTimeout(id));
}

function _parseGviz(text) {
  // Regex robusto — no depende del largo exacto del prefijo
  const m = text.match(/setResponse\(([\s\S]*)\)\s*;?\s*$/);
  if (m) return JSON.parse(m[1]);
  // Fallback: intenta parsear directo
  return JSON.parse(text);
}

// El catálogo se pide al CRM (Apps Script), que lee la planilla como dueño: así la
// planilla puede ser privada y no expone pedidos ni clientes. Si el CRM no responde,
// se intenta la lectura directa de la planilla (solo funciona mientras sea pública).
const CATALOGO_URL = "https://script.google.com/macros/s/AKfycbwovdDoOyb7WN-Hw-WpThWqpTCOWVHxuzaaTt1PH3lwiJ8ju_PigCFVgsEiRrbgE3dN/exec?action=catalogo";
let _catalogoPromesa = null;
// ── Supabase (base de datos rápida) ─────────────────────────────────────────
// Cuando PRODUCTOS_EN_SUPABASE es true, la tienda lee de Supabase con la clave
// publishable (pública por diseño: solo ve categorías visibles, productos y
// variantes con stock; nunca SKU/costos). Se activa junto con el CRM.
const PRODUCTOS_EN_SUPABASE = true;
const SUPABASE_URL = "https://dtsixnqwwrbwybulpuxo.supabase.co";
const SUPABASE_PUB = "sb_publishable_nGmdSmwKGuiF5LG9fbA8dw_auHYFgCM";
let _sbImagenes = null;   // { categoria: { nombre: [urls] } } para sumar a IMAGE_MAP
let _sbOrden = {};        // "categoria|nombre" → orden del ranking (más vendidos primero)
let _sbVarFotos = {};     // "categoria|nombre|color" → fotos propias de esa variante
let _sbAgotados = [];
let _sbUltimoPrecio = {};  // "categoria|nombre" → último precio de los agotados (vista precios_sin_stock)     // productos sin ninguna variante con stock: se muestran al final con "Avisame cuándo entra"

// Una sola variante con las mismas fotos que el producto: manda el orden de la galería (el que se elige
// en el CRM). Si la variante tiene fotos distintas (su color o modelo), se respetan las suyas.
function _sbOrdenDeGaleria(p) {
  const g = p.imagenes || [], vs = p.variantes || [];
  if (vs.length !== 1 || !g.length) return;
  const v = vs[0], suyas = v.imagenes || [];
  const base = u => String(u || "").split("#")[0].split("?")[0].trim();
  if (suyas.length !== g.length || suyas.map(base).sort().join("\n") !== g.map(base).sort().join("\n")) return;
  v.imagenes = g.slice();
  v.imagen_url = g[0];
}

async function _catalogoSupabase() {
  const h = { apikey: SUPABASE_PUB };
  // Límite de 10 s por consulta: si Supabase se cuelga, se pasa a la copia del CRM en vez de quedar cargando
  const sig = () => { const c = new AbortController(); setTimeout(() => c.abort(), 10000); return c.signal; };
  const sel = "categoria,nombre,descripcion,subcategoria,destacado,imagenes,orden,variantes(color,talle,precio,precio_descuento,stock,imagen_url,imagenes,orden)";
  const json = r => r.ok ? r.json() : Promise.reject(new Error("Supabase " + r.status));
  const [cats, prods, ultimos] = await Promise.all([
    fetch(`${SUPABASE_URL}/rest/v1/categorias?select=nombre&visible=eq.true&order=orden`, { headers: h, signal: sig() }).then(json),
    fetch(`${SUPABASE_URL}/rest/v1/productos?select=${sel}&order=orden`, { headers: h, signal: sig() }).then(json),
    // Opcional: si la vista todavía no existe, los agotados se muestran sin precio
    fetch(`${SUPABASE_URL}/rest/v1/precios_sin_stock?select=categoria,nombre,precio`, { headers: h, signal: sig() }).then(json).catch(() => []),
  ]);
  _sbUltimoPrecio = {};
  (Array.isArray(ultimos) ? ultimos : []).forEach(u => { if (Number(u.precio) > 0) _sbUltimoPrecio[u.categoria + "|" + String(u.nombre).trim()] = Number(u.precio); });
  // Mismo formato de columnas que la planilla, para que fetchHoja no cambie
  const cols = ["producto","precio","stock","color","talle/medida","descripcion","destacado","subcategoria","","","imagen_url","descuento"].map(label => ({ label }));
  const hojas = {}; const imgs = {};
  _sbAgotados = [];
  cats.forEach(c => { hojas[c.nombre] = { cols, rows: [] }; });
  prods.forEach(p => {
    const hoja = hojas[p.categoria]; if (!hoja) return;
    _sbOrden[p.categoria + "|" + String(p.nombre).trim()] = p.orden;
    if (p.imagenes && p.imagenes.length) (imgs[p.categoria] = imgs[p.categoria] || {})[p.nombre] = p.imagenes;
    _sbOrdenDeGaleria(p);
    (p.variantes || []).sort((a, b) => a.orden - b.orden).forEach(v => {
      if (v.imagenes && v.imagenes.length) _sbVarFotos[p.categoria + "|" + String(p.nombre).trim() + "|" + String(v.color || "").trim()] = v.imagenes;
      const cel = x => (x === null || x === undefined || x === "") ? null : { v: x };
      hoja.rows.push({ c: [cel(p.nombre), cel(Number(v.precio)), { v: !!v.stock }, cel(v.color), cel(v.talle), cel(p.descripcion),
        { v: !!p.destacado }, cel(p.subcategoria), null, null, cel(v.imagen_url), cel(v.precio_descuento === null ? null : Number(v.precio_descuento))] });
    });
    // La clave pública solo ve las variantes con stock: sin ninguna, el producto está agotado
    if (!(p.variantes || []).length) _sbAgotados.push({ categoria: p.categoria, nombre: String(p.nombre).trim(), descripcion: String(p.descripcion || "").trim(), subcategoria: p.subcategoria || null });
  });
  _sbImagenes = imgs;
  return { ok: true, categorias: cats.map(c => c.nombre), hojas };
}

function _catalogoCRM() {
  if (!_catalogoPromesa) {
    const desdeCRM = () => _fetchWithTimeout(CATALOGO_URL, 20000)
      .then(r => r.json())
      .then(j => (j && j.ok && j.hojas) ? j : null)
      .catch(() => null);
    _catalogoPromesa = PRODUCTOS_EN_SUPABASE
      ? _catalogoSupabase().catch(e => { console.warn("Supabase no respondió, uso el CRM:", e); return desdeCRM(); })
      : desdeCRM();
  }
  return _catalogoPromesa;
}

async function obtenerCategorias() {
  const cat = await _catalogoCRM();
  if (cat) return cat.categorias.filter(c => c && c.toLowerCase() !== "nombre");
  const url = `https://docs.google.com/spreadsheets/d/${SHEET_ID}/gviz/tq?tqx=out:json&sheet=Categorias`;
  const res  = await _fetchWithTimeout(url);
  const text = await res.text();
  const json = _parseGviz(text);
  return json.table.rows
    .filter(row => row.c && row.c[0] && row.c[0].v)
    .map(row => String(row.c[0].v).trim());
}

// Estructura del Sheet por categoría:
//   A: nombre | B: precio | C: stock (checkbox) | D: color | E: talle
//   F: descripcion | G: precio_original | H: badge | I: destacado
async function fetchHoja(nombreHoja) {
  const url = `https://docs.google.com/spreadsheets/d/${SHEET_ID}/gviz/tq?tqx=out:json&sheet=${encodeURIComponent(nombreHoja)}`;
  try {
    const cat = await _catalogoCRM();
    let json;
    if (cat) {
      json = { table: cat.hojas[nombreHoja] || { cols: [], rows: [] } };
    } else {
      const res  = await _fetchWithTimeout(url);
      const text = await res.text();
      json = _parseGviz(text);
    }
    const rows = json.table.rows;
    if (!rows) return [];

    // Estructura actual del Sheet:
    // A(0):nombre | B(1):precio | C(2):stock | D(3):color | E(4):talle
    // F(5):descripcion | G(6):destacado (checkbox) | H(7):descuento (precio rebajado)

    // El descuento solo se lee de una columna titulada "descuento" (nunca de SKU_costo)
    const labels  = (json.table.cols || []).map(c => String(c.label || "").trim().toLowerCase());
    const idxDesc = labels.indexOf("descuento");
    const idxImg  = labels.indexOf("imagen_url");

    const rawRows = rows
      .filter(row => {
        if (!row.c || !row.c[0] || !row.c[0].v) return false;
        const nombre = String(row.c[0].v).trim().toLowerCase();
        // Ignorar filas donde el nombre es igual al nombre de la hoja (encabezado/título)
        if (nombre === nombreHoja.toLowerCase()) return false;
        // Ignorar filas donde el precio (col B) es 0 o vacío y no hay descripción (son encabezados)
        const tieneContenido = row.c[1]?.v || row.c[5]?.v || row.c[4]?.v;
        if (!tieneContenido) return false;
        // Sin stock en la planilla (casilla Stock destildada) → no se muestra en la tienda.
        // Si un producto queda sin ninguna variante con stock, desaparece entero.
        const st = row.c[2] ? row.c[2].v : null;
        if (st === false || String(st).trim().toLowerCase() === 'false') return false;
        return true;
      })
      .map(row => {
        const c   = row.c;
        const get = (idx) => (c[idx] && c[idx].v !== null && c[idx].v !== undefined) ? c[idx].v : null;
        const stockVal   = get(2);
        const precioBase = Number(String(get(1) || "0").replace(/[^\d.,]/g, "").replace(",", ".")) || 0;

        // Detectar layout compacto: si F(5) es boolean (checkbox), la hoja no tiene columna talle
        // Layout estándar: D=color E=talle F=descripcion G=destacado H=subcategoria I=descuento
        // Layout compacto: D=marca/color E=descripcion F=destacado G=descuento H=subcategoria
        const layoutCompacto = typeof get(5) === "boolean";
        const descripcionRaw = layoutCompacto ? get(4) : get(5);
        const destacadoVal   = layoutCompacto ? get(5) : get(6);
        const descuentoRaw   = idxDesc >= 0 ? get(idxDesc) : null;
        const subcatRaw      = get(7);

        const _parseNum = v => v !== null && !isNaN(parseFloat(String(v).replace(",", ".")))
          ? Number(String(v).replace(/[^\d.,]/g, "").replace(",", ".")) : null;
        const descuento = _parseNum(descuentoRaw);

        return {
          nombre:         String(get(0) || "").trim(),
          precio:         descuento !== null ? descuento : precioBase,
          precioOriginal: descuento !== null ? precioBase : null,
          badge:          descuento !== null ? "oferta" : null,
          stock:          STOCK_ACTIVO && stockVal !== false && String(stockVal).toLowerCase() !== "false",
          color:          get(3) ? String(get(3)).trim() : null,
          talle:          layoutCompacto ? null : (get(4) ? String(get(4)).trim() : null),
          descripcion:    typeof descripcionRaw === "string" ? descripcionRaw.trim() : "",
          destacado:      destacadoVal === true,
          subcategoria:   subcatRaw ? String(subcatRaw).trim() : null,
          imagenVar:      idxImg >= 0 && get(idxImg) ? String(get(idxImg)).trim() : null,
        };
      });

    // Agrupar por nombre para construir variantes
    const grouped = {};
    rawRows.forEach(row => {
      if (!grouped[row.nombre]) {
        grouped[row.nombre] = {
          nombre:         row.nombre,
          descripcion:    row.descripcion,
          precio:         row.precio,
          precioOriginal: row.precioOriginal,
          badge:          row.badge,
          destacado:      false,
          imagen:         getImagenDrive(nombreHoja, row.nombre),
          imagenes:       getImagenesDrive(nombreHoja, row.nombre),
          categoria:      nombreHoja,
          subcategoria:   row.subcategoria || null,
          disponible:     true,
          tieneVariantes: false,
          variantes:      [],
          colores:        [],
          talles:         [],
        };
      }
      // Si cualquier fila tiene destacado marcado, el producto es destacado
      if (row.destacado) grouped[row.nombre].destacado = true;

      if (row.color || row.talle) {
        grouped[row.nombre].tieneVariantes = true;
        grouped[row.nombre].variantes.push({
          color:          row.color,
          talle:          row.talle,
          precio:         row.precio,
          precioOriginal: row.precioOriginal,
          stock:          row.stock,
          imagen:         row.imagenVar,
          imagenes:       _sbVarFotos[nombreHoja + "|" + String(row.nombre).trim() + "|" + String(row.color || "").trim()] || null,
        });
      } else {
        if (!row.stock || !STOCK_ACTIVO) grouped[row.nombre].disponible = false;
      }
    });

    // Listas únicas de colores/talles y precio base
    return Object.values(grouped)
      .filter(p => p.disponible)
      .map(p => {
        if (p.tieneVariantes) {
          p.colores = [...new Set(p.variantes.filter(v => v.color).map(v => v.color))];
          p.talles  = [...new Set(p.variantes.filter(v => v.talle).map(v => v.talle))];
          const firstOk = p.variantes.find(v => v.stock);
          if (firstOk) p.precio = firstOk.precio;
        }
        return p;
      });

  } catch (e) {
    console.warn(`No se pudo cargar la hoja "${nombreHoja}":`, e.message);
    return [];
  }
}

// ---------------------------------------------------------------------------
//  CARGA PRINCIPAL
// ---------------------------------------------------------------------------

// Categorías que redirigen a otro sitio — NO se cargan como productos
// Fuente única de verdad: usada en sheets.js, index.html y productos.html
const CATS_EXTERNAS = {
  "herramientas": "https://sanou.com.ar"
};

// Alias para renombres de categorías: pestaña vieja → nombre nuevo
const CATEGORY_ALIASES = {
  "Jardin, Caza y Pesca": "Camping",
};

async function cargarProductos() {
  // Siempre el catálogo actual. Antes se mostraba hasta 5 minutos una copia guardada en el navegador, con
  // productos y fotos que ya se habían cambiado o borrado (pedido del dueño, 30/11/2026: nunca imágenes viejas).
  try { localStorage.removeItem(_CACHE_DATA); localStorage.removeItem(_CACHE_IMAGES); } catch {}
  mostrarCargando();
  try {
    // 1. Categorías y fotos. Con Supabase las fotos ya vienen en el catálogo: el manifest viejo solo si hace falta
    const hojas = await obtenerCategorias();
    if (_sbImagenes) Object.entries(_sbImagenes).forEach(([cat, m]) => { IMAGE_MAP[cat] = Object.assign(IMAGE_MAP[cat] || {}, m); });
    else await cargarImagenes();

    // 2. Cargar hojas de productos (omitir categorías externas)
    const hojasCargables = hojas.filter(h => !Object.keys(CATS_EXTERNAS).includes(h.toLowerCase().trim()));
    let resultados = await Promise.all(hojasCargables.map(h => fetchHoja(h)));
    // Algún producto sin fotos en Supabase: primero el manifest mínimo y, si igual falta alguna, el completo
    const faltanFotos = () => resultados.some(l => l.some(p => !p.imagenes || !p.imagenes.length));
    for (const completo of [false, true]) {
      if (_manifestCargado || !faltanFotos()) break;
      await cargarImagenes(completo);
      resultados = await Promise.all(hojasCargables.map(h => fetchHoja(h)));
    }

    // 3. Combinar y asignar IDs (descartar productos con precio 0 sin descripción — fallback de gviz)
    let id = 1;
    PRODUCTOS = resultados.flat()
      .filter(p => p.precio > 0 || p.descripcion)
      .map(p => ({ ...p, orden: _sbOrden[p.categoria + "|" + String(p.nombre).trim()], categoria: CATEGORY_ALIASES[p.categoria] || p.categoria, id: id++ }));
    // Sin stock: desde 2026-11-16 NO se muestran en la web (pedido del dueño). Con true vuelven al final con "Avisame cuándo entra"
    const yaEsta = new Set(PRODUCTOS.map(p => p.categoria + "|" + p.nombre));
    if (MOSTRAR_AGOTADOS && !_manifestCargado && _sbAgotados.some(a => !getImagenesDrive(a.categoria, a.nombre).length)) await cargarImagenes();
    if (MOSTRAR_AGOTADOS) _sbAgotados.forEach(a => {
      const cat = CATEGORY_ALIASES[a.categoria] || a.categoria;
      if (yaEsta.has(cat + "|" + a.nombre) || !hojasCargables.includes(a.categoria)) return;
      PRODUCTOS.push({ nombre: a.nombre, descripcion: a.descripcion, precio: 0, precioOriginal: null, badge: null, destacado: false,
        imagen: getImagenDrive(a.categoria, a.nombre), imagenes: getImagenesDrive(a.categoria, a.nombre), categoria: cat, subcategoria: a.subcategoria,
        disponible: false, agotado: true, ultimoPrecio: _sbUltimoPrecio[a.categoria + "|" + a.nombre] || null,
        tieneVariantes: false, variantes: [], colores: [], talles: [], orden: _sbOrden[a.categoria + "|" + a.nombre], id: id++ });
    });

    // 4. Categorías: las que tienen productos + las externas del Sheet
    const catsConProductos = [...new Set(PRODUCTOS.map(p => p.categoria))];
    const catsExternas     = hojas.filter(h => Object.keys(CATS_EXTERNAS).includes(h.toLowerCase().trim()));
    CATEGORIAS = ["Todos", ...catsConProductos, ...catsExternas];

    CATALOGO_ERROR = false;
    ocultarCargando();
    return PRODUCTOS;
  } catch (e) {
    console.error("Error cargando productos:", e);
    CATALOGO_ERROR = true;
    ocultarCargando();
    mostrarError();
    return [];
  }
}

// ---------------------------------------------------------------------------
//  UI helpers
// ---------------------------------------------------------------------------

function mostrarCargando() {
  document.querySelectorAll("#featured-products, #products-container").forEach(el => {
    // Siluetas con la forma de las tarjetas (no "Cargando...")
    el.setAttribute("aria-busy", "true");
    el.innerHTML = '<div class="sk-card" aria-hidden="true"><div class="sk-card-img"></div><div class="sk-card-l1"></div><div class="sk-card-l2"></div><div class="sk-card-l3"></div></div>'
      .repeat(el.id === "featured-products" ? 4 : 8);
  });
}

function ocultarCargando() {
  document.querySelectorAll("#featured-products, #products-container").forEach(el => el.removeAttribute("aria-busy"));
}

function mostrarError() {
  document.querySelectorAll("#featured-products, #products-container").forEach(el => {
    el.innerHTML = `
      <div role="alert" style="grid-column:1/-1; text-align:center; padding:60px 0; color:var(--gray-light);">
        <i class="fa-solid fa-wifi" style="font-size:2rem; color:var(--red);"></i>
        <p style="margin-top:16px; font-weight:600; color:var(--white);">No pudimos cargar los productos</p>
        <p style="margin-top:6px; font-size:0.88rem;">Revisá tu conexión y recargá la página, o consultanos directamente por WhatsApp.</p>
        <div style="display:flex; gap:10px; justify-content:center; margin-top:20px; flex-wrap:wrap;">
          <button onclick="window.location.reload()" style="background:var(--red);color:#fff;border:none;padding:10px 20px;border-radius:50px;font-weight:700;cursor:pointer;font-size:0.88rem;">Reintentar</button>
          <a href="https://wa.me/5491149457266" target="_blank" style="background:var(--green-wa);color:#fff;padding:10px 20px;border-radius:50px;font-weight:700;font-size:0.88rem;text-decoration:none;">Consultar por WhatsApp</a>
        </div>
      </div>`;
  });
}
