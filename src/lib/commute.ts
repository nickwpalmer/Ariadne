import { calRole, type Prefs } from './prefs'
import { fmtTime } from './dates'
import type { CalEvent, CommuteBundle, CommuteLeg } from './types'

export type CommuteAlert = {
  event: CalEvent
  role: 'classes' | 'work' | 'other'
  leg: CommuteLeg
  leaveAtIso: string
  leaveLabel: string
  minsUntilLeave: number
  isSnowOrIce: boolean
  mapsHref: string
}

/**
 * Finds the next fixed commitment that requires leaving home (within the next 10 hours)
 * and pairs it with weather- and traffic-adjusted travel timing.
 */
export function nextCommuteAlert(
  events: CalEvent[],
  commute: CommuteBundle | null,
  prefs: Prefs,
  now = new Date(),
): CommuteAlert | null {
  const horizonMs = 10 * 3600e3
  const nowMs = now.getTime()

  const nextEv = events
    .filter((e) => !e.all_day)
    .map((e) => ({ e, ms: new Date(e.starts_at).getTime(), role: calRole(prefs, e.calendar_name) }))
    .filter(({ e, ms, role }) => {
      if (role === 'assignments') return false
      if (ms < nowMs - 15 * 60e3 || ms - nowMs > horizonMs) return false
      return role === 'classes' || role === 'work' || Boolean(e.location)
    })
    .sort((a, b) => a.ms - b.ms)[0]

  if (!nextEv) return null

  const { e, ms, role } = nextEv
  const legKind = role === 'classes' ? 'classes' : role === 'work' ? 'work' : 'other'
  const fallbackSchool: CommuteLeg = {
    destination: prefs.commute.schoolAddr || 'Wayne State University, Detroit, MI 48202',
    base_min: prefs.commute.school || 45,
    weather_extra_min: 0,
    buffer_min: prefs.commute.bufferMin ?? 8,
    total_min: (prefs.commute.school || 45) + (prefs.commute.bufferMin ?? 8),
    reason: 'clear roads',
    source: 'setting',
    distance_mi: null,
  }
  const fallbackWork: CommuteLeg = {
    destination: prefs.commute.workAddr || 'Prime IV Hydration & Wellness, Shelby Township, MI',
    base_min: prefs.commute.work || 40,
    weather_extra_min: 0,
    buffer_min: Math.min(5, prefs.commute.bufferMin ?? 5),
    total_min: (prefs.commute.work || 40) + Math.min(5, prefs.commute.bufferMin ?? 5),
    reason: 'clear roads',
    source: 'setting',
    distance_mi: null,
  }

  let leg: CommuteLeg
  if (legKind === 'classes') leg = commute?.school ?? fallbackSchool
  else if (legKind === 'work') leg = commute?.work ?? fallbackWork
  else {
    const extra = commute?.school?.weather_extra_min ? Math.min(12, commute.school.weather_extra_min) : 0
    leg = {
      destination: e.location || '',
      base_min: 20,
      weather_extra_min: extra,
      buffer_min: 5,
      total_min: 25 + extra,
      reason: commute?.school?.reason || 'clear roads',
      source: 'setting',
      distance_mi: null,
    }
  }

  if (leg.total_min <= 0) return null
  const leaveMs = ms - leg.total_min * 60e3
  const minsUntilLeave = Math.round((leaveMs - nowMs) / 60e3)
  const leaveAtIso = new Date(leaveMs).toISOString()
  const destQuery = encodeURIComponent(e.location || leg.destination || e.title)
  const originQuery = prefs.commute.home ? `&origin=${encodeURIComponent(prefs.commute.home)}` : ''

  return {
    event: e,
    role: legKind,
    leg,
    leaveAtIso,
    leaveLabel: fmtTime(leaveAtIso),
    minsUntilLeave,
    isSnowOrIce: /snow|freez|ice|storm/i.test(leg.reason),
    mapsHref: `https://www.google.com/maps/dir/?api=1${originQuery}&destination=${destQuery}&travelmode=driving`,
  }
}

export function commuteMinutesFor(role: 'classes' | 'work', commute: CommuteBundle | null, prefs: Prefs): number {
  if (role === 'classes') return commute?.school?.total_min ?? prefs.commute.school ?? 45
  return commute?.work?.total_min ?? prefs.commute.work ?? 40
}
