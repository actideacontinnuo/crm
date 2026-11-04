/** Motor de diseño (plantillas de la agencia) y cliente de Higgsfield. */
const { createCanvas } = require('@napi-rs/canvas');
const render = require('../../api/marketing/render');
const hf = require('../../api/marketing/higgsfield');

const foto = () => { const c = createCanvas(500, 700), x = c.getContext('2d'); x.fillStyle = '#556'; x.fillRect(0, 0, 500, 700); x.fillStyle = '#d22'; x.fillRect(60, 120, 380, 300); return c.toBuffer('image/png'); };
const esJpeg = b => b[0] === 0xff && b[1] === 0xd8;

describe('render — plantillas de la agencia', () => {
  const textos = { corto: 'EL PROBLEMA NO ES LA IDEA.\n**ES LA EJECUCIÓN.**', titulo: 'OFRECEMOS SOLUCIONES\n\nINTEGRALES EN EVENTOS CORPORATIVOS, DESDE EL DISEÑO HASTA LA EJECUCIÓN FINAL.',
    largo: Array(60).fill('palabra **clave**').join(' '), vacio: '' };
  for (const plantilla of Object.keys(render.PLANTILLAS)) {
    for (const formato of Object.keys(render.FORMATOS)) {
      test(`${plantilla} / ${formato}: con foto devuelve JPEG del tamaño del formato`, async () => {
        const b = await render.componer({ plantilla, formato, texto: textos.titulo, foto: foto() });
        expect(esJpeg(b)).toBe(true);
        const { loadImage } = require('@napi-rs/canvas'); const im = await loadImage(b);
        expect([im.width, im.height]).toEqual([render.FORMATOS[formato].w, render.FORMATOS[formato].h]);
      });
    }
    test(`${plantilla}: sin foto, texto largo, vacío y sin pie no truena`, async () => {
      for (const t of [textos.largo, textos.vacio, textos.corto]) expect(esJpeg(await render.componer({ plantilla, texto: t, pie: false }))).toBe(true);
    });
  }
  test('un "\\n" escrito literal (como lo manda a veces la IA) equivale a un salto de línea real', async () => {
    for (const pl of ['escenario', 'oscura']) expect(Buffer.compare(await render.componer({ plantilla: pl, texto: 'A\\n\\nB' }), await render.componer({ plantilla: pl, texto: 'A\n\nB' }))).toBe(0);
  });
  test('plantilla o formato desconocidos usan los valores por omisión', async () => {
    expect(esJpeg(await render.componer({ plantilla: 'inexistente', formato: 'raro', texto: 'HOLA', foto: foto() }))).toBe(true);
  });
  test('el texto de la pieza se escribe en MAYÚSCULAS (estilo de la agencia)', async () => {
    const a = await render.componer({ plantilla: 'cierre', texto: 'hola mundo' }); const b = await render.componer({ plantilla: 'cierre', texto: 'HOLA MUNDO' });
    expect(Buffer.compare(a, b)).toBe(0);
  });
});

describe('higgsfield — cliente de la API', () => {
  const resp = (ok, body, status = ok ? 200 : 400) => ({ ok, status, text: async () => (typeof body === 'string' ? body : JSON.stringify(body)) });
  beforeEach(() => { process.env.HIGGSFIELD_API_KEY = 'id:secreto'; global.fetch = jest.fn(); });

  test('sin llave o con formato inválido: error 503 claro', async () => {
    process.env.HIGGSFIELD_API_KEY = 'solo-una-parte';
    await expect(hf.iniciarImagen({ prompt: 'x' })).rejects.toMatchObject({ status: 503, message: expect.stringMatching(/HIGGSFIELD_API_KEY/) });
  });
  test('iniciarImagen envía Authorization Key, aspecto por formato e idempotencia', async () => {
    global.fetch.mockResolvedValue(resp(true, { request_id: 'r1' }));
    expect(await hf.iniciarImagen({ prompt: 'escenario', formato: 'historia', idem: 'abc' })).toBe('r1');
    const [url, o] = global.fetch.mock.calls[0];
    expect(url).toBe('https://api.higgsfield.ai/higgsfield-ai/soul/v2/standard');
    expect(o.headers.Authorization).toBe('Key id:secreto'); expect(o.headers['Idempotency-Key']).toBe('abc');
    expect(JSON.parse(o.body)).toMatchObject({ prompt: 'escenario', aspect_ratio: '9:16' });
    global.fetch.mockResolvedValue(resp(true, { request_id: 'r2' })); await hf.iniciarImagen({ prompt: 'x', formato: 'inexistente' });
    expect(JSON.parse(global.fetch.mock.calls[1][1].body).aspect_ratio).toBe('3:4');
  });
  test('credenciales rechazadas, sin créditos y otros errores se traducen', async () => {
    global.fetch.mockResolvedValue(resp(false, { detail: 'Invalid credentials' }, 401));
    await expect(hf.iniciarImagen({ prompt: 'x' })).rejects.toMatchObject({ status: 502, message: expect.stringMatching(/credenciales/) });
    global.fetch.mockResolvedValue(resp(false, { detail: 'Not enough credits' }, 402));
    await expect(hf.iniciarImagen({ prompt: 'x' })).rejects.toThrow(/créditos/);
    global.fetch.mockResolvedValue(resp(false, 'boom', 500));
    await expect(hf.iniciarImagen({ prompt: 'x' })).rejects.toThrow(/Higgsfield: boom/);
  });
  test('video: acota la duración a 2–15 s y manda el prompt solo si existe', async () => {
    global.fetch.mockResolvedValue(resp(true, { request_id: 'v1' }));
    await hf.iniciarVideo({ imageUrl: 'https://x/y.jpg', duracion: 99 });
    expect(JSON.parse(global.fetch.mock.calls[0][1].body)).toEqual({ image_url: 'https://x/y.jpg', duration: 15, resolution: '1080p' });
    await hf.iniciarVideo({ imageUrl: 'https://x/y.jpg', duracion: 0, prompt: 'zoom' });
    expect(JSON.parse(global.fetch.mock.calls[1][1].body)).toMatchObject({ duration: 5, prompt: 'zoom' });
    await hf.iniciarVideo({ imageUrl: 'https://x/y.jpg', duracion: 1 });
    expect(JSON.parse(global.fetch.mock.calls[2][1].body).duration).toBe(2);
  });
  test('subirEntrada pide URL, sube sin credenciales de Higgsfield y devuelve la URL pública', async () => {
    global.fetch.mockResolvedValueOnce(resp(true, { upload_url: 'https://s3/up', public_url: 'https://cdn/pub.jpg', upload_headers: { 'Content-Type': 'image/jpeg' } })).mockResolvedValueOnce({ ok: true });
    expect(await hf.subirEntrada(Buffer.from('x'))).toBe('https://cdn/pub.jpg');
    expect(global.fetch.mock.calls[1][1].headers.Authorization).toBeUndefined();
    global.fetch.mockResolvedValueOnce(resp(true, { upload_url: 'https://s3/up', public_url: 'p' })).mockResolvedValueOnce({ ok: false });
    await expect(hf.subirEntrada(Buffer.from('x'))).rejects.toThrow(/enviar la imagen/);
  });
  test('consultar traduce todos los estados', async () => {
    const est = async body => { global.fetch.mockResolvedValue(resp(true, body)); return hf.consultar('rid'); };
    expect(await est({ status: 'queued' })).toEqual({ estado: 'generando' });
    expect(await est({ status: 'in_progress' })).toEqual({ estado: 'generando' });
    expect(await est({ status: 'completed', images: [{ url: 'u1' }] })).toEqual({ estado: 'listo', url: 'u1' });
    expect(await est({ status: 'completed', video: { url: 'u2' } })).toEqual({ estado: 'listo', url: 'u2' });
    expect(await est({ status: 'completed' })).toEqual({ estado: 'listo', url: null });
    expect((await est({ status: 'failed', error: 'mal' })).error).toBe('mal');
    expect((await est({ status: 'failed' })).error).toMatch(/no pudo generar/);
    expect((await est({ status: 'nsfw' })).error).toMatch(/moderación/);
    expect((await est({ status: 'canceled' })).error).toMatch(/cancelada/);
  });
});
