import type { RingDay } from '../views/Ring'
import { daysBetween, fmtShort, today } from './dates'

export type ReadinessLevel = 'high' | 'steady' | 'low'

export type ReadinessAssessment = {
  latestDay: string
  daysOld: number
  recovery: number | null
  sleepHours: number | null
  hrv: number | null
  rhr: number | null
  deepRemH: number | null
  level: ReadinessLevel
  badge: string
  headline: string
  actionTip: string
  pills: { label: string; value: string; delta: string | null; tone: 'mint' | 'sky' | 'gold' | 'coral' | 'neutral' }[]
}

const mean = (xs: (number | undefined | null)[]): number | null => {
  const nums = xs.filter((x): x is number => typeof x === 'number' && Number.isFinite(x))
  return nums.length ? nums.reduce((a, b) => a + b, 0) / nums.length : null
}

export const fmtHM = (h: number | null | undefined) => {
  if (h == null) return '–'
  const m = Math.round(h * 60)
  return `${Math.floor(m / 60)}h ${m % 60}m`
}

/**
 * Turns Ultrahuman Ring vitals into concrete physiological context relative to Nick's
 * 14-day rolling personal baseline — zero generic scores without actionable meaning.
 */
export function assessReadiness(rows: RingDay[]): ReadinessAssessment | null {
  const nights = [...rows]
    .filter((r) => r.vals.sleep_hours != null || r.vals.recovery_index != null)
    .sort((a, b) => b.day.localeCompare(a.day))

  if (!nights.length) return null
  const latest = nights[0]!
  const v = latest.vals
  const prior = nights.slice(1, 15)

  const baseSleep = mean(prior.map((r) => r.vals.sleep_hours))
  const baseHrv = mean(prior.map((r) => r.vals.hrv))
  const baseRhr = mean(prior.map((r) => r.vals.resting_hr))

  const sleep = v.sleep_hours ?? null
  const rec = v.recovery_index != null ? Math.round(v.recovery_index) : null
  const hrv = v.hrv != null ? Math.round(v.hrv) : null
  const rhr = v.resting_hr != null ? Math.round(v.resting_hr) : null
  const deepRem = v.deep_h != null && v.rem_h != null ? +(v.deep_h + v.rem_h).toFixed(2) : null

  const sleepDiffMin = sleep != null && baseSleep != null ? Math.round((sleep - baseSleep) * 60) : null
  const hrvDiffPct = hrv != null && baseHrv ? Math.round(((hrv - baseHrv) / baseHrv) * 100) : null
  const rhrDiff = rhr != null && baseRhr != null ? Math.round(rhr - baseRhr) : null

  let level: ReadinessLevel = 'steady'
  let badge = 'Steady baseline'
  let headline = 'Normal baseline — pace hard work in steady chunks'
  let actionTip = 'Stick to planned priorities and wrap heavy problem sets before late evening.'

  const lowSignals =
    (rec != null && rec < 58) ||
    (sleepDiffMin != null && sleepDiffMin <= -60) ||
    (hrvDiffPct != null && hrvDiffPct <= -14) ||
    (rhrDiff != null && rhrDiff >= 4)

  const highSignals =
    ((rec != null && rec >= 78) || (hrvDiffPct != null && hrvDiffPct >= 6)) &&
    (sleep == null || sleep >= 7) &&
    !lowSignals

  if (lowSignals) {
    level = 'low'
    badge = 'Recovery debt'
    const drivers = [
      sleepDiffMin != null && sleepDiffMin <= -45 ? `${Math.abs(sleepDiffMin)}m short of your sleep avg` : '',
      hrvDiffPct != null && hrvDiffPct <= -10 ? `HRV ${Math.abs(hrvDiffPct)}% below baseline` : '',
      rhrDiff != null && rhrDiff >= 3 ? `RHR +${rhrDiff} bpm higher` : '',
    ].filter(Boolean)
    headline = drivers.length ? drivers[0]! : 'Below baseline readiness today'
    actionTip = 'Knock out essentials early, lean on quick <=15m wins, and protect an earlier bedtime tonight.'
  } else if (highSignals) {
    level = 'high'
    badge = 'Prime capacity'
    headline = rec != null ? `${rec}/100 recovery · HRV and sleep above your 14d baseline` : 'Sleep and HRV ahead of your 14d baseline'
    actionTip = 'Best window today for demanding math/engineering practice sets or intense training.'
  } else if (sleep != null && baseSleep != null) {
    headline = `${fmtHM(sleep)} slept · right around your ${fmtHM(baseSleep)} 14d baseline`
  }

  const sleepDelta =
    sleepDiffMin != null
      ? Math.abs(sleepDiffMin) < 8
        ? 'on avg'
        : `${sleepDiffMin > 0 ? '+' : '-'}${Math.abs(sleepDiffMin)}m`
      : null
  const hrvDelta = hrvDiffPct != null ? (Math.abs(hrvDiffPct) < 3 ? 'on avg' : `${hrvDiffPct > 0 ? '+' : ''}${hrvDiffPct}%`) : null
  const rhrDelta = rhrDiff != null ? (rhrDiff === 0 ? 'on avg' : `${rhrDiff > 0 ? '+' : ''}${rhrDiff} bpm`) : null

  const pills: ReadinessAssessment['pills'] = [
    {
      label: 'Sleep',
      value: fmtHM(sleep),
      delta: sleepDelta,
      tone: sleep == null ? 'neutral' : sleep >= 7.2 ? 'mint' : sleep >= 6.2 ? 'sky' : 'coral',
    },
    {
      label: 'HRV',
      value: hrv != null ? `${hrv} ms` : '–',
      delta: hrvDelta,
      tone: hrvDiffPct == null ? 'neutral' : hrvDiffPct >= 0 ? 'mint' : hrvDiffPct <= -12 ? 'coral' : 'sky',
    },
    {
      label: 'Resting HR',
      value: rhr != null ? `${rhr} bpm` : '–',
      delta: rhrDelta,
      tone: rhrDiff == null ? 'neutral' : rhrDiff <= 1 ? 'mint' : rhrDiff >= 4 ? 'coral' : 'gold',
    },
  ]

  const daysOld = daysBetween(latest.day, today())
  if (daysOld > 1) {
    headline = `Latest ring night is ${fmtShort(latest.day)} (${daysOld}d old)`
    actionTip = 'Open the Ultrahuman app on your phone so your ring uploads recent nights, then tap Sync.'
  }

  return {
    latestDay: latest.day,
    daysOld,
    recovery: rec,
    sleepHours: sleep,
    hrv,
    rhr,
    deepRemH: deepRem,
    level,
    badge,
    headline,
    actionTip,
    pills,
  }
}
