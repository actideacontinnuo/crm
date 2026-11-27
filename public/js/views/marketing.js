// ══════════════════════════════════════
// MARKETING — estudio de piezas para Instagram (solo Natalia)
// Chat con el agente (sube fotos / pide arte con Higgsfield) + galería de piezas
// con su diseño de la agencia, copy y hashtags editables.
// ══════════════════════════════════════
const MK = { piezas: [], historial: [], fotos: [], enviando: false, timer: null, cargado: false, vista: 'calendario', mes: new Date().toISOString().slice(0, 7), abierta: null, plantillas: null };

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
          <div class="ph-sub">Parrilla mensual de Instagram: ideas con IA, tu contenido propio, el diseño de la agencia, copy, hashtags y fechas sugeridas.</div>
        </div>
        <div class="ph-actions">
          <button class="btn btn-ghost btn-sm" onclick="mkAbrirSubir()">Subir mi contenido</button>
          <button class="btn btn-primary btn-sm" onclick="mkAbrirParrilla()">✦ Generar parrilla del mes</button>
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
  mkPintarVista(); mkRepintarModal(); mkProgramarRefresco();
}
function mkProgramarRefresco() {
  clearTimeout(MK.timer);
  const hay = MK.piezas.some(p => p.estado === 'generando');
  const b = document.getElementById('badge-marketing'); if (b) { const n = MK.piezas.filter(p => p.estado === 'generando').length; b.textContent = n; b.style.display = n ? '' : 'none'; }
  if (hay && document.getElementById('view-marketing')?.classList.contains('active')) MK.timer = setTimeout(mkCargar, 8000);
}

const MK_MESES = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];
const MK_ESTADOS = { idea: 'Idea', generando: 'Generando', listo: 'Por aprobar', aprobada: 'Aprobada', publicada: 'Publicada', error: 'Error' };
const mkFecha = p => (p.fechaPublicacion ? String(p.fechaPublicacion).slice(0, 10) : '');
const mkTitulo = p => (p.texto || p.tema || (p.tipo === 'video' ? 'Video' : 'Pieza')).replace(/\*\*/g, '');

function mkTarjeta(p) {
  const cls = p.formato === 'historia' ? 'h' : p.formato === 'cuadrado' ? 'c' : '';
  let media;
  if (p.estado === 'idea') media = `<div class="mk-wait mk-idea"><div class="mk-idea-t">${p.origenSugerido === 'ia' ? 'IDEA · ARTE CON IA' : 'IDEA · FOTO O VIDEO PROPIO'}</div><div style="font-weight:600;line-height:1.35">${esc(mkTitulo(p))}</div>${p.tema ? `<div style="opacity:.75;font-size:11.5px">${esc(p.tema)}</div>` : ''}</div>`;
  else if (p.estado === 'generando') media = `<div class="mk-wait"><div class="spinner-ring"></div>Higgsfield está generando…<br>${p.tipo === 'video' ? 'Los videos tardan unos minutos.' : 'Tarda cerca de un minuto.'}</div>`;
  else if (p.estado === 'error' && !p.urlFinal) media = `<div class="mk-wait">⚠ ${esc(p.error || 'No se pudo generar')}</div>`;
  else if (p.tipo === 'video') media = `<video src="${p.urlFinal}" controls playsinline preload="metadata"></video>`;
  else media = `<img src="${p.urlFinal}" alt="Pieza ${p.orden || ''}" loading="lazy">`;
  const lista = p.estado !== 'generando' && p.urlFinal;
  const acc = [];
  if (p.estado === 'idea' || p.estado === 'error') {
    if (p.hfPrompt) acc.push(`<button class="btn btn-primary btn-xs" onclick="mkGenerarArte('${p.id}')">Generar arte con IA</button>`);
    if (p.tipo === 'imagen') acc.push(`<button class="btn ${p.hfPrompt ? 'btn-ghost' : 'btn-primary'} btn-xs" onclick="mkSubirFotoIdea('${p.id}')">Subir mi foto</button>`);
  }
  if (lista) acc.push(`<button class="btn btn-ghost btn-xs" onclick="mkCopiar('${p.id}')">Copiar texto</button>`, `<a class="btn btn-ghost btn-xs" href="${p.urlDescarga}" download>Descargar</a>`);
  if (p.estado !== 'generando') acc.push(`<button class="btn btn-ghost btn-xs" onclick="mkRegenerarCopy('${p.id}')">Otro copy</button>`);
  if (lista) acc.push(`<button class="btn btn-xs ${p.estado === 'aprobada' ? 'btn-ghost' : 'btn-primary'}" onclick="mkEstado('${p.id}','${p.estado === 'aprobada' ? 'listo' : 'aprobada'}')">${p.estado === 'aprobada' ? 'Quitar aprobación' : 'Aprobar'}</button>`);
  if (lista && p.estado === 'aprobada') acc.push(`<button class="btn btn-ghost btn-xs" onclick="mkEstado('${p.id}','publicada')">Marcar publicada</button>`);
  acc.push(`<button class="btn btn-ghost btn-xs" style="color:var(--red)" onclick="mkEliminar('${p.id}')">Eliminar</button>`);
  return `<div class="mk-card" data-id="${p.id}">
    <div class="mk-media ${cls}">${media}<span class="mk-estado ${p.estado}">${esc(MK_ESTADOS[p.estado] || p.estado)}</span></div>
    <div class="mk-body">
      ${p.error && (p.urlFinal || p.estado === 'idea') ? `<div style="font-size:11.5px;color:var(--amber,#b45309)">⚠ ${esc(p.error)}</div>` : ''}
      <label>PUBLICAR</label>
      <div class="mk-prog"><input type="date" class="fi" id="mk-f-${p.id}" value="${mkFecha(p)}" onchange="mkProgramar('${p.id}')"><input type="time" class="fi" id="mk-t-${p.id}" value="${esc(p.horaPublicacion || '')}" onchange="mkProgramar('${p.id}')"></div>
      ${p.sugerencia ? `<div class="mk-sugerencia">💡 ${esc(p.sugerencia)}</div>` : ''}
      <label>COPY</label><textarea id="mk-c-${p.id}" onchange="mkGuardar('${p.id}')">${esc(p.copy || '')}</textarea>
      <label>HASHTAGS</label><textarea id="mk-h-${p.id}" style="min-height:52px" onchange="mkGuardar('${p.id}')">${esc(p.hashtags || '')}</textarea>
      <div class="mk-acc">${acc.join('')}</div>
    </div></div>`;
}

// ── Vistas: calendario mensual / galería ─────────────────────
function mkPintarVista() {
  const g = document.getElementById('mk-gal'); if (!g) return;
  const tabs = `<div class="mk-tabs"><button class="${MK.vista === 'calendario' ? 'on' : ''}" onclick="mkVista('calendario')">Calendario</button><button class="${MK.vista === 'galeria' ? 'on' : ''}" onclick="mkVista('galeria')">Galería <span>${MK.piezas.length}</span></button></div>`;
  g.innerHTML = tabs + `<div id="mk-vista">${MK.vista === 'calendario' ? mkHTMLCalendario() : mkHTMLGaleria()}</div>`;
}
function mkVista(v) { MK.vista = v; mkPintarVista(); }
function mkMesNav(delta) { const [y, m] = MK.mes.split('-').map(Number); const d = new Date(Date.UTC(y, m - 1 + delta, 1)); MK.mes = d.toISOString().slice(0, 7); mkPintarVista(); }

function mkHTMLCalendario() {
  const [y, m] = MK.mes.split('-').map(Number); const hoy = new Date().toISOString().slice(0, 10);
  const primero = new Date(Date.UTC(y, m - 1, 1)); const offset = (primero.getUTCDay() + 6) % 7; // semana inicia en lunes
  const dias = new Date(Date.UTC(y, m, 0)).getUTCDate();
  const delMes = MK.piezas.filter(p => mkFecha(p).startsWith(MK.mes));
  const porDia = {}; delMes.forEach(p => { (porDia[mkFecha(p)] ||= []).push(p); });
  let celdas = '';
  for (let i = 0; i < offset; i++) celdas += '<div class="mk-cell fuera vacia"></div>';
  for (let d = 1; d <= dias; d++) {
    const f = `${MK.mes}-${String(d).padStart(2, '0')}`; const ps = (porDia[f] || []).sort((a, b) => (a.horaPublicacion || '').localeCompare(b.horaPublicacion || ''));
    celdas += `<div class="mk-cell ${ps.length ? '' : 'vacia'} ${f === hoy ? 'hoy' : ''}"><div class="mk-dia">${d}<span class="mk-dow">${['dom', 'lun', 'mar', 'mié', 'jue', 'vie', 'sáb'][new Date(Date.UTC(y, m - 1, d)).getUTCDay()]}</span></div>${ps.map(p => `<button class="mk-chip ${p.estado}" onclick="mkAbrirPieza('${p.id}')" title="${esc(mkTitulo(p))}">${p.urlFinal && p.tipo === 'imagen' ? `<img src="${p.urlFinal}" alt="">` : `<i>${p.tipo === 'video' ? '▶' : '💡'}</i>`}<span>${esc(p.horaPublicacion || '--:--')} ${esc(mkTitulo(p))}</span></button>`).join('')}</div>`;
  }
  const sin = MK.piezas.filter(p => !mkFecha(p));
  const stats = ['idea', 'listo', 'aprobada', 'publicada'].map(e => `<span class="mk-stat ${e}">${MK_ESTADOS[e]}: <b>${delMes.filter(p => p.estado === e).length}</b></span>`).join('');
  return `<div class="panel mk-calpanel">
    <div class="mk-calhdr"><button class="btn btn-ghost btn-xs" onclick="mkMesNav(-1)" aria-label="Mes anterior">‹</button><div class="mk-mes">${MK_MESES[m - 1]} ${y}</div><button class="btn btn-ghost btn-xs" onclick="mkMesNav(1)" aria-label="Mes siguiente">›</button><div class="mk-stats">${stats}</div></div>
    <div class="mk-semana"><span>Lun</span><span>Mar</span><span>Mié</span><span>Jue</span><span>Vie</span><span>Sáb</span><span>Dom</span></div>
    <div class="mk-cal">${celdas}</div>
    ${delMes.length ? '' : `<div class="mk-vacio">No hay publicaciones en ${MK_MESES[m - 1]}. Usa "Generar parrilla del mes" o "Subir mi contenido".</div>`}
  </div>
  ${sin.length ? `<div class="panel mk-sinprog"><div class="mk-grupo-h"><b>Sin programar · ${sin.length}</b></div><div class="mk-lista">${sin.map(p => `<button class="mk-chip ${p.estado}" onclick="mkAbrirPieza('${p.id}')">${p.urlFinal && p.tipo === 'imagen' ? `<img src="${p.urlFinal}" alt="">` : `<i>${p.tipo === 'video' ? '▶' : '💡'}</i>`}<span>${esc(mkTitulo(p))}</span></button>`).join('')}</div></div>` : ''}`;
}

function mkHTMLGaleria() {
  if (!MK.piezas.length) return '<div class="panel"><div class="mk-vacio">Aquí aparecerán tus piezas.<br>Genera la parrilla del mes, sube tu contenido o pídele al agente que diseñe tus fotos.</div></div>';
  const grupos = []; const idx = {};
  for (const p of MK.piezas) { const k = p.grupo || 'solo:' + p.id; if (!(k in idx)) { idx[k] = grupos.length; grupos.push({ k, nombre: p.grupo ? p.grupo.split(':').slice(1).join(':') : null, piezas: [] }); } grupos[idx[k]].piezas.push(p); }
  return grupos.map(gr => {
    gr.piezas.sort((a, b) => (a.orden || 1) - (b.orden || 1));
    const car = gr.nombre && gr.piezas.length > 1;
    const descargables = gr.piezas.filter(p => p.urlDescarga && p.estado !== 'generando');
    return `<div class="mk-grupo ${car ? 'car' : ''}">
      ${gr.nombre ? `<div class="mk-grupo-h"><b>${car ? 'Carrusel · ' + gr.piezas.length + ' láminas' : 'Pieza'} — ${esc(gr.nombre)}</b>${car && descargables.length ? `<button class="btn btn-ghost btn-xs" onclick="mkDescargarGrupo('${gr.k.replace(/'/g, '')}')">Descargar todas</button>` : ''}</div>` : ''}
      <div class="mk-tira">${gr.piezas.map(mkTarjeta).join('')}</div></div>`;
  }).join('');
}

// ── Ventana de una pieza (desde el calendario) ───────────────
function mkAbrirPieza(id) { MK.abierta = id; mkRepintarModal(); openM('mk-pieza'); }
function mkRepintarModal() {
  const body = document.getElementById('mk-pieza-body'); if (!body || !MK.abierta) return;
  const p = MK.piezas.find(x => x.id === MK.abierta);
  if (!p) { closeM('mk-pieza'); MK.abierta = null; return; }
  body.innerHTML = mkTarjeta(p);
}
function mkCerrarPieza() { MK.abierta = null; closeM('mk-pieza'); }

async function mkProgramar(id) {
  const fecha = document.getElementById('mk-f-' + id).value; const hora = document.getElementById('mk-t-' + id).value;
  try {
    await mkFetch('/piezas/' + id, { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(fecha ? { fecha, hora } : { fecha: '' }) });
    await mkCargar(); toast(fecha ? 'Programada para el ' + fecha + (hora ? ' a las ' + hora : '') : 'Quitada del calendario', 'green');
  } catch (e) { toast(e.message, 'red'); await mkCargar(); }
}
async function mkGenerarArte(id) {
  if (!confirm('Esto genera la imagen con Higgsfield y gasta créditos de tu cuenta. ¿Continuar?')) return;
  try { showSpinner(); await mkFetch('/piezas/' + id + '/generar-arte', { method: 'POST' }); await mkCargar(); toast('Higgsfield está generando el arte (cerca de 1 minuto)', 'green'); }
  catch (e) { toast(e.message, 'red'); } finally { hideSpinner(); }
}
function mkSubirFotoIdea(id) {
  const inp = document.createElement('input'); inp.type = 'file'; inp.accept = 'image/jpeg,image/png,image/webp';
  inp.onchange = async () => {
    if (!inp.files[0]) return;
    try { showSpinner(); const fd = new FormData(); fd.append('foto', inp.files[0]); await mkFetch('/piezas/' + id + '/foto', { method: 'POST', body: fd }); await mkCargar(); toast('Foto aplicada con el diseño de la agencia', 'green'); }
    catch (e) { toast(e.message, 'red'); } finally { hideSpinner(); }
  };
  inp.click();
}

// ── Generar la parrilla del mes ──────────────────────────────
function mkAbrirParrilla() {
  document.getElementById('mkp-mes').value = MK.mes; document.getElementById('mkp-cant').value = 12; document.getElementById('mkp-ia').value = 40; document.getElementById('mkp-notas').value = '';
  openM('mk-parrilla');
}
async function mkGenerarParrilla() {
  const mes = document.getElementById('mkp-mes').value; const cantidad = Number(document.getElementById('mkp-cant').value) || 12;
  if (!mes) { toast('Elige el mes', 'red'); return; }
  if (!confirm(`Voy a crear ${cantidad} ideas para ${mes} con IA (tarda cerca de 1 o 2 minutos). No gasta créditos de Higgsfield: el arte con IA se genera idea por idea cuando tú lo pidas. ¿Continuar?`)) return;
  const btn = document.getElementById('mkp-go'); btn.disabled = true; btn.textContent = 'Generando…';
  try {
    showSpinner();
    const r = await mkFetch('/parrilla/generar', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ mes, cantidad, porcentajeIA: Number(document.getElementById('mkp-ia').value), notas: document.getElementById('mkp-notas').value.trim() }) });
    closeM('mk-parrilla'); MK.mes = mes; MK.vista = 'calendario'; await mkCargar();
    toast(`${r.piezas.length} ideas en el calendario de ${mes}` + (r.sinFecha ? ` (${r.sinFecha} sin fecha: ajusta los días)` : ''), 'green');
  } catch (e) { toast(e.message, 'red'); } finally { hideSpinner(); btn.disabled = false; btn.textContent = 'Generar parrilla'; }
}

// ── Subir contenido propio (foto o video) ────────────────────
async function mkAbrirSubir() {
  if (!MK.plantillas) { try { MK.plantillas = (await mkFetch('/plantillas')).plantillas; } catch (_) { MK.plantillas = {}; } }
  document.getElementById('mks-pl').innerHTML = '<option value="ninguna">Sin diseño (tal cual)</option>' + Object.keys(MK.plantillas).map(k => `<option value="${k}">${k}</option>`).join('');
  ['mks-archivo', 'mks-texto', 'mks-tema', 'mks-fecha', 'mks-hora'].forEach(i => { document.getElementById(i).value = ''; });
  openM('mk-subir');
}
async function mkSubirContenido() {
  const f = document.getElementById('mks-archivo').files[0]; if (!f) { toast('Elige una foto o un video', 'red'); return; }
  if (f.size > 50 * 1024 * 1024) { toast('El archivo pesa más de 50 MB', 'red'); return; }
  const fd = new FormData(); fd.append('archivo', f);
  [['formato', 'mks-formato'], ['plantilla', 'mks-pl'], ['texto', 'mks-texto'], ['tema', 'mks-tema'], ['fecha', 'mks-fecha'], ['hora', 'mks-hora']].forEach(([k, i]) => { const v = document.getElementById(i).value; if (v) fd.append(k, v); });
  try {
    showSpinner(); const p = await mkFetch('/piezas/subir', { method: 'POST', body: fd });
    closeM('mk-subir'); if (mkFecha(p)) MK.mes = mkFecha(p).slice(0, 7); MK.vista = 'calendario'; await mkCargar(); toast('Contenido agregado a la parrilla', 'green');
  } catch (e) { toast(e.message, 'red'); } finally { hideSpinner(); }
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
  if (!confirm('¿Eliminar esta pieza de la parrilla?')) return;
  try { await mkFetch('/piezas/' + id, { method: 'DELETE' }); if (MK.abierta === id) mkCerrarPieza(); await mkCargar(); toast('Pieza eliminada', 'green'); } catch (e) { toast(e.message, 'red'); }
}
function mkDescargarGrupo(k) {
  const ps = MK.piezas.filter(p => (p.grupo || 'solo:' + p.id) === k && p.urlDescarga && p.estado !== 'generando').sort((a, b) => (a.orden || 1) - (b.orden || 1));
  ps.forEach((p, i) => setTimeout(() => { const a = document.createElement('a'); a.href = p.urlDescarga; a.download = ''; document.body.appendChild(a); a.click(); a.remove(); }, i * 700));
  if (ps.length > 1) toast('Descargando ' + ps.length + ' láminas (si el navegador pregunta, permite descargas múltiples)', 'green');
}
