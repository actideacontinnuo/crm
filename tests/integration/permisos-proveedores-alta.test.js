/**
 * Punto 2 (confirmación 17-nov-2026): Alexia, Ximena, Natalia, Óscar, Eduardo y Alfredo pueden dar de
 * alta proveedores. Se decide por ROL (ejecutivo / administración / admin), no por nombre.
 */
const request = require('supertest');
const mockDb = require('../helpers/mock-db');
jest.mock('../../api/db', () => require('../helpers/mock-db'));
jest.mock('../../api/_audit', () => ({ logAudit: jest.fn(), clientIp: () => '127.0.0.1' }));
const { buildApp } = require('../helpers/test-app');
const jwt = require('jsonwebtoken');
const { SECRET } = require('../../middleware/auth');

const tok = (role, nombre, ejec) => jwt.sign({ id: nombre.toLowerCase(), nombre, role, ejec: ejec || nombre }, SECRET, { expiresIn: '1h' });
const PERSONAS = {
  Natalia: tok('admin', 'Natalia', 'Natalia Gama'), 'Óscar': tok('administracion', 'Óscar', 'Óscar'),
  Eduardo: tok('administracion', 'Eduardo', 'Eduardo Gama'), Alfredo: tok('administracion', 'Alfredo', 'Alfredo'),
  Ximena: tok('ejecutivo', 'Ximena'), Alexia: tok('ejecutivo', 'Alexia'),
};
let app;
beforeEach(() => { mockDb.resetStore(); app = buildApp(); });
const alta = (token, nombre = 'Audio Pro') => { const r = request(app).post('/api/proveedores').send({ nombre, rfc: 'APR010101AB1' }); return token ? r.set('Authorization', `Bearer ${token}`) : r; };

describe('quién SÍ puede dar de alta proveedores', () => {
  test.each(Object.keys(PERSONAS))('%s', async nombre => {
    const r = await alta(PERSONAS[nombre], 'Prov de ' + nombre);
    expect(r.status).toBe(200); expect(r.body.nombre).toBe('Prov de ' + nombre);
  });
});

describe('quién NO', () => {
  test('sin sesión', async () => { expect((await alta(null)).status).toBe(401); });
  test('un rol que no existe en el sistema', async () => {
    expect((await alta(tok('visitante', 'Visita'))).status).toBe(403);
    expect((await alta(tok(undefined, 'SinRol'))).status).toBe(403);
    expect((await mockDb.queryDB('proveedores')).length).toBe(0);
  });
});

describe('lo demás de proveedores no cambia', () => {
  test('todos siguen pudiendo listar; solo el admin elimina', async () => {
    const p = (await alta(PERSONAS.Ximena)).body;
    for (const t of Object.values(PERSONAS)) expect((await request(app).get('/api/proveedores').set('Authorization', `Bearer ${t}`)).status).toBe(200);
    for (const n of ['Óscar', 'Eduardo', 'Alfredo', 'Ximena', 'Alexia']) expect((await request(app).delete(`/api/proveedores/${p.id}`).set('Authorization', `Bearer ${PERSONAS[n]}`)).status).toBe(403);
    expect((await request(app).delete(`/api/proveedores/${p.id}`).set('Authorization', `Bearer ${PERSONAS.Natalia}`)).status).toBe(200);
  });
});
