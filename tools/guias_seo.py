"""Guías de compra de la tienda (/guias/<slug>/). Las usa tools/generar_seo.py.

Cada guía tiene texto propio (consejos generales, sin datos inventados de productos) y muestra
los productos con stock que coinciden con su filtro, con el precio del día. Los productos y las
categorías que coinciden enlazan a la guía.
"""
import re

GUIAS = [
    {"slug": "como-elegir-pileta-inflable",
     "titulo": "Cómo elegir una pileta inflable",
     "title": "Cómo elegir una pileta inflable | Virtual Shop Baires",
     "desc": "Guía para elegir una pileta inflable: qué medida conviene según el lugar y quién la usa, cómo armarla, cuidar el agua y guardarla para que dure más.",
     "intro": "Antes de comprar una pileta inflable conviene pensar dónde la vas a armar y quién la va a usar. Con estos consejos elegís la medida justa y la hacés durar varios veranos.",
     "tabs": ["Inflables"], "filtro": r"^(pileta|piscina|alberca)",
     "secciones": [
        ("Medí el lugar antes de comprar",
         "<p>Medí el espacio donde la vas a armar y dejá al menos un metro libre alrededor para moverte y para vaciarla. "
         "El piso tiene que ser plano y firme: sirve un pasto parejo o una superficie lisa. Evitá piedras, ramas y desniveles, "
         "que pueden pinchar la lona o hacer que el agua se cargue hacia un lado.</p>"),
        ("Elegí según quién la va a usar",
         "<ul><li><b>Bebés y chicos chiquitos:</b> piletas bajas, con piso inflable acolchado y, si es posible, con techo para dar sombra.</li>"
         "<li><b>Chicos más grandes:</b> piletas redondas o rectangulares con más profundidad, o con juegos como toboganes y rociadores.</li>"
         "<li><b>Toda la familia:</b> piletas grandes de varios anillos.</li></ul>"
         "<p>En la descripción de cada producto figuran las medidas (largo, ancho y alto). Si tenés dudas, escribinos por WhatsApp y te ayudamos a elegir.</p>"),
        ("Armala bien",
         "<ul><li>Poné una lona o una manta debajo para proteger el piso de la pileta.</li>"
         "<li>Inflala con inflador manual o eléctrico, no con un compresor de alta presión.</li>"
         "<li>No la infles al máximo bajo el sol fuerte: el calor dilata el aire y la costura sufre.</li>"
         "<li>Llenala hasta la altura que indica el fabricante.</li></ul>"),
        ("Cuidá el agua y la seguridad",
         "<p>Tapala cuando no la uses para que no entren hojas ni insectos, y cambiá seguido el agua de las piletas chicas. "
         "Cuando hay chicos en el agua, un adulto tiene que estar mirando siempre, aunque la pileta sea baja.</p>"),
        ("Al terminar el verano",
         "<p>Vaciala, lavala con agua y jabón neutro y dejala secar bien antes de doblarla: si se guarda húmeda aparece moho. "
         "Guardala en un lugar seco, lejos de objetos filosos.</p>"),
     ]},
    {"slug": "como-elegir-sombrilla-de-playa",
     "titulo": "Cómo elegir una sombrilla de playa",
     "title": "Cómo elegir una sombrilla de playa | Virtual Shop Baires",
     "desc": "Guía para elegir una sombrilla de playa: tamaño según cuántos son, cómo fijarla en la arena, bases para jardín y cuidados para que dure varias temporadas.",
     "intro": "Una buena sombrilla hace la diferencia entre aguantar el sol y disfrutar el día. Estos consejos te ayudan a elegir el tamaño, fijarla bien y cuidarla.",
     "tabs": ["Playa", "Muebles para el hogar"], "filtro": r"sombrilla|saca ?arena|anclaje",
     "secciones": [
        ("El tamaño: cuánta sombra necesitás",
         "<p>El tamaño de una sombrilla se mide por el diámetro de la tela abierta. Cuanto más grande, más sombra da, "
         "pero también pesa más para llevarla. Para una o dos personas alcanza una sombrilla mediana; para ir en familia conviene una grande.</p>"),
        ("Fijala bien en la arena",
         "<p>Un soporte o anclaje para arena (tipo saca arena) ayuda a que la sombrilla quede firme. Enterrala bien profundo "
         "y, si se levanta viento fuerte, cerrala: es la mejor forma de cuidarla.</p>"),
        ("Para el jardín o la pileta",
         "<p>Si la vas a usar en el patio, en el pasto o al lado de la pileta, usá una base de contrapeso en lugar de enterrar el caño. "
         "Las sombrillas reclinables te dejan cambiar el ángulo a medida que se mueve el sol.</p>"),
        ("Cuidados",
         "<ul><li>Después de la playa, enjuagá el caño y las varillas con agua dulce: la sal y la arena los desgastan.</li>"
         "<li>Guardala seca y cerrada, en su funda.</li>"
         "<li>No la dejes abierta cuando no la estás usando.</li></ul>"),
     ]},
    {"slug": "mesas-nido-como-elegir-la-medida",
     "titulo": "Mesas nido: cómo elegir la medida",
     "title": "Mesas nido: cómo elegir la medida | Virtual Shop Baires",
     "desc": "Guía para elegir mesas nido: qué diámetro conviene según tu living y tu sillón, la altura ideal, los materiales (MDF, símil mármol, vidrio) y sus cuidados.",
     "intro": "Las mesas nido son dos o tres mesas de distinta altura que se guardan una debajo de la otra. Juntas funcionan como mesa ratona y separadas como mesas de arrime. Así elegís la medida justa para tu living.",
     "tabs": ["Muebles para el hogar"], "filtro": r"nido|ratona|arrime",
     "secciones": [
        ("Elegí el diámetro según tu living",
         "<p>Medí el espacio frente al sillón. Para un sillón de dos cuerpos o un living chico suele alcanzar un juego de 70 y 50 cm de diámetro; "
         "para sillones grandes o en L conviene un juego más grande. Dejá unos 40 a 45 cm de paso entre la mesa y el sillón para circular cómodo.</p>"),
        ("La altura",
         "<p>La mesa ratona queda cómoda a una altura parecida a la del asiento del sillón o un poco más baja. "
         "En la descripción de cada juego figuran las medidas de cada mesa.</p>"),
        ("Los materiales",
         "<ul><li><b>MDF:</b> liviano y fácil de limpiar.</li>"
         "<li><b>Símil mármol:</b> da el aspecto del mármol en tonos blancos, grises o con vetas.</li>"
         "<li><b>Vidrio:</b> se ve liviano y suma luz; queda muy bien en ambientes chicos.</li></ul>"),
        ("Cuidados",
         "<ul><li>Limpiá las tapas con un paño apenas húmedo, sin productos abrasivos.</li>"
         "<li>Usá posavasos y no apoyes ollas ni fuentes calientes directo sobre la tapa.</li>"
         "<li>Para moverlas, levantalas en lugar de arrastrarlas.</li></ul>"),
     ]},
    {"slug": "como-cuidar-tus-inflables",
     "titulo": "Cómo inflar, usar y guardar tus inflables",
     "title": "Cómo cuidar tus inflables | Virtual Shop Baires",
     "desc": "Consejos para que tus inflables duren más: cómo inflarlos sin dañarlos, qué hacer si pierden aire, cómo usarlos seguros y guardarlos después del verano.",
     "intro": "Colchonetas, flotadores, botes y camas inflables duran muchos veranos si los inflás, usás y guardás bien. Estos son los cuidados básicos.",
     "tabs": ["Inflables", "Camping"], "filtro": r"inflable|inflador|colchoneta|flotador|bote|salvavidas",
     "secciones": [
        ("Inflalos sin dañarlos",
         "<ul><li>Usá un inflador manual o eléctrico. Un compresor de alta presión puede abrir las costuras.</li>"
         "<li>No los infles al máximo si van a estar al sol: el calor dilata el aire.</li>"
         "<li>Cerrá bien las válvulas y empujá el tapón hasta el fondo.</li></ul>"),
        ("Usalos con seguridad",
         "<p>Respetá la edad y el peso que indica cada producto. Un flotador no reemplaza un salvavidas ni la mirada de un adulto: "
         "con chicos en el agua, siempre tiene que haber alguien mirando. Alejalos de bordes filosos, parrillas y cigarrillos.</p>"),
        ("Si pierde aire",
         "<p>Inflalo y pasá agua con jabón por la superficie: donde salen burbujas está la pérdida. "
         "Secá bien la zona y aplicá un parche para PVC siguiendo sus instrucciones.</p>"),
        ("Guardado",
         "<p>Al terminar la temporada, lavalo con agua y jabón neutro, secalo bien, desinflalo y doblalo sin arena. "
         "Guardalo en un lugar fresco y seco.</p>"),
     ]},
    {"slug": "que-necesitas-para-entrenar-en-casa",
     "titulo": "Qué necesitás para entrenar en casa",
     "title": "Qué necesitás para entrenar en casa | Virtual Shop Baires",
     "desc": "Guía para armar tu rincón de entrenamiento en casa: los elementos básicos para empezar, cuánto espacio hace falta y cómo elegir el peso de las mancuernas.",
     "intro": "No hace falta un gimnasio para entrenar bien. Con pocos elementos y un poco de espacio podés hacer rutinas completas en tu casa.",
     "tabs": ["Fitness y musculacion", "Pilates y Yoga"], "filtro": r".",
     "secciones": [
        ("Lo básico para empezar",
         "<ul><li><b>Colchoneta o mat:</b> para abdominales, estiramientos, yoga y pilates.</li>"
         "<li><b>Bandas elásticas:</b> livianas, ocupan poco lugar y sirven para todo el cuerpo.</li>"
         "<li><b>Mancuernas:</b> para fuerza en brazos, hombros y piernas.</li>"
         "<li><b>Rueda abdominal:</b> para trabajar el centro del cuerpo.</li></ul>"),
        ("Cuánto espacio necesitás",
         "<p>Para la mayoría de los ejercicios alcanza con un espacio libre del tamaño de una colchoneta con lugar para estirar los brazos. "
         "Si vas a saltar o hacer movimientos amplios, despejá un poco más y fijate que no haya muebles cerca.</p>"),
        ("Cómo elegir el peso",
         "<p>Empezá con un peso que te deje hacer todas las repeticiones con buena técnica y subilo de a poco. "
         "Si tenés una lesión o hace mucho que no entrenás, consultá antes con un profesional.</p>"),
        ("La clave: la constancia",
         "<p>Es mejor entrenar 20 o 30 minutos varias veces por semana que una sesión larga de vez en cuando. "
         "Tener los elementos a mano en casa ayuda a no saltearte días.</p>"),
     ]},
]


def guias_de(p):
    """Guías que corresponden a un producto (por categoría y palabras del nombre)."""
    return [g for g in GUIAS if p["tab"] in g["tabs"] and re.search(g["filtro"], p["nombre"], re.I)]


def guias_de_categoria(tab):
    return [g for g in GUIAS if tab in g["tabs"]]


ESTILOS_GUIAS = """<style>
  .guia-cuerpo { max-width: 72ch; }
  .guia-cuerpo p, .guia-cuerpo li { line-height: 1.7; color: #374151; }
  .guia-cuerpo ul { padding-left: 1.2em; margin: 0 0 8px; }
  .guia-cuerpo li { margin-bottom: 6px; }
  .seo-guia { display: flex; gap: 12px; align-items: center; margin: 22px 0 0; padding: 14px 16px; border-radius: 14px;
    background: rgba(204,18,18,.05); border: 1px solid rgba(204,18,18,.12); max-width: 75ch; }
  .seo-guia i { flex: none; width: 36px; height: 36px; border-radius: 10px; display: grid; place-items: center;
    background: rgba(204,18,18,.10); color: var(--red, #CC1212); }
  .seo-guia span { display: block; font-size: .75rem; color: var(--gray, #6b7280); text-transform: uppercase; letter-spacing: .04em; }
  .seo-guia a { color: #1A1A1A; font-weight: 700; text-decoration: none; }
  .seo-guia a:hover { color: var(--red, #CC1212); }
  .guias-lista { display: grid; grid-template-columns: repeat(auto-fill, minmax(260px, 1fr)); gap: 14px; }
  .guias-lista a { display: block; padding: 18px; border-radius: 14px; background: var(--black-3, #fff); box-shadow: 0 2px 12px rgba(0,0,0,.06);
    text-decoration: none; color: inherit; transition: transform .18s ease, box-shadow .18s ease; }
  .guias-lista a:hover { transform: translateY(-2px); box-shadow: 0 8px 22px rgba(0,0,0,.10); }
  .guias-lista b { display: block; font-size: 1rem; margin-bottom: 6px; color: #1A1A1A; }
  .guias-lista span { font-size: .86rem; line-height: 1.5; color: var(--gray, #6b7280); }
  @media (prefers-reduced-motion: reduce) { .guias-lista a { transition: none; } .guias-lista a:hover { transform: none; } }
</style>"""


def aviso_guias(guias):
    """Recuadro con link a la(s) guía(s), para fichas de producto y categorías."""
    if not guias:
        return ""
    links = " · ".join(f'<a href="guias/{g["slug"]}/">{g["titulo"]} →</a>' for g in guias)
    return (f'<aside class="seo-guia"><i class="fa-solid fa-book-open" aria-hidden="true"></i>'
            f'<div><span>Guía de compra</span>{links}</div></aside>')
