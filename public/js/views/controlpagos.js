// ══════════════════════════════════════
// CONTROL DE PAGOS — cuentas por pagar a proveedores (por OP)
// Réplica del Excel: por OP → Cotización · Pagado · Debemos + P&L.
// Usa las "deudas" (pagos a proveedores). Solo Dirección/Administración.
// ══════════════════════════════════════
const _esPagado = s => String(s || '').toLowerCase() === 'pagado';
const _esParcial = s => String(s || '').toLowerCase() === 'parcial';
// Pagado/Debemos REALES de una deuda (soportan abonos parciales) — ya no es
// binario "todo pagado o nada pagado". d.pagadoConIva/d.debemosConIva siempre
// vienen calculados por el servidor (api/deudas.js).
const _pagadoDeuda  = d => d?.pagadoConIva || 0;
const _debemosDeuda = d => d?.debemosConIva ?? efectivoDeuda(d);

async function renderControlPagos() {
  const root = document.getElementById('view-controlpagos');
  if (!root) return;
  showSpinner();
  let deudas, provs, ops, clientes;
  try {
    [deudas, provs, ops, clientes] = await Promise.all([
      db.deudas.list(), db.proveedores.list(), db.ops.list(), db.clientes.list(),
    ]);
  } catch (e) {
    toast('Error al cargar Control de pagos', 'red'); hideSpinner(); return;
  } finally { hideSpinner(); }

  const provMap = Object.fromEntries(provs.map(p => [p.id, p]));
  const opMap   = Object.fromEntries(ops.map(o => [o.id, o]));
  const cliMap  = Object.fromEntries(clientes.map(c => [c.id, c]));

  // KPIs globales
  // Flujo de efectivo (lo que se le paga al proveedor) = CON IVA. La utilidad
  // del bloque por OP usa el neto (ver bloqueOP). efectivoDeuda cae al 'monto'
  // en deudas viejas sin 'montoConIva'.
  const totalDebemos = deudas.reduce((a, d) => a + _debemosDeuda(d), 0);
  const totalPagado  = deudas.reduce((a, d) => a + _pagadoDeuda(d), 0);
  const totalGastos  = deudas.reduce((a, d) => a + efectivoDeuda(d), 0);
  // Proveedores con saldo PENDIENTE (no los ya pagados) — coincide con la etiqueta.
  const nProv        = new Set(deudas.filter(d => _debemosDeuda(d) > 0).map(d => d.provId).filter(Boolean)).size;

  // Agrupar deudas por OP
  const byOp = {};
  deudas.forEach(d => { const k = d.opId || '__sinop__'; (byOp[k] = byOp[k] || []).push(d); });

  const kpi = (label, val, color) =>
    `<div class="kpi"><div class="kpi-top"><div class="kpi-label">${label}</div></div><div class="kpi-value ${color || ''}">${fmxK(val)}</div></div>`;

  const bloqueOP = (opId, lista) => {
    const o   = opMap[opId] || {};
    const cli = cliMap[o.clienteId] || {};
    const precioVenta = o.cotizado || 0;                 // sin IVA
    // Costo de producción para el P&L = NETO sin IVA (Σ monto). Flujo de efectivo
    // (lo que se paga / se debe al proveedor) = CON IVA (efectivoDeuda).
    const costoNeto     = lista.reduce((a, d) => a + (d.monto || 0), 0);
    const costoEfectivo = lista.reduce((a, d) => a + efectivoDeuda(d), 0);
    const pagado  = lista.reduce((a, d) => a + _pagadoDeuda(d), 0);
    const debemos = lista.reduce((a, d) => a + _debemosDeuda(d), 0);
    // Las cifras de utilidad vienen del servidor (withUtilidadReal en api/ops.js), una sola fuente de
    // verdad: utilidadBruta = antes de comisión · comisionMonto · utilidad = DESPUÉS de comisión.
    // Eduardo/Alfredo tienen comision=0: su 7.5% no se paga, se queda como utilidad.
    const utilidadBruta = o.utilidadBruta ?? (precioVenta - costoNeto);
    const comisionPct   = Number(o.comision) || 0;
    const comisionEjec  = o.comisionMonto ?? 0;
    const utilDespues   = o.utilidad ?? (utilidadBruta - comisionEjec);
    const hayComision   = comisionPct > 0 && comisionEjec > 0;
    const pctUtil       = precioVenta ? (utilDespues / precioVenta * 100) : 0;

    const filas = lista.map(d => {
      const prov = provMap[d.provId] || {};
      const nombre = prov.nombre || d.concepto || '—';
      const pag = _pagadoDeuda(d);
      const deb = _debemosDeuda(d);
      const estatusLabel = _esPagado(d.status) ? 'Pagado' : _esParcial(d.status) ? 'Parcial' : 'Pendiente';
      return `<tr onclick="abrirAbonoDeuda('${d.id}')" style="cursor:${deb > 0 ? 'pointer' : 'default'}">
        <td>${esc(nombre)}<div style="font-size:10px;color:var(--gray400)">${esc(d.concepto) || ''}</div></td>
        <td class="monto">${fmx(efectivoDeuda(d))}</td>
        <td class="monto" style="color:${pag ? 'var(--green)' : 'var(--gray400)'}">${pag ? fmx(pag) : '—'}</td>
        <td class="monto" style="color:${deb ? 'var(--red)' : 'var(--gray400)'}">${deb ? fmx(deb) : '—'}</td>
        <td>${pillHTML(estatusLabel)}</td>
      </tr>`;
    }).join('');

    return `<div class="panel" style="margin-bottom:16px">
      <div class="panel-hdr">
        <div class="panel-title"><span class="dot"></span>${esc(o.numero) || 'SIN OP'} · ${esc(cli.nombre) || (opId === '__sinop__' ? 'Sin OP asignada' : '—')}</div>
        <span class="tag ${debemos > 0 ? 'tag-red' : 'tag-green'}">${debemos > 0 ? 'DEBEMOS ' + fmxK(debemos) : 'AL DÍA'}</span>
      </div>
      <div class="panel-body">
        <table class="tbl"><thead><tr><th>PROVEEDOR</th><th>MONTO C/IVA</th><th>PAGADO</th><th>DEBEMOS</th><th>ESTATUS</th></tr></thead>
        <tbody>${filas}
          <tr style="border-top:2px solid var(--border)"><td style="font-weight:700">TOTAL GASTOS <span style="font-weight:400;color:var(--gray400)">(con IVA)</span></td><td class="monto" style="font-weight:700">${fmx(costoEfectivo)}</td><td class="monto" style="font-weight:700;color:var(--green)">${fmx(pagado)}</td><td class="monto" style="font-weight:700;color:var(--red)">${fmx(debemos)}</td><td></td></tr>
        </tbody></table>
        ${o.numero ? `<div style="display:flex;flex-wrap:wrap;gap:18px;margin-top:12px;padding:10px 12px;background:var(--cream);border-radius:8px;font-family:'JetBrains Mono',monospace;font-size:11px">
          <span>Precio de venta <span style="color:var(--gray400)">(sin IVA)</span>: <strong>${fmx(precioVenta)}</strong></span>
          <span>Costo de producción <span style="color:var(--gray400)">(sin IVA)</span>: <strong>${fmx(costoNeto)}</strong></span>
          ${hayComision ? `<span>Utilidad antes de comisión: <strong>${fmx(utilidadBruta)}</strong></span>
          <span>Comisión ${comisionPct}%: <strong>− ${fmx(comisionEjec)}</strong></span>` : ''}
          <span>${hayComision ? 'Utilidad después de comisión' : 'Utilidad'}: <strong style="color:${utilDespues >= 0 ? 'var(--green)' : 'var(--red)'}">${fmx(utilDespues)}</strong></span>
          <span>% Utilidad neta: <strong>${pctUtil.toFixed(2)}%</strong></span>
        </div>` : ''}
      </div>
    </div>`;
  };

  const ordenOps = Object.keys(byOp).sort((a, b) => {
    const da = byOp[a].reduce((s, d) => s + _debemosDeuda(d), 0);
    const dbb = byOp[b].reduce((s, d) => s + _debemosDeuda(d), 0);
    return dbb - da; // primero los que más debemos
  });

  root.innerHTML =
    phHTML('CONTROL FINANCIERO', 'Control de Pagos', 'Cuentas por pagar a proveedores por OP',
      `<button class="btn btn-ghost btn-sm" onclick="exportarControlPagosCSV()">${icoHTML('download')} Exportar</button>`)
    + `<div class="kpis" style="margin-bottom:20px">
        ${kpi('POR PAGAR (DEBEMOS)', totalDebemos, 'kv-red')}
        ${kpi('YA PAGADO', totalPagado, 'kv-green')}
        ${kpi('TOTAL GASTOS', totalGastos, '')}
        <div class="kpi"><div class="kpi-top"><div class="kpi-label">PROVEEDORES CON DEUDA</div></div><div class="kpi-value">${nProv}</div></div>
      </div>`
    + (ordenOps.length
        ? ordenOps.map(k => bloqueOP(k, byOp[k])).join('')
        : `<div class="panel"><div class="panel-body"><div class="kpi-bar-meta" style="padding:14px 0">SIN CUENTAS POR PAGAR REGISTRADAS. Registra pagos a proveedores desde Proveedores → Ver Deudas.</div></div></div>`);
}

function exportarControlPagosCSV() {
  Promise.all([db.deudas.list(), db.proveedores.list(), db.ops.list()]).then(([deudas, provs, ops]) => {
    const provMap = Object.fromEntries(provs.map(p => [p.id, p]));
    const opMap   = Object.fromEntries(ops.map(o => [o.id, o]));
    const filas = [['OP', 'Proveedor', 'Concepto', 'Monto con IVA', 'Neto sin IVA', 'Pagado', 'Debemos', 'Estatus']]
      .concat(deudas.map(d => {
        const o = opMap[d.opId] || {}; const prov = provMap[d.provId] || {};
        const efe = efectivoDeuda(d);
        return [o.numero || '', prov.nombre || '', d.concepto || '', efe || 0, d.monto || 0, _pagadoDeuda(d), _debemosDeuda(d), d.status || ''];
      }));
    const csv = filas.map(f => f.map(v => `"${String(v ?? '').replace(/"/g, '""')}"`).join(',')).join('\n');
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob(['﻿' + csv], { type: 'text/csv' }));
    a.download = 'control-de-pagos.csv';
    a.click();
  }).catch(() => toast('Error al exportar', 'red'));
}
