/**
 * Punto 4 (confirmación 17-nov-2026): Natalia, Eduardo y Alfredo pueden ver la lista de prospectos.
 * (Decisión: ven y editan TODOS los prospectos; eliminar sigue siendo solo del admin.) Se decide por rol.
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
let app, pX, pA, pEd;
const prospecto = (empresa, dueno) => mockDb.createRow('prospectos', { empresa, propietario: dueno, ejecCuenta: dueno, ejecAsignado: dueno, status: 'Nuevo' });
beforeEach(async () => {
  mockDb.resetStore(); app = buildApp();
  pX = await prospecto('Empresa de Ximena', 'Ximena'); pA = await prospecto('Empresa de Alexia', 'Alexia'); pEd = await prospecto('Empresa de Eduardo', 'Eduardo Gama');
});
const empresas = async t => (await con(t, 'get', '/api/prospectos')).body.map(p => p.empresa).sort();
const TODAS = ['Empresa de Alexia', 'Empresa de Eduardo', 'Empresa de Ximena'];

describe('quién ve TODA la lista de prospectos', () => {
  test.each(['Natalia', 'Óscar', 'Eduardo', 'Alfredo'])('%s', async n => { expect(await empresas(T[n])).toEqual(TODAS); });
  test.each(['Natalia', 'Óscar', 'Eduardo', 'Alfredo'])('%s abre el detalle de un prospecto de otra persona', async n => {
    expect((await con(T[n], 'get', `/api/prospectos/${pX.id}`)).status).toBe(200);
  });
});

describe('quién NO (siguen viendo solo lo suyo)', () => {
  test('Ximena y Alexia', async () => {
    expect(await empresas(T.Ximena)).toEqual(['Empresa de Ximena']);
    expect(await empresas(T.Alexia)).toEqual(['Empresa de Alexia']);
    expect((await con(T.Ximena, 'get', `/api/prospectos/${pA.id}`)).status).toBe(403);
  });
  test('sin sesión y rol desconocido', async () => {
    expect((await request(app).get('/api/prospectos')).status).toBe(401);
    expect(await empresas(tok('visitante', 'V'))).toEqual([]);
  });
});

describe('edición y eliminación', () => {
  test.each(['Eduardo', 'Alfredo'])('%s edita un prospecto de otra persona y da de alta uno nuevo', async n => {
    expect((await con(T[n], 'patch', `/api/prospectos/${pX.id}`).send({ contacto: 'Juan' })).body.contacto).toBe('Juan');
    expect((await con(T[n], 'post', '/api/prospectos').send({ empresa: 'Nueva ' + n, propietario: 'Natalia Gama' })).status).toBe(200);
  });
  test('un ejecutivo sigue sin poder editar el prospecto de otra persona', async () => {
    expect((await con(T.Ximena, 'patch', `/api/prospectos/${pA.id}`).send({ contacto: 'X' })).status).toBe(403);
  });
  test('solo el admin elimina (Eduardo, Alfredo, Óscar y los ejecutivos no)', async () => {
    for (const n of ['Eduardo', 'Alfredo', 'Óscar', 'Ximena', 'Alexia']) expect((await con(T[n], 'delete', `/api/prospectos/${pX.id}`)).status).toBe(403);
    expect((await con(T.Natalia, 'delete', `/api/prospectos/${pX.id}`)).status).toBe(200);
  });
});

describe('fuera de Prospectos, Eduardo y Alfredo no cambian', () => {
  test('en Clientes siguen viendo solo lo suyo', async () => {
    await mockDb.createRow('clientes', { nombre: 'Cliente de Ximena', propietario: 'Ximena', ejecCuenta: 'Ximena', ejecAsignado: 'Ximena' });
    await mockDb.createRow('clientes', { nombre: 'Cliente de Eduardo', propietario: 'Eduardo Gama', ejecCuenta: 'Natalia Gama', ejecAsignado: 'Eduardo Gama' });
    expect((await con(T.Eduardo, 'get', '/api/clientes')).body.map(c => c.nombre)).toEqual(['Cliente de Eduardo']);
    expect((await con(T['Óscar'], 'get', '/api/clientes')).body.length).toBe(2);
  });
});
