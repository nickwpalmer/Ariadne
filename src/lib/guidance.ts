import type { Task, Goal, CalEvent } from './types'
import { dayKey, fmtDay, fmtTime, today, inDays, daysBetween } from './dates'

export type Rule = { match: string; area: string; goal: string; minutes: number }
export function ruleFor(text: string, rules: Rule[]) {
  return rules.find((r) => r.match.trim() && text.toLowerCase().includes(r.match.trim().toLowerCase()))
}

export function ordered(tasks: Task[], goals: Goal[], day: string, minutes?: number) {
  const active = new Set(goals.filter((g) => g.status === 'active').map((g) => g.id))
  function rank(t: Task) {
    if (t.due_date && t.due_date <= day) return 0
    if (t.status === 'doing') return 1
    if (t.scheduled_for === day) return 2
    return t.goal_id && active.has(t.goal_id) ? 3 : 4
  }
  return tasks
    .filter(
      (t) =>
        ['open', 'doing'].includes(t.status) &&
        (!t.scheduled_for || t.scheduled_for <= day || (t.due_date && t.due_date <= day)) &&
        (minutes == null || (t.estimate_min && t.estimate_min > 0 && t.estimate_min <= minutes)),
    )
    .sort(
      (a, b) =>
        rank(a) - rank(b) ||
        (a.due_date || '9999').localeCompare(b.due_date || '9999') ||
        b.priority - a.priority ||
        a.id.localeCompare(b.id),
    )
}

// A window can be time to start a task, even when no duration was entered.
// Keep explicit estimates and deadline queries strict.
export function windowSteps(tasks: Task[], goals: Goal[], day: string, minutes: number) {
  const fits = ordered(tasks, goals, day, minutes || undefined)
  if (!minutes || fits.length) return { steps: fits, starting: false }
  const steps = ordered(tasks, goals, day).filter((task) => !task.estimate_min)
  return { steps, starting: steps.length > 0 }
}

export function savedPlaces(tasks: Task[]) {
  return tasks
    .filter((t) => (t.status === 'open' || t.status === 'doing') && t.resume?.trim())
    .sort((a, b) => (b.updated_at || b.created_at || '').localeCompare(a.updated_at || a.created_at || ''))
}

/** Home's single line: a saved place first, otherwise the first step. Work over a month late stays off Home. */
export function nextUp(tasks: Task[], goals: Goal[], day: string): { task: Task; saved: boolean } | null {
  const recent = tasks.filter((t) => !t.due_date || daysBetween(t.due_date, day) <= 30)
  const place = savedPlaces(recent)[0]
  const task = place ?? ordered(recent, goals, day)[0]
  return task ? { task, saved: !!place } : null
}

export function oneHref(task: Task, minutes?: number) {
  return '#/plan/one?task=' + encodeURIComponent(task.id) + (minutes ? '&minutes=' + minutes : '')
}

export function alternative(moves: Task[], id?: string) {
  if (!moves.length) return
  const i = moves.findIndex((t) => t.id === id)
  const next = moves[(i + 1) % moves.length]
  return next.id === id ? undefined : next
}

export function answer(q: string, tasks: Task[], goals: Goal[], events: CalEvent[], now = Date.now()) {
  const day = /tomorrow/i.test(q) ? inDays(1) : today()
  const minutes = q.match(/(\d+)\s*(?:min|m\b)/i)
  const duration = minutes ? Number(minutes[1]) : 0
  const { steps: moves, starting } = windowSteps(tasks, goals, day, duration)
  if (/^(?:i(?:['’]m| am| feel) overwhelmed|i need a (?:moment|break)|take a moment)[?!. ]*$/i.test(q.trim()))
    return {
      label: 'A quiet moment',
      href: '#/plan/one?quiet=1',
      lines: ['We can set the list aside. There’s nothing you need to finish first.'],
    }
  const resume =
    /^(?:where did (?:i|we) leave off|resume(?: my task)?|pick up where i left off|where was i)[?!. ]*$/i.test(q.trim())
  const one =
    /^(?:(?:give|show|tell) me (?:just )?one thing(?: to do)?|just one thing|one thing)(?: (?:in|for) \d+ ?(?:minutes?|min|m))?[?!. ]*$/i.test(
      q.trim(),
    )
  if (one || resume) {
    const places = savedPlaces(tasks)
    const task = resume ? places[0] : moves[0]
    if (!task)
      return {
        label: resume ? 'No saved place yet' : 'One thing',
        href: '#/plan',
        lines: [
          resume
            ? 'In Plan, pause a task and leave a note for yourself.'
            : minutes
              ? 'No estimated steps fit that window.'
              : 'There are no open steps for today.',
        ],
      }
    return {
      label: resume ? 'Where you left off' : starting ? `Start with ${duration} min` : 'One thing',
      href: oneHref(task, minutes ? Number(minutes[1]) : undefined),
      lines: [task.title, ...(task.resume ? [task.resume] : []),
        ...(starting && !resume ? ['Take the first step, then save your place.'] : [])],
    }
  }
  const schedule = events
    .filter((e) => !e.all_day && Date.parse(e.ends_at || e.starts_at) > now)
    .sort((a, b) => Date.parse(a.starts_at) - Date.parse(b.starts_at))
  if (/^.*(what are my goals|show (my )?goals|working toward)/i.test(q))
    return {
      label: 'Active goals',
      href: '#/goals',
      lines: goals.filter((g) => g.status === 'active').map((g) => g.title),
    }
  if (/\b(due|late|overdue)\b/i.test(q))
    return {
      label: 'Deadlines',
      href: '#/tasks',
      lines: ordered(tasks, goals, day, duration || undefined)
        .filter((t) => t.due_date && (/\b(late|overdue)\b/i.test(q) ? t.due_date < today() : t.due_date === day))
        .map((t) => t.title),
    }
  if (/\b(schedule|calendar|classes?|meetings?|tomorrow|coming up|next event)\b/i.test(q)) {
    const filtered = schedule
      .filter((e) => !/tomorrow|today/i.test(q) || day === dayKey(new Date(e.starts_at)))
      .filter((e) => !/class/i.test(q) || /class/i.test(e.calendar_name || ''))
    return {
      label: 'Schedule',
      href: '#/calendar',
      lines: filtered
        .slice(0, 4)
        .map(
          (e) =>
            fmtDay(dayKey(new Date(e.starts_at))) +
            ' · ' +
            fmtTime(e.starts_at) +
            '  ' +
            e.title +
            (e.location ? ' · ' + e.location : ''),
        ),
    }
  }
  if (minutes || /\b(what.s next|what next|do now|focus|resume|work on)\b/i.test(q))
    return {
      label: starting ? `Start with ${duration} min` : minutes ? 'Fits in ' + minutes[1] + ' min' : 'Next steps',
      href: duration ? '#/plan?minutes=' + duration : '#/plan',
      lines: moves.slice(0, 3).map((t) => t.title + (t.estimate_min ? ' · ' + t.estimate_min + ' min' : '')),
    }
  return null
}
