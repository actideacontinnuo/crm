// Motor de diseño de Marketing: arma las piezas con las plantillas de la agencia
// (colores, Montserrat, línea roja, logo) — el texto y el diseño los pone ESTE código,
// nunca la IA, para que siempre salgan idénticos a los PDFs de la agencia.
const path = require('path');
const { createCanvas, loadImage, GlobalFonts } = require('@napi-rs/canvas');

const DIR = __dirname;
for (const [peso, f] of [['400', 'Regular'], ['500', 'Medium'], ['600', 'SemiBold'], ['700', 'Bold']]) {
  GlobalFonts.registerFromPath(path.join(DIR, 'fonts', `Montserrat-${f}.ttf`), `Montserrat ${peso}`);
}

const ROJO = '#D4141C';
const NEGRO = '#0E0E0E';
const FORMATOS = { post: { w: 1080, h: 1350 }, historia: { w: 1080, h: 1920 }, cuadrado: { w: 1080, h: 1080 } };

// Plantillas (nombre → descripción corta para Natalia y para el agente)
const PLANTILLAS = {
  mitad:     'Foto a la derecha (mitad de la pieza), texto rojo sobre blanco a la izquierda y la marca "A".',
  banda:     'Franja vertical de foto a un lado y texto rojo sobre blanco con el logo completo.',
  oscura:    'Foto en blanco y negro con velo oscuro, línea roja vertical y texto blanco. Cierra con EVENTOS QUE CONECTAN.',
  blanco:    'Fondo blanco con texto rojo grande y la foto/objeto abajo en el centro.',
  cierre:    'Fondo blanco, frase con línea roja horizontal y logo. Ideal para la lámina final.',
  escenario: 'Fondo negro, foto en B/N a la izquierda, título blanco grande con línea roja y logo.',
};

const _assets = {};
async function asset(nombre) { return (_assets[nombre] ||= await loadImage(path.join(DIR, 'assets', nombre))); }

// ── Texto ────────────────────────────────────────────────────
// "**negrita**" marca el énfasis (como en la agencia: normal + palabras clave en bold).
function tokens(linea) {
  const out = []; let negrita = false;
  for (const parte of String(linea).split('**')) { String(parte).split(/(\s+)/).forEach(p => { if (p !== '') out.push({ t: p, b: negrita }); }); negrita = !negrita; }
  return out;
}
const fuente = (px, b) => `${b ? 700 : 400} ${px}px "Montserrat ${b ? 700 : 400}"`;

// Parte el texto en líneas que caben en `ancho`; respeta saltos de línea del usuario.
function acomodar(ctx, texto, px, ancho) {
  const lineas = [];
  for (const parrafo of String(texto).replace(/\\n/g, '\n').toUpperCase().split('\n')) {
    if (parrafo.trim() === '') { lineas.push([]); continue; }
    let actual = [], w = 0;
    for (const tk of tokens(parrafo)) {
      ctx.font = fuente(px, tk.b); const tw = ctx.measureText(tk.t).width;
      if (/^\s+$/.test(tk.t)) { if (actual.length) { actual.push(tk); w += tw; } continue; }
      if (w + tw > ancho && actual.length) { while (actual.length && /^\s+$/.test(actual[actual.length - 1].t)) actual.pop(); lineas.push(actual); actual = []; w = 0; }
      actual.push(tk); w += tw;
    }
    while (actual.length && /^\s+$/.test(actual[actual.length - 1].t)) actual.pop();
    lineas.push(actual);
  }
  return lineas;
}
function medir(ctx, lineas, px, interlineado) {
  return lineas.length * px * interlineado;
}
// Busca el tamaño de letra más grande (≤ max) con el que el texto cabe en el recuadro.
function ajustar(ctx, texto, caja, { max, min = 22, interlineado = 1.22 }) {
  for (let px = max; px >= min; px -= 2) {
    const l = acomodar(ctx, texto, px, caja.w);
    if (medir(ctx, l, px, interlineado) <= caja.h) return { px, lineas: l, interlineado };
  }
  return { px: min, lineas: acomodar(ctx, texto, min, caja.w), interlineado };
}
function dibujarTexto(ctx, bloque, x, y, color, alinear = 'left', ancho = 0) {
  const { px, lineas, interlineado } = bloque; let yy = y;
  ctx.textBaseline = 'top';
  for (const linea of lineas) {
    let total = 0; for (const tk of linea) { ctx.font = fuente(px, tk.b); total += ctx.measureText(tk.t).width; }
    let xx = alinear === 'center' ? x + (ancho - total) / 2 : x;
    ctx.fillStyle = color;
    for (const tk of linea) { ctx.font = fuente(px, tk.b); ctx.fillText(tk.t, xx, yy); xx += ctx.measureText(tk.t).width; }
    yy += px * interlineado;
  }
  return yy;
}
function tagline(ctx, cx, y, color, px = 22) {
  ctx.font = `500 ${px}px "Montserrat 500"`; ctx.fillStyle = color; ctx.textBaseline = 'top';
  const t = 'EVENTOS QUE CONECTAN'.split('').join('   '); // tracking amplio
  const w = ctx.measureText(t).width; ctx.fillText(t, cx - w / 2, y);
}

// ── Fotos ────────────────────────────────────────────────────
function cubrir(ctx, img, x, y, w, h) { // object-fit: cover
  const r = Math.max(w / img.width, h / img.height), sw = w / r, sh = h / r;
  ctx.drawImage(img, (img.width - sw) / 2, (img.height - sh) / 2, sw, sh, x, y, w, h);
}
function contener(ctx, img, x, y, w, h) { // object-fit: contain
  const r = Math.min(w / img.width, h / img.height), dw = img.width * r, dh = img.height * r;
  ctx.drawImage(img, x + (w - dw) / 2, y + (h - dh) / 2, dw, dh);
}
function aBlancoNegro(c) { // pasa a escala de grises el canvas completo
  const ctx = c.getContext('2d'), d = ctx.getImageData(0, 0, c.width, c.height);
  for (let i = 0; i < d.data.length; i += 4) { const g = d.data[i] * .3 + d.data[i + 1] * .59 + d.data[i + 2] * .11; d.data[i] = d.data[i + 1] = d.data[i + 2] = g; }
  ctx.putImageData(d, 0, 0);
}
function fotoEnCanvas(img, w, h, { bn = false } = {}) {
  const c = createCanvas(w, h), x = c.getContext('2d'); cubrir(x, img, 0, 0, w, h); if (bn) aBlancoNegro(c); return c;
}
async function logo(ctx, tipo, cx, y, anchoMax) { // tipo: marca-roja | marca-blanca | logo-claro | logo-oscuro
  const im = await asset(tipo + '.png'); const r = anchoMax / im.width, h = im.height * r;
  ctx.drawImage(im, cx - anchoMax / 2, y, anchoMax, h); return h;
}

// ── Plantillas ───────────────────────────────────────────────
async function componer({ plantilla = 'oscura', formato = 'post', texto = '', foto = null, pie = true }) {
  const F = FORMATOS[formato] || FORMATOS.post; const { w, h } = F;
  const c = createCanvas(w, h), ctx = c.getContext('2d'); const img = foto ? await loadImage(foto) : null;
  const m = Math.round(w * 0.1); // margen

  ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, w, h);

  if (plantilla === 'mitad') {
    const fw = Math.round(w * 0.455); if (img) ctx.drawImage(fotoEnCanvas(img, fw, h), w - fw, 0);
    const caja = { w: w - fw - m * 1.6, h: h * 0.36 }, b = ajustar(ctx, texto, caja, { max: 52 });
    const y = h * 0.37; const yf = dibujarTexto(ctx, b, m, y, ROJO);
    await logo(ctx, 'marca-roja', m + 70, yf + 50, 140);
  } else if (plantilla === 'banda') {
    const fw = Math.round(w * (formato === 'historia' ? 0.2 : 0.126)); if (img) ctx.drawImage(fotoEnCanvas(img, fw, h), 0, 0);
    const x = fw + m * 1.2, caja = { w: w - x - m, h: h * 0.3 }, b = ajustar(ctx, texto, caja, { max: 50 });
    const y = h * 0.38; ctx.fillStyle = ROJO; ctx.fillRect(x - 24, y - 6, 3, Math.min(caja.h, medir(ctx, b.lineas, b.px, b.interlineado) + 12));
    const yf = dibujarTexto(ctx, b, x, y, ROJO); if (pie) await logo(ctx, 'logo-claro', x + 190, yf + 60, 380);
  } else if (plantilla === 'blanco') {
    if (pie) tagline(ctx, w / 2, h * 0.09, NEGRO, 24);
    const caja = { w: w - m * 2.6, h: h * 0.3 }, b = ajustar(ctx, texto, caja, { max: 56 });
    const x = (w - caja.w) / 2; dibujarTexto(ctx, b, x, h * 0.3, ROJO);
    if (img) contener(ctx, img, m, h * 0.62, w - m * 2, h * 0.3);
  } else if (plantilla === 'cierre') {
    const caja = { w: w * 0.62, h: h * 0.2 }, b = ajustar(ctx, texto, caja, { max: 50 });
    const y = h * 0.43; ctx.fillStyle = ROJO; ctx.fillRect(0, y + 28, w * 0.21, 3);
    dibujarTexto(ctx, b, w * 0.26, y, ROJO); await logo(ctx, 'marca-roja', w / 2, y + b.lineas.length * b.px * 1.22 + 60, 150);
  } else if (plantilla === 'escenario') {
    ctx.fillStyle = '#0b0b0b'; ctx.fillRect(0, 0, w, h);
    if (img) { const fw = Math.round(w * 0.36); ctx.drawImage(fotoEnCanvas(img, fw, h, { bn: true }), 0, 0); }
    const x = w * 0.39, anchoT = w - x - m * 0.6, partes = String(texto).replace(/\\n/g, '\n').split('\n\n');
    const titulo = ajustar(ctx, partes[0], { w: anchoT, h: h * 0.2 }, { max: 84, interlineado: 1.1 });
    let y = h * 0.16; y = dibujarTexto(ctx, { ...titulo, lineas: titulo.lineas.map(l => l.map(t => ({ ...t, b: true }))) }, x, y, '#fff') + 40;
    if (partes[1]) { const cuerpo = ajustar(ctx, partes.slice(1).join('\n'), { w: anchoT - 50, h: h * 0.3 }, { max: 40 });
      ctx.fillStyle = ROJO; ctx.fillRect(x, y, 3, medir(ctx, cuerpo.lineas, cuerpo.px, cuerpo.interlineado));
      y = dibujarTexto(ctx, cuerpo, x + 50, y, '#fff') + 50; }
    if (pie) await logo(ctx, 'logo-oscuro', x + anchoT / 2, Math.max(y, h * 0.62), 330);
  } else { // 'oscura' (por omisión)
    ctx.fillStyle = '#000'; ctx.fillRect(0, 0, w, h);
    if (img) { ctx.drawImage(fotoEnCanvas(img, w, h, { bn: true }), 0, 0); }
    ctx.fillStyle = 'rgba(0,0,0,.55)'; ctx.fillRect(0, 0, w, h);
    const x = w * 0.265, caja = { w: w - x - m, h: h * 0.2 }, b = ajustar(ctx, texto, caja, { max: 46 });
    const y = h * 0.395, alto = Math.max(h * 0.21, medir(ctx, b.lineas, b.px, b.interlineado) + 30);
    ctx.fillStyle = ROJO; ctx.fillRect(x - 28, y - 14, 4, alto);
    dibujarTexto(ctx, b, x, y, '#fff');
    if (pie) tagline(ctx, w / 2, h * 0.875, '#fff', 20);
  }
  return c.toBuffer('image/jpeg', 92);
}

module.exports = { componer, FORMATOS, PLANTILLAS, ROJO };
