import { dayKey, detroitHHMM, fromKey } from '../../lib/dates'
import type { CalEvent } from '../../lib/types'
import { isUpcomingStatus, norm, parseMeta, type Course } from './types'

const weekdays = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat']
const validTime = /^(?:[01]\d|2[0-3]):[0-5]\d$/

type Meeting = { course: Course; day: string; start: string; room?: string; type?: string; ongoing: boolean }

// Compare wall times in the campus time zone, including when browsing from elsewhere.
export function nextMeeting(courses: Course[], events: CalEvent[], now: Date) {
  const today = dayKey(now)
  const time = detroitHHMM(now)
  const candidates: Meeting[] = []
  for (const course of courses) {
    if (course.status === 'done' || (course.ends_on && course.ends_on < today)) continue
    const meta = parseMeta(course.meta)
    const first = course.starts_on && course.starts_on > today ? course.starts_on : today
    const matches = events.filter(e => e.calendar_name === 'Classes' && !e.all_day &&
      (e.title.match(/\b[a-z]{2,6}[ -]?\d{3,4}\b/gi)?.some(code => norm(code) === norm(course.code)) ||
       (course.name && norm(e.title) === norm(course.name))))
    const dated = new Set<string>()
    for (const event of matches) {
      const date = new Date(event.starts_at)
      if (!Number.isFinite(+date)) continue
      const day = dayKey(date)
      if (day < first || (course.ends_on && day > course.ends_on)) continue
      const start = detroitHHMM(date)
      dated.add(day + start)
      if (Date.parse(event.ends_at || event.starts_at) <= +now) continue
      const session = meta.sessions?.find(s => s.start === start && s.day?.toLowerCase().startsWith(weekdays[dateIndex(day)]))
      candidates.push({ course, day, start, ongoing: date <= now, type: session?.type,
        room: event.location || session?.room || meta.room || meta.building })
    }
    if (!course.starts_on && isUpcomingStatus(course.status)) continue
    for (const s of meta.sessions ?? []) {
      const weekday = weekdays.indexOf(s.day?.trim().slice(0, 3).toLowerCase())
      if (weekday < 0 || !validTime.test(s.start)) continue
      let offset = (weekday - dateIndex(first) + 7) % 7
      const ongoing = !offset && first === today && s.start <= time && validTime.test(s.end) && s.end > time
      if (!offset && first === today && s.start < time && !ongoing) offset += 7
      const day = dayKey(new Date(+fromKey(first) + offset * 86400000))
      if ((course.ends_on && day > course.ends_on) || dated.has(day + s.start)) continue
      candidates.push({ course, day, start: s.start, type: s.type, ongoing,
        room: s.room || meta.room || meta.building || course.meets?.split('·')[1]?.trim() })
    }
  }
  return candidates.sort((a, b) => a.day.localeCompare(b.day) || a.start.localeCompare(b.start))[0]
}

function dateIndex(day: string) {
  return fromKey(day).getUTCDay()
}
