import { useEffect, useRef, useState } from 'preact/hooks'
import { useStore } from '../lib/store'
import { rowsFailure, useRows } from '../lib/rows'
import { CoursesUnavailable } from './education/CoursesUnavailable'
import { educationHub } from '../lib/hubs'
import { dailySeries, fmtValue } from '../lib/metrics'
import { today, fmtDay, dayKey, fromKey, lastNDays } from '../lib/dates'
import { Icon } from '../ui/icons'
import { refreshThreadAnchors } from '../thread/store'
import { PageHead } from '../ui/kit'
import { SchoolPanel } from './School'
import { CourseSheet } from './education/CourseSheet'
import { ClassPage } from './education/CourseDetail'
import { Degree } from './education/DegreePlan'
import { History } from './education/AcademicHistory'
import { Scholarships } from './education/Scholarships'
import {
  type Course,
  type HistCourse,
  type Req,
  type Scholarship,
  type School,
  codeSlug,
  gpa,
  isUpcomingStatus,
  parseMeta,
  sortTermNames,
  termPct,
  tint,
  fmtSessionTime,
} from './education/types'

import { OverviewWork } from './education/OverviewWork'
import { activeTermName, nextMeeting } from './education/schedule'
import './education/overview.css'

function Observatory() {
  return (
    <svg class="folio-dome" viewBox="0 0 240 154" fill="none" stroke="currentColor" aria-hidden="true">
      <circle cx="130" cy="108" r="94" strokeDasharray="2 5" />
      <path d="M48 108a82 82 0 0 1 164 0M130 16v16m-5 0h10v6h-10zM80 87a50 50 0 0 1 100 0z" />
      {[12, 26, 40].map(r => <path key={r} d={`M${130-r} 87a${r} 50 0 0 1 ${2*r} 0`} />)}
      <path d="M79 78h102M73 87h114v5H73zM78 96h104M71 137h118v5H71zM60 146h140M27 151h206" />
      {[80, 98, 116, 136, 154, 172].map(x => (
        <path key={x} transform={`translate(${x} 96)`} d="M0 0h8l-2 5v31l2 4H0l2-4V5zM0 5h8M0 36h8" />
      ))}
      <path d="M20 137h47V99H39v38m7-31v25m7-25v25m7-25v25M189 99h32v38h-32zm7 7v25m8-25v25m8-25v25M52 41h14m-7-7v14m128-23h12m-6-6v12m22 34h10m-5-5v10" />
    </svg>
  )
}

function Overview() {
  const rows = useRows<Course>('courses')
  const courses = rows ?? []
  const events = useStore(s => s.events)
  const dashboard = useRef<HTMLDivElement>(null)
  const [now, setNow] = useState(() => new Date())
  useEffect(() => {
    // The horizon stays fixed while the course list scrolls underneath it.
    const protectText = () => dashboard.current?.classList.toggle('folio-scrolled', window.scrollY > 12)
    protectText()
    window.addEventListener('scroll', protectText, { passive: true })
    const refresh = () => setNow(new Date())
    const timer = window.setInterval(refresh, 30000)
    document.addEventListener('visibilitychange', refresh)
    return () => {
      window.removeEventListener('scroll', protectText)
      clearInterval(timer)
      document.removeEventListener('visibilitychange', refresh)
    }
  }, [])
  const reqs = useRows<Req>('degree_reqs') ?? []
  const scholarships = useRows<Scholarship>('scholarships') ?? []
  const schools = useRows<School>('edu_schools') ?? []
  const hist = useRows<HistCourse>('edu_courses') ?? []
  const metrics = useStore((s) => s.metrics)
  const logs = useStore((s) => s.logs)
  const configuredTerm = useStore((s) => {
    const prefs = s.profile?.settings?.prefs as { wsu?: { currentTerm?: string } } | undefined
    return prefs?.wsu?.currentTerm ?? null
  })

  const liveCourses = courses.filter((c) => c.status !== 'dropped')
  const termNames = sortTermNames(liveCourses, configuredTerm)
  const [pickedTerm, setPickedTerm] = useState<string | null>(null)
  const [editCourse, setEditCourse] = useState<Partial<Course> | null>(null)

  const activeTerm = activeTermName(liveCourses, configuredTerm, pickedTerm, today())
  const display = liveCourses.filter((c) => c.term === activeTerm)
  const start = display.flatMap(c => c.starts_on ? [c.starts_on] : []).sort()[0]
  const end = display.flatMap(c => c.ends_on ? [c.ends_on] : []).sort().at(-1)
  const preparing = display.length > 0 && (start ? start > dayKey(now) : display.every(c => isUpcomingStatus(c.status)))
  const finished = display.every(c => c.status === 'done' || (c.ends_on && c.ends_on < today()))
  const meeting = nextMeeting(display, events, now)
  const pct = start && end ? termPct({ ...display[0], starts_on: start, ends_on: end }) : null
  const totalCredits = display.reduce((a, c) => a + Number(c.credits ?? 0), 0)
  const studyMetric = metrics.find((m) => m.key === 'study')
  const studyWeek = studyMetric ? dailySeries(studyMetric, logs, lastNDays(7)).reduce<number>((a, v) => a + (v ?? 0), 0) : 0

  // Degree snapshot
  const programs = [...new Set(reqs.map((r) => r.program).filter(Boolean))]
  const mainProgram = programs[0]
  const mainReqs = reqs.filter((r) => r.program === mainProgram && r.grp !== 'Open items')
  const mainDoneCr = mainReqs.filter((r) => r.status === 'done' || r.status === 'waived').reduce((a, r) => a + Number(r.credits ?? 0), 0)
  const mainTotalCr = mainReqs.reduce((a, r) => a + Number(r.credits ?? 0), 0)
  const degreePct = mainTotalCr > 0 ? Math.round((mainDoneCr / mainTotalCr) * 100) : 0

  // Cumulative college GPA snapshot (from Academic History courses if present, else latest school)
  const uniGpa = gpa(hist.filter((h) => !schools.some((s) => s.id === h.school_id && s.kind === 'high_school')))
  const latestGpa = uniGpa ?? schools.find((s) => s.gpa != null && s.kind !== 'high_school')?.gpa ?? null

  // Scholarships snapshot
  const awardedAmt = scholarships.filter((s) => s.status === 'awarded').reduce((a, s) => a + Number(s.amount ?? 0), 0)
  const openSchCount = scholarships.filter((s) => s.status === 'to_apply' || s.status === 'applied').length

  // The slot appears after courses load, and leaves with this tab.
  const hasDashboard = !!rows
  useEffect(() => {
    if (!hasDashboard) return
    refreshThreadAnchors()
    return () => { setTimeout(refreshThreadAnchors) }
  }, [hasDashboard, activeTerm])

  if (!rows) return <p role="status">Loading courses…</p>
  if (!rows.length && rowsFailure('courses')) return <CoursesUnavailable />
  return (
    <div ref={dashboard} class="folio">
      <div class="folio-heading" data-education-anchor="term">
        {termNames.length > 1 ? (
          <select aria-label="Semester" value={activeTerm} onChange={e => setPickedTerm(e.currentTarget.value)}>
            {termNames.map(name => <option key={name}>{name}</option>)}
          </select>
        ) : <b>{activeTerm || 'Semester'}</b>}
        <button class="folio-link" onClick={() => setEditCourse({ term: activeTerm, status: preparing ? 'upcoming' : 'current' })}>
          <Icon name="plus" size={16} /> Course
        </button>
      </div>
      <section class="folio-lead" data-education-anchor="meeting">
        <Observatory />
        {meeting ? (
          <a href={`#/school/c-${codeSlug(meeting.course.code)}`}>
            <small>{meeting.ongoing ? 'In session' : preparing ? 'First class' : 'Next class'} · {fmtDay(meeting.day)}{!meeting.confirmed && ' · Scheduled'}</small>
            <h2>{fmtSessionTime(meeting.start)} <span>·</span> {meeting.room || 'Room unconfirmed'}</h2>
            <b>{meeting.course.name || meeting.course.code} <Icon name="chev" size={16} /></b>
            <p>{[meeting.course.code, meeting.type].filter(Boolean).join(' · ')}</p>
          </a>
        ) : (
          <div>
            <small>{preparing && start ? `Starts ${fmtDay(start)}` : activeTerm}</small>
            <h2>{!display.length ? 'No courses listed' : finished ? 'Term complete' : 'No upcoming meeting listed'}</h2>
            {!!display.length && !finished && <a class="folio-link" href="#/calendar">Check calendar <Icon name="chev" size={15} /></a>}
          </div>
        )}
      </section>
      {/* The Thread runs through this gap, so the next class is set apart by it (thread/poses.ts). */}
      <div class="folio-thread" data-thread-slot="school" aria-hidden="true">
        <span><Icon name="book" size={17} /></span>
      </div>
      {display.length > 1 && !finished && (
        <nav class="folio-index" aria-label="Jump to class">
          {display.map((c, i) => (
            <a key={c.id} href={`#/school/c-${codeSlug(c.code)}`} aria-label={[c.code, c.name].filter(Boolean).join(' · ')}
              style={{ '--ink': parseMeta(c.meta).color || tint(i) }}>
              {c.code.replace(/([a-z])[- ]?(\d)/i, '$1\n$2')}
            </a>
          ))}
        </nav>
      )}
      {!!display.length && (
        <div class="folio-columns">
          {!finished && <OverviewWork key={activeTerm} courses={display} preparing={preparing} />}
          <section data-education-anchor="classes">
            <div class="folio-heading">
              <h3>Classes</h3>
              <small>{totalCredits > 0 && `${totalCredits} credits`}</small>
            </div>
            {display.map((c, i) => {
              const meta = parseMeta(c.meta)
              return (
                <a key={c.id} class="folio-course" href={`#/school/c-${codeSlug(c.code)}`}
                  style={{ '--ink': meta.color || tint(i) }} data-education-anchor="course">
                  <span>
                    <small>{c.code}{c.grade && ` · ${c.grade}`}</small>
                    <b>{c.name}</b>
                    {!finished && <small>{c.meets || meta.room || 'Schedule unconfirmed'}</small>}
                  </span>
                  <Icon name="chev" size={16} />
                </a>
              )
            })}
          </section>
        </div>
      )}
      <div class="folio-progress">
        {pct != null && !preparing && <small>{Math.round(pct * 100)}% of term elapsed</small>}
        {studyMetric && studyWeek > 0 && <small>{fmtValue(studyMetric, studyWeek)} studied in 7 days</small>}
        {mainTotalCr > 0 && <a href="#/school/degree">Degree · {degreePct}%</a>}
      </div>
      <nav class="edu-nav-grid" aria-label="Academic records">
        <a class="edu-nav-card" href="#/school/degree">
          <span class="edu-nav-ico"><Icon name="degree" size={18} /></span>
          <div class="grow" style="min-width:0">
            <b>Degree Plan</b>
            <span class="faint tiny">{mainTotalCr > 0 ? `${mainDoneCr} of ${mainTotalCr} credits` : `${reqs.length} requirements`}</span>
          </div>
          <Icon name="chev" size={14} />
        </a>
        <a class="edu-nav-card" href="#/school/money">
          <span class="edu-nav-ico"><Icon name="sparkles" size={18} /></span>
          <div class="grow" style="min-width:0">
            <b>Scholarships</b>
            <span class="faint tiny">
              {awardedAmt > 0 ? `$${awardedAmt.toLocaleString()} awarded` : openSchCount > 0 ? `${openSchCount} open` : `${scholarships.length} tracked`}
            </span>
          </div>
          <Icon name="chev" size={14} />
        </a>
        <a class="edu-nav-card" href="#/school/history">
          <span class="edu-nav-ico"><Icon name="book" size={18} /></span>
          <div class="grow" style="min-width:0">
            <b>History</b>
            <span class="faint tiny">{schools.length > 0 ? `${schools.length} schools${latestGpa != null ? ` · ${latestGpa.toFixed(2)}` : ''}` : 'Transcripts & GPA'}</span>
          </div>
          <Icon name="chev" size={14} />
        </a>
      </nav>

      <details class="folio-tools">
        <summary>Calendar, key dates &amp; all schoolwork</summary>
        <SchoolPanel />
      </details>
      <CourseSheet value={editCourse} onClose={() => setEditCourse(null)} />
    </div>
  )
}

export function Education({ tab }: { tab?: string }) {
  const schools = useRows<School>('edu_schools')
  if (tab?.startsWith('c-')) return <ClassPage slug={tab.slice(2)} />
  const t = tab === 'degree' || tab === 'history' ? tab : tab === 'money' || tab === 'scholarships' ? 'money' : 'overview'
  const cur = schools?.find((x) => !x.ended) ?? schools?.[schools.length - 1]
  const sub = cur ? [cur.name, cur.credential].filter(Boolean).join(' · ') : 'Classes, degree, history'
  return (
    <>
      <PageHead hub={educationHub(t)} title="Education" sub={t === 'overview' ? undefined : sub} />
      {t === 'degree' ? <Degree /> : t === 'money' ? <Scholarships /> : t === 'history' ? <History /> : <Overview />}
    </>
  )
}

export { gpa, fromKey }
