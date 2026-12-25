// Realistic in-browser demo simulator for all 38 Optimization RPC methods.
// Mutates local demo state only — zero network traffic.

const DEMO_SHOULDERS = {
  left_shoulder_outer: { servo_id: 7, reference_tick: 800, servo_direction: 1, safe_min_tick: 150, safe_max_tick: 850, calibration_status: 'inferred_from_d6a_verify_on_robot' },
  left_shoulder_inner: { servo_id: 8, reference_tick: 725, servo_direction: 1, safe_min_tick: 180, safe_max_tick: 840, calibration_status: 'verified' },
  right_shoulder_outer: { servo_id: 15, reference_tick: 200, servo_direction: -1, safe_min_tick: 150, safe_max_tick: 850, calibration_status: 'inferred_from_d6a_verify_on_robot' },
  right_shoulder_inner: { servo_id: 16, reference_tick: 275, servo_direction: -1, safe_min_tick: 160, safe_max_tick: 820, calibration_status: 'verified' }
};

function makeCsvRows(seed, totalRows = 1200, returnedRows = 1000, durationS = 4.2, speedFactor = 1.0) {
  const columns = ['sim_time_s', 'max_delta_ticks', 'compute_ms', 'send_ms', 'period_ms',
    'tick_1', 'tick_2', 'tick_3', 'tick_4', 'tick_5', 'tick_7', 'tick_8', 'tick_9', 'tick_10', 'tick_11', 'tick_12', 'tick_13', 'tick_15', 'tick_16'];
  const count = Math.min(returnedRows, 180);
  const rows = [];
  for (let i = 0; i < count; i += 1) {
    const t = (i / Math.max(1, count - 1)) * durationS;
    const phase = t * 4.5 + seed;
    const delta = Math.round(Math.abs(Math.sin(phase) * 18 + Math.cos(phase * 2.1) * 5) * speedFactor + 3);
    rows.push({
      sim_time_s: Number(t.toFixed(3)),
      max_delta_ticks: delta,
      compute_ms: Number((1.4 + Math.abs(Math.sin(phase * 1.3)) * 0.9).toFixed(2)),
      send_ms: Number((2.2 + Math.abs(Math.cos(phase)) * 0.8).toFixed(2)),
      period_ms: Number((20.0 + Math.sin(phase * 0.7) * 0.6).toFixed(2)),
      tick_1: Math.round(500 + Math.sin(phase) * 28),
      tick_2: Math.round(388 + Math.cos(phase) * 36),
      tick_3: Math.round(500 + Math.sin(phase + 0.5) * 42),
      tick_4: Math.round(594 - Math.cos(phase) * 32),
      tick_5: Math.round(500 - Math.sin(phase) * 22),
      tick_7: Math.round(800 - Math.sin(phase) * 24),
      tick_8: Math.round(725 + Math.cos(phase) * 18),
      tick_9: Math.round(500 - Math.sin(phase) * 28),
      tick_10: Math.round(612 - Math.cos(phase) * 36),
      tick_11: Math.round(500 - Math.sin(phase + 0.5) * 42),
      tick_12: Math.round(406 + Math.cos(phase) * 32),
      tick_13: Math.round(500 + Math.sin(phase) * 22),
      tick_15: Math.round(200 + Math.sin(phase) * 24),
      tick_16: Math.round(275 - Math.cos(phase) * 18)
    });
  }
  return { columns, rows, total_rows: totalRows, returned_rows: count, downsampled: totalRows > count };
}

export function createDemoOptimization() {
  let stale = true;
  let hashCounter = 1;
  let sha256 = 'a7c49f12e8b031d6f29a4b88c1e35d07';
  const bumpHash = () => {
    hashCounter += 1;
    sha256 = `a7c49f12${String(hashCounter).padStart(4, '0')}31d6f29a4b88c1e35d07`;
  };

  let walkSettings = {
    com_shift_duration_s: 0.42,
    lift_height_mm: 20.0,
    step_length_mm: null
  };

  let geometry = {
    weight_shift: {
      stability_margin_mm: 8.5,
      single_support_crouch_mm: 14.0,
      min_foot_clearance_mm: 7.0
    },
    gait: {
      zmp_ratio_limit: 0.84,
      min_knee_deg: 14.0,
      max_step_length_mm: 62.0,
      min_swing_duration_s: 0.28
    },
    turn: {
      mode: 'pivot',
      dynamic_enabled: true,
      eta: 0.74,
      adapt_alpha: 0.28,
      start_step_ratio: 0.50,
      swing_duration_s: 0.34,
      pull_duration_s: 0.24,
      settle_duration_s: 0.14,
      tolerance_deg: 3.0
    },
    legs: {
      thigh_length_mm: 78.0,
      shin_length_mm: 76.0,
      ankle_height_mm: 32.0,
      sagittal_end_effector_offset: 12.0
    },
    feet: {
      length: 104.0,
      width: 64.0,
      sole_offset_mm: 8.0
    },
    hips: {
      hip_spacing_mm: 74.0,
      hip_height_mm: 186.0
    },
    mass: {
      total_kg: 1.82,
      com_offset_z_mm: 168.0
    }
  };

  let armBalance = {
    enabled: false,
    base_abduction_deg: 12.0,
    roll_outward_deg: 18.0,
    roll_inward_deg: 6.0,
    pitch_swing_deg: 16.0,
    step_ref_mm: 45.0
  };

  let ahrsYawOffset = 0;

  let measuredPoses = {
    poses: [
      {
        name: 'left_neutral_stand',
        side: 'left',
        requested_target_mm: [0, 0, -175],
        measured_target_mm: [0.6, -0.4, -174.2],
        servo_ticks: { 1: 500, 2: 388, 3: 500, 4: 594, 5: 500 },
        measurement_tolerance_mm: 2.0,
        error_mm: { dx: 0.6, dy: -0.4, dz: 0.8, euclidean: 1.08 },
        notes: 'Flat table baseline'
      },
      {
        name: 'right_step_forward',
        side: 'right',
        requested_target_mm: [35, 0, -160],
        measured_target_mm: [33.8, 0.9, -159.1],
        servo_ticks: { 9: 500, 10: 628, 11: 545, 12: 372, 13: 500 },
        measurement_tolerance_mm: 2.0,
        error_mm: { dx: -1.2, dy: 0.9, dz: 0.9, euclidean: 1.75 },
        notes: 'Swing apex check'
      }
    ],
    planned_measurements: [
      { name: 'left_swing_apex', side: 'left', target_mm: [30, 0, -155] },
      { name: 'right_lateral_shift', side: 'right', target_mm: [0, -25, -170] },
      { name: 'left_back_reach', side: 'left', target_mm: [-25, 0, -165] }
    ]
  };

  let servoSafety = {
    warnings: ['ID 13 (right_hip_roll) has calibration_status "provisional_roll_sign" — verify roll direction on robot.'],
    joints: {
      left_ankle_roll: { servo_id: 1, reference_tick: 500, stand_trim_ticks: 0, offset_ticks: 0, safe_min_tick: 320, safe_max_tick: 680, effective_safe_min_tick: 320, effective_safe_max_tick: 680, calibration_status: 'verified' },
      left_ankle_pitch: { servo_id: 2, reference_tick: 388, stand_trim_ticks: 4, offset_ticks: 2, safe_min_tick: null, safe_max_tick: null, effective_safe_min_tick: 0, effective_safe_max_tick: 1000, calibration_status: 'reference_verified' },
      left_knee: { servo_id: 3, reference_tick: 500, stand_trim_ticks: 0, offset_ticks: 0, safe_min_tick: null, safe_max_tick: null, effective_safe_min_tick: 0, effective_safe_max_tick: 1000, calibration_status: 'direction_verified' },
      left_hip_pitch: { servo_id: 4, reference_tick: 594, stand_trim_ticks: -6, offset_ticks: 0, safe_min_tick: null, safe_max_tick: null, effective_safe_min_tick: 0, effective_safe_max_tick: 1000, calibration_status: 'verified' },
      left_hip_roll: { servo_id: 5, reference_tick: 500, stand_trim_ticks: 0, offset_ticks: 0, safe_min_tick: 488, safe_max_tick: 512, effective_safe_min_tick: 488, effective_safe_max_tick: 512, calibration_status: 'verified' },
      right_ankle_roll: { servo_id: 9, reference_tick: 500, stand_trim_ticks: 0, offset_ticks: 0, safe_min_tick: 320, safe_max_tick: 680, effective_safe_min_tick: 320, effective_safe_max_tick: 680, calibration_status: 'verified' },
      right_ankle_pitch: { servo_id: 10, reference_tick: 612, stand_trim_ticks: -4, offset_ticks: -2, safe_min_tick: null, safe_max_tick: null, effective_safe_min_tick: 0, effective_safe_max_tick: 1000, calibration_status: 'reference_verified' },
      right_knee: { servo_id: 11, reference_tick: 500, stand_trim_ticks: 0, offset_ticks: 0, safe_min_tick: null, safe_max_tick: null, effective_safe_min_tick: 0, effective_safe_max_tick: 1000, calibration_status: 'direction_verified' },
      right_hip_pitch: { servo_id: 12, reference_tick: 406, stand_trim_ticks: 6, offset_ticks: 0, safe_min_tick: null, safe_max_tick: null, effective_safe_min_tick: 0, effective_safe_max_tick: 1000, calibration_status: 'verified' },
      right_hip_roll: { servo_id: 13, reference_tick: 500, stand_trim_ticks: 0, offset_ticks: 0, safe_min_tick: 488, safe_max_tick: 512, effective_safe_min_tick: 488, effective_safe_max_tick: 512, calibration_status: 'provisional_roll_sign' }
    }
  };

  let standSynced = true;

  const backups = {
    arm: [
      { backup_name: 'arm_balance_20261224_180000_baseline.json', created_at: '2026-12-24 18:00:00', tag: 'baseline', reason: 'Factory safe arm swing', files: ['arm_balance.json'], snapshot: structuredClone(armBalance) }
    ],
    geometry: [
      { backup_name: 'robot_geometry_20261224_173000_lab_floor.json', created_at: '2026-12-24 17:30:00', tag: 'lab_floor', reason: 'Tile floor gait baseline', files: ['robot_geometry.json'], snapshot: structuredClone(geometry) }
    ],
    calibration: [
      { backup_name: 'calibration_20261224_160000_verified_legs', created_at: '2026-12-24 16:00:00', tag: 'verified_legs', reason: 'After stand pitch calibration', files: ['servo_calibration.json', 'stand_reference.json'], snapshot: structuredClone(servoSafety) }
    ]
  };

  const logs = [
    {
      filename: 'walk_forward_20261225_134012.summary.json',
      type: 'walk', direction: 'forward', dry_run: false,
      avg_speed_mm_s: 68.4, max_tick_delta: 26, frames: 240, yaw_error_deg: -1.2, exit_code: 0,
      modified_at: '2026-12-25 13:40:12', seed: 1.2, speedFactor: 1.05
    },
    {
      filename: 'walk_forward_20261225_140530.summary.json',
      type: 'walk', direction: 'forward', dry_run: false,
      avg_speed_mm_s: 74.9, max_tick_delta: 21, frames: 216, yaw_error_deg: -0.6, exit_code: 0,
      modified_at: '2026-12-25 14:05:30', seed: 2.1, speedFactor: 0.88
    },
    {
      filename: 'continuous_forward_20261225_141005.summary.json',
      type: 'continuous', direction: 'forward', dry_run: false,
      avg_speed_mm_s: 82.1, max_tick_delta: 19, frames: 320, yaw_error_deg: 0.8, exit_code: 0,
      modified_at: '2026-12-25 14:10:05', seed: 3.4, speedFactor: 0.82
    },
    {
      filename: 'turn_pivot_pos90_20261225_135210.summary.json',
      type: 'turn', direction: 'pivot', dry_run: false,
      angle_deg: 90.0, turned_deg: 86.4, yaw_error_deg: -3.6, measured_eta: 0.71, max_tick_delta: 28, frames: 185, exit_code: 0,
      modified_at: '2026-12-25 13:52:10', seed: 4.1, speedFactor: 1.08,
      history: [
        { cycle: 1, predicted_deg: 18.0, measured_deg: 14.2, eta_hat: 0.70, turned_deg: 14.2 },
        { cycle: 2, predicted_deg: 18.0, measured_deg: 16.5, eta_hat: 0.71, turned_deg: 30.7 },
        { cycle: 3, predicted_deg: 18.0, measured_deg: 18.1, eta_hat: 0.71, turned_deg: 48.8 },
        { cycle: 4, predicted_deg: 18.0, measured_deg: 18.7, eta_hat: 0.72, turned_deg: 67.5 },
        { cycle: 5, predicted_deg: 18.0, measured_deg: 18.9, eta_hat: 0.71, turned_deg: 86.4 }
      ]
    },
    {
      filename: 'turn_pivot_pos90_20261225_141240.summary.json',
      type: 'turn', direction: 'pivot', dry_run: false,
      angle_deg: 90.0, turned_deg: 89.2, yaw_error_deg: -0.8, measured_eta: 0.75, max_tick_delta: 22, frames: 174, exit_code: 0,
      modified_at: '2026-12-25 14:12:40', seed: 5.0, speedFactor: 0.90,
      history: [
        { cycle: 1, predicted_deg: 18.0, measured_deg: 16.8, eta_hat: 0.73, turned_deg: 16.8 },
        { cycle: 2, predicted_deg: 18.0, measured_deg: 17.9, eta_hat: 0.74, turned_deg: 34.7 },
        { cycle: 3, predicted_deg: 18.0, measured_deg: 18.2, eta_hat: 0.75, turned_deg: 52.9 },
        { cycle: 4, predicted_deg: 18.0, measured_deg: 18.3, eta_hat: 0.75, turned_deg: 71.2 },
        { cycle: 5, predicted_deg: 18.0, measured_deg: 18.0, eta_hat: 0.75, turned_deg: 89.2 }
      ]
    },
    {
      filename: 'turn_in_place_neg45_dry_20261225_131500.summary.json',
      type: 'turn', direction: 'in_place', dry_run: true,
      angle_deg: -45.0, turned_deg: -43.9, yaw_error_deg: 1.1, measured_eta: 0.68, max_tick_delta: 19, frames: 96, exit_code: 0,
      modified_at: '2026-12-25 13:15:00', seed: 6.2, speedFactor: 0.85,
      history: [
        { cycle: 1, predicted_deg: -15.0, measured_deg: -14.1, eta_hat: 0.67, turned_deg: -14.1 },
        { cycle: 2, predicted_deg: -15.0, measured_deg: -14.8, eta_hat: 0.68, turned_deg: -28.9 },
        { cycle: 3, predicted_deg: -15.0, measured_deg: -15.0, eta_hat: 0.68, turned_deg: -43.9 }
      ]
    }
  ];

  function computeGeomValidation(draft) {
    const g = draft || geometry;
    const errors = [];
    const warnings = [];
    const zmp = Number(g.gait?.zmp_ratio_limit ?? 0.84);
    const maxStep = Number(g.gait?.max_step_length_mm ?? 62);
    const minSwing = Number(g.gait?.min_swing_duration_s ?? 0.28);
    const margin = Number(g.weight_shift?.stability_margin_mm ?? 8.5);
    const crouch = Number(g.weight_shift?.single_support_crouch_mm ?? 14);
    const eta = Number(g.turn?.eta ?? 0.74);
    const tol = Number(g.turn?.tolerance_deg ?? 3.0);
    if (zmp <= 0.2 || zmp > 1.0) errors.push('zmp_ratio_limit must be within (0.2, 1.0].');
    if (maxStep < 10 || maxStep > 120) errors.push('max_step_length_mm must be between 10 and 120 mm.');
    if (minSwing < 0.1 || minSwing > 2.0) errors.push('min_swing_duration_s must be between 0.1 and 2.0 s.');
    if (margin < 0 || margin > 35) errors.push('stability_margin_mm must be between 0 and 35 mm.');
    if (eta <= 0.1 || eta > 1.5) errors.push('turn.eta must be between 0.1 and 1.5.');
    const comHeight = Number(((g.mass?.com_offset_z_mm ?? 168) - crouch * 0.65).toFixed(1));
    const minShift = Number(Math.max(0.18, 0.24 + margin * 0.012).toFixed(3));
    const shiftAmount = Number((37 - margin * 0.5).toFixed(1));
    const maxSpeed = Number((maxStep / (minShift + minSwing)).toFixed(1));
    const turnCycle = Number(((g.turn?.mode === 'in_place' ? 16 : 22) * eta * (g.turn?.start_step_ratio ?? 0.5) * 2).toFixed(2));
    if (turnCycle <= tol) errors.push(`turn_cycle_deg (${turnCycle}°) must exceed tolerance_deg (${tol}°).`);
    return {
      valid: errors.length === 0,
      errors,
      warnings,
      derived: {
        com_height_mm: comHeight,
        min_shift_s: minShift,
        max_speed_mm_s: maxSpeed,
        shift_amount_mm: shiftAmount,
        turn_cycle_deg: turnCycle,
        tolerance_deg: tol
      }
    };
  }

  function computeArmValidation(draft) {
    const p = draft?.parameters && typeof draft.parameters === 'object' ? draft.parameters : (draft || armBalance);
    const base = Number(p.base_abduction_deg ?? armBalance.base_abduction_deg);
    const out = Number(p.roll_outward_deg ?? armBalance.roll_outward_deg);
    const inn = Number(p.roll_inward_deg ?? armBalance.roll_inward_deg);
    const pitch = Number(p.pitch_swing_deg ?? armBalance.pitch_swing_deg);
    const tpd = 4.167;
    const worst = {
      7: { min_tick: Math.round(800 - (base + out) * tpd), max_tick: Math.round(800 + inn * tpd) },
      8: { min_tick: Math.round(725 - pitch * tpd), max_tick: Math.round(725 + pitch * tpd) },
      15: { min_tick: Math.round(200 - inn * tpd), max_tick: Math.round(200 + (base + out) * tpd) },
      16: { min_tick: Math.round(275 - pitch * tpd), max_tick: Math.round(275 + pitch * tpd) }
    };
    const clamped_warnings = [];
    for (const [key, meta] of Object.entries(DEMO_SHOULDERS)) {
      const w = worst[meta.servo_id];
      w.clamped = w.min_tick < meta.safe_min_tick || w.max_tick > meta.safe_max_tick;
      if (w.clamped) {
        clamped_warnings.push(`ID ${meta.servo_id} (${key}) exceeds safe window ${meta.safe_min_tick}–${meta.safe_max_tick}`);
      }
    }
    return { valid: true, errors: [], clamped_warnings, preview: { worst_case_ticks: worst }, worst_case_ticks: worst };
  }

  function walkBounds() {
    const v = computeGeomValidation(geometry).derived;
    return {
      com_shift_duration_s: { min: v.min_shift_s, max: 1.2, step: 0.01 },
      lift_height_mm: { min: Math.max(5, geometry.weight_shift.min_foot_clearance_mm), max: 40, step: 0.5 },
      step_length_mm: { min: 15, max: geometry.gait.max_step_length_mm, step: 1 }
    };
  }

  function profilesTable() {
    const v = computeGeomValidation(geometry).derived;
    const stepMax = walkSettings.step_length_mm ?? geometry.gait.max_step_length_mm;
    const tShift = walkSettings.com_shift_duration_s;
    const tSwing = geometry.gait.min_swing_duration_s;
    const lift = walkSettings.lift_height_mm;
    const turnCycle = v.turn_cycle_deg;
    const turnTotal = geometry.turn.swing_duration_s + geometry.turn.pull_duration_s + geometry.turn.settle_duration_s + tShift * 0.5;
    return [
      { kind: 'walk', direction: 'forward', step_max_mm: stepMax, t_shift_s: tShift, t_swing_s: tSwing, lift_mm: lift, overlap: 0.12, max_speed_mm_s: Number((stepMax / (tShift + tSwing)).toFixed(1)) },
      { kind: 'walk', direction: 'backward', step_max_mm: Number((stepMax * 0.82).toFixed(1)), t_shift_s: tShift, t_swing_s: tSwing, lift_mm: lift, overlap: 0.10, max_speed_mm_s: Number((stepMax * 0.82 / (tShift + tSwing)).toFixed(1)) },
      { kind: 'walk', direction: 'left', step_max_mm: Number((stepMax * 0.65).toFixed(1)), t_shift_s: Number((tShift * 1.05).toFixed(2)), t_swing_s: tSwing, lift_mm: Number((lift * 0.9).toFixed(1)), overlap: 0.08, max_speed_mm_s: Number((stepMax * 0.65 / (tShift * 1.05 + tSwing)).toFixed(1)) },
      { kind: 'walk', direction: 'right', step_max_mm: Number((stepMax * 0.65).toFixed(1)), t_shift_s: Number((tShift * 1.05).toFixed(2)), t_swing_s: tSwing, lift_mm: Number((lift * 0.9).toFixed(1)), overlap: 0.08, max_speed_mm_s: Number((stepMax * 0.65 / (tShift * 1.05 + tSwing)).toFixed(1)) },
      { kind: 'turn', direction: 'turn', mode: geometry.turn.mode, cycle_deg: turnCycle, t_shift_s: Number((tShift * 0.5).toFixed(2)), t_swing_s: geometry.turn.swing_duration_s, t_pull_s: geometry.turn.pull_duration_s, t_dwell_s: geometry.turn.settle_duration_s, max_deg_s: Number((turnCycle / Math.max(0.2, turnTotal)).toFixed(1)) }
    ];
  }

  return {
    handles(method) {
      return [
        'GetMotionConfigStatus', 'GetContinuousProfiles', 'PrepareContinuousMovement',
        'GetWalkSettings', 'SetWalkSettings', 'ResetWalkSettings',
        'WalkForward', 'WalkBackward', 'WalkLeft', 'WalkRight',
        'GetRobotGeometryConfig', 'ValidateRobotGeometryConfig', 'SetRobotGeometryConfig',
        'ListRobotGeometryBackups', 'RestoreRobotGeometryBackup',
        'GetArmBalanceConfig', 'ValidateArmBalanceConfig', 'PreviewArmBalancePose', 'SetArmBalanceConfig',
        'ListArmBalanceBackups', 'RestoreArmBalanceBackup',
        'GetAHRSData', 'ResetAHRS', 'TurnByAngle',
        'GetMeasuredPoses', 'RecordMeasuredPose', 'LeftFootTarget', 'RightFootTarget', 'ExecuteFootTargets',
        'GetParameterizedRecoveryStatus', 'TestStandUpRecovery',
        'GetStandReferenceStatus', 'GetServoSafetyConfig', 'SetServoSafetyLimits',
        'ListCalibrationBackups', 'RestoreCalibrationBackup',
        'ListMotionLogs', 'GetMotionLogSummary', 'GetMotionLogCsv'
      ].includes(method);
    },

    command(method, params = []) {
      switch (method) {
        case 'GetMotionConfigStatus':
          return { continuous_profiles_stale: stale, sha256_inputs: sha256, updated_at: new Date().toISOString() };
        case 'GetContinuousProfiles':
          return { exists: true, stale, sha256_inputs: sha256, table: profilesTable() };
        case 'PrepareContinuousMovement':
          stale = false;
          return { prepared: true, rebuilt: true, sha256_inputs: sha256, continuous_profiles_stale: false };
        case 'GetWalkSettings':
          return {
            values: { ...walkSettings },
            effective_step_length_mm: walkSettings.step_length_mm ?? geometry.gait.max_step_length_mm,
            bounds: walkBounds()
          };
        case 'SetWalkSettings': {
          const s = params[0] && typeof params[0] === 'object' ? params[0]
            : { com_shift_duration_s: params[0], lift_height_mm: params[1], step_length_mm: params[2] };
          walkSettings = {
            com_shift_duration_s: Number(s.com_shift_duration_s ?? walkSettings.com_shift_duration_s),
            lift_height_mm: Number(s.lift_height_mm ?? walkSettings.lift_height_mm),
            step_length_mm: s.step_length_mm === null ? null : Number(s.step_length_mm)
          };
          stale = true;
          bumpHash();
          return { saved: true, values: { ...walkSettings } };
        }
        case 'ResetWalkSettings':
          walkSettings = { com_shift_duration_s: 0.42, lift_height_mm: 20.0, step_length_mm: null };
          stale = true;
          bumpHash();
          return { reset: true, values: { ...walkSettings } };
        case 'WalkForward':
        case 'WalkBackward':
        case 'WalkLeft':
        case 'WalkRight': {
          const dir = method.replace('Walk', '').toLowerCase();
          const dist = Number(params[0]) || 200;
          const speed = Number((66 + Math.random() * 10).toFixed(1));
          const stamp = new Date().toISOString().replace(/[-:T]/g, '').slice(0, 14);
          const filename = `walk_${dir}_${stamp}.summary.json`;
          const run = {
            filename, type: 'walk', direction: dir, dry_run: false,
            distance_mm: dist, avg_speed_mm_s: speed, max_tick_delta: 20, frames: Math.max(40, Math.round(dist * 0.9)),
            yaw_error_deg: Number(((Math.random() - 0.5) * 1.8).toFixed(2)), exit_code: 0,
            modified_at: new Date().toISOString().slice(0, 19).replace('T', ' '), seed: logs.length + 1.5, speedFactor: 0.92
          };
          logs.unshift(run);
          return { completed: true, direction: dir, distance_mm: dist, avg_speed_mm_s: speed, yaw_error_deg: run.yaw_error_deg, exit_code: 0, filename };
        }
        case 'GetRobotGeometryConfig':
          return structuredClone(geometry);
        case 'ValidateRobotGeometryConfig':
          return computeGeomValidation(params[0]);
        case 'SetRobotGeometryConfig': {
          const next = params[0] || {};
          const opts = params[1] || {};
          const check = computeGeomValidation(next);
          if (!check.valid) throw Object.assign(new Error(check.errors.join('; ')), { code: 'ROBOT_REJECTED', details: { reason: check.errors.join('; ') } });
          backups.geometry.unshift({
            backup_name: `robot_geometry_${Date.now()}_${(opts.tag || 'save').replace(/[^a-zA-Z0-9_-]/g, '')}.json`,
            created_at: new Date().toISOString().slice(0, 19).replace('T', ' '),
            tag: opts.tag || '', reason: opts.reason || 'Manual save', files: ['robot_geometry.json'], snapshot: structuredClone(geometry)
          });
          geometry = structuredClone({
            ...geometry,
            ...next,
            weight_shift: { ...geometry.weight_shift, ...(next.weight_shift || {}) },
            gait: { ...geometry.gait, ...(next.gait || {}) },
            turn: { ...geometry.turn, ...(next.turn || {}) },
            ...(opts.allow_physical_edit ? {
              legs: { ...geometry.legs, ...(next.legs || {}) },
              feet: { ...geometry.feet, ...(next.feet || {}) },
              hips: { ...geometry.hips, ...(next.hips || {}) },
              mass: { ...geometry.mass, ...(next.mass || {}) }
            } : {})
          });
          stale = true;
          bumpHash();
          return { saved: true, invalidated_walk_settings: true, derived: check.derived };
        }
        case 'ListRobotGeometryBackups':
          return { backups: backups.geometry.map(({ snapshot, ...meta }) => meta) };
        case 'RestoreRobotGeometryBackup': {
          const found = backups.geometry.find(b => b.backup_name === params[0]);
          if (!found) throw Object.assign(new Error(`Backup not found: ${params[0]}`), { code: 'ROBOT_REJECTED', details: { reason: `Backup not found: ${params[0]}` } });
          backups.geometry.unshift({
            backup_name: `pre_restore_${Date.now()}.json`,
            created_at: new Date().toISOString().slice(0, 19).replace('T', ' '),
            tag: 'pre-restore', reason: `Auto backup before restoring ${found.backup_name}`, files: ['robot_geometry.json'], snapshot: structuredClone(geometry)
          });
          geometry = structuredClone(found.snapshot);
          stale = true;
          bumpHash();
          return { restored: true, backup_name: found.backup_name };
        }
        case 'GetArmBalanceConfig':
          return {
            config: {
              enabled: armBalance.enabled,
              parameters: {
                base_abduction_deg: armBalance.base_abduction_deg,
                roll_outward_deg: armBalance.roll_outward_deg,
                roll_inward_deg: armBalance.roll_inward_deg,
                pitch_swing_deg: armBalance.pitch_swing_deg,
                step_ref_mm: armBalance.step_ref_mm
              },
              joints: structuredClone(DEMO_SHOULDERS)
            },
            joints: structuredClone(DEMO_SHOULDERS)
          };
        case 'ValidateArmBalanceConfig':
          return computeArmValidation(params[0]);
        case 'PreviewArmBalancePose': {
          const rawDraft = params[0] || armBalance;
          const draft = rawDraft.parameters && typeof rawDraft.parameters === 'object' ? rawDraft.parameters : rawDraft;
          const sampleState = params[1] || 'left_swing';
          const durationMs = Number(params[2] ?? 800);
          const sign = sampleState === 'right_swing' ? -1 : sampleState === 'left_swing' ? 1 : 0;
          const abd = sampleState === 'stand' ? 0 : Number(draft.base_abduction_deg ?? 12);
          const rollOut = sign !== 0 ? Number(draft.roll_outward_deg ?? 18) : 0;
          const pitch = sign !== 0 ? Number(draft.pitch_swing_deg ?? 16) : 0;
          const tpd = 4.167;
          const applied_ticks = {
            7: Math.max(150, Math.min(850, Math.round(800 - (abd + (sign > 0 ? rollOut : 0)) * tpd))),
            8: Math.max(180, Math.min(840, Math.round(725 + sign * pitch * tpd))),
            15: Math.max(150, Math.min(850, Math.round(200 + (abd + (sign < 0 ? rollOut : 0)) * tpd))),
            16: Math.max(160, Math.min(820, Math.round(275 + sign * pitch * tpd)))
          };
          const val = computeArmValidation(rawDraft);
          return {
            saved: false,
            sample_state: sampleState,
            duration_ms: durationMs,
            applied_ticks,
            angles_deg: { left_roll: -(abd + (sign > 0 ? rollOut : 0)), left_pitch: sign * pitch, right_roll: abd + (sign < 0 ? rollOut : 0), right_pitch: -sign * pitch },
            clamped_warnings: val.clamped_warnings
          };
        }
        case 'SetArmBalanceConfig': {
          const next = params[0] || {};
          const nextParams = next.parameters && typeof next.parameters === 'object' ? next.parameters : next;
          const opts = params[1] || {};
          if (next.enabled && !opts.allow_unverified_enable) {
            throw Object.assign(new Error('Unverified shoulder calibration requires allow_unverified_enable: true'), { code: 'ROBOT_REJECTED', details: { reason: 'Unverified shoulder joints (ID 7, 15). Confirm allow_unverified_enable to enable.' } });
          }
          backups.arm.unshift({
            backup_name: `arm_balance_${Date.now()}_${(opts.tag || 'save').replace(/[^a-zA-Z0-9_-]/g, '')}.json`,
            created_at: new Date().toISOString().slice(0, 19).replace('T', ' '),
            tag: opts.tag || '', reason: opts.reason || 'Manual save', files: ['arm_balance.json'], snapshot: structuredClone(armBalance)
          });
          armBalance = {
            ...armBalance,
            ...(next.enabled !== undefined ? { enabled: Boolean(next.enabled) } : {}),
            ...(nextParams.base_abduction_deg !== undefined ? { base_abduction_deg: Number(nextParams.base_abduction_deg) } : {}),
            ...(nextParams.roll_outward_deg !== undefined ? { roll_outward_deg: Number(nextParams.roll_outward_deg) } : {}),
            ...(nextParams.roll_inward_deg !== undefined ? { roll_inward_deg: Number(nextParams.roll_inward_deg) } : {}),
            ...(nextParams.pitch_swing_deg !== undefined ? { pitch_swing_deg: Number(nextParams.pitch_swing_deg) } : {}),
            ...(nextParams.step_ref_mm !== undefined ? { step_ref_mm: Number(nextParams.step_ref_mm) } : {})
          };
          stale = true;
          bumpHash();
          return { saved: true, config: structuredClone(armBalance) };
        }
        case 'ListArmBalanceBackups':
          return { backups: backups.arm.map(({ snapshot, ...meta }) => meta) };
        case 'RestoreArmBalanceBackup': {
          const found = backups.arm.find(b => b.backup_name === params[0]);
          if (!found) throw Object.assign(new Error(`Backup not found: ${params[0]}`), { code: 'ROBOT_REJECTED', details: { reason: `Backup not found: ${params[0]}` } });
          backups.arm.unshift({
            backup_name: `pre_restore_${Date.now()}.json`,
            created_at: new Date().toISOString().slice(0, 19).replace('T', ' '),
            tag: 'pre-restore', reason: `Auto backup before restoring ${found.backup_name}`, files: ['arm_balance.json'], snapshot: structuredClone(armBalance)
          });
          armBalance = structuredClone(found.snapshot);
          stale = true;
          return { restored: true, backup_name: found.backup_name };
        }
        case 'GetAHRSData': {
          const t = Date.now() / 2200;
          return {
            roll_deg: Number((Math.sin(t) * 1.4).toFixed(2)),
            pitch_deg: Number((Math.cos(t * 0.8) * 1.9 - 1.1).toFixed(2)),
            yaw_deg: Number((((Math.sin(t * 0.4) * 3.5 + ahrsYawOffset + 180) % 360 + 360) % 360 - 180).toFixed(2))
          };
        }
        case 'ResetAHRS':
          ahrsYawOffset = 0;
          return { reset: true, yaw_deg: 0 };
        case 'TurnByAngle': {
          const target = Number(params[0]) || 45;
          const err = Number(((Math.random() - 0.5) * 2.4).toFixed(2));
          const turned = Number((target + err).toFixed(2));
          const measuredEta = Number((geometry.turn.eta + (Math.random() - 0.5) * 0.04).toFixed(3));
          ahrsYawOffset += turned;
          const stamp = new Date().toISOString().replace(/[-:T]/g, '').slice(0, 14);
          const filename = `turn_${geometry.turn.mode}_${target >= 0 ? 'pos' : 'neg'}${Math.abs(Math.round(target))}_${stamp}.summary.json`;
          const cycles = Math.max(2, Math.min(6, Math.round(Math.abs(target) / 18)));
          const step = turned / cycles;
          const history = Array.from({ length: cycles }, (_, i) => ({
            cycle: i + 1,
            predicted_deg: Number((target / cycles).toFixed(2)),
            measured_deg: Number((step * (0.94 + i * 0.02)).toFixed(2)),
            eta_hat: Number((measuredEta - 0.01 + i * 0.004).toFixed(3)),
            turned_deg: Number((step * (i + 1)).toFixed(2))
          }));
          const run = {
            filename, type: 'turn', direction: geometry.turn.mode, dry_run: false,
            angle_deg: target, turned_deg: turned, yaw_error_deg: err, measured_eta: measuredEta,
            max_tick_delta: 23, frames: cycles * 36, exit_code: 0,
            modified_at: new Date().toISOString().slice(0, 19).replace('T', ' '), seed: logs.length + 2.3, speedFactor: 0.94, history
          };
          logs.unshift(run);
          return { completed: true, angle_deg: target, turned_deg: turned, yaw_error_deg: err, measured_eta: measuredEta, exit_code: 0, filename };
        }
        case 'GetMeasuredPoses':
          return structuredClone(measuredPoses);
        case 'RecordMeasuredPose': {
          const p = params[0] || {};
          const req = p.requested_target_mm || [0, 0, -175];
          const meas = p.measured_target_mm || [0, 0, -175];
          const dx = Number((meas[0] - req[0]).toFixed(2));
          const dy = Number((meas[1] - req[1]).toFixed(2));
          const dz = Number((meas[2] - req[2]).toFixed(2));
          const euclidean = Number(Math.hypot(dx, dy, dz).toFixed(2));
          const record = { ...structuredClone(p), error_mm: { dx, dy, dz, euclidean } };
          const idx = measuredPoses.poses.findIndex(x => x.name === record.name);
          if (idx >= 0) measuredPoses.poses[idx] = record;
          else measuredPoses.poses.unshift(record);
          return { recorded: true, pose: record, error_mm: record.error_mm };
        }
        case 'LeftFootTarget':
        case 'RightFootTarget': {
          const coords = Array.isArray(params[0]) ? params[0] : params.slice(0, 3);
          return { executed: true, side: method === 'LeftFootTarget' ? 'left' : 'right', target_mm: coords, servo_ticks: { 1: 500, 2: 410, 3: 525, 4: 580, 5: 500 } };
        }
        case 'ExecuteFootTargets':
          return { executed: true, left_target_mm: params[0], right_target_mm: params[1] };
        case 'GetParameterizedRecoveryStatus': {
          const sourceBase = { 1: 500, 2: 388, 3: 500, 4: 594, 5: 500, 9: 500, 10: 612, 11: 500, 12: 406, 13: 500 };
          const joints = Object.entries(servoSafety.joints).map(([key, j]) => ({
            servo_id: j.servo_id,
            joint: key,
            source_ref_tick: sourceBase[j.servo_id],
            current_calibrated_tick: j.reference_tick + j.stand_trim_ticks + j.offset_ticks,
            delta_ticks: (j.reference_tick + j.stand_trim_ticks + j.offset_ticks) - sourceBase[j.servo_id]
          }));
          return { active: true, parameterized: true, source: 'recovery_trajectory.json', joints };
        }
        case 'TestStandUpRecovery': {
          const pose = params[0] || 'front';
          return {
            started: true,
            pose,
            blocking: false,
            frames: pose === 'front' ? 14 : 12,
            duration_ms: pose === 'front' ? 6400 : 5800
          };
        }
        case 'GetStandReferenceStatus': {
          const pulses = {};
          const expected_pulses = {};
          const mismatches = [];
          for (const j of Object.values(servoSafety.joints)) {
            const exp = j.reference_tick + j.stand_trim_ticks;
            const actual = standSynced ? exp : (j.servo_id === 2 ? exp - 4 : exp);
            pulses[String(j.servo_id)] = actual;
            expected_pulses[String(j.servo_id)] = exp;
            if (actual !== exp) mismatches.push({ servo_id: j.servo_id, pulse: actual, expected: exp });
          }
          return { in_sync: mismatches.length === 0, mismatches, source: 'stand_pitch_calibration', pulses, expected_pulses };
        }
        case 'GetServoSafetyConfig':
          return structuredClone(servoSafety);
        case 'SetServoSafetyLimits': {
          const updates = params[0]?.joints || {};
          const opts = params[1] || {};
          backups.calibration.unshift({
            backup_name: `calibration_${Date.now()}_${(opts.tag || 'limits').replace(/[^a-zA-Z0-9_-]/g, '')}`,
            created_at: new Date().toISOString().slice(0, 19).replace('T', ' '),
            tag: opts.tag || '', reason: opts.reason || 'Servo safety limits update', files: ['servo_calibration.json'], snapshot: structuredClone(servoSafety)
          });
          for (const [key, patch] of Object.entries(updates)) {
            const j = servoSafety.joints[key];
            if (!j) continue;
            if (patch.offset_ticks !== undefined) j.offset_ticks = patch.offset_ticks;
            if (patch.safe_min_tick !== undefined) {
              j.safe_min_tick = patch.safe_min_tick;
              j.effective_safe_min_tick = patch.safe_min_tick ?? 0;
            }
            if (patch.safe_max_tick !== undefined) {
              j.safe_max_tick = patch.safe_max_tick;
              j.effective_safe_max_tick = patch.safe_max_tick ?? 1000;
            }
          }
          stale = true;
          standSynced = true;
          return { saved: true, updated_joints: Object.keys(updates) };
        }
        case 'ListCalibrationBackups': {
          const limit = Number(params[0] ?? 30);
          return { backups: backups.calibration.slice(0, limit).map(({ snapshot, ...meta }) => meta) };
        }
        case 'RestoreCalibrationBackup': {
          const found = backups.calibration.find(b => b.backup_name === params[0]);
          if (!found) throw Object.assign(new Error(`Backup not found: ${params[0]}`), { code: 'ROBOT_REJECTED', details: { reason: `Backup not found: ${params[0]}` } });
          backups.calibration.unshift({
            backup_name: `pre_restore_${Date.now()}`,
            created_at: new Date().toISOString().slice(0, 19).replace('T', ' '),
            tag: 'pre-restore', reason: `Auto backup before restoring ${found.backup_name}`, files: ['servo_calibration.json'], snapshot: structuredClone(servoSafety)
          });
          servoSafety = structuredClone(found.snapshot);
          stale = true;
          return { restored: true, backup_name: found.backup_name };
        }
        case 'ListMotionLogs': {
          const filter = params[0];
          const limit = Number(params[1] ?? 50);
          const filtered = !filter || filter === 'all' ? logs : logs.filter(l => l.type === filter);
          return { logs: filtered.slice(0, limit).map(({ history, seed, speedFactor, ...meta }) => meta) };
        }
        case 'GetMotionLogSummary': {
          const name = params[0];
          const found = logs.find(l => l.filename === name || l.filename.replace(/\.summary\.json$/, '.csv') === name);
          if (!found) throw Object.assign(new Error(`Log not found: ${name}`), { code: 'ROBOT_REJECTED', details: { reason: `Log not found: ${name}` } });
          const { seed, speedFactor, ...summary } = found;
          return structuredClone(summary);
        }
        case 'GetMotionLogCsv': {
          const name = params[0];
          const maxRows = Number(params[1] ?? 1000);
          const found = logs.find(l => l.filename === name || l.filename.replace(/\.summary\.json$/, '.csv') === name);
          if (!found) throw Object.assign(new Error(`Log CSV not found: ${name}`), { code: 'ROBOT_REJECTED', details: { reason: `Log CSV not found: ${name}` } });
          return { filename: found.filename.replace(/\.summary\.json$/, '.csv'), ...makeCsvRows(found.seed || 1, Math.max(found.frames || 200, 1200), maxRows, 4.2, found.speedFactor || 1) };
        }
        default:
          return null;
      }
    }
  };
}
