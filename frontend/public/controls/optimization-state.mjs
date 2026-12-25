// Pure state factory, validation helpers, KPI calculators, and SVG chart projections
// for the 6-tab Optimization workspace. No DOM or network side effects.
import { VERIFIED_CALIBRATION_STATUSES } from './optimization-api.mjs';

export const TIMING_PRESETS = {
  slow: { slow: 1.50, normal: 1.35, fast: 1.20 },
  normal: { slow: 1.35, normal: 1.00, fast: 0.85 },
  fast: { slow: 1.00, normal: 0.90, fast: 0.85 }
};

export function inferTimingPreset(profiles) {
  const normal = Number(profiles?.normal);
  if (!Number.isFinite(normal)) return 'normal';
  if (normal >= 1.2) return 'slow';
  if (normal <= 0.92) return 'fast';
  return 'normal';
}

export function buildSaveOptions(tag = '', reason = '', extra = {}) {
  const out = { ...extra };
  const cleanTag = String(tag || '').trim();
  const cleanReason = String(reason || '').trim();
  if (cleanTag) out.tag = cleanTag;
  if (cleanReason) out.reason = cleanReason;
  return out;
}

export function freshOptimizationState() {
  return {
    epoch: null,
    loading: {},
    errors: {},
    actionBusy: false,
    busyLabel: '',
    bannerError: '',
    bannerNotice: '',

    // Global config sync & continuous profiles
    configStatus: null,
    continuousProfiles: null,

    // Rollback modal & Tab 5 backups
    backupsModalTab: 'arm-balance',
    backupsTab5: 'calibration',
    backups: {
      'arm-balance': null,
      'robot-geometry': null,
      calibration: null
    },

    // Tab 1: Walk & Balance
    walkSettings: null,
    walkDraft: null, // { com_shift_duration_s, lift_height_mm, step_length_mm, stepAuto }
    movementTiming: null,
    walkTestDistanceMm: 200,
    walkTestResult: null,
    gaitSaveTag: '',
    gaitSaveReason: '',

    // Shared robot_geometry.json (Tabs 1, 3, 5)
    geometry: null,
    geometryDraft: null,
    geometryValidation: null,
    geometryValidating: false,

    // Tab 2: Arm Balance
    armBalance: null,
    armDraft: null,
    armValidation: null,
    armValidating: false,
    armSampleState: 'left_swing',
    armDurationMs: 800,
    armPreview: null,
    armSaveTag: '',
    armSaveReason: '',
    telemetryHistory: { roll: [], pitch: [], yaw: [] },
    ahrs: null,
    ahrsReceiving: false,

    // Tab 3: Turn Tuning
    turnAngleDeg: 45,
    turnTestResult: null,
    turnLogs: null,
    turnSaveTag: '',
    turnSaveReason: '',

    // Tab 4: IK & Recovery
    measuredPoses: null,
    ikSide: 'left', // 'left' | 'right' | 'both'
    ikTarget: { x: 0, y: 0, z: -175 },
    ikLastResult: null,
    recoveryStatus: null,
    recoveryRun: null, // { pose, frames, durationMs, startedAt, remainingMs }

    // Tab 5: Geometry & Safety
    physicalUnlocked: false,
    physicalSaveTag: '',
    physicalSaveReason: '',
    standReference: null,
    standRefOpen: false,
    servoSafety: null,
    servoSafetyDrafts: {}, // { [jointKey]: { offset_ticks, safe_min_tick, safe_max_tick } }
    safetySaveTag: '',
    safetySaveReason: '',

    // Tab 6: Run Logs
    logFilter: 'all',
    logSearch: '',
    logs: null,
    baselineFile: '',
    candidateFile: '',
    summariesByFile: {},
    csvByFile: {},
    chartMode: 'csv', // 'csv' | 'turn_history'
    chartYColumn: 'max_delta_ticks',
    turnChartMetric: 'deg' // 'deg' | 'eta'
  };
}

export function isTurnCycleBlocked(geometryDraft, geometryValidation) {
  const turnCycle = geometryValidation?.derived?.turn_cycle_deg;
  const tol = geometryValidation?.derived?.tolerance_deg ?? geometryDraft?.turn?.tolerance_deg ?? 3.0;
  if (Number.isFinite(turnCycle) && Number.isFinite(tol) && turnCycle <= tol) {
    return `turn_cycle_deg (${turnCycle.toFixed(2)}°) must exceed tolerance_deg (${tol.toFixed(2)}°).`;
  }
  return '';
}

export function isCalibrationStatusVerified(status) {
  return VERIFIED_CALIBRATION_STATUSES.has(String(status || '').toLowerCase());
}

export function validateServoSafetyDrafts(joints, drafts) {
  const errorsByKey = {};
  const dirtyJoints = {};
  for (const j of joints || []) {
    const d = drafts?.[j.key];
    if (!d) continue;
    const offsetRaw = d.offset_ticks;
    const minRaw = d.safe_min_tick;
    const maxRaw = d.safe_max_tick;

    const offset = offsetRaw === '' || offsetRaw === null || offsetRaw === undefined ? NaN : Number(offsetRaw);
    const safeMin = minRaw === '' || minRaw === null || minRaw === undefined ? null : Number(minRaw);
    const safeMax = maxRaw === '' || maxRaw === null || maxRaw === undefined ? null : Number(maxRaw);

    const rowErrors = [];
    if (!Number.isInteger(offset) || offset < -500 || offset > 500) {
      rowErrors.push('Offset must be an integer from -500 to 500.');
    }
    if (safeMin !== null) {
      if (!Number.isInteger(safeMin) || safeMin < 0 || safeMin > 1000) rowErrors.push('Safe Min must be 0–1000 or empty.');
      else if (!(safeMin < j.reference_tick)) rowErrors.push(`Safe Min (${safeMin}) must be < ref (${j.reference_tick}).`);
    }
    if (safeMax !== null) {
      if (!Number.isInteger(safeMax) || safeMax < 0 || safeMax > 1000) rowErrors.push('Safe Max must be 0–1000 or empty.');
      else if (!(j.reference_tick < safeMax)) rowErrors.push(`Safe Max (${safeMax}) must be > ref (${j.reference_tick}).`);
    }
    if (safeMin !== null && safeMax !== null && !(safeMin < safeMax)) {
      rowErrors.push('Safe Min must be less than Safe Max.');
    }
    if (rowErrors.length) errorsByKey[j.key] = rowErrors.join(' ');

    const changed = offset !== j.offset_ticks || safeMin !== j.safe_min_tick || safeMax !== j.safe_max_tick;
    if (changed) {
      dirtyJoints[j.key] = {
        offset_ticks: Number.isInteger(offset) ? offset : j.offset_ticks,
        safe_min_tick: safeMin,
        safe_max_tick: safeMax
      };
    }
  }
  return {
    valid: Object.keys(errorsByKey).length === 0,
    errorsByKey,
    dirtyJoints,
    dirtyCount: Object.keys(dirtyJoints).length
  };
}

export function detectLogKind(summary, listItem) {
  const t = String(summary?.type || summary?.log_type || listItem?.type || '').toLowerCase();
  if (t === 'turn' || Array.isArray(summary?.history)) return 'turn';
  if (t === 'continuous') return 'continuous';
  return 'walk';
}

export function selectCsvYColumns(baselineCsv, candidateCsv) {
  const set = new Set();
  for (const src of [baselineCsv, candidateCsv]) {
    for (const c of src?.columns || []) {
      if (c && c !== 'sim_time_s' && c !== 'time_s' && c !== 'frame' && c !== 'timestamp') set.add(c);
    }
  }
  const preferred = ['max_delta_ticks', 'compute_ms', 'send_ms', 'period_ms'];
  for (let i = 1; i <= 16; i += 1) preferred.push(`tick_${i}`);
  const out = [];
  for (const p of preferred) if (set.has(p)) { out.push(p); set.delete(p); }
  for (const rest of set) out.push(rest);
  return out;
}

const finiteNum = v => (typeof v === 'number' && Number.isFinite(v) ? v : null);
const fmtVal = (v, digits = 2, suffix = '') => (finiteNum(v) !== null ? `${v.toFixed(digits)}${suffix}` : '—');
const fmtDelta = (base, cand, digits = 2, suffix = '', lowerIsBetter = false) => {
  const b = finiteNum(base), c = finiteNum(cand);
  if (b === null || c === null) return { text: '—', tone: 'neutral' };
  const diff = c - b;
  const sign = diff > 0 ? '+' : '';
  const good = Math.abs(diff) < 1e-6 ? 'neutral' : (lowerIsBetter ? diff < 0 : diff > 0) ? 'good' : 'warn';
  return { text: `${sign}${diff.toFixed(digits)}${suffix}`, tone: good };
};

export function computeRunLogKpis(baselineSummary, candidateSummary, baselineMeta, candidateMeta) {
  const kind = detectLogKind(candidateSummary || baselineSummary, candidateMeta || baselineMeta);
  const pick = (s, m, key, alt) => finiteNum(s?.[key] ?? s?.[alt] ?? m?.[key] ?? m?.[alt]);

  if (kind === 'turn') {
    const bTurned = pick(baselineSummary, baselineMeta, 'turned_deg');
    const cTurned = pick(candidateSummary, candidateMeta, 'turned_deg');
    const bTarget = pick(baselineSummary, baselineMeta, 'angle_deg', 'target_angle_deg');
    const cTarget = pick(candidateSummary, candidateMeta, 'angle_deg', 'target_angle_deg');
    const bYawErr = pick(baselineSummary, baselineMeta, 'yaw_error_deg');
    const cYawErr = pick(candidateSummary, candidateMeta, 'yaw_error_deg');
    const bEta = pick(baselineSummary, baselineMeta, 'measured_eta', 'eta_measured');
    const cEta = pick(candidateSummary, candidateMeta, 'measured_eta', 'eta_measured');
    const bDelta = pick(baselineSummary, baselineMeta, 'max_tick_delta', 'max_delta_ticks');
    const cDelta = pick(candidateSummary, candidateMeta, 'max_tick_delta', 'max_delta_ticks');
    return {
      kind,
      cards: [
        {
          label: 'Turned / Target (°)',
          baseline: bTurned !== null ? `${bTurned.toFixed(1)}° / ${fmtVal(bTarget, 1, '°')}` : '—',
          candidate: cTurned !== null ? `${cTurned.toFixed(1)}° / ${fmtVal(cTarget, 1, '°')}` : '—',
          delta: fmtDelta(bTurned, cTurned, 1, '°')
        },
        {
          label: 'Yaw Error (°)',
          baseline: fmtVal(bYawErr, 2, '°'),
          candidate: fmtVal(cYawErr, 2, '°'),
          delta: fmtDelta(bYawErr !== null ? Math.abs(bYawErr) : null, cYawErr !== null ? Math.abs(cYawErr) : null, 2, '°', true)
        },
        {
          label: 'Measured Floor Eta',
          baseline: fmtVal(bEta, 3),
          candidate: fmtVal(cEta, 3),
          delta: fmtDelta(bEta, cEta, 3)
        },
        {
          label: 'Max Tick Delta',
          baseline: fmtVal(bDelta, 0),
          candidate: fmtVal(cDelta, 0),
          delta: fmtDelta(bDelta, cDelta, 0, '', true)
        }
      ]
    };
  }

  const bSpeed = pick(baselineSummary, baselineMeta, 'avg_speed_mm_s');
  const cSpeed = pick(candidateSummary, candidateMeta, 'avg_speed_mm_s');
  const bDelta = pick(baselineSummary, baselineMeta, 'max_tick_delta', 'max_delta_ticks');
  const cDelta = pick(candidateSummary, candidateMeta, 'max_tick_delta', 'max_delta_ticks');
  const bFrames = pick(baselineSummary, baselineMeta, 'frames', 'total_frames');
  const cFrames = pick(candidateSummary, candidateMeta, 'frames', 'total_frames');
  const bYawErr = pick(baselineSummary, baselineMeta, 'yaw_error_deg');
  const cYawErr = pick(candidateSummary, candidateMeta, 'yaw_error_deg');
  const bExit = baselineSummary?.exit_code ?? baselineMeta?.exit_code;
  const cExit = candidateSummary?.exit_code ?? candidateMeta?.exit_code;
  const hasYaw = bYawErr !== null || cYawErr !== null;

  return {
    kind,
    cards: [
      {
        label: 'Avg Walk Speed (mm/s)',
        baseline: fmtVal(bSpeed, 1),
        candidate: fmtVal(cSpeed, 1),
        delta: fmtDelta(bSpeed, cSpeed, 1, ' mm/s')
      },
      {
        label: 'Max Tick Delta',
        baseline: fmtVal(bDelta, 0),
        candidate: fmtVal(cDelta, 0),
        delta: fmtDelta(bDelta, cDelta, 0, '', true)
      },
      {
        label: 'Frames',
        baseline: fmtVal(bFrames, 0),
        candidate: fmtVal(cFrames, 0),
        delta: fmtDelta(bFrames, cFrames, 0)
      },
      hasYaw
        ? {
          label: 'Yaw Error (°)',
          baseline: fmtVal(bYawErr, 2, '°'),
          candidate: fmtVal(cYawErr, 2, '°'),
          delta: fmtDelta(bYawErr !== null ? Math.abs(bYawErr) : null, cYawErr !== null ? Math.abs(cYawErr) : null, 2, '°', true)
        }
        : {
          label: 'Exit Code',
          baseline: bExit !== null && bExit !== undefined ? String(bExit) : '—',
          candidate: cExit !== null && cExit !== undefined ? String(cExit) : '—',
          delta: { text: bExit === cExit && bExit !== undefined ? 'Match' : '—', tone: 'neutral' }
        }
    ]
  };
}

export function buildSvgPolyline(points, xMin, xMax, yMin, yMax, box = { left: 48, top: 14, width: 520, height: 196 }) {
  if (!Array.isArray(points) || !points.length) return '';
  const xSpan = Math.max(1e-6, xMax - xMin);
  const ySpan = Math.max(1e-6, yMax - yMin);
  return points
    .filter(p => Number.isFinite(p.x) && Number.isFinite(p.y))
    .map(p => {
      const px = box.left + ((p.x - xMin) / xSpan) * box.width;
      const py = box.top + box.height - ((p.y - yMin) / ySpan) * box.height;
      return `${px.toFixed(1)},${py.toFixed(1)}`;
    })
    .join(' ');
}
