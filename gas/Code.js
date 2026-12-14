/**
 * Life System v2 — Google Workspace Backend (Apps Script)
 * Bound to: Life System DB (Google Sheet)
 *
 * Script Properties to set (Project Settings -> Script Properties):
 *   API_TOKEN         = <generate a long random string, e.g. 40+ chars>
 *   ULTRAHUMAN_TOKEN  = <your Ultrahuman Personal API Token>
 */

const TZ = 'America/Detroit';
const UH_API = 'https://partner.ultrahuman.com/api/v1/partner/daily_metrics';

// Calendar display names mapped to clean labels for the PWA & Echo
const CAL_MAP = [
  { match: /^Main$/i, role: 'Main' },
  { match: /^nicholaswesleypalmer@gmail\.com$/i, role: 'Main' },
  { match: /^Classes$/i, role: 'Classes' },
  { match: /Canvas/i, role: 'Canvas' },
  { match: /Connecteam/i, role: 'Prime IV' },
  { match: /^Family$/i, role: 'Family' },
  { match: /^(Gemini|Claude)$/i, role: 'Gemini' }
];

const TABLE_SHEETS = {
  config: 'Config',
  profiles: 'Config',
  areas: 'Areas',
  metrics: 'Metrics',
  tasks: 'Tasks',
  checkins: 'Checkins',
  goals: 'Goals',
  journal: 'Journal',
  journal_entries: 'Journal',
  notes: 'Notes',
  records: 'Records',
  assets: 'Assets',
  asset_logs: 'Asset_Logs',
  books: 'Books',
  people: 'People',
  inventory_items: 'Inventories',
  courses: 'Courses',
  degree_reqs: 'Degree_Reqs',
  scholarships: 'Scholarships',
  key_dates: 'Key_Dates',
  edu_schools: 'Edu_Schools',
  edu_courses: 'Edu_Courses',
  ring_days: 'Ring_Days',
  logs: 'Logs'
};

const JSON_COLS = new Set(['settings', 'tags', 'top_three', 'gratitude', 'data', 'vals']);

// ==================== HTTP ENTRY POINTS ====================

function doGet(e) {
  try {
    const params = (e && e.parameter) || {};
    assertAuth_(params.token);
    const action = params.action || 'bootstrap';

    if (action === 'bootstrap') return jsonOut_(buildBootstrap_());
    if (action === 'bedside_view') return jsonOut_(buildBedsideView_());
    if (action === 'rows') {
      const sheetName = TABLE_SHEETS[params.table];
      if (!sheetName) throw new Error('Unknown table');
      return jsonOut_({ ok: true, rows: readSheet_(sheetName) });
    }
    throw new Error('Unknown action: ' + action);
  } catch (err) {
    return jsonOut_({ ok: false, error: err.message });
  }
}

function doPost(e) {
  try {
    const body = JSON.parse((e && e.postData && e.postData.contents) || '{}');
    const params = (e && e.parameter) || {};
    assertAuth_(body.token || params.token);
    const action = body.action || 'bootstrap';

    if (action === 'bootstrap') return jsonOut_(buildBootstrap_());
    if (action === 'bedside_view') return jsonOut_(buildBedsideView_());
    if (action === 'rows') {
      const sheetName = TABLE_SHEETS[body.table];
      if (!sheetName) throw new Error('Unknown table: ' + body.table);
      return jsonOut_({ ok: true, rows: readSheet_(sheetName) });
    }
    if (action === 'insert') return jsonOut_(insertRow_(body.table, body.row));
    if (action === 'update') return jsonOut_(updateRow_(body.table, body.id, body.patch));
    if (action === 'delete') return jsonOut_(deleteRow_(body.table, body.id));
    if (action === 'upsert_checkin') return jsonOut_(upsertCheckin_(body.row));
    if (action === 'bedside_checkin') return jsonOut_(handleBedsideCheckin_(body.kind, body.vals));
    if (action === 'sync_ring') return jsonOut_(syncUltrahumanRing());

    throw new Error('Unknown POST action: ' + action);
  } catch (err) {
    return jsonOut_({ ok: false, error: err.message });
  }
}

// ==================== BOOTSTRAP & BEDSIDE ====================

function buildBootstrap_() {
  const cfg = readSheet_('Config')[0] || { id: 'nick', display_name: 'Nick', timezone: TZ, settings: {} };
  const events = fetchLiveCalendarEvents_(-14, 60);

  return {
    ok: true,
    profile: cfg,
    areas: readSheet_('Areas'),
    metrics: readSheet_('Metrics'),
    tasks: readSheet_('Tasks'),
    logs: readSheet_('Logs'),
    checkins: readSheet_('Checkins'),
    goals: readSheet_('Goals'),
    people: readSheet_('People'),
    journal: readSheet_('Journal'),
    notes: readSheet_('Notes'),
    events: events,
    synced_at: new Date().toISOString()
  };
}

function buildBedsideView_() {
  const now = new Date();
  const hour = Number(Utilities.formatDate(now, TZ, 'H'));
  const baseDate = new Date(now.getTime() - (hour < 5 ? 86400000 : 0));
  const dayStr = Utilities.formatDate(baseDate, TZ, 'yyyy-MM-dd');

  const events = fetchLiveCalendarEvents_(0, 2).map(ev => ({
    title: ev.title,
    start: ev.starts_at,
    end: ev.ends_at,
    all_day: ev.all_day,
    cal: ev.calendar_name
  }));

  const checkins = readSheet_('Checkins');
  const morningDone = checkins.some(c => dayKey_(c.day) === dayStr && c.kind === 'morning');
  const nightDone = checkins.some(c => dayKey_(c.day) === dayStr && c.kind === 'night');

  const tasks = readSheet_('Tasks')
    .filter(t => t.status === 'open')
    .map(t => ({
      id: t.id,
      title: t.title || '',
      priority: Number(t.priority || 0),
      due: dayKey_(t.due_date || t.scheduled_for)
    }))
    .filter(t => t.title && t.due && t.due <= dayStr)
    .sort((a, b) => (b.priority - a.priority) || a.due.localeCompare(b.due))
    .slice(0, 10)
    .map(t => ({ id: t.id, title: t.title, due_date: t.due }));

  return {
    ok: true,
    tz: TZ,
    day: dayStr,
    events: events,
    tasks: tasks,
    checkins: { morning: morningDone, night: nightDone },
    synced_at: now.toISOString()
  };
}

function handleBedsideCheckin_(kind, vals) {
  if (kind !== 'morning' && kind !== 'night') throw new Error('Invalid kind');
  const input = vals || {};
  const now = new Date();
  const hour = Number(Utilities.formatDate(now, TZ, 'H'));
  const baseDate = new Date(now.getTime() - (kind === 'night' && hour < 5 ? 86400000 : 0));
  const dayStr = Utilities.formatDate(baseDate, TZ, 'yyyy-MM-dd');

  const row = {
    kind: kind,
    day: dayStr,
    mood: toScale_(input.mood),
    energy: toScale_(input.energy),
    stress: toScale_(input.stress),
    focus: toScale_(input.focus),
    sleep_quality: toScale_(input.sleep_quality),
    intention: input.intention || '',
    win: input.win || '',
    lesson: input.lesson || '',
    data: Object.assign({ via: 'bedside' }, input.tomorrow ? { tomorrow: input.tomorrow } : {})
  };
  upsertCheckin_(row);
  return { ok: true, message: `${kind} check-in saved for ${dayStr}` };
}

// ==================== LIVE GOOGLE CALENDAR ====================

function fetchLiveCalendarEvents_(daysBack, daysAhead) {
  const now = new Date();
  const start = new Date(now.getTime() + daysBack * 86400000);
  const end = new Date(now.getTime() + daysAhead * 86400000);
  const out = [];

  for (const cal of CalendarApp.getAllCalendars()) {
    const rawName = cal.getName();
    const mapped = CAL_MAP.find(m => m.match.test(rawName));
    if (!mapped) continue;

    for (const ev of cal.getEvents(start, end)) {
      const isAllDay = ev.isAllDayEvent();
      out.push({
        id: `${ev.getId()}_${ev.getStartTime().getTime()}`,
        title: ev.getTitle() || '(Untitled)',
        starts_at: isAllDay
          ? Utilities.formatDate(ev.getAllDayStartDate(), 'UTC', "yyyy-MM-dd'T'00:00:00'Z'")
          : ev.getStartTime().toISOString(),
        ends_at: isAllDay
          ? Utilities.formatDate(ev.getAllDayEndDate(), 'UTC', "yyyy-MM-dd'T'00:00:00'Z'")
          : ev.getEndTime().toISOString(),
        all_day: isAllDay,
        location: ev.getLocation() || null,
        calendar_name: mapped.role,
        description: ev.getDescription() || null
      });
    }
  }
  out.sort((a, b) => a.starts_at.localeCompare(b.starts_at));
  return out;
}

// ==================== ULTRAHUMAN RING SYNC ====================

function syncUltrahumanRing() {
  const token = PropertiesService.getScriptProperties().getProperty('ULTRAHUMAN_TOKEN');
  if (!token) return { ok: true, setup: true, error: 'Set ULTRAHUMAN_TOKEN in Script Properties' };

  const days = [2, 1, 0].map(offset => {
    const d = new Date(Date.now() - offset * 86400000);
    return Utilities.formatDate(d, TZ, 'yyyy-MM-dd');
  });

  const saved = [];
  for (const day of days) {
    const res = UrlFetchApp.fetch(`${UH_API}?date=${day}`, {
      headers: { Authorization: token.trim(), Accept: 'application/json' },
      muteHttpExceptions: true
    });
    if (res.getResponseCode() !== 200) continue;
    const body = JSON.parse(res.getContentText());
    const vals = normalizeUltrahuman_(body);
    if (!vals.sleep_hours && !vals.hrv && !vals.steps) continue;

    upsertRingDay_(day, vals);
    saved.push({ day: day, sleep_hours: vals.sleep_hours || null });
  }
  return { ok: true, saved: saved };
}

function upsertRingDay_(day, vals) {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const sh = ss.getSheetByName('Ring_Days');
  const rows = readSheet_('Ring_Days');
  const dayKey = dayKey_(day);
  const idx = rows.findIndex(r => dayKey_(r.day) === dayKey);
  const nowIso = new Date().toISOString();

  if (idx >= 0) {
    sh.getRange(idx + 2, 4, 1, 2).setValues([[JSON.stringify(vals), nowIso]]);
  } else {
    sh.appendRow([`rd-${dayKey}`, dayKey, 'ultrahuman', JSON.stringify(vals), nowIso]);
  }

  // Mirror headline metrics into Logs so daily charts work seamlessly
  const metrics = readSheet_('Metrics');
  const logsSh = ss.getSheetByName('Logs');
  const existingLogs = readSheet_('Logs');
  const headline = ['sleep_hours', 'sleep_score', 'hrv', 'resting_hr', 'steps'];

  for (const key of headline) {
    if (vals[key] == null) continue;
    const m = metrics.find(x => x.key === key);
    if (!m) continue;
    const extId = `ring:${key}:${day}`;
    const logIdx = existingLogs.findIndex(l => l.external_id === extId);
    if (logIdx >= 0) {
      if (existingLogs[logIdx].source !== 'fixed') {
        logsSh.getRange(logIdx + 2, 3).setValue(vals[key]);
      }
    } else {
      logsSh.appendRow([
        Utilities.getUuid(),
        m.id,
        vals[key],
        '',
        `${day}T17:00:00Z`,
        '',
        'ring',
        extId
      ]);
    }
  }
}

/**
 * ONE-TIME BACKFILL: Run this once from the Apps Script editor.
 * Reads `life-system-data-export.json` from your Drive and loads all 46 Ring_Days + Logs.
 */
function importHistoricalFromDrive() {
  const files = DriveApp.getFilesByName('life-system-data-export.json');
  if (!files.hasNext()) throw new Error('life-system-data-export.json not found in Drive');
  const data = JSON.parse(files.next().getBlob().getDataAsString());

  let ringCount = 0;
  for (const r of (data.ring_days || [])) {
    if (!r.day || !r.vals) continue;
    upsertRingDay_(r.day, r.vals);
    ringCount++;
  }

  const logsSh = SpreadsheetApp.getActiveSpreadsheet().getSheetByName('Logs');
  const existingIds = new Set(readSheet_('Logs').map(l => l.id));
  let logCount = 0;
  for (const l of (data.logs || [])) {
    if (existingIds.has(l.id)) continue;
    logsSh.appendRow([
      l.id, l.metric_id, l.value_num ?? '', l.value_text ?? '',
      l.occurred_at, l.note ?? '', l.source || 'app', l.external_id ?? ''
    ]);
    logCount++;
  }
  Logger.log(`Backfill complete: ${ringCount} ring days, ${logCount} manual logs.`);
}

/**
 * ONE-TIME BACKFILL: Run this once from the Apps Script editor.
 * Reads `life-system-data-export.json` from your Drive and populates `Journal` and `Notes` verbatim
 * (skipping any IDs that are already present in each tab).
 */
function importJournalAndNotesFromDrive() {
  const files = DriveApp.getFilesByName('life-system-data-export.json');
  if (!files.hasNext()) throw new Error('life-system-data-export.json not found in Drive');
  const data = JSON.parse(files.next().getBlob().getDataAsString());

  const jRes = importTabFromExport_('Journal', data.journal_entries || data.journal || []);
  const nRes = importTabFromExport_('Notes', data.notes || []);

  const summary = {
    ok: true,
    journalAdded: jRes.added,
    journalSkipped: jRes.skipped,
    notesAdded: nRes.added,
    notesSkipped: nRes.skipped
  };
  Logger.log(
    `Journal & Notes import complete: Journal +${summary.journalAdded} (${summary.journalSkipped} skipped), ` +
    `Notes +${summary.notesAdded} (${summary.notesSkipped} skipped).`
  );
  return summary;
}

function importTabFromExport_(sheetName, items) {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const sh = ss.getSheetByName(sheetName);
  if (!sh) throw new Error('Sheet not found: ' + sheetName);
  const headers = sh.getRange(1, 1, 1, sh.getLastColumn()).getValues()[0];
  const existingIds = new Set(readSheet_(sheetName).map(r => String(r.id || '')).filter(Boolean));

  const plainCols = new Set(['id', 'area_id', 'title', 'body', 'tags', 'author', 'occurred_at', 'created_at', 'updated_at']);
  const rowsToWrite = [];
  let skipped = 0;

  for (const item of (items || [])) {
    if (!item || item.id == null || item.id === '' || existingIds.has(String(item.id))) {
      skipped++;
      continue;
    }
    rowsToWrite.push(headers.map(h => serializeCell_(h, item[h])));
    existingIds.add(String(item.id));
  }

  if (rowsToWrite.length > 0) {
    const startRow = Math.max(sh.getLastRow() + 1, 2);
    const neededEnd = startRow + rowsToWrite.length - 1;
    if (neededEnd > sh.getMaxRows()) sh.insertRowsAfter(sh.getMaxRows(), neededEnd - sh.getMaxRows());
    headers.forEach((h, c) => {
      if (plainCols.has(h)) sh.getRange(startRow, c + 1, rowsToWrite.length, 1).setNumberFormat('@');
    });
    sh.getRange(startRow, 1, rowsToWrite.length, headers.length).setValues(rowsToWrite);
  }

  return { added: rowsToWrite.length, skipped: skipped };
}

// ==================== GENERIC SHEET CRUD ====================

function readSheet_(sheetName) {
  const sh = SpreadsheetApp.getActiveSpreadsheet().getSheetByName(sheetName);
  if (!sh) return [];
  const data = sh.getDataRange().getValues();
  if (data.length < 2) return [];
  const headers = data[0];
  return data.slice(1).filter(r => r.some(c => c !== '')).map(row => {
    const obj = {};
    headers.forEach((h, i) => {
      let v = row[i];
      if (v instanceof Date) v = v.toISOString();
      if (JSON_COLS.has(h) && typeof v === 'string' && v.trim()) {
        try { v = JSON.parse(v); } catch (_) {}
      }
      obj[h] = v === '' ? null : v;
    });
    return obj;
  });
}

function insertRow_(table, row) {
  const sheetName = TABLE_SHEETS[table];
  if (!sheetName) throw new Error('Unknown table: ' + table);
  const sh = SpreadsheetApp.getActiveSpreadsheet().getSheetByName(sheetName);
  const headers = sh.getRange(1, 1, 1, sh.getLastColumn()).getValues()[0];
  const rec = Object.assign({ id: Utilities.getUuid(), created_at: new Date().toISOString(), updated_at: new Date().toISOString() }, row);
  const values = headers.map(h => serializeCell_(h, rec[h]));
  const nextRow = Math.max(sh.getLastRow() + 1, 2);
  if (nextRow > sh.getMaxRows()) sh.insertRowsAfter(sh.getMaxRows(), nextRow - sh.getMaxRows());
  values.forEach((v, c) => {
    if (isFormulaRisk_(v)) sh.getRange(nextRow, c + 1).setNumberFormat('@');
  });
  sh.getRange(nextRow, 1, 1, headers.length).setValues([values]);
  return { ok: true, row: rec };
}

function updateRow_(table, id, patch) {
  const sheetName = TABLE_SHEETS[table];
  if (!sheetName) throw new Error('Unknown table: ' + table);
  const sh = SpreadsheetApp.getActiveSpreadsheet().getSheetByName(sheetName);
  const data = sh.getDataRange().getValues();
  const headers = data[0];
  const idCol = headers.indexOf('id');
  const rowIdx = data.findIndex((r, i) => i > 0 && String(r[idCol]) === String(id));
  if (rowIdx < 0) throw new Error('Row not found');

  const updated = Object.assign({}, patch, { updated_at: new Date().toISOString() });
  headers.forEach((h, c) => {
    if (h !== 'id' && h in updated) {
      const val = serializeCell_(h, updated[h]);
      const cell = sh.getRange(rowIdx + 1, c + 1);
      if (isFormulaRisk_(val)) cell.setNumberFormat('@');
      cell.setValue(val);
    }
  });
  return { ok: true };
}

function deleteRow_(table, id) {
  const sheetName = TABLE_SHEETS[table];
  if (!sheetName) throw new Error('Unknown table: ' + table);
  const sh = SpreadsheetApp.getActiveSpreadsheet().getSheetByName(sheetName);
  const data = sh.getDataRange().getValues();
  const idCol = data[0].indexOf('id');
  const rowIdx = data.findIndex((r, i) => i > 0 && String(r[idCol]) === String(id));
  if (rowIdx > 0) sh.deleteRow(rowIdx + 1);
  return { ok: true };
}

function upsertCheckin_(row) {
  const rows = readSheet_('Checkins');
  const day = dayKey_(row && row.day);
  const normalized = Object.assign({}, row, day ? { day: day } : {});
  const hit = rows.find(r => r.kind === normalized.kind && dayKey_(r.day) === day);
  if (hit) return updateRow_('checkins', hit.id, normalized);
  return insertRow_('checkins', normalized);
}

// ==================== HELPERS ====================

function dayKey_(v) {
  if (v == null || v === '') return '';
  return String(v).trim().slice(0, 10);
}

function isFormulaRisk_(v) {
  return typeof v === 'string' && /^(=|\+(?!\d)|-(?![\d.]))/.test(v);
}

function assertAuth_(token) {
  const expected = PropertiesService.getScriptProperties().getProperty('API_TOKEN');
  if (!expected || token !== expected) throw new Error('Unauthorized');
}

function serializeCell_(col, val) {
  if (val == null) return '';
  if (JSON_COLS.has(col) || typeof val === 'object') return JSON.stringify(val);
  return val;
}

function toScale_(v) {
  const n = Number(v);
  return Number.isInteger(n) && n >= 1 && n <= 10 ? n : '';
}

function jsonOut_(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(ContentService.MimeType.JSON);
}

function normalizeUltrahuman_(body) {
  const found = {};
  function walk(node, depth) {
    if (!node || typeof node !== 'object' || depth > 8) return;
    if (Array.isArray(node)) { node.forEach(x => walk(x, depth + 1)); return; }
    if (typeof node.type === 'string' && node.object) {
      const o = node.object;
      const v = o.total ?? o.value ?? o.avg ?? o.score ?? (o.seconds ? o.seconds / 60 : null);
      if (typeof v === 'number' && !(node.type in found)) found[node.type] = v;
      walk(o, depth + 1);
      return;
    }
    Object.keys(node).forEach(k => {
      const v = node[k];
      if (typeof v === 'number' && !(k in found)) found[k] = v;
      else if (v && typeof v === 'object') walk(v, depth + 1);
    });
  }
  walk(body, 0);
  const toH = x => (x == null ? null : x > 1440 ? +(x / 3600).toFixed(2) : x > 24 ? +(x / 60).toFixed(2) : +x.toFixed(2));
  const out = {
    sleep_hours: toH(found.total_sleep ?? found.sleep_duration),
    sleep_score: found.sleep_score ?? null,
    hrv: found.avg_sleep_hrv ?? found.hrv ?? null,
    resting_hr: found.night_rhr ?? found.sleep_rhr ?? null,
    steps: found.steps ?? null,
    deep_h: toH(found.deep_sleep),
    rem_h: toH(found.rem_sleep),
    light_h: toH(found.light_sleep),
    recovery_index: found.recovery_index ?? null,
    movement_index: found.movement_index ?? null,
    vo2_max: found.vo2_max ?? null,
    spo2: found.spo2 ?? null
  };
  Object.keys(out).forEach(k => { if (out[k] == null) delete out[k]; });
  return out;
}