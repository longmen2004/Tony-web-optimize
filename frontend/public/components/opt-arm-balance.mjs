// Tab 2: Arm Balance (2-column layout: left 55% / right 45%).
// Cards: Arm Balance Control | Shoulder Servos (ID 07, 08, 15, 16) | Live Roll / Pitch Telemetry.
// Strict CSP: zero inline styles.
import { esc, icon } from '../ui-core.mjs';
import { ready, panelHead } from '../shared/view-helpers.mjs';
import { buildSvgPolyline, isCalibrationStatusVerified } from '../controls/optimization-state.mjs';

const fmt = (v, d = 1, suffix = '') => (typeof v === 'number' && Number.isFinite(v) ? `${v.toFixed(d)}${suffix}` : '—');

const ARM_SLIDERS = [
  { key: 'base_abduction_deg', label: 'Base Abduction', min: 0, max: 45, step: 0.5, unit: '°' },
  { key: 'roll_outward_deg', label: 'Roll Outward', min: 0, max: 45, step: 0.5, unit: '°' },
  { key: 'roll_inward_deg', label: 'Roll Inward', min: 0, max: 30, step: 0.5, unit: '°' },
  { key: 'pitch_swing_deg', label: 'Pitch Swing', min: 0, max: 45, step: 0.5, unit: '°' },
  { key: 'step_ref_mm', label: 'Step Reference', min: 15, max: 90, step: 1, unit: 'mm' }
];

const SAMPLE_STATES = [
  { id: 'stand', label: 'stand' },
  { id: 'base', label: 'base' },
  { id: 'left_swing', label: 'left_swing' },
  { id: 'right_swing', label: 'right_swing' }
];

function armControlCard(state, opt, locked) {
  const data = opt.armBalance;
  const draft = opt.armDraft || data?.config;
  const val = opt.armValidation;
  const preview = opt.armPreview;
  const err = opt.errors?.armBalance;
  const loading = !!opt.loading?.armBalance && !data;
  const unverified = data?.unverifiedJoints || [];
  const invalid = val && !val.valid;
  const enabled = Boolean(draft?.enabled);

  const toggle = `<label class="opt-master-toggle" title="Enable Arm Balance during Walk">
    <span>Enable Arm Balance during Walk</span>
    <span class="switch">
      <input type="checkbox" ${enabled ? 'checked' : ''} data-opt-arm-enabled ${locked || !draft ? 'disabled' : ''} aria-label="Enable Arm Balance during Walk">
      <span></span>
    </span>
  </label>`;

  return `<section class="panel opt-card">
    ${panelHead('Arm Balance Control', 'arm_balance.json · Counter-swing shoulder kinematics', toggle)}
    ${err ? `<p class="opt-note error" role="alert">${esc(err)}</p>` : ''}
    ${loading ? '<p class="opt-empty">Loading arm balance configuration…</p>' : !draft && !ready(state) ? '<p class="opt-empty">Connect a robot or explore demo mode to tune arm balance.</p>' : `
      ${unverified.length ? `<div class="opt-alert warn" role="status">
        <span class="opt-alert-icon">${icon('warning')}</span>
        <div class="opt-alert-body">
          <strong>Unverified shoulder calibration detected:</strong>
          ${esc(unverified.map(j => `ID ${String(j.id).padStart(2, '0')} ${j.key} (${j.calibration_status})`).join(', '))}.
          Enabling arm balance will prompt for confirmation (<code>allow_unverified_enable: true</code>).
        </div>
      </div>` : ''}

      <div class="opt-slider-stack">
        ${ARM_SLIDERS.map(s => {
          const v = draft?.[s.key] ?? 0;
          return `<div class="opt-slider-row">
            <div class="opt-slider-head">
              <label for="opt-arm-${s.key}">${esc(s.label)} (<code>${esc(s.key)}</code>)</label>
              <span class="opt-range-meta mono">${s.min}–${s.max} ${esc(s.unit)}</span>
            </div>
            <div class="opt-slider-controls">
              <input id="opt-arm-${s.key}" type="range" min="${s.min}" max="${s.max}" step="${s.step}" value="${v}" data-opt-arm="${s.key}" ${locked ? 'disabled' : ''}>
              <input class="opt-num-input mono" type="number" min="${s.min}" max="${s.max}" step="${s.step}" value="${v}" data-opt-arm-num="${s.key}" ${locked ? 'disabled' : ''} aria-label="${esc(s.label)} value">
              <span class="opt-unit">${esc(s.unit)}</span>
            </div>
          </div>`;
        }).join('')}
      </div>

      ${(val?.errors || []).length ? `<p class="opt-note error" role="alert">${esc(val.errors.join(' · '))}</p>` : ''}
      ${(val?.clamped_warnings || []).length ? `<p class="opt-note warn" role="status"><strong>Clamped warnings:</strong> ${esc(val.clamped_warnings.join(' · '))}</p>` : ''}

      <div class="opt-preview-box">
        <div class="opt-subhead">Pose Preview (does not save)</div>
        <div class="opt-preview-controls">
          <label class="opt-field">
            <span>Sample State</span>
            <select data-opt-select="armSampleState" ${locked ? 'disabled' : ''}>
              ${SAMPLE_STATES.map(st => `<option value="${st.id}"${(opt.armSampleState || 'left_swing') === st.id ? ' selected' : ''}>${esc(st.label)}</option>`).join('')}
            </select>
          </label>
          <label class="opt-field">
            <span>Duration (ms)</span>
            <input class="mono" type="number" min="100" max="10000" step="50" value="${esc(opt.armDurationMs ?? 800)}" data-opt-num="armDurationMs" ${locked ? 'disabled' : ''}>
          </label>
          <button class="button small" type="button" data-op="opt-arm-preview" ${locked || !draft || invalid ? 'disabled' : ''}>${icon('play')} Preview Arm Pose</button>
        </div>
        ${preview ? `<div class="opt-preview-result" role="status">
          <div class="opt-inline-between">
            <strong>Preview Applied (${esc(preview.sample_state)} · ${esc(preview.duration_ms)} ms)</strong>
            <span class="opt-pill warn">saved: false</span>
          </div>
          <div class="opt-kv-chips">
            ${Object.entries(preview.applied_ticks || {}).map(([id, tick]) => `<span class="opt-meta-chip mono">ID ${String(id).padStart(2, '0')}: <strong>${esc(tick)}</strong></span>`).join('')}
          </div>
          ${Object.keys(preview.angles_deg || {}).length ? `<div class="opt-kv-chips">
            ${Object.entries(preview.angles_deg).map(([k, deg]) => `<span class="opt-meta-chip mono">${esc(k)}: ${fmt(Number(deg), 1, '°')}</span>`).join('')}
          </div>` : ''}
          ${(preview.clamped_warnings || []).length ? `<p class="opt-note warn">${esc(preview.clamped_warnings.join(' · '))}</p>` : ''}
        </div>` : ''}
      </div>

      <div class="opt-save-meta">
        <input type="text" maxlength="64" placeholder="Optional tag (e.g. walk_arm_v2)" value="${esc(opt.armSaveTag || '')}" data-opt-text="armSaveTag" aria-label="Backup tag">
        <input type="text" maxlength="160" placeholder="Optional reason for backup log" value="${esc(opt.armSaveReason || '')}" data-opt-text="armSaveReason" aria-label="Backup reason">
      </div>
      <div class="opt-card-footer">
        <span class="opt-pill ${opt.armValidating ? 'info' : invalid ? 'danger' : val ? 'ok' : 'neutral'}">${opt.armValidating ? 'Validating…' : invalid ? 'Invalid draft' : val ? 'Validated' : 'Ready'}</span>
        <button class="button small primary" type="button" data-op="opt-save-arm" ${locked || !draft || invalid ? 'disabled' : ''}>${icon('save')} Save Arm Config</button>
      </div>
    `}
  </section>`;
}

function shoulderRangeBar(s, worst, appliedTick, clamped) {
  const safeMin = Math.max(0, Math.min(1000, s.safe_min_tick ?? 0));
  const safeMax = Math.max(safeMin + 1, Math.min(1000, s.safe_max_tick ?? 1000));
  const toX = v => Math.max(0, Math.min(200, (v / 1000) * 200));
  const safeX = toX(safeMin), safeW = Math.max(2, toX(safeMax) - safeX);
  const wMin = worst?.min ?? worst?.worst ?? null;
  const wMax = worst?.max ?? worst?.worst ?? null;
  const worstRect = wMin !== null && wMax !== null
    ? `<rect class="opt-bar-worst${clamped ? ' clamped' : ''}" x="${toX(Math.min(wMin, wMax)).toFixed(1)}" y="3" width="${Math.max(3, Math.abs(toX(wMax) - toX(wMin))).toFixed(1)}" height="8" rx="2"/>`
    : '';
  const refX = toX(s.reference_tick ?? 500);
  const appDot = Number.isFinite(appliedTick)
    ? `<circle class="opt-bar-applied" cx="${toX(appliedTick).toFixed(1)}" cy="7" r="4"/>`
    : '';
  return `<svg class="opt-tick-bar" viewBox="0 0 200 14" preserveAspectRatio="none" aria-hidden="true">
    <rect class="opt-bar-track" x="0" y="5" width="200" height="4" rx="2"/>
    <rect class="opt-bar-safe" x="${safeX.toFixed(1)}" y="4" width="${safeW.toFixed(1)}" height="6" rx="2"/>
    ${worstRect}
    <line class="opt-bar-ref" x1="${refX.toFixed(1)}" y1="1" x2="${refX.toFixed(1)}" y2="13"/>
    ${appDot}
  </svg>`;
}

function shoulderServosCard(state, opt) {
  const shoulders = opt.armBalance?.shoulders || [];
  const worstById = opt.armValidation?.worstById || {};
  const clampedText = [...(opt.armValidation?.clamped_warnings || []), ...(opt.armPreview?.clamped_warnings || [])].join(' ').toLowerCase();
  const applied = opt.armPreview?.applied_ticks || {};

  return `<section class="panel opt-card">
    ${panelHead('Shoulder Servos (ID 07, 08, 15, 16)', 'Safe limits, worst-case swing ticks & latest preview pulse', '')}
    <div class="opt-shoulder-layout">
      <div class="opt-torso-wrap">
        <svg class="opt-torso-svg" viewBox="0 0 420 220" role="img" aria-label="TonyPi upper body showing shoulder servos ID 7, 8, 15, and 16">
          <defs><clipPath id="opt-torso-clip"><rect x="86" y="8" width="248" height="204" rx="10"/></clipPath></defs>
          <image href="/imag/robot_front.jpg" x="86" y="-42" width="248" height="374" preserveAspectRatio="xMidYMin meet" clip-path="url(#opt-torso-clip)"/>
          <g class="opt-torso-marker"><line x1="76" y1="74" x2="138" y2="74"/><circle cx="138" cy="74" r="11"/><text x="138" y="78" text-anchor="middle">16</text><text class="opt-torso-lbl" x="70" y="78" text-anchor="end">R Inner</text></g>
          <g class="opt-torso-marker"><line x1="76" y1="112" x2="134" y2="112"/><circle cx="134" cy="112" r="11"/><text x="134" y="116" text-anchor="middle">15</text><text class="opt-torso-lbl" x="70" y="116" text-anchor="end">R Outer</text></g>
          <g class="opt-torso-marker"><line x1="344" y1="74" x2="282" y2="74"/><circle cx="282" cy="74" r="11"/><text x="282" y="78" text-anchor="middle">8</text><text class="opt-torso-lbl" x="350" y="78" text-anchor="start">L Inner</text></g>
          <g class="opt-torso-marker"><line x1="344" y1="112" x2="286" y2="112"/><circle cx="286" cy="112" r="11"/><text x="286" y="116" text-anchor="middle">7</text><text class="opt-torso-lbl" x="350" y="116" text-anchor="start">L Outer</text></g>
        </svg>
      </div>
      ${!shoulders.length ? '<p class="opt-empty">Load Arm Balance config to inspect shoulder servo bounds.</p>' : `
        <div class="opt-shoulder-list">
          ${shoulders.map(s => {
            const w = worstById[s.id];
            const appTick = Number(applied[String(s.id)] ?? applied[s.id] ?? applied[s.key]);
            const hasApp = Number.isFinite(appTick);
            const isClamped = clampedText.includes(`id ${s.id}`) || clampedText.includes(s.key) || clampedText.includes(` ${s.id} `);
            const verified = isCalibrationStatusVerified(s.calibration_status);
            return `<div class="opt-shoulder-row${isClamped ? ' clamped' : ''}">
              <div class="opt-shoulder-top">
                <div>
                  <strong class="mono">ID ${String(s.id).padStart(2, '0')}</strong>
                  <span class="opt-shoulder-name">${esc(s.key)}</span>
                </div>
                <span class="opt-pill ${isClamped ? 'warn' : verified ? 'ok' : 'warn'}">${esc(isClamped ? 'Clamped' : s.calibration_status)}</span>
              </div>
              <div class="opt-shoulder-meta mono">
                <span>Ref: <strong>${s.reference_tick}</strong></span>
                <span>Dir: <strong>${s.servo_direction >= 0 ? '+1' : '−1'}</strong></span>
                <span>Safe: <strong>${s.safe_min_tick}–${s.safe_max_tick}</strong></span>
                ${w ? `<span>Worst: <strong>${w.min ?? '—'}–${w.max ?? '—'}</strong></span>` : ''}
                ${hasApp ? `<span>Applied: <strong class="opt-emerald">${appTick}</strong></span>` : ''}
              </div>
              ${shoulderRangeBar(s, w, hasApp ? appTick : NaN, isClamped)}
            </div>`;
          }).join('')}
        </div>
      `}
    </div>
  </section>`;
}

function rollPitchTelemetryCard(state, opt) {
  const hist = opt.telemetryHistory || { roll: [], pitch: [] };
  const rollArr = hist.roll?.length ? hist.roll : (state.imuAnglesHistory?.roll || []);
  const pitchArr = hist.pitch?.length ? hist.pitch : (state.imuAnglesHistory?.pitch || []);
  const latestRoll = opt.ahrs?.roll ?? state.imuAngles?.roll ?? (rollArr.length ? rollArr.at(-1) : null);
  const latestPitch = opt.ahrs?.pitch ?? state.imuAngles?.pitch ?? (pitchArr.length ? pitchArr.at(-1) : null);
  const receiving = ready(state) && (opt.ahrsReceiving || rollArr.length > 0 || latestRoll !== null);

  const allVals = [...rollArr, ...pitchArr, -10, 10].filter(Number.isFinite);
  const yMin = Math.min(...allVals) - 2, yMax = Math.max(...allVals) + 2;
  const maxLen = Math.max(2, rollArr.length, pitchArr.length);
  const box = { left: 36, top: 10, width: 320, height: 110 };
  const rollPts = buildSvgPolyline(rollArr.map((y, x) => ({ x, y })), 0, maxLen - 1, yMin, yMax, box);
  const pitchPts = buildSvgPolyline(pitchArr.map((y, x) => ({ x, y })), 0, maxLen - 1, yMin, yMax, box);
  const zeroY = box.top + box.height - ((0 - yMin) / Math.max(1e-6, yMax - yMin)) * box.height;

  return `<section class="panel opt-card">
    ${panelHead('Live Roll / Pitch Telemetry', 'Streaming IMU / AHRS balance feedback', `<span class="opt-pill ${receiving ? 'ok' : 'neutral'}">${receiving ? '<span class="opt-dot ok" aria-hidden="true"></span>Receiving' : 'Idle'}</span>`)}
    <div class="opt-metrics-2">
      <div class="opt-metric"><span>Roll</span><strong class="mono opt-blue" id="opt-live-roll">${fmt(latestRoll, 2, '°')}</strong></div>
      <div class="opt-metric"><span>Pitch</span><strong class="mono opt-emerald" id="opt-live-pitch">${fmt(latestPitch, 2, '°')}</strong></div>
    </div>
    <svg class="opt-spark-chart" viewBox="0 0 368 134" role="img" aria-label="Live Roll and Pitch telemetry sparkline">
      <line class="opt-grid-zero" x1="${box.left}" y1="${zeroY.toFixed(1)}" x2="${box.left + box.width}" y2="${zeroY.toFixed(1)}"/>
      <text class="opt-axis-lbl" x="30" y="16" text-anchor="end">${yMax.toFixed(0)}°</text>
      <text class="opt-axis-lbl" x="30" y="${zeroY.toFixed(1)}" text-anchor="end">0°</text>
      <text class="opt-axis-lbl" x="30" y="${box.top + box.height}" text-anchor="end">${yMin.toFixed(0)}°</text>
      ${rollPts ? `<polyline class="opt-line-base" points="${rollPts}"/>` : ''}
      ${pitchPts ? `<polyline class="opt-line-cand" points="${pitchPts}"/>` : ''}
    </svg>
    <div class="opt-legend">
      <span><i class="opt-swatch base"></i>Roll (°)</span>
      <span><i class="opt-swatch cand"></i>Pitch (°)</span>
    </div>
  </section>`;
}

export function optArmBalanceTab(state, opt) {
  const locked = !ready(state) || state.busy || opt.actionBusy;
  return `<div class="opt-col-layout opt-layout-55-45">
    <div class="opt-col">
      ${armControlCard(state, opt, locked)}
    </div>
    <div class="opt-col">
      ${shoulderServosCard(state, opt)}
      ${rollPitchTelemetryCard(state, opt)}
    </div>
  </div>`;
}
