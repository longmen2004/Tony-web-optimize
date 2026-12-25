// Typed/defensive RPC client and response normalizers for the 6-tab Optimization workspace.
// All calls flow through the existing RCSA Bot Studio `command(method, params)` gateway bridge
// (which talks JSON-RPC 2.0 to http://<pi-ip>:9030 and normalizes [ok, payload, method_name]).

export const OPTIMIZATION_READ_METHODS = [
  'GetMotionConfigStatus', 'GetContinuousProfiles', 'GetWalkSettings', 'GetMovementTiming',
  'GetRobotGeometryConfig', 'ValidateRobotGeometryConfig',
  'GetArmBalanceConfig', 'ValidateArmBalanceConfig',
  'GetIMUData', 'GetAHRSData',
  'GetMeasuredPoses', 'GetParameterizedRecoveryStatus',
  'GetStandReferenceStatus', 'GetServoSafetyConfig',
  'ListArmBalanceBackups', 'ListRobotGeometryBackups', 'ListCalibrationBackups',
  'ListMotionLogs', 'GetMotionLogSummary', 'GetMotionLogCsv'
];

export const OPTIMIZATION_WRITE_METHODS = [
  'PrepareContinuousMovement', 'SetWalkSettings', 'ResetWalkSettings', 'SetMovementTiming',
  'WalkForward', 'WalkBackward', 'WalkLeft', 'WalkRight',
  'SetRobotGeometryConfig', 'RestoreRobotGeometryBackup',
  'PreviewArmBalancePose', 'SetArmBalanceConfig', 'RestoreArmBalanceBackup',
  'ResetAHRS', 'TurnByAngle',
  'RecordMeasuredPose', 'LeftFootTarget', 'RightFootTarget', 'ExecuteFootTargets',
  'TestStandUpRecovery',
  'SetServoSafetyLimits', 'RestoreCalibrationBackup'
];

export function extractPiError(error) {
  if (!error) return 'Unknown error';
  const reason = error?.details?.reason;
  if (typeof reason === 'string' && reason.trim()) return reason.trim();
  if (error.code === 'ROBOT_BUSY') return 'Robot is busy with another command. Wait for it to finish or press STOP.';
  if (error.code === 'ROBOT_METHOD_MISSING') return error.message || 'This method is not available on the connected robot.';
  if (error.code === 'ROBOT_TIMEOUT') return 'Robot did not respond before the timeout.';
  if (error.code === 'ROBOT_UNREACHABLE') return 'Could not reach the robot API.';
  return error.message || String(error);
}

export function isInvalidParamsRpcError(error) {
  return error?.code === 'ROBOT_RPC_ERROR' && error?.details?.rpcCode === -32602;
}

const numOrNull = v => (typeof v === 'number' && Number.isFinite(v) ? v : null);
const numOr = (v, fallback) => (typeof v === 'number' && Number.isFinite(v) ? v : fallback);

export function normalizeMotionConfigStatus(raw) {
  const src = raw && typeof raw === 'object' ? raw : {};
  const stale = typeof src.continuous_profiles_stale === 'boolean'
    ? src.continuous_profiles_stale
    : typeof src.profiles_stale === 'boolean'
      ? src.profiles_stale
      : Boolean(src.stale);
  return {
    continuous_profiles_stale: stale,
    sha256_inputs: src.sha256_inputs || src.current_sha256 || src.profiles_sha256 || null,
    updated_at: src.updated_at || src.last_rebuilt_at || null,
    files: src.files && typeof src.files === 'object' ? src.files : null,
    raw: src
  };
}

export function normalizeContinuousProfiles(raw) {
  const src = raw && typeof raw === 'object' ? raw : {};
  const table = Array.isArray(src.table) ? src.table
    : Array.isArray(src.profiles) ? src.profiles
      : Array.isArray(src.rows) ? src.rows : [];
  return {
    exists: src.exists !== undefined ? Boolean(src.exists) : table.length > 0,
    stale: Boolean(src.stale ?? src.continuous_profiles_stale ?? false),
    sha256_inputs: src.sha256_inputs || src.sha256 || src.input_hash || '',
    table,
    raw: src
  };
}

function extractBound(src, key, fallbackMin, fallbackMax, fallbackStep) {
  const containers = [
    src?.bounds?.[key], src?.limits?.[key], src?.ranges?.[key],
    src?.description?.[key], src?.schema?.[key], src?.parameters?.[key],
    src?.[key] && typeof src[key] === 'object' ? src[key] : null
  ].filter(Boolean);
  for (const b of containers) {
    const min = numOrNull(b.min ?? b.minimum ?? b.min_value);
    const max = numOrNull(b.max ?? b.maximum ?? b.max_value);
    if (min !== null && max !== null && max > min) {
      return { min, max, step: numOr(b.step, fallbackStep) };
    }
  }
  return { min: fallbackMin, max: fallbackMax, step: fallbackStep };
}

function extractWalkValue(src, key, fallback) {
  const v = src?.values?.[key] ?? src?.settings?.[key] ?? src?.current?.[key]
    ?? (src?.[key] && typeof src[key] === 'object' ? src[key].value : src?.[key]);
  if (v === null) return null;
  return numOr(Number(v), fallback);
}

export function normalizeWalkSettings(raw) {
  const src = raw && typeof raw === 'object' ? raw : {};
  const bounds = {
    com_shift_duration_s: extractBound(src, 'com_shift_duration_s', 0.15, 1.5, 0.01),
    lift_height_mm: extractBound(src, 'lift_height_mm', 5, 45, 0.5),
    step_length_mm: extractBound(src, 'step_length_mm', 10, 90, 1)
  };
  const stepRaw = src?.values?.step_length_mm !== undefined ? src.values.step_length_mm
    : src?.settings?.step_length_mm !== undefined ? src.settings.step_length_mm
      : src?.current?.step_length_mm !== undefined ? src.current.step_length_mm
        : (src?.step_length_mm && typeof src.step_length_mm === 'object' ? src.step_length_mm.value : src?.step_length_mm);
  const stepAuto = stepRaw === null || stepRaw === undefined;
  return {
    com_shift_duration_s: extractWalkValue(src, 'com_shift_duration_s', 0.45),
    lift_height_mm: extractWalkValue(src, 'lift_height_mm', 18),
    step_length_mm: stepAuto ? null : numOr(Number(stepRaw), 40),
    stepAuto,
    effective_step_length_mm: numOrNull(src?.effective_step_length_mm ?? src?.auto_step_length_mm ?? src?.resolved?.step_length_mm),
    bounds,
    raw: src
  };
}

export function normalizeGeometryConfig(raw) {
  const src = raw && typeof raw === 'object' ? raw : {};
  const cfg = src.config && typeof src.config === 'object' ? src.config : src;
  return {
    config: structuredClone(cfg),
    weight_shift: {
      stability_margin_mm: numOr(cfg.weight_shift?.stability_margin_mm, 8),
      single_support_crouch_mm: numOr(cfg.weight_shift?.single_support_crouch_mm, 12),
      min_foot_clearance_mm: numOr(cfg.weight_shift?.min_foot_clearance_mm, 6),
      ...(cfg.weight_shift || {})
    },
    gait: {
      zmp_ratio_limit: numOr(cfg.gait?.zmp_ratio_limit, 0.85),
      min_knee_deg: numOr(cfg.gait?.min_knee_deg, 12),
      max_step_length_mm: numOr(cfg.gait?.max_step_length_mm, 65),
      min_swing_duration_s: numOr(cfg.gait?.min_swing_duration_s, 0.28),
      ...(cfg.gait || {})
    },
    turn: {
      mode: cfg.turn?.mode || 'pivot',
      dynamic_enabled: Boolean(cfg.turn?.dynamic_enabled ?? true),
      eta: numOr(cfg.turn?.eta ?? cfg.turn?.floor_efficiency, 0.72),
      adapt_alpha: numOr(cfg.turn?.adapt_alpha, 0.25),
      start_step_ratio: numOr(cfg.turn?.start_step_ratio, 0.5),
      swing_duration_s: numOr(cfg.turn?.swing_duration_s, 0.35),
      pull_duration_s: numOr(cfg.turn?.pull_duration_s, 0.25),
      settle_duration_s: numOr(cfg.turn?.settle_duration_s, 0.15),
      tolerance_deg: numOr(cfg.turn?.tolerance_deg, 3.0),
      ...(cfg.turn || {})
    },
    physical: {
      legs: cfg.legs && typeof cfg.legs === 'object' ? structuredClone(cfg.legs) : {},
      feet: cfg.feet && typeof cfg.feet === 'object' ? structuredClone(cfg.feet) : {},
      hips: cfg.hips && typeof cfg.hips === 'object' ? structuredClone(cfg.hips) : {},
      mass: cfg.mass && typeof cfg.mass === 'object' ? structuredClone(cfg.mass) : {}
    }
  };
}

export function normalizeGeometryValidation(raw) {
  const src = raw && typeof raw === 'object' ? raw : {};
  const derived = src.derived && typeof src.derived === 'object' ? src.derived
    : src.metrics && typeof src.metrics === 'object' ? src.metrics : src;
  const errors = Array.isArray(src.errors) ? src.errors.map(String)
    : typeof src.error === 'string' && src.error ? [src.error] : [];
  const warnings = Array.isArray(src.warnings) ? src.warnings.map(String) : [];
  const valid = typeof src.valid === 'boolean' ? src.valid : errors.length === 0;
  return {
    valid,
    errors,
    warnings,
    derived: {
      com_height_mm: numOrNull(derived.com_height_mm),
      min_shift_s: numOrNull(derived.min_shift_s),
      max_speed_mm_s: numOrNull(derived.max_speed_mm_s),
      shift_amount_mm: numOrNull(derived.shift_amount_mm),
      turn_cycle_deg: numOrNull(derived.turn_cycle_deg),
      tolerance_deg: numOrNull(derived.tolerance_deg ?? src.tolerance_deg)
    },
    raw: src
  };
}

export const SHOULDER_JOINTS = [
  { id: 7, key: 'left_shoulder_outer', label: 'Left Shoulder Outer' },
  { id: 8, key: 'left_shoulder_inner', label: 'Left Shoulder Inner' },
  { id: 15, key: 'right_shoulder_outer', label: 'Right Shoulder Outer' },
  { id: 16, key: 'right_shoulder_inner', label: 'Right Shoulder Inner' }
];

export const VERIFIED_CALIBRATION_STATUSES = new Set([
  'verified', 'reference_verified', 'direction_verified', 'calibrated', 'ok'
]);

export function normalizeArmBalance(raw) {
  const src = raw && typeof raw === 'object' ? raw : {};
  const cfg = src.config && typeof src.config === 'object' ? src.config : src;
  const params = cfg.parameters && typeof cfg.parameters === 'object' ? cfg.parameters : cfg;
  const rawJoints = src.joints || src.shoulders || src.servo_metadata || src.shoulder_servos || cfg.joints || {};
  const shoulders = SHOULDER_JOINTS.map(meta => {
    const item = (Array.isArray(rawJoints)
      ? rawJoints.find(j => Number(j.servo_id ?? j.id) === meta.id || j.name === meta.key || j.joint === meta.key)
      : (rawJoints[meta.key] || rawJoints[String(meta.id)] || rawJoints[meta.id])) || {};
    const status = String(item.calibration_status || item.status || src.calibration_status || 'verified');
    const verified = item.verified !== undefined ? Boolean(item.verified) : VERIFIED_CALIBRATION_STATUSES.has(status);
    return {
      id: meta.id,
      key: meta.key,
      label: meta.label,
      reference_tick: numOr(item.reference_tick ?? item.reference_pulse, meta.id === 7 ? 800 : meta.id === 8 ? 725 : meta.id === 15 ? 200 : 275),
      servo_direction: numOr(item.servo_direction ?? item.direction ?? item.sign, meta.id === 7 || meta.id === 8 ? 1 : -1),
      safe_min_tick: numOr(item.safe_min_tick ?? item.effective_safe_min_tick, 150),
      safe_max_tick: numOr(item.safe_max_tick ?? item.effective_safe_max_tick, 850),
      calibration_status: status,
      verified
    };
  });
  const unverifiedJoints = shoulders.filter(s => !s.verified);
  return {
    config: {
      enabled: Boolean(cfg.enabled),
      base_abduction_deg: numOr(params.base_abduction_deg, 8),
      roll_outward_deg: numOr(params.roll_outward_deg, 12),
      roll_inward_deg: numOr(params.roll_inward_deg, 6),
      pitch_swing_deg: numOr(params.pitch_swing_deg, 12),
      step_ref_mm: numOr(params.step_ref_mm, 40),
      ...(params.roll_counter_sign !== undefined ? { roll_counter_sign: numOr(params.roll_counter_sign, 1) } : {})
    },
    limits: src.limits?.parameters || null,
    shoulders,
    unverifiedJoints,
    raw: src
  };
}

export function normalizeArmValidation(raw) {
  const src = raw && typeof raw === 'object' ? raw : {};
  const errors = Array.isArray(src.errors) ? src.errors.map(String) : [];
  const worstRaw = src.preview?.worst_case_ticks || src.worst_case_ticks || src.worst_case || src.ticks || {};
  const clamped = Array.isArray(src.clamped_warnings) ? [...src.clamped_warnings] : [];
  const worstById = {};
  for (const meta of SHOULDER_JOINTS) {
    const entry = worstRaw[String(meta.id)] ?? worstRaw[meta.id] ?? worstRaw[meta.key] ?? null;
    if (entry && typeof entry === 'object') {
      worstById[meta.id] = {
        min: numOrNull(entry.min ?? entry.min_tick),
        max: numOrNull(entry.max ?? entry.max_tick),
        worst: numOrNull(entry.worst ?? entry.peak ?? entry.tick),
        clamped: Boolean(entry.clamped)
      };
      if (entry.clamped && !clamped.some(w => String(w).includes(String(meta.id)))) {
        clamped.push(`ID ${meta.id} (${meta.key}) clamped to safe range ${entry.safe_min_tick ?? ''}–${entry.safe_max_tick ?? ''}`);
      }
    } else if (typeof entry === 'number' && Number.isFinite(entry)) {
      worstById[meta.id] = { min: entry, max: entry, worst: entry, clamped: false };
    }
  }
  return {
    valid: typeof src.valid === 'boolean' ? src.valid : errors.length === 0,
    errors,
    clamped_warnings: clamped,
    worstById,
    raw: src
  };
}

export function normalizeArmPreview(raw, sampleState = 'left_swing', durationMs = 800) {
  const src = raw && typeof raw === 'object' ? raw : {};
  return {
    saved: false,
    sample_state: src.sample_state || sampleState,
    duration_ms: numOr(src.duration_ms, durationMs),
    applied_ticks: src.applied_ticks || src.ticks || {},
    angles_deg: src.angles_deg || src.angles || {},
    clamped_warnings: Array.isArray(src.clamped_warnings) ? src.clamped_warnings : [],
    raw: src
  };
}

export function normalizeAHRS(raw) {
  const src = raw && typeof raw === 'object' ? raw : {};
  return {
    roll: numOrNull(src.roll_deg ?? src.roll),
    pitch: numOrNull(src.pitch_deg ?? src.pitch),
    yaw: numOrNull(src.yaw_deg ?? src.yaw),
    timestamp: Date.now(),
    raw: src
  };
}

export function normalizeMeasuredPoses(raw) {
  const src = raw && typeof raw === 'object' ? raw : {};
  const poses = Array.isArray(src.poses) ? src.poses : [];
  const planned = Array.isArray(src.planned_measurements) ? src.planned_measurements : [];
  return { poses, planned_measurements: planned, raw: src };
}

export const LEG_JOINTS = [
  { id: 1, key: 'left_ankle_roll', label: 'Left Ankle Roll' },
  { id: 2, key: 'left_ankle_pitch', label: 'Left Ankle Pitch' },
  { id: 3, key: 'left_knee', label: 'Left Knee' },
  { id: 4, key: 'left_hip_pitch', label: 'Left Hip Pitch' },
  { id: 5, key: 'left_hip_roll', label: 'Left Hip Roll' },
  { id: 9, key: 'right_ankle_roll', label: 'Right Ankle Roll' },
  { id: 10, key: 'right_ankle_pitch', label: 'Right Ankle Pitch' },
  { id: 11, key: 'right_knee', label: 'Right Knee' },
  { id: 12, key: 'right_hip_pitch', label: 'Right Hip Pitch' },
  { id: 13, key: 'right_hip_roll', label: 'Right Hip Roll' }
];

export function normalizeRecoveryStatus(raw) {
  const src = raw && typeof raw === 'object' ? raw : {};
  const rawJoints = src.joints || src.compensation || src.leg_joints || {};
  const joints = LEG_JOINTS.map(meta => {
    const item = (Array.isArray(rawJoints)
      ? rawJoints.find(j => Number(j.servo_id ?? j.id) === meta.id || j.joint === meta.key || j.name === meta.key)
      : (rawJoints[meta.key] || rawJoints[String(meta.id)] || rawJoints[meta.id])) || {};
    const sourceRef = numOrNull(item.source_ref_tick ?? item.source_reference_tick ?? item.source_tick ?? item.base_tick);
    const currentCal = numOrNull(item.current_calibrated_tick ?? item.current_tick ?? item.calibrated_tick ?? item.reference_tick);
    const delta = numOrNull(item.delta_ticks ?? item.delta) ?? (sourceRef !== null && currentCal !== null ? currentCal - sourceRef : null);
    return {
      id: meta.id,
      key: meta.key,
      label: meta.label,
      source_ref_tick: sourceRef,
      current_calibrated_tick: currentCal,
      delta_ticks: delta
    };
  });
  return {
    active: Boolean(src.active ?? src.parameterized ?? src.enabled ?? true),
    source: src.source || src.trajectory_file || 'recovery_trajectory.json',
    joints,
    raw: src
  };
}

export function normalizeStandReference(raw) {
  const src = raw && typeof raw === 'object' ? raw : {};
  const pulses = src.pulses && typeof src.pulses === 'object' ? src.pulses : {};
  const expected = src.expected_pulses && typeof src.expected_pulses === 'object' ? src.expected_pulses : {};
  const keys = Array.from(new Set([...Object.keys(pulses), ...Object.keys(expected)])).sort((a, b) => Number(a) - Number(b) || a.localeCompare(b));
  const rows = keys.map(k => {
    const p = numOrNull(Number(pulses[k]));
    const e = numOrNull(Number(expected[k]));
    const delta = p !== null && e !== null ? p - e : null;
    return { id: k, pulse: p, expected: e, delta, ok: delta === 0 };
  });
  const mismatchCount = Array.isArray(src.mismatches) ? src.mismatches.length
    : Number.isFinite(Number(src.mismatches)) ? Number(src.mismatches)
      : rows.filter(r => !r.ok).length;
  const inSync = typeof src.in_sync === 'boolean' ? src.in_sync : mismatchCount === 0;
  return {
    in_sync: inSync,
    mismatchCount,
    mismatches: Array.isArray(src.mismatches) ? src.mismatches : [],
    source: src.source || 'stand_pitch_calibration',
    rows,
    raw: src
  };
}

export function normalizeServoSafety(raw) {
  const src = raw && typeof raw === 'object' ? raw : {};
  const warnings = Array.isArray(src.warnings) ? src.warnings.map(String) : [];
  const rawJoints = src.joints || {};
  const joints = LEG_JOINTS.map(meta => {
    const item = (Array.isArray(rawJoints)
      ? rawJoints.find(j => Number(j.servo_id ?? j.id) === meta.id || j.name === meta.key || j.joint === meta.key)
      : (rawJoints[meta.key] || rawJoints[String(meta.id)] || rawJoints[meta.id])) || {};
    const safeMin = item.safe_min_tick === null || item.safe_min_tick === undefined ? null : numOrNull(Number(item.safe_min_tick));
    const safeMax = item.safe_max_tick === null || item.safe_max_tick === undefined ? null : numOrNull(Number(item.safe_max_tick));
    return {
      id: meta.id,
      key: item.joint_name || item.name || meta.key,
      label: meta.label,
      reference_tick: numOr(item.reference_tick ?? item.reference_pulse, 500),
      stand_trim_ticks: numOr(item.stand_trim_ticks ?? item.trim_ticks, 0),
      offset_ticks: numOr(item.offset_ticks, 0),
      safe_min_tick: safeMin,
      safe_max_tick: safeMax,
      effective_safe_min_tick: numOr(item.effective_safe_min_tick, safeMin ?? 0),
      effective_safe_max_tick: numOr(item.effective_safe_max_tick, safeMax ?? 1000),
      calibration_status: String(item.calibration_status || item.status || 'verified')
    };
  });
  return { warnings, joints, raw: src };
}

export function normalizeBackups(raw) {
  const list = Array.isArray(raw) ? raw
    : Array.isArray(raw?.backups) ? raw.backups
      : Array.isArray(raw?.items) ? raw.items : [];
  return list.map(item => {
    if (typeof item === 'string') return { backup_name: item, created_at: '', tag: '', reason: '', files: [] };
    return {
      backup_name: item.backup_name || item.name || item.id || '',
      created_at: item.created_at || item.timestamp || item.modified_at || '',
      tag: item.tag || '',
      reason: item.reason || '',
      files: Array.isArray(item.files) ? item.files : []
    };
  }).filter(b => b.backup_name);
}

export function normalizeMotionLogs(raw) {
  const list = Array.isArray(raw) ? raw
    : Array.isArray(raw?.logs) ? raw.logs
      : Array.isArray(raw?.runs) ? raw.runs
        : Array.isArray(raw?.items) ? raw.items : [];
  return list.map(item => ({
    filename: item.filename || item.name || item.file || '',
    type: String(item.type || item.log_type || item.kind || 'walk').toLowerCase(),
    direction: item.direction || item.mode || '',
    dry_run: Boolean(item.dry_run),
    avg_speed_mm_s: numOrNull(item.avg_speed_mm_s),
    turned_deg: numOrNull(item.turned_deg),
    angle_deg: numOrNull(item.angle_deg ?? item.target_angle_deg),
    yaw_error_deg: numOrNull(item.yaw_error_deg),
    measured_eta: numOrNull(item.measured_eta ?? item.eta_measured),
    max_tick_delta: numOrNull(item.max_tick_delta ?? item.max_delta_ticks),
    frames: numOrNull(item.frames ?? item.total_frames),
    exit_code: item.exit_code !== undefined ? item.exit_code : null,
    modified_at: item.modified_at || item.created_at || item.timestamp || '',
    raw: item
  })).filter(r => r.filename);
}

export function normalizeLogCsv(raw, filename = '') {
  const src = raw && typeof raw === 'object' ? raw : {};
  let columns = Array.isArray(src.columns) ? src.columns : Array.isArray(src.headers) ? src.headers : [];
  let rows = [];
  if (Array.isArray(src.rows)) {
    if (src.rows.length && Array.isArray(src.rows[0])) {
      rows = src.rows.map(arr => Object.fromEntries(columns.map((c, i) => [c, parseMaybeNum(arr[i])])));
    } else {
      rows = src.rows.map(obj => {
        const out = {};
        for (const [k, v] of Object.entries(obj || {})) out[k] = parseMaybeNum(v);
        return out;
      });
      if (!columns.length && rows.length) columns = Object.keys(rows[0]);
    }
  } else if (typeof src.csv === 'string' && src.csv.trim()) {
    const parsed = parseCsvString(src.csv);
    columns = parsed.columns;
    rows = parsed.rows;
  }
  const returnedRows = numOr(src.returned_rows, rows.length);
  const totalRows = numOr(src.total_rows, returnedRows);
  return {
    filename: src.filename || filename,
    columns,
    rows,
    returned_rows: returnedRows,
    total_rows: totalRows,
    downsampled: Boolean(src.downsampled ?? totalRows > returnedRows),
    raw: src
  };
}

function parseMaybeNum(v) {
  if (typeof v === 'number') return Number.isFinite(v) ? v : null;
  if (v === null || v === undefined || v === '') return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : String(v);
}

function parseCsvString(text) {
  const lines = text.trim().split(/\r?\n/).filter(Boolean);
  if (!lines.length) return { columns: [], rows: [] };
  const columns = lines[0].split(',').map(s => s.trim());
  const rows = lines.slice(1).map(line => {
    const parts = line.split(',');
    const obj = {};
    columns.forEach((col, i) => { obj[col] = parseMaybeNum(parts[i]?.trim()); });
    return obj;
  });
  return { columns, rows };
}

export function rowsToCsvText(columns, rows) {
  const cols = columns.length ? columns : (rows[0] ? Object.keys(rows[0]) : []);
  if (!cols.length) return '';
  const cell = v => {
    if (v === null || v === undefined) return '';
    const s = String(v);
    return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  return [cols.map(cell).join(','), ...rows.map(r => cols.map(c => cell(r[c])).join(','))].join('\n');
}

export function createOptimizationApi(command) {
  return {
    // Global & Profiles
    async getMotionConfigStatus() { return normalizeMotionConfigStatus(await command('GetMotionConfigStatus', [])); },
    async getContinuousProfiles() { return normalizeContinuousProfiles(await command('GetContinuousProfiles', [])); },
    async rebuildContinuousProfiles() { return command('PrepareContinuousMovement', []); },

    // Walk Settings & Timing & Quick Walk
    async getWalkSettings() { return normalizeWalkSettings(await command('GetWalkSettings', [])); },
    async setWalkSettings(settings) {
      try {
        return await command('SetWalkSettings', [settings]);
      } catch (error) {
        if (isInvalidParamsRpcError(error)) {
          return command('SetWalkSettings', [
            settings.com_shift_duration_s,
            settings.lift_height_mm,
            settings.step_length_mm
          ]);
        }
        throw error;
      }
    },
    async resetWalkSettings() { return command('ResetWalkSettings', []); },
    async getMovementTiming() { return command('GetMovementTiming', []); },
    async setMovementTiming(profiles) { return command('SetMovementTiming', [profiles]); },
    async walkDirection(direction, distanceMm) {
      const map = { forward: 'WalkForward', backward: 'WalkBackward', left: 'WalkLeft', right: 'WalkRight' };
      const method = map[direction];
      if (!method) throw new Error(`Unknown walk direction: ${direction}`);
      return command(method, [distanceMm]);
    },

    // Robot Geometry (Tabs 1, 3, 5)
    async getRobotGeometryConfig() { return normalizeGeometryConfig(await command('GetRobotGeometryConfig', [])); },
    async validateRobotGeometryConfig(payload) { return normalizeGeometryValidation(await command('ValidateRobotGeometryConfig', [payload])); },
    async setRobotGeometryConfig(payload, options = {}) { return command('SetRobotGeometryConfig', [payload, options]); },
    async listRobotGeometryBackups() { return normalizeBackups(await command('ListRobotGeometryBackups', [])); },
    async restoreRobotGeometryBackup(name) { return command('RestoreRobotGeometryBackup', [name]); },

    // Arm Balance (Tab 2)
    async getArmBalanceConfig() { return normalizeArmBalance(await command('GetArmBalanceConfig', [])); },
    async validateArmBalanceConfig(payload) { return normalizeArmValidation(await command('ValidateArmBalanceConfig', [payload])); },
    async previewArmBalancePose(payload, sampleState = 'left_swing', durationMs = 800) {
      return normalizeArmPreview(await command('PreviewArmBalancePose', [payload, sampleState, durationMs]), sampleState, durationMs);
    },
    async setArmBalanceConfig(payload, options = {}) { return command('SetArmBalanceConfig', [payload, options]); },
    async listArmBalanceBackups() { return normalizeBackups(await command('ListArmBalanceBackups', [])); },
    async restoreArmBalanceBackup(name) { return command('RestoreArmBalanceBackup', [name]); },

    // AHRS & Turn Tuning (Tabs 2 & 3)
    async getAHRSData() { return normalizeAHRS(await command('GetAHRSData', [])); },
    async resetAHRS() { return command('ResetAHRS', []); },
    async turnByAngle(angleDeg) { return command('TurnByAngle', [angleDeg]); },

    // IK & Recovery (Tab 4)
    async getMeasuredPoses() { return normalizeMeasuredPoses(await command('GetMeasuredPoses', [])); },
    async recordMeasuredPose(payload) { return command('RecordMeasuredPose', [payload]); },
    async executeFootTarget(side, leftTarget, rightTarget) {
      if (side === 'both') return command('ExecuteFootTargets', [leftTarget, rightTarget]);
      const method = side === 'right' ? 'RightFootTarget' : 'LeftFootTarget';
      const target = side === 'right' ? rightTarget : leftTarget;
      try {
        return await command(method, [target[0], target[1], target[2]]);
      } catch (error) {
        if (isInvalidParamsRpcError(error)) return command(method, [target]);
        throw error;
      }
    },
    async getParameterizedRecoveryStatus() { return normalizeRecoveryStatus(await command('GetParameterizedRecoveryStatus', [])); },
    async testStandUpRecovery(pose) { return command('TestStandUpRecovery', [pose, true]); },

    // Geometry & Safety (Tab 5)
    async getStandReferenceStatus() { return normalizeStandReference(await command('GetStandReferenceStatus', [])); },
    async getServoSafetyConfig() { return normalizeServoSafety(await command('GetServoSafetyConfig', [])); },
    async setServoSafetyLimits(jointsPayload, options = {}) {
      return command('SetServoSafetyLimits', [{ joints: jointsPayload }, options]);
    },
    async listCalibrationBackups(limit = 30) { return normalizeBackups(await command('ListCalibrationBackups', [limit])); },
    async restoreCalibrationBackup(name) { return command('RestoreCalibrationBackup', [name]); },

    // Run Logs (Tab 6)
    async listMotionLogs(logType = null, limit = 50) {
      const normalizedType = !logType || logType === 'all' ? null : logType;
      return normalizeMotionLogs(await command('ListMotionLogs', [normalizedType, limit]));
    },
    async getMotionLogSummary(filename) { return command('GetMotionLogSummary', [filename]); },
    async getMotionLogCsv(filename, maxRows = 1000) {
      return normalizeLogCsv(await command('GetMotionLogCsv', [filename, maxRows]), filename);
    }
  };
}
