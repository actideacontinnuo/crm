// ══════════════════════════════════════
// CONSTANTS
// ══════════════════════════════════════
// EJEC_LIST/PERSONAS_EJECUTIVO/PERSONAS_PROPIETARIO arrancan con este respaldo
// fijo (primer render, antes de que cargue el roster real) y luego se
// SOBREESCRIBEN con los usuarios reales del sistema (Rol=ejecutivo, Activo=sí)
// — ver _cargarRosterEjecutivos() más abajo. Dar de alta un ejecutivo nuevo lo
// habilita solo en Propietario/Ejec. de cuenta/Ejec. asignado, sin tocar código.
let EJEC_LIST = ['Natalia Gama', 'Ximena', 'Alexia'];
const EJEC_COL_FIJO = { 'Natalia Gama': '#CC2200', 'Ximena': '#1A6B3C', 'Alexia': '#A0620A' };
const EJEC_COL_PALETA = ['#0055AA', '#7A3FA0', '#0E7C7B', '#B5651D', '#6B4226', '#2E5E4E'];
let EJEC_COL = { ...EJEC_COL_FIJO };

// ── Roles comerciales y comisión (Brief v2) ──────────────────
// Rosters por rol:
//  - Propietario: el roster de ejecutivos + Eduardo/Alfredo (socios, fijos) + Externo
//  - Ejec. de cuenta / asignado: solo ejecutivos reales (roster dinámico)
const NATALIA_ID = 'Natalia Gama';
const PROPIETARIOS_ESPECIALES = ['Eduardo Gama', 'Alfredo'];
const PROPIETARIO_EXTERNO = 'Externo';
let PERSONAS_EJECUTIVO   = [...EJEC_LIST];
let PERSONAS_PROPIETARIO = [...PERSONAS_EJECUTIVO, ...PROPIETARIOS_ESPECIALES, PROPIETARIO_EXTERNO];
// Bono en OPs: siempre manual y solo para estas ejecutivas
const BONO_ELEGIBLES = ['Alexia', 'Ximena'];

// Trae el roster real de ejecutivos (usuarios del sistema, Rol=ejecutivo,
// Activo=sí) y reconstruye EJEC_LIST/PERSONAS_EJECUTIVO/PERSONAS_PROPIETARIO a
// partir de él. Se llama una vez al iniciar sesión (ver DOMContentLoaded) —
// si la base de datos falla, se quedan los respaldos fijos de arriba, la app no se rompe.
async function _cargarRosterEjecutivos() {
  try {
    const roster = await db.roster.ejecutivos();
    if (!Array.isArray(roster) || !roster.length) return;
    EJEC_LIST = roster;
    PERSONAS_EJECUTIVO = [...roster];
    PERSONAS_PROPIETARIO = [...roster, ...PROPIETARIOS_ESPECIALES, PROPIETARIO_EXTERNO];
    // Color estable para cada ejecutivo — los 3 originales conservan el suyo;
    // uno nuevo toma el siguiente color libre de la paleta (determinístico por
    // posición, no aleatorio, para que no cambie de color entre recargas).
    const nuevos = roster.filter(n => !EJEC_COL_FIJO[n]);
    const colorMap = { ...EJEC_COL_FIJO };
    nuevos.forEach((n, i) => { colorMap[n] = EJEC_COL_PALETA[i % EJEC_COL_PALETA.length]; });
    EJEC_COL = colorMap;
  } catch (_) {
    // la base de datos no respondió — se sigue con el respaldo fijo, sin romper la app.
  }
}

// "Oficina total": Natalia (admin) y Oscar (administración no-especial). Ven y
// editan TODO en el CRM (espeja esOficinaTotal del backend). Eduardo/Alfredo son
// administración pero propietarios especiales → NO son oficina total.
function esOficinaTotal(user) {
  if (!user) return false;
  if (user.role === 'admin') return true;
  if (user.role !== 'administracion') return false;
  const ident = user.ejec || user.nombre || '';
  return !PROPIETARIOS_ESPECIALES.includes(ident) && !PROPIETARIOS_ESPECIALES.includes(user.nombre);
}
function soyOficinaTotal() { return esOficinaTotal(typeof sesionActual === 'function' ? sesionActual() : null); }

// Opciones <option> para un <select> a partir de un roster
function personaOptions(sel, roster) {
  const list = roster || PERSONAS_PROPIETARIO;
  return '<option value="">— Selecciona —</option>' +
    list.map(n => `<option value="${esc(n)}"${n === sel ? ' selected' : ''}>${esc(n)}</option>`).join('');
}

// Comisión según las reglas §3 (espejo EXACTO de aplicarReglasComision en
// api/_roles.js — el Ejecutivo de cuenta ya no es una elección independiente,
// se deriva del Propietario, así que esta función solo necesita 'propietario').
function calcComision(propietario, esApollo, comisionManual) {
  // Apollo solo fija Natalia como propietaria por default; la comisión sale de las mismas reglas.
  const prop = (esApollo && !propietario) ? NATALIA_ID : propietario;
  if (prop === PROPIETARIO_EXTERNO) {
    const m = (comisionManual !== undefined && comisionManual !== '' && comisionManual !== null) ? Number(comisionManual) : null;
    return { comision: m, texto: 'Regla 5 · Propietario Externo — comisión manual (captúrala abajo)' };
  }
  if (prop && PROPIETARIOS_ESPECIALES.includes(prop))
    return { comision: 0, texto: 'Regla 3 · Propietario especial — Ejec. de cuenta = Natalia. Su 7.5% NO se paga: se queda como utilidad.' };
  if (prop && PERSONAS_EJECUTIVO.includes(prop))
    return { comision: 15, texto: 'Regla 2 · Propietario = Ejecutivo de cuenta — comisión 15% + bono manual al cierre' };
  return { comision: null, texto: 'Regla 4 · Sin propietario asignado — comisión no gestionada por el sistema' };
}

// Deriva el Ejecutivo de cuenta a partir del Propietario (arquitectura
// confirmada: el propietario de la cuenta ES el ejecutivo de cuenta, excepto
// Eduardo/Alfredo → siempre Natalia). Espejo de aplicarReglasComision.
// 'Externo' es la única excepción: arranca en Natalia pero es editable (no se
// bloquea el select en ese caso — ver refrescarComision/_refrescarEjecCuentaDerivada).
function _ejecCuentaDe(propietario) {
  if (propietario && PROPIETARIOS_ESPECIALES.includes(propietario)) return NATALIA_ID;
  if (propietario && PERSONAS_EJECUTIVO.includes(propietario)) return propietario;
  if (propietario === PROPIETARIO_EXTERNO) return NATALIA_ID;
  return '';
}

// Refresca el preview de comisión de un modal (prefijo 'np' o 'nc'). El
// Ejecutivo de cuenta SIEMPRE se deriva aquí — el select queda bloqueado
// (nunca es una selección manual independiente, ni siquiera momentáneamente).
function refrescarComision(prefix) {
  const propSel = document.getElementById(prefix + '-propietario');
  const ejcSel  = document.getElementById(prefix + '-ejeccuenta');
  const esApollo = prefix === 'np' && (document.getElementById('np-fuente')?.value === 'Apollo');

  // Apollo: Propietario = Natalia por default (si aún no se eligió otro)
  if (propSel && esApollo && !propSel.value) propSel.value = NATALIA_ID;
  const prop = propSel?.value || '';
  const esExterno = prop === PROPIETARIO_EXTERNO;
  const ejc  = _ejecCuentaDe(prop);

  if (ejcSel) {
    if (!ejcSel.value) ejcSel.value = ejc; // solo precarga si aún no hay selección
    // 'Externo': arranca en Natalia pero es editable. Los demás casos se
    // siguen bloqueando (el ejec. de cuenta se deriva, no se elige a mano).
    ejcSel.disabled = !esExterno;
    ejcSel.style.background = esExterno ? '' : 'var(--cream)';
    ejcSel.style.color      = esExterno ? '' : 'var(--gray400)';
    ejcSel.style.cursor     = esExterno ? '' : 'not-allowed';
    ejcSel.title = esExterno
      ? 'Propietario Externo: el Ejecutivo de cuenta arranca en Natalia pero se puede cambiar.'
      : 'Se asigna automáticamente: el Ejecutivo de cuenta es siempre el Propietario (Natalia si el propietario es un socio).';
  }

  // Campo de % manual — solo visible/relevante cuando el propietario es Externo.
  const comEl = document.getElementById(prefix + '-comision-manual-wrap');
  const comInput = document.getElementById(prefix + '-comision-manual');
  if (comEl) comEl.style.display = esExterno ? 'block' : 'none';

  const r = calcComision(prop, esApollo, comInput?.value);
  const el = document.getElementById(prefix + '-comision-preview');
  if (el) {
    const pct = r.comision === null ? '—' : r.comision + '%';
    el.innerHTML = `<span style="font-family:'JetBrains Mono',monospace;font-size:11px;color:var(--gray400)">COMISIÓN: <strong style="color:${r.comision ? 'var(--green)' : 'var(--gray400)'}">${pct}</strong> · ${esc(r.texto)}</span>`;
  }
  if (prefix === 'nc') _actualizarCodigoCliente();
}

// Igual que refrescarComision, pero para modales de EDICIÓN (Editar Cliente,
// Editar OP) que no muestran preview de comisión — solo bloquea/deriva el
// Ejecutivo de cuenta a partir del Propietario, para no contradecir en la UI
// lo que el backend ya fuerza al guardar.
function _refrescarEjecCuentaDerivada(prefix) {
  const propSel = document.getElementById(prefix + '-propietario');
  const ejcSel  = document.getElementById(prefix + '-ejeccuenta');
  const ejc = _ejecCuentaDe(propSel?.value || '');
  if (ejcSel) {
    ejcSel.value = ejc;
    ejcSel.disabled = true;
    ejcSel.style.background = 'var(--cream)';
    ejcSel.style.color      = 'var(--gray400)';
    ejcSel.style.cursor     = 'not-allowed';
    ejcSel.title = 'Se asigna automáticamente: el Ejecutivo de cuenta es siempre el Propietario (Natalia si el propietario es un socio).';
  }
}

// Puebla los 3 selects de roles de un modal (prefijo 'np' o 'nc') si están vacíos,
// respetando lo ya seleccionado (p. ej. al convertir un prospecto).
function _initRolesModal(prefix) {
  const pel = document.getElementById(prefix + '-propietario');
  if (pel) pel.innerHTML = personaOptions(pel.value, PERSONAS_PROPIETARIO);
  const cel = document.getElementById(prefix + '-ejeccuenta');
  if (cel) cel.innerHTML = personaOptions(cel.value, PERSONAS_EJECUTIVO);
  const ael = document.getElementById(prefix + '-ejecasignado');
  if (ael) ael.innerHTML = personaOptions(ael.value, PERSONAS_EJECUTIVO);
  refrescarComision(prefix);
  if (prefix === 'nc') _actualizarCodigoCliente();
}

// Código de cliente — SOLO PREVIEW en pantalla mientras se llena el formulario.
// La autoridad real es el backend (api/clientes.js _generarCodigoCliente):
// el servidor SIEMPRE recalcula el código con su propio reloj al crear y
// descarta cualquier 'codigo' recibido — este preview nunca se envía como
// dato definitivo. Formato confirmado: RFC(3)-EJEC. DE CUENTA(3)-DDMMAA.
function codigoCliente(rfc, ejecCuenta, fecha) {
  const r = (rfc || 'XXX').replace(/[^A-Za-z0-9]/g, '').toUpperCase().slice(0, 3) || 'XXX';
  const e = (ejecCuenta || 'EJE').replace(/[^A-Za-z]/g, '').toUpperCase().slice(0, 3) || 'EJE';
  const d = fecha ? new Date(fecha) : new Date();
  const dd = String(d.getDate()).padStart(2, '0');
  const mm = String(d.getMonth() + 1).padStart(2, '0');
  const yy = String(d.getFullYear()).slice(2);
  return `${r}-${e}-${dd}${mm}${yy}`;
}

function _actualizarCodigoCliente() {
  const rfc = document.getElementById('nc-rfc')?.value || '';
  const ejc = document.getElementById('nc-ejeccuenta')?.value || '';
  const prev = document.getElementById('nc-codigo-preview');
  if (prev) prev.textContent = 'CÓDIGO DE CLIENTE: ' + codigoCliente(rfc, ejc);
}




// ══════════════════════════════════════
// ÍCONOS SVG — set del diseño de referencia (+ extras del CRM)
// ══════════════════════════════════════
function icoHTML(n, s) {
  const I = {
    grid: '<rect x="3" y="3" width="7" height="7" rx="1.5"/><rect x="14" y="3" width="7" height="7" rx="1.5"/><rect x="3" y="14" width="7" height="7" rx="1.5"/><rect x="14" y="14" width="7" height="7" rx="1.5"/>',
    target: '<circle cx="12" cy="12" r="9"/><circle cx="12" cy="12" r="5"/><circle cx="12" cy="12" r="1.4" fill="currentColor"/>',
    building: '<rect x="4" y="3" width="16" height="18" rx="1.5"/><path d="M9 8h2M13 8h2M9 12h2M13 12h2M9 16h2M13 16h2"/>',
    box: '<path d="M21 8l-9-5-9 5 9 5 9-5zM3 8v8l9 5 9-5V8M12 13v8"/>',
    file: '<path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8z"/><path d="M14 3v5h5M9 13h6M9 17h6"/>',
    ticket: '<path d="M3 9a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2 2 2 0 0 0 0 4 2 2 0 0 1-2 2H5a2 2 0 0 1-2-2 2 2 0 0 0 0-4z"/><path d="M13 7v10"/>',
    wallet: '<path d="M3 7a2 2 0 0 1 2-2h13a1 1 0 0 1 1 1v2"/><path d="M3 7v10a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7a1 1 0 0 0-1-1H5a2 2 0 0 1-2-2z"/><circle cx="16" cy="13" r="1.3" fill="currentColor"/>',
    truck: '<path d="M3 6a1 1 0 0 1 1-1h10v11H3z"/><path d="M14 8h4l3 3v4h-7z"/><circle cx="7" cy="18" r="2"/><circle cx="17" cy="18" r="2"/>',
    chart: '<path d="M4 20V10M10 20V4M16 20v-7M22 20H2"/>',
    search: '<circle cx="11" cy="11" r="7"/><path d="M21 21l-4-4"/>',
    bell: '<path d="M18 8a6 6 0 1 0-12 0c0 7-3 9-3 9h18s-3-2-3-9"/><path d="M13.7 21a2 2 0 0 1-3.4 0"/>',
    plus: '<path d="M12 5v14M5 12h14"/>',
    download: '<path d="M12 3v12M7 11l5 5 5-5M5 21h14"/>',
    cal: '<rect x="3" y="4" width="18" height="17" rx="2"/><path d="M3 9h18M8 2v4M16 2v4"/>',
    user: '<circle cx="12" cy="8" r="4"/><path d="M4 21c0-4 4-6 8-6s8 2 8 6"/>',
    users: '<circle cx="9" cy="8" r="3.5"/><path d="M2.5 20c0-3.5 3-5.5 6.5-5.5s6.5 2 6.5 5.5"/><circle cx="17" cy="9" r="2.8"/><path d="M17.5 14.6c2.4.4 4 2 4 4.4"/>',
    arrowup: '<path d="M12 19V5M6 11l6-6 6 6"/>',
    trend: '<path d="M3 17l6-6 4 4 8-8M15 7h6v6"/>',
    alert: '<path d="M12 9v4M12 17h.01M10.3 3.9 1.8 18a2 2 0 0 0 1.7 3h17a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0z"/>',
    edit: '<path d="M12 20h9M16.5 3.5a2.1 2.1 0 0 1 3 3L8 18l-4 1 1-4z"/>',
    check: '<path d="M20 6L9 17l-5-5"/>',
    x: '<path d="M18 6 6 18M6 6l12 12"/>',
    eye: '<path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7-10-7-10-7z"/><circle cx="12" cy="12" r="3"/>',
    phone: '<path d="M22 16.9v3a2 2 0 0 1-2.2 2 19.8 19.8 0 0 1-8.6-3 19.5 19.5 0 0 1-6-6 19.8 19.8 0 0 1-3-8.7A2 2 0 0 1 4.1 2h3a2 2 0 0 1 2 1.7 12.8 12.8 0 0 0 .7 2.8 2 2 0 0 1-.5 2.1L8.1 9.9a16 16 0 0 0 6 6l1.3-1.3a2 2 0 0 1 2.1-.4 12.8 12.8 0 0 0 2.8.7 2 2 0 0 1 1.7 2z"/>',
    mail: '<rect x="2" y="4" width="20" height="16" rx="2"/><path d="M2 7l10 6 10-6"/>',
    doc: '<path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8z"/><path d="M14 3v5h5"/>',
    clip: '<path d="M21.4 11.05l-9.19 9.19a6 6 0 0 1-8.49-8.49l9.2-9.19a4 4 0 0 1 5.65 5.66l-9.2 9.19a2 2 0 0 1-2.82-2.83l8.49-8.48"/>',
    shield: '<path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z"/><path d="M9 12l2 2 4-4"/>',
    key: '<circle cx="7.5" cy="15.5" r="4.5"/><path d="M10.8 12.2 21 2M15 7l3 3M18 4l2 2"/>',
    lock: '<rect x="4" y="11" width="16" height="10" rx="2"/><path d="M8 11V7a4 4 0 0 1 8 0v4"/>',
    unlock: '<rect x="4" y="11" width="16" height="10" rx="2"/><path d="M8 11V7a4 4 0 0 1 7.7-1.5"/>',
    trash: '<path d="M3 6h18M8 6V4a1 1 0 0 1 1-1h6a1 1 0 0 1 1 1v2M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6M10 11v6M14 11v6"/>',
    logout: '<path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4M16 17l5-5-5-5M21 12H9"/>',
    send: '<path d="M22 2 11 13M22 2l-7 20-4-9-9-4z"/>',
    clock: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 3"/>',
    save: '<path d="M19 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11l5 5v11a2 2 0 0 1-2 2z"/><path d="M17 21v-8H7v8M7 3v5h8"/>',
  };
  const size = s || 16;
  return `<svg width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" style="display:inline-block;vertical-align:-3px">${I[n] || ''}</svg>`;
}

const COT_SECS = [
  { id: 'audio',    label: 'AUDIO, VIDEO E ILUMINACIÓN' },
  { id: 'esceno',   label: 'ESCENOGRAFÍA Y MONTAJE' },
  { id: 'logistica',label: 'LOGÍSTICA Y COORDINACIÓN' },
  { id: 'catering', label: 'CATERING Y COFFEE BREAK' },
  { id: 'otros',    label: 'OTROS CONCEPTOS' },
];

const PROVS = [
  'SoundPro MX','Lumina Eventos','Decora Studio','EventFood MX',
  'AV Professionals','TransportesCorp','Otro / Sin asignar',
];

// ══════════════════════════════════════
// GLOBAL STATE
// ══════════════════════════════════════
const STATE = {
  // Selected record IDs for detail/edit modals
  selOP: null,
  selCot: null,
  selPago: null,
  selProsp: null,
  convirtiendoProspecto: null, // id del prospecto SOLO cuando se convierte a cliente
  selCliente: null,
  selProv: null,
  selCaso: null,
  selDeuda: null,

  // View filters
  opTabFilter: 'todas',
  deudasFilter: 'todos',
  prospView: 'tabla',   // 'tabla' | 'kanban'
  opTab: 'activas',
  pagosTab: 'cobros',

  // Cotizador editor state
  cotEditor: {
    id: null,       // existing cot id when editing
    opId: null,
    clienteId: null,
    ejec: 'Natalia Gama',
    secciones: { audio: [], esceno: [], logistica: [], catering: [], otros: [] },
    fee: 15,
  },

  // Comercial / reportes period
  objVista: 'anual',
  rpPeriodo: 'mes',
};

// ══════════════════════════════════════
// UTILITIES
// ══════════════════════════════════════
function fmx(n) {
  return '$' + Math.round(n || 0).toLocaleString('es-MX');
}

// Escapa HTML para que texto guardado por un usuario (nombres, notas, etc.)
// nunca se interprete como código al insertarse con innerHTML — previene XSS.
// Escapa también comillas: el código las usa dentro de atributos (value="...", onclick="...('...')")
// y textContent→innerHTML por sí solo NO escapa comillas, así que se hace a mano.
const _ESC_MAP = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
function esc(str) {
  if (str === null || str === undefined) return '';
  return String(str).replace(/[&<>"']/g, ch => _ESC_MAP[ch]);
}

function pct(a, b) {
  return b ? Math.round((a / b) * 100) : 0;
}

function uid() {
  return Date.now().toString(36) + Math.random().toString(36).substr(2, 4);
}

function toast(msg, col = 'green') {
  const t = document.getElementById('toast');
  t.textContent = msg;
  t.className = 'toast' + (col === 'red' ? ' err' : '');
  t.classList.add('show');
  setTimeout(() => t.classList.remove('show'), 2800);
}

function pillHTML(status) {
  const map = {
    'Nuevo': 'nuevo', 'Contactado': 'contactado', 'En conversación': 'contactado',
    'Listo p/ cotizar': 'listo', 'En Producción': 'produccion', 'Ejecutado': 'ejecutado',
    'Pendiente': 'pendiente', 'Vencido': 'vencido',
    'Pagado': 'pagado', 'Parcial': 'parcial',
    'Activo': 'activo', 'Bloqueado': 'bloqueado',
    'Aceptada': 'aprobado', 'Enviada': 'pendiente', 'Rechazada': 'vencido',
    'Aprobado': 'aprobado', 'Pendiente aprobación': 'pendiente',
    'Abierto': 'vencido', 'En proceso': 'pendiente', 'Cerrado': 'cerrado',
    'Cancelado': 'cerrado',
    'Perdido': 'vencido', 'Convertido': 'aprobado',
  };
  return `<span class="pill ${map[status] || 'nuevo'}"><span class="pill-dot"></span>${status}</span>`;
}

function genCodigo(cliente) {
  // e.g. HTGNAT010426  — first 6 chars of código prefix + ddmmyy
  const d = new Date();
  const dd = String(d.getDate()).padStart(2, '0');
  const mm = String(d.getMonth() + 1).padStart(2, '0');
  const yy = String(d.getFullYear()).slice(2);
  // Use first 3 letters of nombre + first 3 of razon or 'XXX'
  const n = (cliente.nombre || 'XXX').replace(/\s/g, '').toUpperCase().substring(0, 3);
  const r = (cliente.razon || 'XXX').replace(/\s/g, '').toUpperCase().substring(0, 3);
  return n + r + dd + mm + yy;
}

// Número de OP — SOLO PREVIEW en pantalla mientras se llena el formulario.
// La autoridad real es el backend (api/ops.js _generarNumeroOP): el servidor
// SIEMPRE recalcula {código del cliente}-{consecutivo real} al crear y
// descarta cualquier 'numero' recibido — este preview nunca se envía como
// dato definitivo. Se asigna UNA vez y ya no cambia (no lleva ejecutivo ni
// versión — eso se ve aparte en pantalla).
// Vista previa del nombre de OP: 3 primeros caracteres del RFC + 3 del ejecutivo de cuenta
// (mismo cálculo que el servidor, api/_opnombre.js; el servidor es quien lo asigna de verdad).
function buildOPNum(cliente, allOps) {
  const limpia = (s, letras) => String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(letras ? /[^A-Za-z]/g : /[^A-Za-z0-9]/g, '').toUpperCase();
  const base = (limpia(cliente?.rfc, false).slice(0, 3) || 'XXX') + (limpia(cliente?.ejecCuenta, true).slice(0, 3) || 'EJE');
  const usados = new Set((allOps || []).map(o => o.numero));
  for (let n = 1; ; n++) { const c = n === 1 ? base : `${base}-${String(n).padStart(2, '0')}`; if (!usados.has(c)) return c; }
}

// ══════════════════════════════════════
// DATA LOOKUP HELPERS (use cached lists)
// ══════════════════════════════════════
async function getClienteById(id) {
  const list = await db.clientes.list();
  return list.find(c => c.id === id) || null;
}

async function getOPById(id) {
  const list = await db.ops.list();
  return list.find(o => o.id === id) || null;
}

async function getProvById(id) {
  const list = await db.proveedores.list();
  return list.find(p => p.id === id) || null;
}

async function getCotById(id) {
  const list = await db.cotizaciones.list();
  return list.find(c => c.id === id) || null;
}

// ══════════════════════════════════════
// SPINNER
// ══════════════════════════════════════
function showSpinner() {
  document.getElementById('global-spinner').classList.add('show');
}
function hideSpinner() {
  document.getElementById('global-spinner').classList.remove('show');
}

// ══════════════════════════════════════
// NAVIGATION
// ══════════════════════════════════════
// ── Menú lateral como cajón (tableta y celular) ──
function _sidebarModoCajon() { return window.matchMedia('(max-width:1100px)').matches; }
function toggleSidebar() {
  const sb = document.getElementById('sidebar');
  if (!sb) return;
  sb.classList.contains('open') ? cerrarSidebar() : abrirSidebar();
}
function abrirSidebar() {
  const sb = document.getElementById('sidebar'), bd = document.getElementById('sidebar-backdrop'), bt = document.getElementById('btn-menu');
  if (!sb) return;
  sb.classList.add('open');
  if (bd) bd.classList.add('show');
  if (bt) { bt.setAttribute('aria-expanded', 'true'); bt.setAttribute('aria-label', 'Cerrar menú de navegación'); }
  if (_sidebarModoCajon()) document.body.style.overflow = 'hidden';
}
function cerrarSidebar() {
  const sb = document.getElementById('sidebar'), bd = document.getElementById('sidebar-backdrop'), bt = document.getElementById('btn-menu');
  if (!sb || !sb.classList.contains('open')) return;
  sb.classList.remove('open');
  if (bd) bd.classList.remove('show');
  if (bt) { bt.setAttribute('aria-expanded', 'false'); bt.setAttribute('aria-label', 'Abrir menú de navegación'); }
  if (!document.querySelector('.modal-overlay.open')) document.body.style.overflow = '';
}
document.addEventListener('keydown', e => { if (e.key === 'Escape') cerrarSidebar(); });
window.addEventListener('resize', () => { if (!_sidebarModoCajon()) cerrarSidebar(); });

// ── Que los controles que son <div> también se puedan usar con teclado (Enter o Espacio) ──
function habilitarTecladoEnControles() {
  document.querySelectorAll('.nav-item[onclick], .u-avatar[onclick], .t-logo[onclick]').forEach(el => {
    if (el.dataset.kb) return;
    el.dataset.kb = '1';
    el.setAttribute('role', 'button');
    el.setAttribute('tabindex', '0');
    el.addEventListener('keydown', e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); el.click(); } });
  });
}
document.addEventListener('DOMContentLoaded', habilitarTecladoEnControles);

function nav(view) {
  cerrarSidebar();
  document.querySelectorAll('.view').forEach(v => v.classList.remove('active'));
  document.querySelectorAll('.nav-item').forEach(n => n.classList.remove('active'));

  const el = document.getElementById('view-' + view);
  if (el) {
    el.classList.add('active');
    const m = document.getElementById('mainArea');
    if (m) { m.style.animation = 'none'; m.offsetHeight; m.style.animation = 'fadeUp .3s ease'; }
  }

  document.querySelectorAll('.nav-item').forEach(n => {
    const oc = n.getAttribute('onclick') || '';
    if (oc.includes(`'${view}'`)) n.classList.add('active');
  });

  window.scrollTo({ top: 0, behavior: 'smooth' });

  const renders = {
    dashboard: renderDashboard,
    prospectos: renderProspectos,
    clientes: renderClientes,
    ops: renderOPs,
    controlpagos: renderControlPagos,
    cotizaciones: renderCotizaciones,
    pagos: renderPagos,
    proveedores: renderProveedores,
    comercial: renderComercial,
    reportes: renderReportes,
    casos: renderCasos,
    marketing: renderMarketing,
  };
  if (renders[view]) renders[view]();
  updateBadges();
}

// ══════════════════════════════════════
// MODALS
// ══════════════════════════════════════
function openM(name) {
  const el = document.getElementById('m-' + name);
  if (el) { el.classList.add('open'); document.body.style.overflow = 'hidden'; }

  if (name === 'nuevo-prospecto') { _initRolesModal('np'); }
  if (name === 'nuevo-cliente')   { _initRolesModal('nc'); }
  if (name === 'nueva-op') { _populateClienteSelectNuevaOP(); _previewOPNum(); }
  if (name === 'cotizador') { populateCotSelects(); }
  if (name === 'deudas') { renderDeudasModal(); }
  if (name === 'nuevo-pago') { _refreshPagoOPSelect(); }
  if (name === 'nueva-deuda') { _refreshDeudaSelects(); }
  if (name === 'nuevo-caso') { _refreshCasoSelects(); }
  if (name === 'nuevo-ticket') { _refreshTicketCotSelect(); }
}

function closeM(name) {
  const el = document.getElementById('m-' + name);
  if (el) { el.classList.remove('open'); document.body.style.overflow = ''; }
}

// Close modal when clicking overlay background
document.addEventListener('click', e => {
  if (e.target.classList.contains('modal-overlay')) {
    e.target.classList.remove('open');
    document.body.style.overflow = '';
  }
});

// ══════════════════════════════════════
// SELECT POPULATION HELPERS
// ══════════════════════════════════════
async function _populateClienteSelectNuevaOP() {
  const list = await db.clientes.list();
  const s = document.getElementById('op-cliente');
  if (s) s.innerHTML = list.map(c => `<option value="${c.id}">${esc(c.nombre)}</option>`).join('');
  _previewOPNum();
}

async function _previewOPNum() {
  const s = document.getElementById('op-cliente');
  if (!s) return;
  const [ops, cliente] = await Promise.all([db.ops.list(), getClienteById(s.value)]);
  const num = buildOPNum(cliente, ops);
  const el = document.getElementById('op-num-prev');
  if (el) el.value = num;
}

// #3 Todas las OPs incluyen IVA (16%). La OP se CAPTURA con el total (con IVA)
// y el sistema desglosa el subtotal (÷1.16) y el IVA. Internamente se guarda
// SIEMPRE el subtotal sin IVA en 'cotizado' (única fuente de verdad para
// Utilidad/Dashboard/Reportes) — solo cambia lo que se teclea y cómo se ve.
const IVA_RATE = 0.16;
// Total con IVA → subtotal neto sin IVA (redondeado a 2 decimales).
function netoSinIva(total) { return Math.round(((Number(total) || 0) / (1 + IVA_RATE)) * 100) / 100; }
// Subtotal neto → total con IVA (para mostrar en formularios de edición).
function totalConIva(neto) { return Math.round(((Number(neto) || 0) * (1 + IVA_RATE)) * 100) / 100; }

// Preview de la OP: se teclea el TOTAL con IVA y se muestra el desglose.
function _previewOPIva() {
  const total = parseFloat(document.getElementById('op-monto')?.value) || 0;
  const neto = netoSinIva(total);
  const iva  = total - neto;
  const el = document.getElementById('op-iva-prev');
  const lbl = document.getElementById('op-iva-label');
  if (lbl) lbl.textContent = 'DESGLOSE';
  if (el) el.textContent = total ? `Subtotal: ${fmx(neto)}  ·  IVA 16%: ${fmx(iva)}` : '';
}

// Mismo desglose para el modal de Editar OP.
function _previewEopIva() {
  const total = parseFloat(document.getElementById('eop-monto')?.value) || 0;
  const neto = netoSinIva(total);
  const el = document.getElementById('eop-iva-prev');
  if (el) el.textContent = total ? `Subtotal: ${fmx(neto)}  ·  IVA 16%: ${fmx(total - neto)}` : '';
}

// Monto de EFECTIVO de una deuda a proveedor = lo que realmente se le paga
// (con IVA, como la factura). Las vistas de flujo (Proveedores "por pagar",
// Control de Pagos) usan esto; el Estado de Resultados usa 'monto' (neto sin
// IVA). Deudas viejas no tienen 'montoConIva' → se cae al 'monto' guardado.
function efectivoDeuda(d) {
  return (d && d.montoConIva != null) ? d.montoConIva : (d?.monto || 0);
}

// Preview en vivo del gasto de proveedor: se captura CON IVA (factura) y se
// muestra el IVA y el neto sin IVA — que es el que cuenta para la utilidad.
// El neto definitivo lo deriva el servidor (api/deudas.js); esto es solo la
// vista previa para quien captura, mismo patrón que _previewOPIva.
function _previewDeudaIva() {
  const conIva = parseFloat(document.getElementById('nd-monto')?.value) || 0;
  const box = document.getElementById('nd-iva-prev');
  if (!box) return;
  if (!conIva) { box.style.display = 'none'; box.innerHTML = ''; return; }
  const neto = conIva / (1 + IVA_RATE);
  const iva  = conIva - neto;
  box.style.display = 'block';
  box.innerHTML =
    `<div style="display:flex;justify-content:space-between;color:var(--gray600)"><span>IVA 16%</span><span>${fmx(iva)}</span></div>` +
    `<div style="display:flex;justify-content:space-between;color:var(--green);font-weight:700;margin-top:3px"><span>Neto sin IVA → utilidad</span><span>${fmx(neto)}</span></div>`;
}

// ── Abonar a una deuda existente — la ÚNICA forma correcta de registrar un
// pago a proveedor (ver api/deudas.js POST /:id/abonar). Corrige el bug real:
// antes cada pago (aunque fuera parcial) creaba una deuda NUEVA en vez de
// abonar a la existente, duplicando el costo en la Utilidad y el Dashboard.
async function abrirAbonoDeuda(deudaId) {
  showSpinner();
  let deudas, provs, ops;
  try {
    [deudas, provs, ops] = await Promise.all([db.deudas.list(), db.proveedores.list(), db.ops.list()]);
  } catch (e) {
    toast('Error al cargar la deuda', 'red');
    return;
  } finally {
    hideSpinner();
  }
  const d = deudas.find(x => x.id === deudaId);
  if (!d) { toast('No se encontró la deuda', 'red'); return; }
  if ((d.debemosConIva ?? 0) <= 0) { toast('Esta deuda ya está pagada por completo', 'amber'); return; }

  STATE.selDeuda = deudaId;
  const prov = provs.find(p => p.id === d.provId) || {};
  const op   = ops.find(o => o.id === d.opId) || {};

  document.getElementById('ab-title').textContent = `${prov.nombre || '—'} · ${d.concepto || ''}`;
  document.getElementById('ab-kpis').innerHTML = `
    <div class="info-cell" style="text-align:center"><div class="info-cell-label">COTIZACIÓN</div><div style="font-family:'Bebas Neue',cursive;font-size:20px">${fmx(efectivoDeuda(d))}</div></div>
    <div class="info-cell" style="text-align:center;background:var(--green-dim);border:1px solid var(--green-bdr)"><div class="info-cell-label" style="color:var(--green)">PAGADO</div><div style="font-family:'Bebas Neue',cursive;font-size:20px;color:var(--green)">${fmx(d.pagadoConIva || 0)}</div></div>
    <div class="info-cell" style="text-align:center;background:var(--red-dim);border:1px solid var(--red-border)"><div class="info-cell-label" style="color:var(--red)">DEBEMOS</div><div style="font-family:'Bebas Neue',cursive;font-size:20px;color:var(--red)">${fmx(d.debemosConIva)}</div></div>`;
  document.getElementById('ab-monto').value = '';
  document.getElementById('ab-monto').max = d.debemosConIva;
  const prev = document.getElementById('ab-iva-prev'); if (prev) { prev.style.display = 'none'; prev.innerHTML = ''; }
  if (op.id) document.getElementById('ab-title').textContent += ` · ${op.numero || ''}`;

  openM('abono-deuda');
}

function _previewAbonoIva() {
  const conIva = parseFloat(document.getElementById('ab-monto')?.value) || 0;
  const box = document.getElementById('ab-iva-prev');
  if (!box) return;
  if (!conIva) { box.style.display = 'none'; box.innerHTML = ''; return; }
  const neto = conIva / (1 + IVA_RATE);
  const iva  = conIva - neto;
  box.style.display = 'block';
  box.innerHTML =
    `<div style="display:flex;justify-content:space-between;color:var(--gray600)"><span>IVA 16%</span><span>${fmx(iva)}</span></div>` +
    `<div style="display:flex;justify-content:space-between;color:var(--green);font-weight:700;margin-top:3px"><span>Neto sin IVA</span><span>${fmx(neto)}</span></div>`;
}

async function guardarAbonoDeuda() {
  const id = STATE.selDeuda;
  if (!id) return;
  const monto = parseFloat(document.getElementById('ab-monto')?.value) || 0;
  if (monto <= 0) { toast('Captura un monto válido', 'red'); return; }

  showSpinner();
  try {
    await db.deudas.abonar(id, monto);
    closeM('abono-deuda');
    toast('✓ Abono registrado');
    // Refresca cualquier vista que esté mostrando deudas en este momento —
    // ninguna requiere F5 después de un abono.
    if (typeof renderDeudasModal === 'function' && document.getElementById('deudas-cards')) renderDeudasModal();
    if (typeof renderProveedores === 'function' && document.getElementById('prov-tbody')) renderProveedores();
    if (typeof renderControlPagos === 'function' && document.getElementById('view-controlpagos')) renderControlPagos();
    if (typeof renderPagos === 'function' && document.getElementById('pagos-tbody')) renderPagos();
    if (typeof openDetalleProveedor === 'function' && STATE.selProv) openDetalleProveedor(STATE.selProv);
    if (typeof openEDR === 'function' && STATE.selOP && document.getElementById('m-edr')?.classList.contains('open')) openEDR(STATE.selOP);
  } catch (e) {
    toast('Error al registrar abono: ' + e.message, 'red');
  } finally {
    hideSpinner();
  }
}

// Si se abrió "Registrar pago" desde una OP concreta, ese id se preselecciona
// aquí una sola vez (mismo patrón que _deudaPrefillOpId para pago a proveedor).
let _pagoPrefillOpId = null;

async function _refreshPagoOPSelect() {
  const [list, provs] = await Promise.all([db.ops.list(), db.proveedores.list()]);
  const s = document.getElementById('pg-op');
  if (s) {
    s.innerHTML = '<option value="">— Ninguna —</option>' + list.map(o => `<option value="${o.id}">${esc(o.numero)} — ${esc(o.desc)}</option>`).join('');
    if (_pagoPrefillOpId) { s.value = _pagoPrefillOpId; _pagoPrefillOpId = null; }
  }
  const sp = document.getElementById('pg-prov');
  if (sp) sp.innerHTML = provs.map(p => `<option value="${p.id}">${esc(p.nombre)}</option>`).join('');
  togglePagoTipo();
}

// Un "Pago" (dinero que sale) SIEMPRE necesita a qué proveedor se le paga —
// se guarda en Deudas, no en Pagos (ver savePago en views/pagos.js), así que
// aquí solo se muestra/oculta el campo y se ajusta la etiqueta del monto
// (Pago se captura CON IVA, igual que en "Nueva Deuda").
function togglePagoTipo() {
  const tipo = document.getElementById('pg-tipo')?.value;
  const provWrap = document.getElementById('pg-prov-wrap');
  const extraWrap = document.getElementById('pg-extra-wrap');
  const label = document.getElementById('pg-monto-label');
  if (provWrap) provWrap.style.display = tipo === 'Pago' ? '' : 'none';
  if (extraWrap) extraWrap.style.display = tipo === 'Cobro' ? 'flex' : 'none';
  if (label) label.textContent = tipo === 'Pago' ? 'MONTO CON IVA (como viene en la factura)' : 'MONTO (MXN)';
  _previewPagoIva();
}

// Preview en vivo del IVA cuando TIPO=Pago — mismo patrón que _previewDeudaIva.
function _previewPagoIva() {
  const tipo = document.getElementById('pg-tipo')?.value;
  const box = document.getElementById('pg-iva-prev');
  if (!box) return;
  if (tipo !== 'Pago') { box.style.display = 'none'; box.innerHTML = ''; return; }
  const conIva = parseFloat(document.getElementById('pg-monto')?.value) || 0;
  if (!conIva) { box.style.display = 'none'; box.innerHTML = ''; return; }
  const neto = conIva / (1 + IVA_RATE);
  const iva  = conIva - neto;
  box.style.display = 'block';
  box.innerHTML =
    `<div style="display:flex;justify-content:space-between;color:var(--gray600)"><span>IVA 16%</span><span>${fmx(iva)}</span></div>` +
    `<div style="display:flex;justify-content:space-between;color:var(--green);font-weight:700;margin-top:3px"><span>Neto sin IVA → utilidad</span><span>${fmx(neto)}</span></div>`;
}

// Abre "Registrar pago" (cobro a cliente) con la OP actual ya seleccionada.
function abrirNuevoPagoParaOP(opId) {
  _pagoPrefillOpId = opId || null;
  closeM('detalle-op');
  openM('nuevo-pago');
}

// Si se abrió "Registrar pago a proveedor" desde el Estado de Resultados de
// una OP específica, ese id se preselecciona aquí una sola vez.
let _deudaPrefillOpId = null;

async function _refreshDeudaSelects() {
  const [provs, ops] = await Promise.all([db.proveedores.list(), db.ops.list()]);
  const sp = document.getElementById('nd-prov');
  if (sp) sp.innerHTML = provs.map(p => `<option value="${p.id}">${esc(p.nombre)}</option>`).join('');
  const so = document.getElementById('nd-op');
  if (so) {
    // Los ejecutivos registran la cotización dentro de un proyecto: sin opción "Sin OP".
    so.innerHTML = (sesionActual()?.role === 'ejecutivo' ? '' : '<option value="">— Sin OP —</option>') + ops.map(o => `<option value="${o.id}">${esc(o.numero)} — ${esc(o.desc)}</option>`).join('');
    if (_deudaPrefillOpId) { so.value = _deudaPrefillOpId; _deudaPrefillOpId = null; }
  }
}

// Abre "Registrar pago a proveedor" con la OP actual ya seleccionada — se usa
// desde el Estado de Resultados, donde antes SOLO existía este botón cuando
// la lista de proveedores de la OP estaba vacía (desaparecía para siempre en
// cuanto se registraba el primero, sin forma de agregar un segundo/tercero).
function abrirNuevaDeudaParaOP(opId) {
  _deudaPrefillOpId = opId || null;
  closeM('edr');
  openM('nueva-deuda');
}

async function _refreshCasoSelects() {
  const [clientes, ops] = await Promise.all([db.clientes.list(), db.ops.list()]);
  const sc = document.getElementById('cas-cliente');
  if (sc) sc.innerHTML = clientes.map(c => `<option value="${c.id}">${esc(c.nombre)}</option>`).join('');
  const so = document.getElementById('cas-op');
  if (so) so.innerHTML = '<option value="">— Sin OP —</option>' + ops.map(o => `<option value="${o.id}">${esc(o.numero)} — ${esc(o.desc)}</option>`).join('');
}

async function _refreshTicketCotSelect() {
  const list = await db.cotizaciones.list();
  const s = document.getElementById('tk-cot');
  if (s) s.innerHTML = list.map(c => `<option value="${c.id}">${esc(c.idCot)} · ${esc(c.status)}</option>`).join('');
}

// Refresh OP select used in cotizador
async function refreshCotOPSelect() {
  const list = await db.ops.list();
  const s = document.getElementById('cot-op');
  if (s) s.innerHTML = '<option value="">— Sin OP —</option>' + list.map(o => `<option value="${o.id}">${esc(o.numero)} — ${esc(o.desc)}</option>`).join('');
}

// Change listener for op-cliente
document.addEventListener('change', e => {
  if (e.target.id === 'op-cliente') _previewOPNum();
});

// ══════════════════════════════════════
// BADGES
// ══════════════════════════════════════
async function updateBadges() {
  try {
    const [prospectos, ops, pagos, casos] = await Promise.all([
      db.prospectos.list(),
      db.ops.list(),
      db.pagos.list().catch(() => []), // solo-admin: otros roles sin badge de pagos
      db.casos.list(),
    ]);

    const abiertos = prospectos.filter(p => p.status !== 'Perdido' && p.status !== 'Convertido');
    const urgentes = abiertos.filter(p => p.status === 'Listo p/ cotizar').length;
    const badgeProsp = document.getElementById('badge-prospectos');
    if (badgeProsp) badgeProsp.textContent = urgentes || abiertos.length;

    const opsActivas = ops.filter(o => o.status === 'En Producción').length;
    const badgeOps = document.getElementById('badge-ops');
    if (badgeOps) badgeOps.textContent = opsActivas;

    const pagosPend = pagos.filter(p => p.status === 'Pendiente' || p.status === 'Vencido').length;
    const badgePagos = document.getElementById('badge-pagos');
    if (badgePagos) badgePagos.textContent = pagosPend;

    const casosAb = casos.filter(c => c.status === 'Abierto' || c.status === 'En proceso').length;
    const badgeCasos = document.getElementById('badge-casos');
    if (badgeCasos) badgeCasos.textContent = casosAb;
  } catch (e) {
    // badges are non-critical; ignore errors
  }
}

// ══════════════════════════════════════
// INIT
// ══════════════════════════════════════
document.addEventListener('DOMContentLoaded', async () => {
  // Si la URL trae ?token=xxx es un enlace de reset de contraseña — tiene prioridad total
  if (new URLSearchParams(window.location.search).has('token')) {
    _checkResetToken();
    return;
  }

  // Verificar sesión primero — y descartar tokens corruptos (caracteres
  // inválidos rompen el header HTTP con errores 'ByteString')
  const user = sesionActual();
  let token = localStorage.getItem('crm_token');
  if (token && !_tokenValido(token)) {
    localStorage.removeItem('crm_token');
    localStorage.removeItem('crm_user');
    token = null;
  }
  if (!user || !token) {
    mostrarLogin();
    return;
  }

  // Sesión válida: aplicar rol
  aplicarSesion(user);
  ocultarLogin();

  // Si quedó pendiente cambiar la contraseña (ej. recargó la página a medio flujo), bloquear aquí
  if (user.mustChangePassword) {
    mostrarForzarPassScreen();
    return;
  }

  showSpinner();
  try {
    // El roster de ejecutivos va ANTES/junto al prefetch, no después — así el
    // Dashboard y los formularios ya abren con los usuarios reales, no con el
    // respaldo fijo de 3 nombres.
    await Promise.allSettled([db.prefetch(), _cargarRosterEjecutivos()]);
  } catch (e) {
    console.error(e);
  } finally {
    hideSpinner();
  }
  nav('dashboard');
  generarNotificaciones();
});

// ══════════════════════════════════════
// AVATAR MENU
// ══════════════════════════════════════
function toggleAvatarMenu() {
  const menu = document.getElementById('avatar-menu');
  if (!menu) return;
  const open = menu.style.display === 'block';
  menu.style.display = open ? 'none' : 'block';

  if (!open) {
    const user = sesionActual();
    const adminWrap = document.getElementById('avatar-menu-admin');
    if (adminWrap) adminWrap.style.display = user?.role === 'admin' ? 'block' : 'none';

  }
}

// Cerrar el menú de avatar con cualquier clic fuera de él (listener permanente:
// uno de "una sola vez" se consume con clics dentro del menú y deja de funcionar)
document.addEventListener('click', _cerrarAvatarMenu);

function _cerrarAvatarMenu(e) {
  const menu   = document.getElementById('avatar-menu');
  const avatar = document.getElementById('topbar-avatar');
  if (!menu || menu.style.display !== 'block') return;
  if (menu.contains(e.target) || (avatar && avatar.contains(e.target))) return;
  menu.style.display = 'none';
}

// ══════════════════════════════════════
// NOTIFICACIONES (campanita)
// ══════════════════════════════════════
const _notifs = [];

function toggleNotifPanel() {
  const panel = document.getElementById('notif-panel');
  if (!panel) return;
  const open = panel.style.display === 'block';
  panel.style.display = open ? 'none' : 'block';

  if (!open) {
    _renderNotifPanel();
    // Cerrar si se hace click fuera
    setTimeout(() => {
      document.addEventListener('click', _cerrarNotifPanel, { once: true });
    }, 0);
  }
}

function _cerrarNotifPanel(e) {
  const panel = document.getElementById('notif-panel');
  const bell  = document.getElementById('notif-bell');
  if (!panel) return;
  if (panel.contains(e.target) || (bell && bell.contains(e.target))) return;
  panel.style.display = 'none';
}

function _renderNotifPanel() {
  const lista = document.getElementById('notif-list');
  if (!lista) return;
  if (_notifs.length === 0) {
    lista.innerHTML = '<div style="padding:20px;text-align:center;color:var(--gray400);font-size:12px">Sin notificaciones</div>';
    return;
  }
  lista.innerHTML = _notifs.map((n, i) => `
    <div style="padding:10px 12px;border-bottom:1px solid var(--border);${n.leida ? 'opacity:.6' : ''}">
      <div style="font-size:12px;font-weight:${n.leida ? '400' : '600'}">${esc(n.texto)}</div>
      <div style="font-size:10px;color:var(--gray400);margin-top:2px">${esc(n.fecha)}</div>
    </div>`).join('');
}

function _pushNotif(texto) {
  _notifs.unshift({ texto, fecha: new Date().toLocaleString('es-MX'), leida: false });
  if (_notifs.length > 50) _notifs.pop();
  const badge = document.getElementById('notif-badge');
  const noLeidas = _notifs.filter(n => !n.leida).length;
  if (badge) {
    badge.textContent = noLeidas;
    badge.style.display = noLeidas > 0 ? 'flex' : 'none';
  }
}

function marcarTodasLeidas() {
  _notifs.forEach(n => { n.leida = true; });
  const badge = document.getElementById('notif-badge');
  if (badge) badge.style.display = 'none';
  _renderNotifPanel();
}

// ══════════════════════════════════════
// BÚSQUEDA GLOBAL (topbar)
// ══════════════════════════════════════
// Búsqueda en vivo mientras se escribe — con un pequeño debounce (180ms) para
// no re-renderizar en cada tecla. db.*.list() ya está cacheado en memoria
// (prefetch al iniciar sesión), así que llamarlo en cada letra no repite
// consultas a la base de datos — es barato.
let _globalSearchTimer = null;
function debouncedGlobalSearch(q) {
  clearTimeout(_globalSearchTimer);
  _globalSearchTimer = setTimeout(() => globalSearch(q), 180);
}

async function globalSearch(q) {
  q = (q || '').trim().toLowerCase();
  const panel = _getSearchPanel();
  if (!q) { panel.style.display = 'none'; return; }

  panel.innerHTML = '<div style="padding:14px;font-size:12px;color:var(--gray400)">Buscando…</div>';
  panel.style.display = 'block';

  try {
    // 'db' (minúsculas) es el objeto real de acceso a datos (public/js/db.js).
    // Antes decía 'DB' (mayúsculas) — residuo del prototipo original en
    // memoria, de antes de conectar a la base de datos — esa variable ya no existe, así
    // que la búsqueda truena en silencio cada vez (atrapado por el catch de
    // abajo, mostrando "Error al buscar").
    const [clientes, prospectos, ops] = await Promise.all([
      db.clientes.list().catch(() => []),
      db.prospectos.list().catch(() => []),
      db.ops.list().catch(() => []),
    ]);

    const hits = [];
    clientes.forEach(c => {
      if (((c.nombre || '') + (c.razon || '') + (c.rfc || '') + (c.codigo || '')).toLowerCase().includes(q))
        hits.push({ tipo: 'Cliente', label: c.nombre, sub: c.rfc || c.razon || '', view: 'clientes' });
    });
    prospectos.forEach(p => {
      if (((p.empresa || '') + (p.contacto || '') + (p.evento || '')).toLowerCase().includes(q))
        hits.push({ tipo: 'Prospecto', label: p.empresa, sub: p.evento || p.contacto || '', view: 'prospectos' });
    });
    ops.forEach(o => {
      if (((o.numero || '') + (o.desc || '')).toLowerCase().includes(q))
        hits.push({ tipo: 'OP', label: o.numero || o.desc, sub: o.desc || '', view: 'ops' });
    });

    if (!hits.length) {
      panel.innerHTML = '<div style="padding:14px;font-size:12px;color:var(--gray400)">Sin resultados para “' + esc(q) + '”</div>';
      return;
    }
    panel.innerHTML = hits.slice(0, 12).map((h, i) => `
      <div class="gs-hit" data-view="${h.view}" style="padding:10px 14px;cursor:pointer;display:flex;gap:10px;align-items:center;border-bottom:1px solid var(--black3)">
        <span style="font-size:10px;letter-spacing:.08em;color:var(--red);min-width:70px">${h.tipo.toUpperCase()}</span>
        <span style="font-size:13px;color:#fff;font-weight:500">${esc(h.label)}</span>
        <span style="font-size:11px;color:var(--gray400);overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${esc(h.sub)}</span>
      </div>`).join('');
    panel.querySelectorAll('.gs-hit').forEach(el => {
      el.onclick = () => { panel.style.display = 'none'; nav(el.dataset.view); };
    });
  } catch (err) {
    panel.innerHTML = '<div style="padding:14px;font-size:12px;color:var(--gray400)">Error al buscar</div>';
  }
}

function _getSearchPanel() {
  let panel = document.getElementById('global-search-results');
  if (!panel) {
    panel = document.createElement('div');
    panel.id = 'global-search-results';
    panel.style.cssText = 'display:none;position:fixed;top:60px;left:250px;width:420px;max-height:400px;overflow-y:auto;background:var(--black2,#161616);border:1px solid var(--black3,#222);border-radius:0 0 10px 10px;z-index:999;box-shadow:0 12px 32px rgba(0,0,0,.5)';
    document.body.appendChild(panel);
    document.addEventListener('click', e => {
      if (!panel.contains(e.target) && e.target.id !== 'global-search-input') panel.style.display = 'none';
    });
  }
  return panel;
}


// ══════════════════════════════════════
// AUTO-ACTUALIZACIÓN — si el servidor tiene una versión nueva, la pestaña
// se recarga sola (al volver a la pestaña y cada 5 minutos). Evita que una
// pestaña abierta se quede ejecutando código viejo después de un deploy.
// ══════════════════════════════════════
let _appBuild = null;
async function _checarVersion() {
  try {
    const r = await fetch('/api/health', { cache: 'no-store' });
    const j = await r.json();
    if (!j.build) return;
    if (_appBuild === null) { _appBuild = j.build; return; }
    if (j.build !== _appBuild) {
      _appBuild = j.build; // evita bucles de recarga
      window.location.reload();
    }
  } catch {}
}
_checarVersion();
setInterval(_checarVersion, 5 * 60 * 1000);
window.addEventListener('focus', _checarVersion);

// ══════════════════════════════════════
// OBJETIVOS — FUENTE ÚNICA SINCRONIZADA
// Un solo lugar guarda los objetivos del mes. Cualquier cambio (guardar en el
// modal, otra pestaña, otro usuario) se propaga automáticamente a todas las
// vistas que los usan (Dashboard, Comercial/Reportes) sin recargar.
// ══════════════════════════════════════
// Objetivos SIEMPRE anuales — un solo registro por año (Capa 1/2/3 completas).
// Dirección los captura o revisa cuando quiere (típicamente enero y a medio
// año), pero el número que guarda siempre es la meta del AÑO COMPLETO; el
// Dashboard y Comercial/Reportes dividen ese anual entre 12 o entre 4 para
// comparar contra lo real de cada periodo (ver dashboard.js/comercial.js).
const ObjetivosStore = {
  _cache: {},
  _subs: [],
  anioActual() { return String(new Date().getFullYear()); },
  subscribe(fn) { this._subs.push(fn); },
  _emit(anio) { this._subs.forEach(fn => { try { fn(anio, this._cache[anio]); } catch {} }); },

  // Lee (con caché). Las vistas siempre pasan por aquí — nunca por la API directo.
  async load(anio) {
    if (this._cache[anio]) return this._cache[anio];
    try { this._cache[anio] = await API.get('/objetivos/' + anio) || {}; }
    catch { this._cache[anio] = this._cache[anio] || {}; }
    return this._cache[anio];
  },

  // Escribe en el store y avisa a todos (vistas de esta pestaña + otras pestañas)
  set(anio, data, opts = {}) {
    const habia = anio in this._cache;
    const antes = JSON.stringify(this._cache[anio] || null);
    this._cache[anio] = data || {};
    if (!habia || antes === JSON.stringify(this._cache[anio])) return; // sin cambio real
    this._emit(anio);
    if (opts.broadcast !== false) {
      try { localStorage.setItem('crm_obj_sync', JSON.stringify({ anio, data: this._cache[anio], t: Date.now() })); } catch {}
    }
  },

  // Re-consulta el servidor (cambios hechos por OTROS usuarios)
  async refresh(anio) {
    anio = anio || this.anioActual();
    try {
      const nuevo = await API.get('/objetivos/' + anio) || {};
      this.set(anio, nuevo, { broadcast: false });
    } catch {}
  },
};

// Sincronización entre pestañas del mismo navegador (instantánea)
window.addEventListener('storage', e => {
  if (e.key === 'crm_obj_sync' && e.newValue) {
    try { const { anio, data } = JSON.parse(e.newValue); ObjetivosStore.set(anio, data, { broadcast: false }); } catch {}
  }
});

// Sincronización con otros usuarios: al volver a la pestaña y cada 60 segundos
setInterval(() => { if (sesionActual()) ObjetivosStore.refresh(); }, 60 * 1000);
window.addEventListener('focus', () => { if (sesionActual()) ObjetivosStore.refresh(); });

// Cuando los objetivos cambian: re-render automático de la vista activa + aviso
ObjetivosStore.subscribe(() => {
  _pushNotif('Los objetivos del mes fueron actualizados');
  const vista = document.querySelector('.view.active')?.id;
  if (vista === 'view-dashboard' && typeof renderDashboard === 'function') renderDashboard();
  if (vista === 'view-comercial' && typeof renderComercial === 'function') renderComercial();
});

// ══════════════════════════════════════
// NOTIFICACIONES — generadas desde los datos reales
// Cobros vencidos, seguimientos de HOY y eventos en los próximos 7 días.
// Se revisan al iniciar sesión y cada 5 minutos (sin duplicar avisos).
// ══════════════════════════════════════
const _notifClaves = new Set();
async function generarNotificaciones() {
  if (!sesionActual()) return;
  const add = (clave, texto) => { if (_notifClaves.has(clave)) return; _notifClaves.add(clave); _pushNotif(texto); };
  try {
    const [prospectos, ops] = await Promise.all([db.prospectos.list(), db.ops.list()]);
    const pagos = await db.pagos.list().catch(() => []); // ejecutivos no ven pagos
    const hoy = new Date().toISOString().slice(0, 10);
    const en7 = new Date(Date.now() + 7 * 86400000).toISOString().slice(0, 10);
    pagos.filter(p => p.status === 'Vencido')
      .forEach(p => add('pago-' + p.id, 'Cobro vencido: ' + p.concepto + ' (' + fmx(p.monto) + ')'));
    prospectos.filter(p => p.seguimiento === hoy && p.status !== 'Perdido' && p.status !== 'Convertido')
      .forEach(p => add('seg-' + p.id + '-' + hoy, 'Seguimiento HOY: ' + p.empresa + ' · ' + (p.ejec || '')));
    ops.filter(o => o.status === 'En Producción' && o.fechaEvento && o.fechaEvento >= hoy && o.fechaEvento <= en7)
      .forEach(o => add('op-' + o.id, 'Evento próximo: ' + o.numero + ' · ' + o.desc + ' (' + o.fechaEvento + ')'));
  } catch {}
}
setInterval(generarNotificaciones, 5 * 60 * 1000);
