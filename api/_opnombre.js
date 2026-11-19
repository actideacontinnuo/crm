// Nombre (número) de una OP nueva: 3 primeros caracteres del RFC del cliente +
// 3 primeros caracteres del ejecutivo (de cuenta). Ej.: RFC OGA180903JI9 + Natalia → OGANAT.
// Solo aplica a OPs nuevas; las existentes no se renombran. Funciones puras (sin base de datos).

// Quita acentos y deja solo letras/dígitos en mayúsculas (Óscar → OSCAR, "Ñ" → N).
const limpiar = (s, soloLetras) => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '')
  .replace(soloLetras ? /[^A-Za-z]/g : /[^A-Za-z0-9]/g, '').toUpperCase();

// Sin RFC se usa XXX y sin ejecutivo EJE (los mismos respaldos que ya usa el código del cliente).
function baseNombreOP(rfc, ejecutivo) {
  return (limpiar(rfc, false).slice(0, 3) || 'XXX') + (limpiar(ejecutivo, true).slice(0, 3) || 'EJE');
}

// El nombre debe ser único en todo el sistema (índice único de ops.numero). Dos clientes pueden
// compartir las mismas 6 letras, y un mismo cliente puede tener varias OPs: el primero queda
// como OGANAT y los siguientes como OGANAT-02, OGANAT-03… `saltos` omite candidatos libres
// (para reintentar cuando dos OPs se crean al mismo tiempo).
function nombreOPDisponible(base, numerosExistentes, saltos = 0) {
  const usados = new Set(numerosExistentes);
  let libres = 0;
  for (let n = 1; ; n++) {
    const candidato = n === 1 ? base : `${base}-${String(n).padStart(2, '0')}`;
    if (usados.has(candidato)) continue;
    if (libres++ >= saltos) return candidato;
  }
}

module.exports = { baseNombreOP, nombreOPDisponible };
