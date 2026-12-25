const test = require("node:test");
const assert = require("node:assert/strict");
const commands = require("../src/domain/commands/index.cjs");
const { validateCommand } = require("../src/domain/validateCommand.cjs");
const { createCommandService } = require("../src/services/commandService.cjs");
const { createRobotRepository } = require("../src/repositories/robotRepository.cjs");
const { robot, hardware } = require("./fixtures.cjs");

test("optimization read-only methods (Get*, List*, Validate*) are marked readOnly and writes are locked", () => {
  const readMethods = [
    "GetMotionConfigStatus", "GetContinuousProfiles", "GetWalkSettings",
    "GetRobotGeometryConfig", "ValidateRobotGeometryConfig", "ListRobotGeometryBackups",
    "GetArmBalanceConfig", "ValidateArmBalanceConfig", "ListArmBalanceBackups",
    "GetAHRSData", "GetMeasuredPoses", "GetParameterizedRecoveryStatus",
    "GetStandReferenceStatus", "GetServoSafetyConfig", "ListCalibrationBackups",
    "ListMotionLogs", "GetMotionLogSummary", "GetMotionLogCsv"
  ];
  const writeMethods = [
    "SetWalkSettings", "ResetWalkSettings", "WalkForward", "WalkBackward", "WalkLeft", "WalkRight",
    "SetRobotGeometryConfig", "RestoreRobotGeometryBackup",
    "PreviewArmBalancePose", "SetArmBalanceConfig", "RestoreArmBalanceBackup",
    "ResetAHRS", "TurnByAngle", "RecordMeasuredPose", "LeftFootTarget", "RightFootTarget",
    "ExecuteFootTargets", "TestStandUpRecovery", "SetServoSafetyLimits", "RestoreCalibrationBackup"
  ];
  for (const m of readMethods) assert.equal(commands[m].readOnly, true, `${m} must be readOnly`);
  for (const m of writeMethods) assert.equal(commands[m].readOnly, false, `${m} must not be readOnly`);
});

test("optimization parameter validation enforces safety and rejects malformed inputs", () => {
  // SetWalkSettings supports object form (including null Auto step) and positional 3-arg form
  assert.doesNotThrow(() => validateCommand("SetWalkSettings", [{ com_shift_duration_s: 0.4, lift_height_mm: 20, step_length_mm: null }]));
  assert.doesNotThrow(() => validateCommand("SetWalkSettings", [0.4, 20, null]));
  assert.throws(() => validateCommand("SetWalkSettings", [{ unknown_key: 1 }]), { code: "INVALID_PARAMS" });

  // TestStandUpRecovery requires literal true confirmation and front/back
  assert.doesNotThrow(() => validateCommand("TestStandUpRecovery", ["front", true]));
  assert.doesNotThrow(() => validateCommand("TestStandUpRecovery", ["back", true]));
  assert.throws(() => validateCommand("TestStandUpRecovery", ["front", false]), { code: "INVALID_PARAMS" });
  assert.throws(() => validateCommand("TestStandUpRecovery", ["side", true]), { code: "INVALID_PARAMS" });

  // TurnByAngle rejects zero and out-of-range
  assert.throws(() => validateCommand("TurnByAngle", [0]), { code: "INVALID_PARAMS" });
  assert.throws(() => validateCommand("TurnByAngle", [400]), { code: "INVALID_PARAMS" });

  // Path traversal rejected for backup & log filenames
  for (const bad of ["../secret.json", "sub/file.csv", "..\\x.json", ".hidden", ""]) {
    assert.throws(() => validateCommand("RestoreCalibrationBackup", [bad]), { code: "INVALID_PARAMS" });
    assert.throws(() => validateCommand("GetMotionLogSummary", [bad]), { code: "INVALID_PARAMS" });
    assert.throws(() => validateCommand("GetMotionLogCsv", [bad, 1000]), { code: "INVALID_PARAMS" });
  }

  // ExecuteFootTargets trims trailing default null durationMs
  assert.deepEqual(validateCommand("ExecuteFootTargets", [[0, 0, -175], [0, 0, -175]]).params, [[0, 0, -175], [0, 0, -175]]);
  assert.throws(() => validateCommand("ExecuteFootTargets", [null, null]), { code: "INVALID_PARAMS" });

  // SetServoSafetyLimits validates min < max when both non-null and allows null bounds
  assert.doesNotThrow(() => validateCommand("SetServoSafetyLimits", [{ joints: { left_knee: { offset_ticks: 0, safe_min_tick: null, safe_max_tick: null } } }]));
  assert.throws(() => validateCommand("SetServoSafetyLimits", [{ joints: { left_knee: { safe_min_tick: 600, safe_max_tick: 400 } } }]), { code: "INVALID_PARAMS" });
  assert.throws(() => validateCommand("SetServoSafetyLimits", [{ joints: {} }]), { code: "INVALID_PARAMS" });

  // ListArmBalanceBackups and ListRobotGeometryBackups take 0 params; ListCalibrationBackups defaults to [30]
  assert.deepEqual(validateCommand("ListArmBalanceBackups", []).params, []);
  assert.deepEqual(validateCommand("ListRobotGeometryBackups", []).params, []);
  assert.deepEqual(validateCommand("ListCalibrationBackups", []).params, [30]);
});

test("busy guard blocks concurrent writes while allowing read-only Optimization queries", async () => {
  const repository = createRobotRepository();
  repository.saveRobot(robot);
  let releaseWalk;
  const walkGate = new Promise(resolve => { releaseWalk = resolve; });

  const service = createCommandService({
    repository,
    callRobot: async (_ip, method) => {
      if (method === "GetHardwareConfig") return hardware;
      if (method === "WalkForward") {
        await walkGate;
        return [true, { completed: true }, method];
      }
      if (method === "GetMotionConfigStatus") return [true, { continuous_profiles_stale: false }, method];
      if (method === "ValidateRobotGeometryConfig") return [true, { valid: true, derived: { com_height_mm: 160 } }, method];
      if (method === "SetArmBalanceConfig") return [false, { error: "Robot is busy walking" }, method];
      return [true, {}, method];
    }
  });

  const walkPromise = service.sendCommand(robot.id, "WalkForward", [200]);
  // Read-only methods succeed concurrently while WalkForward holds the write lock
  const status = await service.sendCommand(robot.id, "GetMotionConfigStatus", []);
  assert.equal(status.continuous_profiles_stale, false);
  const validated = await service.sendCommand(robot.id, "ValidateRobotGeometryConfig", [{ gait: { zmp_ratio_limit: 0.85 } }]);
  assert.equal(validated.valid, true);

  // Concurrent write is rejected with ROBOT_BUSY
  await assert.rejects(() => service.sendCommand(robot.id, "TurnByAngle", [45]), { code: "ROBOT_BUSY" });

  releaseWalk();
  const walkRes = await walkPromise;
  assert.equal(walkRes.completed, true);

  // Pi vendor rejection preserves reason in error.details.reason
  await assert.rejects(
    () => service.sendCommand(robot.id, "SetArmBalanceConfig", [{ enabled: true }, {}]),
    err => err.code === "ROBOT_REJECTED" && /Robot is busy walking/.test(err.details?.reason || "")
  );
});
