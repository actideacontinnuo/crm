/**
 * Integration tests — La utilidad SIEMPRE es la de DESPUÉS de la comisión del ejecutivo.
 *   utilidadBruta = cotizado − costos netos
 *   comisionMonto = utilidadBruta × % de la OP (solo si hay utilidad positiva)
 *   utilidad      = utilidadBruta − comisionMonto
 */
const request = require('supertest');
const mockDb  = require('../helpers/mock-db');

jest.mock('../../api/db', () => require('../helpers/mock-db'));
jest.mock('../../api/_audit', () => ({ logAudit: jest.fn(), clientIp: () => '127.0.0.1' }));

const { buildApp } = require('../helpers/test-app');
const jwt = require('jsonwebtoken');
const { SECRET } = require('../../middleware/auth');

const admin = () => jwt.sign({ id: 'natalia', nombre: 'Natalia', role: 'admin', ejec: 'Natalia Gama' }, SECRET, { expiresIn: '1h' });
let app;
beforeEach(() => {
  mockDb.resetStore();
  mockDb.addEjecutivo('Ximena', 'ximena');
  require('../../api/_roles')._resetRosterCacheForTests();
  app = buildApp();
});
const A = r => r.set('Authorization', `Bearer ${admin()}`);
const post = async (ruta, body) => (await A(request(app).post(ruta)).send(body)).body;
const get  = async ruta => (await A(request(app).get(ruta))).body;

async function opConCliente(propietario, cotizado, extraCliente = {}) {
  const cli = await post('/api/clientes', { nombre: 'Cliente ' + propietario, rfc: 'ABC123456XY1', propietario, status: 'Activo', ...extraCliente });
  const op  = await post('/api/ops', { desc: 'Evento', clienteId: cli.id, cotizado, status: 'En Producción', fechaEvento: '2026-09-15' });
  return { cli, op };
}
async function costo(op, netoSinIva) {
  const prov = await post('/api/proveedores', { nombre: 'Prov ' + Math.random() });
  return post('/api/deudas', { provId: prov.id, opId: op.id, concepto: 'Costo', montoConIva: netoSinIva * 1.16 });
}

describe('La utilidad es la de después de comisión', () => {
  test('propietario ejecutiva (15%): bruta 100,000 − 40,000 = 60,000 → comisión 9,000 → utilidad 51,000', async () => {
    const { op } = await opConCliente('Ximena', 100000);
    await costo(op, 40000);
    const o = await get(`/api/ops/${op.id}`);
    expect(o.comision).toBe(15);
    expect(o.utilidadBruta).toBe(60000);
    expect(o.comisionMonto).toBe(9000);
    expect(o.utilidad).toBe(51000);
  });

  test('sin costos: la comisión se calcula sobre toda la venta (100,000 → 15,000 → 85,000)', async () => {
    const { op } = await opConCliente('Ximena', 100000);
    const o = await get(`/api/ops/${op.id}`);
    expect([o.utilidadBruta, o.comisionMonto, o.utilidad]).toEqual([100000, 15000, 85000]);
  });

  test('socio (Eduardo, 0%): no se paga comisión, utilidad = bruta', async () => {
    const { op } = await opConCliente('Eduardo Gama', 80000);
    await costo(op, 15000);
    const o = await get(`/api/ops/${op.id}`);
    expect(o.comision).toBe(0);
    expect(o.comisionMonto).toBe(0);
    expect(o.utilidadBruta).toBe(65000);
    expect(o.utilidad).toBe(65000);
  });

  test('propietario Externo con comisión manual 10%', async () => {
    const { op } = await opConCliente('Externo', 100000, { comision: 10 });
    await costo(op, 20000);
    const o = await get(`/api/ops/${op.id}`);
    expect([o.utilidadBruta, o.comisionMonto, o.utilidad]).toEqual([80000, 8000, 72000]);
  });

  test('si no hay utilidad (pérdida) NO hay comisión: la utilidad es la pérdida tal cual', async () => {
    const { op } = await opConCliente('Ximena', 10000);
    await costo(op, 14000);
    const o = await get(`/api/ops/${op.id}`);
    expect(o.utilidadBruta).toBe(-4000);
    expect(o.comisionMonto).toBe(0);
    expect(o.utilidad).toBe(-4000);
  });

  test('OP interna (sin cliente ni comisión): utilidad = bruta', async () => {
    const op = await post('/api/ops', { desc: 'Gasto interno', clienteId: '__interno__', cotizado: 0, status: 'En Producción' });
    await costo(op, 3000);
    const o = await get(`/api/ops/${op.id}`);
    expect(o.comision).toBeNull();
    expect(o.utilidad).toBe(-3000);
    expect(o.comisionMonto).toBe(0);
  });

  test('redondeo: comisión con centavos y utilidad en pesos enteros (7.5% de 61,046)', async () => {
    const { op } = await opConCliente('Externo', 204525, { comision: 7.5 });
    await costo(op, 143478.95);
    const o = await get(`/api/ops/${op.id}`);
    expect(o.utilidadBruta).toBe(61046);
    expect(o.comisionMonto).toBe(4578.45);
    expect(o.utilidad).toBe(56468); // 61,046 − 4,578.45 = 56,467.55 → 56,468
    expect(Number.isInteger(o.utilidad)).toBe(true);
  });

  test('no depende del estatus: En Producción y Ejecutado usan la misma utilidad', async () => {
    const { op } = await opConCliente('Ximena', 100000);
    await costo(op, 40000);
    const antes = await get(`/api/ops/${op.id}`);
    const cerrada = (await A(request(app).patch(`/api/ops/${op.id}`)).send({ status: 'Ejecutado' })).body;
    expect(antes.utilidad).toBe(51000);
    expect(cerrada.utilidad).toBe(51000);
  });

  test('el listado, el detalle y la respuesta de crear/editar coinciden', async () => {
    const { op } = await opConCliente('Ximena', 100000);
    await costo(op, 40000);
    const detalle = await get(`/api/ops/${op.id}`);
    const lista = (await get('/api/ops')).find(o => o.id === op.id);
    const editada = (await A(request(app).patch(`/api/ops/${op.id}`)).send({ desc: 'Editada' })).body;
    for (const o of [detalle, lista, editada]) {
      expect([o.utilidadBruta, o.comisionMonto, o.utilidad]).toEqual([60000, 9000, 51000]);
    }
  });

  test('la utilidad no se puede capturar a mano: se ignora lo que mande el cliente', async () => {
    const { op } = await opConCliente('Ximena', 100000);
    const editada = (await A(request(app).patch(`/api/ops/${op.id}`)).send({ utilidad: 999999, utilidadBruta: 1, comisionMonto: 1 })).body;
    expect([editada.utilidadBruta, editada.comisionMonto, editada.utilidad]).toEqual([100000, 15000, 85000]);
  });

  test('pagar o abonar al proveedor no cambia la utilidad (solo el costo)', async () => {
    const { op } = await opConCliente('Ximena', 100000);
    const d = await costo(op, 40000);
    await A(request(app).post(`/api/deudas/${d.id}/abonar`)).send({ montoConIva: 20000 });
    expect((await get(`/api/ops/${op.id}`)).utilidad).toBe(51000);
  });
});
