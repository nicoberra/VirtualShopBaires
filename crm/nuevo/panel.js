// ════════════════════════════════════════════════════════════════
//  PANEL / CRM SAN OU
// ════════════════════════════════════════════════════════════════

// URL del Apps Script del CRM (backend en Google Sheets)
const CRM_URL = 'https://script.google.com/macros/s/AKfycbxMW0TTu37oiDySEaGgF--ZLXoz3JNEWhoHvzGViQ4vVQMJGX5AeIi-9C4IcY1Uc1P2/exec';

// ─── CLAVE DE ACCESO (misma que el cotizador) ───────────────────
// El hash de la clave NO vive en el frontend: se verifica en el backend (Apps Script) contra la
// propiedad de script PANEL_PASS_HASH. Acá solo calculamos el hash de lo que se escribe y se lo
// mandamos al servidor para que diga si es correcto (así no se puede adivinar desde el código).
const PBKDF2_VUELTAS = 250000;
const PBKDF2_SAL = 'sanou::cotizador::v2';
const DIAS_RECORDAR = 30;

async function huella(txt) {
    const enc = new TextEncoder();
    const clave = await crypto.subtle.importKey('raw', enc.encode(txt), 'PBKDF2', false, ['deriveBits']);
    const bits = await crypto.subtle.deriveBits(
        { name: 'PBKDF2', salt: enc.encode(PBKDF2_SAL), iterations: PBKDF2_VUELTAS, hash: 'SHA-256' },
        clave, 256);
    return [...new Uint8Array(bits)].map(b => b.toString(16).padStart(2, '0')).join('');
}
function accesoVigente() {
    // Requiere sesión vigente Y tener guardada la clave (hash) para autorizar las llamadas al
    // backend. Si falta el hash (sesión vieja de antes de este cambio), pide la clave de nuevo.
    try { return parseInt(localStorage.getItem('sanou_panel_ok') || '0', 10) > Date.now() && !!localStorage.getItem('sanou_auth'); }
    catch (e) { return false; }
}
function desbloquear() {
    try { localStorage.setItem('sanou_panel_ok', String(Date.now() + DIAS_RECORDAR * 864e5)); } catch (e) {}
    // Sesión renovada con el CRM abierto (la clave se pidió encima): no se navega ni se cierra nada de lo que estaba en pantalla
    const enElLugar = document.body.classList.contains('relogin');
    document.body.classList.remove('bloqueado', 'relogin');
    if (enElLugar) return;
    navegar('panel');
}
async function cerrarSesionPanel() {
    await bajaAvisos();   // revoca el permiso de avisos de este dispositivo (antes de borrar la clave)
    try { const tok = localStorage.getItem('sanou_auth') || ''; if (tok.startsWith('ses_')) await crm({ action: 'panel_logout', tok }); } catch (e) {}   // anula la sesión en el servidor
    try { localStorage.removeItem('sanou_panel_ok'); localStorage.removeItem('sanou_auth'); } catch (e) {}
    try { if ('caches' in window) await caches.delete('sanou-push'); } catch (e) {}
    location.reload();
}
// Actualiza el CRM sin cerrar/abrir la app. Borra el cache local de datos para forzar traer
// TODO de nuevo del servidor y recarga (la sesión queda guardada, no vuelve a pedir la clave).
function refrescarPanel(btn){
    try { if (btn) btn.classList.add('girando'); } catch (e) {}
    try {
        Object.keys(localStorage).forEach(k => {
            if (k.indexOf('sanou_c_') === 0 || k.indexOf('sanou_t_') === 0) localStorage.removeItem(k);
        });
    } catch (e) {}
    setTimeout(() => location.reload(), 150);
}
let _verificando = false;
const _sinMovimiento = () => { try { return matchMedia('(prefers-reduced-motion: reduce)').matches; } catch (e) { return false; } };
// Ingreso "glass": cada carácter de la clave aparece como un punto que entra con un pop.
// La clave es la misma de siempre (sin largo fijo); solo cambia cómo se ve.
function pintarPuntosClave(nuevo) {
    const input = document.getElementById('claveInput');
    const cont = document.getElementById('glassPuntos');
    if (!input || !cont) return;
    const n = Math.min(input.value.length, 24);              // tope visual de puntos
    const puntos = cont.querySelectorAll('.glass-punto');
    const cursor = cont.querySelector('.glass-cursor');
    if (n > puntos.length) {
        for (let i = puntos.length; i < n; i++) {
            const d = document.createElement('span');
            d.className = 'glass-punto' + (nuevo ? ' nuevo' : '');
            cont.insertBefore(d, cursor);
        }
    } else {
        [...puntos].slice(n).forEach(d => d.remove());
    }
    document.getElementById('glassCampo').classList.toggle('con-texto', input.value.length > 0);
}
function estadoLock(estado) {
    const caja = document.getElementById('lockCaja');
    caja.classList.remove('error', 'sacudir');
    if (estado === 'error') { void caja.offsetWidth; caja.classList.add('error', 'sacudir'); }
    caja.classList.toggle('verificando', estado === 'verificando');
    caja.classList.toggle('ok', estado === 'ok');
}
async function probarClave() {
    if (_verificando) return;
    const input = document.getElementById('claveInput');
    const err = document.getElementById('claveError');
    const btn = document.getElementById('claveBtn');
    if (!input.value.trim()) return;
    _verificando = true; btn.disabled = true; btn.textContent = 'Verificando…';
    err.classList.remove('on');
    estadoLock('verificando');
    let entro = false;
    try {
        const h = await huella(input.value);
        let r = null;
        try { r = await crm({ action: 'panel_login', h: h }); } catch (e) {}
        if (r && r.ok) {
            entro = true;
            try { localStorage.setItem('sanou_auth', r.token || h); } catch (e) {}   // token de sesión (se anula al salir); el hash solo si el backend es viejo
            // Éxito: el campo se cierra en un ✓, la tarjeta brilla en verde y recién ahí entra.
            const campo = document.getElementById('glassCampo');
            campo.style.setProperty('--sx', (campo.offsetHeight / Math.max(campo.offsetWidth, 1)).toFixed(3));
            estadoLock('ok');
            document.getElementById('lockTitulo').textContent = 'Verificado correctamente';
            document.getElementById('lockSub').textContent = 'Entrando al panel…';
            btn.textContent = 'Listo';
            input.blur();
            setTimeout(desbloquear, _sinMovimiento() ? 250 : 950);
        }
        else if (r && r.error) { estadoLock('error'); err.textContent = r.error; err.classList.add('on'); }
        else if (!r) { estadoLock('error'); err.textContent = 'No se pudo verificar la clave (revisá la conexión).'; err.classList.add('on'); }
        else { estadoLock('error'); err.textContent = 'Clave incorrecta.'; err.classList.add('on'); input.value = ''; pintarPuntosClave(false); input.focus(); }
    } finally {
        _verificando = false;
        if (!entro) { btn.disabled = false; btn.textContent = 'Entrar'; }
    }
}

// Id estable a partir de un texto: el backend ignora un 'add' con un cid que ya existe (reintentos sin duplicar).
function cidDe(t){ let a = 5381, b = 52711; for (const ch of String(t)) { const c = ch.charCodeAt(0); a = (a * 33 ^ c) >>> 0; b = (b * 31 + c) >>> 0; } return 'c' + a.toString(36) + b.toString(36); }
function cidNuevo(){ return 'c' + Date.now().toString(36) + Math.floor(Math.random() * 1e9).toString(36); }

// ─── CONEXIÓN AL BACKEND (JSONP, con anti-caché) ────────────────
function crm(params) {
    return new Promise((resolve, reject) => {
        const cb = 'crmcb_' + Date.now() + Math.floor(Math.random() * 1e6);
        let _auth = ''; try { _auth = localStorage.getItem('sanou_auth') || ''; } catch (e) {}
        const qs = new URLSearchParams({ ...params, auth: _auth, callback: cb, _: Date.now() });
        const s = document.createElement('script');
        const limpiar = () => { delete window[cb]; s.remove(); };
        const to = setTimeout(() => { limpiar(); reject(new Error('timeout')); }, 20000);
        window[cb] = (data) => { clearTimeout(to); limpiar(); resolve(data); };
        s.onerror = () => { clearTimeout(to); limpiar(); reject(new Error('red')); };
        s.src = CRM_URL + '?' + qs.toString();
        document.body.appendChild(s);
    });
}

// Escrituras: si el backend responde ok:false (sesión vencida, límite, fila no encontrada) o
// no confirma el cambio, se trata como error. Así nunca se muestra "guardado" cuando no se guardó.
// La clave guardada en este dispositivo ya no vale (cambió la clave del CRM o venció):
// en vez de fallar en cada cambio, se borra la sesión y vuelve a pedir la clave (una sola vez).
let _sesionVencida = false;
function sesionVencida() {
    if (_sesionVencida) return; _sesionVencida = true;
    try { localStorage.removeItem('sanou_panel_ok'); localStorage.removeItem('sanou_auth'); } catch (e) {}
    alert('La sesión de esta compu ya no es válida (seguramente cambió la clave del CRM). Entrá de nuevo con la clave y volvé a hacer el cambio.');
    location.reload();
}
async function crmW(params) {
    const r = await crm(params);
    if (r && r.error === 'No autorizado') { sesionVencida(); return new Promise(() => {}); }   // la página se recarga: sin cartel de error extra
    if (!r || r.ok !== true) throw new Error((r && r.error) || 'Sin respuesta del servidor');
    if (r.updated === false || r.deleted === false || r.saved === false || r.guardado === false || r.borrada === false || r.ordenado === false)
        throw new Error('El servidor no encontró el registro');
    return r;
}

// ─── ESTADOS DE LA INTERFAZ (cargando / vacío / error) ──────────
// Cargando: skeleton con la forma del contenido (aparece recién a los 300 ms para no parpadear).
function skel(tipo) {
    const n = tipo === 'chico' ? 2 : 4;
    if (tipo === 'fotos') return `<div class="skel skel-fotos" role="status" aria-label="Cargando">${'<span class="skel-b skel-cuadro"></span>'.repeat(4)}</div>`;
    if (tipo === 'tablero') return `<div class="skel skel-tablero" role="status" aria-label="Cargando">${'<span class="skel-b skel-tarjeta"></span>'.repeat(4)}<span class="skel-b skel-ancho"></span><span class="skel-b skel-ancho"></span></div>`;
    return `<div class="skel" role="status" aria-label="Cargando">${('<div class="skel-fila"><span class="skel-b skel-l1"></span><span class="skel-b skel-l2"></span></div>').repeat(n)}</div>`;
}
// Vacío: ícono + qué va acá + la acción siguiente.
function vacio(icono, titulo, texto, boton, accion) {
    return `<div class="estado-vacio"><i class="fas ${icono}" aria-hidden="true"></i><h4>${titulo}</h4>${texto ? `<p>${texto}</p>` : ''}${boton ? `<button class="panel-btn-add" onclick="${accion}">${boton}</button>` : ''}</div>`;
}
// Error: mensaje claro + Reintentar.
function errorCarga(texto, accion) {
    return `<div class="panel-error"><i class="fas fa-triangle-exclamation" aria-hidden="true"></i> ${texto}<br><button class="panel-reintentar" onclick="${accion}"><i class="fas fa-rotate"></i> Reintentar</button></div>`;
}

// ─── ESTADO / NAVEGACIÓN ────────────────────────────────────────
let seccionActual = 'clientes';
let clientes = [];

const SECCIONES = [
    ['facturacion','$$','Facturación'], ['clientes','fa-users','Clientes'], ['productos','fa-screwdriver-wrench','Productos'],
    ['pedidos','fa-box','Pedidos'],
    ];
// Operaciones = el mismo CRM sin facturación ni ganancia (pedido de Nicolás 23/12)
if (window.MODO_OPS) { const k = SECCIONES.findIndex(x => x[0] === 'facturacion'); if (k >= 0) SECCIONES.splice(k, 1); }
const esCelu = () => { try { return matchMedia('(max-width:899px)').matches; } catch (e) { return false; } };
function navegar(sec, opts) {
    opts = opts || {};
    if (sec === 'mayorista') sec = 'productos';
    if (window.MODO_OPS && sec === 'facturacion') sec = 'panel';   // el mayorista ahora está dentro de cada producto
    const antes = seccionActual;
    seccionActual = sec;
    // Celular: cada sección se abre a pantalla completa con "‹ Inicio" arriba y queda en el historial,
    // así el "atrás" del teléfono y el gesto desde el borde izquierdo vuelven al inicio.
    document.body.classList.toggle('en-sec', sec !== 'panel');
    const t = SECCIONES.find(x => x[0] === sec); const st = document.getElementById('secTitulo'); if (st) st.textContent = t ? t[2] : '';
    if (esCelu()) {
        try {
            if (sec !== 'panel' && !opts.desdeHistorial) {
                if (history.state && history.state.sec) history.replaceState({ sec }, '', location.pathname + location.search);
                else history.pushState({ sec }, '', location.pathname + location.search);
            }
        } catch (e) {}
        const v = document.getElementById('vista');
        if (v && antes !== sec && !opts.sinAnim) { v.classList.remove('entra', 'vuelve'); void v.offsetWidth; v.classList.add(sec === 'panel' ? 'vuelve' : 'entra'); }
        window.scrollTo(0, 0);
    }
    document.querySelectorAll('.panel-nav-btn').forEach(b =>
        b.classList.toggle('active', b.dataset.sec === sec));
    if (sec === 'panel') renderDashboard();
    else if (sec === 'facturacion') renderFacturacion();
    else if (sec === 'clientes') renderClientes();
    else if (sec === 'productos') renderProductos();
    else if (sec === 'mayorista') renderMayorista();
    else if (sec === 'estadisticas') renderEstadisticas();
    else if (sec === 'cotizaciones') renderCotizador();
    else if (sec === 'pedidos') renderPedidos();
    else if (sec === 'marketing') renderMarketing();
    else if (sec === 'leads') renderLeads();
    else enConstruccion(sec);
}

// ─── PANEL / TABLERO ─────────────────────────────────────────────
let cotizaciones = [], _cotCargadas = false;
// Las cotizaciones con más de 3 semanas no se muestran ni cuentan (quedan guardadas en la planilla).
const COT_DIAS_VISIBLES = 21;
function cotVigentes(rows){ const lim = Date.now() - COT_DIAS_VISIBLES * 864e5; return (rows || []).filter(c => { const f = parseFechaCRM(c.fecha); return !f || f.getTime() >= lim; }); }
async function ensureCotizaciones(force){ if(_cotCargadas && !force) return; try{ const r=await crm({action:'list',tab:'Cotizaciones'}); if(r&&r.ok&&r.rows){ cotizaciones=cotVigentes(r.rows); cacheSet('cotizaciones',cotizaciones);} _cotCargadas=true; }catch(e){} }
// Montos en formato argentino: "$84.999" → 84999, "12.500,50" → 12501, número 12500.5 → 12501.
// (Antes se sacaba todo lo que no era dígito y "12.500,50" daba 1.250.050.)
// Costo en USD con coma decimal: "12,5" = 12.5 · "1.250" = 1250 · "12.5" = 12.5 (auditoría 10/12)
function usdAR(v){ let t = String(v == null ? '' : v).replace(/[^\d.,]/g, ''); if (t.includes(',')) t = t.replace(/\./g, '').replace(',', '.'); else if (/^\d{1,3}(\.\d{3})+$/.test(t)) t = t.replace(/\./g, ''); return parseFloat(t) || 0; }
function numAR(v){
    if (typeof v === 'number') return isFinite(v) ? Math.round(v) : 0;
    let s = String(v == null ? '' : v).replace(/[^\d.,]/g, '');
    if (!s) return 0;
    if (s.includes(',')) s = s.replace(/\./g, '').replace(',', '.');
    else if (/^\d{1,3}(\.\d{3})+$/.test(s)) s = s.replace(/\./g, '');
    const n = parseFloat(s); return isNaN(n) ? 0 : Math.round(n);
}
function sumaMontos(arr){ return arr.reduce((s,x)=>s+numAR(x.monto),0); }
// Búsqueda: texto normal o, si escribiste números, los dígitos (así "11 3175" encuentra "1131751517").
function coincideBusq(texto, q){
    const t = String(texto == null ? '' : texto).toLowerCase();
    if (t.includes(q)) return true;
    const dq = q.replace(/\D/g, '');
    return dq.length >= 3 && /^[\d\s()+.-]+$/.test(q) && t.replace(/\D/g, '').includes(dq);
}
function fmtMoney(n){ return '$'+Number(n||0).toLocaleString('es-AR'); }

// ── Caché local (para abrir al instante y refrescar en 2do plano) ──
function cacheGet(k){ try{ const v=localStorage.getItem('sanou_c_'+k); return v?JSON.parse(v):null; }catch(e){ return null; } }
function cacheSet(k,d){ try{ localStorage.setItem('sanou_c_'+k, JSON.stringify(d)); localStorage.setItem('sanou_t_'+k, String(Date.now())); }catch(e){} }
// ¿Los datos de esta tabla se trajeron hace poco? Evita re-descargar de Google
// en cada pantalla (esa era la causa principal de las trabas al cambiar de sección).
function cacheFresco(k, seg){ try{ const t=parseInt(localStorage.getItem('sanou_t_'+k)||'0',10); return (Date.now()-t) < (seg||40)*1000; }catch(e){ return false; } }
function stale(k){ return !cacheFresco(k); }
function hidratarCache(){
    clientes     = cacheGet('clientes')     || clientes;
    pedidos      = cacheGet('pedidos')      || pedidos;
    seguimientos = cacheGet('seguimientos') || seguimientos;
    cotizaciones = cotVigentes(cacheGet('cotizaciones') || cotizaciones);
    productos    = cacheGet('productos')    || productos;
}

// Trae clientes, pedidos, seguimientos, cotizaciones y precios en UN pedido (cada pedido a Google
// tarda ~1,5 s aunque no traiga nada). Devuelve false si el servidor todavía no tiene 'inicio'.
let _inicioEnCurso = null;
function cargarInicio(){
    if (_inicioEnCurso) return _inicioEnCurso;
    _inicioEnCurso = (async () => {
        try {
            const r = await crm({ action:'inicio', tab:'Clientes' });
            const d = r && r.ok && r.datos; if (!d) return false;
            if (d.Clientes)     { clientes = d.Clientes;         cacheSet('clientes', clientes);         _clientesCargados = true; }
            if (d.Pedidos)      { pedidos = d.Pedidos;           cacheSet('pedidos', pedidos);           _pedidosCargados = true; }
            if (d.Seguimientos) { seguimientos = d.Seguimientos; cacheSet('seguimientos', seguimientos); _segCargados = true; }
            if (d.Cotizaciones) { cotizaciones = cotVigentes(d.Cotizaciones); cacheSet('cotizaciones', cotizaciones); _cotCargadas = true; }
            if (d.productos)    { productos = d.productos;       cacheSet('productos', productos);       _preciosCargados = true; }
            if (d.Leads)        { leads = d.Leads;               cacheSet('leads', leads);               _leadsCargados = true; pintarAvisoLeads(); }
            return true;
        } catch (e) { return false; }
        finally { setTimeout(() => { _inicioEnCurso = null; }, 0); }
    })();
    return _inicioEnCurso;
}

async function renderDashboard(){
    const hayDatos = clientes.length || pedidos.length || seguimientos.length || cotizaciones.length;
    if (hayDatos) pintarDashboard();     // instantáneo con lo que haya en memoria/caché
    else document.getElementById('vista').innerHTML = skel('tablero');
    // refrescar todo en un solo pedido (si el servidor es viejo, los 4 en paralelo) y repintar
    const viejos = ['clientes','pedidos','seguimientos','cotizaciones'].some(stale);
    if (!viejos || !(await cargarInicio()))
        await Promise.all([ensureClientes(stale('clientes')), ensurePedidos(stale('pedidos')), ensureSeguimientos(stale('seguimientos')), ensureCotizaciones(stale('cotizaciones'))]);
    if (seccionActual === 'panel') pintarDashboard();
}

function pintarDashboard(){
    const v = document.getElementById('vista');
    if (!v || seccionActual !== 'panel') return;

    const ahora = new Date();
    const iniSemana = lunesDe(ahora), iniMes = new Date(ahora.getFullYear(), ahora.getMonth(), 1), iniAnio = new Date(ahora.getFullYear(), 0, 1);
    const ventas = pedidos.filter(ventaCobrada).map(p => ({ fecha: parseFechaCRM(p.fecha), monto: montoVenta(p) })).filter(x => x.fecha);   // solo lo cobrado
    const nVentasSemana = ventas.filter(x => x.fecha >= iniSemana).length;
    const nVentasMes    = ventas.filter(x => x.fecha >= iniMes).length;
    const nVentasAnio   = ventas.filter(x => x.fecha >= iniAnio).length;
    const factSemana = ventas.filter(x => x.fecha >= iniSemana).reduce((s, x) => s + x.monto, 0);
    const factMes    = ventas.filter(x => x.fecha >= iniMes).reduce((s, x) => s + x.monto, 0);

    const pend      = pedidos.filter(p => p.estado === 'Pendiente');
    const porCobrar = pedidos.filter(p => !['Entregado','Cancelado','Consignación'].includes(estPed(p.estado)));
    const cobrados  = pedidos.filter(p => estPed(p.estado) === 'Entregado');
    const segPend   = seguimientos.filter(s => s.estado !== 'Hecho');
    const segVenc   = seguimientos.filter(esVencido);
    const cotAbiertas = cotizaciones.filter(c => !c.estado || c.estado === 'Abierta');
    const web = clientes.filter(esWeb).length;

    const compradores = new Set(pedidos.map(p => norm(p.cliente)).filter(Boolean));
    const nComp = compradores.size;
    const noComp = Math.max(0, clientes.length - nComp);

    // Agenda del día: lo que necesita acción hoy.
    const agenda = [];
    if (porCobrar.length)   agenda.push({ t: `${porCobrar.length} pedido${porCobrar.length>1?'s':''} por cobrar`, ic: 'fa-hand-holding-dollar', sec: 'pedidos' });
    if (cotAbiertas.length) agenda.push({ t: `${cotAbiertas.length} cotización${cotAbiertas.length>1?'es':''} sin respuesta`, ic: 'fa-file-invoice-dollar', sec: 'cotizaciones' });
    const agendaHTML = `
        <div class="dash-agenda">
            <h4>📌 Para hoy</h4>
            ${agenda.length
                ? `<div class="agenda-chips">${agenda.map(a=>`<button class="agenda-chip" onclick="navegar('${a.sec}')"><i class="fas ${a.ic}"></i> ${esc(a.t)}</button>`).join('')}</div>`
                : `<div class="agenda-ok">✅ Todo al día. ¡Buen trabajo!</div>`}
        </div>`;

    const card = (tit, val, sub, icon, sec, chico) => `
        <div class="dash-card" onclick="navegar('${sec}')">
            <div class="dash-ic"><i class="fas ${icon}"></i></div>
            <div class="dash-val${chico ? ' dash-val-sm' : ''}">${esc(String(val))}</div>
            <div class="dash-tit">${esc(tit)}</div>
            ${sub ? `<div class="dash-sub">${esc(sub)}</div>` : ''}
        </div>`;
    const listaMini = (tit, items, sec) => !items.length ? '' : `
        <div class="dash-lista">
            <h4 onclick="navegar('${sec}')">${tit} <i class="fas fa-arrow-right"></i></h4>
            ${items.map(t => `<div class="dash-li">${esc(t)}</div>`).join('')}
        </div>`;

    const webPend = pedidos.filter(p => esPedWeb(p) && !['Entregado','Cancelado'].includes(estPed(p.estado)));
    const webNue = webNuevos();
    const webHTML = (webPend.length || webNue.length) ? `
        <button class="dash-web${webNue.length ? ' nuevo' : ''}" onclick="pedTab='web';navegar('pedidos')">
            <span class="dash-web-ic"><i class="fas fa-cart-shopping"></i>${webNue.length ? `<em>${webNue.length}</em>` : ''}</span>
            <span class="dash-web-txt"><b>${webNue.length ? `${webNue.length} compra${webNue.length>1?'s':''} nueva${webNue.length>1?'s':''}` : 'Compras'}</b>
            <small>${webPend.length} por despachar${webPend.filter(p=>p.pagoestado==='Comprobante recibido').length ? ' · ' + webPend.filter(p=>p.pagoestado==='Comprobante recibido').length + ' con comprobante para revisar' : ''}${webPend.filter(p=>p.pagoestado==='Esperando transferencia').length ? ' · ' + webPend.filter(p=>p.pagoestado==='Esperando transferencia').length + ' esperando transferencia' : ''}</small></span>
            <i class="fas fa-arrow-right"></i>
        </button>` : '';
    // Celular: cuadrados para entrar a cada sección + resumen corto (el tablero completo queda para la compu).
    const badge = { cotizaciones: cotAbiertas.length, leads: (typeof leadsNuevos === 'function' ? leadsNuevos().length : 0), pedidos: webNue.length };
    const homeGrid = `<div class="home-grid">${SECCIONES.map(([sec, ic, nom]) => `<button type="button" class="home-tile" onclick="abrirDesdeInicio(this,'${sec}')">${ic.startsWith('fa-') ? `<i class="fas ${ic}"></i>` : `<span class="home-ic-txt">${ic}</span>`}${nom}${badge[sec] ? `<span class="bd">${badge[sec]}</span>` : ''}</button>`).join('')}${window.MODO_OPS ? '' : '<a class="home-tile" href="/crm/panel-ops.html"><i class="fas fa-truck-fast"></i>Operaciones</a>'}</div>`;
    // Resumen del mes en una sola tarjeta: facturación (amarillo) y ganancia (verde) + cantidad de ventas.
    const homeResumen = `<div class="home-resumen"><h4 class="dash-sec">Resumen del mes</h4>
            <div class="home-res" onclick="navegar('facturacion')">
                <div class="home-res-col"><span class="home-res-lbl">Facturación</span><b class="home-res-fact">${esc(fmtMoney(factMes))}</b></div>
                <div class="home-res-col"><span class="home-res-lbl">Ganancia</span><b class="home-res-gan" id="homeGan">—</b><small id="homeGanSub">calculando…</small></div>
                <div class="home-res-ventas"><i class="fas fa-bag-shopping"></i> ${nVentasMes} ${nVentasMes === 1 ? 'venta' : 'ventas'} este mes</div>
            </div></div>`;
    const ultWeb = pedidos.filter(p => estPed(p.estado) === 'Pendiente').sort((a, b) => tsPed(b) - tsPed(a));   // solo lo pendiente
    const nuevosWeb = new Set(webNue);
    const homeWeb = `<div class="home-web"><h4 class="dash-sec">🛒 Ventas pendientes</h4>${ultWeb.length
        ? `<div class="home-web-lista">${ultWeb.map(p => `<button type="button" class="home-web-it${nuevosWeb.has(p) ? ' nuevo' : ''}" onclick="verPedidoWeb('${p.id}')">
                <span class="hw-a"><b>${esc(p.cliente || 'Cliente web')}</b>${nuevosWeb.has(p) ? '<em>NUEVA</em>' : ''}</span>
                <span class="hw-m">${esc(montoTxt(p.monto) || '-')}</span>
                <span class="hw-s">${p.pagoestado === 'Pagado' ? (p.envio === 'Sí' ? 'Pagado · falta enviar' : 'Pagado · falta que retire') : 'Falta pagar'}${p.fecha ? ' · ' + esc(fechaTxt(p.fecha)) : ''}</span></button>`).join('')}</div>`
        : `<div class="home-web-vacio">No hay ventas pendientes.</div>`}</div>`;
    v.innerHTML = `
        ${webHTML}
        ${leadsDashHTML()}
        ${agendaHTML}
        ${homeGrid}
        ${homeWeb}
        ${window.MODO_OPS ? '' : homeResumen}
        <div class="dash-detalle">
        <h4 class="dash-sec dash-plata">💰 Facturación</h4>
        <div class="dash-cards dash-plata">
            ${card('Esta semana', fmtMoney(factSemana), ventas.filter(x=>x.fecha>=iniSemana).length + ' ventas', 'fa-calendar-week', 'facturacion', true)}
            ${card('Este mes', fmtMoney(factMes), ventas.filter(x=>x.fecha>=iniMes).length + ' ventas', 'fa-calendar-days', 'facturacion', true)}
            <div class="dash-card dash-card-gan" onclick="navegar('pedidos')" id="ganMesCard">
                <div class="dash-ic"><i class="fas fa-arrow-trend-up"></i></div>
                <div class="dash-val dash-val-sm" id="ganMesVal">—</div>
                <div class="dash-tit">Ganancia (mes)</div>
                <div class="dash-sub" id="ganMesSub">calculando…</div>
            </div>
        </div>

        <h4 class="dash-sec">📦 Ventas</h4>
        <div class="dash-cards">
            ${card('Esta semana', nVentasSemana, nVentasSemana === 1 ? 'venta' : 'ventas', 'fa-calendar-week', 'pedidos')}
            ${card('Este mes', nVentasMes, nVentasMes === 1 ? 'venta' : 'ventas', 'fa-calendar-days', 'pedidos')}
            ${card('Este año', nVentasAnio, nVentasAnio === 1 ? 'venta' : 'ventas', 'fa-calendar', 'pedidos')}
        </div>

        <h4 class="dash-sec">👥 Clientes</h4>
        <div class="dash-cards">
            ${card('Clientes', clientes.length, web + ' de la web', 'fa-users', 'clientes')}
            ${card('Compraron', nComp, 'hicieron pedidos', 'fa-cart-shopping', 'clientes')}
            ${card('No compraron', noComp, 'todavía', 'fa-user-clock', 'clientes')}
        </div>

        <h4 class="dash-sec">⏰ Pendientes</h4>
        <div class="dash-cards">
            ${card('Cotizaciones abiertas', cotAbiertas.length, '', 'fa-file-invoice-dollar', 'cotizaciones')}
        </div>

        ${listaMini('💰 Pedidos por cobrar', porCobrar.slice(0, 5).map(p => `${p.cliente || '(sin cliente)'} · ${montoTxt(p.monto) || '-'} (${p.estado || 'Pendiente'})`), 'pedidos')}
        </div>`;
    _homeFoto = v.innerHTML;   // para mostrar el inicio "atrás" mientras se desliza para volver

    // Ganancia del mes (necesita costos USD + dólar): se calcula aparte para no demorar el panel.
    Promise.all([ensureProductosPrecios(), ensureDolar()]).then(() => {
        const val = document.getElementById('ganMesVal'), sub = document.getElementById('ganMesSub');
        const hv = document.getElementById('homeGan'), hs = document.getElementById('homeGanSub');
        if (!val || seccionActual !== 'panel') return;
        const pedMes = pedidos.filter(p => { const f = parseFechaCRM(p.fecha); return f && f >= iniMes; });
        let gan = 0, medibles = 0;
        pedMes.forEach(p => { const g = gananciaPedido(p); if (g.medible && g.venta > 0) { gan += g.ganancia; medibles++; } });
        setTimeout(congelarCostos, 1500);
        if (!dolarValor()) { val.textContent = '—'; sub.textContent = 'sin cotización del dólar'; if (hv) { hv.textContent = '—'; hs.textContent = 'sin cotización del dólar'; } return; }
        val.textContent = fmtMoney(gan);
        val.classList.toggle('negativa', gan < 0);   // verde si gana, rojo si pierde
        sub.textContent = medibles ? `${medibles} de ${pedMes.length} con SKU` : 'falta el SKU de los productos';
        if (hv) { hv.textContent = fmtMoney(gan); hv.classList.toggle('negativa', gan < 0); hs.textContent = pedMes.length && medibles < pedMes.length ? `${medibles} de ${pedMes.length} con SKU` : ''; }
    });
}

async function renderCotizador() {
    const v = document.getElementById('vista');
    v.innerHTML = `
        <div class="panel-sec-head">
            <div class="panel-buscar"><i class="fas fa-search"></i>
                <input type="text" id="buscarCot" placeholder="Buscar presupuesto…" oninput="filtrarCotizaciones()"></div>
            <button class="panel-btn-add" onclick="window.open('cotizar.html','_blank')"><i class="fas fa-plus"></i> Nuevo presupuesto</button>
        </div>
        <div class="panel-lista" id="listaCot">${cotizaciones.length ? '' : skel()}</div>`;
    if (cotizaciones.length) pintarCotizaciones(cotizaciones);
    // Cargar clientes (si falta) para poder resolver el WhatsApp por nombre.
    ensureClientes().then(() => { if (seccionActual === 'cotizaciones' && (_cotCargadas || cotizaciones.length)) pintarCotizaciones(cotizaciones); });
    try {
        const r = await crm({ action: 'list', tab: 'Cotizaciones' });
        if (r && r.ok && r.rows) { cotizaciones = cotVigentes(r.rows); cacheSet('cotizaciones', cotizaciones); _cotCargadas = true; }
        if (seccionActual === 'cotizaciones') pintarCotizaciones(cotizaciones);
    } catch (e) { if (!cotizaciones.length) document.getElementById('listaCot').innerHTML = errorCarga('No se pudieron cargar los presupuestos. Revisá tu conexión.', 'renderCotizador()'); }
}
function filtrarCotizaciones() {
    const q = (document.getElementById('buscarCot').value || '').toLowerCase().trim();
    pintarCotizaciones(!q ? cotizaciones : cotizaciones.filter(c => coincideBusq(c.cliente + ' ' + c.detalle + ' ' + c.telefono, q)));
}
function esCotWeb(c) { return String(c.notas || '').startsWith('web|'); }
// Datos completos del presupuesto si se guardaron (web con 'web|' o CRM con 'cot|'); si no, null.
function datosReabrir(c) {
    const n = String(c.notas || '');
    if (n.startsWith('web|') || n.startsWith('cot|')) { try { return JSON.parse(n.slice(4)); } catch (e) {} }
    return null;
}
function pintarCotizaciones(lista) {
    const cont = document.getElementById('listaCot'); if (!cont) return;
    lista = [...lista].sort((a, b) => (parseFechaCRM(b.fecha) || 0) - (parseFechaCRM(a.fecha) || 0));  // nuevas arriba
    if (!lista.length) { cont.innerHTML = vacio('fa-file-invoice-dollar', 'Todavía no hay presupuestos', 'Los que armes en el cotizador o pidan desde la web aparecen acá.', '<i class="fas fa-plus"></i> Nueva cotización', "window.open('cotizar.html','_blank')"); return; }
    cont.innerHTML = lista.map(c => {
        const web = esCotWeb(c);
        const reabrible = datosReabrir(c);   // tiene datos completos → se puede reabrir el PDF
        // Si la cotización no guardó teléfono, lo buscamos en los clientes por nombre.
        const tel = c.telefono || telDeCliente(c.cliente);
        const wa = waLink(tel, msgPresupuesto(c));
        return `<div class="rec-card">
            <div class="rec-top">
                <span class="rec-nombre">${esc(c.cliente) || '(sin nombre)'}</span>
                ${web ? '<span class="est est-abierta">🌐 Web</span>' : badgeEstado(c.estado || 'Abierta')}
            </div>
            ${c.detalle ? `<div class="rec-detalle">${esc(c.detalle)}</div>` : ''}
            <div class="rec-meta">
                ${montoTxt(c.monto) ? `<span class="rec-monto">${montoTxt(c.monto)}</span>` : ''}
                ${c.fecha ? `<span><i class="fas fa-calendar"></i> ${fechaTxt(c.fecha)}</span>` : ''}
                ${tel ? `<span><i class="fas fa-phone"></i> ${esc(tel)}</span>` : ''}
            </div>
            <div class="rec-acciones">
                ${reabrible ? `<button class="cli-btn cli-verpdf" onclick="verPresupuestoWeb('${c.id}')"><i class="fas fa-file-arrow-down"></i> Ver PDF</button>` : ''}
                <button class="cli-btn cli-topedido" onclick="pasarCotizacionAPedido('${c.id}')"><i class="fas fa-box"></i> Pasar a pedido</button>
                ${wa ? `<a class="cli-btn cli-wa" href="${wa}" target="_blank" rel="noopener"><i class="fab fa-whatsapp"></i></a>` : ''}
                <button class="cli-btn cli-del" onclick="borrarCotizacion('${c.id}')"><i class="fas fa-trash"></i></button>
            </div>
        </div>`;
    }).join('');
}
function verPresupuestoWeb(id) {
    const c = cotizaciones.find(x => x.id === id); if (!c) return;
    const datos = datosReabrir(c);   // funciona para presupuestos de la web ('web|') y del CRM ('cot|')
    if (!datos) { alert('Este presupuesto no tiene datos guardados para reabrir (es de los viejos).'); return; }
    try {
        localStorage.setItem('sanou_presupuesto', JSON.stringify(datos));
        window.open('presupuesto.html', '_blank');
    } catch (e) { alert('No se pudo abrir el presupuesto (datos incompletos).'); }
}
async function borrarCotizacion(id) {
    if (!(await confirmar('¿Eliminar este presupuesto? No se puede deshacer.'))) return;
    cotizaciones = cotizaciones.filter(x => x.id !== id);
    cacheSet('cotizaciones', cotizaciones);
    pintarCotizaciones(cotizaciones);
    try { await crmW({ action: 'delete', tab: 'Cotizaciones', id }); } catch (e) {}
}

// ─── MARKETING ──────────────────────────────────────────────────
let _marketingData = null;
async function renderMarketing(){
    const v = document.getElementById('vista');
    const cache = _marketingData || cacheGet('marketing');
    if (cache) pintarMarketing(cache);
    else v.innerHTML = skel('tablero');
    try {
        // Reintenta hasta 3 veces: un bache de 4G ya no rompe la sección.
        let data = null;
        for (let i = 0; i < 3 && !data; i++) {
            try {
                const r = await fetch('marketing.json?_=' + Date.now(), { cache: 'no-store' });
                if (r.ok) data = await r.json();
            } catch(_) {}
            if (!data && i < 2) await new Promise(res => setTimeout(res, 700));
        }
        if (!data) throw new Error('marketing');
        _marketingData = data; cacheSet('marketing', data);
        if (seccionActual === 'marketing') pintarMarketing(data);
    } catch(e){
        if (!cache) v.innerHTML = `<div class="panel-error">No se pudo cargar el resumen de marketing.<br><button class="panel-reintentar" onclick="renderMarketing()"><i class="fas fa-rotate"></i> Reintentar</button></div>`;
    }
}
// ── Acciones: se reinician cada semana (lunes) y queda registro de lo hecho ──
function semMktKey(){ return String(lunesDe(new Date()).getTime()); }
function semMktLabel(ts){ const l=new Date(+ts), f=new Date(l); f.setDate(f.getDate()+6); const p=n=>String(n).padStart(2,'0');
    return `${p(l.getDate())}/${p(l.getMonth()+1)} – ${p(f.getDate())}/${p(f.getMonth()+1)}`; }
function mktDone(){ try{ return JSON.parse(localStorage.getItem('mkt_done_'+semMktKey())||'[]'); }catch(e){ return []; } }
function mktSetDone(arr){
    try{ localStorage.setItem('mkt_done_'+semMktKey(), JSON.stringify(arr)); }catch(e){}
    // Registro histórico por semana (lo que quedó marcado).
    try{ const reg=JSON.parse(localStorage.getItem('mkt_registro')||'{}');
        if(arr.length) reg[semMktKey()]={ label: semMktLabel(semMktKey()), hechas: arr };
        else delete reg[semMktKey()];
        localStorage.setItem('mkt_registro', JSON.stringify(reg)); }catch(e){}
}
function toggleAccion(i, el){
    const a = _marketingData && _marketingData.acciones && _marketingData.acciones[i];
    const texto = a ? a.texto : null; if(!texto) return;
    const arr = mktDone(); const j = arr.indexOf(texto);
    if(el.checked && j<0) arr.push(texto); else if(!el.checked && j>=0) arr.splice(j,1);
    mktSetDone(arr);
    el.closest('.mkt-accion').classList.toggle('hecha', el.checked);
}
function registroMktHTML(){
    let reg={}; try{ reg=JSON.parse(localStorage.getItem('mkt_registro')||'{}'); }catch(e){}
    const wkNow = semMktKey();
    const claves = Object.keys(reg).filter(k => k!==wkNow && (reg[k].hechas||[]).length).sort((a,b)=>b-a);
    if(!claves.length) return '';
    return `<h4 class="dash-sec">🗓️ Registro semanal</h4>` + claves.map(k=>`
        <div class="mkt-reg">
            <div class="mkt-reg-sem">${esc(reg[k].label||'')} <span>${reg[k].hechas.length} ${reg[k].hechas.length===1?'hecha':'hechas'}</span></div>
            <ul class="mkt-reg-list">${reg[k].hechas.map(t=>`<li>${esc(t)}</li>`).join('')}</ul>
        </div>`).join('');
}
function pintarMarketing(d){
    const v = document.getElementById('vista'); if(!v || seccionActual!=='marketing') return;
    _marketingData = d;   // asegura que toggleAccion pueda leer el texto de la acción
    const comp = (d.competidores||[]).map(c => `
        <div class="mkt-card">
            <div class="mkt-nombre">${esc(c.nombre)}</div>
            <div class="mkt-handle">${esc(c.handle||'')}${c.tipo?' · '+esc(c.tipo):''}</div>
            <div class="mkt-links">
                ${c.instagram?`<a href="${esc(c.instagram)}" target="_blank" rel="noopener"><i class="fab fa-instagram"></i> Instagram</a>`:''}
                ${c.youtube?`<a href="${esc(c.youtube)}" target="_blank" rel="noopener"><i class="fab fa-youtube"></i> YouTube</a>`:''}
                ${c.web?`<a href="${esc(c.web)}" target="_blank" rel="noopener"><i class="fas fa-globe"></i> Web</a>`:''}
            </div>
            <div class="mkt-bloque"><b>Estrategia:</b> ${esc(c.estrategia||'')}</div>
            ${c.productosEstrella&&c.productosEstrella.length?`<div class="mkt-bloque"><b>Productos estrella:</b> ${c.productosEstrella.map(esc).join(' · ')}</div>`:''}
            ${c.aprender?`<div class="mkt-aprender"><i class="fas fa-lightbulb"></i> ${esc(c.aprender)}</div>`:''}
        </div>`).join('');
    const otros = (d.otrosParaVigilar||[]).map(o=>`<a class="mkt-otro" href="${esc(o.web||o.instagram||'#')}" target="_blank" rel="noopener">${esc(o.nombre)}</a>`).join('');
    const replicar = (d.replicar||[]).map(r=>`
        <div class="mkt-idea">
            <div class="mkt-idea-tit"><i class="fas fa-film"></i> ${esc(r.idea)}${r.formato?` <span>${esc(r.formato)}</span>`:''}</div>
            <div class="mkt-idea-guion">${esc(r.guion||'')}</div>
            ${r.referencia?`<div class="mkt-idea-ref"><i class="fas fa-link"></i> ${esc(r.referencia)}</div>`:''}
        </div>`).join('');
    const hechas = mktDone();
    const acciones = (d.acciones||[]).map((a,i)=>{
        const done = hechas.includes(a.texto);
        return `<label class="mkt-accion${done?' hecha':''}">
            <input type="checkbox" ${done?'checked':''} onchange="toggleAccion(${i},this)">
            <span class="mkt-accion-txt">${esc(a.texto)}</span>
            ${a.prioridad?`<span class="mkt-prio mkt-prio-${esc(a.prioridad)}">${esc(a.prioridad)}</span>`:''}
        </label>`;
    }).join('');
    v.innerHTML = `
        <div class="mkt-head">
            <div class="mkt-fecha"><i class="fas fa-bullhorn"></i> Competencia · <b>${esc(d.actualizado||'')}</b></div>
            ${d.resumen?`<div class="mkt-resumen">${esc(d.resumen)}</div>`:''}
        </div>
        <h4 class="dash-sec">🎯 Competidores</h4>
        ${comp}
        ${otros?`<div class="mkt-otros"><span>También seguí:</span> ${otros}</div>`:''}
        <h4 class="dash-sec">🎬 Contenido para replicar</h4>
        ${replicar}
        <h4 class="dash-sec">✅ Acciones de la semana <small class="mkt-sem-lbl">${semMktLabel(semMktKey())}</small></h4>
        <p class="mkt-sem-nota">Se reinician cada lunes. Lo que marques queda en el registro.</p>
        <div class="mkt-acciones">${acciones}</div>
        ${registroMktHTML()}`;
}

// ─── FACTURACIÓN ─────────────────────────────────────────────────
function parseFechaCRM(f){
    if(!f) return null;
    const d = new Date(String(f).replace(' ', 'T'));
    return isNaN(d) ? null : d;
}
function hoyISO(){ const d=new Date(),p=n=>String(n).padStart(2,'0'); return `${d.getFullYear()}-${p(d.getMonth()+1)}-${p(d.getDate())}`; }
function montoVenta(p){
    let m = numAR(p.monto);
    if (p.enviocobrado === 'Sí') m += numAR(p.enviomonto);
    return m;
}
// ¿La venta se cobró? Facturación y ganancia cuentan SOLO lo cobrado:
//  - compras web: pago acreditado ("Pagado"); nunca pendientes, rechazadas, devueltas ni "Revisar importe".
//  - pedidos cargados a mano: "Entregado" (= entregado y cobrado). Los "Cancelado" nunca cuentan.
function ventaCobrada(p){
    if (estPed(p.estado) === 'Cancelado') return false;
    if (esPedWeb(p)) return p.pagoestado === 'Pagado';
    return estPed(p.estado) === 'Entregado';
}
function lunesDe(d){ const x=new Date(d); const day=(x.getDay()+6)%7; x.setDate(x.getDate()-day); x.setHours(0,0,0,0); return x; }
const MESES = ['ene','feb','mar','abr','may','jun','jul','ago','sep','oct','nov','dic'];

async function renderFacturacion(){
    const v = document.getElementById('vista');
    v.innerHTML = skel('tablero');
    await ensurePedidos();
    await Promise.all([ensureProductosPrecios(), ensureDolar()]);   // costos + dólar para el beneficio
    if (seccionActual !== 'facturacion') return;

    // Cada venta: monto (facturación) + ganancia (facturación − costo). medible = tiene todos los costos cargados.
    const ventas = pedidos.filter(ventaCobrada).map(p => {
        const g = gananciaPedido(p);
        return { fecha: parseFechaCRM(p.fecha), monto: montoVenta(p), ganancia: g.ganancia, medible: g.medible, items: parseDetalle(p.detalle), cliente: p.cliente, detalle: p.detalle, id: p.id, web: esPedWeb(p), conocio: p.conocio || '' };
    }).filter(x => x.fecha);
    if (!ventas.length) {
        v.innerHTML = `<div class="panel-vacio"><i class="fas fa-coins"></i><h3>Sin ventas todavía</h3><p>Cargá pedidos y acá vas a ver la facturación y el beneficio por semana, mes y año.</p></div>`;
        return;
    }

    const ahora = new Date();
    const iniSemana = lunesDe(ahora);
    const iniMes  = new Date(ahora.getFullYear(), ahora.getMonth(), 1);
    const iniAnio = new Date(ahora.getFullYear(), 0, 1);
    const enSemana = ventas.filter(x => x.fecha >= iniSemana);
    const enMes    = ventas.filter(x => x.fecha >= iniMes);
    const enAnio   = ventas.filter(x => x.fecha >= iniAnio);

    // Suma de facturación y de beneficio de un conjunto de ventas.
    const fact = arr => arr.reduce((s,x)=>s+x.monto, 0);
    const benef = arr => { let g=0, m=0; arr.forEach(x=>{ if(x.medible){ g+=x.ganancia; m++; } }); return { g, m, total: arr.length }; };
    const benSem = benef(enSemana), benMes = benef(enMes), benAnio = benef(enAnio);
    // Listas para desplegar al tocar una tarjeta (más nuevas primero).
    const desc = arr => arr.slice().sort((a,b)=>b.fecha-a.fecha);
    _factListas = { sem: desc(enSemana), mes: desc(enMes), anio: desc(enAnio) };
    _factCanal = { mes: enMes, anio: enAnio, todo: ventas };
    // Subtítulo de una tarjeta de beneficio: avisa si faltan costos.
    const benSub = b => b.total === 0 ? 'sin ventas' : (b.m === b.total ? 'de las ventas' : `${b.m} de ${b.total} con SKU`);

    // Promedios (sobre el tiempo transcurrido desde la primera venta)
    const primera = ventas.map(x => x.fecha).sort((a,b)=>a-b)[0];
    const semanasSpan = Math.max(1, Math.ceil((ahora - primera) / (7*864e5)));
    const mesesSpan   = Math.max(1, (ahora.getFullYear()-primera.getFullYear())*12 + (ahora.getMonth()-primera.getMonth()) + 1);
    const totalMonto  = ventas.reduce((s,x)=>s+x.monto, 0);
    const totalBen    = ventas.reduce((s,x)=> x.medible ? s+x.ganancia : s, 0);
    const avgVSem = (ventas.length / semanasSpan), avgVMes = (ventas.length / mesesSpan);
    const avgMSem = (totalMonto / semanasSpan),    avgMMes = (totalMonto / mesesSpan);
    const avgBSem = (totalBen / semanasSpan),      avgBMes = (totalBen / mesesSpan);

    // Agrupar por año, por mes y por semana (con beneficio)
    const porAnio = {}, porMes = {}, porSem = {};
    ventas.forEach(x => {
        const ak = x.fecha.getFullYear();
        (porAnio[ak] = porAnio[ak] || {monto:0, ben:0, mb:0, n:0, d:new Date(ak,0,1), vs:[]}); porAnio[ak].monto += x.monto; porAnio[ak].n++; porAnio[ak].vs.push(x); if(x.medible){porAnio[ak].ben+=x.ganancia;porAnio[ak].mb++;}
        const mk = x.fecha.getFullYear()+'-'+x.fecha.getMonth();
        (porMes[mk] = porMes[mk] || {monto:0, ben:0, mb:0, n:0, d:x.fecha, vs:[]}); porMes[mk].monto += x.monto; porMes[mk].n++; porMes[mk].vs.push(x); if(x.medible){porMes[mk].ben+=x.ganancia;porMes[mk].mb++;}
        const lk = lunesDe(x.fecha); const sk = lk.getTime();
        (porSem[sk] = porSem[sk] || {monto:0, ben:0, mb:0, n:0, d:lk, vs:[]}); porSem[sk].monto += x.monto; porSem[sk].n++; porSem[sk].vs.push(x); if(x.medible){porSem[sk].ben+=x.ganancia;porSem[sk].mb++;}
    });
    const anios = Object.values(porAnio).sort((a,b)=>b.d-a.d);
    const meses = Object.values(porMes).sort((a,b)=>b.d-a.d).slice(0,6);
    const sems  = Object.values(porSem).sort((a,b)=>b.d-a.d).slice(0,6);
    const etAnio = d => String(d.getFullYear());
    const etMes = d => MESES[d.getMonth()]+' '+d.getFullYear();
    const etSem = d => { const f=new Date(d); f.setDate(f.getDate()+6); return `${String(d.getDate()).padStart(2,'0')}/${String(d.getMonth()+1).padStart(2,'0')} – ${String(f.getDate()).padStart(2,'0')}/${String(f.getMonth()+1).padStart(2,'0')}`; };
    // Fila de la lista: facturación + beneficio (si hay costos cargados en ese período).
    // Es clickeable: se despliega y muestra los productos vendidos en ese período.
    const filaBen = (o, et) => {
        const prods = factProductos(o.vs);
        const unid = prods.reduce((s,pr)=>s+pr.n,0);
        const det = prods.length
            ? `<div class="fact-det-tit">Productos vendidos <small>(${unid} unidad${unid!==1?'es':''})</small></div>`
              + prods.map(pr=>`<div class="fact-prod-fila"><span class="fact-prod-nom">${esc(pr.nombre)}</span><span class="fact-prod-cif"><b>×${pr.n}</b>${pr.importe?`<small class="fact-prod-imp">${fmtMoney(pr.importe)}</small>`:''}</span></div>`).join('')
            : `<div class="fact-prod-vacio">Los pedidos de este período no tienen el detalle de productos cargado.</div>`;
        return `<div class="fact-fila fact-fila-exp" onclick="toggleFactDet(this)"><span class="fact-et"><span class="fact-et-tit"><i class="fas fa-chevron-right fact-chev"></i>${et(o.d)}</span><small class="fact-nv">${o.n} ${o.n===1?'venta':'ventas'}</small></span>
        <span class="fact-cifras"><b>${fmtMoney(o.monto)}</b>${o.mb ? `<span class="fact-ben">↑ ${fmtMoney(o.ben)}</span>` : ''}</span></div>
        <div class="fact-det" style="display:none">${det}</div>`;
    };

    v.innerHTML = `
        <h4 class="dash-sec">💰 Facturación</h4>
        <div class="dash-cards">
            <div class="dash-card" data-tipo="fact" data-per="sem" onclick="factVerVentas(this)"><div class="dash-ic"><i class="fas fa-calendar-week"></i></div>
                <div class="dash-val dash-val-sm">${fmtMoney(fact(enSemana))}</div>
                <div class="dash-tit">Esta semana</div><div class="dash-sub">${enSemana.length} venta${enSemana.length!==1?'s':''}</div></div>
            <div class="dash-card" data-tipo="fact" data-per="mes" onclick="factVerVentas(this)"><div class="dash-ic"><i class="fas fa-calendar-days"></i></div>
                <div class="dash-val dash-val-sm">${fmtMoney(fact(enMes))}</div>
                <div class="dash-tit">Este mes</div><div class="dash-sub">${enMes.length} venta${enMes.length!==1?'s':''}</div></div>
            <div class="dash-card" data-tipo="fact" data-per="anio" onclick="factVerVentas(this)"><div class="dash-ic"><i class="fas fa-calendar"></i></div>
                <div class="dash-val dash-val-sm">${fmtMoney(fact(enAnio))}</div>
                <div class="dash-tit">Este año</div><div class="dash-sub">${enAnio.length} venta${enAnio.length!==1?'s':''}</div></div>
        </div>
        <div class="fact-panel" id="fact-panel-fact" hidden></div>

        <h4 class="dash-sec">📈 Ganancia</h4>
        <div class="dash-cards">
            <div class="dash-card fact-card-ben" data-tipo="ben" data-per="sem" onclick="factVerVentas(this)"><div class="dash-ic"><i class="fas fa-arrow-trend-up"></i></div>
                <div class="dash-val dash-val-sm">${fmtMoney(benSem.g)}</div>
                <div class="dash-tit">Esta semana</div><div class="dash-sub">${benSub(benSem)}</div></div>
            <div class="dash-card fact-card-ben" data-tipo="ben" data-per="mes" onclick="factVerVentas(this)"><div class="dash-ic"><i class="fas fa-arrow-trend-up"></i></div>
                <div class="dash-val dash-val-sm">${fmtMoney(benMes.g)}</div>
                <div class="dash-tit">Este mes</div><div class="dash-sub">${benSub(benMes)}</div></div>
            <div class="dash-card fact-card-ben" data-tipo="ben" data-per="anio" onclick="factVerVentas(this)"><div class="dash-ic"><i class="fas fa-arrow-trend-up"></i></div>
                <div class="dash-val dash-val-sm">${fmtMoney(benAnio.g)}</div>
                <div class="dash-tit">Este año</div><div class="dash-sub">${benSub(benAnio)}</div></div>
        </div>
        <div class="fact-panel" id="fact-panel-ben" hidden></div>

        <div class="dash-lista fact-canal">
            <h4>🧭 Ventas por canal <small>cómo nos conocieron (web + cargadas a mano)</small></h4>
            <div class="fact-canal-per">${[['mes','Este mes'],['anio','Este año'],['todo','Todo']].map(([k,t])=>`<button type="button" data-per="${k}" class="${k==='anio'?'activo':''}" onclick="pintarFactCanal('${k}')">${t}</button>`).join('')}</div>
            <div id="factCanalLista">${filasFactCanal('anio')}</div>
        </div>

        <div class="fact-prom">
            <h4>Promedios</h4>
            <div class="fact-prom-grid">
                <div><span>${avgVSem.toFixed(1)}</span> ventas / semana</div>
                <div><span>${avgVMes.toFixed(1)}</span> ventas / mes</div>
                <div><span>${fmtMoney(Math.round(avgMSem))}</span> por semana</div>
                <div><span>${fmtMoney(Math.round(avgMMes))}</span> por mes</div>
                <div><span class="fact-prom-ben">${fmtMoney(Math.round(avgBSem))}</span> beneficio / semana</div>
                <div><span class="fact-prom-ben">${fmtMoney(Math.round(avgBMes))}</span> beneficio / mes</div>
            </div>
        </div>

        <div class="dash-lista">
            <h4>📆 Por año <small>facturación · beneficio</small></h4>
            ${anios.map(a => filaBen(a, etAnio)).join('')}
        </div>
        <div class="dash-lista">
            <h4>📅 Por mes <small>facturación · beneficio</small></h4>
            ${meses.map(m => filaBen(m, etMes)).join('')}
        </div>
        <div class="dash-lista">
            <h4>🗓️ Por semana <small>facturación · beneficio</small></h4>
            ${sems.map(s => filaBen(s, etSem)).join('')}
        </div>`;
}

// Resumen «Ventas por canal»: cuenta las ventas cobradas (web y manuales) según cómo nos conoció el cliente.
let _factCanal = { mes: [], anio: [], todo: [] };
function filasFactCanal(per){
    const vs = _factCanal[per] || [];
    if (!vs.length) return `<div class="fact-prod-vacio">Sin ventas en este período.</div>`;
    const g = {};
    vs.forEach(x => {
        const k = canalDe(x); (g[k] = g[k] || { n: 0, monto: 0, sub: {} }); g[k].n++; g[k].monto += x.monto;
        if (k === 'Redes sociales' || k === 'Otros') { const d = partesConocio(x.conocio).det || 'Sin detalle'; g[k].sub[d] = (g[k].sub[d] || 0) + 1; }
    });
    const tot = vs.length;
    const orden = Object.keys(g).sort((a,b) => (a === 'Sin dato') - (b === 'Sin dato') || g[b].n - g[a].n);
    return orden.map(k => {
        const o = g[k], pct = Math.round(o.n * 100 / tot);
        const sub = Object.entries(o.sub).sort((a,b)=>b[1]-a[1]).map(([d,n])=>`${esc(d)} ${n}`).join(' · ');
        return `<div class="fact-fila"><span class="fact-et"><span class="fact-et-tit">${esc(k)}</span><small class="fact-nv">${o.n} ${o.n===1?'venta':'ventas'} · ${pct}%${sub ? ' · ' + sub : ''}</small></span>
            <span class="fact-cifras"><b>${fmtMoney(o.monto)}</b></span></div>`;
    }).join('');
}
function pintarFactCanal(per){
    document.querySelectorAll('.fact-canal-per button').forEach(b => b.classList.toggle('activo', b.dataset.per === per));
    const l = document.getElementById('factCanalLista'); if (l) l.innerHTML = filasFactCanal(per);
}
// Tocar una tarjeta de Facturación o Beneficio despliega las ventas de ese período debajo.
// Facturación muestra el monto de cada venta; Beneficio, solo la ganancia de cada una.
let _factListas = { sem: [], mes: [], anio: [] };
function factVerVentas(card){
    if (!card) return;
    const tipo = card.dataset.tipo, per = card.dataset.per;
    const panel = document.getElementById('fact-panel-' + tipo); if (!panel) return;
    const yaAbierta = card.classList.contains('fact-card-activa');
    card.parentElement.querySelectorAll('.fact-card-activa').forEach(c => c.classList.remove('fact-card-activa'));
    if (yaAbierta) { panel.hidden = true; panel.innerHTML = ''; return; }
    card.classList.add('fact-card-activa');
    const vs = _factListas[per] || [];
    const titulo = { sem: 'esta semana', mes: 'este mes', anio: 'este año' }[per];
    const fecha = d => String(d.getDate()).padStart(2,'0') + '/' + String(d.getMonth()+1).padStart(2,'0');
    const prods = x => x.items && x.items.length ? x.items.map(it => (it.cantidad > 1 ? it.cantidad + '× ' : '') + it.nombre).join(' · ') : (x.detalle || 'Sin detalle');
    const cifra = x => {
        if (tipo === 'fact') return `<b class="fv-monto">${fmtMoney(x.monto)}</b>`;
        if (!x.medible) return `<span class="fv-sincosto" title="Falta cargar el SKU de algún producto">sin SKU</span>`;
        return `<b class="fv-ben${x.ganancia < 0 ? ' negativa' : ''}">${fmtMoney(x.ganancia)}</b>`;
    };
    const filas = vs.map(x => {
        const abre = x.web ? ` data-id="${esc(String(x.id))}" onclick="verPedidoWeb(this.dataset.id)" title="Ver la compra"` : '';
        return `<div class="fv-fila${x.web ? ' fv-web' : ''}"${abre}>`
            + `<span class="fv-fecha">${fecha(x.fecha)}</span>`
            + `<span class="fv-info"><span class="fv-cli">${esc(x.cliente || 'Sin nombre')}${x.web ? ' <i class="fas fa-globe" title="Compra web"></i>' : ''}</span><small class="fv-prods">${esc(prods(x))}</small></span>`
            + cifra(x) + `</div>`;
    }).join('');
    panel.innerHTML = `<div class="fact-panel-cab">${tipo === 'fact' ? 'Ventas' : 'Beneficio por venta'} · ${titulo} <small>(${vs.length})</small>`
        + `<button type="button" class="fact-panel-x" data-tipo="${tipo}" onclick="factCerrarPanel(this.dataset.tipo)" aria-label="Cerrar"><i class="fas fa-xmark"></i></button></div>`
        + (vs.length ? filas : `<div class="fact-prod-vacio">No hay ventas en este período.</div>`);
    panel.hidden = false;
}
function factCerrarPanel(tipo){
    const c = document.querySelector('.fact-card-activa[data-tipo="' + tipo + '"]');
    if (c) factVerVentas(c);
}

// Suma los productos vendidos de un conjunto de ventas (para el desglose por período).
// n = unidades; importe = facturado estimado (precio unitario de la planilla × cantidad).
function factProductos(vs){
    const cont = {};
    (vs||[]).forEach(v => (v.items||[]).forEach(it => {
        const k = it.nombre; if(!k) return;
        const c = it.cantidad||1;
        if(!cont[k]) cont[k] = {n:0, importe:0};
        cont[k].n += c;
        cont[k].importe += (precioDe(k)||0) * c;
    }));
    return Object.keys(cont).map(k=>({nombre:k, n:cont[k].n, importe:cont[k].importe})).sort((a,b)=>b.importe-a.importe || b.n-a.n);
}
// Despliega/oculta el detalle de productos de una fila de facturación.
function toggleFactDet(el){
    const d = el.nextElementSibling;
    if(!d || !d.classList.contains('fact-det')) return;
    const abierto = d.style.display !== 'none';
    d.style.display = abierto ? 'none' : 'block';
    el.classList.toggle('abierto', !abierto);
}

function enConstruccion(sec) {
    const nombres = { cotizaciones: 'Cotizaciones', pedidos: 'Pedidos', seguimientos: 'Seguimientos' };
    document.getElementById('vista').innerHTML = `
        <div class="panel-vacio">
            <i class="fas fa-screwdriver-wrench"></i>
            <h3>${nombres[sec] || sec}</h3>
            <p>Esta sección la sumamos en la próxima etapa.</p>
        </div>`;
}

// ─── CLIENTES ───────────────────────────────────────────────────
// Argumento seguro para onclick="fn(...)": JSON + escape HTML (el navegador decodifica
// las entidades antes de ejecutar el onclick, así que esc() solo no alcanza).
function jsArg(v) { return esc(JSON.stringify(String(v == null ? '' : v))); }
function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, m =>
        ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[m]));
}
function soloDigitos(t) { return String(t || '').replace(/\D/g, ''); }
// Limpia el teléfono al guardar: saca caracteres invisibles que vienen al copiar
// de WhatsApp (espacios raros, marcas de dirección) y deja solo lo válido de un
// teléfono. Así podés pegar el número tal cual y no tira error.
function limpiarTel(raw){
    return String(raw || '')
        .replace(/[​-‏‪-‮⁠﻿]/g, '')  // ancho cero / marcas bidi
        .replace(/[    ]/g, ' ')               // espacios especiales → normal
        .replace(/[^\d+()\-\s]/g, '')                              // solo dígitos + ( ) - espacios
        .replace(/\s+/g, ' ')
        .trim()
        .replace(/^[+\-=@]+\s*/, '');   // sin "+"/"="/"-"/"@" al inicio: Sheets lo tomaría como fórmula (#ERROR!)
}

let vistaClientes = 'mis';   // 'mis' (cargados por vos) o 'web' (registrados en la web)
let _pedidosCargados = false, _segCargados = false;

function norm(s){ s = String(s == null ? '' : s).trim().toLowerCase(); return s.normalize ? s.normalize('NFC') : s; }
function esWeb(c){ return c.origen === 'web' || (!c.origen && /web|registro|barra|popup/i.test(String(c.notas || ''))); }

async function ensurePedidos(force){ if(_pedidosCargados && !force) return; try{ const r=await crm({action:'list',tab:'Pedidos'}); if(r&&r.ok&&r.rows){ pedidos=r.rows; cacheSet('pedidos',pedidos);} _pedidosCargados=true; }catch(e){} }
async function ensureSeguimientos(force){ if(_segCargados && !force) return; try{ const r=await crm({action:'list',tab:'Seguimientos'}); if(r&&r.ok&&r.rows){ seguimientos=r.rows; cacheSet('seguimientos',seguimientos);} _segCargados=true; }catch(e){} }
// Pedidos de un cliente: matchea por ID permanente (lo más seguro), y por nombre/teléfono
// como respaldo para pedidos viejos. Así editar nombre/teléfono NUNCA desconecta un pedido.
function pedidosDeCliente(nombre, tel, cid){
    const n=norm(nombre), td=tel?soloDigitos(tel):'';
    return pedidos.filter(p => esDelCliente(p, cid, n, td));
}
// ¿Este pedido/cotización/seguimiento es de este cliente? Si el registro está atado a un cliente
// por ID, manda el ID (así dos "Juan Pérez" no se mezclan). Nombre o teléfono solo para registros viejos sin ID.
function esDelCliente(r, cid, nNorm, telDig){
    if (r.clienteid) return !!cid && String(r.clienteid) === String(cid);
    if (nNorm && norm(r.cliente) === nNorm) return true;
    return !!(telDig && telDig.length >= 6 && soloDigitos(r.telefono) === telDig);
}
function segsDeCliente(nombre){ const n=norm(nombre); return seguimientos.filter(s=>norm(s.cliente)===n); }
// Al renombrar un cliente, cambia su nombre en pedidos/cotizaciones/seguimientos (match por nombre viejo o teléfono).
// Así nunca se "desconecta" un pedido por editar el nombre. Silencioso; no frena el guardado del cliente.
async function renombrarEnRegistros(viejo, tel, nuevo, cid){
    try {
        await ensurePedidos();
        try { await ensureCotizaciones(); } catch(e){}
        try { await ensureSeguimientos(); } catch(e){}
        const nv = norm(viejo), td = tel ? soloDigitos(tel) : '';
        const coincide = r => esDelCliente(r, cid, nv, td);   // nunca toca registros atados a OTRO cliente
        const tareas = [];
        const barrer = (arr, tab) => (arr||[]).forEach(r => {
            if (!coincide(r)) return;
            const cambios = {};
            if (norm(r.cliente)!==norm(nuevo)) { r.cliente = nuevo; cambios.cliente = nuevo; }
            if (cid && String(r.clienteid||'')!==String(cid)) { r.clienteid = cid; cambios.clienteid = cid; }  // dejarlo atado para siempre
            if (Object.keys(cambios).length) tareas.push(crm({ action:'update', tab:tab, id:r.id, ...cambios }));
        });
        barrer(pedidos, 'Pedidos');
        barrer(cotizaciones, 'Cotizaciones');
        barrer(seguimientos, 'Seguimientos');
        if (tareas.length) {
            await Promise.all(tareas);
            cacheSet('pedidos', pedidos);
            if (seccionActual==='pedidos') filtrarPedidos();
        }
    } catch(e){ /* si algo falla, el pedido igual sigue existiendo; el match por ID/teléfono lo muestra */ }
}

async function renderClientes() {
    const v = document.getElementById('vista');
    v.innerHTML = `
        <div class="cli-tabs" style="display:none"><span id="cntMis"></span><span id="cntWeb"></span></div>
        <div class="panel-sec-head">
            <div class="panel-buscar">
                <i class="fas fa-search"></i>
                <input type="text" id="buscarCli" placeholder="Buscar por nombre, empresa, teléfono…" oninput="filtrarClientes()">
            </div>
            <button class="panel-btn-add" onclick="abrirFormCliente()"><i class="fas fa-plus"></i> Nuevo cliente</button>
        </div>
        <div class="panel-lista" id="listaClientes">${clientes.length ? '' : skel()}</div>`;
    document.querySelectorAll('.cli-tab').forEach(b => b.classList.toggle('active', b.dataset.v === vistaClientes));
    if (clientes.length) { actualizarContadores(); filtrarClientes(); }   // pintar al instante desde caché/memoria
    try {
        // Solo re-descargamos si no está cargado o si pasaron +40s (TTL): evita el
        // tironeo de pedir la planilla cada vez que entrás a Clientes.
        if (!_clientesCargados || stale('clientes')) {
            const r = await crm({ action: 'list', tab: 'Clientes' });
            if (r && r.ok && r.rows) { clientes = r.rows; cacheSet('clientes', clientes); _clientesCargados = true; }
        }
        if (seccionActual !== 'clientes') return;
        actualizarContadores();
        filtrarClientes();
        ensurePedidos().then(() => { if (seccionActual === 'clientes') filtrarClientes(); }); // sumar contador de pedidos
    } catch (e) {
        if (!clientes.length) document.getElementById('listaClientes').innerHTML =
            errorCarga('No se pudieron cargar los clientes. Revisá tu conexión.', 'renderClientes()');
    }
}

function actualizarContadores() {
    const web = clientes.filter(esWeb).length, mis = clientes.length - web;
    const m = document.getElementById('cntMis'), w = document.getElementById('cntWeb');
    if (m) m.textContent = '(' + mis + ')';
    if (w) w.textContent = '(' + web + ')';
}

function cambiarVistaClientes(v) {
    vistaClientes = v;
    document.querySelectorAll('.cli-tab').forEach(b => b.classList.toggle('active', b.dataset.v === v));
    filtrarClientes();
}

// Distancia de edición (cuántas letras hay que cambiar/agregar/sacar), para tolerar errores de tipeo.
function distEdicion(a, b){
    const m = a.length, n = b.length; if (Math.abs(m - n) > 2) return 9;
    let prev = Array.from({ length: n + 1 }, (_, j) => j);
    for (let i = 1; i <= m; i++) {
        const cur = [i];
        for (let j = 1; j <= n; j++) cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
        prev = cur;
    }
    return prev[n];
}
// ¿El texto del cliente coincide con la búsqueda? 2 = todas las palabras están; 1 = están con algún error de tipeo; 0 = no.
function coincideBusqueda(texto, q){
    const t = claveNombre(texto), palabras = claveNombre(q).split(' ').filter(Boolean);
    if (!palabras.length) return 2;
    const digitos = String(texto).replace(/\D/g, ''), qDig = String(q).replace(/\D/g, '');
    if (qDig.length >= 5 && digitos.includes(qDig)) return 2;   // teléfono o CUIT, con o sin guiones/espacios
    if (palabras.every(p => t.includes(p))) return 2;
    const tokens = t.split(' ');
    const parecida = p => p.length >= 5 && tokens.some(w => {
        const tope = p.length >= 7 ? 2 : 1;
        return distEdicion(p, w.slice(0, p.length)) <= tope || distEdicion(p, w) <= tope;
    });
    return palabras.every(p => t.includes(p) || parecida(p)) ? 1 : 0;
}
function filtrarClientes() {
    const q = (document.getElementById('buscarCli')?.value || '').trim();
    if (!q) { pintarClientes(clientes); return; }   // una sola lista: todos son clientes
    // Con algo escrito se busca en TODOS los clientes (web y cargados por vos), en todos sus datos.
    const campos = c => [c.nombre, c.empresa, c.razon, c.cuit, c.telefono, c.email, c.ciudad, c.direccion, c.notas].filter(Boolean).join(' ');
    const conPuntaje = clientes.map(c => ({ c, p: coincideBusqueda(campos(c), q) })).filter(x => x.p);
    const exactos = conPuntaje.filter(x => x.p === 2);
    pintarClientes((exactos.length ? exactos : conPuntaje).map(x => x.c));   // si no hay exactos, los parecidos (errores de tipeo)
}

function pintarClientes(lista) {
    const cont = document.getElementById('listaClientes');
    if (!cont) return;
    if (!lista.length) {
        const qCli = (document.getElementById('buscarCli') || {}).value;
        cont.innerHTML = qCli ? vacio('fa-magnifying-glass', 'Sin resultados', 'Probá con otro nombre, empresa o teléfono.')
            : vistaClientes === 'web'
            ? vacio('fa-globe', 'Todavía no se registró nadie desde la web', 'Cuando alguien cree su cuenta o pida presupuesto en virtualshopbaires.com.ar, aparece acá.')
            : vacio('fa-user-plus', 'No hay clientes cargados', 'Cargá tu primer cliente para seguir sus pedidos y presupuestos.', '<i class="fas fa-plus"></i> Nuevo cliente', 'abrirFormCliente()');
        return;
    }
    // Por fecha: el más reciente arriba y el más antiguo al final.
    lista = [...lista].sort((a,b)=>(parseFechaCRM(b.fecha)?.getTime() || 0) - (parseFechaCRM(a.fecha)?.getTime() || 0));
    cont.innerHTML = lista.map(c => {
        const tel = soloDigitos(c.telefono);
        const wa = waLink(tel, '¡Hola ' + (c.nombre || '') + '! Te escribo de Virtual Shop Baires.');
        const sub = [c.empresa, c.ciudad].filter(Boolean).join(' · ');
        const nped = _pedidosCargados ? pedidosDeCliente(c.nombre, c.telefono, c.id).length : 0;
        return `
        <div class="cli-card" onclick="verCliente('${c.id}')">
            <div class="cli-avatar">${esc(String(c.nombre || '?').charAt(0).toUpperCase())}</div>
            <div class="cli-info">
                <div class="cli-nombre">${esc(c.nombre) || '(sin nombre)'}${esMayorista(c) ? '<span class="cli-may-badge" title="Mayorista: mercadería a consignación"><i class="fas fa-handshake"></i> Mayorista</span>' : ''}<span class="cli-ped-badge${nped ? '' : ' cli-ped-0'}" title="Compras (pedidos) hechas"><i class="fas fa-bag-shopping"></i> ${nped} ${nped === 1 ? 'compra' : 'compras'}</span></div>
                ${sub ? `<div class="cli-sub">${esc(sub)}</div>` : ''}
                <div class="cli-contacto">
                    ${c.telefono ? `<span><i class="fas fa-phone"></i> ${esc(c.telefono)}</span>` : ''}
                    ${c.email ? `<span><i class="fas fa-envelope"></i> ${esc(c.email)}</span>` : ''}
                </div>
            </div>
            <div class="cli-acciones" onclick="event.stopPropagation()">
                ${wa ? `<a class="cli-btn cli-wa" href="${wa}" target="_blank" rel="noopener" title="WhatsApp"><i class="fab fa-whatsapp"></i></a>` : ''}
                <button class="cli-btn" onclick="abrirFormCliente('${c.id}')" title="Editar"><i class="fas fa-pen"></i></button>
                <button class="cli-btn cli-del" onclick="borrarCliente('${c.id}')" title="Eliminar"><i class="fas fa-trash"></i></button>
            </div>
        </div>`;
    }).join('');
}

// ── Ficha del cliente con su historial (pedidos + seguimientos) ──
async function verCliente(id) {
    const c = clientes.find(x => x.id === id);
    if (!c) return;
    document.getElementById('modalTitulo').textContent = c.nombre || 'Cliente';
    document.getElementById('modalBody').innerHTML = `
        <div class="ficha-datos">
            ${c.razon ? `<div class="ficha-fila"><span>Razón social</span><b>${esc(c.razon)}</b></div>` : ''}
            ${c.cuit ? `<div class="ficha-fila"><span>CUIT</span><b>${esc(c.cuit)}</b></div>` : ''}
            ${c.telefono ? `<div class="ficha-fila"><span>Teléfono</span><b>${esc(c.telefono)}</b></div>` : ''}
            ${c.email ? `<div class="ficha-fila"><span>Email</span><b>${esc(c.email)}</b></div>` : ''}
            ${c.empresa ? `<div class="ficha-fila"><span>Empresa/Rubro</span><b>${esc(c.empresa)}</b></div>` : ''}
            ${c.ciudad ? `<div class="ficha-fila"><span>Ciudad</span><b>${esc(c.ciudad)}</b></div>` : ''}
            ${c.direccion ? `<div class="ficha-fila"><span>Dirección</span><b>${esc(c.direccion)}</b></div>` : ''}
            ${c.notas ? `<div class="ficha-fila"><span>Notas</span><b>${esc(c.notas)}</b></div>` : ''}
        </div>
        <div class="ficha-acc">
            <button class="panel-btn-add" onclick="abrirFormPedidoDesde(${jsArg(c.nombre)},${jsArg(c.telefono)})"><i class="fas fa-plus"></i> ${esMayorista(c) ? 'Dejarle mercadería' : 'Nuevo pedido'}</button>
            ${waLink(c.telefono, `¡Hola ${(c.nombre||'').split(' ')[0]}! Te escribo de Virtual Shop Baires.`) ? `<a class="cli-btn cli-wa" href="${waLink(c.telefono, `¡Hola ${(c.nombre||'').split(' ')[0]}! Te escribo de Virtual Shop Baires.`)}" target="_blank" rel="noopener" title="WhatsApp"><i class="fab fa-whatsapp"></i></a>` : ''}
            <button class="cli-btn" onclick="abrirFormCliente('${c.id}')" title="Editar"><i class="fas fa-pen"></i></button>
            <button class="cli-btn cli-del" onclick="cerrarModal(); borrarCliente('${c.id}')" title="Eliminar cliente"><i class="fas fa-trash"></i></button>
        </div>
        <div id="fichaConsig"></div>
        <h4 class="ficha-tit">Historial</h4>
        <div id="fichaHist" class="ficha-hist">${skel('chico')}</div>`;
    abrirModal();
    await ensurePedidos();
    await ensureCotizaciones();
    const n = norm(c.nombre), td = soloDigitos(c.telefono);
    const coincide = x => esDelCliente(x, c.id, n, td);
    const peds = pedidosDeCliente(c.nombre, c.telefono, c.id);
    pintarConsignacion(c, peds);
    const cots = cotizaciones.filter(coincide);
    const hist = document.getElementById('fichaHist');
    if (!hist) return;
    if (!peds.length && !cots.length) {
        hist.innerHTML = `<div class="panel-vacio-chico">Todavía no hay pedidos ni cotizaciones de este cliente.</div>`;
        return;
    }
    hist.innerHTML =
        cots.map(x => `<div class="hist-item hist-click" onclick="pasarCotizacionAPedido('${x.id}')">
            <span class="hist-tipo hist-cot"><i class="fas fa-file-invoice-dollar"></i></span>
            <div><div class="hist-det">${esc(x.detalle) || 'Cotización'}</div><div class="hist-sub">${montoTxt(x.monto)}${x.fecha ? ' · ' + fechaTxt(x.fecha) : ''}</div></div>
            <span class="hist-topedido"><i class="fas fa-arrow-right"></i> Pedido</span>${btnBorrarHist('Cotizaciones', x.id)}</div>`).join('') +
        peds.map(p => esPedWeb(p) ? `<div class="hist-item hist-click hist-web" onclick="if(!event.target.closest('[data-comp]'))verPedidoWeb('${p.id}')">
            <span class="hist-tipo hist-ped"><i class="fas fa-globe"></i></span>
            <div><div class="hist-det">${esc(p.detalle) || 'Compra web'}</div><div class="hist-sub">Compra web · ${fmtMoney(montoVenta(p))}${p.fecha ? ' · ' + fechaTxt(p.fecha) : ''} · ${esc(p.pago || '')}${p.pagoestado ? ' (' + esc(p.pagoestado) + ')' : ''}</div>
            ${p.comprobante ? `<div class="hist-comp" data-comp="${esc(p.comprobante)}"><span class="hist-comp-cargando">Cargando comprobante…</span></div>` : ''}</div>
            ${badgeEstado(estPed(p.estado))}${btnBorrarHist('Pedidos', p.id)}</div>`
          : `<div class="hist-item hist-click" onclick="cerrarModal(); setTimeout(()=>abrirFormPedido('${p.id}'),200)">
            <span class="hist-tipo hist-ped"><i class="fas fa-box"></i></span>
            <div><div class="hist-det">${esc(p.detalle) || 'Pedido'}</div><div class="hist-sub">${montoTxt(p.monto)}${p.fecha ? ' · ' + fechaTxt(p.fecha) : ''}</div></div>
            ${badgeEstado(estPed(p.estado))}${btnBorrarHist('Pedidos', p.id)}</div>`).join('');
    cargarComprobantesMini(hist);
}

// ── Consignación: mercadería que el cliente mayorista tiene en su poder y paga a medida que vende ──
function itemsConsig(p){ const a = parseDetalle(p.detalle); return a.length ? a : itemsDePedido(p); }
function pintarConsignacion(c, peds){
    const box = document.getElementById('fichaConsig'); if (!box) return;
    const cons = (peds || []).filter(esConsig);
    if (!cons.length) { box.innerHTML = esMayorista(c) ? '<div class="consig-box consig-vacio"><i class="fas fa-handshake"></i> No tiene mercadería en consignación. Usá <b>Dejarle mercadería</b> para cargarle productos.</div>' : ''; return; }
    const total = cons.reduce((s, p) => s + numAR(p.monto), 0);
    box.innerHTML = `<div class="consig-box">
        <div class="consig-cab"><span><i class="fas fa-handshake"></i> Mercadería en su poder</span><b>${fmtMoney(total)}</b></div>
        <p class="consig-ayuda">Te la paga a medida que la vende: no figura como deuda. Cuando te pague, tocá <b>Registrar pago</b>.</p>
        ${cons.map(p => `<div class="consig-ped">
            <div class="consig-ped-top"><span>${p.fecha ? 'Desde el ' + esc(fechaTxt(p.fecha)) : 'En consignación'}</span><b>${montoTxt(p.monto) || '-'}</b></div>
            <ul>${itemsConsig(p).map(it => `<li><b>${it.cantidad}×</b> ${esc(it.nombre)}</li>`).join('')}</ul>
            <div class="consig-ped-acc">
                <button type="button" class="panel-btn-add" onclick="abrirPagoConsig('${p.id}',${jsArg(String(c.id))})"><i class="fas fa-hand-holding-dollar"></i> Registrar pago</button>
                <button type="button" class="cli-btn" title="Editar" onclick="cerrarModal(); setTimeout(()=>abrirFormPedido('${p.id}'),200)"><i class="fas fa-pen"></i></button>
            </div></div>`).join('')}
    </div>`;
}
// Valor unitario de cada ítem dentro del total del pedido en consignación (proporcional al precio de lista).
function valoresConsig(p, items){
    const monto = numAR(p.monto), lista = items.map(it => precioDe(it.nombre) * it.cantidad), sub = lista.reduce((a, b) => a + b, 0);
    const qTot = items.reduce((a, it) => a + it.cantidad, 0) || 1;
    return items.map((it, i) => sub > 0 ? (lista[i] / sub) * monto / it.cantidad : monto / qTot);
}
let _pagoConsig = null;
async function abrirPagoConsig(id, cid){
    await ensureProductosPrecios();
    const p = pedidos.find(x => String(x.id) === String(id)); if (!p) return;
    const items = itemsConsig(p);
    _pagoConsig = { id, cid, items, unit: valoresConsig(p, items), manual: false };
    document.getElementById('modalTitulo').textContent = 'Registrar pago de consignación';
    document.getElementById('modalBody').innerHTML = `
        <form class="panel-form" onsubmit="guardarPagoConsig(event)">
            <p class="consig-ayuda">Poné cuántos vendió (y te pagó) de cada producto. Si te devolvió alguno, cargalo en <b>Devolvió</b>. Lo que quede sigue en consignación.</p>
            <div class="consig-tabla">
                <div class="consig-fila consig-th"><span>Producto</span><span>Tiene</span><span>Vendió</span><span>Devolvió</span></div>
                ${items.map((it, i) => `<div class="consig-fila">
                    <span class="consig-prod">${esc(it.nombre)}</span><span class="consig-tiene">${it.cantidad}</span>
                    <input type="number" inputmode="numeric" min="0" max="${it.cantidad}" step="1" value="0" id="cv${i}" oninput="calcPagoConsig()" aria-label="Vendidos de ${esc(it.nombre)}">
                    <input type="number" inputmode="numeric" min="0" max="${it.cantidad}" step="1" value="0" id="cd${i}" oninput="calcPagoConsig()" aria-label="Devueltos de ${esc(it.nombre)}">
                </div>`).join('')}
            </div>
            <div class="panel-form-2">
                <div><label>Monto que te pagó</label><input type="text" id="cpMonto" inputmode="numeric" placeholder="$0" oninput="_pagoConsig.manual=true"></div>
                <div><label>Fecha del pago</label><input type="date" id="cpFecha" value="${hoyISO()}"></div>
            </div>
            <button type="submit" class="panel-form-submit" id="btnPagoConsig">Guardar</button>
        </form>`;
    abrirModal();
}
function leerPagoConsig(){
    return _pagoConsig.items.map((it, i) => {
        const v = Math.max(0, parseInt(document.getElementById('cv' + i).value, 10) || 0);
        const d = Math.max(0, parseInt(document.getElementById('cd' + i).value, 10) || 0);
        return { nombre: it.nombre, tiene: it.cantidad, v, d };
    });
}
function calcPagoConsig(){
    if (!_pagoConsig || _pagoConsig.manual) return;
    const t = leerPagoConsig().reduce((s, r, i) => s + r.v * _pagoConsig.unit[i], 0);
    document.getElementById('cpMonto').value = t ? montoTxt(Math.round(t)) : '';
}
async function guardarPagoConsig(e){
    e.preventDefault();
    const pc = _pagoConsig; if (!pc) return;
    const p = pedidos.find(x => String(x.id) === String(pc.id)); if (!p) return;
    const filas = leerPagoConsig();
    if (filas.some(r => r.v + r.d > r.tiene)) { alert('En algún producto pusiste más de lo que tiene.'); return; }
    const vendidos = filas.filter(r => r.v > 0), movidos = filas.some(r => r.v + r.d > 0);
    if (!movidos) { alert('Poné cuántos vendió o devolvió.'); return; }
    const cobrado = Math.round(numAR(document.getElementById('cpMonto').value) || 0);
    if (vendidos.length && !cobrado && !(await confirmar('El monto que te pagó está en $0. ¿Guardar igual?'))) return;
    const fecha = document.getElementById('cpFecha').value || hoyISO();
    const det = arr => arr.map(r => r.cant + 'x ' + r.nombre).join(', ');
    const quedan = filas.filter(r => r.tiene - r.v - r.d > 0).map(r => ({ nombre: r.nombre, cant: r.tiene - r.v - r.d }));
    const valorMovido = filas.reduce((s, r, i) => s + (r.v + r.d) * pc.unit[i], 0);
    const notaPrev = p.notas ? p.notas + ' · ' : '';
    const btn = document.getElementById('btnPagoConsig'); btn.disabled = true; btn.textContent = 'Guardando…';
    try {
        if (!quedan.length) {
            // No le queda nada: el mismo registro pasa a ser la venta (o se cierra si devolvió todo).
            const cambios = vendidos.length
                ? { detalle: det(vendidos.map(r => ({ nombre: r.nombre, cant: r.v }))), monto: String(cobrado), estado: 'Entregado', fecha, notas: notaPrev + 'Consignación saldada' }
                : { estado: 'Cancelado', notas: notaPrev + 'Consignación devuelta' };
            await crmW({ action: 'update', tab: 'Pedidos', id: p.id, ...cambios });
            Object.assign(p, cambios);
        } else {
            const resto = { detalle: det(quedan), monto: String(Math.max(0, Math.round(numAR(p.monto) - valorMovido))) };
            if (vendidos.length) {
                const venta = { cliente: p.cliente, telefono: p.telefono || telDeCliente(p.cliente) || '', fecha, detalle: det(vendidos.map(r => ({ nombre: r.nombre, cant: r.v }))),
                    monto: String(cobrado), estado: 'Entregado', notas: 'Pago de consignación', envio: 'No', enviocobrado: 'No', enviomonto: '' };
                if (p.clienteid) venta.clienteid = p.clienteid;
                // cid: si el paso siguiente falla y se reintenta, el backend devuelve la misma venta en vez de crear otra (auditoría 10/12)
                const r = await crmW({ action: 'add', tab: 'Pedidos', cid: cidDe('pc|' + p.id + '|' + p.detalle + '|' + venta.detalle + '|' + fecha), ...venta });
                pedidos.unshift({ id: (r && r.id) || 'tmp' + Date.now(), ...venta });
            }
            await crmW({ action: 'update', tab: 'Pedidos', id: p.id, ...resto });
            Object.assign(p, resto);
        }
        _pagoConsig = null;
        cerrarModal();
        if (seccionActual === 'pedidos') filtrarPedidos();
        setTimeout(() => verCliente(pc.cid), 220);
    } catch (err) { btn.disabled = false; btn.textContent = 'Guardar'; alert('No se pudo guardar. Reintentá.'); }
}

// Borrar un pedido o presupuesto desde el historial de la ficha del cliente.
function btnBorrarHist(tab, id){
    return `<button type="button" class="hist-del" title="Eliminar" aria-label="Eliminar" onclick="event.stopPropagation();borrarDeHistorial('${tab}',${jsArg(String(id))},this)"><i class="fas fa-trash"></i></button>`;
}
async function borrarDeHistorial(tab, id, btn){
    const ped = tab === 'Pedidos';
    if (!(await confirmar(ped ? '¿Eliminar este pedido? No se puede deshacer.' : '¿Eliminar este presupuesto? No se puede deshacer.'))) return;
    const copiaPed = pedidos.slice(), copiaCot = cotizaciones.slice();
    if (ped) { const i = pedidos.findIndex(x => String(x.id) === String(id)); if (i >= 0) pedidos.splice(i, 1); }
    else { cotizaciones = cotizaciones.filter(x => String(x.id) !== String(id)); cacheSet('cotizaciones', cotizaciones); }
    const it = btn && btn.closest('.hist-item'), box = it && it.parentElement;
    if (it) it.remove();
    if (box && !box.querySelector('.hist-item')) box.innerHTML = '<div class="panel-vacio-chico">Todavía no hay pedidos ni cotizaciones de este cliente.</div>';
    try { await crmW({ action: 'delete', tab, id }); }
    catch (e) {   // no se borró: vuelve a la lista (auditoría 10/12)
        if (ped) pedidos = copiaPed; else { cotizaciones = copiaCot; cacheSet('cotizaciones', cotizaciones); }
        alert('No se pudo eliminar en el servidor. Recargá y probá de nuevo.');
    }
}

// Pasa una cotización a un pedido nuevo (precarga cliente, teléfono, productos y monto).
function pasarCotizacionAPedido(id){
    const x = cotizaciones.find(c => c.id === id); if(!x) return;
    const tel = x.telefono || telDeCliente(x.cliente) || '';
    cerrarModal();
    // _cotId: al guardar el pedido, esta cotización se borra (pasa a ser pedido, pedido de Nicolás 03/12/2026).
    setTimeout(()=>abrirFormPedido(null, { cliente:x.cliente, telefono:tel, detalle:x.detalle, monto:x.monto, clienteid:x.clienteid||'', _cotId:x.id }), 200);
}

// Abrir el form de pedido con el cliente precargado (desde la ficha).
function abrirFormPedidoDesde(nombre, tel) {
    cerrarModal();
    const c = clientes.find(x => norm(x.nombre) === norm(nombre));
    setTimeout(() => abrirFormPedido(null, { cliente: nombre, telefono: tel, estado: esMayorista(c) ? 'Consignación' : '' }), 200);
}

function abrirFormCliente(id) {
    const c = id ? clientes.find(x => x.id === id) : {};
    document.getElementById('modalTitulo').textContent = id ? 'Editar cliente' : 'Nuevo cliente';
    document.getElementById('modalBody').innerHTML = `
        <form class="panel-form" onsubmit="guardarCliente(event, '${id || ''}')">
            <label>Nombre *</label>
            <input type="text" id="fNombre" value="${esc(c.nombre)}" required>
            <div class="panel-form-2">
                <div><label>Razón social</label><input type="text" id="fRazon" value="${esc(c.razon)}"></div>
                <div><label>CUIT</label><input type="text" id="fCuit" value="${esc(c.cuit)}" inputmode="numeric"></div>
            </div>
            <label>Teléfono / WhatsApp</label>
            <input type="tel" id="fTel" value="${esc(c.telefono)}" inputmode="tel">
            <label>Email</label>
            <input type="email" id="fEmail" value="${esc(c.email)}">
            <div class="panel-form-2">
                <div><label>Empresa / Rubro</label><input type="text" id="fEmpresa" value="${esc(c.empresa)}"></div>
                <div><label>Ciudad</label><input type="text" id="fCiudad" value="${esc(c.ciudad)}"></div>
            </div>
            <label>Dirección</label>
            <input type="text" id="fDireccion" value="${esc(c.direccion)}">
            <label class="cli-may-check" style="display:none"><input type="checkbox" id="fMayorista" ${esMayorista(c) ? 'checked' : ''}>
                <span><b>Cliente mayorista (a consignación)</b><small>Le dejás mercadería y te la paga a medida que la vende. Sus pedidos en consignación no aparecen como deuda.</small></span></label>
            <label>Notas</label>
            <textarea id="fNotas" rows="2">${esc(c.notas)}</textarea>
            <button type="submit" class="panel-form-submit" id="btnGuardarCli">Guardar</button>
        </form>`;
    abrirModal();
    setTimeout(() => document.getElementById('fNombre').focus(), 100);
}

async function guardarCliente(e, id) {
    e.preventDefault();
    const btn = document.getElementById('btnGuardarCli');
    const datos = {
        nombre:    document.getElementById('fNombre').value.trim(),
        razon:     document.getElementById('fRazon').value.trim(),
        cuit:      document.getElementById('fCuit').value.trim(),
        telefono:  limpiarTel(document.getElementById('fTel').value),
        email:     document.getElementById('fEmail').value.trim(),
        empresa:   document.getElementById('fEmpresa').value.trim(),
        ciudad:    document.getElementById('fCiudad').value.trim(),
        direccion: document.getElementById('fDireccion').value.trim(),
        notas:     document.getElementById('fNotas').value.trim(),
        tipo:      document.getElementById('fMayorista').checked ? 'Mayorista' : ''
    };
    if (!datos.nombre) return;
    btn.disabled = true; btn.textContent = 'Guardando…';
    try {
        if (id) {
            const c = clientes.find(x => x.id === id);
            const nombreViejo = c ? c.nombre : '';
            const telViejo = c ? c.telefono : '';
            await crmW({ action: 'update', tab: 'Clientes', id, ...datos });
            if (c) Object.assign(c, datos);            // actualizar en el acto
            cacheSet('clientes', clientes);
            // Si cambió el nombre, arrastrar el cambio a TODOS sus registros (así no se "pierden").
            if (nombreViejo && norm(nombreViejo) !== norm(datos.nombre)) {
                renombrarEnRegistros(nombreViejo, telViejo || datos.telefono, datos.nombre, id);
            }
        } else {
            datos.origen = 'panel';                     // cargado por vos (no web)
            const r = await crmW({ action: 'add', tab: 'Clientes', ...datos });
            clientes.unshift({ id: (r && r.id) || ('tmp' + Date.now()), fecha: '', ...datos });
            vistaClientes = 'mis';                       // mostrarlo en "Mis clientes"
        }
        cerrarModal();
        actualizarContadores();
        document.querySelectorAll('.cli-tab').forEach(b => b.classList.toggle('active', b.dataset.v === vistaClientes));
        filtrarClientes();                              // re-pinta desde el estado local
    } catch (err) {
        btn.disabled = false; btn.textContent = 'Guardar';
        alert('No se pudo guardar. Revisá la conexión e intentá de nuevo.');
    }
}

async function borrarCliente(id) {
    const c = clientes.find(x => x.id === id);
    if (!(await confirmar(`¿Eliminar a ${c ? c.nombre : 'este cliente'}? No se puede deshacer.`))) return;
    clientes = clientes.filter(x => x.id !== id);       // sacarlo en el acto
    actualizarContadores();
    filtrarClientes();
    try { await crmW({ action: 'delete', tab: 'Clientes', id }); }
    catch (e) { alert('No se pudo eliminar en el servidor. Recargá para verificar.'); }
}

// ─── PRODUCTOS ──────────────────────────────────────────────────
let productos = [];
let dolar = { blue: 0, oficial: 0, tipo: 'blue', hora: '' };

async function ensureDolar(force){
    if (dolar.blue && !force) return;
    try {
        const [b, o] = await Promise.all([
            fetch('https://dolarapi.com/v1/dolares/blue').then(r=>r.json()),
            fetch('https://dolarapi.com/v1/dolares/oficial').then(r=>r.json())
        ]);
        dolar.blue = b.venta || 0; dolar.oficial = o.venta || 0;
        dolar.hora = new Date().toLocaleTimeString('es-AR', { hour:'2-digit', minute:'2-digit' });
    } catch(e){}
}
function dolarValor(){ return dolar[dolar.tipo] || 0; }
function pintarBarraDolar(){
    const el = document.getElementById('barraDolar'); if(!el) return;
    if (window.MODO_OPS) { el.innerHTML = ''; el.style.display = 'none'; return; }   // Operaciones no ve el dólar
    el.innerHTML = dolarValor() ? `
        <div class="dol-tipo">
            <button class="${dolar.tipo==='blue'?'active':''}" onclick="cambiarDolarTipo('blue')">Blue</button>
            <button class="${dolar.tipo==='oficial'?'active':''}" onclick="cambiarDolarTipo('oficial')">Oficial</button>
        </div>
        <div class="dol-val">US$1 = <b>${fmtMoney(dolarValor())}</b>${dolar.hora?` <span>· ${dolar.hora}</span>`:''}</div>
        <button class="dol-refresh" onclick="refrescarDolar()" title="Actualizar"><i class="fas fa-rotate"></i></button>`
        : `<span class="dol-off">Sin cotización del dólar (revisá tu conexión)</span>`;
}
function repintarPreciosSec(){ if(seccionActual==='productos') filtrarProductos(); }
function cambiarDolarTipo(t){ dolar.tipo=t; pintarBarraDolar(); repintarPreciosSec(); }
async function refrescarDolar(){ const el=document.getElementById('barraDolar'); if(el)el.innerHTML='<i class="fas fa-rotate fa-spin"></i>'; await ensureDolar(true); pintarBarraDolar(); repintarPreciosSec(); }

async function renderProductos() {
    prodCat = 'all';
    fotosActuales().then(cambio => { if (cambio && seccionActual === 'productos' && productos.length) filtrarProductos(); });
    const v = document.getElementById('vista');
    const LINK_MAY = 'https://virtualshopbaires.com.ar/mayorista.html';
    const msgMay = '¡Hola! Te paso la lista de precios mayoristas de Virtual Shop Baires: ' + LINK_MAY;
    if (!mayorista.length) mayorista = cacheGet('mayorista') || [];
    v.innerHTML = `
        <div class="dol-bar" id="barraDolar"></div>
        <div class="panel-sec-head">
            <div class="panel-buscar">
                <i class="fas fa-search"></i>
                <input type="text" id="buscarProd" placeholder="Buscar por nombre, SKU o color…" oninput="filtrarProductos()">
            </div>
            <button class="panel-btn-add" onclick="abrirFormProductoNuevo()"><i class="fas fa-plus"></i> Nuevo producto</button>
            <button class="panel-btn-add prod-btn-cat" onclick="abrirFormCategoria()"><i class="fas fa-folder-plus"></i> Nueva categoría</button>
        </div>
        <p class="prod-ayuda">${window.MODO_OPS ? 'El precio, el stock y la estrella de destacado se cambian desde la lista. Tocá el resto de la fila para abrir la ficha completa.' : 'El precio, el stock y la estrella de destacado se cambian desde la lista. Tocá el resto de la fila para abrir la ficha completa.'} Se guarda al instante.</p>
        <div class="prod-cats" id="prodCats"></div>
        <div class="prod-resumen" id="prodResumen"></div>
        <div class="prod-filtros" id="prodFiltros"></div>
        <div class="panel-lista" id="listaProd">${productos.length ? '' : skel()}</div>`;
    ensureDolar().then(()=>{ pintarBarraDolar(); if(seccionActual==='productos' && productos.length) filtrarProductos(); });
    ensurePedidos().then(()=>{ if(seccionActual==='productos' && productos.length) filtrarProductos(); });   // para "X vendidos"
    if (false) crm({ action:'mayorista_list', tab:'Clientes' }).then(r => {   // VSB no tiene mayorista
        if (r && r.ok && r.rows) { mayorista = r.rows; cacheSet('mayorista', mayorista); _mayoristaCargado = true; }
        if (seccionActual === 'productos' && productos.length) filtrarProductos();
    }).catch(() => {});
    if (productos.length) { renderProdCats(); filtrarProductos(); }   // instantáneo desde caché/memoria
    try {
        const r = await crm({ action: 'productos_list', tab: 'Clientes' });
        if (r && r.ok && r.rows) { productos = r.rows; cacheSet('productos', productos); _preciosCargados = true; }
        if (seccionActual !== 'productos') return;
        renderProdCats();
        filtrarProductos();
    } catch (e) {
        if (!productos.length) document.getElementById('listaProd').innerHTML = `<div class="panel-error">No se pudieron cargar los productos.<br><button class="panel-reintentar" onclick="renderProductos()"><i class="fas fa-rotate"></i> Reintentar</button></div>`;
    }
}

// Categoría de un producto de la planilla (según el catálogo, por nombre o sheetName).
function catDeProducto(nombre){
    const n = norm(nombre);
    const cat = (window.SANOU_PRODUCTOS||[]).find(p => norm(p.name)===n || (p.sheetName && norm(p.sheetName)===n));
    return cat ? cat.category : 'otros';   // los que no están en el catálogo van a "Otros"
}
// Producto del catálogo (para saber en qué carpeta están sus fotos).
function catalogoDe(nombre){
    const n = norm(nombre);
    return (window.SANOU_PRODUCTOS||[]).find(p => norm(p.name)===n || (p.sheetName && norm(p.sheetName)===n)) || null;
}
let prodCat = 'all';
function renderProdCats(){
    const cont = document.getElementById('prodCats'); if(!cont) return;
    const nombres = catNombres();
    const conProd = {};
    productos.forEach(p => { conProd[catDeProducto(p.nombre)] = true; });
    // categorías conocidas con productos + cualquier otra suelta que aparezca
    const extraCats = ((window.SANOU_EXTRA || {}).categorias || []).map(c => c.key);
    const orden = Object.keys(nombres).filter(k => conProd[k] || extraCats.includes(k));
    Object.keys(conProd).forEach(k => { if(!orden.includes(k)) orden.push(k); });
    const claves = ['all', ...orden];
    const nom = k => k==='all' ? 'Todas las categorías' : esc(nombres[k]||k);
    // Botón que despliega TODAS las categorías juntas (sin deslizar de costado); al elegir una se cierra.
    cont.classList.add('cats-plegables'); cont.classList.toggle('abiertas', _catsAbiertas);
    cont.innerHTML = `<button type="button" class="cats-toggle" aria-expanded="${_catsAbiertas}" onclick="toggleCats()">
            <i class="fas fa-layer-group"></i><span>${nom(prodCat)}</span><i class="fas fa-chevron-down cats-chev"></i></button>
        <div class="cats-grid">${claves.map(k =>
            `<button class="prod-cat${k===prodCat?' active':''}" onclick="prodCategoria('${k}')">${k==='all'?'Todas':esc(nombres[k]||k)}</button>`).join('')}</div>
        ${linksCategoriaHTML(prodCat, nombres)}`;
}
// Links por categoría (pedido de Nicolás 03/12/2026): web (página de la categoría) y lista mayorista filtrada.
// Las claves base tienen slug fijo (igual que gen-seo-paginas.js); las creadas en el CRM usan el slug del nombre.
const CAT_SLUG_WEB = { pinzas:'crimpadoras-hidraulicas', dobladoras:'dobladoras-de-cano', cortahierro:'cortadoras-de-hierro',
    mordazas:'mordazas-de-torno', bombas:'bombas-hidraulicas', sacabocados:'sacabocados-hidraulicos', cilindros:'cilindros-hidraulicos',
    cortadoras:'cortadoras-de-barras-cobre-aluminio', extractores:'extractores-hidraulicos', punzonadoras:'punzonadoras-hidraulicas',
    motores:'herramientas-para-vehiculos', otros:'otras-herramientas' };
const slugTxt = t => String(t||'').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g,'').replace(/[^a-z0-9]+/g,'-').replace(/^-+|-+$/g,'');
function linkWebCategoria(k, nombres){ const sl = CAT_SLUG_WEB[k] || slugTxt((nombres||catNombres())[k] || k); return 'https://virtualshopbaires.com.ar/productos.html?cat=' + encodeURIComponent((nombres||catNombres())[k] || k); }   // anda para todas las categorías
function linkMayCategoria(k){ return 'https://virtualshopbaires.com.ar/mayorista.html?cat=' + encodeURIComponent(k); }
function linksCategoriaHTML(k, nombres){
    if (!k || k === 'all') return '';
    const web = linkWebCategoria(k, nombres), may = linkMayCategoria(k), nom = esc((nombres||{})[k] || k);
    const fila = (tit, url, ic) => `<div class="cat-link">
            <div class="cat-link-txt"><b><i class="fas ${ic}"></i> ${tit}</b><span>${esc(url)}</span></div>
            <div class="cat-link-btns">
                <button type="button" class="panel-btn-add" onclick="copiarLink('${url}', this)"><i class="fas fa-copy"></i> Copiar</button>
                <a class="cli-btn" href="${url}" target="_blank" rel="noopener" title="Abrir"><i class="fas fa-arrow-up-right-from-square"></i></a>
            </div></div>`;
    return `<div class="cat-links"><div class="cat-links-tit">Links de «${nom}»</div>
        ${fila('Web', web, 'fa-globe')}</div>`;
}
let _catsAbiertas = false;
function toggleCats(){ _catsAbiertas = !_catsAbiertas; renderProdCats(); }
function prodCategoria(k){ prodCat = k; _catsAbiertas = false; renderProdCats(); filtrarProductos(); }

// Filtros de la lista, como en el CRM anterior: ver u ocultar los que tienen stock y los que no,
// solo destacados, sin SKU, sin foto, y orden por precio.
const _prodFil = { verCon: true, verSin: true, destacados: false, sinSku: false, sinFoto: false, orden: 'normal' };
function toggleFiltroProd(k){ _prodFil[k] = !_prodFil[k]; filtrarProductos(); }
function ordenProd(v){ _prodFil.orden = v; filtrarProductos(); }
function limpiarFiltrosProd(){ Object.assign(_prodFil, { verCon: true, verSin: true, destacados: false, sinSku: false, sinFoto: false }); filtrarProductos(); }
function pintarFiltrosProd(nCon, nSin){
    const el = document.getElementById('prodFiltros'); if (!el) return;
    const f = _prodFil;
    const ver = (k, txt, n, cls) => `<button type="button" class="pf-btn ${cls}${f[k] ? ' on' : ''}" aria-pressed="${f[k]}" onclick="toggleFiltroProd('${k}')" title="${f[k] ? 'Ocultar' : 'Mostrar'} los productos ${txt.toLowerCase()}"><i class="fas ${f[k] ? 'fa-eye' : 'fa-eye-slash'}" aria-hidden="true"></i> ${txt} <b>${n}</b></button>`;
    const chip = (k, txt, ic) => `<button type="button" class="pf-btn pf-chip${f[k] ? ' on' : ''}" aria-pressed="${f[k]}" onclick="toggleFiltroProd('${k}')"><i class="fas ${ic}" aria-hidden="true"></i> ${txt}</button>`;
    const tocado = !f.verCon || !f.verSin || f.destacados || f.sinSku || f.sinFoto;
    el.innerHTML = `<span class="pf-tit">Mostrar:</span>${ver('verCon', 'Con stock', nCon, 'pf-con')}${ver('verSin', 'Sin stock', nSin, 'pf-sin')}
        <span class="pf-sep" aria-hidden="true"></span>
        ${chip('destacados', 'Destacados', 'fa-star')}${chip('sinSku', 'Sin SKU', 'fa-tag')}${chip('sinFoto', 'Sin foto', 'fa-image')}
        ${tocado ? '<button type="button" class="pf-btn pf-limpiar" onclick="limpiarFiltrosProd()"><i class="fas fa-xmark" aria-hidden="true"></i> Ver todos</button>' : ''}
        <select class="pf-orden" aria-label="Orden de la lista" onchange="ordenProd(this.value)">
            <option value="normal"${f.orden === 'normal' ? ' selected' : ''}>Orden de siempre</option>
            <option value="precio-asc"${f.orden === 'precio-asc' ? ' selected' : ''}>Precio: menor a mayor</option>
            <option value="precio-desc"${f.orden === 'precio-desc' ? ' selected' : ''}>Precio: mayor a menor</option>
        </select>`;
}
function filtrarProductos() {
    const q = (document.getElementById('buscarProd').value || '').toLowerCase().trim();
    const f = _prodFil;
    let lista = productos;
    if (prodCat !== 'all') lista = lista.filter(p => catDeProducto(p.nombre) === prodCat);
    if (q) lista = lista.filter(p => {
        if (p.nombre.toLowerCase().includes(q) || String(p.sku || '').toLowerCase().includes(q)) return true;
        const cp = catalogoDe(p.nombre);   // también por color/talle o SKU de una variante
        return !!cp && (cp.variantes || []).some(v => (String(v.nombre || '') + ' ' + String((v._f && v._f.sku) || '')).toLowerCase().includes(q));
    });
    if (f.destacados) lista = lista.filter(p => p.destacado);
    if (f.sinSku) lista = lista.filter(p => !String(p.sku || '').trim());
    if (f.sinFoto) lista = lista.filter(p => { const cp = catalogoDe(p.nombre); return !cp || !getImgsPanel(cp).length; });
    const nCon = lista.filter(p => p.stock).length;
    pintarFiltrosProd(nCon, lista.length - nCon);
    if (!f.verCon || !f.verSin) lista = lista.filter(p => p.stock ? f.verCon : f.verSin);
    if (f.orden !== 'normal') {   // sin precio cargado: siempre al final
        const num = p => parseInt(String(p.precio == null ? '' : p.precio).replace(/[^\d]/g, ''), 10) || 0, sg = f.orden === 'precio-asc' ? 1 : -1;
        lista = lista.map((p, i) => ({ p, i, n: num(p) })).sort((a, b) => (!a.n - !b.n) || (a.n - b.n) * sg || a.i - b.i).map(x => x.p);
    } else if (prodCat === 'pinzas') lista = ordenarPinzas(lista);
    pintarProductos(lista, q || !f.verCon || !f.verSin || f.destacados || f.sinSku || f.sinFoto);
}
// Pinzas ordenadas por medida: primero la manual HHYJ-50, después de menor a mayor (70, 120, 150, 300, 400, 500);
// a igual medida, sin bomba antes que con bomba; las que no tienen medida (engrafadora) van al final.
function medidaPinza(nombre){
    const n = String(nombre || '').toUpperCase();
    if (/HHYJ/.test(n)) return 0;
    const m = n.match(/HHY-?(\d+)/);
    return m ? parseInt(m[1], 10) : 99999;
}
function ordenarPinzas(lista){
    return lista.map((p, i) => ({ p, i, k: medidaPinza(p.nombre), b: /BOMBA/i.test(p.nombre) ? 1 : 0 }))
        .sort((a, b) => a.k - b.k || a.b - b.b || a.i - b.i).map(x => x.p);
}

function precioTxt(v) {
    const n = String(v == null ? '' : v).replace(/[^\d]/g, '');
    return n ? '$' + parseInt(n, 10).toLocaleString('es-AR') : '';
}

// Unidades vendidas por producto, sumadas desde los pedidos del CRM.
// Vendidos = pedidos Entregados/Cobrados. En curso = los demás, salvo cancelados/rechazados.
// El producto se reconoce por el nombre (sin importar tildes ni mayúsculas) o por su MODELO
// (HHY-120A, HHG-16, HHYG-50D, mordaza 100 mm…), así suma aunque el pedido lo escriba distinto.
function sinAcentos(s){ return String(s == null ? '' : s).normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase(); }
function claveNombre(s){ return sinAcentos(s).replace(/\((precio )?(mayorista|unitario)\)/g, '').replace(/[^a-z0-9]+/g, ' ').trim(); }
function modelosDe(s){
    const t = sinAcentos(s), out = new Set();
    (t.match(/\b[a-z]{2,4}\s?-?\s?\d{1,4}[a-z]{0,3}\b/g) || []).forEach(m => {
        const k = m.replace(/[\s-]/g, '');
        if (!/^(mm|nm|cm|kg|ton|gba|cp)\d/.test(k)) out.add(k);
    });
    const mm = t.match(/(\d{2,3})\s?mm\b/);
    if (mm && /mordaza/.test(t)) out.add('mordaza' + mm[1]);
    return out;
}
// Productos de un pedido: los de la compra web (con cantidades exactas) o los del detalle escrito.
function itemsDePedido(ped){
    try { const a = JSON.parse(ped.items || '[]'); if (Array.isArray(a) && a.length) return a.map(i => ({ nombre: i.n, cantidad: parseInt(i.q, 10) || 1 })); } catch (e) {}
    return String(ped.detalle || '').replace(/^\s*mayorista:\s*/i, '').split(',').map(x => x.trim()).filter(Boolean).map(x => {
        let m = x.match(/^(\d+)\s*[x×]\s*(.+)$/i); if (m) return { nombre: m[2], cantidad: parseInt(m[1], 10) };
        m = x.match(/^(.+?)\s*[x×]\s*(\d+)$/i); if (m) return { nombre: m[1], cantidad: parseInt(m[2], 10) };
        return { nombre: x, cantidad: 1 };
    });
}
const tokensDe = s => new Set(claveNombre(s).split(' ').filter(Boolean));
// Ventas por producto: cada renglón de cada pedido se asigna a UN solo producto, el que más se parece:
// 1) nombre igual (sin tildes ni mayúsculas); 2) si no, el que comparte el modelo (HHY-120A, mordaza 100 mm…)
// y más palabras del nombre. Si hay empate, no se asigna (así "Matriz … HHK-8" no se lleva las ventas
// del Sacabocados HHK-8). Devuelve, por nombre de producto: vendidos, en curso y quiénes compraron.
function ventasPorProducto(listaProductos){
    const cands = (listaProductos || productos || []).map(p => {
        const cp = catalogoDe(p.nombre);
        const nombres = [p.nombre]; if (cp) { nombres.push(cp.name); if (cp.sheetName) nombres.push(cp.sheetName); }
        const modelos = new Set(); nombres.forEach(n => modelosDe(n).forEach(m => modelos.add(m)));
        return { nombre: p.nombre, claves: new Set(nombres.map(claveNombre)), modelos, tokens: tokensDe(nombres[nombres.length > 1 ? 1 : 0]) };
    });
    const res = new Map(cands.map(c => [c.nombre, { vend: 0, curso: 0, compras: [] }]));
    (pedidos || []).forEach(ped => {
        const est = estPed(ped.estado);
        if (/cancel|rechaz|perdid|anulad/i.test(est)) return;
        const tipo = est === 'Entregado' ? 'vend' : 'curso';
        itemsDePedido(ped).forEach(it => {
            const clave = claveNombre(it.nombre); if (!clave) return;
            const mods = modelosDe(it.nombre), toks = tokensDe(it.nombre);
            let mejor = null, mejorP = 0, empate = false;
            cands.forEach(c => {
                let p = 0;
                if (c.claves.has(clave)) p = 1000;
                else {
                    const comunes = [...mods].filter(m => c.modelos.has(m)).length;
                    if (comunes) { const inter = [...toks].filter(t => c.tokens.has(t)).length; p = comunes * 10 + inter / (toks.size + c.tokens.size - inter || 1); }
                }
                if (p > mejorP) { mejor = c; mejorP = p; empate = false; } else if (p && p === mejorP) empate = true;
            });
            if (!mejor || empate) return;
            const r = res.get(mejor.nombre);
            r[tipo] += it.cantidad || 1;
            r.compras.push({ ped, cantidad: it.cantidad || 1, tipo });
        });
    });
    return res;
}
function ventasDe(nombre, mapa){ return mapa.get(nombre) || { vend: 0, curso: 0, compras: [] }; }
// Tocar "X vendidos": quiénes compraron el producto (agrupado por cliente), con sus pedidos.
function verCompradores(i){
    const p = productos[i]; if (!p) return;
    const v = ventasDe(p.nombre, ventasPorProducto(productos));
    const porCliente = new Map();
    v.compras.forEach(c => {
        const k = norm(c.ped.cliente || '') || ('tel' + soloDigitos(c.ped.telefono));
        const g = porCliente.get(k) || { cliente: c.ped.cliente || '(sin nombre)', telefono: c.ped.telefono || '', unidades: 0, pedidos: [] };
        g.unidades += c.cantidad; g.pedidos.push(c); porCliente.set(k, g);
    });
    const grupos = [...porCliente.values()].sort((a, b) => b.unidades - a.unidades);
    document.getElementById('modalTitulo').textContent = 'Compraron: ' + p.nombre;
    document.getElementById('modalBody').innerHTML = !grupos.length
        ? vacio('fa-bag-shopping', 'Todavía nadie lo compró', 'Cuando cargues un pedido con este producto, aparece acá quién lo compró.')
        : `<p class="prod-ayuda">${v.vend} vendido${v.vend === 1 ? '' : 's'}${v.curso ? ` · ${v.curso} en pedidos sin entregar` : ''} · ${grupos.length} cliente${grupos.length === 1 ? '' : 's'}</p>
           <div class="comp-lista">${grupos.map(g => {
                const wa = waLink(g.telefono, `¡Hola ${String(g.cliente).split(' ')[0]}! Te escribo de Virtual Shop Baires.`);
                return `<div class="comp-cli">
                    <div class="comp-top"><b>${esc(g.cliente)}</b><span class="comp-u">${g.unidades} u.</span>${wa ? `<a class="cli-btn cli-wa" href="${wa}" target="_blank" rel="noopener" title="WhatsApp"><i class="fab fa-whatsapp"></i></a>` : ''}</div>
                    ${g.telefono ? `<div class="comp-tel"><i class="fas fa-phone"></i> ${esc(g.telefono)}</div>` : ''}
                    ${g.pedidos.map(c => `<button type="button" class="comp-ped" data-ped="${esc(c.ped.id)}">
                        <span>${c.cantidad} u. · ${esc(fechaTxt ? fechaTxt(c.ped.fecha) : String(c.ped.fecha || '').slice(0, 10))}${esPedWeb(c.ped) ? ' · <i class="fas fa-globe"></i> web' : ''}</span>
                        ${badgeEstado(estPed(c.ped.estado))}</button>`).join('')}
                </div>`; }).join('')}</div>`;
    abrirModal();
    document.querySelectorAll('#modalBody .comp-ped').forEach(b => b.addEventListener('click', () => {
        const ped = pedidos.find(x => String(x.id) === b.dataset.ped); if (!ped) return;
        if (esPedWeb(ped)) verPedidoWeb(ped.id); else { cerrarModal(); setTimeout(() => abrirFormPedido(ped.id), 200); }
    }));
}
function pintarProductos(lista, q) {
    const cont = document.getElementById('listaProd');
    if (!cont) return;
    if (!lista.length) {
        cont.innerHTML = q ? vacio('fa-magnifying-glass', 'Sin resultados', 'Probá con otra búsqueda o cambiá los filtros de arriba.') : vacio('fa-box-open', 'No hay productos en la planilla', 'Los productos salen de la planilla de precios. Si acabás de cargarlos, recargá.', '<i class="fas fa-rotate"></i> Recargar', 'renderProductos()');
        return;
    }
    const ventas = ventasPorProducto(productos);   // con TODOS los productos, así cada venta va a uno solo
    const mayDe = mapaMayorista();
    pintarResumenProd(lista, mayDe);
    const unico = lista.length === 1;
    _ventasProd = ventas; _mayProd = mayDe; _listaProd = lista;
    cont.innerHTML = lista.map(p => {
        const i = productos.indexOf(p);
        const cp = catalogoDe(p.nombre);
        const abierto = unico || _prodAbiertos.has(p.nombre);
        const tecla = `if(event.target===this&&(event.key==='Enter'||event.key===' ')){event.preventDefault();toggleProd(${i})}`;
        // Fila compacta (pedido de Nicolás 24/12): precio, stock y destacado se cambian desde acá; tocar el resto abre la ficha.
        return `
        <div class="prod-card prod-plegable${abierto ? ' abierto' : ''}${p.stock ? '' : ' prod-card-sinstock'}" id="prod-${i}">
            <div class="prod-head" role="button" tabindex="0" aria-expanded="${abierto}" onclick="toggleProd(${i})" onkeydown="${tecla}">
                ${fotoProdHead(cp, p.nombre)}
                <span class="prod-head-txt">
                    <span class="prod-nombre">${esc(p.nombre)}</span>
                    <span class="prod-tags">${tagsProd(p)}</span>
                </span>
                <span class="prod-rapido" onclick="event.stopPropagation()">
                    <input class="pr-precio" type="text" inputmode="numeric" data-campo="precio" value="${esc(precioTxt(p.precio))}" placeholder="Precio" aria-label="Precio de ${esc(p.nombre)}" title="Precio (transferencia)"
                        onchange="guardarProducto(${i},'precio',this.value)">
                    <label class="prod-sw pr-sw" title="En stock">
                        <input type="checkbox" data-campo="stock" ${p.stock ? 'checked' : ''} aria-label="En stock" onchange="guardarProducto(${i},'stock',this.checked)">
                        <span class="prod-sw-track"></span><small>Stock</small>
                    </label>
                    <label class="pr-star" title="Destacado">
                        <input type="checkbox" data-campo="destacado" ${p.destacado ? 'checked' : ''} aria-label="Destacado" onchange="guardarProducto(${i},'destacado',this.checked)">
                        <i class="fas fa-star" aria-hidden="true"></i>
                    </label>
                </span>
                <i class="fas fa-chevron-down prod-chev" aria-hidden="true"></i>
            </div>
            <div class="prod-body"><div class="prod-body-in"${abierto ? ' data-listo="1"' : ''}>${abierto ? cuerpoProd(i) : ''}</div></div>
        </div>`;
    }).join('') + mayoristaSueltos(mayDe);
    marcarRecortes();
    const ab = cont.querySelector('.prod-plegable.abierto'); if (ab) iniciarFotosFicha(parseInt(ab.id.slice(5), 10));
}
let _ventasProd = null, _mayProd = null, _listaProd = [];
function tagsProd(p){
    return (p.stock ? `<span class="ptag ok">${p.cantidad > 0 ? p.cantidad + ' en stock' : 'En stock'}</span>` : '<span class="ptag bad">Sin stock</span>')
        + (String(p.sku || '').trim() ? '' : '<span class="ptag warn">Sin SKU</span>');
}
// La ficha completa se arma recién al abrirla: la lista queda liviana y abre al instante.
function cuerpoProd(i){
    const p = productos[i]; if (!p) return '';
    const cp = catalogoDe(p.nombre);
    const vt = ventasDe(p.nombre, _ventasProd || ventasPorProducto(productos));
    const m = _mayProd ? _mayProd.get(p) : null;
    return `<div class="ficha">
        <div class="ficha-datos">
            <div class="prod-top">
                <button type="button" class="prod-vendidos${vt.vend ? '' : ' cero'}" onclick="verCompradores(${i})" title="Ver quiénes lo compraron"><i class="fas fa-bag-shopping"></i> ${vt.vend} vendido${vt.vend === 1 ? '' : 's'}${vt.curso ? ` <small>+${vt.curso} en curso</small>` : ''}</button>
                <span class="prod-ok" id="prodok-${i}"><i class="fas fa-check"></i> Guardado</span>
            </div>
            ${bloqueCosto(p, i)}
            <div class="prod-blk"><p class="prod-blk-t"><i class="fas fa-globe"></i> Público <small>web y Marketplace</small></p>
            <div class="prod-campos">
                <label class="prod-num">Precio (transferencia)
                    <input type="text" inputmode="numeric" data-campo="precio" value="${esc(precioTxt(p.precio))}"
                        onchange="guardarProducto(${i},'precio',this.value)">
                </label>
                <label class="prod-num">Cantidad en stock
                    <input type="text" inputmode="numeric" data-campo="cantidad" value="${p.cantidad === '' || p.cantidad == null ? '' : esc(p.cantidad)}" placeholder="Sin cargar"
                        onchange="guardarProducto(${i},'cantidad',this.value)">
                </label>
                <label class="prod-sw">
                    <input type="checkbox" data-campo="stock" ${p.stock ? 'checked' : ''} onchange="guardarProducto(${i},'stock',this.checked)">
                    <span class="prod-sw-track"></span> En stock
                </label>
                <label class="prod-sw prod-sw-star">
                    <input type="checkbox" data-campo="destacado" ${p.destacado ? 'checked' : ''} onchange="guardarProducto(${i},'destacado',this.checked)">
                    <span class="prod-sw-track"></span> Destacado
                </label>
            </div>
            <div class="prod-gan-wrap">${gananciaTxt(p, parseInt(String(p.precio).replace(/[^\d]/g,''),10) || 0)}</div>
            </div>
            ${bloqueMayProd(p, m)}
            ${!cp && borradoDe(p.nombre) ? `<div class="prod-borrado"><span><i class="fas fa-eye-slash"></i> Sacado de la web</span>
                <button class="prod-fotos-btn" onclick="restaurarProducto(${borradoDe(p.nombre).id})"><i class="fas fa-rotate-left"></i> Volver a publicar</button></div>` : ''}
            ${cp ? `<button class="prod-link-btn" onclick="copiarLinkProducto(${cp.id}, this)"><i class="fas fa-link"></i> Copiar link del producto</button>
            <div class="prod-btns prod-extra-btns">
                <button class="prod-fotos-btn" onclick="abrirFormProductoNuevo(${cp.id})"><i class="fas fa-pen"></i> Editar ficha</button>
                <button class="prod-fotos-btn prod-borrar-btn" onclick="borrarProductoCatalogo(${cp.id})"><i class="fas fa-trash"></i> ${cp.extra ? 'Borrar producto' : 'Sacar de la web'}</button>
            </div>` : ''}
        </div>
        ${cp ? `<div class="ficha-fotos"><p class="prod-blk-t"><i class="fas fa-camera"></i> Fotos</p>${fotosWrapHTML()}</div>` : ''}
        ${cp && typeof bloqueVariantes === 'function' ? `<div class="ficha-ancho">${bloqueVariantes(cp)}</div>` : ''}
        ${cp ? `<div class="ficha-ancho">${bloqueDescProd(cp)}</div>` : ''}
    </div>`;
}
// Fotos dentro de la ficha: el mismo gestor de siempre (subir, arrastrar para ordenar, borrar), sin ventana aparte.
function iniciarFotosFicha(i){
    const p = productos[i], el = document.getElementById('prod-' + i); if (!p || !el) return;
    const wrap = el.querySelector('.ficha-fotos .fotos-wrap'), cp = catalogoDe(p.nombre); if (!wrap || !cp) return;
    _fotosProd = { nombre: p.nombre, cf: cp.catFolder || cp.category, fo: cp.folder || cp.name, lista: [] };
    habilitarSoltarFotos(wrap);
    cargarFotos();
}
// Actualiza una sola fila (etiquetas, campos y ganancia) sin volver a dibujar toda la lista.
function refrescarProd(i){
    const p = productos[i], el = document.getElementById('prod-' + i);
    if (!p || !el) { if (document.getElementById('buscarProd')) filtrarProductos(); return; }
    el.classList.toggle('prod-card-sinstock', !p.stock);
    const tags = el.querySelector('.prod-head .prod-tags'); if (tags) tags.innerHTML = tagsProd(p);
    el.querySelectorAll('[data-campo]').forEach(inp => {
        if (inp === document.activeElement) return;
        const c = inp.dataset.campo;
        if (inp.type === 'checkbox') inp.checked = !!p[c];
        else if (c === 'precio') inp.value = precioTxt(p.precio);
        else if (c === 'cantidad') inp.value = p.cantidad === '' || p.cantidad == null ? '' : p.cantidad;
        else if (c === 'sku') inp.value = p.sku || '';
    });
    const g = el.querySelector('.prod-gan-wrap'); if (g) g.innerHTML = gananciaTxt(p, parseInt(String(p.precio).replace(/[^\d]/g,''),10) || 0);
    if (_mayProd) pintarResumenProd(_listaProd, _mayProd);
}
function marcarRecortes(){
    document.querySelectorAll('.prod-rec[data-folder]').forEach(el => {
        const folder = el.getAttribute('data-folder');
        if(!folder) return;
        const url = REC_BASE + encodeURIComponent(folder) + '.png';
        fetch(url, { method:'HEAD', cache:'no-store' })
            .then(r => pintarRecBadge(el, r.ok))
            .catch(() => {
                const img = new Image();
                img.onload = () => pintarRecBadge(el, true);
                img.onerror = () => pintarRecBadge(el, false);
                img.src = url + '?_=' + Date.now();
            });
    });
}
// Sube el recorte 3D (PNG transparente) del producto. Se manda tal cual (solo se achica si es enorme).
async function subirRecorte(input, archivo){
    const file = archivo || (input.files && input.files[0]); input.value = '';
    if (!file) return;
    const lbl = input.closest('label'), span = lbl.querySelector('span'), txt = span.textContent;
    if (file.type !== 'image/png') { alert('El recorte tiene que ser un PNG con fondo transparente.'); return; }
    span.textContent = 'Subiendo…'; lbl.classList.add('subiendo');
    try {
        let dataUrl = await new Promise((res, rej) => { const fr = new FileReader(); fr.onload = () => res(fr.result); fr.onerror = rej; fr.readAsDataURL(file); });
        if (file.size > 4 * 1024 * 1024) dataUrl = await achicarPng(dataUrl, 1800);
        let auth = ''; try { auth = localStorage.getItem('sanou_auth') || ''; } catch (e) {}
        const params = new URLSearchParams({ action: 'recorte_subir', tab: 'Clientes', folder: input.dataset.folder, data: dataUrl.replace(/^data:[^,]*,/, ''), auth });
        const r = await fetch(CRM_URL, { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: params.toString() });
        const j = await r.json().catch(() => null);
        if (!j || !j.ok) throw new Error((j && j.error) || 'Sin respuesta del servidor');
        const badge = document.getElementById(input.dataset.rec); if (badge) { badge.className = 'prod-rec'; pintarRecBadge(badge, true); }
        span.textContent = 'Cambiar recorte PNG';
        alert('Recorte subido. En la tienda se ve en ~1 minuto.');
    } catch (e) { span.textContent = txt; alert('No se pudo subir el recorte: ' + (e.message || 'error')); }
    lbl.classList.remove('subiendo');
}
// Arrastrar el PNG desde la compu y soltarlo sobre el recuadro del recorte de cada producto.
(function soltarRecortes(){
    const zona = e => e.target.closest && e.target.closest('.prod-rec-fila');
    const esArchivo = e => e.dataTransfer && [...(e.dataTransfer.types || [])].includes('Files');
    document.addEventListener('dragover', e => { const z = zona(e); if (!z || !esArchivo(e)) return; e.preventDefault(); e.dataTransfer.dropEffect = 'copy'; z.classList.add('soltando'); });
    document.addEventListener('dragleave', e => { const z = zona(e); if (z && !z.contains(e.relatedTarget)) z.classList.remove('soltando'); });
    document.addEventListener('drop', e => {
        const z = zona(e); if (!z || !esArchivo(e)) return;
        e.preventDefault(); z.classList.remove('soltando');
        const input = z.querySelector('.prod-rec-subir input'), f = e.dataTransfer.files && e.dataTransfer.files[0];
        if (input && f) subirRecorte(input, f);
    });
})();
function achicarPng(dataUrl, max){
    return new Promise((res, rej) => { const img = new Image(); img.onload = () => {
        const k = Math.min(1, max / Math.max(img.width, img.height)), c = document.createElement('canvas');
        c.width = Math.round(img.width * k); c.height = Math.round(img.height * k); c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
        res(c.toDataURL('image/png')); }; img.onerror = rej; img.src = dataUrl; });
}
function pintarRecBadge(el, tiene){
    el.classList.remove('rec-cargando');
    if(tiene){ el.classList.add('rec-si'); el.innerHTML = '<i class="fas fa-cube"></i> Con recorte 3D';
        const s = el.parentNode && el.parentNode.querySelector('.prod-rec-subir span'); if (s) s.textContent = 'Cambiar recorte PNG'; }
    else { el.classList.add('rec-no'); el.innerHTML = '<i class="fas fa-circle-xmark"></i> Sin recorte PNG'; }
}
// Copia el link directo a la ficha del producto en la web (abre ese producto solo).
// Descripción del producto (la misma que ve el cliente en la web), para leerla desde el CRM (pedido de Nicolás 14/12/2026).
function bloqueDescProd(cp){
    const specs = (cp.allSpecs && cp.allSpecs.length ? cp.allSpecs : cp.specs) || [];
    const desc = String(cp.desc || '').trim();
    return `<div class="prod-blk prod-desc"><p class="prod-blk-t"><i class="fas fa-align-left"></i> Descripción <small>la que ve el cliente en la web</small></p>
        ${desc ? `<p class="prod-desc-txt">${esc(desc)}</p>` : '<p class="prod-desc-txt prod-desc-vacia">Este producto todavía no tiene descripción.</p>'}
        ${specs.length ? `<dl class="prod-desc-specs">${specs.map(x => `<div><dt>${esc(x.l)}</dt><dd>${esc(x.v)}</dd></div>`).join('')}</dl>` : ''}
        <button type="button" class="prod-desc-edit" onclick="abrirFormProductoNuevo(${cp.id})"><i class="fas fa-pen"></i> ${desc ? 'Editar descripción' : 'Agregar descripción'}</button>
    </div>`;
}
function copiarLinkProducto(id, btn){ copiarLink('https://virtualshopbaires.com.ar/#producto-' + id, btn); }
// Copia un link al portapapeles y el botón confirma "¡Link copiado!".
function copiarLink(url, btn){ copiarTexto(url, btn, '¡Link copiado!'); }
function copiarTexto(url, btn, msg){
    const ok = () => {
        if (!btn) return;
        const orig = btn.innerHTML;
        btn.classList.add('copiado');
        btn.innerHTML = '<i class="fas fa-check"></i> ' + (msg || '¡Copiado!');
        setTimeout(() => { btn.classList.remove('copiado'); btn.innerHTML = orig; }, 1800);
    };
    const fallback = () => {
        try {
            const ta = document.createElement('textarea');
            ta.value = url; ta.style.position = 'fixed'; ta.style.opacity = '0';
            document.body.appendChild(ta); ta.focus(); ta.select();
            document.execCommand('copy'); ta.remove(); ok();
        } catch(e){ prompt('Copiá:', url); }
    };
    if (navigator.clipboard && navigator.clipboard.writeText) {
        navigator.clipboard.writeText(url).then(ok, fallback);
    } else fallback();
}

// En VSB la planilla tiene «SKU_costo»: se muestra y se edita como SKU (pedido de Nicolás 23/12).
function bloqueCosto(p, i){
    return `
        <div class="prod-costo prod-costo-solo">
            <label class="prod-num">SKU
                <input type="text" data-campo="sku" value="${esc(p.sku||'')}" placeholder="Sin cargar" autocapitalize="characters" spellcheck="false"
                    onchange="guardarProducto(${i},'sku',this.value)">
            </label>
        </div>`;
}
// Enter en cualquier campo de Productos = guardar (saca el foco y dispara el guardado).
document.addEventListener('keydown', e => {
    const t = e.target;
    if (e.key === 'Enter' && t && t.tagName === 'INPUT' && t.type !== 'checkbox' && t.closest && t.closest('#listaProd')) { e.preventDefault(); t.blur(); }
});
// ─── Productos + Mayorista en una sola ficha ───
const _prodAbiertos = new Set();
function toggleProd(i){
    const p = productos[i], el = document.getElementById('prod-' + i); if (!p || !el) return;
    const ab = !el.classList.contains('abierto');
    const cerrar = o => { o.classList.remove('abierto'); o.querySelector('.prod-head').setAttribute('aria-expanded', false);
        const c = o.querySelector('.prod-body-in'); if (c) { c.innerHTML = ''; delete c.dataset.listo; } };
    let habiaOtra = false;
    document.querySelectorAll('#listaProd .prod-plegable.abierto').forEach(o => { if (o !== el) { cerrar(o); habiaOtra = true; } });
    _prodAbiertos.clear();
    if (!ab) { cerrar(el); return; }
    _prodAbiertos.add(p.nombre);
    const c = el.querySelector('.prod-body-in');
    if (c && !c.dataset.listo) { c.innerHTML = cuerpoProd(i); c.dataset.listo = '1'; }
    el.classList.add('abierto'); el.querySelector('.prod-head').setAttribute('aria-expanded', true);
    iniciarFotosFicha(i);
    const r = el.getBoundingClientRect();
    if (habiaOtra || r.top < 0 || r.top > window.innerHeight * 0.6) el.scrollIntoView({ block: 'start' });
}
// Cada fila de la planilla mayorista, asignada a su producto de la planilla de precios.
function mapaMayorista(){
    const mapa = new Map();
    (mayorista || []).forEach(m => {
        if (m.tipo !== 'prod') return;
        const f = filaProdMay(m.producto);
        if (f && !mapa.has(f)) mapa.set(f, m); else mapa.set(m, null);   // m→null: fila sin producto (va al final)
    });
    // 2ª pasada: las filas que no coincidieron por nombre se asignan por MODELO (HHY-300, mordaza 80 mm…)
    // o por palabras en común, solo entre productos libres y solo si hay un único candidato claro.
    const libres = () => (productos || []).filter(p => !mapa.has(p));
    const nombresDe = p => { const cp = catalogoDe(p.nombre); return [p.nombre].concat(cp ? [cp.name, cp.sheetName || ''] : []).filter(Boolean); };
    [...mapa.entries()].filter(([k, v]) => v === null).forEach(([m]) => {
        const mods = modelosDe(m.producto);
        let cand = mods.size ? libres().filter(p => nombresDe(p).some(n => [...modelosDe(n)].some(z => mods.has(z)))) : [];
        if (cand.length !== 1) {
            const tm = tokensDe(m.producto);
            const sim = p => Math.max(...nombresDe(p).map(n => { const t = tokensDe(n), inter = [...tm].filter(x => t.has(x)).length; return inter / (tm.size + t.size - inter || 1); }));
            const orden = libres().map(p => [p, sim(p)]).sort((a, b) => b[1] - a[1]);
            cand = orden.length && orden[0][1] >= 0.45 && (!orden[1] || orden[0][1] - orden[1][1] >= 0.15) ? [orden[0][0]] : [];
        }
        if (cand.length === 1) { mapa.delete(m); mapa.set(cand[0], m); }
    });
    return mapa;
}
function costoPesosDe(p){ const c = usdAR(p.costousd) || 0, r = dolarValor(); return (c && r) ? Math.round(c * r) : 0; }
function gananciaTxt(p, precio){
    if (window.MODO_OPS) return '';
    const c = costoPesosDe(p);
    if (!precio) return '';
    if (!c) return '';
    const g = precio - c, pc = Math.round(g / precio * 100);
    return `<div class="prod-margen ${g<0?'neg':''}">Ganancia ${fmtMoney(g)} · ${pc}%</div>`;
}
function pintarResumenProd(lista, mayDe){
    const el = document.getElementById('prodResumen'); if (!el) return;
    const sinMay = lista.filter(p => { const m = mayDe.get(p); return m && !/\d/.test(m.mayorista || ''); }).length;
    const sinCosto = lista.filter(p => !String(p.sku || '').trim()).length;
    el.innerHTML = `<div><b>${lista.length}</b><span>producto${lista.length===1?'':'s'}</span></div>
        <button type="button" class="prod-res-btn${sinCosto?' warn':''}${_prodFil.sinSku?' on':''}" aria-pressed="${_prodFil.sinSku}" onclick="toggleFiltroProd('sinSku')" title="${_prodFil.sinSku ? 'Volver a ver todos' : 'Ver solo los que no tienen SKU'}"><b>${sinCosto}</b><span>sin SKU cargado${_prodFil.sinSku ? ' · viendo solo estos' : ' · tocá para verlos'}</span></button>`;
}
// Cantidades del mayorista: se escribe solo el número ("10") y queda ">10 unidades".
const CAMPOS_CANT_MAY = ['minimo', 'esc2q', 'esc3q'], CAMPOS_PRECIO_MAY = ['mayorista', 'unitario', 'esc2p', 'esc3p'];
function cantMayTxt(v){ const s = String(v == null ? '' : v).trim(); const n = s.match(/^>?\s*(\d+)\s*(u|un|unid|unidades?)?\.?$/i); return n ? '>' + parseInt(n[1], 10) + ' unidades' : s; }
function valorMayTxt(campo, v){
    if (CAMPOS_PRECIO_MAY.includes(campo)) return /\d/.test(v || '') ? precioTxt(v) : (v || '');
    if (CAMPOS_CANT_MAY.includes(campo)) return cantMayTxt(v);
    return v || '';
}
function campoMay(m, campo, label, ph, precio){
    const cant = CAMPOS_CANT_MAY.includes(campo);
    return `<label class="prod-num">${label}
        <input type="text"${precio || cant ? ' inputmode="numeric"' : ''} value="${esc(valorMayTxt(campo, m[campo]))}" placeholder="${ph}"
            onchange="guardarMayorista(${m.row},'${campo}',this.value,this)"></label>`;
}
function bloqueMayProd(p, m){
    return '';   // VSB no tiene mayorista
    if (!m) return `<div class="prod-blk"><p class="prod-blk-t"><i class="fas fa-boxes-stacked"></i> Mayorista</p>
        <div class="prod-gan na">Este producto no está en la planilla mayorista, así que no aparece en la lista para clientes.</div></div>`;
    const may = parseInt(String(m.mayorista).replace(/[^\d]/g,''),10) || 0;
    return `<div class="prod-blk"><p class="prod-blk-t"><i class="fas fa-boxes-stacked"></i> Mayorista <small>lista para clientes</small>
            <span class="prod-ok" id="mayok-${m.row}"><i class="fas fa-check"></i> Guardado</span></p>
        <div class="prod-campos">
            ${campoMay(m,'minimo','Cantidad mínima','Ej: 6')}
            ${campoMay(m,'mayorista','Precio mayorista','A definir',true)}
            ${campoMay(m,'esc2q','Escalón 2','Ej: 12')}
            ${campoMay(m,'esc2p','Precio 2','$',true)}
            ${campoMay(m,'esc3q','Escalón 3','Ej: 24')}
            ${campoMay(m,'esc3p','Precio 3','$',true)}
        </div>
        <div class="prod-campos prod-campos-1">${campoMay(m,'nota','Nota','Ej: solo unitario')}</div>
        ${may ? gananciaTxt(p, may) : '<div class="prod-gan na">Sin precio mayorista: no se muestra precio en la lista para clientes.</div>'}
    </div>`;
}
// Filas de la planilla mayorista que no coinciden con ningún producto: se muestran al final para no perderlas.
function mayoristaSueltos(mayDe){
    return '';   // VSB no tiene mayorista
    if (prodCat !== 'all') return '';
    const q = (document.getElementById('buscarProd')?.value || '').toLowerCase().trim();
    const sueltos = [...mayDe.entries()].filter(([k, v]) => v === null && (!q || k.producto.toLowerCase().includes(q))).map(([k]) => k);
    if (!sueltos.length) return '';
    return `<p class="prod-ayuda prod-sueltos-t"><i class="fas fa-circle-info"></i> Solo en la lista mayorista (no coinciden con un producto de la planilla de precios)</p>` +
        sueltos.map(m => `<div class="prod-card"><div class="prod-blk"><p class="prod-blk-t">${esc(m.producto)}
            <span class="prod-ok" id="mayok-${m.row}"><i class="fas fa-check"></i> Guardado</span></p>
            <div class="prod-campos">${campoMay(m,'mayorista','Precio mayorista','A definir',true)}${campoMay(m,'unitario','Precio unitario','$',true)}
            ${campoMay(m,'minimo','Cantidad mínima','Ej: 6')}${campoMay(m,'nota','Nota','')}</div></div></div>`).join('');
}

let _prodTimers = {};
async function guardarProducto(i, campo, valor) {
    const p = productos[i];
    if (!p) return;
    if (campo === 'cantidad') {   // con número, el "En stock" se acomoda solo (0 = sin stock → reserva 20 días)
        valor = String(valor).replace(/[^\d]/g, '');
        p.cantidad = valor === '' ? '' : +valor;
        if (valor !== '') p.stock = +valor > 0;
    } else if (campo === 'stock') {   // tilde a mano: igual que el backend
        if (!valor && p.cantidad > 0) p.cantidad = 0;
        if (valor && p.cantidad === 0) p.cantidad = '';
    }
    if (campo !== 'cantidad') p[campo] = valor;
    refrescarProd(i);   // etiquetas, ganancia y el cartel «Sin stock», sin redibujar toda la lista
    if (campo === 'precio') sincronizarPrecioAMayorista(p.nombre, valor);  // conectado con el unitario del mayorista
    try {
        await crmW({ action: 'productos_save', tab: 'Clientes', nombre: p.nombre, [campo]: valor });
        refrescarProd(i);
        const fila = document.getElementById('prod-' + i);   // aviso corto de «guardado» en la fila
        if (fila) { fila.classList.remove('guardado'); void fila.offsetWidth; fila.classList.add('guardado'); setTimeout(() => fila.classList.remove('guardado'), 1200); }
        const ok = document.getElementById('prodok-' + i);
        if (ok) {
            ok.classList.add('on');
            clearTimeout(_prodTimers[i]);
            _prodTimers[i] = setTimeout(() => ok.classList.remove('on'), 1800);
        }
    } catch (e) {
        alert('No se pudo guardar "' + p.nombre + '"' + (e && e.message ? ': ' + e.message : '. Reintentá.'));
    }
}

// ─── FOTOS DE PRODUCTO (ver / subir / borrar, se guardan en la web) ──
const FOTOS_BASE = 'https://virtualshopbaires.com.ar/productos/';
let _fotosProd = null;
function fotosWrapHTML(){
    return `        <div class="fotos-wrap">
            <label class="fotos-zona">
                <input type="file" accept="image/*" multiple onchange="subirFoto(this)" hidden>
                <i class="fas fa-cloud-arrow-up"></i>
                <b class="fz-compu">Arrastrá las fotos acá</b><b class="fz-celu">Tocá para elegir o sacar fotos</b>
                <span class="fz-compu">o hacé clic para elegirlas · podés soltar varias juntas</span><span class="fz-celu">podés elegir varias juntas</span>
            </label>
            <p class="fotos-tip2"><i class="fas fa-up-down-left-right"></i> Arrastrá una foto de la grilla para cambiar el orden. La primera es la principal.</p>
            <div class="fotos-soltar" id="fotosSoltar"><i class="fas fa-cloud-arrow-up"></i> Soltá las fotos para subirlas</div>
            <div class="fotos-msg" id="fotosMsg"></div>
            <div class="fotos-grid" id="fotosGrid">${skel('fotos')}</div>
        </div>`;
}
function abrirFotos(nombre){
    document.querySelectorAll('#listaProd .prod-plegable.abierto .prod-head').forEach(h => h.click());   // un solo gestor de fotos a la vez
    const cp = catalogoDe(nombre);
    if(!cp){ alert('Este producto no está en el catálogo, no puedo ubicar su carpeta de fotos.'); return; }
    _fotosProd = { nombre: nombre, cf: cp.catFolder || cp.category, fo: cp.folder || cp.name, lista: [] };
    document.getElementById('modalTitulo').textContent = 'Fotos — ' + nombre;
    document.getElementById('modalBody').innerHTML = fotosWrapHTML();
    abrirModal();
    habilitarSoltarFotos(document.querySelector('#modalBody .fotos-wrap'));
    cargarFotos();
}
// Arrastrar fotos desde la compu (archivos) y soltarlas en la ventana: se suben todas, de a una.
function habilitarSoltarFotos(zona){
    if (!zona) return;
    const esArchivo = e => e.dataTransfer && [...(e.dataTransfer.types || [])].includes('Files');
    let n = 0;
    zona.addEventListener('dragenter', e => { if (!esArchivo(e)) return; e.preventDefault(); n++; zona.classList.add('soltando'); });
    zona.addEventListener('dragover', e => { if (!esArchivo(e)) return; e.preventDefault(); e.dataTransfer.dropEffect = 'copy'; });
    zona.addEventListener('dragleave', e => { if (!esArchivo(e)) return; if (--n <= 0) { n = 0; zona.classList.remove('soltando'); } });
    zona.addEventListener('drop', e => { if (!esArchivo(e)) return; e.preventDefault(); n = 0; zona.classList.remove('soltando'); subirArchivosFotos(e.dataTransfer.files); });
}
async function cargarFotos(msg){
    if(!_fotosProd) return;
    const grid = document.getElementById('fotosGrid'), m = document.getElementById('fotosMsg');
    if(m) m.textContent = msg || '';
    try {
        const r = await crm({ action:'fotos_list', tab:'Clientes', catFolder:_fotosProd.cf, folder:_fotosProd.fo });
        const fotos = (r && r.fotos) || [];
        _fotosProd.lista = fotos;
        if(!grid) return;
        grid.innerHTML = fotos.length ? fotos.map((fn,i)=>{
            const url = /^(https?:|blob:|data:)/.test(fn) ? fn : `${FOTOS_BASE}${encodeURIComponent(_fotosProd.cf)}/${encodeURIComponent(_fotosProd.fo)}/${encodeURIComponent(fn)}?_=${Date.now()}`;
            return `<div class="foto-item" data-fn="${esc(fn)}"><img src="${url}" loading="lazy" draggable="false" onerror="this.style.opacity=.25">
                <span class="foto-orden">${i===0?'★ Principal':(i+1)}</span>
                <button class="foto-del" onclick="borrarFoto(${jsArg(fn)})"><i class="fas fa-trash"></i></button>
                <div class="foto-acc">
                    <button type="button" class="foto-acc-btn foto-copiar" data-url="${esc(url)}" title="Copiar la foto"><i class="fas fa-copy"></i> Copiar</button>
                    <a class="foto-acc-btn" href="${url}" download="${esc(_fotosProd.fo + '-' + fn)}" title="Descargar la foto"><i class="fas fa-download"></i></a>
                </div></div>`;
        }).join('') : '<div class="panel-vacio-chico">Este producto no tiene fotos todavía. Subí la primera con el botón de arriba.</div>';
        grid.querySelectorAll('.foto-copiar').forEach(btn => btn.addEventListener('click', () => copiarFoto(btn.dataset.url, btn)));
        if(fotos.length > 1) habilitarReordenFotos(grid);
    } catch(e){ if(m) m.textContent = 'No se pudieron cargar las fotos.'; }
}
// Copia la foto para pegarla (WhatsApp, Instagram, mails). El portapapeles solo acepta PNG: se convierte.
// En el celular, si no se puede copiar, abre "Compartir" con la foto; si tampoco, la descarga.
async function copiarFoto(url, btn){
    const listo = txt => { const o = btn.innerHTML; btn.innerHTML = '<i class="fas fa-check"></i> ' + txt; btn.classList.add('ok'); setTimeout(() => { btn.innerHTML = o; btn.classList.remove('ok'); }, 1800); };
    let blob = null;
    try { blob = await (await fetch(url)).blob(); } catch (e) { window.open(url, '_blank'); return; }
    const aPng = async b => { const bmp = await createImageBitmap(b); const c = document.createElement('canvas'); c.width = bmp.width; c.height = bmp.height; c.getContext('2d').drawImage(bmp, 0, 0); return await new Promise(r => c.toBlob(r, 'image/png')); };
    try {
        if (!navigator.clipboard || !window.ClipboardItem) throw new Error('sin portapapeles');
        await navigator.clipboard.write([new ClipboardItem({ 'image/png': aPng(blob) })]);
        listo('¡Copiada!');
        return;
    } catch (e) {}
    try {
        const nombre = (url.split('/').pop().split('?')[0] || 'foto').replace(/\.\w+$/, '') + '.png';
        const file = new File([await aPng(blob)], nombre, { type: 'image/png' });
        if (navigator.canShare && navigator.canShare({ files: [file] })) { await navigator.share({ files: [file] }); return; }
        const a = document.createElement('a'); a.href = URL.createObjectURL(file); a.download = nombre; a.click(); listo('Descargada');
    } catch (e) { /* cancelado */ }
}

// ── Catálogo: categorías y productos nuevos (se guardan en la web y en la planilla) ──
function abrirFormCategoria(){
    document.getElementById('modalTitulo').textContent = 'Nueva categoría';
    document.getElementById('modalBody').innerHTML = `
        <form class="panel-form" onsubmit="guardarCategoria(event)">
            <label>Nombre de la categoría</label>
            <input id="ncNombre" required maxlength="50" placeholder="Ej: Llaves de impacto">
            <p class="prod-ayuda">Aparece en la web (tarjeta de categoría y filtro) en unos minutos. Después agregale productos con "Nuevo producto".</p>
            <button class="panel-btn-add" type="submit" id="ncBtn"><i class="fas fa-check"></i> Crear categoría</button>
        </form>`;
    abrirModal(); setTimeout(() => document.getElementById('ncNombre').focus(), 100);
}
async function guardarCategoria(e){
    e.preventDefault();
    const btn = document.getElementById('ncBtn'); btn.disabled = true; btn.innerHTML = '<i class="fas fa-circle-notch fa-spin"></i> Guardando…';
    try {
        const r = await crmW({ action: 'cat_agregar', tab: 'Clientes', nombre: document.getElementById('ncNombre').value.trim(), existentes: Object.keys(catNombres()).join(',') });
        const C = window.SANOU_CAT_NAMES, otros = C.otros; delete C.otros; C[r.key] = r.nombre; if (otros) C.otros = otros;
        (window.SANOU_EXTRA = window.SANOU_EXTRA || { categorias: [], productos: [] }).categorias.push({ key: r.key, nombre: r.nombre });
        cerrarModal(); prodCat = r.key; renderProdCats(); filtrarProductos();
        alert('Categoría "' + r.nombre + '" creada. En unos minutos aparece en la web.');
    } catch (err) { alert(err.message || 'No se pudo crear la categoría.'); btn.disabled = false; btn.innerHTML = '<i class="fas fa-check"></i> Crear categoría'; }
}
function filaSpec(l, v){
    return `<div class="np-spec"><input class="np-spec-l" maxlength="60" placeholder="Ej: Fuerza" value="${esc(l || '')}"><input class="np-spec-v" maxlength="120" placeholder="Ej: 10 Ton" value="${esc(v || '')}"><button type="button" class="cli-btn cli-del" onclick="this.parentNode.remove()" title="Quitar"><i class="fas fa-xmark"></i></button></div>`;
}
// Sin id: producto nuevo. Con id: editar la ficha de un producto agregado desde el CRM.
function abrirFormProductoNuevo(id){
    const cp = id ? catProds().find(x => x.id === id) : null;
    const cats = catNombres();
    const catSel = cp ? cp.category : (prodCat !== 'all' ? prodCat : '');
    document.getElementById('modalTitulo').textContent = cp ? 'Editar ficha' : 'Nuevo producto';
    document.getElementById('modalBody').innerHTML = `
        <form class="panel-form np-form" onsubmit="guardarProductoNuevo(event, ${cp ? cp.id : 0})">
            <label>Nombre del producto</label>
            <input id="npNombre" required maxlength="90" placeholder="Ej: Pinza Hidráulica HHY-240" value="${esc(cp ? cp.name : '')}" ${cp ? 'readonly' : ''}>
            <label>Categoría</label>
            <select id="npCat" required>
                <option value="">Elegí…</option>
                ${Object.keys(cats).map(k => `<option value="${esc(k)}" ${k === catSel ? 'selected' : ''}>${esc(cats[k])}</option>`).join('')}
            </select>
            ${cp ? '' : `<div class="np-grid">
                <div><label>Precio (transferencia)</label><input id="npPrecio" inputmode="numeric" placeholder="Ej: 150000"></div>
                <div><label>Precio Mercado Libre (opcional)</label><input id="npMl" inputmode="numeric" placeholder="Ej: 169999"></div>
                <div><label>SKU (opcional)</label><input id="npCosto" placeholder="Ej: VSB-123" spellcheck="false"></div>
                <div><label>Cantidad en stock (opcional)</label><input id="npCant" inputmode="numeric" placeholder="Ej: 5"></div>
                <div class="np-checks"><label class="np-check"><input type="checkbox" id="npStock" checked> En stock</label><label class="np-check"><input type="checkbox" id="npDest"> Destacado</label></div>
            </div>`}
            <label>Etiqueta (opcional)</label>
            <input id="npBadge" maxlength="30" placeholder="Ej: 6–240 mm² · 3 en 1 · Nuevo" value="${esc(cp && cp.badge || '')}">
            <label>Descripción</label>
            <textarea id="npDesc" rows="3" maxlength="1500" placeholder="Qué es, para qué sirve, qué incluye.">${esc(cp && cp.desc || '')}</textarea>
            <label>Características</label>
            <div id="npSpecs">${(cp && (cp.allSpecs || cp.specs) && (cp.allSpecs || cp.specs).length ? (cp.allSpecs || cp.specs) : [{}, {}, {}]).map(x => filaSpec(x.l, x.v)).join('')}</div>
            <small class="prod-ayuda">Las 3 primeras se ven en la tarjeta de la tienda; todas, en la ficha del producto.</small>
            <button type="button" class="prod-fotos-btn" onclick="document.getElementById('npSpecs').insertAdjacentHTML('beforeend', filaSpec())"><i class="fas fa-plus"></i> Agregar característica</button>
            <p class="prod-ayuda">${cp ? 'Los cambios se ven en la web en unos minutos.' : 'Se agrega a la planilla de precios y a la web (aparece en unos minutos). Después te abro las fotos para que le subas las imágenes.'}</p>
            <button class="panel-btn-add" type="submit" id="npBtn"><i class="fas fa-check"></i> ${cp ? 'Guardar cambios' : 'Agregar producto'}</button>
        </form>`;
    abrirModal(); if (!cp) setTimeout(() => document.getElementById('npNombre').focus(), 100);
}
async function guardarProductoNuevo(e, id){
    e.preventDefault();
    const val = k => (document.getElementById(k) || {}).value || '';
    const specs = [...document.querySelectorAll('#npSpecs .np-spec')].map(d => ({ l: d.querySelector('.np-spec-l').value.trim(), v: d.querySelector('.np-spec-v').value.trim() })).filter(x => x.l && x.v);
    const btn = document.getElementById('npBtn'), txt = btn.innerHTML;
    btn.disabled = true; btn.innerHTML = '<i class="fas fa-circle-notch fa-spin"></i> Guardando…';
    try {
        if (id) {
            const r = await crmW({ action: 'prod_editar', tab: 'Clientes', id, categoria: val('npCat'), desc: val('npDesc').trim(), badge: val('npBadge').trim(), specs: JSON.stringify(specs) });
            const p = catProds().find(x => x.id === id);
            if (p) { const ex = p.extra; ['category', 'badge', 'desc', 'specs', 'allSpecs'].forEach(k => { if (r.producto[k] !== undefined) p[k] = r.producto[k]; }); p.extra = ex; }
            cerrarModal(); renderProdCats(); filtrarProductos();
            return;
        }
        const nombre = val('npNombre').trim();
        const r = await crmW({ action: 'prod_agregar', tab: 'Clientes', nombre, categoria: val('npCat'), precio: val('npPrecio'), ml: val('npMl'),
            sku: val('npCosto'), cantidad: val('npCant'), stock: String(document.getElementById('npStock').checked), destacado: String(document.getElementById('npDest').checked),
            badge: val('npBadge').trim(), desc: val('npDesc').trim(), specs: JSON.stringify(specs), idmax: String(Math.max(0, ...catProds().map(x => x.id || 0))) });
        catProds().push(Object.assign({}, r.producto, { price: 0, extra: true }));
        const cantNp = val('npCant').replace(/[^\d]/g, '');
        productos.push({ nombre, precio: val('npPrecio'), stock: cantNp !== '' ? +cantNp > 0 : document.getElementById('npStock').checked, ml: val('npMl'), destacado: document.getElementById('npDest').checked, sku: val('npCosto'), cantidad: cantNp === '' ? '' : +cantNp });
        cacheSet('productos', productos);
        cerrarModal(); prodCat = r.producto.category; renderProdCats(); filtrarProductos();
        setTimeout(() => abrirFotos(nombre), 250);   // seguir con las fotos
    } catch (err) { alert(err.message || 'No se pudo guardar.'); btn.disabled = false; btn.innerHTML = txt; }
}
// Productos sacados de la web (los de siempre): siguen en la planilla y se pueden volver a publicar.
function borradoDe(nombre){
    const n = String(nombre || '').trim().toLowerCase();
    return (window.SANOU_BORRADOS || []).find(x => String(x.sheetName || x.name).trim().toLowerCase() === n || String(x.name).trim().toLowerCase() === n) || null;
}
async function borrarProductoCatalogo(id){
    const p = catProds().find(x => x.id === id); if (!p) return;
    const txt = p.extra ? '¿Borrar "' + p.name + '"? Se saca de la web y de la planilla de precios. Las fotos quedan guardadas.'
                        : '¿Sacar "' + p.name + '" de la web? Va a la papelera: lo podés recuperar durante 3 días.';
    if (!await confirmar(txt, p.extra ? 'Sí, borrar' : 'Sí, sacar de la web')) return;
    try {
        await crmW({ action: 'prod_borrar', tab: 'Clientes', id });
        const L = catProds(); L.splice(L.indexOf(p), 1);
        if (p.extra) productos = productos.filter(x => String(x.nombre).trim().toLowerCase() !== p.name.toLowerCase());
        else (window.SANOU_BORRADOS = window.SANOU_BORRADOS || []).push(p);
        cacheSet('productos', productos); renderProdCats(); filtrarProductos();
    } catch (err) { alert(err.message || 'No se pudo borrar.'); }
}
async function restaurarProducto(id){
    const B = window.SANOU_BORRADOS || [], p = B.find(x => x.id === id); if (!p) return;
    try {
        await crmW({ action: 'prod_restaurar', tab: 'Clientes', id });
        B.splice(B.indexOf(p), 1); catProds().push(p);
        renderProdCats(); filtrarProductos();
    } catch (err) { alert(err.message || 'No se pudo volver a publicar.'); }
}

// Reordenar fotos arrastrando con el dedo (o el mouse). Mantener apretado ~una décima y mover.
function habilitarReordenFotos(grid){
    let dragEl=null, ph=null, offX=0, offY=0, timer=null, activo=false, sx=0, sy=0, fromEl=null;
    const items = ()=>[...grid.querySelectorAll('.foto-item')];
    function numerar(){
        let n=1;
        items().forEach(el=>{
            if(el===dragEl) return;
            const b=el.querySelector('.foto-orden'); if(b) b.textContent = n===1 ? '★ Principal' : n;
            n++;
        });
    }
    function pos(e){ const t=e.touches&&e.touches[0]; return t?{x:t.clientX,y:t.clientY}:{x:e.clientX,y:e.clientY}; }
    function bajoPunto(x,y){
        for(const el of items()){
            if(el===dragEl) continue;
            const r=el.getBoundingClientRect();
            if(x>=r.left && x<=r.right && y>=r.top && y<=r.bottom) return el;
        }
        return null;
    }
    function iniciar(el,p){
        activo=true; dragEl=el;
        const r=el.getBoundingClientRect(); offX=p.x-r.left; offY=p.y-r.top;
        ph=document.createElement('div'); ph.className='foto-ph'; ph.style.width=r.width+'px'; ph.style.height=r.height+'px';
        el.parentNode.insertBefore(ph, el);
        el.classList.add('foto-drag');
        el.style.width=r.width+'px'; el.style.height=r.height+'px';
        mover(p);
        numerar();
        if(navigator.vibrate) try{ navigator.vibrate(15); }catch(e){}
    }
    function mover(p){
        dragEl.style.left=(p.x-offX)+'px'; dragEl.style.top=(p.y-offY)+'px';
        const sobre=bajoPunto(p.x,p.y);
        if(sobre && sobre!==ph){
            const r=sobre.getBoundingClientRect();
            const antes = p.x < r.left + r.width/2;
            grid.insertBefore(ph, antes ? sobre : sobre.nextSibling);
            numerar();
        }
    }
    function onDown(e){
        const el=e.target.closest('.foto-item');
        if(!el || e.target.closest('.foto-del, .foto-acc')) return;
        const p=pos(e); sx=p.x; sy=p.y; fromEl=el;
        timer=setTimeout(()=>iniciar(el,p), 130);
    }
    function onMove(e){
        const p=pos(e);
        if(activo){ e.preventDefault(); mover(p); return; }
        // si se movió mucho antes de activar, era un scroll: cancelar
        if(timer && (Math.abs(p.x-sx)>10 || Math.abs(p.y-sy)>10)){ clearTimeout(timer); timer=null; }
    }
    function onUp(){
        if(timer){ clearTimeout(timer); timer=null; }
        if(!activo){ return; }
        activo=false;
        ph.parentNode.insertBefore(dragEl, ph); ph.remove();
        dragEl.classList.remove('foto-drag'); dragEl.style.cssText='';
        dragEl=null; ph=null;
        numerar();
        guardarOrdenFotos();
    }
    grid.addEventListener('touchstart', onDown, {passive:true});
    grid.addEventListener('touchmove', onMove, {passive:false});
    grid.addEventListener('touchend', onUp);
    grid.addEventListener('touchcancel', onUp);
    grid.addEventListener('mousedown', onDown);
    window.addEventListener('mousemove', onMove);
    window.addEventListener('mouseup', onUp);
}
// Guarda en el backend el orden actual (el que muestra el grid).
async function guardarOrdenFotos(){
    if(!_fotosProd) return;
    const orden = [...document.querySelectorAll('#fotosGrid .foto-item')].map(el=>el.dataset.fn).filter(Boolean);
    if(!orden.length) return;
    _fotosProd.lista = orden;
    const m = document.getElementById('fotosMsg'); if(m) m.textContent = 'Guardando orden…';
    try {
        await crmW({ action:'fotos_orden', tab:'Clientes', catFolder:_fotosProd.cf, folder:_fotosProd.fo, orden: orden.join(',') });
        if(m) m.textContent = '✓ Orden guardado. Puede tardar ~1 min en verse en la web.';
    } catch(e){ if(m) m.textContent = 'No se pudo guardar el orden. Reintentá.'; }
}
// Redimensiona a máx 1600px y exporta webp (buena calidad, poco peso).
function redimensionarImg(file, maxLado, calidad){
    return new Promise((resolve, reject)=>{
        const img = new Image();
        img.onload = ()=>{
            let w = img.naturalWidth, h = img.naturalHeight;
            if(Math.max(w,h) > maxLado){ const r = maxLado/Math.max(w,h); w = Math.round(w*r); h = Math.round(h*r); }
            const c = document.createElement('canvas'); c.width = w; c.height = h;
            c.getContext('2d').drawImage(img, 0, 0, w, h);
            URL.revokeObjectURL(img.src);
            resolve(c.toDataURL('image/webp', calidad || 0.85));
        };
        img.onerror = reject;
        img.src = URL.createObjectURL(file);
    });
}
async function subirFoto(input){
    const files = input.files ? [...input.files] : [];
    input.value = '';
    subirArchivosFotos(files);
}
// Sube una foto (achicada a 1600 px, WebP) con la clave del CRM y confirma con la respuesta del servidor.
// Antes iba sin la clave y en modo "a ciegas": el servidor la rechazaba y el CRM decía "Subida" igual.
async function subirUnaFoto(file){
    const dataUrl = await redimensionarImg(file, 1600, 0.85);
    if (window.maqFotoAgregar) return window.maqFotoAgregar(_fotosProd.fo, dataUrl);   // VSB: se sube al servidor (vsb-datos.js)
    let auth = ''; try { auth = localStorage.getItem('sanou_auth') || ''; } catch (e) {}
    const params = new URLSearchParams({ action:'foto_subir', tab:'Clientes', catFolder:_fotosProd.cf, folder:_fotosProd.fo, data: dataUrl.replace(/^data:[^,]*,/, ''), auth });
    const res = await fetch(CRM_URL, { method:'POST', headers:{'Content-Type':'application/x-www-form-urlencoded'}, body: params.toString() });
    const j = await res.json().catch(() => null);
    if (!j || !j.ok || j.foto === false) throw new Error((j && j.error) || 'el servidor no pudo guardarla');
}
async function subirArchivosFotos(lista){
    if (!_fotosProd) return;
    const files = [...(lista || [])].filter(f => /^image\//.test(f.type));
    const m = document.getElementById('fotosMsg');
    if (!files.length) { if (m) m.textContent = 'Solo se pueden subir imágenes (JPG, PNG, WebP).'; return; }
    let ok = 0, err = '';
    for (let i = 0; i < files.length; i++) {
        if (m) m.textContent = files.length > 1 ? `Subiendo ${i + 1} de ${files.length}…` : 'Subiendo…';
        try { await subirUnaFoto(files[i]); ok++; } catch (e) { err = e.message || 'error'; }
    }
    const txt = ok === files.length ? `✓ ${ok === 1 ? 'Foto subida' : ok + ' fotos subidas'}. Puede tardar ~1 min en verse en la web.`
              : ok ? `Se subieron ${ok} de ${files.length}. Las demás fallaron (${err}). Reintentá esas.`
              : `No se pudo subir: ${err}. Reintentá.`;
    if (ok) cargarFotos(txt); else if (m) m.textContent = txt;
}
async function borrarFoto(fn){
    if(!_fotosProd) return;
    if(!(await confirmar('¿Borrar esta foto? No se puede deshacer.','Borrar'))) return;
    const m = document.getElementById('fotosMsg'); if(m) m.textContent = 'Borrando…';
    try {
        await crmW({ action:'foto_borrar', tab:'Clientes', catFolder:_fotosProd.cf, folder:_fotosProd.fo, filename:fn });
        const el = document.querySelector(`.foto-item[data-fn="${CSS.escape(fn)}"]`); if (el) el.remove();   // se va al instante
        cargarFotos('✓ Borrada. En la web se actualiza en ~1 minuto.');
    } catch(e){ if(m) m.textContent = 'No se pudo borrar. Reintentá.'; }
}

// ─── ENCUADRE 3D (qué parte del recorte PNG se ve, por producto) ─────────
// Edita recortes.json (vía backend/GitHub) sin tocar el PNG: elige el punto (x/y en %)
// y el tamaño (escala) con que la herramienta "sale" del marco en la web.
let _encFolder = '', _encRecUrl = '';
let _encPendienteGuardar = null;   // función de guardado del editor abierto (para autosalvar al cerrar)
const REC_BASE = 'https://virtualshopbaires.com.ar/recortes/';
async function abrirEncuadre(nombre){
    const cp = catalogoDe(nombre);
    if(!cp){ alert('Este producto no está en el catálogo, no puedo ubicar su recorte.'); return; }
    _encFolder = cp.folder || cp.name;
    _encRecUrl = REC_BASE + encodeURIComponent(_encFolder) + '.png';
    document.getElementById('modalTitulo').textContent = 'Encuadre 3D — ' + nombre;
    document.getElementById('modalBody').innerHTML = `
        <div class="enc-wrap">
            <div class="enc-preview">
                <div class="enc-marco" id="encMarco">
                    <img class="enc-pop" id="encPop" alt="" draggable="false"
                        onload="document.getElementById('encFalta').style.display='none'"
                        onerror="this.style.display='none';document.getElementById('encFalta').style.display='flex'">
                    <div class="enc-falta" id="encFalta"><i class="fas fa-image"></i> Este producto todavía no tiene recorte PNG.</div>
                </div>
                <div class="enc-linea"></div>
                <div class="enc-linea-lbl">línea del título (así se ve en la web)</div>
            </div>
            <div class="enc-ctrls">
                <div class="enc-fila"><label>◀ Izquierda / Derecha ▶</label><span id="encXv">50%</span></div>
                <input type="range" id="encX" min="0" max="100" value="50" oninput="encActualizar()">
                <div class="enc-fila"><label>▲ Arriba / Abajo ▼</label><span id="encYv">100%</span></div>
                <input type="range" id="encY" min="0" max="100" value="100" oninput="encActualizar()">
                <div class="enc-fila"><label>Tamaño (cuánto sobresale)</label><span id="encEv">140%</span></div>
                <input type="range" id="encE" min="100" max="220" value="140" oninput="encActualizar()">
                <div class="enc-msg" id="encMsg"></div>
                <div class="enc-acciones">
                    <button class="enc-guardar" onclick="encGuardar()"><i class="fas fa-check"></i> Guardar</button>
                    <button class="enc-reset" onclick="encReset()"><i class="fas fa-rotate-left"></i> Centrar</button>
                </div>
                <p class="enc-nota">Movés el encuadre sin tocar el PNG: elegís qué parte se ve y por dónde sobresale. Después de guardar puede tardar 1–2 min en verse en la web.</p>
            </div>
        </div>`;
    abrirModal();
    _encPendienteGuardar = encGuardar;   // guarda solo al cerrar
    document.getElementById('encPop').src = _encRecUrl;
    // Cargar los valores actuales desde recortes.json del sitio (si existen).
    try {
        const r = await fetch('https://virtualshopbaires.com.ar/recortes.json?_=' + Date.now());
        const j = r.ok ? await r.json() : {};
        const c = j[_encFolder];
        if(c && typeof c.x === 'number'){
            document.getElementById('encX').value = c.x;
            document.getElementById('encY').value = c.y;
            document.getElementById('encE').value = Math.round((c.escala||1.4)*100);
        }
    } catch(e){}
    habilitarTactil('encMarco', {getX:()=>+document.getElementById('encX').value, getY:()=>+document.getElementById('encY').value, getZ:()=>+document.getElementById('encE').value,
        setX:v=>document.getElementById('encX').value=v, setY:v=>document.getElementById('encY').value=v, setZ:v=>document.getElementById('encE').value=v,
        zmin:100, zmax:220, invert:true, render:encActualizar});
    encActualizar();
}
// Táctil: en el celu, arrastrar con el dedo mueve el encuadre y pellizcar (pinch) cambia el tamaño.
// En la compu: arrastrar con el mouse mueve y la rueda hace zoom. Actualiza los sliders y vuelve a dibujar.
function habilitarTactil(marcoId, cfg){
    const el = document.getElementById(marcoId);
    if(!el) return;
    const W = () => el.clientWidth || 300, H = () => el.clientHeight || 250;
    const clamp = (v,a,b) => Math.max(a, Math.min(b, v));
    const dist = t => Math.hypot(t[0].clientX - t[1].clientX, t[0].clientY - t[1].clientY);
    let drag=false, pinch=false, sx=0, sy=0, bx=0, by=0, bz=0, sd=0;
    const s = cfg.invert ? -1 : 1;
    el.addEventListener('touchstart', e => {
        if(e.touches.length === 2){ pinch=true; drag=false; sd=dist(e.touches); bz=cfg.getZ(); e.preventDefault(); }
        else if(e.touches.length === 1){ drag=true; sx=e.touches[0].clientX; sy=e.touches[0].clientY; bx=cfg.getX(); by=cfg.getY(); }
    }, {passive:false});
    el.addEventListener('touchmove', e => {
        if(pinch && e.touches.length === 2){
            const r = dist(e.touches) / (sd || 1);
            cfg.setZ(clamp(Math.round(bz * r), cfg.zmin, cfg.zmax)); cfg.render(); e.preventDefault();
        } else if(drag && e.touches.length === 1){
            const dx = (e.touches[0].clientX - sx) / W() * 100, dy = (e.touches[0].clientY - sy) / H() * 100;
            cfg.setX(clamp(Math.round(bx + s*dx), 0, 100)); cfg.setY(clamp(Math.round(by + s*dy), 0, 100)); cfg.render(); e.preventDefault();
        }
    }, {passive:false});
    const fin = () => { drag=false; pinch=false; };
    el.addEventListener('touchend', fin); el.addEventListener('touchcancel', fin);
    el.addEventListener('mousedown', e => { drag=true; sx=e.clientX; sy=e.clientY; bx=cfg.getX(); by=cfg.getY(); e.preventDefault(); });
    window.addEventListener('mousemove', e => { if(!drag) return; const dx=(e.clientX-sx)/W()*100, dy=(e.clientY-sy)/H()*100; cfg.setX(clamp(Math.round(bx+s*dx),0,100)); cfg.setY(clamp(Math.round(by+s*dy),0,100)); cfg.render(); });
    window.addEventListener('mouseup', () => { drag=false; });
    el.addEventListener('wheel', e => { cfg.setZ(clamp(cfg.getZ() + (e.deltaY<0?5:-5), cfg.zmin, cfg.zmax)); cfg.render(); e.preventDefault(); }, {passive:false});
    el.style.touchAction = 'none'; el.style.cursor = 'move';
}
function encActualizar(){
    const x = +document.getElementById('encX').value;
    const y = +document.getElementById('encY').value;
    const e = +document.getElementById('encE').value / 100;
    document.getElementById('encXv').textContent = x + '%';
    document.getElementById('encYv').textContent = y + '%';
    document.getElementById('encEv').textContent = Math.round(e*100) + '%';
    const pop = document.getElementById('encPop');
    if(pop){
        pop.style.objectPosition = x + '% ' + y + '%';
        pop.style.transformOrigin = x + '% ' + y + '%';
        pop.style.transform = 'scale(' + e + ')';
    }
    encAcomodarVista(x, y, e);
}
// La herramienta agrandada sobresale del marco: deja lugar arriba y a los costados (y achica el marco
// si no entra) para que siempre se vea ENTERA en la vista previa, también en el celu.
function encAcomodarVista(x, y, e){
    const prev = document.querySelector('.enc-preview'), marco = document.getElementById('encMarco');
    if(!prev || !marco) return;
    const disp = Math.max(160, prev.parentElement.clientWidth - 8);          // ancho disponible
    const extra = Math.max(0, e - 1);
    const izq = x / 100 * extra, der = (1 - x / 100) * extra;               // cuánto sale a cada lado (en anchos del marco)
    const W = Math.min(300, Math.floor((disp - 16) / (1 + izq + der)));      // marco + lo que sale a cada lado
    const H = W * 27 / 26;
    marco.style.maxWidth = W + 'px';
    const pi = Math.ceil(W * izq) + 8, pd = Math.ceil(W * der) + 8;
    const sobra = Math.max(0, (disp - pi - pd - W) / 2);                      // centra el conjunto
    prev.style.padding = Math.max(34, Math.ceil(H * y / 100 * extra) + 26) + 'px ' + Math.floor(pd + sobra) + 'px 0 ' + Math.floor(pi + sobra) + 'px';
    const linea = prev.querySelector('.enc-linea');
    if (linea) { linea.style.maxWidth = (W + 40) + 'px'; linea.style.margin = '0 auto'; }
}
function encReset(){
    document.getElementById('encX').value = 50;
    document.getElementById('encY').value = 100;
    document.getElementById('encE').value = 140;
    encActualizar();
}
async function encGuardar(){
    const x = +document.getElementById('encX').value;
    const y = +document.getElementById('encY').value;
    const e = +document.getElementById('encE').value / 100;
    const m = document.getElementById('encMsg');
    if(m){ m.className = 'enc-msg'; m.textContent = 'Guardando…'; }
    try {
        await crmW({ action:'recorte_save', tab:'Clientes', folder:_encFolder, x:x, y:y, escala:e });
        if(m){ m.classList.add('ok'); m.textContent = '✓ Guardado. Se va a ver en la web en 1–2 minutos.'; }
    } catch(err){
        if(m){ m.classList.add('err'); m.textContent = 'No se pudo guardar. Reintentá.'; }
    }
}

// ─── ENCUADRE FOTO NORMAL (cómo se ve la foto principal en la tarjeta) ─────────
// Edita recortes.json (fpos = qué parte se ve / ffit = completa o recortada) sin tocar la foto.
let _encfFolder = '', _encfCf = '', _encfFo = '';
async function abrirEncuadreFoto(nombre){
    const cp = catalogoDe(nombre);
    if(!cp){ alert('Este producto no está en el catálogo.'); return; }
    _encfFolder = cp.folder || cp.name; _encfCf = cp.catFolder || cp.category; _encfFo = cp.folder || cp.name;
    document.getElementById('modalTitulo').textContent = 'Encuadre foto — ' + nombre;
    document.getElementById('modalBody').innerHTML = `
        <div class="enc-wrap">
            <div class="encf-preview">
                <div class="encf-marco" id="encfMarco">
                    <img class="encf-img" id="encfImg" alt="" draggable="false"
                        onerror="this.style.display='none';document.getElementById('encfFalta').style.display='flex'">
                    <div class="enc-falta" id="encfFalta"><i class="fas fa-spinner fa-spin"></i> Cargando foto…</div>
                </div>
                <div class="enc-linea"></div>
                <div class="enc-linea-lbl">así se ve la foto en la tarjeta de la web</div>
            </div>
            <div class="enc-ctrls">
                <label class="encf-check"><input type="checkbox" id="encfCompleta" onchange="encfActualizar()"> Mostrar la foto completa (sin recortar)</label>
                <div id="encfSliders">
                    <div class="enc-fila"><label>◀ Izquierda / Derecha ▶</label><span id="encfXv">50%</span></div>
                    <input type="range" id="encfX" min="0" max="100" value="50" oninput="encfActualizar()">
                    <div class="enc-fila"><label>▲ Arriba / Abajo ▼</label><span id="encfYv">50%</span></div>
                    <input type="range" id="encfY" min="0" max="100" value="50" oninput="encfActualizar()">
                </div>
                <div class="enc-fila"><label>Tamaño (zoom)</label><span id="encfZv">100%</span></div>
                <input type="range" id="encfZ" min="100" max="300" value="100" oninput="encfActualizar()">
                <div class="enc-msg" id="encfMsg"></div>
                <div class="enc-acciones">
                    <button class="enc-guardar" onclick="encfGuardar()"><i class="fas fa-check"></i> Guardar</button>
                    <button class="enc-reset" onclick="encfReset()"><i class="fas fa-rotate-left"></i> Centrar</button>
                </div>
                <p class="enc-nota">Si la foto es vertical y se ve cortada, tildá "Mostrar completa" para que se vea entera. O usá los sliders para elegir qué parte se ve. No se toca la foto, solo el encuadre.</p>
            </div>
        </div>`;
    abrirModal();
    _encPendienteGuardar = encfGuardar;   // guarda solo al cerrar
    // Cargar la primera foto (respeta el orden elegido) y la config actual.
    try {
        const r = await crm({ action:'fotos_list', tab:'Clientes', catFolder:_encfCf, folder:_encfFo });
        const fotos = (r && r.fotos) || [];
        const img = document.getElementById('encfImg'), falta = document.getElementById('encfFalta');
        if(fotos.length){
            img.src = `${FOTOS_BASE}${encodeURIComponent(_encfCf)}/${encodeURIComponent(_encfFo)}/${encodeURIComponent(fotos[0])}?_=${Date.now()}`;
            falta.style.display = 'none';
        } else { falta.innerHTML = '<i class="fas fa-image"></i> Este producto no tiene fotos.'; }
    } catch(e){}
    try {
        const rj = await fetch('https://virtualshopbaires.com.ar/recortes.json?_=' + Date.now());
        const j = rj.ok ? await rj.json() : {};
        const c = j[_encfFolder];
        if(c){
            if(c.ffit === 'contain') document.getElementById('encfCompleta').checked = true;
            if(c.fpos){ const m = String(c.fpos).match(/(\d+)%\s+(\d+)%/); if(m){ document.getElementById('encfX').value = +m[1]; document.getElementById('encfY').value = +m[2]; } }
            if(c.fzoom){ document.getElementById('encfZ').value = Math.round((+c.fzoom)*100); }
        }
    } catch(e){}
    habilitarTactil('encfMarco', {getX:()=>+document.getElementById('encfX').value, getY:()=>+document.getElementById('encfY').value, getZ:()=>+document.getElementById('encfZ').value,
        setX:v=>document.getElementById('encfX').value=v, setY:v=>document.getElementById('encfY').value=v, setZ:v=>document.getElementById('encfZ').value=v,
        zmin:100, zmax:300, invert:true, render:encfActualizar});
    encfActualizar();
}
function encfActualizar(){
    const completa = document.getElementById('encfCompleta').checked;
    const x = +document.getElementById('encfX').value, y = +document.getElementById('encfY').value, z = +document.getElementById('encfZ').value/100;
    document.getElementById('encfXv').textContent = x + '%';
    document.getElementById('encfYv').textContent = y + '%';
    document.getElementById('encfZv').textContent = Math.round(z*100) + '%';
    document.getElementById('encfSliders').style.opacity = completa ? '.4' : '1';
    document.getElementById('encfX').disabled = completa;
    document.getElementById('encfY').disabled = completa;
    const img = document.getElementById('encfImg');
    if(img){
        img.style.objectFit = completa ? 'contain' : 'cover';
        img.style.background = completa ? '#fff' : '';
        img.style.objectPosition = x + '% ' + y + '%';
        img.style.transformOrigin = x + '% ' + y + '%';
        img.style.transform = 'scale(' + z + ')';
    }
}
function encfReset(){
    document.getElementById('encfCompleta').checked = false;
    document.getElementById('encfX').value = 50;
    document.getElementById('encfY').value = 50;
    document.getElementById('encfZ').value = 100;
    encfActualizar();
}
async function encfGuardar(){
    const completa = document.getElementById('encfCompleta').checked;
    const x = +document.getElementById('encfX').value, y = +document.getElementById('encfY').value, z = +document.getElementById('encfZ').value/100;
    const m = document.getElementById('encfMsg');
    if(m){ m.className = 'enc-msg'; m.textContent = 'Guardando…'; }
    try {
        await crmW({ action:'recorte_save', tab:'Clientes', folder:_encfFolder, ffit: completa ? 'contain' : 'cover', fpos: x + '% ' + y + '%', fzoom: z });
        if(m){ m.classList.add('ok'); m.textContent = '✓ Guardado. Se ve en la web en 1–2 minutos.'; }
    } catch(err){ if(m){ m.classList.add('err'); m.textContent = 'No se pudo guardar. Reintentá.'; } }
}

// ─── MAYORISTA (sheet aparte que se manda a clientes) ───────────
// Mismo sistema que Productos: chips de categoría (Todas / por categoría) + búsqueda.
let mayorista = [], _mayoristaCargado = false, mayCat = 'all';
// Asigna a cada producto la categoría (fila amarilla) que tiene arriba y devuelve el orden de categorías.
function prepararMayorista(){
    let actual = 'Otros'; const orden = [];
    mayorista.forEach(m => {
        if (m.tipo === 'cat') { actual = m.producto; if(!orden.includes(actual)) orden.push(actual); }
        else m._cat = actual;
    });
    return orden;
}
async function renderMayorista(){
    mayCat = 'all';
    const v = document.getElementById('vista');
    const cache = mayorista.length ? mayorista : (cacheGet('mayorista') || []);
    if (cache.length) mayorista = cache;
    const LINK_MAY = 'https://virtualshopbaires.com.ar/mayorista.html';
    const msgMay = '¡Hola! Te paso la lista de precios mayoristas de Virtual Shop Baires: ' + LINK_MAY;
    v.innerHTML = `
        <div class="may-link">
            <div class="may-link-txt"><b><i class="fas fa-link"></i> Link de la lista mayorista</b><span>${LINK_MAY}</span></div>
            <div class="may-link-btns">
                <button class="panel-btn-add" onclick="copiarLink('${LINK_MAY}', this)"><i class="fas fa-copy"></i> Copiar link</button>
                <a class="panel-btn-add may-link-wa" href="https://wa.me/?text=${encodeURIComponent(msgMay)}" target="_blank" rel="noopener"><i class="fab fa-whatsapp"></i> Mandar por WhatsApp</a>
                <a class="cli-btn" href="${LINK_MAY}" target="_blank" rel="noopener" title="Abrir la lista"><i class="fas fa-arrow-up-right-from-square"></i></a>
            </div>
        </div>
        <div class="dol-bar" id="barraDolar"></div>
        <div class="panel-sec-head">
            <div class="panel-buscar"><i class="fas fa-search"></i>
                <input type="text" id="buscarMay" placeholder="Buscar producto…" oninput="filtrarMayorista()"></div>
        </div>
        <p class="prod-ayuda">Precios mayoristas (se guardan en tu planilla, la que mandás a clientes). El costo sale de Productos, al dólar actual.</p>
        <div class="prod-cats" id="mayCats"></div>
        <div class="panel-lista" id="listaMay">${mayorista.length ? '' : skel()}</div>`;
    // Dólar + costos (desde Productos) para mostrar costo USD / pesos y ganancia.
    Promise.all([ensureDolar(), ensureProductosPrecios()]).then(()=>{ if(seccionActual==='mayorista'){ pintarBarraDolar(); if(_mayoristaCargado || mayorista.length) filtrarMayorista(); } });
    if (mayorista.length) { renderMayCats(); filtrarMayorista(); }
    if (_mayoristaCargado && !stale('mayorista')) return;   // recién traído: no re-descargar
    try {
        const r = await crm({ action:'mayorista_list', tab:'Clientes' });
        if (r && r.ok && r.rows) { mayorista = r.rows; cacheSet('mayorista', mayorista); _mayoristaCargado = true; }
        if (seccionActual !== 'mayorista') return;
        renderMayCats(); filtrarMayorista();
    } catch(e){
        if (!mayorista.length) document.getElementById('listaMay').innerHTML =
            `<div class="panel-error">No se pudo cargar el mayorista.<br><button class="panel-reintentar" onclick="renderMayorista()"><i class="fas fa-rotate"></i> Reintentar</button></div>`;
    }
}
function renderMayCats(){
    const cont = document.getElementById('mayCats'); if(!cont) return;
    const orden = prepararMayorista();
    const claves = ['all', ...orden];
    cont.innerHTML = claves.map(k =>
        `<button class="prod-cat${k===mayCat?' active':''}" onclick="mayCategoria(${jsArg(k)})">${k==='all'?'Todas':esc(k)}</button>`).join('');
}
function mayCategoria(k){ mayCat = k; renderMayCats(); filtrarMayorista(); }
function filtrarMayorista(){
    prepararMayorista();
    const q = (document.getElementById('buscarMay')?.value || '').toLowerCase().trim();
    let lista = mayorista.filter(m => m.tipo === 'prod');
    if (mayCat !== 'all') lista = lista.filter(m => m._cat === mayCat);
    if (q) lista = lista.filter(m => m.producto.toLowerCase().includes(q));
    pintarMayorista(lista, q);
}
function pintarMayorista(lista, q){
    const cont = document.getElementById('listaMay'); if(!cont) return;
    if(!lista.length){ cont.innerHTML = q ? vacio('fa-magnifying-glass', 'Sin resultados', 'Probá con otro nombre o modelo.') : vacio('fa-boxes-stacked', 'La lista mayorista está vacía', 'Cargá productos en la planilla mayorista y recargá.', '<i class="fas fa-rotate"></i> Recargar', 'renderMayorista()'); return; }
    cont.innerHTML = lista.map(m => {
        return `
        <div class="prod-card" id="may-${m.row}">
            <div class="prod-top">
                ${(() => { const cp = catalogoMay(m.producto); return cp ? `<span class="may-foto">${imgTag(cp,'may-foto-img')}</span>` : ''; })()}
                <span class="prod-nombre">${esc(m.producto)}</span>
                <span class="prod-ok" id="mayok-${m.row}"><i class="fas fa-check"></i> Guardado</span>
            </div>
            <div class="prod-campos">
                <label class="prod-num">Precio mayorista
                    <input type="text" inputmode="numeric" value="${esc(/\d/.test(m.mayorista) ? precioTxt(m.mayorista) : m.mayorista)}"
                        onchange="guardarMayorista(${m.row},'mayorista',this.value)">
                </label>
                <label class="prod-num">Precio unitario
                    <input type="text" inputmode="numeric" value="${esc(/\d/.test(m.unitario) ? precioTxt(m.unitario) : m.unitario)}"
                        onchange="guardarMayorista(${m.row},'unitario',this.value)">
                </label>
                <label class="prod-num">Cantidad mínima
                    <input type="text" value="${esc(m.minimo)}" placeholder="Ej: >6 unidades"
                        onchange="guardarMayorista(${m.row},'minimo',this.value)">
                </label>
                <label class="prod-num">Nota
                    <input type="text" value="${esc(m.nota)}" placeholder="Ej: solo unitario"
                        onchange="guardarMayorista(${m.row},'nota',this.value)">
                </label>
            </div>
            <div class="prod-campos may-escalones">
                <label class="prod-num">Cantidad 2
                    <input type="text" value="${esc(m.esc2q||'')}" placeholder="Ej: >12 unidades"
                        onchange="guardarMayorista(${m.row},'esc2q',this.value)">
                </label>
                <label class="prod-num">Precio 2
                    <input type="text" inputmode="numeric" value="${esc(/\d/.test(m.esc2p||'') ? precioTxt(m.esc2p) : (m.esc2p||''))}" placeholder="$"
                        onchange="guardarMayorista(${m.row},'esc2p',this.value)">
                </label>
                <label class="prod-num">Cantidad 3
                    <input type="text" value="${esc(m.esc3q||'')}" placeholder="Ej: >24 unidades"
                        onchange="guardarMayorista(${m.row},'esc3q',this.value)">
                </label>
                <label class="prod-num">Precio 3
                    <input type="text" inputmode="numeric" value="${esc(/\d/.test(m.esc3p||'') ? precioTxt(m.esc3p) : (m.esc3p||''))}" placeholder="$"
                        onchange="guardarMayorista(${m.row},'esc3p',this.value)">
                </label>
            </div>
            ${bloqueCostoMay(m)}
        </div>`;
    }).join('');
}
// Producto del catálogo para una fila del mayorista: por nombre exacto, por sheetName, o sin el sufijo "(K11-80)".
function catalogoMay(nombre){
    const c = catalogoDe(nombre); if (c) return c;
    const b = baseNombre(nombre);
    return (window.SANOU_PRODUCTOS||[]).find(p => baseNombre(p.name)===b || (p.sheetName && baseNombre(p.sheetName)===b)) || null;
}
// Fila de la planilla Productos para un producto del mayorista (tolera el sufijo "(6–50 mm²)").
// Primero por el catálogo (sheetName): así el precio unitario queda conectado aunque los nombres difieran.
function filaProdMay(nombre){
    const cat = catalogoMay(nombre);
    let p = cat ? filaProd(cat.sheetName || cat.name) : null;
    if (!p) p = filaProd(nombre);
    if (!p) { const b = baseNombre(nombre); p = (productos||[]).find(x => baseNombre(x.nombre) === b); }
    return p || null;
}
// Costo (USD) EDITABLE + pesos + ganancia sobre el precio mayorista. Se guarda en la planilla de Productos.
function bloqueCostoMay(m){
    const fila = filaProdMay(m.producto);
    if (!fila) return '';   // sin match en Productos: no hay dónde guardar el costo
    const rate = dolarValor();
    const costo = usdAR(fila.costousd) || 0;
    const costoPesos = (costo && rate) ? Math.round(costo * rate) : 0;
    const may = parseInt(String(m.mayorista).replace(/[^\d]/g,''),10) || 0;
    const gan = may - costoPesos;
    const margen = (may>0 && costoPesos>0) ? Math.round((gan/may)*100) : null;
    const nombreEsc = esc(fila.nombre).replace(/'/g,"\\'");
    return `
        <div class="may-costo">
            <label class="prod-num may-costo-input">Costo (USD)
                <input type="text" inputmode="decimal" value="${esc(fila.costousd||'')}" placeholder="0"
                    onchange="guardarCostoMay('${nombreEsc}', this.value)">
            </label>
            ${costoPesos ? `<span class="may-costo-item">≈ <b>${fmtMoney(costoPesos)}</b> en pesos</span>` : ''}
            ${(may && costoPesos) ? `<span class="prod-margen ${gan<0?'neg':''}">Ganancia ${fmtMoney(gan)}${margen!=null?` · ${margen}%`:''}</span>` : ''}
        </div>`;
}
// Busca la fila de Productos para un nombre del mayorista (tolera el sufijo "(6–50 mm²)").
function baseNombre(n){ return norm(String(n).replace(/\([^)]*\)/g,'').replace(/\s+/g,' ').trim()); }
function costoUsdFlex(nombre){
    let p = filaProd(nombre);                          // match exacto (catálogo → sheetName)
    if (!p) { const b = baseNombre(nombre); p = (productos||[]).find(x => baseNombre(x.nombre) === b); }
    return p ? (usdAR(p.costousd) || 0) : 0;
}
let _mayTimers = {};
async function guardarMayorista(row, campo, valor, el){
    const m = mayorista.find(x => x.row === row); if(!m) return;
    if (CAMPOS_CANT_MAY.includes(campo)) valor = cantMayTxt(valor);          // "10" → ">10 unidades"
    if (el) el.value = valorMayTxt(campo, valor);                             // precios siempre con $ y puntos
    m[campo] = valor;
    try {
        await crmW({ action:'mayorista_save', tab:'Clientes', row, producto: m.producto, [campo]: valor });
        cacheSet('mayorista', mayorista);
        // El precio UNITARIO del mayorista está conectado con el PRECIO de Productos: se sincroniza.
        if (campo === 'unitario') {
            const fila = filaProdMay(m.producto);
            if (fila && /\d/.test(String(valor))) { fila.precio = valor;   // vacío no borra el precio de la web (auditoría 10/12)
                cacheSet('productos', productos); crm({ action:'productos_save', tab:'Clientes', nombre: fila.nombre, precio: valor }); }
        }
        const ok = document.getElementById('mayok-' + row);
        if (ok) { ok.classList.add('on'); clearTimeout(_mayTimers[row]); _mayTimers[row] = setTimeout(()=>ok.classList.remove('on'), 1800); }
        if (campo === 'mayorista' || campo === 'unitario') repintarPreciosSec();   // refrescar la ganancia
    } catch(e){ alert('No se pudo guardar "' + m.producto + '". Reintentá.'); }
}
// Guarda el costo (USD) del producto en la planilla de Productos, desde la sección Mayorista.
async function guardarCostoMay(nombreProd, valor){
    const fila = (productos||[]).find(x => x.nombre === nombreProd);
    if (fila) { fila.costousd = valor; cacheSet('productos', productos); }
    try {
        await crmW({ action:'productos_save', tab:'Clientes', nombre: nombreProd, costousd: valor });
        repintarPreciosSec();   // recomputar ganancia con el costo nuevo
    } catch(e){ alert('No se pudo guardar el costo. Reintentá.'); }
}
// Sincroniza el precio de Productos hacia el "precio unitario" del mayorista (mismo producto).
async function sincronizarPrecioAMayorista(nombreProd, valor){
    try {
        if (!mayorista.length) { const r = await crm({ action:'mayorista_list', tab:'Clientes' }); if (r && r.rows) { mayorista = r.rows; cacheSet('mayorista', mayorista); } }
        const b = baseNombre(nombreProd);
        const m = (mayorista||[]).find(x => x.tipo === 'prod' && (baseNombre(x.producto) === b || (filaProdMay(x.producto)||{}).nombre === nombreProd));
        if (m) { m.unitario = valor; cacheSet('mayorista', mayorista); crm({ action:'mayorista_save', tab:'Clientes', row: m.row, producto: m.producto, unitario: valor }); }
    } catch(e){ /* silencioso */ }
}

// ─── ESTADÍSTICAS (eventos de la web) ───────────────────────────
let _statsData = null, _abandonos = [], _statsCargado = false;
// Productos más vendidos: sale de los pedidos del CRM (suma de cantidades).
function masVendidos(){
    const cont = {};
    (pedidos||[]).forEach(p => parseDetalle(p.detalle).forEach(it => {
        const k = it.nombre; if(k) cont[k] = (cont[k]||0) + (it.cantidad||1);
    }));
    return Object.keys(cont).map(k=>({nombre:k, n:cont[k]})).sort((a,b)=>b.n-a.n).slice(0,10);
}
async function renderEstadisticas(){
    const v = document.getElementById('vista');
    const cache = _statsData || cacheGet('stats');
    if (cache) _statsData = cache;
    v.innerHTML = `<div id="statsWrap">${_statsData ? '' : skel('tablero')}</div>`;
    ensurePedidos().then(()=>{ if(seccionActual==='estadisticas' && _statsData) pintarEstadisticas(); });
    if (_statsData) pintarEstadisticas();
    if (_statsCargado && !stale('stats')) return;
    try {
        const [s, a] = await Promise.all([
            crm({ action:'eventos_stats', tab:'Clientes' }),
            crm({ action:'abandonos_list', tab:'Clientes' })
        ]);
        if (s && s.ok) { _statsData = s.stats; cacheSet('stats', s.stats); _statsCargado = true; }
        if (a && a.ok) _abandonos = a.rows || [];
        if (seccionActual === 'estadisticas') pintarEstadisticas();
    } catch(e){
        if (!_statsData) document.getElementById('statsWrap').innerHTML =
            `<div class="panel-error">No se pudieron cargar las estadísticas.<br><button class="panel-reintentar" onclick="renderEstadisticas()"><i class="fas fa-rotate"></i> Reintentar</button></div>`;
    }
}
function pintarEstadisticas(){
    const w = document.getElementById('statsWrap'); if(!w || seccionActual!=='estadisticas') return;
    const s = _statsData || {};
    const vis = s.visitas || {hoy:0,semana:0,mes:0,total:0};
    const vendidos = masVendidos();
    const rank = (arr, unidad) => (arr && arr.length)
        ? arr.map(x=>`<div class="st-rank"><span class="st-rank-n">${esc(x.nombre)}</span><b>${x.n}${unidad?' '+unidad:''}</b></div>`).join('')
        : '<div class="panel-vacio-chico">Todavía sin datos.</div>';
    // Mini gráfico de visitas (últimos 14 días)
    const pd = s.porDia || [];
    const maxD = Math.max(1, ...pd.map(x=>x.n));
    const barras = pd.map(x=>{
        const h = Math.round((x.n/maxD)*100);
        const dd = x.d.slice(8,10)+'/'+x.d.slice(5,7);
        return `<div class="st-bar" title="${dd}: ${x.n}"><div class="st-bar-fill" style="height:${h}%"></div><span class="st-bar-lbl">${x.d.slice(8,10)}</span></div>`;
    }).join('');
    // Barras con % (mismo estilo que "de dónde vienen"). Sirve para geo y dispositivos.
    const barrasPct = (arr) => {
        arr = arr || [];
        const tot = arr.reduce((a,b)=>a+b.n,0) || 1;
        return arr.length ? arr.map(f=>{
            const pct = Math.round(f.n/tot*100);
            return `<div class="st-fuente"><span>${esc(f.nombre)}</span><div class="st-fuente-bar"><div style="width:${pct}%"></div></div><b>${f.n}</b></div>`;
        }).join('') : '<div class="panel-vacio-chico">Todavía sin datos.</div>';
    };
    const fuentesHTML = barrasPct(s.fuentes);
    const abLista = (_abandonos||[]).slice(0,20).map(a=>`
        <div class="rec-card">
            <div class="rec-top"><span class="rec-nombre">${a.contacto ? esc(a.contacto) : 'Anónimo (sin datos)'}</span>
                ${a.monto?`<span class="rec-monto">${montoTxt(a.monto)}</span>`:''}</div>
            <div class="rec-detalle">${esc(a.item)||'-'}</div>
            <div class="rec-meta"><span><i class="fas fa-clock"></i> ${esc(a.fecha)}</span></div>
        </div>`).join('') || '<div class="panel-vacio-chico">Sin carritos abandonados. 🎉</div>';

    w.innerHTML = `
        <div class="st-cards">
            <div class="st-card"><span class="st-num">${vis.hoy}</span><span class="st-lbl">visitas hoy</span></div>
            <div class="st-card"><span class="st-num">${vis.semana}</span><span class="st-lbl">esta semana</span></div>
            <div class="st-card"><span class="st-num">${vis.mes}</span><span class="st-lbl">este mes</span></div>
            <div class="st-card"><span class="st-num">${vis.total}</span><span class="st-lbl">total</span></div>
        </div>
        <h4 class="dash-sec">📈 Visitas (últimos 14 días)</h4>
        <div class="st-chart">${barras || '<div class="panel-vacio-chico">Todavía sin datos.</div>'}</div>
        <h4 class="dash-sec">🌐 De dónde vienen (fuente)</h4>
        <div class="st-box">${fuentesHTML}</div>
        <h4 class="dash-sec">🇦🇷 País</h4>
        <div class="st-box">${barrasPct(s.paises)}</div>
        <h4 class="dash-sec">📍 Provincia / Región</h4>
        <div class="st-box">${barrasPct(s.regiones)}</div>
        <h4 class="dash-sec">🏙️ Ciudad</h4>
        <div class="st-box">${barrasPct(s.ciudades)}</div>
        <h4 class="dash-sec">📱 Dispositivo</h4>
        <div class="st-box">${barrasPct(s.dispositivos)}</div>
        <h4 class="dash-sec">💻 Sistema operativo</h4>
        <div class="st-box">${barrasPct(s.sistemas)}</div>
        <h4 class="dash-sec">🌍 Navegador</h4>
        <div class="st-box">${barrasPct(s.navegadores)}</div>
        <h4 class="dash-sec">🗣️ Idioma</h4>
        <div class="st-box">${barrasPct(s.idiomas)}</div>
        <div class="st-nota"><i class="fas fa-circle-info"></i> El <b>sexo (hombres/mujeres) y la edad</b> no se pueden saber de una visita web: solo los estima Google Analytics con Google Signals, y de forma aproximada. Todo lo demás (país, zona, dispositivo, etc.) se registra acá con datos reales.</div>
        <h4 class="dash-sec">🏆 Más vendidos</h4>
        <div class="st-box">${rank(vendidos,'u')}</div>
        <h4 class="dash-sec">🔍 Más vistos</h4>
        <div class="st-box">${rank(s.topProductos)}</div>
        <h4 class="dash-sec">🗂️ Categorías más tocadas</h4>
        <div class="st-box">${rank(s.topCategorias)}</div>
        <h4 class="dash-sec">🛒 Carritos abandonados <small class="mkt-sem-lbl">${(_abandonos||[]).length}</small></h4>
        ${abLista}`;
}

// ─── HELPERS PEDIDOS / SEGUIMIENTOS ─────────────────────────────
function val(id){ const e=document.getElementById(id); return e?e.value.trim():''; }
let _clientesCargados = false;
async function ensureClientes(force){
    if (_clientesCargados && !force) return;
    try { const r = await crm({ action:'list', tab:'Clientes' }); if(r&&r.ok&&r.rows){ clientes = r.rows; cacheSet('clientes',clientes);} _clientesCargados=true; } catch(e){}
}
function clientesDatalist(){
    return `<datalist id="dlClientes">${clientes.map(c=>`<option value="${esc(c.nombre)}"></option>`).join('')}</datalist>`;
}
// Lista desplegable de clientes (para el pedido: se elige, no se escribe).
function clientesSelect(selected){
    const sel = selected || '';
    let opts = clientes.map(c=>`<option value="${esc(c.nombre)}" ${norm(c.nombre)===norm(sel)?'selected':''}>${esc(c.nombre)}</option>`).join('');
    if (sel && !clientes.some(c=>norm(c.nombre)===norm(sel)))
        opts = `<option value="${esc(sel)}" selected>${esc(sel)}</option>` + opts;
    return `<select id="pdCliente" onchange="autoTel('pd');sugerirConsignacion();sugerirConocio()"><option value="">— Elegí un cliente —</option>${opts}</select>`;
}
// Pedido nuevo para un cliente mayorista: el estado sugerido es "Consignación" (se puede cambiar).
function sugerirConsignacion(){
    const sel = document.getElementById('pdCliente'), est = document.getElementById('pdEstado');
    if (!sel || !est || document.getElementById('modalTitulo').textContent !== 'Nuevo pedido') return;
    const c = clientes.find(x => norm(x.nombre) === norm(sel.value));
    if (esMayorista(c) && est.value === 'Pendiente') est.value = 'Consignación';
    else if (!esMayorista(c) && est.value === 'Consignación') est.value = 'Pendiente';
}
function telDeCliente(nombre){ const n=norm(nombre); const c=clientes.find(x=>norm(x.nombre)===n); return c?c.telefono:''; }
function autoTel(pref){
    const tel = telDeCliente(document.getElementById(pref+'Cliente').value);
    const campo = document.getElementById(pref+'Tel');
    if (!campo) return;
    if (campo.readOnly) campo.value = tel || '';        // pedido: refleja el del cliente, no se edita
    else if (tel && !campo.value) campo.value = tel;    // seguimiento: completa si está vacío
}
// Link de WhatsApp. Se sacan los emojis "nuevos" (fuera del plano básico, ej. 🔧): la app de
// WhatsApp de escritorio en Windows los rompe cuando vienen en el link y se ven como �.
// WhatsApp del pedido: con teléfono va directo al cliente; sin teléfono abre WhatsApp con el mensaje listo para elegir el contacto
function waPedido(p){ return waLink(p.telefono, msgPedido(p)) || 'https://wa.me/?text=' + encodeURIComponent(msgPedido(p)); }
// Productos del pedido con su foto, cantidad y variante bien a la vista («2x Nombre · Negro, Envío GBA» por renglón)
function _normProd(t){ return String(t||'').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g,'').replace(/[^a-z0-9]+/g,' ').trim(); }
function prodDePedido(nombre){
    const n = _normProd(nombre), lista = window.SANOU_PRODUCTOS || [];
    return lista.find(x => _normProd(x.name) === n) || lista.find(x => { const m = _normProd(x.name); return m && (n.startsWith(m) || m.startsWith(n)); }) || null;
}
function itemsPedidoHTML(p){
    const renglones = String(p.detalle || '').split(/\n|\s\+\s(?=\d+x\s)/).map(t => t.trim()).filter(Boolean);
    if (!renglones.length) return '';
    return `<div class="ped-items">${renglones.map(r => {
        const m = r.match(/^(\d+)\s*x\s+(.*?)(?:\s+·\s+(.*))?$/i);
        const cant = m ? +m[1] : 1, nombre = m ? m[2] : r;
        const vars = m && m[3] ? m[3].split(',').map(v => v.trim()).filter(v => v && !/^único$/i.test(v) && !/^vsb\s*des/i.test(v)) : [];
        const prod = prodDePedido(nombre), foto = prod && Array.isArray(prod.imgs) && prod.imgs[0];
        return `<div class="ped-item">
            ${foto ? `<button type="button" class="ped-item-fotobtn" onclick="verFotosProducto(${prod.id})" aria-label="Ver fotos de ${esc(nombre)}"><img class="ped-item-foto" src="${esc(foto)}" alt="" loading="lazy"><i class="fas fa-expand"></i></button>` : '<span class="ped-item-foto ped-item-sinfoto"><i class="fas fa-box"></i></span>'}
            <div class="ped-item-txt">
                <div class="ped-item-nombre">${cant > 1 ? `<b class="ped-item-cant">${cant}×</b> ` : ''}${esc(nombre)}</div>
                ${vars.length ? `<div class="ped-item-vars">${vars.map(v => `<span class="ped-var">${esc(v)}</span>`).join('')}</div>` : ''}
            </div>
        </div>`; }).join('')}</div>`;
}
// Foto del producto en grande (desde el pedido): se pasa con las flechas, deslizando o con el teclado; se cierra tocando afuera, con la X o con Esc
function verFotosProducto(id){
    const prod = typeof id === 'object' ? id : (window.SANOU_PRODUCTOS || []).find(x => x.id === id); if (!prod || !prod.imgs || !prod.imgs.length) return;
    const fotos = prod.imgs; let i = 0;
    const v = document.createElement('div'); v.className = 'visor-foto'; v.setAttribute('role', 'dialog'); v.setAttribute('aria-label', prod.name);
    v.innerHTML = `<button type="button" class="visor-cerrar" aria-label="Cerrar"><i class="fas fa-xmark"></i></button>
        <div class="visor-marco"><img alt=""></div>
        ${fotos.length > 1 ? '<button type="button" class="visor-flecha visor-ant" aria-label="Foto anterior"><i class="fas fa-chevron-left"></i></button><button type="button" class="visor-flecha visor-sig" aria-label="Foto siguiente"><i class="fas fa-chevron-right"></i></button>' : ''}
        <div class="visor-pie"><div class="visor-nombre">${esc(prod.name)}</div>${fotos.length > 1 ? '<div class="visor-puntos"></div>' : ''}</div>`;
    const img = v.querySelector('img'), puntos = v.querySelector('.visor-puntos');
    const pintar = () => { img.src = fotos[i]; if (puntos) puntos.innerHTML = fotos.map((_, k) => `<span class="${k === i ? 'on' : ''}"></span>`).join(''); };
    const ir = d => { i = (i + d + fotos.length) % fotos.length; pintar(); };
    const cerrar = () => { v.classList.remove('abierto'); document.removeEventListener('keydown', tecla); setTimeout(() => v.remove(), 220); };
    const tecla = e => { if (e.key === 'Escape') cerrar(); else if (e.key === 'ArrowRight') ir(1); else if (e.key === 'ArrowLeft') ir(-1); };
    v.addEventListener('click', e => { if (e.target.closest('.visor-sig')) ir(1); else if (e.target.closest('.visor-ant')) ir(-1); else if (e.target.closest('.visor-cerrar') || !e.target.closest('img,.visor-pie')) cerrar(); });
    let x0 = null; v.addEventListener('touchstart', e => { x0 = e.touches[0].clientX; }, { passive: true });
    v.addEventListener('touchend', e => { if (x0 === null) return; const dx = e.changedTouches[0].clientX - x0; if (Math.abs(dx) > 40) ir(dx < 0 ? 1 : -1); x0 = null; });
    document.addEventListener('keydown', tecla);
    pintar(); document.body.appendChild(v); requestAnimationFrame(() => v.classList.add('abierto'));
    v.querySelector('.visor-cerrar').focus();
}
function waLink(tel, texto){
    const t = soloDigitos(tel); if(!t) return '';
    const limpio = String(texto || '').replace(/[\u{1F000}-\u{1FFFF}\u{FE0F}\u{200D}]/gu, '').replace(/[ \t]{2,}/g, ' ').replace(/ ([.,!?:])/g, '$1');
    return `https://wa.me/${t.length<=11?'549'+t:t}?text=${encodeURIComponent(limpio)}`;
}
// Mensaje para el cliente de un presupuesto, según su estado (abierto, vencido, ganado o perdido).
function msgPresupuesto(c){
    const nom = String(c.cliente || '').trim().split(' ')[0];
    const hola = `¡Hola${nom ? ' ' + nom : ''}! ¿Cómo estás? Te escribo de Virtual Shop Baires`;
    const d = datosReabrir(c) || {};
    const items = Array.isArray(d.items) && d.items.length
        ? d.items.map(i => `• ${i.cantidad} x ${i.nombre}`)
        : parseDetalle(c.detalle).map(i => `• ${i.cantidad} x ${i.nombre}`);
    const lista = items.length ? '\n\n' + items.join('\n') : (c.detalle ? '\n\n' + c.detalle : '');
    const total = montoTxt(c.monto) ? `\n\nTotal: ${montoTxt(c.monto)} (IVA incluido)` : '';
    const num = d.numero ? ` N° ${d.numero}` : '';
    const vence = d.fechaVence ? String(d.fechaVence) : '';
    const fv = vence ? new Date(vence.split('/').reverse().join('-') + 'T23:59:59') : null;
    const vencido = fv && !isNaN(fv) && fv < new Date();
    const est = c.estado || 'Abierta';
    if (/ganad/i.test(est)) return `${hola}. ¡Gracias por confirmar el presupuesto${num}!${lista}${total}\n\nYa lo estamos preparando. Te aviso apenas esté listo para retirar en el depósito o para enviártelo.`;
    if (/perdid/i.test(est)) return `${hola}. Te quería agradecer por consultarnos por el presupuesto${num}. Si más adelante necesitás estas herramientas o cualquier otra, escribime y te armo uno nuevo.`;
    if (vencido) return `${hola} por el presupuesto${num} que te pasamos:${lista}${total}\n\nVenció el ${vence}. ¿Te sigue interesando avanzar con la compra? Si querés, te lo actualizo con los precios y el stock de hoy.`;
    return `${hola} por el presupuesto${num} que te pasamos:${lista}${total}${vence ? `\nVálido hasta el ${vence}.` : ''}\n\n¿Querés que avancemos con la compra? Si me confirmás, te lo reservamos y coordinamos el retiro en el depósito o el envío. Cualquier duda, quedo a disposición.`;
}
function badgeEstado(e){
    const cls = {'Pendiente':'est-pend','Entregado':'est-cobr','Cobrado':'est-cobr','Hecho':'est-hecho',
                 'Abierta':'est-abierta','Ganada':'est-cobr','Perdida':'est-perd','Cancelado':'est-perd','Consignación':'est-consig'}[e]||'est-pend';
    return `<span class="est ${cls}">${esc(e||'Pendiente')}</span>`;
}
function montoTxt(v){ const n=numAR(v); return n?'$'+n.toLocaleString('es-AR'):''; }

async function cambiarEstadoRegistro(tab, id, valor){
    const arr = tab==='Pedidos'?pedidos:seguimientos;
    const r = arr.find(x=>x.id===id); if(!r) return;
    const antes = r.estado;
    // Entregar un pedido sin pagar: el cartel trae el mismo botón «Confirmar pago» y, si el pago queda confirmado, sigue solo.
    if (tab==='Pedidos' && valor==='Entregado' && r.pagoestado!=='Pagado' && estPed(antes)==='Pendiente' && typeof pedirPagoParaSeguir==='function') {
        if (!await pedirPagoParaSeguir(id)) { if (document.getElementById('buscarPed')) filtrarPedidos(); return; }
    }
    r.estado = valor;
    if (tab==='Pedidos') { if (document.getElementById('buscarPed')) filtrarPedidos(); } else pintarSeguimientos(seguimientos);
    try { await crmW({ action:'update', tab, id, estado:valor }); }
    catch(e){   // no quedó guardado: volver al estado anterior para que facturación no cuente algo que no está en la planilla (auditoría 10/12)
        r.estado = antes;
        if (tab==='Pedidos') { if (document.getElementById('buscarPed')) filtrarPedidos(); } else pintarSeguimientos(seguimientos);
        alert((e && e.message && !/^No se pudo guardar$/.test(e.message)) ? e.message : 'No se pudo actualizar el estado.'); return;
    }
    // Al marcar un pedido como Entregado, borrar el presupuesto de ese cliente (ya se concretó la venta).
    if (tab==='Pedidos' && estPed(valor)==='Entregado') { try { await borrarCotizacionesDeCliente(r); } catch(e){} }
}
// Borra de Cotizaciones el/los presupuesto(s) del cliente de un pedido (por clienteid, teléfono o nombre).
// Se usa cuando el pedido se entrega: el presupuesto ya cumplió su función y no tiene que seguir apareciendo.
async function borrarCotizacionesDeCliente(ped){
    await ensureCotizaciones();
    const dig = t => String(t||'').replace(/\D/g,'');
    const nom = String(ped.cliente||'').trim().toLowerCase();
    const cid = ped.clienteid;
    const telP = dig(ped.telefono);
    const match = c => c.clienteid
        ? (!!cid && String(c.clienteid)===String(cid))   // atada a un cliente: solo si es el mismo
        : ((telP.length >= 6 && dig(c.telefono)===telP) || (!!nom && String(c.cliente||'').trim().toLowerCase()===nom));
    const aBorrar = cotizaciones.filter(match);
    if(!aBorrar.length) return 0;
    const q = aBorrar.length === 1 ? `El pedido quedó entregado. ¿Borro también el presupuesto de ${ped.cliente || 'este cliente'} (${aBorrar[0].detalle || 'sin detalle'})?`
                                   : `El pedido quedó entregado. ¿Borro también los ${aBorrar.length} presupuestos de ${ped.cliente || 'este cliente'}?`;
    if (!(await confirmar(q, 'Borrar'))) return 0;
    cotizaciones = cotizaciones.filter(c => !match(c));
    cacheSet('cotizaciones', cotizaciones);
    if (typeof pintarCotizaciones==='function' && document.getElementById('listaCot')) pintarCotizaciones(cotizaciones);
    let fallaron = 0;
    for(const c of aBorrar){ try { await crmW({ action:'delete', tab:'Cotizaciones', id:c.id }); } catch(e){ fallaron++; } }
    if (fallaron) alert('No se pudo borrar ' + (fallaron === 1 ? 'el presupuesto' : fallaron + ' presupuestos') + ' en el servidor. Recargá y probá de nuevo.');
    return aBorrar.length - fallaron;
}
async function borrarRegistro(tab, id){
    const q = tab==='Pedidos' ? '¿Eliminar este pedido? No se puede deshacer.' : '¿Eliminar este seguimiento? No se puede deshacer.';
    if(!(await confirmar(q))) return;
    const arr = tab==='Pedidos'?pedidos:seguimientos;
    const idx = arr.findIndex(x=>x.id===id); const quitado = idx>=0 ? arr.splice(idx,1)[0] : null;
    if (tab==='Pedidos') { if (document.getElementById('buscarPed')) filtrarPedidos(); } else pintarSeguimientos(seguimientos);
    try { await crmW({ action:'delete', tab, id }); }
    catch(e){   // no se borró: vuelve a la lista (auditoría 10/12)
        if (quitado) arr.splice(Math.min(idx, arr.length), 0, quitado);
        if (tab==='Pedidos') { if (document.getElementById('buscarPed')) filtrarPedidos(); } else pintarSeguimientos(seguimientos);
        alert('No se pudo eliminar en el servidor.');
    }
}

// ─── PEDIDOS ────────────────────────────────────────────────────
let pedidos = [];
const PEDIDO_ESTADOS = ['Pendiente','Entregado','Cancelado'];   // sin consignación (VSB no tiene mayoristas)
// «¿Cómo nos conoció?»: mismas opciones que el checkout de la web. Se guarda como "Redes sociales · Instagram" / "Otros · texto".
const CONOCIO_CANALES = ['Mercado Libre','Redes sociales','Web / Google','Facebook','Conocidos','Otros'];
const CONOCIO_REDES = ['Instagram','TikTok','YouTube','Otra'];
function partesConocio(v){ const t = String(v || '').trim(); const i = t.indexOf(' · '); return i < 0 ? { canal: t, det: '' } : { canal: t.slice(0, i), det: t.slice(i + 3) }; }
function canalDe(p){ const c = partesConocio(p && p.conocio).canal; return CONOCIO_CANALES.includes(c) ? c : 'Sin dato'; }
function camposConocio(valor){
    const { canal, det } = partesConocio(valor);
    return `<label>¿Cómo nos conoció?</label>
        <select id="pdConocio" onchange="pintarConocioPd()"><option value="">— Elegí una opción —</option>${CONOCIO_CANALES.map(c=>`<option ${c===canal?'selected':''}>${c}</option>`).join('')}</select>
        <div id="pdConocioRedWrap" class="pd-conocio-sub" style="display:${canal==='Redes sociales'?'flex':'none'}"><label>¿En qué red social?</label>
            <select id="pdConocioRed"><option value="">— Elegí la red —</option>${CONOCIO_REDES.map(r=>`<option ${canal==='Redes sociales'&&r===det?'selected':''}>${r}</option>`).join('')}</select></div>
        <div id="pdConocioOtroWrap" class="pd-conocio-sub" style="display:${canal==='Otros'?'flex':'none'}"><label>Contanos cómo</label>
            <input type="text" id="pdConocioOtro" maxlength="60" value="${canal==='Otros'?esc(det):''}" placeholder="Ej: cartel en la ruta"></div>
        <div id="pdConocioNota" class="pd-desc"></div>`;
}
function pintarConocioPd(){
    const c = val('pdConocio');
    document.getElementById('pdConocioRedWrap').style.display = c === 'Redes sociales' ? 'flex' : 'none';
    document.getElementById('pdConocioOtroWrap').style.display = c === 'Otros' ? 'flex' : 'none';
}
// Devuelve el texto a guardar, '' si no eligió nada, o null si está incompleto.
function leerConocioPd(){
    const c = val('pdConocio'); if (!c) return '';
    if (c === 'Redes sociales') { const r = val('pdConocioRed'); return r ? c + ' · ' + r : null; }
    if (c === 'Otros') { const t = val('pdConocioOtro').replace(/[<>]/g, '').replace(/\s+/g, ' ').trim().slice(0, 60); return t.length >= 2 ? c + ' · ' + t : null; }
    return c;
}
// Pedidos anteriores (no cancelados) del mismo cliente: por ID de cliente, celular o nombre.
function pedidosPreviosDe(nombre, tel, idExcluir){
    const t = soloDigitos(tel).slice(-10), n = norm(nombre), cli = clientes.find(c => norm(c.nombre) === n);
    return pedidos.filter(p => String(p.id) !== String(idExcluir || '') && estPed(p.estado) !== 'Cancelado' && (
        (cli && p.clienteid && String(p.clienteid) === String(cli.id)) || (t.length >= 8 && soloDigitos(p.telefono).slice(-10) === t) || (n && norm(p.cliente) === n)));
}
// Al elegir el cliente en un pedido nuevo: si ya compró, completa con su primera respuesta.
function sugerirConocio(){
    const sel = document.getElementById('pdConocio'), nota = document.getElementById('pdConocioNota');
    if (!sel || !nota || document.getElementById('modalTitulo').textContent === 'Editar pedido') return;
    const prev = pedidosPreviosDe(val('pdCliente'), val('pdTel')).filter(p => p.conocio).sort((a,b) => tsPedLocal(a) - tsPedLocal(b))[0];
    if (prev) {
        const v = partesConocio(prev.conocio);
        sel.value = v.canal; pintarConocioPd();
        if (v.canal === 'Redes sociales') document.getElementById('pdConocioRed').value = v.det;
        if (v.canal === 'Otros') document.getElementById('pdConocioOtro').value = v.det;
        nota.textContent = 'Ya compró antes: se completó con lo que respondió la primera vez.';
    } else nota.textContent = '';
}
// Consignación (pedido de Nicolás 04/12/2026): mercadería que queda en poder de un cliente mayorista, que la
// paga a medida que la vende. No es deuda ("por cobrar") ni venta (facturación) hasta que se registra el pago.
const esConsig = p => estPed(p && p.estado) === 'Consignación';
const esMayorista = c => false;   // VSB no tiene mayoristas
function clienteDePedido(p){ return clientes.find(c => (p.clienteid && String(c.id) === String(p.clienteid)) || norm(c.nombre) === norm(p.cliente)); }
// Entregado = entregado y cobrado. Los pedidos viejos con "Cobrado" se muestran como "Entregado".
function estPed(e){ return e === 'Cobrado' ? 'Entregado' : (e || 'Pendiente'); }

// ── Pedidos: los que cargás vos y los que entran por la web (checkout) ──
let pedTab = 'manual';
// Filtro por período (Todos / Hoy / Semana / Mes / Año). La semana arranca el lunes.
let pedPeriodo = (() => { try { return localStorage.getItem('sanou_ped_periodo') || 'todos'; } catch (e) { return 'todos'; } })();
const PED_PERIODOS = [['todos', 'Todos'], ['dia', 'Hoy'], ['semana', 'Semana'], ['mes', 'Mes'], ['anio', 'Año']];
function inicioPeriodo(k){
    const h = new Date(); h.setHours(0, 0, 0, 0);
    if (k === 'dia') return h;
    if (k === 'semana') { h.setDate(h.getDate() - ((h.getDay() + 6) % 7)); return h; }
    if (k === 'mes') return new Date(h.getFullYear(), h.getMonth(), 1);
    if (k === 'anio') return new Date(h.getFullYear(), 0, 1);
    return null;
}
function pintarPeriodosPed(){
    const c = document.getElementById('pedPeriodos'); if (!c) return;
    c.innerHTML = PED_PERIODOS.map(([k, t]) => `<button type="button" class="ped-per${pedPeriodo === k ? ' on' : ''}" aria-pressed="${pedPeriodo === k}" onclick="cambiarPeriodoPed('${k}')">${t}</button>`).join('');
}
// Filtro por entrega: todos / los que retiran en el depósito / los que hay que enviar
let pedEntrega = 'todos';
const esEnvioPed = p => p.envio === 'Sí';
function pintarEntregasPed(lista){
    const c = document.getElementById('pedEntregas'); if (!c) return;
    const nR = lista.filter(p => !esEnvioPed(p)).length, nE = lista.filter(esEnvioPed).length;
    c.innerHTML = [['todos', 'fa-layer-group', 'Todos', lista.length], ['retira', 'fa-warehouse', 'Retiran', nR], ['enviar', 'fa-truck', 'A enviar', nE]]
        .map(([k, ic, t, n]) => `<button type="button" class="ped-ent${pedEntrega === k ? ' on' : ''}" aria-pressed="${pedEntrega === k}" onclick="pedEntrega='${k}';filtrarPedidos()"><i class="fas ${ic}"></i> ${t} <span>${n}</span></button>`).join('');
}
function cambiarPeriodoPed(k){ pedPeriodo = k; try { localStorage.setItem('sanou_ped_periodo', k); } catch (e) {} pintarPeriodosPed(); filtrarPedidos(); }
const esPedWeb = p => String(p.origen || '') === 'web';
const _wVisto = () => { try { return parseInt(localStorage.getItem('sanou_web_visto') || '0', 10); } catch (e) { return 0; } };
const tsPed = p => (parseFechaCRM(p.fecha)?.getTime() || 0);
// Fecha del pedido tomando "AAAA-MM-DD" sin hora como día local (si no, cae en el día anterior).
function fechaPedLocal(p){ const m = String(p.fecha || '').match(/^(\d{4})-(\d{2})-(\d{2})$/); return m ? new Date(+m[1], m[2] - 1, +m[3]) : parseFechaCRM(p.fecha); }
const tsPedLocal = p => (fechaPedLocal(p)?.getTime() || 0);
// "lun 8 dic 2026" (+ hora si la tiene). Vacío si el pedido no tiene fecha.
function fechaPedTxt(p){
    const d = fechaPedLocal(p); if (!d) return '';
    const dias = ['dom','lun','mar','mié','jue','vie','sáb'];
    const hora = /\d{1,2}:\d{2}/.test(String(p.fecha)) ? ' · ' + String(d.getHours()).padStart(2,'0') + ':' + String(d.getMinutes()).padStart(2,'0') : '';
    return `${dias[d.getDay()]} ${d.getDate()} ${MESES[d.getMonth()]} ${d.getFullYear()}${hora}`;
}
function webNuevos(){ const v = _wVisto(); return pedidos.filter(p => esPedWeb(p) && tsPed(p) > v); }
function marcarWebVistos(){ const m = Math.max(0, ...pedidos.filter(esPedWeb).map(tsPed)); if (m) try { localStorage.setItem('sanou_web_visto', String(m)); } catch (e) {} }
function pintarTabsPed(){
    const t = document.getElementById('pedTabs'); if (t) { t.innerHTML = ''; t.style.display = 'none'; }   // una sola lista
    const add = document.getElementById('pedAdd'); if (add) add.style.display = '';
    const noti = document.getElementById('pedNoti'); if (noti) { noti.style.display = ''; pintarBotonNoti(); }
    setTimeout(marcarWebVistos, 1500);
}
function cambiarTabPed(t){ pedTab = t; if (t === 'web') setTimeout(marcarWebVistos, 1500); pintarTabsPed(); filtrarPedidos(); }
async function renderPedidos(){
    const v = document.getElementById('vista');
    v.innerHTML = `
        <div class="ped-tabs" id="pedTabs" role="tablist"></div>
        <div class="panel-sec-head">
            <div class="panel-buscar"><i class="fas fa-search"></i>
                <input type="text" id="buscarPed" placeholder="Buscar por cliente, detalle…" oninput="filtrarPedidos()"></div>
            <button class="panel-btn-add" id="pedAdd" onclick="abrirFormPedido()"><i class="fas fa-plus"></i> Nuevo pedido</button>
        </div>
        <div class="ped-periodos" id="pedPeriodos" role="group" aria-label="Filtrar pedidos por período"></div>
        <div class="ped-estados" id="pedEstados" role="group" aria-label="Filtrar por estado"></div>
        <div class="ped-entregas" id="pedEntregas" role="group" aria-label="Filtrar por retiro o envío"></div>
        <div class="panel-lista" id="listaPed">${pedidos.length ? '' : skel()}</div>`;
    pintarTabsPed(); pintarPeriodosPed();
    if (pedTab === 'web') setTimeout(marcarWebVistos, 1500);
    if (pedidos.length) filtrarPedidos();              // instantáneo desde caché/memoria
    // Costos + dólar en segundo plano: al llegar, repintar con la ganancia.
    Promise.all([ensureProductosPrecios(), ensureDolar()]).then(()=>{ if(seccionActual==='pedidos' && (_pedidosCargados || pedidos.length)) filtrarPedidos(); });
    try {
        const r = await crm({ action:'list', tab:'Pedidos' });
        if (r&&r.ok&&r.rows){ pedidos = r.rows; cacheSet('pedidos',pedidos); _pedidosCargados=true; }
        if (seccionActual==='pedidos') { pintarTabsPed(); filtrarPedidos(); }
    } catch(e){ if(!pedidos.length) document.getElementById('listaPed').innerHTML = errorCarga('No se pudieron cargar los pedidos. Revisá tu conexión.', 'renderPedidos()'); }
}
// ── Compras web ──
function itemsPedido(p){ try { const a = JSON.parse(p.items || '[]'); return Array.isArray(a) ? a : []; } catch (e) { return []; } }
// Campaña de origen (utm) de un pedido o presupuesto web: "instagram · lista".
function badgeCampania(p){
    const t = [p.utmsource, p.utmcampaign].filter(Boolean).join(' · ');
    return t ? `<span class="pg-badge pg-utm" title="Vino de una campaña (utm_source · utm_campaign)"><i class="fas fa-bullhorn"></i> ${esc(t)}</span> ` : '';
}
// Estado del pago en palabras: «Pagado», «Comprobante recibido», lo que informó Mercado Pago o «Falta pagar».
function pagoEstadoTxt(p){
    if (p.pagoestado === 'Pagado') return 'Pagado';
    if (estPed(p.estado) === 'Cancelado') return '';
    return p.pagomp || p.pagoestado || 'Falta pagar';
}
// El medio de pago y, al lado, el estado del pago en su color (Pagado en verde).
function badgePago(p){
    const e = pagoEstadoTxt(p);
    const cls = e === 'Pagado' ? 'pg-ok' : e === 'Comprobante recibido' ? 'pg-comp' : /proceso/i.test(e) ? 'pg-proc' : /rechaz|^Pagó |Revisar/i.test(e) ? 'pg-revisar' : 'pg-esp';
    const icE = e === 'Pagado' ? 'fa-circle-check' : /proceso/i.test(e) ? 'fa-hourglass-half' : /rechaz/i.test(e) ? 'fa-circle-xmark' : /^Pagó |Revisar/i.test(e) ? 'fa-triangle-exclamation' : e === 'Comprobante recibido' ? 'fa-receipt' : 'fa-clock';
    const ic = p.pago === 'Mercado Pago' ? 'fa-credit-card' : p.pago === 'Efectivo' ? 'fa-money-bill-wave' : p.pago === 'Cargado a mano' ? 'fa-pen' : 'fa-building-columns';
    return `<span class="pg-badge pg-medio"><i class="fas ${ic}"></i> ${esc(p.pago || 'Sin medio de pago')}</span>${e ? `<span class="pg-badge ${cls}"><i class="fas ${icE}"></i> ${esc(e)}</span>` : ''}`;
}
function tarjetaPedidoWeb(p){
    const wa = waPedido(p), nuevo = tsPed(p) > _wVisto();
    const retiro = p.envio !== 'Sí';
    return `<div class="rec-card rec-web${nuevo ? ' rec-nuevo' : ''}" onclick="if(!event.target.closest('select,a,button'))verPedidoWeb('${p.id}')">
        <div class="rec-top">
            <span class="rec-nombre">${nuevo ? '<span class="web-dot" title="Nuevo"></span>' : ''}${esc(p.cliente)||'(sin nombre)'}</span>
            ${badgeEstado(estPed(p.estado))}
        </div>
        <div class="rec-web-pago">${badgeDuplicado(p)}${badgePago(p)}${p.factura ? '<span class="pg-badge pg-fa"><i class="fas fa-file-invoice"></i> Factura A</span>' : ''}${p.pagodet && p.pago === 'Mercado Pago' ? `<span class="pg-det">${esc(p.pagodet.split(' · te queda')[0])}</span>` : ''}</div>
        ${itemsPedidoHTML(p)}
        <div class="rec-meta">
            ${montoVenta(p)?`<span class="rec-monto">${fmtMoney(montoVenta(p))}</span>`:''}
            <span><i class="fas ${retiro ? 'fa-warehouse' : 'fa-truck'}"></i> ${retiro ? 'Retira en el depósito' : esc(p.entrega || 'Envío') + (p.direccion ? ' — ' + esc(p.direccion) : '')}</span>
            ${fechaPedTxt(p)?`<span><i class="far fa-clock"></i> ${fechaPedTxt(p)}</span>`:''}
            ${p.seborra && estPed(p.estado)==='Cancelado' ? `<span title="Los cancelados se borran solos a los 7 días de cancelados"><i class="far fa-trash-can"></i> Se borra solo el ${esc(p.seborra.slice(8,10) + '/' + p.seborra.slice(5,7))}</span>` : ''}
        </div>
        ${botonConfirmarPago(p) ? `<div class="rec-confirmar">${botonConfirmarPago(p)}</div>` : ''}
        ${botonRevisarImporte(p) ? `<div class="rec-confirmar">${botonRevisarImporte(p)}</div>` : ''}
        <div class="rec-acciones">
            <select class="rec-estado ${estPed(p.estado)==='Entregado'?'est-entregado':estPed(p.estado)==='Cancelado'?'est-cancelado':esConsig(p)?'est-consignacion':'est-pendiente'}" onchange="cambiarEstadoRegistro('Pedidos','${p.id}',this.value)">
                ${PEDIDO_ESTADOS.map(e=>`<option value="${e}" ${e===estPed(p.estado)?'selected':''}>${e==='Entregado'?'✓ ':''}${e}</option>`).join('')}
            </select>
            <button class="cli-btn ped-ver" onclick="verPedidoWeb('${p.id}')"><i class="fas fa-eye"></i> Ver todo</button>
            <button class="cli-btn ped-ver ped-datos" onclick="copiarDatosPedido('${p.id}', this)" title="Copiar los datos del cliente"><i class="far fa-copy"></i> Datos</button>
            ${p.comprobante?`<button class="cli-btn" onclick="verComprobante('${p.comprobante}')" title="Ver comprobante"><i class="fas fa-receipt"></i></button>`:''}
            ${wa?`<a class="cli-btn cli-wa" href="${wa}" target="_blank" rel="noopener"><i class="fab fa-whatsapp"></i></a>`:''}
            <button class="cli-btn cli-del" onclick="borrarRegistro('Pedidos','${p.id}')"><i class="fas fa-trash"></i></button>
        </div>
    </div>`;
}
// Datos del cliente de una compra web, listos para pegar en un chat (cada dato en su renglón).
function partesDireccion(d){
    const m = String(d || '').match(/^(.*),\s*([^,]+?)\s*\(CP\s*([^)]+)\)\s*$/);
    return m ? { dir: m[1].trim(), loc: m[2].trim(), cp: m[3].trim() } : { dir: String(d || '').trim(), loc: '', cp: '' };
}
function datosPedidoTxt(p){
    const L = [], add = (k, v) => { if (v) L.push(k + ': ' + v); };
    add('Nombre', p.cliente); add('Celular', p.telefono); add('DNI', p.dni);
    if (p.envio !== 'Sí') L.push('Entrega: retira en el depósito');
    else { const a = partesDireccion(p.direccion); add('Envío', p.entrega || 'Envío'); add('Dirección', a.dir); add('Localidad', a.loc); add('Código postal', a.cp); }
    add('Email', p.email);
    return L.join(String.fromCharCode(10));
}
function copiarDatosPedido(id, btn){
    const p = pedidos.find(x => String(x.id) === String(id)); if (!p) return;
    copiarTexto(datosPedidoTxt(p), btn, btn && btn.classList.contains('ped-datos') ? 'Copiado' : '¡Datos copiados!');
}
// Un dato suelto: se copia tocándolo.
function datoCopiable(k, v, ancho){
    if (!v) return `<span${ancho ? ' class="pw-ancho"' : ''}><b>${k}</b>-</span>`;
    return `<button type="button" class="pw-copia${ancho ? ' pw-ancho' : ''}" data-v="${esc(v)}" onclick="copiarDato(this)" title="Tocá para copiar"><b>${k}</b><span class="pw-copia-v">${esc(v)}</span><i class="far fa-copy"></i></button>`;
}
function copiarDato(el){
    copiarTexto(el.dataset.v, null);
    el.classList.add('copiado'); setTimeout(() => el.classList.remove('copiado'), 1400);
}
function verPedidoWeb(id){
    const p = pedidos.find(x => String(x.id) === String(id)); if (!p) return;
    const its = itemsPedido(p), envio = Number(String(p.enviomonto || '').replace(/[^\d]/g, '')) || 0;
    const retiro = p.envio !== 'Sí';
    const filas = its.length
        ? its.map(i => `<tr><td>${esc(i.n)}${i.r ? ' <span class="prod-badge-sinstock">Reserva · 20 días</span>' : ''}</td><td class="num">${i.q}</td><td class="num">${fmtMoney(i.u)}</td><td class="num"><b>${fmtMoney(i.u * i.q)}</b></td></tr>`).join('')
        : `<tr><td colspan="4">${esc(p.detalle || '')}</td></tr>`;
    const wa = waLink(p.telefono, msgPedido(p));
    document.getElementById('modalTitulo').textContent = 'Compra web';
    document.getElementById('modalBody').innerHTML = `
        <div class="pw-ficha">
            <div class="pw-cab">${badgeDuplicado(p)}${badgePago(p)} ${badgeCampania(p)}${badgeEstado(estPed(p.estado))}<span class="pw-id">Pedido #${esc(String(p.id).slice(-6).toUpperCase())} · ${esc(String(p.fecha||'').slice(0,16))}</span></div>
            ${botonRevisarImporte(p, true) ? `<div class="pw-revisar">${String(p.pagodet || '').includes('⚠️') ? `<p>${esc(p.pagodet)}</p>` : ''}${botonRevisarImporte(p, true)}</div>` : ''}
            ${duplicadosPagoMP(p).length ? `<div class="pw-revisar"><p><b>Pago duplicado:</b> esta compra tiene ${duplicadosPagoMP(p).length + 1} pagos aprobados en Mercado Pago. Fijate si hay que devolver uno.</p>${[p].concat(duplicadosPagoMP(p)).map(x => `<button type="button" class="cli-btn ped-ver" onclick="verPedidoWeb('${x.id}')">#${esc(String(x.id).slice(-6).toUpperCase())} · ${esc(x.mpid ? 'pago ' + x.mpid : '')} · ${fmtMoney(montoVenta(x))} · ${esc(String(x.fecha||'').slice(0,16))}</button>`).join(' ')}</div>` : ''}
            <h4><i class="fas fa-box"></i> Productos</h4>
            <table class="pw-tabla"><thead><tr><th>Producto</th><th class="num">Cant.</th><th class="num">Precio</th><th class="num">Subtotal</th></tr></thead><tbody>${filas}</tbody>
            <tfoot>${envio ? `<tr><td colspan="3">Envío</td><td class="num">${fmtMoney(envio)}</td></tr>` : ''}<tr class="pw-total"><td colspan="3">Total ${p.pago === 'Transferencia' ? '(precio transferencia)' : ''}</td><td class="num">${fmtMoney(montoVenta(p))}</td></tr></tfoot></table>
            <button type="button" class="panel-btn-add pw-copiar-todo" onclick="copiarDatosPedido('${p.id}', this)"><i class="far fa-copy"></i> Copiar todos los datos</button>
            <p class="pw-copia-ayuda">O tocá un dato para copiar solo ese.</p>
            <h4><i class="fas fa-user"></i> Comprador</h4>
            <div class="pw-datos">
                ${datoCopiable('Nombre', p.cliente)}
                ${datoCopiable('Celular', p.telefono)}
                ${datoCopiable('Email', p.email)}
                ${p.dni ? datoCopiable('DNI', p.dni) : ''}
            </div>
            <h4><i class="fas ${retiro ? 'fa-warehouse' : 'fa-truck'}"></i> Entrega</h4>
            <div class="pw-datos">
                ${retiro ? `<span class="pw-ancho"><b>Retira en el depósito</b>Marcelo Gamboa 6306, Versalles — coordinar día y horario por WhatsApp.</span>`
                         : (() => { const a = partesDireccion(p.direccion); return `<span class="pw-ancho"><b>${esc(p.entrega || 'Envío')}</b></span>
                            ${datoCopiable('Dirección', a.dir, true)}
                            ${a.loc ? datoCopiable('Localidad', a.loc) : ''}
                            ${a.cp ? datoCopiable('Código postal', a.cp) : ''}`; })() + `
                            <span><b>Envío</b>${envio ? fmtMoney(envio) + (p.enviocobrado === 'Sí' ? ' (cobrado)' : '') : 'A coordinar'}</span>`}
            </div>
            <h4><i class="fas fa-file-invoice"></i> Facturación</h4>
            <div class="pw-datos">${p.factura ? `<span class="pw-ancho pw-fa"><b>Pidió factura A</b>${esc(p.factura.replace(/^Factura A · /, ''))}</span>` : `<span class="pw-ancho"><b>Factura</b>Consumidor final</span>`}</div>
            ${p.pago === 'Transferencia' ? `<h4><i class="fas fa-receipt"></i> Comprobante de transferencia</h4>
            ${p.comprobante ? `<div class="pw-comp-mini" data-comp="${esc(p.comprobante)}">${skel('chico')}</div>` : `<div class="pw-nota pw-sin-comp"><i class="fas fa-hourglass-half"></i> Todavía no subió el comprobante.</div>`}
            <div class="pw-confirmar">${botonConfirmarPago(p, true)}</div>` : (botonConfirmarPago(p, true) ? `<div class="pw-confirmar">${botonConfirmarPago(p, true)}</div>` : '')}
            <h4><i class="fas fa-compass"></i> Cómo nos conoció</h4>
            <div class="pw-datos"><span class="pw-ancho"><b>${p.conocio ? esc(partesConocio(p.conocio).canal) : 'Sin dato'}</b>${p.conocio ? (partesConocio(p.conocio).det ? esc(partesConocio(p.conocio).det) : 'Respondido en su primera compra') : 'Ya había comprado antes de que la web hiciera la pregunta, o no se cargó.'}</span></div>
            <h4><i class="fas fa-wallet"></i> Pago</h4>
            <div class="pw-datos">
                <span><b>Medio</b>${esc(p.pago || '-')}</span>
                <span><b>Estado</b>${esc(pagoEstadoTxt(p) || '-')}</span>
                ${p.pagodet ? `<span class="pw-ancho"><b>Detalle</b>${esc(p.pagodet)}</span>` : ''}
                ${p.mpid ? `<span><b>Operación MP</b>#${esc(p.mpid)}</span>` : ''}
            </div>
            <div class="pw-acciones">
                ${p.comprobante ? `<button class="panel-btn-add" onclick="verComprobante('${p.comprobante}')"><i class="fas fa-expand"></i> Ver comprobante en grande</button>` : ''}
                ${wa ? `<a class="panel-btn-add pw-wa" href="${wa}" target="_blank" rel="noopener"><i class="fab fa-whatsapp"></i> Escribirle</a>` : ''}
            </div>
        </div>`;
    abrirModal();
    cargarComprobantesMini(document.getElementById('modalBody'));
}
// Comprobantes: se bajan una vez y quedan en memoria mientras el CRM está abierto.
const _comps = new Map();
async function bajarComprobante(fileId){
    if (_comps.has(fileId)) return _comps.get(fileId);
    const r = await crm({ action: 'comprobante_ver', tab: 'Pedidos', id: fileId });
    if (!r || !r.ok) throw new Error((r && r.error) || 'error');
    const bin = atob(r.data), u8 = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i++) u8[i] = bin.charCodeAt(i);
    const c = { url: URL.createObjectURL(new Blob([u8], { type: r.mime })), mime: r.mime, nombre: r.nombre };
    _comps.set(fileId, c); return c;
}
// Muestra la foto (o el PDF) del comprobante dentro de cada [data-comp] del contenedor.
function cargarComprobantesMini(cont){
    if (!cont) return;
    cont.querySelectorAll('[data-comp]').forEach(async el => {
        const id = el.dataset.comp;
        try {
            const c = await bajarComprobante(id);
            el.innerHTML = /^image\//.test(c.mime)
                ? `<img src="${c.url}" alt="Comprobante de transferencia" onclick="verComprobante('${id}')">`
                : `<iframe src="${c.url}" title="Comprobante"></iframe><button class="panel-btn-add" onclick="verComprobante('${id}')"><i class="fas fa-expand"></i> Abrir PDF</button>`;
        } catch (e) { el.innerHTML = `<button class="panel-btn-add" onclick="verComprobante('${id}')"><i class="fas fa-receipt"></i> Ver comprobante</button>`; }
    });
}
// Confirmar (o deshacer) el pago de una compra web por transferencia: lo decidís vos al ver el comprobante.
// Referencia de la compra en Mercado Pago (va en las notas: mp|{"ref":"..."}).
function refPagoMP(p){
    const m = String(p.notas || '').match(/^mp\|(\{.*?\})/);
    if (!m) return '';
    try { return String(JSON.parse(m[1]).ref || ''); } catch (e) { return ''; }
}
// Pagos duplicados: dos pagos de Mercado Pago con la misma referencia de compra
// (el cliente pagó dos veces la misma compra). Los rechazados y devueltos no cuentan.
function duplicadosPagoMP(p){
    const ref = refPagoMP(p);
    if (!ref || p.pago !== 'Mercado Pago') return [];
    const vale = x => !/Rechazado|Devuelto/.test(x.pagoestado || '');
    if (!vale(p)) return [];
    return pedidos.filter(x => x !== p && x.pago === 'Mercado Pago' && vale(x) && refPagoMP(x) === ref);
}
function badgeDuplicado(p){
    const d = duplicadosPagoMP(p);
    return d.length ? `<span class="pg-badge pg-revisar" title="Hay ${d.length + 1} pagos de Mercado Pago para la misma compra: revisá si hay que devolver uno"><i class="fas fa-clone"></i> Pago duplicado</span> ` : '';
}
// "Revisar importe": Mercado Pago cobró otro importe o hubo un reintegro parcial. Lo revisás vos y lo das por pagado.
function botonRevisarImporte(p, grande){
    if (p.pago !== 'Mercado Pago' || p.pagoestado !== 'Revisar importe') return '';
    const cls = grande ? 'panel-btn-add' : 'cli-btn';
    return `<button class="${cls} ped-confirmar" onclick="darImporteRevisado('${p.id}')" title="Ya revisaste el importe en Mercado Pago"><i class="fas fa-check-double"></i> Importe revisado: dar por pagado</button>`;
}
async function darImporteRevisado(id){
    const p = pedidos.find(x => String(x.id) === String(id)); if (!p) return;
    const det = String(p.pagodet || '').split('⚠️').slice(1).map(t => '⚠️' + t.trim()).join('\n');
    if (!await confirmar(`${det ? det + '\n\n' : ''}¿Ya revisaste el pago en Mercado Pago y el importe está bien? El pedido va a quedar como "Pagado".`, 'Sí, dar por pagado')) return;
    try { await guardarPagoEstado(id, 'Pagado'); } catch (e) { alert('No se pudo guardar. Reintentá.'); }
}
function botonConfirmarPago(p, grande){
    // Transferencia: como siempre (confirmar / deshacer). El resto (Mercado Pago, efectivo, cargado a mano): todo pedido
    // pendiente que todavía no está pago muestra «Confirmar pago».
    if (p.pago !== 'Transferencia' && (p.pagoestado === 'Pagado' || estPed(p.estado) !== 'Pendiente')) return '';
    const cls = grande ? 'panel-btn-add' : 'cli-btn';
    return p.pagoestado === 'Pagado'
        ? `<button class="${cls} ped-confirmado" onclick="desconfirmarPago('${p.id}')" title="Tocá para deshacer"><i class="fas fa-circle-check"></i> Pago confirmado</button>`
        : `<button class="${cls} ped-confirmar" onclick="marcarPagoRecibido('${p.id}')"><i class="fas fa-check"></i> Confirmar pago</button>`;
}
async function guardarPagoEstado(id, estado){
    await crmW({ action: 'update', tab: 'Pedidos', id, pagoestado: estado });
    const p = pedidos.find(x => String(x.id) === String(id)); if (p) p.pagoestado = estado;
    cacheSet('pedidos', pedidos);
    if (seccionActual === 'pedidos') filtrarPedidos();
    if (document.getElementById('modalForm').classList.contains('active') && document.getElementById('modalTitulo').textContent === 'Compra web') verPedidoWeb(id);
}
async function marcarPagoRecibido(id){
    const p = pedidos.find(x => String(x.id) === String(id));
    const txt = p && !p.comprobante ? 'Todavía no subió el comprobante. ¿Confirmás igual que la transferencia ya está acreditada?' : '¿Confirmás que la transferencia ya está acreditada en tu cuenta?';
    if (!await confirmar(txt, 'Sí, confirmar pago')) return;
    try { await guardarPagoEstado(id, 'Pagado'); } catch (e) { alert('No se pudo guardar. Reintentá.'); }
}
async function desconfirmarPago(id){
    if (!await confirmar('¿Volver el pago a "sin confirmar"?', 'Sí, deshacer')) return;
    const p = pedidos.find(x => String(x.id) === String(id));
    try { await guardarPagoEstado(id, p && p.comprobante ? 'Comprobante recibido' : 'Esperando transferencia'); } catch (e) { alert('No se pudo guardar. Reintentá.'); }
}
async function verComprobante(fileId){
    document.getElementById('modalTitulo').textContent = 'Comprobante';
    document.getElementById('modalBody').innerHTML = `<div class="pw-comp">${skel('chico')}</div>`;
    abrirModal();
    try {
        const c = await bajarComprobante(fileId), url = c.url;
        const cuerpo = /^image\//.test(c.mime) ? `<img src="${url}" alt="Comprobante de transferencia">` : `<iframe src="${url}" title="Comprobante"></iframe>`;
        document.getElementById('modalBody').innerHTML = `<div class="pw-comp">${cuerpo}<a class="panel-btn-add" href="${url}" download="${esc(c.nombre)}"><i class="fas fa-download"></i> Descargar</a></div>`;
    } catch (e) { document.getElementById('modalBody').innerHTML = errorCarga('No se pudo abrir el comprobante.', `verComprobante('${fileId}')`); }
}

// ── Notificaciones push (CRM instalado como app) ──
function pushSoportado(){ return 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window; }
async function pushActivo(){
    if (!pushSoportado() || Notification.permission !== 'granted') return false;
    try { const reg = await navigator.serviceWorker.ready; return !!(await reg.pushManager.getSubscription()); } catch (e) { return false; }
}
async function pintarBotonNoti(){
    const b = document.getElementById('pedNoti'); if (!b) return;
    const on = await pushActivo();
    b.classList.toggle('on', on);
    // Campanita arriba (pedido de Nicolás 23/12): llena = activadas; vacía = tocá para activar
    b.innerHTML = on ? '<i class="fas fa-bell"></i>' : '<i class="far fa-bell"></i><span class="noti-punto"></span>';
    b.title = on ? 'Notificaciones activadas' : 'Activar notificaciones de pedidos nuevos';
    b.setAttribute('aria-label', b.title);
}
// La app guarda SOLO un permiso de "leer avisos" (no la clave del CRM) para mostrar el texto de la notificación.
async function guardarAuthParaAvisos(pt){
    try {
        if (!('caches' in window)) return;
        if (!pt) {
            const sub = await (await navigator.serviceWorker.ready).pushManager.getSubscription(); if (!sub) return;
            const r = await crm({ action: 'push_token', tab: 'Pedidos', endpoint: sub.endpoint }); pt = r && r.ok && r.pt;
        }
        const c = await caches.open('sanou-push');
        await c.delete('/__push_auth');   // por las dudas: nunca guardar la clave del CRM acá
        if (pt) await c.put('/__push_pt', new Response(pt));
    } catch (e) {}
}
// Al cerrar sesión: este dispositivo deja de recibir avisos y su permiso queda revocado.
async function bajaAvisos(){
    try {
        if (!pushSoportado()) return;
        const sub = await (await navigator.serviceWorker.ready).pushManager.getSubscription();
        if (sub) { try { await crm({ action: 'push_baja', tab: 'Pedidos', endpoint: sub.endpoint }); } catch (e) {} await sub.unsubscribe(); }
    } catch (e) {}
}
function claveB64(b64){ const s = (b64 + '='.repeat((4 - b64.length % 4) % 4)).replace(/-/g, '+').replace(/_/g, '/'); const r = atob(s); return Uint8Array.from(r, c => c.charCodeAt(0)); }
async function activarNotificaciones(){
    if (!pushSoportado()) {
        const ios = /iphone|ipad|ipod/i.test(navigator.userAgent);
        alert(ios ? 'En iPhone: abrí el CRM desde el ícono de la pantalla de inicio (Compartir → Agregar a inicio) y activalas desde ahí.' : 'Este navegador no permite notificaciones. Usá Chrome o el CRM instalado como app.');
        return;
    }
    if (await pushActivo()) {
        if (await confirmar('Las notificaciones ya están activadas en este dispositivo. ¿Mandar un aviso de prueba?', 'Probar')) {
            await guardarAuthParaAvisos(); try { await crmW({ action: 'push_probar', tab: 'Pedidos' }); } catch (e) { alert('No se pudo mandar la prueba.'); }
        }
        return;
    }
    const b = document.getElementById('pedNoti'); if (b) { b.disabled = true; b.innerHTML = '<i class="fas fa-circle-notch fa-spin"></i>'; }
    try {
        const perm = await Notification.requestPermission();
        if (perm !== 'granted') throw new Error('Tenés que permitir las notificaciones (lo podés cambiar en los ajustes del navegador).');
        const reg = await navigator.serviceWorker.ready;
        const k = await crmW({ action: 'push_clave', tab: 'Pedidos' });
        const sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: claveB64(k.pub) });
        const disp = /android/i.test(navigator.userAgent) ? 'Android' : /iphone|ipad/i.test(navigator.userAgent) ? 'iPhone' : 'Computadora';
        const alta = await crmW({ action: 'push_suscribir', tab: 'Pedidos', endpoint: sub.endpoint, nombre: disp });
        await guardarAuthParaAvisos(alta.pt);
        await crmW({ action: 'push_probar', tab: 'Pedidos' });
    } catch (e) { alert(e.message || 'No se pudieron activar las notificaciones.'); }
    if (b) b.disabled = false;
    pintarBotonNoti();
}

// Mensaje de WhatsApp según el estado del pedido.
function msgPedido(p){
    const nom = p.cliente ? ' ' + String(p.cliente).split(' ')[0] : '';
    if (estPed(p.estado) === 'Entregado')
        return `¡Hola${nom}! Gracias por tu compra en Virtual Shop Baires. Cualquier cosa que necesites, quedo a disposición.`;
    return `¡Hola${nom}! Te escribo de Virtual Shop Baires por tu pedido${p.detalle?': '+p.detalle:''}. ¡Ya lo estamos preparando!`;
}
function filtrarPedidos(){
    const q=(document.getElementById('buscarPed').value||'').toLowerCase().trim();
    const desde = inicioPeriodo(pedPeriodo);
    // Fechas "AAAA-MM-DD" sin hora: se toman como día local (no UTC), si no un pedido de hoy cae en ayer.
    const tsLocal = tsPedLocal;
    const enFecha = pedidos.filter(p => (!desde || tsLocal(p) >= desde.getTime()));   // una sola lista: web y cargados a mano juntos
    // Estado: de entrada solo lo pendiente; con algo escrito en el buscador se busca en todos
    pintarEstadosPed(enFecha);
    const porFecha = q ? enFecha : enFecha.filter(p => coincideEstadoPed(p, pedEstado));
    pintarEntregasPed(porFecha);
    const base = porFecha.filter(p => pedEntrega === 'todos' || (pedEntrega === 'enviar' ? esEnvioPed(p) : !esEnvioPed(p)));
    pintarPedidos(!q?base:base.filter(p=>coincideBusq(p.cliente+' '+p.detalle+' '+p.telefono+' '+p.estado+' '+p.id+' '+(p.email||'')+' '+(p.dni||'')+' '+(p.direccion||''), q)));
}
let pedEstado = 'pend';
const PED_ESTADOS_FIL = [['pend', 'fa-hourglass-half', 'Pendientes'], ['entregado', 'fa-circle-check', 'Entregados'], ['cancelado', 'fa-ban', 'Cancelados'], ['todos', 'fa-list', 'Todos']];
function coincideEstadoPed(p, k){ const e = estPed(p.estado); return k === 'todos' || (k === 'pend' ? e !== 'Entregado' && e !== 'Cancelado' : k === 'entregado' ? e === 'Entregado' : e === 'Cancelado'); }
function pintarEstadosPed(lista){
    const c = document.getElementById('pedEstados'); if (!c) return;
    c.innerHTML = PED_ESTADOS_FIL.map(([k, ic, t]) => `<button type="button" class="ped-est${pedEstado === k ? ' on' : ''} ped-est-${k}" aria-pressed="${pedEstado === k}" onclick="pedEstado='${k}';filtrarPedidos()"><i class="fas ${ic}"></i> ${t} <span>${lista.filter(p => coincideEstadoPed(p, k)).length}</span></button>`).join('');
}
function esEntregadoPed(p){ return estPed(p.estado) === 'Entregado'; }
// Orden: primero lo que falta resolver (pendientes), después cancelados y al final entregados; dentro de cada grupo, el más nuevo arriba
function rangoPed(p){ const e = estPed(p.estado); return e === 'Entregado' ? 3 : e === 'Cancelado' ? 2 : e === 'Pendiente' ? 0 : 1; }
function pintarPedidos(lista){
    const cont=document.getElementById('listaPed'); if(!cont) return;
    if(!lista.length){ const qP=(document.getElementById('buscarPed')||{}).value; cont.innerHTML = qP ? vacio('fa-magnifying-glass','Sin resultados','Probá con otro cliente, producto o estado.') : pedPeriodo!=='todos' ? vacio('fa-calendar-day','No hay pedidos en este período','Elegí otro período o tocá "Todos".') : pedTab==='web' ? vacio('fa-globe','Todavía no hay compras web','Cuando alguien compre en virtualshopbaires.com.ar (Mercado Pago o transferencia) aparece acá con todos los datos.') : vacio('fa-cart-shopping','Todavía no hay pedidos','Cargá un pedido para seguir la entrega, el cobro y la ganancia.','<i class="fas fa-plus"></i> Nuevo pedido','abrirFormPedido()'); return; }
    // Siempre por fecha: el más reciente arriba (pedido de Nicolás 09/12). Mismo día sin hora: el cargado último primero.
    const idN = p => { const n = parseInt(String(p.id || '').replace(/\D/g, ''), 10); return isNaN(n) ? 0 : n; };
    lista = [...lista].sort((a,b) => (rangoPed(a) - rangoPed(b)) || (tsPedLocal(b) - tsPedLocal(a)) || (idN(b) - idN(a)));
    cont.innerHTML = lista.map(p=>{
        if (esPedWeb(p)) return tarjetaPedidoWeb(p);
        const wa = waPedido(p);
        const g = gananciaPedido(p);
        return `<div class="rec-card">
            <div class="rec-top">
                <span class="rec-nombre">${esc(p.cliente)||'(sin cliente)'}</span>
                ${badgeEstado(estPed(p.estado))}
            </div>
            ${itemsPedidoHTML(p)}
            ${fechaPedTxt(p)?`<div class="rec-fecha"><i class="far fa-calendar"></i> ${fechaPedTxt(p)}</div>`:''}
            <div class="rec-meta">
                ${montoTxt(p.monto)?`<span class="rec-monto">${montoTxt(p.monto)}</span>`:''}
                ${g.medible&&g.costo>0?`<span class="rec-gan ${g.ganancia>=0?'gan-pos':'gan-neg'}"><i class="fas fa-arrow-trend-up"></i> ${fmtMoney(g.ganancia)} · ${g.pct}%</span>`:''}
                ${p.envio==='Sí'?`<span><i class="fas fa-truck"></i> Envío${p.enviocobrado==='Sí'?(montoTxt(p.enviomonto)?' '+montoTxt(p.enviomonto):' cobrado'):' sin cobrar'}</span>`:''}
                ${p.telefono?`<span><i class="fas fa-phone"></i> ${esc(p.telefono)}</span>`:''}
                ${p.conocio?`<span title="Cómo nos conoció"><i class="fas fa-compass"></i> ${esc(p.conocio)}</span>`:''}
            </div>
            <div class="rec-acciones">
                <select class="rec-estado ${estPed(p.estado)==='Entregado'?'est-entregado':estPed(p.estado)==='Cancelado'?'est-cancelado':esConsig(p)?'est-consignacion':'est-pendiente'}" onchange="cambiarEstadoRegistro('Pedidos','${p.id}',this.value)">
                    ${PEDIDO_ESTADOS.map(e=>`<option value="${e}" ${e===estPed(p.estado)?'selected':''}>${e==='Entregado'?'✓ ':''}${e}</option>`).join('')}
                </select>
                ${wa?`<a class="cli-btn cli-wa" href="${wa}" target="_blank" rel="noopener"><i class="fab fa-whatsapp"></i></a>`:''}
                <button class="cli-btn" onclick="abrirFormPedido('${p.id}')"><i class="fas fa-pen"></i></button>
                <button class="cli-btn cli-del" onclick="borrarRegistro('Pedidos','${p.id}')"><i class="fas fa-trash"></i></button>
            </div>
        </div>`;
    }).join('');
}
// ── Catálogo (fotos + categorías) y precios ──
function catProds(){ return window.SANOU_PRODUCTOS || []; }
function catNombres(){ return window.SANOU_CAT_NAMES || {}; }
let _preciosCargados = false;
async function ensureProductosPrecios(force){
    if(_preciosCargados && !force) return;
    try{ const r=await crm({action:'productos_list',tab:'Clientes'}); if(r&&r.ok&&r.rows){ productos=r.rows; cacheSet('productos',productos);} _preciosCargados=true; }catch(e){}
}
// Traduce el nombre del catálogo al nombre exacto de la planilla (sheetName) si difieren.
function sheetKeyDe(nombre){ const n=norm(nombre); const cat=(window.SANOU_PRODUCTOS||[]).find(p=>norm(p.name)===n); return cat&&cat.sheetName?norm(cat.sheetName):n; }
function filaProd(nombre){ const k=sheetKeyDe(nombre); return (productos||[]).find(x=>norm(x.nombre)===k); }
// Precio de venta: usa el Precio normal; si está en 0/vacío, cae al Precio ML.
function precioDe(nombre){ const p=filaProd(nombre); if(!p) return 0; return numAR(p.precio) || numAR(p.ml); }
function costoUsdDe(nombre){ const p=filaProd(nombre); return p?(usdAR(p.costousd)||0):0; }
// Stock de un producto según la planilla: true / false, o null si no está en la planilla (no lo marcamos).
function stockDe(nombre){ const p=filaProd(nombre); return p ? !!p.stock : null; }
// Ganancia de un pedido: venta − costo (costo USD × dólar × cantidad). medible=false si falta algún costo.
// Costo de hoy (costo USD × dólar actual) de los productos de un pedido.
function costoHoyPedido(p){
    const dv = dolarValor();
    const items = parseDetalle(p.detalle);
    let costo = 0, medible = items.length > 0 && dv > 0;
    items.forEach(it => { const cu = costoUsdDe(it.nombre); if (!cu) medible = false; costo += cu * dv * (it.cantidad || 1); });
    return { costo: Math.round(costo), medible };
}
// Congela el costo de los pedidos que todavía no lo tienen (una vez por sesión, en segundo plano).
// Así la ganancia de cada venta queda con el costo y el dólar de ese momento (pedido de Nicolás 10/12/2026).
let _congelando = false;
async function congelarCostos(){
    if (_congelando || !dolarValor() || !(productos || []).length) return; _congelando = true;
    for (const p of pedidos.slice()) {
        if (numAR(p.costo) > 0 || String(p.id || '').startsWith('tmp')) continue;
        const c = costoHoyPedido(p); if (!c.medible || !c.costo) continue;
        try { await crmW({ action:'update', tab:'Pedidos', id:p.id, costo:String(c.costo) }); p.costo = String(c.costo); } catch(e){ break; }
    }
    cacheSet('pedidos', pedidos);
}
function gananciaPedido(p){
    const congelado = numAR(p.costo);
    const hoy = congelado > 0 ? null : costoHoyPedido(p);
    const costo = congelado > 0 ? congelado : hoy.costo, medible = congelado > 0 ? true : hoy.medible;
    const venta = numAR(p.monto);   // solo productos: el envío cobrado se le paga al transporte, no es ganancia
    // Comisión real de Mercado Pago: lo cobrado (productos + envío) menos lo que te queda neto (dato del pago).
    const neto = String(p.pagodet || '').match(/te queda \$([\d.]+)/);
    const comision = (p.pago === 'Mercado Pago' && neto) ? Math.max(0, montoVenta(p) - numAR(neto[1])) : 0;
    const gan = venta - costo - comision;
    return { costo, ganancia: gan, pct: venta > 0 ? Math.round(gan / venta * 100) : 0, medible, venta };
}
// Fotos actuales de cada producto (fotos.json, igual que la tienda): así se ven las recién cambiadas.
let _fotosActuales = null;
function fotosActuales(){
    if (!_fotosActuales) _fotosActuales = fetch('fotos.json?_=' + Date.now(), { cache: 'no-store' })
        .then(r => r.ok ? r.json() : {})
        .then(man => {
            let cambio = false;
            (window.SANOU_PRODUCTOS || []).forEach(p => {
                const l = man[(p.catFolder || p.category) + '/' + (p.folder || p.name)];
                if (Array.isArray(l) && l.length && JSON.stringify(l) !== JSON.stringify(p.imgs)) { p.imgs = l; cambio = true; }
            });
            return cambio;
        })
        .catch(() => false);
    return _fotosActuales;
}
function getImgsPanel(p){
    if(!p||!p.imgs||p.imgs===0) return [];
    const cf=p.catFolder||p.category, fo=p.folder||p.name;
    if(Array.isArray(p.imgs)) return p.imgs.map(f=>/^https?:/.test(f)?f:`productos/${cf}/${fo}/${f}`);
    const ext=p.ext||'jpg';
    return Array.from({length:p.imgs},(_,i)=>`productos/${cf}/${fo}/${i+1}.${ext}`);
}
// Miniatura: primero el PNG sin fondo (recortes/<folder>.png); si no hay, la 1.ª foto; si tampoco, el ícono.
// Foto grande del producto en la lista: sin recuadro blanco (relleno con la misma foto desenfocada)
// y se abre en grande al tocarla (sin abrir/cerrar la ficha).
function fotoProdHead(cp, nombre){
    const u = cp ? getImgsPanel(cp)[0] : '';
    if (!u) return '<span class="prod-head-foto prod-head-foto-vacia"><i class="fas fa-box"></i></span>';
    const ver = `event.stopPropagation();verFotosProducto(${JSON.stringify(cp.id)})`;
    return `<span class="prod-head-foto" role="button" tabindex="0" aria-label="Ver fotos de ${esc(nombre)}" style="--f:url(&quot;${esc(u)}&quot;)"
        onclick='${ver}' onkeydown='if(event.key==="Enter"||event.key===" "){event.preventDefault();${ver}}'>
        <img src="${esc(u)}" class="prod-head-img" alt="" loading="lazy" decoding="async"><i class="fas fa-expand prod-head-zoom" aria-hidden="true"></i></span>`;
}
function imgTag(p, cls){
    const im=getImgsPanel(p);
    const rec='recortes/'+encodeURIComponent(p.folder||p.name)+'.png';
    return `<img src="${rec}" class="${cls}" loading="lazy" data-sig="${esc(im[0]||'')}" data-icon="${esc(p.icon||'fa-box')}" onerror="imgSig(this)">`;
}
function imgSig(el){
    const s=el.getAttribute('data-sig');
    if(s){ el.removeAttribute('data-sig'); el.src=s; return; }
    // sin recorte ni foto: ícono (armado con nodos, sin HTML de texto)
    el.onerror=null;
    const d=document.createElement('div'); d.className=el.className+' pk-ic';
    const i=document.createElement('i'); i.className='fas '+(el.getAttribute('data-icon')||'fa-box'); d.appendChild(i);
    el.replaceWith(d);
}

// ── Selector de productos (con categorías y fotos) ──
let pedidoItems = [];   // {nombre, cantidad}
let pickerCat = 'all';

function abrirPicker(){
    ensureProductosPrecios().then(()=>{
        pickerCat='all'; _pkCatsAbiertas=false;
        renderPickerCats();
        renderPicker();
        document.getElementById('pickerOverlay').classList.add('active');
        document.getElementById('pickerModal').classList.add('active');
    });
}
function cerrarPicker(){
    document.getElementById('pickerOverlay').classList.remove('active');
    document.getElementById('pickerModal').classList.remove('active');
}
function renderPickerCats(){
    const cats=catNombres();
    const chips=['all', ...Object.keys(cats).filter(k=>catProds().some(p=>p.category===k))];
    // Mismo menú que en Productos: un botón con la categoría actual que despliega todas juntas.
    const cont = document.getElementById('pickerCats');
    cont.classList.add('cats-plegables'); cont.classList.toggle('abiertas', _pkCatsAbiertas);
    cont.innerHTML = `<button type="button" class="cats-toggle" aria-expanded="${_pkCatsAbiertas}" onclick="togglePickerCats()">
            <i class="fas fa-layer-group"></i><span>${pickerCat==='all'?'Todas las categorías':esc(cats[pickerCat]||pickerCat)}</span><i class="fas fa-chevron-down cats-chev"></i></button>
        <div class="cats-grid">${chips.map(k=>
            `<button type="button" class="pk-cat${k===pickerCat?' active':''}" onclick="pickerCategoria('${k}')">${k==='all'?'Todas':esc(cats[k]||k)}</button>`).join('')}</div>`;
}
let _pkCatsAbiertas = false;
function togglePickerCats(){ _pkCatsAbiertas = !_pkCatsAbiertas; renderPickerCats(); }
function pickerCategoria(k){ pickerCat=k; _pkCatsAbiertas=false; renderPickerCats(); renderPicker(); }
function renderPicker(){
    const q=(document.getElementById('pickerBuscar').value||'').toLowerCase().trim();
    let lista=catProds();
    if(pickerCat!=='all') lista=lista.filter(p=>p.category===pickerCat);
    if(q) lista=lista.filter(p=>p.name.toLowerCase().includes(q));
    document.getElementById('pickerBody').innerHTML = lista.map(p=>{
        const gi=catProds().indexOf(p), pr=precioDe(p.name);
        const enPed=pedidoItems.find(x=>norm(x.nombre)===norm(p.name));
        const sinStock = stockDe(p.name) === false;
        return `<div class="pk-card${sinStock?' pk-card-sinstock':''}" onclick="agregarAlPedido(${gi})">
            <div class="pk-img-wrap">${imgTag(p,'pk-img')}${sinStock?'<span class="pk-sinstock">Reserva 20 días</span>':''}</div>
            <div class="pk-info"><div class="pk-nombre">${esc(p.name)}</div><div class="pk-precio">${pr?fmtMoney(pr):'consultar'}</div></div>
            ${enPed?`<span class="pk-qty">${enPed.cantidad}</span>`:`<span class="pk-add"><i class="fas fa-plus"></i></span>`}
        </div>`;
    }).join('') || '<div class="panel-vacio-chico">Sin productos.</div>';
}
function agregarAlPedido(gi){
    const p=catProds()[gi]; if(!p) return;
    const it=pedidoItems.find(x=>norm(x.nombre)===norm(p.name));
    if(it) it.cantidad++; else pedidoItems.push({nombre:p.name, cantidad:1});
    renderPicker(); renderPedidoItems();
}
function cambiarCantItem(i,d){ if(!pedidoItems[i])return; pedidoItems[i].cantidad=Math.max(1,pedidoItems[i].cantidad+d); renderPedidoItems(); renderPicker(); }
function quitarItemPedido(i){ pedidoItems.splice(i,1); renderPedidoItems(); renderPicker(); }
function renderPedidoItems(){
    const cont=document.getElementById('pdItems'); if(!cont) return;
    if(!pedidoItems.length){ cont.innerHTML='<div class="pd-items-vacio">Sin productos. Tocá "Agregar productos".</div>'; }
    else cont.innerHTML = pedidoItems.map((it,i)=>{
        const pr=precioDe(it.nombre);
        return `<div class="pd-item">
            <span class="pd-item-nom">${esc(it.nombre)}</span>
            <div class="pd-item-qty">
                <button type="button" onclick="cambiarCantItem(${i},-1)">−</button>
                <span>${it.cantidad}</span>
                <button type="button" onclick="cambiarCantItem(${i},1)">+</button>
            </div>
            <span class="pd-item-sub">${pr?fmtMoney(pr*it.cantidad):'-'}</span>
            <button type="button" class="pd-item-del" onclick="quitarItemPedido(${i})">×</button>
        </div>`;
    }).join('');
    const monto = pedidoItems.reduce((s,it)=>s+precioDe(it.nombre)*it.cantidad,0);
    const mEl=document.getElementById('pdMontoTxt'); if(mEl) mEl.textContent = fmtMoney(monto);
    // Autocompletar el "Total a cobrar" con el subtotal mientras no lo hayan editado a mano.
    const tot=document.getElementById('pdMontoInput');
    if(tot && !pedidoMontoManual) tot.value = monto ? montoTxt(monto) : '';
    // Editando un pedido con total guardado: si cambian los productos, el total se mueve por la diferencia (conserva el descuento).
    else if(tot && pedidoBase && monto !== pedidoBase.sub) tot.value = montoTxt(Math.max(0, pedidoBase.monto + monto - pedidoBase.sub));
    actualizarDescuento();
}
let pedidoMontoManual = false;
let pedidoBase = null;   // {monto, sub}: total guardado y subtotal de los productos al abrir (auditoría 10/12)
let pedidoCid = '';      // id fijo del alta: un reintento no duplica el pedido
let pedidoDesdeCot = null;   // cotización que se está pasando a pedido (se borra al guardar)
function montoEditadoManual(){
    pedidoMontoManual = true; pedidoBase = null;   // lo escribieron a mano: manda lo que pusieron
    const inp=document.getElementById('pdMontoInput'); if(!inp) return;
    const dig=inp.value.replace(/[^\d]/g,'');
    inp.value = dig ? montoTxt(dig) : '';
    actualizarDescuento();
}
// Muestra el descuento total ($ y %) y cuánto menos por producto (proporcional).
function actualizarDescuento(){
    const cont=document.getElementById('pdDescuento'); if(!cont) return;
    const subtotal = pedidoItems.reduce((s,it)=>s+precioDe(it.nombre)*it.cantidad,0);
    const inp=document.getElementById('pdMontoInput');
    const total = inp ? (parseInt(inp.value.replace(/[^\d]/g,''),10)||0) : 0;
    if(!subtotal || !total || total>=subtotal){ cont.innerHTML=''; return; }
    const desc = subtotal - total;
    const factor = desc/subtotal;
    const pct = (factor*100).toFixed(1).replace('.',',');
    const filas = pedidoItems.filter(it=>precioDe(it.nombre)).map(it=>{
        const line = precioDe(it.nombre)*it.cantidad;
        const d = Math.round(line*factor);
        return `<div class="pd-desc-fila"><span>${esc(it.nombre)}</span><b>−${fmtMoney(d)}</b></div>`;
    }).join('');
    cont.innerHTML = `
        <div class="pd-desc-top"><i class="fas fa-tag"></i> Descuento <b>−${fmtMoney(desc)}</b> <span>· ${pct}%</span></div>
        <div class="pd-desc-list">${filas}</div>`;
}
function parseDetalle(det){
    if(!det) return [];
    // Separa por comas que NO estén entre paréntesis: "1x Amoladora (RESERVA, entrega en 20 días)" es un solo ítem.
    const partes = []; let prof = 0, act = '';
    for (const ch of String(det)) { if (ch === '(') prof++; else if (ch === ')') prof = Math.max(0, prof - 1); if (ch === ',' && !prof) { partes.push(act); act = ''; } else act += ch; }
    partes.push(act);
    return partes.map(s=>{ const m=s.trim().match(/^(\d+)x\s+(.+)$/); if(!m) return null;
        const nombre = m[2].replace(/\s*\((?:RESERVA|Reserva|reserva)[^)]*\)\s*$/, '').trim();
        return {nombre, cantidad:parseInt(m[1],10)}; }).filter(Boolean);
}
function toggleEnvio(){ document.getElementById('pdEnvioDet').style.display = document.getElementById('pdEnvio').checked?'block':'none'; }
function toggleEnvioCobr(){ document.getElementById('pdEnvioMontoWrap').style.display = document.getElementById('pdEnvioCobr').checked?'block':'none'; }

function abrirFormPedido(id, prefill){
    ensureClientes().then(async ()=>{
        await ensureProductosPrecios();
        const p = id?pedidos.find(x=>x.id===id):(prefill||{});
        pedidoItems = parseDetalle(p.detalle);
        pedidoMontoManual = !!(id && p.monto);   // al editar, respetar el total guardado (puede tener descuento)
        pedidoDesdeCot = (!id && prefill && prefill._cotId) ? prefill : null;
        if (pedidoDesdeCot && p.monto) pedidoMontoManual = true;   // respetar el total cotizado (puede tener descuento)
        pedidoBase = (pedidoMontoManual && numAR(p.monto)) ? { monto: numAR(p.monto), sub: pedidoItems.reduce((s,it)=>s+precioDe(it.nombre)*it.cantidad,0) } : null;
        pedidoCid = id ? '' : cidNuevo();
        const conEnvio=(p.envio==='Sí'), envCobr=(p.enviocobrado==='Sí');
        document.getElementById('modalTitulo').textContent = id?'Editar pedido':(pedidoDesdeCot?'Pasar presupuesto a pedido':'Nuevo pedido');
        document.getElementById('modalBody').innerHTML = `
            <form class="panel-form" onsubmit="guardarPedido(event,'${id||''}')">
                <label>Cliente</label>
                <div id="pdUsuarioSel">
                    ${clientesSelect(p.cliente)}
                    <button type="button" class="pd-nuevo-cli" onclick="pedNuevoCliente(true)"><i class="fas fa-user-plus"></i> Cliente nuevo</button>
                </div>
                <div id="pdUsuarioNuevo" style="display:none">
                    <input type="text" id="pdNuevoNombre" placeholder="Nombre del cliente nuevo" autocomplete="off">
                    <button type="button" class="pd-nuevo-cli" onclick="pedNuevoCliente(false)"><i class="fas fa-arrow-left"></i> Elegir uno existente</button>
                </div>
                <div class="panel-form-2">
                    <div><label>Teléfono</label><input type="tel" inputmode="tel" id="pdTel" value="${esc(p.telefono)}" readonly placeholder="Se completa solo"></div>
                    <div><label>Fecha de la venta</label><input type="date" id="pdFecha" value="${id&&p.fecha?String(p.fecha).slice(0,10):hoyISO()}"></div>
                </div>
                <label>Productos</label>
                <div class="pd-items" id="pdItems"></div>
                <button type="button" class="pd-add-prod" onclick="abrirPicker()"><i class="fas fa-plus"></i> Agregar productos</button>
                <div class="pd-monto-row"><span>Subtotal productos</span><b id="pdMontoTxt">$0</b></div>
                <label class="pd-total">Total a cobrar <small>(editá si hacés un descuento)</small>
                    <input type="text" id="pdMontoInput" inputmode="numeric" placeholder="$0" oninput="montoEditadoManual()" value="${(id||pedidoDesdeCot)&&p.monto?montoTxt(Math.round(numAR(p.monto))):''}">
                </label>
                <div id="pdDescuento" class="pd-desc"></div>
                <div class="pd-envio">
                    <label class="pd-check"><input type="checkbox" id="pdEnvio" ${conEnvio?'checked':''} onchange="toggleEnvio()"> Con envío</label>
                    <div id="pdEnvioDet" style="display:${conEnvio?'block':'none'}">
                        <label class="pd-check"><input type="checkbox" id="pdEnvioCobr" ${envCobr?'checked':''} onchange="toggleEnvioCobr()"> Envío cobrado</label>
                        <div id="pdEnvioMontoWrap" style="display:${envCobr?'block':'none'}">
                            <label>Monto del envío</label>
                            <input type="text" id="pdEnvioMonto" inputmode="numeric" value="${esc(p.enviomonto)}">
                        </div>
                    </div>
                </div>
                <label>Estado</label>
                <select id="pdEstado">${PEDIDO_ESTADOS.map(e=>`<option ${e===estPed(p.estado)?'selected':''}>${e}</option>`).join('')}</select>
                ${camposConocio(p.conocio)}
                <label>Notas</label>
                <textarea id="pdNotas" rows="2">${esc(p.notas)}</textarea>
                <button type="submit" class="panel-form-submit" id="btnGuardarPed">Guardar</button>
            </form>`;
        renderPedidoItems();
        abrirModal();
        if (!id && !p.conocio) sugerirConocio();
    });
}
// Alterna entre elegir un cliente existente y cargar uno nuevo, dentro del form de pedido.
function pedNuevoCliente(nuevo){
    const sel = document.getElementById('pdUsuarioSel');
    const nue = document.getElementById('pdUsuarioNuevo');
    const tel = document.getElementById('pdTel');
    if(!sel || !nue || !tel) return;
    if(nuevo){
        sel.style.display = 'none'; nue.style.display = '';
        const s = document.getElementById('pdCliente'); if(s) s.value = '';
        tel.readOnly = false; tel.value = ''; tel.placeholder = 'Teléfono del cliente nuevo';
        const n = document.getElementById('pdNuevoNombre'); if(n) setTimeout(()=>n.focus(),50);
    } else {
        nue.style.display = 'none'; sel.style.display = '';
        const n = document.getElementById('pdNuevoNombre'); if(n) n.value = '';
        tel.readOnly = true; tel.placeholder = 'Se completa solo';
        autoTel('pd');
    }
}
// ¿Está activo el modo "cliente nuevo"?
function pedEnModoNuevo(){
    const nue = document.getElementById('pdUsuarioNuevo');
    return nue && nue.style.display !== 'none';
}
async function guardarPedido(e,id){
    e.preventDefault();
    const btn=document.getElementById('btnGuardarPed'); btn.disabled=true; btn.textContent='Guardando…';
    // Si se está cargando un cliente NUEVO, primero lo creamos en Clientes y usamos ese nombre.
    let clienteNombre = val('pdCliente'), clienteTel = val('pdTel'), clienteId = '';
    if(pedEnModoNuevo()){
        const nombreNuevo = val('pdNuevoNombre');
        if(!nombreNuevo){ btn.disabled=false; btn.textContent='Guardar'; alert('Escribí el nombre del cliente nuevo.'); return; }
        clienteNombre = nombreNuevo;
        clienteTel = limpiarTel(clienteTel);
        try {
            const rc = await crmW({ action:'add', tab:'Clientes', nombre:clienteNombre, telefono:clienteTel, origen:'pedido', ...(pedidoCid ? { cid: pedidoCid + 'k' } : {}) });
            clienteId = (rc&&rc.id) || '';
            // Sumarlo a la lista local para que aparezca al instante en Clientes.
            clientes.unshift({ id: clienteId||('tmp'+Date.now()), fecha:'', nombre:clienteNombre, telefono:clienteTel, origen:'pedido' });
            cacheSet('clientes', clientes);
        } catch(err){ /* si falla el alta del cliente, igual guardamos el pedido con el nombre escrito */ }
    } else {
        // Cliente existente elegido en el select: guardamos su ID permanente.
        const orig = id ? pedidos.find(x => x.id === id) : null;
        if (orig && orig.clienteid && norm(orig.cliente) === norm(clienteNombre)) clienteId = orig.clienteid;   // mismo cliente: no cambiarlo por otro homónimo (auditoría 10/12)
        else { const cliObj = clientes.find(x => norm(x.nombre) === norm(clienteNombre)); if (cliObj) clienteId = cliObj.id; }
    }
    const detalle = pedidoItems.map(it=>it.cantidad+'x '+it.nombre).join(', ');
    const subtotal = pedidoItems.reduce((s,it)=>s+precioDe(it.nombre)*it.cantidad,0);
    const montoInput = document.getElementById('pdMontoInput');
    const montoManual = montoInput ? (parseInt(montoInput.value.replace(/[^\d]/g,''),10)||0) : 0;
    const monto = montoManual || subtotal;   // usar el total editado si lo pusieron; si no, el subtotal
    const envio = document.getElementById('pdEnvio').checked?'Sí':'No';
    const envCobr = (envio==='Sí' && document.getElementById('pdEnvioCobr').checked)?'Sí':'No';
    const envMonto = envCobr==='Sí' ? String(val('pdEnvioMonto').replace(/[^\d]/g,'')) : '';
    const datos={ cliente:clienteNombre, fecha:val('pdFecha'), telefono:clienteTel, detalle, monto:String(monto), estado:val('pdEstado'), notas:val('pdNotas'), envio, enviocobrado:envCobr, enviomonto:envMonto };
    // «¿Cómo nos conoció?»: obligatorio en la primera compra del cliente (igual que en la web).
    const conocio = leerConocioPd();
    if (conocio === null) { btn.disabled=false; btn.textContent='Guardar'; alert(val('pdConocio')==='Redes sociales' ? 'Elegí en qué red social nos conoció.' : 'Escribí cómo nos conoció.'); return; }
    if (!conocio && !id && !pedidosPreviosDe(clienteNombre, clienteTel).length) { btn.disabled=false; btn.textContent='Guardar'; alert('Es su primera compra: elegí cómo nos conoció.'); document.getElementById('pdConocio').focus(); return; }
    if (conocio || id) datos.conocio = conocio;
    // Costo congelado: al cargar el pedido o si cambian los productos, se guarda el costo de hoy; si no, queda el que tenía.
    const pedOrig = id ? pedidos.find(x => x.id === id) : null;
    if (!pedOrig || pedOrig.detalle !== detalle || !(numAR(pedOrig.costo) > 0)) { const ch = costoHoyPedido({ detalle }); if (ch.medible && ch.costo) datos.costo = String(ch.costo); }
    // ID permanente del cliente: ata el pedido al cliente aunque después cambie nombre/teléfono.
    if (!clienteId && pedidoDesdeCot && pedidoDesdeCot.clienteid && norm(pedidoDesdeCot.cliente)===norm(clienteNombre)) clienteId = pedidoDesdeCot.clienteid;
    if (clienteId) datos.clienteid = clienteId;
    const cotOrigen = (!id && pedidoDesdeCot) ? pedidoDesdeCot._cotId : '';
    try {
        let pedGuardado;
        if(id){ await crmW({action:'update',tab:'Pedidos',id,...datos}); const c=pedidos.find(x=>x.id===id); if(c)Object.assign(c,datos); pedGuardado=c||{id,...datos}; }
        else { const r=await crmW({action:'add',tab:'Pedidos',...(pedidoCid?{cid:pedidoCid}:{}),...datos}); pedGuardado={id:(r&&r.id)||'tmp'+Date.now(),fecha:'',...datos}; pedidos.unshift(pedGuardado); }
        // Si el pedido queda Entregado, borrar el presupuesto de ese cliente (venta concretada).
        if (estPed(datos.estado)==='Entregado') { try { await borrarCotizacionesDeCliente(pedGuardado); } catch(e){} }
        // Venía de una cotización: ya es pedido, así que deja de figurar como cotización.
        if (cotOrigen) {
            cotizaciones = cotizaciones.filter(c => String(c.id) !== String(cotOrigen));
            cacheSet('cotizaciones', cotizaciones);
            if (document.getElementById('listaCot')) pintarCotizaciones(cotizaciones);
            try { await crmW({ action:'delete', tab:'Cotizaciones', id:cotOrigen }); } catch(e){}
            pedidoDesdeCot = null;
        }
        cerrarModal(); if(seccionActual==='pedidos') filtrarPedidos();
    } catch(err){ btn.disabled=false; btn.textContent='Guardar'; alert('No se pudo guardar. Reintentá.'); }
}

// ─── SEGUIMIENTOS ───────────────────────────────────────────────
let seguimientos = [];
const SEG_ESTADOS = ['Pendiente','Hecho'];

async function renderSeguimientos(){
    const v = document.getElementById('vista');
    v.innerHTML = `
        <div class="panel-sec-head">
            <div class="panel-buscar"><i class="fas fa-search"></i>
                <input type="text" id="buscarSeg" placeholder="Buscar seguimiento…" oninput="filtrarSeguimientos()"></div>
            <button class="panel-btn-add" onclick="abrirFormSeguimiento()"><i class="fas fa-plus"></i> Nuevo seguimiento</button>
        </div>
        <div class="panel-lista" id="listaSeg">${seguimientos.length ? '' : skel()}</div>`;
    const ordenar = () => seguimientos.sort((a,b)=>(a.objetivo||'9999').localeCompare(b.objetivo||'9999'));
    if (seguimientos.length) { ordenar(); pintarSeguimientos(seguimientos); }   // instantáneo
    try {
        const r = await crm({ action:'list', tab:'Seguimientos' });
        if (r&&r.ok&&r.rows){ seguimientos = r.rows; cacheSet('seguimientos',seguimientos); _segCargados=true; }
        if (seccionActual!=='seguimientos') return;
        ordenar();
        pintarSeguimientos(seguimientos);
    } catch(e){ if(!seguimientos.length) document.getElementById('listaSeg').innerHTML = errorCarga('No se pudieron cargar los seguimientos. Revisá tu conexión.', 'renderSeguimientos()'); }
}
function filtrarSeguimientos(){
    const q=(document.getElementById('buscarSeg').value||'').toLowerCase().trim();
    pintarSeguimientos(!q?seguimientos:seguimientos.filter(s=>coincideBusq(s.cliente+' '+s.motivo+' '+s.telefono+' '+s.estado, q)));
}
function fechaTxt(iso){
    if(!iso) return '';
    const p = String(iso).slice(0,10).split('-');
    return p.length===3 ? `${p[2]}/${p[1]}/${p[0]}` : iso;
}
function esVencido(s){
    if(!s.objetivo || s.estado==='Hecho') return false;
    return String(s.objetivo).slice(0,10) < new Date().toISOString().slice(0,10);
}
function pintarSeguimientos(lista){
    const cont=document.getElementById('listaSeg'); if(!cont) return;
    if(!lista.length){ cont.innerHTML = vacio('fa-bell','No hay seguimientos','Agendá un recordatorio para volver a escribirle a un cliente.','<i class="fas fa-plus"></i> Nuevo seguimiento','abrirFormSeguimiento()'); return; }
    cont.innerHTML = lista.map(s=>{
        const wa = waLink(s.telefono, `¡Hola ${s.cliente||''}! Te escribo de Virtual Shop Baires.`);
        const venc = esVencido(s);
        return `<div class="rec-card${venc?' rec-card-venc':''}">
            <div class="rec-top">
                <span class="rec-nombre">${esc(s.cliente)||'(sin cliente)'}</span>
                ${badgeEstado(s.estado)}
            </div>
            ${s.motivo?`<div class="rec-detalle">${esc(s.motivo)}</div>`:''}
            <div class="rec-meta">
                ${s.objetivo?`<span class="rec-fecha${venc?' venc':''}"><i class="fas fa-calendar-day"></i> ${fechaTxt(s.objetivo)}${venc?' · vencido':''}</span>`:''}
                ${s.telefono?`<span><i class="fas fa-phone"></i> ${esc(s.telefono)}</span>`:''}
            </div>
            <div class="rec-acciones">
                <select class="rec-estado" onchange="cambiarEstadoRegistro('Seguimientos','${s.id}',this.value)">
                    ${SEG_ESTADOS.map(e=>`<option ${e===(s.estado||'Pendiente')?'selected':''}>${e}</option>`).join('')}
                </select>
                ${wa?`<a class="cli-btn cli-wa" href="${wa}" target="_blank" rel="noopener"><i class="fab fa-whatsapp"></i></a>`:''}
                <button class="cli-btn" onclick="abrirFormSeguimiento('${s.id}')"><i class="fas fa-pen"></i></button>
                <button class="cli-btn cli-del" onclick="borrarRegistro('Seguimientos','${s.id}')"><i class="fas fa-trash"></i></button>
            </div>
        </div>`;
    }).join('');
}
function abrirFormSeguimiento(id){
    ensureClientes().then(()=>{
        const s = id?seguimientos.find(x=>x.id===id):{};
        document.getElementById('modalTitulo').textContent = id?'Editar seguimiento':'Nuevo seguimiento';
        document.getElementById('modalBody').innerHTML = `
            <form class="panel-form" onsubmit="guardarSeguimiento(event,'${id||''}')">
                <label>Cliente</label>
                <input type="text" id="sgCliente" list="dlClientes" value="${esc(s.cliente)}" onchange="autoTel('sg')" autocomplete="off">
                ${clientesDatalist()}
                <label>Teléfono</label>
                <input type="tel" inputmode="tel" id="sgTel" value="${esc(s.telefono)}">
                <label>Motivo</label>
                <textarea id="sgMotivo" rows="2" placeholder="Ej: llamar por presupuesto, avisar que llegó stock…">${esc(s.motivo)}</textarea>
                <div class="panel-form-2">
                    <div><label>Fecha objetivo</label><input type="date" id="sgObjetivo" value="${esc(String(s.objetivo||'').slice(0,10))}"></div>
                    <div><label>Estado</label><select id="sgEstado">${SEG_ESTADOS.map(e=>`<option ${e===(s.estado||'Pendiente')?'selected':''}>${e}</option>`).join('')}</select></div>
                </div>
                <label>Notas</label>
                <textarea id="sgNotas" rows="2">${esc(s.notas)}</textarea>
                <button type="submit" class="panel-form-submit" id="btnGuardarSeg">Guardar</button>
            </form>`;
        abrirModal();
        setTimeout(()=>document.getElementById('sgCliente').focus(),100);
    });
}
async function guardarSeguimiento(e,id){
    e.preventDefault();
    const btn=document.getElementById('btnGuardarSeg'); btn.disabled=true; btn.textContent='Guardando…';
    const datos={ cliente:val('sgCliente'), telefono:val('sgTel'), motivo:val('sgMotivo'), objetivo:val('sgObjetivo'), estado:val('sgEstado'), notas:val('sgNotas') };
    try {
        if(id){ await crmW({action:'update',tab:'Seguimientos',id,...datos}); const c=seguimientos.find(x=>x.id===id); if(c)Object.assign(c,datos); }
        else { const r=await crmW({action:'add',tab:'Seguimientos',...datos}); seguimientos.unshift({id:(r&&r.id)||'tmp'+Date.now(),fecha:'',...datos}); }
        cerrarModal();
        seguimientos.sort((a,b)=>(a.objetivo||'9999').localeCompare(b.objetivo||'9999'));
        filtrarSeguimientos();
    } catch(err){ btn.disabled=false; btn.textContent='Guardar'; alert('No se pudo guardar. Reintentá.'); }
}

// ─── MODAL ──────────────────────────────────────────────────────
function abrirModal() {
    _encPendienteGuardar = null;   // cada modal nuevo arranca sin autosave; los editores de encuadre lo setean
    document.getElementById('modalOverlay').classList.add('active');
    document.getElementById('modalForm').classList.add('active');
    document.body.style.overflow = 'hidden';
}
function cerrarModal() {
    // Si estabas en un editor de encuadre, guarda solo al salir (sin apretar Guardar).
    if (_encPendienteGuardar) { try { _encPendienteGuardar(); } catch(e){} _encPendienteGuardar = null; }
    document.getElementById('modalOverlay').classList.remove('active');
    document.getElementById('modalForm').classList.remove('active');
    document.body.style.overflow = '';
}

// Cartel de confirmación propio (el confirm() nativo no funciona en modo app/pantalla completa).
function confirmar(mensaje, textoBtn){
    return new Promise(resolve => {
        let ov = document.getElementById('confirmOverlay');
        if (!ov) {
            ov = document.createElement('div');
            ov.id = 'confirmOverlay';
            ov.className = 'confirm-overlay';
            ov.innerHTML = `<div class="confirm-box">
                <p id="confirmMsg"></p>
                <div class="confirm-acc">
                    <button id="confirmNo" class="confirm-no">Cancelar</button>
                    <button id="confirmSi" class="confirm-si">Eliminar</button>
                </div></div>`;
            document.body.appendChild(ov);
        }
        document.getElementById('confirmMsg').textContent = mensaje;
        document.getElementById('confirmSi').textContent = textoBtn || 'Eliminar';
        ov.classList.add('active');
        const cerrar = (val) => {
            ov.classList.remove('active');
            document.getElementById('confirmSi').onclick = null;
            document.getElementById('confirmNo').onclick = null;
            ov.onclick = null;
            resolve(val);
        };
        document.getElementById('confirmSi').onclick = () => cerrar(true);
        document.getElementById('confirmNo').onclick = () => cerrar(false);
        ov.onclick = (e) => { if (e.target === ov) cerrar(false); };
    });
}

// ─── ARRANQUE ───────────────────────────────────────────────────
document.addEventListener('DOMContentLoaded', () => {
    hidratarCache();   // datos guardados = apertura instantánea
    if (accesoVigente()) {
        document.body.classList.remove('bloqueado');
        if (location.hash === '#pedidos-web') { pedTab = 'web'; navegar('pedidos'); } else if (location.hash === '#leads') navegar('leads'); else navegar('panel');
        pintarAvisoLeads();
        pushActivo().then(on => { if (on) guardarAuthParaAvisos(); });
    }
    else {
        const input = document.getElementById('claveInput');
        input.addEventListener('keydown', e => {
            document.getElementById('claveError').classList.remove('on');
            if (e.key === 'Enter') probarClave();
        });
        input.addEventListener('input', () => {
            document.getElementById('lockCaja').classList.remove('error');
            pintarPuntosClave(!_sinMovimiento());
        });
        setTimeout(() => input.focus(), 100);
    }
});

// ── App instalada (sobre todo iPhone): casi nunca recarga y se queda con la versión vieja.
// Al abrir o volver a la app se compara la versión cargada (panel.js?v=…) con la publicada en
// panel.html (sin caché); si cambió, se recarga UNA vez por versión.
function versionCargada(){ const s = document.querySelector('script[src*="panel.js?v="]'); return s ? (s.getAttribute('src').split('v=')[1] || '') : ''; }
async function buscarVersionNueva(){
    try {
        const actual = versionCargada(); if (!actual) return;
        const html = await (await fetch('panel.html?_=' + Date.now(), { cache: 'no-store' })).text();
        const m = html.match(/panel\.js\?v=([\w.-]+)/); const publicada = m && m[1];
        if (!publicada || publicada === actual) return;
        if (sessionStorage.getItem('sanou_recarga_' + publicada)) return;   // una sola vez por versión
        sessionStorage.setItem('sanou_recarga_' + publicada, '1');
        location.reload();
    } catch (e) { /* sin conexión: sigue con lo que tiene */ }
}
window.addEventListener('pageshow', buscarVersionNueva);
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') buscarVersionNueva(); });
document.addEventListener('visibilitychange', () => {
    if (document.visibilityState !== 'visible' || document.body.classList.contains('bloqueado')) return;
    actualizarLeads().then(() => { if (seccionActual === 'leads') filtrarLeads(); else if (seccionActual === 'panel') pintarDashboard(); });   // ¿llegaron leads nuevos?
    if (seccionActual === 'panel' || seccionActual === 'pedidos') ensurePedidos(true).then(() => {
        if (seccionActual === 'panel') pintarDashboard(); else if (seccionActual === 'pedidos') { pintarTabsPed(); filtrarPedidos(); }
    });
});
if ('serviceWorker' in navigator) navigator.serviceWorker.addEventListener('message', e => {
    if (e.data && e.data.tipo === 'ir-pedidos-web' && !document.body.classList.contains('bloqueado')) { pedTab = 'web'; ensurePedidos(true).then(() => navegar('pedidos')); }
    if (e.data && e.data.tipo === 'ir-leads' && !document.body.classList.contains('bloqueado')) { _leadsCargados = false; navegar('leads'); }
});

// ─── TIRAR PARA RECARGAR (pull-to-refresh) ──────────────────────
(function pullToRefresh(){
    const TH = 75;               // cuánto hay que tirar para que recargue
    let startY = 0, dist = 0, tirando = false, ind = null;
    function scrollTop(){ return window.scrollY || document.documentElement.scrollTop || 0; }
    function hayOverlay(){
        if (document.body.classList.contains('bloqueado')) return true;
        return ['modalForm','pickerModal','confirmOverlay','modalOverlay','pickerOverlay']
            .some(id => { const e = document.getElementById(id); return e && e.classList.contains('active'); });
    }
    function crearInd(){
        if (ind) return ind;
        ind = document.createElement('div');
        ind.className = 'ptr';
        ind.innerHTML = '<i class="fas fa-arrow-down"></i>';
        document.body.appendChild(ind);
        return ind;
    }
    function ocultar(){
        if (!ind) return;
        ind.style.transition = 'transform .25s ease, opacity .2s';
        ind.style.transform = 'translateX(-50%) translateY(0)';
        ind.style.opacity = '0';
        ind.classList.remove('ptr-ready');
    }
    window.addEventListener('touchstart', e => {
        if (hayOverlay() || scrollTop() > 0 || e.touches.length !== 1) { tirando = false; return; }
        startY = e.touches[0].clientY; dist = 0; tirando = true;
    }, { passive: true });
    window.addEventListener('touchmove', e => {
        if (!tirando) return;
        dist = e.touches[0].clientY - startY;
        if (dist <= 0 || scrollTop() > 0) { tirando = false; ocultar(); return; }
        e.preventDefault();
        const pull = Math.min(dist * 0.5, 110);
        const i = crearInd();
        i.style.transition = 'none';
        i.style.transform = `translateX(-50%) translateY(${pull}px)`;
        i.style.opacity = Math.min(pull / TH, 1);
        const listo = pull >= TH;
        i.classList.toggle('ptr-ready', listo);
        i.querySelector('i').style.transform = `rotate(${listo ? 180 : 0}deg)`;
    }, { passive: false });
    window.addEventListener('touchend', () => {
        if (!tirando) return;
        tirando = false;
        const pull = Math.min(dist * 0.5, 110);
        if (pull >= TH) {
            const i = crearInd();
            i.querySelector('i').className = 'fas fa-spinner fa-spin';
            i.style.transition = 'transform .2s ease';
            i.style.transform = 'translateX(-50%) translateY(70px)';
            i.style.opacity = '1';
            setTimeout(() => location.reload(), 300);
        } else {
            ocultar();
        }
    });
})();

// ─── MENÚ DE ESTADO REDONDEADO (compu) ───────────────────────────
// El desplegable nativo de Windows se ve cuadrado y no se puede estilizar: en compu (mouse)
// se reemplaza por un menú propio. El <select> sigue siendo el que guarda (mismo "change"),
// el teclado funciona igual y en el celular queda el selector del teléfono.
(function menuEstado(){
    if (!window.matchMedia || !matchMedia('(pointer:fine)').matches) return;
    let menu = null;
    const tono = t => /entregado|hecho|ganada|cobrado|pagado/i.test(t) ? 'ok' : /perdida|rechaz/i.test(t) ? 'mal' : /consign/i.test(t) ? 'consig' : 'pend';
    function cerrar(){ if (menu) { menu.remove(); menu = null; } }
    function abrir(sel){
        cerrar();
        const r = sel.getBoundingClientRect();
        menu = document.createElement('div');
        menu.className = 'estado-menu'; menu.setAttribute('role', 'listbox');
        [...sel.options].forEach(o => {
            const txt = o.textContent.replace(/^✓\s*/, '');
            const b = document.createElement('button');
            b.type = 'button'; b.className = 'estado-op est-' + tono(txt) + (o.selected ? ' on' : '');
            b.setAttribute('role', 'option'); b.setAttribute('aria-selected', String(o.selected));
            b.innerHTML = '<span class="estado-dot"></span><span class="estado-txt"></span>' + (o.selected ? '<i class="fas fa-check"></i>' : '');
            b.querySelector('.estado-txt').textContent = txt;
            b.addEventListener('click', () => {
                cerrar();
                if (sel.value !== o.value) { sel.value = o.value; sel.dispatchEvent(new Event('change', { bubbles: true })); }
            });
            menu.appendChild(b);
        });
        document.body.appendChild(menu);
        const alto = menu.offsetHeight, abajo = window.innerHeight - r.bottom;
        menu.style.minWidth = Math.max(r.width, 180) + 'px';
        menu.style.left = Math.min(r.left, window.innerWidth - menu.offsetWidth - 8) + 'px';
        menu.style.top = (abajo > alto + 12 ? r.bottom + 6 : r.top - alto - 6) + 'px';
    }
    document.addEventListener('mousedown', e => {
        if (menu && e.target.closest('.estado-menu')) return;
        const sel = e.target.closest('select.rec-estado');
        if (!sel) { cerrar(); return; }
        e.preventDefault(); sel.focus();
        if (menu) { cerrar(); return; }
        abrir(sel);
    });
    document.addEventListener('keydown', e => { if (e.key === 'Escape') cerrar(); });
    window.addEventListener('resize', cerrar);
    window.addEventListener('scroll', cerrar, true);
})();


// ─── LEADS (Instagram → lista.html → "Te asesoramos") ───────────
// Se guardan en la pestaña "Leads" del CRM. Filtro por fecha y por utm_campaign; "Pasar a cliente"
// crea (o vincula, si el WhatsApp ya existe) el cliente y deja el lead atado por su ID permanente.
let leads = cacheGet('leads') || [], _leadsCargados = false;
const leadF = { desde: '', hasta: '', camp: '' };
function fechaISO(f){ const d = parseFechaCRM(f); if (!d) return ''; const p = n => String(n).padStart(2, '0'); return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`; }
async function renderLeads(){
    const v = document.getElementById('vista');
    v.innerHTML = `
        <div class="panel-sec-head leads-filtros">
            <label class="leads-f">Desde <input type="date" id="leadDesde" value="${esc(leadF.desde)}" onchange="leadF.desde=this.value;filtrarLeads()"></label>
            <label class="leads-f">Hasta <input type="date" id="leadHasta" value="${esc(leadF.hasta)}" onchange="leadF.hasta=this.value;filtrarLeads()"></label>
            <label class="leads-f">Campaña <select id="leadCamp" onchange="leadF.camp=this.value;filtrarLeads()"></select></label>
            <button class="panel-btn-add leads-limpiar" onclick="leadF.desde=leadF.hasta=leadF.camp='';renderLeads()"><i class="fas fa-eraser"></i> Limpiar</button>
        </div>
        <div class="leads-resumen" id="leadsResumen"></div>
        <div class="panel-lista" id="listaLeads">${leads.length ? '' : skel()}</div>`;
    if (leads.length) filtrarLeads();
    try {
        if (!_leadsCargados || stale('leads')) {
            const r = await crm({ action: 'list', tab: 'Leads' });
            if (!r || r.ok !== true) throw new Error((r && r.error) || 'sin respuesta');
            leads = r.rows || []; cacheSet('leads', leads); _leadsCargados = true;
        }
        if (seccionActual === 'leads') { filtrarLeads(); setTimeout(marcarLeadsVistos, 1500); }
    } catch (e) {
        if (seccionActual === 'leads' && !leads.length) document.getElementById('listaLeads').innerHTML =
            errorCarga('No se pudieron cargar los leads. Revisá tu conexión (o que el backend esté en la versión v37).', 'renderLeads()');
    }
}
function filtrarLeads(){
    const sel = document.getElementById('leadCamp');
    if (sel) {
        const camps = [...new Set(leads.map(l => String(l.utmcampaign || '')))].sort();
        sel.innerHTML = `<option value="">Todas</option>` + camps.map(c => `<option value="${esc(c || '(sin)')}"${(leadF.camp === (c || '(sin)')) ? ' selected' : ''}>${esc(c || 'Sin campaña')}</option>`).join('');
    }
    const lista = leads.filter(l => {
        const f = fechaISO(l.fecha);
        if (leadF.desde && f < leadF.desde) return false;
        if (leadF.hasta && f > leadF.hasta) return false;
        if (leadF.camp && (String(l.utmcampaign || '') || '(sin)') !== leadF.camp) return false;
        return true;
    }).sort((a, b) => (parseFechaCRM(b.fecha)?.getTime() || 0) - (parseFechaCRM(a.fecha)?.getTime() || 0));
    const conv = lista.filter(l => l.clienteid).length;
    const res = document.getElementById('leadsResumen');
    if (res) res.innerHTML = `<span><b>${lista.length}</b> lead${lista.length === 1 ? '' : 's'}</span><span><b>${conv}</b> pasado${conv === 1 ? '' : 's'} a cliente</span>` +
        (lista.length ? `<span><b>${Math.round(conv * 100 / lista.length)}%</b> conversión</span>` : '');
    pintarLeads(lista);
}
function pintarLeads(lista){
    const cont = document.getElementById('listaLeads'); if (!cont) return;
    if (!lista.length) {
        cont.innerHTML = leads.length ? vacio('fa-filter', 'Sin leads en ese filtro', 'Probá con otras fechas o con otra campaña.')
            : vacio('fa-bullseye', 'Todavía no hay leads', 'Cuando alguien complete "Te asesoramos" en virtualshopbaires.com.ar/lista.html, aparece acá.');
        return;
    }
    cont.innerHTML = lista.map(l => {
        const wa = waLink(l.whatsapp, '¡Hola ' + (l.nombre || '') + '! Te escribo de Virtual Shop Baires por la consulta que dejaste en la lista de precios.');
        const camp = [l.utmsource, l.utmmedium, l.utmcampaign].filter(Boolean).join(' / ');
        const btn = l.clienteid
            ? `<button class="cli-btn lead-ok" onclick="verClienteDeLead(${jsArg(l.clienteid)})" title="Ver el cliente"><i class="fas fa-user-check"></i></button>`
            : `<button class="panel-btn-add lead-pasar" id="lp_${esc(l.id)}" onclick="pasarLeadACliente(${jsArg(l.id)})"><i class="fas fa-user-plus"></i> Pasar a cliente</button>`;
        return `
        <div class="cli-card lead-card">
            <div class="cli-avatar">${esc(String(l.nombre || '?').charAt(0).toUpperCase())}</div>
            <div class="cli-info">
                <div class="cli-nombre">${esc(l.nombre) || '(sin nombre)'} ${l.rubro ? `<span class="lead-rubro">${esc(l.rubro)}</span>` : ''}${l.clienteid ? '<span class="lead-estado">Cliente</span>' : ''}</div>
                ${l.trabajo ? `<div class="cli-sub lead-trabajo">${esc(l.trabajo)}</div>` : ''}
                <div class="cli-contacto">
                    <span><i class="fas fa-calendar"></i> ${esc(String(l.fecha || '').slice(0, 16))}</span>
                    ${l.whatsapp ? `<span><i class="fab fa-whatsapp"></i> ${esc(l.whatsapp)}</span>` : ''}
                    ${camp ? `<span><i class="fas fa-bullhorn"></i> ${esc(camp)}</span>` : ''}
                </div>
            </div>
            <div class="cli-acciones">
                ${wa ? `<a class="cli-btn cli-wa" href="${wa}" target="_blank" rel="noopener" title="WhatsApp"><i class="fab fa-whatsapp"></i></a>` : ''}
                ${btn}
            </div>
        </div>`;
    }).join('');
}
async function pasarLeadACliente(id){
    const b = document.getElementById('lp_' + id);
    if (b) { b.disabled = true; b.innerHTML = '<i class="fas fa-circle-notch fa-spin"></i> Pasando…'; }
    try {
        const r = await crmW({ action: 'lead_a_cliente', tab: 'Clientes', id });   // "listo" solo con ok:true del servidor
        const l = leads.find(x => x.id === id);
        if (l) { l.clienteid = r.clienteid; l.estado = 'Cliente'; cacheSet('leads', leads); }
        _clientesCargados = false;   // que Clientes lo traiga en la próxima visita
        filtrarLeads();
        alert(r.existente ? 'Ese WhatsApp ya era un cliente: el lead quedó vinculado a él.' : 'Listo: el lead ya está en Clientes.');
    } catch (e) {
        if (b) { b.disabled = false; b.innerHTML = '<i class="fas fa-user-plus"></i> Pasar a cliente'; }
        alert('No se pudo pasar a cliente: ' + e.message);
    }
}
async function verClienteDeLead(cid){
    navegar('clientes');
    if (!clientes.some(c => String(c.id) === String(cid))) {
        try { const r = await crm({ action: 'list', tab: 'Clientes' }); if (r && r.ok && r.rows) { clientes = r.rows; cacheSet('clientes', clientes); _clientesCargados = true; } } catch (e) {}
    }
    if (clientes.some(c => String(c.id) === String(cid))) verCliente(String(cid));
    else alert('No encontré ese cliente. Puede que lo hayan borrado de la planilla.');
}

// ── Aviso de leads nuevos: número en el botón "Leads" y tarjeta en el Panel ──
const _lVisto = () => { try { return parseInt(localStorage.getItem('sanou_leads_visto') || '0', 10); } catch (e) { return 0; } };
const tsLead = l => (parseFechaCRM(l.fecha)?.getTime() || 0);
function leadsNuevos(){ const v = _lVisto(); return leads.filter(l => !l.clienteid && tsLead(l) > v); }
function marcarLeadsVistos(){
    const m = Math.max(0, ...leads.map(tsLead));
    if (m) try { localStorage.setItem('sanou_leads_visto', String(m)); } catch (e) {}
    pintarAvisoLeads();
}
function pintarAvisoLeads(){
    const b = document.querySelector('.panel-nav-btn[data-sec="leads"]'); if (!b) return;
    const n = leadsNuevos().length;
    let em = b.querySelector('.nav-nuevo');
    if (!n) { if (em) em.remove(); return; }
    if (!em) { em = document.createElement('em'); em.className = 'nav-nuevo'; b.appendChild(em); }
    em.textContent = n; em.title = n + (n === 1 ? ' lead nuevo' : ' leads nuevos');
}
function leadsDashHTML(){
    const n = leadsNuevos();
    if (!n.length) return '';
    return `<button class="dash-web nuevo" onclick="navegar('leads')">
            <span class="dash-web-ic"><i class="fas fa-bullseye"></i><em>${n.length}</em></span>
            <span class="dash-web-txt"><b>${n.length} lead${n.length > 1 ? 's' : ''} nuevo${n.length > 1 ? 's' : ''} de la lista de precios</b>
            <small>${esc(n.slice(0, 3).map(l => l.nombre + (l.rubro ? ' (' + l.rubro + ')' : '')).join(' · '))}</small></span>
            <i class="fas fa-arrow-right"></i>
        </button>`;
}
async function actualizarLeads(){
    try { const r = await crm({ action: 'list', tab: 'Leads' }); if (r && r.ok === true && r.rows) { leads = r.rows; cacheSet('leads', leads); _leadsCargados = true; } } catch (e) {}
    pintarAvisoLeads();
}


// ══ Celular: inicio en cuadrados + volver deslizando desde el borde izquierdo (como en el iPhone) ══
let _homeFoto = '', _g = null, _gestoHecho = false;
function abrirDesdeInicio(btn, sec) {
    btn.classList.add('toc');
    setTimeout(() => navegar(sec), 90);
}
function volverInicio(opts) {
    if (seccionActual === 'panel') { window.scrollTo({ top: 0, behavior: 'smooth' }); return; }
    if (esCelu() && history.state && history.state.sec) { history.back(); return; }   // popstate vuelve al inicio
    navegar('panel', opts);
}
window.addEventListener('popstate', function () {
    if (!esCelu()) return;
    const st = history.state;
    if (st && st.sec) { if (seccionActual !== st.sec) navegar(st.sec, { desdeHistorial: true }); }
    else if (seccionActual !== 'panel') navegar('panel', { desdeHistorial: true, sinAnim: _gestoHecho });
    _gestoHecho = false;
});
function _gMover(dx) {
    const w = window.innerWidth, p = Math.min(1, dx / w);
    [document.getElementById('vista'), document.getElementById('secBar')].forEach(el => { if (el) el.style.transform = dx ? `translateX(${dx}px)` : ''; });
    const atras = document.getElementById('homeAtras');
    if (atras) { atras.style.transform = `translateX(${(-0.25 + 0.25 * p) * w}px)`; atras.style.opacity = String(0.5 + 0.5 * p); }
}
function _gTransicion(on) {
    const ease = on ? 'transform .26s cubic-bezier(.25,.46,.45,.94), opacity .26s' : 'none';
    [document.getElementById('vista'), document.getElementById('secBar'), document.getElementById('homeAtras')].forEach(el => { if (el) el.style.transition = ease; });
}
function _gLimpiar() {
    document.body.classList.remove('deslizando');
    [document.getElementById('vista'), document.getElementById('secBar'), document.getElementById('homeAtras')].forEach(el => { if (el) { el.style.transition = ''; el.style.transform = ''; el.style.opacity = ''; } });
    const atras = document.getElementById('homeAtras'); if (atras) atras.innerHTML = '';
}
// Gesto «volver» como en el iPhone: apoyar el dedo (o el mouse) en el borde izquierdo y tirar hacia la derecha.
// Vale para: el visor de fotos, una ventana abierta (Ver todo, ficha…) y cualquier sección (vuelve al Inicio).
// El elemento sigue al dedo 1:1; al soltar, si pasó un tercio o fue un tirón rápido, se va; si no, vuelve a su lugar.
const BORDE_GESTO = 28;
const _reduceMov = () => { try { return matchMedia('(prefers-reduced-motion: reduce)').matches; } catch (e) { return false; } };
function _gObjetivo() {
    const visor = document.querySelector('.visor-foto.abierto');
    if (visor) return { tipo: 'visor', el: visor };
    const modal = document.getElementById('modalForm');
    if (modal && modal.classList.contains('active')) return { tipo: 'modal', el: modal, ov: document.getElementById('modalOverlay') };
    if (document.querySelector('.panel-modal.active, .panel-modal-overlay.active, .confirm-ov.on')) return null;   // otros carteles: no
    if (seccionActual === 'panel') return null;
    return { tipo: 'seccion' };
}
function _gMoverObj(o, dx) {
    if (o.tipo === 'seccion') return _gMover(dx);
    const p = Math.min(1, dx / window.innerWidth);
    o.el.style.transform = dx ? `translateX(${dx}px)` : '';
    o.el.style.boxShadow = dx ? '-12px 0 28px rgba(0,0,0,.45)' : '';
    if (o.ov) o.ov.style.opacity = String(1 - p);
    if (o.tipo === 'visor') o.el.style.opacity = String(1 - p * .6);
}
function _gTransObj(o, on) {
    if (o.tipo === 'seccion') return _gTransicion(on);
    const t = on ? 'transform .28s cubic-bezier(.2,.8,.2,1), opacity .28s' : 'none';
    o.el.style.transition = t; if (o.ov) o.ov.style.transition = t;
}
function _gLimpiarObj(o) {
    if (o.tipo === 'seccion') return _gLimpiar();
    [o.el, o.ov].forEach(el => { if (el) { el.style.transition = ''; el.style.transform = ''; el.style.opacity = ''; el.style.boxShadow = ''; } });
}
function _gCerrarObj(o) {
    if (o.tipo === 'visor') { const c = o.el.querySelector('.visor-cerrar'); if (c) c.click(); }
    else if (o.tipo === 'modal') cerrarModal();
    else { _gestoHecho = true; volverInicio({ sinAnim: true }); }
}
function _gInicio(x, y) {
    if (!esCelu() || x > BORDE_GESTO) return;
    const o = _gObjetivo(); if (!o) return;
    _g = { o, x0: x, y0: y, dx: 0, activo: false, hist: [{ x, t: performance.now() }] };
}
function _gMov(x, y, e) {
    if (!_g) return;
    const dx = x - _g.x0, dy = y - _g.y0;
    if (!_g.activo) {
        if (Math.abs(dy) > 14 && Math.abs(dy) > Math.abs(dx)) { _g = null; return; }   // era un scroll vertical
        if (dx < 8) return;
        _g.activo = true;
        if (_g.o.tipo === 'seccion') { const atras = document.getElementById('homeAtras'); if (atras) atras.innerHTML = _homeFoto; document.body.classList.add('deslizando'); }
        _gTransObj(_g.o, false);
    }
    if (e && e.cancelable) e.preventDefault();
    _g.dx = Math.max(0, dx);
    _g.hist.push({ x, t: performance.now() }); if (_g.hist.length > 6) _g.hist.shift();
    _gMoverObj(_g.o, _g.dx);
}
function _gFin() {
    if (!_g) return;
    const g = _g; _g = null; if (!g.activo) return;
    const w = window.innerWidth, h = g.hist, a = h[0], z = h[h.length - 1];
    const vel = (z.x - a.x) / Math.max(1, z.t - a.t);                 // px/ms de los últimos movimientos
    const volver = (g.dx > w * 0.33 && vel > -0.2) || vel > 0.45;      // pasó un tercio o fue un tirón rápido
    if (_reduceMov()) { _gLimpiarObj(g.o); if (volver) _gCerrarObj(g.o); return; }
    _gTransObj(g.o, true); _gMoverObj(g.o, volver ? w : 0);
    setTimeout(() => { _gLimpiarObj(g.o); if (volver) _gCerrarObj(g.o); }, 290);
}
function _gCancelar() { if (_g && _g.activo) { const o = _g.o; _gTransObj(o, true); _gMoverObj(o, 0); setTimeout(() => _gLimpiarObj(o), 290); } _g = null; }
// Dedo
document.addEventListener('touchstart', e => { if (e.touches.length === 1) _gInicio(e.touches[0].clientX, e.touches[0].clientY); else _g = null; }, { passive: true });
document.addEventListener('touchmove', e => { if (_g) _gMov(e.touches[0].clientX, e.touches[0].clientY, e); }, { passive: false });
document.addEventListener('touchend', _gFin, { passive: true });
document.addEventListener('touchcancel', _gCancelar, { passive: true });
// Mouse (en la compu, con la vista de celular)
document.addEventListener('pointerdown', e => { if (e.pointerType === 'mouse' && e.button === 0) { _gInicio(e.clientX, e.clientY); if (_g) e.preventDefault(); } });
document.addEventListener('pointermove', e => { if (e.pointerType === 'mouse' && _g) _gMov(e.clientX, e.clientY, e); });
document.addEventListener('pointerup', e => { if (e.pointerType === 'mouse') _gFin(); });
window.addEventListener('blur', _gCancelar);

// ─── Menú reordenable ─────────────────────────────────────────────
// Mantené apretada una sección (≈0,4 s) y arrastrala arriba/abajo (o a los costados en el celular).
// El orden queda guardado en este dispositivo. "Página web" queda siempre al final.
(function menuReordenable(){
    const nav = document.getElementById('panelNav'); if (!nav) return;
    const KEY = 'sanou_nav_orden';
    const botones = () => [...nav.querySelectorAll('.panel-nav-btn[data-sec]')];
    const web = nav.querySelector('.panel-nav-web');
    try {
        const orden = JSON.parse(localStorage.getItem(KEY) || '[]');
        if (Array.isArray(orden) && orden.length) {
            const mapa = Object.fromEntries(botones().map(b => [b.dataset.sec, b]));
            orden.forEach(s => { if (mapa[s]) nav.insertBefore(mapa[s], web); });
        }
    } catch (e) {}
    const guardar = () => { try { localStorage.setItem(KEY, JSON.stringify(botones().map(b => b.dataset.sec))); } catch (e) {} };

    let timer = null, arrastre = null, x0 = 0, y0 = 0, bloquearClick = false;
    const cancelar = () => { clearTimeout(timer); timer = null; };
    nav.addEventListener('pointerdown', e => {
        const b = e.target.closest('.panel-nav-btn[data-sec]'); if (!b || e.button > 0) return;
        x0 = e.clientX; y0 = e.clientY; cancelar();
        timer = setTimeout(() => {
            timer = null; arrastre = b; bloquearClick = true;
            b.classList.add('nav-arrastrando'); nav.classList.add('nav-ordenando');
            try { b.setPointerCapture(e.pointerId); } catch (er) {}
            if (navigator.vibrate) try { navigator.vibrate(15); } catch (er) {}
        }, 420);
    });
    nav.addEventListener('pointermove', e => {
        if (timer && Math.hypot(e.clientX - x0, e.clientY - y0) > 8) cancelar();   // se movió antes: es un scroll
        if (!arrastre) return;
        e.preventDefault();
        const bajo = document.elementFromPoint(e.clientX, e.clientY);
        const otro = bajo && bajo.closest && bajo.closest('.panel-nav-btn[data-sec]');
        if (!otro || otro === arrastre || otro.parentNode !== nav) return;
        const r = otro.getBoundingClientRect();
        const despues = nav.scrollWidth > nav.clientWidth + 4 || getComputedStyle(nav).flexDirection === 'row'
            ? e.clientX > r.left + r.width / 2 : e.clientY > r.top + r.height / 2;
        nav.insertBefore(arrastre, despues ? otro.nextSibling : otro);
    });
    const soltar = () => {
        cancelar(); if (!arrastre) return;
        arrastre.classList.remove('nav-arrastrando'); nav.classList.remove('nav-ordenando');
        arrastre = null; if (web) nav.appendChild(web); guardar();
        setTimeout(() => { bloquearClick = false; }, 60);
    };
    nav.addEventListener('pointerup', soltar);
    nav.addEventListener('pointercancel', soltar);
    // Mientras se arrastra: sin scroll de la página, sin menú contextual y sin abrir la sección al soltar.
    nav.addEventListener('touchmove', e => { if (arrastre) e.preventDefault(); }, { passive: false });
    nav.addEventListener('contextmenu', e => { if (arrastre || timer) e.preventDefault(); });
    nav.addEventListener('click', e => { if (bloquearClick) { e.preventDefault(); e.stopPropagation(); } }, true);
})();
