// ============================================================
//  CRM VSB — conexión con el servidor (Apps Script de VSB)
//  Misma clave, mismo token y mismo «dispositivo de confianza» que el CRM anterior.
//  La interfaz llama a crm()/crmW() con las acciones de su diseño y acá se traducen
//  a las acciones del servidor de VSB (ver vsb-datos.js).
// ============================================================
const VSB_URL = 'https://script.google.com/macros/s/AKfycbwovdDoOyb7WN-Hw-WpThWqpTCOWVHxuzaaTt1PH3lwiJ8ju_PigCFVgsEiRrbgE3dN/exec';
const _TOKEN = 'crm_token';
const _PUBLICAS = { loginPanel: 1, loginDispositivo: 1, olvidarDispositivo: 1, version: 1 };

// Llamada cruda al servidor de VSB. Va por POST: la clave, la llave del dispositivo y la sesión
// viajan en el cuerpo y no en la dirección (no quedan en el historial ni en registros).
async function vsbLlamar(params) {
    const token = !_PUBLICAS[params.action] ? sessionStorage.getItem(_TOKEN) : null;
    const body = new URLSearchParams({ ...(token ? { token } : {}), ...params });
    const ctrl = new AbortController(), espera = /^login/.test(params.action) ? 20000 : 60000;
    const to = setTimeout(() => ctrl.abort(), espera);
    try {
        const r = await fetch(VSB_URL, { method: 'POST', body, signal: ctrl.signal, referrerPolicy: 'no-referrer' });
        return await r.json();
    } catch (e) { throw new Error(e.name === 'AbortError' ? 'timeout' : 'red'); }
    finally { clearTimeout(to); }
}
const _esSesionVencida = r => r && r.ok === false && (r.error === 'auth' || /sesi[oó]n vencida|no autorizado/i.test(String(r.error || '')));

// Reingreso en silencio con el dispositivo de confianza (sin recargar ni perder lo que está en pantalla).
// El navegador queda reconocido desde el primer ingreso con la clave y vale 90 días desde el último uso;
// cada reingreso renueva ese plazo. Devuelve true (entró), false (hay que pedir la clave) o 'red' (sin conexión).
let _reloginVsb = null;
function vsbReloguear() {
    if (_reloginVsb) return _reloginVsb;
    _reloginVsb = (async () => {
        let llave = null;
        try { llave = localStorage.getItem('vsb_crm_dispositivo'); } catch (e) {}
        if (!llave) return false;
        for (let intento = 0; intento < 2; intento++) {
            try {
                const r = await vsbLlamar({ action: 'loginDispositivo', dispositivo: llave });
                if (r && r.ok && r.token) { sessionStorage.setItem(_TOKEN, r.token); return true; }
                if (r && r.error === 'dispositivo') { try { localStorage.removeItem('vsb_crm_dispositivo'); localStorage.removeItem('vsb_crm_ingresos'); } catch (e) {} }
                return false;
            } catch (e) { if (intento === 0) await new Promise(ok => setTimeout(ok, 1500)); }   // corte de red: un segundo intento
        }
        return 'red';
    })().finally(() => { _reloginVsb = null; });
    return _reloginVsb;
}
// Llamada con reintento si venció la sesión. El servidor rechaza una llamada sin sesión ANTES de hacer nada,
// así que repetirla después de volver a entrar no duplica: lo que se estaba guardando se guarda una sola vez.
async function vsb(params) {
    let r = await vsbLlamar(params);
    if (!_esSesionVencida(r) || _PUBLICAS[params.action]) return r;
    const re = await vsbReloguear();
    if (re === 'red') throw new Error('red');   // sin conexión no se pide la clave: el aviso es el de «sin conexión»
    if (re === true) r = await vsbLlamar(params);
    if (_esSesionVencida(r) && await vsbPedirClave()) r = await vsbLlamar(params);
    return r;
}
// Hay que entrar de nuevo. La pantalla de la clave aparece ENCIMA de todo, sin recargar, sin cambiar de sección
// y sin cerrar el formulario que estaba abierto. Devuelve una promesa que se cumple al entrar: quien estaba
// guardando espera ahí y después repite su guardado. La clave nunca se guarda (solo viaja al servidor).
let _esperaClave = null, _alEntrar = null;
function vsbPedirClave() {
    if (_esperaClave) return _esperaClave;
    try { localStorage.removeItem('sanou_panel_ok'); localStorage.removeItem('sanou_auth'); } catch (e) {}
    if (window.vsbBorrarCopiaLocal) vsbBorrarCopiaLocal();   // sin sesión válida no queda nada guardado en el navegador
    const b = document.body, enUso = !b.classList.contains('bloqueado');
    if (enUso) {
        b.classList.add('relogin');
        const el = id => document.getElementById(id), caja = el('lockCaja'), btn = el('claveBtn'), err = el('claveError');
        if (caja) caja.classList.remove('ok', 'verificando', 'error', 'sacudir');
        if (el('lockTitulo')) el('lockTitulo').textContent = 'Entrá de nuevo';
        if (el('lockSub')) el('lockSub').textContent = 'La sesión venció. Poné la clave y seguís donde estabas: lo que estabas cargando no se pierde.';
        if (btn) { btn.disabled = false; btn.textContent = 'Entrar'; }
        if (err) err.classList.remove('on');
    }
    const i = document.getElementById('claveInput');
    if (i) { i.value = ''; try { if (typeof pintarPuntosClave === 'function') pintarPuntosClave(false); } catch (e) {} i.focus(); }
    _esperaClave = new Promise(res => { _alEntrar = res; }).finally(() => { _esperaClave = null; _alEntrar = null; });
    return _esperaClave;
}

// ── Ingreso ──
// La interfaz manda la clave por «panel_login»; acá se manda tal cual al servidor de VSB (que la compara
// con PANEL_PASS) junto con la llave del dispositivo de confianza. Nunca se guarda la clave.
async function vsbLogin(clave) {
    const extra = window.confianza ? confianza.paramsLogin() : {};
    const r = await vsbLlamar({ action: 'loginPanel', clave, ...extra });
    if (r && r.ok && r.token) {
        if (window.confianza) confianza.ingresoOk(r);
        sessionStorage.setItem(_TOKEN, r.token);
        if (_alEntrar) _alEntrar(true);   // lo que estaba esperando la clave (un guardado, una lectura) sigue solo
        return { ok: true, token: 'vsb' };   // la interfaz guarda solo una marca, no la clave ni el token
    }
    return { ok: false, error: (r && r.error) || 'Clave incorrecta.' };
}
// Al abrir: si hay sesión en esta pestaña o el dispositivo es de confianza, entra directo
async function vsbSesionInicial() {
    // Operaciones del CRM anterior guardaba su sesión con otro nombre: se aprovecha si quedó abierta
    const vieja = sessionStorage.getItem('ops_crm_token');
    if (!sessionStorage.getItem(_TOKEN) && vieja) sessionStorage.setItem(_TOKEN, vieja);
    sessionStorage.removeItem('ops_crm_token');   // una sola vez: no queda una segunda copia de la sesión
    if (sessionStorage.getItem(_TOKEN)) return true;
    return (await vsbReloguear()) === true;
}
async function vsbSalir() {
    sessionStorage.removeItem(_TOKEN);
    sessionStorage.removeItem('ops_crm_token');
    if (window.confianza) await confianza.olvidar();
}
