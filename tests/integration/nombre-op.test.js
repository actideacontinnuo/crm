/**
 * Punto 1 (confirmación 17-nov-2026): el nombre de una OP nueva son los 3 primeros caracteres del
 * RFC + los 3 primeros del ejecutivo. Ej.: RFC OGA180903JI9 + Natalia = OGANAT.
 */
const request = require('supertest');
const mockDb = require('../helpers/mock-db');
jest.mock('../../api/db', () => require('../helpers/mock-db'));
jest.mock('../../api/_audit', () => ({ logAudit: jest.fn(), clientIp: () => '127.0.0.1' }));
const { buildApp } = require('../helpers/test-app');
const jwt = require('jsonwebtoken');
const { SECRET } = require('../../middleware/auth');
const { baseNombreOP, nombreOPDisponible } = require('../../api/_opnombre');

const admin = () => jwt.sign({ id: 'natalia', nombre: 'Natalia', role: 'admin', ejec: 'Natalia Gama' }, SECRET, { expiresIn: '1h' });
let app;
beforeEach(() => { mockDb.resetStore(); mockDb.addEjecutivo('Ximena', 'ximena'); mockDb.addEjecutivo('Óscar Ramos', 'oscarr'); require('../../api/_roles')._resetRosterCacheForTests(); app = buildApp(); });
const post = (ruta, body) => request(app).post(ruta).set('Authorization', `Bearer ${admin()}`).send(body);
const cliente = async (rfc, propietario = 'Natalia Gama') => (await post('/api/clientes', { nombre: 'Cli ' + rfc, razon: 'Razón SA', rfc, propietario, status: 'Activo' })).body;
const op = async (clienteId, extra = {}) => (await post('/api/ops', { desc: 'Evento', clienteId, cotizado: 1000, status: 'En Producción', ...extra })).body;

describe('regla pura', () => {
  test('el ejemplo del documento: OGA180903JI9 + Natalia = OGANAT', () => expect(baseNombreOP('OGA180903JI9', 'Natalia')).toBe('OGANAT'));
  test('usa solo los 3 primeros del ejecutivo aunque tenga apellido', () => expect(baseNombreOP('OGA180903JI9', 'Natalia Gama')).toBe('OGANAT'));
  test('minúsculas, espacios, guiones y acentos se limpian', () => {
    expect(baseNombreOP(' oga-18 ', 'ximena')).toBe('OGAXIM');
    expect(baseNombreOP('ñu1800000XX', 'Óscar')).toBe('NU1OSC');
    expect(baseNombreOP('&AB123', 'Álvaro')).toBe('AB1ALV');
  });
  test('sin RFC → XXX, sin ejecutivo → EJE, ejecutivo de 2 letras no se rellena', () => {
    expect(baseNombreOP('', 'Natalia')).toBe('XXXNAT');
    expect(baseNombreOP(null, null)).toBe('XXXEJE');
    expect(baseNombreOP('OGA180903JI9', 'Al')).toBe('OGAAL');
  });
  test('si el nombre ya existe se agrega -02, -03 y se respetan los huecos', () => {
    expect(nombreOPDisponible('OGANAT', [])).toBe('OGANAT');
    expect(nombreOPDisponible('OGANAT', ['OGANAT'])).toBe('OGANAT-02');
    expect(nombreOPDisponible('OGANAT', ['OGANAT', 'OGANAT-02'])).toBe('OGANAT-03');
    expect(nombreOPDisponible('OGANAT', ['OGANAT', 'OGANAT-03'])).toBe('OGANAT-02');
    expect(nombreOPDisponible('OGANAT', ['OGANAT'], 1)).toBe('OGANAT-03'); // reintento por concurrencia
    expect(nombreOPDisponible('OGANAT', ['OTRO'])).toBe('OGANAT');
  });
});

describe('al crear una OP', () => {
  test('RFC OGA180903JI9 + propietario Natalia → OGANAT', async () => {
    expect((await op((await cliente('OGA180903JI9')).id)).numero).toBe('OGANAT');
  });
  test('usa el ejecutivo de cuenta del cliente (Ximena → OGAXIM) y limpia acentos (Óscar)', async () => {
    expect((await op((await cliente('OGA180903JI9', 'Ximena')).id)).numero).toBe('OGAXIM');
  });
  test('la 2.ª OP del mismo cliente y la de otro cliente con las mismas 6 letras no chocan', async () => {
    const a = await cliente('OGA180903JI9'); const b = await cliente('OGA991231AB1');
    expect((await op(a.id)).numero).toBe('OGANAT');
    expect((await op(a.id)).numero).toBe('OGANAT-02');
    expect((await op(b.id)).numero).toBe('OGANAT-03');
  });
  test('cliente sin RFC → XXX + ejecutivo; no se bloquea la OP', async () => {
    expect((await op((await cliente('')).id)).numero).toBe('XXXNAT');
  });
  test('las OPs que ya existían NO se renombran', async () => {
    const c = await cliente('OGA180903JI9');
    const vieja = await mockDb.createRow('ops', { numero: 'OGA-NAT-010126-01', clienteId: c.id, descripcion: 'Vieja', cotizado: 1, status: 'En Producción' });
    await op(c.id);
    expect((await mockDb.getRow('ops', vieja.id)).numero).toBe('OGA-NAT-010126-01');
  });
  test('el nombre no se puede cambiar editando la OP', async () => {
    const o = await op((await cliente('OGA180903JI9')).id);
    const r = await request(app).patch(`/api/ops/${o.id}`).set('Authorization', `Bearer ${admin()}`).send({ numero: 'OTRO' });
    expect(r.body.numero).toBe('OGANAT');
  });
  test('OP interna conserva su comportamiento', async () => {
    expect((await op('__interno__', { numero: 'INT-1' })).numero).toBe('INT-1');
  });
});
