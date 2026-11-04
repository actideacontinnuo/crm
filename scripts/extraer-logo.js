// Saca el logo de la agencia del PDF de historias (imagen + máscara de transparencia)
// y genera 3 variantes en api/marketing/assets: logo-claro (rojo+gris oscuro), logo-oscuro (rojo+blanco), marca (solo la "A", rojo y blanca).
// Uso: node scripts/extraer-logo.js <imagen.png> <mascara.png>
const { createCanvas, loadImage } = require('@napi-rs/canvas');
const fs = require('fs'), path = require('path');
(async () => {
  const [img, msk] = await Promise.all([loadImage(process.argv[2]), loadImage(process.argv[3])]);
  const w = img.width, h = img.height;
  const c = createCanvas(w, h), x = c.getContext('2d'); x.drawImage(img, 0, 0);
  const m = createCanvas(w, h), mx = m.getContext('2d'); mx.drawImage(msk, 0, 0);
  const d = x.getImageData(0, 0, w, h), a = mx.getImageData(0, 0, w, h);
  for (let i = 0; i < d.data.length; i += 4) d.data[i + 3] = a.data[i];
  // recorte al contenido visible
  let x0 = w, y0 = h, x1 = 0, y1 = 0;
  for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) if (d.data[(j * w + i) * 4 + 3] > 20) { if (i < x0) x0 = i; if (i > x1) x1 = i; if (j < y0) y0 = j; if (j > y1) y1 = j; }
  x.putImageData(d, 0, 0);
  const cw = x1 - x0 + 1, ch = y1 - y0 + 1;
  const guardar = (canvas, nombre) => fs.writeFileSync(path.join(__dirname, '../api/marketing/assets', nombre), canvas.toBuffer('image/png'));
  const recorte = (y, alto) => { const o = createCanvas(cw, alto), ox = o.getContext('2d'); ox.drawImage(c, x0, y, cw, alto, 0, 0, cw, alto); return o; };
  const roja = (p) => p[0] > 120 && p[0] - p[1] > 60;          // pixel rojo de marca
  const recolor = (src, fnOscuro) => { const o = createCanvas(src.width, src.height), ox = o.getContext('2d'); ox.drawImage(src, 0, 0);
    const dd = ox.getImageData(0, 0, o.width, o.height); for (let i = 0; i < dd.data.length; i += 4) { const p = [dd.data[i], dd.data[i + 1], dd.data[i + 2]]; if (!roja(p)) fnOscuro(dd.data, i); } ox.putImageData(dd, 0, 0); return o; };
  const lock = recorte(y0, ch);
  guardar(lock, 'logo-claro.png');
  guardar(recolor(lock, (b, i) => { b[i] = b[i + 1] = b[i + 2] = 255; }), 'logo-oscuro.png');
  // la "A" ocupa aprox. el 58% superior del logo completo
  let corte = 0; { // primer renglón vacío tras la A
    let vistoContenido = false; for (let j = 0; j < ch; j++) { let n = 0; for (let i = 0; i < cw; i++) if (d.data[((y0 + j) * w + x0 + i) * 4 + 3] > 20) n++; if (n > 0) vistoContenido = true; else if (vistoContenido) { corte = j; break; } } }
  const marca = recorte(y0, corte || Math.round(ch * 0.58));
  // acotar ancho de la marca
  guardar(marca, 'marca-roja.png');
  guardar(recolor(marca, () => {}), 'marca-roja2.png');
  const blanca = createCanvas(marca.width, marca.height), bx = blanca.getContext('2d'); bx.drawImage(marca, 0, 0); bx.globalCompositeOperation = 'source-in'; bx.fillStyle = '#fff'; bx.fillRect(0, 0, blanca.width, blanca.height);
  guardar(blanca, 'marca-blanca.png');
  console.log('lockup', cw, ch, 'marca', marca.width, marca.height);
})();
