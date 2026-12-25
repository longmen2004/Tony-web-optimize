// Tab 4: IK & Recovery (2-column layout: left 52% / right 48%).
// Cards: IK Foot Target Verification (measured_poses.json) | Fall Recovery Compensation (recovery_trajectory.json).
// Strict CSP: zero inline styles.
import { esc, icon } from '../ui-core.mjs';
import { ready, panelHead } from '../shared/view-helpers.mjs';

const fmt = (v, d = 1) => (typeof v === 'number' && Number.isFinite(v) ? v.toFixed(d) : '—');
const fmtCoord = arr => (Array.isArray(arr) && arr.length === 3 ? `[${arr.map(n => fmt(Number(n), 1)).join(', ')}]` : '—');

function extractPlannedTarget(item) {
  if (Array.isArray(item) && item.length === 3) {
    return { name: `Planned ${fmtCoord(item)}`, side: 'left', coords: item.map(Number) };
  }
  const coords = Array.isArray(item?.target_mm) ? item.target_mm
    : Array.isArray(item?.requested_target_mm) ? item.requested_target_mm
      : Array.isArray(item?.coords) ? item.coords
        : [item?.x, item?.y, item?.z];
  return {
    name: item?.name || item?.label || `Planned ${fmtCoord(coords)}`,
    side: item?.side === 'right' ? 'right' : item?.side === 'both' ? 'both' : 'left',
    coords: coords.map(n => Number(n) || 0)
  };
}

function ikFootCard(state, opt, locked) {
  const data = opt.measuredPoses;
  const err = opt.errors?.measuredPoses;
  const loading = !!opt.loading?.measuredPoses && !data;
  const side = opt.ikSide || 'left';
  const target = opt.ikTarget || { x: 0, y: 0, z: -175 };
  const poses = data?.poses || [];
  const planned = (data?.planned_measurements || []).map(extractPlannedTarget);

  return `<section class="panel opt-card">
    ${panelHead('IK Foot Target Verification', 'measured_poses.json · Execute foot targets & record physical measurements', '<span class="opt-file-tag mono">measured_poses.json</span>')}
    ${err ? `<p class="opt-note error" role="alert">${esc(err)}</p>` : ''}

    <div class="opt-ik-form">
      <div class="opt-seg-bar" role="group" aria-label="Target foot selection">
        ${[
          ['left', 'Left Foot'],
          ['right', 'Right Foot'],
          ['both', 'Both']
        ].map(([id, label]) => `<button type="button" class="opt-seg-btn${side === id ? ' selected' : ''}" data-op="opt-ik-side" data-side="${id}" ${locked ? 'disabled' : ''}>${label}</button>`).join('')}
      </div>

      <div class="opt-grid-3">
        ${['x', 'y', 'z'].map(axis => `<label class="opt-field">
          <span>${axis.toUpperCase()} (mm)</span>
          <div class="opt-input-unit">
            <input class="mono" type="number" step="1" min="-300" max="300" value="${esc(target[axis])}" data-opt-ik="${axis}" ${locked ? 'disabled' : ''} aria-label="Target ${axis.toUpperCase()} in millimetres">
            <span class="opt-unit">mm</span>
          </div>
        </label>`).join('')}
      </div>

      <div class="opt-inline-flex opt-wrap">
        <button class="button small primary" type="button" data-op="opt-ik-execute" ${locked ? 'disabled' : ''}>${icon('target')} Execute Foot Target</button>
        <button class="button small" type="button" data-op="opt-ik-record-open" ${locked ? 'disabled' : ''}>${icon('plus')} Record Measured Pose</button>
      </div>
      ${opt.ikLastResult ? `<p class="opt-note ok mono" role="status">${esc(opt.ikLastResult)}</p>` : ''}
    </div>

    <div class="opt-subhead">Verified &amp; Planned Measurements</div>
    ${loading ? '<p class="opt-empty">Loading measured poses…</p>' : !data && !ready(state) ? '<p class="opt-empty">Connect a robot or explore demo mode to load IK pose measurements.</p>' : (!poses.length && !planned.length) ? '<p class="opt-empty">No measured or planned poses yet.</p>' : `
      <div class="opt-table-wrap">
        <table class="opt-table">
          <thead>
            <tr>
              <th>Pose</th>
              <th>Side</th>
              <th>Target (mm)</th>
              <th>Error (mm)</th>
              <th>Status</th>
            </tr>
          </thead>
          <tbody>
            ${poses.map(p => {
              const euc = p.error_mm?.euclidean;
              const tol = Number(p.measurement_tolerance_mm ?? 2.0);
              const detail = p.error_mm ? `dx ${fmt(p.error_mm.dx, 2)}, dy ${fmt(p.error_mm.dy, 2)}, dz ${fmt(p.error_mm.dz, 2)}` : '';
              return `<tr>
                <td><strong>${esc(p.name || 'pose')}</strong>${p.notes ? `<div class="opt-small opt-muted">${esc(p.notes)}</div>` : ''}</td>
                <td class="mono">${esc(p.side || '—')}</td>
                <td class="mono">${esc(fmtCoord(p.requested_target_mm))}</td>
                <td class="mono" title="${esc(detail)}"><strong>${fmt(euc, 2)}</strong>${Number.isFinite(euc) ? ` <span class="opt-small opt-muted">/ ${fmt(tol, 1)}</span>` : ''}</td>
                <td><span class="opt-pill ok">Verified</span></td>
              </tr>`;
            }).join('')}
            ${planned.map(pl => `<tr class="opt-clickable-row" data-op="opt-ik-fill-planned" data-side="${esc(pl.side)}" data-x="${esc(pl.coords[0])}" data-y="${esc(pl.coords[1])}" data-z="${esc(pl.coords[2])}" data-name="${esc(pl.name)}" tabindex="0" title="Click to pre-fill X, Y, Z into the IK test form">
              <td><strong>${esc(pl.name)}</strong><div class="opt-small opt-muted">Click row to fill X / Y / Z</div></td>
              <td class="mono">${esc(pl.side)}</td>
              <td class="mono">${esc(fmtCoord(pl.coords))}</td>
              <td class="mono opt-muted">—</td>
              <td><span class="opt-pill neutral">Planned</span></td>
            </tr>`).join('')}
          </tbody>
        </table>
      </div>
    `}
  </section>`;
}

export function recordPoseModalHtml(opt, defaultTicksText = '') {
  const target = opt.ikTarget || { x: 0, y: 0, z: -175 };
  const side = opt.ikSide === 'right' ? 'right' : 'left';
  return `<div class="opt-modal-body">
    <p class="opt-hint">Record a physical IK measurement into <code>measured_poses.json</code>. The Pi computes <code>error_mm.euclidean</code> automatically.</p>
    <div class="opt-grid-2">
      <label class="opt-field"><span>Pose Name</span><input name="name" required maxlength="120" placeholder="left_swing_apex" value="${esc(opt.ikDraftName || '')}" autofocus></label>
      <label class="opt-field"><span>Side</span>
        <select name="side">
          <option value="left"${side === 'left' ? ' selected' : ''}>left</option>
          <option value="right"${side === 'right' ? ' selected' : ''}>right</option>
        </select>
      </label>
    </div>
    <div class="opt-subhead">Requested Target (mm)</div>
    <div class="opt-grid-3">
      <label class="opt-field"><span>Req X</span><input class="mono" name="req_x" type="number" step="0.1" value="${esc(target.x)}" required></label>
      <label class="opt-field"><span>Req Y</span><input class="mono" name="req_y" type="number" step="0.1" value="${esc(target.y)}" required></label>
      <label class="opt-field"><span>Req Z</span><input class="mono" name="req_z" type="number" step="0.1" value="${esc(target.z)}" required></label>
    </div>
    <div class="opt-subhead">Measured Target (mm)</div>
    <div class="opt-grid-3">
      <label class="opt-field"><span>Meas X</span><input class="mono" name="meas_x" type="number" step="0.1" value="${esc(target.x)}" required></label>
      <label class="opt-field"><span>Meas Y</span><input class="mono" name="meas_y" type="number" step="0.1" value="${esc(target.y)}" required></label>
      <label class="opt-field"><span>Meas Z</span><input class="mono" name="meas_z" type="number" step="0.1" value="${esc(target.z)}" required></label>
    </div>
    <div class="opt-grid-2">
      <label class="opt-field"><span>Measurement Tolerance (mm)</span><input class="mono" name="tolerance" type="number" step="0.1" min="0.1" max="50" value="2.0" required></label>
      <label class="opt-field"><span>Notes</span><input name="notes" maxlength="256" placeholder="Optional surface / ruler note"></label>
    </div>
    <label class="opt-field">
      <span>Servo Ticks JSON (optional, e.g. <code>{"9": 480, "10": 612}</code>)</span>
      <input class="mono" name="servo_ticks" value="${esc(defaultTicksText)}" placeholder='{"1": 500, "2": 388, "3": 500}'>
    </label>
    <div class="dialog-footer">
      <button class="button" type="button" data-close-dialog>Cancel</button>
      <button class="button primary" type="submit">${icon('save')} Save Measurement</button>
    </div>
  </div>`;
}

function recoveryCompensationCard(state, opt, locked) {
  const status = opt.recoveryStatus;
  const err = opt.errors?.recoveryStatus;
  const loading = !!opt.loading?.recoveryStatus && !status;
  const joints = status?.joints || [];
  const badge = status
    ? `<span class="opt-pill ${status.active ? 'ok' : 'warn'}">${status.active ? 'Parameterized: Active' : 'Parameterized: Inactive'}</span>`
    : '<span class="opt-pill neutral">Parameterized: —</span>';
  const rec = opt.recoveryRun;

  return `<section class="panel opt-card">
    ${panelHead('Fall Recovery Compensation', 'recovery_trajectory.json · Calibration-compensated stand-up trajectories', badge)}
    ${err ? `<p class="opt-note error" role="alert">${esc(err)}</p>` : ''}

    <div class="opt-alert warn">
      <span class="opt-alert-icon">${icon('warning')}</span>
      <div class="opt-alert-body">
        <strong>Safety check before testing stand-up:</strong> Place the robot on a flat, non-slip surface and keep hands ready to support it. Stand-up runs non-blocking — press the red <strong>STOP</strong> button at the top-right to abort at any time.
      </div>
    </div>

    <div class="opt-recovery-actions">
      <button class="button opt-amber-btn" type="button" data-op="opt-test-recovery" data-pose="front" ${locked || !!rec ? 'disabled' : ''}>Test Stand-up Front</button>
      <button class="button opt-amber-btn" type="button" data-op="opt-test-recovery" data-pose="back" ${locked || !!rec ? 'disabled' : ''}>Test Stand-up Back</button>
    </div>

    ${rec ? (() => {
      const pct = rec.durationMs > 0 ? Math.max(0, Math.min(100, Math.round(((rec.durationMs - rec.remainingMs) / rec.durationMs) * 100))) : 50;
      return `<div class="opt-derived-box" role="status" aria-live="polite">
        <div class="opt-derived-head">
          <strong>Running Stand-up (${esc(rec.pose)}) · non-blocking</strong>
          <span class="mono">${esc(rec.frames ?? '—')} frames · ${(rec.remainingMs / 1000).toFixed(1)}s left</span>
        </div>
        <progress class="opt-progress" max="100" value="${pct}"></progress>
        <p class="opt-hint">Press the red <strong>STOP</strong> button in the header to abort immediately.</p>
      </div>`;
    })() : ''}

    <div class="opt-subhead">Leg Joint Calibration Compensation (ID 01–05, 09–13)</div>
    ${loading ? '<p class="opt-empty">Loading parameterized recovery status…</p>' : !status && !ready(state) ? '<p class="opt-empty">Connect a robot or explore demo mode to inspect recovery compensation.</p>' : !joints.length ? '<p class="opt-empty">No leg joint compensation data available.</p>' : `
      <div class="opt-table-wrap">
        <table class="opt-table">
          <thead>
            <tr>
              <th>Joint ID</th>
              <th>Source Ref Tick</th>
              <th>Current Calibrated</th>
              <th>Delta (ticks)</th>
            </tr>
          </thead>
          <tbody>
            ${joints.map(j => {
              const d = j.delta_ticks;
              const deltaCls = d === null || d === 0 ? 'opt-muted' : Math.abs(d) > 20 ? 'opt-warn-text' : 'opt-emerald';
              const deltaStr = d === null ? '—' : d > 0 ? `+${d}` : String(d);
              return `<tr>
                <td><strong class="mono">ID ${String(j.id).padStart(2, '0')}</strong> <span class="opt-small opt-muted">${esc(j.key)}</span></td>
                <td class="mono">${j.source_ref_tick ?? '—'}</td>
                <td class="mono">${j.current_calibrated_tick ?? '—'}</td>
                <td class="mono"><strong class="${deltaCls}">${esc(deltaStr)}</strong></td>
              </tr>`;
            }).join('')}
          </tbody>
        </table>
      </div>
    `}
  </section>`;
}

export function optIkRecoveryTab(state, opt) {
  const locked = !ready(state) || state.busy || opt.actionBusy;
  return `<div class="opt-col-layout opt-layout-52-48">
    <div class="opt-col">
      ${ikFootCard(state, opt, locked)}
    </div>
    <div class="opt-col">
      ${recoveryCompensationCard(state, opt, locked)}
    </div>
  </div>`;
}
