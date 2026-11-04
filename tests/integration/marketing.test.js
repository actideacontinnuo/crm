/**
 * Marketing — estudio de piezas Instagram (solo Natalia): agente con fotos subidas,
 * generación con Higgsfield (simulada), copy por pieza y permisos.
 */
const request = require('supertest');
const express = require('express');
const { createCanvas } = require('@napi-rs/canvas');
const mockDb = require('../helpers/mock-db');

jest.mock('../../api/db', () => require('../helpers/mock-db'));
jest.mock('../../api/_audit', () => ({ logAudit: jest.fn(), clientIp: () => '127.0.0.1' }));
jest.mock('../../api/marketing/higgsfield', () => ({
  iniciarImagen: jest.fn().mockResolvedValue('hf-img-1'),
  iniciarVideo: jest.fn().mockResolvedValue('hf-vid-1'),
  subirEntrada: jest.fn().mockResolvedValue('https://cdn.test/entrada.jpg'),
  consultar: jest.fn(),
}));
const mockCreate = jest.fn();
jest.mock('@anthropic-ai/sdk', () => jest.fn().mockImplementation(() => ({ messages: { create: (...a) => mockCreate(...a) } })));

const hf = require('../../api/marketing/higgsfield');
const router = require('../../api/marketing');

function app(role = 'admin') {
  const a = express(); a.use(express.json());
  a.use((req, _res, next) => { req.user = { id: 'natalia', nombre: 'Natalia', role, ejec: 'Natalia Gama' }; next(); });
  a.use('/api/marketing', router); return a;
}
function foto() { const c = createCanvas(600, 800), x = c.getContext('2d'); x.fillStyle = '#334'; x.fillRect(0, 0, 600, 800); x.fillStyle = '#c22'; x.fillRect(100, 200, 400, 300); return c.toBuffer('image/jpeg'); }

const copyJson = { type: 'text', text: JSON.stringify({ copy: 'Ejecución sin excusas. Cotiza tu evento.', hashtags: ['#Eventos', 'Produccion'] }) };
beforeEach(() => {
  mockDb.resetStore(); process.env.ANTHROPIC_API_KEY = 'test'; jest.clearAllMocks();
  global.fetch = jest.fn().mockResolvedValue({ ok: true, arrayBuffer: async () => foto().buffer.slice(0), json: async () => ({}), text: async () => '' });
  mockCreate.mockImplementation(async args => {
    if (!args.tools) return { content: [copyJson], stop_reason: 'end_turn' };
    const yaUso = args.messages.some(m => Array.isArray(m.content) && m.content.some(b => b.type === 'tool_result'));
    if (yaUso) return { content: [{ type: 'text', text: 'Listo: armé 2 láminas.' }], stop_reason: 'end_turn' };
    return { stop_reason: 'tool_use', content: [
      { type: 'tool_use', id: 't1', name: 'crear_pieza_con_foto', input: { foto_n: 1, plantilla: 'oscura', formato: 'post', texto: 'EL PROBLEMA NO ES LA IDEA.\n**ES LA EJECUCIÓN.**', grupo: 'abril', orden: 1 } },
      { type: 'tool_use', id: 't2', name: 'crear_pieza_con_foto', input: { foto_n: 2, plantilla: 'cierre', formato: 'post', texto: 'HABLEMOS DE TU PRÓXIMO **EVENTO.**', grupo: 'abril', orden: 2 } },
    ] };
  });
});

describe('permisos', () => {
  test.each(['administracion', 'ejecutivo'])('rol %s no entra a Marketing', async role => {
    expect((await request(app(role)).get('/api/marketing/piezas')).status).toBe(403);
    expect((await request(app(role)).post('/api/marketing/agente').field('mensaje', 'hola')).status).toBe(403);
  });
});

describe('agente con fotos subidas', () => {
  test('crea una pieza por foto con diseño, copy y hashtags propios, y agrupa el carrusel', async () => {
    const r = await request(app()).post('/api/marketing/agente').field('mensaje', 'hazme un carrusel')
      .attach('fotos', foto(), { filename: 'a.jpg', contentType: 'image/jpeg' }).attach('fotos', foto(), { filename: 'b.jpg', contentType: 'image/jpeg' });
    expect(r.status).toBe(200);
    expect(r.body.respuesta).toMatch(/Listo/);
    expect(r.body.piezas).toHaveLength(2);
    const [p1, p2] = r.body.piezas;
    expect(p1.grupo).toBe(p2.grupo); expect(p1.grupo).toMatch(/:abril$/);
    expect([p1.orden, p2.orden]).toEqual([1, 2]);
    expect(p1.plantilla).toBe('oscura'); expect(p2.plantilla).toBe('cierre');
    expect(p1.estado).toBe('listo'); expect(p1.archivoFinal).toBeTruthy();
    expect(p1.copy).toMatch(/Ejecución/); expect(p1.hashtags).toContain('#EventosQueConectan'); expect(p1.hashtags).toContain('#Produccion');
  });
  test('sin llave de IA responde 503 claro', async () => {
    delete process.env.ANTHROPIC_API_KEY;
    const r = await request(app()).post('/api/marketing/agente').field('mensaje', 'hola');
    expect(r.status).toBe(503); expect(r.body.error).toMatch(/ANTHROPIC_API_KEY/);
  });
  test('pedir una foto que no existe devuelve error a la herramienta, no truena', async () => {
    mockCreate.mockImplementationOnce(async () => ({ stop_reason: 'tool_use', content: [{ type: 'tool_use', id: 'x', name: 'crear_pieza_con_foto', input: { foto_n: 3, plantilla: 'oscura', formato: 'post', texto: 'HOLA' } }] }))
      .mockImplementationOnce(async () => ({ content: [{ type: 'text', text: 'No encontré esa foto.' }], stop_reason: 'end_turn' }));
    const r = await request(app()).post('/api/marketing/agente').field('mensaje', 'usa la foto 3').attach('fotos', foto(), { filename: 'a.jpg', contentType: 'image/jpeg' });
    expect(r.status).toBe(200); expect(r.body.piezas).toHaveLength(0);
  });
});

describe('Higgsfield', () => {
  const pedirImagen = () => mockCreate.mockImplementationOnce(async () => ({ stop_reason: 'tool_use', content: [{ type: 'tool_use', id: 'h', name: 'generar_arte_higgsfield', input: { prompt: 'dark stage red neon', plantilla: 'oscura', formato: 'historia', texto: 'UN EVENTO **COMIENZA EN LA PLANEACIÓN.**' } }] }))
    .mockImplementationOnce(async () => ({ content: [{ type: 'text', text: 'En unos minutos queda lista.' }], stop_reason: 'end_turn' }));

  test('la imagen se genera de forma asíncrona y al terminar se compone, se guarda y recibe su copy', async () => {
    pedirImagen();
    const r = await request(app()).post('/api/marketing/agente').field('mensaje', 'genera una historia');
    expect(r.status).toBe(200); expect(hf.iniciarImagen).toHaveBeenCalledWith(expect.objectContaining({ formato: 'historia' }));
    expect(r.body.piezas[0].estado).toBe('generando');
    hf.consultar.mockResolvedValueOnce({ estado: 'generando' });
    expect((await request(app()).get(`/api/marketing/piezas/${r.body.piezas[0].id}`)).body.estado).toBe('generando');
    hf.consultar.mockResolvedValueOnce({ estado: 'listo', url: 'https://cdn.test/x.jpg' });
    const fin = await request(app()).get(`/api/marketing/piezas/${r.body.piezas[0].id}`);
    expect(fin.body.estado).toBe('listo'); expect(fin.body.archivoFinal).toBeTruthy(); expect(fin.body.copy).toMatch(/Ejecución/);
  });
  test('si Higgsfield falla, la pieza queda en error con el motivo', async () => {
    pedirImagen();
    const r = await request(app()).post('/api/marketing/agente').field('mensaje', 'genera');
    hf.consultar.mockResolvedValueOnce({ estado: 'error', error: 'sin créditos' });
    const fin = await request(app()).get(`/api/marketing/piezas/${r.body.piezas[0].id}`);
    expect(fin.body.estado).toBe('error'); expect(fin.body.error).toBe('sin créditos');
  });
  test('límite de generaciones por mensaje', async () => {
    const uso = i => ({ type: 'tool_use', id: 'g' + i, name: 'generar_arte_higgsfield', input: { prompt: 'x', formato: 'post' } });
    mockCreate.mockImplementationOnce(async () => ({ stop_reason: 'tool_use', content: Array.from({ length: 8 }, (_, i) => uso(i)) }))
      .mockImplementationOnce(async () => ({ content: [{ type: 'text', text: 'ok' }], stop_reason: 'end_turn' }));
    const r = await request(app()).post('/api/marketing/agente').field('mensaje', 'genera 8');
    expect(r.body.piezas).toHaveLength(6); expect(hf.iniciarImagen).toHaveBeenCalledTimes(6);
  });
  test('video desde una foto subida', async () => {
    mockCreate.mockImplementationOnce(async () => ({ stop_reason: 'tool_use', content: [{ type: 'tool_use', id: 'v', name: 'generar_video_higgsfield', input: { foto_n: 1, formato: 'historia', prompt: 'slow camera push', duracion: 6 } }] }))
      .mockImplementationOnce(async () => ({ content: [{ type: 'text', text: 'Video en proceso.' }], stop_reason: 'end_turn' }));
    const r = await request(app()).post('/api/marketing/agente').field('mensaje', 'anima la foto').attach('fotos', foto(), { filename: 'a.jpg', contentType: 'image/jpeg' });
    expect(hf.subirEntrada).toHaveBeenCalled(); expect(hf.iniciarVideo).toHaveBeenCalledWith(expect.objectContaining({ duracion: 6, imageUrl: 'https://cdn.test/entrada.jpg' }));
    expect(r.body.piezas[0].tipo).toBe('video');
    hf.consultar.mockResolvedValueOnce({ estado: 'listo', url: 'https://cdn.test/v.mp4' });
    const fin = await request(app()).get(`/api/marketing/piezas/${r.body.piezas[0].id}`);
    expect(fin.body.estado).toBe('listo'); expect(fin.body.copy).toBeTruthy();
  });
});

describe('galería', () => {
  test('editar copy, aprobar y eliminar (archivar) una pieza', async () => {
    const r = await request(app()).post('/api/marketing/agente').field('mensaje', 'x').attach('fotos', foto(), { filename: 'a.jpg', contentType: 'image/jpeg' }).attach('fotos', foto(), { filename: 'b.jpg', contentType: 'image/jpeg' });
    const id = r.body.piezas[0].id;
    const e = await request(app()).patch(`/api/marketing/piezas/${id}`).send({ copy: 'Nuevo copy', estado: 'aprobada' });
    expect(e.body.copy).toBe('Nuevo copy'); expect(e.body.estado).toBe('aprobada');
    expect((await request(app()).patch(`/api/marketing/piezas/${id}`).send({ estado: 'otra' })).status).toBe(400);
    expect((await request(app()).delete(`/api/marketing/piezas/${id}`)).body.ok).toBe(true);
    expect((await request(app()).get('/api/marketing/piezas')).body).toHaveLength(1);
  });
  test('regenerar copy de una pieza', async () => {
    const r = await request(app()).post('/api/marketing/agente').field('mensaje', 'x').attach('fotos', foto(), { filename: 'a.jpg', contentType: 'image/jpeg' }).attach('fotos', foto(), { filename: 'b.jpg', contentType: 'image/jpeg' });
    const c = await request(app()).post(`/api/marketing/piezas/${r.body.piezas[0].id}/copy`).send({ indicaciones: 'más corto' });
    expect(c.status).toBe(200); expect(c.body.hashtags).toContain('#ActideaContinnuo');
  });
});

describe('casos límite', () => {
  const unaPieza = async () => (await request(app()).post('/api/marketing/agente').field('mensaje', 'x').attach('fotos', foto(), { filename: 'a.jpg', contentType: 'image/jpeg' }).attach('fotos', foto(), { filename: 'b.jpg', contentType: 'image/jpeg' })).body.piezas[0];
  const herramienta = (name, input) => mockCreate.mockImplementationOnce(async () => ({ stop_reason: 'tool_use', content: [{ type: 'tool_use', id: 'k', name, input }] }))
    .mockImplementationOnce(async () => ({ content: [{ type: 'text', text: 'ok' }], stop_reason: 'end_turn' }));

  test('mensaje vacío sin fotos se rechaza', async () => {
    expect((await request(app()).post('/api/marketing/agente')).status).toBe(400);
  });
  test('el agente puede reescribir el copy de una pieza', async () => {
    const p = await unaPieza(); mockCreate.mockClear();
    herramienta('reescribir_copy', { pieza_id: p.id, indicaciones: 'más corto' });
    const r = await request(app()).post('/api/marketing/agente').field('mensaje', 'acorta el copy').field('historial', JSON.stringify([{ role: 'user', content: 'hola' }, { role: 'assistant', content: 'hola' }, null]));
    expect(r.status).toBe(200);
    const llamadaCopy = mockCreate.mock.calls.find(c => !c[0].tools); expect(JSON.stringify(llamadaCopy[0].messages)).toContain('más corto');
  });
  test('herramienta desconocida y historial inválido no truenan', async () => {
    herramienta('hacer_magia', {});
    const r = await request(app()).post('/api/marketing/agente').field('mensaje', 'x').field('historial', '{no es json');
    expect(r.status).toBe(200);
  });
  test('video desde una pieza ya lista; error si la pieza no tiene imagen', async () => {
    const p = await unaPieza();
    herramienta('generar_video_higgsfield', { pieza_id: p.id, formato: 'post' });
    let r = await request(app()).post('/api/marketing/agente').field('mensaje', 'anima la pieza');
    expect(r.body.piezas[0].tipo).toBe('video'); expect(r.body.piezas[0].archivoOriginal).toBeTruthy();
    const sinImg = await mockDb.createRow('mkt_piezas', { tipo: 'imagen', formato: 'post', estado: 'generando', hfRequestId: 'q' });
    herramienta('generar_video_higgsfield', { pieza_id: sinImg.id, formato: 'post' });
    r = await request(app()).post('/api/marketing/agente').field('mensaje', 'anima'); expect(r.body.piezas).toHaveLength(0);
    herramienta('generar_video_higgsfield', { formato: 'post' });
    r = await request(app()).post('/api/marketing/agente').field('mensaje', 'anima nada'); expect(r.body.piezas).toHaveLength(0);
  });
  test('si Higgsfield rechaza las credenciales, la pieza queda en error; un fallo de red se reintenta', async () => {
    herramienta('generar_arte_higgsfield', { prompt: 'x', formato: 'post' });
    const r = await request(app()).post('/api/marketing/agente').field('mensaje', 'genera'); const id = r.body.piezas[0].id;
    hf.consultar.mockRejectedValueOnce(new Error('socket hang up'));
    expect((await request(app()).get(`/api/marketing/piezas/${id}`)).body.estado).toBe('generando');
    hf.consultar.mockRejectedValueOnce(new Error('Higgsfield rechazó las credenciales (llave inválida o revocada).'));
    const f = await request(app()).get(`/api/marketing/piezas/${id}`); expect(f.body.estado).toBe('error'); expect(f.body.error).toMatch(/credenciales/);
  });
  test('si la IA no logra escribir el copy, la pieza se entrega igual con aviso', async () => {
    mockCreate.mockImplementation(async args => { if (!args.tools) throw new Error('API caída'); return { content: [{ type: 'text', text: 'hecho' }], stop_reason: 'end_turn' }; });
    mockCreate.mockImplementationOnce(async () => ({ stop_reason: 'tool_use', content: [{ type: 'tool_use', id: 'z', name: 'crear_pieza_con_foto', input: { foto_n: 1, plantilla: 'mitad', formato: 'cuadrado', texto: 'HOLA' } }] }));
    const r = await request(app()).post('/api/marketing/agente').field('mensaje', 'x').attach('fotos', foto(), { filename: 'a.jpg', contentType: 'image/jpeg' });
    expect(r.body.piezas[0].estado).toBe('listo'); expect(r.body.piezas[0].error).toMatch(/no se pudo escribir el copy/);
  });
  test('errores de la base y piezas inexistentes se devuelven como JSON en cada ruta', async () => {
    for (const [m, ruta] of [['get', '/piezas/no-existe'], ['patch', '/piezas/no-existe'], ['post', '/piezas/no-existe/copy']]) {
      const r = await request(app())[m](`/api/marketing${ruta}`).send({ copy: 'x' }); expect(r.status).toBe(404); expect(r.body.error).toBeTruthy();
    }
    for (const [m, ruta] of [['get', '/piezas'], ['get', '/piezas/x'], ['patch', '/piezas/x'], ['delete', '/piezas/x'], ['post', '/piezas/x/copy']]) {
      mockDb.setFailNext('bd caída', 1);
      const r = await request(app())[m](`/api/marketing${ruta}`).send({ copy: 'x' }); expect(r.status).toBe(500); expect(r.body.error).toMatch(/bd caída/);
    }
    mockCreate.mockRejectedValueOnce(new Error('IA caída'));
    const r = await request(app()).post('/api/marketing/agente').field('mensaje', 'x'); expect(r.status).toBe(500); expect(r.body.error).toMatch(/IA caída/);
  });
  test('plantillas disponibles', async () => {
    const r = await request(app()).get('/api/marketing/plantillas'); expect(Object.keys(r.body.plantillas)).toContain('oscura'); expect(r.body.formatos.historia.h).toBe(1920);
  });
});

describe('respuestas imperfectas del modelo', () => {
  const crear = () => request(app()).post('/api/marketing/agente').field('mensaje', 'x').attach('fotos', foto(), { filename: 'a.jpg', contentType: 'image/jpeg' }).attach('fotos', foto(), { filename: 'b.jpg', contentType: 'image/jpeg' });
  test('JSON cortado a la mitad: se rescata el copy y los hashtags, nunca se muestra el JSON crudo', async () => {
    mockCreate.mockImplementation(async args => args.tools ? { content: [{ type: 'text', text: 'ok' }], stop_reason: 'end_turn' }
      : { content: [{ type: 'text', text: '{"copy":"Ejecución sin excusas.\\nCotiza hoy.","hashtags":["#Eventos","#Producción","#CDMX' }], stop_reason: 'max_tokens' });
    mockCreate.mockImplementationOnce(async () => ({ stop_reason: 'tool_use', content: [{ type: 'tool_use', id: 'c', name: 'crear_pieza_con_foto', input: { foto_n: 1, plantilla: 'oscura', formato: 'post', texto: 'A' } }] }));
    const r = await request(app()).post('/api/marketing/agente').field('mensaje', 'x').attach('fotos', foto(), { filename: 'a.jpg', contentType: 'image/jpeg' });
    const p = r.body.piezas[0]; expect(p.copy).toBe('Ejecución sin excusas.\nCotiza hoy.'); expect(p.copy).not.toContain('{'); expect(p.hashtags).toContain('#Eventos'); expect(p.hashtags).toContain('#EventosQueConectan');
  });
  test('texto plano sin JSON también se aprovecha como copy', async () => {
    mockCreate.mockImplementation(async args => args.tools ? { content: [{ type: 'text', text: 'ok' }], stop_reason: 'end_turn' } : { content: [{ type: 'text', text: 'Una gran producción. #Eventos' }], stop_reason: 'end_turn' });
    mockCreate.mockImplementationOnce(async () => ({ stop_reason: 'tool_use', content: [{ type: 'tool_use', id: 'c', name: 'crear_pieza_con_foto', input: { foto_n: 1, plantilla: 'mitad', formato: 'post', texto: 'A\\n\\nB' } }] }));
    const r = await request(app()).post('/api/marketing/agente').field('mensaje', 'x').attach('fotos', foto(), { filename: 'a.jpg', contentType: 'image/jpeg' });
    expect(r.body.piezas[0].copy).toContain('Una gran producción'); expect(r.body.piezas[0].hashtags).toContain('#Eventos');
  });
});
