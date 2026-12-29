import { dailySeries } from './metrics'
import { dayKey } from './dates'
import { CONTEXT_TAGS, parseTags } from './daily'
import type { CalEvent, Log, Metric, Task } from './types'
import type { Habit, HabitLog } from './habits'
import type { RingDay, RingVals } from '../views/Ring'

export type InsightFinding = {
  id: string
  icon: string
  color: string
  headline: string
  detail: string
  n: number
}

const avg = (xs: number[]) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : null)
const fin = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v)
const f1 = (v: number) => (Math.round(v * 10) / 10).toFixed(1)

export function pearsonR(a: (number | null)[], b: (number | null)[]) {
  const pts: [number, number][] = []
  a.forEach((x, i) => {
    const y = b[i]
    if (x != null && y != null && Number.isFinite(x) && Number.isFinite(y)) pts.push([x, y])
  })
  const n = pts.length
  if (n < 7) return { r: null as number | null, n }
  const mx = pts.reduce((s, p) => s + p[0], 0) / n
  const my = pts.reduce((s, p) => s + p[1], 0) / n
  let num = 0
  let dx = 0
  let dy = 0
  for (const [x, y] of pts) {
    num += (x - mx) * (y - my)
    dx += (x - mx) ** 2
    dy += (y - my) ** 2
  }
  const r = dx && dy ? num / Math.sqrt(dx * dy) : null
  return { r: r != null && Number.isFinite(r) ? r : null, n }
}

/** Ring_Days `vals` may arrive as an object or a JSON string from the sheet. */
export function ringVals(r: Pick<RingDay, 'vals'> | undefined | null): RingVals {
  if (!r?.vals) return {}
  if (typeof r.vals === 'string') {
    try {
      const o = JSON.parse(r.vals)
      return o && typeof o === 'object' ? (o as RingVals) : {}
    } catch {
      return {}
    }
  }
  return r.vals
}

export type SleepRhythm = { label: 'Steady' | 'Mostly steady' | 'Uneven'; spread: number; nights: number; color: string }

/**
 * Sleep regularity from Ring_Days: how much nightly sleep length wandered over the `n` nights ending `endDay`
 * (standard deviation, hours). Uses bedtime/wake minutes when the ring provides them. Needs 4+ nights.
 */
export function sleepRegularity(ringDays: RingDay[], endDay: string, n = 7): SleepRhythm | null {
  const end = new Date(`${endDay}T12:00:00Z`).getTime()
  const start = end - (n - 1) * 86400000
  const inWin = ringDays.filter((r) => {
    const t = new Date(`${r.day}T12:00:00Z`).getTime()
    return Number.isFinite(t) && t >= start && t <= end
  })
  const sd = (xs: number[]) => {
    const m = avg(xs)!
    return Math.sqrt(xs.reduce((s, x) => s + (x - m) ** 2, 0) / xs.length)
  }
  const vals = inWin.map(ringVals) as Record<string, unknown>[]
  const bed = vals.map((v) => v.bedtime_min).filter(fin)
  const wake = vals.map((v) => v.wake_min).filter(fin)
  let spread: number
  let nights: number
  if (bed.length >= 4 && wake.length >= 4) {
    spread = (sd(bed) + sd(wake)) / 2 / 60
    nights = Math.min(bed.length, wake.length)
  } else {
    const hrs = vals.map((v) => v.sleep_hours).filter(fin).filter((h) => h > 0 && h < 16)
    if (hrs.length < 4) return null
    spread = sd(hrs)
    nights = hrs.length
  }
  if (!Number.isFinite(spread)) return null
  const label = spread <= 0.6 ? 'Steady' : spread <= 1.1 ? 'Mostly steady' : 'Uneven'
  const color = label === 'Steady' ? 'var(--mint)' : label === 'Mostly steady' ? 'var(--sky)' : 'var(--peach)'
  return { label, spread: Math.round(spread * 10) / 10, nights, color }
}

/** Average day-to-day change in a 1–10 series: lower means a steadier stretch. Needs 5+ consecutive pairs. */
export function daySwing(series: (number | null)[]) {
  const diffs: number[] = []
  for (let i = 1; i < series.length; i++) {
    const a = series[i - 1]
    const b = series[i]
    if (fin(a) && fin(b)) diffs.push(Math.abs(b - a))
  }
  if (diffs.length < 5) return null
  return { swing: Math.round(avg(diffs)! * 10) / 10, n: diffs.length }
}

/**
 * Multi-source insights: Daily Log (mood, tempo, tension, energy, focus, context tags), Ring_Days (sleep,
 * sleep regularity, recovery, HRV), Calendar load, and Tasks completed. Every split needs at least 4 days on
 * each side and a meaningful gap, so thin data stays quiet rather than noisy.
 */
export function computeInsights({
  metrics,
  logs,
  ringDays,
  days,
  tasks = [],
  events = [],
  habits = [],
  habitLogs = [],
}: {
  metrics: Metric[]
  logs: Log[]
  ringDays: RingDay[]
  days: string[]
  tasks?: Task[]
  events?: CalEvent[]
  habits?: Habit[]
  habitLogs?: HabitLog[]
}): InsightFinding[] {
  const findings: InsightFinding[] = []
  const byDayRing = new Map(ringDays.map((r) => [r.day, ringVals(r)]))

  const metricSeries = (key: string) => {
    const m = metrics.find((x) => x.key === key)
    return m ? dailySeries(m, logs, days) : days.map(() => null)
  }
  const ring = (k: keyof RingVals) => days.map((d) => {
    const v = byDayRing.get(d)?.[k]
    return fin(v) ? v : null
  })

  const sleepLog = metricSeries('sleep_hours')
  const hrvLog = metricSeries('hrv')
  const sleep = ring('sleep_hours').map((v, i) => v ?? sleepLog[i] ?? null)
  const recovery = ring('recovery_index')
  const hrv = ring('hrv').map((v, i) => v ?? hrvLog[i] ?? null)

  const mood = metricSeries('mood')
  const focus = metricSeries('focus')
  const energy = metricSeries('energy')
  const tension = metricSeries('anxiety')
  const tempo = metricSeries('tempo')
  const exercise = metricSeries('exercise')
  const meditation = metricSeries('meditation')
  const study = metricSeries('study')

  // Context tags per day
  const ctxMetric = metrics.find((m) => m.key === 'context')
  const tagsByDay = new Map<string, string[]>()
  if (ctxMetric) {
    for (const l of logs) {
      if (l.metric_id !== ctxMetric.id || !l.value_text) continue
      const k = dayKey(new Date(l.occurred_at))
      tagsByDay.set(k, [...new Set([...(tagsByDay.get(k) ?? []), ...parseTags(l.value_text)])])
    }
  }

  // Calendar load: hours of timed commitments per day (all-day items ignored)
  const calHours = new Map<string, number>()
  for (const e of events) {
    if (e.all_day || !e.starts_at) continue
    const s = new Date(e.starts_at)
    const en = e.ends_at ? new Date(e.ends_at) : new Date(s.getTime() + 3600000)
    const h = (en.getTime() - s.getTime()) / 3600000
    if (!Number.isFinite(h) || h <= 0 || h > 16) continue
    const k = dayKey(s)
    calHours.set(k, (calHours.get(k) ?? 0) + h)
  }
  const hasCal = calHours.size > 0
  const calLoad = days.map((d) => (hasCal ? calHours.get(d) ?? 0 : null))

  // Tasks completed per day
  const doneByDay = new Map<string, number>()
  for (const t of tasks) {
    if (t.status !== 'done' || !t.completed_at) continue
    const k = dayKey(new Date(t.completed_at))
    doneByDay.set(k, (doneByDay.get(k) ?? 0) + 1)
  }
  const hasTasks = doneByDay.size > 0

  const split = (driver: (number | null)[], outcome: (number | null)[], test: (v: number) => boolean) => {
    const hi: number[] = []
    const lo: number[] = []
    days.forEach((_, i) => {
      const d = driver[i]
      const o = outcome[i]
      if (!fin(d) || !fin(o)) return
      if (test(d)) hi.push(o)
      else lo.push(o)
    })
    if (hi.length < 4 || lo.length < 4) return null
    const mh = avg(hi)!
    const ml = avg(lo)!
    if (!fin(mh) || !fin(ml)) return null
    return { mh, ml, diff: mh - ml, nh: hi.length, nl: lo.length }
  }

  const push = (f: InsightFinding) => findings.push(f)

  // ---- Sleep & recovery (Ring_Days first, manual logs as fallback) ----
  const sleepSplit = (id: string, icon: string, color: string, outcome: (number | null)[], name: string) => {
    const s = split(sleep, outcome, (v) => v >= 7)
    if (!s || Math.abs(s.diff) < 0.45) return
    push({ id, icon, color, n: s.nh + s.nl, headline: `After 7h+ of sleep, ${name} averages ${f1(s.mh)} vs ${f1(s.ml)} after shorter nights.`, detail: `${s.nh + s.nl} days with both sleep and ${name}.` })
  }
  sleepSplit('sleep-mood', 'moon', 'var(--sky)', mood, 'mood')
  sleepSplit('sleep-energy', 'pulse', 'var(--mint)', energy, 'energy')
  sleepSplit('sleep-focus', 'brain', 'var(--violet)', focus, 'focus')

  const recSplit = (id: string, icon: string, color: string, outcome: (number | null)[], name: string) => {
    const s = split(recovery, outcome, (v) => v >= 75)
    if (!s || Math.abs(s.diff) < 0.45) return
    push({ id, icon, color, n: s.nh + s.nl, headline: `On well-recovered days, ${name} averages ${f1(s.mh)} vs ${f1(s.ml)} otherwise.`, detail: `Recovery 75+ on ${s.nh} of ${s.nh + s.nl} days.` })
  }
  recSplit('rec-focus', 'bolt', 'var(--mint)', focus, 'focus')
  recSplit('rec-mood', 'sparkle', 'var(--pink)', mood, 'mood')

  // ---- Sleep regularity: how far last night strayed from the prior week's typical length ----
  const stray = days.map((_, i) => {
    const prev = sleep.slice(Math.max(0, i - 7), i).filter(fin)
    const cur = sleep[i]
    if (prev.length < 4 || !fin(cur)) return null
    const sorted = [...prev].sort((a, b) => a - b)
    return Math.abs(cur - sorted[Math.floor(sorted.length / 2)])
  })
  const regMood = split(stray, mood, (v) => v <= 0.75)
  if (regMood && Math.abs(regMood.diff) >= 0.45) {
    push({ id: 'regular-mood', icon: 'moon', color: 'var(--sky)', n: regMood.nh + regMood.nl, headline: `When sleep stays close to your usual length, mood averages ${f1(regMood.mh)} vs ${f1(regMood.ml)} after irregular nights.`, detail: `Within 45 minutes of your weekly norm on ${regMood.nh} of ${regMood.nh + regMood.nl} days.` })
  }
  const regTempo = split(stray, tempo, (v) => v <= 0.75)
  if (regTempo && regTempo.ml - regTempo.mh >= 0.4) {
    push({ id: 'regular-tempo', icon: 'pulse', color: 'var(--teal)', n: regTempo.nh + regTempo.nl, headline: 'Irregular nights tend to come before quicker, more wired days.', detail: `Pace averages ${f1(regTempo.ml)} vs ${f1(regTempo.mh)} of 5 after steadier nights.` })
  }

  // ---- Tempo ----
  const tempoShort = split(sleep, tempo, (v) => v < 6.5)
  if (tempoShort && tempoShort.diff >= 0.4) {
    push({ id: 'short-tempo', icon: 'bolt', color: 'var(--orange)', n: tempoShort.nh + tempoShort.nl, headline: 'Shorter nights tend to be followed by a faster pace.', detail: `Pace averages ${f1(tempoShort.mh)} of 5 after under 6.5h vs ${f1(tempoShort.ml)} otherwise.` })
  }
  const tempoTension = split(tempo, tension, (v) => v === 3)
  if (tempoTension && tempoTension.diff <= -0.6) {
    push({ id: 'steady-tension', icon: 'heart', color: 'var(--mint)', n: tempoTension.nh + tempoTension.nl, headline: `Steady-paced days carry less tension: ${f1(tempoTension.mh)} vs ${f1(tempoTension.ml)} on slower or faster days.`, detail: `${tempoTension.nh} steady days compared with ${tempoTension.nl} others.` })
  }

  // ---- Calendar load ----
  if (hasCal) {
    const calTension = split(calLoad, tension, (v) => v >= 4)
    if (calTension && Math.abs(calTension.diff) >= 0.6) {
      push({ id: 'cal-tension', icon: 'cal', color: 'var(--sky)', n: calTension.nh + calTension.nl, headline: `On fuller calendar days (4h+), tension averages ${f1(calTension.mh)} vs ${f1(calTension.ml)} on lighter days.`, detail: `${calTension.nh} full days and ${calTension.nl} lighter days.` })
    }
    const calEnergy = split(calLoad, energy, (v) => v >= 4)
    if (calEnergy && Math.abs(calEnergy.diff) >= 0.6) {
      push({ id: 'cal-energy', icon: 'cal', color: 'var(--mint)', n: calEnergy.nh + calEnergy.nl, headline: `Energy averages ${f1(calEnergy.mh)} on full calendar days vs ${f1(calEnergy.ml)} on lighter ones.`, detail: `${calEnergy.nh + calEnergy.nl} days with both a calendar and an energy rating.` })
    }
    // A heavy day followed by next-day mood
    const prevLoad = days.map((_, i) => (i > 0 ? calLoad[i - 1] : null))
    const after = split(prevLoad, mood, (v) => v >= 5)
    if (after && after.diff <= -0.6) {
      push({ id: 'cal-after', icon: 'cal', color: 'var(--peach)', n: after.nh + after.nl, headline: 'The day after a packed calendar tends to feel heavier.', detail: `Mood averages ${f1(after.mh)} after 5h+ days vs ${f1(after.ml)}.` })
    }
  }

  // ---- Tasks ----
  if (hasTasks) {
    const done = days.map((d) => doneByDay.get(d) ?? 0)
    const doneMood = split(done, mood, (v) => v >= 3)
    if (doneMood && Math.abs(doneMood.diff) >= 0.5) {
      push({ id: 'tasks-mood', icon: 'tasks', color: 'var(--gold)', n: doneMood.nh + doneMood.nl, headline: `On days you finish 3+ tasks, mood averages ${f1(doneMood.mh)} vs ${f1(doneMood.ml)}.`, detail: `${doneMood.nh} productive days compared with ${doneMood.nl} others.` })
    }
    const doneFocus = split(focus, done, (v) => v >= 7)
    if (doneFocus && doneFocus.diff >= 1) {
      push({ id: 'focus-tasks', icon: 'brain', color: 'var(--violet)', n: doneFocus.nh + doneFocus.nl, headline: `Focused days finish more: ${f1(doneFocus.mh)} tasks vs ${f1(doneFocus.ml)} on scattered days.`, detail: `Focus 7+ on ${doneFocus.nh} of ${doneFocus.nh + doneFocus.nl} days.` })
    }
  }

  // ---- Context tags (only days where context was noted count as "without") ----
  if (tagsByDay.size) {
    const noted = days.map((d) => tagsByDay.has(d))
    const known = [...new Set([...CONTEXT_TAGS, ...[...tagsByDay.values()].flat()])]
    const outcomes: [string, (number | null)[], number][] = [['mood', mood, 0.6], ['tension', tension, 0.6], ['energy', energy, 0.6], ['focus', focus, 0.6]]
    const tagFindings: InsightFinding[] = []
    for (const tag of known) {
      const has = days.map((d, i) => (noted[i] ? ((tagsByDay.get(d) ?? []).includes(tag) ? 1 : 0) : null))
      let best: { name: string; s: NonNullable<ReturnType<typeof split>> } | null = null
      for (const [name, series, min] of outcomes) {
        const s = split(has, series, (v) => v === 1)
        if (s && Math.abs(s.diff) >= min && (!best || Math.abs(s.diff) > Math.abs(best.s.diff))) best = { name, s }
      }
      if (best) {
        const { name, s } = best
        const word = s.diff > 0 ? 'higher' : 'lower'
        tagFindings.push({
          id: `tag-${tag.toLowerCase().replace(/[^a-z0-9]+/g, '-')}`,
          icon: 'sparkle',
          color: 'var(--gold)',
          n: s.nh + s.nl,
          headline: `${tag} days: ${name} runs ${word}, ${f1(s.mh)} vs ${f1(s.ml)}.`,
          detail: `${s.nh} days with ${tag.toLowerCase()} compared with ${s.nl} without.`,
        })
      }
    }
    tagFindings.sort((a, b) => b.n - a.n).slice(0, 4).forEach(push)
  }

  // ---- Habit drivers (still tracked in #/habits) ----
  const compareHabit = (id: string, icon: string, color: string, habit: (number | null)[], outcome: (number | null)[], verb: string, name: string) => {
    const on: number[] = []
    const off: number[] = []
    days.forEach((_, i) => {
      const o = outcome[i]
      if (!fin(o)) return
      const h = habit[i]
      if (fin(h) && h > 0) on.push(o)
      else off.push(o)
    })
    if (on.length < 4 || off.length < 4) return
    const mo = avg(on)!
    const mf = avg(off)!
    if (!fin(mo) || !fin(mf) || Math.abs(mo - mf) < 0.4) return
    push({ id, icon, color, n: on.length + off.length, headline: `On ${verb} days, ${name} averages ${f1(mo)} vs ${f1(mf)} without.`, detail: `${on.length} days with it compared with ${off.length} without.` })
  }
  compareHabit('ex-mood', 'heart', 'var(--mint)', exercise, mood, 'workout', 'mood')
  compareHabit('ex-energy', 'flame', 'var(--orange)', exercise, energy, 'workout', 'energy')
  compareHabit('med-anx', 'brain', 'var(--lilac)', meditation, tension, 'meditation', 'tension')
  compareHabit('study-focus', 'school', 'var(--lilac)', study, focus, 'study', 'focus')

  // ---- Standalone Habits (#/habits) ----
  const activeBuild = habits.filter((h) => h.status === 'active' && h.mode === 'build')
  if (activeBuild.length && habitLogs.length) {
    const buildIds = new Set(activeBuild.map((h) => h.id))
    const doneByDay = new Set(habitLogs.filter((l) => l.status === 'done' && buildIds.has(l.habit_id)).map((l) => l.day))
    const anyHabitSeries = days.map((d) => (doneByDay.has(d) ? 1 : 0))
    compareHabit('habits-mood', 'flame', 'var(--gold)', anyHabitSeries, mood, 'habit', 'mood')
  }

  // ---- HRV ----
  const hrvMood = pearsonR(hrv, mood)
  if (hrvMood.r != null && hrvMood.n >= 10 && Math.abs(hrvMood.r) >= 0.35) {
    push({
      id: 'hrv-mood',
      icon: 'pulse',
      color: 'var(--sky)',
      n: hrvMood.n,
      headline: hrvMood.r > 0 ? 'Higher-HRV nights tend to come before brighter days.' : 'Brighter days have tended to follow lower-HRV nights.',
      detail: `A ${Math.abs(hrvMood.r) >= 0.5 ? 'clear' : 'moderate'} link across ${hrvMood.n} paired nights.`,
    })
  }

  return findings
}
