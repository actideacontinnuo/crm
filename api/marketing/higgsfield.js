// Cliente de Higgsfield (api.higgsfield.ai) — generación asíncrona: se envía la petición,
// se guarda el request_id y se consulta hasta que termine. Las credenciales (KEY_ID:KEY_SECRET)
// viven solo en el servidor (HIGGSFIELD_API_KEY).
const BASE = 'https://api.higgsfield.ai';
const MODELO_IMAGEN = 'higgsfield-ai/soul/v2/standard';
const MODELO_VIDEO  = 'alibaba/happy-horse/v1.1/image-to-video';

function auth() {
  const k = process.env.HIGGSFIELD_API_KEY || '';
  if (!k.includes(':')) { const e = new Error('Falta la llave de Higgsfield en el servidor (HIGGSFIELD_API_KEY con formato ID:SECRETO).'); e.status = 503; throw e; }
  return { Authorization: 'Key ' + k };
}
async function llamar(ruta, opts = {}) {
  const r = await fetch(BASE + ruta, { ...opts, headers: { ...auth(), ...(opts.headers || {}) } });
  const txt = await r.text(); let data; try { data = JSON.parse(txt); } catch { data = { detail: txt }; }
  if (!r.ok) {
    const e = new Error(r.status === 401 ? 'Higgsfield rechazó las credenciales (llave inválida o revocada).'
      : r.status === 402 || /credit/i.test(txt) ? 'Higgsfield: no hay créditos suficientes en la cuenta.'
      : 'Higgsfield: ' + (data.detail || data.error || txt).toString().slice(0, 300));
    e.status = r.status === 401 || r.status === 402 ? 502 : (r.status || 502); throw e;
  }
  return data;
}
const ASPECTO = { post: '3:4', historia: '9:16', cuadrado: '1:1' };

async function iniciarImagen({ prompt, formato = 'post', idem }) {
  const d = await llamar('/' + MODELO_IMAGEN, { method: 'POST',
    headers: { 'Content-Type': 'application/json', ...(idem ? { 'Idempotency-Key': idem } : {}) },
    body: JSON.stringify({ prompt, aspect_ratio: ASPECTO[formato] || '3:4', resolution: '1080p' }) });
  return d.request_id;
}
// Sube la imagen a Higgsfield (URL temporal) para usarla como primer cuadro del video.
async function subirEntrada(buffer, contentType = 'image/jpeg') {
  const u = await llamar('/files/generate-upload-url', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ content_type: contentType }) });
  const put = await fetch(u.upload_url, { method: 'PUT', headers: u.upload_headers || { 'Content-Type': contentType }, body: buffer });
  if (!put.ok) throw new Error('No se pudo enviar la imagen a Higgsfield');
  return u.public_url;
}
async function iniciarVideo({ imageUrl, prompt, duracion = 5, idem }) {
  const body = { image_url: imageUrl, duration: Math.min(15, Math.max(2, Number(duracion) || 5)), resolution: '1080p' };
  if (prompt) body.prompt = prompt;
  const d = await llamar('/' + MODELO_VIDEO, { method: 'POST', headers: { 'Content-Type': 'application/json', ...(idem ? { 'Idempotency-Key': idem } : {}) }, body: JSON.stringify(body) });
  return d.request_id;
}
// → { estado: 'generando'|'listo'|'error', url, error }
async function consultar(requestId) {
  const d = await llamar(`/requests/${requestId}/status`);
  if (d.status === 'completed') return { estado: 'listo', url: d.images?.[0]?.url || d.video?.url || null };
  if (d.status === 'failed') return { estado: 'error', error: d.error || 'Higgsfield no pudo generar el contenido.' };
  if (d.status === 'nsfw') return { estado: 'error', error: 'Higgsfield rechazó la imagen por moderación de contenido.' };
  if (d.status === 'canceled') return { estado: 'error', error: 'La generación fue cancelada.' };
  return { estado: 'generando' };
}
module.exports = { iniciarImagen, iniciarVideo, subirEntrada, consultar };
