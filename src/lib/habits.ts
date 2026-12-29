import { addDays, dayKey, daysBetween, fromKey } from './dates'

export type HabitMode = 'build' | 'break'
export type HabitCadence = 'daily' | 'weekly' | 'days'
export type HabitStatus = 'active' | 'paused' | 'archived'
export type HabitLogStatus = 'done' | 'skip' | 'slip'

export type Habit = {
  id: string
  name: string
  mode: HabitMode
  area_id: string | null
  cadence: HabitCadence
  target_per_week: number | null
  /** 0 = Sunday .. 6 = Saturday, used when cadence === 'days'. */
  days_of_week: number[]
  tiny_version: string | null
  /** Milestone markers in days for 'break' mode (default [3, 7, 14, 30, 90]). */
  milestones: number[]
  status: HabitStatus
  sort: number
  notes: string | null
  created_at: string
  updated_at?: string
}

export type HabitLog = {
  id: string
  habit_id: string
  /** YYYY-MM-DD in local timezone. */
  day: string
  status: HabitLogStatus
  value: number | null
  trigger_tag: string | null
  note: string | null
  occurred_at: string
  created_at: string
}

export const DEFAULT_MILESTONES = [3, 7, 14, 30, 90] as const
export const TRIGGER_TAGS = ['Stress', 'Late night', 'Boredom', 'Social', 'Tired'] as const
export const WEEKDAY_LABELS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'] as const
export const WEEKDAY_SHORT = ['S', 'M', 'T', 'W', 'T', 'F', 'S'] as const

/** Safely parse a JSON array or comma-separated number list from Sheets cells. */
export function parseNumList(raw: unknown, fallback: number[] = []): number[] {
  if (Array.isArray(raw)) {
    const nums = raw.map((v) => Number(v)).filter((n) => Number.isFinite(n))
    return nums.length ? nums : fallback
  }
  if (typeof raw === 'string' && raw.trim()) {
    try {
      const parsed = JSON.parse(raw)
      if (Array.isArray(parsed)) {
        const nums = parsed.map((v) => Number(v)).filter((n) => Number.isFinite(n))
        return nums.length ? nums : fallback
      }
    } catch {
      const nums = raw
        .split(/[,\s]+/)
        .map((s) => Number(s.trim()))
        .filter((n) => Number.isFinite(n))
      return nums.length ? nums : fallback
    }
  }
  return fallback
}

/** Normalize a raw row coming from Google Sheets or local cache. */
export function normalizeHabit(raw: Record<string, unknown>): Habit {
  const mode: HabitMode = raw.mode === 'break' ? 'break' : 'build'
  const cadence: HabitCadence =
    raw.cadence === 'weekly' || raw.cadence === 'days' ? raw.cadence : 'daily'
  const status: HabitStatus =
    raw.status === 'paused' || raw.status === 'archived' ? raw.status : 'active'
  const days = [...new Set(parseNumList(raw.days_of_week).filter((d) => d >= 0 && d <= 6))].sort(
    (a, b) => a - b,
  )
  const rawMilestones = parseNumList(raw.milestones, [...DEFAULT_MILESTONES])
  const milestones = [...new Set(rawMilestones.filter((m) => m > 0).map((m) => Math.round(m)))].sort(
    (a, b) => a - b,
  )
  const tpw =
    raw.target_per_week != null && raw.target_per_week !== '' && Number.isFinite(Number(raw.target_per_week))
      ? Math.max(1, Math.min(7, Math.round(Number(raw.target_per_week))))
      : null
  return {
    id: String(raw.id ?? ''),
    name: String(raw.name ?? '').trim() || 'Untitled habit',
    mode,
    area_id: raw.area_id ? String(raw.area_id) : null,
    cadence,
    target_per_week: cadence === 'weekly' ? (tpw ?? 3) : tpw,
    days_of_week: days,
    tiny_version: raw.tiny_version ? String(raw.tiny_version).trim() || null : null,
    milestones: milestones.length ? milestones : [...DEFAULT_MILESTONES],
    status,
    sort: Number.isFinite(Number(raw.sort)) ? Number(raw.sort) : 0,
    notes: raw.notes ? String(raw.notes).trim() || null : null,
    created_at: raw.created_at ? String(raw.created_at) : new Date().toISOString(),
    updated_at: raw.updated_at ? String(raw.updated_at) : undefined,
  }
}

export function normalizeHabitLog(raw: Record<string, unknown>): HabitLog {
  const status: HabitLogStatus =
    raw.status === 'skip' || raw.status === 'slip' ? raw.status : 'done'
  return {
    id: String(raw.id ?? ''),
    habit_id: String(raw.habit_id ?? ''),
    day: String(raw.day ?? '').slice(0, 10),
    status,
    value: raw.value != null && raw.value !== '' && Number.isFinite(Number(raw.value)) ? Number(raw.value) : null,
    trigger_tag: raw.trigger_tag ? String(raw.trigger_tag).trim() || null : null,
    note: raw.note ? String(raw.note).trim() || null : null,
    occurred_at: raw.occurred_at ? String(raw.occurred_at) : new Date().toISOString(),
    created_at: raw.created_at ? String(raw.created_at) : new Date().toISOString(),
  }
}

export function cadenceLabel(h: Pick<Habit, 'cadence' | 'target_per_week' | 'days_of_week'>): string {
  if (h.cadence === 'weekly') return `${h.target_per_week ?? 3}× / week`
  if (h.cadence === 'days' && h.days_of_week.length > 0) {
    if (h.days_of_week.length === 7) return 'Daily'
    return h.days_of_week.map((d) => WEEKDAY_LABELS[d]).join(' · ')
  }
  return 'Daily'
}

/** Whether a build habit is scheduled on a given YYYY-MM-DD day. */
export function isScheduledDay(habit: Pick<Habit, 'cadence' | 'days_of_week'>, day: string): boolean {
  if (habit.cadence === 'days' && habit.days_of_week.length > 0) {
    const wd = fromKey(day).getDay()
    return habit.days_of_week.includes(wd)
  }
  // 'daily' and 'weekly' (flexible X-per-week) can be logged on any day.
  return true
}

/** Build a map of day -> HabitLog for one habit (latest log wins when multiple share a day). */
export function logsByDayMap(habitId: string, logs: HabitLog[]): Map<string, HabitLog> {
  const map = new Map<string, HabitLog>()
  for (const l of logs) {
    if (l.habit_id !== habitId || !l.day) continue
    const prev = map.get(l.day)
    if (!prev || (l.occurred_at || l.created_at) >= (prev.occurred_at || prev.created_at)) {
      map.set(l.day, l)
    }
  }
  return map
}

function createdDayOf(habit: Pick<Habit, 'created_at'>): string {
  if (!habit.created_at) return ''
  const parsed = new Date(habit.created_at)
  if (!Number.isNaN(parsed.getTime())) return dayKey(parsed)
  return habit.created_at.slice(0, 10)
}

/** Count consecutive done days in a row (skip/rest and unscheduled days preserve the streak). */
export function buildStreaks(
  habit: Pick<Habit, 'id' | 'cadence' | 'target_per_week' | 'days_of_week'>,
  logs: HabitLog[],
  todayDay: string,
  lookbackDays = 180,
): { current: number; best: number } {
  const byDay = logsByDayMap(habit.id, logs)
  const oldestFromLogs = [...byDay.keys()].sort()[0]
  const startDay = oldestFromLogs && oldestFromLogs < dayKey(addDays(fromKey(todayDay), -(lookbackDays - 1)))
    ? oldestFromLogs
    : dayKey(addDays(fromKey(todayDay), -(lookbackDays - 1)))
  const totalDays = Math.max(1, daysBetween(startDay, todayDay) + 1)

  // Best streak across window
  let best = 0
  let run = 0
  for (let i = 0; i < totalDays; i++) {
    const d = dayKey(addDays(fromKey(startDay), i))
    const log = byDay.get(d)
    if (log?.status === 'done') {
      run++
      if (run > best) best = run
    } else if (log?.status === 'skip') {
      // Rest / skip day preserves streak without adding to it
      continue
    } else if (habit.cadence === 'days' && habit.days_of_week.length > 0 && !isScheduledDay(habit, d)) {
      continue
    } else if (habit.cadence === 'weekly') {
      // Flexible X-per-week habits still count consecutive done days in a row,
      // and don't break mid-week on unlogged days below.
      continue
    } else {
      run = 0
    }
  }

  // Current streak walking backward from today
  let current = 0
  let started = false
  for (let i = 0; i < totalDays; i++) {
    const d = dayKey(addDays(fromKey(todayDay), -i))
    const log = byDay.get(d)
    if (log?.status === 'done') {
      current++
      started = true
    } else if (log?.status === 'skip') {
      continue
    } else if (i === 0 && !started) {
      // Today hasn't been logged yet — don't break yesterday's streak.
      continue
    } else if (habit.cadence === 'days' && habit.days_of_week.length > 0 && !isScheduledDay(habit, d)) {
      continue
    } else if (habit.cadence === 'weekly') {
      // Check if this week met its X-per-week target; if so, keep walking back.
      const ws = weekStartKey(d)
      const we = dayKey(addDays(fromKey(ws), 6))
      const target = habit.target_per_week ?? 3
      let weekDone = 0
      for (let j = 0; j < 7; j++) {
        const wd = dayKey(addDays(fromKey(ws), j))
        if (byDay.get(wd)?.status === 'done') weekDone++
      }
      if (weekDone >= target || (todayDay >= ws && todayDay <= we)) continue
      break
    } else {
      break
    }
  }

  return { current, best: Math.max(best, current) }
}

function weekStartKey(day: string): string {
  const dt = fromKey(day)
  const diff = (dt.getDay() + 6) % 7 // Monday = 0
  return dayKey(addDays(dt, -diff))
}

export type ConsistencyResult = {
  done: number
  skipped: number
  expected: number
  /** 0..1 rolling score so a single miss does not wipe out progress. */
  score: number
  pct: number
}

/**
 * Rolling consistency score over `days` (oldest..newest).
 * Skip/rest days and unscheduled days are excluded from the denominator.
 */
export function consistencyScore(
  habit: Pick<Habit, 'id' | 'cadence' | 'target_per_week' | 'days_of_week'>,
  logs: HabitLog[],
  days: string[],
): ConsistencyResult {
  const byDay = logsByDayMap(habit.id, logs)
  let done = 0
  let skipped = 0
  let scheduled = 0
  for (const d of days) {
    const log = byDay.get(d)
    if (log?.status === 'done') done++
    if (log?.status === 'skip') {
      skipped++
      continue
    }
    if (habit.cadence === 'days' && habit.days_of_week.length > 0) {
      if (isScheduledDay(habit, d)) scheduled++
    } else {
      scheduled++
    }
  }

  let expected = scheduled
  if (habit.cadence === 'weekly') {
    const weeks = Math.max(1, days.length / 7)
    const rawTarget = Math.round((habit.target_per_week ?? 3) * weeks)
    expected = Math.max(0, Math.min(scheduled, rawTarget))
  }

  const score = expected > 0 ? Math.min(1, done / expected) : done > 0 ? 1 : 0
  return { done, skipped, expected, score, pct: Math.round(score * 100) }
}

/**
 * Calm "Never miss twice" cue for build habits:
 * True when today isn't logged (done/skip) and the most recent scheduled day before today was missed,
 * while the habit has at least one prior completion so it's an active rhythm.
 */
export function missedYesterdayCue(
  habit: Pick<Habit, 'id' | 'mode' | 'cadence' | 'target_per_week' | 'days_of_week' | 'status'>,
  logs: HabitLog[],
  todayDay: string,
): boolean {
  if (habit.mode !== 'build' || habit.status !== 'active') return false
  const byDay = logsByDayMap(habit.id, logs)
  const todayLog = byDay.get(todayDay)
  if (todayLog?.status === 'done' || todayLog?.status === 'skip') return false
  if (habit.cadence === 'days' && habit.days_of_week.length > 0 && !isScheduledDay(habit, todayDay)) {
    return false
  }
  const hasAnyDone = logs.some((l) => l.habit_id === habit.id && l.status === 'done' && l.day < todayDay)
  if (!hasAnyDone) return false

  if (habit.cadence === 'weekly') {
    // Only nudge if yesterday wasn't done AND we're behind pace late in the week
    const y = dayKey(addDays(fromKey(todayDay), -1))
    const yLog = byDay.get(y)
    if (yLog?.status === 'done' || yLog?.status === 'skip') return false
    const ws = weekStartKey(todayDay)
    const target = habit.target_per_week ?? 3
    let weekDone = 0
    for (let i = 0; i < 7; i++) {
      const wd = dayKey(addDays(fromKey(ws), i))
      if (wd <= todayDay && byDay.get(wd)?.status === 'done') weekDone++
    }
    const elapsedInWeek = daysBetween(ws, todayDay) + 1
    const remainingDays = 7 - elapsedInWeek + 1
    return weekDone < target && remainingDays <= target - weekDone + 1
  }

  // Daily or specific-day cadence: check previous scheduled day
  for (let i = 1; i <= 7; i++) {
    const d = dayKey(addDays(fromKey(todayDay), -i))
    if (habit.cadence === 'days' && habit.days_of_week.length > 0 && !isScheduledDay(habit, d)) {
      continue
    }
    const prevLog = byDay.get(d)
    return !prevLog || (prevLog.status !== 'done' && prevLog.status !== 'skip')
  }
  return false
}

export type BreakStats = {
  daysSince: number
  lastSlipDay: string | null
  slipCount: number
  bestRun: number
  avgInterval: number | null
  milestone: {
    reached: number | null
    next: number | null
    pct: number
    hitToday: boolean
  }
  topTriggers: { tag: string; count: number }[]
}

/**
 * Non-destructive stats for a 'break' habit:
 * days since last slip, milestone markers, best run, and average interval between resets.
 */
export function breakStats(
  habit: Pick<Habit, 'id' | 'milestones' | 'created_at'>,
  logs: HabitLog[],
  todayDay: string,
): BreakStats {
  const slips = logs
    .filter((l) => l.habit_id === habit.id && l.status === 'slip' && l.day && l.day <= todayDay)
    .sort((a, b) => a.day.localeCompare(b.day) || (a.occurred_at || '').localeCompare(b.occurred_at || ''))

  // Unique slip days in chronological order for interval/run math
  const slipDays = [...new Set(slips.map((s) => s.day))]
  const startDay = createdDayOf(habit)
  const lastSlipDay = slipDays.length ? slipDays[slipDays.length - 1] : null
  const anchorDay = lastSlipDay ?? (startDay && startDay <= todayDay ? startDay : todayDay)
  const daysSince = Math.max(0, daysBetween(anchorDay, todayDay))

  // Compute intervals between consecutive resets (and optional initial run before first slip)
  const intervals: number[] = []
  for (let i = 1; i < slipDays.length; i++) {
    intervals.push(Math.max(0, daysBetween(slipDays[i - 1], slipDays[i])))
  }
  let bestRun = daysSince
  if (slipDays.length && startDay && startDay < slipDays[0]) {
    bestRun = Math.max(bestRun, daysBetween(startDay, slipDays[0]))
  }
  for (const iv of intervals) {
    if (iv > bestRun) bestRun = iv
  }
  const avgInterval = intervals.length
    ? Math.round((intervals.reduce((a, b) => a + b, 0) / intervals.length) * 10) / 10
    : null

  const markers = (habit.milestones?.length ? habit.milestones : [...DEFAULT_MILESTONES])
    .filter((m) => m > 0)
    .sort((a, b) => a - b)
  let reached: number | null = null
  let next: number | null = null
  for (const m of markers) {
    if (daysSince >= m) reached = m
    else if (next == null) next = m
  }
  const base = reached ?? 0
  const pct = next != null ? Math.min(1, Math.max(0, (daysSince - base) / Math.max(1, next - base))) : 1
  const hitToday = markers.includes(daysSince) && daysSince > 0

  const tagCounts = new Map<string, number>()
  for (const s of slips) {
    if (s.trigger_tag) tagCounts.set(s.trigger_tag, (tagCounts.get(s.trigger_tag) ?? 0) + 1)
  }
  const topTriggers = [...tagCounts.entries()]
    .map(([tag, count]) => ({ tag, count }))
    .sort((a, b) => b.count - a.count)

  return {
    daysSince,
    lastSlipDay,
    slipCount: slips.length,
    bestRun,
    avgInterval,
    milestone: { reached, next, pct, hitToday },
    topTriggers,
  }
}

export type HabitsSummary = {
  buildTotal: number
  buildDueToday: number
  buildDoneToday: number
  breakTotal: number
  neverMissTwice: Habit[]
  milestonesToday: { habit: Habit; day: number }[]
  overallPct: number
}

/** Compact summary used by Home glance, Insights, and Weekly Review. */
export function summarizeHabits(habits: Habit[], logs: HabitLog[], todayDay: string): HabitsSummary {
  const active = habits.filter((h) => h.status === 'active')
  const build = active.filter((h) => h.mode === 'build')
  const brk = active.filter((h) => h.mode === 'break')

  let buildDueToday = 0
  let buildDoneToday = 0
  const neverMissTwice: Habit[] = []
  for (const h of build) {
    const byDay = logsByDayMap(h.id, logs)
    const tLog = byDay.get(todayDay)
    const due = h.cadence !== 'days' || h.days_of_week.length === 0 || isScheduledDay(h, todayDay)
    if (tLog?.status === 'skip') continue
    if (due) buildDueToday++
    if (tLog?.status === 'done') buildDoneToday++
    if (missedYesterdayCue(h, logs, todayDay)) neverMissTwice.push(h)
  }

  const milestonesToday: { habit: Habit; day: number }[] = []
  for (const h of brk) {
    const st = breakStats(h, logs, todayDay)
    if (st.milestone.hitToday) milestonesToday.push({ habit: h, day: st.daysSince })
  }

  const overallPct = buildDueToday > 0 ? Math.round((buildDoneToday / buildDueToday) * 100) : 0
  return {
    buildTotal: build.length,
    buildDueToday,
    buildDoneToday,
    breakTotal: brk.length,
    neverMissTwice,
    milestonesToday,
    overallPct,
  }
}

/** Generic demo habits (zero personal data). */
export function demoHabits(): Habit[] {
  const now = new Date()
  const ago = (d: number) => addDays(now, -d).toISOString()
  return [
    {
      id: 'hab-walk',
      name: 'Morning walk',
      mode: 'build',
      area_id: 'a-health',
      cadence: 'daily',
      target_per_week: null,
      days_of_week: [],
      tiny_version: '5 min outside',
      milestones: [...DEFAULT_MILESTONES],
      status: 'active',
      sort: 1,
      notes: null,
      created_at: ago(45),
    },
    {
      id: 'hab-stretch',
      name: 'Evening stretch',
      mode: 'build',
      area_id: 'a-health',
      cadence: 'weekly',
      target_per_week: 4,
      days_of_week: [],
      tiny_version: '2 minutes before bed',
      milestones: [...DEFAULT_MILESTONES],
      status: 'active',
      sort: 2,
      notes: null,
      created_at: ago(40),
    },
    {
      id: 'hab-journal-habit',
      name: 'Quick reflection',
      mode: 'build',
      area_id: 'a-mental',
      cadence: 'days',
      target_per_week: null,
      days_of_week: [1, 3, 5],
      tiny_version: 'Write one sentence',
      milestones: [...DEFAULT_MILESTONES],
      status: 'active',
      sort: 3,
      notes: null,
      created_at: ago(30),
    },
    {
      id: 'hab-doomscroll',
      name: 'No late scrolling',
      mode: 'break',
      area_id: 'a-mental',
      cadence: 'daily',
      target_per_week: null,
      days_of_week: [],
      tiny_version: null,
      milestones: [3, 7, 14, 30, 90],
      status: 'active',
      sort: 4,
      notes: 'Phone on charger across the room.',
      created_at: ago(35),
    },
  ]
}

/** Generic demo logs matching demoHabits(). */
export function demoHabitLogs(): HabitLog[] {
  const now = new Date()
  const out: HabitLog[] = []
  const mk = (id: string, habit_id: string, daysAgo: number, status: HabitLogStatus, trigger_tag: string | null = null) => {
    const dt = addDays(now, -daysAgo)
    const day = dayKey(dt)
    out.push({
      id,
      habit_id,
      day,
      status,
      value: status === 'done' ? 1 : null,
      trigger_tag,
      note: null,
      occurred_at: dt.toISOString(),
      created_at: dt.toISOString(),
    })
  }
  for (let i = 1; i <= 14; i++) {
    if (i === 1) continue // missed yesterday to showcase gentle "Never miss twice" cue
    if (i === 5) mk(`hl-w-${i}`, 'hab-walk', i, 'skip')
    else if (i === 9) continue
    else mk(`hl-w-${i}`, 'hab-walk', i, 'done')
  }
  ;[1, 2, 4, 6, 8, 9, 11, 13].forEach((i) => mk(`hl-s-${i}`, 'hab-stretch', i, 'done'))
  ;[2, 4, 7, 9, 11].forEach((i) => mk(`hl-j-${i}`, 'hab-journal-habit', i, 'done'))
  mk('hl-d-1', 'hab-doomscroll', 18, 'slip', 'Stress')
  mk('hl-d-2', 'hab-doomscroll', 7, 'slip', 'Late night')
  return out
}
