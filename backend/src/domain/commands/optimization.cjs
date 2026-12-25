// Optimization workspace RPC methods exposed by the Raspberry Pi JSON-RPC server (port 9030).
// Every method returns the vendor-array tuple [ok, payload, method_name].
// Read-only methods (Get*, List*, Validate*) bypass the gateway busy lock;
// write, restore, preview, and motion methods serialize behind the busy guard.
module.exports = {
  // ---- Global config sync & continuous profile cache ----
  GetMotionConfigStatus: {
    category: "optimization",
    parameters: [],
    resultFormat: "vendor-array",
    notes: "Returns motion config sync state including continuous_profiles_stale."
  },
  GetContinuousProfiles: {
    category: "optimization",
    parameters: [],
    resultFormat: "vendor-array",
    notes: "Returns cached continuous walk/turn profiles table, sha256_inputs, exists, and stale flags."
  },

  // ---- Tab 1: Walk & Balance ----
  GetWalkSettings: {
    category: "optimization",
    parameters: [],
    resultFormat: "vendor-array",
    notes: "Returns current walk_settings.json values and ZMP-computed min/max bounds."
  },
  SetWalkSettings: {
    category: "optimization",
    parameters: ["...args"],
    resultFormat: "vendor-array",
    timeoutMs: 15000,
    notes: "Updates walk_settings.json (com_shift_duration_s, lift_height_mm, step_length_mm or null for Auto)."
  },
  ResetWalkSettings: {
    category: "optimization",
    parameters: [],
    resultFormat: "vendor-array",
    timeoutMs: 15000,
    notes: "Resets walk_settings.json back to factory defaults."
  },
  WalkForward: {
    category: "optimization",
    parameters: ["distanceMm"],
    resultFormat: "vendor-array",
    timeoutMs: 60000,
    notes: "Walks forward a target distance in millimetres."
  },
  WalkBackward: {
    category: "optimization",
    parameters: ["distanceMm"],
    resultFormat: "vendor-array",
    timeoutMs: 60000,
    notes: "Walks backward a target distance in millimetres."
  },
  WalkLeft: {
    category: "optimization",
    parameters: ["distanceMm"],
    resultFormat: "vendor-array",
    timeoutMs: 60000,
    notes: "Sidesteps left a target distance in millimetres."
  },
  WalkRight: {
    category: "optimization",
    parameters: ["distanceMm"],
    resultFormat: "vendor-array",
    timeoutMs: 60000,
    notes: "Sidesteps right a target distance in millimetres."
  },

  // ---- Robot geometry config (Tabs 1, 3, 5) ----
  GetRobotGeometryConfig: {
    category: "optimization",
    parameters: [],
    resultFormat: "vendor-array",
    notes: "Reads robot_geometry.json (weight_shift, gait, turn, legs, feet, hips, mass)."
  },
  ValidateRobotGeometryConfig: {
    category: "optimization",
    parameters: ["payload"],
    resultFormat: "vendor-array",
    timeoutMs: 10000,
    notes: "Validates a draft robot_geometry.json payload and returns derived metrics (com_height_mm, min_shift_s, max_speed_mm_s, shift_amount_mm, turn_cycle_deg)."
  },
  SetRobotGeometryConfig: {
    category: "optimization",
    parameters: ["payload", "options"],
    defaults: { options: {} },
    resultFormat: "vendor-array",
    timeoutMs: 15000,
    notes: "Saves robot_geometry.json with optional { tag, reason, allow_physical_edit } and invalidates walk settings ZMP bounds."
  },
  ListRobotGeometryBackups: {
    category: "optimization",
    parameters: [],
    resultFormat: "vendor-array",
    notes: "Lists saved robot_geometry.json backups."
  },
  RestoreRobotGeometryBackup: {
    category: "optimization",
    parameters: ["name"],
    resultFormat: "vendor-array",
    timeoutMs: 15000,
    notes: "Restores a named robot_geometry.json backup (creates a pre-restore backup automatically)."
  },

  // ---- Tab 2: Arm Balance ----
  GetArmBalanceConfig: {
    category: "optimization",
    parameters: [],
    resultFormat: "vendor-array",
    notes: "Reads arm_balance.json and shoulder servo calibration metadata (IDs 7, 8, 15, 16)."
  },
  ValidateArmBalanceConfig: {
    category: "optimization",
    parameters: ["payload"],
    resultFormat: "vendor-array",
    timeoutMs: 10000,
    notes: "Validates a draft arm_balance.json payload and returns worst-case shoulder ticks and clamped_warnings."
  },
  PreviewArmBalancePose: {
    category: "optimization",
    parameters: ["payload", "sampleState", "durationMs"],
    defaults: { sampleState: "left_swing", durationMs: 800 },
    resultFormat: "vendor-array",
    timeoutMs: 15000,
    notes: "Previews a draft arm balance pose on the robot without saving (returns applied_ticks, angles_deg, clamped_warnings, saved: false)."
  },
  SetArmBalanceConfig: {
    category: "optimization",
    parameters: ["payload", "options"],
    defaults: { options: {} },
    resultFormat: "vendor-array",
    timeoutMs: 15000,
    notes: "Saves arm_balance.json with optional { allow_unverified_enable, tag, reason }."
  },
  ListArmBalanceBackups: {
    category: "optimization",
    parameters: [],
    resultFormat: "vendor-array",
    notes: "Lists saved arm_balance.json backups."
  },
  RestoreArmBalanceBackup: {
    category: "optimization",
    parameters: ["name"],
    resultFormat: "vendor-array",
    timeoutMs: 15000,
    notes: "Restores a named arm_balance.json backup (creates a pre-restore backup automatically)."
  },

  // ---- Tab 3: Turn Tuning & AHRS ----
  GetAHRSData: {
    category: "optimization",
    parameters: [],
    resultFormat: "vendor-array",
    notes: "Reads live AHRS orientation (roll, pitch, yaw)."
  },
  ResetAHRS: {
    category: "optimization",
    parameters: [],
    resultFormat: "vendor-array",
    timeoutMs: 10000,
    notes: "Resets AHRS yaw heading reference to 0 degrees."
  },
  TurnByAngle: {
    category: "optimization",
    parameters: ["angleDeg"],
    resultFormat: "vendor-array",
    timeoutMs: 60000,
    notes: "Turns the robot by a signed angle in degrees using closed-loop AHRS feedback."
  },

  // ---- Tab 4: IK & Recovery ----
  GetMeasuredPoses: {
    category: "optimization",
    parameters: [],
    resultFormat: "vendor-array",
    notes: "Reads measured_poses.json (verified poses with error_mm and planned_measurements)."
  },
  RecordMeasuredPose: {
    category: "optimization",
    parameters: ["payload"],
    resultFormat: "vendor-array",
    timeoutMs: 15000,
    notes: "Records an IK foot target measurement into measured_poses.json and computes error_mm."
  },
  LeftFootTarget: {
    category: "optimization",
    parameters: ["...args"],
    resultFormat: "vendor-array",
    timeoutMs: 15000,
    notes: "Moves the left foot to target [x, y, z] in mm."
  },
  RightFootTarget: {
    category: "optimization",
    parameters: ["...args"],
    resultFormat: "vendor-array",
    timeoutMs: 15000,
    notes: "Moves the right foot to target [x, y, z] in mm."
  },
  ExecuteFootTargets: {
    category: "optimization",
    parameters: ["leftTarget", "rightTarget", "durationMs"],
    defaults: { durationMs: null },
    resultFormat: "vendor-array",
    timeoutMs: 15000,
    notes: "Moves both feet to [leftTarget, rightTarget] coordinates in mm."
  },
  GetParameterizedRecoveryStatus: {
    category: "optimization",
    parameters: [],
    resultFormat: "vendor-array",
    notes: "Reads recovery_trajectory.json parameterized stand-up compensation table for leg joints."
  },
  TestStandUpRecovery: {
    category: "optimization",
    parameters: ["pose", "confirm"],
    resultFormat: "vendor-array",
    timeoutMs: 30000,
    notes: "Triggers a non-blocking stand-up recovery test ('front' or 'back') with explicit confirm=true."
  },

  // ---- Tab 5: Geometry & Safety ----
  GetStandReferenceStatus: {
    category: "optimization",
    parameters: [],
    resultFormat: "vendor-array",
    notes: "Checks whether standing reference pulses match reference_tick + stand_trim_ticks."
  },
  GetServoSafetyConfig: {
    category: "optimization",
    parameters: [],
    resultFormat: "vendor-array",
    notes: "Reads servo_calibration.json leg joint safety limits, offsets, status, and warnings."
  },
  SetServoSafetyLimits: {
    category: "optimization",
    parameters: ["payload", "options"],
    defaults: { options: {} },
    resultFormat: "vendor-array",
    timeoutMs: 15000,
    notes: "Saves modified leg joint offset_ticks / safe_min_tick / safe_max_tick with optional { tag, reason }."
  },
  ListCalibrationBackups: {
    category: "optimization",
    parameters: ["limit"],
    defaults: { limit: 30 },
    resultFormat: "vendor-array",
    notes: "Lists up to limit calibration backups."
  },
  RestoreCalibrationBackup: {
    category: "optimization",
    parameters: ["name"],
    resultFormat: "vendor-array",
    timeoutMs: 15000,
    notes: "Restores a named calibration backup (creates a pre-restore backup automatically)."
  },

  // ---- Tab 6: Run Logs ----
  ListMotionLogs: {
    category: "optimization",
    parameters: ["logType", "limit"],
    defaults: { logType: null, limit: 50 },
    resultFormat: "vendor-array",
    timeoutMs: 10000,
    notes: "Lists saved motion log runs filtered by optional logType ('walk'|'turn'|'continuous'|null) and limit."
  },
  GetMotionLogSummary: {
    category: "optimization",
    parameters: ["filename"],
    resultFormat: "vendor-array",
    timeoutMs: 10000,
    notes: "Reads the summary JSON (including turn history array) for a saved motion log."
  },
  GetMotionLogCsv: {
    category: "optimization",
    parameters: ["filename", "maxRows"],
    defaults: { maxRows: 1000 },
    resultFormat: "vendor-array",
    timeoutMs: 15000,
    notes: "Reads frame telemetry CSV rows (downsampled to maxRows) for a saved motion log."
  }
};
