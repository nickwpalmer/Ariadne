/**
 * A local answer to "what should I start, and why?" for a short gap.
 * It only repeats what the records say: no invented estimates, and a gap before class is
 * stated only when a meeting is known.
 */
import type { Task } from './types'
import { dayKey, detroitHHMM, fmtDay, fromKey } from './dates'
import { oneHref, ordered, windowSteps } from './guidance'
import type { Goal } from './types'
import { codeRe, norm, workForCourse, type WorkItem } from '../views/education/work'
import type { Meeting } from '../views/education/schedule'
import { codeSlug, fmtSessionTime } from '../views/education/types'

export function isStudyQuestion(q: string): boolean {
  return /\bwhat\b.*\b(start|study|work on|tackle|do)\b.*\bwhy\b|\b(before|until) (my )?(next )?(class|lecture|lab)\b.*\b(start|study|work|do)\b|\b(start|study|work|do)\b.*\b(before|until) (my )?(next )?(class|lecture|lab)\b|\bwhat should i (start|study)\b/i.test(q)
}

/** The time the question says it has, in minutes; 0 when it says none. */
function askedMinutes(q: string): number {
  if (/\bhalf an hour\b/i.test(q)) return 30
  const hours = q.match(/(\d+(?:\.\d+)?)\s*(?:hours?\b|hrs?\b|h\b)/i)?.[1] ?? (/\ban hour\b/i.test(q) ? '1' : '0')
  const minutes = q.match(/(\d+)\s*(?:min|m\b)/i)?.[1] ?? '0'
  return Math.round(Number(hours) * 60) + Number(minutes)
}

/** Whole minutes from now until a meeting that starts later today, else null. */
function minutesUntil(meeting: Meeting | undefined, now: Date): number | null {
  if (!meeting || meeting.ongoing || meeting.day !== dayKey(now)) return null
  const at = (t: string) => Number(t.slice(0, 2)) * 60 + Number(t.slice(3))
  // Never 0, which the caller reads as "no limit".
  return Math.max(1, at(meeting.start) - at(detroitHHMM(now)))
}

function dueReason(item: WorkItem): string {
  if (item.bucket === 'overdue') return `It was due ${fmtDay(item.day!)} and isn't marked done.`
  if (item.bucket === 'today') return 'It is due today.'
  if (item.day) return `It is the nearest deadline that fits: ${fmtDay(item.day)}.`
  return 'It has no due date.'
}

export function studyAdvice(
  q: string,
  input: { work: WorkItem[]; courseCodes: string[]; complete: boolean; tasks: Task[]; goals: Goal[]; meeting?: Meeting; now?: Date },
) {
  const now = input.now ?? new Date()
  const asked = askedMinutes(q)
  const gap = minutesUntil(input.meeting, now)
  const minutes = gap != null && (!asked || gap < asked) ? gap : asked
  const lines: string[] = []

  // Use the same code boundaries and tag matching as the class page. A course
  // with no assignments still counts, so match the catalog before filtering work.
  const named = new Map<string, string>()
  for (const code of input.courseCodes) {
    if (codeRe(code)?.test(q)) named.set(norm(code), code)
  }
  const requested = named.size === 1 ? named.values().next().value : undefined
  const work = requested ? workForCourse(input.work, { code: requested }) : input.work
  const open = work
    .filter((i) => i.status === 'open' && i.completable && i.kind === 'assignment' && i.bucket !== 'past')
    .filter((i) => !i.task || i.task.status === 'open' || i.task.status === 'doing')
    .sort((a, b) => Number(b.bucket === 'overdue') - Number(a.bucket === 'overdue') || (a.day ?? '9999').localeCompare(b.day ?? '9999'))
  const estimate = (i: WorkItem) => (i.task?.estimate_min && i.task.estimate_min > 0 ? i.task.estimate_min : null)
  const fits = open.filter((i) => !minutes || (estimate(i) ?? Infinity) <= minutes)
  // Unestimated work can still be started; work estimated longer than the gap cannot be finished in it.
  const startable = open.filter((i) => !estimate(i))
  const sooner = startable[0] && (!fits[0] || (startable[0].day ?? '9999') < (fits[0].day ?? '9999'))
  const pick = sooner ? startable[0] : fits[0]

  let href = '#/plan'
  if (pick) {
    const course = requested ?? pick.courses[0]
    lines.push(course ? `${pick.title} · ${course}` : pick.title, dueReason(pick))
    const est = estimate(pick)
    lines.push(
      est
        ? `Your estimate is ${est} min${minutes ? `, inside the ${minutes} you have` : ''}.`
        : 'There is no estimate, so take the first step and save your place.',
    )
    href = pick.task ? oneHref(pick.task, minutes || undefined) : course ? `#/school/c-${codeSlug(course)}` : '#/school'
  } else if (requested) {
    lines.push(open.length
      ? `No open ${requested} assignment fits in ${minutes} minutes.`
      : `No open assignments are recorded for ${requested}.`)
    href = `#/school/c-${codeSlug(requested)}`
  } else {
    const general = windowSteps(input.tasks, input.goals, dayKey(now), minutes).steps[0] ?? ordered(input.tasks, input.goals, dayKey(now), minutes || undefined)[0]
    if (general) {
      lines.push(general.title, 'No recorded coursework fits, so this is your next open step.')
      href = oneHref(general, minutes || undefined)
    } else lines.push(open.length ? 'Nothing recorded fits in that time.' : 'No open work is recorded.')
  }

  const m = input.meeting
  if (m) {
    const when = m.day === dayKey(now) ? 'today' : fmtDay(dayKey(fromKey(m.day)))
    lines.push(
      `${m.ongoing ? 'In class now' : 'Next class'}: ${m.course.code} ${when} at ${fmtSessionTime(m.start)}${m.confirmed ? '' : ' (from your timetable, not confirmed)'}.`,
    )
  } else lines.push('No class time is recorded, so this assumes only the time you gave.')
  if (!input.complete) lines.push("Some coursework hasn't loaded, so check Education before relying on this.")

  if (requested && !pick) return { label: requested, href, lines }
  return { label: minutes ? `Start this · ${minutes} min` : 'Start this', href, lines }
}
