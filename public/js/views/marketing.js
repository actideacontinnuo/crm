// ══════════════════════════════════════
// MARKETING — estudio de piezas para Instagram (solo Natalia)
// Chat con el agente (sube fotos / pide arte con Higgsfield) + galería de piezas
// con su diseño de la agencia, copy y hashtags editables.
// ══════════════════════════════════════
const MK = { piezas: [], historial: [], fotos: [], enviando: false, timer: null, cargado: false };

const MK_SUGERENCIAS = [
  'Aplica el diseño de siempre a estas fotos y escribe el copy de cada una',
  'Hazme un carrusel de 5 láminas: "el problema no es la idea, es la ejecución"',
  'Genera con Higgsfield 3 historias sobre producción de eventos corporativos',
  'Anima la primera foto para un reel de 6 segundos',
];

async function mkFetch(ruta, opts = {}) {
  const r = await fetch('/api/marketing' + ruta, { ...opts, headers: _authHeaders(opts.headers || {}) });
  if (!r.ok) {
    let msg = ''; try { msg = (await r.json()).error; } catch (_) { /* no era JSON */ }
    if (r.status === 401) return _handleErrorResponse(r);
    throw new Error(msg || 'Error ' + r.status);
  }
  return r.json();
}

async function renderMarketing() {
  const v = document.getElementById('view-marketing'); if (!v) return;
  if (!v.dataset.armado) {
    v.dataset.armado = '1';
    v.innerHTML = `
      <div class="ph">
        <div>
          <div class="ph-eye">MARKETING</div>
          <div class="ph-title">ESTUDIO INSTAGRAM</div>
          <div class="ph-sub">Sube fotos o pide arte nuevo: el agente lo entrega con el diseño de la agencia, el copy y los hashtags de cada pieza.</div>
        </div>
      </div>
      <div class="mk">
        <div class="panel mk-chat">
          <div class="panel-hdr"><div style="font-weight:600;font-size:14px">Agente de marketing</div><button class="btn btn-ghost btn-xs" onclick="mkNuevaConversacion()">Nueva conversación</button></div>
          <div class="mk-msgs" id="mk-msgs"></div>
          <div class="mk-sug" id="mk-sug"></div>
          <div class="mk-in">
            <div class="mk-adj" id="mk-adj"></div>
            <div class="mk-row">
              <button class="mk-clip" onclick="document.getElementById('mk-file').click()" title="Subir fotos" aria-label="Subir fotos"><svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M21.4 11.6l-8.5 8.5a5.5 5.5 0 0 1-7.8-7.8l8.5-8.5a3.7 3.7 0 0 1 5.2 5.2l-8.5 8.5a1.8 1.8 0 0 1-2.6-2.6l7.8-7.8"/></svg></button>
              <input type="file" id="mk-file" accept="image/jpeg,image/png,image/webp" multiple hidden onchange="mkAgregarFotos(this.files);this.value=''">
              <textarea id="mk-txt" rows="1" placeholder="Pídele lo que necesites…" onkeydown="if(event.key==='Enter'&&!event.shiftKey){event.preventDefault();mkEnviar()}" oninput="this.style.height='auto';this.style.height=Math.min(this.scrollHeight,140)+'px'"></textarea>
              <button class="btn btn-primary" id="mk-send" onclick="mkEnviar()">Enviar</button>
            </div>
          </div>
        </div>
        <div class="mk-gal" id="mk-gal"></div>
      </div>`;
    mkPintarChat();
    try { const g = JSON.parse(localStorage.getItem('mk_hist') || '[]'); if (Array.isArray(g)) { MK.historial = g; mkPintarChat(); } } catch (_) { /* sin historial guardado */ }
  }
  await mkCargar();
}

function mkGuardarHist() { try { localStorage.setItem('mk_hist', JSON.stringify(MK.historial.slice(-30))); } catch (_) { /* sin almacenamiento */ } }
function mkNuevaConversacion() { MK.historial = []; MK.fotos = []; mkGuardarHist(); mkPintarChat(); mkPintarAdjuntos(); }

function mkPintarChat(pensando = false) {
  const box = document.getElementById('mk-msgs'); if (!box) return;
  const bienvenida = `<div class="mk-msg a">Hola Natalia. Puedo:\n• Poner el diseño de la agencia a tus fotos (una pieza por foto o un carrusel).\n• Crear imágenes y videos nuevos con Higgsfield.\n• Escribir el copy y los hashtags de cada pieza.\n\nSube las fotos con el clip y cuéntame qué quieres.</div>`;
  box.innerHTML = bienvenida + MK.historial.map(m => `<div class="mk-msg ${m.role === 'user' ? 'u' : 'a'}">${m.fotos ? `<div class="mk-fotos">${m.fotos.map(u => `<img src="${u}" alt="">`).join('')}</div>` : ''}${esc(m.content).replace(/\*\*(.+?)\*\*/g, '<b>$1</b>')}</div>`).join('')
    + (pensando ? '<div class="mk-msg a"><span class="mk-pensando"><i></i><i></i><i></i></span> Trabajando en tus piezas…</div>' : '');
  box.scrollTop = box.scrollHeight;
  const sug = document.getElementById('mk-sug');
  if (sug) sug.innerHTML = MK.historial.length ? '' : MK_SUGERENCIAS.map((s, i) => `<button onclick="mkSugerencia(${i})">${esc(s)}</button>`).join('');
}
function mkSugerencia(i) { const t = document.getElementById('mk-txt'); t.value = MK_SUGERENCIAS[i]; t.focus(); }

function mkAgregarFotos(lista) {
  for (const f of lista) { if (MK.fotos.length >= 10) { toast('Máximo 10 fotos por mensaje', 'amber'); break; } if (f.size > 15 * 1024 * 1024) { toast(f.name + ' pesa más de 15 MB', 'red'); continue; } MK.fotos.push({ file: f, url: URL.createObjectURL(f) }); }
  mkPintarAdjuntos();
}
function mkQuitarFoto(i) { URL.revokeObjectURL(MK.fotos[i].url); MK.fotos.splice(i, 1); mkPintarAdjuntos(); }
function mkPintarAdjuntos() {
  const el = document.getElementById('mk-adj'); if (!el) return;
  el.innerHTML = MK.fotos.map((f, i) => `<div class="t"><img src="${f.url}" alt="Foto ${i + 1}"><button onclick="mkQuitarFoto(${i})" aria-label="Quitar foto ${i + 1}">×</button></div>`).join('');
}

async function mkEnviar() {
  if (MK.enviando) return;
  const t = document.getElementById('mk-txt'); const mensaje = t.value.trim();
  if (!mensaje && !MK.fotos.length) return;
  MK.enviando = true; document.getElementById('mk-send').disabled = true;
  const fotos = MK.fotos.slice();
  MK.historial.push({ role: 'user', content: mensaje || '(solo fotos)', fotos: fotos.map(f => f.url) });
  t.value = ''; t.style.height = 'auto'; MK.fotos = []; mkPintarAdjuntos(); mkPintarChat(true);
  try {
    const fd = new FormData(); fd.append('mensaje', mensaje);
    fd.append('historial', JSON.stringify(MK.historial.slice(0, -1).map(m => ({ role: m.role, content: m.content }))));
    fotos.forEach(f => fd.append('fotos', f.file, f.file.name));
    const r = await mkFetch('/agente', { method: 'POST', body: fd });
    MK.historial.push({ role: 'assistant', content: r.respuesta || 'Listo.' });
    if (r.piezas?.length) toast(r.piezas.length + ' pieza(s) en tu galería', 'green');
  } catch (e) {
    MK.historial.push({ role: 'assistant', content: 'No pude completarlo: ' + e.message });
  } finally {
    MK.enviando = false; document.getElementById('mk-send').disabled = false;
    mkGuardarHist(); mkPintarChat(); await mkCargar();
  }
}

// ── Galería ──────────────────────────────────────────────────
async function mkCargar() {
  try { MK.piezas = await mkFetch('/piezas'); MK.cargado = true; } catch (e) { toast('Marketing: ' + e.message, 'red'); }
  mkPintarGaleria(); mkProgramarRefresco();
}
function mkProgramarRefresco() {
  clearTimeout(MK.timer);
  const hay = MK.piezas.some(p => p.estado === 'generando');
  const b = document.getElementById('badge-marketing'); if (b) { const n = MK.piezas.filter(p => p.estado === 'generando').length; b.textContent = n; b.style.display = n ? '' : 'none'; }
  if (hay && document.getElementById('view-marketing')?.classList.contains('active')) MK.timer = setTimeout(mkCargar, 8000);
}

function mkTarjeta(p) {
  const cls = p.formato === 'historia' ? 'h' : p.formato === 'cuadrado' ? 'c' : '';
  let media;
  if (p.estado === 'generando') media = `<div class="mk-wait"><div class="spinner-ring"></div>Higgsfield está generando…<br>${p.tipo === 'video' ? 'Los videos tardan unos minutos.' : 'Tarda cerca de un minuto.'}</div>`;
  else if (p.estado === 'error' && !p.urlFinal) media = `<div class="mk-wait">⚠ ${esc(p.error || 'No se pudo generar')}</div>`;
  else if (p.tipo === 'video') media = `<video src="${p.urlFinal}" controls playsinline preload="metadata"></video>`;
  else media = `<img src="${p.urlFinal}" alt="Pieza ${p.orden || ''}" loading="lazy">`;
  const lista = p.estado !== 'generando' && p.urlFinal;
  return `<div class="mk-card" data-id="${p.id}">
    <div class="mk-media ${cls}">${media}<span class="mk-estado ${p.estado}">${esc(p.estado)}</span></div>
    <div class="mk-body">
      ${p.error && p.urlFinal ? `<div style="font-size:11.5px;color:var(--amber,#b45309)">⚠ ${esc(p.error)}</div>` : ''}
      <label>COPY</label><textarea id="mk-c-${p.id}" onchange="mkGuardar('${p.id}')">${esc(p.copy || '')}</textarea>
      <label>HASHTAGS</label><textarea id="mk-h-${p.id}" style="min-height:52px" onchange="mkGuardar('${p.id}')">${esc(p.hashtags || '')}</textarea>
      ${lista ? `<div class="mk-acc">
        <button class="btn btn-ghost btn-xs" onclick="mkCopiar('${p.id}')">Copiar texto</button>
        <a class="btn btn-ghost btn-xs" href="${p.urlDescarga}" download>Descargar</a>
        <button class="btn btn-ghost btn-xs" onclick="mkRegenerarCopy('${p.id}')">Otro copy</button>
        <button class="btn btn-xs ${p.estado === 'aprobada' ? 'btn-ghost' : 'btn-primary'}" onclick="mkEstado('${p.id}','${p.estado === 'aprobada' ? 'listo' : 'aprobada'}')">${p.estado === 'aprobada' ? 'Quitar aprobación' : 'Aprobar'}</button>
        <button class="btn btn-ghost btn-xs" style="color:var(--red)" onclick="mkEliminar('${p.id}')">Eliminar</button>
      </div>` : `<div class="mk-acc"><button class="btn btn-ghost btn-xs" style="color:var(--red)" onclick="mkEliminar('${p.id}')">Eliminar</button></div>`}
    </div></div>`;
}

function mkPintarGaleria() {
  const g = document.getElementById('mk-gal'); if (!g) return;
  if (!MK.piezas.length) { g.innerHTML = '<div class="panel"><div class="mk-vacio">Aquí aparecerán tus piezas.<br>Sube fotos en el chat y pídele al agente que las diseñe, o pídele arte nuevo con Higgsfield.</div></div>'; return; }
  const grupos = []; const idx = {};
  for (const p of MK.piezas) { const k = p.grupo || 'solo:' + p.id; if (!(k in idx)) { idx[k] = grupos.length; grupos.push({ k, nombre: p.grupo ? p.grupo.split(':').slice(1).join(':') : null, piezas: [] }); } grupos[idx[k]].piezas.push(p); }
  g.innerHTML = grupos.map(gr => {
    gr.piezas.sort((a, b) => (a.orden || 1) - (b.orden || 1));
    const car = gr.nombre && gr.piezas.length > 1;
    const descargables = gr.piezas.filter(p => p.urlDescarga && p.estado !== 'generando');
    return `<div class="mk-grupo ${car ? 'car' : ''}">
      ${gr.nombre ? `<div class="mk-grupo-h"><b>${car ? 'Carrusel · ' + gr.piezas.length + ' láminas' : 'Pieza'} — ${esc(gr.nombre)}</b>${car && descargables.length ? `<button class="btn btn-ghost btn-xs" onclick="mkDescargarGrupo('${gr.k.replace(/'/g, '')}')">Descargar todas</button>` : ''}</div>` : ''}
      <div class="mk-tira">${gr.piezas.map(mkTarjeta).join('')}</div></div>`;
  }).join('');
}

async function mkGuardar(id) {
  try {
    const p = await mkFetch('/piezas/' + id, { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ copy: document.getElementById('mk-c-' + id).value, hashtags: document.getElementById('mk-h-' + id).value }) });
    Object.assign(MK.piezas.find(x => x.id === id) || {}, { copy: p.copy, hashtags: p.hashtags }); toast('Guardado', 'green');
  } catch (e) { toast(e.message, 'red'); }
}
async function mkEstado(id, estado) {
  try { await mkFetch('/piezas/' + id, { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ estado }) }); await mkCargar(); } catch (e) { toast(e.message, 'red'); }
}
async function mkRegenerarCopy(id) {
  const ind = prompt('¿Algo que quieras cambiar del copy? (opcional: más corto, más formal, menciona un caso…)', '');
  if (ind === null) return;
  try { showSpinner(); await mkFetch('/piezas/' + id + '/copy', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ indicaciones: ind }) }); await mkCargar(); toast('Copy actualizado', 'green'); }
  catch (e) { toast(e.message, 'red'); } finally { hideSpinner(); }
}
async function mkCopiar(id) {
  const p = MK.piezas.find(x => x.id === id); if (!p) return;
  const txt = `${document.getElementById('mk-c-' + id).value}\n\n${document.getElementById('mk-h-' + id).value}`.trim();
  try { await navigator.clipboard.writeText(txt); toast('Copy y hashtags copiados', 'green'); } catch (_) { toast('No se pudo copiar; selecciona el texto manualmente', 'amber'); }
}
async function mkEliminar(id) {
  if (!confirm('¿Eliminar esta pieza de la galería?')) return;
  try { await mkFetch('/piezas/' + id, { method: 'DELETE' }); await mkCargar(); toast('Pieza eliminada', 'green'); } catch (e) { toast(e.message, 'red'); }
}
function mkDescargarGrupo(k) {
  const ps = MK.piezas.filter(p => (p.grupo || 'solo:' + p.id) === k && p.urlDescarga && p.estado !== 'generando').sort((a, b) => (a.orden || 1) - (b.orden || 1));
  ps.forEach((p, i) => setTimeout(() => { const a = document.createElement('a'); a.href = p.urlDescarga; a.download = ''; document.body.appendChild(a); a.click(); a.remove(); }, i * 700));
  if (ps.length > 1) toast('Descargando ' + ps.length + ' láminas (si el navegador pregunta, permite descargas múltiples)', 'green');
}
