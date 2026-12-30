import { useStore } from '../../lib/store'
import { registerDemo } from '../../lib/rows'
import { daysBetween, today } from '../../lib/dates'
import type { CourseMeta } from '../../lib/types'
import { canvasCourseOf } from '../School'
import { courseOf, openTask } from '../Tasks'

export type CourseStatus = 'current' | 'upcoming' | 'planned' | 'done' | 'dropped'

export type Course = {
  id: string
  code: string
  name: string | null
  term: string
  credits: number | null
  instructor: string | null
  meets: string | null
  starts_on: string | null
  ends_on: string | null
  status: CourseStatus
  grade: string | null
  sort: number
  meta?: string | CourseMeta | null
}

export type Req = {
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

export type Scholarship = {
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

export type School = {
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

export type HistCourse = {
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

export const COURSE_COLORS = ['var(--gold-text)', 'var(--sky)', 'var(--mint)', 'var(--pink)', 'var(--teal)', 'var(--danger)']

export const META_COLORS: [string, string][] = [
  ['var(--gold)', 'Gold'],
  ['var(--sky)', 'Sky'],
  ['var(--mint)', 'Mint'],
  ['var(--teal)', 'Teal'],
  ['var(--pink)', 'Rose'],
  ['var(--danger)', 'Crimson'],
]

export const META_ICONS = ['school', 'flame', 'brain', 'pulse', 'cal', 'target', 'tasks'] as const

const PTS: Record<string, number> = {
  'A+': 4,
  A: 4,
  'A-': 3.7,
  'B+': 3.3,
  B: 3,
  'B-': 2.7,
  'C+': 2.3,
  C: 2,
  'C-': 1.7,
  'D+': 1.3,
  D: 1,
  'D-': 0.7,
  F: 0,
  E: 0,
}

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

export const termPct = (c: Course) => {
  if (!c.starts_on || !c.ends_on) return null
  const all = daysBetween(c.starts_on, c.ends_on)
  const gone = daysBetween(c.starts_on, today())
  return Math.max(0, Math.min(1, gone / Math.max(1, all)))
}

export const termRank = (t: string) => {
  const m = t.match(/(Winter|Spring|Summer|Fall)\s*(\d{4})/i)
  return m ? `${m[2]}${{ winter: 1, spring: 2, summer: 3, fall: 4 }[m[1].toLowerCase()] ?? 9}` : `9${t}`
}

export const tint = (i: number) => COURSE_COLORS[i % COURSE_COLORS.length]
export const codeSlug = (code: string) => code.trim().replace(/\s+/g, '-')
export const norm = (x: string | null | undefined) => (x ?? '').replace(/[^a-z0-9]/gi, '').toUpperCase()
export const shortMeets = (m: string | null) => (m ? m.split('·')[0]!.trim() : null)

export const isUpcomingStatus = (s: string | null | undefined) => s === 'upcoming' || s === 'planned'

export function parseMeta(raw: Course['meta']): CourseMeta {
  if (!raw) return {}
  if (typeof raw === 'object') return raw
  try {
    return JSON.parse(raw) as CourseMeta
  } catch {
    return {}
  }
}

export function sortTermNames(liveCourses: Course[], configuredTerm?: string | null): string[] {
  const t0 = today()
  const names = [...new Set(liveCourses.map((c) => c.term).filter(Boolean))]
  return names.sort((a, b) => {
    const aCfg = configuredTerm && norm(a) === norm(configuredTerm) ? 0 : 1
    const bCfg = configuredTerm && norm(b) === norm(configuredTerm) ? 0 : 1
    if (aCfg !== bCfg) return aCfg - bCfg

    const aActive = liveCourses.some((c) => c.term === a && c.status === 'current' && (!c.ends_on || c.ends_on >= t0))
    const bActive = liveCourses.some((c) => c.term === b && c.status === 'current' && (!c.ends_on || c.ends_on >= t0))
    if (aActive !== bActive) return aActive ? -1 : 1

    const aUp = liveCourses.some((c) => c.term === a && isUpcomingStatus(c.status))
    const bUp = liveCourses.some((c) => c.term === b && isUpcomingStatus(c.status))
    if (aUp !== bUp) return aUp ? -1 : 1
    if (aUp && bUp) return termRank(a).localeCompare(termRank(b))

    return termRank(b).localeCompare(termRank(a))
  })
}

export function selectDefaultTerm(liveCourses: Course[], configuredTerm?: string | null, refDay = today()): string {
  if (!liveCourses.length) return ''
  if (configuredTerm) {
    const hit = liveCourses.find((c) => norm(c.term) === norm(configuredTerm))
    if (hit) return hit.term
  }
  const active = liveCourses.find((c) => c.status === 'current' && (!c.ends_on || c.ends_on >= refDay))
  if (active) return active.term

  const upcoming = [...liveCourses]
    .filter((c) => isUpcomingStatus(c.status))
    .sort((a, b) => {
      const sa = a.starts_on ?? '9999-99-99'
      const sb = b.starts_on ?? '9999-99-99'
      return sa.localeCompare(sb) || termRank(a.term).localeCompare(termRank(b.term))
    })[0]
  if (upcoming) return upcoming.term

  const recent = [...liveCourses].sort((a, b) => termRank(b.term).localeCompare(termRank(a.term)))[0]
  return recent?.term ?? ''
}

export function fmtSessionTime(t: string): string {
  const m = t.match(/^(\d{1,2}):(\d{2})$/)
  if (!m) return t
  const h = Number(m[1])
  const min = m[2]
  const ap = h >= 12 ? 'PM' : 'AM'
  const h12 = h % 12 || 12
  return min === '00' ? `${h12} ${ap}` : `${h12}:${min} ${ap}`
}

export function useWork(code: string) {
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

// ---------- generic demo data (zero PII) ----------
registerDemo('courses', () => [
  {
    id: 'c0',
    code: 'MATH 101',
    name: 'Calculus I',
    term: 'Fall 2026',
    credits: 4,
    instructor: 'Dr. K. Patel',
    meets: 'Tue/Thu 4:30-6:10 PM · Hall 201',
    starts_on: '2026-08-31',
    ends_on: '2026-12-23',
    status: 'done',
    grade: 'A-',
    sort: 1,
  },
  {
    id: 'c1',
    code: 'ENGR 110',
    name: 'Intro to Engineering',
    term: 'Fall 2026',
    credits: 3,
    instructor: 'Prof. A. Brooks',
    meets: 'Tue/Thu 8:30-10:50 AM · Lab 104',
    starts_on: '2026-08-31',
    ends_on: '2026-12-23',
    status: 'done',
    grade: 'A',
    sort: 2,
  },
  {
    id: 'c2',
    code: 'MATH 102',
    name: 'Calculus II',
    term: 'Winter 2027',
    credits: 4,
    instructor: 'Prof. L. Chen',
    meets: 'Mon/Wed 12:30-2:10 PM · Hall 201',
    starts_on: '2027-01-11',
    ends_on: '2027-05-04',
    status: 'upcoming',
    grade: null,
    sort: 3,
    meta: {
      color: 'var(--sky)',
      room: 'Hall 201',
      building: 'Main Academic Hall',
      section: '002',
      campusNote: 'Give yourself 10 minutes between lecture and lab on Mondays.',
      whyItMatters: 'Core sequence for upper-division modeling and physics coursework.',
      sessions: [
        { day: 'Mon', start: '12:30', end: '14:10', type: 'Lecture', room: 'Hall 201' },
        { day: 'Wed', start: '12:30', end: '14:10', type: 'Lecture', room: 'Hall 201' },
      ],
      prepChecklist: [
        { id: 'm102-p1', text: 'Confirm textbook access and syllabus schedule', done: false },
        { id: 'm102-p2', text: 'Review integration techniques from Term 1', done: true },
      ],
      modules: [
        { id: 'm102-1', title: 'Integration Techniques & Applications', weeks: 'Wk 1–4', done: false },
        { id: 'm102-2', title: 'Sequences, Series & Convergence', weeks: 'Wk 5–9', done: false },
        { id: 'm102-3', title: 'Parametric Curves & Polar Coordinates', weeks: 'Wk 10–14', done: false },
      ],
      deliverables: [
        { id: 'm102-d1', name: 'Exam 1 — Integration', kind: 'Exam', status: 'upcoming' },
        { id: 'm102-d2', name: 'Exam 2 — Series', kind: 'Exam', status: 'upcoming' },
      ],
    },
  },
  {
    id: 'c3',
    code: 'PHYS 101',
    name: 'University Physics I',
    term: 'Winter 2027',
    credits: 4,
    instructor: 'Dr. N. Shah',
    meets: 'Tue/Thu 5:30-6:45 PM · Science 110',
    starts_on: '2027-01-11',
    ends_on: '2027-05-04',
    status: 'upcoming',
    grade: null,
    sort: 4,
    meta: {
      color: 'var(--gold)',
      room: 'Science 110',
      building: 'Science Center',
      section: '010',
      campusNote: 'Pack a snack for afternoon-to-evening lab transitions.',
      whyItMatters: 'Calculus-based mechanics powering future circuits and statics courses.',
      sessions: [
        { day: 'Tue', start: '15:30', end: '17:20', type: 'Lab', room: 'Lab 15' },
        { day: 'Tue', start: '17:30', end: '18:45', type: 'Lecture', room: 'Science 110' },
        { day: 'Thu', start: '17:30', end: '18:45', type: 'Lecture', room: 'Science 110' },
      ],
      prepChecklist: [
        { id: 'p101-p1', text: 'Check homework platform setup', done: false },
        { id: 'p101-p2', text: 'Refresh 2D/3D vectors and kinematics', done: false },
      ],
      modules: [
        { id: 'p101-1', title: 'Vectors & Kinematics', weeks: 'Wk 1–3', done: false },
        { id: 'p101-2', title: "Newton's Laws & Energy", weeks: 'Wk 4–8', done: false },
        { id: 'p101-3', title: 'Momentum, Rotation & Oscillations', weeks: 'Wk 9–15', done: false },
      ],
      deliverables: [
        { id: 'p101-d1', name: 'Lab Notebook Check 1', kind: 'Lab', status: 'upcoming' },
        { id: 'p101-d2', name: 'Midterm Exam', kind: 'Exam', status: 'upcoming' },
      ],
    },
  },
  {
    id: 'c4',
    code: 'CHEM 120',
    name: 'Materials Lab',
    term: 'Winter 2027',
    credits: 1,
    instructor: 'Dr. R. Diaz',
    meets: 'Mon 3:00-5:50 PM · Lab 308',
    starts_on: '2027-01-11',
    ends_on: '2027-05-04',
    status: 'upcoming',
    grade: null,
    sort: 5,
    meta: {
      color: 'var(--mint)',
      room: 'Lab 308',
      sessions: [{ day: 'Mon', start: '15:00', end: '17:50', type: 'Lab', room: 'Lab 308' }],
      prepChecklist: [{ id: 'ch120-p1', text: 'Confirm safety glasses and lab notebook', done: false }],
    },
  },
  {
    id: 'c5',
    code: 'SEM 200',
    name: 'Foundations Seminar',
    term: 'Winter 2027',
    credits: 3,
    instructor: 'Dr. M. Ellis',
    meets: 'Tue/Thu 1:00-2:15 PM · Room 320',
    starts_on: '2027-01-11',
    ends_on: '2027-05-04',
    status: 'upcoming',
    grade: null,
    sort: 6,
    meta: {
      color: 'var(--lilac)',
      room: 'Room 320',
      linkedBooks: ['Sample Reading'],
      sessions: [
        { day: 'Tue', start: '13:00', end: '14:15', type: 'Seminar', room: 'Room 320' },
        { day: 'Thu', start: '13:00', end: '14:15', type: 'Seminar', room: 'Room 320' },
      ],
    },
  },
] as never)

registerDemo('degree_reqs', () => [
  ...([
    ['Math', 'MATH 101', 'Calculus I', 4, 'done'],
    ['Math', 'MATH 102', 'Calculus II', 4, 'planned'],
    ['Math', 'MATH 201', 'Calculus III', 4, 'needed'],
    ['Basic science', 'CHEM 101', 'General Chemistry I', 4, 'pending'],
    ['Basic science', 'PHYS 101', 'Physics I', 4, 'planned'],
    ['Major core', 'SEM 100', 'First-year Seminar', 1, 'done'],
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
    term: status === 'planned' ? 'Winter 2027' : status === 'done' ? 'Fall 2026' : null,
    grade: null,
    notes: null,
    sort: i,
  })),
  { id: 're1', program: 'Minor', grp: 'Core', code: 'PHYS 201', title: 'Circuits I', credits: 4, status: 'planned', term: 'Winter 2027', grade: null, notes: null, sort: 100 },
  { id: 're2', program: 'Minor', grp: 'Core', code: 'ENGR 330', title: 'Intro to Circuits', credits: 4, status: 'needed', term: 'Fall 2028', grade: null, notes: 'Shared with major', sort: 101 },
] as never)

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
