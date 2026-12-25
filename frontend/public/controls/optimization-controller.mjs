// Controller for the 6-tab Optimization workspace.
// Manages lazy tab loading, 300 ms debounced live validation, busy-guarded writes,
// post-save/restore refresh cascades, Rollback/Record/Confirm modals, AHRS polling,
// and non-blocking stand-up recovery progress.
import { esc, optimizationTabs } from '../ui-core.mjs';
import { createOptimizationApi, extractPiError, rowsToCsvText } from './optimization-api.mjs';
import {
  TIMING_PRESETS,
  buildSaveOptions,
  freshOptimizationState,
  isTurnCycleBlocked,
  validateServoSafetyDrafts
} from './optimization-state.mjs';
import { rollbackModalHtml } from '../components/opt-global-bar.mjs';
import { recordPoseModalHtml } from '../components/opt-ik-recovery.mjs';

export function createOptimizationController({ state, command, active, render, toast, log, openEditor, closeEditor, navigate, root }) {
  const api = createOptimizationApi(command);

  let geomValidateTimer = null;
  let armValidateTimer = null;
  let ahrsTimer = null;
  let ahrsInFlight = false;
  let recoveryTimer = null;

  const opt = () => {
    if (!state.optimization) state.optimization = freshOptimizationState();
    return state.optimization;
  };
  const isOptPage = () => state.page === 'optimization';
  const isTypingInOpt = () => {
    const el = document.activeElement;
    return !!(el && root()?.contains(el) && el.matches('input, select, textarea'));
  };

  function safeRender({ force = false } = {}) {
    if (!isOptPage()) return;
    if (!force && isTypingInOpt()) return;
    render();
  }

  function reset() {
    clearTimeout(geomValidateTimer); geomValidateTimer = null;
    clearTimeout(armValidateTimer); armValidateTimer = null;
    stopAhrsPolling();
    stopRecoveryTimer();
    state.optimization = freshOptimizationState();
  }

  function onStop() {
    stopRecoveryTimer();
    const o = opt();
    if (o.recoveryRun) {
      o.recoveryRun = null;
      safeRender({ force: true });
    }
  }

  // ---- Non-blocking stand-up recovery countdown ----
  function stopRecoveryTimer() {
    if (recoveryTimer) { clearInterval(recoveryTimer); recoveryTimer = null; }
  }
  function startRecoveryTimer(pose, frames, durationMs) {
    stopRecoveryTimer();
    const dur = Math.max(1000, Number(durationMs) || 6000);
    const startedAt = Date.now();
    opt().recoveryRun = { pose, frames, durationMs: dur, startedAt, remainingMs: dur };
    safeRender({ force: true });
    recoveryTimer = setInterval(() => {
      const o = opt();
      if (!o.recoveryRun) { stopRecoveryTimer(); return; }
      const rem = Math.max(0, o.recoveryRun.durationMs - (Date.now() - o.recoveryRun.startedAt));
      if (rem <= 0) {
        o.recoveryRun = null;
        stopRecoveryTimer();
        toast(`Stand-up (${pose}) duration elapsed.`);
        safeRender({ force: true });
        return;
      }
      o.recoveryRun.remainingMs = rem;
      if (isOptPage() && !isTypingInOpt()) render();
    }, 250);
  }

  // ---- Read-only AHRS / IMU telemetry polling (Tabs 2 & 3) ----
  function stopAhrsPolling() {
    if (ahrsTimer) { clearInterval(ahrsTimer); ahrsTimer = null; }
  }
  function syncPolling() {
    const wanted = isOptPage() && ['arm-balance', 'turn-tuning'].includes(state.optimizationTab) && active() && !document.hidden;
    if (wanted && !ahrsTimer) {
      pollAhrsOnce().catch(() => {});
      ahrsTimer = setInterval(() => {
        if (!document.hidden && isOptPage() && ['arm-balance', 'turn-tuning'].includes(state.optimizationTab) && active()) {
          pollAhrsOnce().catch(() => {});
        }
      }, 650);
    } else if (!wanted && ahrsTimer) {
      stopAhrsPolling();
    }
  }

  async function pollAhrsOnce() {
    if (ahrsInFlight || !active()) return;
    ahrsInFlight = true;
    const epoch = state.epoch;
    try {
      let ahrs = null;
      try {
        ahrs = await api.getAHRSData();
      } catch {
        // Fallback to IMU accel/gyro angles if GetAHRSData is not yet active
        if (state.imuAngles) ahrs = { roll: state.imuAngles.roll, pitch: state.imuAngles.pitch, yaw: state.imuAngles.yaw, timestamp: Date.now() };
      }
      if (epoch !== state.epoch || !ahrs) return;
      const o = opt();
      o.ahrs = ahrs;
      o.ahrsReceiving = true;
      if (Number.isFinite(ahrs.roll)) o.telemetryHistory.roll = [...o.telemetryHistory.roll, ahrs.roll].slice(-40);
      if (Number.isFinite(ahrs.pitch)) o.telemetryHistory.pitch = [...o.telemetryHistory.pitch, ahrs.pitch].slice(-40);
      if (Number.isFinite(ahrs.yaw)) o.telemetryHistory.yaw = [...o.telemetryHistory.yaw, ahrs.yaw].slice(-40);

      // Update live DOM nodes directly without clobbering user focus
      const rEl = document.getElementById('opt-live-roll');
      const pEl = document.getElementById('opt-live-pitch');
      const yEl = document.getElementById('opt-live-yaw');
      const needle = document.getElementById('opt-compass-needle');
      if (rEl && Number.isFinite(ahrs.roll)) rEl.textContent = `${ahrs.roll.toFixed(2)}°`;
      if (pEl && Number.isFinite(ahrs.pitch)) pEl.textContent = `${ahrs.pitch.toFixed(2)}°`;
      if (yEl && Number.isFinite(ahrs.yaw)) yEl.textContent = `${ahrs.yaw >= 0 ? '+' : ''}${ahrs.yaw.toFixed(2)}°`;
      if (needle && Number.isFinite(ahrs.yaw)) needle.setAttribute('transform', `rotate(${ahrs.yaw.toFixed(1)} 80 80)`);
      if (state.optimizationTab === 'arm-balance' && !isTypingInOpt() && !state.busy && !o.actionBusy) render();
    } finally {
      ahrsInFlight = false;
    }
  }

  // ---- Busy-guarded write helper ----
  async function runOptWrite(label, task, { message = 'Completed.' } = {}) {
    if (!active()) { toast('Connect a robot or explore demo mode first.'); return false; }
    const o = opt();
    if (state.busy || o.actionBusy) { toast('Robot is busy with another operation.'); return false; }
    o.actionBusy = true;
    o.busyLabel = label;
    o.bannerError = '';
    safeRender({ force: true });
    try {
      const res = await task();
      log?.(label);
      toast(`${state.demo ? 'Demo · ' : ''}${typeof message === 'function' ? message(res) : message}`);
      return true;
    } catch (error) {
      const msg = extractPiError(error);
      o.bannerError = msg;
      log?.(label, msg, true);
      toast(msg, 'error');
      return false;
    } finally {
      o.actionBusy = false;
      o.busyLabel = '';
      safeRender({ force: true });
    }
  }

  // ---- Read-only loaders ----
  async function loadKey(key, fetcher, onSuccess) {
    const o = opt();
    const epoch = state.epoch;
    o.loading[key] = true;
    delete o.errors[key];
    try {
      const data = await fetcher();
      if (epoch !== state.epoch) return null;
      onSuccess(data);
      return data;
    } catch (error) {
      if (epoch === state.epoch) o.errors[key] = extractPiError(error);
      return null;
    } finally {
      if (epoch === state.epoch) o.loading[key] = false;
    }
  }

  async function refreshConfigStatus() {
    await loadKey('configStatus', () => api.getMotionConfigStatus(), data => { opt().configStatus = data; });
  }
  async function refreshContinuousProfiles() {
    await loadKey('continuousProfiles', () => api.getContinuousProfiles(), data => { opt().continuousProfiles = data; });
  }
  async function refreshWalkSettings() {
    await loadKey('walkSettings', () => api.getWalkSettings(), data => {
      const o = opt();
      o.walkSettings = data;
      o.walkDraft = {
        com_shift_duration_s: data.com_shift_duration_s,
        lift_height_mm: data.lift_height_mm,
        step_length_mm: data.step_length_mm,
        stepAuto: data.stepAuto
      };
    });
  }
  async function refreshMovementTiming() {
    await loadKey('movementTiming', () => api.getMovementTiming(), data => { opt().movementTiming = data; });
  }
  async function refreshGeometry({ validate = true } = {}) {
    const loaded = await loadKey('geometry', () => api.getRobotGeometryConfig(), data => {
      const o = opt();
      o.geometry = data;
      o.geometryDraft = structuredClone(data);
    });
    if (loaded && validate) await runGeometryValidationNow();
  }
  async function refreshArmBalance({ validate = true } = {}) {
    const loaded = await loadKey('armBalance', () => api.getArmBalanceConfig(), data => {
      const o = opt();
      o.armBalance = data;
      o.armDraft = structuredClone(data.config);
    });
    if (loaded && validate) await runArmValidationNow();
  }
  async function refreshTurnLogs() {
    await loadKey('turnLogs', () => api.listMotionLogs('turn', 5), list => { opt().turnLogs = list; });
  }
  async function refreshMeasuredPoses() {
    await loadKey('measuredPoses', () => api.getMeasuredPoses(), data => { opt().measuredPoses = data; });
  }
  async function refreshRecoveryStatus() {
    await loadKey('recoveryStatus', () => api.getParameterizedRecoveryStatus(), data => { opt().recoveryStatus = data; });
  }
  async function refreshStandReference() {
    await loadKey('standReference', () => api.getStandReferenceStatus(), data => { opt().standReference = data; });
  }
  async function refreshServoSafety() {
    await loadKey('servoSafety', () => api.getServoSafetyConfig(), data => {
      const o = opt();
      o.servoSafety = data;
      o.servoSafetyDrafts = Object.fromEntries((data.joints || []).map(j => [j.key, {
        offset_ticks: j.offset_ticks,
        safe_min_tick: j.safe_min_tick,
        safe_max_tick: j.safe_max_tick
      }]));
    });
  }
  async function refreshBackups(category) {
    const fetcher = category === 'arm-balance' ? () => api.listArmBalanceBackups()
      : category === 'robot-geometry' ? () => api.listRobotGeometryBackups()
        : () => api.listCalibrationBackups(30);
    await loadKey(`backups:${category}`, fetcher, list => { opt().backups[category] = list; });
  }
  async function refreshMotionLogs({ keepSelection = true } = {}) {
    const o = opt();
    const list = await loadKey('logs', () => api.listMotionLogs(o.logFilter || 'all', 50), rows => { o.logs = rows; });
    if (!list) return;
    if (!keepSelection || !o.candidateFile || !list.some(r => r.filename === o.candidateFile)) {
      o.candidateFile = list[0]?.filename || '';
    }
    if (!keepSelection || (o.baselineFile && !list.some(r => r.filename === o.baselineFile))) {
      o.baselineFile = list[1]?.filename || '';
    }
    if (!o.baselineFile && list.length >= 2) o.baselineFile = list[1].filename;
    await Promise.all([
      o.baselineFile ? ensureLogData(o.baselineFile) : Promise.resolve(),
      o.candidateFile ? ensureLogData(o.candidateFile) : Promise.resolve()
    ]);
    autoSelectChartMode();
  }

  async function ensureLogData(filename, { force = false } = {}) {
    if (!filename) return;
    const o = opt();
    const epoch = state.epoch;
    const tasks = [];
    if (force || !o.summariesByFile[filename]) {
      tasks.push(api.getMotionLogSummary(filename).then(s => { if (epoch === state.epoch) o.summariesByFile[filename] = s; }).catch(() => {}));
    }
    if (force || !o.csvByFile[filename]) {
      o.loading.logCsv = true;
      tasks.push(api.getMotionLogCsv(filename, 1000).then(c => { if (epoch === state.epoch) o.csvByFile[filename] = c; }).catch(() => {}).finally(() => { if (epoch === state.epoch) o.loading.logCsv = false; }));
    }
    await Promise.all(tasks);
  }

  function autoSelectChartMode() {
    const o = opt();
    const cSum = o.candidateFile ? o.summariesByFile[o.candidateFile] : null;
    const bSum = o.baselineFile ? o.summariesByFile[o.baselineFile] : null;
    const hasTurnHistory = (Array.isArray(cSum?.history) && cSum.history.length > 0) || (Array.isArray(bSum?.history) && bSum.history.length > 0);
    const activeMeta = (o.logs || []).find(r => r.filename === (o.candidateFile || o.baselineFile));
    if (hasTurnHistory && (activeMeta?.type === 'turn' || Array.isArray(cSum?.history))) {
      o.chartMode = 'turn_history';
    }
  }

  // ---- Geometry & Arm payload builders + 300 ms debounced live validation ----
  function buildGeometryPayload({ includePhysical = false } = {}) {
    const g = opt().geometryDraft;
    if (!g) return null;
    const base = {
      weight_shift: { ...(g.weight_shift || {}) },
      gait: { ...(g.gait || {}) },
      turn: { ...(g.turn || {}) }
    };
    if (includePhysical) {
      base.legs = structuredClone(g.physical?.legs || g.config?.legs || {});
      base.feet = structuredClone(g.physical?.feet || g.config?.feet || {});
      base.hips = structuredClone(g.physical?.hips || g.config?.hips || {});
      base.mass = structuredClone(g.physical?.mass || g.config?.mass || {});
    }
    return base;
  }

  function buildArmPayload(draft = opt().armDraft) {
    if (!draft) return null;
    return {
      enabled: Boolean(draft.enabled),
      parameters: {
        base_abduction_deg: Number(draft.base_abduction_deg),
        roll_outward_deg: Number(draft.roll_outward_deg),
        roll_inward_deg: Number(draft.roll_inward_deg),
        pitch_swing_deg: Number(draft.pitch_swing_deg),
        step_ref_mm: Number(draft.step_ref_mm),
        ...(draft.roll_counter_sign !== undefined ? { roll_counter_sign: Number(draft.roll_counter_sign) } : {})
      }
    };
  }

  async function runGeometryValidationNow() {
    const payload = buildGeometryPayload({ includePhysical: Boolean(opt().physicalUnlocked) });
    if (!payload || !active()) return;
    const o = opt();
    const epoch = state.epoch;
    o.geometryValidating = true;
    try {
      const res = await api.validateRobotGeometryConfig(payload);
      if (epoch !== state.epoch) return;
      o.geometryValidation = res;
    } catch (error) {
      if (epoch === state.epoch) {
        o.geometryValidation = { valid: false, errors: [extractPiError(error)], warnings: [], derived: {} };
      }
    } finally {
      if (epoch === state.epoch) {
        o.geometryValidating = false;
        safeRender({ force: !isTypingInOpt() });
        updateGeometryValidationDom();
      }
    }
  }

  function scheduleGeometryValidation() {
    clearTimeout(geomValidateTimer);
    geomValidateTimer = setTimeout(() => { runGeometryValidationNow().catch(() => {}); }, 300);
  }

  // Update derived box & Save button live while user is typing (preserves focus)
  function updateGeometryValidationDom() {
    if (!isOptPage()) return;
    const o = opt();
    const val = o.geometryValidation;
    const locked = !active() || state.busy || o.actionBusy;
    const turnBlocked = Boolean(isTurnCycleBlocked(o.geometryDraft, val));
    const invalid = !val || !val.valid;
    const saveGait = root()?.querySelector('[data-op="opt-save-gait"]');
    if (saveGait) saveGait.disabled = locked || invalid || o.geometryValidating;
    const saveTurn = root()?.querySelector('[data-op="opt-save-turn"]');
    if (saveTurn) saveTurn.disabled = locked || invalid || turnBlocked || o.geometryValidating;
    const savePhys = root()?.querySelector('[data-op="opt-save-physical"]');
    if (savePhys) savePhys.disabled = locked || !o.physicalUnlocked || invalid || o.geometryValidating;
  }

  async function runArmValidationNow() {
    const payload = buildArmPayload();
    if (!payload || !active()) return;
    const o = opt();
    const epoch = state.epoch;
    o.armValidating = true;
    try {
      const res = await api.validateArmBalanceConfig(payload);
      if (epoch !== state.epoch) return;
      o.armValidation = res;
    } catch (error) {
      if (epoch === state.epoch) {
        o.armValidation = { valid: false, errors: [extractPiError(error)], clamped_warnings: [], worstById: {} };
      }
    } finally {
      if (epoch === state.epoch) {
        o.armValidating = false;
        safeRender({ force: !isTypingInOpt() });
      }
    }
  }

  function scheduleArmValidation() {
    clearTimeout(armValidateTimer);
    armValidateTimer = setTimeout(() => { runArmValidationNow().catch(() => {}); }, 300);
  }

  // ---- Tab data loader ----
  async function loadCurrentTab({ force = false } = {}) {
    if (!isOptPage() || !active()) return;
    const o = opt();
    if (o.epoch !== state.epoch) {
      o.epoch = state.epoch;
      force = true;
    }
    const tab = state.optimizationTab || 'walk-balance';
    const tasks = [];
    if (force || !o.configStatus) tasks.push(refreshConfigStatus());

    if (tab === 'walk-balance') {
      if (force || !o.walkSettings) tasks.push(refreshWalkSettings());
      if (force || !o.geometry) tasks.push(refreshGeometry());
      if (force || !o.movementTiming) tasks.push(refreshMovementTiming());
      if (force || !o.continuousProfiles) tasks.push(refreshContinuousProfiles());
    } else if (tab === 'arm-balance') {
      if (force || !o.armBalance) tasks.push(refreshArmBalance());
    } else if (tab === 'turn-tuning') {
      if (force || !o.geometry) tasks.push(refreshGeometry());
      if (force || !o.turnLogs) tasks.push(refreshTurnLogs());
    } else if (tab === 'ik-recovery') {
      if (force || !o.measuredPoses) tasks.push(refreshMeasuredPoses());
      if (force || !o.recoveryStatus) tasks.push(refreshRecoveryStatus());
    } else if (tab === 'geometry-safety') {
      if (force || !o.geometry) tasks.push(refreshGeometry());
      if (force || !o.standReference) tasks.push(refreshStandReference());
      if (force || !o.servoSafety) tasks.push(refreshServoSafety());
      const cat = o.backupsTab5 || 'calibration';
      if (force || o.backups[cat] === null) tasks.push(refreshBackups(cat));
    } else if (tab === 'run-logs') {
      if (force || !o.logs) tasks.push(refreshMotionLogs({ keepSelection: !force }));
    }

    if (tasks.length) {
      safeRender();
      await Promise.allSettled(tasks);
      safeRender({ force: !isTypingInOpt() });
    }
    syncPolling();
  }

  // ---- Rollback Modal ----
  async function openRollbackModal(category = null) {
    const o = opt();
    if (category) o.backupsModalTab = category;
    const cat = o.backupsModalTab || 'arm-balance';
    const locked = !active() || state.busy || o.actionBusy;
    openEditor('Rollback / Backups', rollbackModalHtml(o, locked), () => { closeEditor(); });
    await refreshBackups(cat);
    const dlg = document.getElementById('editor-dialog');
    if (dlg?.open) {
      openEditor('Rollback / Backups', rollbackModalHtml(opt(), !active() || state.busy || opt().actionBusy), () => { closeEditor(); });
    }
  }

  function promptRestoreBackup(category, name) {
    const label = category === 'arm-balance' ? 'Arm Balance' : category === 'robot-geometry' ? 'Robot Geometry' : 'Calibration';
    openEditor(`Restore ${label} Backup?`, `
      <p>Restore <strong><code class="mono">${esc(name)}</code></strong>?</p>
      <p class="opt-note info">The Raspberry Pi will automatically create a <strong>pre-restore backup</strong> of your current files before restoring this snapshot.</p>
      <div class="dialog-footer">
        <button class="button" type="button" data-close-dialog>Cancel</button>
        <button class="button primary" type="submit">Confirm Restore</button>
      </div>`, async () => {
      closeEditor();
      await runOptWrite(`Restore ${label} backup`, async () => {
        if (category === 'arm-balance') {
          await api.restoreArmBalanceBackup(name);
          await Promise.allSettled([refreshArmBalance(), refreshConfigStatus(), refreshBackups('arm-balance')]);
        } else if (category === 'robot-geometry') {
          await api.restoreRobotGeometryBackup(name);
          await Promise.allSettled([refreshGeometry(), refreshWalkSettings(), refreshConfigStatus(), refreshContinuousProfiles(), refreshBackups('robot-geometry')]);
        } else {
          await api.restoreCalibrationBackup(name);
          await Promise.allSettled([refreshServoSafety(), refreshStandReference(), refreshWalkSettings(), refreshConfigStatus(), refreshContinuousProfiles(), refreshBackups('calibration')]);
        }
      }, { message: `Restored ${name}.` });
    });
  }

  // ---- Operations handler (dispatched from app.js perform() when op starts with 'opt-') ----
  async function handleOp(op, button) {
    const o = opt();
    switch (op) {
      case 'opt-dismiss-error':
        o.bannerError = '';
        safeRender({ force: true });
        return;

      case 'opt-refresh-tab':
        await loadCurrentTab({ force: true });
        toast('Refreshed Optimization data.');
        return;

      case 'opt-rebuild-profiles':
        await runOptWrite('Rebuild Continuous Profiles', async () => {
          await api.rebuildContinuousProfiles();
          await Promise.allSettled([refreshConfigStatus(), refreshContinuousProfiles()]);
        }, { message: 'Continuous profiles rebuilt and synced.' });
        return;

      case 'opt-open-rollback':
        await openRollbackModal();
        return;

      case 'opt-rollback-tab':
        await openRollbackModal(button.dataset.backupCat);
        return;

      case 'opt-rollback-refresh':
        await refreshBackups(button.dataset.backupCat || o.backupsModalTab);
        await openRollbackModal(button.dataset.backupCat || o.backupsModalTab);
        return;

      case 'opt-restore-backup':
        promptRestoreBackup(button.dataset.backupCat, button.dataset.backupName);
        return;

      // ---- Tab 1: Walk & Balance ----
      case 'opt-ws-apply': {
        const d = o.walkDraft;
        if (!d) return;
        const payload = {
          com_shift_duration_s: Number(d.com_shift_duration_s),
          lift_height_mm: Number(d.lift_height_mm),
          step_length_mm: d.stepAuto ? null : Number(d.step_length_mm)
        };
        await runOptWrite('Apply Walk Settings', async () => {
          await api.setWalkSettings(payload);
          await Promise.allSettled([refreshWalkSettings(), refreshConfigStatus(), refreshContinuousProfiles()]);
        }, { message: 'Walk settings applied.' });
        return;
      }

      case 'opt-ws-reset':
        await runOptWrite('Reset Walk Settings', async () => {
          await api.resetWalkSettings();
          await Promise.allSettled([refreshWalkSettings(), refreshConfigStatus(), refreshContinuousProfiles()]);
        }, { message: 'Walk settings reset to defaults.' });
        return;

      case 'opt-set-timing': {
        const mode = button.dataset.timing;
        const preset = TIMING_PRESETS[mode];
        if (!preset) return;
        await runOptWrite(`Set Movement Timing (${mode})`, async () => {
          await api.setMovementTiming(preset);
          await Promise.allSettled([refreshMovementTiming(), refreshConfigStatus()]);
        }, { message: `Movement timing set to ${mode}.` });
        return;
      }

      case 'opt-save-gait': {
        const payload = buildGeometryPayload();
        if (!payload) return;
        const options = buildSaveOptions(o.gaitSaveTag, o.gaitSaveReason);
        await runOptWrite('Save Gait Config', async () => {
          await api.setRobotGeometryConfig(payload, options);
          // Immediately re-fetch GetWalkSettings() because Pi invalidates ZMP settings description
          await refreshWalkSettings();
          await Promise.allSettled([refreshGeometry({ validate: true }), refreshConfigStatus(), refreshContinuousProfiles()]);
          o.gaitSaveTag = '';
          o.gaitSaveReason = '';
        }, { message: 'Gait config saved; ZMP walk bounds refreshed.' });
        return;
      }

      case 'opt-walk-test': {
        const dir = button.dataset.dir;
        const dist = Math.max(10, Math.min(5000, Number(o.walkTestDistanceMm) || 200));
        await runOptWrite(`Walk ${dir} (${dist} mm)`, async () => {
          const res = await api.walkDirection(dir, dist);
          o.walkTestResult = {
            direction: dir,
            distance_mm: res?.distance_mm ?? dist,
            avg_speed_mm_s: res?.avg_speed_mm_s ?? null,
            yaw_error_deg: res?.yaw_error_deg ?? null,
            summaryText: res?.filename ? `Saved log: ${res.filename}` : (res?.message || '')
          };
          return res;
        }, { message: `Walk ${dir} (${dist} mm) completed.` });
        return;
      }

      // ---- Tab 2: Arm Balance ----
      case 'opt-arm-preview': {
        const payload = buildArmPayload();
        if (!payload) return;
        const sampleState = o.armSampleState || 'left_swing';
        const durationMs = Math.max(100, Math.min(10000, Math.round(Number(o.armDurationMs) || 800)));
        await runOptWrite(`Preview Arm Pose (${sampleState})`, async () => {
          o.armPreview = await api.previewArmBalancePose(payload, sampleState, durationMs);
        }, { message: `Previewed ${sampleState} (saved: false).` });
        return;
      }

      case 'opt-save-arm': {
        const draft = o.armDraft;
        const payload = buildArmPayload(draft);
        if (!payload) return;
        const unverified = o.armBalance?.unverifiedJoints || [];
        const doSave = async (allowUnverified = false) => {
          const options = buildSaveOptions(o.armSaveTag, o.armSaveReason, allowUnverified ? { allow_unverified_enable: true } : {});
          await runOptWrite('Save Arm Balance Config', async () => {
            await api.setArmBalanceConfig(payload, options);
            await Promise.allSettled([refreshArmBalance({ validate: true }), refreshConfigStatus()]);
            o.armSaveTag = '';
            o.armSaveReason = '';
          }, { message: 'Arm balance configuration saved.' });
        };
        if (draft.enabled && unverified.length > 0) {
          openEditor('Enable Arm Balance with Unverified Shoulders?', `
            <p class="opt-note warn"><strong>Warning:</strong> The following shoulder joint(s) have unverified calibration: <strong>${esc(unverified.map(j => `ID ${j.id} (${j.calibration_status})`).join(', '))}</strong>.</p>
            <p>Enabling arm balance during walking with unverified direction or reference ticks may cause unexpected arm movement. Continue and send <code>allow_unverified_enable: true</code>?</p>
            <div class="dialog-footer">
              <button class="button" type="button" data-close-dialog>Cancel</button>
              <button class="button primary" type="submit">Confirm &amp; Enable</button>
            </div>`, async () => {
            closeEditor();
            await doSave(true);
          });
          return;
        }
        await doSave(false);
        return;
      }

      // ---- Tab 3: Turn Tuning ----
      case 'opt-turn-mode': {
        const mode = button.dataset.mode;
        if (!o.geometryDraft?.turn || !['pivot', 'in_place'].includes(mode)) return;
        o.geometryDraft.turn.mode = mode;
        safeRender({ force: true });
        scheduleGeometryValidation();
        return;
      }

      case 'opt-save-turn': {
        const payload = buildGeometryPayload();
        if (!payload) return;
        const block = isTurnCycleBlocked(o.geometryDraft, o.geometryValidation);
        if (block) { toast(block, 'error'); return; }
        const options = buildSaveOptions(o.turnSaveTag, o.turnSaveReason);
        await runOptWrite('Save Turn Config', async () => {
          await api.setRobotGeometryConfig(payload, options);
          await Promise.allSettled([refreshGeometry({ validate: true }), refreshWalkSettings(), refreshConfigStatus(), refreshContinuousProfiles()]);
          o.turnSaveTag = '';
          o.turnSaveReason = '';
        }, { message: 'Turn configuration saved.' });
        return;
      }

      case 'opt-reset-ahrs':
        await runOptWrite('Reset AHRS Yaw', async () => {
          await api.resetAHRS();
          await pollAhrsOnce();
        }, { message: 'AHRS Yaw reset to 0°.' });
        return;

      case 'opt-turn-quick': {
        const angle = Number(button.dataset.angle);
        if (!Number.isFinite(angle) || angle === 0) return;
        o.turnAngleDeg = angle;
        await runTurnAngle(angle);
        return;
      }

      case 'opt-turn-run': {
        const angle = Number(o.turnAngleDeg);
        if (!Number.isFinite(angle) || angle === 0 || angle < -360 || angle > 360) {
          toast('Enter a non-zero angle from -360° to +360°.', 'error');
          return;
        }
        await runTurnAngle(angle);
        return;
      }

      case 'opt-open-log': {
        const filename = button.dataset.filename;
        if (!filename) return;
        o.logFilter = 'turn';
        o.candidateFile = filename;
        navigate('optimization', true, 'run-logs');
        await refreshMotionLogs({ keepSelection: true });
        o.candidateFile = filename;
        await ensureLogData(filename);
        autoSelectChartMode();
        safeRender({ force: true });
        return;
      }

      // ---- Tab 4: IK & Recovery ----
      case 'opt-ik-side':
        o.ikSide = button.dataset.side || 'left';
        safeRender({ force: true });
        return;

      case 'opt-ik-fill-planned': {
        o.ikSide = button.dataset.side || 'left';
        o.ikTarget = {
          x: Number(button.dataset.x) || 0,
          y: Number(button.dataset.y) || 0,
          z: Number(button.dataset.z) || -175
        };
        o.ikDraftName = button.dataset.name || '';
        toast(`Filled planned target (${o.ikSide}: [${o.ikTarget.x}, ${o.ikTarget.y}, ${o.ikTarget.z}] mm).`);
        safeRender({ force: true });
        return;
      }

      case 'opt-ik-execute': {
        const side = o.ikSide || 'left';
        const coords = [Number(o.ikTarget?.x) || 0, Number(o.ikTarget?.y) || 0, Number(o.ikTarget?.z) || -175];
        await runOptWrite(`Execute Foot Target (${side})`, async () => {
          const res = await api.executeFootTarget(side, coords, coords);
          o.ikLastResult = `Executed ${side} [${coords.join(', ')}] mm${res?.servo_ticks ? ` · ticks ${JSON.stringify(res.servo_ticks)}` : ''}`;
        }, { message: `Foot target (${side}) executed.` });
        return;
      }

      case 'opt-ik-record-open': {
        const defaultTicks = Array.isArray(state.positions) && state.positions.length >= 13
          ? JSON.stringify(Object.fromEntries((o.ikSide === 'right' ? [9, 10, 11, 12, 13] : [1, 2, 3, 4, 5])
            .filter(id => Number.isInteger(state.positions[id - 1]))
            .map(id => [String(id), state.positions[id - 1]])))
          : '';
        openEditor('Record Measured Pose', recordPoseModalHtml(o, defaultTicks), async form => {
          const name = form.elements.name.value.trim();
          const side = form.elements.side.value === 'right' ? 'right' : 'left';
          const req = [Number(form.elements.req_x.value), Number(form.elements.req_y.value), Number(form.elements.req_z.value)];
          const meas = [Number(form.elements.meas_x.value), Number(form.elements.meas_y.value), Number(form.elements.meas_z.value)];
          const tol = Number(form.elements.tolerance.value) || 2.0;
          const notes = form.elements.notes.value.trim();
          let servoTicks = undefined;
          const ticksRaw = form.elements.servo_ticks.value.trim();
          if (ticksRaw) {
            try {
              const parsed = JSON.parse(ticksRaw);
              if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) throw new Error();
              servoTicks = parsed;
            } catch {
              toast('Servo ticks must be a valid JSON object like {"9": 480}.', 'error');
              return;
            }
          }
          if (!name || [...req, ...meas].some(v => !Number.isFinite(v))) {
            toast('Fill pose name and finite X / Y / Z coordinates.', 'error');
            return;
          }
          closeEditor();
          await runOptWrite(`Record Measured Pose (${name})`, async () => {
            const payload = {
              name, side,
              requested_target_mm: req,
              measured_target_mm: meas,
              measurement_tolerance_mm: tol,
              ...(servoTicks ? { servo_ticks: servoTicks } : {}),
              ...(notes ? { notes } : {})
            };
            const res = await api.recordMeasuredPose(payload);
            const euc = res?.error_mm?.euclidean ?? res?.pose?.error_mm?.euclidean;
            if (Number.isFinite(euc)) o.ikLastResult = `Recorded "${name}" · euclidean error ${euc.toFixed(2)} mm`;
            await refreshMeasuredPoses();
          }, { message: `Recorded measured pose "${name}".` });
        });
        return;
      }

      case 'opt-test-recovery': {
        const pose = button.dataset.pose === 'back' ? 'back' : 'front';
        openEditor(`Confirm Stand-up Recovery (${pose})`, `
          <p class="opt-note warn"><strong>Place the robot flat on the ground (${pose === 'front' ? 'face down' : 'on its back'}) and stay ready to catch or support it.</strong></p>
          <p><code>TestStandUpRecovery(["${pose}", true])</code> runs asynchronously (non-blocking). You can abort at any time using the red <strong>STOP</strong> button at the top-right.</p>
          <div class="dialog-footer">
            <button class="button" type="button" data-close-dialog>Cancel</button>
            <button class="button primary" type="submit">Start Stand-up (${pose})</button>
          </div>`, async () => {
          closeEditor();
          await runOptWrite(`Test Stand-up (${pose})`, async () => {
            const res = await api.testStandUpRecovery(pose);
            const dur = Number(res?.duration_ms) || 6400;
            const frames = res?.frames ?? null;
            startRecoveryTimer(pose, frames, dur);
          }, { message: `Stand-up (${pose}) started — press STOP to abort.` });
        });
        return;
      }

      // ---- Tab 5: Geometry & Safety ----
      case 'opt-phys-unlock-prompt':
        openEditor('Unlock Physical Robot Geometry?', `
          <p class="opt-note warn"><strong>Caution:</strong> Editing physical leg, foot, hip, or mass dimensions affects inverse kinematics (IK), CoM estimation, and ZMP stability margins across every motion controller.</p>
          <p>Only edit these values if you have physically modified or re-measured the robot. Backend will automatically synchronize <code>sagittal_end_effector_offset</code> and <code>feet.length</code> on save.</p>
          <div class="dialog-footer">
            <button class="button" type="button" data-close-dialog>Keep Locked</button>
            <button class="button primary" type="submit">Unlock Editing</button>
          </div>`, () => {
          closeEditor();
          o.physicalUnlocked = true;
          safeRender({ force: true });
        });
        return;

      case 'opt-phys-lock':
        o.physicalUnlocked = false;
        if (o.geometry) o.geometryDraft = structuredClone(o.geometry);
        safeRender({ force: true });
        return;

      case 'opt-save-physical': {
        if (!o.physicalUnlocked) return;
        const payload = buildGeometryPayload({ includePhysical: true });
        if (!payload) return;
        const options = buildSaveOptions(o.physicalSaveTag, o.physicalSaveReason, { allow_physical_edit: true });
        await runOptWrite('Save Physical Geometry', async () => {
          await api.setRobotGeometryConfig(payload, options);
          await refreshWalkSettings();
          await Promise.allSettled([refreshGeometry({ validate: true }), refreshConfigStatus(), refreshContinuousProfiles()]);
          o.physicalUnlocked = false;
          o.physicalSaveTag = '';
          o.physicalSaveReason = '';
        }, { message: 'Physical geometry saved and ZMP bounds updated.' });
        return;
      }

      case 'opt-tab5-backup-cat': {
        const cat = button.dataset.backupCat || 'calibration';
        o.backupsTab5 = cat;
        safeRender({ force: true });
        await refreshBackups(cat);
        safeRender({ force: true });
        return;
      }

      case 'opt-save-safety': {
        const joints = o.servoSafety?.joints || [];
        const check = validateServoSafetyDrafts(joints, o.servoSafetyDrafts);
        if (!check.valid || check.dirtyCount === 0) {
          toast('Fix highlighted safety limit errors before saving.', 'error');
          return;
        }
        const options = buildSaveOptions(o.safetySaveTag, o.safetySaveReason);
        await runOptWrite(`Save Servo Safety Limits (${check.dirtyCount} joint${check.dirtyCount === 1 ? '' : 's'})`, async () => {
          await api.setServoSafetyLimits(check.dirtyJoints, options);
          await Promise.allSettled([refreshServoSafety(), refreshStandReference(), refreshWalkSettings(), refreshConfigStatus()]);
          o.safetySaveTag = '';
          o.safetySaveReason = '';
        }, { message: `Saved limits for ${check.dirtyCount} joint(s).` });
        return;
      }

      // ---- Tab 6: Run Logs ----
      case 'opt-log-filter': {
        o.logFilter = button.dataset.logType || 'all';
        safeRender({ force: true });
        await refreshMotionLogs({ keepSelection: false });
        safeRender({ force: true });
        return;
      }

      case 'opt-logs-refresh':
        await refreshMotionLogs({ keepSelection: true });
        toast('Motion logs refreshed.');
        safeRender({ force: true });
        return;

      case 'opt-chart-mode':
        o.chartMode = button.dataset.mode === 'turn_history' ? 'turn_history' : 'csv';
        safeRender({ force: true });
        return;

      case 'opt-turn-metric':
        o.turnChartMetric = button.dataset.metric === 'eta' ? 'eta' : 'deg';
        safeRender({ force: true });
        return;

      case 'opt-set-baseline': {
        const file = button.dataset.filename || '';
        o.baselineFile = file;
        await ensureLogData(file);
        autoSelectChartMode();
        safeRender({ force: true });
        return;
      }

      case 'opt-set-candidate': {
        const file = button.dataset.filename || '';
        o.candidateFile = file;
        await ensureLogData(file);
        autoSelectChartMode();
        safeRender({ force: true });
        return;
      }

      case 'opt-download-csv': {
        const file = button.dataset.filename;
        if (!file) return;
        try {
          let csv = o.csvByFile[file];
          if (!csv) {
            csv = await api.getMotionLogCsv(file, 5000);
            o.csvByFile[file] = csv;
          }
          const text = rowsToCsvText(csv.columns, csv.rows);
          if (!text) { toast('No CSV rows available for this run.', 'error'); return; }
          const blob = new Blob([text], { type: 'text/csv;charset=utf-8' });
          const url = URL.createObjectURL(blob);
          const a = document.createElement('a');
          a.href = url;
          a.download = file.replace(/\.summary\.json$/, '.csv').endsWith('.csv') ? file.replace(/\.summary\.json$/, '.csv') : `${file}.csv`;
          a.click();
          setTimeout(() => URL.revokeObjectURL(url), 1000);
          toast(`Downloaded ${a.download}.`);
        } catch (error) {
          toast(extractPiError(error), 'error');
        }
        return;
      }
    }
  }

  async function runTurnAngle(angle) {
    const o = opt();
    await runOptWrite(`TurnByAngle (${angle}°)`, async () => {
      const res = await api.turnByAngle(angle);
      o.turnTestResult = {
        angle_deg: res?.angle_deg ?? angle,
        turned_deg: res?.turned_deg ?? null,
        yaw_error_deg: res?.yaw_error_deg ?? null,
        measured_eta: res?.measured_eta ?? null
      };
      await Promise.allSettled([pollAhrsOnce(), refreshTurnLogs()]);
    }, { message: `TurnByAngle (${angle}°) completed.` });
  }

  // ---- Input / Change event handlers ----
  function handleInput(target) {
    if (!isOptPage()) return false;
    const o = opt();

    if (target.dataset?.optWs || target.dataset?.optWsNum) {
      const key = target.dataset.optWs || target.dataset.optWsNum;
      if (!o.walkDraft) return true;
      const v = Number(target.value);
      if (Number.isFinite(v)) {
        o.walkDraft[key] = v;
        const pairSelector = target.dataset.optWs ? `[data-opt-ws-num="${key}"]` : `[data-opt-ws="${key}"]`;
        const pair = root()?.querySelector(pairSelector);
        if (pair && document.activeElement !== pair) pair.value = String(v);
      }
      return true;
    }

    if (target.dataset?.optGeom || target.dataset?.optGeomRange) {
      const path = target.dataset.optGeom || target.dataset.optGeomRange;
      const [section, key] = path.split('.');
      if (!o.geometryDraft) return true;
      const v = Number(target.value);
      if (Number.isFinite(v)) {
        if (['legs', 'feet', 'hips', 'mass'].includes(section)) {
          if (!o.geometryDraft.physical) o.geometryDraft.physical = {};
          if (!o.geometryDraft.physical[section]) o.geometryDraft.physical[section] = {};
          o.geometryDraft.physical[section][key] = v;
        } else {
          if (!o.geometryDraft[section]) o.geometryDraft[section] = {};
          o.geometryDraft[section][key] = v;
        }
        const pairSel = target.dataset.optGeomRange ? `[data-opt-geom="${path}"]` : `[data-opt-geom-range="${path}"]`;
        const pair = root()?.querySelector(pairSel);
        if (pair && document.activeElement !== pair) pair.value = String(v);
        scheduleGeometryValidation();
      }
      return true;
    }

    if (target.dataset?.optArm || target.dataset?.optArmNum) {
      const key = target.dataset.optArm || target.dataset.optArmNum;
      if (!o.armDraft) return true;
      const v = Number(target.value);
      if (Number.isFinite(v)) {
        o.armDraft[key] = v;
        const pairSel = target.dataset.optArm ? `[data-opt-arm-num="${key}"]` : `[data-opt-arm="${key}"]`;
        const pair = root()?.querySelector(pairSel);
        if (pair && document.activeElement !== pair) pair.value = String(v);
        scheduleArmValidation();
      }
      return true;
    }

    if (target.dataset?.optIk) {
      o.ikTarget[target.dataset.optIk] = Number(target.value);
      return true;
    }

    if (target.dataset?.optNum) {
      const v = Number(target.value);
      if (Number.isFinite(v)) o[target.dataset.optNum] = v;
      return true;
    }

    if (target.dataset?.optText) {
      o[target.dataset.optText] = target.value;
      if (target.dataset.optText === 'logSearch') {
        const pos = target.selectionStart;
        render();
        const next = root()?.querySelector('[data-opt-text="logSearch"]');
        if (next) { next.focus(); try { next.setSelectionRange(pos, pos); } catch {} }
      }
      return true;
    }

    if (target.dataset?.optSafety) {
      const key = target.dataset.optSafety;
      const field = target.dataset.field;
      if (!o.servoSafetyDrafts[key]) o.servoSafetyDrafts[key] = {};
      const raw = target.value.trim();
      o.servoSafetyDrafts[key][field] = raw === '' ? null : Number(raw);
      // Update Save button state live without destroying input focus
      const check = validateServoSafetyDrafts(o.servoSafety?.joints || [], o.servoSafetyDrafts);
      const btn = root()?.querySelector('[data-op="opt-save-safety"]');
      if (btn) btn.disabled = !active() || state.busy || o.actionBusy || !check.valid || check.dirtyCount === 0;
      return true;
    }

    return false;
  }

  async function handleChange(target) {
    if (!isOptPage()) return false;
    const o = opt();

    if (target.dataset?.optWsAuto !== undefined) {
      if (o.walkDraft) {
        o.walkDraft.stepAuto = target.checked;
        if (target.checked) o.walkDraft.step_length_mm = null;
        else o.walkDraft.step_length_mm = o.walkSettings?.effective_step_length_mm ?? 45;
        safeRender({ force: true });
      }
      return true;
    }

    if (target.dataset?.optArmEnabled !== undefined) {
      if (o.armDraft) {
        o.armDraft.enabled = target.checked;
        scheduleArmValidation();
        safeRender({ force: true });
      }
      return true;
    }

    if (target.dataset?.optTurnDynamic !== undefined) {
      if (o.geometryDraft?.turn) {
        o.geometryDraft.turn.dynamic_enabled = target.checked;
        scheduleGeometryValidation();
        safeRender({ force: true });
      }
      return true;
    }

    if (target.dataset?.optSelect) {
      o[target.dataset.optSelect] = target.value;
      safeRender({ force: true });
      return true;
    }

    if (target.dataset?.optLogPick) {
      const slot = target.dataset.optLogPick;
      const file = target.value;
      if (slot === 'baseline') o.baselineFile = file;
      else o.candidateFile = file;
      if (file) await ensureLogData(file);
      autoSelectChartMode();
      safeRender({ force: true });
      return true;
    }

    if (target.dataset?.optSafety) {
      safeRender({ force: true });
      return true;
    }

    return false;
  }

  function handleToggle(target) {
    if (target.dataset?.optDetails) {
      opt()[target.dataset.optDetails] = target.open;
    }
  }

  return {
    api,
    reset,
    onStop,
    syncPolling,
    loadCurrentTab,
    handleOp,
    handleInput,
    handleChange,
    handleToggle,
    tabs: optimizationTabs
  };
}
