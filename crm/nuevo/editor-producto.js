// ============================================================
//  Editor de VARIANTES y DESCRIPCIÓN de cada producto (maqueta VSB, 23/12)
//  Pensado para que se entienda de un vistazo, en el celular y en la compu.
//  En la maqueta los cambios quedan en memoria (no se guarda nada de verdad).
// ============================================================

const _prodPorId = id => (window.SANOU_PRODUCTOS || []).find(x => String(x.id) === String(id));
const _numPrecio = v => parseInt(String(v == null ? '' : v).replace(/[^\d]/g, ''), 10) || 0;
const _fmtPrecio = n => n ? '$' + Number(n).toLocaleString('es-AR') : '';
const _esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

// ── Aviso abajo (con «Deshacer» opcional) ──
function avisoMaq(txt, deshacer) {
    let a = document.getElementById('avisoMaq');
    if (!a) { a = document.createElement('div'); a.id = 'avisoMaq'; a.className = 'aviso-maq'; a.setAttribute('role', 'status'); a.setAttribute('aria-live', 'polite'); document.body.appendChild(a); }
    clearTimeout(a._t);
    a.innerHTML = `<i class="fas fa-circle-check"></i><span>${_esc(txt)}</span>${deshacer ? '<button type="button">Deshacer</button>' : ''}`;
    if (deshacer) a.querySelector('button').onclick = () => { a.classList.remove('on'); deshacer(); };
    requestAnimationFrame(() => a.classList.add('on'));
    a._t = setTimeout(() => a.classList.remove('on'), deshacer ? 5000 : 1800);
}

// ═════════════════════ VARIANTES ═════════════════════
const _varAbiertas = new Set();     // productos donde se pidió ver todas
const _varBusq = {};
const VAR_VISIBLES = 6;

function bloqueVariantes(cp) {
    if (!cp) return '';
    return `<div class="prod-blk var-blk" id="varblk-${cp.id}">${varContenido(cp)}</div>`;
}
function varContenido(cp) {
    const vs = cp.variantes || [];
    const conStock = vs.filter(v => v.stock).length, sin = vs.length - conStock;
    const q = (_varBusq[cp.id] || '').toLowerCase().trim();
    const filtradas = vs.map((v, k) => ({ v, k })).filter(x => !q || x.v.nombre.toLowerCase().includes(q));
    const todas = _varAbiertas.has(cp.id) || q || filtradas.length <= VAR_VISIBLES + 2;
    const visibles = todas ? filtradas : filtradas.slice(0, VAR_VISIBLES);
    const cab = `<div class="var-cab">
            <p class="prod-blk-t"><i class="fas fa-layer-group"></i> Variantes ${vs.length ? `<span class="var-n">${vs.length}</span>` : ''}</p>
            <small class="var-ayuda">Lo que el cliente elige: color, modelo, medida…</small>
        </div>`;
    if (!vs.length) return cab + `
        <div class="var-vacio">
            <i class="fas fa-cube"></i>
            <p><b>Se vende en una sola versión.</b><br>Si viene en varios colores o modelos, agregalos acá y el cliente elige en la web.</p>
        </div>
        <button type="button" class="var-agregar" onclick="varAgregar(${cp.id})"><i class="fas fa-plus"></i> Agregar variante</button>`;
    return cab + `
        <div class="var-resumen">
            <span class="vchip ok"><i class="fas fa-circle"></i> ${conStock} con stock</span>
            ${sin ? `<span class="vchip bad"><i class="fas fa-circle"></i> ${sin} sin stock</span>` : ''}
            <button type="button" class="vchip vchip-acc" onclick="varPrecioTodas(${cp.id}, this)"><i class="fas fa-tag"></i> Mismo precio a todas</button>
        </div>
        ${vs.length > VAR_VISIBLES + 2 ? `<label class="var-buscar"><i class="fas fa-magnifying-glass"></i>
            <input type="search" placeholder="Buscar entre las ${vs.length} variantes" value="${_esc(_varBusq[cp.id] || '')}" oninput="varBuscar(${cp.id}, this.value)"></label>` : ''}
        <ul class="var-lista">${visibles.map(({ v, k }) => varFila(cp, v, k)).join('') || '<li class="var-nada">Ninguna variante coincide con la búsqueda.</li>'}</ul>
        ${!todas ? `<button type="button" class="var-mas" onclick="_varAbiertas.add(${cp.id});varRepintar(${cp.id})">Ver las ${filtradas.length} variantes <i class="fas fa-chevron-down"></i></button>` : ''}
        <button type="button" class="var-agregar" onclick="varAgregar(${cp.id})"><i class="fas fa-plus"></i> Agregar variante</button>`;
}
function varFila(cp, v, k) {
    const f = (v.fotos || [])[0];
    const precio = _numPrecio(v.precio);
    const distinto = precio && precio !== _numPrecio(cp.price);
    return `<li class="var-it${v.stock ? '' : ' sin'}" data-k="${k}">
        <button type="button" class="var-foto${f ? '' : ' vacia'}" ${f ? `style="--f:url(&quot;${_esc(f)}&quot;)"` : ''}
            onclick="varFoto(${cp.id},${k})" aria-label="${f ? 'Ver la foto de' : 'Agregar foto a'} ${_esc(v.nombre || 'la variante')}"
            ondragover="event.preventDefault();this.classList.add('soltar')" ondragleave="this.classList.remove('soltar')"
            ondrop="event.preventDefault();this.classList.remove('soltar');varFotoArchivo(${cp.id},${k},event.dataTransfer.files[0])">
            ${f ? `<img src="${_esc(f)}" alt="" loading="lazy" decoding="async">` : '<i class="fas fa-camera"></i><span>Foto</span>'}
        </button>
        <div class="var-cuerpo">
            <input class="var-nombre" value="${_esc(v.nombre)}" placeholder="Ej: Azul, 1,83 m, Modelo 2…" aria-label="Nombre de la variante"
                onchange="varCambiar(${cp.id},${k},'nombre',this.value)" onkeydown="if(event.key==='Enter')this.blur()">
            <div class="var-fila">
                <label class="var-precio${distinto ? ' distinto' : ''}" title="Precio de esta variante"><span>$</span>
                    <input inputmode="numeric" value="${precio ? precio.toLocaleString('es-AR') : ''}" placeholder="${_numPrecio(cp.price).toLocaleString('es-AR')}" aria-label="Precio de ${_esc(v.nombre || 'la variante')}"
                        onchange="varCambiar(${cp.id},${k},'precio',this.value)" onkeydown="if(event.key==='Enter')this.blur()"></label>
                <button type="button" class="var-stock${v.stock ? ' on' : ''}" role="switch" aria-checked="${!!v.stock}" onclick="varCambiar(${cp.id},${k},'stock',${!v.stock})">
                    <span class="var-sw"></span>${v.stock ? 'Hay stock' : 'Sin stock'}</button>
            </div>
        </div>
        <button type="button" class="var-borrar" onclick="varBorrar(${cp.id},${k})" aria-label="Borrar ${_esc(v.nombre || 'variante')}"><i class="fas fa-trash"></i></button>
    </li>`;
}
function varRepintar(id, enfocar) {
    const cp = _prodPorId(id), el = document.getElementById('varblk-' + id); if (!cp || !el) return;
    const foco = document.activeElement && el.contains(document.activeElement) && document.activeElement.type === 'search';
    el.innerHTML = varContenido(cp);
    if (foco) { const s = el.querySelector('.var-buscar input'); if (s) { s.focus(); s.setSelectionRange(s.value.length, s.value.length); } }
    if (enfocar != null) { const i = el.querySelector(`.var-it[data-k="${enfocar}"] .var-nombre`); if (i) { i.focus(); i.scrollIntoView({ block: 'center', behavior: 'smooth' }); } }
}
function varBuscar(id, q) { _varBusq[id] = q; varRepintar(id); }
function varCambiar(id, k, campo, valor) {
    const cp = _prodPorId(id); if (!cp || !cp.variantes[k]) return;
    const v = cp.variantes[k];
    if (campo === 'precio') { v.precio = _numPrecio(valor) || _numPrecio(cp.price); }
    else if (campo === 'nombre') { v.nombre = String(valor).trim(); }
    else v[campo] = valor;
    varRepintar(id);
    avisoMaq(campo === 'stock' ? (valor ? `«${v.nombre}» con stock` : `«${v.nombre}» sin stock`) : 'Guardado');
}
function varAgregar(id) {
    const cp = _prodPorId(id); if (!cp) return;
    cp.variantes = cp.variantes || [];
    cp.variantes.push({ nombre: '', precio: _numPrecio(cp.price), stock: true, fotos: [] });
    _varAbiertas.add(id); _varBusq[id] = '';
    varRepintar(id, cp.variantes.length - 1);
}
function varBorrar(id, k) {
    const cp = _prodPorId(id); if (!cp) return;
    const [v] = cp.variantes.splice(k, 1);
    varRepintar(id);
    avisoMaq(`Variante «${v.nombre || 'sin nombre'}» borrada`, () => { cp.variantes.splice(k, 0, v); varRepintar(id); });
}
function varPrecioTodas(id, btn) {
    const cp = _prodPorId(id); if (!cp) return;
    const caja = document.createElement('div'); caja.className = 'var-todas';
    caja.innerHTML = `<span>Precio para las ${cp.variantes.length} variantes</span>
        <label class="var-precio"><span>$</span><input inputmode="numeric" placeholder="${_numPrecio(cp.price).toLocaleString('es-AR')}"></label>
        <button type="button" class="var-todas-ok">Aplicar</button><button type="button" class="var-todas-no" aria-label="Cancelar"><i class="fas fa-xmark"></i></button>`;
    const prev = btn.closest('.var-blk').querySelector('.var-todas'); if (prev) prev.remove();
    btn.closest('.var-resumen').after(caja);
    const inp = caja.querySelector('input'); inp.focus();
    const aplicar = () => {
        const n = _numPrecio(inp.value); if (!n) { inp.focus(); return; }
        const antes = cp.variantes.map(v => v.precio);
        cp.variantes.forEach(v => v.precio = n); varRepintar(id);
        avisoMaq(`Precio ${_fmtPrecio(n)} en todas`, () => { cp.variantes.forEach((v, i) => v.precio = antes[i]); varRepintar(id); });
    };
    caja.querySelector('.var-todas-ok').onclick = aplicar;
    inp.onkeydown = e => { if (e.key === 'Enter') aplicar(); if (e.key === 'Escape') caja.remove(); };
    caja.querySelector('.var-todas-no').onclick = () => caja.remove();
}
function varFoto(id, k) {
    const cp = _prodPorId(id), v = cp && cp.variantes[k]; if (!v) return;
    if (v.fotos && v.fotos.length) return verFotosProducto({ id: 'v', name: v.nombre || cp.name, imgs: v.fotos });
    const inp = document.createElement('input'); inp.type = 'file'; inp.accept = 'image/*';
    inp.onchange = () => varFotoArchivo(id, k, inp.files[0]); inp.click();
}
function varFotoArchivo(id, k, file) {
    const cp = _prodPorId(id), v = cp && cp.variantes[k];
    if (!v || !file || !/^image\//.test(file.type)) return;
    v.fotos = [URL.createObjectURL(file)].concat(v.fotos || []);
    varRepintar(id); avisoMaq('Foto agregada');
}

// ═════════════════════ DESCRIPCIÓN ═════════════════════
// En la web: un texto y, abajo, «Características:» con una lista de guiones.
function descPartes(txt) {
    const s = String(txt || '').replace(/\r/g, '');
    const m = s.match(/\n?\s*Caracter[ií]sticas\s*:?\s*\n/i);
    const intro = (m ? s.slice(0, m.index) : s).trim();
    const resto = m ? s.slice(m.index + m[0].length) : '';
    const items = resto.split('\n').map(l => l.replace(/^\s*[-•*·]\s*/, '').trim()).filter(Boolean);
    return { intro, items };
}
function descArmar(intro, items) {
    const lista = items.map(x => x.trim()).filter(Boolean);
    return (intro.trim() + (lista.length ? '\n\nCaracterísticas:\n' + lista.map(x => '- ' + x).join('\n') : '')).trim();
}
function descVistaHTML(intro, items) {
    if (!intro && !items.length) return '<p class="desc-vacia">Todavía no tiene descripción. El cliente solo ve el nombre y las fotos.</p>';
    return `${intro ? `<div class="desc-intro">${intro.split(/\n{2,}/).map(p => `<p>${_esc(p).replace(/\n/g, '<br>')}</p>`).join('')}</div>` : ''}
        ${items.length ? `<p class="desc-sub">Características</p><ul class="desc-items">${items.map(x => `<li><i class="fas fa-check"></i><span>${_esc(x)}</span></li>`).join('')}</ul>` : ''}`;
}
function bloqueDescProd(cp) {
    return `<div class="prod-blk desc-blk" id="descblk-${cp.id}">${descVer(cp)}</div>`;
}
function descVer(cp) {
    const { intro, items } = descPartes(cp.desc);
    const largo = intro.length > 380 || items.length > 6;
    return `<div class="var-cab"><p class="prod-blk-t"><i class="fas fa-align-left"></i> Descripción</p>
            <small class="var-ayuda">Así la ve el cliente en la web</small></div>
        <div class="desc-vista${largo ? ' corta' : ''}">${descVistaHTML(intro, items)}</div>
        ${largo ? `<button type="button" class="desc-toggle" onclick="this.previousElementSibling.classList.toggle('corta');this.innerHTML=this.previousElementSibling.classList.contains('corta')?'Ver toda <i class=&quot;fas fa-chevron-down&quot;></i>':'Ver menos <i class=&quot;fas fa-chevron-up&quot;></i>'">Ver toda <i class="fas fa-chevron-down"></i></button>` : ''}
        <button type="button" class="desc-editar" onclick="descEditar(${cp.id})"><i class="fas fa-pen"></i> ${intro || items.length ? 'Editar descripción' : 'Escribir descripción'}</button>`;
}
function descEditar(id) {
    const cp = _prodPorId(id), el = document.getElementById('descblk-' + id); if (!cp || !el) return;
    const { intro, items } = descPartes(cp.desc);
    el.classList.add('editando');
    el.innerHTML = `<div class="var-cab"><p class="prod-blk-t"><i class="fas fa-pen"></i> Editando descripción</p></div>
        <div class="desc-ed">
            <div class="desc-ed-campos">
                <label class="desc-lbl" for="descIntro-${id}"><b>1. Qué es y para qué sirve</b><small>2 o 3 renglones. Dejá un renglón en blanco para separar párrafos.</small></label>
                <textarea id="descIntro-${id}" class="desc-intro-in" rows="4" placeholder="Ej: Pileta inflable familiar ideal para el verano…">${_esc(intro)}</textarea>
                <div class="desc-lbl"><b>2. Características</b><small>Una por renglón: medida, material, qué incluye, edad…</small></div>
                <ul class="desc-items-ed" id="descItems-${id}">${items.map(x => descItemEd(x)).join('')}</ul>
                <button type="button" class="desc-item-add" onclick="descItemNuevo(${id})"><i class="fas fa-plus"></i> Agregar característica</button>
            </div>
            <div class="desc-previa">
                <p class="desc-previa-t"><i class="fas fa-eye"></i> Así se ve en la web</p>
                <div class="desc-vista" id="descPrevia-${id}">${descVistaHTML(intro, items)}</div>
            </div>
        </div>
        <div class="desc-acc">
            <button type="button" class="desc-cancelar" onclick="descCancelar(${id})">Cancelar</button>
            <button type="button" class="desc-guardar" onclick="descGuardar(${id})"><i class="fas fa-check"></i> Guardar</button>
        </div>`;
    const ta = el.querySelector('.desc-intro-in');
    const crecer = () => { ta.style.height = 'auto'; ta.style.height = ta.scrollHeight + 'px'; };
    ta.addEventListener('input', () => { crecer(); descPrevia(id); }); crecer();
    el.querySelector('.desc-items-ed').addEventListener('input', () => descPrevia(id));
    el.querySelector('.desc-items-ed').addEventListener('keydown', e => {
        if (e.target.matches('.desc-item-in') && e.key === 'Enter') { e.preventDefault(); descItemNuevo(id, e.target.closest('li')); }
        if (e.target.matches('.desc-item-in') && e.key === 'Backspace' && !e.target.value) { const li = e.target.closest('li'), ant = li.previousElementSibling; if (ant) { e.preventDefault(); li.remove(); ant.querySelector('input').focus(); descPrevia(id); } }
    });
    el.scrollIntoView({ block: 'start', behavior: 'smooth' });
    ta.focus({ preventScroll: true });
}
function descItemEd(x) {
    return `<li><i class="fas fa-check" aria-hidden="true"></i><input class="desc-item-in" value="${_esc(x)}" placeholder="Ej: Medida: 1,83 m" aria-label="Característica">
        <button type="button" class="desc-item-del" onclick="const u=this.closest('ul');this.closest('li').remove();u.dispatchEvent(new Event('input'))" aria-label="Quitar"><i class="fas fa-xmark"></i></button></li>`;
}
function descItemNuevo(id, despuesDe) {
    const ul = document.getElementById('descItems-' + id); if (!ul) return;
    const t = document.createElement('template'); t.innerHTML = descItemEd('').trim();
    const li = t.content.firstChild;
    if (despuesDe) despuesDe.after(li); else ul.appendChild(li);
    li.querySelector('input').focus();
}
function descLeer(id) {
    const ta = document.getElementById('descIntro-' + id), ul = document.getElementById('descItems-' + id);
    return { intro: ta ? ta.value : '', items: ul ? [...ul.querySelectorAll('.desc-item-in')].map(i => i.value).filter(x => x.trim()) : [] };
}
function descPrevia(id) { const p = document.getElementById('descPrevia-' + id); if (p) { const d = descLeer(id); p.innerHTML = descVistaHTML(d.intro.trim(), d.items); } }
function descGuardar(id) {
    const cp = _prodPorId(id), el = document.getElementById('descblk-' + id); if (!cp || !el) return;
    const d = descLeer(id), antes = cp.desc;
    cp.desc = descArmar(d.intro, d.items);
    el.classList.remove('editando'); el.innerHTML = descVer(cp);
    avisoMaq('Descripción guardada', () => { cp.desc = antes; el.innerHTML = descVer(cp); });
}
function descCancelar(id) { const cp = _prodPorId(id), el = document.getElementById('descblk-' + id); if (cp && el) { el.classList.remove('editando'); el.innerHTML = descVer(cp); } }

// ═════════════════════ FOTOS: soltar en cualquier parte de la ventana ═════════════════════
// Si la ventana de Fotos está abierta, soltar una foto en cualquier lado la sube (y nunca abre la imagen en lugar del CRM).
(function () {
    const esArchivo = e => e.dataTransfer && [...(e.dataTransfer.types || [])].includes('Files');
    const fotosAbiertas = () => typeof _fotosProd !== 'undefined' && _fotosProd && document.getElementById('modalForm')?.classList.contains('active') && document.getElementById('fotosGrid');
    document.addEventListener('dragover', e => { if (!esArchivo(e)) return; e.preventDefault(); if (fotosAbiertas()) document.querySelector('.fotos-zona')?.classList.add('sobre'); });
    document.addEventListener('dragleave', e => { if (!e.relatedTarget) document.querySelector('.fotos-zona')?.classList.remove('sobre'); });
    document.addEventListener('drop', e => {
        if (!esArchivo(e)) return; e.preventDefault();
        document.querySelector('.fotos-zona')?.classList.remove('sobre');
        if (e.defaultPrevented && e.target.closest && e.target.closest('.fotos-wrap, .var-foto')) return;   // ya lo manejó la zona
        if (fotosAbiertas()) subirArchivosFotos(e.dataTransfer.files);
    });
    // Al cerrar Fotos, la lista de productos muestra la foto principal nueva
    const cerrarOrig = window.cerrarModal;
    window.cerrarModal = function () { const habia = typeof _fotosProd !== 'undefined' && _fotosProd; cerrarOrig.apply(this, arguments); if (habia && typeof filtrarProductos === 'function' && seccionActual === 'productos') filtrarProductos(); };
})();

// La barra de la sección se pega justo debajo del encabezado (mide su alto real, que cambia con el logo y la fuente)
(function () {
    const fijar = () => { const t = document.querySelector('.panel-top'); if (t) document.documentElement.style.setProperty('--top-h', Math.round(t.getBoundingClientRect().height) - 1 + 'px'); };
    fijar(); addEventListener('resize', fijar);
    if (window.ResizeObserver) { const t = document.querySelector('.panel-top'); if (t) new ResizeObserver(fijar).observe(t, { box: 'border-box' }); }   // con el borde: también cuando cambia el área segura del iPhone
})();
