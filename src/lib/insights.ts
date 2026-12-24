import { dailySeries } from './metrics'
import type { Log, Metric } from './types'
import type { RingDay } from '../views/Ring'

export type InsightFinding = {
  id: string
  icon: string
  color: string
  headline: string
  detail: string
  n: number
}

const avg = (xs: number[]) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : null)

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

/**
 * Cross-metric insights linking Ring sleep/recovery/HRV and daily habits
 * (exercise, meditation, study) against Mood, Focus, Energy, and Anxiety.
 * Requires strict minimum bucket sizes (n >= 4 per group) to avoid noise.
 */
export function computeInsights({
  metrics,
  logs,
  ringDays,
  days,
}: {
  metrics: Metric[]
  logs: Log[]
  ringDays: RingDay[]
  days: string[]
}): InsightFinding[] {
  const findings: InsightFinding[] = []
  const byDayRing = new Map(ringDays.map((r) => [r.day, r.vals]))

  const metricSeries = (key: string) => {
    const m = metrics.find((x) => x.key === key)
    return m ? dailySeries(m, logs, days) : days.map(() => null)
  }

  const sleep = days.map((d, i) => byDayRing.get(d)?.sleep_hours ?? metricSeries('sleep_hours')[i] ?? null)
  const recovery = days.map((d) => byDayRing.get(d)?.recovery_index ?? null)
  const hrv = days.map((d, i) => byDayRing.get(d)?.hrv ?? metricSeries('hrv')[i] ?? null)

  const mood = metricSeries('mood')
  const focus = metricSeries('focus')
  const energy = metricSeries('energy')
  const anxiety = metricSeries('anxiety')
  const exercise = metricSeries('exercise')
  const meditation = metricSeries('meditation')
  const study = metricSeries('study')

  const compareSplit = (
    id: string,
    icon: string,
    color: string,
    driver: (number | null)[],
    outcome: (number | null)[],
    test: (v: number) => boolean,
    labelHi: string,
    labelLo: string,
    outName: string,
    unit = '/10',
  ) => {
    const hi: number[] = []
    const lo: number[] = []
    days.forEach((_, i) => {
      const d = driver[i]
      const o = outcome[i]
      if (d == null || o == null || !Number.isFinite(d) || !Number.isFinite(o)) return
      if (test(d)) hi.push(o)
      else lo.push(o)
    })
    if (hi.length < 4 || lo.length < 4) return
    const mh = avg(hi)!
    const ml = avg(lo)!
    const diff = mh - ml
    if (!Number.isFinite(mh) || !Number.isFinite(ml) || !Number.isFinite(diff) || Math.abs(diff) < 0.45) return
    findings.push({
      id,
      icon,
      color,
      n: hi.length + lo.length,
      headline: `${labelHi}: ${outName} averages ${mh.toFixed(1)}${unit} vs ${ml.toFixed(1)}${unit} (${labelLo})`,
      detail: `${diff > 0 ? '+' : ''}${diff.toFixed(1)} difference across ${hi.length + lo.length} tracked days.`,
    })
  }

  compareSplit('sleep-mood', 'moon', 'var(--sky)', sleep, mood, (v) => v >= 7, 'After 7h+ sleep', 'after shorter nights', 'mood')
  compareSplit('sleep-energy', 'pulse', 'var(--mint)', sleep, energy, (v) => v >= 7, 'After 7h+ sleep', 'after <7h sleep', 'energy')
  compareSplit('sleep-focus', 'brain', 'var(--violet)', sleep, focus, (v) => v >= 7, 'After 7h+ sleep', 'after <7h sleep', 'focus')
  compareSplit('rec-focus', 'bolt', 'var(--mint)', recovery, focus, (v) => v >= 75, 'High recovery (75+)', 'lower recovery', 'focus')
  compareSplit('rec-mood', 'sparkle', 'var(--pink)', recovery, mood, (v) => v >= 75, 'High recovery (75+)', 'lower recovery', 'mood')

  // Active vs non-active days for habit drivers
  const compareHabit = (
    id: string,
    icon: string,
    color: string,
    habit: (number | null)[],
    outcome: (number | null)[],
    habitVerb: string,
    restVerb: string,
    outName: string,
  ) => {
    const on: number[] = []
    const off: number[] = []
    days.forEach((_, i) => {
      const o = outcome[i]
      if (o == null || !Number.isFinite(o)) return
      const h = habit[i]
      if (h != null && Number.isFinite(h) && h > 0) on.push(o)
      else off.push(o)
    })
    if (on.length < 4 || off.length < 4) return
    const mo = avg(on)!
    const mf = avg(off)!
    if (!Number.isFinite(mo) || !Number.isFinite(mf) || Math.abs(mo - mf) < 0.4) return
    findings.push({
      id,
      icon,
      color,
      n: on.length + off.length,
      headline: `On ${habitVerb} days, ${outName} averages ${mo.toFixed(1)}/10 vs ${mf.toFixed(1)} ${restVerb}`,
      detail: `${on.length} active days compared with ${off.length} other days.`,
    })
  }

  compareHabit('ex-mood', 'heart', 'var(--mint)', exercise, mood, 'workout', 'without', 'mood')
  compareHabit('ex-energy', 'flame', 'var(--orange)', exercise, energy, 'workout', 'without', 'energy')
  compareHabit('med-anx', 'brain', 'var(--lilac)', meditation, anxiety, 'meditation', 'without meditation', 'stress')
  compareHabit('study-focus', 'school', 'var(--lilac)', study, focus, 'logged study', 'without study', 'focus')

  // HRV correlation fallback if strong signal exists
  const hrvMood = pearsonR(hrv, mood)
  if (hrvMood.r != null && hrvMood.n >= 10 && Math.abs(hrvMood.r) >= 0.35) {
    findings.push({
      id: 'hrv-mood',
      icon: 'pulse',
      color: 'var(--sky)',
      n: hrvMood.n,
      headline: hrvMood.r > 0 ? 'Higher HRV nights track with noticeably better mood' : 'Lower mood days coincided with elevated HRV recovery',
      detail: `Pearson r = ${hrvMood.r.toFixed(2)} across ${hrvMood.n} paired nights.`,
    })
  }

  return findings
}
