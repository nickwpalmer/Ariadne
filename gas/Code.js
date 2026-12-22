/**
 * Life System v3.0 — Google Workspace Backend (Apps Script)
 * Bound to: Life System DB (Google Sheet)
 *
 * Script Properties to set (Project Settings -> Script Properties):
 *   API_TOKEN         = <generate a long random string, e.g. 40+ chars>
 *   ULTRAHUMAN_TOKEN  = <your Ultrahuman Personal API Token>
 *
 * One-time setup in Apps Script Editor after v3 deploy:
 *   Run `setupAutoSync()` once to authorize Google Tasks + Maps and install
 *   automatic triggers for Ultrahuman Ring sync & Google Tasks widget sync.
 */

const TZ = 'America/Detroit';
const UH_API = 'https://partner.ultrahuman.com/api/v1/partner/daily_metrics';
const WEATHER_API = 'https://api.open-meteo.com/v1/forecast?latitude=42.66&longitude=-83.38&current=temperature_2m,precipitation,snowfall,weather_code,wind_speed_10m&hourly=weather_code,snowfall,precipitation_probability&temperature_unit=fahrenheit&wind_speed_unit=mph&precipitation_unit=inch&timezone=America%2FDetroit&forecast_days=1';
const COMMUTE_CACHE_KEY = 'ls_commute_v3';

// Calendar display names mapped to clean roles for the PWA & Echo
const CAL_MAP = [
  { match: /^Main$/i, role: 'Main', writable: true },
  { match: /^nicholaswesleypalmer@gmail\.com$/i, role: 'Main', writable: true },
  { match: /^Classes$/i, role: 'Classes', writable: true },
  { match: /Canvas/i, role: 'Canvas', writable: false },
  { match: /Connecteam|^Work$/i, role: 'Prime IV', writable: false },
  { match: /^Family$/i, role: 'Family', writable: false },
  { match: /^(Gemini|Claude|Focus)$/i, role: 'Gemini', writable: true }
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
  logs: 'Logs',
  feedback: 'Feedback',
  file_redundancies: 'File_Redundancies'
};

const DEFAULT_SHEET_HEADERS = {
  Config: ['id', 'display_name', 'timezone', 'settings'],
  Areas: ['id', 'key', 'name', 'color', 'icon', 'sort', 'archived'],
  Metrics: ['id', 'area_id', 'key', 'name', 'kind', 'unit', 'role', 'target', 'target_period', 'higher_is_better', 'icon', 'sort', 'active', 'show_today'],
  Tasks: ['id', 'area_id', 'goal_id', 'parent_id', 'title', 'notes', 'status', 'priority', 'due_date', 'due_time', 'scheduled_for', 'recurrence', 'tags', 'source', 'completed_at', 'created_at', 'updated_at'],
  Checkins: ['id', 'kind', 'day', 'mood', 'energy', 'stress', 'focus', 'sleep_quality', 'intention', 'top_three', 'gratitude', 'win', 'lesson', 'reflection', 'data', 'created_at', 'updated_at'],
  Goals: ['id', 'area_id', 'title', 'why', 'status', 'target_date', 'suggested', 'next_step', 'progress', 'sort', 'horizon', 'created_at', 'updated_at'],
  Journal: ['id', 'area_id', 'title', 'body', 'mood', 'tags', 'author', 'occurred_at', 'created_at', 'updated_at'],
  Notes: ['id', 'area_id', 'title', 'body', 'pinned', 'tags', 'created_at', 'updated_at'],
  Records: ['id', 'asset_id', 'name', 'category', 'issuer', 'details', 'location', 'link', 'login_hint', 'expires_on', 'renews', 'pinned', 'notes'],
  Assets: ['id', 'name', 'kind', 'tag', 'details', 'inventory_list', 'notes', 'sort', 'meta'],
  Asset_Logs: ['id', 'asset_id', 'done_on', 'what', 'miles', 'cost', 'where_done', 'notes'],
  Books: ['id', 'title', 'author', 'status', 'rating', 'pages', 'current_page', 'started_on', 'finished_on', 'notes', 'sort', 'created_at', 'updated_at'],
  People: ['id', 'name', 'relation', 'birthday', 'contact_every_days', 'last_contact', 'notes', 'phone', 'email', 'org', 'created_at', 'updated_at'],
  Inventories: ['id', 'list', 'name', 'qty', 'category', 'location', 'value', 'acquired_on', 'notes', 'created_at', 'updated_at'],
  Courses: ['id', 'code', 'name', 'term', 'credits', 'instructor', 'meets', 'status', 'grade', 'starts_on', 'ends_on', 'sort', 'meta'],
  Degree_Reqs: ['id', 'program', 'group', 'title', 'credits', 'status', 'course_code', 'notes', 'sort'],
  Scholarships: ['id', 'name', 'provider', 'amount', 'deadline', 'status', 'decision_on', 'url', 'notes'],
  Key_Dates: ['id', 'title', 'day', 'kind', 'term', 'done', 'notes'],
  Edu_Schools: ['id', 'name', 'kind', 'city', 'state', 'status', 'started_on', 'ends_on', 'gpa', 'notes', 'sort'],
  Edu_Courses: ['id', 'school_id', 'term', 'term_order', 'code', 'title', 'credits', 'grade', 'status', 'notes'],
  Ring_Days: ['id', 'day', 'source', 'vals', 'fetched_at'],
  Logs: ['id', 'metric_id', 'value_num', 'value_text', 'occurred_at', 'note', 'source', 'external_id'],
  Feedback: ['id', 'status', 'kind', 'route', 'context', 'message', 'resolution', 'created_at', 'updated_at'],
  File_Redundancies: ['id', 'logged_at', 'source_location', 'source_name', 'source_url', 'copy_location', 'copy_name', 'copy_url', 'category', 'status', 'notes']
};

const JSON_COLS = new Set(['settings', 'tags', 'top_three', 'gratitude', 'data', 'vals', 'meta', 'context']);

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
    if (action === 'update') {
      const res = updateRow_(body.table, body.id, body.patch);
      if (body.table === 'config' || body.table === 'profiles') {
        try { CacheService.getScriptCache().remove(COMMUTE_CACHE_KEY); } catch (_) {}
      }
      return jsonOut_(res);
    }
    if (action === 'delete') return jsonOut_(deleteRow_(body.table, body.id));
    if (action === 'upsert_checkin') return jsonOut_(upsertCheckin_(body.row));
    if (action === 'bedside_checkin') return jsonOut_(handleBedsideCheckin_(body.kind, body.vals));
    if (action === 'sync_ring') return jsonOut_(syncUltrahumanRing());
    if (action === 'sync_tasks') return jsonOut_(syncGoogleTasks());
    if (action === 'create_event') return jsonOut_(createCalEvent_(body));
    if (action === 'update_event') return jsonOut_(updateCalEvent_(body.id, body.calendar, body.patch));
    if (action === 'delete_event') return jsonOut_(deleteCalEvent_(body.id, body.calendar));

    throw new Error('Unknown POST action: ' + action);
  } catch (err) {
    return jsonOut_({ ok: false, error: err.message });
  }
}

// ==================== BOOTSTRAP & BEDSIDE ====================

function readConfigPrefs_() {
  const cfg = readSheet_('Config')[0] || { id: 'nick', display_name: 'Nick', timezone: TZ, settings: {} };
  const settings = (cfg && typeof cfg.settings === 'object' && cfg.settings) || {};
  const prefs = (settings.prefs && typeof settings.prefs === 'object' && settings.prefs) || {};
  return { cfg: cfg, prefs: prefs };
}

function buildBootstrap_() {
  const { cfg, prefs } = readConfigPrefs_();
  const events = fetchLiveCalendarEvents_(-14, 60);
  const commuteBundle = computeCommute_(prefs);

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
    synced_at: new Date().toISOString()
  };
}

function buildBedsideView_() {
  const now = new Date();
  const hour = Number(Utilities.formatDate(now, TZ, 'H'));
  const baseDate = new Date(now.getTime() - (hour < 5 ? 86400000 : 0));
  const dayStr = Utilities.formatDate(baseDate, TZ, 'yyyy-MM-dd');
  const { prefs } = readConfigPrefs_();

  const events = fetchLiveCalendarEvents_(0, 2).map(ev => ({
    title: ev.title,
    start: ev.starts_at,
    end: ev.ends_at,
    all_day: ev.all_day,
    cal: ev.calendar_name,
    location: ev.location || null
  }));

  const checkins = readSheet_('Checkins');
  const morningDone = checkins.some(c => dayKey_(c.day) === dayStr && c.kind === 'morning');
  const nightDone = checkins.some(c => dayKey_(c.day) === dayStr && c.kind === 'night');

  const tasks = readSheet_('Tasks')
    .filter(t => t.status === 'open' || t.status === 'doing')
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

  const echo = prefs.echo || {};
  const commuteBundle = computeCommute_(prefs);
  const readiness = buildReadinessSummary_();

  return {
    ok: true,
    tz: TZ,
    day: dayStr,
    events: events,
    tasks: tasks,
    checkins: { morning: morningDone, night: nightDone },
    commute: commuteBundle,
    weather: commuteBundle ? commuteBundle.weather : null,
    readiness: readiness,
    prefs: {
      night_start: Number(echo.nightStart != null ? echo.nightStart : 22),
      night_end: Number(echo.nightEnd != null ? echo.nightEnd : 6),
      school_min: commuteBundle && commuteBundle.school ? commuteBundle.school.total_min : 45,
      work_min: commuteBundle && commuteBundle.work ? commuteBundle.work.total_min : 40
    },
    synced_at: now.toISOString()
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

function fetchWeatherNow_() {
  try {
    const res = UrlFetchApp.fetch(WEATHER_API, { muteHttpExceptions: true });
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
  const home = String(c.home || 'Waterford, MI 48328');
  const schoolAddr = String(c.schoolAddr || 'Wayne State University, Detroit, MI 48202');
  const workAddr = String(c.workAddr || 'Prime IV Hydration & Wellness, Shelby Township, MI');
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

  const weather = fetchWeatherNow_();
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

// ==================== LIVE GOOGLE CALENDAR + CRUD ====================

function formatCalEvent_(ev, role, writable) {
  const isAllDay = ev.isAllDayEvent();
  return {
    id: `${ev.getId()}_${ev.getStartTime().getTime()}`,
    uid: ev.getId(),
    title: ev.getTitle() || '(Untitled)',
    starts_at: isAllDay
      ? Utilities.formatDate(ev.getAllDayStartDate(), 'UTC', "yyyy-MM-dd'T'00:00:00'Z'")
      : ev.getStartTime().toISOString(),
    ends_at: isAllDay
      ? Utilities.formatDate(ev.getAllDayEndDate(), 'UTC', "yyyy-MM-dd'T'00:00:00'Z'")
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
    const mapped = CAL_MAP.find(m => m.match.test(raw));
    if (mapped && mapped.writable && (mapped.role.toLowerCase() === target.toLowerCase() || raw.toLowerCase() === target.toLowerCase())) {
      return { cal: cal, role: mapped.role };
    }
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
    const mapped = CAL_MAP.find(m => m.match.test(cal.getName()));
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
    if (direct) return { ev: direct, role: role };
  }
  return null;
}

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
    const sDate = new Date(payload.starts_at);
    const eDate = payload.ends_at ? new Date(payload.ends_at) : null;
    if (eDate && eDate.getTime() > sDate.getTime() + 86400000) {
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
      const s = p.starts_at ? new Date(p.starts_at) : ev.getAllDayStartDate();
      const e = p.ends_at ? new Date(p.ends_at) : ev.getAllDayEndDate();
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
  const m = String(notes || '').match(/\[ls:([A-Za-z0-9-]+)\]/);
  return m ? m[1] : null;
}

function stripLsId_(notes) {
  return String(notes || '').replace(/\s*\[ls:[A-Za-z0-9-]+\]/g, '').trim();
}

function withLsId_(notes, id) {
  const clean = stripLsId_(notes);
  return clean ? `${clean}\n[ls:${id}]` : `[ls:${id}]`;
}

function syncGoogleTasks() {
  if (typeof Tasks === 'undefined' || !Tasks.Tasklists || !Tasks.Tasks) {
    return {
      ok: true,
      setup: true,
      error: 'Google Tasks API needs one-time approval: run setupAutoSync() in Apps Script Editor.'
    };
  }
  try {
    const listsRes = Tasks.Tasklists.list({ maxResults: 50 });
    const lists = (listsRes && listsRes.items) || [];
    let list = lists.find(l => l.title === 'Life System');
    if (!list) list = Tasks.Tasklists.insert({ title: 'Life System' });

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
    const cutoff = Utilities.formatDate(new Date(Date.now() + 14 * 86400000), TZ, 'yyyy-MM-dd');
    const todayStr = Utilities.formatDate(new Date(), TZ, 'yyyy-MM-dd');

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
      } else if (gt.status === 'needsAction' && gt.title && String(gt.title).trim()) {
        const due = gt.due ? dayKey_(gt.due) : null;
        const created = insertRow_('tasks', {
          title: String(gt.title).trim(),
          notes: stripLsId_(gt.notes) || null,
          due_date: due,
          status: due ? 'open' : 'inbox',
          priority: 0,
          tags: [],
          source: 'gtasks'
        });
        gt.notes = withLsId_(gt.notes, created.row.id);
        Tasks.Tasks.patch({ notes: gt.notes }, list.id, gt.id);
        bySheetId.set(created.row.id, created.row);
        byLsId.set(created.row.id, gt);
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
      if (!existing) {
        Tasks.Tasks.insert(body, list.id);
        pushed++;
      } else if (
        existing.title !== body.title ||
        existing.status !== 'needsAction' ||
        (due && dayKey_(existing.due) !== due)
      ) {
        Tasks.Tasks.patch(body, list.id, existing.id);
        pushed++;
      }
    }

    // Reflect Sheet completions -> Google Tasks
    for (const [lsId, gt] of byLsId.entries()) {
      const st = bySheetId.get(lsId);
      if (st && (st.status === 'done' || st.status === 'dropped') && gt.status === 'needsAction') {
        Tasks.Tasks.patch({ status: 'completed' }, list.id, gt.id);
      }
    }

    return { ok: true, list: 'Life System', day: todayStr, pushed: pushed, completed: completed, imported: imported };
  } catch (err) {
    if (/not enabled|access|scope|permission|Tasks/i.test(err.message)) {
      return { ok: true, setup: true, error: 'Run setupAutoSync() once in Apps Script Editor to authorize Google Tasks: ' + err.message };
    }
    return { ok: false, error: err.message };
  }
}

/**
 * ONE-TIME SETUP: Run this once in the Apps Script Editor after deploying v3.
 * Authorizes Google Tasks & Maps scopes and sets up automated sync triggers.
 */
function setupAutoSync() {
  // Verify Google Tasks + Maps access during interactive run
  const tl = Tasks.Tasklists.list({ maxResults: 5 });
  Maps.newDirectionFinder()
    .setOrigin('Waterford, MI 48328')
    .setDestination('Wayne State University, Detroit, MI 48202')
    .getDirections();

  const managed = new Set(['syncUltrahumanRing', 'syncGoogleTasks']);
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

  const tasksRes = syncGoogleTasks();
  Logger.log('Auto-sync configured: Ultrahuman (7a/11a/5p), Google Tasks (every 15m). Lists found: %s. Initial sync: %s',
    (tl.items || []).length, JSON.stringify(tasksRes));
  return { ok: true, tasks: tasksRes };
}

// ==================== ULTRAHUMAN RING SYNC ====================

function syncUltrahumanRing() {
  const props = PropertiesService.getScriptProperties();
  const token = (props.getProperty('ULTRAHUMAN_TOKEN') || '').trim();
  if (!token) return { ok: true, setup: true, error: 'Set ULTRAHUMAN_TOKEN in Script Properties' };
  const email = (props.getProperty('ULTRAHUMAN_EMAIL') || '').trim();

  const endpoints = [
    UH_API,
    'https://partner.ultrahuman.com/api/v1/metrics'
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

    for (let j = 0; j < tries.length; j++) {
      const t = tries[j];
      const url = `${t.url}?date=${encodeURIComponent(day)}${email ? '&email=' + encodeURIComponent(email) : ''}`;
      const res = UrlFetchApp.fetch(url, {
        headers: { Authorization: t.auth, Accept: 'application/json' },
        muteHttpExceptions: true
      });
      const code = res.getResponseCode();
      const text = res.getContentText() || '';
      if (code === 200) {
        if (!working) working = t;
        try {
          body = JSON.parse(text);
          break;
        } catch (err) {
          lastErr = 'Invalid JSON from Ultrahuman';
        }
      } else if (code === 429) {
        rateLimited = true;
        lastErr = 'Rate limited by Ultrahuman API';
        break;
      } else {
        lastErr = `HTTP ${code}${text ? ': ' + text.slice(0, 140) : ''}`;
      }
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
}

function upsertRingDay_(day, vals) {
  const sh = getOrCreateSheet_('Ring_Days');
  const dKey = dayKey_(day);
  const nowIso = new Date().toISOString();

  const ringData = sh.getDataRange().getValues();
  const ringHeaders = ringData[0] || [];
  const dayCol = ringHeaders.indexOf('day') >= 0 ? ringHeaders.indexOf('day') : 1;
  const valsCol = ringHeaders.indexOf('vals') >= 0 ? ringHeaders.indexOf('vals') : 3;
  const fetchedCol = ringHeaders.indexOf('fetched_at') >= 0 ? ringHeaders.indexOf('fetched_at') : 4;

  const matches = [];
  for (let i = 1; i < ringData.length; i++) {
    if (dayKey_(ringData[i][dayCol]) === dKey) matches.push(i + 1);
  }

  if (matches.length > 0) {
    const keepRow = matches[0];
    sh.getRange(keepRow, dayCol + 1).setNumberFormat('@').setValue(dKey);
    sh.getRange(keepRow, valsCol + 1).setNumberFormat('@').setValue(JSON.stringify(vals));
    sh.getRange(keepRow, fetchedCol + 1).setValue(nowIso);
    for (let m = matches.length - 1; m >= 1; m--) {
      sh.deleteRow(matches[m]);
    }
  } else {
    const nextRow = Math.max(sh.getLastRow() + 1, 2);
    if (nextRow > sh.getMaxRows()) sh.insertRowsAfter(sh.getMaxRows(), 1);
    sh.getRange(nextRow, 1, 1, 4).setNumberFormat('@');
    sh.getRange(nextRow, 1, 1, 5).setValues([[`rd-${dKey}`, dKey, 'ultrahuman', JSON.stringify(vals), nowIso]]);
  }

  // Mirror headline metrics into Logs using exact 1-based sheet row indices
  const metrics = readSheet_('Metrics');
  const logsSh = getOrCreateSheet_('Logs');
  const logsData = logsSh.getDataRange().getValues();
  const logsHeaders = logsData[0] || [];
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

  const headline = ['sleep_hours', 'sleep_score', 'hrv', 'resting_hr', 'steps'];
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
      logsSh.appendRow([
        Utilities.getUuid(),
        m.id,
        vals[key],
        '',
        `${dKey}T17:00:00Z`,
        '',
        'ring',
        extId
      ]);
      logRowByExtId[extId] = { rowNum: logsSh.getLastRow(), source: 'ring' };
    }
  }
}

/**
 * ONE-TIME BACKFILL helpers (kept for archival imports from Drive).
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

  const logsSh = getOrCreateSheet_('Logs');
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
  const sh = getOrCreateSheet_(sheetName);
  const rec = Object.assign({ id: Utilities.getUuid(), created_at: new Date().toISOString(), updated_at: new Date().toISOString() }, row);
  const headers = ensureSheetColumns_(sh, sheetName, rec);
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
  const sh = getOrCreateSheet_(sheetName);
  const updated = Object.assign({}, patch, { updated_at: new Date().toISOString() });
  const headers = ensureSheetColumns_(sh, sheetName, updated);
  const data = sh.getDataRange().getValues();
  if (data.length < 2) throw new Error('Row not found');
  const idCol = headers.indexOf('id');
  if (idCol < 0) throw new Error('Missing id column in ' + sheetName);
  const rowIdx = data.findIndex((r, i) => i > 0 && String(r[idCol]) === String(id));
  if (rowIdx < 0) throw new Error('Row not found');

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

function dayKey_(v) {
  if (v == null || v === '') return '';
  if (v instanceof Date) return Utilities.formatDate(v, TZ, 'yyyy-MM-dd');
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