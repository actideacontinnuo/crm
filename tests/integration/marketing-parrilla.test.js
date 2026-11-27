/** Marketing · parrilla mensual (punto 5): ideas con IA, programación, contenido propio, fotos a ideas, arte con Higgsfield. */
const request = require('supertest');
const express = require('express');
const { createCanvas } = require('@napi-rs/canvas');
const mockDb = require('../helpers/mock-db');
jest.mock('../../api/db', () => require('../helpers/mock-db'));
jest.mock('../../api/_audit', () => ({ logAudit: jest.fn(), clientIp: () => '127.0.0.1' }));
jest.mock('../../api/marketing/higgsfield', () => ({
  iniciarImagen: jest.fn().mockResolvedValue('hf-1'), iniciarVideo: jest.fn().mockResolvedValue('hf-v'), subirEntrada: jest.fn().mockResolvedValue('https://cdn/x.jpg'), consultar: jest.fn(),
}));
const mockCreate = jest.fn();
jest.mock('@anthropic-ai/sdk', () => jest.fn().mockImplementation(() => ({ messages: { create: (...a) => mockCreate(...a) } })));
const hf = require('../../api/marketing/higgsfield');
const router = require('../../api/marketing');

const app = (role = 'admin') => { const a = express(); a.use(express.json()); a.use((req, _r, n) => { req.user = { id: 'natalia', nombre: 'Natalia', role, ejec: 'Natalia Gama' }; n(); }); a.use('/api/marketing', router); return a; };
const foto = () => { const c = createCanvas(600, 800), x = c.getContext('2d'); x.fillStyle = '#334'; x.fillRect(0, 0, 600, 800); return c.toBuffer('image/jpeg'); };
const idea = (o = {}) => ({ tema: 'Servicios', formato: 'post', plantilla: 'oscura', texto: 'EL PROBLEMA NO ES LA IDEA. **ES LA EJECUCIÓN.**', origen: 'propia', copy: 'Copy de la idea.', hashtags: ['#Eventos', 'Produccion'], ...o });
const respuestaIdeas = arr => ({ content: [{ type: 'text', text: 'Aquí va: ' + JSON.stringify(arr) }], stop_reason: 'end_turn' });
const copyJson = { content: [{ type: 'text', text: JSON.stringify({ copy: 'Copy generado.', hashtags: ['#Uno'] }) }], stop_reason: 'end_turn' };
beforeEach(() => { mockDb.resetStore(); process.env.ANTHROPIC_API_KEY = 't'; jest.clearAllMocks(); global.fetch = jest.fn().mockResolvedValue({ ok: true, arrayBuffer: async () => foto().buffer.slice(0), json: async () => ({}), text: async () => '' }); mockCreate.mockImplementation(async () => copyJson); });

describe('POST /parrilla/generar', () => {
  const generar = (b = {}) => request(app()).post('/api/marketing/parrilla/generar').send({ mes: '2030-03', cantidad: 4, ...b });
  test('crea las ideas como piezas en estado "idea" con fecha y hora sugeridas, copy y hashtags', async () => {
    mockCreate.mockImplementationOnce(async () => respuestaIdeas([idea(), idea({ origen: 'ia', prompt: 'dark stage red light', plantilla: 'escenario', formato: 'historia' }), idea({ tema: 'Metodología' }), idea({ tema: 'Cierre', plantilla: 'cierre' })]));
    const r = await generar({ notas: 'Enfócate en producción' });
    expect(r.status).toBe(200); expect(r.body.piezas).toHaveLength(4);
    const [a, b] = r.body.piezas;
    expect(a.estado).toBe('idea'); expect(a.origenSugerido).toBe('propia'); expect(a.hfPrompt).toBeNull();
    expect(b.origenSugerido).toBe('ia'); expect(b.hfPrompt).toMatch(/dark stage/); expect(b.formato).toBe('historia'); expect(b.plantilla).toBe('escenario');
    r.body.piezas.forEach(p => { expect(p.fechaPublicacion.slice(0, 7)).toBe('2030-03'); expect(p.horaPublicacion).toMatch(/^\d\d:\d\d$/); expect(p.sugerencia).toMatch(/referencia general/); expect(p.hashtags).toContain('#EventosQueConectan'); expect(p.copy).toBeTruthy(); });
    expect(new Set(r.body.piezas.map(p => p.fechaPublicacion + p.horaPublicacion)).size).toBe(4);
    expect(JSON.stringify(mockCreate.mock.calls[0][0].messages)).toContain('Enfócate en producción');
    expect(hf.iniciarImagen).not.toHaveBeenCalled(); // generar la parrilla NO gasta créditos de Higgsfield
  });
  test('normaliza lo que mande la IA: plantilla/formato inválidos, origen raro, menos o más ideas que las pedidas', async () => {
    mockCreate.mockImplementationOnce(async () => respuestaIdeas([idea({ plantilla: 'inventada', formato: 'raro', origen: 'otro' }), idea(), idea(), idea(), idea(), idea()]));
    const r = await generar({ cantidad: 3 }); expect(r.body.piezas).toHaveLength(3); expect(r.body.piezas[0].plantilla).toBe('oscura'); expect(r.body.piezas[0].formato).toBe('post'); expect(r.body.piezas[0].origenSugerido).toBe('propia');
    mockCreate.mockImplementationOnce(async () => respuestaIdeas([idea()])); expect((await generar({ cantidad: 5 })).body.piezas).toHaveLength(1);
  });
  test('no pisa horarios ya ocupados por piezas programadas', async () => {
    mockCreate.mockImplementation(async () => respuestaIdeas([idea(), idea(), idea()]));
    const a = (await generar({ cantidad: 3 })).body.piezas, b = (await generar({ cantidad: 3 })).body.piezas;
    const todos = [...a, ...b].map(p => p.fechaPublicacion + p.horaPublicacion); expect(new Set(todos).size).toBe(6);
  });
  test('el mes en curso solo sugiere de hoy en adelante', async () => {
    const mes = new Date().toISOString().slice(0, 7); mockCreate.mockImplementationOnce(async () => respuestaIdeas([idea(), idea()]));
    const r = await generar({ mes, cantidad: 2 }); const hoy = new Date().toISOString().slice(0, 10); r.body.piezas.forEach(p => p.fechaPublicacion && expect(p.fechaPublicacion.slice(0, 10) >= hoy).toBe(true));
  });
  test('validaciones y errores: mes inválido, sin llave, IA con respuesta inválida, cantidad extrema', async () => {
    expect((await generar({ mes: '2030-13' })).status).toBe(400);
    expect((await request(app()).post('/api/marketing/parrilla/generar').send({})).status).toBe(400);
    mockCreate.mockImplementationOnce(async () => ({ content: [{ type: 'text', text: 'no es json' }] })); const x = await generar(); expect(x.status).toBe(502); expect(x.body.error).toMatch(/formato válido/);
    mockCreate.mockImplementationOnce(async () => respuestaIdeas([])); expect((await generar()).status).toBe(502);
    mockCreate.mockImplementationOnce(async () => respuestaIdeas([idea()])); await generar({ cantidad: 9999, porcentajeIA: 500 }); expect(mockCreate.mock.calls.at(-1)[0].max_tokens).toBeLessThanOrEqual(12000);
    delete process.env.ANTHROPIC_API_KEY; expect((await generar()).status).toBe(503);
  });
  test('solo Natalia', async () => { for (const r of ['administracion', 'ejecutivo']) expect((await request(app(r)).post('/api/marketing/parrilla/generar').send({ mes: '2030-03' })).status).toBe(403); });
});

describe('programar (fecha y hora)', () => {
  const nueva = () => mockDb.createRow('mkt_piezas', { tipo: 'imagen', formato: 'post', estado: 'listo', sugerencia: 'x' });
  test('Natalia cambia fecha y hora; deja de ser "sugerida"; se puede quitar de la parrilla', async () => {
    const p = await nueva(); const A = () => request(app()).patch(`/api/marketing/piezas/${p.id}`);
    let r = await A().send({ fecha: '2030-03-14', hora: '13:00' }); expect(r.status).toBe(200); expect(r.body.fechaPublicacion).toBe('2030-03-14'); expect(r.body.horaPublicacion).toBe('13:00'); expect(r.body.sugerencia).toBeNull();
    r = await A().send({ fecha: '' }); expect(r.body.fechaPublicacion).toBeNull(); expect(r.body.horaPublicacion).toBeNull();
  });
  test('rechaza fecha u hora imposibles', async () => {
    const p = await nueva(); const A = b => request(app()).patch(`/api/marketing/piezas/${p.id}`).send(b);
    expect((await A({ fecha: '2030-02-31' })).status).toBe(400); expect((await A({ fecha: 'mañana' })).status).toBe(400); expect((await A({ fecha: '2030-03-14', hora: '25:00' })).status).toBe(400);
  });
  test('el agente puede crear una pieza ya programada (fecha/hora opcionales)', async () => {
    mockCreate.mockImplementation(async a => a.tools ? (a.messages.some(m => Array.isArray(m.content) && m.content.some(b => b.type === 'tool_result')) ? { content: [{ type: 'text', text: 'ok' }], stop_reason: 'end_turn' }
      : { stop_reason: 'tool_use', content: [{ type: 'tool_use', id: 't', name: 'crear_pieza_con_foto', input: { foto_n: 1, plantilla: 'oscura', formato: 'post', texto: 'HOLA', fecha: '2030-03-20', hora: '09:00' } }] }) : copyJson);
    const r = await request(app()).post('/api/marketing/agente').field('mensaje', 'programa para el 20').attach('fotos', foto(), { filename: 'a.jpg', contentType: 'image/jpeg' });
    expect(r.body.piezas[0].fechaPublicacion).toBe('2030-03-20'); expect(r.body.piezas[0].horaPublicacion).toBe('09:00');
  });
});

describe('idea → pieza lista', () => {
  const crearIdea = async (o = {}) => (await mockDb.createRow('mkt_piezas', { tipo: 'imagen', formato: 'post', plantilla: 'oscura', texto: 'HOLA **MUNDO**', estado: 'idea', origenSugerido: 'propia', copy: 'Copy de la idea', hashtags: '#A #B', ...o }));
  test('idea de foto propia: Natalia sube su foto → arte con el diseño, conserva SU copy y hashtags', async () => {
    const p = await crearIdea();
    const r = await request(app()).post(`/api/marketing/piezas/${p.id}/foto`).attach('foto', foto(), { filename: 'f.jpg', contentType: 'image/jpeg' });
    expect(r.status).toBe(200); expect(r.body.estado).toBe('listo'); expect(r.body.archivoFinal).toBeTruthy(); expect(r.body.archivoOriginal).toBeTruthy(); expect(r.body.copy).toBe('Copy de la idea'); expect(r.body.hashtags).toBe('#A #B');
    expect(mockCreate).not.toHaveBeenCalled(); // ya tenía copy: no se gasta otra llamada de IA
  });
  test('sin copy previo se escribe uno; plantilla "ninguna" respeta la foto tal cual', async () => {
    const p = await crearIdea({ copy: null, hashtags: null, plantilla: 'ninguna' });
    const r = await request(app()).post(`/api/marketing/piezas/${p.id}/foto`).attach('foto', foto(), { filename: 'f.jpg', contentType: 'image/jpeg' });
    expect(r.body.copy).toBe('Copy generado.');
  });
  test('si falla la IA al escribir el copy, la pieza queda lista con aviso', async () => {
    const p = await crearIdea({ copy: null }); mockCreate.mockRejectedValueOnce(new Error('IA caída'));
    const r = await request(app()).post(`/api/marketing/piezas/${p.id}/foto`).attach('foto', foto(), { filename: 'f.jpg', contentType: 'image/jpeg' });
    expect(r.body.estado).toBe('listo'); expect(r.body.error).toMatch(/copy/);
  });
  test('errores: sin archivo, pieza de video, pieza inexistente', async () => {
    const p = await crearIdea(); expect((await request(app()).post(`/api/marketing/piezas/${p.id}/foto`)).status).toBe(400);
    const v = await crearIdea({ tipo: 'video' }); expect((await request(app()).post(`/api/marketing/piezas/${v.id}/foto`).attach('foto', foto(), { filename: 'f.jpg', contentType: 'image/jpeg' })).status).toBe(400);
    expect((await request(app()).post('/api/marketing/piezas/no-existe/foto').attach('foto', foto(), { filename: 'f.jpg', contentType: 'image/jpeg' })).status).toBe(404);
  });
  test('idea con IA: "generar arte" manda el prompt a Higgsfield; al terminar queda lista conservando el copy de la idea', async () => {
    const p = await crearIdea({ origenSugerido: 'ia', hfPrompt: 'dark stage', origen: 'higgsfield' });
    const r = await request(app()).post(`/api/marketing/piezas/${p.id}/generar-arte`); expect(r.status).toBe(200); expect(r.body.estado).toBe('generando'); expect(hf.iniciarImagen).toHaveBeenCalledWith(expect.objectContaining({ prompt: 'dark stage', formato: 'post' }));
    hf.consultar.mockResolvedValueOnce({ estado: 'listo', url: 'https://cdn/r.jpg' });
    const fin = await request(app()).get(`/api/marketing/piezas/${p.id}`); expect(fin.body.estado).toBe('listo'); expect(fin.body.copy).toBe('Copy de la idea'); expect(fin.body.hashtags).toBe('#A #B'); expect(mockCreate).not.toHaveBeenCalled();
  });
  test('generar arte: rechaza ideas de foto propia, piezas que ya tienen arte, y reporta fallas de Higgsfield', async () => {
    const propia = await crearIdea(); expect((await request(app()).post(`/api/marketing/piezas/${propia.id}/generar-arte`)).status).toBe(400);
    const lista = await crearIdea({ estado: 'listo', hfPrompt: 'x' }); expect((await request(app()).post(`/api/marketing/piezas/${lista.id}/generar-arte`)).status).toBe(400);
    const ia = await crearIdea({ hfPrompt: 'x' }); hf.iniciarImagen.mockRejectedValueOnce(Object.assign(new Error('Higgsfield: sin créditos'), { status: 502 }));
    const r = await request(app()).post(`/api/marketing/piezas/${ia.id}/generar-arte`); expect(r.status).toBe(502); expect((await mockDb.getRow('mkt_piezas', ia.id)).estado).toBe('idea');
  });
});

describe('POST /piezas/subir — contenido propio', () => {
  const subir = (buf, nombre, tipo, campos = {}) => { let r = request(app()).post('/api/marketing/piezas/subir'); for (const [k, v] of Object.entries(campos)) r = r.field(k, v); return buf ? r.attach('archivo', buf, { filename: nombre, contentType: tipo }) : r; };
  test('foto con el diseño de la agencia, programada, con copy y hashtags', async () => {
    const r = await subir(foto(), 'a.jpg', 'image/jpeg', { plantilla: 'mitad', formato: 'post', texto: 'SI TU EVENTO NO ESTÁ BIEN EJECUTADO', tema: 'Montaje', fecha: '2030-03-12', hora: '09:00' });
    expect(r.status).toBe(200); expect(r.body.tipo).toBe('imagen'); expect(r.body.plantilla).toBe('mitad'); expect(r.body.estado).toBe('listo'); expect(r.body.origenSugerido).toBe('propia');
    expect(r.body.fechaPublicacion).toBe('2030-03-12'); expect(r.body.horaPublicacion).toBe('09:00'); expect(r.body.copy).toBe('Copy generado.');
  });
  test('foto sin plantilla se guarda tal cual', async () => { const r = await subir(foto(), 'a.jpg', 'image/jpeg'); expect(r.body.plantilla).toBe('ninguna'); expect(r.body.archivoFinal).toBeTruthy(); });
  test('video MP4 y MOV: se guarda sin tocar y se escribe su copy a partir del tema', async () => {
    for (const [n, t] of [['v.mp4', 'video/mp4'], ['v.mov', 'video/quicktime']]) {
      const r = await subir(Buffer.from('video-falso'), n, t, { tema: 'Montaje en 60 segundos', formato: 'historia', fecha: '2030-03-18' });
      expect(r.status).toBe(200); expect(r.body.tipo).toBe('video'); expect(r.body.archivoFinal).toBeTruthy(); expect(r.body.archivoOriginal).toBeNull(); expect(r.body.plantilla).toBeNull(); expect(r.body.copy).toBe('Copy generado.'); expect(r.body.horaPublicacion).toBeNull();
    }
  });
  test('rechaza archivos no permitidos, sin archivo y fechas/horas inválidas', async () => {
    expect((await subir(null, '', '')).status).toBe(400);
    expect((await subir(Buffer.from('x'), 'a.pdf', 'application/pdf')).status).toBe(400);
    expect((await subir(foto(), 'a.jpg', 'image/jpeg', { fecha: '2030-02-31' })).status).toBe(400);
    expect((await subir(foto(), 'a.jpg', 'image/jpeg', { fecha: '2030-03-12', hora: '99:99' })).status).toBe(400);
  });
  test('si falla el copy, el contenido se guarda igual con aviso', async () => {
    mockCreate.mockRejectedValueOnce(new Error('IA caída')); const r = await subir(foto(), 'a.jpg', 'image/jpeg'); expect(r.status).toBe(200); expect(r.body.error).toMatch(/copy/);
  });
  test('solo Natalia', async () => { expect((await request(app('ejecutivo')).post('/api/marketing/piezas/subir').attach('archivo', foto(), { filename: 'a.jpg', contentType: 'image/jpeg' })).status).toBe(403); });
});
