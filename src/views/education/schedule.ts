/**
 * One answer to "when and where is class next", shared by the dashboard and the class page.
 *
 * Rules that keep it honest:
 *  - A timed event on the `Classes` calendar is confirmed: its time and room win.
 *  - The weekly timetable is the fallback, labelled "scheduled" (`confirmed: false`).
 *  - A missing event is never read as a cancellation. Only an explicit record removes a
 *    meeting: an all-day "No class" / break entry, or a title saying it is cancelled.
 *  - All days and wall times are America/Detroit.
 */
import { addDays, dayKey, detroitHHMM, fromKey } from '../../lib/dates'
import type { CalEvent, CourseMeta } from '../../lib/types'
import { isUpcomingStatus, norm, parseMeta, selectDefaultTerm, sortTermNames, termRank, type Course } from './types'

/** One weekly meeting (day 0 = Sunday). Times are 24-hour "HH:MM". */
export type Pattern = { dow: number; start: string; end: string; type?: string; room?: string }

export type Meeting = {
  course: Course
  day: string
  start: string
  end?: string
  type?: string
  room?: string
  ongoing: boolean
  /** True when it comes from the `Classes` calendar, false for the weekly timetable. */
  confirmed: boolean
}

const DOW: Record<string, number> = { sun: 0, mon: 1, tue: 2, wed: 3, thu: 4, fri: 5, sat: 6 }
const hhmm = (h: number, m: number) => `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`
const validTime = /^(?:[01]\d|2[0-3]):[0-5]\d$/
const LOOK_AHEAD_DAYS = 200

/** "Tue/Thu 4:30-6:10 PM · Hall 201" → patterns. Returns [] when it can't be read with confidence. */
export function parseMeets(meets: string | null | undefined): Pattern[] {
  if (!meets) return []
  const [head, ...rest] = meets.split('·')
  const room = rest.join('·').trim() || undefined
  const days = [...head!.matchAll(/\b(mon|tue|wed|thu|fri|sat|sun)[a-z]*/gi)].map((m) => DOW[m[1]!.toLowerCase()]!)
  const t = head!.match(/(\d{1,2})(?::(\d{2}))?\s*(am|pm)?\s*(?:-|–|—|to)\s*(\d{1,2})(?::(\d{2}))?\s*(am|pm)?/i)
  if (!days.length || !t) return []
  const sh = Number(t[1])
  const eh = Number(t[4])
  const ap2 = t[6]?.toLowerCase()
  const ap1 = t[3]?.toLowerCase() ?? ap2
  const to24 = (h: number, ap?: string) => (ap === 'pm' ? (h % 12) + 12 : ap === 'am' ? h % 12 : h)
  let s = to24(sh, ap1)
  const e = to24(eh, ap2)
  // "11-1 PM": the start inherits PM, which would land after the end — fall back to AM.
  if (!t[3] && ap2 === 'pm' && s > e) s -= 12
  return [...new Set(days)].map((dow) => ({ dow, start: hhmm(s, Number(t[2] ?? 0)), end: hhmm(e, Number(t[5] ?? 0)), room }))
}

/** Structured sessions when present, otherwise whatever the free-text `meets` clearly says. */
export function patternsFor(meta: CourseMeta, meets: string | null | undefined): Pattern[] {
  const sessions = (Array.isArray(meta.sessions) ? meta.sessions : [])
    .map((s) => ({
      dow: DOW[(s.day ?? '').trim().slice(0, 3).toLowerCase()] as number | undefined,
      start: (s.start ?? '').padStart(5, '0'),
      end: (s.end ?? '').padStart(5, '0'),
      type: s.type,
      room: s.room,
    }))
    .filter((p) => p.dow != null && validTime.test(p.start))
    .map((p): Pattern => ({ ...p, dow: p.dow! }))
  return sessions.length ? sessions : parseMeets(meets)
}

const CODE_IN_TITLE = /\b[a-z]{2,6}[ -]?\d{3,4}\b/gi
const CANCELLED = /\b(cancell?ed|no class(es)?)\b/i
// Help on offer is not a class meeting.
const NOT_A_CLASS = /\b(office hours?|tutoring|help (room|session)|study (group|session))\b/i
// A review or exam may replace a class, but only one it actually overlaps.
const ONE_OFF = /\b(review|exam|midterm|quiz|final)\b/i
const NO_CLASS_DAY = /\b(cancell?ed|no class(es)?|(spring|winter|fall|thanksgiving|study) break|holiday|recess)\b/i

// A closure that names no course: "Spring break", "No classes - holiday".
const GENERAL_BREAK = /^[\s\W]*((no class(es)?|classes cancell?ed)\b|((spring|winter|fall|thanksgiving|study) break|holiday|recess)\b)/i
const codesIn = (title: string) => (title.match(CODE_IN_TITLE) ?? []).map(norm)

// Words a calendar title may add around a course name. Anything else ("II") makes it another course.
const TITLE_EXTRAS = /\b(lecture|lab|discussion|recitation|seminar|cancell?ed|no class(es)?)\b/gi

function isAbout(title: string, course: Course): boolean {
  const codes = codesIn(title)
  if (codes.length) return codes.includes(norm(course.code))
  return !!course.name && norm(title.replace(TITLE_EXTRAS, '')) === norm(course.name)
}

/** All-day `Classes` entries that explicitly call off meetings. The end date is exclusive. */
function breaksFor(course: Course, events: CalEvent[]) {
  return events
    .filter((e) => e.calendar_name === 'Classes' && e.all_day && NO_CLASS_DAY.test(e.title))
    .filter((e) => GENERAL_BREAK.test(e.title) || isAbout(e.title, course))
    .map((e) => {
      const from = e.starts_at.slice(0, 10)
      const to = (e.ends_at ?? '').slice(0, 10)
      return { from, to: to > from ? to : dayKey(addDays(fromKey(from), 1)) }
    })
}

type Dated = { day: string; start: string; end?: string; room?: string; startsAt: number; endsAt: number; cancelled: boolean; oneOff: boolean }

function datedFor(course: Course, events: CalEvent[]): Dated[] {
  const out: Dated[] = []
  for (const e of events) {
    if (e.calendar_name !== 'Classes' || e.all_day || NOT_A_CLASS.test(e.title) || !isAbout(e.title, course)) continue
    const start = new Date(e.starts_at)
    if (!Number.isFinite(+start)) continue
    const end = new Date(e.ends_at ?? '')
    const hasEnd = Number.isFinite(+end) && +end > +start
    out.push({
      day: dayKey(start),
      start: detroitHHMM(start),
      end: hasEnd ? detroitHHMM(end) : undefined,
      room: e.location || undefined,
      startsAt: +start,
      endsAt: hasEnd ? +end : +start,
      cancelled: CANCELLED.test(e.title),
      oneOff: ONE_OFF.test(e.title),
    })
  }
  return out
}

/** Which timetable slot an event stands in for: same start, then overlap, then the only slot that day. */
function claim(e: Dated, slots: Pattern[], taken: Set<Pattern>): Pattern | undefined {
  const free = slots.filter((s) => !taken.has(s))
  return (
    free.find((s) => s.start === e.start) ??
    free.find((s) => e.end && e.start < s.end && s.start < e.end) ??
    (slots.length === 1 && !e.oneOff ? free[0] : undefined)
  )
}

/** The soonest meeting of one course that has not ended. */
function nextFor(course: Course, events: CalEvent[], now: Date): Meeting | undefined {
  if (course.status === 'done' || course.status === 'dropped') return
  const today = dayKey(now)
  const time = detroitHHMM(now)
  if (course.ends_on && course.ends_on < today) return
  const meta = parseMeta(course.meta)
  const fallbackRoom = meta.room || meta.building || course.meets?.split('·')[1]?.trim() || undefined
  const first = course.starts_on && course.starts_on > today ? course.starts_on : today
  const inTerm = (day: string) => day >= first && (!course.ends_on || day <= course.ends_on)
  const dated = datedFor(course, events).filter((e) => inTerm(e.day))
  const breaks = breaksFor(course, events)
  // Without a start date, an upcoming course's timetable can't be placed on the calendar.
  const patterns = !course.starts_on && isUpcomingStatus(course.status) ? [] : patternsFor(meta, course.meets)

  for (let i = 0; i < LOOK_AHEAD_DAYS; i++) {
    const day = dayKey(addDays(fromKey(first), i))
    if (course.ends_on && day > course.ends_on) return
    const dow = fromKey(day).getUTCDay()
    const slots = patterns.filter((p) => p.dow === dow)
    const taken = new Set<Pattern>()
    const found: Meeting[] = []
    // Exact start times claim their slot before looser matches can.
    const onDay = dated.filter((e) => e.day === day)
      .sort((a, b) => Number(slots.some((s) => s.start === b.start)) - Number(slots.some((s) => s.start === a.start)))
    for (const e of onDay) {
      const slot = claim(e, slots, taken)
      if (slot) taken.add(slot)
      if (e.cancelled || e.endsAt <= +now) continue
      found.push({
        course, day, start: e.start, end: e.end, type: slot?.type, confirmed: true,
        room: e.room || slot?.room || fallbackRoom, ongoing: e.startsAt <= +now,
      })
    }
    if (!breaks.some((b) => day >= b.from && day < b.to)) {
      for (const s of slots) {
        if (taken.has(s)) continue
        const hasEnd = validTime.test(s.end) && s.end > s.start
        if (day === today && (hasEnd ? s.end <= time : s.start < time)) continue
        found.push({
          course, day, start: s.start, end: hasEnd ? s.end : undefined, type: s.type, confirmed: false,
          room: s.room || fallbackRoom, ongoing: day === today && s.start <= time,
        })
      }
    }
    if (found.length) return found.sort((a, b) => a.start.localeCompare(b.start))[0]
  }
  // Nothing from the timetable, but the calendar may list something further out.
  const later = dated.filter((e) => !e.cancelled && e.endsAt > +now).sort((a, b) => a.startsAt - b.startsAt)[0]
  if (later) {
    return { course, day: later.day, start: later.start, end: later.end, confirmed: true, room: later.room || fallbackRoom, ongoing: later.startsAt <= +now }
  }
}

/** The soonest meeting across these courses. One in session beats one still to come. */
export function nextMeeting(courses: Course[], events: CalEvent[], now: Date = new Date()): Meeting | undefined {
  return courses
    .flatMap((c) => nextFor(c, events, now) ?? [])
    .sort((a, b) => a.day.localeCompare(b.day) || a.start.localeCompare(b.start) || Number(b.confirmed) - Number(a.confirmed))[0]
}

const isOver = (c: Course, today: string) => c.status === 'done' || (!!c.ends_on && c.ends_on < today)

/** Which term to show. A hand-picked term wins; a finished saved preference does not stick. */
export function activeTermName(courses: Course[], configured: string | null, picked: string | null, today: string): string {
  const live = courses.filter((c) => c.status !== 'dropped')
  if (picked && sortTermNames(live, configured).includes(picked)) return picked
  const current = live.filter((c) => !isOver(c, today))
  const underway = current.filter((c) => c.starts_on && c.starts_on <= today)
  return selectDefaultTerm(underway.length ? underway : current.length ? current : live, configured, today)
}

/** Offerings of one course code: the live one first, then upcoming, then finished (newest first). */
export function offeringsFor(courses: Course[], code: string, today: string): Course[] {
  const rank = (c: Course) => (isOver(c, today) || c.status === 'dropped' ? 2 : c.status === 'current' ? 0 : 1)
  return courses
    .filter((c) => norm(c.code) === norm(code))
    .sort((a, b) => rank(a) - rank(b) || termRank(b.term).localeCompare(termRank(a.term)))
}
