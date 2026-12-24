import { useEffect, useState } from 'preact/hooks'
import { useStore, toast } from '../lib/store'
import { useRows, registerDemo, addRow, patchRow, dropRow } from '../lib/rows'
import { educationHub } from '../lib/hubs'
import { dailySeries, fmtValue } from '../lib/metrics'
import { today, daysBetween, daysUntil, fmtDay, fmtShort, fmtWeekday, fromKey, lastNDays, dayKey } from '../lib/dates'
import type { CourseMeta, Task } from '../lib/types'
import {
  useStudyTimer,
  startStudyTimer,
  pauseStudyTimer,
  resumeStudyTimer,
  stopAndLogStudyTimer,
  discardStudyTimer,
  fmtTimerClock,
} from '../lib/timer'
import { Icon } from '../ui/icons'
import { Card, PageHead, ProgressRing, Ring, Sheet, Switch, haptic } from '../ui/kit'
import { KeyDateSheet, SchoolPanel, canvasCourseOf, useKeyDates, type KeyDate } from './School'
import { AddTask, TaskRow, TaskSheet, courseOf, kindOf, KINDS, openTask } from './Tasks'

/**
 * Education: personal LMS. Term overview (current + planned terms), Degree Plan (major & minor),
 * Scholarships (with task bridge), and Academic History with editable transcripts.
 */
type Course = {
  id: string
  code: string
  name: string | null
  term: string
  credits: number | null
  instructor: string | null
  meets: string | null
  starts_on: string | null
  ends_on: string | null
  status: 'current' | 'planned' | 'done' | 'dropped'
  grade: string | null
  sort: number
  meta?: string | CourseMeta | null
}
type Req = {
  id: string
  program: string
  grp: string
  code: string | null
  title: string
  credits: number | null
  status: 'needed' | 'planned' | 'in_progress' | 'done' | 'waived' | 'pending' | 'open'
  term: string | null
  grade: string | null
  notes: string | null
  sort: number
}
type Scholarship = {
  id: string
  name: string
  sponsor: string | null
  amount: number | null
  amount_note: string | null
  deadline: string | null
  decision_on: string | null
  url: string | null
  requirements: string | null
  notes: string | null
  renewable: boolean | null
  status: 'maybe' | 'to_apply' | 'applied' | 'awarded' | 'declined' | 'missed'
}
type School = {
  id: string
  name: string
  kind: string
  started: string | null
  ended: string | null
  credential: string | null
  honors: string | null
  gpa: number | null
  credits: number | null
  notes: string | null
  sort: number
}
type HistCourse = {
  id: string
  school_id: string
  term: string
  term_order: number
  code: string | null
  title: string
  credits: number | null
  grade: string | null
  note: string | null
}

const COURSE_COLORS = ['var(--gold-text)', 'var(--sky)', 'var(--mint)', 'var(--pink)', 'var(--teal)', 'var(--danger)']

// ---------- demo data ----------
registerDemo('courses', () =>
  [
    ...([
      ['MATH 101', 'Calculus I', 4, 'Dr. K. Patel', 'Tue/Thu 4:30-6:10 PM · Hall 201', 'current'],
      ['ENGR 110', 'Intro to Engineering', 3, 'Prof. A. Brooks', 'Tue/Thu 8:30-10:50 AM · Lab 104', 'current'],
      ['SEM 100', 'First-year Seminar', 1, 'Prof. M. Lee', 'Tue 1:30-2:20 PM · Room 101', 'current'],
      ['WRIT 150', 'Writing Studio', 3, 'Dr. E. Vance', 'Mon/Wed 8:30-10:10 AM', 'current'],
      ['MATH 102', 'Calculus II', 4, 'Staff', 'Mon/Wed 12:30-2:10 PM · Hall 201', 'planned'],
      ['PHYS 101', 'University Physics I', 4, 'Dr. N. Shah', 'Tue/Thu 5:30-6:45 PM · Science 110', 'planned'],
    ] as const).map(([code, name, cr, instructor, meets, status], i) => ({
      id: `c${i}`,
      code,
      name,
      term: status === 'current' ? 'Fall 2026' : 'Winter 2027',
      credits: cr,
      instructor,
      meets,
      starts_on: status === 'current' ? '2026-08-31' : '2027-01-11',
      ends_on: status === 'current' ? '2026-12-23' : '2027-05-04',
      status,
      grade: null,
      sort: i + 1,
    })),
  ] as never,
)
registerDemo('degree_reqs', () =>
  [
    ...([
      ['Math', 'MATH 101', 'Calculus I', 4, 'in_progress'],
      ['Math', 'MATH 102', 'Calculus II', 4, 'planned'],
      ['Math', 'MATH 201', 'Calculus III', 4, 'needed'],
      ['Basic science', 'CHEM 101', 'General Chemistry I', 4, 'pending'],
      ['Basic science', 'PHYS 101', 'Physics I', 4, 'planned'],
      ['Major core', 'SEM 100', 'First-year Seminar', 1, 'in_progress'],
      ['Major core', 'ENGR 300', 'Transport', 3, 'needed'],
      ['Major core', 'ENGR 330', 'Intro to Circuits', 4, 'needed'],
      ['Writing and gen ed', 'WRIT 101', 'College Writing', 3, 'done'],
      ['Transfer credit', null, 'Transfer electives', 40, 'done'],
      ['Open items', null, 'Choose a concentration', 0, 'open'],
    ] as const).map(([grp, code, title, credits, status], i) => ({
      id: `r${i}`,
      program: 'B.S. Engineering',
      grp,
      code,
      title,
      credits,
      status,
      term: status === 'planned' ? 'Winter 2027' : status === 'in_progress' ? 'Fall 2026' : null,
      grade: null,
      notes: null,
      sort: i,
    })),
    { id: 're1', program: 'Minor', grp: 'Core', code: 'PHYS 201', title: 'Circuits I', credits: 4, status: 'planned', term: 'Winter 2027', grade: null, notes: null, sort: 100 },
    { id: 're2', program: 'Minor', grp: 'Core', code: 'ENGR 330', title: 'Intro to Circuits', credits: 4, status: 'needed', term: 'Fall 2028', grade: null, notes: 'Shared with major', sort: 101 },
  ] as never,
)
registerDemo('scholarships', () => [
  { id: 's1', name: 'Transfer award', sponsor: 'University', amount: 4000, amount_note: '$2,000/semester', deadline: null, decision_on: null, url: null, requirements: null, notes: 'Verify renewal GPA after Winter', renewable: true, status: 'awarded' },
  { id: 's2', name: 'Engineering society scholarship', sponsor: null, amount: 1500, amount_note: null, deadline: '2027-02-01', decision_on: null, url: 'https://example.org', requirements: 'Essay + transcript', notes: null, renewable: false, status: 'to_apply' },
] as never)
registerDemo('edu_schools', () => [
  { id: 'h1', name: 'High school', kind: 'high_school', started: '2016', ended: '2020', credential: 'Diploma', honors: null, gpa: 3.1, credits: 24, notes: null, sort: 0 },
  { id: 'h2', name: 'Community college', kind: 'community_college', started: '2020', ended: '2024', credential: 'A.S., General Studies', honors: 'Honors', gpa: 3.5, credits: 60, notes: null, sort: 1 },
  { id: 'h3', name: 'State University', kind: 'university', started: 'Fall 2026', ended: null, credential: 'B.S. Engineering', honors: null, gpa: null, credits: null, notes: 'Minor planned', sort: 2 },
] as never)
registerDemo('edu_courses', () => {
  const g = ['C', 'B', 'D', 'C', 'B', 'A', 'B', 'A', 'A-', 'A', 'B+', 'A']
  return g.map((gr, i) => ({
    id: `e${i}`,
    school_id: i < 6 ? 'h1' : 'h2',
    term: i < 6 ? `Year ${Math.floor(i / 2) + 1}` : `Term ${i - 5}`,
    term_order: i < 6 ? Math.floor(i / 2) : i,
    code: null,
    title: `Course ${i + 1}`,
    credits: i < 6 ? 0.5 : 3,
    grade: gr,
    note: null,
  })) as never
})

// ---------- helpers ----------
const PTS: Record<string, number> = { 'A+': 4, A: 4, 'A-': 3.7, 'B+': 3.3, B: 3, 'B-': 2.7, 'C+': 2.3, C: 2, 'C-': 1.7, 'D+': 1.3, D: 1, 'D-': 0.7, F: 0, E: 0 }
export function gpa(rows: { grade: string | null; credits: number | null }[]) {
  let pts = 0
  let cr = 0
  for (const r of rows) {
    const p = PTS[(r.grade ?? '').toUpperCase()]
    if (p == null) continue
    const c = Number(r.credits ?? 0) || 0.5
    pts += p * c
    cr += c
  }
  return cr ? pts / cr : null
}
const termPct = (c: Course) => {
  if (!c.starts_on || !c.ends_on) return null
  const all = daysBetween(c.starts_on, c.ends_on)
  const gone = daysBetween(c.starts_on, today())
  return Math.max(0, Math.min(1, gone / Math.max(1, all)))
}
const termRank = (t: string) => {
  const m = t.match(/(Winter|Spring|Summer|Fall)\s*(\d{4})/i)
  return m ? `${m[2]}${{ winter: 1, spring: 2, summer: 3, fall: 4 }[m[1].toLowerCase()] ?? 9}` : `9${t}`
}
const tint = (i: number) => COURSE_COLORS[i % COURSE_COLORS.length]
const codeSlug = (code: string) => code.trim().replace(/\s+/g, '-')
const norm = (x: string | null | undefined) => (x ?? '').replace(/[^a-z0-9]/gi, '').toUpperCase()
const shortMeets = (m: string | null) => (m ? m.split('·')[0]!.trim() : null)
const META_COLORS: [string, string][] = [
  ['var(--gold)', 'Gold'],
  ['var(--sky)', 'Sky'],
  ['var(--mint)', 'Mint'],
  ['var(--teal)', 'Teal'],
  ['var(--pink)', 'Rose'],
  ['var(--danger)', 'Crimson'],
]
const META_ICONS = ['school', 'flame', 'brain', 'pulse', 'cal', 'target', 'tasks'] as const
function parseMeta(raw: Course['meta']): CourseMeta {
  if (!raw) return {}
  if (typeof raw === 'object') return raw
  try {
    return JSON.parse(raw) as CourseMeta
  } catch {
    return {}
  }
}

function useWork(code: string) {
  const events = useStore((s) => s.events)
  const tasks = useStore((s) => s.tasks)
  const nowMs = Date.now()
  const canvas = events.filter((e) => e.calendar_name === 'Canvas' && !/^lesson\b/i.test(e.title) && norm(canvasCourseOf(e.title)) === norm(code))
  const mine = tasks.filter((t) => norm(courseOf(t)) === norm(code) && t.status !== 'dropped')
  const doneT = mine.filter((t) => !openTask(t)).length
  const past = canvas.filter((e) => Date.parse(e.starts_at) < nowMs).length
  const total = canvas.length + mine.length
  return { total, done: past + doneT, open: mine.filter(openTask), doneTasks: mine.filter((t) => !openTask(t)), canvas }
}

/** Course editor sheet (create / edit / delete matching Google Sheet Courses columns). */
function CourseSheet({ value, onClose }: { value: Partial<Course> | null; onClose: () => void }) {
  const courses = useRows<Course>('courses') ?? []
  const [f, setF] = useState<Partial<Course> | null>(null)
  const [confirmDelete, setConfirmDelete] = useState(false)
  useEffect(() => {
    setF(value ? { status: 'planned', ...value } : null)
    setConfirmDelete(false)
  }, [value])

  if (!value || !f) return <Sheet open={false} onClose={onClose}>{null}</Sheet>

  async function save() {
    if (!f?.code?.trim() || !f.term?.trim()) return
    const parsedMeta = f.meta ? parseMeta(f.meta) : null
    const payload = {
      code: f.code.trim().toUpperCase(),
      name: f.name?.trim() || null,
      term: f.term.trim(),
      credits: f.credits != null && f.credits !== ('' as unknown) ? Number(f.credits) : null,
      instructor: f.instructor?.trim() || null,
      meets: f.meets?.trim() || null,
      starts_on: f.starts_on || null,
      ends_on: f.ends_on || null,
      status: f.status ?? 'planned',
      grade: f.grade?.trim() || null,
      sort: f.sort ?? courses.length + 1,
      meta: parsedMeta && Object.keys(parsedMeta).length ? parsedMeta : null,
    }
    try {
      if (f.id) await patchRow('courses', f.id, payload)
      else await addRow('courses', payload)
      toast(f.id ? 'Course updated' : 'Course added')
      onClose()
    } catch {
      /* toast shown */
    }
  }

  return (
    <Sheet open={!!value} onClose={onClose} title={f.id ? f.code || 'Edit course' : 'Add course'}>
      <div class="row">
        <label class="field" style="width:42%">
          <span>Code</span>
          <input class="input" placeholder="MATH 102" value={f.code ?? ''} onInput={(e) => setF({ ...f, code: (e.target as HTMLInputElement).value })} />
        </label>
        <label class="field grow">
          <span>Term</span>
          <input class="input" placeholder="Winter 2027" value={f.term ?? ''} onInput={(e) => setF({ ...f, term: (e.target as HTMLInputElement).value })} />
        </label>
      </div>
      <label class="field">
        <span>Course title</span>
        <input class="input" placeholder="Calculus II" value={f.name ?? ''} onInput={(e) => setF({ ...f, name: (e.target as HTMLInputElement).value || null })} />
      </label>
      <div class="row">
        <label class="field" style="width:32%">
          <span>Credits</span>
          <input
            class="input"
            type="number"
            inputMode="decimal"
            value={f.credits ?? ''}
            onInput={(e) => setF({ ...f, credits: (e.target as HTMLInputElement).value ? Number((e.target as HTMLInputElement).value) : null })}
          />
        </label>
        <label class="field grow">
          <span>Instructor</span>
          <input class="input" placeholder="Prof. Smith" value={f.instructor ?? ''} onInput={(e) => setF({ ...f, instructor: (e.target as HTMLInputElement).value || null })} />
        </label>
      </div>
      <label class="field">
        <span>Schedule & room</span>
        <input class="input" placeholder="Mon/Wed 12:30-2:10 PM · Hall 201" value={f.meets ?? ''} onInput={(e) => setF({ ...f, meets: (e.target as HTMLInputElement).value || null })} />
      </label>
      <div class="row">
        <label class="field grow">
          <span>Starts</span>
          <input class="input" type="date" value={f.starts_on ?? ''} onInput={(e) => setF({ ...f, starts_on: (e.target as HTMLInputElement).value || null })} />
        </label>
        <label class="field grow">
          <span>Ends</span>
          <input class="input" type="date" value={f.ends_on ?? ''} onInput={(e) => setF({ ...f, ends_on: (e.target as HTMLInputElement).value || null })} />
        </label>
        <label class="field" style="width:24%">
          <span>Grade</span>
          <input class="input" placeholder="A" value={f.grade ?? ''} onInput={(e) => setF({ ...f, grade: (e.target as HTMLInputElement).value || null })} />
        </label>
      </div>
      <div class="field">
        <span>Status</span>
        <div class="chips">
          {([
            ['current', 'Current', 'var(--gold)'],
            ['planned', 'Planned', 'var(--sky)'],
            ['done', 'Completed', 'var(--mint)'],
            ['dropped', 'Dropped', 'var(--faint)'],
          ] as const).map(([st, lbl, col]) => (
            <button type="button" class={`chip ${f.status === st ? 'on' : ''}`} style={`--c:${col}`} onClick={() => setF({ ...f, status: st })}>
              {lbl}
            </button>
          ))}
        </div>
      </div>
      <button type="button" class="btn primary block" onClick={save}>
        Save
      </button>
      {f.id && !confirmDelete && (
        <button
          type="button"
          class="btn ghost danger block"
          style="margin-top:8px"
          onClick={() => setConfirmDelete(true)}
        >
          <Icon name="trash" size={18} /> Delete
        </button>
      )}
      {f.id && confirmDelete && (
        <div class="card" style="margin-top:10px;padding:12px;border-color:var(--danger)">
          <p class="small" style="margin:0 0 10px">Delete {f.code}?</p>
          <div class="row" style="gap:8px;justify-content:flex-end">
            <button type="button" class="btn ghost sm" onClick={() => setConfirmDelete(false)}>Cancel</button>
            <button
              type="button"
              class="btn primary sm"
              style="background:var(--danger);color:var(--on-accent)"
              onClick={async () => {
                setConfirmDelete(false)
                try {
                  await dropRow('courses', f.id!)
                  onClose()
                } catch {
                  /* toast shown */
                }
              }}
            >
              Delete
            </button>
          </div>
        </div>
      )}
    </Sheet>
  )
}

/** One class tile on the overview: ring shows known work / term progress; grade shows once finalized. */
function ClassTile({ c, i, nextDate }: { c: Course; i: number; nextDate?: KeyDate }) {
  const w = useWork(c.code)
  const meta = parseMeta(c.meta)
  const t0 = today()
  const late = w.open.filter((t) => t.due_date && t.due_date < t0).length
  const pct = w.total ? w.done / w.total : termPct(c) ?? 0
  const color = meta.color || tint(i)
  const nextTask = w.open.filter((x) => x.due_date).sort((a, b) => a.due_date!.localeCompare(b.due_date!))[0]
  return (
    <a class="ctile" href={`#/school/c-${codeSlug(c.code)}`} style={`--c:${color}`}>
      <div class="row between" style="gap:6px">
        <div class="row" style="gap:6px;min-width:0">
          {meta.icon && (
            <span style={`color:${color};display:inline-flex`}>
              <Icon name={meta.icon} size={15} />
            </span>
          )}
          <b>{c.code}</b>
          {c.credits != null && <span class="faint tiny">{c.credits} cr</span>}
        </div>
        {c.grade ? <span class="ctile-grade">{c.grade}</span> : <Ring value={pct} size={32} stroke={4} color={color} />}
      </div>
      <div class="ellipsis muted small">{c.name || c.term}</div>
      {(meta.room || c.meets) && <div class="faint tiny ellipsis">{meta.room ? `${shortMeets(c.meets) ? `${shortMeets(c.meets)} · ` : ''}${meta.room}` : shortMeets(c.meets)}</div>}
      <div class="c-meta">
        {nextDate ? (
          <span style={nextDate.kind === 'exam' ? 'color:var(--pink)' : undefined}>
            {nextDate.kind === 'exam' ? 'Exam ' : ''}
            {fmtShort(nextDate.day)} · {nextDate.title}
          </span>
        ) : late ? (
          <span style="color:var(--coral)">
            {late} late{w.open.length > late ? ` · ${w.open.length} open` : ''}
          </span>
        ) : nextTask ? (
          <span>
            Next {fmtShort(nextTask.due_date!)} · {w.open.length} open
          </span>
        ) : w.total ? (
          <span>
            {w.done} of {w.total} done{w.open.length ? ` · ${w.open.length} open` : ''}
          </span>
        ) : (
          <span>{c.status === 'planned' ? c.term : `${Math.round(pct * 100)}% of term`}</span>
        )}
      </div>
    </a>
  )
}

// ---------- overview ----------
function Overview() {
  const courses = useRows<Course>('courses') ?? []
  const reqs = useRows<Req>('degree_reqs')
  const [kd] = useKeyDates()
  const metrics = useStore((s) => s.metrics)
  const logs = useStore((s) => s.logs)

  const liveCourses = courses.filter((c) => c.status !== 'dropped')
  const termNames = [...new Set(liveCourses.map((c) => c.term).filter(Boolean))].sort((a, b) => {
    const aCur = liveCourses.some((c) => c.term === a && c.status === 'current')
    const bCur = liveCourses.some((c) => c.term === b && c.status === 'current')
    if (aCur !== bCur) return aCur ? -1 : 1
    const aPlan = liveCourses.some((c) => c.term === a && c.status === 'planned')
    const bPlan = liveCourses.some((c) => c.term === b && c.status === 'planned')
    if (aPlan !== bPlan) return aPlan ? -1 : 1
    return termRank(a).localeCompare(termRank(b))
  })
  const defaultTerm = termNames.find((tm) => liveCourses.some((c) => c.term === tm && c.status === 'current')) ?? termNames[0] ?? ''
  const [pickedTerm, setPickedTerm] = useState<string | null>(null)
  const [editCourse, setEditCourse] = useState<Partial<Course> | null>(null)
  const [confirmTerm, setConfirmTerm] = useState<string | null>(null)
  const activeTerm = pickedTerm && termNames.includes(pickedTerm) ? pickedTerm : defaultTerm
  const display = liveCourses.filter((c) => c.term === activeTerm)
  const isPlannedTerm = display.length > 0 && display.every((c) => c.status === 'planned')
  const totalCredits = display.reduce((a, c) => a + Number(c.credits ?? 0), 0)
  const pct = display.length ? termPct(display[0]) : null
  const left = display[0]?.ends_on ? daysUntil(display[0].ends_on) : null
  const startsIn = display[0]?.starts_on && display[0].starts_on > today() ? daysUntil(display[0].starts_on) : null

  const studyMetric = metrics.find((m) => m.key === 'study')
  const studyWeek = studyMetric ? dailySeries(studyMetric, logs, lastNDays(7)).reduce<number>((a, v) => a + (v ?? 0), 0) : 0

  const programs = [...new Set((reqs ?? []).map((r) => r.program).filter(Boolean))]
  const main = (reqs ?? []).filter((r) => r.program === programs[0])
  const upcomingPlanned = termNames.filter((tm) => tm !== activeTerm && liveCourses.some((c) => c.term === tm && c.status === 'planned'))

  const t0 = today()
  const nextForCourse = (code: string) =>
    (kd ?? [])
      .filter((k) => !k.done && k.day >= t0 && norm(k.course) === norm(code))
      .sort((a, b) => a.day.localeCompare(b.day))[0]

  function activateTerm(term: string) {
    setConfirmTerm(term)
  }

  async function runActivateTerm(term: string) {
    setConfirmTerm(null)
    try {
      const toDone = liveCourses.filter((c) => c.status === 'current' && c.term !== term)
      const toStart = liveCourses.filter((c) => c.term === term && c.status !== 'current')
      await Promise.all([
        ...toDone.map((c) => patchRow('courses', c.id, { status: 'done' })),
        ...toStart.map((c) => patchRow('courses', c.id, { status: 'current' })),
      ])
      toast(`${term} is now active`)
    } catch {
      /* toast shown */
    }
  }

  return (
    <>
      <section class="card edu-hero" style="--accent:var(--lilac)">
        <div class="row between" style="gap:8px;align-items:flex-start">
          <div style="min-width:0">
            <div class="faint tiny">{activeTerm || 'Current term'}{isPlannedTerm ? ' · Planned' : ''}</div>
            <h2>
              {startsIn != null
                ? `Starts in ${startsIn} days`
                : pct != null
                  ? `${Math.round(pct * 100)}% through the term`
                  : display.length
                    ? activeTerm
                    : 'No classes added yet'}
            </h2>
          </div>
          <div class="row" style="gap:6px;flex-wrap:wrap;justify-content:flex-end">
            {totalCredits > 0 && (
              <span class="pill" style="--c:var(--lilac)">
                {totalCredits} cr · {display.length} classes
              </span>
            )}
            <button type="button" class="btn ghost sm" onClick={() => setEditCourse({ term: activeTerm || 'Winter 2027', status: isPlannedTerm ? 'planned' : 'current' })}>
              <Icon name="plus" size={14} /> Course
            </button>
          </div>
        </div>

        {pct != null && startsIn == null && (
          <div class="progress" style="margin-top:12px">
            <i style={`width:${pct * 100}%`} />
          </div>
        )}

        <div class="row between wrap" style="margin-top:10px;gap:8px">
          <div class="row wrap" style="gap:8px">
            {left != null && left >= 0 && startsIn == null && <span class="faint tiny">{left} days left</span>}
            {studyMetric && studyWeek > 0 && <span class="faint tiny">· {fmtValue(studyMetric, studyWeek)} studied (7d)</span>}
          </div>
          {isPlannedTerm && (
            <button type="button" class="btn sm" onClick={() => activateTerm(activeTerm)}>
              Activate {activeTerm}
            </button>
          )}
        </div>

        {termNames.length > 1 && (
          <div class="chips scroll" style="margin-top:12px">
            {termNames.map((tm) => (
              <button type="button" class={`chip small ${activeTerm === tm ? 'on' : ''}`} onClick={() => setPickedTerm(tm)}>
                {tm}
              </button>
            ))}
          </div>
        )}
      </section>

      {display.length > 0 && (
        <div class="ctiles">
          {display.map((c, i) => (
            <ClassTile c={c} i={i} nextDate={nextForCourse(c.code)} />
          ))}
        </div>
      )}

      {upcomingPlanned.map((tm) => {
        const list = liveCourses.filter((c) => c.term === tm)
        const cr = list.reduce((a, c) => a + Number(c.credits ?? 0), 0)
        return (
          <details class="acc">
            <summary>
              <span class="acc-title">Up next: {tm}</span>
              <span class="faint small" style="margin-left:auto">
                {list.length} classes · {cr} cr
              </span>
            </summary>
            <div class="acc-body">
              {list.map((c) => (
                <a class="edu-row" href={`#/school/c-${codeSlug(c.code)}`}>
                  <span class="grow" style="min-width:0">
                    <div>
                      <b>{c.code}</b> <span class="muted">{c.name}</span>
                    </div>
                    {(c.meets || c.instructor) && (
                      <div class="faint tiny ellipsis">{[shortMeets(c.meets), c.instructor].filter(Boolean).join(' · ')}</div>
                    )}
                  </span>
                  {c.credits != null && <span class="faint small">{c.credits} cr</span>}
                </a>
              ))}
            </div>
          </details>
        )
      })}

      <SchoolPanel />
      {reqs && main.length > 0 && <Journey reqs={main} />}
      {programs.map((prog, idx) => {
        const list = (reqs ?? []).filter((r) => r.program === prog && r.grp !== 'Open items')
        const done = list.filter((r) => r.status === 'done' || r.status === 'waived').reduce((a, r) => a + Number(r.credits ?? 0), 0)
        const inProg = list.filter((r) => r.status === 'in_progress').reduce((a, r) => a + Number(r.credits ?? 0), 0)
        const totalCr = list.reduce((a, r) => a + Number(r.credits ?? 0), 0)
        const openN = (reqs ?? []).filter((r) => r.program === prog && (r.status === 'open' || r.status === 'pending')).length
        return (
          <a class="card prompt" href={`#/school/degree?prog=${encodeURIComponent(prog)}`} style={`--accent:${idx === 0 ? 'var(--gold)' : 'var(--sky)'}`}>
            <span class="orb">
              <Icon name="degree" size={22} />
            </span>
            <span class="grow">
              <h3>{prog}</h3>
              <p class="muted small">
                {done} of {totalCr} credits done{inProg ? `, ${inProg} in progress` : ''}
                {openN ? ` · ${openN} open item${openN === 1 ? '' : 's'}` : ''}
              </p>
            </span>
            <Icon name="chev" />
          </a>
        )
      })}

      <CourseSheet value={editCourse} onClose={() => setEditCourse(null)} />
      <Sheet open={!!confirmTerm} onClose={() => setConfirmTerm(null)} title={`Activate ${confirmTerm ?? ''}?`}>
        <p class="muted small" style="margin:0 0 16px">
          This marks prior active courses as done and sets {confirmTerm} courses as current.
        </p>
        <div class="row" style="gap:8px;justify-content:flex-end">
          <button type="button" class="btn ghost" onClick={() => setConfirmTerm(null)}>Cancel</button>
          <button type="button" class="btn primary" onClick={() => confirmTerm && runActivateTerm(confirmTerm)}>Activate term</button>
        </div>
      </Sheet>
    </>
  )
}

function Journey({ reqs }: { reqs: Req[] }) {
  const schools = useRows<School>('edu_schools')
  const hist = useRows<HistCourse>('edu_courses')
  const items = reqs.filter((r) => r.grp !== 'Open items')
  const sum = (f: (r: Req) => boolean) => items.filter(f).reduce((a, r) => a + Number(r.credits ?? 0), 0)
  const done = sum((r) => r.status === 'done' || r.status === 'waived')
  const now = sum((r) => r.status === 'in_progress')
  const later = sum((r) => r.status === 'planned' || r.status === 'pending')
  const need = sum((r) => r.status === 'needed')
  const total = done + now + later + need
  if (!total) return null
  const college = (schools ?? []).filter((s) => s.kind !== 'high_school')
  const past = (hist ?? []).filter((h) => college.some((s) => s.id === h.school_id))
  const g = gpa(past)
  const seg = (v: number, c: string) => <i style={`width:${(v / total) * 100}%;background:${c}`} />
  return (
    <section class="card">
      <div class="row between">
        <h2>{Math.round(((done + now) / total) * 100)}% of the way</h2>
        <a class="faint small" href="#/school/history">
          History
        </a>
      </div>
      <div class="stackbar" style="margin:12px 0 8px">
        {seg(done, 'var(--mint)')}
        {seg(now, 'var(--sky)')}
        {seg(later, 'var(--lilac)')}
      </div>
      <div class="legend">
        <span><i class="dot" style="background:var(--mint)" />{done} done</span>
        <span><i class="dot" style="background:var(--sky)" />{now} this term</span>
        <span><i class="dot" style="background:var(--lilac)" />{later} planned</span>
        <span><i class="dot" style="background:var(--faint)" />{need} to go</span>
      </div>
      {(past.length > 0 || g != null) && (
        <p class="faint small" style="margin-top:8px">
          {past.length} college courses behind you{g != null ? `, ${g.toFixed(2)} GPA across them` : ''}.
        </p>
      )}
    </section>
  )
}

// ---------- one class ----------
/** Progressive per-course customization sheet: color, icon, room, office hours, instructor email, and quick links. */
function CourseMetaSheet({
  course,
  fallbackColor,
  onClose,
}: {
  course: Course | null
  fallbackColor: string
  onClose: () => void
}) {
  const [m, setM] = useState<CourseMeta>({})
  const [lnkLabel, setLnkLabel] = useState('')
  const [lnkUrl, setLnkUrl] = useState('')

  useEffect(() => {
    if (course) {
      setM(parseMeta(course.meta))
      setLnkLabel('')
      setLnkUrl('')
    }
  }, [course?.id])

  if (!course) return <Sheet open={false} onClose={onClose}>{null}</Sheet>

  async function save() {
    if (!course?.id) {
      toast('Save the course to your term first')
      return
    }
    const cleanLinks = (m.links ?? []).filter((l) => l.label.trim() && l.url.trim())
    const next: CourseMeta = {
      ...(m.color ? { color: m.color } : {}),
      ...(m.icon ? { icon: m.icon } : {}),
      ...(m.room?.trim() ? { room: m.room.trim() } : {}),
      ...(m.office_hours?.trim() ? { office_hours: m.office_hours.trim() } : {}),
      ...(m.instructor_email?.trim() ? { instructor_email: m.instructor_email.trim() } : {}),
      ...(m.canvas_url?.trim() ? { canvas_url: m.canvas_url.trim() } : {}),
      ...(m.syllabus_url?.trim() ? { syllabus_url: m.syllabus_url.trim() } : {}),
      ...(cleanLinks.length ? { links: cleanLinks } : {}),
    }
    try {
      await patchRow('courses', course.id, { meta: Object.keys(next).length ? next : null })
      toast('Course look & links saved')
      onClose()
    } catch {
      /* toast shown */
    }
  }

  function addCustomLink() {
    const label = lnkLabel.trim()
    const url = lnkUrl.trim()
    if (!label || !url) return
    setM({ ...m, links: [...(m.links ?? []), { label, url }] })
    setLnkLabel('')
    setLnkUrl('')
  }

  const activeCol = m.color || fallbackColor

  return (
    <Sheet open={!!course} onClose={onClose} title={`Customize ${course.code}`}>
      <div class="field">
        <span>Accent color</span>
        <div class="chips">
          {META_COLORS.map(([col, label]) => (
            <button
              type="button"
              class={`chip small ${(m.color ?? activeCol) === col ? 'on' : ''}`}
              style={`--c:${col}`}
              onClick={() => setM({ ...m, color: col })}
            >
              <i class="dot" style={`background:${col}`} />
              {label}
            </button>
          ))}
        </div>
      </div>

      <div class="field">
        <span>Course icon</span>
        <div class="chips">
          {META_ICONS.map((ic) => (
            <button
              type="button"
              class={`chip small ${(m.icon || 'school') === ic ? 'on' : ''}`}
              style={`--c:${activeCol}`}
              onClick={() => setM({ ...m, icon: ic })}
            >
              <Icon name={ic} size={14} />
            </button>
          ))}
        </div>
      </div>

      <div class="row">
        <label class="field grow">
          <span>Classroom / Room</span>
          <input class="input" placeholder="Hall 201" value={m.room ?? ''} onInput={(e) => setM({ ...m, room: (e.target as HTMLInputElement).value })} />
        </label>
        <label class="field grow">
          <span>Office hours</span>
          <input class="input" placeholder="Thu 2-4 PM" value={m.office_hours ?? ''} onInput={(e) => setM({ ...m, office_hours: (e.target as HTMLInputElement).value })} />
        </label>
      </div>

      <label class="field">
        <span>Instructor email</span>
        <input class="input" type="email" placeholder="prof@university.edu" value={m.instructor_email ?? ''} onInput={(e) => setM({ ...m, instructor_email: (e.target as HTMLInputElement).value })} />
      </label>

      <div class="row">
        <label class="field grow">
          <span>Canvas URL</span>
          <input class="input" type="url" placeholder="https://lms.university.edu/…" value={m.canvas_url ?? ''} onInput={(e) => setM({ ...m, canvas_url: (e.target as HTMLInputElement).value })} />
        </label>
        <label class="field grow">
          <span>Syllabus URL</span>
          <input class="input" type="url" placeholder="https://drive.google.com/…" value={m.syllabus_url ?? ''} onInput={(e) => setM({ ...m, syllabus_url: (e.target as HTMLInputElement).value })} />
        </label>
      </div>

      <div class="field">
        <span>Quick resource links</span>
        {(m.links ?? []).length > 0 && (
          <div class="chips" style="margin-bottom:8px">
            {(m.links ?? []).map((l, idx) => (
              <button
                type="button"
                class="chip small on"
                style={`--c:${activeCol}`}
                onClick={() => setM({ ...m, links: (m.links ?? []).filter((_, j) => j !== idx) })}
              >
                {l.label} <Icon name="x" size={11} />
              </button>
            ))}
          </div>
        )}
        <div class="row" style="gap:6px">
          <input class="input" style="width:36%" placeholder="Label" value={lnkLabel} onInput={(e) => setLnkLabel((e.target as HTMLInputElement).value)} />
          <input class="input grow" placeholder="https://…" value={lnkUrl} onInput={(e) => setLnkUrl((e.target as HTMLInputElement).value)} />
          <button type="button" class="btn sm" onClick={addCustomLink}>
            Add
          </button>
        </div>
      </div>

      <button type="button" class="btn primary block" onClick={save}>
        Save customization
      </button>
    </Sheet>
  )
}

function ClassPage({ slug }: { slug: string }) {
  const courses = useRows<Course>('courses')
  const eduArea = useStore((s) => s.areas.find((a) => a.key === 'education'))
  const notes = useStore((s) => s.notes)
  const [kd] = useKeyDates()
  const [edit, setEdit] = useState<Task | null>(null)
  const [editCourse, setEditCourse] = useState<Partial<Course> | null>(null)
  const [customizeCourse, setCustomizeCourse] = useState<Course | null>(null)
  const [editDate, setEditDate] = useState<Partial<KeyDate> | null>(null)
  const timer = useStudyTimer()

  const i = (courses ?? []).findIndex((x) => norm(x.code) === norm(slug))
  const c = i >= 0 ? courses![i] : undefined
  const code = c?.code ?? slug.replace(/-/g, ' ')
  const meta = parseMeta(c?.meta)
  const work = useWork(code)
  const openT = work.open.sort((a, b) => (a.due_date ?? '9').localeCompare(b.due_date ?? '9'))
  const doneT = work.doneTasks.sort((a, b) => (b.completed_at ?? '').localeCompare(a.completed_at ?? ''))
  const dates = (kd ?? []).filter((k) => norm(k.course) === norm(code) && (k.day >= today() || !k.done)).sort((a, b) => a.day.localeCompare(b.day))
  const nowMs = Date.now()
  const upcomingCanvas = work.canvas
    .filter((ev) => Date.parse(ev.starts_at) >= nowMs)
    .sort((a, b) => Date.parse(a.starts_at) - Date.parse(b.starts_at))
    .slice(0, 8)
  const color = meta.color || (i >= 0 ? tint(i) : 'var(--lilac)')
  const ico = meta.icon || 'school'
  const t0 = today()

  const codeNorm = norm(code)
  const slugCode = codeSlug(code).toLowerCase()
  const courseNotes = notes.filter((n) => {
    const hay = `${n.title ?? ''} ${n.body ?? ''}`.toUpperCase()
    const tagMatch = (n.tags ?? []).some((tg) => tg.toLowerCase() === slugCode || norm(tg) === codeNorm)
    return tagMatch || hay.includes(code.toUpperCase()) || hay.includes(codeNorm)
  })

  const quickLinks: { label: string; url: string }[] = [
    ...(meta.canvas_url ? [{ label: 'Canvas', url: meta.canvas_url }] : []),
    ...(meta.syllabus_url ? [{ label: 'Syllabus', url: meta.syllabus_url }] : []),
    ...(meta.instructor_email ? [{ label: `Email instructor`, url: `mailto:${meta.instructor_email}` }] : []),
    ...(meta.links ?? []),
  ]

  const activeTimerForCourse = timer.active && norm(timer.courseCode) === codeNorm

  return (
    <>
      <PageHead
        title={code}
        sub={c?.name ?? undefined}
        back="#/school"
        icon={ico}
        color={color}
        action={
          <div class="row" style="gap:6px">
            {c && (
              <button type="button" class="btn ghost sm" onClick={() => setCustomizeCourse(c)} title="Customize course theme & links">
                <Icon name="gear" size={14} /> Style
              </button>
            )}
            <button type="button" class="btn ghost sm" onClick={() => setEditCourse(c ?? { code, status: 'planned' })}>
              {c ? 'Edit' : '+ Course'}
            </button>
          </div>
        }
      />

      {c && (
        <section class="course-banner" style={`--c:${color}`}>
          <div class="row between wrap" style="gap:10px;align-items:flex-start">
            <div class="row" style="gap:10px">
              <div class="badge" style={`width:40px;height:40px;border-radius:14px;--c:${color}`}>
                <Icon name={ico} size={20} />
              </div>
              <div>
                <div class="row" style="gap:8px;flex-wrap:wrap">
                  <b style="font-size:16px">{c.name || c.code}</b>
                  <span class="pill" style={`--c:${color}`}>
                    {c.status === 'current' ? 'Active' : c.status}
                  </span>
                </div>
                <div class="faint tiny" style="margin-top:3px">
                  {[c.term, meta.room || shortMeets(c.meets), meta.office_hours ? `Office hours: ${meta.office_hours}` : null].filter(Boolean).join(' · ')}
                </div>
              </div>
            </div>
          </div>

          <div class="stats3" style="margin:14px 0 0">
            <div>
              <b>{work.total ? `${work.done}/${work.total}` : '–'}</b>
              <span>items completed</span>
            </div>
            <div>
              <b>{termPct(c) != null ? Math.round(termPct(c)! * 100) : '–'}%</b>
              <span>through term</span>
            </div>
            <div>
              <b>{c.grade || (c.credits ?? '–')}</b>
              <span>{c.grade ? 'final grade' : 'credits'}</span>
            </div>
          </div>

          {quickLinks.length > 0 && (
            <div class="chips" style="margin-top:12px">
              {quickLinks.map((ql) => (
                <a class="chip small" href={ql.url} target="_blank" rel="noopener noreferrer" style={`--c:${color}`}>
                  <Icon name="external" size={12} /> {ql.label}
                </a>
              ))}
            </div>
          )}
        </section>
      )}

      {/* Study timer (progressive & floating pill across views) */}
      <details class="acc" open={activeTimerForCourse}>
        <summary>
          <Icon name="timer" size={17} />
          <span class="acc-title">Focus study timer</span>
          {activeTimerForCourse ? (
            <span class="pill" style={`margin-left:auto;--c:${color}`}>
              {fmtTimerClock(timer.elapsedSec)}
            </span>
          ) : (
            <span class="faint small" style="margin-left:auto">
              Log to Study metric
            </span>
          )}
        </summary>
        <div class="acc-body">
          {activeTimerForCourse ? (
            <div class="timer-card" style={`--c:${color}`}>
              <div class="faint tiny">
                {timer.mode === 'pomodoro25' ? '25m Pomodoro' : timer.mode === 'pomodoro50' ? '50m Deep focus' : 'Open stopwatch'} · {code}
              </div>
              <div class="timer-clock">
                {fmtTimerClock(timer.mode !== 'stopwatch' ? (timer.remainingSec ?? 0) : timer.elapsedSec)}
              </div>
              <div class="row wrap" style="justify-content:center;gap:8px;margin-top:12px">
                <button
                  type="button"
                  class="btn sm"
                  onClick={() => (timer.running ? pauseStudyTimer() : resumeStudyTimer())}
                >
                  <Icon name={timer.running ? 'pause' : 'play'} size={14} />{' '}
                  {timer.running ? 'Pause' : 'Resume'}
                </button>
                <button
                  type="button"
                  class="btn primary sm"
                  onClick={() => {
                    haptic()
                    void stopAndLogStudyTimer()
                  }}
                >
                  <Icon name="stop" size={14} /> Finish &amp; log
                </button>
                <button type="button" class="btn ghost sm" onClick={discardStudyTimer}>
                  Discard
                </button>
              </div>
            </div>
          ) : (
            <div class="row wrap" style="gap:8px;padding:4px 0">
              <button
                type="button"
                class="btn primary sm"
                onClick={() => {
                  haptic()
                  startStudyTimer('pomodoro25', code, c?.name ?? null)
                }}
              >
                <Icon name="play" size={14} /> 25m Pomodoro
              </button>
              <button
                type="button"
                class="btn sm"
                onClick={() => {
                  haptic()
                  startStudyTimer('pomodoro50', code, c?.name ?? null)
                }}
              >
                <Icon name="play" size={14} /> 50m Deep Focus
              </button>
              <button
                type="button"
                class="btn ghost sm"
                onClick={() => {
                  haptic()
                  startStudyTimer('stopwatch', code, c?.name ?? null)
                }}
              >
                <Icon name="timer" size={14} /> Stopwatch
              </button>
            </div>
          )}
        </div>
      </details>

      {/* Assignments & coursework drawer */}
      <details class="acc" open>
        <summary>
          <Icon name="tasks" size={17} />
          <span class="acc-title">Assignments &amp; coursework</span>
          <span class="faint small" style="margin-left:auto">
            {openT.length} open
          </span>
        </summary>
        <div class="acc-body">
          <div style="margin-top:8px">
            <AddTask defaults={{ area_id: eduArea?.id ?? null, tags: [codeSlug(code)], status: 'open' }} placeholder={`Add to ${code}…`} />
          </div>
          {openT.length > 0 ? (
            [...KINDS, { key: 'other', label: 'Other' }].map((k) => {
              const g = openT.filter((t) => kindOf(t) === k.key)
              return g.length ? (
                <div style="margin-bottom:10px">
                  <div class="faint tiny" style="font-weight:700;text-transform:uppercase;letter-spacing:0.06em;margin:8px 2px 4px">
                    {k.label} ({g.length})
                  </div>
                  {g.map((t) => (
                    <TaskRow t={t} onOpen={setEdit} />
                  ))}
                </div>
              ) : null
            })
          ) : (
            <p class="muted small" style="margin:4px 0">
              Nothing open for {code}. Add tasks above with “{code}” or #{codeSlug(code)}.
            </p>
          )}
        </div>
      </details>

      {/* Exams & Canvas */}
      <details class="acc" open={dates.length > 0 || upcomingCanvas.length > 0}>
        <summary>
          <Icon name="flame" size={17} />
          <span class="acc-title">Exams, key dates &amp; Canvas</span>
          <span class="faint small" style="margin-left:auto">
            {dates.length + upcomingCanvas.length}
          </span>
        </summary>
        <div class="acc-body">
          <div class="row between" style="margin:6px 0 8px">
            <span class="faint tiny">Important dates &amp; imported Canvas deadlines</span>
            <button type="button" class="btn ghost sm" onClick={() => setEditDate({ course: code, kind: 'exam', day: t0 })}>
              <Icon name="plus" size={14} /> Add date
            </button>
          </div>
          {dates.map((k) => (
            <div
              class={`edu-row tap ${k.done ? 'done' : ''}`}
              role="button"
              tabIndex={0}
              onClick={() => setEditDate(k)}
              onKeyDown={(ev) => {
                if (ev.target !== ev.currentTarget) return
                if (ev.key === 'Enter' || ev.key === ' ') {
                  ev.preventDefault()
                  setEditDate(k)
                }
              }}
            >
              <button
                type="button"
                class={`check sm${k.done ? ' on' : ''}`}
                aria-label={k.done ? 'Mark not done' : 'Mark done'}
                onClick={(ev) => {
                  ev.stopPropagation()
                  haptic()
                  patchRow('key_dates', k.id, { done: !k.done }).catch(() => {})
                }}
              >
                {k.done && <Icon name="check" size={12} />}
              </button>
              <span class="grow">
                {k.title}
                {k.kind === 'exam' && (
                  <span class="pill" style="--c:var(--pink);margin-left:6px">
                    Exam
                  </span>
                )}
              </span>
              <span class="faint small" style={k.day < t0 && !k.done ? 'color:var(--coral)' : undefined}>
                {fmtDay(k.day)}
              </span>
            </div>
          ))}
          {upcomingCanvas.map((ev) => {
            const d = ev.all_day ? ev.starts_at.slice(0, 10) : dayKey(new Date(ev.starts_at))
            return (
              <div class="edu-row">
                <span class="due-src" title="From Canvas">
                  C
                </span>
                <span class="grow ellipsis">{ev.title.replace(/\s*\[[^\]]+\]\s*$/, '').replace(/^HW \| /, 'HW ')}</span>
                <span class="faint small">
                  {fmtWeekday(d)} {fmtShort(d)}
                </span>
              </div>
            )
          })}
          {!dates.length && !upcomingCanvas.length && <p class="faint small">No upcoming exams or key dates recorded.</p>}
        </div>
      </details>

      {/* Progressive Schedule, Instructor & Customization drawer */}
      <details class="acc">
        <summary>
          <Icon name="mapPin" size={17} />
          <span class="acc-title">Course schedule, instructor &amp; links</span>
          <span class="faint small" style="margin-left:auto">
            {meta.room || shortMeets(c?.meets ?? null) || 'Details'}
          </span>
        </summary>
        <div class="acc-body">
          <div class="muted small" style="display:grid;gap:6px;margin-top:6px">
            {c?.instructor && <div><b>Instructor:</b> {c.instructor}</div>}
            {meta.instructor_email && <div><b>Email:</b> <a href={`mailto:${meta.instructor_email}`}>{meta.instructor_email}</a></div>}
            {c?.meets && <div><b>Meets:</b> {c.meets}</div>}
            {meta.room && <div><b>Room:</b> {meta.room}</div>}
            {meta.office_hours && <div><b>Office hours:</b> {meta.office_hours}</div>}
            {(c?.starts_on || c?.ends_on) && (
              <div class="faint tiny">
                {c.term} · {c.starts_on ? `${fmtShort(c.starts_on)} – ${c.ends_on ? fmtShort(c.ends_on) : '…'}` : ''}
              </div>
            )}
          </div>
          {c && (
            <div class="row" style="gap:8px;margin-top:12px">
              <button type="button" class="btn sm" onClick={() => setCustomizeCourse(c)}>
                Customize look &amp; links
              </button>
              <button type="button" class="btn ghost sm" onClick={() => setEditCourse(c)}>
                Edit course details
              </button>
            </div>
          )}
        </div>
      </details>

      {/* Linked Course Notes */}
      <details class="acc">
        <summary>
          <Icon name="note" size={17} />
          <span class="acc-title">Linked notes &amp; study guides</span>
          <span class="faint small" style="margin-left:auto">
            {courseNotes.length}
          </span>
        </summary>
        <div class="acc-body">
          {courseNotes.length > 0 ? (
            courseNotes.map((n) => (
              <a class="task" href="#/notes" style="text-decoration:none;color:inherit">
                <div class="grow">
                  <div class="small" style="font-weight:700">{n.title || 'Untitled note'}</div>
                  <div class="faint tiny ellipsis">{(n.body ?? '').slice(0, 90)}</div>
                </div>
                <Icon name="chev" size={14} />
              </a>
            ))
          ) : (
            <p class="faint small" style="margin:6px 0">
              Mention <code>[[{code}]]</code> or tag a note with #{codeSlug(code)} to link study notes here.
            </p>
          )}
        </div>
      </details>

      {doneT.length > 0 && (
        <details class="acc">
          <summary>
            <Icon name="check" size={17} />
            <span class="acc-title">Completed tasks</span>
            <span class="faint small" style="margin-left:auto">
              {doneT.length}
            </span>
          </summary>
          <div class="acc-body">
            {doneT.slice(0, 15).map((t) => (
              <TaskRow t={t} onOpen={setEdit} />
            ))}
          </div>
        </details>
      )}

      <TaskSheet task={edit} onClose={() => setEdit(null)} />
      <CourseSheet value={editCourse} onClose={() => setEditCourse(null)} />
      <CourseMetaSheet course={customizeCourse} fallbackColor={color} onClose={() => setCustomizeCourse(null)} />
      <KeyDateSheet value={editDate} courses={courses ?? []} onClose={() => setEditDate(null)} />
    </>
  )
}

// ---------- degree plan ----------
const ST: Record<Req['status'], [string, string]> = {
  done: ['Done', 'var(--mint)'],
  waived: ['Waived', 'var(--mint)'],
  in_progress: ['In progress', 'var(--sky)'],
  planned: ['Planned', 'var(--lilac)'],
  needed: ['Still needed', 'var(--faint)'],
  pending: ['Not on audit yet', 'var(--gold)'],
  open: ['To sort out', 'var(--gold)'],
}

function Degree() {
  const reqs = useRows<Req>('degree_reqs')
  const initialProg = (() => {
    const q = location.hash.split('?')[1]
    return q ? new URLSearchParams(q).get('prog') : null
  })()
  const [pick, setProg] = useState<string | null>(initialProg)
  const [by, setBy] = useState<'group' | 'term'>('group')
  const [filterSt, setFilterSt] = useState<'all' | 'remaining' | 'in_progress' | 'planned' | 'done'>('all')
  const [q, setQ] = useState('')
  const [open, setOpen] = useState<Partial<Req> | null>(null)
  const [confirmDelReq, setConfirmDelReq] = useState(false)

  if (!reqs) return <div class="skeleton" />

  const programs = [...new Set(reqs.map((r) => r.program).filter(Boolean))]
  const prog = pick && programs.includes(pick) ? pick : programs[0] ?? 'B.S. Engineering'

  // Detect course codes shared across multiple programs (e.g. ENGR 330, MATH 215)
  const codeProgs = new Map<string, Set<string>>()
  for (const r of reqs) {
    if (!r.code) continue
    const k = norm(r.code.split('/')[0])
    if (!k) continue
    const set = codeProgs.get(k) ?? new Set()
    set.add(r.program)
    codeProgs.set(k, set)
  }

  const progStats = (p: string) => {
    const list = reqs.filter((r) => r.program === p && r.grp !== 'Open items')
    const d = list.filter((r) => r.status === 'done' || r.status === 'waived').reduce((a, r) => a + Number(r.credits ?? 0), 0)
    const tot = list.reduce((a, r) => a + Number(r.credits ?? 0), 0)
    return { done: d, total: tot }
  }

  const rows = reqs.filter((r) => r.program === prog)
  const items = rows.filter((r) => r.grp !== 'Open items')
  const todo = rows.filter((r) => r.grp === 'Open items' && r.status !== 'done')
  const sum = (f: (r: Req) => boolean) => items.filter(f).reduce((a, r) => a + Number(r.credits ?? 0), 0)
  const done = sum((r) => r.status === 'done' || r.status === 'waived')
  const inprog = sum((r) => r.status === 'in_progress')
  const plan = sum((r) => r.status === 'planned' || r.status === 'pending')
  const need = sum((r) => r.status === 'needed')
  const total = done + inprog + plan + need || 1
  const pct = Math.round(((done + inprog) / total) * 100)

  const scheduledTerms = [...new Set(items.filter((r) => r.term && r.status !== 'done' && r.status !== 'waived').map((r) => r.term!))].sort((a, b) =>
    termRank(a).localeCompare(termRank(b)),
  )
  const projectedFinish = scheduledTerms.length ? scheduledTerms[scheduledTerms.length - 1] : null

  const matchesFilter = (r: Req) => {
    if (filterSt === 'done' && r.status !== 'done' && r.status !== 'waived') return false
    if (filterSt === 'in_progress' && r.status !== 'in_progress') return false
    if (filterSt === 'planned' && r.status !== 'planned' && r.status !== 'pending') return false
    if (filterSt === 'remaining' && (r.status === 'done' || r.status === 'waived')) return false
    const query = q.trim().toLowerCase()
    if (!query) return true
    return [r.code, r.title, r.grp, r.term, r.notes].some((x) => x?.toLowerCase().includes(query))
  }

  const keyOf = (r: Req) => (by === 'group' ? r.grp : r.status === 'done' || r.status === 'waived' ? 'Done' : r.term ?? 'Not scheduled')
  const order = (k: string) => (k === 'Done' ? '0' : k === 'Not scheduled' ? '99999' : termRank(k))

  const groups = new Map<string, Req[]>()
  for (const r of items.filter(matchesFilter)) groups.set(keyOf(r), [...(groups.get(keyOf(r)) ?? []), r])
  const keys = [...groups.keys()]
  if (by === 'term') keys.sort((a, b) => order(a).localeCompare(order(b)))

  const termLoads = by === 'term'
    ? scheduledTerms.map((tm) => ({
        term: tm,
        cr: items.filter((r) => r.term === tm && r.status !== 'done' && r.status !== 'waived').reduce((a, r) => a + Number(r.credits ?? 0), 0),
      }))
    : []
  const maxTermCr = Math.max(18, ...termLoads.map((x) => x.cr))

  async function saveReq() {
    if (!open?.title?.trim()) return
    const payload = {
      program: open.program || prog || 'B.S. Engineering',
      grp: open.grp?.trim() || 'Major core',
      code: open.code?.trim() || null,
      title: open.title.trim(),
      credits: open.credits ?? null,
      status: open.status ?? 'needed',
      term: open.term?.trim() || null,
      grade: open.grade?.trim() || null,
      notes: open.notes?.trim() || null,
      sort: open.sort ?? reqs!.length + 1,
    }
    if (open.id) await patchRow('degree_reqs', open.id, payload).catch(() => {})
    else await addRow('degree_reqs', payload).catch(() => {})
    setOpen(null)
  }

  return (
    <>
      {programs.length > 1 && (
        <div class="chips" style="margin-bottom:12px">
          {programs.map((p) => {
            const st = progStats(p)
            return (
              <button type="button" class={`chip ${prog === p ? 'on' : ''}`} onClick={() => setProg(p)}>
                {p} · {st.done}/{st.total} cr
              </button>
            )
          })}
        </div>
      )}

      <section class="card edu-hero">
        <div class="row" style="gap:16px;align-items:center">
          <ProgressRing
            value={done + inprog}
            max={total}
            size={84}
            stroke={8}
            color="var(--mint)"
            label={`${prog} progress`}
            valueText={`${done} of ${total} credits done, ${inprog} in progress`}
          >
            <b style="font-size:18px">{pct}%</b>
            <span class="faint tiny">incl. term</span>
          </ProgressRing>
          <div class="grow" style="min-width:0">
            <h2>{done} of {total} credits</h2>
            <p class="muted small" style="margin-top:2px">
              {total - done} cr left{projectedFinish ? ` · target finish ${projectedFinish}` : ''}
            </p>
            <div class="sbar" style="margin:10px 0 8px">
              {[
                [done, 'var(--mint)'],
                [inprog, 'var(--sky)'],
                [plan, 'var(--lilac)'],
                [need, 'var(--surface-3)'],
              ].map(([v, c]) => (
                <i style={`width:${(Number(v) / total) * 100}%;background:${c}`} />
              ))}
            </div>
            <div class="legend" style="margin-top:4px;gap:10px">
              {[
                ['Done', done, 'var(--mint)'],
                ['In progress', inprog, 'var(--sky)'],
                ['Planned', plan, 'var(--lilac)'],
                ['Needed', need, 'var(--faint)'],
              ].map(([l, v, c]) => (
                <span>
                  <i class="dot" style={`background:${c}`} />
                  {l} {v}
                </span>
              ))}
            </div>
          </div>
        </div>
      </section>

      {todo.length > 0 && (
        <Card title="To sort out" icon="bolt" accent="var(--gold)">
          {todo.map((r) => (
            <div
              class="req tap"
              role="button"
              tabIndex={0}
              onClick={() => { setConfirmDelReq(false); setOpen(r) }}
              onKeyDown={(e) => {
                if (e.target !== e.currentTarget) return
                if (e.key === 'Enter' || e.key === ' ') {
                  e.preventDefault()
                  setConfirmDelReq(false)
                  setOpen(r)
                }
              }}
            >
              <button
                type="button"
                class="check sm"
                aria-label={`Mark ${r.title} sorted`}
                onClick={(e) => {
                  e.stopPropagation()
                  haptic()
                  patchRow('degree_reqs', r.id, { status: 'done' })
                    .then(() => toast(`Sorted: ${r.title}`))
                    .catch(() => {})
                }}
              />
              <span class="grow" style="min-width:0">
                <div>{r.title}</div>
                {r.notes && <div class="faint small">{r.notes}</div>}
              </span>
              <Icon name="chev" size={16} />
            </div>
          ))}
        </Card>
      )}

      <div class="row between wrap" style="margin:4px 0 10px;gap:8px">
        <div class="chips">
          <button type="button" class={`chip ${by === 'group' ? 'on' : ''}`} onClick={() => setBy('group')}>
            By requirement
          </button>
          <button type="button" class={`chip ${by === 'term' ? 'on' : ''}`} onClick={() => setBy('term')}>
            By term
          </button>
        </div>
        <button
          type="button"
          class="btn ghost sm"
          onClick={() => { setConfirmDelReq(false); setOpen({ program: prog || 'B.S. Engineering', grp: 'Major core', status: 'needed', credits: 3 }) }}
        >
          <Icon name="plus" size={15} /> Add
        </button>
      </div>

      <div class="row wrap" style="gap:8px;margin-bottom:12px">
        <input
          class="input grow"
          type="search"
          placeholder="Filter course code, title, or notes…"
          value={q}
          onInput={(e) => setQ((e.target as HTMLInputElement).value)}
          style="min-width:180px;padding:9px 12px"
        />
        <div class="chips" style="flex-wrap:wrap">
          {([
            ['all', 'All'],
            ['remaining', 'Remaining'],
            ['in_progress', 'In progress'],
            ['planned', 'Planned'],
            ['done', 'Done'],
          ] as const).map(([k, lbl]) => (
            <button type="button" class={`chip small ${filterSt === k ? 'on' : ''}`} onClick={() => setFilterSt(k)}>
              {lbl}
            </button>
          ))}
        </div>
      </div>

      {by === 'term' && termLoads.length > 0 && (
        <section class="card" style="padding:12px 14px">
          <div class="faint tiny" style="margin-bottom:8px">
            Credits per upcoming term (flagging 16+ cr loads)
          </div>
          <div class="term-bars">
            {termLoads.map((tl) => {
              const heavy = tl.cr >= 16
              return (
                <div class="term-bar-row">
                  <span class="small muted">{tl.term}</span>
                  <span class="progress grow">
                    <i style={`width:${Math.min(100, (tl.cr / maxTermCr) * 100)}%;background:${heavy ? 'var(--gold)' : 'var(--lilac)'}`} />
                  </span>
                  <span class="small" style={heavy ? 'color:var(--gold-text);font-weight:650' : undefined}>
                    {tl.cr} cr
                  </span>
                </div>
              )
            })}
          </div>
        </section>
      )}

      {keys.map((k) => {
        const g = groups.get(k)!
        const cr = g.reduce((a, r) => a + Number(r.credits ?? 0), 0)
        const gDone = g.filter((r) => r.status === 'done' || r.status === 'waived').reduce((a, r) => a + Number(r.credits ?? 0), 0)
        const allDone = g.every((r) => r.status === 'done' || r.status === 'waived')
        const shouldOpen = !allDone || !!q.trim() || filterSt === 'done'
        return (
          <details class="acc" open={shouldOpen}>
            <summary>
              <span class="acc-title">{k}</span>
              <span class="faint small" style="margin-left:auto">
                {allDone ? `✓ ${cr} cr` : `${gDone}/${cr} cr`}
              </span>
            </summary>
            <div class="acc-body">
              {g.map((r) => {
                const isShared = r.code ? (codeProgs.get(norm(r.code.split('/')[0]))?.size ?? 0) > 1 : false
                return (
                  <button type="button" class="req" onClick={() => setOpen(r)}>
                    <i class="dot" style={`background:${ST[r.status][1]}`} />
                    <span class="grow" style="min-width:0">
                      <div>
                        {r.code ? <b>{r.code} </b> : null}
                        <span class={r.status === 'done' || r.status === 'waived' ? 'faint' : 'muted'}>{r.title}</span>
                        {isShared && <span class="pill quiet" style="margin-left:6px;padding:1px 6px;font-size:10.5px">Shared</span>}
                      </div>
                      {(by === 'group' && r.term && r.status !== 'done') || r.grade || r.notes ? (
                        <div class="faint tiny ellipsis">
                          {[by === 'group' && r.status !== 'done' ? r.term : null, r.grade ? `Grade ${r.grade}` : null, r.notes].filter(Boolean).join(' · ')}
                        </div>
                      ) : null}
                    </span>
                    <span class="faint small">{r.credits ? `${r.credits}` : ''}</span>
                  </button>
                )
              })}
            </div>
          </details>
        )
      })}

      {!keys.length && (
        <div class="card soft">
          <p class="muted small">No requirements match that filter.</p>
        </div>
      )}

      <p class="faint tiny" style="margin:4px 6px 16px">
        Built from your degree plan ({programs.join(' + ')}). Tap a row to update status, term, or grade.
      </p>

      <Sheet open={!!open} onClose={() => setOpen(null)} title={open?.id ? open?.code || 'Requirement' : 'Add requirement'}>
        {open && (
          <>
            <label class="field">
              <span>Program</span>
              <input class="input" value={open.program ?? ''} onInput={(e) => setOpen({ ...open, program: (e.target as HTMLInputElement).value })} />
            </label>
            <div class="row">
              <label class="field" style="width:38%">
                <span>Code</span>
                <input class="input" placeholder="ECE 3300" value={open.code ?? ''} onInput={(e) => setOpen({ ...open, code: (e.target as HTMLInputElement).value || null })} />
              </label>
              <label class="field grow">
                <span>Group</span>
                <input class="input" placeholder="Major core" value={open.grp ?? ''} onInput={(e) => setOpen({ ...open, grp: (e.target as HTMLInputElement).value })} />
              </label>
            </div>
            <label class="field">
              <span>Title</span>
              <input class="input" value={open.title ?? ''} onInput={(e) => setOpen({ ...open, title: (e.target as HTMLInputElement).value })} />
            </label>
            <div class="row">
              <label class="field grow">
                <span>Credits</span>
                <input
                  class="input"
                  type="number"
                  inputMode="decimal"
                  value={open.credits ?? ''}
                  onInput={(e) => setOpen({ ...open, credits: (e.target as HTMLInputElement).value ? Number((e.target as HTMLInputElement).value) : null })}
                />
              </label>
              <label class="field grow">
                <span>Term</span>
                <input class="input" placeholder="Fall 2027" value={open.term ?? ''} onInput={(e) => setOpen({ ...open, term: (e.target as HTMLInputElement).value || null })} />
              </label>
              <label class="field" style="width:24%">
                <span>Grade</span>
                <input class="input" placeholder="A" value={open.grade ?? ''} onInput={(e) => setOpen({ ...open, grade: (e.target as HTMLInputElement).value || null })} />
              </label>
            </div>
            <div class="field">
              <span>Status</span>
              <div class="chips">
                {(Object.keys(ST) as Req['status'][])
                  .filter((s) => (open.grp === 'Open items' ? s === 'open' || s === 'done' : s !== 'open'))
                  .map((s) => (
                    <button type="button" class={`chip ${open.status === s ? 'on' : ''}`} style={`--c:${ST[s][1]}`} onClick={() => setOpen({ ...open, status: s })}>
                      {s === 'done' && open.grp === 'Open items' ? 'Sorted' : ST[s][0]}
                    </button>
                  ))}
              </div>
            </div>
            <label class="field">
              <span>Notes</span>
              <textarea class="input" rows={2} value={open.notes ?? ''} onInput={(e) => setOpen({ ...open, notes: (e.target as HTMLTextAreaElement).value || null })} />
            </label>
            <button type="button" class="btn primary block" onClick={saveReq}>
              Save
            </button>
            {open.id && !confirmDelReq && (
              <button
                type="button"
                class="btn ghost danger block"
                style="margin-top:8px"
                onClick={() => setConfirmDelReq(true)}
              >
                <Icon name="trash" size={18} /> Delete
              </button>
            )}
            {open.id && confirmDelReq && (
              <div class="card" style="margin-top:10px;padding:12px;border-color:var(--danger)">
                <p class="small" style="margin:0 0 10px">Delete this requirement?</p>
                <div class="row" style="gap:8px;justify-content:flex-end">
                  <button type="button" class="btn ghost sm" onClick={() => setConfirmDelReq(false)}>Cancel</button>
                  <button
                    type="button"
                    class="btn primary sm"
                    style="background:var(--danger);color:var(--on-accent)"
                    onClick={async () => {
                      const id = open.id!
                      setConfirmDelReq(false)
                      setOpen(null)
                      try {
                        await dropRow('degree_reqs', id)
                      } catch {
                        /* toast shown */
                      }
                    }}
                  >
                    Delete
                  </button>
                </div>
              </div>
            )}
          </>
        )}
      </Sheet>
    </>
  )
}

// ---------- history ----------
function SchoolEditSheet({ value, onClose }: { value: Partial<School> | null; onClose: () => void }) {
  const schools = useRows<School>('edu_schools') ?? []
  const [f, setF] = useState<Partial<School> | null>(null)
  useEffect(() => {
    setF(value ? { kind: 'university', ...value } : null)
  }, [value])
  if (!value || !f) return <Sheet open={false} onClose={onClose}>{null}</Sheet>

  async function save() {
    if (!f?.name?.trim()) return
    const payload = {
      name: f.name.trim(),
      kind: f.kind || 'university',
      started: f.started?.trim() || null,
      ended: f.ended?.trim() || null,
      credential: f.credential?.trim() || null,
      honors: f.honors?.trim() || null,
      gpa: f.gpa != null && f.gpa !== ('' as unknown) ? Number(f.gpa) : null,
      credits: f.credits != null && f.credits !== ('' as unknown) ? Number(f.credits) : null,
      notes: f.notes?.trim() || null,
      sort: f.sort ?? schools.length,
    }
    try {
      if (f.id) await patchRow('edu_schools', f.id, payload)
      else await addRow('edu_schools', payload)
      toast('School saved')
      onClose()
    } catch {
      /* toast shown */
    }
  }

  return (
    <Sheet open={!!value} onClose={onClose} title={f.id ? f.name || 'Edit school' : 'Add school'}>
      <label class="field">
        <span>School name</span>
        <input class="input" value={f.name ?? ''} onInput={(e) => setF({ ...f, name: (e.target as HTMLInputElement).value })} />
      </label>
      <div class="row">
        <label class="field grow">
          <span>Started</span>
          <input class="input" placeholder="Fall 2026" value={f.started ?? ''} onInput={(e) => setF({ ...f, started: (e.target as HTMLInputElement).value || null })} />
        </label>
        <label class="field grow">
          <span>Ended</span>
          <input class="input" placeholder="Current if blank" value={f.ended ?? ''} onInput={(e) => setF({ ...f, ended: (e.target as HTMLInputElement).value || null })} />
        </label>
      </div>
      <label class="field">
        <span>Degree / credential</span>
        <input class="input" value={f.credential ?? ''} onInput={(e) => setF({ ...f, credential: (e.target as HTMLInputElement).value || null })} />
      </label>
      <label class="field">
        <span>Honors</span>
        <input class="input" value={f.honors ?? ''} onInput={(e) => setF({ ...f, honors: (e.target as HTMLInputElement).value || null })} />
      </label>
      <div class="row">
        <label class="field grow">
          <span>GPA</span>
          <input
            class="input"
            type="number"
            step="0.01"
            inputMode="decimal"
            value={f.gpa ?? ''}
            onInput={(e) => setF({ ...f, gpa: (e.target as HTMLInputElement).value ? Number((e.target as HTMLInputElement).value) : null })}
          />
        </label>
        <label class="field grow">
          <span>Credits</span>
          <input
            class="input"
            type="number"
            step="0.5"
            inputMode="decimal"
            value={f.credits ?? ''}
            onInput={(e) => setF({ ...f, credits: (e.target as HTMLInputElement).value ? Number((e.target as HTMLInputElement).value) : null })}
          />
        </label>
      </div>
      <label class="field">
        <span>Notes</span>
        <textarea class="input" rows={2} value={f.notes ?? ''} onInput={(e) => setF({ ...f, notes: (e.target as HTMLTextAreaElement).value || null })} />
      </label>
      <button type="button" class="btn primary block" onClick={save}>
        Save
      </button>
    </Sheet>
  )
}

function HistCourseSheet({ value, schools, onClose }: { value: Partial<HistCourse> | null; schools: School[]; onClose: () => void }) {
  const [f, setF] = useState<Partial<HistCourse> | null>(null)
  const [confirmDelete, setConfirmDelete] = useState(false)
  useEffect(() => {
    setF(value ? { term_order: 10, credits: 3, ...value } : null)
    setConfirmDelete(false)
  }, [value])
  if (!value || !f) return <Sheet open={false} onClose={onClose}>{null}</Sheet>

  async function save() {
    if (!f?.title?.trim() || !f.school_id || !f.term?.trim()) return
    const payload = {
      school_id: f.school_id,
      term: f.term.trim(),
      term_order: Number(f.term_order ?? 10),
      code: f.code?.trim() || null,
      title: f.title.trim(),
      credits: f.credits != null && f.credits !== ('' as unknown) ? Number(f.credits) : null,
      grade: f.grade?.trim().toUpperCase() || null,
      note: f.note?.trim() || null,
    }
    try {
      if (f.id) await patchRow('edu_courses', f.id, payload)
      else await addRow('edu_courses', payload)
      toast('Transcript entry saved')
      onClose()
    } catch {
      /* toast shown */
    }
  }

  return (
    <Sheet open={!!value} onClose={onClose} title={f.id ? 'Edit past course' : 'Add past course'}>
      <label class="field">
        <span>School</span>
        <select class="input" value={f.school_id ?? ''} onChange={(e) => setF({ ...f, school_id: (e.target as HTMLSelectElement).value })}>
          {schools.map((s) => (
            <option value={s.id}>{s.name}</option>
          ))}
        </select>
      </label>
      <div class="row">
        <label class="field grow">
          <span>Term</span>
          <input class="input" placeholder="Summer 2026" value={f.term ?? ''} onInput={(e) => setF({ ...f, term: (e.target as HTMLInputElement).value })} />
        </label>
        <label class="field" style="width:28%">
          <span>Order</span>
          <input
            class="input"
            type="number"
            value={f.term_order ?? 10}
            onInput={(e) => setF({ ...f, term_order: Number((e.target as HTMLInputElement).value) || 0 })}
          />
        </label>
      </div>
      <div class="row">
        <label class="field" style="width:36%">
          <span>Code</span>
          <input class="input" placeholder="CHE 1510" value={f.code ?? ''} onInput={(e) => setF({ ...f, code: (e.target as HTMLInputElement).value || null })} />
        </label>
        <label class="field grow">
          <span>Course title</span>
          <input class="input" value={f.title ?? ''} onInput={(e) => setF({ ...f, title: (e.target as HTMLInputElement).value })} />
        </label>
      </div>
      <div class="row">
        <label class="field grow">
          <span>Credits</span>
          <input
            class="input"
            type="number"
            step="0.5"
            inputMode="decimal"
            value={f.credits ?? ''}
            onInput={(e) => setF({ ...f, credits: (e.target as HTMLInputElement).value ? Number((e.target as HTMLInputElement).value) : null })}
          />
        </label>
        <label class="field grow">
          <span>Grade</span>
          <input class="input" placeholder="A" value={f.grade ?? ''} onInput={(e) => setF({ ...f, grade: (e.target as HTMLInputElement).value || null })} />
        </label>
      </div>
      <button type="button" class="btn primary block" onClick={save}>
        Save
      </button>
      {f.id && !confirmDelete && (
        <button
          type="button"
          class="btn ghost danger block"
          style="margin-top:8px"
          onClick={() => setConfirmDelete(true)}
        >
          <Icon name="trash" size={18} /> Delete
        </button>
      )}
      {f.id && confirmDelete && (
        <div class="card" style="margin-top:10px;padding:12px;border-color:var(--danger)">
          <p class="small" style="margin:0 0 10px">Delete this transcript entry?</p>
          <div class="row" style="gap:8px;justify-content:flex-end">
            <button type="button" class="btn ghost sm" onClick={() => setConfirmDelete(false)}>Cancel</button>
            <button
              type="button"
              class="btn primary sm"
              style="background:var(--danger);color:var(--on-accent)"
              onClick={async () => {
                const id = f.id!
                setConfirmDelete(false)
                onClose()
                try {
                  await dropRow('edu_courses', id)
                } catch {
                  /* toast shown */
                }
              }}
            >
              Delete
            </button>
          </div>
        </div>
      )}
    </Sheet>
  )
}

function History() {
  const schools = useRows<School>('edu_schools')
  const rows = useRows<HistCourse>('edu_courses')
  const courses = useRows<Course>('courses')
  const [open, setOpen] = useState<string | null>(null)
  const [editSchool, setEditSchool] = useState<Partial<School> | null>(null)
  const [editHist, setEditHist] = useState<Partial<HistCourse> | null>(null)

  if (!schools || !rows) return <div class="skeleton" />
  const COL: Record<string, string> = { high_school: 'var(--sky)', community_college: 'var(--orange)', university: 'var(--lilac)', other: 'var(--mint)' }
  const terms: { key: string; label: string; school: School; gpa: number | null; rows: HistCourse[]; editable: boolean }[] = []
  for (const s of schools) {
    const mine = rows.filter((r) => r.school_id === s.id)
    const ts = [...new Set(mine.sort((a, b) => a.term_order - b.term_order).map((r) => r.term))]
    for (const t of ts) {
      const rs = mine.filter((r) => r.term === t)
      terms.push({ key: `${s.id}:${t}`, label: t, school: s, gpa: gpa(rs), rows: rs, editable: true })
    }
    if (s.kind === 'university') {
      for (const t of [...new Set((courses ?? []).filter((c) => (c.status === 'done' || !!c.grade) && c.grade).map((c) => c.term))]) {
        const rs = (courses ?? [])
          .filter((c) => c.term === t && c.grade)
          .map((c) => ({ id: c.id, school_id: s.id, term: t, term_order: 0, code: c.code, title: c.name ?? c.code, credits: c.credits, grade: c.grade, note: null }))
        terms.push({ key: `${s.id}:${t}`, label: t, school: s, gpa: gpa(rs), rows: rs, editable: false })
      }
    }
  }
  const graded = terms.filter((t) => t.gpa != null)
  const recent = graded.slice(-3)
  const recentGpa = recent.length ? gpa(recent.flatMap((t) => t.rows)) : null
  const collegeIds = new Set(schools.filter((s) => s.kind !== 'high_school').map((s) => s.id))
  const collegeTerms = terms.filter((t) => collegeIds.has(t.school.id))
  const collegeRows = collegeTerms.flatMap((t) => t.rows)
  const collegeGpa = gpa(collegeRows)
  const collegeCredits = collegeRows.reduce((a, r) => a + Number(r.credits ?? 0), 0)
  const hsGpa = schools.find((s) => s.kind === 'high_school')?.gpa ?? null
  const delta = collegeGpa != null && hsGpa != null ? collegeGpa - Number(hsGpa) : null
  const selectedKey = open && terms.some((x) => x.key === open) ? open : graded[graded.length - 1]?.key ?? null

  return (
    <>
      {(collegeGpa != null || collegeCredits > 0) && (
        <div class="stats3">
          <div>
            <b style="color:var(--mint)">{collegeGpa != null ? collegeGpa.toFixed(2) : '–'}</b>
            <span>college GPA</span>
          </div>
          <div>
            <b>{Math.round(collegeCredits)}</b>
            <span>college credits</span>
          </div>
          <div>
            <b style={delta != null && delta > 0 ? 'color:var(--mint)' : undefined}>
              {delta != null ? `${delta > 0 ? '+' : ''}${delta.toFixed(2)}` : graded.length}
            </b>
            <span>{delta != null ? 'vs high school' : 'graded terms'}</span>
          </div>
        </div>
      )}

      <section class="card">
        <div class="card-h">
          <h2>Grades over time</h2>
          <button type="button" class="btn ghost sm" onClick={() => setEditHist({ school_id: schools[schools.length - 1]?.id ?? '' })}>
            <Icon name="plus" size={14} /> Course
          </button>
        </div>
        <div class="growth-wrap">
          <div class="gpa-guides" aria-hidden="true">
            <span style="bottom:100%">4.0</span>
            <span style="bottom:75%">3.0</span>
            <span style="bottom:50%">2.0</span>
          </div>
          <div class="growth">
            {graded.map((t) => (
              <button
                type="button"
                class={`gbar ${selectedKey === t.key ? 'on' : ''}`}
                style={`--c:${COL[t.school.kind]};--h:${Math.max(4, (t.gpa! / 4) * 100)}%`}
                title={`${t.label}: ${t.gpa!.toFixed(2)}`}
                aria-label={`${t.label}, ${t.school.name}, GPA ${t.gpa!.toFixed(2)}`}
                onClick={() => setOpen(t.key)}
              >
                <i />
              </button>
            ))}
          </div>
        </div>
        <div class="legend" style="margin-top:10px">
          {schools
            .filter((s) => graded.some((t) => t.school.id === s.id))
            .map((s) => (
              <span>
                <i class="dot" style={`background:${COL[s.kind]}`} />
                {s.name}
              </span>
            ))}
        </div>
        {recentGpa != null && (
          <p class="small" style="margin-top:12px">
            Your last {recent.length} graded terms average <b>{recentGpa.toFixed(2)}</b>.
          </p>
        )}
        {selectedKey &&
          (() => {
            const t = terms.find((x) => x.key === selectedKey)
            if (!t) return null
            return (
              <div class="termbox">
                <div class="row between" style="margin-bottom:6px">
                  <b>{t.label}</b>
                  <span class="faint small">
                    {t.school.name} · {t.gpa?.toFixed(2)}
                  </span>
                </div>
                {t.rows.map((r) => (
                  <div class="row between small" style="padding:4px 0">
                    <span class="ellipsis">
                      {r.code ? `${r.code} ` : ''}
                      {r.title}
                    </span>
                    <span class="faint">{r.grade}</span>
                  </div>
                ))}
              </div>
            )
          })()}
      </section>

      {[...schools].reverse().map((s) => {
        const mine = terms.filter((t) => t.school.id === s.id)
        const courseCount = mine.reduce((a, tm) => a + tm.rows.length, 0)
        return (
          <Card
            title={s.name}
            accent={COL[s.kind]}
            action={
              <div class="row" style="gap:8px">
                <span class="faint small">{[s.started, s.ended ?? 'now'].filter(Boolean).join(' to ')}</span>
                <button type="button" class="btn ghost sm" onClick={() => setEditSchool(s)}>
                  Edit
                </button>
              </div>
            }
          >
            {s.credential && <div>{s.credential}</div>}
            {s.honors && (
              <div class="small" style="color:var(--gold-text);margin-top:2px">
                {s.honors}
              </div>
            )}
            <div class="row wrap" style="gap:8px;margin-top:8px">
              {s.gpa != null && (
                <span class="pill" style={`--c:${COL[s.kind]}`}>
                  GPA {Number(s.gpa).toFixed(2)}
                </span>
              )}
              {s.credits != null && <span class="pill quiet">{s.credits} credits</span>}
              {mine.length > 0 && <span class="pill quiet">{mine.length} terms</span>}
            </div>
            {s.notes && (
              <p class="faint small" style="margin-top:8px">
                {s.notes}
              </p>
            )}
            {courseCount > 0 && (
              <details class="acc inline" style="margin-top:12px">
                <summary>
                  <span>Transcript</span>
                  <span class="faint small" style="margin-left:auto">
                    {courseCount} courses
                  </span>
                </summary>
                <div class="acc-body">
                  {mine.map((tm) => (
                    <div style="margin-bottom:10px">
                      <div class="row between faint tiny" style="padding:4px 0">
                        <span>{tm.label}</span>
                        <span>{tm.gpa != null ? `GPA ${tm.gpa.toFixed(2)}` : ''}</span>
                      </div>
                      {tm.rows.map((r) => (
                        <button
                          type="button"
                          class="edu-row tap small"
                          disabled={!tm.editable}
                          onClick={() => (tm.editable ? setEditHist(r) : null)}
                        >
                          <span class="grow ellipsis">
                            {r.code ? <b>{r.code} </b> : null}
                            {r.title}
                          </span>
                          <span class="faint">
                            {r.credits ? `${r.credits} cr · ` : ''}
                            <b>{r.grade}</b>
                          </span>
                        </button>
                      ))}
                    </div>
                  ))}
                </div>
              </details>
            )}
          </Card>
        )
      })}

      <SchoolEditSheet value={editSchool} onClose={() => setEditSchool(null)} />
      <HistCourseSheet value={editHist} schools={schools} onClose={() => setEditHist(null)} />
    </>
  )
}

// ---------- scholarships ----------
const SCH: Record<Scholarship['status'], [string, string]> = {
  maybe: ['Maybe', 'var(--faint)'],
  to_apply: ['To apply', 'var(--gold)'],
  applied: ['Waiting to hear', 'var(--sky)'],
  awarded: ['Awarded', 'var(--mint)'],
  declined: ['Not this time', 'var(--faint)'],
  missed: ['Missed', 'var(--faint)'],
}
const money = (n: number) => `$${Math.round(n).toLocaleString()}`

function Scholarships() {
  const rows = useRows<Scholarship>('scholarships')
  const tasks = useStore((s) => s.tasks)
  const [edit, setEdit] = useState<Partial<Scholarship> | null>(null)
  const [confirmDelSch, setConfirmDelSch] = useState(false)
  if (!rows) return <div class="skeleton" />
  const t0 = today()
  const sum = (f: (r: Scholarship) => boolean) => rows.filter(f).reduce((a, r) => a + Number(r.amount ?? 0), 0)
  const potential = sum((r) => ['maybe', 'to_apply', 'applied'].includes(r.status))
  const won = sum((r) => r.status === 'awarded')
  const renewWon = sum((r) => r.status === 'awarded' && !!r.renewable)
  const nextDeadline = rows
    .filter((r) => ['maybe', 'to_apply'].includes(r.status) && r.deadline && r.deadline >= t0)
    .sort((a, b) => a.deadline!.localeCompare(b.deadline!))[0]

  const schTasks = tasks.filter(
    (t) =>
      openTask(t) &&
      /(scholarship|fellowship|tuition|last mile|grant|fafsa)/i.test(`${t.title} ${t.notes ?? ''}`) &&
      !rows.some((r) => t.title.toLowerCase().includes(r.name.toLowerCase().slice(0, 10))),
  )

  const save = async () => {
    if (!edit?.name?.trim()) return
    const { id, ...rest } = edit
    const row = {
      ...rest,
      name: edit.name.trim(),
      amount: edit.amount ?? null,
      amount_note: edit.amount_note?.trim() || null,
      sponsor: edit.sponsor?.trim() || null,
      deadline: edit.deadline || null,
      decision_on: edit.decision_on || null,
      url: edit.url?.trim() || null,
      requirements: edit.requirements?.trim() || null,
      notes: edit.notes?.trim() || null,
      renewable: !!edit.renewable,
      status: edit.status ?? 'to_apply',
    }
    try {
      if (id) await patchRow('scholarships', id, row)
      else await addRow('scholarships', row)
      setEdit(null)
    } catch {
      /* toast shown */
    }
  }

  return (
    <>
      <div class="stats3">
        <div>
          <b>{rows.filter((r) => r.status === 'to_apply').length}</b>
          <span>to apply</span>
        </div>
        <div>
          <b>{rows.filter((r) => r.status === 'applied').length}</b>
          <span>waiting</span>
        </div>
        <div>
          <b style="color:var(--mint)">{money(won)}</b>
          <span>awarded{renewWon > 0 ? ` (${money(renewWon)} ren.)` : ''}</span>
        </div>
      </div>

      {(potential > 0 || nextDeadline) && (
        <div class="row between wrap" style="margin:-4px 4px 12px;gap:8px">
          {potential > 0 && <span class="muted small">{money(potential)} possible across open applications.</span>}
          {nextDeadline && (
            <span class="pill" style={`--c:${daysUntil(nextDeadline.deadline!) <= 14 ? 'var(--coral)' : 'var(--lilac)'}`}>
              Next deadline {fmtShort(nextDeadline.deadline!)} ({daysUntil(nextDeadline.deadline!)}d)
            </span>
          )}
        </div>
      )}

      {schTasks.length > 0 && (
        <Card title="From your tasks" icon="tasks" accent="var(--gold)">
          {schTasks.map((t) => (
            <div class="edu-row" style="gap:10px">
              <span class="grow" style="min-width:0">
                <div>{t.title}</div>
                <div class="faint tiny">{[t.due_date ? `due ${fmtDay(t.due_date)}` : null, t.notes].filter(Boolean).join(' · ')}</div>
              </span>
              <button
                type="button"
                class="btn sm"
                onClick={() =>
                  setEdit({
                    name: t.title,
                    deadline: t.due_date ?? null,
                    notes: t.notes ?? null,
                    status: 'to_apply',
                    renewable: false,
                  })
                }
              >
                Track
              </button>
            </div>
          ))}
        </Card>
      )}

      {(['to_apply', 'applied', 'maybe', 'awarded', 'declined', 'missed'] as const).map((st) => {
        const g = rows.filter((r) => r.status === st)
        return g.length ? (
          <Card title={SCH[st][0]} accent={SCH[st][1]}>
            {g.map((r) => {
              const dLeft = r.deadline ? daysUntil(r.deadline) : null
              const urgent = dLeft != null && dLeft >= 0 && dLeft <= 14 && (st === 'to_apply' || st === 'maybe')
              return (
                <div
                  class="req"
                  role="button"
                  tabIndex={0}
                  onClick={() => { setConfirmDelSch(false); setEdit(r) }}
                  onKeyDown={(e) => {
                    if (e.target !== e.currentTarget) return
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault()
                      setConfirmDelSch(false)
                      setEdit(r)
                    }
                  }}
                  style="cursor:pointer"
                >
                  <span class="grow" style="min-width:0">
                    <div class="row wrap" style="gap:6px">
                      <span>{r.name}</span>
                      {urgent && (
                        <span class="pill" style="--c:var(--coral);font-size:11px;padding:1px 7px">
                          Due in {dLeft}d
                        </span>
                      )}
                    </div>
                    <div class="faint small">
                      {[r.sponsor, r.deadline ? `due ${fmtDay(r.deadline)}` : null, r.decision_on ? `decision ${fmtDay(r.decision_on)}` : null, r.renewable ? 'renewable' : null]
                        .filter(Boolean)
                        .join(' · ')}
                    </div>
                    {(r.requirements || r.notes) && <div class="faint tiny ellipsis">{r.requirements || r.notes}</div>}
                  </span>
                  {r.url && (
                    <a
                      class="icon-btn sm"
                      href={r.url}
                      target="_blank"
                      rel="noopener noreferrer"
                      aria-label={`Open ${r.name} portal`}
                      onClick={(e) => e.stopPropagation()}
                    >
                      <Icon name="link" size={14} />
                    </a>
                  )}
                  <span class="small">{r.amount ? money(r.amount) : r.amount_note ?? '–'}</span>
                </div>
              )
            })}
          </Card>
        ) : null
      })}

      <button type="button" class="btn block" onClick={() => setEdit({ status: 'to_apply', renewable: false })}>
        <Icon name="plus" size={18} />
        Add a scholarship
      </button>

      <Sheet open={!!edit} onClose={() => setEdit(null)} title={edit?.id ? 'Scholarship' : 'New scholarship'}>
        {edit && (
          <>
            <label class="field">
              <span>Name</span>
              <input class="input" value={edit.name ?? ''} onInput={(e) => setEdit({ ...edit, name: (e.target as HTMLInputElement).value })} />
            </label>
            <div class="row">
              <label class="field grow">
                <span>Amount ($)</span>
                <input
                  class="input"
                  type="number"
                  inputMode="decimal"
                  value={edit.amount ?? ''}
                  onInput={(e) => setEdit({ ...edit, amount: (e.target as HTMLInputElement).value ? Number((e.target as HTMLInputElement).value) : null })}
                />
              </label>
              <label class="field grow">
                <span>Amount note</span>
                <input class="input" placeholder="$2,000/semester" value={edit.amount_note ?? ''} onInput={(e) => setEdit({ ...edit, amount_note: (e.target as HTMLInputElement).value || null })} />
              </label>
            </div>
            <div class="row">
              <label class="field grow">
                <span>Deadline</span>
                <input class="input" type="date" value={edit.deadline ?? ''} onInput={(e) => setEdit({ ...edit, deadline: (e.target as HTMLInputElement).value || null })} />
              </label>
              <label class="field grow">
                <span>Decision date</span>
                <input class="input" type="date" value={edit.decision_on ?? ''} onInput={(e) => setEdit({ ...edit, decision_on: (e.target as HTMLInputElement).value || null })} />
              </label>
            </div>
            <label class="field">
              <span>Sponsor</span>
              <input class="input" value={edit.sponsor ?? ''} onInput={(e) => setEdit({ ...edit, sponsor: (e.target as HTMLInputElement).value || null })} />
            </label>
            <label class="field">
              <span>Application URL</span>
              <input class="input" type="url" placeholder="https://…" value={edit.url ?? ''} onInput={(e) => setEdit({ ...edit, url: (e.target as HTMLInputElement).value || null })} />
            </label>
            <label class="field">
              <span>Requirements</span>
              <input class="input" placeholder="Essay, 2 letters, GPA 3.5+" value={edit.requirements ?? ''} onInput={(e) => setEdit({ ...edit, requirements: (e.target as HTMLInputElement).value || null })} />
            </label>
            <div class="field">
              <span>Status</span>
              <div class="chips">
                {(Object.keys(SCH) as Scholarship['status'][]).map((s) => (
                  <button type="button" class={`chip ${(edit.status ?? 'to_apply') === s ? 'on' : ''}`} style={`--c:${SCH[s][1]}`} onClick={() => setEdit({ ...edit, status: s })}>
                    {SCH[s][0]}
                  </button>
                ))}
              </div>
            </div>
            <div class="row between" style="margin:4px 2px 14px">
              <span>Renewable</span>
              <Switch label="Renewable" on={!!edit.renewable} onChange={(v) => setEdit({ ...edit, renewable: v })} />
            </div>
            <label class="field">
              <span>Notes</span>
              <textarea class="input" rows={2} value={edit.notes ?? ''} onInput={(e) => setEdit({ ...edit, notes: (e.target as HTMLTextAreaElement).value || null })} />
            </label>
            <button type="button" class="btn primary block" onClick={save}>
              Save
            </button>
            {edit.id && !confirmDelSch && (
              <button
                type="button"
                class="btn ghost danger block"
                style="margin-top:8px"
                onClick={() => setConfirmDelSch(true)}
              >
                <Icon name="trash" size={18} /> Delete
              </button>
            )}
            {edit.id && confirmDelSch && (
              <div class="card" style="margin-top:10px;padding:12px;border-color:var(--danger)">
                <p class="small" style="margin:0 0 10px">Delete this scholarship?</p>
                <div class="row" style="gap:8px;justify-content:flex-end">
                  <button type="button" class="btn ghost sm" onClick={() => setConfirmDelSch(false)}>Cancel</button>
                  <button
                    type="button"
                    class="btn primary sm"
                    style="background:var(--danger);color:var(--on-accent)"
                    onClick={async () => {
                      const id = edit.id!
                      setConfirmDelSch(false)
                      setEdit(null)
                      try {
                        await dropRow('scholarships', id)
                      } catch {
                        /* toast shown */
                      }
                    }}
                  >
                    Delete
                  </button>
                </div>
              </div>
            )}
          </>
        )}
      </Sheet>
    </>
  )
}

export function Education({ tab }: { tab?: string }) {
  const schools = useRows<School>('edu_schools')
  if (tab?.startsWith('c-')) return <ClassPage slug={tab.slice(2)} />
  const t = tab === 'degree' || tab === 'money' || tab === 'history' ? tab : 'overview'
  const now = schools?.find((x) => !x.ended) ?? schools?.[schools.length - 1]
  const sub = now ? [now.name, now.credential].filter(Boolean).join(' · ') : 'Classes, degree, history'
  return (
    <>
      <PageHead hub={educationHub(t)} title="Education" sub={sub} />
      {t === 'degree' ? <Degree /> : t === 'money' ? <Scholarships /> : t === 'history' ? <History /> : <Overview />}
    </>
  )
}
export { fromKey }

