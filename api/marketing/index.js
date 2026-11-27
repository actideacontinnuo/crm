// Marketing — estudio de piezas para Instagram (solo Natalia).
// Natalia le habla al agente, sube fotos o pide arte nuevo con Higgsfield, y recibe piezas
// (imágenes, carruseles, videos) con el diseño de la agencia + copy y hashtags de cada una.
// El diseño lo pone render.js (plantillas fijas); la IA solo escribe el copy y genera la foto.
const express = require('express');
const multer = require('multer');
const crypto = require('crypto');
const Anthropic = require('@anthropic-ai/sdk');
const { createCanvas, loadImage } = require('@napi-rs/canvas');
const router = express.Router();
const { queryDB, getRow, createRow, updateRow, archiveRow, subirArchivo, urlFirmada } = require('../db');
const { logAudit, clientIp } = require('../_audit');
const render = require('./render');
const hf = require('./higgsfield');
const marca = require('./marca');
const parrilla = require('./parrilla');

const BUCKET = 'marketing';
const MODELO = 'claude-sonnet-5-5';
const MAX_GENERACIONES = 6; // por mensaje al agente: cuida los créditos de Higgsfield
const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 15 * 1024 * 1024, files: 10 },
  fileFilter: (_req, f, cb) => cb(null, ['image/jpeg', 'image/png', 'image/webp'].includes(f.mimetype)) });

const uploadGrande = multer({ storage: multer.memoryStorage(), limits: { fileSize: 50 * 1024 * 1024, files: 1 },
  fileFilter: (_req, f, cb) => cb(null, ['image/jpeg', 'image/png', 'image/webp', 'video/mp4', 'video/quicktime'].includes(f.mimetype)) });

// Defensa en profundidad: solo Natalia (rol admin), aunque server.js ya filtra.
router.use((req, res, next) => (req.user?.role === 'admin' ? next() : res.status(403).json({ error: 'Marketing es exclusivo de Dirección.' })));

const quien = req => req.user?.ejec || req.user?.nombre || req.user?.id;
const cliente = () => new Anthropic();

// ── Imágenes ─────────────────────────────────────────────────
async function paraIA(buffer) { // JPEG ≤1568px para enviarlo al modelo
  const im = await loadImage(buffer); const r = Math.min(1, 1568 / Math.max(im.width, im.height));
  const c = createCanvas(Math.round(im.width * r), Math.round(im.height * r)); c.getContext('2d').drawImage(im, 0, 0, c.width, c.height);
  return c.toBuffer('image/jpeg', 85);
}
const bloqueImagen = async buf => ({ type: 'image', source: { type: 'base64', media_type: 'image/jpeg', data: (await paraIA(buf)).toString('base64') } });
async function descargar(url) { const r = await fetch(url); if (!r.ok) throw new Error('No se pudo descargar el resultado de Higgsfield'); return Buffer.from(await r.arrayBuffer()); }

function normalizarTags(lista) {
  const tags = (lista || []).map(h => '#' + String(h).replace(/^#+/, '').replace(/\s+/g, '')).filter(h => h.length > 1);
  for (const b of marca.hashtagsBase) if (!tags.includes(b)) tags.push(b);
  return [...new Set(tags)].join(' ');
}

// ── Copy y hashtags de UNA pieza ─────────────────────────────
async function generarCopy({ imagen, texto, tema, tipo = 'imagen', formato = 'post' }) {
  const contenido = [];
  if (imagen) contenido.push(await bloqueImagen(imagen));
  contenido.push({ type: 'text', text:
    `Escribe el copy de Instagram para ESTA pieza (${tipo === 'video' ? 'video/reel' : formato === 'historia' ? 'historia' : 'publicación'}).\n` +
    (texto ? `Texto que lleva el arte: "${String(texto).replace(/\*\*/g, '')}"\n` : '') +
    (tema ? `Tema / intención: ${tema}\n` : '') +
    `Describe lo que realmente se ve en la imagen sin inventar datos (no inventes clientes, cifras ni eventos que no se mencionan en el tema o en el contexto de marca).\n` +
    `Responde SOLO JSON: {"copy":"texto del pie de foto, 2 a 4 líneas, con una invitación a la acción","hashtags":["#...", 8 a 12 hashtags relevantes, siempre incluye ${marca.hashtagsBase.join(' y ')}]}` });
  const r = await cliente().messages.create({ model: MODELO, max_tokens: 1500,
    system: `${marca.contexto}\n\n${marca.voz}\nContacto: ${marca.contacto}.`, messages: [{ role: 'user', content: contenido }] });
  const t = r.content.filter(b => b.type === 'text').map(b => b.text).join('');
  const m = t.match(/\{[\s\S]*\}/); let j = {}; try { j = JSON.parse(m ? m[0] : t); } catch { /* respuesta cortada o con formato raro: se rescata abajo */ }
  let copy = j.copy, lista = Array.isArray(j.hashtags) ? j.hashtags : null;
  if (!copy) { // JSON inválido: rescata el texto del copy y los hashtags en vez de mostrar el JSON crudo
    const c = t.match(/"copy"\s*:\s*"((?:[^"\\]|\\.)*)"/); copy = c ? c[1].replace(/\\n/g, '\n').replace(/\\"/g, '"') : t.replace(/[{}"]|copy\s*:|hashtags[\s\S]*$/gi, '');
    lista = lista || (t.match(/#[\p{L}\p{N}_]+/gu) || []);
  }
  return { copy: String(copy).trim(), hashtags: normalizarTags(lista) };
}

// ── Presentación ─────────────────────────────────────────────
async function presentar(p) {
  const [urlFinal, urlOriginal] = await Promise.all([urlFirmada(BUCKET, p.archivoFinal, 7200), urlFirmada(BUCKET, p.archivoOriginal, 7200)]);
  const nombre = `actidea-${String(p.grupo || p.id).replace(/[^A-Za-z0-9]+/g, '-').slice(0, 40)}-${p.orden || 1}.${p.tipo === 'video' ? 'mp4' : 'jpg'}`;
  const urlDescarga = urlFinal ? urlFinal + (urlFinal.includes('?') ? '&' : '?') + 'download=' + encodeURIComponent(nombre) : null;
  return { ...p, urlFinal, urlOriginal, urlDescarga };
}

// ── Crear piezas ─────────────────────────────────────────────
async function crearConFoto({ buffer, plantilla, formato, texto, tema, grupo, orden, usuario, fechaPublicacion, horaPublicacion }) {
  const final = await render.componer({ plantilla, formato, texto, foto: buffer });
  const [rutaF, rutaO] = await Promise.all([subirArchivo(BUCKET, final, 'pieza.jpg', 'image/jpeg'), subirArchivo(BUCKET, buffer, 'original.jpg', 'image/jpeg')]);
  let c = { copy: '', hashtags: '' }, errorCopy = null;
  try { c = await generarCopy({ imagen: final, texto, tema, formato }); } catch (e) { errorCopy = 'Pieza lista, pero no se pudo escribir el copy: ' + e.message; }
  return createRow('mkt_piezas', { grupo: grupo || null, orden: orden || 1, tipo: 'imagen', formato, plantilla, texto, origen: 'subida', tema: tema || null,
    archivoFinal: rutaF, archivoOriginal: rutaO, copy: c.copy, hashtags: c.hashtags, estado: 'listo', error: errorCopy, creadoPor: usuario,
    fechaPublicacion: fechaPublicacion || null, horaPublicacion: horaPublicacion || null });
}
async function crearHiggsfieldImagen({ prompt, plantilla, formato, texto, tema, grupo, orden, usuario, fechaPublicacion, horaPublicacion }) {
  const id = await hf.iniciarImagen({ prompt, formato, idem: crypto.randomUUID() });
  return createRow('mkt_piezas', { grupo: grupo || null, orden: orden || 1, tipo: 'imagen', formato, plantilla: plantilla || null, texto: texto || null, origen: 'higgsfield',
    tema: tema || null, hfRequestId: id, hfTipo: 'imagen', hfPrompt: prompt, estado: 'generando', creadoPor: usuario,
    fechaPublicacion: fechaPublicacion || null, horaPublicacion: horaPublicacion || null });
}
async function crearHiggsfieldVideo({ imagenBuffer, prompt, duracion, formato, tema, grupo, orden, usuario, archivoOriginal, fechaPublicacion, horaPublicacion }) {
  const urlEntrada = await hf.subirEntrada(imagenBuffer, 'image/jpeg');
  const id = await hf.iniciarVideo({ imageUrl: urlEntrada, prompt, duracion, idem: crypto.randomUUID() });
  return createRow('mkt_piezas', { grupo: grupo || null, orden: orden || 1, tipo: 'video', formato, origen: 'higgsfield', tema: tema || null, archivoOriginal: archivoOriginal || null,
    hfRequestId: id, hfTipo: 'video', hfPrompt: prompt || null, hfDuracion: duracion || 5, estado: 'generando', creadoPor: usuario,
    fechaPublicacion: fechaPublicacion || null, horaPublicacion: horaPublicacion || null });
}

// Si la pieza sigue en Higgsfield, consulta y, al terminar, la compone/guarda y escribe su copy.
async function refrescar(p) {
  if (p.estado !== 'generando' || !p.hfRequestId) return p;
  try {
    const s = await hf.consultar(p.hfRequestId);
    if (s.estado === 'generando') return p;
    if (s.estado === 'error') return updateRow('mkt_piezas', p.id, { estado: 'error', error: s.error });
    const crudo = await descargar(s.url);
    if (p.hfTipo === 'video') {
      const ruta = await subirArchivo(BUCKET, crudo, 'video.mp4', 'video/mp4');
      let c = { copy: '', hashtags: '' }; let errorCopy = null;
      try { if (p.copy) c = { copy: p.copy, hashtags: p.hashtags || '' }; else { const uo = p.archivoOriginal ? await urlFirmada(BUCKET, p.archivoOriginal, 300) : null; c = await generarCopy({ imagen: uo ? await descargar(uo) : null, texto: null, tema: p.tema || p.hfPrompt, tipo: 'video', formato: p.formato }); } } catch (e) { errorCopy = 'Video listo, pero no se pudo escribir el copy: ' + e.message; }
      return updateRow('mkt_piezas', p.id, { estado: 'listo', archivoFinal: ruta, copy: c.copy, hashtags: c.hashtags, error: errorCopy });
    }
    const final = p.plantilla && p.plantilla !== 'ninguna' ? await render.componer({ plantilla: p.plantilla, formato: p.formato, texto: p.texto || '', foto: crudo }) : crudo;
    const [rutaF, rutaO] = await Promise.all([subirArchivo(BUCKET, final, 'pieza.jpg', 'image/jpeg'), subirArchivo(BUCKET, crudo, 'original.jpg', 'image/jpeg')]);
    let c = { copy: '', hashtags: '' }; let errorCopy = null;
    try { c = p.copy ? { copy: p.copy, hashtags: p.hashtags || '' } : await generarCopy({ imagen: final, texto: p.texto, tema: p.tema || p.hfPrompt, formato: p.formato }); } catch (e) { errorCopy = 'Pieza lista, pero no se pudo escribir el copy: ' + e.message; }
    return updateRow('mkt_piezas', p.id, { estado: 'listo', archivoFinal: rutaF, archivoOriginal: rutaO, copy: c.copy, hashtags: c.hashtags, error: errorCopy });
  } catch (e) {
    // fallo transitorio de red/API: se deja en "generando" y se reintenta en la siguiente consulta
    if (/credenciales|créditos/i.test(e.message)) return updateRow('mkt_piezas', p.id, { estado: 'error', error: e.message });
    return p;
  }
}

// ── El agente ────────────────────────────────────────────────
const FORMATO_ENUM = { type: 'string', enum: ['post', 'historia', 'cuadrado'], description: 'post = 1080x1350 (4:5), historia = 1080x1920 (9:16), cuadrado = 1080x1080' };
const PLANTILLA_ENUM = { type: 'string', enum: Object.keys(render.PLANTILLAS) };
const HERRAMIENTAS = [
  { name: 'crear_pieza_con_foto', description: 'Aplica el diseño de la agencia a una de las fotos que subió Natalia (la foto se devuelve con la plantilla, el texto y el logo) y escribe su copy y hashtags. Para un carrusel llama una vez por lámina con el mismo "grupo".',
    input_schema: { type: 'object', properties: { foto_n: { type: 'integer', description: 'Número de la foto subida (1 = primera)' }, plantilla: PLANTILLA_ENUM, formato: FORMATO_ENUM,
      texto: { type: 'string', description: 'Texto del arte en español, corto y contundente. Usa **negritas** en las palabras clave. Deja una línea en blanco entre título y cuerpo en la plantilla escenario.' },
      tema: { type: 'string', description: 'De qué trata esta pieza (para escribir su copy)' }, grupo: { type: 'string', description: 'Nombre corto del carrusel; omítelo si es una pieza suelta' }, orden: { type: 'integer', description: 'Lugar dentro del carrusel' },
      fecha: { type: 'string', description: 'Día de publicación AAAA-MM-DD, solo si Natalia lo pidió' }, hora: { type: 'string', description: 'Hora HH:MM, solo si Natalia la pidió' } }, required: ['foto_n', 'plantilla', 'formato', 'texto'] } },
  { name: 'generar_arte_higgsfield', description: 'Genera una imagen NUEVA con Higgsfield a partir de una descripción y le aplica la plantilla de la agencia con el texto indicado. Tarda ~1 minuto y gasta créditos.',
    input_schema: { type: 'object', properties: { prompt: { type: 'string', description: 'Descripción visual en inglés: escena, luz, encuadre. Sin texto escrito en la imagen. Estética de la marca: eventos corporativos, escenarios oscuros, luz roja/neón, producción de alto nivel.' },
      plantilla: { type: 'string', enum: [...Object.keys(render.PLANTILLAS), 'ninguna'] }, formato: FORMATO_ENUM, texto: { type: 'string' }, tema: { type: 'string' }, grupo: { type: 'string' }, orden: { type: 'integer' } }, required: ['prompt', 'formato'] } },
  { name: 'generar_video_higgsfield', description: 'Anima una foto con Higgsfield y entrega un video corto. Necesita una foto que Natalia subió (foto_n) o una pieza ya hecha (pieza_id). Gasta créditos.',
    input_schema: { type: 'object', properties: { foto_n: { type: 'integer' }, pieza_id: { type: 'string' }, prompt: { type: 'string', description: 'Movimiento deseado en inglés (cámara, luces, ambiente)' }, duracion: { type: 'integer', description: 'Segundos, 2 a 15 (por omisión 5)' }, formato: FORMATO_ENUM, tema: { type: 'string' }, grupo: { type: 'string' }, orden: { type: 'integer' } }, required: ['formato'] } },
  { name: 'reescribir_copy', description: 'Vuelve a escribir el copy y los hashtags de una pieza ya creada, con nuevas indicaciones.',
    input_schema: { type: 'object', properties: { pieza_id: { type: 'string' }, indicaciones: { type: 'string' } }, required: ['pieza_id', 'indicaciones'] } },
];

const SISTEMA = `Eres el agente de marketing de Actidea Continnuo dentro de su sistema interno. Trabajas SOLO con Natalia (Dirección). Ella te sube fotos o te pide piezas nuevas; tú las entregas con el diseño de la agencia y con copy y hashtags de cada una.

${marca.contexto}

${marca.voz}

REGLAS DE DISEÑO (no negociables): el diseño lo aplica el sistema con plantillas fijas de la agencia (colores rojo/blanco/negro, Montserrat, texto en MAYÚSCULAS, línea roja, logo). Nunca prometas otro estilo; elige entre estas plantillas:
${Object.entries(render.PLANTILLAS).map(([k, v]) => `- ${k}: ${v}`).join('\n')}
Formatos: post (4:5), historia (9:16), cuadrado.

CÓMO TRABAJAR
- Si Natalia sube fotos y pide "con el diseño de siempre", aplícales plantilla con crear_pieza_con_foto. Mira cada foto y escribe un texto de arte distinto y adecuado para cada una.
- Carrusel: varias láminas con el mismo "grupo" y "orden" 1,2,3…; primera lámina gancho, última cierre con invitación (plantilla cierre o blanco).
- Textos de arte: cortos (máx. ~14 palabras por lámina), idea clave en **negritas**, sin inventar datos, cifras ni clientes. Solo usa los casos y clientes de la marca si ella los pide o encajan claramente.
- Si pide imágenes nuevas, usa generar_arte_higgsfield (prompt en inglés, sin texto dentro de la imagen). Videos: generar_video_higgsfield a partir de una foto o pieza.
- Higgsfield cuesta por cada generación: si piden más de ${MAX_GENERACIONES} en un mensaje, hazlas por tandas y avísale. Antes de gastar créditos en algo ambiguo, pregunta.
- Las piezas con Higgsfield tardan en terminar; avísale que aparecerán listas en unos minutos en su galería.
- Responde en español, breve y claro: qué hiciste y qué sigue. No repitas el copy completo (ella lo ve en cada pieza).`;

async function ejecutarHerramienta(nombre, a, ctx) {
  const prog = parrilla.fechaValida(a.fecha) ? { fechaPublicacion: a.fecha, ...(parrilla.horaValida(a.hora) ? { horaPublicacion: a.hora } : {}) } : {};
  const comun = { ...prog, formato: a.formato || 'post', tema: a.tema, grupo: a.grupo ? `${ctx.sesion}:${a.grupo}` : null, orden: a.orden, usuario: ctx.usuario };
  if (nombre === 'reescribir_copy') {
    const p = await getRow('mkt_piezas', a.pieza_id); const c = await generarCopy({ imagen: null, texto: p.texto, tema: `${p.tema || ''}. Indicaciones de Natalia: ${a.indicaciones}`, tipo: p.tipo, formato: p.formato });
    await updateRow('mkt_piezas', p.id, c); return { ok: true, pieza_id: p.id };
  }
  if (nombre === 'crear_pieza_con_foto') {
    const buf = ctx.fotos[(a.foto_n || 1) - 1]; if (!buf) return { error: `No existe la foto ${a.foto_n}. Natalia subió ${ctx.fotos.length}.` };
    const p = await crearConFoto({ buffer: buf, plantilla: a.plantilla, texto: a.texto, ...comun }); ctx.piezas.push(p.id); return { ok: true, pieza_id: p.id };
  }
  if (ctx.generaciones >= MAX_GENERACIONES) return { error: `Límite de ${MAX_GENERACIONES} generaciones con Higgsfield por mensaje. Pídele a Natalia que continúe en otro mensaje.` };
  ctx.generaciones++;
  if (nombre === 'generar_arte_higgsfield') {
    const p = await crearHiggsfieldImagen({ prompt: a.prompt, plantilla: a.plantilla || 'oscura', texto: a.texto, ...comun }); ctx.piezas.push(p.id); return { ok: true, pieza_id: p.id, nota: 'Se está generando; quedará lista en ~1 minuto.' };
  }
  if (nombre === 'generar_video_higgsfield') {
    let buf, orig = null;
    if (a.pieza_id) { const p = await getRow('mkt_piezas', a.pieza_id); const u = await urlFirmada(BUCKET, p.archivoOriginal || p.archivoFinal, 600); if (!u) return { error: 'Esa pieza no tiene imagen lista.' }; buf = await descargar(u); orig = p.archivoOriginal || p.archivoFinal; }
    else buf = ctx.fotos[(a.foto_n || 1) - 1];
    if (!buf) return { error: 'Indica foto_n (foto subida) o pieza_id (pieza ya lista).' };
    const p = await crearHiggsfieldVideo({ imagenBuffer: await paraIA(buf), prompt: a.prompt, duracion: a.duracion, archivoOriginal: orig, ...comun }); ctx.piezas.push(p.id);
    return { ok: true, pieza_id: p.id, nota: 'El video tarda unos minutos.' };
  }
  return { error: 'Herramienta desconocida' };
}

async function correrAgente({ mensaje, historial = [], fotos = [], usuario }) {
  const ctx = { fotos, usuario, piezas: [], generaciones: 0, sesion: crypto.randomUUID().slice(0, 8) };
  const contenido = [];
  for (let i = 0; i < fotos.length; i++) { contenido.push({ type: 'text', text: `Foto ${i + 1}:` }); contenido.push(await bloqueImagen(fotos[i])); }
  contenido.push({ type: 'text', text: mensaje || '(sin mensaje)' });
  const msgs = [...historial.filter(h => h && ['user', 'assistant'].includes(h.role) && h.content).slice(-12).map(h => ({ role: h.role, content: String(h.content) })), { role: 'user', content: contenido }];
  let respuesta = '';
  for (let vuelta = 0; vuelta < 10; vuelta++) {
    const r = await cliente().messages.create({ model: MODELO, max_tokens: 2000, system: SISTEMA, tools: HERRAMIENTAS, messages: msgs });
    msgs.push({ role: 'assistant', content: r.content });
    const usos = r.content.filter(b => b.type === 'tool_use');
    respuesta = r.content.filter(b => b.type === 'text').map(b => b.text).join('\n').trim() || respuesta;
    if (r.stop_reason !== 'tool_use' || !usos.length) break;
    const resultados = [];
    for (const u of usos) {
      let out; try { out = await ejecutarHerramienta(u.name, u.input || {}, ctx); } catch (e) { out = { error: e.message }; }
      resultados.push({ type: 'tool_result', tool_use_id: u.id, content: JSON.stringify(out), ...(out.error ? { is_error: true } : {}) });
    }
    msgs.push({ role: 'user', content: resultados });
  }
  return { respuesta, piezas: ctx.piezas };
}

// ── Rutas ────────────────────────────────────────────────────
router.get('/plantillas', (_req, res) => res.json({ plantillas: render.PLANTILLAS, formatos: render.FORMATOS }));

router.get('/piezas', async (_req, res) => {
  try {
    let filas = (await queryDB('mkt_piezas', null, { field: 'createdAt', direction: 'descending' })).slice(0, 400);
    filas = await Promise.all(filas.map(refrescar));
    res.json(await Promise.all(filas.map(presentar)));
  } catch (e) { res.status(e.status || 500).json({ error: e.message }); }
});
router.get('/piezas/:id', async (req, res) => {
  try { res.json(await presentar(await refrescar(await getRow('mkt_piezas', req.params.id)))); } catch (e) { res.status(e.status || 500).json({ error: e.message }); }
});
router.patch('/piezas/:id', async (req, res) => {
  try {
    const campos = {}; for (const k of ['copy', 'hashtags', 'estado', 'texto']) if (typeof req.body?.[k] === 'string') campos[k] = req.body[k].slice(0, 4000);
    if (campos.estado && !['listo', 'aprobada', 'publicada'].includes(campos.estado)) return res.status(400).json({ error: 'Estado no válido' });
    if ('fecha' in (req.body || {})) { // '' o null = quitar de la parrilla
      const f = req.body.fecha || null; if (f && !parrilla.fechaValida(f)) return res.status(400).json({ error: 'Fecha no válida (usa AAAA-MM-DD)' });
      campos.fechaPublicacion = f; if (!f) { campos.horaPublicacion = null; campos.sugerencia = null; } else campos.sugerencia = null; // si Natalia la cambia, ya no es la sugerida
    }
    if ('hora' in (req.body || {}) && req.body.fecha !== '' && req.body.fecha !== null) {
      const h = req.body.hora || null; if (h && !parrilla.horaValida(h)) return res.status(400).json({ error: 'Hora no válida (usa HH:MM)' });
      campos.horaPublicacion = h; campos.sugerencia = null;
    }
    res.json(await presentar(await updateRow('mkt_piezas', req.params.id, campos)));
  } catch (e) { res.status(e.status || 500).json({ error: e.message }); }
});
router.delete('/piezas/:id', async (req, res) => {
  try { await archiveRow('mkt_piezas', req.params.id); logAudit({ usuario: quien(req), accion: 'marketing_pieza_eliminada', entidad: req.params.id, ip: clientIp(req), exito: true }); res.json({ ok: true }); }
  catch (e) { res.status(e.status || 500).json({ error: e.message }); }
});
router.post('/piezas/:id/copy', async (req, res) => {
  try {
    const p = await getRow('mkt_piezas', req.params.id);
    const u = p.archivoFinal && p.tipo === 'imagen' ? await urlFirmada(BUCKET, p.archivoFinal, 300) : null;
    const c = await generarCopy({ imagen: u ? await descargar(u) : null, texto: p.texto, tema: `${p.tema || ''} ${req.body?.indicaciones || ''}`.trim(), tipo: p.tipo, formato: p.formato });
    res.json(await presentar(await updateRow('mkt_piezas', p.id, c)));
  } catch (e) { res.status(e.status || 500).json({ error: e.message }); }
});

// ── Parrilla mensual: ideas con IA + fechas y horarios sugeridos ──────────
const PLANTILLAS_OK = Object.keys(render.PLANTILLAS);
async function generarIdeas({ mes, cantidad, notas, porcentajeIA }) {
  const [y, m] = mes.split('-'); const nombreMes = new Date(Date.UTC(+y, +m - 1, 1)).toLocaleDateString('es-MX', { month: 'long', year: 'numeric', timeZone: 'UTC' });
  const nIA = Math.round(cantidad * porcentajeIA / 100);
  const r = await cliente().messages.create({ model: MODELO, max_tokens: Math.min(12000, 700 * cantidad + 600),
    system: `${marca.contexto}\n\n${marca.voz}\nContacto: ${marca.contacto}.`,
    messages: [{ role: 'user', content: `Arma la parrilla de contenido de Instagram de ${nombreMes}: exactamente ${cantidad} publicaciones.\n` +
      `Reparte los temas: servicios, metodología, valores, mensaje central (la ejecución), casos de éxito reales de la marca (solo los listados en el contexto), detrás de cámaras y una invitación a cotizar. No repitas ideas.\n` +
      `Aproximadamente ${nIA} deben ser "ia" (imagen nueva generada con IA) y el resto "propia" (Natalia subirá una foto o video real de un evento ya realizado; en "tema" di qué foto o video conviene subir, sin inventar eventos que no estén en el contexto).\n` +
      (notas ? `Indicaciones de Natalia para este mes: ${notas}\n` : '') +
      `Plantillas disponibles: ${PLANTILLAS_OK.join(', ')}. Formatos: "post" o "historia".\n` +
      `Responde SOLO un arreglo JSON con ${cantidad} objetos: {"tema":"...","formato":"post|historia","plantilla":"...","texto":"texto corto del arte en español (máx. 14 palabras, idea clave entre **negritas**)","origen":"ia|propia","prompt":"solo si origen=ia: descripción visual en inglés, sin texto escrito en la imagen, estética de eventos corporativos con escenarios oscuros y luz roja","copy":"pie de foto de 2 a 4 líneas con invitación a la acción","hashtags":["#...", 8 a 12]}` }] });
  const t = r.content.filter(b => b.type === 'text').map(b => b.text).join('');
  let arr; try { arr = JSON.parse(t.match(/\[[\s\S]*\]/)?.[0] || t); } catch { arr = null; }
  if (!Array.isArray(arr) || !arr.length) { const e = new Error('La IA no devolvió la parrilla en un formato válido. Intenta de nuevo (con menos publicaciones si se repite).'); e.status = 502; throw e; }
  return arr.slice(0, cantidad).map(i => ({
    tema: String(i.tema || '').slice(0, 300), formato: i.formato === 'historia' ? 'historia' : 'post',
    plantilla: PLANTILLAS_OK.includes(i.plantilla) ? i.plantilla : 'oscura', texto: String(i.texto || '').slice(0, 300),
    origen: i.origen === 'ia' ? 'ia' : 'propia', prompt: i.origen === 'ia' ? String(i.prompt || '').slice(0, 800) : null,
    copy: String(i.copy || '').trim(), hashtags: normalizarTags(Array.isArray(i.hashtags) ? i.hashtags : []),
  }));
}

router.post('/parrilla/generar', async (req, res) => {
  try {
    const { mes, notas } = req.body || {};
    if (!parrilla.mesValido(mes)) return res.status(400).json({ error: 'Elige el mes de la parrilla.' });
    const cantidad = Math.min(31, Math.max(1, Math.floor(Number(req.body?.cantidad) || 12)));
    const porcentajeIA = Math.min(100, Math.max(0, Number.isFinite(Number(req.body?.porcentajeIA)) ? Number(req.body.porcentajeIA) : 40));
    if (!process.env.ANTHROPIC_API_KEY) return res.status(503).json({ error: 'Falta la llave de IA (ANTHROPIC_API_KEY) en el servidor.' });
    const ideas = await generarIdeas({ mes, cantidad, notas: String(notas || '').slice(0, 800), porcentajeIA });
    const hoy = new Date().toISOString().slice(0, 10);
    const existentes = (await queryDB('mkt_piezas', null)).filter(p => p.fechaPublicacion && p.horaPublicacion).map(p => ({ fecha: String(p.fechaPublicacion).slice(0, 10), hora: p.horaPublicacion }));
    const horarios = parrilla.sugerirHorarios(mes, ideas.length, { desde: mes === hoy.slice(0, 7) ? hoy : null, ocupados: existentes });
    const piezas = [];
    for (let i = 0; i < ideas.length; i++) {
      const d = ideas[i]; const h = horarios[i] || {};
      piezas.push(await presentar(await createRow('mkt_piezas', { tipo: 'imagen', formato: d.formato, plantilla: d.plantilla, texto: d.texto, tema: d.tema,
        origen: d.origen === 'ia' ? 'higgsfield' : 'subida', origenSugerido: d.origen, hfPrompt: d.prompt, copy: d.copy, hashtags: d.hashtags, estado: 'idea',
        fechaPublicacion: h.fecha || null, horaPublicacion: h.hora || null, sugerencia: h.sugerencia || null, creadoPor: quien(req) })));
    }
    logAudit({ usuario: quien(req), accion: 'marketing_parrilla', detalle: `${piezas.length} ideas para ${mes}`, ip: clientIp(req), exito: true });
    res.json({ mes, piezas, sinFecha: ideas.length - horarios.length });
  } catch (e) { res.status(e.status || 500).json({ error: e.message }); }
});

// Una idea "ia" se convierte en arte con Higgsfield (gasta créditos: solo cuando Natalia lo pide).
router.post('/piezas/:id/generar-arte', async (req, res) => {
  try {
    const p = await getRow('mkt_piezas', req.params.id);
    if (p.estado !== 'idea' && p.estado !== 'error') return res.status(400).json({ error: 'Esta pieza ya tiene su arte.' });
    if (!p.hfPrompt) return res.status(400).json({ error: 'Esta idea es para foto propia: sube tu foto en lugar de generar con IA.' });
    const id = await hf.iniciarImagen({ prompt: p.hfPrompt, formato: p.formato, idem: crypto.randomUUID() });
    res.json(await presentar(await updateRow('mkt_piezas', p.id, { estado: 'generando', hfRequestId: id, hfTipo: 'imagen', origen: 'higgsfield', error: null })));
  } catch (e) { res.status(e.status || 500).json({ error: e.message }); }
});

// Una idea "propia" (o cualquier pieza) recibe la foto real de Natalia con el diseño de la agencia.
router.post('/piezas/:id/foto', upload.single('foto'), async (req, res) => {
  try {
    if (!req.file) return res.status(400).json({ error: 'Sube una foto (JPG, PNG o WebP).' });
    const p = await getRow('mkt_piezas', req.params.id);
    if (p.tipo !== 'imagen') return res.status(400).json({ error: 'Solo las piezas de imagen aceptan foto.' });
    const buf = req.file.buffer;
    const final = p.plantilla && p.plantilla !== 'ninguna' ? await render.componer({ plantilla: p.plantilla, formato: p.formato, texto: p.texto || '', foto: buf }) : buf;
    const [rutaF, rutaO] = await Promise.all([subirArchivo(BUCKET, final, 'pieza.jpg', 'image/jpeg'), subirArchivo(BUCKET, buf, 'original.jpg', req.file.mimetype)]);
    let c = { copy: p.copy, hashtags: p.hashtags }, errorCopy = null;
    if (!p.copy) { try { c = await generarCopy({ imagen: final, texto: p.texto, tema: p.tema, formato: p.formato }); } catch (e) { errorCopy = 'Pieza lista, pero no se pudo escribir el copy: ' + e.message; } }
    res.json(await presentar(await updateRow('mkt_piezas', p.id, { estado: 'listo', origen: 'subida', archivoFinal: rutaF, archivoOriginal: rutaO, copy: c.copy, hashtags: c.hashtags, error: errorCopy })));
  } catch (e) { res.status(e.status || 500).json({ error: e.message }); }
});

// Contenido propio (foto o video de eventos realizados) directo a la parrilla.
router.post('/piezas/subir', uploadGrande.single('archivo'), async (req, res) => {
  try {
    if (!req.file) return res.status(400).json({ error: 'Sube una foto (JPG, PNG, WebP) o un video (MP4 o MOV, máximo 50 MB).' });
    const b = req.body || {}; const esVideo = req.file.mimetype.startsWith('video/');
    const formato = ['post', 'historia', 'cuadrado'].includes(b.formato) ? b.formato : 'post';
    const plantilla = b.plantilla && render.PLANTILLAS[b.plantilla] ? b.plantilla : 'ninguna';
    if (b.fecha && !parrilla.fechaValida(b.fecha)) return res.status(400).json({ error: 'Fecha no válida (usa AAAA-MM-DD)' });
    if (b.hora && !parrilla.horaValida(b.hora)) return res.status(400).json({ error: 'Hora no válida (usa HH:MM)' });
    const texto = String(b.texto || '').slice(0, 300), tema = String(b.tema || '').slice(0, 300);
    let rutaF, rutaO = null, final = null;
    if (esVideo) rutaF = await subirArchivo(BUCKET, req.file.buffer, req.file.mimetype === 'video/quicktime' ? 'video.mov' : 'video.mp4', req.file.mimetype);
    else {
      final = plantilla !== 'ninguna' ? await render.componer({ plantilla, formato, texto, foto: req.file.buffer }) : req.file.buffer;
      [rutaF, rutaO] = await Promise.all([subirArchivo(BUCKET, final, 'pieza.jpg', plantilla !== 'ninguna' ? 'image/jpeg' : req.file.mimetype), subirArchivo(BUCKET, req.file.buffer, 'original.jpg', req.file.mimetype)]);
    }
    let c = { copy: '', hashtags: '' }, errorCopy = null;
    try { c = await generarCopy({ imagen: esVideo ? null : final, texto, tema, tipo: esVideo ? 'video' : 'imagen', formato }); } catch (e) { errorCopy = 'Contenido guardado, pero no se pudo escribir el copy: ' + e.message; }
    const pieza = await createRow('mkt_piezas', { tipo: esVideo ? 'video' : 'imagen', formato, plantilla: esVideo ? null : plantilla, texto: texto || null, tema: tema || null, origen: 'subida', origenSugerido: 'propia',
      archivoFinal: rutaF, archivoOriginal: rutaO, copy: c.copy, hashtags: c.hashtags, estado: 'listo', error: errorCopy, creadoPor: quien(req),
      fechaPublicacion: b.fecha || null, horaPublicacion: b.fecha && b.hora ? b.hora : null });
    res.json(await presentar(pieza));
  } catch (e) { res.status(e.status || 500).json({ error: e.message }); }
});

// El agente: mensaje + fotos opcionales (multipart) + historial (JSON)
router.post('/agente', upload.array('fotos', 10), async (req, res) => {
  try {
    const mensaje = String(req.body?.mensaje || '').trim(); if (!mensaje && !(req.files || []).length) return res.status(400).json({ error: 'Escribe qué necesitas o sube fotos.' });
    if (!process.env.ANTHROPIC_API_KEY) return res.status(503).json({ error: 'Falta la llave de IA (ANTHROPIC_API_KEY) en el servidor.' });
    let historial = []; try { historial = JSON.parse(req.body?.historial || '[]'); } catch { /* sin historial */ }
    const r = await correrAgente({ mensaje, historial, fotos: (req.files || []).map(f => f.buffer), usuario: quien(req) });
    logAudit({ usuario: quien(req), accion: 'marketing_agente', detalle: `${r.piezas.length} pieza(s)`, ip: clientIp(req), exito: true });
    const piezas = await Promise.all(r.piezas.map(async id => presentar(await getRow('mkt_piezas', id))));
    res.json({ respuesta: r.respuesta, piezas });
  } catch (e) { res.status(e.status || 500).json({ error: e.message }); }
});

module.exports = router;
module.exports._interno = { generarCopy, correrAgente, refrescar, ejecutarHerramienta, generarIdeas };
