/**
 * Punto 3 (confirmación 17-nov-2026): Ximena y Alexia registran las cotizaciones iniciales de proveedores
 * dentro de cada proyecto; Óscar registra los pagos ya realizados. Todo lo demás se queda como estaba.
 */
const request = require('supertest');
const mockDb = require('../helpers/mock-db');
jest.mock('../../api/db', () => require('../helpers/mock-db'));
jest.mock('../../api/_audit', () => ({ logAudit: jest.fn(), clientIp: () => '127.0.0.1' }));
const { buildApp } = require('../helpers/test-app');
const jwt = require('jsonwebtoken');
const { SECRET } = require('../../middleware/auth');

const tok = (role, nombre, ejec) => jwt.sign({ id: nombre.toLowerCase(), nombre, role, ejec: ejec || nombre }, SECRET, { expiresIn: '1h' });
const T = { Natalia: tok('admin', 'Natalia', 'Natalia Gama'), 'Óscar': tok('administracion', 'Óscar'), Eduardo: tok('administracion', 'Eduardo', 'Eduardo Gama'),
  Alfredo: tok('administracion', 'Alfredo'), Ximena: tok('ejecutivo', 'Ximena'), Alexia: tok('ejecutivo', 'Alexia') };
const con = (t, m, ruta) => request(app)[m](ruta).set('Authorization', `Bearer ${t}`);
let app, opX, opA, prov;
beforeEach(async () => {
  mockDb.resetStore(); app = buildApp();
  opX = await mockDb.createRow('ops', { numero: 'AAAXIM', descripcion: 'De Ximena', propietario: 'Ximena', ejecCuenta: 'Ximena', ejecAsignado: 'Ximena', ejec: 'Ximena', cotizado: 1000, status: 'En Producción' });
  opA = await mockDb.createRow('ops', { numero: 'BBBALE', descripcion: 'De Alexia', propietario: 'Alexia', ejecCuenta: 'Alexia', ejecAsignado: 'Alexia', ejec: 'Alexia', cotizado: 1000, status: 'En Producción' });
  prov = await mockDb.createRow('proveedores', { nombre: 'Audio Pro' });
});
const cotizacion = op => ({ provId: prov.id, opId: op.id, concepto: 'Audio', montoConIva: 11600 });

describe('Ximena y Alexia registran la cotización inicial dentro de SUS proyectos', () => {
  test.each([['Ximena', () => opX], ['Alexia', () => opA]])('%s en su proyecto → queda pendiente y sin pagos', async (n, op) => {
    const r = await con(T[n], 'post', '/api/deudas').send(cotizacion(op()));
    expect(r.status).toBe(200); expect(r.body.status).toBe('pendiente'); expect(r.body.pagadoConIva).toBe(0); expect(r.body.monto).toBe(10000);
  });
  test('no pueden registrar en el proyecto de otra persona', async () => {
    expect((await con(T.Ximena, 'post', '/api/deudas').send(cotizacion(opA))).status).toBe(403);
    expect((await con(T.Alexia, 'post', '/api/deudas').send(cotizacion(opX))).status).toBe(403);
    expect((await mockDb.queryDB('deudas')).length).toBe(0);
  });
  test('tiene que ser dentro de un proyecto (sin OP → 400)', async () => {
    expect((await con(T.Ximena, 'post', '/api/deudas').send({ provId: prov.id, concepto: 'x', montoConIva: 100 })).status).toBe(400);
  });
  test('no pueden mandar pagos ya hechos al dar de alta (se ignoran)', async () => {
    const r = await con(T.Ximena, 'post', '/api/deudas').send({ ...cotizacion(opX), pagadoConIva: 11600, status: 'pagado' });
    expect(r.body.pagadoConIva).toBe(0); expect(r.body.status).toBe('pendiente');
  });
  test('ven solo las deudas de sus proyectos', async () => {
    await con(T.Natalia, 'post', '/api/deudas').send(cotizacion(opX)); await con(T.Natalia, 'post', '/api/deudas').send(cotizacion(opA));
    const x = (await con(T.Ximena, 'get', '/api/deudas')).body; expect(x.map(d => d.opId)).toEqual([opX.id]);
    expect((await con(T.Alexia, 'get', '/api/deudas')).body.map(d => d.opId)).toEqual([opA.id]);
    expect((await con(T.Natalia, 'get', '/api/deudas')).body.length).toBe(2);
  });
});

describe('lo que los ejecutivos NO pueden hacer con proveedores/pagos', () => {
  let deuda;
  beforeEach(async () => { deuda = (await con(T.Natalia, 'post', '/api/deudas').send(cotizacion(opX))).body; });
  test('registrar un pago (abonar), editar la cotización o eliminarla', async () => {
    expect((await con(T.Ximena, 'post', `/api/deudas/${deuda.id}/abonar`).send({ montoConIva: 100 })).status).toBe(403);
    expect((await con(T.Ximena, 'patch', `/api/deudas/${deuda.id}`).send({ concepto: 'otro' })).status).toBe(403);
    expect((await con(T.Ximena, 'delete', `/api/deudas/${deuda.id}`)).status).toBe(403);
    expect((await mockDb.getRow('deudas', deuda.id)).pagadoConIva).toBe(0);
  });
  test('ver o registrar pagos de clientes (/api/pagos) sigue cerrado', async () => {
    expect((await con(T.Ximena, 'get', '/api/pagos')).status).toBe(403);
    expect((await con(T.Alexia, 'post', '/api/pagos').send({ concepto: 'x' })).status).toBe(403);
  });
});

describe('Óscar registra los pagos ya realizados (y todo sigue como antes para oficina total)', () => {
  test('Óscar abona y la deuda pasa a parcial/pagada', async () => {
    const d = (await con(T.Ximena, 'post', '/api/deudas').send(cotizacion(opX))).body;
    expect((await con(T['Óscar'], 'post', `/api/deudas/${d.id}/abonar`).send({ montoConIva: 5800 })).body.status).toBe('parcial');
    expect((await con(T['Óscar'], 'post', `/api/deudas/${d.id}/abonar`).send({ montoConIva: 5800 })).body.status).toBe('pagado');
  });
  test('Natalia también puede abonar y dar de alta (como hoy); Óscar puede cotizar en cualquier proyecto', async () => {
    expect((await con(T['Óscar'], 'post', '/api/deudas').send(cotizacion(opA))).status).toBe(200);
    const d = (await con(T.Natalia, 'post', '/api/deudas').send(cotizacion(opX))).body;
    expect((await con(T.Natalia, 'post', `/api/deudas/${d.id}/abonar`).send({ montoConIva: 100 })).status).toBe(200);
  });
  test('Óscar no elimina (solo el admin), como antes', async () => {
    const d = (await con(T.Natalia, 'post', '/api/deudas').send(cotizacion(opX))).body;
    expect((await con(T['Óscar'], 'delete', `/api/deudas/${d.id}`)).status).toBe(403);
  });
});

describe('Eduardo y Alfredo y roles ajenos siguen sin acceso a deudas', () => {
  test.each(['Eduardo', 'Alfredo'])('%s → 403 en lista, alta y abono', async n => {
    expect((await con(T[n], 'get', '/api/deudas')).status).toBe(403);
    expect((await con(T[n], 'post', '/api/deudas').send(cotizacion(opX))).status).toBe(403);
    expect((await con(T[n], 'post', '/api/deudas/x/abonar').send({ montoConIva: 1 })).status).toBe(403);
  });
  test('sin sesión y rol desconocido', async () => {
    expect((await request(app).get('/api/deudas')).status).toBe(401);
    expect((await con(tok('visitante', 'V'), 'get', '/api/deudas')).status).toBe(403);
  });
});
