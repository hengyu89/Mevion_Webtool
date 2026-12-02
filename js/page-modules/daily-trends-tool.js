/* global DAILY_READING_FIELDS, parseDailyReadingsFile, escapeDailyReadingsHtml */

const DAILY_TRENDS_CACHE_LIMIT = 1200;
const DAILY_TRENDS_STORAGE_KEY = "selected-folder";
const DAILY_TRENDS_CACHE_VERSION = 2;
const DAILY_TRENDS_DAY_MS = 86_400_000;
const DAILY_TRENDS_LEGEND_PAGE_SIZE = 4;
let dailyTrendsController;

function openDailyTrendsDb() {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open("mevion-daily-trends", 1);
    request.onblocked = () => {
      reject(new Error("日志缓存被其他页面占用"));
      request.onsuccess = () => request.result.close();
    };
    request.onupgradeneeded = () => request.result.createObjectStore("folders");
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

async function useDailyTrendsCache(mode, operation) {
  const db = await openDailyTrendsDb();
  try {
    return await new Promise((resolve, reject) => {
      const transaction = db.transaction("folders", mode);
      const request = operation(transaction.objectStore("folders"));
      transaction.oncomplete = () => resolve(request?.result);
      transaction.onabort = () => reject(transaction.error);
    });
  } finally {
    db.close();
  }
}

async function waitForDailyTrendsResponse(pending, timeout) {
  let timer;
  try {
    return await Promise.race([pending, new Promise(resolve => {
      timer = setTimeout(() => resolve("timeout"), timeout);
    })]);
  } finally {
    clearTimeout(timer);
  }
}

async function summarizeDailyTrendsFile(file) {
  const snapshots = new Map();
  await parseDailyReadingsFile(file, snapshots, DAILY_TRENDS_FIELDS, DAILY_TRENDS_CANDIDATE_RE);
  return Array.from(snapshots.values())
    .filter(({ date }) => {
      const parsed = Date.parse(date);
      return Number.isFinite(parsed) && new Date(parsed).toISOString().slice(0, 10) === date;
    })
    .map(({ date, hasMarker, values }) => ({
      date,
      hasMarker,
      values: Object.fromEntries(Object.entries(values).map(([key, value]) => [
        key, key.startsWith("loadCell") ? value.rawValue / 1000 : value.rawValue
      ]))
    }));
}

function combineDailyTrends(entries) {
  const dates = new Map();
  const ordered = entries.slice().sort((a, b) => a.name.localeCompare(b.name));
  for (const { snapshots } of ordered) {
    for (const snapshot of snapshots) {
      const day = dates.get(snapshot.date) || { date: snapshot.date, hasMarker: false, values: {} };
      day.hasMarker ||= snapshot.hasMarker;
      for (const [key, value] of Object.entries(snapshot.values)) day.values[key] ??= value;
      dates.set(day.date, day);
    }
  }
  return Array.from(dates.values()).filter(day => day.hasMarker).sort((a, b) => a.date.localeCompare(b.date));
}

function getPreviousDailyTrendsWeek(today = new Date()) {
  // Use the browser's local calendar date. UTC arithmetic keeps day boundaries independent of DST.
  const localDate = Date.UTC(today.getFullYear(), today.getMonth(), today.getDate());
  const monday = localDate - ((today.getDay() + 6) % 7) * DAILY_TRENDS_DAY_MS;
  return { start: monday - 7 * DAILY_TRENDS_DAY_MS, end: monday - DAILY_TRENDS_DAY_MS };
}

function selectDailyTrendsRange(days, range, week = getPreviousDailyTrendsWeek()) {
  if (range === "all" || !days.length) return days;
  const end = range === "last-week" ? week.end : Date.parse(days.at(-1).date);
  const start = range === "last-week" ? week.start : end - (range === "7" ? 6 : 29) * DAILY_TRENDS_DAY_MS;
  return days.filter(day => {
    const date = Date.parse(day.date);
    return date >= start && date <= end;
  });
}

function getDailyTrendsFilenameDate(name) {
  const match = name.match(/(?:^|[-_.])(?:TCLogger[._-]|Logger[-_])(\d{4}-\d{2}-\d{2})(?:_(\d{2}-\d{2}-\d{2}))?(?=[.\s(]|$)/i);
  if (!match) return { day: -Infinity, time: "" };
  const day = Date.parse(match[1]);
  if (!Number.isFinite(day) || new Date(day).toISOString().slice(0, 10) !== match[1]) {
    return { day: -Infinity, time: "" };
  }
  return { day, time: match[2] || "" };
}

async function scanDailyTrendsFiles(sources, cachedEntries, { onProgress, onRecent, signal } = {}) {
  const cache = new Map(cachedEntries.map(entry => [entry.name, entry]));
  const entries = [];
  let reused = 0;
  let parsed = 0;
  let skipped = 0;
  let latestSnapshot = -Infinity;
  let recentShown = false;
  const csvs = sources.filter(source => /\.csv$/i.test(source.name))
    .map(source => ({ source, ...getDailyTrendsFilenameDate(source.name) }))
    .sort((a, b) => b.day - a.day || b.time.localeCompare(a.time) || a.source.name.localeCompare(b.source.name));
  for (const [index, { source, day }] of csvs.entries()) {
    signal?.throwIfAborted();
    // The filename can refer to a rollover date. Include one extra day at the preview boundary.
    if (onRecent && !recentShown && day < latestSnapshot - 30 * DAILY_TRENDS_DAY_MS) {
      recentShown = true;
      const pendingCache = csvs.slice(index).map(item => cache.get(item.source.name)).filter(Boolean);
      onRecent(entries.concat(pendingCache));
      await new Promise(resolve => setTimeout(resolve, 0));
      signal?.throwIfAborted();
    }
    onProgress?.(index + 1, csvs.length, recentShown);
    try {
      const file = source.kind === "file" ? await source.getFile() : source;
      const cached = cache.get(file.name);
      let entry;
      if (cached && cached.size === file.size && cached.lastModified === file.lastModified) {
        entry = cached;
        reused += 1;
      } else {
        const snapshots = await summarizeDailyTrendsFile(file);
        entry = { name: file.name, size: file.size, lastModified: file.lastModified, snapshots };
        parsed += 1;
      }
      entries.push(entry);
      for (const snapshot of entry.snapshots) {
        if (snapshot.hasMarker) latestSnapshot = Math.max(latestSnapshot, Date.parse(snapshot.date));
      }
    } catch (error) {
      // A malformed CSV or a file removed during the scan does not block the rest.
      skipped += 1;
    }
    if (index % 8 === 0) await new Promise(resolve => setTimeout(resolve, 0));
  }
  return { entries, reused, parsed, skipped };
}

function getDailyTrendsIdentity(filename) {
  const match = filename.match(/^(?:(.+?)[-_])?(S\d+[a-z]?)[-_](\d{4,})[-_](?:TCLogger|Service[ _-]?Log)(?=[._-]|$)/i);
  const halo = match ? null : filename.match(/^([a-z\d]+)[-_]Logger[-_]\d{4}-\d{2}-\d{2}(?=[._-]|$)/i);
  const site = (match?.[1] || halo?.[1] || "").toUpperCase();
  const model = match?.[2].replace(/s(\d+)([a-z]?)/i, (_, digits, suffix) => "S" + digits + suffix.toLowerCase());
  const siteNumber = model ? model + " - " + match[3] : "";
  const key = site || siteNumber ? site + ":" + siteNumber : "";
  return { key, site: site === "TONGJI" ? "Tongji" : site, siteNumber };
}

function groupDailyTrendsByMachine(entries) {
  const byMachine = new Map();
  for (const entry of entries) {
    const identity = getDailyTrendsIdentity(entry.name);
    if (!byMachine.has(identity.key)) byMachine.set(identity.key, { ...identity, entries: [] });
    byMachine.get(identity.key).entries.push(entry);
  }
  return Array.from(byMachine.values(), ({ entries: machineEntries, ...identity }) => ({
    ...identity,
    days: combineDailyTrends(machineEntries)
  })).sort((a, b) => Number(!a.key) - Number(!b.key) || a.key.localeCompare(b.key));
}

const DAILY_TRENDS_RTD_HIGH = [
  ["RS1", "Radiation Shield (turret)"],
  ["RS2", "Radiation Shield End Plate 146-A7100"],
  ["RS3", "Radiation Shield End Plate 146-A7200"],
  ["T1", "HTS Lead 1 - Top", "htsLead1Top"],
  ["T2", "HTS Lead 2 - Top", "htsLead2Top"],
  ["T5", "Interface to CryoMech AL300"]
];
const DAILY_TRENDS_RTD_LOW = [
  ["CM1", "Coil 1 ID 12 o'clock", "coil1Temperature"],
  ["CM2", "Coil 2 ID 12 o'clock", "coil2Temperature"],
  ["CM3", "Helium Fill Pipe"],
  ["CM4", "Tail exit at cold mass left jumper"],
  ["CM5", "Tail exit at cold mass right jumper"],
  ["CM6", "Tail exit joint on cold mass right to HTS"],
  ["CM7", "Tail exit joint on cold mass left to HTS"],
  ["CM8", "Lead Attachment Block"],
  ["In1", "Turret/cryostat -ve left"],
  ["In2", "Turret/cryostat +ve left"],
  ["In3", "Turret/cryostat -ve right"],
  ["In4", "Turret/cryostat +ve right"],
  ["T10", "Diode 2"],
  ["T3", "HTS Lead 1 - Bottom", "htsLead1Bottom"],
  ["T4", "HTS Lead 2 - Bottom", "htsLead2Bottom"],
  ["T6", "Condenser Assembly C"],
  ["T7", "Condenser Assembly B"],
  ["T8", "Condenser Assembly A"],
  ["T9", "Diode 1"]
];

const DAILY_TRENDS_NUMBER = "([-+]?(?:\\d+(?:\\.\\d*)?|\\.\\d+)(?:e[-+]?\\d+)?)";
const DAILY_TRENDS_LOAD_CELLS = Array.from({ length: 8 }, (_, i) => i + 1);
const DAILY_TRENDS_POTS = [2, 4, 6, 8];
const DAILY_TRENDS_PLATES = Array.from({ length: 18 }, (_, i) => i + 1);
const DAILY_TRENDS_TICS = ["DSX", "DSY", "US"];
const DAILY_TRENDS_FIELDS = [
  ...DAILY_READING_FIELDS,
  ...[...DAILY_TRENDS_RTD_HIGH, ...DAILY_TRENDS_RTD_LOW]
    .filter(([, , key]) => !key)
    .map(([id, name]) => ({
      key: id, label: id + ": " + name + " (K)",
      pattern: new RegExp("^Coil Temperature for " + id + ":.*?:\\s*" + DAILY_TRENDS_NUMBER + "\\s+degrees K", "i")
    })),
  ...[
    ["turboVacuum", "Turbo Vacuum (Torr)", "Turbo(?: Pump)? (?:Vacuum )?Pressure", "\\s+Torr"],
    ["scrollVacuum", "Scroll Vacuum (Torr)", "Scroll(?: Pump)? (?:Vacuum )?Pressure", "\\s+Torr"],
    ...DAILY_TRENDS_LOAD_CELLS.map(n => ["loadCell" + n, "Load Cell " + n, "Magnet Load Cell " + n]),
    ...[1, 2].flatMap(n => ["In", "Out"].map(direction =>
      ["qdsp" + n + direction, "QDSP" + n + " HTS " + direction + " (V)", "QDSP" + n + " HTS Lead " + direction + " Voltage"])),
    ["dcct", "DCCT (A)", "Magnet Current \\(DCCT\\)"],
    ["qdsp2Secondary", "QDSP2 Secondary Current (A)", "QDSP2 Secondary Current"],
    ...["Left", "Right"].flatMap(side => [
      ["acp" + side + "Hp", side + " Hall Probe (V)", "ACP " + side + " Hall Probe Voltage"],
      ["acp" + side + "Temp", side + " Hall Temp (°C)", "ACP " + side + " Hall Temperature"]
    ]),
    ...DAILY_TRENDS_POTS.map(n => ["acp" + n + "Pot", "ACP" + n + " Pot (V)", "ACP" + n + " Pot Voltage"]),
    ...DAILY_TRENDS_PLATES.map(n => ["plate" + n, "Plate " + n + " (A)", "Range Shifter plate " + n + " current", "\\s+Amps?\\b"]),
    ...DAILY_TRENDS_TICS.map(id => ["humidity" + id, id + " Humidity (%)", "TIC Humidity:?\\s+" + id, "\\s*(?:percent|%)"])
  ].map(([key, label, prefix, suffix = "(?=\\s|[,.\" ]|$)"]) => ({
    key, label, pattern: new RegExp("^" + prefix + ":\\s*" + DAILY_TRENDS_NUMBER + suffix, "i")
  }))
];
const DAILY_TRENDS_CANDIDATE_RE = /05:00:\d{2}/;

const DAILY_TRENDS_PANELS = [
  { title: "Heater Power / Helium Pressure", gridSteps: 3, axes: [
    { unit: "W", keys: ["heaterPower"], scale: { min: 0, max: 4.5, step: 1.5 } },
    { unit: "psia", keys: ["heliumPressure"] }
  ] },
  { title: "Helium Level", axes: [{ unit: "%", keys: ["heliumLevel"], format: "fixed2" }] },
  { title: "RTD Temps - High", axes: [{ unit: "K", keys: DAILY_TRENDS_RTD_HIGH.map(([id, , key]) => key || id) }] },
  { title: "RTD Temps - Low", axes: [{ unit: "K", keys: DAILY_TRENDS_RTD_LOW.map(([id, , key]) => key || id) }] },
  { title: "External Lead Temps", axes: [
    { unit: "°C", keys: ["externalLeadPositive", "externalLeadNegative"], scale: { center: 20, step: 0.5 } }
  ] },
  { title: "Vacuum Pressure", axes: [{ unit: "Torr", keys: ["turboVacuum", "cyclotronVacuum", "cryostatVacuum", "rfVacuum"], format: "scientific" }] },
  { title: "Scroll Vacuum", axes: [{ unit: "Torr", keys: ["scrollVacuum"], format: "scientific" }] },
  { title: "Load Cells", axes: [{ unit: "kN", keys: DAILY_TRENDS_LOAD_CELLS.map(n => "loadCell" + n) }] },
  { title: "QDSP", axes: [{ unit: "V", keys: ["qdsp1In", "qdsp1Out", "qdsp2In", "qdsp2Out"] }] },
  { title: "LEM / DCCT", axes: [{ unit: "A", keys: ["dcct", "lemCurrent", "qdsp2Secondary"] }] },
  { title: "Hall Probes", axes: [
    { unit: "V", keys: ["acpLeftHp", "acpRightHp", ...DAILY_TRENDS_POTS.map(n => "acp" + n + "Pot")] },
    { unit: "°C", keys: ["acpLeftTemp", "acpRightTemp"] }
  ] },
  { title: "Range Shifter Holding Current", axes: [
    { unit: "A", keys: DAILY_TRENDS_PLATES.map(n => "plate" + n), scale: { center: 0, step: 0.1 } }
  ] },
  { title: "TIC Humidities", gridSteps: 5, reference: 5, axes: [
    { unit: "%", keys: DAILY_TRENDS_TICS.map(id => "humidity" + id), scale: { min: 0, max: 5, step: 0.1 } }
  ] }
];
const DAILY_TRENDS_COLORS = [
  "#215e8c", "#996017", "#137362", "#a83252", "#6749a6", "#43771d", "#9c4b26",
  "#008298", "#a03c88", "#566581", "#2874c8", "#b65e08", "#23813b", "#b32e26",
  "#674cbf", "#647315", "#869937", "#3a849c", "#8a4a70"
];

const DAILY_TRENDS_LABELS = new Map(DAILY_TRENDS_FIELDS.map(({ key, label }) => [
  key, label.replace(/ \(E-\d+\)/, "").replace(/ \((?:W|psia|%|K|°C|Torr|A|V)\)$/, "")
]));
for (const [id, label, key] of [...DAILY_TRENDS_RTD_HIGH, ...DAILY_TRENDS_RTD_LOW]) {
  DAILY_TRENDS_LABELS.set(key || id, id + ": " + label);
}
DAILY_TRENDS_LABELS.set("lemCurrent", "QDSP1 Secondary Current");

function formatDailyTrendsValue(value, format, digits = 6) {
  if (!Number.isFinite(value)) return "—";
  if (format === "fixed2") return value.toFixed(2);
  if (format === "scientific") return value === 0 ? "0" : Number(value.toPrecision(digits)).toExponential();
  return Number(value.toPrecision(digits)).toString();
}

function getDailyTrendsAxis(days, axis) {
  let min = Infinity;
  let max = -Infinity;
  for (const day of days) {
    for (const key of axis.keys) {
      const value = day.values[key];
      if (!Number.isFinite(value)) continue;
      min = Math.min(min, value);
      max = Math.max(max, value);
    }
  }
  if (!Number.isFinite(min)) return null;
  if (axis.scale) {
    const scale = axis.scale;
    const factor = 1 / scale.step;
    const roundUp = value => Math.ceil(value * factor) / factor;
    if (scale.center !== undefined) {
      const extent = Math.max(scale.step, roundUp(Math.max(scale.center - min, max - scale.center)));
      return { min: scale.center - extent, max: scale.center + extent };
    }
    return {
      min: scale.min - roundUp(Math.max(0, scale.min - min)),
      max: Math.max(scale.max, roundUp(max))
    };
  }
  const padding = min === max ? Math.abs(min) * 0.05 || 0.05 : (max - min) * 0.08;
  min = min >= 0 ? Math.max(0, min - padding) : min - padding;
  max += padding;
  if (axis.format === "fixed2") {
    min = Math.floor(min * 100) / 100;
    max = min + Math.max(4, Math.ceil((max - min) * 25) * 4) / 100;
  }
  return { min, max };
}

function renderDailyTrendsChart(canvas, days, panel, bounds) {
  const context = canvas.getContext("2d");
  if (!context) return null;
  const width = canvas.clientWidth || 540;
  const height = canvas.clientHeight || 180;
  const scale = window.devicePixelRatio || 1;
  canvas.width = Math.round(width * scale);
  canvas.height = Math.round(height * scale);
  context.scale(scale, scale);

  const dates = days.map(day => Date.parse(day.date));
  const ranges = panel.axes.map(axis => getDailyTrendsAxis(days, axis));
  if (!ranges.some(Boolean)) return null;
  const gridSteps = panel.gridSteps ?? 4;
  const gridValues = ranges.map(range => range
    ? Array.from({ length: gridSteps + 1 }, (_, tick) =>
      range.min + (range.max - range.min) * tick / gridSteps)
    : []);
  context.font = "11px Segoe UI, sans-serif";
  const labels = gridValues.map((values, index) => {
    const { unit, format } = panel.axes[index];
    const suffix = unit === "%" ? "%" : " " + unit;
    return values.map(value => formatDailyTrendsValue(value, format, 5) + suffix);
  });
  const margins = labels.map(axis => 11 + Math.ceil(Math.max(0, ...axis.map(label => context.measureText(label).width))));
  const left = margins[0];
  const right = width - (margins[1] ?? 11);
  const top = 12;
  const bottom = height - 29;
  const start = bounds?.start ?? dates[0];
  const end = bounds?.end ?? dates.at(-1);
  const xAt = date => start === end ? (left + right) / 2 : left + (date - start) / (end - start) * (right - left);
  const yAt = (value, { min, max }) => bottom - (value - min) / (max - min) * (bottom - top);
  const columns = [left - 7, right + 7];
  const referenceTick = gridValues[0].indexOf(panel.reference);
  const referenceColor = "#bc2525";
  function drawGridLine(y, color) {
    context.strokeStyle = color;
    context.beginPath();
    context.moveTo(left, y);
    context.lineTo(right, y);
    context.stroke();
  }
  for (let tick = 0; tick <= gridSteps; tick += 1) {
    const y = bottom - (bottom - top) * tick / gridSteps;
    const isReference = tick === referenceTick;
    drawGridLine(y, isReference ? referenceColor : "#e2e6eb");
    labels.forEach((axis, index) => {
      if (!axis.length) return;
      context.fillStyle = isReference && index === 0 ? referenceColor : "#4f5863";
      context.textAlign = index === 0 ? "right" : "left";
      context.fillText(axis[tick], columns[index], y + 4);
    });
  }
  if (panel.reference !== undefined && referenceTick < 0) {
    const y = yAt(panel.reference, ranges[0]);
    drawGridLine(y, referenceColor);
    context.fillStyle = referenceColor;
    context.textAlign = "left";
    context.fillText(panel.reference + "%", left + 5, y < top + 14 ? y + 13 : y - 4);
  }
  context.fillStyle = "#4f5863";
  const totalDays = Math.round((end - start) / DAILY_TRENDS_DAY_MS);
  const plotWidth = right - left;
  const tickLimit = plotWidth >= 790 ? 9 : plotWidth >= 300 ? 5 : 3;
  const ticks = Math.min(tickLimit, totalDays + 1);
  for (let tick = 0; tick < ticks; tick += 1) {
    const date = ticks === 1 ? start : start + Math.round(totalDays * tick / (ticks - 1)) * DAILY_TRENDS_DAY_MS;
    context.textAlign = ticks === 1 ? "center" : tick === 0 ? "left" : tick === ticks - 1 ? "right" : "center";
    context.fillText(new Date(date).toISOString().slice(5, 10), xAt(date), bottom + 17);
  }

  const series = panel.axes.flatMap((axis, index) =>
    axis.keys.map(key => ({ key, range: ranges[index] }))
  );
  series.forEach(({ key, range }, seriesIndex) => {
    if (!range) return;
    const values = days.map(day => day.values[key]);
    context.strokeStyle = context.fillStyle = DAILY_TRENDS_COLORS[seriesIndex];
    context.lineWidth = 1.6;
    context.beginPath();
    let previousDate = null;
    values.forEach((value, index) => {
      if (!Number.isFinite(value)) { previousDate = null; return; }
      const date = dates[index];
      if (previousDate !== null && date - previousDate === DAILY_TRENDS_DAY_MS) context.lineTo(xAt(date), yAt(value, range));
      else context.moveTo(xAt(date), yAt(value, range));
      previousDate = date;
    });
    context.stroke();
    values.forEach((value, index) => {
      if (!Number.isFinite(value)) return;
      if (days.length > 60 && Number.isFinite(values[index - 1]) && dates[index] - dates[index - 1] === DAILY_TRENDS_DAY_MS) return;
      context.beginPath();
      context.arc(xAt(dates[index]), yAt(value, range), 2.1, 0, Math.PI * 2);
      context.fill();
    });
  });
  return dates.map(xAt);
}

function updateDailyTrendsLegend(legend, page) {
  const items = Array.from(legend.querySelectorAll("li"));
  const last = Math.ceil(items.length / DAILY_TRENDS_LEGEND_PAGE_SIZE) - 1;
  const visiblePage = Math.min(last, Math.max(0, page));
  const start = visiblePage * DAILY_TRENDS_LEGEND_PAGE_SIZE;
  items.forEach((item, index) => {
    item.hidden = index < start || index >= start + DAILY_TRENDS_LEGEND_PAGE_SIZE;
  });
  if (last > 0) {
    legend.querySelector("[data-legend-count]").textContent = (visiblePage + 1) + " / " + (last + 1);
    legend.querySelector('[data-legend-step="-1"]').disabled = visiblePage === 0;
    legend.querySelector('[data-legend-step="1"]').disabled = visiblePage === last;
  }
  return visiblePage;
}

function buildDailyTrendsFolderHtml() {
  return [
    '<div class="automatic-folder" data-automatic-folder>',
    '<div class="daily-trends-actions">',
    '<span class="automatic-folder-label">TC Logs 分析文件夹：</span>',
    '<strong data-automatic-name hidden></strong>',
    '<button type="button" data-automatic-pick>选择路径</button>',
    '<button type="button" data-automatic-fallback hidden title="只读取本次选择的文件，关闭页面后需重新选择">仅本次导入</button>',
    '<button type="button" data-automatic-refresh disabled>更新数据</button>',
    '<button type="button" data-automatic-forget disabled title="清空文件夹模式的图表、目录记忆和浏览器缓存。磁盘上的日志文件会保留。">清空数据</button>',
    '<span class="automatic-folder-status" data-automatic-folder-status role="status" hidden></span>',
    '<input type="file" webkitdirectory multiple hidden>',
    '</div></div>'
  ].join("");
}

function initDailyTrendsToolPage(pageId) {
  if (!dailyTrendsController && pageId !== "tool-daily-trends") return;
  dailyTrendsController ??= createDailyTrendsController();
  void dailyTrendsController.activate(pageId);
}

function createDailyTrendsController() {
  const supportsDirectory = window.isSecureContext && typeof window.showDirectoryPicker === "function";
  let record;
  let entries = [];
  let manualFiles = null;
  let manualName = "";
  let scanController;
  let directoryAccess = "unknown";
  let changingFolder = false;
  let selectionMade = false;
  let offerFallback = false;
  let activePage;
  let tool;
  let mode = "folder";
  const datasets = {
    folder: { machines: [], machineIndex: 0, range: "30", status: "请选择专放 TC Logs CSV 的本地文件夹。" },
    service: { machines: [], machineIndex: 0, range: "all", status: "尚未选择 Service Log。" }
  };
  let serviceImportVersion = 0;
  let chartObserver;
  const legendPages = [];
  let chartTooltip;
  let tooltipCanvas;
  let tooltipDay;
  let tooltipHideTimer;
  let folderStatus = "";

  function setStatus(message, source = "folder") {
    datasets[source].status = message;
    if (tool && mode === source) tool.querySelector("[data-status]").textContent = message;
  }

  function renderFolders() {
    const row = tool?.querySelector("[data-automatic-folder]");
    if (!row) return;
    const selectedName = record?.handle?.name || manualName;
    const name = row.querySelector("[data-automatic-name]");
    name.textContent = selectedName;
    name.hidden = !selectedName;
    const pick = row.querySelector("[data-automatic-pick]");
    pick.disabled = changingFolder;
    pick.textContent = selectedName ? "更换路径" : "选择路径";
    const fallback = row.querySelector("[data-automatic-fallback]");
    fallback.hidden = !offerFallback;
    fallback.disabled = changingFolder;
    const refresh = row.querySelector("[data-automatic-refresh]");
    const reauthorize = directoryAccess === "needs-permission";
    refresh.disabled = Boolean(scanController) || changingFolder || !record?.handle;
    refresh.textContent = reauthorize ? "重新授权" : "更新数据";
    refresh.title = reauthorize ? "允许读取已保存的文件夹" : "重新检查文件夹，解析新增或修改的日志";
    row.querySelector("[data-automatic-forget]").disabled = changingFolder || !selectedName;
    const note = row.querySelector("[data-automatic-folder-status]");
    note.textContent = folderStatus;
    note.hidden = !folderStatus;
  }

  function hideChartTooltip() {
    clearTimeout(tooltipHideTimer);
    if (chartTooltip) chartTooltip.hidden = true;
    tooltipCanvas = undefined;
    tooltipDay = undefined;
  }

  function scheduleTooltipHide() {
    clearTimeout(tooltipHideTimer);
    tooltipHideTimer = setTimeout(hideChartTooltip, 220);
  }

  function showChartTooltip(canvas, day, series, anchorX) {
    clearTimeout(tooltipHideTimer);
    if (tooltipCanvas === canvas && tooltipDay === day) return;
    tooltipCanvas = canvas;
    tooltipDay = day;

    const escape = escapeDailyReadingsHtml;
    const rows = series.map(({ key, label, unit, format }, index) => {
      const value = day.values[key];
      if (!Number.isFinite(value)) return "";
      const formatted = formatDailyTrendsValue(value, format) + (unit === "%" ? "%" : " " + unit);
      return '<li><i aria-hidden="true" style="background:' + DAILY_TRENDS_COLORS[index] + '"></i>' +
        '<span>' + escape(label) + '</span><b>' + escape(formatted) + '</b></li>';
    }).join("");
    chartTooltip.innerHTML = '<time datetime="' + escape(day.date) + '">' + escape(day.date) + '</time>' +
      (rows ? '<ul>' + rows + '</ul>' : '<p>无数据</p>');
    chartTooltip.hidden = false;
    chartTooltip.style.maxHeight = "none";
    const gap = 6;
    const padding = 8;
    const chartTop = canvas.closest(".automatic-chart").getBoundingClientRect().top;
    const plotBottom = canvas.getBoundingClientRect().bottom;
    const footer = document.querySelector(".service-status-bar");
    const viewport = document.documentElement;
    const viewportBottom = Math.min(viewport.clientHeight, footer?.getBoundingClientRect().top ?? viewport.clientHeight);
    const above = chartTop - padding - gap;
    const below = viewportBottom - plotBottom - padding - gap;
    const placeAbove = above >= chartTooltip.offsetHeight || above >= below;
    const room = placeAbove ? above : below;
    if (room < 32) {
      hideChartTooltip();
      return;
    }
    chartTooltip.style.maxHeight = room + "px";
    chartTooltip.scrollTop = 0;
    const width = chartTooltip.offsetWidth;
    const left = Math.max(padding, Math.min(viewport.clientWidth - width - padding, anchorX - width / 2));
    const top = placeAbove ? chartTop - gap - chartTooltip.offsetHeight : plotBottom + gap;
    chartTooltip.style.left = left + "px";
    chartTooltip.style.top = top + "px";
  }

  function renderDashboard() {
    if (!tool) return;
    hideChartTooltip();
    const { machines, machineIndex } = datasets[mode];
    const machine = machines[machineIndex];
    const range = tool.querySelector("[data-range]").value;
    const week = getPreviousDailyTrendsWeek();
    const bounds = range === "last-week" ? week : undefined;
    const visible = selectDailyTrendsRange(machine?.days || [], range, week);
    const site = tool.querySelector("[data-site]");
    site.hidden = !machine;
    site.textContent = machine ? "现场 " + (machine.site || "未识别") + "  ·  Site# " + (machine.siteNumber || "未识别") : "";
    const dates = bounds
      ? [bounds.start, bounds.end].map(date => new Date(date).toISOString().slice(0, 10))
      : visible.length ? [visible[0].date, visible.at(-1).date] : [];
    tool.querySelector("[data-coverage]").textContent = dates.length
      ? dates.join(" 至 ") + " · " + visible.length + " 个 05:00 点检日"
      : "没有可显示的 05:00 点检数据。";

    const list = tool.querySelector("[data-charts]");
    chartObserver?.disconnect();
    list.innerHTML = "";
    const table = tool.querySelector("[data-table]");
    table.hidden = !visible.length;
    table.ontoggle = null;
    table.querySelector("[data-values]").replaceChildren();
    if (!visible.length) return;

    const escape = escapeDailyReadingsHtml;
    const seriesByPanel = DAILY_TRENDS_PANELS.map(({ axes }) => axes.flatMap(({ keys, unit, format }) =>
      keys.map(key => ({ key, unit, format, label: DAILY_TRENDS_LABELS.get(key) }))
    ));
    const available = new Set(visible.flatMap(day => Object.keys(day.values)));
    list.innerHTML = DAILY_TRENDS_PANELS.map((panel, index) =>
      '<section class="automatic-chart" aria-label="' + escape(panel.title) + '">' +
      '<h3>' + escape(panel.title) + '</h3><div class="automatic-chart-body"><div class="automatic-chart-plot">' +
      '<canvas data-chart="' + index + '" role="img" aria-label="' + escape(panel.title) + ' 每日趋势"></canvas>' +
      '<p class="automatic-chart-empty" hidden>此日期范围内无数据</p></div>' +
      '<div class="automatic-chart-legend" data-legend="' + index + '" role="group" aria-label="' + escape(panel.title) + ' 图例"><ul>' +
      seriesByPanel[index].map(({ key, label, unit }, seriesIndex) => {
        const name = label + (panel.axes.length > 1 ? " (" + unit + ")" : "");
        const missing = !available.has(key);
        return '<li' + (missing ? ' class="is-missing"' : '') + '><i aria-hidden="true" style="background:' +
          DAILY_TRENDS_COLORS[seriesIndex] + '"></i><span>' + escape(name) + (missing ? "（无数据）" : "") + '</span></li>';
      }).join("") + '</ul>' +
      (seriesByPanel[index].length > DAILY_TRENDS_LEGEND_PAGE_SIZE
        ? '<div class="automatic-legend-pager">' +
          '<button type="button" data-legend-step="-1" aria-label="上一页图例" title="上一页图例">◀</button>' +
          '<span data-legend-count role="status"></span>' +
          '<button type="button" data-legend-step="1" aria-label="下一页图例" title="下一页图例">▶</button></div>'
        : '') +
      '</div></div></section>'
    ).join("");
    list.querySelectorAll("[data-legend]").forEach(legend => {
      updateDailyTrendsLegend(legend, legendPages[Number(legend.dataset.legend)] ?? 0);
    });

    const draw = new Map();
    list.querySelectorAll("canvas").forEach(canvas => {
      const index = Number(canvas.dataset.chart);
      const panel = DAILY_TRENDS_PANELS[index];
      const empty = canvas.nextElementSibling;
      let positions;
      const repaint = () => {
        positions = renderDailyTrendsChart(canvas, visible, panel, bounds);
        canvas.hidden = Boolean(!positions);
        empty.hidden = Boolean(positions);
      };
      draw.set(canvas, repaint);
      repaint();
      canvas.addEventListener("pointermove", event => {
        if (!positions?.length) return;
        const bounds = canvas.getBoundingClientRect();
        const x = event.clientX - bounds.left;
        let closest = 0;
        for (let index = 1; index < positions.length; index += 1) {
          if (Math.abs(positions[index] - x) < Math.abs(positions[closest] - x)) closest = index;
        }
        showChartTooltip(canvas, visible[closest], seriesByPanel[index], bounds.left + positions[closest]);
      });
      canvas.addEventListener("pointerleave", scheduleTooltipHide);
    });
    if (typeof ResizeObserver === "function") {
      chartObserver = new ResizeObserver(records => {
        for (const { target } of records) if (target.clientWidth) draw.get(target)?.();
      });
      draw.forEach((repaint, canvas) => chartObserver.observe(canvas));
    }

    const values = table.querySelector("[data-values]");
    table.ontoggle = () => {
      if (!table.open || values.firstChild) return;
      const fields = seriesByPanel.flat();
      values.innerHTML =
        "<table><thead><tr><th scope=\"col\">日期</th>" + fields.map(({ label, unit }) =>
          '<th scope="col">' + escape(label + " (" + unit + ")") + '</th>'
        ).join("") + "</tr></thead><tbody>" + visible.map(day =>
          '<tr><th scope="row">' + escape(day.date) + '</th>' + fields.map(({ key, format }) =>
            "<td>" + formatDailyTrendsValue(day.values[key], format, 8) + "</td>"
          ).join("") + "</tr>"
        ).join("") + "</tbody></table>";
    };
    table.ontoggle();
  }

  function setEntries(nextEntries) {
    entries = nextEntries;
    setDataset("folder", entries);
  }

  function setDataset(source, nextEntries) {
    const dataset = datasets[source];
    const previous = dataset.machines[dataset.machineIndex]?.key;
    const machines = groupDailyTrendsByMachine(nextEntries);
    const retained = machines.findIndex(machine => machine.key === previous);
    const firstWithData = machines.findIndex(machine => machine.days.length);
    dataset.machines = machines;
    dataset.machineIndex = retained >= 0 ? retained : Math.max(0, firstWithData);
    if (!tool || mode !== source) return;
    updateMachineOptions();
    renderDashboard();
  }

  function updateMachineOptions() {
    const { machines, machineIndex } = datasets[mode];
    const selector = tool.querySelector("[data-machine]");
    selector.parentElement.hidden = machines.length < 2;
    selector.replaceChildren();
    machines.forEach((machine, index) => {
      const label = [machine.site, machine.siteNumber].filter(Boolean).join(" · ") || "文件名未识别";
      selector.add(new Option(label, String(index)));
    });
    selector.value = String(machineIndex);
  }

  async function updateSavedFolder(selected, operation) {
    await useDailyTrendsCache("readwrite", store => {
      const read = store.get(DAILY_TRENDS_STORAGE_KEY);
      read.onsuccess = () => {
        if (read.result?.id === selected.id) operation(store);
      };
      return read;
    });
  }

  async function saveRecord(selected, replace = false) {
    try {
      if (replace) {
        await useDailyTrendsCache("readwrite", store => {
          if (record === selected) return store.put(selected, DAILY_TRENDS_STORAGE_KEY);
        });
        selected.saved = true;
      } else {
        await updateSavedFolder(selected, store => {
          if (record === selected) store.put(selected, DAILY_TRENDS_STORAGE_KEY);
        });
      }
      return "";
    } catch (error) {
      return " 浏览器缓存不可用，本次仍可查看结果。";
    }
  }

  async function scan(requestAccess) {
    if (scanController || (!record?.handle && !manualFiles)) return;
    if (!requestAccess && directoryAccess === "needs-permission") return;
    const selected = record;
    const controller = new AbortController();
    const { signal } = controller;
    scanController = controller;
    let sources = manualFiles;
    renderFolders();
    try {
      if (selected?.handle) {
        const handle = selected.handle;
        if (directoryAccess !== "granted") {
          setStatus(requestAccess ? "请在浏览器提示中允许读取文件夹…" : "正在检查已保存文件夹的读取授权…");
          const pending = requestAccess ? handle.requestPermission({ mode: "read" }) : handle.queryPermission({ mode: "read" });
          const permission = await waitForDailyTrendsResponse(pending, requestAccess ? 30_000 : 3_000);
          signal.throwIfAborted();
          if (permission !== "granted") {
            directoryAccess = "needs-permission";
            offerFallback ||= requestAccess;
            const explanation = permission === "timeout" ? "浏览器未及时返回读取权限。" : "当前没有文件夹读取权限。";
            setStatus(explanation + "点击「重新授权」或「更换路径」。");
            return;
          }
          directoryAccess = "granted";
          offerFallback = false;
        }
        sources = [];
        setStatus("正在读取文件列表…");
        for await (const entry of handle.values()) {
          signal.throwIfAborted();
          if (entry.kind === "file") sources.push(entry);
        }
      }
      const result = await scanDailyTrendsFiles(sources, entries, {
        signal,
        onRecent: setEntries,
        onProgress(current, total, recentShown) {
          const stage = recentShown ? "已显示近期图表 · 继续扫描" : "正在按日期扫描";
          setStatus(stage + " " + current + "/" + total + "…");
        }
      });
      signal.throwIfAborted();
      setEntries(result.entries);
      let cacheNote = "";
      if (selected) {
        selected.entries = result.entries.slice().sort((a, b) => b.lastModified - a.lastModified).slice(0, DAILY_TRENDS_CACHE_LIMIT);
        cacheNote = await saveRecord(selected, !selected.saved);
        signal.throwIfAborted();
      }
      let message = "扫描完成 · " + result.parsed + " 份新解析 · " + result.reused + " 份使用缓存 · " + result.skipped + " 份无法读取或格式不符。" + cacheNote;
      if (selected && result.entries.length > DAILY_TRENDS_CACHE_LIMIT) {
        message += " 缓存保留最近修改的 " + DAILY_TRENDS_CACHE_LIMIT + " 份文件摘要。";
      }
      if (!selected) message += " 临时导入，重新打开网页时需再次选择。";
      setStatus(message);
    } catch (error) {
      if (!signal.aborted) {
        if (selected && (directoryAccess !== "granted" || ["NotAllowedError", "SecurityError"].includes(error?.name))) {
          directoryAccess = "needs-permission";
          offerFallback ||= requestAccess;
          setStatus("浏览器未能读取已保存的文件夹。点击「重新授权」或「更换路径」。");
        } else {
          setStatus("无法扫描文件夹：" + (error?.message || "未知错误"));
        }
      }
    } finally {
      if (scanController === controller) {
        scanController = undefined;
        renderFolders();
      }
    }
  }

  function replaceFolder(nextRecord, files = null, name = "") {
    selectionMade = true;
    scanController?.abort();
    scanController = undefined;
    record = nextRecord;
    directoryAccess = nextRecord ? "granted" : "unknown";
    manualFiles = files;
    manualName = name;
    setEntries(nextRecord?.entries || []);
    renderFolders();
  }

  function bindFolder(row) {
    if (!row || row.dataset.bound) return;
    row.dataset.bound = "true";
    const input = row.querySelector('input[type="file"]');
    row.querySelector("[data-automatic-pick]").addEventListener("click", async () => {
      if (!supportsDirectory) {
        input.click();
        return;
      }
      changingFolder = true;
      folderStatus = "等待选择文件夹…";
      renderFolders();
      try {
        const options = { mode: "read", id: "mevion-tc-logs" };
        if (record?.handle) options.startIn = record.handle;
        const handle = await window.showDirectoryPicker(options);
        const previous = record;
        const sameFolder = previous?.handle?.name === handle.name &&
          await waitForDailyTrendsResponse(handle.isSameEntry(previous.handle).catch(() => false), 1_500) === true;
        const selected = {
          handle,
          id: crypto.randomUUID(),
          version: DAILY_TRENDS_CACHE_VERSION,
          entries: sameFolder ? previous.entries : []
        };
        offerFallback = false;
        folderStatus = "";
        replaceFolder(selected);
        void saveRecord(selected, true).then(note => {
          if (note && record === selected) {
            folderStatus = note.trim();
            renderFolders();
          }
        });
        if (activePage === "tool-daily-trends") void scan(false);
        else setStatus("打开 Automatic 后扫描已选择的文件夹。");
      } catch (error) {
        const canceled = error?.name === "AbortError";
        offerFallback ||= !canceled;
        folderStatus = canceled ? "未更换文件夹。" : "文件夹选择失败，可用「仅本次导入」。";
      } finally {
        changingFolder = false;
        renderFolders();
      }
    });
    row.querySelector("[data-automatic-fallback]").addEventListener("click", () => input.click());
    input.addEventListener("change", () => {
      const files = Array.from(input.files || []);
      input.value = "";
      if (!files.length) return;
      offerFallback = false;
      folderStatus = "本次导入";
      replaceFolder(null, files.filter(file => file.webkitRelativePath.split("/").length <= 2),
        files[0].webkitRelativePath.split("/")[0] || "临时文件夹");
      if (activePage === "tool-daily-trends") void scan(false);
      else setStatus("打开 Automatic 后扫描临时导入的文件夹。");
    });
    row.querySelector("[data-automatic-refresh]")?.addEventListener("click", () => void scan(true));
    row.querySelector("[data-automatic-forget]")?.addEventListener("click", async () => {
      offerFallback = false;
      folderStatus = "";
      replaceFolder(null);
      try {
        if (supportsDirectory) {
          await useDailyTrendsCache("readwrite", store => {
            const saved = store.get(DAILY_TRENDS_STORAGE_KEY);
            saved.onsuccess = () => {
              if (saved.result && saved.result.id !== record?.id) store.delete(DAILY_TRENDS_STORAGE_KEY);
            };
            return saved;
          });
        }
        if (!record && !manualFiles) setStatus("已清空文件夹模式的数据。请选择文件夹。");
      } catch {
        if (!record && !manualFiles) setStatus("本次已取消选择，浏览器缓存未能清除。");
      }
    });
  }

  function bindServiceInput(root) {
    const input = root.querySelector('input[type="file"]');
    const dropZone = root.querySelector(".file-drop-zone");
    const setServiceStatus = message => setStatus(message, "service");

    async function loadServiceLog(files) {
      if (!files?.length) return;
      const version = ++serviceImportVersion;
      if (files.length !== 1 || !/\.csv$/i.test(files[0].name)) {
        setServiceStatus("请选择一份 Service Log CSV 文件。");
        return;
      }
      const file = files[0];
      setDataset("service", []);
      setServiceStatus("正在读取 " + file.name + "…");
      try {
        const snapshots = await summarizeDailyTrendsFile(file);
        if (version !== serviceImportVersion) return;
        if (!snapshots.some(snapshot => snapshot.hasMarker)) {
          setServiceStatus(file.name + " 中未找到 05:00 SERVICE_PM 点检快照。");
          return;
        }
        setDataset("service", [{ name: file.name, snapshots }]);
        setServiceStatus("已导入 " + file.name);
      } catch {
        if (version === serviceImportVersion) setServiceStatus("无法读取 " + file.name + "，请重新选择 Service Log CSV 文件。");
      }
    }

    dropZone.addEventListener("click", () => input.click());
    input.addEventListener("change", () => {
      void loadServiceLog(input.files);
      input.value = "";
    });
    dropZone.addEventListener("dragover", event => {
      event.preventDefault();
      dropZone.classList.add("dragover");
    });
    dropZone.addEventListener("dragleave", () => dropZone.classList.remove("dragover"));
    dropZone.addEventListener("drop", event => {
      event.preventDefault();
      dropZone.classList.remove("dragover");
      void loadServiceLog(event.dataTransfer.files);
    });
  }

  function renderMode() {
    const dataset = datasets[mode];
    tool.querySelector("[data-automatic-folder]").hidden = mode !== "folder";
    tool.querySelector("[data-service-input]").hidden = mode !== "service";
    tool.querySelector("[data-range]").value = dataset.range;
    tool.querySelector("[data-status]").textContent = dataset.status;
    updateMachineOptions();
    renderDashboard();
  }

  function bindTool(root) {
    if (!root || tool === root) return;
    tool = root;
    if (!chartTooltip) {
      chartTooltip = document.createElement("div");
      chartTooltip.className = "automatic-chart-tooltip";
      chartTooltip.setAttribute("role", "tooltip");
      chartTooltip.hidden = true;
      document.body.append(chartTooltip);
      chartTooltip.addEventListener("pointerenter", () => clearTimeout(tooltipHideTimer));
      chartTooltip.addEventListener("pointerleave", scheduleTooltipHide);
      window.addEventListener("scroll", event => {
        if (event.target !== chartTooltip) hideChartTooltip();
      }, true);
      window.addEventListener("resize", hideChartTooltip);
    }
    tool.innerHTML = [
      buildDailyTrendsFolderHtml(),
      '<div data-service-input hidden>',
      '<button type="button" class="file-drop-zone automatic-service-drop">',
      '<span class="file-drop-title">点击或拖拽文件到此处</span>',
      '<span class="file-drop-subtitle">选择一份 Service Log CSV，查看每日 05:00 点检数据</span></button>',
      '<input type="file" accept=".csv" hidden></div>',
      '<div class="automatic-toolbar">',
      '<p class="daily-trends-status" data-status role="status"></p>',
      '<div class="automatic-layout-switch" role="group" aria-label="图表布局">',
      '<button type="button" data-chart-layout="list" aria-label="列表" title="列表：每行一张图" aria-pressed="false">',
      '<span class="automatic-layout-icon is-list" aria-hidden="true"></span></button>',
      '<button type="button" data-chart-layout="grid" aria-label="图格" title="图格：并排显示图表" aria-pressed="true">',
      '<span class="automatic-layout-icon is-grid" aria-hidden="true"></span></button>',
      '</div></div>',
      '<div class="daily-trends-actions automatic-filters">',
      '<p class="automatic-site" data-site hidden></p>',
      '<label hidden>设备 <select data-machine></select></label>',
      '<label>日期范围 <select data-range><option value="7" title="截至最新点检日">最近 7 天</option>',
      '<option value="30" title="截至最新点检日" selected>最近 30 天</option>',
      '<option value="last-week">上个礼拜（周一至周日）</option><option value="all">全部日期</option></select></label>',
      '</div><p class="automatic-coverage" data-coverage></p>',
      '<div class="automatic-charts" data-charts data-layout="grid"></div>',
      '<details data-table hidden><summary>查看每日数值</summary><div class="automatic-values" data-values></div></details>'
    ].join("");
    bindFolder(tool.querySelector("[data-automatic-folder]"));
    bindServiceInput(tool.querySelector("[data-service-input]"));
    const modeSelect = tool.closest(".cached-page").querySelector("[data-automatic-mode]");
    modeSelect.value = mode;
    modeSelect.addEventListener("change", () => {
      mode = modeSelect.value;
      renderMode();
    });
    const charts = tool.querySelector("[data-charts]");
    charts.addEventListener("click", event => {
      const button = event.target.closest("[data-legend-step]");
      if (!button) return;
      const legend = button.closest("[data-legend]");
      const index = Number(legend.dataset.legend);
      const next = (legendPages[index] ?? 0) + Number(button.dataset.legendStep);
      legendPages[index] = updateDailyTrendsLegend(legend, next);
      if (button.disabled) legend.querySelector("[data-legend-step]:enabled")?.focus();
    });
    const layoutButtons = tool.querySelectorAll("[data-chart-layout]");
    layoutButtons.forEach(button => button.addEventListener("click", () => {
      const layout = button.dataset.chartLayout;
      if (charts.dataset.layout === layout) return;
      charts.dataset.layout = layout;
      layoutButtons.forEach(control => control.setAttribute("aria-pressed", String(control === button)));
      renderDashboard();
    }));
    tool.querySelector("[data-range]").addEventListener("change", event => {
      datasets[mode].range = event.target.value;
      renderDashboard();
    });
    tool.querySelector("[data-machine]").addEventListener("change", event => {
      datasets[mode].machineIndex = Number(event.target.value);
      renderDashboard();
    });
    renderMode();
  }

  const ready = (async () => {
    if (!supportsDirectory) {
      setStatus("当前浏览器支持临时导入。重新打开网页时需再次选择文件夹。");
      return;
    }
    try {
      const saved = await useDailyTrendsCache("readonly", store => store.get(DAILY_TRENDS_STORAGE_KEY));
      if (selectionMade || !saved?.handle) return;
      delete saved.path;
      record = saved;
      record.saved = true;
      if (record.version !== DAILY_TRENDS_CACHE_VERSION) record.entries = [];
      record.version = DAILY_TRENDS_CACHE_VERSION;
      setEntries(record.entries || []);
      renderFolders();
    } catch (error) {
      if (!selectionMade) setStatus("浏览器缓存不可用，仍可选择文件夹并查看趋势。");
    }
  })();

  return {
    async activate(pageId) {
      activePage = pageId;
      if (pageId !== "tool-daily-trends") {
        hideChartTooltip();
        return;
      }
      bindTool(document.getElementById("dailyTrendsToolRoot"));
      renderFolders();
      await ready;
      if (pageId === "tool-daily-trends" && activePage === pageId) await scan(false);
    }
  };
}
