// Tab 5: Geometry & Safety (2-column layout: left 45% / right 55%).
// Cards: Physical Robot Geometry | Stand Reference & Backups | Servo Safety Limits & Status.
// Strict CSP: zero inline styles.
import { esc, icon } from '../ui-core.mjs';
import { ready, panelHead } from '../shared/view-helpers.mjs';
import { isCalibrationStatusVerified, validateServoSafetyDrafts } from '../controls/optimization-state.mjs';
import { BACKUP_TABS, renderBackupRows } from './opt-global-bar.mjs';

function physicalSectionFields(section, obj, editable, locked) {
  const entries = Object.entries(obj || {}).filter(([, v]) => typeof v === 'number' || typeof v === 'string');
  if (!entries.length) return '<p class="opt-empty-inline">No numeric fields reported.</p>';
  return `<div class="opt-grid-2">
    ${entries.map(([key, val]) => `<label class="opt-field">
      <span><code class="opt-key">${esc(key)}</code></span>
      <input class="mono" type="number" step="0.1" value="${esc(val)}" data-opt-geom="${section}.${key}" ${!editable || locked ? 'disabled' : ''}>
    </label>`).join('')}
  </div>`;
}

function physicalGeometryCard(state, opt, locked) {
  const geom = opt.geometryDraft || opt.geometry;
  const val = opt.geometryValidation;
  const unlocked = Boolean(opt.physicalUnlocked);
  const err = opt.errors?.geometry;
  const loading = !!opt.loading?.geometry && !geom;
  const invalid = val && !val.valid;
  const canSave = unlocked && !locked && !!geom && !invalid && !opt.geometryValidating;

  const lockBtn = unlocked
    ? `<button class="button small" type="button" data-op="opt-phys-lock">${icon('lock')} Lock</button>`
    : `<button class="button small opt-amber-btn" type="button" data-op="opt-phys-unlock-prompt" ${!ready(state) ? 'disabled' : ''}>${icon('unlock')} Unlock Editing</button>`;

  return `<section class="panel opt-card">
    ${panelHead('Physical Robot Geometry', 'robot_geometry.json · Locked by default (affects IK & CoM)', lockBtn)}
    ${err ? `<p class="opt-note error" role="alert">${esc(err)}</p>` : ''}
    ${loading ? '<p class="opt-empty">Loading physical geometry…</p>' : !geom && !ready(state) ? '<p class="opt-empty">Connect a robot or explore demo mode to view physical dimensions.</p>' : `
      ${unlocked ? `<p class="opt-note info"><strong>Editing unlocked:</strong> Backend automatically syncs <code>sagittal_end_effector_offset</code> and <code>feet.length</code> on save.</p>`
        : '<p class="opt-hint">Dimensions are read-only until unlocked. Incorrect dimensions degrade IK foot placement and CoM stability.</p>'}

      <div class="opt-subhead">Legs (<code>legs</code>)</div>
      ${physicalSectionFields('legs', geom.physical?.legs ?? geom.config?.legs, unlocked, locked)}

      <div class="opt-subhead">Feet (<code>feet</code>)</div>
      ${physicalSectionFields('feet', geom.physical?.feet ?? geom.config?.feet, unlocked, locked)}

      <div class="opt-subhead">Hips (<code>hips</code>)</div>
      ${physicalSectionFields('hips', geom.physical?.hips ?? geom.config?.hips, unlocked, locked)}

      <div class="opt-subhead">Mass (<code>mass</code>)</div>
      ${physicalSectionFields('mass', geom.physical?.mass ?? geom.config?.mass, unlocked, locked)}

      ${unlocked && (val?.errors || []).length ? `<p class="opt-note error" role="alert">${esc(val.errors.join(' · '))}</p>` : ''}
      ${unlocked ? `
        <div class="opt-save-meta">
          <input type="text" maxlength="64" placeholder="Optional tag (e.g. measured_cad)" value="${esc(opt.physicalSaveTag || '')}" data-opt-text="physicalSaveTag" aria-label="Backup tag">
          <input type="text" maxlength="160" placeholder="Optional reason" value="${esc(opt.physicalSaveReason || '')}" data-opt-text="physicalSaveReason" aria-label="Backup reason">
        </div>
        <div class="opt-card-footer">
          <span class="opt-pill ${opt.geometryValidating ? 'info' : invalid ? 'danger' : 'ok'}">${opt.geometryValidating ? 'Validating…' : invalid ? 'Invalid' : 'Validated'}</span>
          <button class="button small primary" type="button" data-op="opt-save-physical" ${canSave ? '' : 'disabled'}>${icon('save')} Save Physical Geometry</button>
        </div>
      ` : ''}
    `}
  </section>`;
}

function standRefAndBackupsCard(state, opt, locked) {
  const ref = opt.standReference;
  const refErr = opt.errors?.standReference;
  const activeTab = opt.backupsTab5 || 'calibration';
  const backupList = opt.backups?.[activeTab] ?? null;
  const backupErr = opt.errors?.[`backups:${activeTab}`];

  const syncPill = !ref
    ? '<span class="opt-pill neutral">Checking…</span>'
    : ref.in_sync
      ? '<span class="opt-pill ok"><span class="opt-dot ok" aria-hidden="true"></span>In Sync</span>'
      : `<span class="opt-pill warn"><span class="opt-dot warn" aria-hidden="true"></span>Out of Sync (${ref.mismatchCount} mismatch${ref.mismatchCount === 1 ? '' : 'es'})</span>`;

  return `<section class="panel opt-card">
    ${panelHead('Stand Reference & Backups', 'Standing pose pulse alignment & configuration snapshots', syncPill)}
    ${refErr ? `<p class="opt-note error" role="alert">${esc(refErr)}</p>` : ''}

    ${ref ? `<div class="opt-stand-summary">
      <span class="opt-small">Source: <code class="mono">${esc(ref.source)}</code> · Synced against <code>reference_tick + stand_trim_ticks</code></span>
    </div>
    <details class="opt-details"${opt.standRefOpen ? ' open' : ''} data-opt-details="standRefOpen">
      <summary>Compare pulses vs expected_pulses (${ref.rows.length} joints)</summary>
      <div class="opt-table-wrap">
        <table class="opt-table">
          <thead><tr><th>ID</th><th>Pulse</th><th>Expected</th><th>Delta</th></tr></thead>
          <tbody>
            ${ref.rows.map(r => `<tr class="${r.ok ? '' : 'opt-row-warn'}">
              <td class="mono"><strong>ID ${String(r.id).padStart(2, '0')}</strong></td>
              <td class="mono">${r.pulse ?? '—'}</td>
              <td class="mono">${r.expected ?? '—'}</td>
              <td class="mono">${r.delta === null ? '—' : r.delta === 0 ? '<span class="opt-emerald">0</span>' : `<strong class="opt-warn-text">${r.delta > 0 ? `+${r.delta}` : r.delta}</strong>`}</td>
            </tr>`).join('')}
          </tbody>
        </table>
      </div>
    </details>` : !ready(state) ? '<p class="opt-empty">Connect a robot or explore demo mode to check stand reference.</p>' : ''}

    <div class="opt-subhead">Backups</div>
    <div class="opt-seg-bar" role="tablist" aria-label="Backup category">
      ${[
        { id: 'calibration', label: 'Calibration' },
        { id: 'robot-geometry', label: 'Robot Geometry' },
        { id: 'arm-balance', label: 'Arm Balance' }
      ].map(t => `<button type="button" role="tab" aria-selected="${activeTab === t.id}" class="opt-seg-btn${activeTab === t.id ? ' selected' : ''}" data-op="opt-tab5-backup-cat" data-backup-cat="${t.id}">${esc(t.label)}</button>`).join('')}
    </div>
    ${backupErr ? `<p class="opt-note error">${esc(backupErr)}</p>` : ''}
    ${ready(state) ? renderBackupRows(backupList, activeTab, locked) : '<p class="opt-empty">Connect a robot to view saved backups.</p>'}
  </section>`;
}

function servoSafetyCard(state, opt, locked) {
  const data = opt.servoSafety;
  const err = opt.errors?.servoSafety;
  const loading = !!opt.loading?.servoSafety && !data;
  const joints = data?.joints || [];
  const drafts = opt.servoSafetyDrafts || {};
  const check = validateServoSafetyDrafts(joints, drafts);
  const canSave = !locked && joints.length > 0 && check.valid && check.dirtyCount > 0;

  return `<section class="panel opt-card">
    ${panelHead('Servo Safety Limits & Status', 'servo_calibration.json · Leg joints ID 01–05 & 09–13', '<span class="opt-file-tag mono">servo_calibration.json</span>')}
    ${err ? `<p class="opt-note error" role="alert">${esc(err)}</p>` : ''}
    ${(data?.warnings || []).length ? `<div class="opt-alert warn" role="status">
      <span class="opt-alert-icon">${icon('warning')}</span>
      <div class="opt-alert-body">${data.warnings.map(w => `<div>${esc(w)}</div>`).join('')}</div>
    </div>` : ''}

    ${loading ? '<p class="opt-empty">Loading servo safety limits…</p>' : !data && !ready(state) ? '<p class="opt-empty">Connect a robot or explore demo mode to configure servo safety limits.</p>' : !joints.length ? '<p class="opt-empty">No leg joint calibration entries returned.</p>' : `
      <div class="opt-table-wrap">
        <table class="opt-table opt-safety-table">
          <thead>
            <tr>
              <th>Joint</th>
              <th>Ref / Trim</th>
              <th>Offset</th>
              <th>Safe Min</th>
              <th>Safe Max</th>
              <th>Effective</th>
              <th>Status</th>
            </tr>
          </thead>
          <tbody>
            ${joints.map(j => {
              const d = drafts[j.key] || { offset_ticks: j.offset_ticks, safe_min_tick: j.safe_min_tick, safe_max_tick: j.safe_max_tick };
              const rowErr = check.errorsByKey[j.key];
              const isDirty = Boolean(check.dirtyJoints[j.key]);
              const verified = isCalibrationStatusVerified(j.calibration_status);
              const effMin = d.safe_min_tick === '' || d.safe_min_tick === null || d.safe_min_tick === undefined ? j.effective_safe_min_tick : Number(d.safe_min_tick);
              const effMax = d.safe_max_tick === '' || d.safe_max_tick === null || d.safe_max_tick === undefined ? j.effective_safe_max_tick : Number(d.safe_max_tick);
              return `<tr class="${rowErr ? 'opt-row-error' : isDirty ? 'opt-row-dirty' : ''}">
                <td>
                  <strong class="mono">ID ${String(j.id).padStart(2, '0')}</strong>
                  <div class="opt-small opt-muted">${esc(j.key)}</div>
                  ${rowErr ? `<div class="opt-inline-err">${esc(rowErr)}</div>` : ''}
                </td>
                <td class="mono opt-nowrap">
                  <span>${j.reference_tick}</span>
                  <span class="opt-muted"> / ${j.stand_trim_ticks >= 0 ? `+${j.stand_trim_ticks}` : j.stand_trim_ticks}</span>
                </td>
                <td>
                  <input class="opt-cell-input mono" type="number" min="-500" max="500" step="1" value="${d.offset_ticks ?? ''}" data-opt-safety="${esc(j.key)}" data-field="offset_ticks" ${locked ? 'disabled' : ''} aria-label="${esc(j.key)} offset ticks">
                </td>
                <td>
                  <input class="opt-cell-input mono" type="number" min="0" max="1000" step="1" value="${d.safe_min_tick ?? ''}" placeholder="${esc(j.effective_safe_min_tick)}" data-opt-safety="${esc(j.key)}" data-field="safe_min_tick" ${locked ? 'disabled' : ''} aria-label="${esc(j.key)} safe min tick">
                </td>
                <td>
                  <input class="opt-cell-input mono" type="number" min="0" max="1000" step="1" value="${d.safe_max_tick ?? ''}" placeholder="${esc(j.effective_safe_max_tick)}" data-opt-safety="${esc(j.key)}" data-field="safe_max_tick" ${locked ? 'disabled' : ''} aria-label="${esc(j.key)} safe max tick">
                </td>
                <td><span class="opt-meta-chip mono">${Number.isFinite(effMin) ? effMin : 0}–${Number.isFinite(effMax) ? effMax : 1000}</span></td>
                <td><span class="opt-pill ${verified ? 'ok' : 'warn'}">${esc(j.calibration_status)}</span></td>
              </tr>`;
            }).join('')}
          </tbody>
        </table>
      </div>

      <p class="opt-hint">Leave Safe Min / Safe Max blank for <code>null</code> (uses default effective range 0–1000). Non-empty bounds must satisfy <code>safe_min_tick &lt; reference_tick &lt; safe_max_tick</code>.</p>

      <div class="opt-save-meta">
        <input type="text" maxlength="64" placeholder="Optional tag (e.g. hip_roll_guard)" value="${esc(opt.safetySaveTag || '')}" data-opt-text="safetySaveTag" aria-label="Backup tag">
        <input type="text" maxlength="160" placeholder="Optional reason (sent in options.reason)" value="${esc(opt.safetySaveReason || '')}" data-opt-text="safetySaveReason" aria-label="Backup reason">
      </div>
      <div class="opt-card-footer">
        <span class="opt-hint">${check.dirtyCount ? `${check.dirtyCount} modified joint${check.dirtyCount === 1 ? '' : 's'} queued` : 'Edit any joint to enable saving'}</span>
        <button class="button small primary" type="button" data-op="opt-save-safety" ${canSave ? '' : 'disabled'}>${icon('save')} Save Limits</button>
      </div>
    `}
  </section>`;
}

export function optGeometrySafetyTab(state, opt) {
  const locked = !ready(state) || state.busy || opt.actionBusy;
  return `<div class="opt-col-layout opt-layout-45-55">
    <div class="opt-col">
      ${physicalGeometryCard(state, opt, locked)}
      ${standRefAndBackupsCard(state, opt, locked)}
    </div>
    <div class="opt-col">
      ${servoSafetyCard(state, opt, locked)}
    </div>
  </div>`;
}
