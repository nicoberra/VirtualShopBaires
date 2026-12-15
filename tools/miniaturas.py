#!/usr/bin/env python3
"""
Miniaturas WebP livianas de las fotos de producto (para tarjetas y grillas).

  img/productos/<carpeta>/<nombre>-<ms>.jpg  →  img/min/productos/<carpeta>/<nombre>-<ms>.webp

- 600 px de ancho (las tarjetas se ven a ~170-300 px; alcanza para pantallas 2x), sin recortar
  ni agregar bordes: misma proporción que la original (regla del dueño: nunca franjas blancas).
- Solo se generan las que faltan; se borran las que quedaron sin original.
- Va en una carpeta aparte (img/min/) para que el CRM no las liste como fotos de la galería.
- Si una miniatura todavía no existe en el servidor, vercel.json reescribe la dirección a la foto
  original (rewrite), así que nunca se ve una foto rota.

Uso:  python tools/miniaturas.py      (desde la raíz del repo; también lo llama generar_seo.py)
Necesita Pillow (pip install pillow). Sin Pillow avisa y no hace nada.
"""
import os
import sys

RAIZ = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
ORIGEN = os.path.join(RAIZ, "img", "productos")
DESTINO = os.path.join(RAIZ, "img", "min", "productos")
ANCHO = 600
CALIDAD = 80
# Solo .jpg: el rewrite de vercel.json (miniatura que falta → original) apunta a .jpg
EXTENSIONES = (".jpg",)


def ruta_miniatura(rel):
    """'autos-a-escala/x-123.jpg' → ruta absoluta de su miniatura .webp"""
    base, _ = os.path.splitext(rel)
    return os.path.join(DESTINO, base + ".webp")


def url_miniatura(url, sitio="https://virtualshopbaires.com.ar"):
    """URL de la miniatura si existe en el repo; si no, la URL original (sin el encuadre #vsb)."""
    limpia = str(url or "").split("#")[0]
    prefijo = sitio + "/img/productos/"
    if limpia.startswith(prefijo) and limpia.lower().endswith(EXTENSIONES):
        rel = limpia[len(prefijo):]
        if os.path.exists(ruta_miniatura(rel)):
            return sitio + "/img/min/productos/" + os.path.splitext(rel)[0] + ".webp"
    return limpia


def generar(ancho=ANCHO, calidad=CALIDAD, verbose=True):
    try:
        from PIL import Image, ImageOps
    except ImportError:
        print("  aviso: falta Pillow (pip install pillow): no se generan miniaturas", file=sys.stderr)
        return 0, 0
    if not os.path.isdir(ORIGEN):
        return 0, 0
    nuevas, total, errores, originales = 0, 0, 0, set()
    for carpeta, _, archivos in os.walk(ORIGEN):
        for nombre in archivos:
            if not nombre.lower().endswith(EXTENSIONES):
                continue
            src = os.path.join(carpeta, nombre)
            rel = os.path.relpath(src, ORIGEN).replace(os.sep, "/")
            dst = ruta_miniatura(rel)
            originales.add(os.path.normcase(dst))
            total += 1
            # El CRM nunca reemplaza una foto con el mismo nombre (lleva la hora): si la miniatura existe, sirve.
            # (No se comparan fechas: en GitHub Actions el checkout les pone a todos la misma.)
            if os.path.exists(dst):
                continue
            try:
                with Image.open(src) as im:
                    im = ImageOps.exif_transpose(im)
                    if im.mode not in ("RGB", "RGBA"):
                        im = im.convert("RGB")
                    if im.width > ancho:
                        alto = max(1, round(im.height * ancho / im.width))
                        im = im.resize((ancho, alto), Image.LANCZOS)
                    os.makedirs(os.path.dirname(dst), exist_ok=True)
                    tmp = dst + ".tmp"
                    im.save(tmp, "WEBP", quality=calidad, method=6)
                    os.replace(tmp, dst)
                nuevas += 1
            except Exception as e:          # una foto dañada no frena al resto
                errores += 1
                print(f"  aviso: no se pudo hacer la miniatura de {rel}: {e}", file=sys.stderr)
    # miniaturas de fotos que ya no están
    borradas = 0
    if os.path.isdir(DESTINO):
        for carpeta, _, archivos in os.walk(DESTINO, topdown=False):
            for nombre in archivos:
                f = os.path.join(carpeta, nombre)
                if os.path.normcase(f) not in originales:
                    os.remove(f)
                    borradas += 1
            if carpeta != DESTINO and not os.listdir(carpeta):
                os.rmdir(carpeta)
    if verbose:
        print(f"  miniaturas: {total} fotos, {nuevas} nuevas, {borradas} borradas, {errores} con error")
    return nuevas, total


if __name__ == "__main__":
    generar()
