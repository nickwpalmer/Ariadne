import { dayKey, fromKey, inDays, today } from './dates'
import type { Area, TaskStatus } from './types'

const WD = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat']
const MON = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec']

export type CourseHint = { code: string; name?: string }

const utcNoon = (y: number, m: number, d: number) => new Date(Date.UTC(y, m, d, 12, 0, 0))
const addUtcDays = (d: Date, n: number) => utcNoon(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate() + n)
const escapeRegExp = (str: string) => str.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')

function nextWeekday(i: number, nextWeek = false) {
  const base = fromKey(today())
  const dow = base.getUTCDay()
  let n = (i - dow + 7) % 7
  if (n === 0) n = 7
  if (nextWeek && n <= 7 - dow) n += 7
  return dayKey(addUtcDays(base, n))
}

function futureDate(m: number, d: number) {
  const nowBase = fromKey(today())
  const yesterdayKey = dayKey(addUtcDays(nowBase, -1))
  let y = nowBase.getUTCFullYear()
  const candKey = dayKey(utcNoon(y, m, d))
  if (candKey < yesterdayKey) y++
  return dayKey(utcNoon(y, m, d))
}

export type Parsed = {
  title: string
  due_date: string | null
  due_time: string | null
  priority: number
  area_id: string | null
  when: string | null
  recurrence: string | null
  estimate_min: number | null
  status_hint: TaskStatus | null
  course_tag: string | null
  tags: string[]
}

const COURSE_ALIAS: [RegExp, RegExp][] = [
  [/\b(?:calc|calculus)\b/i, /\b(?:MAT|MATH)\s*20[12]0|\bMATH\s*101\b/i],
  [/\b(?:phys|physics)\b/i, /\bPHY\b/i],
  [/\b(?:honors|hon)\b/i, /\bHON\b/i],
  [/\b(?:chem|materials)\b/i, /\bCHE\b/i],
  [/\b(?:bme|seminar)\b/i, /\bBME\b/i],
]

/**
 * Natural quick-add + GTD/course extraction:
 *   "MATH 101 hw 9 fri 5pm ~45m @campus !!"
 *   "wf: Dr. Smith reply about Maker Club @email"
 *   "calc hw tomorrow #edu"
 */
const LEVELS: Record<string, string> = { '1': 'i', '2': 'ii', '3': 'iii', '4': 'iv', ii: 'ii', iii: 'iii', iv: 'iv' }

/** The full course name, longest first, so "Calculus II" is never read as "Calculus I". */
function courseByName(text: string, courses: CourseHint[]): CourseHint | undefined {
  return [...courses]
    .filter((c) => (c.name?.trim().length ?? 0) > 3)
    .sort((a, b) => b.name!.length - a.name!.length)
    .find((c) => new RegExp(`(?<![a-z0-9])${escapeRegExp(c.name!.trim())}(?![a-z0-9])`, 'i').test(text))
}

/** A nickname like "calc" files only when it points at exactly one course. */
function courseByAlias(text: string, courses: CourseHint[]): CourseHint | undefined {
  for (const [textRe, codeRe] of COURSE_ALIAS) {
    const word = text.match(textRe)
    if (!word) continue
    let hits = courses.filter((c) => codeRe.test(c.code) || textRe.test(c.name ?? ''))
    const level = LEVELS[text.slice(word.index! + word[0].length).match(/^\s*(iii|ii|iv|[1-4])(?![a-z0-9])/i)?.[1]?.toLowerCase() ?? '']
    if (level) hits = hits.filter((c) => new RegExp(`\\b${level}$`, 'i').test(c.name?.trim() ?? ''))
    if (hits.length === 1) return hits[0]
  }
}

/**
 * Courses a new task can still belong to. Finished and dropped offerings are left out, so a
 * nickname is not split between last term's course and this one's.
 */
export function openCourses(rows: { code: string; name?: string | null; status?: string }[]): CourseHint[] {
  return rows
    .filter((c) => c.status !== 'done' && c.status !== 'dropped')
    .map((c) => ({ code: c.code, name: c.name ?? undefined }))
}

export function parseQuick(
  input: string,
  areas: Area[],
  knownTags: string[] = [],
  courses: CourseHint[] = [],
): Parsed {
  let s = ` ${input.trim()} `
  let due: string | null = null
  let time: string | null = null
  let when: string | null = null
  let area: string | null = null
  let recurrence: string | null = null
  let estimate_min: number | null = null
  let status_hint: TaskStatus | null = null
  let course_tag: string | null = null
  const tags: string[] = []
  const priority = /!{2,}/.test(s) ? 3 : /!/.test(s) ? 2 : 0
  s = s.replace(/!+/g, ' ')

  const pushTag = (raw: string) => {
    const clean = raw.trim()
    if (!clean) return
    if (!tags.some((t) => t.toLowerCase() === clean.toLowerCase())) tags.push(clean)
  }

  const take = (re: RegExp, f: (m: RegExpMatchArray) => void) => {
    const m = s.match(re)
    if (m) {
      f(m)
      s = s.replace(re, ' ')
    }
  }

  // Waiting-for GTD prefix: "wf: ..." or "waiting: ..." or "waiting on ..."
  take(/^\s+(?:wf|waiting)(?:\s+for|\s+on)?:\s*/i, () => {
    status_hint = 'waiting'
  })

  // Duration estimate: ~20m, ~1.5h, ~15min
  take(/\s~(\d+(?:\.\d+)?)\s*(h|hr|hrs|m|min|mins)\b\s/i, (m) => {
    const val = Number(m[1])
    if (!Number.isFinite(val)) return
    estimate_min = /^h/i.test(m[2]) ? Math.round(val * 60) : Math.round(val)
  })

  // GTD Context: @campus, @home, @computer, @errands, @phone, @email
  let ctxMatch: RegExpMatchArray | null
  while ((ctxMatch = s.match(/\s@([\w-]+)(?=\s)/i))) {
    pushTag(ctxMatch[1].toLowerCase())
    s = s.replace(ctxMatch[0], ' ')
  }

  // #area or #tag
  let tagMatch: RegExpMatchArray | null
  while ((tagMatch = s.match(/\s#([\w-]+)(?=\s)/i))) {
    const raw = tagMatch[1]
    const q = raw.toLowerCase()
    const a = areas.find((x) => x.key.startsWith(q) || x.name.toLowerCase().startsWith(q))
    if (a && !area) {
      area = a.id
    } else {
      const normalized = knownTags.find((x) => x.toLowerCase() === q) ?? raw[0].toUpperCase() + raw.slice(1)
      pushTag(normalized)
    }
    s = s.replace(tagMatch[0], ' ')
  }

  // Course-code & keyword auto-detection against enrolled/planned courses
  const eduArea = areas.find((a) => a.key === 'education')
  for (const c of courses) {
    const parts = c.code.trim().split(/[\s-]+/).filter(Boolean)
    if (parts.length < 2) continue
    const leftBound = /^\w/.test(parts[0]) ? '\\b' : '(?<=\\s|^)'
    const rightBound = /\w$/.test(parts[1]) ? '\\b' : '(?=\\s|$)'
    const re = new RegExp(`${leftBound}${escapeRegExp(parts[0])}[\\s-]*${escapeRegExp(parts[1])}${rightBound}`, 'i')
    if (re.test(s)) {
      course_tag = `${parts[0].toUpperCase()}-${parts[1]}`
      break
    }
  }
  if (!course_tag) {
    const hit = courseByName(s, courses) ?? courseByAlias(s, courses)
    if (hit) course_tag = hit.code.trim().toUpperCase().replace(/[\s-]+/g, '-')
  }
  if (course_tag) {
    pushTag(course_tag)
    if (!area && eduArea) area = eduArea.id
  }

  take(/\s(?:every\s?day|daily)\s/i, () => { recurrence = 'daily' })
  take(/\s(?:every\s)?weekdays?\s/i, () => { recurrence = 'weekdays' })
  take(/\s(?:every other week|every 2 weeks|biweekly)\s/i, () => { recurrence = 'biweekly' })
  take(/\s(?:every\s?week|weekly)\s/i, () => { recurrence = 'weekly' })
  take(/\s(?:every\s?month|monthly)\s/i, () => { recurrence = 'monthly' })
  take(/\s(?:every\s?year|yearly|annually)\s/i, () => { recurrence = 'yearly' })
  take(/\severy\s(sun|mon|tue|tues|wed|thu|thur|thurs|fri|sat)(?:day|nesday|rsday|urday)?\s/i, (m) => {
    recurrence = 'weekly'
    due = nextWeekday(WD.indexOf(m[1].slice(0, 3).toLowerCase()))
    when = `every ${m[1]}`
  })
  take(/\s(?:at\s)?noon\s/i, () => { time = '12:00' })
  take(/\s(?:by\s)?eod\s/i, () => { time = '17:00' })
  take(/\s(?:at\s)?(\d{1,2})(?::(\d{2}))?\s?(am|pm)\s/i, (m) => {
    let h = Number(m[1]) % 12
    if (m[3].toLowerCase() === 'pm') h += 12
    time = `${String(h).padStart(2, '0')}:${m[2] ?? '00'}`
  })
  take(/\s(today|tonight)\s/i, (m) => {
    due = inDays(0)
    when = m[1]
    if (m[1].toLowerCase() === 'tonight' && !time) time = '20:00'
  })
  take(/\s(tomorrow|tmrw|tmr)\s/i, () => {
    due = inDays(1)
    when = 'tomorrow'
  })
  take(/\snext week\s/i, () => {
    due = nextWeekday(1)
    when = 'next week'
  })
  take(/\sin (\d{1,3}) days?\s/i, (m) => {
    due = inDays(Number(m[1]))
    when = `in ${m[1]} days`
  })
  take(/\s(next|this|on)?\s?(sun|mon|tue|tues|wed|thu|thur|thurs|fri|sat)(?:day|nesday|rsday|urday)?\s/i, (m) => {
    const isNext = m[1]?.toLowerCase() === 'next'
    due = nextWeekday(WD.indexOf(m[2].slice(0, 3).toLowerCase()), isNext)
    when = m[1] ? `${m[1]} ${m[2]}` : m[2]
  })
  take(/\s(\d{1,2})\/(\d{1,2})\s/, (m) => {
    due = futureDate(Number(m[1]) - 1, Number(m[2]))
    when = m[0].trim()
  })
  take(/\s(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\.?\s(\d{1,2})(?:st|nd|rd|th)?\s/i, (m) => {
    due = futureDate(MON.indexOf(m[1].slice(0, 3).toLowerCase()), Number(m[2]))
    when = m[0].trim()
  })

  const title = s.replace(/\s+/g, ' ').trim()
  if (recurrence && !due) due = inDays(0)
  return {
    title: title ? title[0].toUpperCase() + title.slice(1) : '',
    due_date: due,
    due_time: time,
    priority,
    area_id: area,
    when,
    recurrence,
    estimate_min,
    status_hint,
    course_tag,
    tags,
  }
}
