#!/usr/bin/env python3
"""
Genera páginas estáticas para SEO con el MISMO catálogo que ve la tienda (Supabase, clave pública):
  /<categoria>/index.html     una página por categoría principal (CATEGORIAS)
  /producto/<slug>/index.html una página por producto con stock (igual que js/sheets.js)
  /guias/...                  guías de compra (tools/guias_seo.py)
  /sitemap.xml                solo páginas activas, con la fecha real del último cambio de cada una
  tools/slugs-historicos.json cada ficha publicada alguna vez → a dónde redirigir si ya no está
  img/min/productos/...       miniaturas WebP de las fotos (tools/miniaturas.py)

Criterio de publicación (el de js/sheets.js): categoría visible, al menos una variante con stock y
precio > 0. Si Supabase falla o trae menos de 100 productos, corta sin pisar nada.
No inventa precios, reseñas ni puntajes.

Uso:  python tools/generar_seo.py             (desde la raíz del repo)
      python tools/generar_seo.py --offline   (usa tools/.cache_supabase.json)
      python tools/generar_seo.py --sembrar   (además suma al historial las fichas viejas del repo y de git)
"""
import hashlib, html, json, os, re, shutil, subprocess, sys, time, unicodedata, urllib.parse, urllib.request
from datetime import date
from guias_seo import GUIAS, ESTILOS_GUIAS, guias_de, guias_de_categoria, aviso_guias
from miniaturas import url_miniatura, generar as generar_miniaturas

RAIZ = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SITIO = "https://virtualshopbaires.com.ar"
MARCA = "Virtual Shop Baires"
WA_NUMERO = "5491149457266"
# Garantías de compra (mismos datos que faq.html y que BENEFICIOS_HTML en js/productos.js).
# Ley 24.240: 6 meses de garantía legal y 10 días corridos para arrepentirse (devolución sin costo).
BENEFICIOS = """<ul class="beneficios" aria-label="Envío, pagos y garantía">
        <li><i class="fa-solid fa-truck-fast" aria-hidden="true"></i><span><b>Envío a todo el país</b>AMBA en 24 a 48 h hábiles · Interior en 3 a 7 días hábiles{{COSTO_ENVIO}}</span></li>
        <li><i class="fa-solid fa-credit-card" aria-hidden="true"></i><span><b>Pagá como prefieras</b>Mercado Pago con tarjeta o en cuotas · Precio de contado por transferencia o efectivo</span></li>
        <li><i class="fa-solid fa-rotate-left" aria-hidden="true"></i><span><b>Garantía y devoluciones</b>6 meses de garantía · 10 días para arrepentirte</span></li>
        <li><i class="fa-brands fa-whatsapp" aria-hidden="true"></i><span><b>Te asesoramos por WhatsApp</b>Antes y después de tu compra</span></li>
      </ul>"""
# ─── costo de envío: sale del checkout (única fuente), nunca se escribe a mano ───
def zonas_envio():
    """[(id, nombre, precio)] de ZONAS_ENVIO en checkout.html: lo mismo que se cobra al pagar."""
    try:
        co = open(os.path.join(RAIZ, "checkout.html"), encoding="utf-8").read()
    except OSError:
        return []
    return [(i, n, int(p)) for i, n, p in re.findall(r'\{\s*id:\s*"(\w+)",\s*nombre:\s*"([^"]+)",\s*precio:\s*(\d+)', co)]

def costo_envio_html():
    """Renglón de costos para la ficha. Sin zonas leídas no se muestra nada (no se inventa)."""
    z = zonas_envio()
    if not z:
        return ""
    partes = " · ".join(f"{'CABA' if i == 'capital' else n} {precio_txt(p)}" for i, n, p in z)
    return (f'<em class="ben-costo">Costo: {partes} · Interior por Vía Cargo, lo cotizamos por WhatsApp · '
            f'Retiro en Versalles gratis. <a href="faq.html#envios">Ver zonas</a></em>')

GARANTIA_LEGAL = "6 meses de garantía legal por fallas de fabricación (o la del fabricante si es mayor)"
HOY = date.today().isoformat()
CACHE = os.path.join(RAIZ, "tools", ".cache_supabase.json")
HISTORIAL = os.path.join(RAIZ, "tools", "slugs-historicos.json")
MARCADOR = "<!-- generado por tools/generar_seo.py: no editar a mano -->"

SUPABASE_URL = "https://dtsixnqwwrbwybulpuxo.supabase.co"
SUPABASE_PUB = "sb_publishable_nGmdSmwKGuiF5LG9fbA8dw_auHYFgCM"   # clave pública (la misma de js/sheets.js)
SB_PRODUCTOS = ("categoria,nombre,descripcion,imagenes,orden,"
                "variantes(color,talle,precio,precio_descuento,stock,imagen_url,imagenes,orden)")

CATS_EXTERNAS = {"herramientas"}
ALIAS_CAT = {"Jardin, Caza y Pesca": "Camping"}

# Categorías con página propia: pestaña → textos (palabra clave principal aprobada)
CATEGORIAS = [
    {"tab": "Autos a escala", "slug": "autos-a-escala", "corto": "Autos a escala",
     "h1": "Autos a escala 1:64",
     "title": "Autos a escala 1:64 de colección | Virtual Shop Baires",
     "desc": "Autos a escala 1:64 de metal para coleccionar: Maisto, Bburago, clásicos, deportivos, camionetas y motos. Precio de importador y envío a todo el país.",
     "intro": "Autos a escala 1:64 de metal para coleccionar: modelos Maisto y Bburago, autos clásicos, deportivos, camionetas, bomberos y motos a escala. Precio de importador directo y envío a todo el país.",
     "h2": "Autos de colección Maisto y Bburago"},
    {"tab": "Inflables", "slug": "inflables", "corto": "Inflables",
     "h1": "Inflables para pileta",
     "title": "Inflables para pileta Bestway e Intex | Virtual Shop Baires",
     "desc": "Inflables para pileta Bestway e Intex: colchonetas, flotadores, botes, aros de básquet y juegos para el agua. Comprá online con envío a todo el país.",
     "intro": "Inflables para pileta Bestway e Intex: colchonetas, flotadores, botes inflables, aros de básquet y juegos para el agua, para chicos y grandes. Comprá online con envío a todo el país.",
     "h2": "Colchonetas, flotadores y botes inflables"},
    {"tab": "Juguetes", "slug": "juguetes", "corto": "Juguetes",
     "h1": "Juguetes importados",
     "title": "Juguetes importados | Virtual Shop Baires",
     "desc": "Juguetes importados para todas las edades: bloques Sluban, Playmobil, autos a control remoto y muñecas. Precio de importador y envío a todo el país.",
     "intro": "Juguetes importados para todas las edades: bloques para armar Sluban, figuras Playmobil, autos a control remoto, muñecas y más. Comprá online con precio de importador directo y envío a todo el país.",
     "h2": "Bloques, Playmobil y autos a control remoto"},
    {"tab": "Fitness y musculacion", "slug": "fitness", "corto": "Fitness",
     "h1": "Elementos de gimnasio para casa",
     "title": "Elementos de gimnasio para casa | Virtual Shop Baires",
     "desc": "Elementos de gimnasio para casa: mancuernas recubiertas, bandas elásticas, ruedas abdominales y ejercitadores. Comprá online con envío a todo el país.",
     "intro": "Elementos de gimnasio para entrenar en casa: mancuernas recubiertas, bandas elásticas, ruedas abdominales, ejercitadores de mano y accesorios de musculación. Envío a todo el país.",
     "h2": "Mancuernas, bandas elásticas y accesorios de musculación"},
    {"tab": "Camping", "slug": "camping", "corto": "Camping",
     "h1": "Artículos de camping",
     "title": "Artículos de camping | Virtual Shop Baires",
     "desc": "Artículos de camping y aire libre: carpas, gazebos 3x3 y repuestos, sillas plegables, faroles LED e infladores. Comprá online con envío a todo el país.",
     "intro": "Artículos de camping y aire libre: carpas, gazebos 3x3 y repuestos, sillas plegables, faroles LED e infladores. Equipate para tu próxima salida con envío a todo el país.",
     "h2": "Carpas, gazebos y sillas de camping"},
    {"tab": "Playa", "slug": "playa", "corto": "Playa",
     "h1": "Reposeras y sombrillas de playa",
     "title": "Reposeras y sombrillas de playa | Virtual Shop Baires",
     "desc": "Reposeras y sombrillas de playa: reposeras plegables, camastros, sombrillas con soporte para arena y bases de contrapeso. Envío a todo el país.",
     "intro": "Reposeras y sombrillas de playa para el verano: reposeras plegables, camastros, sombrillas reclinables con soporte para arena y bases de contrapeso. Comprá online con envío a todo el país.",
     "h2": "Reposeras plegables, camastros y sombrillas"},
    {"tab": "Muebles para el hogar", "slug": "muebles", "corto": "Muebles",
     "h1": "Mesas ratonas nórdicas y muebles para el hogar",
     "title": "Mesa ratona nórdica y muebles | Virtual Shop Baires",
     "desc": "Mesa ratona nórdica, mesas nido y muebles de living minimalista, más sombrillas para el jardín. Comprá con precio de importador y envío a todo el país.",
     "intro": "Mesa ratona nórdica, mesas nido y muebles de living de estilo minimalista para renovar tu casa, además de sombrillas para jardín y pileta. Precio de importador directo y envío a todo el país.",
     "h2": "Mesas ratonas, mesas nido y living minimalista"},
    {"tab": "Bazar, baño y cocina", "slug": "bazar-bano-y-cocina", "corto": "Bazar, baño y cocina",
     "h1": "Accesorios de baño y cocina",
     "title": "Accesorios de baño y cocina | Virtual Shop Baires",
     "desc": "Accesorios de baño y cocina: organizadores, percheros de pared, toalleros, escobillas y afiladores de cuchillos. Comprá online con envío a todo el país.",
     "intro": "Accesorios de baño y cocina para ordenar tu casa: organizadores, percheros de pared, toalleros, escobillas, afiladores de cuchillos y decoración. Envío a todo el país.",
     "h2": "Organizadores, percheros y accesorios de bazar"},
    {"tab": "Mascotas", "slug": "mascotas", "corto": "Mascotas",
     "h1": "Comederos y accesorios para perros y gatos",
     "title": "Accesorios para perros y gatos | Virtual Shop Baires",
     "desc": "Comederos y accesorios para perros y gatos: comederos de acero inoxidable, correas, cadenas y corta uñas. Comprá online con envío a todo el país.",
     "intro": "Comederos y accesorios para perros y gatos: comederos y bebederos de acero inoxidable antideslizantes, correas, cadenas y corta uñas. Comprá online con envío a todo el país.",
     "h2": "Comederos de acero inoxidable, correas y cuidado"},
    {"tab": "Pilates y Yoga", "slug": "pilates-y-yoga", "corto": "Pilates y Yoga",
     "h1": "Mat de yoga y pilates",
     "title": "Mat de yoga y pilates | Virtual Shop Baires",
     "desc": "Mat de yoga y colchonetas de pilates en TPE y neoprene, bandas de látex y almohadillas protectoras. Comprá online con envío a todo el país.",
     "intro": "Mat de yoga y colchonetas de pilates en TPE y neoprene, bandas de látex y almohadillas protectoras para practicar en casa. Comprá online con envío a todo el país.",
     "h2": "Colchonetas, bandas de látex y accesorios"},
]
CAT_POR_TAB = {c["tab"]: c for c in CATEGORIAS}

# Marcas detectadas solo si el nombre del producto las menciona (nunca se inventan)
MARCAS = ["Maisto", "Bburago", "Burago", "Bestway", "Intex", "Sluban", "Playmobil", "Lego", "Hot Wheels",
          "Samsonite", "Klimber", "Roots", "Oneskate"]


# ─── utilidades ──────────────────────────────────────────────────────────────
def norm(s):
    s = unicodedata.normalize("NFD", str(s).lower())
    s = "".join(c for c in s if unicodedata.category(c) != "Mn")
    s = re.sub(r"[^a-z0-9\s]", "", s)
    return re.sub(r"\s+", " ", s).strip()

def slugify(s, largo=70):
    s = re.sub(r"\s+", "-", norm(s))
    s = re.sub(r"-+", "-", s).strip("-")
    if len(s) > largo:
        s = s[:largo].rsplit("-", 1)[0]
    return s or "producto"

def esc(s):
    return html.escape(str(s or ""), quote=True)

def num(v):
    if v is None or v == "":
        return None
    if isinstance(v, (int, float)):
        return float(v)
    s = re.sub(r"[^\d.,]", "", str(v))
    if "," in s:
        s = s.replace(".", "").replace(",", ".")
    elif re.fullmatch(r"\d{1,3}(\.\d{3})+", s):
        s = s.replace(".", "")
    try:
        return float(s)
    except ValueError:
        return None

def precio_txt(n):
    entero = int(round(n))
    return "$" + f"{entero:,}".replace(",", ".")

RECARGO_MP_PCT = 10

def precio_mp(n):
    """El precio del CRM es el de contado; con Mercado Pago es +10 %, redondeado al peso hacia arriba
    (misma fórmula que js/cart.js, checkout.html, api/feed.js y _precioMP en crm/Codigo.gs)."""
    c = int(round((n or 0) * 100))
    return -(-c * (100 + RECARGO_MP_PCT) // 10000) if c > 0 else 0

def precio_transferencia_txt(n):
    """Precio de contado (transferencia o efectivo): el que se carga en el CRM."""
    return precio_txt(n)

def recortar(s, maximo):
    s = re.sub(r"\s+", " ", str(s)).strip()
    if len(s) <= maximo:
        return s
    corte = s[:maximo + 1].rsplit(" ", 1)[0].rstrip(",;:-·|")
    return corte

def dentro(s, minimo, maximo):
    return minimo <= len(s) <= maximo


def nombre_visible(s):
    """Igual que nombreVisible() de la tienda: sin las notas internas entre corchetes."""
    return re.sub(r"\s{2,}", " ", re.sub(r"\s*\[[^\]]*\]\s*", " ", str(s or ""))).strip()

def h(s):
    return hashlib.sha1(s.encode("utf-8")).hexdigest()[:12]


# ─── garantía (Ley 24.240) ───────────────────────────────────────────────────
_GARANTIA_MAL = re.compile(r"sin garant|\b1 mes\b|\bun mes\b|\b30 d[ií]as\b|no la brinda la tienda|"
                           r"no da garant|no tiene garant", re.I)

def corregir_garantia(texto):
    """Las líneas «Garantía: sin garantía / 1 mes / 30 días…» contradicen la garantía legal de 6 meses."""
    lineas = str(texto or "").split("\n")
    for i, l in enumerate(lineas):
        m = re.match(r"(\s*Garant[ií]a\s*:\s*)(.*)$", l, re.I)
        if m and _GARANTIA_MAL.search(m.group(2)):
            lineas[i] = m.group(1) + GARANTIA_LEGAL + "."
    return re.sub(r"\b(1|un) mes de garant[ií]a\b", GARANTIA_LEGAL, "\n".join(lineas), flags=re.I)


# ─── datos (Supabase: lo mismo que ve la tienda) ─────────────────────────────
def _sb(ruta):
    req = urllib.request.Request(f"{SUPABASE_URL}/rest/v1/{ruta}",
                                 headers={"apikey": SUPABASE_PUB, "User-Agent": "vsb-generador-seo"})
    return json.loads(urllib.request.urlopen(req, timeout=60).read().decode("utf-8"))

def leer_supabase(offline):
    if offline:
        return json.load(open(CACHE, encoding="utf-8"))
    try:
        cats = _sb("categorias?select=nombre&visible=eq.true&order=orden")
        time.sleep(2)                      # máximo una consulta cada 2 s contra producción
        prods = _sb("productos?select=" + SB_PRODUCTOS + "&order=orden")
    except Exception as e:
        sys.exit(f"Supabase no respondió ({e}): no se reemplazan las páginas")
    if not isinstance(cats, list) or not isinstance(prods, list):
        sys.exit("Supabase devolvió algo inesperado: no se reemplazan las páginas")
    datos = {"categorias": [c["nombre"] for c in cats if c.get("nombre")], "productos": prods}
    json.dump(datos, open(CACHE, "w", encoding="utf-8"), ensure_ascii=False)
    return datos

def productos_de(datos, manifest):
    """Replica cargarProductos/fetchHoja de js/sheets.js. Devuelve (publicables, agotados)."""
    visibles = [c for c in datos["categorias"] if c.lower().strip() not in CATS_EXTERNAS]
    publicables, agotados = [], []
    for f in datos["productos"]:
        tab = f.get("categoria")
        nombre = str(f.get("nombre") or "").strip()
        if tab not in visibles or not nombre or nombre.lower() == tab.lower():
            continue
        variantes = []
        for v in sorted(f.get("variantes") or [], key=lambda x: x.get("orden") or 0):
            if v.get("stock") is False:              # la tienda no muestra variantes sin stock
                continue
            base, desc = num(v.get("precio")) or 0, num(v.get("precio_descuento"))
            precio = desc if (desc is not None and desc > 0) else base
            if not precio or precio <= 0:
                continue
            fotos_v = [x for x in (v.get("imagenes") or []) if isinstance(x, str)]
            variantes.append({"color": str(v.get("color") or "").strip(), "talle": str(v.get("talle") or "").strip(),
                              "precio": precio, "precio_original": base if (desc and desc > 0 and base > desc) else None,
                              "stock": True, "imagen": (fotos_v[0] if fotos_v else str(v.get("imagen_url") or "").strip()),
                              "imagenes": fotos_v})
        p = {"nombre": nombre, "categoria": ALIAS_CAT.get(tab, tab), "tab": tab,
             "descripcion": corregir_garantia(str(f.get("descripcion") or "").strip()), "variantes": variantes}
        if not variantes:                             # sin nada para comprar: no se publica
            agotados.append(p)
            continue
        precios = [v["precio"] for v in variantes]
        p["precio_min"], p["precio_max"] = min(precios), max(precios)
        p["orden"] = f.get("orden") if isinstance(f.get("orden"), (int, float)) and not isinstance(f.get("orden"), bool) else None
        galeria = [x for x in (f.get("imagenes") or []) if isinstance(x, str)]
        if not galeria:                               # respaldo: el manifest viejo (igual que la tienda)
            cat_man = next((manifest[k] for k in manifest if norm(k) == norm(tab)), {})
            clave = next((k for k in cat_man if norm(k) == norm(nombre)), None)
            val = cat_man.get(clave) if clave else None
            galeria = val if isinstance(val, list) else ([val] if val else [])
        imgs = list(galeria) + [x["imagen"] for x in variantes if x["imagen"]]
        # El encuadre del CRM ("#vsb=...") es solo para la tienda: Google recibe la foto sin eso
        p["imagenes"] = list(dict.fromkeys(i.split("#")[0] for i in imgs if i.startswith("http")))
        p["marca"] = next((m for m in MARCAS if re.search(r"\b" + re.escape(m) + r"\b", nombre, re.I)), None)
        if p["marca"] == "Burago":
            p["marca"] = "Bburago"
        publicables.append(p)
    return publicables, agotados


def escribir_manifest_min(datos, manifest):
    """images-manifest-min.json: solo las fotos del manifest viejo de los productos que todavía no tienen
    galería en Supabase. La tienda baja esto (unos KB) en vez del manifest completo (~230 KB)."""
    visibles = set(datos["categorias"])
    out, n = {}, 0
    for f in datos["productos"]:
        # solo los que la tienda muestra (con alguna variante con stock); los agotados usan el completo si hace falta
        if f.get("categoria") not in visibles or f.get("imagenes") or not any(v.get("stock") for v in f.get("variantes") or []):
            continue
        tab, nombre = f["categoria"], str(f.get("nombre") or "").strip()
        k_cat = next((k for k in manifest if norm(k) == norm(tab)), None)
        if not k_cat:
            continue
        k = next((k for k in manifest[k_cat] if norm(k) == norm(nombre)), None)
        if k:
            out.setdefault(k_cat, {})[k] = manifest[k_cat][k]
            n += 1
    with open(os.path.join(RAIZ, "images-manifest-min.json"), "w", encoding="utf-8", newline="\n") as fh:
        json.dump(out, fh, ensure_ascii=False, separators=(",", ":"))
    print(f"  images-manifest-min.json: {n} productos sin galería en Supabase")


# ─── historial de slugs (para redirigir con 301 las fichas que ya no están) ──
def leer_historial():
    try:
        return json.load(open(HISTORIAL, encoding="utf-8")).get("slugs", {})
    except (FileNotFoundError, ValueError):
        return {}

def _ld_de_pagina(txt):
    """Producto y migas del JSON-LD de una ficha generada (vieja o nueva)."""
    for bloque in re.findall(r'<script type="application/ld\+json">([\s\S]*?)</script>', txt):
        try:
            j = json.loads(bloque.replace("<\\/", "</"))
        except ValueError:
            continue
        graph = j.get("@graph", [j])
        prod = next((g for g in graph if g.get("@type") == "Product"), None)
        migas = next((g for g in graph if g.get("@type") == "BreadcrumbList"), None)
        if prod:
            return prod, migas
    return None, None

def _entrada_de_pagina(txt):
    prod, migas = _ld_de_pagina(txt)
    if not prod:
        # página vieja de «producto renombrado»: solo se sabe a qué ficha mandaba
        m = re.search(r'http-equiv="refresh" content="0; url=' + re.escape(SITIO) + r'/producto/([^/"]+)/', txt)
        return {"nombre": "", "tab": "", "categoria": "", "redirige_a": m.group(1)} if m else None
    cat = ""
    try:
        url2 = migas["itemListElement"][1]["item"]
        m = re.match(re.escape(SITIO) + r"/([a-z0-9-]+)/$", url2)
        cat = m.group(1) if m else ""
    except (TypeError, KeyError, IndexError):
        pass
    tab = next((c["tab"] for c in CATEGORIAS if c["slug"] == cat), prod.get("category") or "")
    return {"nombre": prod.get("name", ""), "tab": tab, "categoria": cat}

def sembrar_historial(hist):
    """Fichas reales que hay hoy en producto/ y las que alguna vez estuvieron en el sitemap (git)."""
    dir_prod = os.path.join(RAIZ, "producto")
    n0 = len(hist)
    if os.path.isdir(dir_prod):
        for slug in os.listdir(dir_prod):
            f = os.path.join(dir_prod, slug, "index.html")
            if slug in hist or not os.path.exists(f):
                continue
            e = _entrada_de_pagina(open(f, encoding="utf-8").read())
            if e:
                hist[slug] = e
    try:
        git = lambda *a: subprocess.run(["git", "-C", RAIZ, *a], capture_output=True, text=True,
                                        encoding="utf-8", check=True).stdout
        vistos = set(re.findall(r"^producto/([^/]+)/index\.html$", git("ls-tree", "-r", "--name-only", "HEAD", "producto/"), re.M))
        for c in git("log", "--format=%h", "--", "sitemap.xml").split():
            vistos.update(re.findall(r"/producto/([^/<]+)/", git("show", f"{c}:sitemap.xml")))
        for slug in sorted(vistos):
            if hist.get(slug, {}).get("nombre"):
                continue
            ruta = f"producto/{slug}/index.html"
            e = None
            # de la versión más nueva a la más vieja: a dónde redirigía y cómo se llamaba cuando era ficha real
            for c in git("log", "--diff-filter=AM", "--format=%h", "--", ruta).split()[:8]:
                x = _entrada_de_pagina(git("show", f"{c}:{ruta}"))
                if not x:
                    continue
                if e is None:
                    e = x
                if x.get("nombre"):
                    e.update({k: x[k] for k in ("nombre", "tab", "categoria")})
                    break
            hist[slug] = e or hist.get(slug) or {"nombre": "", "tab": "", "categoria": ""}
    except Exception as e:
        print(f"  aviso: no se pudo leer el historial de git ({e})", file=sys.stderr)
    print(f"  historial sembrado: {len(hist) - n0} fichas viejas recuperadas")

def destino_categoria(tab, cat_slug, cats_activas):
    if cat_slug and cat_slug in cats_activas:
        return f"/{cat_slug}/"
    c = CAT_POR_TAB.get(tab)
    if c and c["slug"] in cats_activas:
        return f"/{c['slug']}/"
    return "/productos.html"

def guardar_historial(hist, productos, agotados, cats_activas):
    activos = {p["slug"]: p for p in productos}
    for p in productos:
        cat = CAT_POR_TAB.get(p["tab"])
        hist[p["slug"]] = {"nombre": p["nombre"], "tab": p["tab"], "categoria": cat["slug"] if cat else ""}
    for p in agotados:                       # sin stock hoy: su dirección queda registrada para cuando se pida
        s = slugify(p["nombre"])
        if s not in hist and s not in activos:
            cat = CAT_POR_TAB.get(p["tab"])
            hist[s] = {"nombre": p["nombre"], "tab": p["tab"], "categoria": cat["slug"] if cat else ""}
    # Productos renombrados: la dirección vieja va a la ficha nueva (o a su categoría si hoy no está)
    ren_f = os.path.join(RAIZ, "tools", "renombres.json")
    ren = json.load(open(ren_f, encoding="utf-8")) if os.path.exists(ren_f) else {}
    por_nombre = {norm(p["nombre"]): p for p in productos}
    hist_por_nombre = {norm(e.get("nombre", "")): e for e in hist.values() if e.get("nombre")}
    renombrados = {}
    for viejo, nuevo in ren.items():
        s = slugify(viejo)
        if s in activos:
            continue
        n, k = nuevo, 0
        while norm(n) not in por_nombre and n in ren and k < 10:     # renombrado más de una vez
            n, k = ren[n], k + 1
        p = por_nombre.get(norm(n))
        e = hist.get(s) or {"nombre": viejo, "tab": "", "categoria": ""}
        if p:
            renombrados[s] = f"/producto/{p['slug']}/"
            cat = CAT_POR_TAB.get(p["tab"])
            e.update({"tab": p["tab"], "categoria": cat["slug"] if cat else ""})
        else:
            otro = hist_por_nombre.get(norm(n))
            if otro and not e.get("categoria"):
                e.update({"tab": otro.get("tab", ""), "categoria": otro.get("categoria", "")})
        e["renombrado_a"] = n
        hist[s] = e
    for s, e in hist.items():
        if s in activos:
            e["destino"] = f"/producto/{s}/"
        elif s in renombrados:
            e["destino"] = renombrados[s]
        elif e.get("redirige_a"):
            x, k = e["redirige_a"], 0
            while x not in activos and hist.get(x, {}).get("redirige_a") and k < 10:
                x, k = hist[x]["redirige_a"], k + 1
            if x in activos:
                e["destino"] = f"/producto/{x}/"
            else:
                otro = hist.get(x, {})
                e["destino"] = destino_categoria(e.get("tab") or otro.get("tab", ""),
                                                 e.get("categoria") or otro.get("categoria", ""), cats_activas)
        else:
            e["destino"] = destino_categoria(e.get("tab", ""), e.get("categoria", ""), cats_activas)
        e["activo"] = s in activos
    salida = {
        "_formato": ("slug de /producto/<slug>/ → datos. activo=true: la ficha existe (la sirve el archivo). "
                     "activo=false: ya no está; responder 301 a 'destino' (ficha nueva si se renombró, si no su "
                     "categoría o /productos.html). Lo actualiza tools/generar_seo.py en cada corrida; nunca se borran slugs."),
        "actualizado": HOY,
        "slugs": dict(sorted(hist.items())),
    }
    with open(HISTORIAL, "w", encoding="utf-8", newline="\n") as fh:
        json.dump(salida, fh, ensure_ascii=False, indent=1)
        fh.write("\n")
    return sum(1 for e in hist.values() if not e["activo"])


# ─── plantilla ───────────────────────────────────────────────────────────────
def plantilla():
    src = open(os.path.join(RAIZ, "productos.html"), encoding="utf-8").read()
    head = src[:src.index("<div class=\"page-hero\"")]
    footer = src[src.index("<footer>"):]
    # sacar los scripts propios del catálogo (filtros) y dejar solo los compartidos
    footer = re.sub(r"<script>\s*let selectedCat[\s\S]*?</script>\s*", "", footer, count=1)
    head = head.replace('class="active"', "")
    # los datos estructurados del catálogo no corresponden a estas páginas: cada una lleva los suyos
    head = re.sub(r'\s*<script type="application/ld\+json">[\s\S]*?</script>', "", head)
    head = re.sub(r"<title>[\s\S]*?</title>", "<title>{{TITLE}}</title>", head, count=1)
    head = re.sub(r'<meta\s+name="description"[^>]*>', '<meta name="description" content="{{DESC}}" />', head, count=1)
    head = re.sub(r'<meta\s+property="og:title"[^>]*>', '<meta property="og:title" content="{{TITLE}}" />', head, count=1)
    head = re.sub(r'<meta\s+property="og:description"[^>]*>', '<meta property="og:description" content="{{DESC}}" />', head, count=1)
    head = re.sub(r'<meta\s+property="og:image"[^>]*>', '<meta property="og:image" content="{{IMG}}" />', head, count=1)
    head = re.sub(r'<meta\s+property="og:url"[^>]*>', '<meta property="og:url" content="{{URL}}" />', head, count=1)
    head = re.sub(r'<meta\s+property="og:type"[^>]*>', '<meta property="og:type" content="{{OGTYPE}}" />', head, count=1)
    head = re.sub(r'<link\s+rel="canonical"[^>]*>', '<link rel="canonical" href="{{URL}}" />', head, count=1)
    # todas las rutas relativas se resuelven desde la raíz del sitio
    head = head.replace('<meta charset="UTF-8" />', '<meta charset="UTF-8" />\n  <base href="/" />', 1)
    head = head.replace("</head>", "{{LDJSON}}\n" + ESTILOS + "\n" + ESTILOS_GUIAS + "\n</head>", 1)
    return head, footer

ESTILOS = """<style>
  .seo-wrap { padding: 28px 0 56px; }
  .seo-crumbs { font-size: .8rem; color: var(--gray); margin-bottom: 14px; display: flex; flex-wrap: wrap; gap: 6px; }
  .seo-crumbs a { color: var(--gray); text-decoration: none; }
  .seo-crumbs a:hover { color: var(--red); }
  .seo-h1 { font-size: clamp(1.4rem, 3vw, 2rem); font-weight: 900; line-height: 1.15; margin: 0 0 10px; text-wrap: balance; }
  .seo-intro { color: var(--gray-light); max-width: 70ch; margin: 0 0 26px; line-height: 1.6; }
  .seo-h2 { font-size: 1.15rem; font-weight: 800; margin: 34px 0 14px; }
  .seo-grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(170px, 1fr)); gap: 14px; }
  .seo-card { background: var(--black-3, #fff); border-radius: 14px; overflow: hidden; text-decoration: none; color: inherit;
              box-shadow: 0 2px 12px rgba(0,0,0,.06); display: flex; flex-direction: column; transition: transform .18s ease, box-shadow .18s ease; }
  .seo-card:hover { transform: translateY(-2px); box-shadow: 0 8px 22px rgba(0,0,0,.10); }
  .seo-card img { width: 100%; aspect-ratio: 4 / 5; object-fit: cover; object-position: center; display: block; background: #eef1f5; }
  .seo-card span { padding: 10px 12px 0; font-size: .82rem; line-height: 1.35; flex: 1; }
  .seo-card b { padding: 6px 12px 12px; color: var(--red); font-size: 1rem; }
  /* Ficha: mismo orden y mismas clases que la ventana de producto de la tienda */
  .pdp { display: grid; grid-template-columns: minmax(0, 1fr) minmax(0, 1fr); gap: 32px; align-items: start; }
  .pdp-galeria { position: sticky; top: 90px; }
  .pdp-img { position: relative; aspect-ratio: 4 / 5; background: #eef1f5; border-radius: 16px; overflow: hidden; box-shadow: 0 2px 14px rgba(0,0,0,.06); }
  /* Sin franjas blancas: la misma foto desenfocada rellena los costados */
  .pdp-img::before { content: ""; position: absolute; inset: 0; background: var(--fondo) center / cover no-repeat;
    filter: blur(26px) saturate(1.1); transform: scale(1.2); opacity: .85; }
  .pdp-img img { position: relative; width: 100%; height: 100%; object-fit: contain; display: block; }
  .pdp-thumbs { display: flex; gap: 8px; margin-top: 10px; overflow-x: auto; padding-bottom: 2px; }
  .pdp-thumbs button { flex: none; padding: 0; border: 1px solid rgba(0,0,0,.08); border-radius: 10px; background: #eef1f5; cursor: pointer; overflow: hidden; }
  .pdp-thumbs button[aria-current="true"] { border-color: var(--red, #CC1212); box-shadow: 0 0 0 1px var(--red, #CC1212); }
  .pdp-thumbs button:focus-visible { outline: 2px solid var(--red, #CC1212); outline-offset: 2px; }
  .pdp-thumbs img { width: 64px; height: 64px; object-fit: cover; display: block; }
  .pdp .modal-info { padding: 0; overflow: visible; flex: none; }
  .pdp .category { font-size: .75rem; color: var(--ink-3, #6b7280); font-weight: 600; text-transform: uppercase; letter-spacing: .06em; margin-bottom: 6px; }
  .pdp .category a { color: inherit; text-decoration: none; }
  .pdp .category a:hover { color: var(--red, #CC1212); }
  .pdp .modal-nombre { margin: 0; font-size: clamp(1.3rem, 2.6vw, 1.7rem); }
  .pdp .price-main { color: var(--ink, #111); font-variant-numeric: tabular-nums; }
  .pdp .variant-options { max-height: 340px; overflow-y: auto; }
  .pdp .variant-btn { min-height: 40px; padding: 7px 12px; font-size: .85rem; text-align: left; }
  .pdp .variant-btn:disabled { opacity: .45; cursor: not-allowed; text-decoration: line-through; }
  .pdp-segura { margin: 0; font-size: .82rem; color: var(--gray, #6b7280); display: flex; align-items: center; gap: 6px; }
  .pdp-segura i { color: #1a7f37; }
  .pdp-desc-tit { font-size: 1rem; font-weight: 800; margin: 14px 0 0; color: var(--ink, #111); }
  .pdp .modal-desc { white-space: normal; }
  .pdp .modal-actions .btn-avisame { display: inline-flex; align-items: center; justify-content: center; gap: 8px; text-decoration: none; }
  .beneficios { list-style: none; margin: 18px 0 0; padding: 14px 0 0; border-top: 1px solid rgba(0,0,0,.08);
    display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 12px 16px; }
  .beneficios li { display: flex; gap: 10px; align-items: flex-start; font-size: .78rem; line-height: 1.35; color: var(--gray, #6b7280); }
  .beneficios i { flex: none; width: 30px; height: 30px; border-radius: 9px; display: grid; place-items: center;
    background: rgba(204,18,18,.08); color: var(--red, #CC1212); font-size: .85rem; }
  .beneficios b { display: block; color: #1A1A1A; font-size: .82rem; margin-bottom: 1px; }
  .ben-costo { display: block; font-style: normal; margin-top: 4px; color: #374151; }
  .ben-costo a { color: var(--red, #CC1212); font-weight: 700; white-space: nowrap; }
  @media (max-width: 520px) { .beneficios { grid-template-columns: 1fr; gap: 10px; } }
  .seo-ver-todo { display: inline-block; margin-top: 18px; color: var(--red); font-weight: 700; text-decoration: none; }
  @media (max-width: 760px) { .seo-wrap { padding-left: 16px; padding-right: 16px; } .pdp { grid-template-columns: 1fr; gap: 18px; }
    .pdp-galeria { position: static; } .pdp-img { aspect-ratio: auto; height: 42vh; min-height: 260px; }
    .pdp .variant-options { max-height: 300px; } .seo-grid { grid-template-columns: repeat(2, 1fr); gap: 10px; } }
  @media (prefers-reduced-motion: reduce) { .seo-card { transition: none; } .seo-card:hover { transform: none; } }
</style>"""

def pagina(head, footer, title, desc, url, img, ogtype, ldjson, cuerpo, script=""):
    assert len(title) <= 60, f"title largo ({len(title)}): {title}"
    h_ = (head.replace("{{TITLE}}", esc(title)).replace("{{DESC}}", esc(desc)).replace("{{URL}}", esc(url))
              .replace("{{IMG}}", esc(img)).replace("{{OGTYPE}}", ogtype)
              .replace("{{LDJSON}}", '<script type="application/ld+json">' +
                       json.dumps(ldjson, ensure_ascii=False).replace("</", "<\\/") + "</script>"))
    return MARCADOR + "\n" + h_ + cuerpo + "\n" + footer.replace("</body>", script + "\n</body>", 1)

def migas(items):
    return {"@type": "BreadcrumbList", "itemListElement": [
        {"@type": "ListItem", "position": i + 1, "name": n, "item": u} for i, (n, u) in enumerate(items)]}

def migas_html(items):
    partes = [f'<a href="{esc(u.replace(SITIO + "/", ""))}">{esc(n)}</a>' for n, u in items[:-1]]
    partes.append(f'<span aria-current="page">{esc(items[-1][0])}</span>')
    return '<nav class="seo-crumbs" aria-label="Migas de pan">' + ' <span aria-hidden="true">›</span> '.join(partes) + "</nav>"

def tarjeta(p, diferir=False):
    img = url_miniatura(p["imagenes"][0]) if p["imagenes"] else "logo.png"
    desde = "Desde " if p["precio_max"] > p["precio_min"] else ""
    attr = "data-src" if diferir else "src"   # diferir: la ficha la carga recién cuando terminó la foto principal
    return (f'<a class="seo-card" href="producto/{p["slug"]}/"><img {attr}="{esc(img)}" alt="{esc(nombre_visible(p["nombre"]))}" loading="lazy" decoding="async" width="300" height="375" />'
            f'<span>{esc(nombre_visible(p["nombre"]))}</span><b>{desde}{precio_txt(precio_mp(p["precio_min"]))}</b></a>')


# ─── destacados de la portada ────────────────────────────────────────────────
# La portada los dibuja con JavaScript; acá se dejan escritos en el HTML (con precio) para que se vean
# al instante y los lea Google. Misma regla que index.html: los 8 primeros del ranking («orden») con stock.
DEST_INI = "<!-- destacados:inicio (los escribe tools/generar_seo.py, no editar a mano) -->"
DEST_FIN = "<!-- destacados:fin -->"

def tarjeta_portada(p):
    nom = esc(nombre_visible(p["nombre"]))
    img = esc(url_miniatura(p["imagenes"][0])) if p["imagenes"] else "logo.png"
    desde = "Desde " if p["precio_max"] > p["precio_min"] else ""
    return (f'<a class="product-card pc-fija" href="producto/{p["slug"]}/">'
            f'<div class="product-img"><img src="{img}" alt="{nom}" loading="lazy" decoding="async" width="300" height="375" /></div>'
            f'<div class="product-info"><div class="product-info-top"><div class="category">{esc(p["categoria"])}</div><h3>{nom}</h3></div>'
            f'<div class="product-info-bottom"><div class="product-price"><span class="price-main">{desde}{precio_txt(precio_mp(p["precio_min"]))}</span></div>'
            f'<div class="precio-transfer"><span class="precio-mp-txt">con Mercado Pago</span> · <strong>{desde}{precio_transferencia_txt(p["precio_min"])}</strong> por transferencia o efectivo</div>'
            f'<div class="card-actions"><span class="btn-add">Ver producto</span></div></div></div></a>')

def escribir_destacados(productos):
    f = os.path.join(RAIZ, "index.html")
    txt = open(f, encoding="utf-8", newline="").read()
    top = sorted((p for p in productos if p.get("orden") is not None), key=lambda p: p["orden"])[:8]
    if DEST_INI not in txt or DEST_FIN not in txt or len(top) < 4:
        print("Destacados de la portada: no se tocan (faltan las marcas o hay menos de 4 con ranking)")
        return
    nl = "\r\n" if "\r\n" in txt else "\n"
    a, b = txt.index(DEST_INI) + len(DEST_INI), txt.index(DEST_FIN)
    nuevo = txt[:a] + nl + nl.join("      " + tarjeta_portada(p) for p in top) + nl + "      " + txt[b:]
    if nuevo != txt:
        with open(f, "w", encoding="utf-8", newline="") as fh:
            fh.write(nuevo)


# ─── ficha de producto ───────────────────────────────────────────────────────
_COLORES = re.compile(r"^(azul|rojo|roja|verde|negro|negra|blanco|blanca|gris|amarillo|amarilla|naranja|rosa|rosado|violeta|"
                      r"lila|celeste|marr[oó]n|beige|dorado|plateado|bord[oó]|turquesa|fucsia|multicolor(es)?|transparente|"
                      r"crema|natural|nude|coral|menta|[uú]nico|surtido|varios)\b", re.I)
_TALLES = re.compile(r"^(xxs|xs|s|m|l|xl|xxl|xxxl|\d{1,2}(/\d{1,2})?|l/m|m/l|s/m)$", re.I)

def etiquetas(p):
    """Texto de cada grupo de opciones. En autos a escala (y donde las «variantes de color» son modelos)
    se elige un modelo, no un color."""
    colores = [v["color"] for v in p["variantes"] if v["color"]]
    talles = [v["talle"] for v in p["variantes"] if v["talle"]]
    if p["tab"] == "Autos a escala" or any(re.match(r"modelo\b", c, re.I) for c in colores):
        e_color = "Elegí tu modelo"
    elif colores and all(_COLORES.match(c) for c in colores):
        e_color = "Elegí el color"
    else:
        e_color = "Elegí una opción"
    e_talle = "Elegí el talle" if talles and all(_TALLES.match(t.strip()) for t in talles) else "Elegí la medida"
    return {"color": e_color, "talle": e_talle}

def descripcion_html(texto):
    """Igual que descripcionHTML() de la tienda: «- » como lista, «Título:» resaltado, «Garantía:» aparte."""
    t = str(texto or "").strip()
    if not t:
        return ""
    if re.search(r"^- ", t, re.M) and "\n" in t:
        bloques = []
        for bloque in re.split(r"\n{2,}", t):
            out, items = "", []
            def cerrar():
                nonlocal out, items
                if items:
                    out += "<ul>" + "".join(f"<li>{esc(x)}</li>" for x in items) + "</ul>"
                    items = []
            for l in [x.strip() for x in bloque.split("\n") if x.strip()]:
                if l.startswith("- "):
                    items.append(l[2:])
                elif re.fullmatch(r"[^.]{2,40}:", l):
                    cerrar(); out += f'<p class="desc-tit">{esc(l)}</p>'
                elif re.match(r"Garant[ií]a:", l, re.I):
                    cerrar(); out += f'<p class="desc-garantia">{esc(l)}</p>'
                else:
                    cerrar(); out += f"<p>{esc(l)}</p>"
            cerrar()
            bloques.append(out)
        return "".join(bloques)
    partes = [x.strip() for x in re.split(r"\s+-\s+", t) if x.strip()]
    if len(partes) >= 3 and all(len(x) < 160 for x in partes):
        return f"<p>{esc(partes[0])}</p><ul>" + "".join(f"<li>{esc(x)}</li>" for x in partes[1:]) + "</ul>"
    return "".join("<p>" + esc(x).replace("\n", "<br>") + "</p>" for x in re.split(r"\n{2,}", t))

def opciones_html(p, etq):
    grupos = ""
    for k in ("color", "talle"):
        vals = list(dict.fromkeys(v[k] for v in p["variantes"] if v[k]))
        if len(vals) < 2:
            continue
        botones = "".join(f'<button type="button" class="variant-btn" aria-pressed="false" data-k="{k}" data-x="{esc(x)}">{esc(x)}</button>'
                          for x in vals)
        grupos += (f'<div class="variant-group"><span class="variant-label" id="pdp-etq-{k}">{esc(etq[k])}</span>'
                   f'<div class="variant-options" role="group" aria-labelledby="pdp-etq-{k}">{botones}</div></div>')
    return grupos

# Compra en la ficha: datos de la página (generados) y, cuando carga el catálogo, los de ahora.
# Nunca manda a una búsqueda: si el catálogo no carga, agrega con los datos de la página; si no hay stock,
# muestra «Sin stock por el momento» y ofrece el aviso / WhatsApp.
SCRIPT_PDP = r"""<script>
(function () {
  const D = __DATOS__;
  const $ = id => document.getElementById(id);
  const _n = s => String(s || "").toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/[^a-z0-9]/g, "");
  const fmt = n => "$" + Number(n).toLocaleString("es-AR", { maximumFractionDigits: 2 });
  // Precio del CRM = contado; la ficha publica el de Mercado Pago (+10 %, al peso hacia arriba) y al lado el de contado
  const mp = n => { const c = Math.round((Number(n) || 0) * 100); return c > 0 ? Math.ceil(c * 110 / 10000) : 0; };
  const esc = s => String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
  const K = ["color", "talle"];
  let vars = D.v.map(x => ({ color: x.c || null, talle: x.t || null, precio: x.p, precioOriginal: x.po || null, stock: true, imagen: x.img || null }));
  let vivo = null, estado = "cargando", agotado = false;
  const sel = {};
  const valores = k => [...new Set(vars.map(v => v[k]).filter(Boolean))];
  const completa = () => K.every(k => !valores(k).length || sel[k]);
  const elegida = () => completa() ? (vars.find(v => K.every(k => !valores(k).length || v[k] === sel[k])) || null) : null;
  function autoElegir() {
    K.forEach(k => { const vs = valores(k); if (vs.length === 1) sel[k] = vs[0]; else if (sel[k] && !vs.includes(sel[k])) sel[k] = null; });
  }
  function pintarPrecio() {
    const v = elegida(), ps = vars.filter(x => x.stock).map(x => x.precio);
    if (!ps.length) return;
    const p = v ? v.precio : Math.min(...ps), desde = !v && new Set(ps).size > 1, po = v ? v.precioOriginal : null;
    $("pdp-precio").textContent = (desde ? "Desde " : "") + fmt(mp(p));
    const old = $("pdp-precio-old");
    old.textContent = po ? fmt(mp(po)) : ""; old.style.display = po ? "" : "none";
    $("pdp-transfer").innerHTML = `<span class="precio-mp-txt">con Mercado Pago</span> · <strong>${desde ? "Desde " : ""}${fmt(p)}</strong> por transferencia o efectivo`;
  }
  function hayStock(k, x) {
    const otro = k === "color" ? "talle" : "color";
    return vars.some(v => v[k] === x && v.stock && (!sel[otro] || !valores(otro).length || v[otro] === sel[otro]));
  }
  function pintarOpciones() {
    $("pdp-variantes").innerHTML = K.map(k => {
      const vs = valores(k);
      if (vs.length < 2) return "";
      return `<div class="variant-group"><span class="variant-label" id="pdp-etq-${k}">${esc(D.etq[k])}</span><div class="variant-options" role="group" aria-labelledby="pdp-etq-${k}">` +
        vs.map(x => { const ok = hayStock(k, x), s = sel[k] === x;
          return `<button type="button" class="variant-btn${s ? " selected" : ""}" aria-pressed="${s}"${ok ? "" : " disabled"} data-k="${k}" data-x="${esc(x)}">${esc(x)}</button>`; }).join("") +
        `</div></div>`;
    }).join("");
  }
  function ponerFoto(u) {
    if (!u) return;
    const src = typeof fotoSrc === "function" ? fotoSrc(u) : String(u).split("#")[0], img = $("pdp-main");
    if (img.getAttribute("src") === src || img.dataset.hd === src) return;
    img.dataset.hd = src;
    img.src = src;
    $("pdp-caja").style.setProperty("--fondo", `url("${src.replace(/"/g, "%22")}")`);
    document.querySelectorAll(".pdp-thumbs button").forEach(b => b.setAttribute("aria-current", String(b.dataset.full === String(u).split("#")[0])));
  }
  function aviso(msg, tipo) {
    const e = $("pdp-estado");
    e.dataset.estado = tipo || "elegir"; e.textContent = msg || ""; e.hidden = !msg;
    if (msg) { e.classList.remove("compra-estado-aviso"); void e.offsetWidth; e.classList.add("compra-estado-aviso"); }
  }
  function modoAgotado() {
    agotado = true;
    const pr = $("pdp-precio");
    pr.textContent = "Sin stock por el momento"; pr.classList.add("price-agotado");
    $("pdp-precio-old").style.display = "none"; $("pdp-transfer").style.display = "none";
    $("pdp-variantes").innerHTML = ""; aviso("");
    const wa = "https://wa.me/" + D.wa + "?text=" + encodeURIComponent(`Hola! Quería saber cuándo vuelve a entrar: ${D.nombre} (${D.tab})`);
    const conForm = vivo && typeof abrirAvisoStock === "function";
    $("pdp-acciones").innerHTML = (conForm ? `<button type="button" class="btn-avisame" id="pdp-avisame"><i class="fa-regular fa-bell" aria-hidden="true"></i> Avisame cuándo entra</button>` : "") +
      `<a class="btn-avisame" href="${wa}" target="_blank" rel="noopener"><i class="fa-brands fa-whatsapp" aria-hidden="true"></i> ${conForm ? "Consultar por WhatsApp" : "Avisame por WhatsApp cuándo entra"}</a>`;
    if (conForm) $("pdp-avisame").onclick = () => abrirAvisoStock(vivo.id);
  }
  $("pdp-variantes").addEventListener("click", e => {
    const b = e.target.closest(".variant-btn");
    if (!b || b.disabled) return;
    sel[b.dataset.k] = b.dataset.x;
    pintarOpciones(); pintarPrecio(); aviso("");
    const v = elegida() || vars.find(x => x[b.dataset.k] === b.dataset.x && x.imagen);
    if (v) ponerFoto(v.imagen);
  });
  document.querySelectorAll(".pdp-thumbs button").forEach(b => b.addEventListener("click", () => ponerFoto(b.dataset.full)));
  autoElegir(); pintarOpciones(); pintarPrecio();
  // Velocidad en el celular: las miniaturas y los relacionados esperan a la foto principal (no le roban conexión);
  // después, con la página ya cargada, la principal pasa a la foto original en alta.
  (function () {
    const m = $("pdp-main");
    let hecho = false;
    const diferidas = () => {
      if (hecho) return; hecho = true;
      document.querySelectorAll("img[data-src]").forEach(i => { i.src = i.dataset.src; i.removeAttribute("data-src"); });
    };
    const alta = () => {
      const hd = m.dataset.hd, con = navigator.connection;
      if (!hd || m.getAttribute("src") === hd || (con && con.saveData)) return;
      const pre = new Image();
      pre.onload = () => { if (m.dataset.hd === hd) { m.src = hd; $("pdp-caja").style.setProperty("--fondo", `url("${hd.replace(/"/g, "%22")}")`); } };
      pre.src = hd;
    };
    if (m.complete) diferidas(); else { m.addEventListener("load", diferidas, { once: true }); m.addEventListener("error", diferidas, { once: true }); }
    setTimeout(diferidas, 6000);
    const tras = () => setTimeout(alta, 300);
    if (document.readyState === "complete") tras(); else window.addEventListener("load", tras, { once: true });
  })();
  if (typeof vsbVista === "function") vsbVista(D.cat, D.nombre);
  if (typeof vsbPixel === "function") vsbPixel("ViewContent", { content_name: D.nombre, content_category: D.cat, content_type: "product", value: vars[0] ? vars[0].precio : 0 });

  const carga = (typeof cargarProductos === "function" ? cargarProductos() : Promise.reject(new Error("sin catálogo"))).then(lista => {
    if ((typeof CATALOGO_ERROR !== "undefined" && CATALOGO_ERROR) || !Array.isArray(lista) || !lista.length) { estado = "error"; return; }
    estado = "listo";
    const p = lista.find(x => _n(x.nombre) === _n(D.nombre) && x.categoria === D.cat) || lista.find(x => _n(x.nombre) === _n(D.nombre));
    vivo = p || null;
    if (!p || p.agotado) return modoAgotado();
    vars = p.tieneVariantes
      ? p.variantes.map(v => ({ color: v.color || null, talle: v.talle || null, precio: v.precio, precioOriginal: v.precioOriginal || null, stock: !!v.stock,
                                imagen: (v.imagenes && v.imagenes[0]) || v.imagen || null }))
      : [{ color: null, talle: null, precio: p.precio, precioOriginal: p.precioOriginal || null, stock: p.disponible !== false, imagen: null }];
    if (!vars.some(v => v.stock && v.precio > 0)) return modoAgotado();
    autoElegir(); pintarOpciones(); pintarPrecio();
  }).catch(() => { estado = "error"; });

  window.pdpComprar = async function (ya) {
    if (agotado) return;
    if (estado === "cargando") {
      const bs = [$("pdp-comprar"), $("pdp-ya")];
      bs.forEach(b => { b.disabled = true; b.setAttribute("aria-busy", "true"); });
      await Promise.race([carga, new Promise(r => setTimeout(r, 6000))]);
      bs.forEach(b => { b.disabled = false; b.removeAttribute("aria-busy"); });
      if (agotado) return;
    }
    if (!completa()) {
      const falta = K.filter(k => valores(k).length > 1 && !sel[k]).map(k => D.etq[k].replace(/^Elegí /, ""));
      aviso(`Elegí ${falta.join(" y ")} para continuar.`, "elegir");
      $("pdp-variantes").scrollIntoView({ block: "center", behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" });
      return;
    }
    const v = elegida();
    if (!v || !v.stock) return aviso("Esa opción no tiene stock por el momento. Elegí otra.", "sinstock");
    if (typeof Cart === "undefined") return aviso("No pudimos agregarlo al carrito. Escribinos por WhatsApp y te lo reservamos.", "sinstock");
    const conOpciones = K.some(k => valores(k).length);
    let id;
    if (vivo) id = vivo.id;
    else {   // el catálogo no cargó: se agrega con los datos de esta página (el checkout confirma el precio)
      id = 900000 + Math.abs([...D.nombre].reduce((a, c) => (a * 31 + c.charCodeAt(0)) | 0, 7)) % 90000;
      if (typeof PRODUCTOS !== "undefined" && !PRODUCTOS.some(x => x.id === id))
        PRODUCTOS.push({ id, nombre: D.nombre, categoria: D.cat, precio: v.precio, imagen: D.img || null, tieneVariantes: conOpciones, variantes: [], colores: [], talles: [] });
    }
    Cart.add(id, conOpciones ? { color: sel.color || null, talle: sel.talle || null } : undefined,
             conOpciones || !vivo ? v.precio : undefined, ya ? { sinSumar: true } : undefined);
    if (ya) location.href = "checkout.html";
  };
})();
</script>"""

def ficha(p, head, footer, por_cat, envio):
    cat = CAT_POR_TAB.get(p["tab"])
    url = f"{SITIO}/producto/{p['slug']}/"
    cat_url = f"{SITIO}/{cat['slug']}/" if cat else f"{SITIO}/productos.html?cat={urllib.parse.quote(p['tab'])}"
    cat_nombre = cat["corto"] if cat else p["tab"]
    nom = nombre_visible(p["nombre"])
    items_migas = [("Inicio", SITIO + "/"), (cat_nombre, cat_url), (nom, url)]
    precio = precio_txt(precio_mp(p["precio_min"]))
    rango = p["precio_max"] > p["precio_min"]
    desde = "desde " if rango else ""
    title = recortar(nom, 60 - len(" | " + MARCA)) + " | " + MARCA
    cola = f" {desde}{precio}. Envío a todo el país y mejor precio por transferencia. ¡Comprá online!"
    desc = recortar(nom, 155 - len(cola)) + cola
    largo = desc.replace(" ¡Comprá online!", " ¡Comprá online en Virtual Shop Baires!")
    if len(desc) < 140 and len(largo) <= 155:
        desc = largo

    # ── datos estructurados: precio y stock de Supabase (los mismos de la tienda)
    org = {"@id": SITIO + "/#organization"}
    comunes = {"priceCurrency": "ARS", "availability": "https://schema.org/InStock", "url": url, "seller": org,
               "itemCondition": "https://schema.org/NewCondition", "hasMerchantReturnPolicy": DEVOLUCION}
    if envio:
        comunes["shippingDetails"] = envio
    if rango:
        oferta = {"@type": "AggregateOffer", "lowPrice": precio_mp(p["precio_min"]), "highPrice": precio_mp(p["precio_max"]),
                  "offerCount": len(p["variantes"]), **comunes}
    else:
        oferta = {"@type": "Offer", "price": precio_mp(p["precio_min"]), **comunes}
    prod_ld = {"@type": "Product", "@id": url + "#product", "name": nom, "url": url,
               "image": p["imagenes"][:6] or [SITIO + "/logo.png"], "category": p["categoria"], "offers": oferta}
    if p["descripcion"]:
        prod_ld["description"] = recortar(re.sub(r"\s+", " ", p["descripcion"]), 5000)
    if p["marca"]:
        prod_ld["brand"] = {"@type": "Brand", "name": p["marca"]}
    ld = {"@context": "https://schema.org", "@graph": [prod_ld, migas(items_migas)]}

    # ── cuerpo: categoría → nombre → precio → transferencia → opciones → botones → descripción → beneficios
    imgs = p["imagenes"][:8]
    principal = imgs[0] if imgs else "logo.png"
    # Foto principal: primero la WebP de 600 px (carga rápido en el celular) y, cuando terminó la página,
    # se cambia sola por la original en alta (data-hd), así no se pierde calidad.
    principal_hd = principal.split("#")[0]
    principal_min = url_miniatura(principal) if imgs else principal
    thumbs = "".join(f'<button type="button" data-full="{esc(i)}" aria-label="Ver foto {n + 1}" aria-current="{str(n == 0).lower()}">'
                     f'<img data-src="{esc(url_miniatura(i))}" alt="{esc(nom)}, foto {n + 1}" loading="lazy" decoding="async" width="64" height="64" /></button>'
                     for n, i in enumerate(imgs)) if len(imgs) > 1 else ""
    etq = etiquetas(p)
    v_min = next(v for v in p["variantes"] if v["precio"] == p["precio_min"])
    po = v_min["precio_original"] if not rango else None
    relacionados = [x for x in por_cat.get(p["tab"], []) if x is not p][:6]
    sin_desc = (f'<p class="seo-intro">{esc(nom)} {desde}{precio} en {MARCA}: producto importado nuevo, '
                f'con envío a todo el país y precio de contado pagando por transferencia o efectivo.</p>')
    desc_html = (f'<h2 class="pdp-desc-tit">Descripción</h2><div class="modal-desc">{descripcion_html(p["descripcion"])}</div>'
                 if p["descripcion"] else sin_desc)
    cuerpo = f"""
<main class="container seo-wrap">
  {migas_html(items_migas)}
  <div class="pdp">
    <div class="pdp-galeria">
      <div class="pdp-img" id="pdp-caja" style="--fondo:url('{esc(principal_min)}')"><img id="pdp-main" src="{esc(principal_min)}" data-hd="{esc(principal_hd)}" alt="{esc(nom)}" width="600" height="750" fetchpriority="high" onerror="typeof fotoRespaldo==='function'&&fotoRespaldo(this)" /></div>
      <div class="pdp-thumbs">{thumbs}</div>
    </div>
    <div class="modal-info pdp-info">
      <div class="category"><a href="{esc(cat_url.replace(SITIO + '/', ''))}">{esc(p['categoria'])}</a></div>
      <h1 class="modal-nombre" id="pdp-nombre">{esc(nom)}</h1>
      <div class="modal-price"><span class="price-main" id="pdp-precio">{'Desde ' if rango else ''}{precio}</span><span class="price-old" id="pdp-precio-old"{'' if po else ' style="display:none"'}>{precio_txt(precio_mp(po)) if po else ''}</span></div>
      <div class="precio-transfer" id="pdp-transfer"><span class="precio-mp-txt">con Mercado Pago</span> · <strong>{'Desde ' if rango else ''}{precio_transferencia_txt(p['precio_min'])}</strong> por transferencia o efectivo</div>
      <div class="modal-variantes" id="pdp-variantes">{opciones_html(p, etq)}</div>
      <div class="compra-estado" role="status" id="pdp-estado" data-estado="elegir" hidden></div>
      <div class="modal-actions" id="pdp-acciones">
        <button type="button" class="btn-add" id="pdp-comprar" onclick="pdpComprar(false)"><i class="fa-solid fa-cart-plus" aria-hidden="true"></i> Agregar al carrito</button>
        <button type="button" class="btn-wa-product" id="pdp-ya" onclick="pdpComprar(true)"><i class="fa-solid fa-bolt" aria-hidden="true"></i> Comprar ahora</button>
      </div>
      <p class="pdp-segura"><i class="fa-solid fa-lock" aria-hidden="true"></i> Compra segura con Mercado Pago o transferencia</p>
      {desc_html}
      {BENEFICIOS.replace("{{COSTO_ENVIO}}", costo_envio_html())}
    </div>
  </div>
  {aviso_guias(guias_de(p))}
  {'<h2 class="seo-h2">Más ' + esc(cat_nombre.lower()) + '</h2><div class="seo-grid">' + ''.join(tarjeta(x, True) for x in relacionados) + '</div><a class="seo-ver-todo" href="' + esc(cat_url.replace(SITIO + '/', '')) + '">Ver todo en ' + esc(cat_nombre) + ' →</a>' if relacionados else ''}
</main>
"""
    datos = {"nombre": p["nombre"], "cat": p["categoria"], "tab": p["tab"], "wa": WA_NUMERO,
             "img": imgs[0] if imgs else "", "etq": etq,
             "v": [{"c": v["color"], "t": v["talle"], "p": v["precio"], **({"po": v["precio_original"]} if v["precio_original"] else {}),
                    **({"img": v["imagen"]} if v["imagen"] else {})} for v in p["variantes"]]}
    script = SCRIPT_PDP.replace("__DATOS__", json.dumps(datos, ensure_ascii=False).replace("</", "<\\/"))
    out = pagina(head, footer, title, desc, url, principal if principal.startswith("http") else SITIO + "/logo.png",
                 "product", ld, cuerpo, script)
    return out, h(cuerpo + json.dumps(ld, sort_keys=True))


# ─── devolución y envío (datos que dice la web) ──────────────────────────────
# Ley 24.240 (art. 34): 10 días corridos para arrepentirse de una compra online; los gastos de devolución
# son del vendedor (así lo dice la FAQ). Google: MerchantReturnPolicy dentro de cada oferta.
DEVOLUCION = {"@type": "MerchantReturnPolicy", "applicableCountry": "AR",
              "returnPolicyCategory": "https://schema.org/MerchantReturnFiniteReturnWindow",
              "merchantReturnDays": 10, "returnFees": "https://schema.org/FreeReturn"}

def envio_ld():
    """Plazos de la web (AMBA 1-2 días hábiles, interior 3-7). Costo fijo solo donde la web lo publica:
    Capital (tabla de zonas del checkout). En provincia de Buenos Aires depende del partido y en el
    interior lo cotiza Vía Cargo: ahí va solo el plazo, sin precio inventado."""
    habiles = {"@type": "OpeningHoursSpecification", "dayOfWeek": [
        "https://schema.org/" + d for d in ("Monday", "Tuesday", "Wednesday", "Thursday", "Friday")]}
    def det(region, minimo, maximo, costo=None):
        d = {"@type": "OfferShippingDetails",
             "shippingDestination": {"@type": "DefinedRegion", "addressCountry": "AR", **({"addressRegion": region} if region else {})},
             "deliveryTime": {"@type": "ShippingDeliveryTime", "businessDays": habiles,
                              "transitTime": {"@type": "QuantitativeValue", "minValue": minimo, "maxValue": maximo, "unitCode": "DAY"}}}
        if costo:
            d["shippingRate"] = {"@type": "MonetaryAmount", "value": costo, "currency": "ARS"}
        return d
    capital = None
    try:
        co = open(os.path.join(RAIZ, "checkout.html"), encoding="utf-8").read()
        m = re.search(r'id:\s*"capital"[^}]*?precio:\s*(\d+)', co)
        capital = int(m.group(1)) if m else None
    except OSError:
        pass
    return [det("C", 1, 2, capital),      # Ciudad de Buenos Aires (AMBA)
            det("B", 1, 7),               # Provincia de Buenos Aires: GBA 1-2 días, resto 3-7
            det(None, 3, 7)]              # resto del país (interior)


# ─── sitemap con fechas reales ───────────────────────────────────────────────
def sitemap_previo():
    f = os.path.join(RAIZ, "sitemap.xml")
    prev = {}
    if os.path.exists(f):
        for m in re.finditer(r"<loc>([^<]+)</loc><lastmod>([^<]+)</lastmod>(?:.*?<!-- h:(\w+) -->)?", open(f, encoding="utf-8").read()):
            prev[m.group(1)] = (m.group(2), m.group(3))
    return prev

def fecha_git(ruta):
    """Fecha del último commit del archivo (solo si el repo tiene historia completa y el archivo no cambió)."""
    try:
        run = lambda *a: subprocess.run(["git", "-C", RAIZ, *a], capture_output=True, text=True, check=True).stdout.strip()
        if run("rev-parse", "--is-shallow-repository") == "true" or run("status", "--porcelain", "--", ruta):
            return None
        return run("log", "-1", "--format=%cs", "--", ruta) or None
    except Exception:
        return None

def escribir_sitemap(urls):
    """urls: [(ruta, prioridad, frecuencia, hash, archivo_raiz_o_None)]. La fecha solo cambia si cambió la página."""
    prev = sitemap_previo()
    sm = ['<?xml version="1.0" encoding="UTF-8"?>', '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">']
    for ruta, prio, freq, hh, archivo in urls:
        loc = f"{SITIO}/{ruta}"
        fecha, hash_prev = prev.get(loc, (None, None))
        if not (fecha and hash_prev == hh):
            fecha = (fecha_git(archivo) if (archivo and fecha and not hash_prev) else None) or HOY
        sm.append(f"  <url><loc>{loc}</loc><lastmod>{fecha}</lastmod><changefreq>{freq}</changefreq>"
                  f"<priority>{prio}</priority><!-- h:{hh} --></url>")
    sm.append("</urlset>\n")
    open(os.path.join(RAIZ, "sitemap.xml"), "w", encoding="utf-8", newline="\n").write("\n".join(sm))

def hash_archivo(nombre):
    txt = open(os.path.join(RAIZ, nombre), encoding="utf-8").read()
    return h(re.sub(r"\?v=\d+", "", txt))     # subir un ?v= no es un cambio de contenido


# ─── generación ──────────────────────────────────────────────────────────────
def escribir(ruta, txt):
    os.makedirs(os.path.dirname(ruta), exist_ok=True)
    with open(ruta, "w", encoding="utf-8", newline="\n") as fh:
        fh.write(txt)

def main():
    offline = "--offline" in sys.argv
    manifest = json.load(open(os.path.join(RAIZ, "images-manifest.json"), encoding="utf-8"))
    datos = leer_supabase(offline)
    lista, agotados = productos_de(datos, manifest)
    if len(lista) < 100:
        sys.exit(f"Solo se leyeron {len(lista)} productos con stock: no se reemplazan las páginas (¿falló Supabase?)")
    escribir_manifest_min(datos, manifest)

    hist = leer_historial()
    if "--sembrar" in sys.argv:
        sembrar_historial(hist)
    # Slugs estables: si el producto ya tenía dirección, la conserva (no depende del orden del catálogo)
    previo = {(e.get("tab"), norm(e.get("nombre", ""))): s for s, e in hist.items() if e.get("nombre")}
    productos, usados = [], set()
    for p in lista:
        s = previo.get((p["tab"], norm(p["nombre"])))
        if not s or s in usados:
            s = slugify(p["nombre"])
            base, n = s, 2
            while s in usados or (s in hist and norm(hist[s].get("nombre", "")) not in ("", norm(p["nombre"]))):
                s, n = f"{base}-{n}", n + 1
        usados.add(s)
        p["slug"] = s
        productos.append(p)

    generar_miniaturas()
    head, footer = plantilla()
    envio = envio_ld()

    for c in CATEGORIAS:
        f = os.path.join(RAIZ, c["slug"], "index.html")
        if os.path.exists(f) and MARCADOR not in open(f, encoding="utf-8").read(200):
            sys.exit(f"{f} existe y no es una página generada: no se pisa")

    # productos: solo las fichas con stock. Las demás direcciones las resuelve el historial (301 real).
    por_cat = {}
    for p in productos:
        por_cat.setdefault(p["tab"], []).append(p)
    dir_prod = os.path.join(RAIZ, "producto")
    paginas, hashes = {}, {}
    for p in productos:
        paginas[p["slug"]], hashes[f"producto/{p['slug']}/"] = ficha(p, head, footer, por_cat, envio)
    if os.path.isdir(dir_prod):
        for slug in os.listdir(dir_prod):
            if slug not in paginas:
                shutil.rmtree(os.path.join(dir_prod, slug))
    for slug, txt in paginas.items():
        escribir(os.path.join(dir_prod, slug, "index.html"), txt)
    escribir_destacados(productos)

    # categorías
    cats_activas = set()
    for c in CATEGORIAS:
        lista_c = por_cat.get(c["tab"], [])
        if not lista_c:
            continue
        cats_activas.add(c["slug"])
        assert dentro(c["desc"], 120, 155), f"desc {c['slug']} ({len(c['desc'])})"
        url = f"{SITIO}/{c['slug']}/"
        items_migas = [("Inicio", SITIO + "/"), (c["corto"], url)]
        ld = {"@context": "https://schema.org", "@graph": [
            {"@type": "CollectionPage", "@id": url, "url": url, "name": c["h1"], "description": c["desc"],
             "isPartOf": {"@id": SITIO + "/#website"},
             "mainEntity": {"@type": "ItemList", "numberOfItems": len(lista_c), "itemListElement": [
                 {"@type": "ListItem", "position": i + 1, "url": f"{SITIO}/producto/{p['slug']}/", "name": nombre_visible(p["nombre"])}
                 for i, p in enumerate(lista_c)]}},
            migas(items_migas)]}
        cuerpo = f"""
<main class="container seo-wrap">
  {migas_html(items_migas)}
  <h1 class="seo-h1">{esc(c['h1'])}</h1>
  <p class="seo-intro">{esc(c['intro'])}</p>
  {aviso_guias(guias_de_categoria(c['tab']))}
  <h2 class="seo-h2">{esc(c['h2'])} <span style="color:var(--gray);font-weight:600;font-size:.85rem">({len(lista_c)} productos)</span></h2>
  <div class="seo-grid">{''.join(tarjeta(p) for p in lista_c)}</div>
  <a class="seo-ver-todo" href="productos.html?cat={esc(urllib.parse.quote(c['tab']))}">Ver {esc(c['corto'].lower())} con filtros y precios →</a>
</main>
"""
        img = next((p["imagenes"][0] for p in lista_c if p["imagenes"]), SITIO + "/logo.png")
        escribir(os.path.join(RAIZ, c["slug"], "index.html"),
                 pagina(head, footer, c["title"], c["desc"], url, img, "website", ld, cuerpo))
        hashes[c["slug"] + "/"] = h(cuerpo + json.dumps(ld, sort_keys=True))

    # guías de compra
    dir_guias = os.path.join(RAIZ, "guias")
    f_idx = os.path.join(dir_guias, "index.html")
    if os.path.exists(f_idx) and MARCADOR not in open(f_idx, encoding="utf-8").read(200):
        sys.exit(f"{f_idx} existe y no es una página generada: no se pisa")
    url_idx = f"{SITIO}/guias/"
    for g in GUIAS:
        assert len(g["title"]) <= 60 and dentro(g["desc"], 110, 155), f"guía {g['slug']}"
        url = f"{url_idx}{g['slug']}/"
        items_migas = [("Inicio", SITIO + "/"), ("Guías de compra", url_idx), (g["titulo"], url)]
        lista_g = [p for p in productos if g in guias_de(p)][:12]
        secciones = "".join(f'<h2 class="seo-h2">{esc(t)}</h2>{hh}' for t, hh in g["secciones"])
        art = {"@type": "Article", "@id": url + "#article", "headline": g["titulo"], "description": g["desc"], "url": url,
               "inLanguage": "es-AR", "author": org_ref(), "publisher": org_ref(), "mainEntityOfPage": url}
        cuerpo = f"""
<main class="container seo-wrap">
  {migas_html(items_migas)}
  <article class="guia-cuerpo">
    <h1 class="seo-h1">{esc(g['titulo'])}</h1>
    <p class="seo-intro">{esc(g['intro'])}</p>
    {secciones}
  </article>
  {'<h2 class="seo-h2">Productos para elegir</h2><div class="seo-grid">' + ''.join(tarjeta(p) for p in lista_g) + '</div>' if lista_g else ''}
  <a class="seo-ver-todo" href="guias/">Ver todas las guías →</a>
</main>
"""
        hh_g = h(cuerpo + json.dumps(art, sort_keys=True))
        art["dateModified"] = fecha_previa(f"guias/{g['slug']}/", hh_g)
        ld = {"@context": "https://schema.org", "@graph": [art, migas(items_migas)]}
        img = next((p["imagenes"][0] for p in lista_g if p["imagenes"]), SITIO + "/logo.png")
        escribir(os.path.join(dir_guias, g["slug"], "index.html"),
                 pagina(head, footer, g["title"], g["desc"], url, img, "article", ld, cuerpo))
        hashes[f"guias/{g['slug']}/"] = hh_g
    for d in os.listdir(dir_guias) if os.path.isdir(dir_guias) else []:      # guías que ya no existen
        if os.path.isdir(os.path.join(dir_guias, d)) and d not in {g["slug"] for g in GUIAS}:
            shutil.rmtree(os.path.join(dir_guias, d))
    items_migas = [("Inicio", SITIO + "/"), ("Guías de compra", url_idx)]
    tarjetas = "".join(f'<a href="guias/{g["slug"]}/"><b>{esc(g["titulo"])}</b><span>{esc(g["intro"])}</span></a>' for g in GUIAS)
    ld = {"@context": "https://schema.org", "@graph": [
        {"@type": "CollectionPage", "@id": url_idx, "url": url_idx, "name": "Guías de compra",
         "isPartOf": {"@id": SITIO + "/#website"}}, migas(items_migas)]}
    cuerpo = f"""
<main class="container seo-wrap">
  {migas_html(items_migas)}
  <h1 class="seo-h1">Guías de compra</h1>
  <p class="seo-intro">Consejos prácticos para elegir bien y hacer durar lo que comprás: piletas, sombrillas, mesas, inflables y elementos para entrenar en casa.</p>
  <div class="guias-lista">{tarjetas}</div>
</main>
"""
    escribir(f_idx, pagina(head, footer, "Guías de compra | Virtual Shop Baires",
                           "Guías de compra de Virtual Shop Baires: cómo elegir piletas inflables, sombrillas de playa, mesas nido y elementos para entrenar en casa, y cómo cuidarlos.",
                           url_idx, SITIO + "/logo.png", "website", ld, cuerpo))
    hashes["guias/"] = h(cuerpo)

    # sitemap: solo páginas activas, cada una con la fecha de su último cambio real
    raiz = [("", "index.html", "1.0", "daily"), ("productos.html", "productos.html", "0.9", "daily"),
            ("ofertas.html", "ofertas.html", "0.8", "daily")]   # inflables-verano.html va aparte: sin sitemap y con noindex
    raiz2 = [("nosotros.html", "0.5", "monthly"), ("faq.html", "0.5", "monthly"), ("contacto.html", "0.5", "monthly"),
             ("arrepentimiento.html", "0.4", "yearly")]
    urls = [(u, prio, freq, hash_archivo(a), a) for u, a, prio, freq in raiz if os.path.exists(os.path.join(RAIZ, a))]
    urls += [(c["slug"] + "/", "0.8", "daily", hashes[c["slug"] + "/"], None) for c in CATEGORIAS if c["slug"] in cats_activas]
    urls += [(u, prio, freq, hash_archivo(u), u) for u, prio, freq in raiz2 if os.path.exists(os.path.join(RAIZ, u))]
    urls += [("guias/", "0.6", "weekly", hashes["guias/"], None)] + [(f"guias/{g['slug']}/", "0.6", "weekly", hashes[f"guias/{g['slug']}/"], None) for g in GUIAS]
    urls += [(f"producto/{p['slug']}/", "0.6", "weekly", hashes[f"producto/{p['slug']}/"], None) for p in productos]
    escribir_sitemap(urls)

    inactivos = guardar_historial(hist, productos, agotados, cats_activas)
    print(f"OK: {len(productos)} productos con stock, {len(agotados)} sin stock, {len(cats_activas)} categorías, "
          f"{len(urls)} URLs en sitemap, {inactivos} direcciones viejas en tools/slugs-historicos.json, "
          f"{sum(1 for p in productos if p['marca'])} con marca, {sum(1 for p in productos if not p['imagenes'])} sin imagen")

def org_ref():
    return {"@id": SITIO + "/#organization"}

_PREV = None
def fecha_previa(ruta, hh):
    """dateModified de una guía: la fecha del sitemap anterior si la página no cambió."""
    global _PREV
    if _PREV is None:
        _PREV = sitemap_previo()
    fecha, hash_prev = _PREV.get(f"{SITIO}/{ruta}", (None, None))
    return fecha if (fecha and hash_prev == hh) else HOY

if __name__ == "__main__":
    main()
