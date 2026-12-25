// Tab 1: Walk & Balance (2-column layout: left 55% / right 45%).
// Cards: Walk Settings | Gait & Weight Shift | Continuous Profiles Cache | Quick Walk Test.
// Strict CSP: zero inline styles.
import { esc, icon } from '../ui-core.mjs';
import { ready, panelHead } from '../shared/view-helpers.mjs';
import { inferTimingPreset } from '../controls/optimization-state.mjs';

const fmt = (v, d = 2, suffix = '') => (typeof v === 'number' && Number.isFinite(v) ? `${v.toFixed(d)}${suffix}` : '—');

function walkSettingsCard(state, opt, locked) {
  const ws = opt.walkSettings;
  const draft = opt.walkDraft || ws;
  const err = opt.errors?.walkSettings;
  const loading = !!opt.loading?.walkSettings && !ws;
  const bounds = ws?.bounds || {
    com_shift_duration_s: { min: 0.15, max: 1.5, step: 0.01 },
    lift_height_mm: { min: 5, max: 45, step: 0.5 },
    step_length_mm: { min: 10, max: 90, step: 1 }
  };

  const shiftVal = draft?.com_shift_duration_s ?? 0.45;
  const liftVal = draft?.lift_height_mm ?? 18;
  const stepAuto = draft ? Boolean(draft.stepAuto) : true;
  const stepNumeric = draft?.step_length_mm ?? ws?.effective_step_length_mm ?? Math.round((bounds.step_length_mm.min + bounds.step_length_mm.max) / 2);

  return `<section class="panel opt-card">
    ${panelHead('Walk Settings', 'walk_settings.json · ZMP-bounded runtime parameters', '<span class="opt-file-tag mono">walk_settings.json</span>')}
    ${err ? `<p class="opt-note error" role="alert">${esc(err)}</p>` : ''}
    ${loading ? '<p class="opt-empty">Loading walk settings and ZMP bounds…</p>' : !ws && !ready(state) ? '<p class="opt-empty">Connect a robot or explore demo mode to load walk settings.</p>' : `
      <div class="opt-slider-stack">
        <div class="opt-slider-row">
          <div class="opt-slider-head">
            <label for="opt-ws-shift">CoM Shift Duration (<code>com_shift_duration_s</code>)</label>
            <span class="opt-range-meta mono">${fmt(bounds.com_shift_duration_s.min, 2)}–${fmt(bounds.com_shift_duration_s.max, 2)} s</span>
          </div>
          <div class="opt-slider-controls">
            <input id="opt-ws-shift" type="range" min="${bounds.com_shift_duration_s.min}" max="${bounds.com_shift_duration_s.max}" step="${bounds.com_shift_duration_s.step}" value="${shiftVal}" data-opt-ws="com_shift_duration_s" ${locked ? 'disabled' : ''}>
            <input class="opt-num-input mono" type="number" min="${bounds.com_shift_duration_s.min}" max="${bounds.com_shift_duration_s.max}" step="${bounds.com_shift_duration_s.step}" value="${shiftVal}" data-opt-ws-num="com_shift_duration_s" ${locked ? 'disabled' : ''} aria-label="CoM Shift Duration value">
            <span class="opt-unit">s</span>
          </div>
        </div>

        <div class="opt-slider-row">
          <div class="opt-slider-head">
            <label for="opt-ws-lift">Foot Lift Height (<code>lift_height_mm</code>)</label>
            <span class="opt-range-meta mono">${fmt(bounds.lift_height_mm.min, 1)}–${fmt(bounds.lift_height_mm.max, 1)} mm</span>
          </div>
          <div class="opt-slider-controls">
            <input id="opt-ws-lift" type="range" min="${bounds.lift_height_mm.min}" max="${bounds.lift_height_mm.max}" step="${bounds.lift_height_mm.step}" value="${liftVal}" data-opt-ws="lift_height_mm" ${locked ? 'disabled' : ''}>
            <input class="opt-num-input mono" type="number" min="${bounds.lift_height_mm.min}" max="${bounds.lift_height_mm.max}" step="${bounds.lift_height_mm.step}" value="${liftVal}" data-opt-ws-num="lift_height_mm" ${locked ? 'disabled' : ''} aria-label="Foot Lift Height value">
            <span class="opt-unit">mm</span>
          </div>
        </div>

        <div class="opt-slider-row">
          <div class="opt-slider-head">
            <label for="opt-ws-step">Step Length (<code>step_length_mm</code>)</label>
            <div class="opt-inline-flex">
              <span class="opt-range-meta mono">${fmt(bounds.step_length_mm.min, 0)}–${fmt(bounds.step_length_mm.max, 0)} mm</span>
              <label class="opt-auto-toggle">
                <input type="checkbox" ${stepAuto ? 'checked' : ''} data-opt-ws-auto ${locked ? 'disabled' : ''}>
                <span>Auto (<code>null</code>)</span>
              </label>
            </div>
          </div>
          <div class="opt-slider-controls">
            <input id="opt-ws-step" type="range" min="${bounds.step_length_mm.min}" max="${bounds.step_length_mm.max}" step="${bounds.step_length_mm.step}" value="${stepNumeric}" data-opt-ws="step_length_mm" ${locked || stepAuto ? 'disabled' : ''}>
            <input class="opt-num-input mono" type="number" min="${bounds.step_length_mm.min}" max="${bounds.step_length_mm.max}" step="${bounds.step_length_mm.step}" value="${stepAuto ? '' : stepNumeric}" placeholder="${stepAuto ? 'Auto' : ''}" data-opt-ws-num="step_length_mm" ${locked || stepAuto ? 'disabled' : ''} aria-label="Step Length value">
            <span class="opt-unit">mm</span>
          </div>
          ${stepAuto && ws?.effective_step_length_mm ? `<small class="opt-hint">Auto mode sends <code>null</code> (current ZMP step: <strong class="mono">${fmt(ws.effective_step_length_mm, 1, ' mm')}</strong>)</small>` : ''}
        </div>
      </div>

      <div class="opt-card-footer">
        <button class="button small" type="button" data-op="opt-ws-reset" ${locked || !ws ? 'disabled' : ''}>Reset</button>
        <button class="button small primary" type="button" data-op="opt-ws-apply" ${locked || !ws ? 'disabled' : ''}>${icon('check')} Apply Settings</button>
      </div>
    `}
  </section>`;
}

function gaitWeightShiftCard(state, opt, locked) {
  const geom = opt.geometryDraft || opt.geometry;
  const val = opt.geometryValidation;
  const err = opt.errors?.geometry;
  const loading = !!opt.loading?.geometry && !geom;
  const timing = opt.movementTiming?.profiles || opt.movementTiming;
  const activeTiming = inferTimingPreset(timing);
  const invalid = val && !val.valid;
  const canSave = !locked && !!geom && !invalid && !opt.geometryValidating;

  const numField = (section, key, label, step = '0.1', unit = '') => {
    const v = geom?.[section]?.[key];
    return `<label class="opt-field">
      <span>${esc(label)} <code class="opt-key">${esc(key)}</code></span>
      <div class="opt-input-unit">
        <input class="mono" type="number" step="${step}" value="${v ?? ''}" data-opt-geom="${section}.${key}" ${locked ? 'disabled' : ''}>
        ${unit ? `<span class="opt-unit">${esc(unit)}</span>` : ''}
      </div>
    </label>`;
  };

  return `<section class="panel opt-card">
    ${panelHead('Gait & Weight Shift', 'robot_geometry.json & robot.yaml · Live ZMP validation (300 ms debounce)', '<span class="opt-file-tag mono">robot_geometry.json</span>')}
    ${err ? `<p class="opt-note error" role="alert">${esc(err)}</p>` : ''}
    ${loading ? '<p class="opt-empty">Loading robot geometry &amp; movement timing…</p>' : !geom && !ready(state) ? '<p class="opt-empty">Connect a robot or explore demo mode to edit gait parameters.</p>' : `
      <div class="opt-subhead">Weight Shift (<code>weight_shift</code>)</div>
      <div class="opt-grid-2">
        ${numField('weight_shift', 'stability_margin_mm', 'Stability Margin', '0.5', 'mm')}
        ${numField('weight_shift', 'single_support_crouch_mm', 'Single-Support Crouch', '0.5', 'mm')}
        ${numField('weight_shift', 'min_foot_clearance_mm', 'Min Foot Clearance', '0.5', 'mm')}
      </div>

      <div class="opt-subhead">Gait (<code>gait</code>)</div>
      <div class="opt-grid-2">
        ${numField('gait', 'zmp_ratio_limit', 'ZMP Ratio Limit', '0.01')}
        ${numField('gait', 'min_knee_deg', 'Min Knee Angle', '0.5', '°')}
        ${numField('gait', 'max_step_length_mm', 'Max Step Length', '1', 'mm')}
        ${numField('gait', 'min_swing_duration_s', 'Min Swing Duration', '0.01', 's')}
      </div>

      <div class="opt-subhead">Movement Timing (<code>robot.yaml</code>)</div>
      <div class="opt-timing-row">
        <div class="opt-seg-bar" role="group" aria-label="Movement timing preset">
          ${['slow', 'normal', 'fast'].map(mode => `<button type="button" class="opt-seg-btn${activeTiming === mode ? ' selected' : ''}" data-op="opt-set-timing" data-timing="${mode}" ${locked ? 'disabled' : ''}>${mode[0].toUpperCase() + mode.slice(1)}</button>`).join('')}
        </div>
        ${timing ? `<span class="opt-meta-chip mono">slow ×${fmt(timing.slow, 2)} · normal ×${fmt(timing.normal, 2)} · fast ×${fmt(timing.fast, 2)}</span>` : '<span class="opt-hint">Timing not loaded</span>'}
      </div>

      <div class="opt-derived-box" aria-live="polite">
        <div class="opt-derived-head">
          <strong>Live Validation Metrics</strong>
          <span class="opt-pill ${opt.geometryValidating ? 'info' : invalid ? 'danger' : val ? 'ok' : 'neutral'}">${opt.geometryValidating ? 'Validating…' : invalid ? 'Invalid' : val ? 'Valid' : 'Pending'}</span>
        </div>
        <div class="opt-metrics-4">
          <div class="opt-metric"><span>CoM Height</span><strong class="mono">${fmt(val?.derived?.com_height_mm, 1, ' mm')}</strong></div>
          <div class="opt-metric"><span>Min Shift</span><strong class="mono">${fmt(val?.derived?.min_shift_s, 3, ' s')}</strong></div>
          <div class="opt-metric"><span>Max Speed</span><strong class="mono">${fmt(val?.derived?.max_speed_mm_s, 1, ' mm/s')}</strong></div>
          <div class="opt-metric"><span>Shift Amount</span><strong class="mono">${fmt(val?.derived?.shift_amount_mm, 1, ' mm')}</strong></div>
        </div>
        ${(val?.errors || []).length ? `<p class="opt-note error" role="alert">${esc(val.errors.join(' · '))}</p>` : ''}
        ${(val?.warnings || []).length ? `<p class="opt-note warn">${esc(val.warnings.join(' · '))}</p>` : ''}
      </div>

      <div class="opt-save-meta">
        <input type="text" maxlength="64" placeholder="Optional tag (e.g. tile_floor)" value="${esc(opt.gaitSaveTag || '')}" data-opt-text="gaitSaveTag" aria-label="Backup tag">
        <input type="text" maxlength="160" placeholder="Optional reason for backup log" value="${esc(opt.gaitSaveReason || '')}" data-opt-text="gaitSaveReason" aria-label="Backup reason">
      </div>
      <div class="opt-card-footer">
        <span class="opt-hint">Saving refreshes ZMP walk bounds immediately.</span>
        <button class="button small primary" type="button" data-op="opt-save-gait" ${canSave ? '' : 'disabled'}>${icon('save')} Save Gait Config</button>
      </div>
    `}
  </section>`;
}

function profilesCacheCard(state, opt) {
  const cp = opt.continuousProfiles;
  const err = opt.errors?.continuousProfiles;
  const loading = !!opt.loading?.continuousProfiles && !cp;
  const rows = cp?.table || [];
  const shortHash = cp?.sha256_inputs ? String(cp.sha256_inputs).slice(0, 12) : '—';

  return `<section class="panel opt-card">
    ${panelHead('Continuous Profiles Cache', 'Read-only compiled gait & turn lookup table', '<span class="opt-pill neutral">Read-only</span>')}
    ${err ? `<p class="opt-note error" role="alert">${esc(err)}</p>` : ''}
    ${loading ? '<p class="opt-empty">Loading continuous profiles cache…</p>' : !cp && !ready(state) ? '<p class="opt-empty">Connect a robot or explore demo mode to inspect cached profiles.</p>' : !rows.length ? '<p class="opt-empty">No continuous profiles cached yet. Click Rebuild Profiles above.</p>' : `
      <div class="opt-table-wrap">
        <table class="opt-table">
          <thead>
            <tr>
              <th>Direction</th>
              <th>Step / Cycle</th>
              <th>Timing (s)</th>
              <th>Lift / Overlap</th>
              <th>Max Rate</th>
            </tr>
          </thead>
          <tbody>
            ${rows.map(r => {
              if (r.kind === 'turn') {
                const label = `${r.direction || 'turn'}${r.mode ? ` (${r.mode})` : ''}`;
                const timing = [r.t_shift_s, r.t_swing_s, r.t_pull_s, r.t_dwell_s].map(v => fmt(v, 2)).join(' / ');
                return `<tr>
                  <td><strong class="opt-dir-label">${esc(label)}</strong></td>
                  <td class="mono">${fmt(r.cycle_deg, 1, '°')}</td>
                  <td class="mono" title="t_shift / t_swing / t_pull / t_dwell">${esc(timing)}</td>
                  <td class="mono opt-muted">—</td>
                  <td class="mono"><strong>${fmt(r.max_deg_s, 1, ' °/s')}</strong></td>
                </tr>`;
              }
              return `<tr>
                <td><strong class="opt-dir-label">${esc(r.direction || 'walk')}</strong></td>
                <td class="mono">${fmt(r.step_max_mm, 1, ' mm')}</td>
                <td class="mono" title="t_shift / t_swing">${fmt(r.t_shift_s, 2)} / ${fmt(r.t_swing_s, 2)}</td>
                <td class="mono">${fmt(r.lift_mm, 1, ' mm')} · ${fmt(r.overlap, 2)}</td>
                <td class="mono"><strong>${fmt(r.max_speed_mm_s, 1, ' mm/s')}</strong></td>
              </tr>`;
            }).join('')}
          </tbody>
        </table>
      </div>
      <div class="opt-cache-foot">
        <span class="mono opt-small">sha256_inputs: <strong>${esc(shortHash)}</strong></span>
        <div class="opt-inline-flex">
          ${cp?.exists === false ? '<span class="opt-pill danger">Cache Missing</span>' : ''}
          ${cp?.stale === true ? '<span class="opt-pill warn">Stale — Rebuild needed</span>' : cp?.exists ? '<span class="opt-pill ok">Cache Fresh</span>' : ''}
        </div>
      </div>
    `}
  </section>`;
}

function quickWalkTestCard(state, opt, locked) {
  const dist = opt.walkTestDistanceMm ?? 200;
  const res = opt.walkTestResult;

  return `<section class="panel opt-card">
    ${panelHead('Quick Walk Test', 'Execute a finite-distance walk test in any cardinal direction', icon('move'))}
    <div class="opt-field">
      <label for="opt-walk-dist">Test Distance (mm)</label>
      <div class="opt-input-unit">
        <input id="opt-walk-dist" class="mono" type="number" min="10" max="5000" step="10" value="${esc(dist)}" data-opt-num="walkTestDistanceMm" ${locked ? 'disabled' : ''}>
        <span class="opt-unit">mm</span>
      </div>
    </div>
    <div class="opt-walk-grid">
      <button class="button" type="button" data-op="opt-walk-test" data-dir="forward" ${locked ? 'disabled' : ''}>↑ Walk Forward</button>
      <button class="button" type="button" data-op="opt-walk-test" data-dir="backward" ${locked ? 'disabled' : ''}>↓ Walk Backward</button>
      <button class="button" type="button" data-op="opt-walk-test" data-dir="left" ${locked ? 'disabled' : ''}>← Walk Left</button>
      <button class="button" type="button" data-op="opt-walk-test" data-dir="right" ${locked ? 'disabled' : ''}>→ Walk Right</button>
    </div>
    <div class="opt-result-box" aria-live="polite">
      <div class="opt-result-head"><strong>Last Walk Run</strong>${res?.direction ? `<span class="opt-pill ok">${esc(res.direction)}</span>` : '<span class="opt-pill neutral">Idle</span>'}</div>
      ${res ? `<div class="opt-metrics-3">
        <div class="opt-metric"><span>Distance</span><strong class="mono">${fmt(res.distance_mm, 0, ' mm')}</strong></div>
        <div class="opt-metric"><span>Avg Speed</span><strong class="mono">${fmt(res.avg_speed_mm_s, 1, ' mm/s')}</strong></div>
        <div class="opt-metric"><span>Yaw Error</span><strong class="mono">${fmt(res.yaw_error_deg, 2, '°')}</strong></div>
      </div>${res.summaryText ? `<p class="opt-hint mono">${esc(res.summaryText)}</p>` : ''}` : '<p class="opt-empty-inline">No walk test executed in this session.</p>'}
    </div>
  </section>`;
}

export function optWalkBalanceTab(state, opt) {
  const locked = !ready(state) || state.busy || opt.actionBusy;
  return `<div class="opt-col-layout opt-layout-55-45">
    <div class="opt-col">
      ${walkSettingsCard(state, opt, locked)}
      ${gaitWeightShiftCard(state, opt, locked)}
    </div>
    <div class="opt-col">
      ${profilesCacheCard(state, opt)}
      ${quickWalkTestCard(state, opt, locked)}
    </div>
  </div>`;
}
