// Tests for the 6-tab Optimization workspace, routing, CSP compliance, validation logic,
// KPI & chart helpers, Rollback modal, Demo simulator, and Control STOP button visibility.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { navGroups, optimizationTabs, routeFromPath, pathFor, navHtml } from '../public/ui-core.mjs';
import { renderers } from '../public/views.mjs';
import { createDemo } from '../public/demo.mjs';
import { createOptimizationApi, rowsToCsvText } from '../public/controls/optimization-api.mjs';
import {
  freshOptimizationState,
  isTurnCycleBlocked,
  validateServoSafetyDrafts,
  computeRunLogKpis
} from '../public/controls/optimization-state.mjs';
import { rollbackModalHtml } from '../public/components/opt-global-bar.mjs';
import { recordPoseModalHtml } from '../public/components/opt-ik-recovery.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

test('Sidebar places Optimization under ADVANCED right after Board & Servos and Calibration, with 6 addressable tabs', () => {
  const advanced = navGroups.find(g => g.label === 'ADVANCED');
  assert.ok(advanced);
  assert.deepEqual(advanced.items.map(i => i.label), ['Board & Servos', 'Calibration', 'Optimization']);
  assert.deepEqual(optimizationTabs.map(t => t.label), [
    'Walk & Balance', 'Arm Balance', 'Turn Tuning', 'IK & Recovery', 'Geometry & Safety', 'Run Logs'
  ]);
  for (const tab of optimizationTabs) {
    assert.deepEqual(routeFromPath(tab.path), { page: 'optimization', tab: tab.id });
    assert.equal(pathFor('optimization', tab.id), tab.path);
  }
  assert.deepEqual(routeFromPath('/optimization/walk-balance'), { page: 'optimization', tab: 'walk-balance' });
  const sidebar = navHtml({ page: 'optimization', optimizationTab: 'turn-tuning' });
  assert.match(sidebar, /class="nav-link active"[^>]*data-nav="optimization"/);
});

test('all 6 Optimization tabs render cleanly offline and populated in Demo mode with zero inline styles (strict CSP)', async () => {
  const demo = createDemo();
  const api = createOptimizationApi((m, p) => demo.command(m, p));
  const opt = freshOptimizationState();

  // Offline empty render — never throws or leaves blank screen
  for (const tab of optimizationTabs) {
    const html = renderers.optimization({ page: 'optimization', optimizationTab: tab.id, demo: false, robot: null, hardware: null, catalog: [], optimization: opt });
    assert.equal(typeof html, 'string');
    assert.ok(html.includes('Profiles: Offline'));
    assert.ok(!/ style="/.test(html), `strict CSP offline tab ${tab.id}`);
  }

  // Populate via Demo RPCs
  opt.configStatus = await api.getMotionConfigStatus();
  opt.continuousProfiles = await api.getContinuousProfiles();
  opt.walkSettings = await api.getWalkSettings();
  opt.walkDraft = { ...opt.walkSettings };
  opt.movementTiming = await api.getMovementTiming();
  opt.geometry = await api.getRobotGeometryConfig();
  opt.geometryDraft = structuredClone(opt.geometry);
  opt.geometryValidation = await api.validateRobotGeometryConfig(opt.geometry.config);
  opt.armBalance = await api.getArmBalanceConfig();
  opt.armDraft = structuredClone(opt.armBalance.config);
  opt.armValidation = await api.validateArmBalanceConfig(opt.armDraft);
  opt.armPreview = await api.previewArmBalancePose(opt.armDraft, 'left_swing', 800);
  opt.ahrs = await api.getAHRSData();
  opt.turnLogs = await api.listMotionLogs('turn', 5);
  opt.measuredPoses = await api.getMeasuredPoses();
  opt.recoveryStatus = await api.getParameterizedRecoveryStatus();
  opt.standReference = await api.getStandReferenceStatus();
  opt.servoSafety = await api.getServoSafetyConfig();
  opt.servoSafetyDrafts = Object.fromEntries(opt.servoSafety.joints.map(j => [j.key, {
    offset_ticks: j.offset_ticks, safe_min_tick: j.safe_min_tick, safe_max_tick: j.safe_max_tick
  }]));
  opt.backups['arm-balance'] = await api.listArmBalanceBackups();
  opt.backups['robot-geometry'] = await api.listRobotGeometryBackups();
  opt.backups.calibration = await api.listCalibrationBackups(30);
  opt.logs = await api.listMotionLogs('all', 50);
  opt.baselineFile = opt.logs[0].filename;
  opt.candidateFile = opt.logs[1].filename;
  opt.summariesByFile[opt.baselineFile] = await api.getMotionLogSummary(opt.baselineFile);
  opt.summariesByFile[opt.candidateFile] = await api.getMotionLogSummary(opt.candidateFile);
  opt.csvByFile[opt.baselineFile] = await api.getMotionLogCsv(opt.baselineFile, 1000);
  opt.csvByFile[opt.candidateFile] = await api.getMotionLogCsv(opt.candidateFile, 1000);

  const baseState = { page: 'optimization', demo: true, robot: demo.robot, hardware: demo.hardware, catalog: [], busy: false, optimization: opt };

  // Tab 1: Walk & Balance
  const t1 = renderers.optimization({ ...baseState, optimizationTab: 'walk-balance' });
  assert.ok(t1.includes('Profiles: Out of sync'));
  assert.ok(t1.includes('Rebuild Profiles'));
  assert.ok(t1.includes('Auto (<code>null</code>)'));
  assert.ok(t1.includes('turn (pivot)'));
  assert.ok(t1.includes('Quick Walk Test'));
  assert.ok(!/ style="/.test(t1));

  // Tab 2: Arm Balance
  const t2 = renderers.optimization({ ...baseState, optimizationTab: 'arm-balance' });
  assert.ok(t2.includes('Unverified shoulder calibration detected'));
  assert.ok(t2.includes('saved: false'));
  assert.ok(t2.includes('ID 07') && t2.includes('ID 16'));
  assert.ok(t2.includes('Live Roll / Pitch Telemetry'));
  assert.ok(!/ style="/.test(t2));

  // Tab 3: Turn Tuning
  const t3 = renderers.optimization({ ...baseState, optimizationTab: 'turn-tuning' });
  assert.ok(t3.includes('Turn Parameters'));
  assert.ok(t3.includes('AHRS Yaw Monitor &amp; Test'));
  assert.ok(t3.includes('Recent Turn Calibration Runs'));
  assert.ok(!/ style="/.test(t3));

  // Tab 4: IK & Recovery (including non-blocking countdown banner)
  opt.recoveryRun = { pose: 'front', frames: 14, durationMs: 6400, startedAt: Date.now(), remainingMs: 4000 };
  const t4 = renderers.optimization({ ...baseState, optimizationTab: 'ik-recovery' });
  assert.ok(t4.includes('IK Foot Target Verification'));
  assert.ok(t4.includes('data-op="opt-ik-fill-planned"'));
  assert.ok(t4.includes('Parameterized: Active'));
  assert.ok(t4.includes('Test Stand-up Front') && t4.includes('Test Stand-up Back'));
  assert.ok(t4.includes('STOP'));
  assert.ok(!/ style="/.test(t4));

  // Tab 5: Geometry & Safety
  const t5 = renderers.optimization({ ...baseState, optimizationTab: 'geometry-safety' });
  assert.ok(t5.includes('Unlock Editing'));
  assert.ok(t5.includes('In Sync'));
  assert.ok(t5.includes('provisional_roll_sign'));
  assert.ok(t5.includes('0–1000'));
  assert.ok(t5.includes('488–512'));
  assert.ok(!/ style="/.test(t5));

  // Tab 6: Run Logs (both CSV & Turn History chart modes)
  const t6Csv = renderers.optimization({ ...baseState, optimizationTab: 'run-logs' });
  assert.ok(t6Csv.includes('Frame Telemetry (CSV)'));
  assert.ok(t6Csv.includes('sim_time_s'));
  assert.ok(t6Csv.includes('downsampled'));
  assert.ok(!/ style="/.test(t6Csv));

  const turnRun = opt.logs.find(l => l.type === 'turn');
  opt.candidateFile = turnRun.filename;
  opt.summariesByFile[turnRun.filename] = await api.getMotionLogSummary(turnRun.filename);
  opt.chartMode = 'turn_history';
  const t6Turn = renderers.optimization({ ...baseState, optimizationTab: 'run-logs' });
  assert.ok(t6Turn.includes('measured_deg vs predicted_deg'));
  assert.ok(t6Turn.includes('eta_hat'));
  assert.ok(t6Turn.includes('Measured Floor Eta'));
  assert.ok(!/ style="/.test(t6Turn));

  // Modals: Rollback & Record Measured Pose
  const rb = rollbackModalHtml(opt, false);
  assert.ok(rb.includes('pre-restore backup') && rb.includes('Arm Balance') && rb.includes('Robot Geometry') && rb.includes('Calibration'));
  assert.ok(!/ style="/.test(rb));
  const recModal = recordPoseModalHtml(opt, '{"9": 480}');
  assert.ok(recModal.includes('measured_poses.json') && recModal.includes('2.0'));
  assert.ok(!/ style="/.test(recModal));
});

test('validation helpers enforce Turn cycle > tolerance, Servo safety safe_min < ref < safe_max, and CSV export', () => {
  assert.ok(isTurnCycleBlocked({ turn: { tolerance_deg: 3.0 } }, { derived: { turn_cycle_deg: 2.5, tolerance_deg: 3.0 } }));
  assert.equal(isTurnCycleBlocked({ turn: { tolerance_deg: 3.0 } }, { derived: { turn_cycle_deg: 12.0, tolerance_deg: 3.0 } }), '');

  const joints = [
    { id: 2, key: 'left_ankle_pitch', reference_tick: 388, offset_ticks: 0, safe_min_tick: null, safe_max_tick: null },
    { id: 5, key: 'left_hip_roll', reference_tick: 500, offset_ticks: 0, safe_min_tick: 488, safe_max_tick: 512 }
  ];
  const bad = validateServoSafetyDrafts(joints, {
    left_ankle_pitch: { offset_ticks: 0, safe_min_tick: 400, safe_max_tick: 600 }, // 400 >= ref 388!
    left_hip_roll: { offset_ticks: 0, safe_min_tick: 488, safe_max_tick: 512 }
  });
  assert.equal(bad.valid, false);
  assert.ok(bad.errorsByKey.left_ankle_pitch);

  const good = validateServoSafetyDrafts(joints, {
    left_ankle_pitch: { offset_ticks: 3, safe_min_tick: 200, safe_max_tick: 600 },
    left_hip_roll: { offset_ticks: 0, safe_min_tick: 488, safe_max_tick: 512 }
  });
  assert.equal(good.valid, true);
  assert.equal(good.dirtyCount, 1);
  assert.deepEqual(Object.keys(good.dirtyJoints), ['left_ankle_pitch']);

  const kpis = computeRunLogKpis(
    { type: 'walk', avg_speed_mm_s: 68.0, max_tick_delta: 26, frames: 240, yaw_error_deg: -1.5 },
    { type: 'walk', avg_speed_mm_s: 75.5, max_tick_delta: 20, frames: 220, yaw_error_deg: -0.5 },
    null, null
  );
  assert.equal(kpis.cards[0].delta.text, '+7.5 mm/s');
  assert.equal(kpis.cards[1].delta.tone, 'good');

  const csv = rowsToCsvText(['sim_time_s', 'max_delta_ticks'], [{ sim_time_s: 0.0, max_delta_ticks: 12 }, { sim_time_s: 0.02, max_delta_ticks: 18 }]);
  assert.equal(csv, 'sim_time_s,max_delta_ticks\n0,12\n0.02,18');
});

test('Demo mode end-to-end Rebuild Profiles and Arm Balance safety guard work locally without network', async () => {
  const originalFetch = globalThis.fetch;
  globalThis.fetch = () => { throw new Error('Demo must never touch network'); };
  try {
    const demo = createDemo();
    assert.equal((await demo.command('GetMotionConfigStatus')).continuous_profiles_stale, true);
    await demo.command('PrepareContinuousMovement');
    assert.equal((await demo.command('GetMotionConfigStatus')).continuous_profiles_stale, false);
    // Unverified shoulders refuse enabled:true without allow_unverified_enable
    await assert.rejects(() => demo.command('SetArmBalanceConfig', [{ enabled: true }, {}]), /allow_unverified_enable/);
    const saved = await demo.command('SetArmBalanceConfig', [{ enabled: true }, { allow_unverified_enable: true, tag: 'test' }]);
    assert.equal(saved.saved, true);
    assert.equal((await demo.command('GetMotionConfigStatus')).continuous_profiles_stale, true);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test('top-right red STOP button is no longer hidden on the Control page', async () => {
  const appSource = await fs.readFile(path.join(__dirname, '../public/app.js'), 'utf8');
  assert.ok(!appSource.includes("$('#stop-button').hidden = state.page === 'control'"), 'STOP button must stay visible on Control');
  assert.ok(appSource.includes("$('#stop-button').hidden = false"), 'STOP button explicitly kept visible');
});

test('every frontend ES module reachable from app.js and every Optimization route/asset is whitelisted in routes.cjs', async () => {
  const pub = path.resolve(__dirname, '../public');
  const routesSrc = await fs.readFile(path.resolve(__dirname, '../../backend/src/http/routes.cjs'), 'utf8');
  const pending = ['/app.js'];
  const visited = new Set();
  while (pending.length) {
    const rel = pending.pop();
    if (visited.has(rel)) continue;
    visited.add(rel);
    const full = path.join(pub, rel.slice(1));
    const src = await fs.readFile(full, 'utf8');
    assert.ok(routesSrc.includes(rel.slice(1)), `${rel} must be registered in backend/src/http/routes.cjs`);
    for (const match of src.matchAll(/(?:from|import)\s*['"]([^'"]+)['"]/g)) {
      if (!match[1].startsWith('.')) continue;
      const next = path.posix.normalize(path.posix.join(path.posix.dirname(rel), match[1]));
      pending.push(next);
    }
  }
  assert.ok(visited.has('/pages/optimization.mjs'));
  assert.ok(visited.has('/controls/optimization-controller.mjs'));
  assert.ok(visited.has('/demo-optimization.mjs'));
  for (const asset of ['/optimization', '/optimization/arm-balance', '/optimization/turn-tuning', '/optimization/ik-recovery', '/optimization/geometry-safety', '/optimization/run-logs', '/optimization.css']) {
    assert.ok(routesSrc.includes(`"${asset}"`), `${asset} must be in routes.cjs assets`);
  }
});
