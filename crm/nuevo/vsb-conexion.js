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

// Reingreso en silencio con el dispositivo de confianza (sin recargar ni perder lo que está en pantalla)
let _reloginVsb = null;
function vsbReloguear() {
    if (_reloginVsb) return _reloginVsb;
    _reloginVsb = (async () => {
        let llave = null, ingresos = 0;
        try { llave = localStorage.getItem('vsb_crm_dispositivo'); ingresos = Number(localStorage.getItem('vsb_crm_ingresos')) || 0; } catch (e) {}
        if (!llave || ingresos < 3) return false;
        try {
            const r = await vsbLlamar({ action: 'loginDispositivo', dispositivo: llave });
            if (r && r.ok && r.token) { sessionStorage.setItem(_TOKEN, r.token); return true; }
            if (r && r.error === 'dispositivo') { try { localStorage.removeItem('vsb_crm_dispositivo'); localStorage.removeItem('vsb_crm_ingresos'); } catch (e) {} }
        } catch (e) {}
        return false;
    })().finally(() => { _reloginVsb = null; });
    return _reloginVsb;
}
// Llamada con reintento si venció la sesión
async function vsb(params) {
    let r = await vsbLlamar(params);
    if (_esSesionVencida(r) && !_PUBLICAS[params.action] && await vsbReloguear()) r = await vsbLlamar(params);
    if (_esSesionVencida(r)) vsbPedirClave();
    return r;
}
// Sin sesión ni dispositivo de confianza: vuelve la pantalla de la clave arriba de todo (no se recarga nada)
function vsbPedirClave() {
    try { localStorage.removeItem('sanou_panel_ok'); localStorage.removeItem('sanou_auth'); } catch (e) {}
    if (window.vsbBorrarCopiaLocal) vsbBorrarCopiaLocal();   // sin sesión válida no queda nada guardado en el navegador
    document.body.classList.add('bloqueado');
    const i = document.getElementById('claveInput'); if (i) { i.value = ''; i.focus(); }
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
    return vsbReloguear();
}
async function vsbSalir() {
    sessionStorage.removeItem(_TOKEN);
    sessionStorage.removeItem('ops_crm_token');
    if (window.confianza) await confianza.olvidar();
}
