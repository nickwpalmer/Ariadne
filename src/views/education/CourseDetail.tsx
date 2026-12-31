import { useEffect, useState } from "preact/hooks"
import { useStore, toast } from "../../lib/store"
import { useRows, patchRow } from "../../lib/rows"
import { dayKey, daysUntil, fmtDay, fmtShort, fmtWeekday, today } from "../../lib/dates"
import type { CourseMeta, Task } from "../../lib/types"
import { useStudyTimer, startStudyTimer, pauseStudyTimer, resumeStudyTimer, stopAndLogStudyTimer, discardStudyTimer, fmtTimerClock } from "../../lib/timer"
import { Icon } from "../../ui/icons"
import { PageHead, Sheet, haptic } from "../../ui/kit"
import { KeyDateSheet, useKeyDates, type KeyDate } from "../School"
import { AddTask, KINDS, TaskRow, TaskSheet, kindOf } from "../Tasks"
import { CourseSheet } from "./CourseSheet"
import { type Course, META_COLORS, META_ICONS, codeSlug, fmtSessionTime, norm, parseMeta, shortMeets, termPct, tint, useWork } from "./types"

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


export function ClassPage({ slug }: { slug: string }) {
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
  const dates = (kd ?? []).filter((k) => (k.course||'').split(/[,/]/).some(c=>norm(c)===norm(code)) && (k.day >= today() || !k.done)).sort((a, b) => a.day.localeCompare(b.day))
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

  const canvasHref = meta.canvas_url || meta.canvasUrl
  const quickLinks: { label: string; url: string }[] = [
    ...(canvasHref ? [{ label: 'Canvas', url: canvasHref }] : []),
    ...(meta.driveUrl ? [{ label: 'Folder', url: meta.driveUrl }] : []),
    ...(meta.syllabus_url ? [{ label: 'Syllabus', url: meta.syllabus_url }] : []),
    ...(meta.instructor_email ? [{ label: `Email instructor`, url: `mailto:${meta.instructor_email}` }] : []),
    ...(meta.links ?? []),
  ]

  const sessions = meta.sessions ?? []
  const prepList = meta.prepChecklist ?? []
  const modules = meta.modules ?? []
  const deliverables = meta.deliverables ?? []
  const linkedBooks = meta.linkedBooks ?? []
  const prepDone = prepList.filter((p) => p.done).length
  const startsIn = c?.starts_on && c.starts_on > t0 ? daysUntil(c.starts_on) : null

  async function togglePrep(itemId: string) {
    if (!c) return
    haptic()
    const nextPrep = prepList.map((p) => (p.id === itemId ? { ...p, done: !p.done } : p))
    const nextMeta: CourseMeta = { ...meta, prepChecklist: nextPrep }
    try {
      await patchRow('courses', c.id, { meta: nextMeta })
    } catch {
      /* toast shown */
    }
  }

  async function toggleModule(modId: string) {
    if (!c) return
    haptic()
    const nextMods = modules.map((m) => (m.id === modId ? { ...m, done: !m.done } : m))
    const nextMeta: CourseMeta = { ...meta, modules: nextMods }
    try {
      await patchRow('courses', c.id, { meta: nextMeta })
    } catch {
      /* toast shown */
    }
  }

  const activeTimerForCourse = timer.active && norm(timer.courseCode) === codeNorm
  const statusLabel = c?.status === 'current' ? 'Active' : c?.status === 'upcoming' ? 'Upcoming' : c?.status === 'planned' ? 'Planned' : c?.status === 'done' ? 'Completed' : c?.status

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
            <button type="button" class="btn ghost sm" onClick={() => setEditCourse(c ?? { code, status: 'upcoming' })}>
              {c ? 'Edit' : '+ Course'}
            </button>
          </div>
        }
      />

      {c && (
        <section class="course-banner" style={`--c:${color}`}>
          <div class="row between wrap" style="gap:10px;align-items:flex-start">
            <div class="row" style="gap:10px;min-width:0">
              <div class="badge" style={`width:40px;height:40px;border-radius:14px;--c:${color};flex:none`}>
                <Icon name={ico} size={20} />
              </div>
              <div style="min-width:0">
                <div class="row" style="gap:8px;flex-wrap:wrap">
                  <b style="font-size:16px">{c.name || c.code}</b>
                  <span class="pill" style={`--c:${color}`}>{statusLabel}</span>
                </div>
                <div class="faint tiny" style="margin-top:3px">
                  {[c.term, c.instructor, meta.room || shortMeets(c.meets), meta.office_hours ? `Office hours: ${meta.office_hours}` : null].filter(Boolean).join(' · ')}
                </div>
                {(meta.section || meta.crn || meta.building) && (
                  <div class="faint tiny" style="margin-top:2px">
                    {[meta.building, meta.section ? `Sec ${meta.section}` : null, meta.crn ? `CRN ${meta.crn}` : null].filter(Boolean).join(' · ')}
                  </div>
                )}
              </div>
            </div>
          </div>

          <div class="stats3" style="margin:14px 0 0">
            <div>
              <b>{prepList.length > 0 && startsIn != null ? `${prepDone}/${prepList.length}` : work.total ? `${work.done}/${work.total}` : '–'}</b>
              <span>{prepList.length > 0 && startsIn != null ? 'prep done' : 'items done'}</span>
            </div>
            <div>
              <b>{startsIn != null ? `${startsIn}d` : termPct(c) != null ? `${Math.round(termPct(c)! * 100)}%` : '–'}</b>
              <span>{startsIn != null ? 'until start' : 'through term'}</span>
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

      {(sessions.length > 0 || meta.campusNote || meta.whyItMatters) && (
        <section class="edu-detail-grid">
          {sessions.length > 0 && (
            <div class="card edu-subcard" style={`--accent:${color}`}>
              <div class="edu-sub-h">Weekly Schedule</div>
              <div class="edu-sessions">
                {sessions.map((s, idx) => (
                  <div key={idx} class="edu-session-row">
                    <span class="edu-s-day">{s.day}</span>
                    <span class="edu-s-time">{fmtSessionTime(s.start)} – {fmtSessionTime(s.end)}</span>
                    <span class="edu-s-meta">{[s.type, s.room].filter(Boolean).join(' · ')}</span>
                  </div>
                ))}
              </div>
            </div>
          )}
          {(meta.campusNote || meta.whyItMatters) && (
            <div class="card edu-subcard" style={`--accent:${color}`}>
              {meta.campusNote && (
                <div>
                  <div class="edu-sub-h">Logistics</div>
                  <p class="small" style="margin:0;line-height:1.45">{meta.campusNote}</p>
                </div>
              )}
              {meta.whyItMatters && (
                <div style={meta.campusNote ? 'margin-top:12px;padding-top:10px;border-top:1px solid var(--line)' : undefined}>
                  <div class="edu-sub-h">Focus</div>
                  <p class="muted small" style="margin:0;line-height:1.45">{meta.whyItMatters}</p>
                </div>
              )}
            </div>
          )}
        </section>
      )}

      {prepList.length > 0 && (
        <details class="acc" open={startsIn != null || prepDone < prepList.length}>
          <summary>
            <Icon name="check" size={17} />
            <span class="acc-title">Prep checklist</span>
            <span class="faint small" style="margin-left:auto">{prepDone}/{prepList.length}</span>
          </summary>
          <div class="acc-body">
            {prepList.map((item) => (
              <button key={item.id} type="button" class={`edu-check-row ${item.done ? 'done' : ''}`} onClick={() => togglePrep(item.id)}>
                <span class={`check ${item.done ? 'on' : ''}`} aria-hidden="true">
                  <Icon name="check" size={13} stroke={3} />
                </span>
                <span class="small grow" style="text-align:left">{item.text}</span>
              </button>
            ))}
          </div>
        </details>
      )}

      {modules.length > 0 && (
        <details class="acc" open={startsIn == null}>
          <summary>
            <Icon name="layers" size={17} />
            <span class="acc-title">Course units</span>
            <span class="faint small" style="margin-left:auto">{modules.filter((m) => m.done).length}/{modules.length}</span>
          </summary>
          <div class="acc-body">
            {modules.map((mod) => (
              <button key={mod.id} type="button" class={`edu-check-row ${mod.done ? 'done' : ''}`} onClick={() => toggleModule(mod.id)}>
                <span class={`check ${mod.done ? 'on' : ''}`} aria-hidden="true">
                  <Icon name="check" size={13} stroke={3} />
                </span>
                <span class="small grow" style="text-align:left">{mod.title}</span>
                {mod.weeks && <span class="faint tiny">{mod.weeks}</span>}
              </button>
            ))}
          </div>
        </details>
      )}

      {deliverables.length > 0 && (
        <details class="acc">
          <summary>
            <Icon name="target" size={17} />
            <span class="acc-title">Deliverables & exams</span>
            <span class="faint small" style="margin-left:auto">{deliverables.length}</span>
          </summary>
          <div class="acc-body">
            {deliverables.map((d) => (
              <div key={d.id} class="edu-deliv-row">
                <span class="small grow" style="font-weight:500">{d.name}</span>
                {d.kind && <span class="pill" style={`--c:${color}`}>{d.kind}</span>}
                {d.due && <span class="faint tiny">{fmtShort(d.due)}</span>}
              </div>
            ))}
          </div>
        </details>
      )}

      {linkedBooks.length > 0 && (
        <div class="card edu-subcard" style="margin-bottom:12px">
          <div class="row between" style="gap:8px">
            <div class="edu-sub-h" style="margin:0">Reading Shelf</div>
            <a class="link small" href="#/reading">Open Reading →</a>
          </div>
          <div class="chips" style="margin-top:8px">
            {linkedBooks.map((bk) => (
              <a key={bk} class="chip small" href="#/reading">
                <Icon name="book" size={13} /> {bk}
              </a>
            ))}
          </div>
        </div>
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

