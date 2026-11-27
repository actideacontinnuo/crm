/** Parrilla mensual: reparto determinista de fechas y horarios + validaciones. */
const { sugerirHorarios, mesValido, fechaValida, horaValida, diasHabiles } = require('../../api/marketing/parrilla');
const dow = f => new Date(f + 'T00:00:00Z').getUTCDay();

describe('validaciones', () => {
  test('mes', () => { expect(mesValido('2026-12')).toBe(true); for (const m of ['2026-13', '2026-00', '26-12', '', null, '2026-1']) expect(mesValido(m)).toBe(false); });
  test('fecha (incluye fechas imposibles)', () => { expect(fechaValida('2026-12-31')).toBe(true); expect(fechaValida('2028-02-29')).toBe(true); for (const f of ['2026-02-30', '2026-13-01', '2026-1-1', '', null, 'hoy']) expect(fechaValida(f)).toBe(false); });
  test('hora', () => { for (const h of ['00:00', '09:30', '23:59']) expect(horaValida(h)).toBe(true); for (const h of ['24:00', '9:30', '12:60', '', null]) expect(horaValida(h)).toBe(false); });
});

describe('sugerirHorarios', () => {
  test('12 publicaciones en diciembre 2026: solo entre semana, sin repetir fecha+hora, ordenadas, dentro del mes', () => {
    const r = sugerirHorarios('2026-12', 12);
    expect(r).toHaveLength(12);
    r.forEach(x => { expect(x.fecha.startsWith('2026-12')).toBe(true); expect(dow(x.fecha)).toBeGreaterThanOrEqual(1); expect(dow(x.fecha)).toBeLessThanOrEqual(5); expect(horaValida(x.hora)).toBe(true); expect(x.sugerencia).toMatch(/referencia general/); });
    expect(new Set(r.map(x => x.fecha + x.hora)).size).toBe(12);
    expect([...r].sort((a, b) => (a.fecha + a.hora).localeCompare(b.fecha + b.hora))).toEqual(r);
    expect(new Set(r.map(x => x.fecha)).size).toBe(12); // una por día cuando alcanzan los días hábiles
  });
  test('reparte parejo: no se amontonan al inicio del mes', () => {
    const r = sugerirHorarios('2026-12', 8); expect(r[r.length - 1].fecha > '2026-12-20').toBe(true); expect(r[0].fecha < '2026-12-08').toBe(true);
  });
  test('más publicaciones que días hábiles → segundas publicaciones en horario alterno; tope 31; nunca duplica', () => {
    const r = sugerirHorarios('2026-12', 30); expect(r).toHaveLength(30); expect(new Set(r.map(x => x.fecha + x.hora)).size).toBe(30);
    expect(sugerirHorarios('2026-12', 99)).toHaveLength(31);
  });
  test('desde: no sugiere días pasados', () => { const r = sugerirHorarios('2026-12', 4, { desde: '2026-12-20' }); r.forEach(x => expect(x.fecha >= '2026-12-20').toBe(true)); expect(r).toHaveLength(4); });
  test('ocupados: no se pisan fecha+hora existentes', () => {
    const base = sugerirHorarios('2026-12', 5); const r = sugerirHorarios('2026-12', 5, { ocupados: base });
    const ocup = new Set(base.map(x => x.fecha + x.hora)); r.forEach(x => expect(ocup.has(x.fecha + x.hora)).toBe(false));
  });
  test('casos límite: 0, negativo, texto, mes inválido', () => {
    expect(sugerirHorarios('2026-12', 0)).toEqual([]); expect(sugerirHorarios('2026-12', -3)).toEqual([]); expect(sugerirHorarios('2026-12', 'x')).toEqual([]);
    expect(() => sugerirHorarios('2026-13', 3)).toThrow(/Mes no válido/);
    expect(sugerirHorarios('2026-12', 3, { desde: '2027-01-01' })).toEqual([]); // mes ya pasado: sin fechas
  });
  test('días hábiles de diciembre 2026 = 23', () => { expect(diasHabiles('2026-12')).toHaveLength(23); });
});
