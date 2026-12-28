// ============================================================
//  CRM VSB — datos reales para la interfaz nueva (23/12/2026)
//  La interfaz habla con crm()/crmW() en «su idioma» (inicio, update Pedidos, productos_save, fotos…).
//  Acá se traduce cada pedido al servidor de VSB (Codigo.gs) y las respuestas al formato de la interfaz.
//  Necesita vsb-conexion.js (vsb, vsbLogin, vsbSesionInicial, vsbSalir) y ../confianza.js.
// ============================================================
(function () {
    // panel-ops.html (o ?modo=ops) → Operaciones: el mismo CRM sin facturación, ganancia ni dólar
    // Carpeta de estos archivos (el CRM se abre desde /crm/panel.html y /crm/panel-ops.html)
    const BASE = new URL('.', document.currentScript.src).href;
    window.MODO_OPS = /panel-ops\.html$/.test(location.pathname) || new URLSearchParams(location.search).get('modo') === 'ops';
    if (window.MODO_OPS) document.documentElement.classList.add('modo-ops');

    const slug = s => String(s || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
    const num = v => parseInt(String(v == null ? '' : v).replace(/[^\d]/g, ''), 10) || 0;
    // Importes: el servidor los manda como 42999.1, "254997" o "42.999,10" → pesos enteros
    const plata = v => {
        if (typeof v === 'number') return Math.round(v) || 0;
        let t = String(v == null ? '' : v).replace(/[^\d.,]/g, '');
        if (/^\d+([.,]\d{1,2})?$/.test(t)) t = t.replace(',', '.');
        else t = t.replace(/\./g, '').replace(',', '.');
        return Math.round(parseFloat(t)) || 0;
    };
    // Los ids se usan dentro de botones: solo letras, números y : | _ - (nunca texto escrito por un comprador)
    const idSeguro = t => String(t == null ? '' : t).replace(/[^A-Za-z0-9:|_-]/g, '');
    const huellaTxt = t => { let a = 5381, b = 52711; for (const ch of String(t)) { const c = ch.charCodeAt(0); a = (a * 33 ^ c) >>> 0; b = (b * 31 + c) >>> 0; } return a.toString(36) + b.toString(36); };
    const urlSegura = u => /^https:\/\/[^\s'"<>`\\]+$/.test(String(u || '')) ? String(u) : '';
    // COSTO: en VSB el costo de cada variante está cargado en «SKU» (columna SKU_costo), en dólares (confirmado por el dueño, 23/12).
    // Se usa el número del principio: «14.89» → 14,89 · «45vidrio» → 45 · «105 0ao» → 105 · «20,6segunda» → 20,6.
    // Lo que empieza con letras («fd65y») o es un código largo de 4 cifras o más («9732») no es un costo.
    const costoUsd = sku => {
        const m = String(sku == null ? '' : sku).trim().match(/^(\d+(?:[.,]\d+)?|[.,]\d+)/);
        if (!m) return 0;
        const n = parseFloat(m[1].replace(',', '.'));
        return n > 0 && n < 1000 ? n : 0;
    };
    const sinHash = u => String(u || '').split('#')[0];
    const fallo = (r, txt) => { throw new Error((r && r.error && r.error !== 'auth' ? r.error : '') || txt || 'No se pudo guardar'); };
    async function ok(params, txt) { const r = await vsb(params); if (!r || r.ok === false) fallo(r, txt); return r; }

    // ═════════════ PEDIDOS ═════════════
    const COBRADO = /^(confirmado|en camino|entregado)$/i;
    function pagoTxt(m) {
        const s = String(m || '').toLowerCase();
        return /mercado ?pago/.test(s) ? 'Mercado Pago' : /transfer/.test(s) ? 'Transferencia' : /efectivo/.test(s) ? 'Efectivo' : /mano/.test(s) ? 'Cargado a mano' : (m || '');
    }
    function utmDe(u, k) { const m = String(u || '').match(new RegExp('(?:^|[&?])' + k + '=([^&]*)')); return m ? decodeURIComponent(m[1]) : ''; }
    // «1x Producto · Variante, 2x Otro, Envío GBA 3» → ítems (solo si hay uno, con su precio real)
    function itemsDe(txt, total) {
        const partes = String(txt || '').split(/,\s(?=\d+\s*x\s)/i).map(s => s.replace(/,\s*Env[ií]o.*$/i, '').trim()).filter(Boolean);
        if (partes.length !== 1) return '';
        const m = partes[0].match(/^(\d+)\s*x\s*(.+)$/i); if (!m) return '';
        const q = +m[1] || 1;
        return JSON.stringify([{ n: m[2], q, u: Math.round(plata(total) / q) }]);
    }
    // Pedidos viejos guardaban el detalle como lista JSON: se pasa al texto de siempre («2x Producto · Variante»)
    function detalleTxt(t) {
        t = String(t || '').trim(); if (t.charAt(0) !== '[') return t;
        try { return JSON.parse(t).map(i => (parseInt(i.qty || i.cantidad || 1, 10) || 1) + 'x ' + [i.nombre, i.color, i.talle].map(x => String(x || '').trim()).filter(Boolean).join(' · ')).join(', '); }
        catch (e) { return t; }
    }
    function aPedido(r) {
        r = { ...r, productos: detalleTxt(r.productos) };
        const web = r.fuente !== 'mp';
        const id = idSeguro(web ? 'row:' + r._row + '|' + (r.orderNumber || '') : 'mp:' + r._mpId);
        const est = String(r.estado || 'Pendiente').trim();
        const entrega = String(r.metodoEntrega || '').trim();
        const retiro = !entrega || /retir/i.test(entrega);
        const cliente = web ? [r.nombre, r.apellido].filter(Boolean).join(' ').trim() : String(r.nombre || '').trim();
        const dir = web
            ? [[r.calle, r.numeroCalle].filter(Boolean).join(' ') + (r.piso ? ', ' + r.piso : ''), r.localidad].filter(Boolean).join(', ') + (r.cp ? ' (CP ' + r.cp + ')' : '')
            : String(r.direccion || '');
        const obsCruda = String(r.observaciones || r.obs || '');
        const mComp = obsCruda.match(/^Comprobante:\s*(\S+)\s*\|?\s*/);
        const nota = mComp ? obsCruda.slice(mComp[0].length) : obsCruda;
        const comp = urlSegura(r['URL Comprobante'] || r.comprobante || (mComp && mComp[1]));
        const pago = pagoTxt(web ? r.metodoPago : (r.manual === true || r.manual === 'true' ? 'Cargado a mano' : r.metodoPago));
        return {
            id, fecha: r.timestamp || r.Fecha || '', cliente, telefono: String(r.telefono || ''), email: String(r.email || ''), dni: String(r.dni || ''),
            detalle: r.productos || '', monto: String(plata(r.total)), estado: /entreg/i.test(est) ? 'Entregado' : /cancel/i.test(est) ? 'Cancelado' : 'Pendiente',
            notas: nota, envio: retiro ? 'No' : 'Sí', entrega: retiro ? 'Retira' : entrega, enviocobrado: '',
            enviomonto: web ? '' : String(plata(r.envio) || ''), direccion: retiro ? '' : dir,
            origen: 'web', pago, pagoestado: COBRADO.test(est) ? 'Pagado' : (comp ? 'Comprobante recibido' : ''),
            pagomp: COBRADO.test(est) ? '' : String(r.pagoMP || ''), seborra: String(r.seBorraEl || ''), pagodet: est !== 'Pendiente' && !COBRADO.test(est) && !/cancel/i.test(est) ? 'Estado: ' + est : '',
            items: itemsDe(r.productos, r.total), comprobante: comp, mpid: '', factura: '', costo: '',
            utmsource: utmDe(r.utm, 'utm_source'), utmmedium: utmDe(r.utm, 'utm_medium'), utmcampaign: utmDe(r.utm, 'utm_campaign'),
            conocio: r.conocio || '', clienteid: '', seguimiento: r.seguimiento || '',
            _v: { base: (() => {
                    const total = plata(r.total), dev = plata(r.reembolsoParcial), sub = plata(r.subtotal);
                    return sub > 0 ? Math.max(0, Math.min(total, sub - plata(r.descuento)) - dev) : Math.max(0, total - plata(r.envio) - dev);
                  })(),
                  fuente: web ? 'web' : 'mp', row: r._row, orden: r.orderNumber || '', mpId: r._mpId, est,
                  nombre: r.nombre || '', apellido: r.apellido || '', calle: r.calle || '', numero: r.numeroCalle || '', piso: r.piso || '',
                  localidad: r.localidad || '', provincia: r.provincia || '', cp: r.cp || '', entrega: retiro ? 'Retira en el depósito' : entrega,
                  nota: nota, direccion: dir }
        };
    }
    const pedidoPorId = id => (window.pedidos || (typeof pedidos !== 'undefined' ? pedidos : [])).find(p => String(p.id) === String(id));
    // Estado de la interfaz (Pendiente / Entregado / Cancelado + pago) → estado de VSB
    function estadoVsb(p, cambios) {
        if ('estado' in cambios) {
            const e = cambios.estado;
            if (e === 'Entregado') return 'Entregado';
            if (e === 'Cancelado') return 'Cancelado';
            return (p && p.pagoestado === 'Pagado') ? 'Confirmado' : 'Pendiente';
        }
        if ('pagoestado' in cambios) return cambios.pagoestado === 'Pagado' ? 'Confirmado' : 'Pendiente';
        return null;
    }
    // Cambios de estado recién hechos. Si justo llega una lectura que salió antes de guardar (o la copia local),
    // el pedido no vuelve a «Pendiente»: durante 2 minutos manda lo que se tocó acá.
    const _recientes = {};
    const guardarCopiaPedidos = () => setTimeout(() => { try { if (typeof cacheSet === 'function') cacheSet('pedidos', pedidos); } catch (e) {} }, 0);
    function ponerEst(o, est) {   // acomoda un pedido ya armado a un estado de VSB
        o._v.est = est;
        o.estado = /entreg/i.test(est) ? 'Entregado' : /cancel/i.test(est) ? 'Cancelado' : 'Pendiente';
        o.pagoestado = COBRADO.test(est) ? 'Pagado' : (o.comprobante ? 'Comprobante recibido' : '');
        if (COBRADO.test(est)) o.pagomp = '';
        if (!/cancel/i.test(est)) o.seborra = '';
    }
    // ── Mercado Pago: el estado real del pago se le pregunta al servidor (que consulta a Mercado Pago) ──
    const esMPSinPagar = p => p && p._v && p._v.fuente === 'mp' && p.pago === 'Mercado Pago' && p.estado === 'Pendiente' && p.pagoestado !== 'Pagado';
    const _mpVisto = {};   // última consulta de cada pedido (no más de una por minuto)
    function repintarPedido(id) {
        try {
            if (seccionActual === 'pedidos' && document.getElementById('buscarPed')) filtrarPedidos();
            if (document.getElementById('modalForm').classList.contains('active') && document.getElementById('modalTitulo').textContent === 'Compra web'
                && document.querySelector('#modalBody .pw-copiar-todo[onclick*="' + id + '"]')) _verPedido(id);
        } catch (e) {}
    }
    // Devuelve lo que contestó el servidor. Si Mercado Pago lo muestra aprobado, el servidor ya lo dejó pagado: acá solo se refleja.
    async function consultarMP(p) {
        _mpVisto[p.id] = Date.now();
        const r = await vsb({ action: 'mp_pedido_estado', id: p._v.mpId });
        if (!r || r.ok === false || !r.mp) return r;
        const act = pedidoPorId(p.id) || p;
        if (r.pagado && !COBRADO.test(act._v.est)) {
            _recientes[p.id] = { est: r.estado, hasta: Date.now() + 120000 };
            ponerEst(act, r.estado); if (act !== p) ponerEst(p, r.estado);
            guardarCopiaPedidos(); repintarPedido(p.id);
        } else if (!r.pagado && (act.pagomp || '') !== (r.pagoMP || '')) {
            act.pagomp = p.pagomp = r.pagoMP || '';
            guardarCopiaPedidos(); repintarPedido(p.id);
        }
        return r;
    }
    // Sin avisar nada: al abrir un pedido y cada 5 minutos con el CRM a la vista (por si el aviso de Mercado Pago no llegó)
    function consultarMPCallado(p) {
        if (!esMPSinPagar(p) || Date.now() - (_mpVisto[p.id] || 0) < 60000) return;
        consultarMP(p).catch(() => {});
    }
    let _verPedido = id => {};
    function vigilarPagosMP() {
        _verPedido = window.verPedidoWeb;
        window.verPedidoWeb = function (id) { const r = _verPedido.apply(this, arguments); try { consultarMPCallado(pedidoPorId(id)); } catch (e) {} return r; };
        const ronda = () => {
            if (document.hidden || document.body.classList.contains('bloqueado') || document.body.classList.contains('relogin')) return;
            let lista = []; try { lista = (typeof pedidos !== 'undefined' ? pedidos : []).filter(esMPSinPagar).slice(0, 6); } catch (e) {}
            lista.forEach((p, i) => setTimeout(() => consultarMPCallado(p), i * 2500));
        };
        setInterval(ronda, 300000);
        document.addEventListener('visibilitychange', () => { if (!document.hidden) setTimeout(ronda, 1500); });
        // Al abrir (apenas hay sesión): la primera ronda y, una sola vez, la revisión general del servidor
        // (pagos aprobados sin anotar, links vencidos, cancelados viejos)
        const alAbrir = setInterval(() => {
            if (document.body.classList.contains('bloqueado')) return;
            clearInterval(alAbrir); ronda();
            setTimeout(() => vsb({ action: 'mp_conciliar' }).catch(() => {}), 4000);
        }, 3000);
    }
    function conRecientes(r) {
        const p = aPedido(r), rec = _recientes[p.id];
        if (!rec) return p;
        if (p._v.est === rec.est || Date.now() > rec.hasta) { delete _recientes[p.id]; return p; }
        return aPedido({ ...r, estado: rec.est });
    }
    async function guardarEstado(p, est) {
        const v = p._v, estAntes = v.est, recAntes = _recientes[p.id];
        _recientes[p.id] = { est, hasta: Date.now() + 120000 };
        try {
            if (v.fuente === 'mp') {
                const r = await ok({ action: 'update', tab: 'Pedidos', id: v.mpId, estado: est });
                if (r.updated === false) fallo(null, 'No encontré el pedido en el servidor: tocá actualizar.');
            } else await ok({ action: 'ext_pedido_update', row: String(v.row), campo: 'estado', valor: est, orderNumber: v.orden });
        } catch (e) {
            if (recAntes) _recientes[p.id] = recAntes; else delete _recientes[p.id];
            const act = pedidoPorId(p.id); if (act && act !== p) ponerEst(act, estAntes);   // la lista se recargó en el medio: vuelve como estaba
            throw e;
        }
        v.est = est;
        const act = pedidoPorId(p.id); if (act && act !== p) ponerEst(act, est);
        guardarCopiaPedidos();
    }
    // Adjuntar el comprobante de una transferencia (foto o PDF que mandó el cliente): sin eso el servidor no deja marcarla pagada.
    function elegirArchivo(accept) {
        return new Promise(res => {
            const inp = document.createElement('input'); inp.type = 'file'; inp.accept = accept; inp.style.display = 'none';
            inp.onchange = () => { res(inp.files && inp.files[0] || null); inp.remove(); };
            inp.addEventListener('cancel', () => { res(null); inp.remove(); });
            document.body.appendChild(inp); inp.click();
        });
    }
    function archivoParaSubir(file) {   // las fotos se achican a 1600 px antes de subir
        return new Promise((resolve, reject) => {
            const leerB = (blob, mime) => { const r = new FileReader(); r.onload = () => resolve({ base64: r.result, mime }); r.onerror = () => reject(new Error('No se pudo leer el archivo')); r.readAsDataURL(blob); };
            if (!/^image\/(jpeg|png|webp)$/.test(file.type)) return leerB(file, file.type || 'application/pdf');
            const img = new Image(), url = URL.createObjectURL(file);
            img.onload = () => {
                const k = Math.min(1, 1600 / Math.max(img.naturalWidth, img.naturalHeight));
                const c = document.createElement('canvas'); c.width = Math.round(img.naturalWidth * k); c.height = Math.round(img.naturalHeight * k);
                c.getContext('2d').drawImage(img, 0, 0, c.width, c.height); URL.revokeObjectURL(url);
                c.toBlob(b => b ? leerB(b, 'image/jpeg') : leerB(file, file.type), 'image/jpeg', 0.85);
            };
            img.onerror = () => { URL.revokeObjectURL(url); leerB(file, file.type); };
            img.src = url;
        });
    }
    async function adjuntarComprobante(p) {
        const file = await elegirArchivo('image/*,application/pdf'); if (!file) return false;
        if (!/^(image\/(jpeg|png|webp|heic)|application\/pdf)$/.test(file.type)) fallo(null, 'Elegí una foto o un PDF.');
        const a = await archivoParaSubir(file);
        if (a.base64.length > 6500000) fallo(null, 'El archivo es muy grande (máximo 4 MB).');
        const r = await ok({ action: 'ext_pedido_comprobante', row: String(p._v.row), orderNumber: p._v.orden, fileBase64: a.base64, fileMimeType: a.mime }, 'No se pudo subir el comprobante.');
        p.comprobante = urlSegura(r.url) || p.comprobante;
        if (!COBRADO.test(p._v.est)) p.pagoestado = 'Comprobante recibido';
        guardarCopiaPedidos();
        return true;
    }

    // ═════════════ CLIENTES ═════════════
    const norm = s => String(s || '').trim().toLowerCase();
    const tel = s => String(s || '').replace(/\D/g, '').slice(-8);
    function unirClientes(fichas, peds) {
        const lista = fichas.map(c => ({ empresa: '', tipo: '', ...c, id: idSeguro(c.id) }));
        const buscar = p => lista.find(c => (p.email && norm(c.email) === norm(p.email)) || (tel(p.telefono) && tel(c.telefono) === tel(p.telefono))
            || (!c.email && !c.telefono && p.cliente && norm(c.nombre) === norm(p.cliente)));
        peds.forEach(p => {
            let c = buscar(p);
            if (!c && (p.email || p.telefono || p.cliente)) {
                c = { id: 'ped:' + huellaTxt(norm(p.email) || tel(p.telefono) || norm(p.cliente)), fecha: p.fecha, nombre: p.cliente, telefono: p.telefono, email: p.email,
                      empresa: '', ciudad: p._v.localidad || '', notas: '', origen: 'web', tipo: '', _dePedidos: true };
                lista.push(c);
            }
            if (c) p.clienteid = c.id;
        });
        return lista;
    }

    // ═════════════ PRODUCTOS ═════════════
    // Cada producto de la interfaz guarda sus variantes con la fila real del servidor (_sheet/_row)
    const grupos = new Map();   // id de la interfaz → { cat, nombre, filas: [...] }
    function armarProductos(filas, publicos) {
        const porClave = new Map();
        filas.forEach(f => { const k = f._sheet + '|' + String(f.nombre).trim(); if (!porClave.has(k)) porClave.set(k, []); porClave.get(k).push(f); });
        const pub = new Map((publicos || []).map(p => [norm(p.categoria) + '|' + norm(p.nombre), p]));
        const cats = {}; let id = 0; grupos.clear();
        const lista = [...porClave.values()].map(fs => {
            const f0 = fs[0], cat = f0._sheet, nombre = String(f0.nombre).trim(), k = slug(cat); cats[k] = cat;
            const p = pub.get(norm(cat) + '|' + norm(nombre));
            const fotosVar = f => (f.imagenes && f.imagenes.length ? f.imagenes : (f.imagen ? [f.imagen] : [])).map(sinHash);
            const imgs = (p && p.imagenes && p.imagenes.length ? p.imagenes : fotosVar(f0)).map(sinHash);
            id++; grupos.set(id, { cat, nombre, filas: fs });
            return { id, name: nombre, category: k, price: plata(f0.precio), icon: 'fa-box', badge: '', imgs, folder: nombre, catFolder: cat,
                desc: f0.descripcion || (p && p.descripcion) || '',
                variantes: fs.length === 1 && !String(f0.color || '').trim() && !String(f0.talle || '').trim() ? [] : fs.map(f => ({
                    nombre: [f.color, f.talle].map(x => String(x || '').trim()).filter(Boolean).join(' · '),
                    precio: plata(f.precio), stock: f.stock === true || f.stock === 'true' || f.stock === 'TRUE', fotos: fotosVar(f), _f: f })) };
        });
        window.SANOU_PRODUCTOS = lista; window.SANOU_CAT_NAMES = cats; window.SANOU_EXTRA = { categorias: [], productos: [] };
        return lista.map(cp => {
            const fs = grupos.get(cp.id).filas, f0 = fs[0];
            const conStock = fs.some(f => f.stock === true || f.stock === 'true' || f.stock === 'TRUE');
            return { nombre: cp.name, precio: plata(f0.precio), stock: conStock, ml: '', destacado: !!f0.destacado && f0.destacado !== 'false',
                     costousd: (c => c ? String(c) : '')(costoUsd(f0.sku) || costoUsd((fs.find(f => costoUsd(f.sku)) || {}).sku)), cantidad: fs.length === 1 && f0.cantidad !== '' && f0.cantidad != null ? num(f0.cantidad) : '', sku: f0.sku || '' };
        });
    }
    const grupoPorNombre = n => { for (const [id, g] of grupos) if (norm(g.nombre) === norm(n)) return { id, ...g }; return null; };
    const campoFila = (f, campo, valor) => ok({ action: 'ext_producto_update', sheet: f._sheet, row: String(f._row), campo, valor: String(valor) });
    const esStock = f => f.stock === true || f.stock === 'true' || f.stock === 'TRUE';

    async function guardarCampoProducto(p) {
        const nombre = p.nombre, g = grupoPorNombre(nombre); if (!g) fallo(null, 'No encontré el producto: tocá actualizar.');
        const campo = Object.keys(p).find(k => !['action', 'tab', 'nombre'].includes(k)), valor = p[campo], f0 = g.filas[0];
        if (campo === 'precio') {
            const nuevo = num(valor); if (!nuevo) fallo(null, 'El precio tiene que ser mayor a $0');
            const viejo = plata(f0.precio);   // cambian las variantes que tenían el mismo precio que la principal
            for (const f of g.filas) if (plata(f.precio) === viejo) { await campoFila(f, 'precio', nuevo); f.precio = nuevo; }
        } else if (campo === 'stock') {
            const on = valor === true || valor === 'true';
            if (!on) { for (const f of g.filas) if (esStock(f)) { await campoFila(f, 'stock', false); f.stock = false; } }
            else if (!g.filas.some(esStock)) { await campoFila(f0, 'stock', true); f0.stock = true; }
        } else if (campo === 'cantidad') { await campoFila(f0, 'cantidad', String(valor).replace(/[^\d]/g, '')); f0.cantidad = valor; }
        else if (campo === 'sku') {
            await campoFila(f0, 'sku_costo', valor); f0.sku = valor;
            try { const fila = productos.find(x => norm(x.nombre) === norm(nombre)); if (fila) fila.costousd = costoUsd(valor) ? String(costoUsd(valor)) : ''; } catch (e) {}
        }
        else if (campo === 'destacado') { await campoFila(f0, 'destacado', valor ? 'true' : 'false'); }
        else if (campo === 'nombre') { await campoFila(f0, 'nombre', valor); g.filas.forEach(f => f.nombre = valor); }
        else fallo(null, 'Ese dato todavía no se puede guardar desde este CRM.');
        return { ok: true };
    }

    // ═════════════ FOTOS DEL PRODUCTO ═════════════
    const cpPorFolder = (cf, fo) => (window.SANOU_PRODUCTOS || []).find(x => x.folder === fo && (!cf || x.catFolder === cf));
    async function fotosSet(cp, urls) {
        const r = await ok({ action: 'producto_fotos_set', categoria: cp.catFolder, nombre: cp.folder, urls: JSON.stringify(urls) }, 'No se pudieron guardar las fotos');
        cp.imgs = (r.fotos || urls).map(sinHash); return r;
    }
    // La interfaz llama a esta función al subir (antes, en la maqueta, quedaba en memoria)
    window.maqFotoAgregar = async function (folder, dataUrl) {
        const cp = cpPorFolder(_fotosProd && _fotosProd.cf, folder); if (!cp) throw new Error('No encontré el producto');
        const r = await ok({ action: 'producto_foto_subir', categoria: cp.catFolder, nombre: cp.folder, data: dataUrl }, 'No se pudo subir la foto');
        cp.imgs = (r.fotos || cp.imgs.concat(r.url ? [r.url] : [])).map(sinHash);
    };

    // ═════════════ TRADUCTOR ═════════════
    let _borrados = [];   // productos sacados de la web (papelera de 3 días)
    async function leer(p) {
        const a = p && p.action;
        if (a === 'inicio') {
            const [rp, rc, rx] = await Promise.all([
                vsb({ action: 'ext_pedidos_listar', todos: 1 }),
                vsb({ action: 'list', tab: 'Clientes' }),
                vsb({ action: 'ext_productos_list' })]);
            if (!Array.isArray(rp)) return { ok: false, error: (rp && rp.error) || 'No se pudieron leer los pedidos' };
            const peds = rp.map(conRecientes).filter(p => p._v.est !== 'Eliminado')
                .sort((x, y) => String(y.fecha).localeCompare(String(x.fecha)));
            const clis = unirClientes((rc && rc.rows) || [], peds);
            let prods = [];
            if (rx && rx.rows) { try { await cargarProductos(); } catch (e) {} prods = armarProductos(rx.rows, typeof PRODUCTOS !== 'undefined' ? PRODUCTOS : []); }
            return { ok: true, datos: { Pedidos: peds, Clientes: clis, Seguimientos: [], Cotizaciones: [], Leads: [], productos: prods } };
        }
        if (a === 'list') {
            if (p.tab === 'Pedidos') { const r = await leer({ action: 'inicio' }); return { ok: r.ok, rows: r.ok ? r.datos.Pedidos : [] }; }
            if (p.tab === 'Clientes') { const r = await leer({ action: 'inicio' }); return { ok: r.ok, rows: r.ok ? r.datos.Clientes : [] }; }
            return { ok: true, rows: [] };
        }
        if (a === 'productos_list') {
            const rx = await vsb({ action: 'ext_productos_list' }); if (!rx || !rx.rows) return { ok: false, rows: [] };
            return { ok: true, rows: armarProductos(rx.rows, typeof PRODUCTOS !== 'undefined' ? PRODUCTOS : []) };
        }
        if (a === 'fotos_list') { const cp = cpPorFolder(p.catFolder, p.folder); return { ok: true, fotos: cp ? cp.imgs.slice() : [] }; }
        if (a === 'panel_login') return vsbLogin(p.h);
        if (a === 'panel_logout') { await vsbSalir(); return { ok: true }; }
        if (a === 'olvidarDispositivo' || a === 'loginDispositivo') return vsbLlamar({ action: a, dispositivo: p.dispositivo });
        if (a === 'push_token') return { ok: true, pt: '' };
        if (a === 'push_baja') return vsb({ action: 'push_desuscribir', endpoint: p.endpoint });
        if (a === 'comprobante_ver') return { ok: false, error: 'abrir' };
        // Lecturas de secciones que VSB no usa: vacías. Cualquier otra cosa desconocida NO se da por hecha.
        if (/^(mayorista_list|abandonos_list|eventos_stats)$/.test(a)) return { ok: true, rows: [] };
        return { ok: false, error: 'Función no disponible' };
    }

    async function escribir(p) {
        const a = p && p.action, tab = p && p.tab;
        // ── Pedidos ──
        if (tab === 'Pedidos' && a === 'update') {
            const ped = pedidoPorId(p.id); if (!ped) fallo(null, 'No encontré la compra: tocá actualizar.');
            const est = estadoVsb(ped, p);
            if (est && est !== ped._v.est) await guardarEstado(ped, est);
            const otros = Object.keys(p).filter(k => !['action', 'tab', 'id', 'estado', 'pagoestado', 'costo'].includes(k));
            if (otros.length && ped._v.fuente === 'mp') {   // venta cargada a mano: el resto de los datos se guarda igual
                const datos = {}; otros.forEach(k => datos[k] = p[k]);
                await ok({ action: 'update', tab: 'Pedidos', id: ped._v.mpId, ...datos });
            }
            return { ok: true, updated: true };
        }
        if (tab === 'Pedidos' && a === 'delete') {
            const ped = pedidoPorId(p.id); if (!ped) return { ok: true, deleted: true };
            await guardarEstado(ped, 'Eliminado'); return { ok: true, deleted: true };
        }
        if (tab === 'Pedidos' && a === 'add') {
            const est = p.estado === 'Entregado' ? 'Entregado' : p.estado === 'Cancelado' ? 'Cancelado' : (p.pagoestado === 'Pagado' || !p.pagoestado) ? 'Confirmado' : 'Pendiente';
            const r = await ok({ action: 'add', tab: 'Pedidos', cliente: p.cliente || '', telefono: p.telefono || '', detalle: p.detalle || '', monto: p.monto || '',
                estado: est, notas: p.notas || '', ...(p.conocio ? { conocio: p.conocio } : {}), ...(p.clienteid && !/^ped:/.test(p.clienteid) ? { clienteid: p.clienteid } : {}) });
            return { ok: true, id: idSeguro('mp:' + r.id) };
        }
        // ── Clientes ──
        if (tab === 'Clientes' && (a === 'add' || a === 'update' || a === 'delete')) {
            const { action, tab: _t, id, ...datos } = p;
            if (a === 'delete') { if (/^ped:/.test(id)) return { ok: true, deleted: true }; return ok({ action: 'delete', tab: 'Clientes', id }); }
            if (a === 'update' && !/^ped:/.test(id)) return ok({ action: 'update', tab: 'Clientes', id, ...datos });
            delete datos.cid;
            return ok({ action: 'add', tab: 'Clientes', ...datos });
        }
        // ── Productos ──
        if (a === 'productos_save') return guardarCampoProducto(p);
        if (a === 'prod_editar') {
            const g = grupos.get(Number(p.id)); if (!g) fallo(null, 'No encontré el producto');
            if (p.desc != null) await campoFila(g.filas[0], 'descripcion', p.desc);
            return { ok: true };
        }
        if (a === 'prod_agregar') {
            const cat = (window.SANOU_CAT_NAMES || {})[p.categoria] || p.categoria;
            const r = await ok({ action: 'ext_producto_agregar', sheet: cat, nombre: p.nombre, precio: p.precio, stock: 1 });
            return { ok: true, id: idSeguro(r.id) };
        }
        if (a === 'prod_borrar') {   // va a la papelera: se puede recuperar 3 días
            const g = grupos.get(Number(p.id)); if (!g) fallo(null, 'No encontré el producto');
            for (const f of g.filas) await ok({ action: 'ext_producto_eliminar', sheet: f._sheet, row: String(f._row), nombre: g.nombre });
            _borrados.push(g.nombre); return { ok: true };
        }
        if (a === 'prod_restaurar') {
            const cp = (window.SANOU_BORRADOS || []).find(x => String(x.id) === String(p.id));
            const pap = await ok({ action: 'ext_productos_papelera' });
            const ids = (pap.items || []).filter(it => cp && norm(it.nombre) === norm(cp.name)).map(it => it.id);
            if (!ids.length) fallo(null, 'Ya no está en la papelera (pasaron más de 3 días)');
            await ok({ action: 'ext_producto_restaurar', ids: ids.join(',') }); return { ok: true };
        }
        if (a === 'cat_agregar') { await ok({ action: 'ext_categoria_agregar', nombre: p.nombre }); return { ok: true, id: slug(p.nombre) }; }
        if (a === 'fotos_orden') { const cp = cpPorFolder(p.catFolder, p.folder); if (!cp) fallo(); return fotosSet(cp, String(p.orden).split(',').filter(Boolean)); }
        if (a === 'foto_borrar') { const cp = cpPorFolder(p.catFolder, p.folder); if (!cp) fallo(); return fotosSet(cp, cp.imgs.filter(u => u !== p.filename)); }
        // ── Notificaciones ──
        if (a === 'push_clave') { const r = await ok({ action: 'push_clave' }); return { ok: true, pub: r.clave }; }
        if (a === 'push_suscribir') {
            const r = await ok({ action: 'push_suscribir', endpoint: p.endpoint, panel: window.MODO_OPS ? 'ops' : 'crm', navegador: p.nombre || '' });
            try { if (r.secreto) await (await caches.open('vsb-push-estado')).put('/secreto', new Response(r.secreto)); } catch (e) {}
            return { ok: true, pt: '' };
        }
        if (a === 'push_probar') return ok({ action: 'push_probar' });
        fallo(null, 'Esta función todavía no está disponible en este CRM.');
    }

    // ═════════════ VARIANTES Y DESCRIPCIÓN (editor-producto.js) ═════════════
    // El editor cambia en pantalla al instante; acá se guarda y, si falla, vuelve como estaba.
    function engancharEditor() {
        const aviso = (t) => { try { avisoMaq(t); } catch (e) { alert(t); } };
        const partes = n => { const [c, ...t] = String(n || '').split(' · '); return { color: c.trim(), talle: t.join(' · ').trim() }; };
        const filaDe = (id, k) => { const cp = _prodPorId(id); return cp && cp.variantes[k]; };
        const _cambiar = window.varCambiar;
        window.varCambiar = async function (id, k, campo, valor) {
            const v = filaDe(id, k); if (!v) return;
            const antes = { ...v }; _cambiar(id, k, campo, valor);
            try {
                if (!v._f) {   // variante nueva: se crea en el servidor cuando tiene nombre
                    if (campo !== 'nombre' || !v.nombre) return;
                    const g = grupos.get(Number(id)), f0 = g.filas[0];
                    const r = await ok({ action: 'ext_variante_agregar', sheet: f0._sheet, row: String(f0._row), nombre: g.nombre, color: v.nombre, precio: String(v.precio || plata(f0.precio)), sku: '' });
                    v._f = { _sheet: f0._sheet, _row: '', nombre: g.nombre, color: v.nombre, precio: v.precio, stock: true };
                    aviso('Variante creada. Tocá actualizar para editarla más.');
                    return r;
                }
                if (campo === 'precio') { await campoFila(v._f, 'precio', v.precio); v._f.precio = v.precio; }
                else if (campo === 'stock') { await campoFila(v._f, 'stock', !!valor); v._f.stock = !!valor; }
                else if (campo === 'nombre') { const n = partes(v.nombre); await campoFila(v._f, 'color', n.color); if (n.talle !== String(v._f.talle || '').trim()) await campoFila(v._f, 'talle', n.talle); v._f.color = n.color; v._f.talle = n.talle; }
            } catch (e) { Object.assign(v, antes); varRepintar(id); aviso('No se guardó: ' + e.message); }
        };
        const _borrar = window.varBorrar;
        window.varBorrar = function (id, k) {
            const cp = _prodPorId(id), v = cp && cp.variantes[k]; if (!v) return;
            _borrar(id, k);   // se va de la pantalla con «Deshacer» por 5 s; recién ahí se borra (va a la papelera 3 días)
            setTimeout(async () => {
                if (cp.variantes.includes(v) || !v._f || !v._f._row) return;   // la recuperó con «Deshacer» o nunca se guardó
                try { await ok({ action: 'ext_producto_eliminar', sheet: v._f._sheet, row: String(v._f._row), nombre: cp.name }); }
                catch (e) { cp.variantes.splice(Math.min(k, cp.variantes.length), 0, v); varRepintar(id); aviso('No se borró: ' + e.message); }
            }, 5200);
        };
        const _precioTodas = window.varPrecioTodas;
        window.varPrecioTodas = function (id, btn) {
            _precioTodas(id, btn);
            const caja = btn.closest('.var-blk').querySelector('.var-todas'); if (!caja) return;
            const okBtn = caja.querySelector('.var-todas-ok'), aplicar = okBtn.onclick;
            const guardar = async () => {
                const cp = _prodPorId(id), antes = cp.variantes.map(v => v.precio); aplicar();
                try { for (const v of cp.variantes) if (v._f && plata(v._f.precio) !== v.precio) { await campoFila(v._f, 'precio', v.precio); v._f.precio = v.precio; } }
                catch (e) { cp.variantes.forEach((v, i) => v.precio = antes[i]); varRepintar(id); aviso('No se guardó: ' + e.message); }
            };
            okBtn.onclick = guardar;
            caja.querySelector('input').onkeydown = e => { if (e.key === 'Enter') guardar(); if (e.key === 'Escape') caja.remove(); };
        };
        window.varFotoArchivo = async function (id, k, file) {
            const cp = _prodPorId(id), v = cp && cp.variantes[k];
            if (!v || !file || !/^image\//.test(file.type)) return;
            if (!v._f || !v._f._row) { aviso('Tocá actualizar antes de ponerle foto a esta variante.'); return; }
            aviso('Subiendo foto…');
            try {
                const data = await redimensionarImg(file, 1600, 0.88);
                const r = await ok({ action: 'variante_foto_subir', sheet: v._f._sheet, row: String(v._f._row), color: v._f.color || '', data });
                v.fotos = (r.fotos || [r.url].concat(v.fotos || [])).filter(Boolean).map(sinHash); varRepintar(id); aviso('Foto agregada');
            } catch (e) { aviso('No se subió la foto: ' + e.message); }
        };
        const _descGuardar = window.descGuardar;
        window.descGuardar = async function (id) {
            const cp = _prodPorId(id); if (!cp) return;
            const antes = cp.desc; _descGuardar(id);
            try { await campoFila(grupos.get(Number(id)).filas[0], 'descripcion', cp.desc); }
            catch (e) { cp.desc = antes; const el = document.getElementById('descblk-' + id); if (el) el.innerHTML = descVer(cp); aviso('No se guardó la descripción: ' + e.message); }
        };
    }

    // ═════════════ GANANCIA ═════════════
    // Costo en dólares de un ítem de un pedido («Producto · Variante»): el de esa variante; si no tiene, el de otra del mismo producto.
    function costoUsdItem(nombreItem) {
        const [prod, ...resto] = String(nombreItem || '').split(' · '), vari = norm(resto.join(' · '));
        const g = grupoPorNombre(prod) || grupoPorNombre(nombreItem); if (!g) return 0;
        const etiqueta = f => norm([f.color, f.talle].map(x => String(x || '').trim()).filter(Boolean).join(' · '));
        const f = (vari && g.filas.find(x => etiqueta(x) === vari)) || g.filas[0];
        const c = costoUsd(f.sku) || costoUsd((g.filas.find(x => costoUsd(x.sku)) || {}).sku);
        const dv = typeof dolarValor === 'function' ? dolarValor() : 0, precio = plata(f.precio);
        return c && dv && precio && c * dv > precio * 1.5 ? 0 : c;   // más caro que el precio de venta: es un código, no un costo
    }
    function engancharGanancia() {
        // «1x Pileta 1,68 m · Azul, 2x Otro, Envío GBA 3» → ítems (las comas de las medidas no cortan; el envío no es un producto)
        window.parseDetalle = function (det) {
            const t = String(det || '').trim(); if (!t) return [];
            if (t.charAt(0) === '[') { try { return JSON.parse(t).map(i => ({ nombre: String(i.nombre || i.name || '').trim(), cantidad: parseInt(i.cantidad || i.qty || 1, 10) || 1 })).filter(i => i.nombre); } catch (e) {} }
            return t.split(/,\s+(?=\d+\s*x\s)/i).map(s => {
                const m = s.trim().replace(/,\s*Env[ií]o\b.*$/i, '').match(/^(\d+)\s*x\s+(.+)$/i); if (!m) return null;
                return { nombre: m[2].replace(/\s*\((?:RESERVA|Reserva|reserva)[^)]*\)\s*$/, '').trim(), cantidad: parseInt(m[1], 10) };
            }).filter(Boolean);
        };
        window.costoUsdDe = costoUsdItem;
        window.congelarCostos = async function () {};   // VSB no guarda el costo por pedido: se calcula con el dólar del día
        // Ganancia de un pedido = lo que pagó por los productos (sin envío ni devoluciones) − costo (SKU en dólares × dólar × cantidad)
        window.gananciaPedido = function (p) {
            const dv = dolarValor(), items = parseDetalle(p.detalle);
            let costo = 0, medible = items.length > 0 && dv > 0;
            items.forEach(it => { const c = costoUsdItem(it.nombre); if (!c) medible = false; costo += c * dv * (it.cantidad || 1); });
            costo = Math.round(costo);
            const venta = p._v ? p._v.base : numAR(p.monto), gan = venta - costo;
            return { costo, ganancia: gan, pct: venta > 0 ? Math.round(gan / venta * 100) : 0, medible, venta };
        };
    }

    // ═════════════ AJUSTES DE LA INTERFAZ PARA VSB ═════════════
    function ajustarInterfaz() {
        // Datos para la mensajería: un dato por renglón, sin los productos (igual que el CRM anterior)
        window.datosPedidoTxt = function (p) {
            const v = p._v || {}, L = [], add = (k, x) => { if (x) L.push(k + ': ' + x); };
            add('Nombre y apellido', p.cliente); add('DNI', p.dni); add('Teléfono', p.telefono); add('Email', p.email);
            if (p.envio === 'Sí') {
                add('Dirección', [v.calle, v.numero].filter(Boolean).join(' ') || v.direccion); add('Piso/Depto', v.piso);
                add('Localidad', v.localidad); add('Provincia', v.provincia); add('Código postal', v.cp);
            }
            add('Entrega', v.entrega || (p.envio === 'Sí' ? p.entrega : 'Retira en el depósito')); add('Nota', v.nota);
            return L.join('\n');
        };
        // Los comprobantes de VSB son links (Drive): se abren en otra pestaña
        window.verComprobante = url => { if (/^https?:/.test(url)) window.open(url, '_blank', 'noopener'); };
        window.cargarComprobantesMini = function (cont) {
            (cont || document).querySelectorAll('.pw-comp-mini[data-comp]').forEach(el => {
                const u = el.dataset.comp;
                el.innerHTML = /^https?:/.test(u) ? `<a class="panel-btn-add" href="${u.replace(/"/g, '&quot;')}" target="_blank" rel="noopener"><i class="fas fa-receipt"></i> Abrir el comprobante</a>` : '';
            });
        };
        // «Confirmar pago» de cualquier pedido sin pagar. Devuelve true si quedó pagado.
        //  · Mercado Pago: primero se le pregunta a Mercado Pago. Si lo muestra aprobado, queda pagado solo;
        //    si no (en proceso, rechazado, sin pago, pagó de menos), avisa antes y recién ahí deja confirmarlo a mano.
        //  · Transferencia: el servidor exige el comprobante, así que si falta se adjunta en el mismo paso.
        //  · yaPreguntado: viene del cartel «todavía no está pago» (ya tocó «Confirmar pago»): no se pregunta dos veces.
        window.marcarPagoRecibido = async function (id, yaPreguntado) {
            const p = pedidoPorId(id); if (!p) return false;
            if (p.pagoestado === 'Pagado') return true;
            try {
                if (p._v.fuente === 'mp' && p.pago === 'Mercado Pago') {
                    let r = null; try { r = await consultarMP(p); } catch (e) {}
                    if (r && r.ok && r.pagado) { if (typeof avisoMaq === 'function') avisoMaq('Mercado Pago lo muestra aprobado: quedó pagado.'); return true; }
                    const motivo = r && r.ok && r.mp ? 'Mercado Pago no muestra este pago como aprobado: ' + r.texto + '.'
                        : 'No pude consultar a Mercado Pago' + (r && r.error && r.error !== 'auth' ? ' (' + r.error + ')' : '') + '.';
                    if (!await confirmar(motivo + ' Revisalo en tu cuenta de Mercado Pago antes de seguir. ¿Lo confirmás igual como pagado?', 'Confirmar pago')) return false;
                } else if (p._v.fuente === 'web' && p.pago === 'Transferencia' && !p.comprobante) {
                    if (!await confirmar('Este pedido todavía no tiene el comprobante de la transferencia. Adjuntá la foto o el PDF y queda marcado como pagado.', 'Adjuntar comprobante')) return false;
                    if (!await adjuntarComprobante(p)) return false;
                } else if (!yaPreguntado) {
                    const txt = p.pago === 'Transferencia' ? '¿Confirmás que la transferencia ya está acreditada en tu cuenta?'
                        : p.pago === 'Efectivo' ? '¿Confirmás que ya cobraste este pedido en efectivo?' : '¿Confirmás que este pedido ya está pago?';
                    if (!await confirmar(txt, 'Confirmar pago')) return false;
                }
                await guardarPagoEstado(id, 'Pagado');
                return true;
            } catch (e) {
                alert((e && e.message) || 'No se pudo guardar. Reintentá.');
                try { if (seccionActual === 'pedidos') filtrarPedidos(); } catch (e2) {}
                return false;
            }
        };
        // Cartel al querer entregar un pedido sin pagar: mismo nombre que el botón, y lo trae ahí mismo.
        window.pedirPagoParaSeguir = async function (id) {
            if (!await confirmar('Este pedido todavía no está pago. Primero tocá «Confirmar pago».', 'Confirmar pago')) return false;
            return marcarPagoRecibido(id, true);
        };
        vigilarPagosMP();
        window.desconfirmarPago = async function (id) {
            if (!await confirmar('¿Volver el pago a "sin confirmar"?', 'Sí, deshacer')) return;
            const p = pedidoPorId(id);
            try { await guardarPagoEstado(id, p && p.comprobante ? 'Comprobante recibido' : 'Esperando transferencia'); }
            catch (e) { alert((e && e.message) || 'No se pudo guardar. Reintentá.'); }
        };
        window.copiarLinkProducto = function (id, btn) {
            const cp = (window.SANOU_PRODUCTOS || []).find(x => x.id === id); if (!cp) return;
            copiarLink('https://virtualshopbaires.com.ar/producto/' + slug(cp.name) + '/', btn);
        };
        // La clave se manda tal cual al servidor de VSB (que la compara con la suya); acá no se calcula nada
        window.huella = async t => t;
        const _salir = window.cerrarSesionPanel;
        window.cerrarSesionPanel = async function () { try { await vsbSalir(); } catch (e) {} vsbBorrarCopiaLocal(); return _salir(); };
    }

    // Copia local de clientes y pedidos (para que abra rápido): se borra al salir y cuando no hay sesión válida
    window.vsbBorrarCopiaLocal = function () {
        try { Object.keys(localStorage).forEach(k => { if (/^(sanou_(c|t)_|vsbcrm_|vsbops_)/.test(k)) localStorage.removeItem(k); }); } catch (e) {}
    };
    function cargar(src) { return new Promise((res, rej) => { const s = document.createElement('script'); s.src = src; s.onload = res; s.onerror = rej; document.body.appendChild(s); }); }
    let arrancado = false;
    async function arrancar() {
        if (arrancado) return; arrancado = true;
        // Lo que había guardado el CRM anterior en este navegador (pedidos y clientes) ya no se usa: se borra
        try { Object.keys(localStorage).forEach(k => { if (/^(vsbcrm_|vsbops_)/.test(k)) localStorage.removeItem(k); }); } catch (e) {}
        // Sin sesión en esta pestaña ni dispositivo de confianza: aparece la clave
        const hay = await vsbSesionInicial().catch(() => false);
        try { if (hay) localStorage.setItem('sanou_panel_ok', String(Date.now() + 864e5)), localStorage.setItem('sanou_auth', 'vsb');
              else { localStorage.removeItem('sanou_panel_ok'); localStorage.removeItem('sanou_auth'); vsbBorrarCopiaLocal(); } } catch (e) {}
        await cargar(BASE + 'panel.js?v=5');
        await cargar(BASE + 'editor-producto.js?v=4');
        window.crm = leer;
        window.crmW = async p => { const r = await escribir(p); if (r && r.ok === false) fallo(r); return r; };
        ajustarInterfaz(); engancharEditor(); engancharGanancia();
        await cargar(BASE + 'panel-mejoras.js?v=1');
        document.dispatchEvent(new Event('DOMContentLoaded'));
        try { pintarBotonNoti(); } catch (e) {}
        if ('serviceWorker' in navigator) navigator.serviceWorker.register('/crm/sw.js', { scope: '/crm/' }).catch(() => {});
    }
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', arrancar, { once: true }); else arrancar();
})();
