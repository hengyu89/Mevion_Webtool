import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import vm from "node:vm";

const analyzerSource = await readFile(
  new URL("../js/page-modules/error-analyzer-tool.js", import.meta.url),
  "utf8"
);
const interlockCatalogSource = await readFile(new URL("../data/interlocks.js", import.meta.url), "utf8");
const context = vm.createContext({
  console,
  setTimeout,
  clearTimeout,
  window: {}
});
vm.runInContext(
  `${interlockCatalogSource}\n${analyzerSource}\nglobalThis.errorAnalyzerTestApi = { parseErrorAnalyzerFiles, highlightErrorAnalyzerMessage, filterErrorAnalyzerAlertsByLevel, getErrorAnalyzerLevelStatistics, getErrorAnalyzerNoteSummary, renderErrorAnalyzerNote, renderErrorAnalyzerMessages, formatErrorAnalyzerTimeRange, getSortedErrorAnalyzerAlerts };`,
  context
);

const header = "TC Timestamp,Severity,Source,Subsystem,Category,UTC Timestamp,Message Text,Extra Text";

test("Date sorting reverses calendar days while always keeping each day's events earliest first", () => {
  const alerts = [
    { id: "new-late", timestamp: "2026-11-18 16:00:00.000", ruleLabel: "A" },
    { id: "old-late", timestamp: "2025-12-31 23:59:59.000", endTimestamp: "2026-01-01 01:00:00.000", ruleLabel: "B" },
    { id: "mid-late", timestamp: "2026-01-01 16:00:00.000", ruleLabel: "A" },
    { id: "new-early", timestamp: "2026-11-18 08:00:00.000", ruleLabel: "B" },
    { id: "mid-early", timestamp: "2026-01-01 00:00:00.001", ruleLabel: "B" },
    { id: "old-early", timestamp: "2025-12-31 08:00:00.000", ruleLabel: "A" }
  ];
  const original = alerts.slice();
  const ids = (mode) => Array.from(context.errorAnalyzerTestApi.getSortedErrorAnalyzerAlerts(alerts, mode), a => a.id);
  assert.deepEqual(ids("date-asc"), ["old-early", "old-late", "mid-early", "mid-late", "new-early", "new-late"]);
  assert.deepEqual(ids("date-desc"), ["new-early", "new-late", "mid-early", "mid-late", "old-early", "old-late"]);
  assert.deepEqual(ids("time"), ids("date-asc"));
  assert.deepEqual(alerts, original);
});

test("Type grouping still sorts each type chronologically after adding Date modes", () => {
  const alerts = [
    { timestamp: "2026-11-18 16:00:00.000", ruleLabel: "A" },
    { timestamp: "2026-11-17 16:00:00.000", ruleLabel: "B" },
    { timestamp: "2026-11-17 08:00:00.000", ruleLabel: "A" },
    { timestamp: "2026-11-18 08:00:00.000", ruleLabel: "B" }
  ];
  for (const [mode, expected] of [["type-asc", [2, 0, 1, 3]], ["type-desc", [1, 3, 2, 0]]]) {
    assert.deepEqual(Array.from(context.errorAnalyzerTestApi.getSortedErrorAnalyzerAlerts(alerts, mode)), expected.map(i => alerts[i]));
  }
});

function aaCsv(events) {
  return makeCsv(events.map(([time, message, source = "ACM_SW"]) =>
    [`2026-05-14 12:31:${time}`, "INFO", source, "TEST", "NO_ERROR", "", message, "AA.cpp"]
      .map((value) => `"${value.replaceAll('"', '""')}"`).join(",")
  ));
}

const aaMotor = "Motor timeout has occurred. The following axes are still moving: 1|0000|0000|0000|0000, move seq: 0|1111|1100|0001|0100, overshoot seq: 0";
const aaC2g = "C2G (Node 17) target: -300 actual: -874 primary: -878 hs: -22848 C2G (Node 17)";
const aaPositionStop = "Logging Abnormal Termination Condition: AA_POSITION_MISMATCH in CLINICAL";
const aaLoadedStop = "Logging Abnormal Termination Condition: AA_SUBSYSTEM_LOADED in CLINICAL";

test("AA motor timeout decodes C2G and retains only its actual-position snapshot", async () => {
  const csv = aaCsv([
    ["48.068", aaMotor],
    ["48.135", "A (Node 1) target: -12154 actual: -12135 primary: -62231"],
    ["48.503", aaC2g], ["48.507", aaPositionStop, "MCC"]
  ]);
  const result = await context.errorAnalyzerTestApi.parseErrorAnalyzerFiles([mockFile("motor.csv", csv)]);
  assert.equal(result.alerts.length, 1);
  const alert = result.alerts[0];
  assert.equal(alert.note, "C2g Motor Timeout");
  assert.equal(alert.ruleLabel, "sAAPos");
  assert.equal(alert.timestamp, "2026-05-14 12:31:48.507");
  assert.deepEqual(Array.from(alert.messages), [aaMotor, aaC2g, aaPositionStop]);
  assert.match(context.errorAnalyzerTestApi.highlightErrorAnalyzerMessage(aaMotor, alert), /evidence-label">1\|0000\|0000\|0000\|0000<\/span>/);
  assert.match(context.errorAnalyzerTestApi.highlightErrorAnalyzerMessage(aaC2g, alert), /evidence-label">actual<\/span>/);
});

test("AA sync timeout preserves the causal sequence and nearby RF context without assigning an axis", async () => {
  const messages = [
    "No RF forward power detected for the last 3 seconds during beam ON",
    "Sync timeout has occurred.",
    "ACM Controller current state: BEAM ON, new state: ERROR/INVALID, error type: SYNC TIMEOUT",
    "Treatment stopped at pulse 1/2720 in 3972 msec. 1.2.3",
    "IL_ACM_CONTROLLER_LOADED became unsatisfied. Loaded: false. Config verified: true. Map verified: false. Translation verified: false. In READY/BEAM ON/PAUSE state: false",
    aaLoadedStop
  ];
  const csv = aaCsv([
    ["47.035", messages[0], "MCC"], ["47.846", messages[1]],
    ["47.851", messages[2]], ["47.853", messages[3]],
    ["48.273", aaC2g], ["48.375", messages[4], "MCC"], ["48.410", messages[5], "MCC"]
  ]);
  const result = await context.errorAnalyzerTestApi.parseErrorAnalyzerFiles([mockFile("sync.csv", csv)]);
  assert.equal(result.alerts.length, 1);
  assert.equal(result.alerts[0].note, "AA Sync Timeout");
  assert.equal(result.alerts[0].ruleLabel, "AA Timeout");
  assert.deepEqual(Array.from(result.alerts[0].messages), [messages[1], messages[0], ...messages.slice(2)]);
  const html = context.errorAnalyzerTestApi.renderErrorAnalyzerMessages(result.alerts[0]);
  const [preview, extra] = html.split('<div class="error-analyzer-message-extra" hidden>');
  assert.match(preview, /Sync timeout/);
  assert.match(preview, /AA_SUBSYSTEM_LOADED/);
  assert.doesNotMatch(preview, /No RF forward/);
  assert.match(extra, /此前 RF 上下文/);
});

test("AA loaded termination without sync evidence retains its original meaning", async () => {
  const result = await context.errorAnalyzerTestApi.parseErrorAnalyzerFiles([mockFile("unknown.csv", aaCsv([
    ["48.410", aaLoadedStop, "MCC"]
  ]))]);
  assert.equal(result.alerts.length, 1);
  assert.notEqual(result.alerts[0].note, "AA Sync Timeout");
  assert.equal(result.alerts[0].ruleLabel, "AA Not loaded");
  assert.equal(result.alerts[0].note, "Details unavailable");
  assert.deepEqual(Array.from(result.alerts[0].messages), [aaLoadedStop]);
});

test("AA evidence does not cross a previous termination inside the two-second window", async () => {
  const result = await context.errorAnalyzerTestApi.parseErrorAnalyzerFiles([mockFile("adjacent.csv", aaCsv([
    ["48.068", aaMotor], ["48.100", aaC2g], ["48.200", aaPositionStop, "MCC"],
    ["48.700", aaPositionStop, "MCC"]
  ]))]);
  assert.equal(result.alerts.length, 2);
  assert.equal(result.alerts[0].note, "C2g Motor Timeout");
  assert.deepEqual(Array.from(result.alerts[1].messages), [aaPositionStop]);
});

test("AA timeout evidence remains bounded by file, time, and ACM source", async () => {
  for (const [name, events, extra] of [
    ["stale", [["45.000", aaMotor], ["48.507", aaPositionStop, "MCC"]], []],
    ["other-source", [["48.068", aaMotor, "XYZ_SW"], ["48.507", aaPositionStop, "MCC"]], []],
    ["other-file", [["48.507", aaPositionStop, "MCC"]], [mockFile("other.csv", aaCsv([["48.068", aaMotor]]))]]
  ]) {
    const result = await context.errorAnalyzerTestApi.parseErrorAnalyzerFiles([
      mockFile(`${name}.csv`, aaCsv(events)), ...extra
    ]);
    assert.equal(result.alerts.length, 1, name);
    assert.deepEqual(Array.from(result.alerts[0].messages), [aaPositionStop], name);
  }
});

test("AA motor timeout supports multiple axes and does not decode move-sequence bits as failures", async () => {
  const multi = aaMotor.replace("1|0000|0000|0000|0000", "1|0000|0000|0000|0010");
  const b1 = "B1 (Node 2) target: -18056 actual: -18055 primary: 184891";
  const result = await context.errorAnalyzerTestApi.parseErrorAnalyzerFiles([mockFile("multi.csv", aaCsv([
    ["48.068", multi], ["48.158", b1], ["48.503", aaC2g], ["48.507", aaPositionStop, "MCC"]
  ]))]);
  assert.equal(result.alerts[0].note, "B1 / C2g Motor Timeout");
  assert.deepEqual(Array.from(result.alerts[0].messages), [multi, b1, aaC2g, aaPositionStop]);
});

test("AA axis snapshots before the timeout are not reused", async () => {
  const result = await context.errorAnalyzerTestApi.parseErrorAnalyzerFiles([mockFile("old-axis.csv", aaCsv([
    ["48.000", aaC2g], ["48.068", aaMotor], ["48.507", aaPositionStop, "MCC"]
  ]))]);
  assert.deepEqual(Array.from(result.alerts[0].messages), [aaMotor, aaPositionStop]);
});

test("AA standalone ERROR-46040 timeout uses fault bits and the matching axis without a termination", async () => {
  const timeout = "ERROR-46040: Adaptive Aperture timeout error on pulse 380 [Interrupt]";
  for (const [mask, axis, node] of [["0|0000|0000|0000|0001", "A", 1], ["0|0000|0000|0000|0100", "B2", 3]]) {
    const fault = aaMotor.replace("1|0000|0000|0000|0000", mask);
    const snapshot = `${axis} (Node ${node}) target: -300 actual: -874 primary: -878`;
    const result = await context.errorAnalyzerTestApi.parseErrorAnalyzerFiles([mockFile(`${axis}.csv`, aaCsv([
      ["48.000", fault], ["48.100", snapshot], ["57.000", timeout, "XYZ_SW"]
    ]))]);
    assert.equal(result.alerts.length, 1);
    assert.equal(result.alerts[0].note, `${axis} Motor Timeout`);
    assert.equal(result.alerts[0].ruleLabel, "sAAErr");
    assert.deepEqual(Array.from(result.alerts[0].messages), [fault, snapshot, timeout]);
  }
});

test("AA subsystem loaded uses the actual motor or controller failure, not a fixed sync label", async () => {
  for (const [root, note, axisRows] of [
    [aaMotor, "C2g Motor Timeout", [["48.100", aaC2g]]],
    ["ACM Controller current state: BEAM ON, new state: ERROR/INVALID, error type: AXIS MOVE FAILED", "AA AXIS MOVE FAILED", []]
  ]) {
    const result = await context.errorAnalyzerTestApi.parseErrorAnalyzerFiles([mockFile("loaded.csv", aaCsv([
      ["48.000", root], ...axisRows, ["48.410", aaLoadedStop, "MCC"]
    ]))]);
    assert.equal(result.alerts[0].note, note);
    assert.equal(result.alerts[0].ruleLabel, root === aaMotor ? "AA Timeout" : "AA Controller");
    assert.equal(result.alerts[0].messages[0], root);
    assert.equal(result.alerts[0].messages.at(-1), aaLoadedStop);
  }
});

test("AA timeout after loaded termination joins the same incident and retains sync evidence", async () => {
  const result = await context.errorAnalyzerTestApi.parseErrorAnalyzerFiles([mockFile("loaded-timeout.csv", aaCsv([
    ["48.000", "Sync timeout has occurred."], ["48.410", aaLoadedStop, "MCC"],
    ["57.000", "ERROR-46040: Adaptive Aperture timeout error on pulse 1 [Interrupt]", "XYZ_SW"]
  ]))]);
  assert.equal(result.alerts.length, 1);
  assert.equal(result.alerts[0].note, "AA Sync Timeout");
  assert.equal(result.alerts[0].ruleLabel, "AA Timeout");
  assert.equal(result.alerts[0].messages.length, 3);
});

const aaNotIdle = "Trying to start next treatment pulse from Motion Controller non-idle state:3. Waiting for axes to stop: 1|1111|1111|1111|1111. Still moving: 1|1111|0111|1111|1111";
const aaUnexpectedSync = "Sync signal received from XYZ when not expected.";
const aaWorkflow = "ACM Controller current state: BEAM ON, new state: ERROR/INVALID, error type: WORKFLOW ERROR";
const aaIrqB1 = "ACM interrupt received in error state. IRQ Status bits: 0|0000|0000|0000|0010";
const aaIrqC2g = "ACM interrupt received in error state. IRQ Status bits: 1|0000|0000|0000|0000";
const aaGenericTimeout = "ERROR-46040: Adaptive Aperture timeout error on pulse 9 [Interrupt]";

test("AA loaded workflows classify as timeout with direct subtypes and do not mistake the last IRQ for the failed axis", async () => {
  for (const [root, note] of [[aaNotIdle, "Motion not idle"], [aaUnexpectedSync, "Unexpected sync"]]) {
    const stopped = "Autosync (0 msec) treatment stopped at pulse 73/1275 in 2395 msec. test";
    const result = await context.errorAnalyzerTestApi.parseErrorAnalyzerFiles([mockFile("workflow.csv", aaCsv([
      ["47.000", root], ["47.003", aaWorkflow], ["47.005", stopped],
      ["47.010", aaIrqC2g], ["47.020", aaIrqB1], ["47.100", aaC2g],
      ["47.710", aaLoadedStop, "MCC"], ["57.000", aaGenericTimeout, "XYZ_SW"]
    ]))]);
    assert.equal(result.alerts.length, 1);
    const alert = result.alerts[0];
    assert.equal(alert.ruleLabel, "AA Timeout");
    assert.equal(alert.note, note);
    assert.equal(alert.level, "critical");
    assert.equal(alert.timestamp, "2026-05-14 12:31:47.710");
    for (const message of [root, aaWorkflow, stopped, aaIrqC2g, aaIrqB1, aaLoadedStop, aaGenericTimeout]) {
      assert.ok(alert.messages.includes(message), message);
    }
    assert.ok(!alert.messages.includes(aaC2g)); // No arbitrary last-IRQ axis snapshot.
    const [preview, extra] = context.errorAnalyzerTestApi.renderErrorAnalyzerMessages(alert)
      .split('<div class="error-analyzer-message-extra" hidden>');
    assert.match(preview, root === aaNotIdle ? /Motion Controller non-idle/ : /Sync signal received/);
    assert.match(preview, /WORKFLOW ERROR/);
    assert.match(preview, /ERROR-46040/);
    assert.doesNotMatch(preview, /IRQ Status/);
    assert.match(extra, /IRQ Status/);
    assert.match(extra, /AA_SUBSYSTEM_LOADED/);
    assert.match(extra, /stopped at pulse 73\/1275/);
  }
});

test("AA workflow and IRQ classifications do not invent timeout or a single failed axis", async () => {
  for (const [events, label, note] of [
    [[["47.000", aaNotIdle], ["47.003", aaWorkflow]], "AA Workflow", "Motion not idle"],
    [[["47.000", aaIrqC2g], ["47.010", aaIrqB1], ["47.020", aaWorkflow]], "AA Controller", "AA WORKFLOW ERROR"],
    [[["47.000", aaIrqC2g], ["47.010", aaIrqB1]], "AA Interrupt", "IRQ: 2 axes"],
    [[["47.000", aaIrqB1]], "AA Interrupt", "B1 IRQ"]
  ]) {
    const result = await context.errorAnalyzerTestApi.parseErrorAnalyzerFiles([mockFile("partial-loaded.csv", aaCsv([
      ...events, ["47.710", aaLoadedStop, "MCC"]
    ]))]);
    assert.equal(result.alerts.length, 1);
    assert.equal(result.alerts[0].ruleLabel, label);
    assert.equal(result.alerts[0].note, note);
    assert.doesNotMatch(result.alerts[0].note, /AA Fault|Pos Mismatch|Timeout/);
  }
});

test("AA loaded workflow classification respects evidence source, file, and time boundaries", async () => {
  for (const [events, files] of [
    [[["44.000", aaNotIdle]], []],
    [[["47.000", aaNotIdle, "XYZ_SW"]], []],
    [[], [mockFile("other.csv", aaCsv([["47.000", aaNotIdle]]))]]
  ]) {
    const result = await context.errorAnalyzerTestApi.parseErrorAnalyzerFiles([
      mockFile("loaded.csv", aaCsv([...events, ["47.710", aaLoadedStop, "MCC"]])), ...files
    ]);
    assert.equal(result.alerts.length, 1);
    assert.equal(result.alerts[0].ruleLabel, "AA Not loaded");
    assert.deepEqual(Array.from(result.alerts[0].messages), [aaLoadedStop]);
  }
  const late = await context.errorAnalyzerTestApi.parseErrorAnalyzerFiles([mockFile("late.csv", aaCsv([
    ["40.000", aaNotIdle], ["40.710", aaLoadedStop, "MCC"], ["54.000", aaGenericTimeout, "XYZ_SW"]
  ]))]);
  assert.equal(late.alerts.length, 2);
  assert.equal(late.alerts[0].ruleLabel, "AA Workflow");
  assert.equal(late.alerts[1].ruleLabel, "sAAErr");
});

test("AA zero moving-axis mask does not borrow axes from move sequence or snapshots", async () => {
  const zero = aaMotor.replace("1|0000|0000|0000|0000", "0|0000|0000|0000|0000");
  const result = await context.errorAnalyzerTestApi.parseErrorAnalyzerFiles([mockFile("zero.csv", aaCsv([
    ["48.000", zero], ["48.100", aaC2g], ["48.410", aaPositionStop, "MCC"]
  ]))]);
  assert.equal(result.alerts[0].note, "AA Motor Timeout");
  assert.deepEqual(Array.from(result.alerts[0].messages), [zero, aaPositionStop]);
});

test("AA timeout with a fresh fault does not attach to an older terminated incident", async () => {
  const timeout = "ERROR-46040: Adaptive Aperture timeout error on pulse 380 [Interrupt]";
  const result = await context.errorAnalyzerTestApi.parseErrorAnalyzerFiles([mockFile("fresh.csv", aaCsv([
    ["40.000", aaPositionStop, "MCC"], ["45.000", aaMotor],
    ["45.100", aaC2g], ["50.000", timeout, "XYZ_SW"]
  ]))]);
  assert.equal(result.alerts.length, 2);
  assert.deepEqual(Array.from(result.alerts[0].messages), [aaPositionStop]);
  assert.deepEqual(Array.from(result.alerts[1].messages), [aaMotor, aaC2g, timeout]);
});

test("AA fault bits map all 17 axes from right to left and export only matching snapshots", async () => {
  const axes = ["A", "B1", "B2", "C1A", "C1B", "C1C", "C1D", "C1E", "C1F", "C1G", "C2A", "C2B", "C2C", "C2D", "C2E", "C2F", "C2G"];
  for (let index = 0; index < axes.length; index += 1) {
    const bits = (2 ** index).toString(2).padStart(17, "0");
    const mask = [bits[0], bits.slice(1, 5), bits.slice(5, 9), bits.slice(9, 13), bits.slice(13)].join("|");
    const snapshots = axes.map((axis, node) => `${axis} (Node ${node + 1}) target: -300 actual: -874 primary: -878`);
    for (const root of [
      `Position mismatch error: ${mask}`,
      aaMotor.replace("1|0000|0000|0000|0000", mask)
    ]) {
      const result = await context.errorAnalyzerTestApi.parseErrorAnalyzerFiles([mockFile("axis.csv", aaCsv([
        ["48.000", root], ...snapshots.map((message) => ["48.100", message]),
        ["48.410", aaPositionStop, "MCC"]
      ]))]);
      const displayAxis = axes[index].replace(/^C([12])([A-G])$/, (_, group, leaf) => `C${group}${leaf.toLowerCase()}`);
      assert.equal(result.alerts.length, 1, mask);
      assert.ok(result.alerts[0].note.startsWith(`${displayAxis} `), mask);
      assert.deepEqual(Array.from(result.alerts[0].messages), [root, snapshots[index], aaPositionStop], mask);
    }
  }
});

function makeCsv(rows) {
  return [header, ...rows].join("\n");
}

function mockFile(name, text) {
  return { name, text: async () => text };
}

const cvDetail = "Error with Calibration verification of B2 (Node 3). Expected index position: 30130 ct. Measured: 30175 ct.";
const cvMask = "Some axes did not pass calibration verification (0 = fail): 1|1111|1111|1111|1011";
const cvController = "ACM Controller current state: INITIALIZE, new state: ERROR/INVALID, error type: CALIBRATION VERIFICATION FAILED";
const cvStart = "Calibration verification routine started on elmos. Moving to safe HS...";
const cvCompleted = "Calibration verification completed.";
const cvInterlock = "IL_AA_ERROR became unsatisfied. Homing/Config/Calibration/Motor: failure. Motor status: success. Motor feedback: 1|1111|1111|1111|1111";

test("AA CV groups a failed routine, decodes zero as B2 failure, and shows measured-minus-expected delta", async () => {
  const result = await context.errorAnalyzerTestApi.parseErrorAnalyzerFiles([mockFile("cv.csv", aaCsv([
    ["19.000", cvStart], ["27.169", cvDetail], ["28.976", cvCompleted],
    ["28.990", cvMask], ["29.016", cvController], ["29.040", cvInterlock, "MCC"]
  ]))]);
  assert.equal(result.alerts.length, 1);
  const alert = result.alerts[0];
  assert.equal(alert.ruleLabel, "AA CV Fail");
  assert.equal(alert.note, "B2 CV Fail");
  assert.equal(alert.level, "warning");
  assert.equal(alert.timestamp, "2026-05-14 12:31:27.169");
  assert.deepEqual(Array.from(alert.messages), [cvDetail, cvMask, cvController, cvInterlock]);
  const rendered = context.errorAnalyzerTestApi.highlightErrorAnalyzerMessage(cvDetail, alert);
  assert.match(rendered, /evidence-label">B2<\/span>/);
  assert.match(rendered, /evidence-label">30130 ct<\/span>/);
  assert.match(rendered, /evidence-label">30175 ct<\/span>/);
  assert.match(rendered, /Δ\(实测−期望\): \+45 ct/);
  assert.match(context.errorAnalyzerTestApi.renderErrorAnalyzerNote(alert), /B2 Δ \+45 ct/);
  const [preview, extra] = context.errorAnalyzerTestApi.renderErrorAnalyzerMessages(alert)
    .split('<div class="error-analyzer-message-extra" hidden>');
  assert.match(preview, /CALIBRATION VERIFICATION FAILED/);
  assert.doesNotMatch(preview, /Motor feedback/);
  assert.match(extra, /Motor feedback/);
  assert.ok(!alert.endTimestamp); // No recovery or downtime inferred from completion.
});

test("AA CV pass, reset, and uninitialized CV Pass zero do not become failures", async () => {
  const result = await context.errorAnalyzerTestApi.parseErrorAnalyzerFiles([mockFile("normal.csv", aaCsv([
    ["19.000", cvStart], ["20.000", "Passed CV of C1A (Node 4). Expected HS: -22753 ct. Actual: -22753 ct. CV tol.: 600 ct."],
    ["21.000", cvCompleted], ["22.000", "Reset: Calibration verification interrupted during motor extension"],
    ["23.000", "ACM Status change. State: IDLE, error type:OK, CV Pass: 0", "TC_SERVICE"],
    ["24.000", cvInterlock, "MCC"]
  ]))]);
  assert.equal(result.alerts.length, 0);
});

test("AA CV supports multiple failed axes and HS values with an explicit tolerance", async () => {
  const leaf = "Failed CV of C1A (Node 4). Expected HS: -22753 ct. Actual: -23400 ct. CV tol.: 600 ct.";
  const mask = cvMask.replace("1111|1011", "1111|0011"); // B2 and C1a fail.
  const result = await context.errorAnalyzerTestApi.parseErrorAnalyzerFiles([mockFile("multi-cv.csv", aaCsv([
    ["27.000", cvDetail], ["28.000", leaf], ["29.000", mask]
  ]))]);
  assert.equal(result.alerts.length, 1);
  assert.equal(result.alerts[0].note, "B2 / C1a CV Fail");
  const html = context.errorAnalyzerTestApi.highlightErrorAnalyzerMessage(leaf, result.alerts[0]);
  assert.match(html, /Δ\(实测−期望\): -647 ct/);
  assert.match(html, /CV tol\.: <span class="error-analyzer-evidence-label">600 ct/);
  assert.match(context.errorAnalyzerTestApi.renderErrorAnalyzerNote(result.alerts[0]), /B2 Δ \+45 ct \/ C1a Δ -647 ct/);
});

test("AA CV pass-mask zero decodes every one of the 17 axes without borrowing fault-mask polarity", async () => {
  const axes = ["A", "B1", "B2", ...[1, 2].flatMap((group) => [..."abcdefg"].map((leaf) => `C${group}${leaf}`))];
  for (const [index, axis] of axes.entries()) {
    const bits = "1".repeat(17).split("");
    bits[16 - index] = "0";
    const mask = `${bits[0]}|${bits.slice(1).join("").match(/.{4}/g).join("|")}`;
    const message = cvMask.replace(/1\|[01|]+$/, mask);
    const result = await context.errorAnalyzerTestApi.parseErrorAnalyzerFiles([mockFile("cv-axis.csv", aaCsv([["27.000", message]]))]);
    assert.equal(result.alerts.length, 1, mask);
    assert.equal(result.alerts[0].note, `${axis} CV Fail`, mask);
    assert.doesNotMatch(context.errorAnalyzerTestApi.renderErrorAnalyzerNote(result.alerts[0]), /Δ/);
  }
});

test("AA CV failure remains visible with only a detail, a mask, or controller failure", async () => {
  for (const [message, note] of [[cvDetail, "B2 CV Fail"], [cvMask, "B2 CV Fail"], [cvController, "AA CV Fail"]]) {
    const result = await context.errorAnalyzerTestApi.parseErrorAnalyzerFiles([mockFile("partial.csv", aaCsv([["27.000", message]]))]);
    assert.equal(result.alerts.length, 1);
    assert.equal(result.alerts[0].note, note);
    assert.deepEqual(Array.from(result.alerts[0].messages), [message]);
  }
});

test("AA CV repeated attempts stay separate even with missing start or summary messages", async () => {
  for (const boundary of [[], [["28.000", cvStart]], [["28.000", "Reset: Calibration verification interrupted during motor extension"]]]) {
    const result = await context.errorAnalyzerTestApi.parseErrorAnalyzerFiles([mockFile("retry.csv", aaCsv([
      ["27.000", cvDetail], ...boundary, ["29.000", cvDetail.replace("30175", "30177")]
    ]))]);
    assert.equal(result.alerts.length, 2);
  }
});

test("AA CV groups do not cross file, time, or source boundaries", async () => {
  const api = context.errorAnalyzerTestApi;
  const byFile = await api.parseErrorAnalyzerFiles([
    mockFile("a.csv", aaCsv([["27.000", cvDetail]])), mockFile("b.csv", aaCsv([["28.000", cvMask]]))
  ]);
  assert.equal(byFile.alerts.length, 2);
  const byTime = await api.parseErrorAnalyzerFiles([mockFile("late.csv", aaCsv([["10.000", cvDetail], ["50.000", cvMask]]))]);
  assert.equal(byTime.alerts.length, 2);
  const wrongSource = await api.parseErrorAnalyzerFiles([mockFile("wrong-source.csv", aaCsv([
    ["27.000", cvDetail, "XYZ_SW"], ["28.000", cvMask, "TC_SERVICE"]
  ]))]);
  assert.equal(wrongSource.alerts.length, 0);
});

test("HALO split-date AA CV is equivalent to the same Bomgar failure", async () => {
  const bomgar = aaCsv([["27.169", cvDetail], ["28.990", cvMask], ["29.016", cvController]]);
  const halo = ["TC Date,TC Timestamp,Severity,Source,Subsystem,Category,MCC Date,MCC Timestamp,Message Text,Extra Text,Code Line",
    ...[["27.169", cvDetail], ["28.990", cvMask], ["29.016", cvController]].map(([time, message]) =>
      `2026-05-14,12:31:${time},INFO,ACM_SW,TEST,NO_ERROR,2000-01-01,00:00:00.000,"${message}",AA.cpp,`
    )
  ].join("\n");
  const api = context.errorAnalyzerTestApi;
  assert.deepEqual(await api.parseErrorAnalyzerFiles([mockFile("same.csv", halo)]),
    await api.parseErrorAnalyzerFiles([mockFile("same.csv", bomgar)]));
});

test("HALO separate TC Date and TC Timestamp matches full datetimes across midnight and unordered rows", async () => {
  const events = [
    ["2026-11-06", "00:00:00.440", "Ordinary start", "TC_SERVICE"],
    ["2026-11-07", "00:00:00.000", aaPositionStop, "MCC"],
    ["2026-11-06", "23:59:59.100", "Position mismatch error: 0|0000|0000|0000|1000", "ACM_SW"],
    ["2026-11-06", "23:59:59.200", "C1A (Node 4) target: -300 err.: -1101 curr.: -400", "ACM_SW"],
    ["2026-11-07", "00:00:09.000", "ERROR-46040: Adaptive Aperture timeout error on pulse 1 [Interrupt]", "XYZ_SW"],
    ["2026-11-07", "23:59:59.900", "Ordinary end", "TC_SERVICE"]
  ];
  const encode = (row) => row.map((value) => `"${String(value).replaceAll('"', '""')}"`).join(",");
  const split = ["TC Date,TC Timestamp,Severity,Source,Subsystem,Category,MCC Date,MCC Timestamp,Message Text,Extra Text,Code Line,Order Index",
    ...events.map(([date, time, message, source]) => encode([date, time, "INFO", source, "TEST", "NO_ERROR", "2000-01-01", "01:00:00.000", message, "AA.cpp", 42, 0]))
  ].join("\n");
  const full = ["TC Datetime,Severity,Source,Subsystem,Category,MCC Datetime,Message Text,Extra Text,Code Line",
    ...events.map(([date, time, message, source]) => encode([`${date} ${time}`, "INFO", source, "TEST", "NO_ERROR", "2000-01-01 01:00:00.000", message, "AA.cpp", 42]))
  ].join("\n");
  const api = context.errorAnalyzerTestApi;
  const actual = await api.parseErrorAnalyzerFiles([mockFile("HALO.csv", split)]);
  const expected = await api.parseErrorAnalyzerFiles([mockFile("HALO.csv", full)]);
  assert.deepEqual(actual, expected);
  assert.equal(actual.alerts.length, 1);
  assert.equal(actual.alerts[0].note, "C1a Pos Mismatch");
  assert.equal(actual.alerts[0].messages.length, 4);
  assert.equal(actual.alerts[0].extra, "AA.cpp: 42");
  assert.equal(actual.timeRange.start, "2026-11-06 00:00:00.440");
  assert.equal(actual.timeRange.end, "2026-11-07 23:59:59.900");
});

test("HALO split time supports reordered columns and keeps same clock times on different dates distinct", async () => {
  const csv = [
    "Message Text,MCC Date,TC Timestamp,Category,Source,TC Date,Severity",
    `"${aaPositionStop}",2000-01-01,12:00:00.000,NO_ERROR,MCC,2026-11-06,INFO`,
    `"${aaPositionStop}",2000-01-01,12:00:00.000,NO_ERROR,MCC,2026-11-07,INFO`
  ].join("\n");
  const result = await context.errorAnalyzerTestApi.parseErrorAnalyzerFiles([mockFile("reordered.csv", csv)]);
  assert.deepEqual(Array.from(result.alerts, (alert) => alert.timestamp), [
    "2026-11-06 12:00:00.000", "2026-11-07 12:00:00.000"
  ]);
});

test("HALO TC Date does not get prepended to an already complete TC Timestamp", async () => {
  const csv = [
    "TC Date,TC Timestamp,Category,Message Text",
    `2000-01-01,2026-11-06 12:00:00.000,NO_ERROR,"${aaPositionStop}"`
  ].join("\n");
  const result = await context.errorAnalyzerTestApi.parseErrorAnalyzerFiles([mockFile("full.csv", csv)]);
  assert.equal(result.alerts[0].timestamp, "2026-11-06 12:00:00.000");
});

test("time-only TC timestamps without TC Date report an error instead of borrowing MCC date", async () => {
  for (const [headerText, row] of [
    ["TC Timestamp,MCC Date,Category,Message Text", `12:00:00.000,2026-11-06,NO_ERROR,"${aaPositionStop}"`],
    ["TC Date,TC Timestamp,Category,Message Text", `,12:00:00.000,NO_ERROR,"${aaPositionStop}"`]
  ]) {
    await assert.rejects(context.errorAnalyzerTestApi.parseErrorAnalyzerFiles([
      mockFile("missing-date.csv", `${headerText}\n${row}`)
    ]), /missing-date\.csv.*TC Date/);
  }
});

test("parses headerless TCLogger rollover files without dropping their first row", async () => {
  const regularCsv = makeCsv([
    '2026-07-17 23:12:20.000,WARNING,MCC,GO,DEVICE_ERROR,2026-07-17 15:12:20.000,"GO: Ctrl: Error detected = MOTION_ERROR_GALIL_INVALID_BG_WHILE_DISABLED (88).",Galil.cpp'
  ]);
  const headerlessRollover =
    '2026-07-17 23:17:26.251,INFO,MCC,STATE_MANAGER,NO_ERROR,2026-07-17 15:17:26.251,"Logging Abnormal Termination Condition: TREATMENT_TIME_LIMIT in CLINICAL",WorkflowManager.cpp';

  const result = await context.errorAnalyzerTestApi.parseErrorAnalyzerFiles([
    mockFile("TCLogger-with-header.csv", regularCsv),
    mockFile("TCLogger-rollover.csv", headerlessRollover)
  ]);

  assert.equal(result.parsedRows, 2);
  assert.equal(result.alerts.length, 2);
  assert.ok(result.alerts.some((alert) => alert.ruleLabel === "Galil Disabled"));
  assert.ok(result.alerts.some((alert) => alert.ruleLabel === "dTime"));
});

test("fast candidate filtering preserves quoted multiline CSV records and row numbers", async () => {
  const csv = makeCsv([
    '2026-07-17 23:12:20.000,INFO,MCC,TEST,NO_ERROR,2026-07-17 15:12:20.000,"Ordinary message, with ""quoted"" detail\ncontinued on the next line",Test.cpp',
    '2026-07-17 23:17:26.251,INFO,MCC,STATE_MANAGER,NO_ERROR,2026-07-17 15:17:26.251,"Logging Abnormal Termination Condition: TREATMENT_TIME_LIMIT in CLINICAL",WorkflowManager.cpp'
  ]);

  const result = await context.errorAnalyzerTestApi.parseErrorAnalyzerFiles([
    mockFile("TCLogger-multiline.csv", csv)
  ]);

  assert.equal(result.parsedRows, 2);
  assert.equal(result.alerts.length, 1);
  assert.equal(result.alerts[0].ruleLabel, "dTime");
  assert.equal(result.alerts[0].rowIndex, 2);
});

test("reports the full log time range including ordinary skipped records", async () => {
  const csv = makeCsv([
    '2026-06-01 00:00:01.100,INFO,MCC,TEST,NO_ERROR,2026-05-31 16:00:01.100,"Ordinary first message",Test.cpp',
    '2026-06-15 12:00:00.000,INFO,MCC,STATE_MANAGER,NO_ERROR,2026-06-15 04:00:00.000,"Logging Abnormal Termination Condition: BEAM_KEY in SERVICE",WorkflowManager.cpp',
    '2026-06-30 23:59:58.900,INFO,MCC,TEST,NO_ERROR,2026-06-30 15:59:58.900,"Ordinary final message",Test.cpp'
  ]);

  const result = await context.errorAnalyzerTestApi.parseErrorAnalyzerFiles([
    mockFile("TCLogger-range.csv", csv)
  ]);

  assert.equal(result.timeRange.start, "2026-06-01 00:00:01.100");
  assert.equal(result.timeRange.end, "2026-06-30 23:59:58.900");
  assert.equal(
    context.errorAnalyzerTestApi.formatErrorAnalyzerTimeRange(result.timeRange),
    "2026年6月1日 00:00 – 6月30日 23:59"
  );
});

test("identifies the malformed file when a batch cannot be parsed", async () => {
  await assert.rejects(
    context.errorAnalyzerTestApi.parseErrorAnalyzerFiles([
      mockFile("valid.csv", makeCsv([])),
      mockFile("broken-rollover.csv", "not,a,TCLogger,record")
    ]),
    /broken-rollover\.csv：CSV 中未找到/
  );
});

test("HALO aliases preserve local time, multiline CSV, code lines and unordered time ranges", async () => {
  const csv = [
    "TC Datetime,Severity,Source,Subsystem,Category,MCC Datetime,Message Text,Extra Text,Code Line",
    '2026-08-31 10:00:00.000,INFO,MCC,TEST,NO_ERROR,2026-08-31 02:00:00.000,"Ordinary message with ""quotes""\n2029-01-01 00:00:00.000,embedded text",test.cpp,1',
    '2026-08-31 12:00:00.000,INFO,MCC,TEST,NO_ERROR,2026-08-31 04:00:00.000,Ordinary final event,test.cpp,2',
    '2026-08-31 11:00:00.000,INFO,MCC,STATE_MANAGER,NO_ERROR,2026-08-31 03:00:00.000,Logging Abnormal Termination Condition: TREATMENT_TIME_LIMIT in CLINICAL,WorkflowManager.cpp,1007',
    '1970-01-01 08:00:00.000,INFO,MCC,TEST,NO_ERROR,1970-01-01 00:00:00.000,Clock not initialized,test.cpp,3',
    '2026-08-31 07:00:00.000,INFO,MCC,TEST,NO_ERROR,2026-08-30 23:00:00.000,Ordinary first event,test.cpp,4'
  ].join("\n");
  const result = await context.errorAnalyzerTestApi.parseErrorAnalyzerFiles([mockFile("HALO.csv", csv)]);
  assert.equal(result.parsedRows, 5);
  assert.equal(result.alerts.length, 1);
  assert.equal(result.timeRange.start, "2026-08-31 07:00:00.000");
  assert.equal(result.timeRange.end, "2026-08-31 12:00:00.000");
  assert.equal(result.alerts[0].timestamp, "2026-08-31 11:00:00.000");
  assert.equal(result.alerts[0].extra, "WorkflowManager.cpp: 1007");
});

test("merges ERROR-46018 with its range-shifter abnormal termination", async () => {
  const csv = makeCsv([
    '2026-07-22 16:20:07.043,WARNING,XYZ_SW,XYZ_PCM,DEVICE_ERROR,2026-07-22 08:20:07.043,"ERROR-46018: Plate motion error on pulse 2755. Plate motion error on plate(s) 17. [Interrupt]",XYZ_Controller.cpp',
    '2026-07-22 16:20:07.238,INFO,MCC,STATE_MANAGER,NO_ERROR,2026-07-22 08:20:07.238,"Logging Abnormal Termination Condition: RANGE_SHIFTER_PLATE_MOTION in CLINICAL",WorkflowManager.cpp'
  ]);

  const result = await context.errorAnalyzerTestApi.parseErrorAnalyzerFiles([mockFile("TCLogger.csv", csv)]);

  assert.equal(result.alerts.length, 1);
  assert.equal(result.alerts[0].ruleLabel, "sRSPos");
  assert.equal(result.alerts[0].level, "critical");
  assert.equal(result.alerts[0].note, "Range shifter plate motion");
  assert.equal(result.alerts[0].messages.length, 2);
  assert.match(result.alerts[0].messages[0], /ERROR-46018/);
  assert.match(result.alerts[0].messages[1], /RANGE_SHIFTER_PLATE_MOTION/);
  assert.match(result.alerts[0].source, /XYZ_SW \/ XYZ_PCM/);
  assert.match(result.alerts[0].source, /MCC \/ STATE_MANAGER/);
});

test("merges ERROR-4057 with its dose-position termination and emphasizes its values", async () => {
  const csv = makeCsv([
    '2026-07-01 22:04:23.894,WARNING,DOSY_SW,DOSY_PCM,DEVICE_ERROR,2026-07-01 14:04:23.894,"ERROR-4057: Average error for layer 2 (-2.26866mm) is outside tolerance window of [-2, 2]",DOS_Controller.cpp',
    '2026-07-01 22:04:24.134,INFO,MCC,STATE_MANAGER,NO_ERROR,2026-07-01 14:04:24.134,"Logging Abnormal Termination Condition: DOSE_POSITION in CLINICAL",WorkflowManager.cpp'
  ]);

  const result = await context.errorAnalyzerTestApi.parseErrorAnalyzerFiles([mockFile("TCLogger.csv", csv)]);

  assert.equal(result.alerts.length, 1);
  assert.equal(result.alerts[0].ruleLabel, "dPos");
  assert.equal(result.alerts[0].level, "critical");
  assert.equal(result.alerts[0].incidentKind, "dosePosition");
  assert.equal(result.alerts[0].note, "Dose position / DOS Y");
  assert.equal(
    context.errorAnalyzerTestApi.getErrorAnalyzerNoteSummary(result.alerts[0]),
    "Dose position / DOS Y"
  );
  assert.match(
    context.errorAnalyzerTestApi.renderErrorAnalyzerNote(result.alerts[0]),
    /error-analyzer-note-main">Dose position<\/span><span class="error-analyzer-note-axis">DOS Y<\/span>/
  );
  assert.equal(result.alerts[0].messages.length, 2);

  const html = context.errorAnalyzerTestApi.highlightErrorAnalyzerMessage(
    result.alerts[0].messages[0],
    result.alerts[0]
  );
  assert.match(html, /Average error for layer <span class="error-analyzer-evidence-label">2<\/span>/);
  assert.match(html, /\(<span class="error-analyzer-measured-value">-2\.26866mm<\/span>\)/);
  assert.match(
    html,
    /tolerance window of <span class="error-analyzer-threshold-value">\[-2, 2\]<\/span>/
  );
});

test("labels a merged dPos incident with its DOS X source", async () => {
  const csv = makeCsv([
    '2026-07-01 22:04:23.894,WARNING,DOSX_SW,DOSX_PCM,DEVICE_ERROR,2026-07-01 14:04:23.894,"ERROR-4057: Average error for layer 4 (2.1mm) is outside tolerance window of [-2, 2]",DOS_Controller.cpp',
    '2026-07-01 22:04:24.134,INFO,MCC,STATE_MANAGER,NO_ERROR,2026-07-01 14:04:24.134,"Logging Abnormal Termination Condition: DOSE_POSITION in CLINICAL",WorkflowManager.cpp'
  ]);

  const result = await context.errorAnalyzerTestApi.parseErrorAnalyzerFiles([
    mockFile("TCLogger.csv", csv)
  ]);

  assert.equal(result.alerts.length, 1);
  assert.equal(result.alerts[0].ruleLabel, "dPos");
  assert.equal(result.alerts[0].note, "Dose position / DOS X");
});

test("merges different DOS X and DOS Y gross-position details with one dPos termination", async () => {
  const csv = makeCsv([
    '2026-06-15 06:49:13.309,WARNING,DOSX_SW,DOSX_PCM,DEVICE_ERROR,2026-06-14 22:49:13.309,"ERROR-4051: Beam gross position check error on pulse 0: US Expected = 2, US Actual = 13, DS Expected = 6, DS Actual = 29, US Tol = 2 strips, DS Tol = 2 strips [Interrupt]",DOS_Controller.cpp',
    '2026-06-15 06:49:13.323,WARNING,DOSY_SW,DOSY_PCM,DEVICE_ERROR,2026-06-14 22:49:13.323,"ERROR-4051: Beam gross position check error on pulse 0: US Expected = 3, US Actual = 15, DS Expected = 7, DS Actual = 31, US Tol = 2 strips, DS Tol = 2 strips [Interrupt]",DOS_Controller.cpp',
    '2026-06-15 06:49:13.442,INFO,MCC,STATE_MANAGER,NO_ERROR,2026-06-14 22:49:13.442,"Logging Abnormal Termination Condition: DOSE_POSITION in SERVICE",WorkflowManager.cpp'
  ]);

  const result = await context.errorAnalyzerTestApi.parseErrorAnalyzerFiles([
    mockFile("TCLogger.csv", csv)
  ]);

  assert.equal(result.alerts.length, 1);
  assert.equal(result.alerts[0].ruleLabel, "dPos");
  assert.equal(result.alerts[0].level, "service");
  assert.equal(result.alerts[0].incidentKind, "dosePosition");
  assert.equal(result.alerts[0].note, "Dose position / DOS X / DOS Y");
  assert.equal(result.alerts[0].messages.length, 3);
  assert.match(result.alerts[0].messages[0], /US Expected = 2/);
  assert.match(result.alerts[0].messages[1], /US Expected = 3/);
  assert.match(result.alerts[0].messages[2], /DOSE_POSITION in SERVICE/);
});

test("keeps dTime only for treatment time limit terminations", async () => {
  const csv = makeCsv([
    '2026-07-22 07:48:12.294,INFO,MCC,STATE_MANAGER,NO_ERROR,2026-07-21 23:48:12.294,"Logging Abnormal Termination Condition: TREATMENT_TIME_LIMIT in CLINICAL",WorkflowManager.cpp'
  ]);

  const result = await context.errorAnalyzerTestApi.parseErrorAnalyzerFiles([mockFile("TCLogger.csv", csv)]);

  assert.equal(result.alerts.length, 1);
  assert.equal(result.alerts[0].ruleLabel, "dTime");
  assert.equal(result.alerts[0].note, "Prescription Time");
});

test("merges the Beam-On limit detail into dTime", async () => {
  const csv = makeCsv([
    '2026-07-22 07:48:12.229,WARNING,MCC,DOS_MCC,DEVICE_ERROR,2026-07-21 23:48:12.229,"Beam-On time of 109.095s exceeds maximum of 109s",DOS_ControlManager.cpp',
    '2026-07-22 07:48:12.294,INFO,MCC,STATE_MANAGER,NO_ERROR,2026-07-21 23:48:12.294,"Logging Abnormal Termination Condition: TREATMENT_TIME_LIMIT in CLINICAL",WorkflowManager.cpp'
  ]);

  const result = await context.errorAnalyzerTestApi.parseErrorAnalyzerFiles([mockFile("TCLogger.csv", csv)]);

  assert.equal(result.alerts.length, 1);
  assert.equal(result.alerts[0].ruleLabel, "dTime");
  assert.equal(result.alerts[0].incidentKind, "treatmentTimeLimit");
  assert.equal(result.alerts[0].messages.length, 2);
  assert.match(result.alerts[0].messages[0], /109\.095s/);

  const html = context.errorAnalyzerTestApi.highlightErrorAnalyzerMessage(
    result.alerts[0].messages[0],
    result.alerts[0]
  );
  assert.equal((html.match(/error-analyzer-measured-value/g) || []).length, 1);
  assert.equal((html.match(/error-analyzer-threshold-value/g) || []).length, 1);
});

test("emphasizes the affected range-shifter plates but not the error code", () => {
  const html = context.errorAnalyzerTestApi.highlightErrorAnalyzerMessage(
    "ERROR-46018: Plate motion error on pulse 2755. Plate motion error on plate(s) 17. [Interrupt]",
    { ruleId: "clinicalStop", ruleLabel: "sRSPos", level: "critical" }
  );

  assert.match(html, /^ERROR-46018:/);
  assert.doesNotMatch(html, /error-analyzer-\w+-token">ERROR-46018<\/span>/);
  assert.match(html, /error-analyzer-evidence-label">plate\(s\) 17<\/span>/);
  assert.doesNotMatch(html, /error-analyzer-evidence-label">Plate motion error/);
});

test("emphasizes every affected range-shifter plate in a multi-plate list", () => {
  const html = context.errorAnalyzerTestApi.highlightErrorAnalyzerMessage(
    "ERROR-46018: Plate motion error on pulse 0. Plate motion error on plate(s) 1, 2, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 17. [Interrupt]",
    { ruleId: "clinicalStop", ruleLabel: "sRSPos", level: "critical" }
  );

  assert.match(
    html,
    /error-analyzer-evidence-label">plate\(s\) 1, 2, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 17<\/span>/
  );
});

test("emphasizes only FAIL in the RS CV final result", () => {
  const html = context.errorAnalyzerTestApi.highlightErrorAnalyzerMessage(
    "Range Shifter calibration check finished. Final result: FAIL",
    { ruleId: "errorCode", ruleLabel: "sRSPos", incidentKind: "rsCalibrationVerification" }
  );

  assert.match(html, /Final result: <span class="error-analyzer-warning-token">FAIL<\/span>/);
  assert.doesNotMatch(html, /error-analyzer-warning-token">Final result/);
});

test("classifies ERROR-46037 as RS CV and links a delayed final FAIL", async () => {
  const fillerRows = Array.from(
    { length: 12 },
    (_, index) =>
      `2026-07-06 11:22:${String(9 + Math.floor(index / 4)).padStart(2, "0")}.${String(index * 37).padStart(3, "0")},INFO,MCC,null,NO_ERROR,2026-07-06 03:22:00.000,"Unrelated row ${index}",test.cpp`
  );
  const csv = makeCsv([
    '2026-07-06 11:22:08.002,WARNING,XYZ_SW,XYZ_PCM,DEVICE_ERROR,2026-07-06 03:22:08.002,"ERROR-46037: Plate 8 did NOT reach target for OUT {Pot Expected: 0.468V} {Pot Actuals: 9.373V, 9.395V} :FAIL",XYZ_Controller.cpp',
    ...fillerRows,
    '2026-07-06 11:22:12.644,INFO,XYZ_SW,XYZ_PCM,NO_ERROR,2026-07-06 03:22:12.644,"Range Shifter calibration check finished. Final result: FAIL",XYZ_Controller.cpp'
  ]);

  const result = await context.errorAnalyzerTestApi.parseErrorAnalyzerFiles([mockFile("TCLogger.csv", csv)]);

  assert.equal(result.alerts.length, 1);
  assert.equal(result.alerts[0].ruleLabel, "sRSPos");
  assert.equal(result.alerts[0].note, "CV failed");
  assert.equal(result.alerts[0].messages.length, 2);
  assert.match(result.alerts[0].message, /ERROR-46037/);
  assert.match(result.alerts[0].message, /Final result: FAIL/);
});

test("groups a multi-plate RS CV failure and keeps the final FAIL in the three-line preview", async () => {
  const plateRows = Array.from({ length: 13 }, (_, index) => {
    const plate = index + 2;
    const milliseconds = String(268 + index * 2).padStart(3, "0");
    return `2026-07-17 19:00:07.${milliseconds},WARNING,XYZ_SW,XYZ_PCM,DEVICE_ERROR,2026-07-17 11:00:07.${milliseconds},"ERROR-46036: Plate ${plate} did NOT reach target for IN {Pot Expected: 9.432V} {Pot Actuals: 0.745V, 0.781V} :FAIL",XYZ_Controller.cpp`;
  });
  const csv = makeCsv([
    ...plateRows,
    '2026-07-17 19:00:07.301,INFO,XYZ_SW,XYZ_PCM,NO_ERROR,2026-07-17 11:00:07.301,"Range Shifter calibration check finished. Final result: FAIL",XYZ_Controller.cpp'
  ]);

  const result = await context.errorAnalyzerTestApi.parseErrorAnalyzerFiles([
    mockFile("TCLogger.csv", csv)
  ]);

  assert.equal(result.alerts.length, 1);
  assert.equal(result.alerts[0].ruleLabel, "sRSPos");
  assert.equal(result.alerts[0].incidentKind, "rsCalibrationVerification");
  assert.equal(result.alerts[0].note, "CV failed × 13");
  assert.equal(
    context.errorAnalyzerTestApi.getErrorAnalyzerNoteSummary(result.alerts[0]),
    "CV failed × 13"
  );
  assert.equal(result.alerts[0].messages.length, 14);
  assert.match(result.alerts[0].messages[0], /Plate 2/);
  assert.match(result.alerts[0].messages[1], /Plate 3/);
  assert.match(result.alerts[0].messages[2], /Final result: FAIL/);
  assert.match(result.alerts[0].messages[3], /Plate 4/);

  const html = context.errorAnalyzerTestApi.renderErrorAnalyzerMessages(result.alerts[0]);
  const preview = html.split('<div class="error-analyzer-message-extra"')[0];
  assert.match(preview, /Plate 2/);
  assert.match(preview, /Plate 3/);
  assert.match(preview, /Final result: <span class="error-analyzer-warning-token">FAIL<\/span>/);
  assert.doesNotMatch(preview, /Plate 4/);
  assert.match(html, /data-message-count="14"/);
});

test("merges pulse retry with a clinical XYZ termination", async () => {
  const csv = makeCsv([
    '2026-07-06 17:34:58.712,WARNING,XYZ_SW,XYZ_PCM,RANGE_ERROR,2026-07-06 09:34:58.712,"ERROR-46029: Pulse Retry limit error (40 retries) on pulse 1003 [Interrupt]",XYZ_Controller.cpp',
    '2026-07-06 17:34:59.056,INFO,MCC,STATE_MANAGER,NO_ERROR,2026-07-06 09:34:59.056,"Logging Abnormal Termination Condition: XYZ_SUBSYSTEM_LOADED in CLINICAL",WorkflowManager.cpp'
  ]);

  const result = await context.errorAnalyzerTestApi.parseErrorAnalyzerFiles([mockFile("TCLogger.csv", csv)]);

  assert.equal(result.alerts.length, 1);
  assert.equal(result.alerts[0].ruleLabel, "sXYZLd");
  assert.equal(result.alerts[0].level, "critical");
  assert.equal(result.alerts[0].incidentKind, "pulseRetry");
  assert.equal(result.alerts[0].note, "Pulse retry limit");
  assert.equal(result.alerts[0].messages.length, 2);
});

test("keeps service-mode pulse retry visible and gray", async () => {
  const csv = makeCsv([
    '2026-07-06 23:33:41.749,WARNING,XYZ_SW,XYZ_PCM,RANGE_ERROR,2026-07-06 15:33:41.749,"ERROR-46029: Pulse Retry limit error (40 retries) on pulse 1 [Interrupt]",XYZ_Controller.cpp',
    '2026-07-06 23:33:42.016,INFO,MCC,STATE_MANAGER,NO_ERROR,2026-07-06 15:33:42.016,"Logging Abnormal Termination Condition: XYZ_SUBSYSTEM_LOADED in SERVICE",WorkflowManager.cpp'
  ]);

  const result = await context.errorAnalyzerTestApi.parseErrorAnalyzerFiles([mockFile("TCLogger.csv", csv)]);

  assert.equal(result.alerts.length, 1);
  assert.equal(result.alerts[0].ruleLabel, "sXYZLd");
  assert.equal(result.alerts[0].level, "service");
  assert.equal(result.alerts[0].incidentKind, "pulseRetry");
  assert.equal(result.alerts[0].note, "Pulse retry limit");
  assert.equal(result.alerts[0].messages.length, 2);
});

test("merges a PHYSICS pulse retry termination as sXYZLd", async () => {
  const csv = makeCsv([
    '2025-01-03 10:42:10.601,WARNING,XYZ_SW,XYZ_PCM,DEVICE_ERROR,2025-01-03 02:42:10.601,"ERROR-46029: Pulse Retry limit error (40 retries) on pulse 1 [Interrupt]",XYZ_Controller.cpp',
    '2025-01-03 10:42:10.891,INFO,MCC,STATE_MANAGER,NO_ERROR,2025-01-03 02:42:10.891,"Logging Abnormal Termination Condition: XYZ_SUBSYSTEM_LOADED in PHYSICS",WorkflowManager.cpp'
  ]);

  const result = await context.errorAnalyzerTestApi.parseErrorAnalyzerFiles([
    mockFile("TCLogger.csv", csv)
  ]);

  assert.equal(result.alerts.length, 1);
  assert.equal(result.alerts[0].ruleLabel, "sXYZLd");
  assert.equal(result.alerts[0].level, "warning");
  assert.equal(result.alerts[0].incidentKind, "pulseRetry");
  assert.equal(result.alerts[0].note, "Pulse retry limit");
  assert.equal(result.alerts[0].messages.length, 2);
  assert.match(result.alerts[0].messages[0], /ERROR-46029/);
  assert.match(result.alerts[0].messages[1], /XYZ_SUBSYSTEM_LOADED in PHYSICS/);

  const highlighted = context.errorAnalyzerTestApi.highlightErrorAnalyzerMessage(
    result.alerts[0].messages[1],
    result.alerts[0]
  );
  assert.match(
    highlighted,
    /error-analyzer-warning-token">XYZ_SUBSYSTEM_LOADED<\/span> in PHYSICS/
  );
});

test("keeps standalone service-mode terminations visible", async () => {
  const csv = makeCsv([
    '2026-07-06 23:40:00.000,INFO,MCC,STATE_MANAGER,NO_ERROR,2026-07-06 15:40:00.000,"Logging Abnormal Termination Condition: BEAM_KEY in SERVICE",WorkflowManager.cpp'
  ]);

  const result = await context.errorAnalyzerTestApi.parseErrorAnalyzerFiles([mockFile("TCLogger.csv", csv)]);

  assert.equal(result.alerts.length, 1);
  assert.equal(result.alerts[0].ruleLabel, "hBKey");
  assert.equal(result.alerts[0].level, "service");
  assert.equal(result.alerts[0].note, "Beam Enable Key");
});

test("folds consecutive service Beam key events and starts a new group after another alert", async () => {
  const firstCsv = makeCsv([
    '2026-07-11 16:21:38.957,INFO,MCC,STATE_MANAGER,NO_ERROR,2026-07-11 08:21:38.957,"Logging Abnormal Termination Condition: BEAM_KEY in SERVICE",WorkflowManager.cpp',
    '2026-07-11 16:30:10.837,INFO,MCC,STATE_MANAGER,NO_ERROR,2026-07-11 08:30:10.837,"Logging Abnormal Termination Condition: BEAM_KEY in SERVICE",WorkflowManager.cpp'
  ]);
  const secondCsv = makeCsv([
    '2026-07-11 16:32:16.316,INFO,MCC,STATE_MANAGER,NO_ERROR,2026-07-11 08:32:16.316,"Logging Abnormal Termination Condition: BEAM_KEY in SERVICE",WorkflowManager.cpp',
    '2026-07-11 16:34:00.716,INFO,MCC,STATE_MANAGER,NO_ERROR,2026-07-11 08:34:00.716,"Logging Abnormal Termination Condition: BEAM_KEY in SERVICE",WorkflowManager.cpp',
    '2026-07-11 19:47:59.009,WARNING,MCC,GO,DEVICE_ERROR,2026-07-11 11:47:59.009,"GO: Ctrl: Error detected = MOTION_ERROR_GALIL_INVALID_BG_WHILE_DISABLED (88).",Galil.cpp',
    '2026-07-11 19:50:56.854,INFO,MCC,STATE_MANAGER,NO_ERROR,2026-07-11 11:50:56.854,"Logging Abnormal Termination Condition: BEAM_KEY in SERVICE",WorkflowManager.cpp',
    '2026-07-11 19:54:23.033,INFO,MCC,STATE_MANAGER,NO_ERROR,2026-07-11 11:54:23.033,"Logging Abnormal Termination Condition: BEAM_KEY in SERVICE",WorkflowManager.cpp',
    '2026-07-11 19:58:27.813,INFO,MCC,STATE_MANAGER,NO_ERROR,2026-07-11 11:58:27.813,"Logging Abnormal Termination Condition: BEAM_KEY in SERVICE",WorkflowManager.cpp',
    '2026-07-11 20:01:50.692,INFO,MCC,STATE_MANAGER,NO_ERROR,2026-07-11 12:01:50.692,"Logging Abnormal Termination Condition: BEAM_KEY in SERVICE",WorkflowManager.cpp'
  ]);

  const result = await context.errorAnalyzerTestApi.parseErrorAnalyzerFiles([
    mockFile("TCLogger-1.csv", firstCsv),
    mockFile("TCLogger-2.csv", secondCsv)
  ]);

  assert.equal(result.alerts.length, 3);
  assert.equal(result.alerts[0].incidentKind, "serviceBeamKeyRun");
  assert.equal(result.alerts[0].note, "Beam key × 4");
  assert.equal(result.alerts[0].timestamp, "2026-07-11 16:21:38.957");
  assert.equal(result.alerts[0].endTimestamp, "2026-07-11 16:34:00.716");
  assert.equal(result.alerts[0].messages.length, 4);
  assert.equal(result.alerts[1].ruleLabel, "Galil Disabled");
  assert.equal(result.alerts[2].incidentKind, "serviceBeamKeyRun");
  assert.equal(result.alerts[2].note, "Beam key × 4");
  assert.match(
    context.errorAnalyzerTestApi.renderErrorAnalyzerMessages(result.alerts[0]),
    /data-message-count="4"/
  );
});

test("folds consecutive ERROR-46019 reports into an SM cooling incident", async () => {
  const csv = makeCsv([
    '2026-07-11 22:58:04.548,WARNING,XYZ_SW,XYZ_PCM,DEVICE_ERROR,2026-07-11 14:58:04.548,"ERROR-46019: Pressure Transducer error on pulse 24750, value = 19.9988 PSI, limits [20.0003 PSI, 29.9997 PSI] [Interrupt]",XYZ_Controller.cpp',
    '2026-07-11 22:58:04.629,INFO,MCC,null,NO_ERROR,2026-07-11 14:58:04.629,"IL_SCANNING_MAGNET_COOLING became LATCHED. (Type 2)",interlock_manager.cpp',
    '2026-07-11 22:58:34.550,WARNING,XYZ_SW,XYZ_PCM,DEVICE_ERROR,2026-07-11 14:58:34.550,"ERROR-46019: Pressure Transducer error on pulse 24750, value = 19.8889 PSI, limits [20.0003 PSI, 29.9997 PSI] [Interrupt]",XYZ_Controller.cpp',
    '2026-07-11 22:59:04.518,WARNING,XYZ_SW,XYZ_PCM,DEVICE_ERROR,2026-07-11 14:59:04.518,"ERROR-46019: Pressure Transducer error on pulse 24750, value = 19.8187 PSI, limits [20.0003 PSI, 29.9997 PSI] [Interrupt]",XYZ_Controller.cpp',
    '2026-07-11 22:59:34.522,WARNING,XYZ_SW,XYZ_PCM,DEVICE_ERROR,2026-07-11 14:59:34.522,"ERROR-46019: Pressure Transducer error on pulse 24750, value = 19.7195 PSI, limits [20.0003 PSI, 29.9997 PSI] [Interrupt]",XYZ_Controller.cpp',
    '2026-07-11 23:49:20.198,WARNING,XYZ_SW,XYZ_PCM,DEVICE_ERROR,2026-07-11 15:49:20.198,"ERROR-46019: Pressure Transducer error on pulse 24750, value = 19.9988 PSI, limits [20.0003 PSI, 29.9997 PSI] [Interrupt]",XYZ_Controller.cpp'
  ]);

  const result = await context.errorAnalyzerTestApi.parseErrorAnalyzerFiles([mockFile("TCLogger.csv", csv)]);

  assert.equal(result.alerts.length, 1);
  assert.equal(result.alerts[0].ruleLabel, "wSMSt");
  assert.equal(result.alerts[0].incidentKind, "smCoolingRun");
  assert.equal(result.alerts[0].note, "SM Cooling × 5");
  assert.equal(result.alerts[0].timestamp, "2026-07-11 22:58:04.548");
  assert.equal(result.alerts[0].endTimestamp, "2026-07-11 23:49:20.198");
  assert.equal(result.alerts[0].messages.length, 5);
  assert.equal(
    context.errorAnalyzerTestApi.getErrorAnalyzerNoteSummary(result.alerts[0]),
    "SM Cooling × 5"
  );
  assert.match(
    context.errorAnalyzerTestApi.renderErrorAnalyzerMessages(result.alerts[0]),
    /data-message-count="5"/
  );

  const highlighted = context.errorAnalyzerTestApi.highlightErrorAnalyzerMessage(
    result.alerts[0].messages[0],
    result.alerts[0]
  );
  assert.match(highlighted, /error-analyzer-measured-value">19\.9988 PSI<\/span>/);
  assert.match(
    highlighted,
    /error-analyzer-threshold-value">\[20\.0003 PSI, 29\.9997 PSI\]<\/span>/
  );
});

test("monitors and folds Heap Free warnings while keeping critical alerts red", async () => {
  const warningRows = Array.from(
    { length: 4 },
    (_, index) =>
      `2025-01-03 15:09:${String(7 + index * 11).padStart(2, "0")}.291,WARNING,MCC,null,TASK_ERROR,2025-01-03 07:09:00.000,"Heap Free WARNING in RTP (cim_manager_heap_stats): 6.033066 MB. Recommend adjustment to 155.969994 MB.",heap_util.h`
  );
  const csv = makeCsv([
    ...warningRows,
    '2025-01-03 15:10:00.000,CRITICAL,MCC,null,TASK_ERROR,2025-01-03 07:10:00.000,"Heap Free CRITICAL in RTP (cim_manager_heap_stats): 3.125 MB. Recommend adjustment to 155.969994 MB.",heap_util.h'
  ]);

  const result = await context.errorAnalyzerTestApi.parseErrorAnalyzerFiles([
    mockFile("TCLogger.csv", csv)
  ]);

  assert.equal(result.alerts.length, 2);
  assert.equal(result.alerts[0].ruleLabel, "Heap WARN");
  assert.equal(result.alerts[0].level, "warning");
  assert.equal(result.alerts[0].note, "CIM Heap Free × 4");
  assert.equal(result.alerts[0].incidentKind, "heapFreeWarningRun");
  assert.equal(result.alerts[0].messages.length, 4);
  assert.equal(result.alerts[0].endTimestamp, "2025-01-03 15:09:40.291");
  assert.match(
    context.errorAnalyzerTestApi.renderErrorAnalyzerMessages(result.alerts[0]),
    /data-message-count="4"/
  );

  assert.equal(result.alerts[1].ruleLabel, "Heap CRIT");
  assert.equal(result.alerts[1].level, "critical");
  assert.equal(result.alerts[1].note, "CIM Heap Free");

  const highlighted = context.errorAnalyzerTestApi.highlightErrorAnalyzerMessage(
    result.alerts[1].message,
    result.alerts[1]
  );
  assert.match(highlighted, /error-analyzer-critical-token">CRITICAL<\/span>/);
  assert.match(
    highlighted,
    /error-analyzer-evidence-label">\(cim_manager_heap_stats\)<\/span>/
  );
  assert.match(highlighted, /error-analyzer-measured-value">3\.125 MB<\/span>/);
  assert.match(
    highlighted,
    /error-analyzer-threshold-value">155\.969994 MB<\/span>/
  );
});

test("groups a Kuka communications outage through recovery and final clear", async () => {
  const csv = makeCsv([
    '2026-07-21 10:24:20.747,INFO,MCC,TREATMENT_SPACE,NO_ERROR,2026-07-21 02:24:20.747,"IL_PLC_TO_KUKA_COMMS became unsatisfied (KRC4 mode). CIM PCM Online=FALSE, Kuka Online=FALSE",treatment_space_control.cpp',
    '2026-07-21 10:24:20.772,INFO,MCC,null,NO_ERROR,2026-07-21 02:24:20.772,"IL_PLC_TO_KUKA_COMMS became LATCHED. (Type 2)",interlock_manager.cpp',
    '2026-07-21 10:25:43.687,INFO,TC_SERVICE,null,NO_ERROR,2026-07-21 02:25:43.687,"PTS250_DEVICE_KUKA_KRL_SW is ONLINE",DeviceHeartbeatDataPlugin.cpp',
    '2026-07-21 10:25:43.753,INFO,MCC,TREATMENT_SPACE,NO_ERROR,2026-07-21 02:25:43.753,"IL_PLC_TO_KUKA_COMMS became satisfied (KRC4 mode).",treatment_space_control.cpp',
    '2026-07-21 10:25:49.798,INFO,MCC,null,NO_ERROR,2026-07-21 02:25:49.798,"IL_PLC_TO_KUKA_COMMS became UN-LATCHED",interlock_manager.cpp'
  ]);

  const result = await context.errorAnalyzerTestApi.parseErrorAnalyzerFiles([mockFile("TCLogger.csv", csv)]);

  assert.equal(result.alerts.length, 1);
  assert.equal(result.alerts[0].ruleLabel, "cCchHB");
  assert.equal(result.alerts[0].level, "warning");
  assert.equal(result.alerts[0].note, "Kuka Offline");
  assert.equal(result.alerts[0].timestamp, "2026-07-21 10:24:20.772");
  assert.equal(result.alerts[0].messages.length, 2);
  assert.equal(result.alerts[0].endTimestamp, "2026-07-21 10:25:49.798");
  assert.match(result.alerts[0].messages[0], /became LATCHED/);
  assert.match(result.alerts[0].messages.at(-1), /became UN-LATCHED/);
});

test("waits for recovery before accepting the final Kuka communications clear", async () => {
  const csv = makeCsv([
    '2026-07-21 21:25:32.410,INFO,MCC,TREATMENT_SPACE,NO_ERROR,2026-07-21 13:25:32.410,"IL_PLC_TO_KUKA_COMMS became unsatisfied (KRC4 mode). CIM PCM Online=FALSE, Kuka Online=FALSE",treatment_space_control.cpp',
    '2026-07-21 21:25:32.415,INFO,MCC,null,NO_ERROR,2026-07-21 13:25:32.415,"IL_PLC_TO_KUKA_COMMS became LATCHED. (Type 2)",interlock_manager.cpp',
    '2026-07-21 21:26:23.239,INFO,MCC,null,NO_ERROR,2026-07-21 13:26:23.239,"IL_PLC_TO_KUKA_COMMS became UN-LATCHED",interlock_manager.cpp',
    '2026-07-21 21:26:23.239,INFO,MCC,null,NO_ERROR,2026-07-21 13:26:23.239,"IL_PLC_TO_KUKA_COMMS became LATCHED. (Type 2)",interlock_manager.cpp',
    '2026-07-21 21:26:51.384,INFO,MCC,TREATMENT_SPACE,NO_ERROR,2026-07-21 13:26:51.384,"IL_PLC_TO_KUKA_COMMS became satisfied (KRC4 mode).",treatment_space_control.cpp',
    '2026-07-21 21:26:51.401,INFO,TC_SERVICE,null,NO_ERROR,2026-07-21 13:26:51.401,"PTS250_DEVICE_KUKA_KRL_SW is ONLINE",DeviceHeartbeatDataPlugin.cpp',
    '2026-07-21 21:26:57.004,INFO,MCC,null,NO_ERROR,2026-07-21 13:26:57.004,"IL_PLC_TO_KUKA_COMMS became UN-LATCHED",interlock_manager.cpp'
  ]);

  const result = await context.errorAnalyzerTestApi.parseErrorAnalyzerFiles([mockFile("TCLogger.csv", csv)]);

  assert.equal(result.alerts.length, 1);
  assert.equal(result.alerts[0].endTimestamp, "2026-07-21 21:26:57.004");
  assert.equal(result.alerts[0].messages.filter((message) => /UN-LATCHED/.test(message)).length, 1);
  assert.equal(result.alerts[0].messages.filter((message) => /became LATCHED/.test(message)).length, 1);
});

test("uses recovery as a fallback when the selected logs have no Kuka clear", async () => {
  const csv = makeCsv([
    '2026-07-05 09:16:14.776,INFO,MCC,TREATMENT_SPACE,NO_ERROR,2026-07-05 01:16:14.776,"IL_PLC_TO_KUKA_COMMS became unsatisfied (KRC4 mode). CIM PCM Online=FALSE, Kuka Online=FALSE",treatment_space_control.cpp',
    '2026-07-05 09:16:14.791,INFO,MCC,null,NO_ERROR,2026-07-05 01:16:14.791,"IL_PLC_TO_KUKA_COMMS became LATCHED. (Type 2)",interlock_manager.cpp',
    '2026-07-05 09:17:42.781,INFO,MCC,TREATMENT_SPACE,NO_ERROR,2026-07-05 01:17:42.781,"IL_PLC_TO_KUKA_COMMS became satisfied (KRC4 mode).",treatment_space_control.cpp'
  ]);
  const result = await context.errorAnalyzerTestApi.parseErrorAnalyzerFiles([mockFile("TCLogger.csv", csv)]);
  assert.equal(result.alerts.length, 1);
  assert.equal(result.alerts[0].timestamp, "2026-07-05 09:16:14.791");
  assert.equal(result.alerts[0].endTimestamp, "2026-07-05 09:17:42.781");
  assert.match(result.alerts[0].messages[0], /became LATCHED/);
  assert.match(result.alerts[0].messages[1], /became satisfied/);
});

test("uses unsatisfied as a fallback when the selected logs have no Kuka latch", async () => {
  const csv = makeCsv([
    '2026-07-05 09:37:50.511,INFO,MCC,TREATMENT_SPACE,NO_ERROR,2026-07-05 01:37:50.511,"IL_PLC_TO_KUKA_COMMS became unsatisfied (KRC4 mode). CIM PCM Online=FALSE, Kuka Online=FALSE",treatment_space_control.cpp',
    '2026-07-05 09:39:08.301,INFO,MCC,TREATMENT_SPACE,NO_ERROR,2026-07-05 01:39:08.301,"IL_PLC_TO_KUKA_COMMS became satisfied (KRC4 mode).",treatment_space_control.cpp',
    '2026-07-05 09:42:09.310,INFO,MCC,null,NO_ERROR,2026-07-05 01:42:09.310,"IL_PLC_TO_KUKA_COMMS became UN-LATCHED",interlock_manager.cpp'
  ]);

  const result = await context.errorAnalyzerTestApi.parseErrorAnalyzerFiles([mockFile("TCLogger.csv", csv)]);

  assert.equal(result.alerts.length, 1);
  assert.equal(result.alerts[0].timestamp, "2026-07-05 09:37:50.511");
  assert.equal(result.alerts[0].endTimestamp, "2026-07-05 09:42:09.310");
  assert.match(result.alerts[0].messages[0], /became unsatisfied/);
  assert.match(result.alerts[0].messages[1], /became UN-LATCHED/);
});

function kukaRow(time, state) {
  const messages = {
    down: "IL_PLC_TO_KUKA_COMMS became unsatisfied (KRC4 mode). CIM PCM Online=FALSE, Kuka Online=FALSE",
    latch: "IL_PLC_TO_KUKA_COMMS became LATCHED. (Type 2)",
    up: "IL_PLC_TO_KUKA_COMMS became satisfied (KRC4 mode).",
    clear: "IL_PLC_TO_KUKA_COMMS became UN-LATCHED"
  };
  return `2026-08-31 ${time},INFO,MCC,TREATMENT_SPACE,NO_ERROR,2026-08-31 ${time},"${messages[state]}",test.cpp`;
}

test("keeps all four communications drops inside the August 31 latch as one outage", async () => {
  const rows = [
    kukaRow("17:38:09.614", "down"), kukaRow("17:38:09.664", "latch"),
    kukaRow("17:38:11.004", "up"), kukaRow("17:38:15.614", "down"),
    kukaRow("17:38:18.404", "up"), kukaRow("17:38:23.604", "down"),
    kukaRow("17:38:28.004", "up"), kukaRow("17:38:32.609", "down"),
    '2026-08-31 17:39:00.000,INFO,MCC,STATE_MANAGER,NO_ERROR,2026-08-31 09:39:00.000,"Logging Abnormal Termination Condition: TREATMENT_TIME_LIMIT in CLINICAL",test.cpp',
    kukaRow("17:39:46.004", "up"), kukaRow("17:39:53.914", "clear")
  ];
  const result = await context.errorAnalyzerTestApi.parseErrorAnalyzerFiles([mockFile("sample.csv", makeCsv(rows))]);
  const outages = result.alerts.filter((alert) => alert.incidentKind === "kukaCommsOutage");
  assert.equal(outages.length, 1);
  assert.equal(outages[0].timestamp, "2026-08-31 17:38:09.664");
  assert.equal(outages[0].endTimestamp, "2026-08-31 17:39:53.914");
  assert.equal(outages[0].relatedRows, 10);
  assert.equal(outages[0].messages.length, 2);
  assert.match(outages[0].messages[0], /became LATCHED/);
  assert.match(outages[0].messages[1], /became UN-LATCHED/);
  assert.ok(result.alerts.some((alert) => alert.ruleLabel === "dTime"));
});

test("pairs latch-only boundaries across rollover files even beyond ten minutes", async () => {
  const result = await context.errorAnalyzerTestApi.parseErrorAnalyzerFiles([
    mockFile("later.csv", kukaRow("18:10:00.000", "clear")),
    mockFile("earlier.csv", makeCsv([kukaRow("17:38:09.664", "latch")]))
  ]);
  assert.equal(result.alerts.length, 1);
  assert.equal(result.alerts[0].timestamp, "2026-08-31 17:38:09.664");
  assert.equal(result.alerts[0].endTimestamp, "2026-08-31 18:10:00.000");
  assert.equal(result.alerts[0].messages.length, 2);
});

test("does not merge two complete latch cycles", async () => {
  const result = await context.errorAnalyzerTestApi.parseErrorAnalyzerFiles([mockFile("sample.csv", makeCsv([
    kukaRow("17:38:00.000", "latch"), kukaRow("17:39:00.000", "clear"),
    kukaRow("17:40:00.000", "latch"), kukaRow("17:41:00.000", "clear")
  ]))]);
  assert.equal(result.alerts.length, 2);
  assert.equal(result.alerts[0].endTimestamp, "2026-08-31 17:39:00.000");
  assert.equal(result.alerts[1].timestamp, "2026-08-31 17:40:00.000");
});

test("does not report an earlier recovery as the end after communications drop again", async () => {
  const result = await context.errorAnalyzerTestApi.parseErrorAnalyzerFiles([mockFile("sample.csv", makeCsv([
    kukaRow("17:38:00.000", "latch"), kukaRow("17:39:00.000", "up"),
    kukaRow("17:40:00.000", "down")
  ]))]);
  assert.equal(result.alerts.length, 1);
  assert.equal(result.alerts[0].endTimestamp, "");
  assert.equal(result.alerts[0].messages.length, 1);
});

test("a new latch separates incidents when the previous clear is missing", async () => {
  const result = await context.errorAnalyzerTestApi.parseErrorAnalyzerFiles([mockFile("sample.csv", makeCsv([
    kukaRow("17:38:00.000", "latch"), kukaRow("17:39:00.000", "up"),
    kukaRow("17:40:00.000", "latch"), kukaRow("17:41:00.000", "clear")
  ]))]);
  assert.equal(result.alerts.length, 2);
  assert.equal(result.alerts[0].endTimestamp, "2026-08-31 17:39:00.000");
  assert.equal(result.alerts[1].timestamp, "2026-08-31 17:40:00.000");
});

test("keeps separate recovery cycles when neither latch boundary is logged", async () => {
  const result = await context.errorAnalyzerTestApi.parseErrorAnalyzerFiles([mockFile("sample.csv", makeCsv([
    kukaRow("17:38:00.000", "down"), kukaRow("17:39:00.000", "up"),
    kukaRow("17:40:00.000", "down"), kukaRow("17:41:00.000", "up")
  ]))]);
  assert.equal(result.alerts.length, 2);
  assert.equal(result.alerts[0].endTimestamp, "2026-08-31 17:39:00.000");
  assert.equal(result.alerts[1].endTimestamp, "2026-08-31 17:41:00.000");
});

test("loads the complete 37022R13 catalog and SAF19-JA4 descriptions", () => {
  const catalog = context.window.MevionInterlockCatalog;
  assert.equal(catalog.entries.length, 131);
  assert.equal(catalog.entries[0].ref, 1);
  assert.equal(catalog.entries.at(-1).ref, 131);

  const beamKey = catalog.entries.find((entry) => entry.code === "hBKey");
  assert.equal(beamKey.enumId, "IL_FACILITY_BEAM_KEY");
  assert.equal(beamKey.guideName, "Beam Enable Key");
  assert.match(beamKey.guideSatisfiedCondition, /Beam Enable key is enabled/i);
});

test("filters Clinical, Warning, and Service independently", () => {
  const alerts = [{ level: "critical" }, { level: "warning" }, { level: "service" }];
  const visible = context.errorAnalyzerTestApi.filterErrorAnalyzerAlertsByLevel(alerts, {
    critical: true,
    warning: false,
    service: true
  });
  assert.deepEqual(
    Array.from(visible, (alert) => alert.level),
    ["critical", "service"]
  );
});

test("filters the table by an exact displayed Type label", () => {
  const alerts = [
    { level: "critical", ruleLabel: "dPos" },
    { level: "warning", typeLabels: ["sAAPos", "sAAErr"] },
    { level: "service", ruleLabel: "hBKey" }
  ];
  const visible = context.errorAnalyzerTestApi.filterErrorAnalyzerAlertsByLevel(
    alerts,
    { critical: true, warning: true, service: true },
    "sAAPos"
  );

  assert.equal(visible.length, 1);
  assert.deepEqual(Array.from(visible[0].typeLabels), ["sAAPos", "sAAErr"]);
});

test("uses the exact code for an unmapped error", async () => {
  const csv = makeCsv([
    '2026-07-06 23:42:46.905,WARNING,DOSX_SW,DOSX_PCM,DEVICE_ERROR,2026-07-06 15:42:46.905,"ERROR-4074: Hardware fault is present as determined by externally monitored signals",DOS_Controller.cpp'
  ]);

  const result = await context.errorAnalyzerTestApi.parseErrorAnalyzerFiles([mockFile("TCLogger.csv", csv)]);

  assert.equal(result.alerts.length, 1);
  assert.equal(result.alerts[0].ruleLabel, "ERROR-4074");
  assert.equal(result.alerts[0].note, "DOS X");
});

test("merges matching DOS Y and DOS X reports into one event", async () => {
  const message =
    "ERROR-4055: No charge measured in layer: cannot calculate average spot size: layerStartIndex 0 layerEndIndex 0";
  const csv = makeCsv([
    `2026-07-08 07:19:19.812,WARNING,DOSY_SW,DOSY_PCM,RANGE_ERROR,2026-07-07 23:19:19.812,"${message}",DOS_Controller.cpp`,
    `2026-07-08 07:19:19.951,WARNING,DOSX_SW,DOSX_PCM,RANGE_ERROR,2026-07-07 23:19:19.951,"${message}",DOS_Controller.cpp`
  ]);

  const result = await context.errorAnalyzerTestApi.parseErrorAnalyzerFiles([mockFile("TCLogger.csv", csv)]);

  assert.equal(result.alerts.length, 1);
  assert.equal(result.alerts[0].ruleLabel, "ERROR-4055");
  assert.equal(result.alerts[0].note, "DOS Y / DOS X");
  assert.deepEqual(Array.from(result.alerts[0].dosAxes), ["DOS Y", "DOS X"]);
  assert.match(
    context.errorAnalyzerTestApi.renderErrorAnalyzerNote(result.alerts[0]),
    /error-analyzer-note-summary"><span class="error-analyzer-note-axis">DOS Y \/ DOS X<\/span><\/div>/
  );
  assert.match(result.alerts[0].source, /DOSY_SW \/ DOSY_PCM/);
  assert.match(result.alerts[0].source, /DOSX_SW \/ DOSX_PCM/);
});

test("merges dCompare evidence with its clinical termination and highlights charge values", async () => {
  const evidence =
    "ERROR-4047: Doseplane-to-US-TIC charge comparison failure on pulse 165: Doseplane: 92.2578 pC, US-TIC: 9.38602 pC, Tolerance: 5 pC [Interrupt]";
  const csv = makeCsv([
    `2026-07-08 08:02:14.628,WARNING,DOSX_SW,DOSX_PCM,RANGE_ERROR,2026-07-08 00:02:14.628,"${evidence}",DOS_Controller.cpp`,
    '2026-07-08 08:02:14.839,INFO,MCC,STATE_MANAGER,NO_ERROR,2026-07-08 00:02:14.839,"Logging Abnormal Termination Condition: DOSE_COMPARISONS in CLINICAL",WorkflowManager.cpp'
  ]);

  const result = await context.errorAnalyzerTestApi.parseErrorAnalyzerFiles([mockFile("TCLogger.csv", csv)]);

  assert.equal(result.alerts.length, 1);
  assert.equal(result.alerts[0].ruleLabel, "dCompare");
  assert.equal(result.alerts[0].incidentKind, "doseCompare");
  assert.equal(result.alerts[0].note, "Doseplane-to-US-TIC / DOS X");
  assert.equal(
    context.errorAnalyzerTestApi.getErrorAnalyzerNoteSummary(result.alerts[0]),
    "Doseplane-to-US-TIC / DOS X"
  );
  assert.match(
    context.errorAnalyzerTestApi.renderErrorAnalyzerNote(result.alerts[0]),
    /error-analyzer-note-main">Doseplane-to-US-TIC<\/span><span class="error-analyzer-note-axis">DOS X<\/span>/
  );
  assert.equal(result.alerts[0].messages.length, 2);

  const html = context.errorAnalyzerTestApi.highlightErrorAnalyzerMessage(evidence, result.alerts[0]);
  assert.match(html, /error-analyzer-evidence-label">Doseplane-to-US-TIC<\/span>/);
  assert.equal((html.match(/error-analyzer-measured-value/g) || []).length, 3);
});

test("merges dCompare evidence with its service termination and keeps it gray", async () => {
  const evidence =
    "ERROR-4045: Doseplane-to-Integrator charge comparison failure on pulse 230: Doseplane: 6781.25 pC, Recycling: 6891 pC, Tolerance: 30 pC [Interrupt]";
  const csv = makeCsv([
    `2026-07-08 08:43:32.394,WARNING,DOSY_SW,DOSY_PCM,RANGE_ERROR,2026-07-08 00:43:32.394,"${evidence}",DOS_Controller.cpp`,
    '2026-07-08 08:43:32.704,INFO,MCC,STATE_MANAGER,NO_ERROR,2026-07-08 00:43:32.704,"Logging Abnormal Termination Condition: DOSE_COMPARISONS in SERVICE",WorkflowManager.cpp'
  ]);

  const result = await context.errorAnalyzerTestApi.parseErrorAnalyzerFiles([mockFile("TCLogger.csv", csv)]);

  assert.equal(result.alerts.length, 1);
  assert.equal(result.alerts[0].ruleLabel, "dCompare");
  assert.equal(result.alerts[0].level, "service");
  assert.equal(result.alerts[0].note, "Doseplane-to-Integrator / DOS Y");
  assert.equal(result.alerts[0].messages.length, 2);
});

test("merges Doseplane-to-Doseplane detail, summary, and service termination as dCompare", async () => {
  const detail =
    "ERROR-46020: Doseplane-to-Doseplane charge comparison error on pulse 10589: Doseplane1: 2.70003pC, Doseplane2: 4.70703pC< Tol: 2pC [Interrupt]";
  const csv = makeCsv([
    `2026-07-12 14:37:49.338,WARNING,XYZ_SW,XYZ_PCM,DEVICE_ERROR,2026-07-12 06:37:49.338,"${detail}",XYZ_Controller.cpp`,
    '2026-07-12 14:37:49.340,WARNING,XYZ_SW,XYZ_PCM,DEVICE_ERROR,2026-07-12 06:37:49.340,"ERROR-46026: Charge comparison error on pulse 10589 [Interrupt]",XYZ_Controller.cpp',
    '2026-07-12 14:37:49.604,INFO,MCC,STATE_MANAGER,NO_ERROR,2026-07-12 06:37:49.604,"Logging Abnormal Termination Condition: DOSE_COMPARISONS in SERVICE",WorkflowManager.cpp'
  ]);

  const result = await context.errorAnalyzerTestApi.parseErrorAnalyzerFiles([
    mockFile("TCLogger.csv", csv)
  ]);

  assert.equal(result.alerts.length, 1);
  assert.equal(result.alerts[0].ruleLabel, "dCompare");
  assert.equal(result.alerts[0].level, "service");
  assert.equal(result.alerts[0].incidentKind, "doseCompare");
  assert.equal(result.alerts[0].note, "Doseplane-to-Doseplane");
  assert.equal(result.alerts[0].messages.length, 3);
  assert.match(result.alerts[0].messages[0], /ERROR-46020/);
  assert.match(result.alerts[0].messages[1], /ERROR-46026/);
  assert.match(result.alerts[0].messages[2], /DOSE_COMPARISONS in SERVICE/);

  const highlighted = context.errorAnalyzerTestApi.highlightErrorAnalyzerMessage(
    detail,
    result.alerts[0]
  );
  assert.match(
    highlighted,
    /error-analyzer-evidence-label">Doseplane-to-Doseplane<\/span>/
  );
  assert.equal((highlighted.match(/error-analyzer-measured-value/g) || []).length, 3);
  assert.match(highlighted, /error-analyzer-measured-value">2pC<\/span>/);
});

test("merges spot charge evidence into dCharge and emphasizes diagnostic values", async () => {
  const csv = makeCsv([
    '2026-07-03 15:58:00.964,WARNING,DOSY_SW,DOSY_PCM,DEVICE_ERROR,2026-07-03 07:58:00.964,"ERROR-4056: Spot charge limit error on pulse 1267: Target = 116.019 pC, Limit = 120 pC, Accumulated = 120.5 pC, Tolerance = (2% or 4 pC) [Interrupt]",DOS_Controller.cpp',
    '2026-07-03 15:58:01.112,INFO,MCC,null,NO_ERROR,2026-07-03 07:58:01.112,"IL_DOSE_CHARGE became LATCHED. (Type 1 which became latched b/c in state BEAM ON)",interlock_manager.cpp',
    '2026-07-03 15:58:01.162,INFO,MCC,STATE_MANAGER,NO_ERROR,2026-07-03 07:58:01.162,"Logging Abnormal Termination Condition: SPOT_DOSE_LIMIT in CLINICAL",WorkflowManager.cpp'
  ]);

  const result = await context.errorAnalyzerTestApi.parseErrorAnalyzerFiles([mockFile("TCLogger.csv", csv)]);

  assert.equal(result.alerts.length, 1);
  assert.equal(result.alerts[0].ruleLabel, "dCharge");
  assert.equal(result.alerts[0].level, "critical");
  assert.equal(result.alerts[0].incidentKind, "spotChargeLimit");
  assert.equal(result.alerts[0].note, "Spot charge limit / DOS Y");
  assert.equal(
    context.errorAnalyzerTestApi.getErrorAnalyzerNoteSummary(result.alerts[0]),
    "Spot charge limit / DOS Y"
  );
  assert.equal(result.alerts[0].messages.length, 2);

  const html = context.errorAnalyzerTestApi.highlightErrorAnalyzerMessage(
    result.alerts[0].messages[0],
    result.alerts[0]
  );
  assert.match(html, /error-analyzer-evidence-label">Spot charge limit<\/span>/);
  assert.equal((html.match(/error-analyzer-measured-value/g) || []).length, 4);
  assert.match(html, /error-analyzer-measured-value">\(2% or 4 pC\)<\/span>/);
});

test("labels a layer-shift termination with its DOS axis", async () => {
  const csv = makeCsv([
    '2025-09-24 11:27:52.439,WARNING,DOSY_SW,DOSY_PCM,RANGE_ERROR,2025-09-24 03:27:52.439,"ERROR-4063: Initial frame shift of -2.03504mm on layer 0 is outside tolerance window of [-2, 2]",DOS_Controller.cpp',
    '2025-09-24 11:27:52.624,INFO,MCC,STATE_MANAGER,NO_ERROR,2025-09-24 03:27:52.624,"Logging Abnormal Termination Condition: DOSE_LAYER_SHIFT_LIMIT in CLINICAL",WorkflowManager.cpp'
  ]);

  const result = await context.errorAnalyzerTestApi.parseErrorAnalyzerFiles([mockFile("TCLogger.csv", csv)]);

  assert.equal(result.alerts.length, 1);
  assert.equal(result.alerts[0].ruleLabel, "dShift");
  assert.equal(result.alerts[0].incidentKind, "doseLayerShift");
  assert.equal(result.alerts[0].note, "Layer shift / DOS Y");
  assert.equal(
    context.errorAnalyzerTestApi.getErrorAnalyzerNoteSummary(result.alerts[0]),
    "Layer shift / DOS Y"
  );
  assert.equal(result.alerts[0].messages.length, 2);
});

test("labels a spot-size termination with its DOS axis", async () => {
  const csv = makeCsv([
    '2025-09-24 12:09:07.363,WARNING,DOSY_SW,DOSY_PCM,PROGRAM_FLOW,2025-09-24 04:09:07.363,"The average spot size is out of tolerance. US spot size: 2.61446 mm, US Target: 1.8 mm, DS spot size: 2.76109 mm, DS Target: 2.3 mm, Tolerance: 0.8 mm",DOS_Controller.cpp',
    '2025-09-24 12:09:07.580,INFO,MCC,STATE_MANAGER,NO_ERROR,2025-09-24 04:09:07.580,"Logging Abnormal Termination Condition: SPOT_SIZE in CLINICAL",WorkflowManager.cpp'
  ]);

  const result = await context.errorAnalyzerTestApi.parseErrorAnalyzerFiles([mockFile("TCLogger.csv", csv)]);

  assert.equal(result.alerts.length, 1);
  assert.equal(result.alerts[0].ruleLabel, "dSize");
  assert.equal(result.alerts[0].incidentKind, "spotSize");
  assert.equal(result.alerts[0].note, "Spot size / DOS Y");
  assert.equal(
    context.errorAnalyzerTestApi.getErrorAnalyzerNoteSummary(result.alerts[0]),
    "Spot size / DOS Y"
  );
  assert.equal(result.alerts[0].messages.length, 2);
});

test("uses immediate nozzle collision evidence to classify unknown clinical stops", async () => {
  const csv = makeCsv([
    '2026-05-26 07:44:51.359,WARNING,CIM_SW,CIM_PCM,IO_ERROR,2026-05-25 23:44:51.359,"Nozzle Collision Detected",CIM_ExtensionCollisionHandler.c',
    '2026-05-26 07:44:51.584,INFO,MCC,STATE_MANAGER,NO_ERROR,2026-05-25 23:44:51.584,"Logging Abnormal Termination Condition: UNKNOWN_TERMINATION in CLINICAL",WorkflowManager.cpp'
  ]);

  const result = await context.errorAnalyzerTestApi.parseErrorAnalyzerFiles([mockFile("TCLogger.csv", csv)]);

  assert.equal(result.alerts.length, 1);
  assert.equal(result.alerts[0].ruleLabel, "CIG Collision");
  assert.equal(result.alerts[0].level, "critical");
  assert.equal(result.alerts[0].incidentKind, "cigCollision");
  assert.equal(
    context.errorAnalyzerTestApi.getErrorAnalyzerNoteSummary(result.alerts[0]),
    "Nozzle collision"
  );
  assert.equal(result.alerts[0].messages.length, 2);
  assert.match(result.alerts[0].messages[0], /Nozzle Collision Detected/);
});

test("summarizes each severity by the displayed Type labels", () => {
  const statistics = context.errorAnalyzerTestApi.getErrorAnalyzerLevelStatistics(
    [
      { level: "critical", typeLabels: ["sRSPos"] },
      { level: "critical", typeLabels: ["sAAPos"] },
      { level: "critical", ruleLabel: "CIG Collision" },
      { level: "critical", ruleLabel: "CIG Collision" },
      { level: "critical", typeLabels: ["sAAPos"] },
      { level: "warning", ruleLabel: "dEnv" }
    ],
    "critical"
  );

  assert.deepEqual(
    Array.from(statistics, ({ label, count }) => [label, count]),
    [
      ["CIG Collision", 2],
      ["sAAPos", 2],
      ["sRSPos", 1]
    ]
  );
});

test("decodes AA position evidence and prefers its direct mismatch mask", async () => {
  const csv = makeCsv([
    '2026-05-26 08:59:12.873,WARNING,XYZ_SW,XYZ_PCM,DEVICE_ERROR,2026-05-26 00:59:12.873,"Position mismatch error: 0|0000|0000|0100|0000",AA.cpp',
    '2026-05-26 08:59:12.950,WARNING,XYZ_SW,XYZ_PCM,DEVICE_ERROR,2026-05-26 00:59:12.950,"ACM interrupt received in error state. status bits: 0|0000|0000|0100|0000",AA.cpp',
    '2026-05-26 08:59:13.064,WARNING,XYZ_SW,XYZ_PCM,DEVICE_ERROR,2026-05-26 00:59:13.064,"C1D (Node 7) target: -300 err.:-1101 curr.:15 prim tol:600",AA.cpp',
    '2026-05-26 08:59:13.593,INFO,MCC,STATE_MANAGER,NO_ERROR,2026-05-26 00:59:13.593,"Logging Abnormal Termination Condition: AA_POSITION_MISMATCH in CLINICAL",WorkflowManager.cpp',
    '2026-05-26 08:59:22.872,WARNING,XYZ_SW,XYZ_PCM,DEVICE_ERROR,2026-05-26 00:59:22.872,"ERROR-46040: Adaptive Aperture timeout error on pulse 380 [Interrupt]",XYZ_Controller.cpp'
  ]);

  const result = await context.errorAnalyzerTestApi.parseErrorAnalyzerFiles([mockFile("TCLogger.csv", csv)]);

  assert.equal(result.alerts.length, 1);
  assert.equal(result.alerts[0].ruleLabel, "sAAPos");
  assert.equal(result.alerts[0].level, "critical");
  assert.equal(result.alerts[0].incidentKind, "adaptiveAperture");
  assert.deepEqual(Array.from(result.alerts[0].typeLabels), ["sAAPos"]);
  assert.equal(result.alerts[0].note, "C1d Pos Mismatch");
  assert.equal(result.alerts[0].messages.length, 4);
  assert.match(result.alerts[0].messages[0], /Position mismatch error/);
  assert.match(result.alerts[0].messages[1], /^C1D \(Node 7\)/);
  assert.equal(
    result.alerts[0].messages.some((message) => /ACM interrupt/.test(message)),
    false
  );

  const highlightedMask = context.errorAnalyzerTestApi.highlightErrorAnalyzerMessage(
    result.alerts[0].messages[0],
    result.alerts[0]
  );
  assert.match(highlightedMask, /error-analyzer-evidence-label">0\|0000\|0000\|0100\|0000<\/span>/);

  const highlightedAxis = context.errorAnalyzerTestApi.highlightErrorAnalyzerMessage(
    result.alerts[0].messages[1],
    result.alerts[0]
  );
  assert.match(highlightedAxis, /error-analyzer-evidence-label">C1D<\/span>/);
  assert.match(highlightedAxis, /error-analyzer-evidence-label">target<\/span>/);
  assert.match(highlightedAxis, /error-analyzer-evidence-label">err\.<\/span>/);
  assert.match(highlightedAxis, /error-analyzer-evidence-label">curr\.<\/span>/);
});

test("keeps separate AA position mismatch incidents separate", async () => {
  const csv = makeCsv([
    '2026-05-26 08:56:55.141,WARNING,XYZ_SW,XYZ_PCM,DEVICE_ERROR,2026-05-26 00:56:55.141,"Position mismatch error: 0|0000|0000|0100|0000",AA.cpp',
    '2026-05-26 08:56:55.333,WARNING,XYZ_SW,XYZ_PCM,DEVICE_ERROR,2026-05-26 00:56:55.333,"C1D (Node 7) target: -300 err.:-905 curr.:15 prim tol:600",AA.cpp',
    '2026-05-26 08:56:55.893,INFO,MCC,STATE_MANAGER,NO_ERROR,2026-05-26 00:56:55.893,"Logging Abnormal Termination Condition: AA_POSITION_MISMATCH in CLINICAL",WorkflowManager.cpp',
    '2026-05-26 08:57:05.136,WARNING,XYZ_SW,XYZ_PCM,DEVICE_ERROR,2026-05-26 00:57:05.136,"ERROR-46040: Adaptive Aperture timeout error on pulse 6 [Interrupt]",XYZ_Controller.cpp',
    '2026-05-26 08:59:12.873,WARNING,XYZ_SW,XYZ_PCM,DEVICE_ERROR,2026-05-26 00:59:12.873,"Position mismatch error: 0|0000|0000|0100|0000",AA.cpp',
    '2026-05-26 08:59:13.064,WARNING,XYZ_SW,XYZ_PCM,DEVICE_ERROR,2026-05-26 00:59:13.064,"C1D (Node 7) target: -300 err.:-1101 curr.:15 prim tol:600",AA.cpp',
    '2026-05-26 08:59:13.593,INFO,MCC,STATE_MANAGER,NO_ERROR,2026-05-26 00:59:13.593,"Logging Abnormal Termination Condition: AA_POSITION_MISMATCH in CLINICAL",WorkflowManager.cpp',
    '2026-05-26 08:59:22.872,WARNING,XYZ_SW,XYZ_PCM,DEVICE_ERROR,2026-05-26 00:59:22.872,"ERROR-46040: Adaptive Aperture timeout error on pulse 380 [Interrupt]",XYZ_Controller.cpp'
  ]);

  const result = await context.errorAnalyzerTestApi.parseErrorAnalyzerFiles([mockFile("TCLogger.csv", csv)]);

  assert.equal(result.alerts.length, 2);
  assert.deepEqual(
    Array.from(result.alerts, (alert) => alert.timestamp),
    ["2026-05-26 08:56:55.893", "2026-05-26 08:59:13.593"]
  );
  result.alerts.forEach((alert) => {
    assert.equal(alert.ruleLabel, "sAAPos");
    assert.equal(alert.note, "C1d Pos Mismatch");
    assert.equal(alert.messages.length, 4);
  });
});

test("groups dense range-shifter plate fault bursts and deduplicates their codes", async () => {
  const csv = makeCsv([
    '2026-05-26 09:06:41.172,WARNING,MCC,XYZ_PCM,DEVICE_ERROR,2026-05-26 01:06:41.172,"ERROR-47014: Plate 1 Motor fault: undervoltage: check 100 Volt DC power supply",test.cpp',
    '2026-05-26 09:06:41.177,WARNING,MCC,XYZ_PCM,DEVICE_ERROR,2026-05-26 01:06:41.177,"ERROR-47003: Range shifter plate 1 motor fault",test.cpp',
    '2026-05-26 09:06:41.182,WARNING,MCC,XYZ_PCM,DEVICE_ERROR,2026-05-26 01:06:41.182,"ERROR-47006: Range shifter plate 1 drive undervoltage",test.cpp',
    '2026-05-26 09:06:41.184,WARNING,MCC,XYZ_PCM,DEVICE_ERROR,2026-05-26 01:06:41.184,"ERROR-47012: ELMO SW exception for plate 1: register=0x15",test.cpp',
    '2026-05-26 09:06:41.187,WARNING,MCC,XYZ_PCM,DEVICE_ERROR,2026-05-26 01:06:41.187,"ERROR-47014: Plate 2 Motor fault: undervoltage: check 100 Volt DC power supply",test.cpp'
  ]);

  const result = await context.errorAnalyzerTestApi.parseErrorAnalyzerFiles([mockFile("TCLogger.csv", csv)]);

  assert.equal(result.alerts.length, 1);
  assert.equal(result.alerts[0].incidentKind, "plateFaultBurst");
  assert.deepEqual(Array.from(result.alerts[0].typeLabels), [
    "ERROR-47003",
    "ERROR-47006",
    "ERROR-47012",
    "ERROR-47014"
  ]);
  assert.equal(result.alerts[0].messages.length, 5);
  assert.equal(result.alerts[0].note, "RS plate faults - 2 plates");
  assert.equal(result.alerts[0].relatedRows, 5);
});

test("groups one delayed RS plate fault chain but keeps a later fault separate", async () => {
  const csv = makeCsv([
    '2026-06-27 14:10:50.590,WARNING,MCC,XYZ_MCC,DEVICE_ERROR,2026-06-27 06:10:50.590,"ERROR-47014: Plate 14 Motor fault: main feedback error: check resolver wiring;",RS_Utility.cpp',
    '2026-06-27 14:10:50.740,WARNING,MCC,XYZ_MCC,DEVICE_ERROR,2026-06-27 06:10:50.740,"ERROR-47003: Range shifter plate 14 motor fault",RS_Utility.cpp',
    '2026-06-27 14:10:52.990,WARNING,MCC,XYZ_MCC,DEVICE_ERROR,2026-06-27 06:10:52.990,"ERROR-47012: ELMO SW exception for plate 14: register=0x3a",RS_Utility.cpp',
    '2026-06-27 14:11:07.840,WARNING,MCC,XYZ_MCC,DEVICE_ERROR,2026-06-27 06:11:07.840,"ERROR-47003: Range shifter plate 14 motor fault",RS_Utility.cpp',
    '2026-06-27 14:11:16.690,WARNING,MCC,XYZ_MCC,DEVICE_ERROR,2026-06-27 06:11:16.690,"ERROR-47014: Plate 14 Motor fault: main feedback error: check resolver wiring;",RS_Utility.cpp',
    '2026-06-27 14:18:52.285,WARNING,MCC,XYZ_MCC,DEVICE_ERROR,2026-06-27 06:18:52.285,"ERROR-47012: ELMO SW exception for plate 11: register=0xa8",RS_Utility.cpp'
  ]);

  const result = await context.errorAnalyzerTestApi.parseErrorAnalyzerFiles([
    mockFile("TCLogger.csv", csv)
  ]);

  assert.equal(result.alerts.length, 2);
  assert.equal(result.alerts[0].incidentKind, "plateFaultBurst");
  assert.equal(result.alerts[0].timestamp, "2026-06-27 14:10:50.590");
  assert.equal(result.alerts[0].endTimestamp, "2026-06-27 14:11:16.690");
  assert.equal(result.alerts[0].note, "RS plate faults - Plate 14");
  assert.equal(result.alerts[0].messages.length, 5);
  assert.equal(result.alerts[1].ruleLabel, "ERROR-47012");
});

test("RS multi-plate undervoltage and later ELMO bursts stay separate with compact notes and complete evidence", async () => {
  const faults = [];
  for (let plate = 2; plate <= 18; plate += 1) {
    faults.push(`ERROR-47014: Plate ${plate} Motor fault: undervoltage: check 100 Volt DC power supply`);
  }
  for (let plate = 2; plate <= 18; plate += 1) {
    faults.push(`ERROR-47003: Range shifter plate ${plate} motor fault`, `ERROR-47006: Range shifter plate ${plate} drive undervoltage`);
  }
  const exceptions = Array.from({ length: 18 }, (_, index) =>
    `ERROR-47012: ELMO SW exception for plate ${index + 1}: register=${index % 2 ? "0xe9" : "0xef"}`
  );
  const result = await context.errorAnalyzerTestApi.parseErrorAnalyzerFiles([mockFile("rs.csv", aaCsv([
    ...faults.map((message, index) => [`19.${String(index).padStart(3, "0")}`, message, "MCC"]),
    ...exceptions.map((message, index) => [`56.${String(index).padStart(3, "0")}`, message, "MCC"])
  ]))]);
  assert.equal(result.alerts.length, 2);
  const [undervoltage, elmo] = result.alerts;
  assert.equal(undervoltage.note, "RS undervoltage - 17 plates");
  assert.equal(elmo.note, "RS ELMO exception - 18 plates");
  assert.deepEqual(Array.from(undervoltage.messages), faults);
  assert.deepEqual(Array.from(elmo.messages), exceptions);
  const note = context.errorAnalyzerTestApi.renderErrorAnalyzerNote(undervoltage);
  assert.match(note, /note-main">RS undervoltage/);
  assert.match(note, /note-axis">17 plates/);
  assert.doesNotMatch(note, /Plate 2 \/ Plate 3|× 51/);
  const api = context.errorAnalyzerTestApi;
  const [preview, extra] = api.renderErrorAnalyzerMessages(undervoltage).split('<div class="error-analyzer-message-extra" hidden>');
  for (const code of ["47014", "47003", "47006"]) assert.match(preview, new RegExp(`ERROR-${code}`));
  assert.match(preview, /展开 51 条/);
  assert.match(extra, /Plate 18/);
  const [elmoPreview, elmoExtra] = api.renderErrorAnalyzerMessages(elmo).split('<div class="error-analyzer-message-extra" hidden>');
  for (const register of ["0xe9", "0xef"]) assert.match(elmoPreview, new RegExp(`evidence-label">${register}`));
  assert.match(elmoExtra, /plate 18/);
});

test("RS single-plate notes keep the plate number and use only explicit fault descriptions", async () => {
  for (const [message, main, axis] of [
    ["ERROR-47014: Plate 14 Motor fault: main feedback error: check resolver wiring;", "RS feedback fault", "Plate 14"],
    ["ERROR-47012: ELMO SW exception for plate 7: register=0xa8", "RS ELMO exception", "Plate 7"],
    ["ERROR-47014: Motor fault details unavailable", "RS motor fault", ""]
  ]) {
    const result = await context.errorAnalyzerTestApi.parseErrorAnalyzerFiles([mockFile("single-rs.csv", aaCsv([["19.000", message, "MCC"]]))]);
    const html = context.errorAnalyzerTestApi.renderErrorAnalyzerNote(result.alerts[0]);
    assert.ok(html.includes(main));
    if (axis) assert.ok(html.includes(axis));
    else assert.doesNotMatch(html, /note-axis|undervoltage|Plate \d/);
  }
});

test("groups a continuous TIC pressure run and preserves its time range", async () => {
  const rows = [
    ["13:46:05.054", "997.235", "1001.73", "996.022"],
    ["13:46:55.579", "997.235", "1001.41", "996.343"],
    ["13:57:53.499", "997.555", "1001.09", "996.063"],
    ["14:12:58.690", "997.235", "1001.41", "996.343"]
  ].map(
    ([time, us, dsx, dsy]) =>
      `2026-05-26 ${time},WARNING,MCC,TIC_PCM,RANGE_ERROR,2026-05-26 00:00:00.000,"ERROR-5030: TIC pressure spread out of tolerance: US = ${us} hectoPascals, DSx = ${dsx} hectoPascals, DSy = ${dsy} hectoPascals, Tolerance = 5 hectoPascals",test.cpp`
  );
  const result = await context.errorAnalyzerTestApi.parseErrorAnalyzerFiles([
    mockFile("TCLogger.csv", makeCsv(rows))
  ]);

  assert.equal(result.alerts.length, 1);
  assert.equal(result.alerts[0].ruleLabel, "dEnv");
  assert.deepEqual(Array.from(result.alerts[0].typeLabels), ["dEnv"]);
  assert.equal(result.alerts[0].incidentKind, "ticPressureRun");
  assert.equal(result.alerts[0].timestamp, "2026-05-26 13:46:05.054");
  assert.equal(result.alerts[0].endTimestamp, "2026-05-26 14:12:58.690");
  assert.equal(result.alerts[0].messages.length, 4);
  assert.equal(result.alerts[0].note, "TIC pressure spread × 4");

  const highlighted = context.errorAnalyzerTestApi.highlightErrorAnalyzerMessage(
    result.alerts[0].messages[0],
    result.alerts[0]
  );
  assert.equal((highlighted.match(/error-analyzer-measured-value/g) || []).length, 4);

  const rendered = context.errorAnalyzerTestApi.renderErrorAnalyzerMessages(result.alerts[0]);
  assert.match(rendered, /data-error-message-toggle/);
  assert.match(rendered, /展开 4 条/);
  assert.match(rendered, /error-analyzer-message-extra" hidden/);
});

test("groups a continuous TIC temperature run as dEnv", async () => {
  const rows = [
    ["13:46:01.154", "22.816", "24.8", "25.172"],
    ["13:48:55.275", "22.816", "24.8", "25.172"]
  ].map(
    ([time, us, dsx, dsy]) =>
      `2026-05-26 ${time},WARNING,MCC,TIC_PCM,RANGE_ERROR,2026-05-26 00:00:00.000,"ERROR-5029: TIC temperature spread out of tolerance: US = ${us} 'C, DSx = ${dsx} 'C, DSy = ${dsy} 'C, Tolerance = 2 'C",test.cpp`
  );
  const result = await context.errorAnalyzerTestApi.parseErrorAnalyzerFiles([
    mockFile("TCLogger.csv", makeCsv(rows))
  ]);

  assert.equal(result.alerts.length, 1);
  assert.equal(result.alerts[0].ruleLabel, "dEnv");
  assert.deepEqual(Array.from(result.alerts[0].typeLabels), ["dEnv"]);
  assert.equal(result.alerts[0].incidentKind, "ticTemperatureRun");
  assert.equal(result.alerts[0].timestamp, "2026-05-26 13:46:01.154");
  assert.equal(result.alerts[0].endTimestamp, "2026-05-26 13:48:55.275");
  assert.equal(result.alerts[0].messages.length, 2);
  assert.equal(result.alerts[0].note, "TIC temperature spread × 2");

  const highlighted = context.errorAnalyzerTestApi.highlightErrorAnalyzerMessage(
    result.alerts[0].messages[0],
    result.alerts[0]
  );
  assert.equal((highlighted.match(/error-analyzer-measured-value/g) || []).length, 4);
});
