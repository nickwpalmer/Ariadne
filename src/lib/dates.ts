// All canonical calendar days use America/Detroit (AGENTS.md rule 4), falling back safely to device local time if Intl lacks timezone data.

export const DETROIT_TZ = 'America/Detroit'
export const CHECKIN_ROLLOVER_HOUR = 4

export const pad = (n: number) => String(n).padStart(2, '0')

let detroitDateFmt: Intl.DateTimeFormat | null | undefined
let detroitHourFmt: Intl.DateTimeFormat | null | undefined
let detroitTimeFmt: Intl.DateTimeFormat | null | undefined

function getDetroitDateFmt(): Intl.DateTimeFormat | null {
  if (detroitDateFmt !== undefined) return detroitDateFmt
  try {
    detroitDateFmt = new Intl.DateTimeFormat('en-CA', {
      timeZone: DETROIT_TZ,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    })
  } catch {
    detroitDateFmt = null
  }
  return detroitDateFmt
}

function getDetroitHourFmt(): Intl.DateTimeFormat | null {
  if (detroitHourFmt !== undefined) return detroitHourFmt
  try {
    detroitHourFmt = new Intl.DateTimeFormat('en-GB', {
      timeZone: DETROIT_TZ,
      hour: '2-digit',
      hour12: false,
    })
  } catch {
    detroitHourFmt = null
  }
  return detroitHourFmt
}

function getDetroitTimeFmt(): Intl.DateTimeFormat | null {
  if (detroitTimeFmt !== undefined) return detroitTimeFmt
  try {
    detroitTimeFmt = new Intl.DateTimeFormat('en-GB', {
      timeZone: DETROIT_TZ,
      hour: '2-digit',
      minute: '2-digit',
      hour12: false,
    })
  } catch {
    detroitTimeFmt = null
  }
  return detroitTimeFmt
}

function detroitParts(d: Date = new Date()): { year: number; month: number; day: number } {
  const fmt = getDetroitDateFmt()
  if (fmt) {
    const parts = fmt.formatToParts(d)
    const y = Number(parts.find((p) => p.type === 'year')?.value)
    const m = Number(parts.find((p) => p.type === 'month')?.value)
    const da = Number(parts.find((p) => p.type === 'day')?.value)
    if (Number.isFinite(y) && Number.isFinite(m) && Number.isFinite(da)) {
      return { year: y, month: m, day: da }
    }
  }
  return { year: d.getFullYear(), month: d.getMonth() + 1, day: d.getDate() }
}

/** Current hour (0–23) in America/Detroit. */
export function detroitHour(d: Date = new Date()): number {
  const fmt = getDetroitHourFmt()
  if (fmt) {
    const h = Number(fmt.format(d))
    if (Number.isFinite(h)) return h === 24 ? 0 : h
  }
  return d.getHours()
}

/** Current HH:mm (24-hour) in America/Detroit. */
export function detroitHHMM(d: Date = new Date()): string {
  const fmt = getDetroitTimeFmt()
  if (fmt) {
    const s = fmt.format(d)
    const m = s.match(/^(\d{2}):(\d{2})/)
    if (m) return `${m[1] === '24' ? '00' : m[1]}:${m[2]}`
  }
  return `${pad(d.getHours())}:${pad(d.getMinutes())}`
}

/** Current 4-digit year in America/Detroit (safe across New Year's Eve in any device timezone). */
export function detroitYear(d: Date = new Date()): number {
  return detroitParts(d).year
}

export const dayKey = (d: Date = new Date()) => {
  const { year, month, day } = detroitParts(d)
  return `${year}-${pad(month)}-${pad(day)}`
}

export const today = () => dayKey()

export const addDays = (d: Date, n: number) => { const x = new Date(d); x.setDate(x.getDate() + n); return x }

export const startOfDay = (d: Date = new Date()) => { const x = new Date(d); x.setHours(0, 0, 0, 0); return x }

/** Parses YYYY-MM-DD at UTC noon so it stays on the same calendar date in America/Detroit and UTC containers. */
export const fromKey = (k: string) => { const [y, m, d] = k.split('-').map(Number); return new Date(Date.UTC(y, m - 1, d, 12, 0, 0)) }

export const lastNDays = (n: number) => {
  const out: string[] = []
  const base = fromKey(today())
  for (let i = n - 1; i >= 0; i--) out.push(dayKey(new Date(base.getTime() - i * 86400000)))
  return out
}

export const partOfDay = (d: Date = new Date()) => {
  const h = detroitHour(d)
  if (h < 5) return 'night'
  if (h < 12) return 'morning'
  if (h < 17) return 'afternoon'
  if (h < 21) return 'evening'
  return 'night'
}

/** Morning check-in window 4am to 2pm; night check-in from 6pm. */
export const checkinKindNow = (d: Date = new Date()): 'morning' | 'night' | null => {
  const h = detroitHour(d)
  if (h >= CHECKIN_ROLLOVER_HOUR && h < 14) return 'morning'
  if (h >= 18 || h < CHECKIN_ROLLOVER_HOUR) return 'night'
  return null
}

/** The night check-in after midnight still belongs to the day that just ended (before 4:00 AM Detroit). */
export const checkinDay = (kind: 'morning' | 'night', d: Date = new Date()) =>
  kind === 'night' && detroitHour(d) < CHECKIN_ROLLOVER_HOUR
    ? dayKey(new Date(fromKey(dayKey(d)).getTime() - 86400000))
    : dayKey(d)

export const fmtTime = (iso: string) =>
  new Date(iso).toLocaleTimeString([], { timeZone: DETROIT_TZ, hour: 'numeric', minute: '2-digit' })

export const fmtDay = (k: string) => {
  const t = today()
  if (k === t) return 'Today'
  const base = fromKey(t).getTime()
  if (k === dayKey(new Date(base + 86400000))) return 'Tomorrow'
  if (k === dayKey(new Date(base - 86400000))) return 'Yesterday'
  return fromKey(k).toLocaleDateString([], { timeZone: DETROIT_TZ, weekday: 'short', month: 'short', day: 'numeric' })
}

export const fmtLongDate = (d: Date = new Date()) =>
  d.toLocaleDateString([], { timeZone: DETROIT_TZ, weekday: 'long', month: 'long', day: 'numeric' })

export const relTime = (iso: string) => {
  const s = (Date.now() - new Date(iso).getTime()) / 1000
  if (s < 60) return 'just now'
  if (s < 3600) return `${Math.floor(s / 60)}m ago`
  if (s < 86400) return `${Math.floor(s / 3600)}h ago`
  return fmtDay(dayKey(new Date(iso)))
}

/** Monday of the week containing d (in America/Detroit). */
export const weekStart = (d: Date = new Date()) => {
  const noon = fromKey(dayKey(d))
  const wd = (noon.getUTCDay() + 6) % 7
  return new Date(noon.getTime() - wd * 86400000)
}

export const daysBetween = (a: string, b: string) => Math.round((fromKey(b).getTime() - fromKey(a).getTime()) / 86400000)

export const daysUntil = (k: string) => daysBetween(today(), k)

export const fmtShort = (k: string) => fromKey(k).toLocaleDateString([], { timeZone: DETROIT_TZ, month: 'short', day: 'numeric' })

export const fmtWeekday = (k: string) => fromKey(k).toLocaleDateString([], { timeZone: DETROIT_TZ, weekday: 'short' })

export const inDays = (n: number) => dayKey(new Date(fromKey(today()).getTime() + n * 86400000))

export const fmtClock = (t: string | null | undefined) => {
  if (!t) return ''
  const [h, m] = t.split(':').map(Number)
  const d = new Date(); d.setHours(h, m, 0, 0)
  return d.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })
}
