import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import vm from "node:vm";

const context = vm.createContext({ console, window: {}, setTimeout, TextDecoder });
for (const fileName of ["csv-utils", "page-modules/daily-readings-tool", "page-modules/daily-trends-tool"]) {
  vm.runInContext(await readFile(new URL(`../js/${fileName}.js`, import.meta.url), "utf8"), context);
}

const headers = ["TC Timestamp", "Severity", "Source", "Subsystem", "Category", "UTC Timestamp", "Message Text", "Extra Text"];
const messages = [
  "Daily Service Log begins",
  "He Level: 2.89693e-57%, ",
  "He Pressure: 16.5 PSIA, ",
  "Heater Power: 1.02087 W, ",
  "External Lead (+): 21.6 C, ",
  "External Lead (-): 19.9 C, ",
  "Coil Temperature for T1: HTS Lead 1 - Top: 47.1356 degrees K",
  "Coil Temperature for T2: HTS Lead 2 - Top: 46.9339 degrees K",
  "Coil Temperature for T3: HTS Lead 1 - Bottom: 4.90583 degrees K",
  "Coil Temperature for T4: HTS Lead 2 - Bottom: 4.91124 degrees K",
  "Coil Temperature for CM1: Coil 1 ID 12 o'clock: 4.39483 degrees K",
  "Coil Temperature for CM2: Coil 2 ID 12 o'clock: 4.31451 degrees K",
  "Cyclotron Vacuum Pressure: 3.80971e-07 Torr, ",
  "Cryostat Vacuum Pressure: 1.00237e-05 Torr",
  "RF Vacuum Pressure: 1.18774e-06 Torr",
  "QDSP1 Secondary Current: 1867"
];

function row(message, time = "05:00:01.300", source = "LOGGER", category = "SERVICE_PM") {
  return [`2026-09-01 ${time}`, "INFO", source, "TC", category, `2026-08-31 21:00:01.300`, message, "<null>"];
}

function csv(rows) {
  return rows.map((cells) => cells.map((cell) => `"${String(cell).replaceAll('"', '""')}"`).join(",")).join("\r\n");
}

function file(text, name = "TCLogger.csv") {
  return { name, text: async () => text };
}

test("Daily Trends incrementally reads new or changed files and merges a snapshot across rollover and HALO files", async () => {
  let reads = 0;
  const tracked = (text, name, lastModified = 100) => ({
    name, size: Buffer.byteLength(text), lastModified,
    text: async () => { reads += 1; return text; }
  });
  const marker = tracked(csv([headers, row(messages[0])]), "1.csv");
  function halo(message) {
    const [timestamp, ...columns] = row(message);
    return csv([["TC Date", ...headers], [timestamp.slice(0, 10), timestamp.slice(11), ...columns]]);
  }
  const values = tracked(halo("Heater Power: 1.02087 W, "), "2.csv");
  const broken = tracked("wrong,format", "bad.csv");
  const first = await context.scanDailyTrendsFiles([marker, values, broken], []);
  assert.equal(first.parsed, 2);
  assert.equal(first.skipped, 1);
  assert.equal(reads, 3);
  const merged = context.combineDailyTrends(first.entries);
  assert.equal(merged.length, 1);
  assert.equal(merged[0].values.heaterPower, 1.02087);
  assert.equal(typeof first.entries[1].snapshots[0].values.heaterPower, "number");

  const replaced = tracked(halo("Heater Power: 2.02087 W, "), "2.csv", 200);
  const second = await context.scanDailyTrendsFiles([marker, replaced], first.entries);
  assert.equal(second.reused, 1);
  assert.equal(second.parsed, 1);
  assert.equal(reads, 4);
  assert.equal(context.combineDailyTrends(second.entries)[0].values.heaterPower, 2.02087);
  const afterRemoval = await context.scanDailyTrendsFiles([replaced], second.entries);
  assert.equal(afterRemoval.reused, 1);
  assert.equal(context.combineDailyTrends(afterRemoval.entries).length, 0);
});

test("Daily Trends treats the default as 30 calendar days ending at the latest snapshot", () => {
  const days = ["2026-08-31", "2026-09-01", "2026-09-30"].map(date => ({ date }));
  assert.deepEqual(Array.from(context.selectDailyTrendsRange(days, "30"), day => day.date), ["2026-09-01", "2026-09-30"]);
  assert.equal(context.selectDailyTrendsRange(days, "all").length, 3);
});

test("Automatic publishes the recent and rollover files before scanning older or undated logs", async () => {
  const visits = [];
  const timed = (name, date, entries) => {
    const text = csv([headers, ...entries.map(message => {
      const cells = row(message);
      cells[0] = date + cells[0].slice(10);
      return cells;
    })]);
    return {
      name, size: text.length, lastModified: 100,
      text: async () => { visits.push(name); return text; }
    };
  };
  const future = timed("TCLogger.2026-11-30_23-59-59.csv", "2026-11-30", ["No snapshot"]);
  const latest = timed("TCLogger.2026-11-24_23-59-59.csv", "2026-11-24", [messages[0]]);
  const sameDay = timed("TCLogger.2026-11-24_12-00-00.csv", "2026-11-24", [messages[3]]);
  const boundary = timed("TCLogger.2026-10-26_09-00-00.csv", "2026-10-26", [messages[0]]);
  const rollover = timed("TCLogger.2026-10-25_23-59-59.csv", "2026-10-26", [messages[3]]);
  const history = timed("CUCH_Logger_2026-10-24.csv", "2026-10-24", [messages[0]]);
  const invalid = timed("TCLogger.2026-02-31_23-59-59.csv", "2026-08-01", [messages[0]]);
  const files = [future, latest, sameDay, boundary, rollover, history, invalid];
  const cached = { name: history.name, size: history.size, lastModified: 99, snapshots: [] };
  let previews = 0;
  const result = await context.scanDailyTrendsFiles(files.slice().reverse(), [cached, { name: "removed.csv" }], {
    onRecent(entries) {
      previews += 1;
      assert.deepEqual(visits, files.slice(0, 5).map(entry => entry.name));
      assert.ok(entries.includes(cached));
      assert.ok(!entries.some(entry => entry.name === "removed.csv"));
      const days = context.combineDailyTrends(entries);
      assert.deepEqual(Array.from(days, day => day.date), ["2026-10-26", "2026-11-24"]);
      assert.ok(days.every(day => day.values.heaterPower === 1.02087));
    }
  });
  assert.equal(previews, 1);
  assert.deepEqual(visits, files.map(entry => entry.name));
  assert.deepEqual(Array.from(context.combineDailyTrends(result.entries), day => day.date),
    ["2026-08-01", "2026-10-24", "2026-10-26", "2026-11-24"]);
});

test("Automatic filters seven available calendar days and the previous local Monday through Sunday", () => {
  const dates = ["2025-12-28", "2025-12-29", "2026-01-01", "2026-01-04", "2026-01-05", "2026-01-06"];
  const days = dates.map(date => ({ date }));
  const week = context.getPreviousDailyTrendsWeek(new Date(2026, 0, 6));
  assert.equal(week.start, Date.UTC(2025, 11, 29));
  assert.equal(week.end, Date.UTC(2026, 0, 4));
  assert.deepEqual(Array.from(context.selectDailyTrendsRange(days, "last-week", week), day => day.date), dates.slice(1, 4));
  assert.deepEqual(Array.from(context.selectDailyTrendsRange(days, "7"), day => day.date), dates.slice(2));
  assert.equal(context.selectDailyTrendsRange(days, "last-week", context.getPreviousDailyTrendsWeek(new Date(2026, 0, 21))).length, 0);
});

test("Automatic extracts extra 05:00 series and converts newtons while leaving offline values missing", async () => {
  const extras = [
    "Coil Temperature for RS3: Radiation Shield End Plate 146-A7200: 50.7 degrees K",
    "Coil Temperature for T10: Diode 2: 4.9 degrees K",
    "Turbo Pump Pressure: 7.5e-6 Torr",
    "Scroll Pump Pressure: 8.6e-3 Torr",
    "Magnet Load Cell 1: 21700",
    "Magnet Load Cell 3: OFFLINE.",
    "QDSP2 HTS Lead Out Voltage: 2.44141",
    "Magnet Current (DCCT): 1852.5 Amps",
    "QDSP2 Secondary Current: 1867",
    "ACP2 Pot Voltage: 3.0987",
    "ACP Left Hall Temperature: 18.5267",
    "Range Shifter plate 18 current: -0.1187 Amps.",
    "TIC Humidity DSX: 1.418 percent",
    "TIC Humidity: DSY: 0.519 percent"
  ];
  const [snapshot] = await context.summarizeDailyTrendsFile(
    file(csv([headers, row(messages[0]), ...extras.map(message => row(message)), row("Magnet Load Cell 3: 1000", "05:01:00.000")]))
  );
  assert.equal(snapshot.hasMarker, true);
  assert.deepEqual({ ...snapshot.values }, {
    RS3: 50.7, T10: 4.9, turboVacuum: 7.5e-6, scrollVacuum: 8.6e-3, loadCell1: 21.7,
    qdsp2Out: 2.44141, dcct: 1852.5, qdsp2Secondary: 1867, acp2Pot: 3.0987, acpLeftTemp: 18.5267,
    plate18: -0.1187, humidityDSX: 1.418, humidityDSY: 0.519
  });
  assert.equal(context.formatDailyTrendsValue(7.5e-6, "scientific"), "7.5e-6");
  assert.equal(context.formatDailyTrendsValue(2.89693e-57, "fixed2"), "0.00");
});

test("Automatic dual axes render each series against its own scale and preserve full last-week bounds", () => {
  const labels = [];
  const points = [];
  const drawing = new Proxy({
    fillText: (...label) => labels.push(label),
    arc: (...point) => points.push(point),
    measureText: text => ({ width: text.length * 6 })
  }, {
    get: (target, key) => target[key] ?? (() => {})
  });
  const canvas = { clientWidth: 1200, clientHeight: 240, getContext: () => drawing };
  const panel = vm.runInContext("DAILY_TRENDS_PANELS[0]", context);
  const days = [
    { date: "2026-11-24", values: { heaterPower: 1, heliumPressure: 16 } },
    { date: "2026-11-25", values: { heaterPower: 2, heliumPressure: 17 } }
  ];
  context.renderDailyTrendsChart(canvas, days, panel, context.getPreviousDailyTrendsWeek(new Date(2026, 11, 2)));
  assert.deepEqual(labels.filter(([text, x]) => /\d W$/.test(text) && x < 100).map(([text]) => text),
    ["0 W", "1.5 W", "3 W", "4.5 W"]);
  assert.deepEqual(labels.filter(([text, x]) => /\d psia$/.test(text) && x > 1100).map(([text]) => text),
    ["15.92 psia", "16.307 psia", "16.693 psia", "17.08 psia"]);
  for (const text of ["11-23", "11-29"]) assert.ok(labels.some(([label]) => label === text));
  const yAt = (value, min, max) => 211 - 199 * (value - min) / (max - min);
  const expected = [yAt(1, 0, 4.5), yAt(2, 0, 4.5), yAt(16, 15.92, 17.08), yAt(17, 15.92, 17.08)];
  points.forEach((point, index) => assert.ok(Math.abs(point[1] - expected[index]) < 0.001));
});

test("Automatic applies metric-specific scales and keeps the 5% line visible when humidity exceeds it", () => {
  const panels = vm.runInContext("DAILY_TRENDS_PANELS", context);
  const axes = (title, values) => ({
    ...context.getDailyTrendsAxis([{ values }], panels.find(panel => panel.title === title).axes[0])
  });
  assert.deepEqual(axes("Range Shifter Holding Current", { plate1: 0.2, plate2: -0.45 }), { min: -0.5, max: 0.5 });
  assert.deepEqual(axes("Range Shifter Holding Current", { plate1: 0.62, plate2: -0.45 }), { min: -0.7, max: 0.7 });
  assert.deepEqual(axes("Range Shifter Holding Current", { plate1: 0 }), { min: -0.1, max: 0.1 });
  assert.deepEqual(axes("External Lead Temps", { externalLeadPositive: 22.3, externalLeadNegative: 19.1 }), { min: 17.5, max: 22.5 });
  assert.deepEqual(axes("External Lead Temps", { externalLeadPositive: 20 }), { min: 19.5, max: 20.5 });
  assert.deepEqual(axes("Heater Power / Helium Pressure", { heaterPower: 10 }), { min: 0, max: 10.5 });
  assert.deepEqual(axes("TIC Humidities", { humidityDSX: 5 }), { min: 0, max: 5 });
  assert.deepEqual(axes("TIC Humidities", { humidityDSX: 6.22 }), { min: 0, max: 6.3 });

  const humidity = panels.find(panel => panel.title === "TIC Humidities");
  for (const [value, max] of [[2, 5], [6.22, 6.3]]) {
    const lines = [];
    const labels = [];
    const drawing = new Proxy({
      moveTo(_x, y) { this.y = y; },
      stroke() { lines.push([this.strokeStyle, this.y]); },
      fillText(label) { labels.push([label, this.fillStyle]); },
      measureText: text => ({ width: text.length * 6 })
    }, { get: (target, key) => target[key] ?? (() => {}) });
    const canvas = { clientWidth: 600, clientHeight: 240, getContext: () => drawing };
    context.renderDailyTrendsChart(canvas, [{ date: "2026-12-01", values: { humidityDSX: value } }], humidity);
    const red = lines.filter(([color]) => color === "#bc2525");
    assert.equal(red.length, 1);
    assert.ok(Math.abs(red[0][1] - (211 - 199 * 5 / max)) < 0.001);
    assert.ok(labels.some(([label, color]) => label === "5%" && color === "#bc2525"));
  }
});

test("Automatic keeps same-date snapshots from separate machines and unnumbered HALO exports apart", () => {
  const entry = (name, values, hasMarker = true) => ({ name, snapshots: [{ date: "2026-11-06", hasMarker, values }] });
  const groups = context.groupDailyTrendsByMachine([
    entry("TONGJI-S250i-0013-TCLogger.2026-11-06_12-00-00.csv", { heaterPower: 1 }),
    entry("tongji-s250I-0013-TCLogger.2026-11-06_23-59-59.csv", { heliumPressure: 16 }, false),
    entry("CUCH-S250i-0021-TCLogger.2026-11-06_12-14-59.csv", { heaterPower: 2 }),
    entry("CUCH_Logger_2026-11-06.csv", { heaterPower: 3 }),
    entry("S250i-0014-TCLogger.2026-11-06_23-59-59.csv", { heaterPower: 4 }),
    entry("renamed.csv", { heaterPower: 5 })
  ]);
  const byHeater = Array.from(groups, group => [group.site, group.siteNumber, group.days[0].values.heaterPower]);
  byHeater.sort((a, b) => a[2] - b[2]);
  assert.deepEqual(byHeater, [
    ["Tongji", "S250i - 0013", 1], ["CUCH", "S250i - 0021", 2], ["CUCH", "", 3], ["", "S250i - 0014", 4], ["", "", 5]
  ]);
  assert.equal(groups.find(group => group.site === "Tongji").days[0].values.heliumPressure, 16);
});

test("Daily Readings extracts all 15 Salesforce fields from the 05:00 SERVICE_PM snapshot", async () => {
  const [snapshot] = await context.parseDailyReadingsFiles([file(csv([headers, ...messages.map((message) => row(message))]))]);
  assert.equal(snapshot.date, "2026-09-01");
  assert.equal(Object.keys(snapshot.values).length, 15);
  assert.equal(snapshot.values.heliumPressure.rawValue, 16.5);
  assert.equal(snapshot.values.lemCurrent.rawValue, 1867);
  assert.equal(snapshot.values.heaterPower.rawText, "1.02087");
  assert.equal(snapshot.values.htsLead1Top.rawText, "47.1356");
  assert.equal(snapshot.values.cryostatVacuum.rawText, "1.00237e-05");
  assert.equal(snapshot.values.rfVacuum.rawText, "1.18774e-06");
  assert.equal(context.formatDailyReadingDisplayValue({ format: "fixed2" }, snapshot.values.heliumLevel), "0.00");
  assert.equal(context.scaleDailyReadingScientificText(snapshot.values.cryostatVacuum.rawText, 8), "1002.37");
  assert.equal(context.scaleDailyReadingScientificText(snapshot.values.cyclotronVacuum.rawText, 7), "3.80971");
  assert.equal(context.scaleDailyReadingScientificText(snapshot.values.rfVacuum.rawText, 7), "11.8774");
});

test("Daily Readings returns no result when the log has no 05:00 snapshot marker", async () => {
  const result = await context.parseDailyReadingsFiles([file(csv([headers, row(messages[1], "06:00:01.300")]))]);
  assert.equal(result.length, 0);
});

test("Daily Readings ignores lookalike messages outside LOGGER SERVICE_PM", async () => {
  const rows = [
    headers,
    row(messages[0], "05:00:01.300", "MCC"),
    row(messages[1], "05:00:01.300", "LOGGER", "NO_ERROR")
  ];
  assert.equal((await context.parseDailyReadingsFiles([file(csv(rows))])).length, 0);
});

test("Daily Readings finds the earliest rollover file when later selected logs have no 05:00 data", async () => {
  const early = file(csv([headers, ...messages.map((message) => row(message))]), "TCLogger.12-29-51.csv");
  const later = file(csv([headers, row("Unrelated treatment message", "17:24:29.000", "MCC", "NO_ERROR")]), "TCLogger.17-24-29.csv");
  const snapshots = await context.parseDailyReadingsFiles([later, early]);
  assert.equal(snapshots.length, 1);
  assert.equal(snapshots[0].sourceFiles[0], "TCLogger.12-29-51.csv");
  assert.equal(Object.keys(snapshots[0].values).length, 15);
});

test("Daily Readings returns every available Service Log date in chronological order", async () => {
  const dayOne = messages.map((message) => row(message));
  const dayTwo = messages.map((message) => {
    const cells = row(message);
    cells[0] = cells[0].replace("2026-09-01", "2026-09-02");
    return cells;
  });
  const snapshots = await context.parseDailyReadingsFiles([
    file(csv([...dayTwo, ...dayOne]), "TONGJI-S250i-0013-ServiceLog.csv")
  ]);
  assert.deepEqual(Array.from(snapshots, (snapshot) => snapshot.date), ["2026-09-01", "2026-09-02"]);
  assert.equal(Object.keys(snapshots[0].values).length, 15);
  assert.equal(Object.keys(snapshots[1].values).length, 15);
});
