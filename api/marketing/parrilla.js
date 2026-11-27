// Parrilla de contenido mensual: reparto de fechas y horarios sugeridos (determinista, sin IA)
// y utilidades de validación. Las IDEAS de contenido las escribe la IA (ver index.js); aquí solo
// se decide CUÁNDO publicar, para que el calendario salga parejo y sea fácil de probar.

// Horarios de referencia general para cuentas B2B en Instagram (entre semana, hora de México).
// Son una sugerencia inicial, NO datos de la cuenta de Actidea: conviene ajustarlos con las
// estadísticas reales de Instagram después de unas semanas.
const HORARIOS = { 1: ['09:00', '13:00'], 2: ['09:00', '13:00'], 3: ['13:00', '09:00'], 4: ['09:00', '13:00'], 5: ['12:00', '09:00'] }; // 1=lun … 5=vie
const DIA = ['domingo', 'lunes', 'martes', 'miércoles', 'jueves', 'viernes', 'sábado'];
const PREFERIDOS = new Set([2, 3, 4]); // martes a jueves rinden mejor en B2B

const pad = n => String(n).padStart(2, '0');
const fechaISO = d => `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}`;

function mesValido(mes) { return /^\d{4}-(0[1-9]|1[0-2])$/.test(String(mes || '')); }
function fechaValida(s) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(String(s || ''))) return false;
  const d = new Date(s + 'T00:00:00Z'); return !isNaN(d) && fechaISO(d) === s;
}
const horaValida = h => /^([01]\d|2[0-3]):[0-5]\d$/.test(String(h || ''));

// Días hábiles (lun–vie) del mes, desde `desde` (YYYY-MM-DD, inclusive) si se indica.
function diasHabiles(mes, desde) {
  const [y, m] = mes.split('-').map(Number); const out = [];
  for (let d = new Date(Date.UTC(y, m - 1, 1)); d.getUTCMonth() === m - 1; d.setUTCDate(d.getUTCDate() + 1)) {
    const dow = d.getUTCDay(); const f = fechaISO(d);
    if (dow >= 1 && dow <= 5 && (!desde || f >= desde)) out.push({ fecha: f, dow });
  }
  return out;
}

// Reparte `n` publicaciones a lo largo del mes: una por día hábil, bien separadas, favoreciendo
// martes–jueves. Si n supera los días disponibles, se agregan segundas publicaciones por día
// en el horario alterno. `ocupados` = [{fecha, hora}] que ya existen (no se pisan).
function sugerirHorarios(mes, n, { desde = null, ocupados = [] } = {}) {
  if (!mesValido(mes)) throw new Error('Mes no válido (usa AAAA-MM)');
  n = Math.max(0, Math.min(31, Math.floor(Number(n) || 0)));
  const dias = diasHabiles(mes, desde);
  const usado = new Set(ocupados.map(o => `${o.fecha} ${o.hora}`));
  const porDia = Object.fromEntries(dias.map(d => [d.fecha, 0]));
  ocupados.forEach(o => { if (o.fecha in porDia) porDia[o.fecha]++; });
  const out = [];
  for (let ronda = 0; out.length < n && ronda < 2; ronda++) {
    let candidatos = dias.filter(d => porDia[d.fecha] === ronda && !usado.has(`${d.fecha} ${HORARIOS[d.dow][ronda]}`));
    const falta = n - out.length;
    if (candidatos.length > falta) { // se eligen días parejos, dando prioridad a martes–jueves
      const pref = candidatos.filter(d => PREFERIDOS.has(d.dow)); const resto = candidatos.filter(d => !PREFERIDOS.has(d.dow));
      const base = pref.length >= falta ? pref : [...pref, ...resto].sort((a, b) => a.fecha.localeCompare(b.fecha));
      candidatos = Array.from({ length: falta }, (_, i) => base[Math.round(i * (base.length - 1) / Math.max(1, falta - 1))]);
      candidatos = [...new Map(candidatos.map(c => [c.fecha, c])).values()];
      if (candidatos.length < falta) candidatos = [...candidatos, ...base.filter(b => !candidatos.includes(b))].slice(0, falta);
    }
    for (const d of candidatos) {
      const hora = HORARIOS[d.dow][ronda]; if (usado.has(`${d.fecha} ${hora}`)) continue;
      usado.add(`${d.fecha} ${hora}`); porDia[d.fecha]++;
      out.push({ fecha: d.fecha, hora, sugerencia: `${DIA[d.dow][0].toUpperCase() + DIA[d.dow].slice(1)} ${hora}: horario de buena actividad para cuentas B2B entre semana (referencia general; ajústalo con las estadísticas de tu Instagram).` });
    }
  }
  return out.sort((a, b) => (a.fecha + a.hora).localeCompare(b.fecha + b.hora)).slice(0, n);
}

module.exports = { sugerirHorarios, mesValido, fechaValida, horaValida, diasHabiles };
