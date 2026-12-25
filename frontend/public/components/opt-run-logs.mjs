// Tab 6: Run Logs (3-layer layout: Comparison Selector -> 4 KPI Cards -> Charts + Saved Runs Table).
// Supports 2 chart modes: Frame Telemetry (CSV) & Turn Cycle Yaw & Eta (summary.history).
// Strict CSP: zero inline styles.
import { esc, icon } from '../ui-core.mjs';
import { ready, panelHead } from '../shared/view-helpers.mjs';
import { computeRunLogKpis, selectCsvYColumns, buildSvgPolyline } from '../controls/optimization-state.mjs';

const fmt = (v, d = 1, suffix = '') => (typeof v === 'number' && Number.isFinite(v) ? `${v.toFixed(d)}${suffix}` : '—');
const LOG_FILTERS = [
  { id: 'all', label: 'All' },
  { id: 'walk', label: 'Walk' },
  { id: 'turn', label: 'Turn' },
  { id: 'continuous', label: 'Continuous' }
];

function selectorBar(state, opt) {
  const logs = opt.logs || [];
  const filter = opt.logFilter || 'all';
  const connected = ready(state);
  const optionHtml = selected => [
    '<option value="">— None —</option>',
    ...logs.map(r => `<option value="${esc(r.filename)}"${r.filename === selected ? ' selected' : ''}>${esc(r.filename)}</option>`)
  ].join('');

  return `<section class="panel opt-card opt-logs-selector">
    <div class="opt-selector-grid">
      <div class="opt-seg-bar" role="group" aria-label="Filter log type">
        ${LOG_FILTERS.map(f => `<button type="button" class="opt-seg-btn${filter === f.id ? ' selected' : ''}" data-op="opt-log-filter" data-log-type="${f.id}" ${!connected ? 'disabled' : ''}>${esc(f.label)}</button>`).join('')}
      </div>
      <label class="opt-run-pick">
        <span class="opt-pick-lbl"><i class="opt-swatch base"></i>Baseline Run</span>
        <select class="mono" data-opt-log-pick="baseline" ${!connected ? 'disabled' : ''}>${optionHtml(opt.baselineFile)}</select>
      </label>
      <label class="opt-run-pick">
        <span class="opt-pick-lbl"><i class="opt-swatch cand"></i>Candidate Run</span>
        <select class="mono" data-opt-log-pick="candidate" ${!connected ? 'disabled' : ''}>${optionHtml(opt.candidateFile)}</select>
      </label>
      <button class="button small" type="button" data-op="opt-logs-refresh" ${!connected ? 'disabled' : ''}>${icon('refresh')} Refresh Logs</button>
    </div>
  </section>`;
}

function kpiRow(opt) {
  const logs = opt.logs || [];
  const bMeta = logs.find(r => r.filename === opt.baselineFile) || null;
  const cMeta = logs.find(r => r.filename === opt.candidateFile) || null;
  const bSum = opt.baselineFile ? opt.summariesByFile?.[opt.baselineFile] : null;
  const cSum = opt.candidateFile ? opt.summariesByFile?.[opt.candidateFile] : null;
  const { cards } = computeRunLogKpis(bSum, cSum, bMeta, cMeta);

  return `<section class="opt-kpi-grid" aria-label="Run comparison KPI summary">
    ${cards.map(c => `<div class="panel opt-kpi-card">
      <span class="opt-kpi-label">${esc(c.label)}</span>
      <div class="opt-kpi-main">
        <strong class="mono opt-emerald">${esc(c.candidate)}</strong>
        <span class="opt-pill ${c.delta.tone === 'good' ? 'ok' : c.delta.tone === 'warn' ? 'warn' : 'neutral'} mono">Δ ${esc(c.delta.text)}</span>
      </div>
      <div class="opt-kpi-sub mono">Baseline: <span>${esc(c.baseline)}</span></div>
    </div>`).join('')}
  </section>`;
}

function renderCsvChart(opt) {
  const bCsv = opt.baselineFile ? opt.csvByFile?.[opt.baselineFile] : null;
  const cCsv = opt.candidateFile ? opt.csvByFile?.[opt.candidateFile] : null;
  const loading = !!opt.loading?.logCsv && !bCsv && !cCsv;
  const cols = selectCsvYColumns(bCsv, cCsv);
  const yCol = cols.includes(opt.chartYColumn) ? opt.chartYColumn : (cols[0] || 'max_delta_ticks');

  const toPts = csv => (csv?.rows || [])
    .map((r, idx) => ({ x: Number.isFinite(r.sim_time_s) ? r.sim_time_s : idx * 0.02, y: Number(r[yCol]) }))
    .filter(p => Number.isFinite(p.x) && Number.isFinite(p.y));

  const bPts = toPts(bCsv);
  const cPts = toPts(cCsv);
  const allPts = [...bPts, ...cPts];

  const dsNotes = [];
  if (bCsv?.downsampled) dsNotes.push(`Baseline downsampled: ${bCsv.returned_rows} / ${bCsv.total_rows} rows`);
  if (cCsv?.downsampled) dsNotes.push(`Candidate downsampled: ${cCsv.returned_rows} / ${cCsv.total_rows} rows`);

  const box = { left: 52, top: 16, width: 516, height: 196 };
  let svgInner = '<text class="opt-chart-empty" x="300" y="116" text-anchor="middle">Select a Baseline or Candidate run to plot CSV telemetry.</text>';
  if (allPts.length >= 2) {
    const xMin = Math.min(...allPts.map(p => p.x));
    const xMax = Math.max(...allPts.map(p => p.x));
    const rawYMin = Math.min(...allPts.map(p => p.y));
    const rawYMax = Math.max(...allPts.map(p => p.y));
    const pad = Math.max(0.5, (rawYMax - rawYMin) * 0.1);
    const yMin = rawYMin - pad, yMax = rawYMax + pad;
    const bPoly = buildSvgPolyline(bPts, xMin, xMax, yMin, yMax, box);
    const cPoly = buildSvgPolyline(cPts, xMin, xMax, yMin, yMax, box);
    const yMid = (yMin + yMax) / 2;
    const midY = box.top + box.height / 2;
    const botY = box.top + box.height;
    svgInner = `
      <line class="opt-grid-line" x1="${box.left}" y1="${box.top}" x2="${box.left + box.width}" y2="${box.top}"/>
      <line class="opt-grid-line" x1="${box.left}" y1="${midY}" x2="${box.left + box.width}" y2="${midY}"/>
      <line class="opt-grid-line" x1="${box.left}" y1="${botY}" x2="${box.left + box.width}" y2="${botY}"/>
      <text class="opt-axis-lbl" x="${box.left - 6}" y="${box.top + 4}" text-anchor="end">${yMax.toFixed(1)}</text>
      <text class="opt-axis-lbl" x="${box.left - 6}" y="${midY + 4}" text-anchor="end">${yMid.toFixed(1)}</text>
      <text class="opt-axis-lbl" x="${box.left - 6}" y="${botY + 4}" text-anchor="end">${yMin.toFixed(1)}</text>
      <text class="opt-axis-lbl" x="${box.left}" y="${botY + 18}" text-anchor="start">${xMin.toFixed(2)}s</text>
      <text class="opt-axis-lbl" x="${box.left + box.width / 2}" y="${botY + 18}" text-anchor="middle">sim_time_s (s)</text>
      <text class="opt-axis-lbl" x="${box.left + box.width}" y="${botY + 18}" text-anchor="end">${xMax.toFixed(2)}s</text>
      ${bPoly ? `<polyline class="opt-line-base" points="${bPoly}"/>` : ''}
      ${cPoly ? `<polyline class="opt-line-cand" points="${cPoly}"/>` : ''}
    `;
  }

  return `<div class="opt-chart-toolbar">
    <label class="opt-inline-field">
      <span>Y Axis</span>
      <select class="mono" data-opt-select="chartYColumn" ${!cols.length ? 'disabled' : ''}>
        ${(cols.length ? cols : ['max_delta_ticks']).map(c => `<option value="${esc(c)}"${c === yCol ? ' selected' : ''}>${esc(c)}</option>`).join('')}
      </select>
    </label>
    ${dsNotes.length ? `<span class="opt-pill warn mono">${esc(dsNotes.join(' · '))}</span>` : ''}
  </div>
  ${loading ? '<p class="opt-empty">Loading CSV telemetry…</p>' : `
    <svg class="opt-compare-chart" viewBox="0 0 584 242" role="img" aria-label="Frame telemetry comparison chart">
      ${svgInner}
    </svg>
    <div class="opt-legend">
      <span><i class="opt-swatch base"></i>Baseline (${esc(opt.baselineFile || 'none')})</span>
      <span><i class="opt-swatch cand"></i>Candidate (${esc(opt.candidateFile || 'none')})</span>
    </div>
  `}`;
}

function renderTurnHistoryChart(opt) {
  const bHist = opt.baselineFile ? opt.summariesByFile?.[opt.baselineFile]?.history : null;
  const cHist = opt.candidateFile ? opt.summariesByFile?.[opt.candidateFile]?.history : null;
  const metric = opt.turnChartMetric === 'eta' ? 'eta' : 'deg';
  const hasAny = (Array.isArray(bHist) && bHist.length) || (Array.isArray(cHist) && cHist.length);

  const mapSeries = (hist, key) => (Array.isArray(hist) ? hist : [])
    .map((h, i) => ({ x: Number.isFinite(Number(h.cycle)) ? Number(h.cycle) : i + 1, y: Number(h[key]) }))
    .filter(p => Number.isFinite(p.x) && Number.isFinite(p.y));

  const box = { left: 52, top: 16, width: 516, height: 196 };
  let svgInner = '<text class="opt-chart-empty" x="300" y="116" text-anchor="middle">Select a Turn log containing summary.history to plot per-cycle Yaw &amp; Eta.</text>';

  if (hasAny) {
    const bMain = mapSeries(bHist, metric === 'eta' ? 'eta_hat' : 'measured_deg');
    const cMain = mapSeries(cHist, metric === 'eta' ? 'eta_hat' : 'measured_deg');
    const bPred = metric === 'deg' ? mapSeries(bHist, 'predicted_deg') : [];
    const cPred = metric === 'deg' ? mapSeries(cHist, 'predicted_deg') : [];
    const all = [...bMain, ...cMain, ...bPred, ...cPred];
    if (all.length) {
      const xMin = Math.min(...all.map(p => p.x));
      const xMax = Math.max(xMin + 1, ...all.map(p => p.x));
      const rawYMin = Math.min(...all.map(p => p.y));
      const rawYMax = Math.max(...all.map(p => p.y));
      const pad = Math.max(metric === 'eta' ? 0.05 : 1.0, (rawYMax - rawYMin) * 0.15);
      const yMin = rawYMin - pad, yMax = rawYMax + pad;
      const bPoly = buildSvgPolyline(bMain, xMin, xMax, yMin, yMax, box);
      const cPoly = buildSvgPolyline(cMain, xMin, xMax, yMin, yMax, box);
      const bPredPoly = buildSvgPolyline(bPred, xMin, xMax, yMin, yMax, box);
      const cPredPoly = buildSvgPolyline(cPred, xMin, xMax, yMin, yMax, box);
      const midY = box.top + box.height / 2;
      const botY = box.top + box.height;
      const digits = metric === 'eta' ? 2 : 1;
      svgInner = `
        <line class="opt-grid-line" x1="${box.left}" y1="${box.top}" x2="${box.left + box.width}" y2="${box.top}"/>
        <line class="opt-grid-line" x1="${box.left}" y1="${midY}" x2="${box.left + box.width}" y2="${midY}"/>
        <line class="opt-grid-line" x1="${box.left}" y1="${botY}" x2="${box.left + box.width}" y2="${botY}"/>
        <text class="opt-axis-lbl" x="${box.left - 6}" y="${box.top + 4}" text-anchor="end">${yMax.toFixed(digits)}</text>
        <text class="opt-axis-lbl" x="${box.left - 6}" y="${midY + 4}" text-anchor="end">${((yMin + yMax) / 2).toFixed(digits)}</text>
        <text class="opt-axis-lbl" x="${box.left - 6}" y="${botY + 4}" text-anchor="end">${yMin.toFixed(digits)}</text>
        <text class="opt-axis-lbl" x="${box.left}" y="${botY + 18}" text-anchor="start">Cycle ${xMin}</text>
        <text class="opt-axis-lbl" x="${box.left + box.width / 2}" y="${botY + 18}" text-anchor="middle">Turn Cycle</text>
        <text class="opt-axis-lbl" x="${box.left + box.width}" y="${botY + 18}" text-anchor="end">Cycle ${xMax}</text>
        ${bPredPoly ? `<polyline class="opt-line-base dashed" points="${bPredPoly}"/>` : ''}
        ${cPredPoly ? `<polyline class="opt-line-cand dashed" points="${cPredPoly}"/>` : ''}
        ${bPoly ? `<polyline class="opt-line-base" points="${bPoly}"/>` : ''}
        ${cPoly ? `<polyline class="opt-line-cand" points="${cPoly}"/>` : ''}
      `;
    }
  }

  return `<div class="opt-chart-toolbar">
    <div class="opt-seg-bar" role="group" aria-label="Turn history metric">
      <button type="button" class="opt-seg-btn${metric === 'deg' ? ' selected' : ''}" data-op="opt-turn-metric" data-metric="deg">measured_deg vs predicted_deg</button>
      <button type="button" class="opt-seg-btn${metric === 'eta' ? ' selected' : ''}" data-op="opt-turn-metric" data-metric="eta">eta_hat</button>
    </div>
  </div>
  <svg class="opt-compare-chart" viewBox="0 0 584 242" role="img" aria-label="Turn cycle comparison chart">
    ${svgInner}
  </svg>
  <div class="opt-legend">
    <span><i class="opt-swatch base"></i>Baseline ${metric === 'deg' ? '(solid measured / dashed predicted)' : 'eta_hat'}</span>
    <span><i class="opt-swatch cand"></i>Candidate ${metric === 'deg' ? '(solid measured / dashed predicted)' : 'eta_hat'}</span>
  </div>`;
}

function comparisonChartCard(opt) {
  const mode = opt.chartMode === 'turn_history' ? 'turn_history' : 'csv';
  const modeToggle = `<div class="opt-seg-bar" role="tablist" aria-label="Chart mode">
    <button type="button" role="tab" aria-selected="${mode === 'csv'}" class="opt-seg-btn${mode === 'csv' ? ' selected' : ''}" data-op="opt-chart-mode" data-mode="csv">Frame Telemetry (CSV)</button>
    <button type="button" role="tab" aria-selected="${mode === 'turn_history'}" class="opt-seg-btn${mode === 'turn_history' ? ' selected' : ''}" data-op="opt-chart-mode" data-mode="turn_history">Turn Cycle Yaw &amp; Eta</button>
  </div>`;

  return `<section class="panel opt-card">
    ${panelHead('Comparison Charts', 'Overlay Baseline (blue) vs Candidate (emerald)', modeToggle)}
    ${mode === 'turn_history' ? renderTurnHistoryChart(opt) : renderCsvChart(opt)}
  </section>`;
}

function savedLogsCard(state, opt) {
  const logs = opt.logs;
  const err = opt.errors?.logs;
  const loading = !!opt.loading?.logs && !logs;
  const q = String(opt.logSearch || '').trim().toLowerCase();
  const filtered = (logs || []).filter(r => {
    if (!q) return true;
    return r.filename.toLowerCase().includes(q) || r.type.includes(q) || String(r.direction || '').toLowerCase().includes(q);
  });

  return `<section class="panel opt-card">
    ${panelHead('Saved Log Runs', 'Assign Baseline / Candidate or download CSV telemetry', `<span class="opt-pill neutral">${filtered.length} run${filtered.length === 1 ? '' : 's'}</span>`)}
    ${err ? `<p class="opt-note error" role="alert">${esc(err)}</p>` : ''}
    <div class="opt-logs-search-row">
      <input type="search" placeholder="Search filename, type, direction…" value="${esc(opt.logSearch || '')}" data-opt-text="logSearch" aria-label="Search motion logs">
    </div>
    ${loading ? '<p class="opt-empty">Loading saved motion logs…</p>' : !logs && !ready(state) ? '<p class="opt-empty">Connect a robot or explore demo mode to browse motion logs.</p>' : !filtered.length ? '<p class="opt-empty">No log runs match this filter.</p>' : `
      <div class="opt-table-wrap">
        <table class="opt-table">
          <thead>
            <tr>
              <th>Run / Type</th>
              <th>Summary</th>
              <th>Yaw Err</th>
              <th>Max Δ</th>
              <th>Actions</th>
            </tr>
          </thead>
          <tbody>
            ${filtered.map(r => {
              const isBase = r.filename === opt.baselineFile;
              const isCand = r.filename === opt.candidateFile;
              const summaryText = r.type === 'turn'
                ? `${fmt(r.turned_deg, 1, '°')} / ${fmt(r.angle_deg, 1, '°')}`
                : fmt(r.avg_speed_mm_s, 1, ' mm/s');
              return `<tr class="${isBase ? 'opt-row-base' : isCand ? 'opt-row-cand' : ''}">
                <td>
                  <div class="mono opt-log-name" title="${esc(r.filename)}">${esc(r.filename)}</div>
                  <div class="opt-inline-flex opt-wrap">
                    <span class="opt-pill neutral">${esc(r.type)}${r.direction ? ` · ${esc(r.direction)}` : ''}</span>
                    ${r.dry_run ? '<span class="opt-pill warn">dry_run</span>' : ''}
                    ${r.modified_at ? `<span class="opt-small opt-muted mono">${esc(r.modified_at)}</span>` : ''}
                  </div>
                </td>
                <td class="mono opt-nowrap">${esc(summaryText)}</td>
                <td class="mono">${fmt(r.yaw_error_deg, 2, '°')}</td>
                <td class="mono">${fmt(r.max_tick_delta, 0)}</td>
                <td class="opt-nowrap">
                  <div class="opt-log-btns">
                    <button class="button tiny${isBase ? ' opt-btn-base' : ''}" type="button" data-op="opt-set-baseline" data-filename="${esc(r.filename)}" title="Set as Baseline Run">B</button>
                    <button class="button tiny${isCand ? ' opt-btn-cand' : ''}" type="button" data-op="opt-set-candidate" data-filename="${esc(r.filename)}" title="Set as Candidate Run">C</button>
                    <button class="button tiny" type="button" data-op="opt-download-csv" data-filename="${esc(r.filename)}" title="Download CSV">${icon('download')}</button>
                  </div>
                </td>
              </tr>`;
            }).join('')}
          </tbody>
        </table>
      </div>
    `}
  </section>`;
}

export function optRunLogsTab(state, opt) {
  return `<div class="opt-logs-stack">
    ${selectorBar(state, opt)}
    ${kpiRow(opt)}
    <div class="opt-col-layout opt-layout-52-48">
      <div class="opt-col">${comparisonChartCard(opt)}</div>
      <div class="opt-col">${savedLogsCard(state, opt)}</div>
    </div>
  </div>`;
}
