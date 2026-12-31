import { useState } from 'preact/hooks'
import { useStore, toast } from '../lib/store'
import { useRows, patchRow } from '../lib/rows'
import { educationHub } from '../lib/hubs'
import { dailySeries, fmtValue } from '../lib/metrics'
import { today, daysUntil, fmtShort, fromKey, lastNDays } from '../lib/dates'
import { Icon } from '../ui/icons'
import { PageHead, ProgressRing, Ring, Sheet, haptic } from '../ui/kit'
import { SchoolPanel, useKeyDates, type KeyDate } from './School'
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
  norm,
  parseMeta,
  selectDefaultTerm,
  shortMeets,
  sortTermNames,
  termPct,
  tint,
  useWork,
} from './education/types'

/** One refined course card inside the container-queried Education dashboard grid. */
function ClassCard({ c, i, nextDate }: { c: Course; i: number; nextDate?: KeyDate }) {
  const w = useWork(c.code)
  const meta = parseMeta(c.meta)
  const t0 = today()
  const late = w.open.filter((t) => t.due_date && t.due_date < t0).length
  const prepList = meta.prepChecklist ?? []
  const prepDone = prepList.filter((p) => p.done).length
  const isUp = isUpcomingStatus(c.status)
  const pct = isUp && prepList.length ? prepDone / prepList.length : w.total ? w.done / w.total : termPct(c) ?? 0
  const color = meta.color || tint(i)
  const nextTask = w.open.filter((x) => x.due_date).sort((a, b) => a.due_date!.localeCompare(b.due_date!))[0]
  const roomLine = meta.room ? `${shortMeets(c.meets) ? `${shortMeets(c.meets)} · ` : ''}${meta.room}` : shortMeets(c.meets)

  return (
    <a class="edu-card" href={`#/school/c-${codeSlug(c.code)}`} style={`--c:${color}`}>
      <div class="edu-card-bar" aria-hidden="true" />
      <div class="edu-card-top">
        <div class="row" style="gap:8px;min-width:0">
          {meta.icon && (
            <span class="edu-card-ico" style={`color:${color}`}>
              <Icon name={meta.icon} size={15} />
            </span>
          )}
          <div style="min-width:0">
            <div class="row" style="gap:6px;align-items:baseline">
              <b class="edu-card-code">{c.code}</b>
              {c.credits != null && <span class="faint tiny">{c.credits} cr</span>}
            </div>
            <div class="edu-card-title ellipsis">{c.name || c.term}</div>
          </div>
        </div>
        {c.grade ? (
          <span class="ctile-grade">{c.grade}</span>
        ) : (
          <Ring value={pct} size={34} stroke={3.5} color={color} />
        )}
      </div>

      {roomLine && <div class="edu-card-loc ellipsis">{roomLine}</div>}

      <div class="edu-card-foot">
        {nextDate ? (
          <span class="edu-card-cue" style={nextDate.kind === 'exam' ? 'color:var(--pink)' : undefined}>
            {nextDate.kind === 'exam' ? 'Exam ' : ''}
            {fmtShort(nextDate.day)} · {nextDate.title}
          </span>
        ) : late > 0 ? (
          <span class="edu-card-cue" style="color:var(--coral)">
            {late} late{w.open.length > late ? ` · ${w.open.length} open` : ''}
          </span>
        ) : nextTask ? (
          <span class="edu-card-cue">
            Next {fmtShort(nextTask.due_date!)} · {w.open.length} open
          </span>
        ) : isUp && prepList.length > 0 ? (
          <span class="edu-card-cue">
            Prep {prepDone}/{prepList.length}
          </span>
        ) : w.total > 0 ? (
          <span class="edu-card-cue">
            {w.done} of {w.total} done
          </span>
        ) : (
          <span class="edu-card-cue">
            {isUp ? 'Upcoming' : `${Math.round(pct * 100)}% of term`}
          </span>
        )}
        <Icon name="chev" size={14} />
      </div>
    </a>
  )
}

function Overview() {
  const courses = useRows<Course>('courses') ?? []
  const reqs = useRows<Req>('degree_reqs') ?? []
  const scholarships = useRows<Scholarship>('scholarships') ?? []
  const schools = useRows<School>('edu_schools') ?? []
  const hist = useRows<HistCourse>('edu_courses') ?? []
  const [kd] = useKeyDates()
  const metrics = useStore((s) => s.metrics)
  const logs = useStore((s) => s.logs)
  const configuredTerm = useStore((s) => {
    const prefs = s.profile?.settings?.prefs as { wsu?: { currentTerm?: string } } | undefined
    return prefs?.wsu?.currentTerm ?? null
  })

  const liveCourses = courses.filter((c) => c.status !== 'dropped')
  const termNames = sortTermNames(liveCourses, configuredTerm)
  const defaultTerm = selectDefaultTerm(liveCourses, configuredTerm)

  const [pickedTerm, setPickedTerm] = useState<string | null>(null)
  const [editCourse, setEditCourse] = useState<Partial<Course> | null>(null)
  const [confirmTerm, setConfirmTerm] = useState<string | null>(null)

  const activeTerm = pickedTerm && termNames.includes(pickedTerm) ? pickedTerm : defaultTerm
  const display = liveCourses.filter((c) => c.term === activeTerm)
  const isUpcomingTerm = display.length > 0 && display.every((c) => isUpcomingStatus(c.status))
  const totalCredits = display.reduce((a, c) => a + Number(c.credits ?? 0), 0)
  const t0 = today()
  const refCourse = display.find((c) => c.starts_on || c.ends_on) ?? display[0]
  const pct = refCourse ? termPct(refCourse) : null
  const left = refCourse?.ends_on ? daysUntil(refCourse.ends_on) : null
  const startsIn = refCourse?.starts_on && refCourse.starts_on > t0 ? daysUntil(refCourse.starts_on) : null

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

  // Next 3 items across active term (key dates + uncompleted prep items)
  const activeCodes = new Set(display.map((c) => norm(c.code)))
  const upcomingDates = (kd ?? [])
    .filter((k) => !k.done && k.day >= t0 && (!k.course || k.course.split(/[,/]/).some(c=>activeCodes.has(norm(c))) || activeCodes.size === 0))
    .sort((a, b) => a.day.localeCompare(b.day))
    .slice(0, 3)
    .map((k) => ({
      id: `kd-${k.id}`,
      label: k.title,
      course: k.course || '',
      meta: fmtShort(k.day),
      href: k.course && !/[,/]/.test(k.course) ? `#/school/c-${codeSlug(k.course)}` : '#/calendar',
      accent: k.kind === 'exam' ? 'var(--pink)' : 'var(--gold-text)',
    }))

  const prepItems = display
    .flatMap((c) => {
      const m = parseMeta(c.meta)
      return (m.prepChecklist ?? [])
        .filter((p) => !p.done)
        .map((p) => ({
          id: `prep-${c.id}-${p.id}`,
          label: p.text,
          course: c.code,
          meta: 'Prep',
          href: `#/school/c-${codeSlug(c.code)}`,
          accent: m.color || 'var(--sky)',
        }))
    })
    .slice(0, Math.max(1, 3 - upcomingDates.length))

  const upNext = [...upcomingDates.slice(0,2), ...prepItems, ...upcomingDates.slice(2)].slice(0, 3)

  const nextForCourse = (code: string) =>
    (kd ?? [])
      .filter((k) => !k.done && k.day >= t0 && norm(k.course) === norm(code))
      .sort((a, b) => a.day.localeCompare(b.day))[0]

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
    <div class="edu-dash">
      {/* Compact Dashboard Hero */}
      <section class="card edu-dash-hero" style="--accent:var(--gold)">
        <div class="edu-hero-main">
          <div style="min-width:0;flex:1">
            <div class="edu-hero-kicker">
              <span>{activeTerm || 'Current term'}</span>
              {isUpcomingTerm && <span class="pill" style="--c:var(--sky)">Upcoming</span>}
            </div>
            <h2 class="edu-hero-title">
              {startsIn != null
                ? `Starts in ${startsIn} day${startsIn === 1 ? '' : 's'}`
                : pct != null
                  ? `${Math.round(pct * 100)}% through term`
                  : display.length
                    ? activeTerm
                    : 'No classes added yet'}
            </h2>
            <div class="edu-hero-meta">
              {totalCredits > 0 && <span>{totalCredits} cr · {display.length} {display.length === 1 ? 'class' : 'classes'}</span>}
              {left != null && left >= 0 && startsIn == null && <span>· {left} days left</span>}
              {latestGpa != null && <span>· {latestGpa.toFixed(2)} GPA</span>}
              {studyMetric && studyWeek > 0 && <span>· {fmtValue(studyMetric, studyWeek)} (7d)</span>}
            </div>
          </div>

          {mainTotalCr > 0 && (
            <a class="edu-hero-ring" href="#/school/degree" aria-label={`Degree progress: ${degreePct}%`}>
              <ProgressRing value={degreePct} size={68} stroke={6} color="var(--gold)" label="Degree progress" valueText={`${degreePct}%`}>
                <b class="edu-ring-val">{degreePct}%</b>
              </ProgressRing>
              <span class="faint tiny">{mainDoneCr}/{mainTotalCr} cr</span>
            </a>
          )}
        </div>

        {pct != null && startsIn == null && (
          <div class="progress" style="margin-top:12px">
            <i style={`width:${pct * 100}%`} />
          </div>
        )}

        <div class="edu-hero-bar">
          {termNames.length > 1 ? (
            <div class="chips scroll" style="flex:1;min-width:0">
              {termNames.map((tm) => (
                <button
                  key={tm}
                  type="button"
                  class={`chip small ${activeTerm === tm ? 'on' : ''}`}
                  onClick={() => {
                    haptic()
                    setPickedTerm(tm)
                  }}
                >
                  {tm}
                </button>
              ))}
            </div>
          ) : <div />}

          <div class="row" style="gap:6px;flex:none">
            {isUpcomingTerm && (
              <button type="button" class="btn sm" onClick={() => setConfirmTerm(activeTerm)}>
                Start term
              </button>
            )}
            <button
              type="button"
              class="btn ghost sm"
              onClick={() => setEditCourse({ term: activeTerm || 'Winter 2027', status: isUpcomingTerm ? 'upcoming' : 'current' })}
            >
              <Icon name="plus" size={14} /> Course
            </button>
          </div>
        </div>
      </section>

      {/* Up Next Strip */}
      {upNext.length > 0 && (
        <section class="card edu-upnext">
          <div class="edu-sub-h">Up next</div>
          <div class="edu-upnext-list">
            {upNext.map((item) => (
              <a key={item.id} class="edu-upnext-row" href={item.href}>
                <i class="ribbon-dot" />
                <span class="edu-upnext-course">{item.course}</span>
                <span class="small ellipsis grow">{item.label}</span>
                <span class="faint tiny">{item.meta}</span>
              </a>
            ))}
          </div>
        </section>
      )}

      {/* Class Cards Grid (container-queried) */}
      {display.length > 0 ? (
        <div class="edu-course-grid">
          {display.map((c, i) => (
            <ClassCard key={c.id} c={c} i={i} nextDate={nextForCourse(c.code)} />
          ))}
        </div>
      ) : (
        <div class="card">
          <p class="empty sm">No courses in {activeTerm || 'this term'} yet.</p>
        </div>
      )}

      {/* Deep menu navigation cards */}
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

      <SchoolPanel />

      <CourseSheet value={editCourse} onClose={() => setEditCourse(null)} />
      <Sheet open={!!confirmTerm} onClose={() => setConfirmTerm(null)} title={`Start ${confirmTerm ?? ''}?`}>
        <p class="muted small" style="margin:0 0 16px">
          This marks prior active courses as completed and sets {confirmTerm} courses as current.
        </p>
        <div class="row" style="gap:8px;justify-content:flex-end">
          <button type="button" class="btn ghost" onClick={() => setConfirmTerm(null)}>Cancel</button>
          <button type="button" class="btn primary" onClick={() => confirmTerm && runActivateTerm(confirmTerm)}>Start term</button>
        </div>
      </Sheet>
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
      <PageHead hub={educationHub(t)} title="Education" sub={sub} />
      {t === 'degree' ? <Degree /> : t === 'money' ? <Scholarships /> : t === 'history' ? <History /> : <Overview />}
    </>
  )
}

export { gpa, fromKey }
