import type { Task, Goal, CalEvent } from './types'
import { dayKey, fmtDay, fmtTime, today, inDays } from './dates'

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

export function answer(q: string, tasks: Task[], goals: Goal[], events: CalEvent[], now = Date.now()) {
  const day = /tomorrow/i.test(q) ? inDays(1) : today()
  const minutes = q.match(/(\d+)\s*(?:min|m\b)/i)
  const moves = ordered(tasks, goals, day, minutes ? Number(minutes[1]) : undefined)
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
      lines: moves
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
      label: minutes ? 'Fits in ' + minutes[1] + ' min' : 'Next steps',
      href: '#/plan',
      lines: moves.slice(0, 3).map((t) => t.title + (t.estimate_min ? ' · ' + t.estimate_min + ' min' : '')),
    }
  return null
}
