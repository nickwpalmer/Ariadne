/**
 * Ariadne v5.0 — Google Workspace Backend (Apps Script)
 * Bound to: Ariadne DB (Google Sheet inside My Drive / Ariadne/)
 *
 * Script Properties to set (Project Settings -> Script Properties):
 *   API_TOKEN          = <generate a long random string, e.g. 40+ chars>
 *   ULTRAHUMAN_TOKEN   = <your Ultrahuman Personal API Token>
 *   WEATHER_LAT        = <optional latitude for weather-aware commute>
 *   WEATHER_LON        = <optional longitude for weather-aware commute>
 *   HOME_ADDR          = <optional default home address>
 *   SCHOOL_ADDR        = <optional default school address>
 *   WORK_ADDR          = <optional default workplace address>
 *   WORK_CAL_PATTERN   = <optional regex source for read-only work calendar; default "Connecteam|^Work$">
 *   EXCLUDED_CAL_NAMES = <optional comma-separated retired calendar names to skip>
 *
 * One-time setup in Apps Script Editor after v5 deploy:
 *   Run `setupAutoSync()` once to authorize Drive, Docs, Calendar, Google Tasks,
 *   and Maps, install automatic triggers (including weekly backup snapshots),
 *   and build System Index.md.
 */

const TZ = 'America/Detroit';
const APP_VERSION = '5.7.0';
const CHECKIN_ROLLOVER_HOUR = 4; // 4:00 AM America/Detroit — matches frontend src/lib/dates.ts
const UH_API = 'https://partner.ultrahuman.com/api/v1/partner/daily_metrics';
const COMMUTE_CACHE_KEY = 'ariadne_commute_v5';
const DRIVE_SUMMARY_CACHE_KEY = 'ariadne_drive_summary_v5';
const DRIVE_TREE_CACHE_KEY = 'ariadne_drive_tree_v5';

const ARIADNE_ROOT_NAME = 'Ariadne';
const SYSTEM_INDEX_NAME = 'System Index.md';
const BACKUPS_FOLDER_NAME = 'Backups';
const MAX_UPLOAD_BYTES = 8 * 1024 * 1024; // 8 MB safe Apps Script POST cap

/**
 * Standardized 3 active calendars:
 *   1. Main (personal & ad-hoc commitments, writable)
 *   2. Classes (semester lectures/labs, writable)
 *   3. Work / Connecteam feed (read-only live work shifts; configurable via WORK_CAL_PATTERN)
 * Any names listed in Script Property EXCLUDED_CAL_NAMES are skipped.
 */
function matchCalendar_(cal) {
  const raw = String(cal.getName() || '').trim();
  const id = String(cal.getId() || '').trim();
  const owned = typeof cal.isOwnedByMe === 'function' ? cal.isOwnedByMe() : true;

  let excluded = [];
  let workPattern = 'Connecteam|^Work$';
  try {
    const props = PropertiesService.getScriptProperties();
    const excRaw = (props.getProperty('EXCLUDED_CAL_NAMES') || '').trim();
    if (excRaw) excluded = excRaw.split(',').map(s => s.trim().toLowerCase()).filter(Boolean);
    const wp = (props.getProperty('WORK_CAL_PATTERN') || '').trim();
    if (wp) workPattern = wp;
  } catch (_) {}

  if (excluded.length && excluded.indexOf(raw.toLowerCase()) >= 0) return null;
  if (/^Main$/i.test(raw) || cal.isMyPrimaryCalendar()) {
    return { role: 'Main', writable: true };
  }
  if (/^Classes$/i.test(raw)) {
    return { role: 'Classes', writable: true };
  }
  let workRe = /Connecteam|^Work$/i;
  try { workRe = new RegExp(workPattern, 'i'); } catch (_) {}
  if (workRe.test(raw) && (!/^Work$/i.test(raw) || !owned || /@import\.calendar\.google\.com$/i.test(id))) {
    return { role: 'Connecteam', writable: false };
  }
  return null;
}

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
  logs: 'Logs',
  feedback: 'Feedback',
  file_redundancies: 'File_Redundancies',
  habits: 'Habits',
  habit_logs: 'Habit_Logs'
};

const DEFAULT_SHEET_HEADERS = {
  Config: ['id', 'display_name', 'timezone', 'settings'],
  Areas: ['id', 'key', 'name', 'color', 'icon', 'sort', 'archived'],
  Metrics: ['id', 'area_id', 'key', 'name', 'kind', 'unit', 'role', 'target', 'target_period', 'higher_is_better', 'icon', 'sort', 'active', 'show_today'],
  Tasks: ['id', 'area_id', 'goal_id', 'parent_id', 'title', 'notes', 'status', 'priority', 'due_date', 'due_time', 'scheduled_for', 'recurrence', 'tags', 'source', 'resume', 'estimate_min', 'external_id', 'completed_at', 'created_at', 'updated_at'],
  Checkins: ['id', 'kind', 'day', 'mood', 'energy', 'stress', 'focus', 'sleep_quality', 'intention', 'top_three', 'gratitude', 'win', 'lesson', 'reflection', 'data', 'created_at', 'updated_at'],
  Goals: ['id', 'area_id', 'title', 'why', 'status', 'target_date', 'suggested', 'next_step', 'progress', 'sort', 'horizon', 'created_at', 'updated_at'],
  Journal: ['id', 'area_id', 'title', 'body', 'mood', 'tags', 'author', 'occurred_at', 'created_at', 'updated_at'],
  Notes: ['id', 'area_id', 'title', 'body', 'pinned', 'tags', 'created_at', 'updated_at'],
  Records: ['id', 'asset_id', 'name', 'category', 'issuer', 'details', 'location', 'link', 'login_hint', 'expires_on', 'renews', 'pinned', 'notes', 'auto_renew', 'upcoming_policy', 'copy_link'],
  Assets: ['id', 'name', 'kind', 'tag', 'details', 'inventory_list', 'notes', 'sort', 'meta'],
  Asset_Logs: ['id', 'asset_id', 'done_on', 'what', 'miles', 'cost', 'where_done', 'notes'],
  Books: ['id', 'title', 'author', 'status', 'rating', 'pages', 'current_page', 'cover_url', 'isbn', 'started_on', 'finished_on', 'notes', 'sort', 'created_at', 'updated_at'],
  People: ['id', 'name', 'relation', 'birthday', 'contact_every_days', 'last_contact', 'notes', 'phone', 'email', 'org', 'created_at', 'updated_at'],
  Inventories: ['id', 'list', 'name', 'qty', 'category', 'location', 'value', 'acquired_on', 'notes', 'created_at', 'updated_at'],
  Courses: ['id', 'code', 'name', 'term', 'credits', 'instructor', 'meets', 'status', 'grade', 'starts_on', 'ends_on', 'sort', 'meta'],
  Degree_Reqs: ['id', 'program', 'grp', 'code', 'title', 'credits', 'status', 'term', 'grade', 'notes', 'sort'],
  Scholarships: ['id', 'name', 'sponsor', 'amount', 'amount_note', 'deadline', 'decision_on', 'url', 'requirements', 'notes', 'renewable', 'status'],
  Key_Dates: ['id', 'day', 'title', 'course', 'kind', 'area_key', 'source', 'done'],
  Edu_Schools: ['id', 'name', 'kind', 'started', 'ended', 'credential', 'honors', 'gpa', 'credits', 'notes', 'sort'],
  Edu_Courses: ['id', 'school_id', 'term', 'term_order', 'code', 'title', 'credits', 'grade', 'note'],
  Ring_Days: ['id', 'day', 'source', 'vals', 'fetched_at'],
  Logs: ['id', 'metric_id', 'value_num', 'value_text', 'occurred_at', 'note', 'source', 'external_id'],
  Feedback: ['id', 'status', 'kind', 'route', 'context', 'message', 'resolution', 'created_at', 'updated_at'],
  File_Redundancies: ['id', 'logged_at', 'source_location', 'source_name', 'source_url', 'copy_location', 'copy_name', 'copy_url', 'category', 'status', 'notes'],
  Habits: ['id', 'name', 'mode', 'area_id', 'cadence', 'target_per_week', 'days_of_week', 'tiny_version', 'milestones', 'status', 'sort', 'notes', 'created_at', 'updated_at'],
  Habit_Logs: ['id', 'habit_id', 'day', 'status', 'value', 'trigger_tag', 'note', 'occurred_at', 'created_at']
};

const JSON_COLS = new Set(['settings', 'tags', 'top_three', 'gratitude', 'data', 'vals', 'meta', 'context', 'days_of_week', 'milestones', 'upcoming_policy']);
const DATE_ONLY_COLS = new Set([
  'due_date', 'scheduled_for', 'day', 'target_date', 'birthday',
  'last_contact', 'expires_on', 'done_on', 'started_on', 'finished_on',
  'acquired_on', 'starts_on', 'ends_on', 'deadline', 'decision_on'
]);
const TIME_ONLY_COLS = new Set(['due_time']);
const TEXT_FORMAT_COLS = new Set([
  'id', 'area_id', 'goal_id', 'parent_id', 'asset_id', 'metric_id',
  'habit_id', 'school_id', 'external_id', 'due_date', 'due_time', 'scheduled_for',
  'day', 'target_date', 'birthday', 'last_contact', 'expires_on',
  'done_on', 'started_on', 'finished_on', 'acquired_on', 'starts_on',
  'ends_on', 'deadline', 'decision_on', 'started', 'ended', 'phone',
  'isbn', 'fetched_at', 'occurred_at', 'completed_at', 'created_at',
  'updated_at', 'logged_at'
]);
const PROTECTED_DELETE_TABLES = new Set(['config', 'profiles', 'file_redundancies']);
const SECRET_CHECK_TABLES = new Set(['records', 'notes', 'journal', 'journal_entries']);

// ==================== HTTP ENTRY POINTS ====================

function doGet(e) {
  try {
    const params = (e && e.parameter) || {};
    if (params.token) {
      return jsonOut_({
        ok: false,
        status: 401,
        error: 'Unauthorized: query-parameter tokens are disabled; send token in POST JSON body'
      });
    }
    const action = params.action || 'health';
    if (action === 'health') {
      return jsonOut_({ ok: true, service: 'Ariadne', version: APP_VERSION });
    }
    return jsonOut_({
      ok: false,
      status: 401,
      error: 'Unauthorized: use POST with JSON body token'
    });
  } catch (err) {
    return jsonOut_({ ok: false, error: err.message });
  }
}

function doPost(e) {
  try {
    const body = JSON.parse((e && e.postData && e.postData.contents) || '{}');
    const params = (e && e.parameter) || {};
    if (params.token) {
      return jsonOut_({
        ok: false,
        status: 401,
        error: 'Unauthorized: query-parameter tokens are disabled; send token in POST JSON body'
      });
    }
    const action = body.action || 'bootstrap';
    if (action === 'echo_claim') return jsonOut_(withScriptLock_(() => claimEcho_(body)));
    if (action === 'bedside_view') {
      assertEcho_(body.token);
      return jsonOut_(echoProjection_(buildBedsideView_()));
    }
    assertAuth_(body.token);
    if (action === 'echo_pair' || action === 'echo_revoke') {
      return jsonOut_(withScriptLock_(() => manageEcho_(action, body)));
    }

    // Read-only actions (no script lock required)
    if (action === 'health') return jsonOut_({ ok: true, service: 'Ariadne', version: APP_VERSION });
    if (action === 'workspace_context') {
      const prefs=body.prefs||{};
      return jsonOut_({ok:true,events:fetchLiveCalendarEvents_(-14,60),commute:computeCommute_(prefs),drive:getDriveSummaryCached_(false)});
    }
    if (action === 'bootstrap') return jsonOut_(buildBootstrap_());
    if (action === 'rows') {
      const sheetName = TABLE_SHEETS[body.table];
      if (!sheetName) throw new Error('Unknown table: ' + body.table);
      return jsonOut_({ ok: true, rows: readSheet_(sheetName) });
    }
    if (action === 'drive_tree') return jsonOut_(buildDriveTree_(!!body.force));
    if (action === 'drive_folder') return jsonOut_(listDriveFolder_(body.folder_id, body.path));
    if (action === 'drive_search') return jsonOut_(searchAriadneDrive_(body.query));
    if (action === 'drive_read_index') return jsonOut_(readSystemIndex_());
    if (action === 'journal_doc_info') return jsonOut_(getJournalDocInfo_());
    // AI actions never write rows, and take the lock only to count spending (gas/AI.js)
    if (action === 'ai_status') return jsonOut_(aiStatus_());
    if (action === 'ask') return jsonOut_(aiAsk_(body));
    if (action === 'ai_capture') return jsonOut_(aiCapture_(body));

    // Mutating actions (serialized with ScriptLock to prevent races & duplicate rows)
    if (action === 'insert') {
      return jsonOut_(withScriptLock_(function() {
        const res = insertRow_(body.table, body.row);
        if ((body.table === 'journal' || body.table === 'journal_entries') && res.ok && res.row) {
          try {
            const docRes = appendJournalEntryToDoc_(res.row);
            res.doc_synced = !!(docRes && docRes.ok);
            if (docRes && docRes.deduped) res.doc_deduped = true;
          } catch (docErr) {
            res.doc_synced = false;
            res.doc_error = docErr && docErr.message ? docErr.message : String(docErr);
          }
        }
        return res;
      }));
    }
    if (action === 'update') {
      return jsonOut_(withScriptLock_(function() {
        const res = updateRow_(body.table, body.id, body.patch);
        if (body.table === 'config' || body.table === 'profiles') {
          try { CacheService.getScriptCache().remove(COMMUTE_CACHE_KEY); } catch (_) {}
        }
        return res;
      }));
    }
    if (action === 'delete') {
      return jsonOut_(withScriptLock_(function() {
        return deleteRow_(body.table, body.id, body.force === true);
      }));
    }
    if (action === 'upsert_checkin') {
      return jsonOut_(withScriptLock_(function() {
        return upsertCheckin_(body.row);
      }));
    }
    if (action === 'bedside_checkin') {
      return jsonOut_(withScriptLock_(function() {
        return handleBedsideCheckin_(body.kind, body.vals);
      }));
    }
    if (action === 'sync_ring') return jsonOut_(withScriptLock_(function() { return syncUltrahumanRing(); }));
    if (action === 'sync_tasks') return jsonOut_(withScriptLock_(function() { return syncGoogleTasks(); }));
    if (action === 'create_event') {
      return jsonOut_(withScriptLock_(function() { return createCalEvent_(body); }));
    }
    if (action === 'update_event') {
      return jsonOut_(withScriptLock_(function() { return updateCalEvent_(body.id, body.calendar, body.patch); }));
    }
    if (action === 'delete_event') {
      return jsonOut_(withScriptLock_(function() { return deleteCalEvent_(body.id, body.calendar); }));
    }

    // Ariadne Drive Vault, Atlas, Yearly Journal Doc, System Index & Backup actions (strictly zero deletes)
    if (action === 'drive_rebuild_index') {
      return jsonOut_(withScriptLock_(function() { return rebuildSystemIndex_('Ariadne Web App'); }));
    }
    if (action === 'drive_create_doc') {
      return jsonOut_(withScriptLock_(function() { return createDriveDoc_(body.folder_id, body.path, body.title, body.body); }));
    }
    if (action === 'drive_upload') {
      return jsonOut_(withScriptLock_(function() { return uploadDriveFile_(body.folder_id, body.path, body.filename, body.mime_type, body.data_base64); }));
    }
    if (action === 'drive_move_file') {
      return jsonOut_(withScriptLock_(function() { return moveDriveFile_(body.file_id, body.target_folder_id, body.target_path); }));
    }
    if (action === 'journal_append_doc') {
      return jsonOut_(withScriptLock_(function() { return appendJournalEntryToDoc_(body.entry || {}); }));
    }
    if (action === 'backup_snapshot') {
      return jsonOut_(backupAriadneDbSnapshot());
    }

    throw new Error('Unknown POST action: ' + action);
  } catch (err) {
    return jsonOut_({ ok: false, error: err.message });
  }
}

// ==================== BOOTSTRAP & BEDSIDE ====================

function readConfigPrefs_() {
  const cfg = readSheet_('Config')[0] || { id: 'default', display_name: 'Owner', timezone: TZ, settings: {} };
  const settings = (cfg && typeof cfg.settings === 'object' && cfg.settings) || {};
  const prefs = (settings.prefs && typeof settings.prefs === 'object' && settings.prefs) || {};
  return { cfg: cfg, prefs: prefs };
}

function buildBootstrap_() {
  const { cfg, prefs } = readConfigPrefs_();
  const events = fetchLiveCalendarEvents_(-14, 60);
  const commuteBundle = computeCommute_(prefs);
  let driveSummary = null;
  try { driveSummary = getDriveSummaryCached_(false); } catch (_) {}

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
    commute: commuteBundle,
    drive: driveSummary,
    synced_at: new Date().toISOString()
  };
}

// One display. Owner generates a short-lived pairing secret. The display
// supplies an independent device credential, which never travels in a URL.
function echoDigest_(key) {
  if (typeof key !== 'string' || !/^[0-9a-f]{64}$/.test(key)) throw new Error('Unauthorized');
  return Utilities.base64Encode(Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, key));
}

function manageEcho_(action, body) {
  const props = PropertiesService.getScriptProperties();
  if (action === 'echo_revoke') {
    props.deleteProperty('ECHO_PAIR');
    props.deleteProperty('ECHO_DEVICE');
    return {ok: true};
  }
  const until = Date.now() + 300000;
  props.setProperty('ECHO_PAIR', JSON.stringify({hash: echoDigest_(body.code), until}));
  return {ok: true, until};
}

function claimEcho_(body) {
  const props = PropertiesService.getScriptProperties();
  const pair = JSON.parse(props.getProperty('ECHO_PAIR') || 'null');
  if (!pair || !(pair.until > Date.now()) || !constTimeEq_(echoDigest_(body.code), pair.hash))
    throw new Error('Unauthorized or expired pairing link');
  const hash = echoDigest_(body.device);
  if (hash === pair.hash || body.device === props.getProperty('API_TOKEN')) throw new Error('Invalid device');
  props.deleteProperty('ECHO_PAIR');
  props.setProperty('ECHO_DEVICE', hash);
  return {ok: true};
}

function assertEcho_(token) {
  const expected = PropertiesService.getScriptProperties().getProperty('ECHO_DEVICE');
  if (!expected || !constTimeEq_(echoDigest_(token), expected)) throw new Error('Unauthorized');
}

function echoProjection_(v) {
  const p = v.prefs;
  return {
    ok:true, day:v.day, tz:v.tz, synced_at:v.synced_at,
    prefs:{night_start:p.night_start, night_end:p.night_end},
    events:v.events.filter(e => !e.all_day && Date.parse(e.end)>Date.now())
      .sort((a,b)=>Date.parse(a.start)-Date.parse(b.start)).slice(0,2)
      .map(e => ({title:'Commitment', start:e.start, end:e.end,
        travel:e.cal==='Classes'?p.school_min:['Work','Connecteam'].includes(e.cal)?p.work_min:0}))
  };
}

function buildBedsideView_() {
  // No access to the Sheet, health data or task history on the display path.
  const props = PropertiesService.getScriptProperties();
  const now = new Date();
  const events = fetchLiveCalendarEvents_(0, 2).map(e => ({
    start:e.starts_at, end:e.ends_at, cal:e.calendar_name, all_day:e.all_day
  }));
  return {
    tz:TZ,day:Utilities.formatDate(now,TZ,'yyyy-MM-dd'),events,
    prefs: {
      night_start:Number(props.getProperty('ECHO_NIGHT_START')||22),
      night_end:Number(props.getProperty('ECHO_NIGHT_END')||6),
      school_min:Number(props.getProperty('ECHO_SCHOOL_MIN')||0),
      work_min:Number(props.getProperty('ECHO_WORK_MIN')||0)
    },synced_at:now.toISOString()
  };
}

function buildReadinessSummary_() {
  try {
    const byDay = new Map();
    readSheet_('Ring_Days')
      .map(r => ({ day: dayKey_(r.day), vals: r.vals || {}, fetched_at: String(r.fetched_at || '') }))
      .filter(r => r.day && (r.vals.sleep_hours != null || r.vals.recovery_index != null))
      .sort((a, b) => a.fetched_at.localeCompare(b.fetched_at))
      .forEach(r => byDay.set(r.day, r));
    const rows = Array.from(byDay.values()).sort((a, b) => b.day.localeCompare(a.day));
    if (!rows.length) return null;
    const latest = rows[0];
    const v = latest.vals;
    const prior = rows.slice(1, 15);
    const mean = key => {
      const xs = prior.map(r => r.vals[key]).filter(x => typeof x === 'number' && !isNaN(x));
      return xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : null;
    };
    const baseSleep = mean('sleep_hours');
    const baseHrv = mean('hrv');
    const baseRhr = mean('resting_hr');
    const sleepDeltaMin = (typeof v.sleep_hours === 'number' && baseSleep != null) ? Math.round((v.sleep_hours - baseSleep) * 60) : null;
    const hrvPct = (typeof v.hrv === 'number' && baseHrv) ? Math.round(((v.hrv - baseHrv) / baseHrv) * 100) : null;
    const rhrDelta = (typeof v.resting_hr === 'number' && baseRhr != null) ? Math.round(v.resting_hr - baseRhr) : null;
    const rec = typeof v.recovery_index === 'number' ? Math.round(v.recovery_index) : null;

    let level = 'steady';
    let summary = 'Normal baseline — pace work normally.';
    if ((rec != null && rec >= 75) || (hrvPct != null && hrvPct >= 5 && (sleepDeltaMin == null || sleepDeltaMin >= -15))) {
      level = 'high';
      summary = 'Above baseline — good capacity for deep work.';
    } else if ((rec != null && rec < 58) || (sleepDeltaMin != null && sleepDeltaMin <= -60) || (hrvPct != null && hrvPct <= -14)) {
      level = 'low';
      summary = 'Below baseline — protect sleep and skip extra load.';
    }
    return {
      day: latest.day,
      sleep_hours: typeof v.sleep_hours === 'number' ? +v.sleep_hours.toFixed(2) : null,
      recovery_index: rec,
      hrv: typeof v.hrv === 'number' ? Math.round(v.hrv) : null,
      resting_hr: typeof v.resting_hr === 'number' ? Math.round(v.resting_hr) : null,
      sleep_delta_min: sleepDeltaMin,
      hrv_pct: hrvPct,
      rhr_delta: rhrDelta,
      level: level,
      summary: summary
    };
  } catch (_) {
    return null;
  }
}

// ==================== WEATHER-AWARE COMMUTE ENGINE ====================

function weatherPenalty_(wx) {
  if (!wx) return { factor: 1, flat: 0, reason: '' };
  const code = Number(wx.code || 0);
  const snow = Number(wx.snowfall || 0);
  const precip = Number(wx.precip || 0);
  const temp = wx.temp_f != null ? Number(wx.temp_f) : 50;
  const wind = Number(wx.wind_mph || 0);

  if ([56, 57, 66, 67].indexOf(code) >= 0) return { factor: 1.35, flat: 10, reason: 'freezing rain' };
  if ([95, 96, 99].indexOf(code) >= 0) return { factor: 1.25, flat: 8, reason: 'stormy roads' };
  if ([75, 86].indexOf(code) >= 0 || snow >= 0.25) return { factor: 1.35, flat: 10, reason: 'heavy snow' };
  if ([71, 73, 77, 85].indexOf(code) >= 0 || snow > 0.01) return { factor: 1.20, flat: 5, reason: 'snow' };
  if ([65, 81, 82].indexOf(code) >= 0 || precip >= 0.25) return { factor: 1.15, flat: 3, reason: 'heavy rain' };
  if ([51, 53, 55, 61, 63, 80].indexOf(code) >= 0 || precip > 0.01) return { factor: 1.08, flat: 0, reason: 'wet roads' };
  if (temp <= 32 && wind >= 25) return { factor: 1.08, flat: 4, reason: 'wind & freezing temps' };
  return { factor: 1, flat: 0, reason: '' };
}

function fetchWeatherNow_(prefs) {
  try {
    const props = PropertiesService.getScriptProperties();
    const wxCfg = (prefs && prefs.weather) || {};
    const c = (prefs && prefs.commute) || {};
    const lat = String(wxCfg.lat != null ? wxCfg.lat : (c.lat != null ? c.lat : (props.getProperty('WEATHER_LAT') || ''))).trim();
    const lon = String(wxCfg.lon != null ? wxCfg.lon : (c.lon != null ? c.lon : (props.getProperty('WEATHER_LON') || ''))).trim();
    if (!lat || !lon || isNaN(Number(lat)) || isNaN(Number(lon))) return null;
    const apiUrl =
      'https://api.open-meteo.com/v1/forecast?latitude=' + encodeURIComponent(lat) +
      '&longitude=' + encodeURIComponent(lon) +
      '&current=temperature_2m,precipitation,snowfall,weather_code,wind_speed_10m' +
      '&hourly=weather_code,snowfall,precipitation_probability' +
      '&temperature_unit=fahrenheit&wind_speed_unit=mph&precipitation_unit=inch' +
      '&timezone=' + encodeURIComponent(TZ) + '&forecast_days=1';
    const res = UrlFetchApp.fetch(apiUrl, { muteHttpExceptions: true });
    if (res.getResponseCode() !== 200) return null;
    const j = JSON.parse(res.getContentText());
    const cur = j.current || {};
    const hrSnow = (j.hourly && j.hourly.snowfall) ? j.hourly.snowfall.slice(0, 6).reduce((a, b) => a + Number(b || 0), 0) : 0;
    const code = Number(cur.weather_code || 0);
    const labelMap = {
      0: 'Clear', 1: 'Mainly clear', 2: 'Partly cloudy', 3: 'Overcast',
      45: 'Fog', 48: 'Freezing fog',
      51: 'Light drizzle', 53: 'Drizzle', 55: 'Heavy drizzle',
      56: 'Freezing drizzle', 57: 'Heavy freezing drizzle',
      61: 'Light rain', 63: 'Rain', 65: 'Heavy rain',
      66: 'Freezing rain', 67: 'Heavy freezing rain',
      71: 'Light snow', 73: 'Snow', 75: 'Heavy snow', 77: 'Snow grains',
      80: 'Rain showers', 81: 'Heavy showers', 82: 'Violent showers',
      85: 'Snow showers', 86: 'Heavy snow showers',
      95: 'Thunderstorm', 96: 'Storm + hail', 99: 'Heavy storm + hail'
    };
    return {
      temp_f: cur.temperature_2m != null ? Math.round(cur.temperature_2m) : null,
      code: code,
      label: labelMap[code] || 'Weather',
      snowfall: Math.max(Number(cur.snowfall || 0), +(hrSnow / 6).toFixed(2)),
      precip: Number(cur.precipitation || 0),
      wind_mph: cur.wind_speed_10m != null ? Math.round(cur.wind_speed_10m) : 0
    };
  } catch (_) {
    return null;
  }
}

function fetchDriveMinutes_(origin, destination, fallbackMin) {
  try {
    if (!origin || !destination) return { min: fallbackMin, source: 'setting', distance_mi: null };
    const dir = Maps.newDirectionFinder()
      .setOrigin(origin)
      .setDestination(destination)
      .setMode(Maps.DirectionFinder.Mode.DRIVING)
      .setDepart(new Date())
      .getDirections();
    const route = dir && dir.routes && dir.routes[0];
    const leg = route && route.legs && route.legs[0];
    if (!leg) return { min: fallbackMin, source: 'setting', distance_mi: null };
    const sec = (leg.duration_in_traffic && leg.duration_in_traffic.value) || (leg.duration && leg.duration.value);
    if (!sec) return { min: fallbackMin, source: 'setting', distance_mi: null };
    return {
      min: Math.max(5, Math.round(sec / 60)),
      source: 'maps',
      distance_mi: leg.distance && leg.distance.value ? +(leg.distance.value / 1609.34).toFixed(1) : null
    };
  } catch (_) {
    return { min: fallbackMin, source: 'setting', distance_mi: null };
  }
}

function buildCommuteLeg_(origin, destination, fallbackMin, bufferMin, pen) {
  const drive = fetchDriveMinutes_(origin, destination, fallbackMin);
  const weatherExtra = pen.factor > 1 || pen.flat > 0
    ? Math.max(pen.flat, Math.round(drive.min * (pen.factor - 1)) + pen.flat)
    : 0;
  return {
    destination: destination,
    base_min: drive.min,
    weather_extra_min: weatherExtra,
    buffer_min: bufferMin,
    total_min: drive.min + weatherExtra + bufferMin,
    reason: pen.reason || 'clear roads',
    source: drive.source,
    distance_mi: drive.distance_mi
  };
}

function computeCommute_(prefs) {
  const c = (prefs && prefs.commute) || {};
  const props = PropertiesService.getScriptProperties();
  const home = String(c.home || props.getProperty('HOME_ADDR') || '').trim();
  const schoolAddr = String(c.schoolAddr || props.getProperty('SCHOOL_ADDR') || '').trim();
  const workAddr = String(c.workAddr || props.getProperty('WORK_ADDR') || '').trim();
  const schoolFallback = Number(c.school || 45);
  const workFallback = Number(c.work || 40);
  const bufferMin = Number(c.bufferMin != null ? c.bufferMin : 8);
  const sig = `${home}|${schoolAddr}|${workAddr}|${schoolFallback}|${workFallback}|${bufferMin}`;

  try {
    const cached = CacheService.getScriptCache().get(COMMUTE_CACHE_KEY);
    if (cached) {
      const parsed = JSON.parse(cached);
      if (parsed && parsed.sig === sig && parsed.bundle) return parsed.bundle;
    }
  } catch (_) {}

  const weather = fetchWeatherNow_(prefs);
  const pen = weatherPenalty_(weather);
  const bundle = {
    home: home,
    school: buildCommuteLeg_(home, schoolAddr, schoolFallback, bufferMin, pen),
    work: buildCommuteLeg_(home, workAddr, workFallback, Math.min(5, bufferMin), pen),
    weather: weather,
    computed_at: new Date().toISOString()
  };

  try {
    CacheService.getScriptCache().put(COMMUTE_CACHE_KEY, JSON.stringify({ sig: sig, bundle: bundle }), 900);
  } catch (_) {}

  return bundle;
}

function handleBedsideCheckin_(kind, vals) {
  if (kind !== 'morning' && kind !== 'night') throw new Error('Invalid kind');
  const input = vals || {};
  const now = new Date();
  const hour = Number(Utilities.formatDate(now, TZ, 'H'));
  const baseDate = new Date(now.getTime() - (kind === 'night' && hour < CHECKIN_ROLLOVER_HOUR ? 86400000 : 0));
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

// ==================== LIVE GOOGLE CALENDAR + CRUD ====================

function parseAllDayDate_(val) {
  if (val instanceof Date) return new Date(noonIso_(Utilities.formatDate(val, TZ, 'yyyy-MM-dd')));
  const s = String(val || '').trim();
  const m = s.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (m) return new Date(noonIso_(m[1] + '-' + m[2] + '-' + m[3]));
  const parsed = new Date(s);
  return isNaN(parsed.getTime())
    ? new Date()
    : new Date(noonIso_(Utilities.formatDate(parsed, TZ, 'yyyy-MM-dd')));
}

function formatCalEvent_(ev, role, writable) {
  const isAllDay = ev.isAllDayEvent();
  return {
    id: `${ev.getId()}_${ev.getStartTime().getTime()}`,
    uid: ev.getId(),
    title: ev.getTitle() || '(Untitled)',
    starts_at: isAllDay
      ? Utilities.formatDate(ev.getAllDayStartDate(), TZ, "yyyy-MM-dd'T'00:00:00'Z'")
      : ev.getStartTime().toISOString(),
    ends_at: isAllDay
      ? Utilities.formatDate(ev.getAllDayEndDate(), TZ, "yyyy-MM-dd'T'00:00:00'Z'")
      : ev.getEndTime().toISOString(),
    all_day: isAllDay,
    location: ev.getLocation() || null,
    calendar_name: role,
    writable: !!writable,
    description: ev.getDescription() || null
  };
}

function findCalendarForRole_(roleOrName) {
  const target = String(roleOrName || 'Main').trim();
  const cals = CalendarApp.getAllCalendars();
  for (const cal of cals) {
    const raw = cal.getName();
    const mapped = matchCalendar_(cal);
    if (mapped && mapped.writable && (mapped.role.toLowerCase() === target.toLowerCase() || raw.toLowerCase() === target.toLowerCase())) {
      return { cal: cal, role: mapped.role };
    }
  }
  if (target.toLowerCase() !== 'main') {
    throw new Error('Writable calendar not found: ' + target);
  }
  return { cal: CalendarApp.getDefaultCalendar(), role: 'Main' };
}

function findWritableEvent_(id, roleOrName) {
  const s = String(id || '');
  const parts = s.split('_');
  const ts = parts.length > 1 ? Number(parts[parts.length - 1]) : NaN;
  const uid = parts.length > 1 && !isNaN(ts) ? parts.slice(0, -1).join('_') : s;

  const cands = [];
  for (const cal of CalendarApp.getAllCalendars()) {
    const mapped = matchCalendar_(cal);
    if (mapped && mapped.writable) cands.push({ cal: cal, role: mapped.role });
  }
  cands.sort((a, b) => {
    const am = roleOrName && a.role.toLowerCase() === String(roleOrName).toLowerCase() ? 0 : 1;
    const bm = roleOrName && b.role.toLowerCase() === String(roleOrName).toLowerCase() ? 0 : 1;
    return am - bm;
  });

  for (const { cal, role } of cands) {
    if (!isNaN(ts)) {
      const hit = cal.getEvents(new Date(ts - 43200000), new Date(ts + 43200000))
        .find(ev => ev.getId() === uid && ev.getStartTime().getTime() === ts);
      if (hit) return { ev: hit, role: role };
    }
    const direct = cal.getEventById(uid);
    if (direct) {
      if (!isNaN(ts) && Math.abs(direct.getStartTime().getTime() - ts) > 7 * 86400000) {
        continue;
      }
      return { ev: direct, role: role };
    }
  }
  return null;
}

function fetchLiveCalendarEvents_(daysBack, daysAhead) {
  const now = new Date();
  const start = new Date(now.getTime() + daysBack * 86400000);
  const end = new Date(now.getTime() + daysAhead * 86400000);
  const out = [];

  for (const cal of CalendarApp.getAllCalendars()) {
    const mapped = matchCalendar_(cal);
    if (!mapped) continue;

    for (const ev of cal.getEvents(start, end)) {
      out.push(formatCalEvent_(ev, mapped.role, mapped.writable));
    }
  }
  out.sort((a, b) => a.starts_at.localeCompare(b.starts_at));
  return out;
}

function createCalEvent_(payload) {
  const title = String((payload && payload.title) || '').trim();
  if (!title) throw new Error('Event title required');
  const { cal, role } = findCalendarForRole_(payload.calendar);
  const opts = {};
  if (payload.location) opts.location = String(payload.location);
  if (payload.description) opts.description = String(payload.description);

  let ev;
  if (payload.all_day) {
    const sDate = parseAllDayDate_(payload.starts_at);
    const eDate = payload.ends_at ? parseAllDayDate_(payload.ends_at) : null;
    if (eDate && eDate.getTime() > sDate.getTime() + 43200000) {
      ev = cal.createAllDayEvent(title, sDate, eDate, opts);
    } else {
      ev = cal.createAllDayEvent(title, sDate, opts);
    }
  } else {
    const start = new Date(payload.starts_at);
    const end = payload.ends_at ? new Date(payload.ends_at) : new Date(start.getTime() + 3600000);
    ev = cal.createEvent(title, start, end, opts);
  }
  return { ok: true, event: formatCalEvent_(ev, role, true) };
}

function updateCalEvent_(id, calendar, patch) {
  const hit = findWritableEvent_(id, calendar);
  if (!hit) throw new Error('Writable calendar event not found');
  const p = patch || {};
  const ev = hit.ev;
  if (p.title != null) ev.setTitle(String(p.title));
  if (p.location !== undefined) ev.setLocation(p.location ? String(p.location) : '');
  if (p.description !== undefined) ev.setDescription(p.description ? String(p.description) : '');
  if (p.starts_at || p.ends_at) {
    if (ev.isAllDayEvent()) {
      const origStart = ev.getAllDayStartDate();
      const origEnd = ev.getAllDayEndDate();
      const s = p.starts_at ? parseAllDayDate_(p.starts_at) : origStart;
      let e;
      if (p.ends_at) {
        e = parseAllDayDate_(p.ends_at);
        if (e.getTime() <= s.getTime() + 43200000) {
          e = new Date(s.getFullYear(), s.getMonth(), s.getDate() + 1, 12, 0, 0);
        }
      } else if (p.starts_at) {
        const origDur = Math.max(86400000, origEnd.getTime() - origStart.getTime());
        e = new Date(s.getTime() + origDur);
        if (e.getTime() <= s.getTime() + 43200000) {
          e = new Date(s.getFullYear(), s.getMonth(), s.getDate() + 1, 12, 0, 0);
        }
      } else {
        e = origEnd;
      }
      ev.setAllDayDates(s, e);
    } else {
      const s = p.starts_at ? new Date(p.starts_at) : ev.getStartTime();
      const e = p.ends_at ? new Date(p.ends_at) : ev.getEndTime();
      ev.setTime(s, e);
    }
  }
  return { ok: true, event: formatCalEvent_(ev, hit.role, true) };
}

function deleteCalEvent_(id, calendar) {
  const hit = findWritableEvent_(id, calendar);
  if (!hit) throw new Error('Writable calendar event not found');
  hit.ev.deleteEvent();
  return { ok: true };
}

// ==================== GOOGLE TASKS WIDGET SYNC ====================

function extractLsId_(notes) {
  const m = String(notes || '').match(/\[(?:ar|ls):([A-Za-z0-9_-]+)\]/);
  return m ? m[1] : null;
}

function stripLsId_(notes) {
  return String(notes || '').replace(/\s*\[(?:ar|ls):[A-Za-z0-9_-]+\]/g, '').trim();
}

function withLsId_(notes, id) {
  const clean = stripLsId_(notes);
  return clean ? `${clean}\n[ar:${id}]` : `[ar:${id}]`;
}

function syncGoogleTasks() {
  return withScriptLock_(function() {
    if (typeof Tasks === 'undefined' || !Tasks.Tasklists || !Tasks.Tasks) {
      return {
        ok: true,
        setup: true,
        error: 'Google Tasks API needs one-time approval: run setupAutoSync() in Apps Script Editor.'
      };
    }
    try {
      const lists = [];
      let listPageToken;
      do {
        const listsRes = Tasks.Tasklists.list({ maxResults: 50, pageToken: listPageToken });
        if (listsRes && listsRes.items) Array.prototype.push.apply(lists, listsRes.items);
        listPageToken = listsRes && listsRes.nextPageToken;
      } while (listPageToken);

      let list = lists.find(l => l.title === 'Ariadne');
      if (!list) {
        const legacy = lists.find(l => l.title === 'Life System');
        if (legacy) {
          try {
            list = Tasks.Tasklists.patch({ title: 'Ariadne' }, legacy.id);
          } catch (_) {
            list = legacy;
          }
        } else {
          list = Tasks.Tasklists.insert({ title: 'Ariadne' });
        }
      }

      const gTasks = [];
      let pageToken;
      do {
        const res = Tasks.Tasks.list(list.id, {
          showCompleted: true,
          showHidden: true,
          maxResults: 100,
          pageToken: pageToken
        });
        if (res && res.items) Array.prototype.push.apply(gTasks, res.items);
        pageToken = res && res.nextPageToken;
      } while (pageToken);

      const byLsId = new Map();
      gTasks.forEach(gt => {
        const lsId = extractLsId_(gt.notes);
        if (lsId) byLsId.set(lsId, gt);
      });

      const sheetTasks = readSheet_('Tasks');
      const bySheetId = new Map(sheetTasks.map(t => [String(t.id), t]));
      const byExtId = new Map();
      sheetTasks.forEach(t => {
        if (t.external_id && String(t.external_id).indexOf('gtask:') === 0) {
          byExtId.set(String(t.external_id), t);
        }
      });

      const nowMs = Date.now();
      const recentCompletedCutoffMs = nowMs - 24 * 3600000;
      const cutoff = Utilities.formatDate(new Date(nowMs + 14 * 86400000), TZ, 'yyyy-MM-dd');
      const todayStr = Utilities.formatDate(new Date(nowMs), TZ, 'yyyy-MM-dd');

      let pushed = 0;
      let completed = 0;
      let imported = 0;

      // 1. Pull widget changes back into Sheet (completions & widget-added inbox items)
      for (const gt of gTasks) {
        const lsId = extractLsId_(gt.notes);
        if (lsId) {
          const st = bySheetId.get(lsId);
          if (st && gt.status === 'completed' && st.status !== 'done' && st.status !== 'dropped') {
            updateRow_('tasks', st.id, { status: 'done', completed_at: gt.completed || new Date().toISOString() });
            st.status = 'done';
            completed++;
          }
        } else if (gt.title && String(gt.title).trim()) {
          const extKey = 'gtask:' + gt.id;
          const existingByExt = byExtId.get(extKey);
          if (existingByExt) {
            // Heal prior partial failure where Sheet insert succeeded but patch did not
            try {
              gt.notes = withLsId_(gt.notes, existingByExt.id);
              Tasks.Tasks.patch({ notes: gt.notes }, list.id, gt.id);
            } catch (_) {}
            byLsId.set(String(existingByExt.id), gt);
            if (gt.status === 'completed' && existingByExt.status !== 'done' && existingByExt.status !== 'dropped') {
              updateRow_('tasks', existingByExt.id, { status: 'done', completed_at: gt.completed || new Date().toISOString() });
              existingByExt.status = 'done';
              completed++;
            }
            continue;
          }

          const isRecentCompleted = gt.status === 'completed' && gt.completed && new Date(gt.completed).getTime() >= recentCompletedCutoffMs;
          if (gt.status !== 'needsAction' && !isRecentCompleted) continue;

          const due = gt.due ? dayKey_(gt.due) : null;
          const created = insertRow_('tasks', {
            title: String(gt.title).trim(),
            notes: stripLsId_(gt.notes) || null,
            due_date: due,
            status: gt.status === 'completed' ? 'done' : (due ? 'open' : 'inbox'),
            completed_at: gt.status === 'completed' ? (gt.completed || new Date().toISOString()) : null,
            priority: 0,
            tags: [],
            source: 'gtasks',
            external_id: extKey
          });
          try {
            gt.notes = withLsId_(gt.notes, created.row.id);
            Tasks.Tasks.patch({ notes: gt.notes }, list.id, gt.id);
          } catch (_) {}
          bySheetId.set(String(created.row.id), created.row);
          byExtId.set(extKey, created.row);
          byLsId.set(String(created.row.id), gt);
          imported++;
        }
      }

      // 2. Push active focus/upcoming tasks -> Google Tasks widget list
      const widgetEligible = sheetTasks.filter(t => {
        if (t.status !== 'open' && t.status !== 'doing') return false;
        const d = dayKey_(t.due_date || t.scheduled_for);
        return t.status === 'doing' || Number(t.priority || 0) >= 2 || (d && d <= cutoff);
      })
      .sort((a, b) => {
        const da = dayKey_(a.due_date || a.scheduled_for) || '9999';
        const db = dayKey_(b.due_date || b.scheduled_for) || '9999';
        return da.localeCompare(db) || Number(b.priority || 0) - Number(a.priority || 0);
      })
      .slice(0, 60);

      for (const t of widgetEligible) {
        const existing = byLsId.get(String(t.id));
        const due = dayKey_(t.due_date || t.scheduled_for);
        const body = {
          title: String(t.title || ''),
          notes: withLsId_(t.notes, t.id),
          status: 'needsAction'
        };
        if (due) body.due = `${due}T00:00:00.000Z`;
        else if (existing && existing.due) body.due = null;

        if (!existing) {
          Tasks.Tasks.insert(body, list.id);
          pushed++;
        } else {
          const existingDue = existing.due ? dayKey_(existing.due) : '';
          const dueChanged = (due || '') !== existingDue;
          const notesChanged = stripLsId_(existing.notes) !== stripLsId_(body.notes);
          if (
            existing.title !== body.title ||
            existing.status !== 'needsAction' ||
            dueChanged ||
            notesChanged
          ) {
            Tasks.Tasks.patch(body, list.id, existing.id);
            pushed++;
          }
        }
      }

      // Reflect Sheet completions -> Google Tasks
      for (const [lsId, gt] of byLsId.entries()) {
        const st = bySheetId.get(lsId);
        if (st && (st.status === 'done' || st.status === 'dropped') && gt.status === 'needsAction') {
          Tasks.Tasks.patch({ status: 'completed' }, list.id, gt.id);
        }
      }

      return { ok: true, list: 'Ariadne', day: todayStr, pushed: pushed, completed: completed, imported: imported };
    } catch (err) {
      const msg = (err && err.message) || String(err);
      if (/not enabled|insufficient.*permission|insufficient.*scope|unauthorized|Tasks is not defined|GoogleJsonResponseException.*(401|403)|API has not been used/i.test(msg)) {
        return { ok: true, setup: true, error: 'Run setupAutoSync() once in Apps Script Editor to authorize Google Tasks: ' + msg };
      }
      return { ok: false, error: msg };
    }
  });
}

/**
 * ONE-TIME SETUP: Run this once in the Apps Script Editor after deploying v5.
 * Authorizes Drive, Docs, Calendar, Google Tasks & Maps scopes, installs triggers
 * (including weekly non-destructive DB backup snapshots), ensures the current
 * year's Journal Google Doc exists, and builds System Index.md.
 */
function setupAutoSync() {
  const tl = Tasks.Tasklists.list({ maxResults: 5 });
  const props = PropertiesService.getScriptProperties();
  const { prefs } = readConfigPrefs_();
  const c = (prefs && prefs.commute) || {};
  const origin = String(c.home || props.getProperty('HOME_ADDR') || '').trim();
  const dest = String(c.schoolAddr || props.getProperty('SCHOOL_ADDR') || '').trim();
  if (origin && dest) {
    Maps.newDirectionFinder()
      .setOrigin(origin)
      .setDestination(dest)
      .getDirections();
  } else {
    Logger.log('Maps commute check skipped: set HOME_ADDR/SCHOOL_ADDR Script Properties or Settings > Commute addresses.');
  }

  // Touch Drive + DocumentApp so interactive run authorizes both scopes
  const root = resolveAriadneRoot_();
  const yr = Number(Utilities.formatDate(new Date(), TZ, 'yyyy'));
  const jDoc = getOrCreateYearlyJournalDoc_(yr, false);
  try { DocumentApp.openById(jDoc.getId()).getName(); } catch (_) {}

  const managed = new Set([
    'syncUltrahumanRing',
    'syncGoogleTasks',
    'rebuildSystemIndexScheduled',
    'backupAriadneDbSnapshot'
  ]);
  ScriptApp.getProjectTriggers().forEach(tr => {
    if (managed.has(tr.getHandlerFunction())) ScriptApp.deleteTrigger(tr);
  });

  [7, 11, 17].forEach(h => {
    ScriptApp.newTrigger('syncUltrahumanRing')
      .timeBased()
      .everyDays(1)
      .atHour(h)
      .inTimezone(TZ)
      .create();
  });

  ScriptApp.newTrigger('syncGoogleTasks')
    .timeBased()
    .everyMinutes(15)
    .create();

  ScriptApp.newTrigger('rebuildSystemIndexScheduled')
    .timeBased()
    .everyDays(1)
    .atHour(3)
    .inTimezone(TZ)
    .create();

  ScriptApp.newTrigger('backupAriadneDbSnapshot')
    .timeBased()
    .onWeekDay(ScriptApp.WeekDay.SUNDAY)
    .atHour(2)
    .inTimezone(TZ)
    .create();

  const tasksRes = syncGoogleTasks();
  const idxRes = rebuildSystemIndex_('Ariadne Setup');
  Logger.log(
    'Ariadne v5 auto-sync configured. Root: %s. Journal: %s. Lists: %s. Tasks: %s. Index: %s',
    root.getName(),
    jDoc.getName(),
    (tl.items || []).length,
    JSON.stringify(tasksRes),
    JSON.stringify(idxRes)
  );
  return { ok: true, tasks: tasksRes, index: idxRes };
}

function rebuildSystemIndexScheduled() {
  return withScriptLock_(function() {
    return rebuildSystemIndex_('Ariadne Scheduled Sync');
  });
}

// ==================== ARIADNE DRIVE VAULT, ATLAS & SYSTEM INDEX ====================

function resolveAriadneRoot_() {
  try {
    const ssFile = DriveApp.getFileById(SpreadsheetApp.getActiveSpreadsheet().getId());
    const parents = ssFile.getParents();
    while (parents.hasNext()) {
      const p = parents.next();
      if (p.getName() === ARIADNE_ROOT_NAME) return p;
    }
  } catch (_) {}

  const it = DriveApp.getFoldersByName(ARIADNE_ROOT_NAME);
  while (it.hasNext()) {
    const f = it.next();
    if (!f.isTrashed()) return f;
  }
  throw new Error('Could not find Google Drive folder "' + ARIADNE_ROOT_NAME + '"');
}

function findChildFolder_(parent, name) {
  const it = parent.getFoldersByName(name);
  while (it.hasNext()) {
    const f = it.next();
    if (!f.isTrashed()) return f;
  }
  return null;
}

function getOrCreateChildFolder_(parent, name) {
  return findChildFolder_(parent, name) || parent.createFolder(name);
}

function resolveDrivePath_(pathStr, createMissing) {
  const root = resolveAriadneRoot_();
  const raw = String(pathStr || '');
  if (raw.indexOf('\\') >= 0) {
    throw new Error('Invalid path separator: \\');
  }
  const clean = raw
    .replace(/^\/+|\/+$/g, '')
    .replace(/^Ariadne(?:\s*\/\s*|$)/i, '');
  if (!clean) return root;
  const parts = clean.split('/').map(s => s.trim()).filter(Boolean);
  for (let i = 0; i < parts.length; i++) {
    if (parts[i] === '.' || parts[i] === '..') {
      throw new Error('Invalid path segment: ' + parts[i]);
    }
  }
  let cur = root;
  for (let i = 0; i < parts.length; i++) {
    const next = createMissing ? getOrCreateChildFolder_(cur, parts[i]) : findChildFolder_(cur, parts[i]);
    if (!next) throw new Error('Folder not found: ' + parts.slice(0, i + 1).join(' / '));
    cur = next;
  }
  return cur;
}

function isInsideAriadne_(folderOrFile, rootId) {
  const visited = new Set();
  const queue = [folderOrFile];
  let hops = 0;
  while (queue.length && hops < 40) {
    hops++;
    const cur = queue.shift();
    const id = cur.getId();
    if (id === rootId) return true;
    if (visited.has(id)) continue;
    visited.add(id);
    const parents = cur.getParents();
    while (parents.hasNext()) {
      queue.push(parents.next());
    }
  }
  return false;
}

function buildFolderPath_(folder, rootId) {
  const parts = [];
  let cur = folder;
  let guard = 0;
  while (cur && guard < 12) {
    guard++;
    if (cur.getId() === rootId) {
      parts.unshift(ARIADNE_ROOT_NAME);
      return parts.join(' / ');
    }
    parts.unshift(cur.getName());
    const parents = cur.getParents();
    cur = parents.hasNext() ? parents.next() : null;
  }
  return parts.join(' / ');
}

function fileKindFromMime_(mime, name) {
  const m = String(mime || '').toLowerCase();
  const n = String(name || '').toLowerCase();
  if (m === 'application/vnd.google-apps.folder') return 'folder';
  if (m === 'application/vnd.google-apps.document') return 'doc';
  if (m === 'application/vnd.google-apps.spreadsheet') return 'sheet';
  if (m === 'application/vnd.google-apps.presentation') return 'slides';
  if (m === 'application/pdf' || n.endsWith('.pdf')) return 'pdf';
  if (m.indexOf('image/') === 0 || /\.(png|jpe?g|webp|heic|gif|svg)$/.test(n)) return 'image';
  if (m.indexOf('video/') === 0 || /\.(mp4|mov|m4v)$/.test(n)) return 'video';
  if (m.indexOf('zip') >= 0 || /\.(zip|7z|tar|gz|rar)$/.test(n)) return 'archive';
  if (m.indexOf('text/') === 0 || /\.(md|txt|csv|json|py|ts|js)$/.test(n)) return 'text';
  return 'file';
}

const DRIVE_FOLDER_MIME = 'application/vnd.google-apps.folder';
const DRIVE_PARENT_BATCH_SIZE = 35;
const DRIVE_CACHE_CHUNK_CHARS = 60000;
const DRIVE_CACHE_MAX_BYTES = 90000;
const DRIVE_CACHE_MAX_CHUNKS = 10;

function driveEscapeQ_(s) {
  return String(s == null ? '' : s).replace(/\\/g, '\\\\').replace(/'/g, "\\'");
}

function driveFolderUrl_(id, webViewLink) {
  if (webViewLink) return webViewLink;
  return 'https://drive.google.com/drive/folders/' + encodeURIComponent(String(id || ''));
}

function driveFileUrl_(item) {
  if (item && item.webViewLink) return item.webViewLink;
  const id = encodeURIComponent(String((item && item.id) || ''));
  const m = String((item && item.mimeType) || '').toLowerCase();
  if (m === DRIVE_FOLDER_MIME) return 'https://drive.google.com/drive/folders/' + id;
  if (m === 'application/vnd.google-apps.document') return 'https://docs.google.com/document/d/' + id + '/edit';
  if (m === 'application/vnd.google-apps.spreadsheet') return 'https://docs.google.com/spreadsheets/d/' + id + '/edit';
  if (m === 'application/vnd.google-apps.presentation') return 'https://docs.google.com/presentation/d/' + id + '/edit';
  return 'https://drive.google.com/file/d/' + id + '/view';
}

function serializeDriveV3File_(item, folderPath) {
  const mime = item.mimeType || 'application/octet-stream';
  const name = item.name || 'Untitled';
  return {
    id: item.id,
    name: name,
    mimeType: mime,
    kind: fileKindFromMime_(mime, name),
    url: driveFileUrl_(item),
    size: Number(item.size) || 0,
    updated_at: item.modifiedTime || new Date().toISOString(),
    path: folderPath || null
  };
}

function driveListAll_(q, fields, extraOpts) {
  const opts = extraOpts || {};
  const pageSize = opts.pageSize || 1000;
  const maxPages = opts.maxPages || 20;
  const out = [];
  let pageToken = null;
  for (let page = 0; page < maxPages; page++) {
    const req = {
      q: q,
      fields: fields,
      pageSize: pageSize,
      spaces: 'drive',
      includeItemsFromAllDrives: false,
      supportsAllDrives: false
    };
    if (pageToken) req.pageToken = pageToken;
    const res = Drive.Files.list(req);
    const files = (res && res.files) || [];
    for (let i = 0; i < files.length; i++) out.push(files[i]);
    pageToken = res && res.nextPageToken ? res.nextPageToken : null;
    if (!pageToken) break;
  }
  return out;
}

function driveListByParents_(parentIds, fields, extraOpts) {
  if (!parentIds || !parentIds.length) return [];
  const opts = extraOpts || {};
  const filter = opts.filter ? ' and ' + opts.filter : '';
  const out = [];
  for (let i = 0; i < parentIds.length; i += DRIVE_PARENT_BATCH_SIZE) {
    const batch = parentIds.slice(i, i + DRIVE_PARENT_BATCH_SIZE);
    const clauses = [];
    for (let j = 0; j < batch.length; j++) {
      clauses.push("'" + driveEscapeQ_(batch[j]) + "' in parents");
    }
    const q = '(' + clauses.join(' or ') + ') and trashed = false' + filter;
    const chunk = driveListAll_(q, fields, opts);
    for (let k = 0; k < chunk.length; k++) out.push(chunk[k]);
  }
  return out;
}

function utf8ByteLen_(str) {
  let bytes = 0;
  const s = String(str || '');
  for (let i = 0; i < s.length; i++) {
    const code = s.charCodeAt(i);
    if (code < 0x80) bytes += 1;
    else if (code < 0x800) bytes += 2;
    else if (code >= 0xd800 && code <= 0xdbff) {
      i++;
      bytes += 4;
    } else bytes += 3;
  }
  return bytes;
}

function compactTreeNode_(node) {
  const out = {
    i: node.id,
    n: node.name,
    df: node.direct_files || 0,
    tf: node.total_files || 0,
    td: node.total_folders || 0
  };
  const defaultUrl = driveFolderUrl_(node.id, null);
  if (node.url && node.url !== defaultUrl) out.u = node.url;
  if (node.children && node.children.length) {
    out.c = node.children.map(compactTreeNode_);
  }
  return out;
}

function hydrateTreeNode_(c, parentPath, depth) {
  const name = c.n || '';
  const path = parentPath ? parentPath + ' / ' + name : name;
  const children = c.c && c.c.length
    ? c.c.map(function(ch) { return hydrateTreeNode_(ch, path, depth + 1); })
    : [];
  return {
    id: c.i,
    name: name,
    path: path,
    url: driveFolderUrl_(c.i, c.u || null),
    depth: depth,
    direct_files: c.df || 0,
    total_files: c.tf || 0,
    total_folders: c.td || 0,
    children: children
  };
}

function writeChunkedCache_(key, valueStr, ttlSec) {
  try {
    const cache = CacheService.getScriptCache();
    const s = String(valueStr || '');
    if (s.length <= DRIVE_CACHE_CHUNK_CHARS && utf8ByteLen_(s) <= DRIVE_CACHE_MAX_BYTES) {
      cache.put(key, s, ttlSec);
      return true;
    }
    const chunks = [];
    let pos = 0;
    while (pos < s.length) {
      let step = Math.min(DRIVE_CACHE_CHUNK_CHARS, s.length - pos);
      let piece = s.slice(pos, pos + step);
      while (step > 1000 && utf8ByteLen_(piece) > DRIVE_CACHE_MAX_BYTES) {
        step = Math.floor(step * 0.5);
        piece = s.slice(pos, pos + step);
      }
      if (utf8ByteLen_(piece) > DRIVE_CACHE_MAX_BYTES) return false;
      chunks.push(piece);
      if (chunks.length > DRIVE_CACHE_MAX_CHUNKS) return false;
      pos += step;
    }
    const entries = {};
    for (let i = 0; i < chunks.length; i++) {
      entries[key + '_' + i] = chunks[i];
    }
    entries[key] = JSON.stringify({ __chunks: chunks.length });
    if (typeof cache.putAll === 'function') {
      cache.putAll(entries, ttlSec);
    } else {
      const keys = Object.keys(entries);
      for (let i = 0; i < keys.length; i++) {
        cache.put(keys[i], entries[keys[i]], ttlSec);
      }
    }
    return true;
  } catch (_) {
    return false;
  }
}

function readChunkedCache_(key) {
  try {
    const cache = CacheService.getScriptCache();
    const raw = cache.get(key);
    if (!raw) return null;
    if (raw.charAt(0) === '{' && raw.indexOf('"__chunks"') >= 0) {
      const meta = JSON.parse(raw);
      const count = meta && typeof meta.__chunks === 'number' ? meta.__chunks : 0;
      if (count > 0 && count <= DRIVE_CACHE_MAX_CHUNKS) {
        const keys = [];
        for (let i = 0; i < count; i++) keys.push(key + '_' + i);
        let map = null;
        if (typeof cache.getAll === 'function') {
          map = cache.getAll(keys);
        } else {
          map = {};
          for (let i = 0; i < keys.length; i++) map[keys[i]] = cache.get(keys[i]);
        }
        const parts = [];
        for (let i = 0; i < keys.length; i++) {
          const v = map ? map[keys[i]] : null;
          if (v == null) return null;
          parts.push(v);
        }
        return parts.join('');
      }
    }
    return raw;
  } catch (_) {
    return null;
  }
}

function serializeDriveFile_(file, folderPath) {
  const mime = file.getMimeType();
  const name = file.getName();
  return {
    id: file.getId(),
    name: name,
    mimeType: mime,
    kind: fileKindFromMime_(mime, name),
    url: file.getUrl(),
    size: typeof file.getSize === 'function' ? file.getSize() : 0,
    updated_at: file.getLastUpdated().toISOString(),
    path: folderPath || null
  };
}

function countDirectFiles_(folder) {
  let n = 0;
  const it = folder.getFiles();
  while (it.hasNext()) {
    const f = it.next();
    if (!f.isTrashed()) n++;
  }
  return n;
}

function invalidateDriveCaches_() {
  try {
    const cache = CacheService.getScriptCache();
    const keys = [DRIVE_SUMMARY_CACHE_KEY, DRIVE_TREE_CACHE_KEY];
    for (let i = 0; i < DRIVE_CACHE_MAX_CHUNKS; i++) {
      keys.push(DRIVE_TREE_CACHE_KEY + '_' + i);
    }
    if (typeof cache.removeAll === 'function') {
      cache.removeAll(keys);
    } else {
      for (let i = 0; i < keys.length; i++) cache.remove(keys[i]);
    }
  } catch (_) {}
}

function findSystemIndexFile_(sysFolder) {
  if (!sysFolder) return null;
  const it = sysFolder.getFilesByName(SYSTEM_INDEX_NAME);
  while (it.hasNext()) {
    const f = it.next();
    if (!f.isTrashed()) return f;
  }
  return null;
}

function getDriveSummaryCached_(force) {
  if (!force) {
    try {
      const cached = CacheService.getScriptCache().get(DRIVE_SUMMARY_CACHE_KEY);
      if (cached) return JSON.parse(cached);
    } catch (_) {}
  }
  const root = resolveAriadneRoot_();
  const inbox = findChildFolder_(root, 'Inbox');
  const records = findChildFolder_(root, 'Records');
  const libraries = findChildFolder_(root, 'Libraries');
  const sysAdmin = findChildFolder_(root, 'System & Admin');
  const idxFile = findSystemIndexFile_(sysAdmin);

  const yr = Number(Utilities.formatDate(new Date(), TZ, 'yyyy'));
  let journalUrl = null;
  try {
    const jFolder = records ? findChildFolder_(records, 'Journal') : null;
    if (jFolder) {
      const jit = jFolder.getFilesByName(`${yr} Journal`);
      if (jit.hasNext()) journalUrl = jit.next().getUrl();
    }
  } catch (_) {}

  let recordCats = 0;
  if (records) {
    const subIt = records.getFolders();
    while (subIt.hasNext()) {
      if (!subIt.next().isTrashed()) recordCats++;
    }
  }

  const summary = {
    root_id: root.getId(),
    root_url: root.getUrl(),
    inbox_id: inbox ? inbox.getId() : null,
    inbox_url: inbox ? inbox.getUrl() : null,
    inbox_count: inbox ? countDirectFiles_(inbox) : 0,
    records_id: records ? records.getId() : null,
    records_url: records ? records.getUrl() : null,
    record_categories: recordCats,
    libraries_id: libraries ? libraries.getId() : null,
    libraries_url: libraries ? libraries.getUrl() : null,
    system_id: sysAdmin ? sysAdmin.getId() : null,
    system_url: sysAdmin ? sysAdmin.getUrl() : null,
    index_id: idxFile ? idxFile.getId() : null,
    index_url: idxFile ? idxFile.getUrl() : null,
    index_updated_at: idxFile ? idxFile.getLastUpdated().toISOString() : null,
    journal_year: yr,
    journal_url: journalUrl
  };

  try {
    CacheService.getScriptCache().put(DRIVE_SUMMARY_CACHE_KEY, JSON.stringify(summary), 300);
  } catch (_) {}
  return summary;
}

function buildDriveTree_(force) {
  if (!force) {
    try {
      const cached = readChunkedCache_(DRIVE_TREE_CACHE_KEY);
      if (cached) {
        const parsed = JSON.parse(cached);
        if (parsed && parsed._compact && parsed.tree) {
          return {
            ok: true,
            tree: hydrateTreeNode_(parsed.tree, '', 0),
            root_files: parsed.root_files || [],
            inbox_files: parsed.inbox_files || [],
            total_inbox_count: typeof parsed.total_inbox_count === 'number'
              ? parsed.total_inbox_count
              : (parsed.inbox_files ? parsed.inbox_files.length : 0),
            index: parsed.index || null,
            built_at: parsed.built_at || new Date().toISOString()
          };
        }
        return parsed;
      }
    } catch (_) {}
  }

  const root = resolveAriadneRoot_();
  const rootId = root.getId();
  const rootUrl = root.getUrl();
  const ORDER = { Inbox: 0, Records: 1, Libraries: 2, 'System & Admin': 3 };
  const MAX_TREE_FOLDERS = 500;
  const LEVEL0_FIELDS = 'nextPageToken,files(id,name,mimeType,parents,size,modifiedTime,webViewLink)';
  const EXPAND_FIELDS = 'nextPageToken,files(id,name,mimeType,parents)';
  const LEAF_FIELDS = 'nextPageToken,files(id,mimeType,parents)';

  const rootFiles = [];
  const topNodes = [];
  const seenFolderIds = new Set([rootId]);
  let inboxId = null;
  let sysAdminId = null;

  // Level 0: single batched Drive v3 listing for Ariadne root
  const level0Items = driveListByParents_([rootId], LEVEL0_FIELDS, { pageSize: 1000 });
  for (let i = 0; i < level0Items.length; i++) {
    const item = level0Items[i];
    if (!item || !item.id) continue;
    if (item.mimeType === DRIVE_FOLDER_MIME) {
      if (seenFolderIds.has(item.id)) continue;
      seenFolderIds.add(item.id);
      const name = item.name || 'Untitled';
      const node = {
        id: item.id,
        name: name,
        path: ARIADNE_ROOT_NAME + ' / ' + name,
        url: driveFolderUrl_(item.id, item.webViewLink),
        depth: 1,
        direct_files: 0,
        total_files: 0,
        total_folders: 0,
        children: [],
        _maxDepth: name === 'Records' ? 5 : 2,
        _leafSubfolders: 0
      };
      if (name === 'Inbox') inboxId = item.id;
      if (name === 'System & Admin') sysAdminId = item.id;
      topNodes.push(node);
    } else {
      rootFiles.push(serializeDriveV3File_(item, ARIADNE_ROOT_NAME));
    }
  }
  rootFiles.sort((a, b) => a.name.localeCompare(b.name));
  topNodes.sort((a, b) => {
    const oa = a.name in ORDER ? ORDER[a.name] : 99;
    const ob = b.name in ORDER ? ORDER[b.name] : 99;
    return oa - ob || a.name.localeCompare(b.name);
  });

  const inboxRaw = [];
  let totalInboxCount = 0;
  let idxFile = null;

  // Level 1: single batched call fetches Inbox files, System Index.md, depth-1 direct counts & depth-2 folders
  let frontier = [];
  if (topNodes.length > 0) {
    const level1ById = new Map();
    const level1Ids = [];
    for (let i = 0; i < topNodes.length; i++) {
      level1ById.set(topNodes[i].id, topNodes[i]);
      level1Ids.push(topNodes[i].id);
    }
    const level1Items = driveListByParents_(level1Ids, LEVEL0_FIELDS, { pageSize: 1000 });
    for (let i = 0; i < level1Items.length; i++) {
      const item = level1Items[i];
      if (!item || !item.id) continue;
      const parents = Array.isArray(item.parents) ? item.parents : [];
      for (let p = 0; p < parents.length; p++) {
        const parentNode = level1ById.get(parents[p]);
        if (!parentNode) continue;
        if (item.mimeType === DRIVE_FOLDER_MIME) {
          if (!seenFolderIds.has(item.id) && seenFolderIds.size < MAX_TREE_FOLDERS) {
            seenFolderIds.add(item.id);
            const childName = item.name || 'Untitled';
            const childNode = {
              id: item.id,
              name: childName,
              path: parentNode.path + ' / ' + childName,
              url: driveFolderUrl_(item.id, item.webViewLink),
              depth: parentNode.depth + 1,
              direct_files: 0,
              total_files: 0,
              total_folders: 0,
              children: [],
              _maxDepth: parentNode._maxDepth,
              _leafSubfolders: 0
            };
            parentNode.children.push(childNode);
            frontier.push(childNode);
          } else if (item.id !== parentNode.id) {
            parentNode._leafSubfolders++;
          }
        } else {
          parentNode.direct_files++;
          if (inboxId && parentNode.id === inboxId) {
            totalInboxCount++;
            inboxRaw.push(item);
          }
          if (sysAdminId && parentNode.id === sysAdminId && item.name === SYSTEM_INDEX_NAME && !idxFile) {
            idxFile = {
              id: item.id,
              name: item.name,
              url: driveFileUrl_(item),
              updated_at: item.modifiedTime || new Date().toISOString()
            };
          }
        }
      }
    }
  }

  // Levels 2..5: level-by-level batched BFS with minimal fields
  while (frontier.length > 0) {
    const expandNodes = [];
    const expandById = new Map();
    const leafNodes = [];
    const leafById = new Map();

    for (let i = 0; i < frontier.length; i++) {
      const node = frontier[i];
      if (node.depth < node._maxDepth) {
        expandNodes.push(node.id);
        expandById.set(node.id, node);
      } else {
        leafNodes.push(node.id);
        leafById.set(node.id, node);
      }
    }

    const nextFrontier = [];

    if (expandNodes.length > 0) {
      const items = driveListByParents_(expandNodes, EXPAND_FIELDS, { pageSize: 1000 });
      for (let i = 0; i < items.length; i++) {
        const item = items[i];
        if (!item || !item.id) continue;
        const parents = Array.isArray(item.parents) ? item.parents : [];
        for (let p = 0; p < parents.length; p++) {
          const parentNode = expandById.get(parents[p]);
          if (!parentNode) continue;
          if (item.mimeType === DRIVE_FOLDER_MIME) {
            if (!seenFolderIds.has(item.id) && seenFolderIds.size < MAX_TREE_FOLDERS) {
              seenFolderIds.add(item.id);
              const childName = item.name || 'Untitled';
              const childNode = {
                id: item.id,
                name: childName,
                path: parentNode.path + ' / ' + childName,
                url: driveFolderUrl_(item.id, null),
                depth: parentNode.depth + 1,
                direct_files: 0,
                total_files: 0,
                total_folders: 0,
                children: [],
                _maxDepth: parentNode._maxDepth,
                _leafSubfolders: 0
              };
              parentNode.children.push(childNode);
              nextFrontier.push(childNode);
            } else {
              parentNode._leafSubfolders++;
            }
          } else {
            parentNode.direct_files++;
          }
        }
      }
    }

    if (leafNodes.length > 0) {
      const leafItems = driveListByParents_(leafNodes, LEAF_FIELDS, { pageSize: 1000 });
      for (let i = 0; i < leafItems.length; i++) {
        const item = leafItems[i];
        if (!item || !item.id) continue;
        const parents = Array.isArray(item.parents) ? item.parents : [];
        for (let p = 0; p < parents.length; p++) {
          const parentNode = leafById.get(parents[p]);
          if (!parentNode) continue;
          if (item.mimeType === DRIVE_FOLDER_MIME) {
            parentNode._leafSubfolders++;
          } else {
            parentNode.direct_files++;
          }
        }
      }
    }

    frontier = nextFrontier;
  }

  // Sort newest first before capping inbox preview list at 100
  const inboxFiles = inboxRaw
    .map(item => serializeDriveV3File_(item, ARIADNE_ROOT_NAME + ' / Inbox'))
    .sort((a, b) => b.updated_at.localeCompare(a.updated_at))
    .slice(0, 100);

  // O(N) bottom-up rollup for total_files, total_folders, and clean output fields
  function finalizeNode_(node) {
    if (node.depth >= 1 && node.children.length > 1) {
      node.children.sort((a, b) => a.name.localeCompare(b.name));
    }
    let totalFiles = node.direct_files;
    let totalFolders = node._leafSubfolders || 0;
    for (let i = 0; i < node.children.length; i++) {
      const ch = finalizeNode_(node.children[i]);
      totalFiles += ch.total_files;
      totalFolders += 1 + ch.total_folders;
    }
    node.total_files = totalFiles;
    node.total_folders = totalFolders;
    delete node._maxDepth;
    delete node._leafSubfolders;
    return node;
  }

  for (let i = 0; i < topNodes.length; i++) finalizeNode_(topNodes[i]);

  const tree = {
    id: rootId,
    name: ARIADNE_ROOT_NAME,
    path: ARIADNE_ROOT_NAME,
    url: rootUrl,
    depth: 0,
    direct_files: rootFiles.length,
    total_files: rootFiles.length + topNodes.reduce((s, c) => s + c.total_files, 0),
    total_folders: topNodes.reduce((s, c) => s + 1 + c.total_folders, 0),
    children: topNodes
  };

  const builtAt = new Date().toISOString();
  const payload = {
    ok: true,
    tree: tree,
    root_files: rootFiles,
    inbox_files: inboxFiles,
    total_inbox_count: totalInboxCount,
    index: idxFile,
    built_at: builtAt
  };

  const compactPayload = {
    _compact: 1,
    tree: compactTreeNode_(tree),
    root_files: rootFiles,
    inbox_files: inboxFiles,
    total_inbox_count: totalInboxCount,
    index: idxFile,
    built_at: builtAt
  };
  writeChunkedCache_(DRIVE_TREE_CACHE_KEY, JSON.stringify(compactPayload), 600);

  return payload;
}

function listDriveFolder_(folderId, pathStr) {
  const root = resolveAriadneRoot_();
  let folder;
  if (folderId) {
    folder = DriveApp.getFolderById(String(folderId));
    if (!isInsideAriadne_(folder, root.getId())) {
      throw new Error('Folder is outside the Ariadne archive');
    }
  } else {
    folder = resolveDrivePath_(pathStr || 'Records', false);
  }

  const targetId = folder.getId();
  const fullPath = buildFolderPath_(folder, root.getId());

  // Call 1: single batched listing for direct subfolders & files
  const children = driveListAll_(
    "'" + driveEscapeQ_(targetId) + "' in parents and trashed = false",
    'nextPageToken,files(id,name,mimeType,size,modifiedTime,webViewLink)',
    { pageSize: 1000 }
  );

  const subFoldersRaw = [];
  const filesRaw = [];
  for (let i = 0; i < children.length; i++) {
    const item = children[i];
    if (!item || !item.id) continue;
    if (item.mimeType === DRIVE_FOLDER_MIME) subFoldersRaw.push(item);
    else filesRaw.push(item);
  }

  subFoldersRaw.sort((a, b) => String(a.name || '').localeCompare(String(b.name || '')));
  const cappedSubs = subFoldersRaw.slice(0, 150);

  // Call 2: single batched file count across all direct subfolders (eliminates N+1 countDirectFiles_)
  const directCountByParent = {};
  if (cappedSubs.length > 0) {
    const subIdSet = new Set();
    const subIds = [];
    for (let i = 0; i < cappedSubs.length; i++) {
      subIdSet.add(cappedSubs[i].id);
      subIds.push(cappedSubs[i].id);
    }
    const subFiles = driveListByParents_(subIds, 'nextPageToken,files(id,parents)', {
      filter: "mimeType != '" + DRIVE_FOLDER_MIME + "'",
      pageSize: 1000
    });
    for (let i = 0; i < subFiles.length; i++) {
      const parents = Array.isArray(subFiles[i].parents) ? subFiles[i].parents : [];
      for (let p = 0; p < parents.length; p++) {
        const pid = parents[p];
        if (subIdSet.has(pid)) {
          directCountByParent[pid] = (directCountByParent[pid] || 0) + 1;
        }
      }
    }
  }

  const nowIso = new Date().toISOString();
  const folders = cappedSubs.map(sf => ({
    id: sf.id,
    name: sf.name || 'Untitled',
    url: driveFolderUrl_(sf.id, sf.webViewLink),
    path: fullPath + ' / ' + (sf.name || 'Untitled'),
    direct_files: directCountByParent[sf.id] || 0,
    updated_at: sf.modifiedTime || nowIso
  }));

  const files = filesRaw
    .map(f => serializeDriveV3File_(f, fullPath))
    .sort((a, b) => b.updated_at.localeCompare(a.updated_at))
    .slice(0, 250);

  return {
    ok: true,
    folder: {
      id: targetId,
      name: folder.getName(),
      path: fullPath,
      url: folder.getUrl()
    },
    folders: folders,
    files: files
  };
}

function searchAriadneDrive_(query) {
  const q = String(query || '').trim();
  if (q.length < 2) return { ok: true, results: [] };
  const root = resolveAriadneRoot_();
  const rootId = root.getId();
  const safe = q.replace(/\\/g, '\\\\').replace(/'/g, "\\'");
  const results = [];
  const seenIds = new Set();

  const fileIt = DriveApp.searchFiles(`title contains '${safe}' and trashed = false`);
  let scanned = 0;
  while (fileIt.hasNext() && results.length < 35 && scanned < 400) {
    scanned++;
    const f = fileIt.next();
    if (!isInsideAriadne_(f, rootId)) continue;
    const fid = f.getId();
    if (seenIds.has(fid)) continue;
    seenIds.add(fid);
    const pIt = f.getParents();
    const pFolder = pIt.hasNext() ? pIt.next() : null;
    const fPath = pFolder ? buildFolderPath_(pFolder, rootId) : ARIADNE_ROOT_NAME;
    results.push(serializeDriveFile_(f, fPath));
  }

  // Fallback: bounded BFS inside Ariadne when Drive-wide hits saturate the scan cap
  if (scanned >= 400 && results.length < 35) {
    const qLower = q.toLowerCase();
    const queue = [{ folder: root, path: ARIADNE_ROOT_NAME }];
    let visitedFolders = 0;
    while (queue.length && visitedFolders < 150 && results.length < 35) {
      const cur = queue.shift();
      visitedFolders++;
      const fIt = cur.folder.getFiles();
      while (fIt.hasNext() && results.length < 35) {
        const f = fIt.next();
        if (f.isTrashed()) continue;
        const fid = f.getId();
        if (seenIds.has(fid)) continue;
        if (f.getName().toLowerCase().indexOf(qLower) >= 0) {
          seenIds.add(fid);
          results.push(serializeDriveFile_(f, cur.path));
        }
      }
      const sIt = cur.folder.getFolders();
      while (sIt.hasNext()) {
        const sf = sIt.next();
        if (!sf.isTrashed()) {
          queue.push({ folder: sf, path: `${cur.path} / ${sf.getName()}` });
        }
      }
    }
  }

  return { ok: true, query: q, results: results };
}

function createDriveDoc_(folderId, pathStr, title, bodyText) {
  const cleanTitle = String(title || '').trim();
  if (!cleanTitle) throw new Error('Document title required');
  const root = resolveAriadneRoot_();
  const folder = folderId ? DriveApp.getFolderById(String(folderId)) : resolveDrivePath_(pathStr || 'Records', true);
  if (!isInsideAriadne_(folder, root.getId())) {
    throw new Error('Target folder must be inside Ariadne');
  }

  const doc = DocumentApp.create(cleanTitle);
  const body = doc.getBody();
  const lines = String(bodyText || '').split('\n');
  lines.forEach((line, idx) => {
    if (idx === 0) body.setText(line);
    else body.appendParagraph(line);
  });
  doc.saveAndClose();

  const file = DriveApp.getFileById(doc.getId());
  file.moveTo(folder);
  const fullPath = buildFolderPath_(folder, root.getId());

  invalidateDriveCaches_();
  let indexRes = null;
  try { indexRes = rebuildSystemIndex_('Ariadne Create Doc'); } catch (_) {}

  return {
    ok: true,
    file: serializeDriveFile_(file, fullPath),
    index_updated: !!(indexRes && indexRes.ok)
  };
}

function uploadDriveFile_(folderId, pathStr, filename, mimeType, dataBase64) {
  const cleanName = String(filename || '').trim();
  if (!cleanName || cleanName === '.' || cleanName === '..' || /[\/\\]/.test(cleanName)) {
    throw new Error('Invalid filename');
  }
  if (!dataBase64 || typeof dataBase64 !== 'string') throw new Error('File payload required');

  const rawB64 = dataBase64.replace(/^data:[^;]+;base64,/, '');
  const approxBytes = Math.floor((rawB64.length * 3) / 4);
  if (approxBytes > MAX_UPLOAD_BYTES) {
    throw new Error('File exceeds 8 MB direct upload limit — drop larger files into Google Drive › Ariadne / Inbox.');
  }

  const root = resolveAriadneRoot_();
  const folder = folderId ? DriveApp.getFolderById(String(folderId)) : resolveDrivePath_(pathStr || 'Records', true);
  if (!isInsideAriadne_(folder, root.getId())) {
    throw new Error('Target folder must be inside Ariadne');
  }

  const bytes = Utilities.base64Decode(rawB64);
  const blob = Utilities.newBlob(bytes, String(mimeType || 'application/octet-stream'), cleanName);
  const file = folder.createFile(blob);
  const fullPath = buildFolderPath_(folder, root.getId());

  invalidateDriveCaches_();
  let indexRes = null;
  try { indexRes = rebuildSystemIndex_('Ariadne Upload'); } catch (_) {}

  return {
    ok: true,
    file: serializeDriveFile_(file, fullPath),
    index_updated: !!(indexRes && indexRes.ok)
  };
}

function moveDriveFile_(fileId, targetFolderId, targetPath) {
  if (!fileId) throw new Error('file_id required');
  const root = resolveAriadneRoot_();
  const rootId = root.getId();
  const file = DriveApp.getFileById(String(fileId));
  if (!isInsideAriadne_(file, rootId)) {
    throw new Error('File is outside Ariadne');
  }
  const dest = targetFolderId
    ? DriveApp.getFolderById(String(targetFolderId))
    : resolveDrivePath_(targetPath || 'Records', false);
  if (!isInsideAriadne_(dest, rootId)) {
    throw new Error('Destination folder must be inside Ariadne');
  }

  // Strictly moves inside Ariadne — zero deletes or trashing
  file.moveTo(dest);
  const fullPath = buildFolderPath_(dest, rootId);

  invalidateDriveCaches_();
  let indexRes = null;
  try { indexRes = rebuildSystemIndex_('Ariadne Inbox Triage'); } catch (_) {}

  return {
    ok: true,
    file: serializeDriveFile_(file, fullPath),
    index_updated: !!(indexRes && indexRes.ok)
  };
}

function escMd_(s) {
  return String(s == null ? '' : s)
    .replace(/[\r\n]+/g, ' ')
    .replace(/\\/g, '\\\\')
    .replace(/\|/g, '\\|')
    .replace(/\[/g, '\\[')
    .replace(/\]/g, '\\]');
}

function rebuildSystemIndex_(sourceLabel) {
  const root = resolveAriadneRoot_();
  const sysAdmin = getOrCreateChildFolder_(root, 'System & Admin');
  const nowStr = Utilities.formatDate(new Date(), TZ, 'yyyy-MM-dd HH:mm:ss z');
  const src = sourceLabel || 'Ariadne';

  const lines = [
    '# Ariadne — System Index',
    '',
    `_Last updated: ${nowStr} (${src})_`,
    '',
    '## Root Files',
    ''
  ];

  const rfIt = root.getFiles();
  const rFiles = [];
  while (rfIt.hasNext()) {
    const f = rfIt.next();
    if (!f.isTrashed()) rFiles.push(f);
  }
  rFiles.sort((a, b) => a.getName().localeCompare(b.getName()));
  rFiles.forEach(f => lines.push(`- [${escMd_(f.getName())}](${f.getUrl()})`));

  const inbox = findChildFolder_(root, 'Inbox');
  const inboxCount = inbox ? countDirectFiles_(inbox) : 0;
  lines.push('', '## Inbox', '', `- **Pending items:** ${inboxCount}${inbox ? ` ([Open Inbox](${inbox.getUrl()}))` : ''}`);

  function appendFolderRows(parent, prefix, depth, maxDepth, rows) {
    const subs = [];
    const it = parent.getFolders();
    while (it.hasNext()) {
      const sf = it.next();
      if (!sf.isTrashed()) subs.push(sf);
    }
    subs.sort((a, b) => a.getName().localeCompare(b.getName()));
    subs.forEach(sf => {
      const label = prefix ? `${prefix} / ${sf.getName()}` : sf.getName();
      let subCount = 0;
      const sit = sf.getFolders();
      while (sit.hasNext()) {
        if (!sit.next().isTrashed()) subCount++;
      }
      rows.push(`| [${escMd_(label)}](${sf.getUrl()}) | ${countDirectFiles_(sf)} | ${subCount} |`);
      if (depth < maxDepth && subCount > 0) {
        appendFolderRows(sf, label, depth + 1, maxDepth, rows);
      }
    });
  }

  const records = findChildFolder_(root, 'Records');
  if (records) {
    const rows = [];
    appendFolderRows(records, '', 1, 3, rows);
    lines.push('', '## Records (Unified Vault & Knowledge Base)', '', '| Folder | Direct Files | Subfolders |', '|---|---:|---:|');
    Array.prototype.push.apply(lines, rows);
  }

  const libraries = findChildFolder_(root, 'Libraries');
  if (libraries) {
    const rows = [];
    appendFolderRows(libraries, '', 1, 2, rows);
    lines.push('', '## Libraries', '', '| Folder | Direct Files | Subfolders |', '|---|---:|---:|');
    Array.prototype.push.apply(lines, rows);
  }

  const content = lines.join('\n') + '\n';
  let idxFile = findSystemIndexFile_(sysAdmin);
  if (idxFile) {
    idxFile.setContent(content);
  } else {
    idxFile = sysAdmin.createFile(SYSTEM_INDEX_NAME, content, MimeType.PLAIN_TEXT);
  }

  invalidateDriveCaches_();
  return {
    ok: true,
    id: idxFile.getId(),
    name: idxFile.getName(),
    url: idxFile.getUrl(),
    inbox_count: inboxCount,
    updated_at: idxFile.getLastUpdated().toISOString()
  };
}

function readSystemIndex_() {
  const root = resolveAriadneRoot_();
  const sysAdmin = findChildFolder_(root, 'System & Admin');
  const idxFile = findSystemIndexFile_(sysAdmin);
  if (!idxFile) {
    const built = rebuildSystemIndex_('Ariadne Auto-Init');
    const created = DriveApp.getFileById(built.id);
    return {
      ok: true,
      id: created.getId(),
      url: created.getUrl(),
      updated_at: created.getLastUpdated().toISOString(),
      content: created.getBlob().getDataAsString()
    };
  }
  return {
    ok: true,
    id: idxFile.getId(),
    url: idxFile.getUrl(),
    updated_at: idxFile.getLastUpdated().toISOString(),
    content: idxFile.getBlob().getDataAsString()
  };
}

// ==================== YEARLY JOURNAL GOOGLE DOC SYNC ====================

function getOrCreateYearlyJournalDoc_(year, triggerIndexOnCreate) {
  const y = Number(year) || Number(Utilities.formatDate(new Date(), TZ, 'yyyy'));
  const journalFolder = resolveDrivePath_('Records / Journal', true);
  const docName = `${y} Journal`;
  const it = journalFolder.getFilesByName(docName);
  while (it.hasNext()) {
    const f = it.next();
    if (!f.isTrashed() && f.getMimeType() === 'application/vnd.google-apps.document') {
      return f;
    }
  }

  const doc = DocumentApp.create(docName);
  const body = doc.getBody();
  body.setText(docName);
  body.getParagraphs()[0].setHeading(DocumentApp.ParagraphHeading.TITLE);
  const intro = body.appendParagraph(
    'Yearly journal for Ariadne. New entries are appended under Heading 2 (YYYY-MM-DD) in reverse chronological order (newest first).'
  );
  intro.editAsText().setItalic(true);
  doc.saveAndClose();

  const file = DriveApp.getFileById(doc.getId());
  file.moveTo(journalFolder);
  invalidateDriveCaches_();
  if (triggerIndexOnCreate !== false) {
    try { rebuildSystemIndex_('Ariadne Yearly Journal Rollover'); } catch (_) {}
  }
  return file;
}

function getJournalDocInfo_() {
  const currentYear = Number(Utilities.formatDate(new Date(), TZ, 'yyyy'));
  const journalFolder = resolveDrivePath_('Records / Journal', true);
  const activeFile = getOrCreateYearlyJournalDoc_(currentYear, true);

  const years = [];
  const it = journalFolder.getFiles();
  while (it.hasNext()) {
    const f = it.next();
    if (f.isTrashed() || f.getMimeType() !== 'application/vnd.google-apps.document') continue;
    const m = f.getName().match(/^(\d{4})\s+Journal$/i);
    if (m) {
      years.push({
        year: Number(m[1]),
        id: f.getId(),
        name: f.getName(),
        url: f.getUrl(),
        updated_at: f.getLastUpdated().toISOString()
      });
    }
  }
  years.sort((a, b) => b.year - a.year);

  return {
    ok: true,
    year: currentYear,
    id: activeFile.getId(),
    name: activeFile.getName(),
    url: activeFile.getUrl(),
    folder_url: journalFolder.getUrl(),
    years: years
  };
}

function normalizeTags_(tags) {
  if (Array.isArray(tags)) return tags.map(t => String(t || '').trim()).filter(Boolean);
  if (typeof tags === 'string') {
    const s = tags.trim();
    if (!s) return [];
    if (s.charAt(0) === '[') {
      try {
        const parsed = JSON.parse(s);
        if (Array.isArray(parsed)) return parsed.map(t => String(t || '').trim()).filter(Boolean);
      } catch (_) {}
    }
    return s.split(',').map(t => t.trim()).filter(Boolean);
  }
  return [];
}

function appendJournalEntryToDoc_(entry) {
  const e = entry || {};
  const bodyText = String(e.body || '').trim();
  if (!bodyText) return { ok: true, skipped: true };

  let when;
  if (typeof e.occurred_at === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(e.occurred_at.trim())) {
    when = parseAllDayDate_(e.occurred_at.trim());
  } else {
    when = e.occurred_at ? new Date(e.occurred_at) : new Date();
  }
  const validWhen = isNaN(when.getTime()) ? new Date() : when;
  const year = Number(Utilities.formatDate(validWhen, TZ, 'yyyy'));
  const dayStr = Utilities.formatDate(validWhen, TZ, 'yyyy-MM-dd');
  const title = String(e.title || 'Journal Entry').trim();
  const entryId = e.id != null && String(e.id).trim() ? String(e.id).trim() : '';
  const idMarker = entryId ? `[ar-j:${entryId}]` : '';
  const paras = bodyText.split(/\n+/).map(s => s.trim()).filter(Boolean);

  const file = getOrCreateYearlyJournalDoc_(year, true);
  const doc = DocumentApp.openById(file.getId());
  const body = doc.getBody();
  const numChildren = body.getNumChildren();

  // Dedupe: skip if [ar-j:<id>] already exists in this yearly doc
  if (idMarker) {
    for (let i = 0; i < numChildren; i++) {
      const child = body.getChild(i);
      if (child.getType() === DocumentApp.ElementType.PARAGRAPH) {
        if (child.asParagraph().getText().indexOf(idMarker) >= 0) {
          return {
            ok: true,
            deduped: true,
            skipped: true,
            year: year,
            day: dayStr,
            doc_id: file.getId(),
            doc_url: file.getUrl()
          };
        }
      }
    }
  }

  // Locate or insert YYYY-MM-DD date heading right below the intro (newest first)
  let insertIdx = Math.min(2, numChildren);
  let foundDayIdx = -1;
  for (let i = 0; i < numChildren; i++) {
    const child = body.getChild(i);
    if (child.getType() === DocumentApp.ElementType.PARAGRAPH) {
      const p = child.asParagraph();
      const txt = p.getText().trim();
      if (txt === dayStr) {
        foundDayIdx = i;
        break;
      }
      if (/^\d{4}-\d{2}-\d{2}$/.test(txt) && txt < dayStr) {
        insertIdx = i;
        break;
      }
    }
  }

  // Fallback dedupe when no entry ID is provided: match heading + first body paragraph under same day
  if (!idMarker && foundDayIdx >= 0 && paras.length > 0) {
    for (let i = foundDayIdx + 1; i < numChildren; i++) {
      const child = body.getChild(i);
      if (child.getType() !== DocumentApp.ElementType.PARAGRAPH) continue;
      const txt = child.asParagraph().getText().trim();
      if (/^\d{4}-\d{2}-\d{2}$/.test(txt)) break;
      if (txt === title) {
        const probe = i + 2 < numChildren && body.getChild(i + 2).getType() === DocumentApp.ElementType.PARAGRAPH
          ? body.getChild(i + 2).asParagraph().getText().trim()
          : '';
        if (probe === paras[0]) {
          return {
            ok: true,
            deduped: true,
            skipped: true,
            year: year,
            day: dayStr,
            doc_id: file.getId(),
            doc_url: file.getUrl()
          };
        }
      }
    }
  }

  let cursor;
  if (foundDayIdx >= 0) {
    cursor = foundDayIdx + 1;
  } else {
    const dayH = body.insertParagraph(insertIdx, dayStr);
    dayH.setHeading(DocumentApp.ParagraphHeading.HEADING2);
    cursor = insertIdx + 1;
  }

  const entryH = body.insertParagraph(cursor++, title);
  entryH.setHeading(DocumentApp.ParagraphHeading.HEADING3);

  const author = String(e.author || 'owner').trim() || 'owner';
  const metaParts = [`Author: ${author}`];
  if (e.mood != null && e.mood !== '') metaParts.push(`Mood: ${e.mood}`);
  const tags = normalizeTags_(e.tags);
  if (tags.length) metaParts.push(`Tags: ${tags.join(', ')}`);
  if (idMarker) metaParts.push(idMarker);
  const metaP = body.insertParagraph(cursor++, metaParts.join(' | '));
  metaP.editAsText().setItalic(true);

  paras.forEach(line => {
    body.insertParagraph(cursor++, line);
  });

  doc.saveAndClose();
  return {
    ok: true,
    year: year,
    day: dayStr,
    doc_id: file.getId(),
    doc_url: file.getUrl()
  };
}

// ==================== ULTRAHUMAN RING SYNC ====================

function syncUltrahumanRing() {
  return withScriptLock_(function() {
    const props = PropertiesService.getScriptProperties();
    const token = (props.getProperty('ULTRAHUMAN_TOKEN') || '').trim();
    if (!token) return { ok: true, setup: true, error: 'Set ULTRAHUMAN_TOKEN in Script Properties' };
    const email = (props.getProperty('ULTRAHUMAN_EMAIL') || '').trim();

    const endpoints = [
      UH_API,
      'https://partner.ultrahuman.com/api/v1/metrics',
      'https://partner.ultrahuman.com/api/partners/v1/user_data/metrics'
    ];
    const auths = [token, 'Bearer ' + token];
    const combos = [];
    endpoints.forEach(url => {
      auths.forEach(auth => combos.push({ url: url, auth: auth }));
    });

    const days = [6, 5, 4, 3, 2, 1, 0].map(offset => {
      const d = new Date(Date.now() - offset * 86400000);
      return Utilities.formatDate(d, TZ, 'yyyy-MM-dd');
    });

    let working = null;
    const saved = [];
    const results = [];

    for (let i = 0; i < days.length; i++) {
      const day = days[i];
      const tries = working ? [working] : combos;
      let body = null;
      let lastErr = '';
      let rateLimited = false;
      let authErrorCount = 0;
      let sawOtherError = false;
      let lastAuthErr = '';

      for (let j = 0; j < tries.length; j++) {
        const t = tries[j];
        const url = `${t.url}?date=${encodeURIComponent(day)}${email ? '&email=' + encodeURIComponent(email) : ''}`;
        let res = null;
        let code = 0;
        let text = '';

        for (let attempt = 0; attempt < 2; attempt++) {
          res = UrlFetchApp.fetch(url, {
            headers: { Authorization: t.auth, Accept: 'application/json' },
            muteHttpExceptions: true
          });
          code = res.getResponseCode();
          text = res.getContentText() || '';
          if (code >= 500 && code < 600 && attempt === 0) {
            Utilities.sleep(800);
            continue;
          }
          break;
        }

        if (code === 200) {
          if (!working) working = t;
          try {
            body = JSON.parse(text);
            break;
          } catch (err) {
            sawOtherError = true;
            lastErr = 'Invalid JSON from Ultrahuman';
          }
        } else if (code === 401 || code === 403) {
          authErrorCount++;
          lastAuthErr = `HTTP ${code}: unauthorized (check ULTRAHUMAN_TOKEN)`;
          lastErr = lastAuthErr;
        } else if (code === 429) {
          let retryAfter = '';
          try {
            const hdrs = res.getHeaders ? res.getHeaders() : {};
            retryAfter = String(hdrs['Retry-After'] || hdrs['retry-after'] || '').trim();
          } catch (_) {}
          if (retryAfter) Logger.log('Ultrahuman 429 Retry-After: %s', retryAfter);
          const waitSec = Number(retryAfter);
          if (!isNaN(waitSec) && waitSec > 0 && waitSec <= 5) {
            Utilities.sleep(waitSec * 1000);
            const retryRes = UrlFetchApp.fetch(url, {
              headers: { Authorization: t.auth, Accept: 'application/json' },
              muteHttpExceptions: true
            });
            if (retryRes.getResponseCode() === 200) {
              if (!working) working = t;
              try {
                body = JSON.parse(retryRes.getContentText() || '{}');
                break;
              } catch (_) {}
            }
          }
          rateLimited = true;
          lastErr = `Rate limited by Ultrahuman API${retryAfter ? ' (Retry-After: ' + retryAfter + ')' : ''}`;
          break;
        } else {
          if (code !== 404) sawOtherError = true;
          lastErr = `HTTP ${code}${text ? ': ' + text.slice(0, 140) : ''}`;
        }
      }

      if (authErrorCount > 0 && !body && !sawOtherError && !rateLimited) {
        const authErr = lastAuthErr || lastErr || 'Ultrahuman authentication failed';
        results.push({ day: day, saved: false, note: authErr });
        return {
          ok: false,
          auth_error: true,
          error: authErr,
          saved: saved,
          results: results,
          latest: null
        };
      }
      if (rateLimited) {
        results.push({ day: day, saved: false, note: lastErr });
        break;
      }
      if (!body) {
        results.push({ day: day, saved: false, note: lastErr || 'Fetch failed' });
        if (i < days.length - 1) Utilities.sleep(350);
        continue;
      }

      const vals = normalizeUltrahuman_(body);
      if (!('sleep_hours' in vals) && !('hrv' in vals) && !('steps' in vals)) {
        results.push({ day: day, saved: false, note: 'not synced yet' });
        if (i < days.length - 1) Utilities.sleep(350);
        continue;
      }

      upsertRingDay_(day, vals);
      const shHours = vals.sleep_hours != null ? vals.sleep_hours : null;
      saved.push({ day: day, sleep_hours: shHours });
      results.push({ day: day, saved: true, sleep_hours: shHours });
      if (i < days.length - 1) Utilities.sleep(350);
    }

    const latestSaved = saved
      .filter(s => s.sleep_hours != null)
      .sort((a, b) => b.day.localeCompare(a.day))[0];
    return {
      ok: true,
      saved: saved,
      results: results,
      latest: latestSaved ? latestSaved.day : null
    };
  });
}

function upsertRingDay_(day, vals) {
  const sh = getOrCreateSheet_('Ring_Days');
  const dKey = dayKey_(day);
  const nowIso = new Date().toISOString();

  const ringData = sh.getDataRange().getValues();
  const ringHeaders = ringData[0] || DEFAULT_SHEET_HEADERS.Ring_Days;
  const idCol = ringHeaders.indexOf('id') >= 0 ? ringHeaders.indexOf('id') : 0;
  const dayCol = ringHeaders.indexOf('day') >= 0 ? ringHeaders.indexOf('day') : 1;
  const srcRingCol = ringHeaders.indexOf('source') >= 0 ? ringHeaders.indexOf('source') : 2;
  const valsCol = ringHeaders.indexOf('vals') >= 0 ? ringHeaders.indexOf('vals') : 3;
  const fetchedCol = ringHeaders.indexOf('fetched_at') >= 0 ? ringHeaders.indexOf('fetched_at') : 4;

  const matches = [];
  for (let i = 1; i < ringData.length; i++) {
    if (dayKey_(ringData[i][dayCol]) === dKey) matches.push(i + 1);
  }

  if (matches.length > 0) {
    const keepRow = matches[0];
    const existingRow = ringData[keepRow - 1].slice();
    let existingVals = {};
    if (typeof existingRow[valsCol] === 'string' && existingRow[valsCol].trim()) {
      try {
        const parsed = JSON.parse(existingRow[valsCol]);
        if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) existingVals = parsed;
      } catch (_) {}
    } else if (existingRow[valsCol] && typeof existingRow[valsCol] === 'object' && !Array.isArray(existingRow[valsCol])) {
      existingVals = existingRow[valsCol];
    }
    const mergedVals = Object.assign({}, existingVals, vals);
    while (existingRow.length < ringHeaders.length) existingRow.push('');
    existingRow[dayCol] = dKey;
    existingRow[valsCol] = JSON.stringify(mergedVals);
    existingRow[fetchedCol] = nowIso;
    if (!existingRow[idCol]) existingRow[idCol] = `rd-${dKey}`;
    if (!existingRow[srcRingCol]) existingRow[srcRingCol] = 'ultrahuman';
    sh.getRange(keepRow, 1, 1, existingRow.length).setNumberFormat('@').setValues([existingRow]);
    for (let m = matches.length - 1; m >= 1; m--) {
      sh.deleteRow(matches[m]);
    }
  } else {
    const nextRow = Math.max(sh.getLastRow() + 1, 2);
    if (nextRow > sh.getMaxRows()) sh.insertRowsAfter(sh.getMaxRows(), 1);
    sh.getRange(nextRow, 1, 1, 5)
      .setNumberFormat('@')
      .setValues([[`rd-${dKey}`, dKey, 'ultrahuman', JSON.stringify(vals), nowIso]]);
  }

  // Mirror headline metrics into Logs using exact 1-based sheet row indices
  const metrics = readSheet_('Metrics');
  const logsSh = getOrCreateSheet_('Logs');
  const logsData = logsSh.getDataRange().getValues();
  const logsHeaders = logsData[0] || DEFAULT_SHEET_HEADERS.Logs;
  const valCol = logsHeaders.indexOf('value_num') >= 0 ? logsHeaders.indexOf('value_num') : 2;
  const srcCol = logsHeaders.indexOf('source') >= 0 ? logsHeaders.indexOf('source') : 6;
  const extCol = logsHeaders.indexOf('external_id') >= 0 ? logsHeaders.indexOf('external_id') : 7;

  const logRowByExtId = {};
  for (let i = 1; i < logsData.length; i++) {
    const ext = String(logsData[i][extCol] || '').trim();
    if (ext && !(ext in logRowByExtId)) {
      logRowByExtId[ext] = { rowNum: i + 1, source: String(logsData[i][srcCol] || '') };
    }
  }

  const occurredAt = noonIso_(dKey);
  const headline = ['sleep_hours', 'sleep_score', 'hrv', 'resting_hr', 'steps'];
  const newRows = [];
  for (const key of headline) {
    if (vals[key] == null) continue;
    const m = metrics.find(x => x.key === key);
    if (!m) continue;
    const extId = `ring:${key}:${dKey}`;
    const hit = logRowByExtId[extId];
    if (hit) {
      if (hit.source !== 'fixed') {
        logsSh.getRange(hit.rowNum, valCol + 1).setValue(vals[key]);
      }
    } else {
      newRows.push([
        Utilities.getUuid(),
        m.id,
        vals[key],
        '',
        occurredAt,
        '',
        'ring',
        extId
      ]);
      logRowByExtId[extId] = { rowNum: logsSh.getLastRow() + newRows.length, source: 'ring' };
    }
  }
  if (newRows.length > 0) {
    const startRow = Math.max(logsSh.getLastRow() + 1, 2);
    const neededEnd = startRow + newRows.length - 1;
    if (neededEnd > logsSh.getMaxRows()) logsSh.insertRowsAfter(logsSh.getMaxRows(), neededEnd - logsSh.getMaxRows());
    [0, 1, 3, 4, 5, 6, 7].forEach(c => {
      logsSh.getRange(startRow, c + 1, newRows.length, 1).setNumberFormat('@');
    });
    logsSh.getRange(startRow, 1, newRows.length, 8).setValues(newRows);
  }
}

/**
 * ONE-TIME BACKFILL helpers (kept for archival imports from Drive).
 */
function importHistoricalFromDrive() {
  return withScriptLock_(function() {
    const files = DriveApp.getFilesByName('life-system-data-export.json');
    if (!files.hasNext()) throw new Error('life-system-data-export.json not found in Drive');
    const data = JSON.parse(files.next().getBlob().getDataAsString());

    let ringCount = 0;
    for (const r of (data.ring_days || [])) {
      if (!r.day || !r.vals) continue;
      upsertRingDay_(r.day, r.vals);
      ringCount++;
    }

    const logsSh = getOrCreateSheet_('Logs');
    const existingIds = new Set(readSheet_('Logs').map(l => String(l.id)));
    const newLogs = [];
    for (const l of (data.logs || [])) {
      if (existingIds.has(String(l.id))) continue;
      newLogs.push([
        l.id, l.metric_id, l.value_num ?? '', l.value_text ?? '',
        l.occurred_at, l.note ?? '', l.source || 'app', l.external_id ?? ''
      ]);
      existingIds.add(String(l.id));
    }
    if (newLogs.length > 0) {
      const startRow = Math.max(logsSh.getLastRow() + 1, 2);
      const neededEnd = startRow + newLogs.length - 1;
      if (neededEnd > logsSh.getMaxRows()) logsSh.insertRowsAfter(logsSh.getMaxRows(), neededEnd - logsSh.getMaxRows());
      [0, 1, 3, 4, 5, 6, 7].forEach(c => {
        logsSh.getRange(startRow, c + 1, newLogs.length, 1).setNumberFormat('@');
      });
      logsSh.getRange(startRow, 1, newLogs.length, 8).setValues(newLogs);
    }
    Logger.log(`Backfill complete: ${ringCount} ring days, ${newLogs.length} manual logs.`);
  });
}

function importJournalAndNotesFromDrive() {
  return withScriptLock_(function() {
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
  });
}

function importTabFromExport_(sheetName, items) {
  const sh = getOrCreateSheet_(sheetName);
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

// ==================== NON-DESTRUCTIVE BACKUP SNAPSHOT ====================

/**
 * Exports all tabs of Ariadne DB as a timestamped JSON snapshot file under
 * My Drive / Ariadne / System & Admin / Backups/.
 * Strictly additive: NEVER auto-deletes or trashes previous snapshots.
 */
function backupAriadneDbSnapshot() {
  return withScriptLock_(function() {
    const ss = SpreadsheetApp.getActiveSpreadsheet();
    const root = resolveAriadneRoot_();
    const sysAdmin = getOrCreateChildFolder_(root, 'System & Admin');
    const backupsFolder = getOrCreateChildFolder_(sysAdmin, BACKUPS_FOLDER_NAME);
    const sheets = ss.getSheets();
    const tabs = {};
    let totalRows = 0;

    sheets.forEach(sh => {
      const name = sh.getName();
      const rows = readSheet_(name);
      tabs[name] = rows;
      totalRows += rows.length;
    });

    const now = new Date();
    const stamp = Utilities.formatDate(now, TZ, "yyyy-MM-dd'_'HHmmss");
    const filename = `ariadne-db-snapshot-${stamp}.json`;
    const payload = {
      schema: 'ariadne-db-snapshot-v1',
      version: APP_VERSION,
      exported_at: now.toISOString(),
      timezone: TZ,
      spreadsheet_name: ss.getName(),
      tab_count: Object.keys(tabs).length,
      total_rows: totalRows,
      tabs: tabs
    };

    const json = JSON.stringify(payload, null, 2);
    const file = backupsFolder.createFile(filename, json, MimeType.PLAIN_TEXT);
    invalidateDriveCaches_();

    return {
      ok: true,
      id: file.getId(),
      name: file.getName(),
      url: file.getUrl(),
      tab_count: payload.tab_count,
      total_rows: totalRows,
      bytes: json.length,
      exported_at: payload.exported_at
    };
  });
}

// ==================== GENERIC SHEET CRUD ====================

function getOrCreateSheet_(sheetName, expectedHeaders) {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  let sh = ss.getSheetByName(sheetName);
  const defaults = expectedHeaders || DEFAULT_SHEET_HEADERS[sheetName] || ['id', 'created_at', 'updated_at'];
  if (!sh) {
    sh = ss.insertSheet(sheetName);
  }
  if (sh.getLastRow() === 0 || sh.getLastColumn() === 0) {
    if (sh.getMaxColumns() < defaults.length) {
      sh.insertColumnsAfter(sh.getMaxColumns(), defaults.length - sh.getMaxColumns());
    }
    sh.getRange(1, 1, 1, defaults.length).setValues([defaults]).setFontWeight('bold');
    if (typeof sh.setFrozenRows === 'function') sh.setFrozenRows(1);
  }
  return sh;
}

function ensureSheetColumns_(sh, sheetName, rowObj) {
  const lastCol = Math.max(sh.getLastColumn(), 0);
  const headers = lastCol > 0 ? sh.getRange(1, 1, 1, lastCol).getValues()[0].slice() : [];
  const defaults = DEFAULT_SHEET_HEADERS[sheetName] || [];
  if (!rowObj || typeof rowObj !== 'object' || !defaults.length) return headers;

  const missing = defaults.filter(col => !headers.includes(col) && Object.prototype.hasOwnProperty.call(rowObj, col) && rowObj[col] !== undefined);
  if (missing.length > 0) {
    const startCol = headers.length + 1;
    const neededCols = headers.length + missing.length;
    if (neededCols > sh.getMaxColumns()) {
      sh.insertColumnsAfter(sh.getMaxColumns(), neededCols - sh.getMaxColumns());
    }
    sh.getRange(1, startCol, 1, missing.length).setValues([missing]).setFontWeight('bold');
    missing.forEach(c => headers.push(c));
  }
  return headers;
}

function parseSheetRow_(headers, row) {
  const obj = {};
  headers.forEach((h, i) => {
    let v = row[i];
    if (v instanceof Date) {
      if (DATE_ONLY_COLS.has(h)) v = Utilities.formatDate(v, TZ, 'yyyy-MM-dd');
      else if (TIME_ONLY_COLS.has(h)) v = Utilities.formatDate(v, TZ, 'HH:mm');
      else v = v.toISOString();
    }
    if (JSON_COLS.has(h) && typeof v === 'string' && v.trim()) {
      try { v = JSON.parse(v); } catch (_) {}
    }
    obj[h] = v === '' ? null : v;
  });
  return obj;
}

function readSheet_(sheetName) {
  const sh = SpreadsheetApp.getActiveSpreadsheet().getSheetByName(sheetName);
  if (!sh) return [];
  const data = sh.getDataRange().getValues();
  if (data.length < 2) return [];
  const headers = data[0];
  return data.slice(1)
    .filter(r => r.some(c => c !== ''))
    .map(row => parseSheetRow_(headers, row));
}

function insertRow_(table, row) {
  const sheetName = TABLE_SHEETS[table];
  if (!sheetName) throw new Error('Unknown table: ' + table);
  let secretWarning = null;
  if (SECRET_CHECK_TABLES.has(table)) {
    const check = detectSecretRisk_(row);
    if (check.blocked) throw new Error(check.error);
    if (check.warning) secretWarning = check.warning;
  }

  const sh = getOrCreateSheet_(sheetName);
  const nowIso = new Date().toISOString();
  const hasCallerId = row && row.id != null && String(row.id).trim() !== '';
  const rec = Object.assign({ created_at: nowIso, updated_at: nowIso }, row, {
    id: hasCallerId ? String(row.id).trim() : Utilities.getUuid()
  });
  if (rec.created_at == null || rec.created_at === '') rec.created_at = nowIso;
  if (rec.updated_at == null || rec.updated_at === '') rec.updated_at = nowIso;
  const headers = ensureSheetColumns_(sh, sheetName, rec);

  // Idempotency: if rec.id already exists in the sheet, return the existing row without duplicating
  if (hasCallerId) {
    const idCol = headers.indexOf('id');
    if (idCol >= 0 && sh.getLastRow() >= 2) {
      const existingData = sh.getDataRange().getValues();
      const targetId = String(rec.id);
      for (let i = 1; i < existingData.length; i++) {
        if (String(existingData[i][idCol]) === targetId) {
          const out = { ok: true, row: parseSheetRow_(headers, existingData[i]), deduped: true };
          if (secretWarning) out.warning = secretWarning;
          return out;
        }
      }
    }
  }

  const values = headers.map(h => serializeCell_(h, rec[h]));
  const nextRow = Math.max(sh.getLastRow() + 1, 2);
  if (nextRow > sh.getMaxRows()) sh.insertRowsAfter(sh.getMaxRows(), nextRow - sh.getMaxRows());
  headers.forEach((h, c) => {
    if (TEXT_FORMAT_COLS.has(h) || isFormulaRisk_(values[c])) {
      sh.getRange(nextRow, c + 1).setNumberFormat('@');
    }
  });
  sh.getRange(nextRow, 1, 1, headers.length).setValues([values]);
  const res = { ok: true, row: rec };
  if (secretWarning) res.warning = secretWarning;
  return res;
}

function mergeConfigSettings_(existingRaw, incoming) {
  let existing = {};
  if (typeof existingRaw === 'string' && existingRaw.trim()) {
    try {
      const p = JSON.parse(existingRaw);
      if (p && typeof p === 'object' && !Array.isArray(p)) existing = p;
    } catch (_) {}
  } else if (existingRaw && typeof existingRaw === 'object' && !Array.isArray(existingRaw)) {
    existing = existingRaw;
  }
  let inc = {};
  if (typeof incoming === 'string' && incoming.trim()) {
    try {
      const p = JSON.parse(incoming);
      if (p && typeof p === 'object' && !Array.isArray(p)) inc = p;
    } catch (_) {}
  } else if (incoming && typeof incoming === 'object' && !Array.isArray(incoming)) {
    inc = incoming;
  }
  const merged = Object.assign({}, existing, inc);
  if (existing.prefs && typeof existing.prefs === 'object' && !Array.isArray(existing.prefs) &&
      inc.prefs && typeof inc.prefs === 'object' && !Array.isArray(inc.prefs)) {
    merged.prefs = Object.assign({}, existing.prefs, inc.prefs);
  }
  return merged;
}

function updateRow_(table, id, patch) {
  const sheetName = TABLE_SHEETS[table];
  if (!sheetName) throw new Error('Unknown table: ' + table);
  let secretWarning = null;
  if (SECRET_CHECK_TABLES.has(table)) {
    const check = detectSecretRisk_(patch);
    if (check.blocked) throw new Error(check.error);
    if (check.warning) secretWarning = check.warning;
  }

  const sh = getOrCreateSheet_(sheetName);
  const updated = Object.assign({}, patch, { updated_at: new Date().toISOString() });
  const headers = ensureSheetColumns_(sh, sheetName, updated);
  const data = sh.getDataRange().getValues();
  if (data.length < 2) throw new Error('Row not found');
  const idCol = headers.indexOf('id');
  if (idCol < 0) throw new Error('Missing id column in ' + sheetName);
  const rowIdx = data.findIndex((r, i) => i > 0 && String(r[idCol]) === String(id));
  if (rowIdx < 0) throw new Error('Row not found');

  const rowValues = data[rowIdx].slice();
  while (rowValues.length < headers.length) rowValues.push('');

  // Server-side shallow merge for Config.settings (and settings.prefs) to prevent multi-device clobber
  if (sheetName === 'Config' && Object.prototype.hasOwnProperty.call(updated, 'settings')) {
    if (updated.settings == null) {
      delete updated.settings;
    } else {
      const sCol = headers.indexOf('settings');
      if (sCol >= 0) {
        let incomingSettings = updated.settings;
        if (typeof incomingSettings === 'string' && incomingSettings.trim()) {
          try {
            const parsedSettings = JSON.parse(incomingSettings);
            if (parsedSettings && typeof parsedSettings === 'object' && !Array.isArray(parsedSettings)) {
              incomingSettings = parsedSettings;
            }
          } catch (_) {}
        }
        if (incomingSettings && typeof incomingSettings === 'object' && !Array.isArray(incomingSettings)) {
          updated.settings = mergeConfigSettings_(rowValues[sCol], incomingSettings);
        }
      }
    }
  }

  const formatCols = [];
  headers.forEach((h, c) => {
    if (h !== 'id' && Object.prototype.hasOwnProperty.call(updated, h)) {
      const val = serializeCell_(h, updated[h]);
      rowValues[c] = val;
      if (TEXT_FORMAT_COLS.has(h) || isFormulaRisk_(val)) {
        formatCols.push(c + 1);
      }
    }
  });
  formatCols.forEach(colNum => {
    sh.getRange(rowIdx + 1, colNum).setNumberFormat('@');
  });
  sh.getRange(rowIdx + 1, 1, 1, headers.length).setValues([rowValues]);

  const res = { ok: true };
  if (secretWarning) res.warning = secretWarning;
  return res;
}

function deleteRow_(table, id, force) {
  const sheetName = TABLE_SHEETS[table];
  if (!sheetName) throw new Error('Unknown table: ' + table);
  if (PROTECTED_DELETE_TABLES.has(table) && force !== true) {
    throw new Error('Hard delete on protected table "' + sheetName + '" requires force: true');
  }
  if (id == null || String(id).trim() === '') return { ok: true };
  const sh = SpreadsheetApp.getActiveSpreadsheet().getSheetByName(sheetName);
  if (!sh || sh.getLastRow() < 2) return { ok: true };
  const data = sh.getDataRange().getValues();
  const idCol = data[0].indexOf('id');
  if (idCol < 0) return { ok: true };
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

let __ariadneLockDepth_ = 0;

function withScriptLock_(fn, waitMs) {
  if (__ariadneLockDepth_ > 0) {
    __ariadneLockDepth_++;
    try {
      return fn();
    } finally {
      __ariadneLockDepth_--;
    }
  }
  const lock = LockService.getScriptLock();
  const acquired = lock.tryLock(waitMs || 15000);
  if (!acquired) {
    return { ok: false, error: 'BUSY: retry shortly' };
  }
  __ariadneLockDepth_ = 1;
  try {
    return fn();
  } finally {
    __ariadneLockDepth_ = 0;
    try { lock.releaseLock(); } catch (_) {}
  }
}

function constTimeEq_(a, b) {
  const sa = String(a == null ? '' : a);
  const sb = String(b == null ? '' : b);
  const len = Math.max(sa.length, sb.length);
  let diff = sa.length ^ sb.length;
  for (let i = 0; i < len; i++) {
    const ca = i < sa.length ? sa.charCodeAt(i) : 0;
    const cb = i < sb.length ? sb.charCodeAt(i) : 0;
    diff |= ca ^ cb;
  }
  return diff === 0;
}

function dayKey_(v) {
  if (v == null || v === '') return '';
  if (v instanceof Date) return Utilities.formatDate(v, TZ, 'yyyy-MM-dd');
  return String(v).trim().slice(0, 10);
}

/**
 * DST-aware UTC ISO timestamp representing local noon (12:00) in TZ for YYYY-MM-DD.
 */
function noonIso_(dKey) {
  const m = String(dKey || '').match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!m) return new Date().toISOString();
  const y = Number(m[1]), mo = Number(m[2]), d = Number(m[3]);
  const probe = new Date(Date.UTC(y, mo - 1, d, 17, 0, 0));
  const localHour = Number(Utilities.formatDate(probe, TZ, 'H'));
  return new Date(probe.getTime() + (12 - localHour) * 3600000).toISOString();
}

function isFormulaRisk_(v) {
  if (typeof v !== 'string') return false;
  if (/^-?\d+(\.\d+)?$/.test(v.trim())) return false;
  return /^[\s\t\r]*[=+\-@|%]/.test(v);
}

function assertAuth_(token) {
  const expected = PropertiesService.getScriptProperties().getProperty('API_TOKEN');
  if (!expected || typeof token !== 'string' || !token || !constTimeEq_(token, expected)) {
    throw new Error('Unauthorized');
  }
}

function serializeCell_(col, val) {
  if (val == null) return '';
  if (val instanceof Date) {
    if (DATE_ONLY_COLS.has(col)) return Utilities.formatDate(val, TZ, 'yyyy-MM-dd');
    if (TIME_ONLY_COLS.has(col)) return Utilities.formatDate(val, TZ, 'HH:mm');
    return val.toISOString();
  }
  if (JSON_COLS.has(col)) {
    if (typeof val === 'string') {
      const trimmed = val.trim();
      if (trimmed && (trimmed.charAt(0) === '{' || trimmed.charAt(0) === '[')) {
        try {
          const parsed = JSON.parse(trimmed);
          if (parsed && typeof parsed === 'object') return val;
        } catch (_) {}
      }
      return JSON.stringify(val);
    }
    return JSON.stringify(val);
  }
  if (typeof val === 'object') return JSON.stringify(val);
  return val;
}

function luhnValid_(digits) {
  const s = String(digits || '').replace(/\D/g, '');
  if (s.length < 13 || s.length > 19) return false;
  let sum = 0;
  let dbl = false;
  for (let i = s.length - 1; i >= 0; i--) {
    let n = s.charCodeAt(i) - 48;
    if (dbl) {
      n *= 2;
      if (n > 9) n -= 9;
    }
    sum += n;
    dbl = !dbl;
  }
  return sum % 10 === 0;
}

function detectSecretRisk_(obj) {
  const hits = [];
  let blocked = false;
  const seen = new Set();

  function add(label) {
    if (!seen.has(label)) {
      seen.add(label);
      hits.push(label);
    }
  }

  function scan(val, depth) {
    if (val == null || depth > 4) return;
    if (typeof val === 'string') {
      if (/-----BEGIN [A-Z0-9 ]*PRIVATE KEY(?: BLOCK)?-----/.test(val)) {
        blocked = true;
        add('private key');
      }
      if (/\bsk-(?:proj-|ant-)?[A-Za-z0-9_-]{20,}\b/.test(val)) add('API key (sk-)');
      if (/\bAIza[0-9A-Za-z_-]{30,}\b/.test(val)) add('Google API key');
      if (/\bAKfycb[0-9A-Za-z_-]{20,}\b/.test(val)) add('Apps Script token/ID');
      if (/\bgh[pousr]_[A-Za-z0-9]{30,}\b/.test(val)) add('GitHub token');
      if (/\b(?!000|666|9\d\d)\d{3}-(?!00)\d{2}-(?!0000)\d{4}\b/.test(val)) add('SSN pattern');
      const cardMatches = val.match(/\b(?:\d[ -]?){13,18}\d\b/g);
      if (cardMatches && cardMatches.some(c => luhnValid_(c))) add('payment card number');
      return;
    }
    if (Array.isArray(val)) {
      val.forEach(x => scan(x, depth + 1));
    } else if (typeof val === 'object') {
      Object.keys(val).forEach(k => scan(val[k], depth + 1));
    }
  }

  scan(obj, 0);
  if (blocked) {
    return { blocked: true, error: 'Refused to save private key material in Ariadne DB.' };
  }
  if (hits.length) {
    return {
      blocked: false,
      warning: 'Possible secret detected (' + hits.join(', ') + ') — avoid storing credentials in Ariadne DB.'
    };
  }
  return { blocked: false, warning: null };
}

function toScale_(v) {
  const n = Number(v);
  return Number.isInteger(n) && n >= 1 && n <= 10 ? n : '';
}

function jsonOut_(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(ContentService.MimeType.JSON);
}

function normalizeUltrahuman_(body) {
  function num(x) {
    if (typeof x === 'number' && Number.isFinite(x)) return x;
    if (typeof x === 'string' && /^-?\d+(\.\d+)?$/.test(x.trim())) return Number(x);
    return null;
  }

  function scalar(v, key) {
    const n = num(v);
    if (n != null) return n;
    if (Array.isArray(v)) {
      const xs = v
        .map(p => num(p && typeof p === 'object' ? p.value : p))
        .filter(x => x != null);
      if (!xs.length) return null;
      const sum = xs.reduce((a, b) => a + b, 0);
      return /step/.test(key) ? sum : sum / xs.length;
    }
    if (!v || typeof v !== 'object') return null;
    const keys = ['value', 'total', 'avg', 'average', 'score', 'minutes', 'seconds'];
    for (let i = 0; i < keys.length; i++) {
      const k = keys[i];
      const n2 = num(v[k]);
      if (n2 != null) return k === 'seconds' ? n2 / 60 : n2;
    }
    if (Array.isArray(v.values)) return scalar(v.values, key);
    return null;
  }

  const found = {};
  function collect(node, depth) {
    if (!node || typeof node !== 'object' || depth > 8) return;
    if (Array.isArray(node)) {
      node.forEach(x => collect(x, depth + 1));
      return;
    }
    if (typeof node.type === 'string' && node.object !== undefined) {
      const o = node.object;
      let daily = null;
      let multiDay = false;
      if (o && Array.isArray(o.values) && o.day_start_timestamp != null) {
        daily = o.values.find(p => p && p.timestamp === o.day_start_timestamp) || null;
        multiDay = o.values.some(p => p && p.timestamp < o.day_start_timestamp);
      }
      const v = daily
        ? num(daily.value)
        : (multiDay && o.avg == null ? null : scalar(o, node.type));
      if (v != null && !(node.type in found)) found[node.type] = v;
      collect(node.object, depth + 1);
      return;
    }
    if (typeof node.type === 'string' && node.object === undefined) {
      const v = num(node.value);
      if (v != null && !(node.type in found)) found[node.type] = v;
    }
    Object.keys(node).forEach(k => {
      const v = node[k];
      const s = scalar(v, k);
      if (s != null && !(k in found)) found[k] = s;
      if (v && typeof v === 'object') collect(v, depth + 1);
    });
  }

  collect(body, 0);

  function pick() {
    for (let i = 0; i < arguments.length; i++) {
      const n = arguments[i];
      if (n in found) return found[n];
    }
    return null;
  }

  function hours(x) {
    if (x == null) return null;
    return x > 1440 ? x / 3600 : x > 24 ? x / 60 : x;
  }

  function r1(x, d) {
    if (x == null) return null;
    const dec = d == null ? 1 : d;
    const mult = Math.pow(10, dec);
    return Math.round(x * mult) / mult;
  }

  const out = {
    sleep_hours: r1(hours(pick('total_sleep', 'total_duration_minutes', 'sleep_duration', 'total_sleep_minutes')), 2),
    sleep_score: r1(pick('sleep_score')),
    hrv: r1(pick('avg_sleep_hrv', 'sleep_hrv')),
    resting_hr: r1(pick('night_rhr', 'sleep_rhr', 'night_resting_heart_rate', 'resting_hr')),
    steps: r1(pick('steps', 'total_steps'), 0),
    deep_h: r1(hours(pick('deep_sleep', 'deep_minutes')), 2),
    rem_h: r1(hours(pick('rem_sleep', 'rem_minutes')), 2),
    light_h: r1(hours(pick('light_sleep', 'light_minutes')), 2),
    time_in_bed_h: r1(hours(pick('time_in_bed')), 2),
    sleep_hr: r1(pick('avg_hr', 'avg_sleep_hr', 'sleep_hr')),
    sleep_efficiency: r1(pick('sleep_efic', 'sleep_efficiency', 'efficiency')),
    recovery_index: r1(pick('recovery_index', 'recovery_score', 'recovery')),
    movement_index: r1(pick('movement_index')),
    vo2_max: r1(pick('vo2_max')),
    temp_deviation: r1(pick('temperature_deviation', 'temp_deviation', 'skin_temperature_deviation'), 2),
    spo2: r1(pick('spo2')),
    active_minutes: r1(pick('active_minutes'), 0),
    hr_avg: r1(pick('hr', 'heart_rate', 'hr_avg'))
  };

  if (out.steps === 0) delete out.steps;

  const sane = {
    sleep_hours: [0.5, 16],
    deep_h: [0, 8],
    rem_h: [0, 8],
    light_h: [0, 14],
    time_in_bed_h: [0.5, 18],
    sleep_score: [0, 100],
    hrv: [5, 300],
    resting_hr: [25, 130],
    steps: [0, 100000],
    sleep_efficiency: [0, 100],
    recovery_index: [0, 100],
    movement_index: [0, 100],
    vo2_max: [10, 90],
    spo2: [70, 100],
    temp_deviation: [-5, 5]
  };

  Object.keys(out).forEach(k => {
    const x = out[k];
    if (x == null || (sane[k] && (x < sane[k][0] || x > sane[k][1]))) {
      delete out[k];
    }
  });

  return out;
}