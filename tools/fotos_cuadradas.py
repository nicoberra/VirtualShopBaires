# Copia las fotos cuadradas (1080x1080, persona usando el producto) desde la carpeta de trabajo del
# Escritorio a img/catalogo-cuadradas/<slug>.jpg y regenera api/_lib/fotos-cuadradas.json.
# El feed de Meta (api/feed.js) usa esa foto como image_link; la web sigue con las verticales.
# Uso: python tools/fotos_cuadradas.py "C:/Users/nicol/OneDrive/Escritorio/Virtual Shop Baires/fotos-cuadradas-inflables"
import json, pathlib, shutil, sys
from PIL import Image

repo = pathlib.Path(__file__).resolve().parent.parent
origen = pathlib.Path(sys.argv[1])
destino = repo / "img" / "catalogo-cuadradas"
destino.mkdir(parents=True, exist_ok=True)
for f in sorted(origen.glob("*.jpg")):
    with Image.open(f) as im:
        if im.size != (1080, 1080):
            print("salteada (no es 1080x1080):", f.name); continue
    shutil.copy2(f, destino / f.name)
slugs = sorted(p.stem for p in destino.glob("*.jpg"))
(repo / "api" / "_lib" / "fotos-cuadradas.json").write_text(json.dumps(slugs, ensure_ascii=False, indent=0) + "\n", encoding="utf-8")
print(len(slugs), "fotos cuadradas")
