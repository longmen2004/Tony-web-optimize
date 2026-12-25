// Tab 3: Turn Tuning (2-column layout: left 52% / right 48%).
// Cards: Turn Parameters | AHRS Yaw Monitor & Test | Recent Turn Calibration Runs.
// Strict CSP: zero inline styles.
import { esc, icon } from '../ui-core.mjs';
import { ready, panelHead } from '../shared/view-helpers.mjs';
import { isTurnCycleBlocked } from '../controls/optimization-state.mjs';

const fmt = (v, d = 2, suffix = '') => (typeof v === 'number' && Number.isFinite(v) ? `${v.toFixed(d)}${suffix}` : '—');

function turnParamsCard(state, opt, locked) {
  const geom = opt.geometryDraft || opt.geometry;
  const turn = geom?.turn;
  const val = opt.geometryValidation;
  const err = opt.errors?.geometry;
  const loading = !!opt.loading?.geometry && !turn;
  const cycleBlock = isTurnCycleBlocked(geom, val);
  const invalid = Boolean(cycleBlock) || (val && !val.valid);
  const canSave = !locked && !!turn && !invalid && !opt.geometryValidating;

  return `<section class="panel opt-card">
    ${panelHead('Turn Parameters', 'robot_geometry.json · turn', '<span class="opt-file-tag mono">robot_geometry.json</span>')}
    ${err ? `<p class="opt-note error" role="alert">${esc(err)}</p>` : ''}
    ${loading ? '<p class="opt-empty">Loading turn parameters…</p>' : !turn && !ready(state) ? '<p class="opt-empty">Connect a robot or explore demo mode to tune turning.</p>' : `
      <div class="opt-inline-between opt-row-gap">
        <div class="opt-field">
          <span>Turn Mode (<code>mode</code>)</span>
          <div class="opt-seg-bar" role="group" aria-label="Turn mode">
            ${['pivot', 'in_place'].map(m => `<button type="button" class="opt-seg-btn${turn.mode === m ? ' selected' : ''}" data-op="opt-turn-mode" data-mode="${m}" ${locked ? 'disabled' : ''}>${esc(m)}</button>`).join('')}
          </div>
        </div>
        <label class="opt-master-toggle">
          <span>Dynamic Floor Adaptation</span>
          <span class="switch">
            <input type="checkbox" ${turn.dynamic_enabled ? 'checked' : ''} data-opt-turn-dynamic ${locked ? 'disabled' : ''} aria-label="Dynamic Floor Adaptation">
            <span></span>
          </span>
        </label>
      </div>

      <div class="opt-slider-stack">
        ${[
          { key: 'eta', label: 'Floor Efficiency (eta)', min: 0.2, max: 1.3, step: 0.01 },
          { key: 'adapt_alpha', label: 'Adapt Alpha (adapt_alpha)', min: 0.0, max: 1.0, step: 0.02 },
          { key: 'start_step_ratio', label: 'Start Step Ratio (start_step_ratio)', min: 0.1, max: 1.0, step: 0.02 }
        ].map(s => {
          const v = turn[s.key] ?? 0.5;
          return `<div class="opt-slider-row">
            <div class="opt-slider-head">
              <label for="opt-turn-${s.key}">${esc(s.label)}</label>
              <span class="opt-range-meta mono">${s.min}–${s.max}</span>
            </div>
            <div class="opt-slider-controls">
              <input id="opt-turn-${s.key}" type="range" min="${s.min}" max="${s.max}" step="${s.step}" value="${v}" data-opt-geom-range="turn.${s.key}" ${locked ? 'disabled' : ''}>
              <input class="opt-num-input mono" type="number" min="${s.min}" max="${s.max}" step="${s.step}" value="${v}" data-opt-geom="turn.${s.key}" ${locked ? 'disabled' : ''} aria-label="${esc(s.label)} value">
            </div>
          </div>`;
        }).join('')}
      </div>

      <div class="opt-subhead">Cycle Phase Durations (s)</div>
      <div class="opt-grid-3">
        ${[
          ['swing_duration_s', 'Swing'],
          ['pull_duration_s', 'Pull'],
          ['settle_duration_s', 'Settle']
        ].map(([k, lbl]) => `<label class="opt-field">
          <span>${lbl} <code class="opt-key">${k}</code></span>
          <div class="opt-input-unit">
            <input class="mono" type="number" min="0.05" max="2.0" step="0.01" value="${turn[k] ?? ''}" data-opt-geom="turn.${k}" ${locked ? 'disabled' : ''}>
            <span class="opt-unit">s</span>
          </div>
        </label>`).join('')}
      </div>

      <div class="opt-derived-box" aria-live="polite">
        <div class="opt-derived-head">
          <strong>Turn Cycle Validation</strong>
          <span class="opt-pill ${opt.geometryValidating ? 'info' : invalid ? 'danger' : val ? 'ok' : 'neutral'}">${opt.geometryValidating ? 'Validating…' : invalid ? 'Blocked' : val ? 'Valid' : 'Pending'}</span>
        </div>
        <div class="opt-metrics-2">
          <div class="opt-metric"><span>Turn Cycle (<code>turn_cycle_deg</code>)</span><strong class="mono">${fmt(val?.derived?.turn_cycle_deg, 2, '°')}</strong></div>
          <div class="opt-metric"><span>Tolerance (<code>tolerance_deg</code>)</span><strong class="mono">${fmt(val?.derived?.tolerance_deg ?? turn.tolerance_deg, 2, '°')}</strong></div>
        </div>
        ${cycleBlock ? `<p class="opt-note error" role="alert">${esc(cycleBlock)}</p>` : ''}
        ${(val?.errors || []).length && !cycleBlock ? `<p class="opt-note error" role="alert">${esc(val.errors.join(' · '))}</p>` : ''}
      </div>

      <div class="opt-save-meta">
        <input type="text" maxlength="64" placeholder="Optional tag (e.g. carpet_eta)" value="${esc(opt.turnSaveTag || '')}" data-opt-text="turnSaveTag" aria-label="Backup tag">
        <input type="text" maxlength="160" placeholder="Optional reason for backup log" value="${esc(opt.turnSaveReason || '')}" data-opt-text="turnSaveReason" aria-label="Backup reason">
      </div>
      <div class="opt-card-footer">
        <span class="opt-hint">Live check enforces <code>turn_cycle_deg &gt; tolerance_deg</code>.</span>
        <button class="button small primary" type="button" data-op="opt-save-turn" ${canSave ? '' : 'disabled'}>${icon('save')} Save Turn Config</button>
      </div>
    `}
  </section>`;
}

function ahrsCompassCard(state, opt, locked) {
  const yaw = opt.ahrs?.yaw ?? state.imuAngles?.yaw ?? null;
  const angleDeg = Number.isFinite(yaw) ? yaw : 0;
  const customAngle = opt.turnAngleDeg ?? 45;
  const res = opt.turnTestResult;

  return `<section class="panel opt-card">
    ${panelHead('AHRS Yaw Monitor &amp; Test', 'Live heading from GetAHRSData &amp; closed-loop TurnByAngle test', `<button class="button small" type="button" data-op="opt-reset-ahrs" ${locked ? 'disabled' : ''}>${icon('refresh')} Reset Yaw</button>`)}
    <div class="opt-compass-row">
      <svg class="opt-compass-svg" viewBox="0 0 160 160" role="img" aria-label="AHRS Yaw heading compass">
        <circle class="opt-compass-ring" cx="80" cy="80" r="64"/>
        <circle class="opt-compass-inner" cx="80" cy="80" r="42"/>
        <line class="opt-compass-tick" x1="80" y1="12" x2="80" y2="24"/>
        <line class="opt-compass-tick" x1="148" y1="80" x2="136" y2="80"/>
        <line class="opt-compass-tick" x1="80" y1="148" x2="80" y2="136"/>
        <line class="opt-compass-tick" x1="12" y1="80" x2="24" y2="80"/>
        <text class="opt-compass-dir" x="80" y="34" text-anchor="middle">0°</text>
        <text class="opt-compass-dir" x="128" y="84" text-anchor="middle">+90°</text>
        <text class="opt-compass-dir" x="32" y="84" text-anchor="middle">−90°</text>
        <g id="opt-compass-needle" transform="rotate(${angleDeg.toFixed(1)} 80 80)">
          <polygon class="opt-needle-north" points="80,24 86,80 74,80"/>
          <polygon class="opt-needle-south" points="80,126 84,80 76,80"/>
          <circle class="opt-needle-hub" cx="80" cy="80" r="5"/>
        </g>
      </svg>
      <div class="opt-compass-controls">
        <div class="opt-yaw-readout">
          <span>Current AHRS Yaw</span>
          <strong class="mono" id="opt-live-yaw">${yaw !== null ? `${yaw >= 0 ? '+' : ''}${yaw.toFixed(2)}°` : '—'}</strong>
        </div>
        <div class="opt-quick-angles">
          ${[-90, -45, 45, 90].map(a => `<button class="button small" type="button" data-op="opt-turn-quick" data-angle="${a}" ${locked ? 'disabled' : ''}>${a > 0 ? `+${a}°` : `${a}°`}</button>`).join('')}
        </div>
        <div class="opt-turn-custom-row">
          <div class="opt-input-unit">
            <input class="mono" type="number" min="-360" max="360" step="5" value="${esc(customAngle)}" data-opt-num="turnAngleDeg" ${locked ? 'disabled' : ''} aria-label="Custom turn angle in degrees">
            <span class="opt-unit">°</span>
          </div>
          <button class="button small primary" type="button" data-op="opt-turn-run" ${locked ? 'disabled' : ''}>${icon('compass')} Run TurnByAngle</button>
        </div>
      </div>
    </div>
    ${res ? `<div class="opt-result-box" role="status">
      <div class="opt-metrics-3">
        <div class="opt-metric"><span>Target</span><strong class="mono">${fmt(res.angle_deg, 1, '°')}</strong></div>
        <div class="opt-metric"><span>Measured</span><strong class="mono">${fmt(res.turned_deg, 1, '°')}</strong></div>
        <div class="opt-metric"><span>Error / Eta</span><strong class="mono">${fmt(res.yaw_error_deg, 2, '°')} · ${fmt(res.measured_eta, 3)}</strong></div>
      </div>
    </div>` : ''}
  </section>`;
}

function recentTurnRunsCard(state, opt) {
  const runs = opt.turnLogs;
  const err = opt.errors?.turnLogs;
  const loading = !!opt.loading?.turnLogs && !runs;

  return `<section class="panel opt-card">
    ${panelHead('Recent Turn Calibration Runs', 'Latest 5 turn runs · click any row to inspect in Run Logs', '<span class="opt-pill neutral">Last 5</span>')}
    ${err ? `<p class="opt-note error" role="alert">${esc(err)}</p>` : ''}
    ${loading ? '<p class="opt-empty">Loading recent turn runs…</p>' : !runs && !ready(state) ? '<p class="opt-empty">Connect a robot or explore demo mode to see recent turn runs.</p>' : !(runs || []).length ? '<p class="opt-empty">No turn calibration runs logged yet.</p>' : `
      <div class="opt-table-wrap">
        <table class="opt-table opt-table-clickable">
          <thead>
            <tr>
              <th>Target</th>
              <th>Measured</th>
              <th>Error</th>
              <th>Measured Eta</th>
              <th>Status</th>
            </tr>
          </thead>
          <tbody>
            ${runs.map(r => `<tr class="opt-clickable-row" data-op="opt-open-log" data-filename="${esc(r.filename)}" tabindex="0" title="Inspect ${esc(r.filename)} in Run Logs">
              <td class="mono">${fmt(r.angle_deg, 1, '°')}</td>
              <td class="mono">${fmt(r.turned_deg, 1, '°')}</td>
              <td class="mono">${fmt(r.yaw_error_deg, 2, '°')}</td>
              <td class="mono">${fmt(r.measured_eta, 3)}</td>
              <td><span class="opt-pill ${r.exit_code === 0 ? 'ok' : r.exit_code === null ? 'neutral' : 'danger'}">${r.exit_code === 0 ? 'OK (0)' : r.exit_code === null ? '—' : `Err (${r.exit_code})`}</span></td>
            </tr>`).join('')}
          </tbody>
        </table>
      </div>
    `}
  </section>`;
}

export function optTurnTuningTab(state, opt) {
  const locked = !ready(state) || state.busy || opt.actionBusy;
  return `<div class="opt-col-layout opt-layout-52-48">
    <div class="opt-col">
      ${turnParamsCard(state, opt, locked)}
    </div>
    <div class="opt-col">
      ${ahrsCompassCard(state, opt, locked)}
      ${recentTurnRunsCard(state, opt)}
    </div>
  </div>`;
}
