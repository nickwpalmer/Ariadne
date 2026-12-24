import { dayKey, fromKey, today } from './dates'

/** How a task repeats. Stored in tasks.recurrence. */
export const REPEATS: [string, string][] = [
  ['daily', 'Every day'], ['weekdays', 'Weekdays'], ['weekly', 'Every week'],
  ['biweekly', 'Every 2 weeks'], ['monthly', 'Every month'], ['yearly', 'Every year'],
]
export const repeatLabel = (r: string | null | undefined) => REPEATS.find(([k]) => k === r)?.[1] ?? null

const utcNoon = (y: number, m: number, d: number) => new Date(Date.UTC(y, m, d, 12, 0, 0))
const addUtcDays = (d: Date, n: number) => utcNoon(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate() + n)
const daysInUtcMonth = (y: number, m: number) => new Date(Date.UTC(y, m + 1, 0, 12, 0, 0)).getUTCDate()

/** The next due day after `from` (a YYYY-MM-DD) for a repeat rule. Never earlier than tomorrow. */
export function nextDue(rule: string, from: string | null): string {
  const t = today()
  const todayBase = fromKey(t)
  const tomorrow = dayKey(addUtcDays(todayBase, 1))
  const parsed = from ? fromKey(from) : todayBase
  const base = Number.isFinite(parsed.getTime()) ? parsed : todayBase
  const baseKey = dayKey(base)

  switch (rule) {
    case 'daily':
      return baseKey <= t ? tomorrow : dayKey(addUtcDays(base, 1))
    case 'weekdays': {
      let n = addUtcDays(baseKey < t ? todayBase : base, 1)
      while (n.getUTCDay() === 0 || n.getUTCDay() === 6) n = addUtcDays(n, 1)
      return dayKey(n)
    }
    case 'weekly':
    case 'biweekly': {
      const period = rule === 'biweekly' ? 14 : 7
      let n = addUtcDays(base, period)
      if (dayKey(n) <= t) {
        const diffDays = Math.round((todayBase.getTime() - base.getTime()) / 86400000)
        const steps = Math.floor(diffDays / period) + 1
        n = addUtcDays(base, steps * period)
      }
      return dayKey(n)
    }
    case 'monthly': {
      const anchorDay = base.getUTCDate()
      const atMonth = (totalMonths: number) => {
        const y = Math.floor(totalMonths / 12)
        const m = totalMonths % 12
        return utcNoon(y, m, Math.min(anchorDay, daysInUtcMonth(y, m)))
      }
      let nextMonth = base.getUTCFullYear() * 12 + base.getUTCMonth() + 1
      const todayMonth = todayBase.getUTCFullYear() * 12 + todayBase.getUTCMonth()
      if (nextMonth < todayMonth) nextMonth = todayMonth
      let n = atMonth(nextMonth)
      while (dayKey(n) <= t) n = atMonth(++nextMonth)
      return dayKey(n)
    }
    case 'yearly': {
      const anchorMonth = base.getUTCMonth()
      const anchorDay = base.getUTCDate()
      const atYear = (y: number) => utcNoon(y, anchorMonth, Math.min(anchorDay, daysInUtcMonth(y, anchorMonth)))
      let y = Math.max(base.getUTCFullYear() + 1, todayBase.getUTCFullYear())
      let n = atYear(y)
      while (dayKey(n) <= t) n = atYear(++y)
      return dayKey(n)
    }
    default:
      return baseKey <= t ? tomorrow : dayKey(addUtcDays(base, 1))
  }
}

/** A checklist in the notes starts fresh on the next copy. */
export const resetChecklist = (notes: string | null) => notes ? notes.replace(/^- \[x\]/gim, '- [ ]') : notes
