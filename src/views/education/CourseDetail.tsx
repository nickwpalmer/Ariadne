import { useEffect, useState } from "preact/hooks"
import { useStore, toast } from "../../lib/store"
import { useRows, patchRow } from "../../lib/rows"
import { dayKey, daysUntil, fmtDay, fmtShort, fmtWeekday, fromKey, today } from "../../lib/dates"
import { usePrefs } from "../../lib/prefs"
import type { CourseMeta, Task } from "../../lib/types"
import { useStudyTimer, startStudyTimer, pauseStudyTimer, resumeStudyTimer, stopAndLogStudyTimer, discardStudyTimer, fmtTimerClock } from "../../lib/timer"
import { Icon } from "../../ui/icons"
import { PageHead, Sheet, haptic } from "../../ui/kit"
import { KeyDateSheet, useKeyDates, type KeyDate } from "../School"
import { AddTask, KINDS, TaskRow, TaskSheet, kindOf } from "../Tasks"
import { CourseSheet } from "./CourseSheet"
import { type Course, META_COLORS, META_ICONS, codeSlug, fmtSessionTime, isUpcomingStatus, norm, parseMeta, shortMeets, termRank, tint, useWork } from "./types"
import { clock12, linkLabels, nextMeeting, patternsFor, relDay, safeHref, termSpan } from "./courseSchedule"
import "./course-room.css"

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
    // Start from everything already stored (sessions, prep, units, deliverables, …) so editing links never drops it.
    const base: CourseMeta = { ...parseMeta(course.meta) }
    for (const key of ['color', 'icon', 'room', 'office_hours', 'instructor_email', 'canvas_url', 'syllabus_url', 'links'] as const) delete base[key]
    const next: CourseMeta = {
      ...base,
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


type Up =
  | { k: 'task'; day: string | null; t: Task }
  | { k: 'date'; day: string; kd: KeyDate }
  | { k: 'canvas'; day: string; title: string }

const shiftDay = (k: string, n: number) => dayKey(new Date(fromKey(k).getTime() + n * 86400000))

/** Calligraphic thread that signs the course hero. Decorative; the page reads the same without it. */
function HeroThread() {
  return (
    <svg class="cr-thread" viewBox="0 0 400 44" preserveAspectRatio="none" aria-hidden="true" focusable="false">
      <defs>
        <linearGradient id="cr-g" x1="0" x2="1">
          <stop offset="0" stop-color="var(--gold-bright)" stop-opacity="0" />
          <stop offset="0.25" stop-color="var(--gold-bright)" />
          <stop offset="0.7" stop-color="var(--gold)" />
          <stop offset="1" stop-color="var(--gold)" />
        </linearGradient>
      </defs>
      <path class="cr-thread-halo" d="M-10 32 C 50 -4, 100 44, 170 24 S 270 -2, 320 24 S 390 40, 412 10" />
      <path class="cr-thread-line" d="M-10 32 C 50 -4, 100 44, 170 24 S 270 -2, 320 24 S 390 40, 412 10" />
    </svg>
  )
}

export function ClassPage({ slug }: { slug: string }) {
  const courses = useRows<Course>('courses')
  const eduArea = useStore((s) => s.areas.find((a) => a.key === 'education'))
  const notes = useStore((s) => s.notes)
  const { pauseMotion } = usePrefs()
  const [kd] = useKeyDates()
  const [edit, setEdit] = useState<Task | null>(null)
  const [editCourse, setEditCourse] = useState<Partial<Course> | null>(null)
  const [customizeCourse, setCustomizeCourse] = useState<Course | null>(null)
  const [editDate, setEditDate] = useState<Partial<KeyDate> | null>(null)
  const [pickId, setPickId] = useState<string | null>(null)
  const [showAll, setShowAll] = useState(false)
  const [newPrep, setNewPrep] = useState('')
  const timer = useStudyTimer()

  // The same course code can appear in more than one term. Prefer the live one; let the user flip between them.
  const rank = (x: Course) => (x.status === 'current' ? 0 : isUpcomingStatus(x.status) ? 1 : 2)
  const sameCode = (courses ?? []).filter((x) => norm(x.code) === norm(slug)).sort((a, b) => rank(a) - rank(b) || termRank(b.term).localeCompare(termRank(a.term)))
  const c = sameCode.find((x) => x.id === pickId) ?? sameCode[0]
  const i = c ? (courses ?? []).findIndex((x) => x.id === c.id) : -1
  const code = c?.code ?? slug.replace(/-/g, ' ')
  const codeNorm = norm(code)
  const meta = parseMeta(c?.meta)
  const work = useWork(code)

  const t0 = today()
  const multi = sameCode.length > 1
  const winLo = c?.starts_on ? shiftDay(c.starts_on, -21) : null
  const winHi = c?.ends_on ? shiftDay(c.ends_on, 21) : null
  const inTerm = (day: string | null | undefined) => !multi || !day || ((!winLo || day >= winLo) && (!winHi || day <= winHi))

  const byDue = (a: Task, b: Task) => (a.due_date ?? '9').localeCompare(b.due_date ?? '9')
  const allOpen = [...work.open].sort(byDue)
  const openT = allOpen.filter((t) => inTerm(t.due_date))
  const strayT = allOpen.filter((t) => !inTerm(t.due_date))
  const doneT = [...work.doneTasks].sort((a, b) => (b.completed_at ?? '').localeCompare(a.completed_at ?? ''))
  const dates = (kd ?? [])
    .filter((k) => (k.course || '').split(/[,/]/).some((x) => norm(x) === codeNorm) && (k.day >= t0 || !k.done) && inTerm(k.day))
    .sort((a, b) => a.day.localeCompare(b.day))
  const nowMs = Date.now()
  const upcomingCanvas = work.canvas
    .filter((ev) => Date.parse(ev.starts_at) >= nowMs)
    .sort((a, b) => Date.parse(a.starts_at) - Date.parse(b.starts_at))
    .slice(0, 8)
  const color = meta.color || (i >= 0 ? tint(i) : 'var(--lilac)')
  const ico = meta.icon || 'school'

  const slugCode = codeSlug(code).toLowerCase()
  const courseNotes = notes.filter((n) => {
    const hay = `${n.title ?? ''} ${n.body ?? ''}`.toUpperCase()
    const tagMatch = (n.tags ?? []).some((tg) => tg.toLowerCase() === slugCode || norm(tg) === codeNorm)
    return tagMatch || hay.includes(code.toUpperCase()) || hay.includes(codeNorm)
  })

  const links = linkLabels(meta)
  const custom = meta.links ?? []
  const sessions = meta.sessions ?? []
  const prepList = meta.prepChecklist ?? []
  const modules = meta.modules ?? []
  const deliverables = meta.deliverables ?? []
  const linkedBooks = meta.linkedBooks ?? []
  const prepDone = prepList.filter((p) => p.done).length
  const prepOpen = prepList.length - prepDone
  const startsIn = c?.starts_on && c.starts_on > t0 ? daysUntil(c.starts_on) : null
  const span = termSpan(c?.starts_on ?? null, c?.ends_on ?? null)

  const pats = patternsFor(meta, c?.meets ?? null)
  const next = nextMeeting(pats, c?.starts_on ?? null, c?.ends_on ?? null)
  const room = next?.room || meta.room || (c?.meets?.includes('·') ? c.meets.split('·').slice(1).join('·').trim() : '')
  const nextExam = dates.find((k) => k.kind === 'exam' && !k.done && k.day >= t0)

  // Everything with a date or a deadline, in one ordered stream.
  const ups: Up[] = [
    ...openT.map((t) => ({ k: 'task', day: t.due_date, t }) as Up),
    ...dates.filter((k) => !k.done).map((kd2) => ({ k: 'date', day: kd2.day, kd: kd2 }) as Up),
    ...upcomingCanvas.map((ev) => ({ k: 'canvas', day: ev.all_day ? ev.starts_at.slice(0, 10) : dayKey(new Date(ev.starts_at)), title: ev.title.replace(/\s*\[[^\]]+\]\s*$/, '').replace(/^HW \| /, 'HW ') }) as Up),
  ].sort((a, b) => (a.day ?? '9999').localeCompare(b.day ?? '9999'))
  const upShown = showAll ? ups : ups.slice(0, 6)

  const missing: { label: string; go: () => void }[] = []
  if (c) {
    if (!pats.length && !c.meets) missing.push({ label: 'Meeting time', go: () => setEditCourse(c) })
    if (!room) missing.push({ label: 'Room', go: () => setCustomizeCourse(c) })
    if (!c.instructor) missing.push({ label: 'Instructor', go: () => setEditCourse(c) })
    if (!c.starts_on || !c.ends_on) missing.push({ label: 'Term dates', go: () => setEditCourse(c) })
  }

  async function saveMeta(next2: CourseMeta) {
    if (!c) return
    try {
      await patchRow('courses', c.id, { meta: next2 })
    } catch {
      /* toast shown */
    }
  }
  function togglePrep(itemId: string) {
    haptic()
    void saveMeta({ ...meta, prepChecklist: prepList.map((p) => (p.id === itemId ? { ...p, done: !p.done } : p)) })
  }
  function addPrep(e: Event) {
    e.preventDefault()
    const text = newPrep.trim()
    if (!text || !c) return
    setNewPrep('')
    void saveMeta({ ...meta, prepChecklist: [...prepList, { id: `${slugCode}-p${Date.now().toString(36)}`, text, done: false }] })
  }
  function removePrep(itemId: string) {
    void saveMeta({ ...meta, prepChecklist: prepList.filter((p) => p.id !== itemId) })
  }
  function toggleModule(modId: string) {
    haptic()
    void saveMeta({ ...meta, modules: modules.map((m) => (m.id === modId ? { ...m, done: !m.done } : m)) })
  }

  const activeTimerForCourse = timer.active && norm(timer.courseCode) === codeNorm
  const statusLabel = c?.status === 'current' ? 'Active' : c?.status === 'upcoming' ? 'Upcoming' : c?.status === 'planned' ? 'Planned' : c?.status === 'done' ? 'Completed' : c?.status
  const nextLabel = next ? (next.inProgress ? 'In class now' : relDay(next.day)) : ''
  const trackedDone = doneT.length
  const trackedTotal = doneT.length + allOpen.length

  return (
    <div class={`cr ${pauseMotion ? 'still' : ''}`} style={`--c:${color}`}>
      <PageHead
        title={c?.term ?? 'Class'}
        sub="Course room"
        back="#/school"
        icon={ico}
        color={color}
        action={
          <div class="row" style="gap:6px">
            {c && (
              <button type="button" class="btn ghost sm" onClick={() => setCustomizeCourse(c)} title="Customize course look & links">
                <Icon name="gear" size={14} /> Style
              </button>
            )}
            <button type="button" class="btn ghost sm" onClick={() => setEditCourse(c ?? { code, status: 'upcoming' })}>
              {c ? 'Edit' : '+ Course'}
            </button>
          </div>
        }
      />

      {multi && (
        <div class="chips cr-terms" role="tablist" aria-label="Terms for this course code">
          {sameCode.map((x) => (
            <button type="button" role="tab" aria-selected={x.id === c?.id} class={`chip small ${x.id === c?.id ? 'on' : ''}`} onClick={() => setPickId(x.id)}>
              {x.term}
            </button>
          ))}
        </div>
      )}

      {/* The room: identity + next meeting */}
      <section class="cr-hero" aria-label={`${code} overview`}>
        {c && <HeroThread />}
        <div class="cr-hero-top">
          <span class="cr-seal" aria-hidden="true">
            <Icon name={ico} size={22} />
          </span>
          <div class="cr-id">
            <div class="cr-code">{code}</div>
            <div class="cr-name">{c?.name || 'Course not added to a term yet'}</div>
          </div>
          {statusLabel && <span class="cr-status">{statusLabel}</span>}
        </div>

        {c ? (
          <div class="cr-next">
            <div class="cr-next-main">
              <div class="cr-eyebrow">{next ? (next.inProgress ? 'Class now' : 'Next class') : 'Meets'}</div>
              {next ? (
                <>
                  <div class="cr-when">
                    <span class="cr-when-day">{fmtWeekday(next.day)}</span> {clock12(next.start)}
                    <span class="cr-when-end"> – {clock12(next.end)}</span>
                  </div>
                  <div class="cr-rel">
                    {nextLabel}
                    {next.day !== t0 ? ` · ${fmtShort(next.day)}` : ''}
                    {next.type ? ` · ${next.type}` : ''}
                  </div>
                </>
              ) : c.meets ? (
                <div class="cr-when cr-when-raw">{shortMeets(c.meets)}</div>
              ) : (
                <button type="button" class="cr-add-inline" onClick={() => setEditCourse(c)}>
                  + Add meeting time
                </button>
              )}
            </div>
            <dl class="cr-facts">
              <div>
                <dt>Room</dt>
                <dd>{room || <button type="button" class="cr-add-inline" onClick={() => setCustomizeCourse(c)}>+ Add</button>}</dd>
              </div>
              <div>
                <dt>Instructor</dt>
                <dd>{c.instructor || <button type="button" class="cr-add-inline" onClick={() => setEditCourse(c)}>+ Add</button>}</dd>
              </div>
              {nextExam && (
                <div>
                  <dt>Next exam</dt>
                  <dd>
                    {fmtShort(nextExam.day)} <span class="cr-dim">· {relDay(nextExam.day).toLowerCase()}</span>
                  </dd>
                </div>
              )}
            </dl>
          </div>
        ) : (
          <p class="cr-empty">This code isn't in a term yet. Add it to start tracking meetings, links and work.</p>
        )}

        {/* Immediate access */}
        {c && (
          <div class="cr-links" aria-label="Course links">
            {links.canvas && (
              <a class="cr-link" href={safeHref(links.canvas.url)} target="_blank" rel="noopener noreferrer">
                <Icon name="external" size={14} /> {links.canvas.label}
              </a>
            )}
            {links.syllabus && (
              <a class="cr-link" href={safeHref(links.syllabus.url)} target="_blank" rel="noopener noreferrer">
                <Icon name="note" size={14} /> {links.syllabus.label}
              </a>
            )}
            {links.folder && (
              <a class="cr-link" href={safeHref(links.folder.url)} target="_blank" rel="noopener noreferrer">
                <Icon name="external" size={14} /> {links.folder.label}
              </a>
            )}
            {meta.instructor_email && (
              <a class="cr-link" href={`mailto:${meta.instructor_email}`}>
                <Icon name="note" size={14} /> Email
              </a>
            )}
            {custom.map((l) => (
              <a class="cr-link" href={safeHref(l.url)} target="_blank" rel="noopener noreferrer">
                <Icon name="external" size={14} /> {l.label}
              </a>
            ))}
            {!links.canvas && (
              <button type="button" class="cr-link ghost" onClick={() => setCustomizeCourse(c)}>
                + Canvas link
              </button>
            )}
            {!links.syllabus && (
              <button type="button" class="cr-link ghost" onClick={() => setCustomizeCourse(c)}>
                + Syllabus
              </button>
            )}
            {!links.folder && !custom.length && (
              <button type="button" class="cr-link ghost" onClick={() => setCustomizeCourse(c)}>
                + Resource
              </button>
            )}
          </div>
        )}
      </section>

      {/* Quick capture, course already chosen */}
      <section class="cr-capture" aria-label={`Add to ${code}`}>
        <AddTask defaults={{ area_id: eduArea?.id ?? null, tags: [codeSlug(code)], status: 'open' }} placeholder={`Add an assignment to ${code}…`} />
        <div class="cr-capture-hint">Try “Problem set 4 fri !2” · filed under {code}</div>
      </section>

      {/* Before the term / before class */}
      {c && (prepOpen > 0 || startsIn != null) && prepList.length > 0 && (
        <section class="cr-card cr-prep" aria-label="Preparation">
          <div class="cr-card-h">
            <h2>{startsIn != null ? `Before day one · ${startsIn}d` : 'Get ready'}</h2>
            <span class="cr-count">
              {prepDone}/{prepList.length}
            </span>
          </div>
          {prepList.map((item) => (
            <div class={`cr-check ${item.done ? 'done' : ''}`}>
              <button type="button" class="cr-check-btn" aria-pressed={item.done} onClick={() => togglePrep(item.id)}>
                <span class={`check ${item.done ? 'on' : ''}`} aria-hidden="true">
                  <Icon name="check" size={13} stroke={3} />
                </span>
                <span class="grow">{item.text}</span>
              </button>
              <button type="button" class="cr-x" aria-label={`Remove ${item.text}`} onClick={() => removePrep(item.id)}>
                <Icon name="x" size={13} />
              </button>
            </div>
          ))}
          <form class="cr-add-prep" onSubmit={addPrep}>
            <input class="input" aria-label="Add a preparation item" placeholder="+ Add a prep step" value={newPrep} onInput={(e) => setNewPrep((e.target as HTMLInputElement).value)} />
          </form>
        </section>
      )}

      {/* What's coming */}
      <section class="cr-card" aria-label="Coming up">
        <div class="cr-card-h">
          <h2>Coming up</h2>
          <button type="button" class="cr-mini" onClick={() => setEditDate({ course: code, kind: 'exam', day: t0 })}>
            <Icon name="plus" size={13} /> Exam or date
          </button>
        </div>
        {ups.length === 0 && (
          <p class="cr-empty">
            Nothing due for {code}. Add an assignment above, or put an exam on the thread.
          </p>
        )}
        {upShown.map((u) =>
          u.k === 'task' ? (
            <TaskRow t={u.t} onOpen={setEdit} />
          ) : u.k === 'date' ? (
            <div
              class="cr-up tap"
              role="button"
              tabIndex={0}
              onClick={() => setEditDate(u.kd)}
              onKeyDown={(ev) => {
                if (ev.target !== ev.currentTarget) return
                if (ev.key === 'Enter' || ev.key === ' ') {
                  ev.preventDefault()
                  setEditDate(u.kd)
                }
              }}
            >
              <button
                type="button"
                class="check sm"
                aria-label="Mark done"
                onClick={(ev) => {
                  ev.stopPropagation()
                  haptic()
                  patchRow('key_dates', u.kd.id, { done: true }).catch(() => {})
                }}
              />
              <span class="grow ellipsis">
                {u.kd.title}
                {u.kd.kind === 'exam' && <span class="cr-badge exam">Exam</span>}
              </span>
              <span class={`cr-day ${u.day < t0 ? 'late' : ''}`}>{fmtDay(u.day)}</span>
            </div>
          ) : (
            <div class="cr-up">
              <span class="due-src" title="From Canvas">C</span>
              <span class="grow ellipsis">{u.title}</span>
              <span class="cr-day">{fmtWeekday(u.day)} {fmtShort(u.day)}</span>
            </div>
          ),
        )}
        {ups.length > 6 && (
          <button type="button" class="cr-more" onClick={() => setShowAll(!showAll)}>
            {showAll ? 'Show fewer' : `Show all ${ups.length}`}
          </button>
        )}
      </section>

      {/* Honest progress on the thread */}
      {c && (
        <section class="cr-card cr-progress" aria-label="Progress">
          <div class="cr-card-h">
            <h2>On the thread</h2>
            {span && (
              <span class="cr-count">
                {span.state === 'before' ? `Starts in ${startsIn}d` : span.state === 'after' ? 'Term ended' : `Week ${span.week} of ${span.weeks}`}
              </span>
            )}
          </div>
          {span ? (
            <div class="cr-track" role="img" aria-label={`${Math.round(span.pct * 100)} percent through the term`}>
              <div class="cr-track-line" />
              <div class="cr-track-fill" style={`--p:${span.pct}`} />
              {dates
                .filter((k) => k.kind === 'exam')
                .map((k) => (
                  <i class={`cr-mark ${k.done ? 'done' : ''}`} style={`left:${span.at(k.day) * 100}%`} title={`${k.title} · ${fmtShort(k.day)}`} />
                ))}
              {span.state === 'during' && <i class="cr-here" style={`left:${span.pct * 100}%`} />}
            </div>
          ) : (
            <p class="cr-empty">
              Term dates aren't set, so there's no timeline yet.{' '}
              <button type="button" class="cr-add-inline" onClick={() => setEditCourse(c)}>Add dates</button>
            </p>
          )}
          <div class="cr-stats">
            {trackedTotal > 0 ? (
              <div>
                <b>
                  {trackedDone}/{trackedTotal}
                </b>
                <span>tasks done</span>
              </div>
            ) : (
              <div>
                <b>0</b>
                <span>tasks tracked</span>
              </div>
            )}
            {prepList.length > 0 && (
              <div>
                <b>
                  {prepDone}/{prepList.length}
                </b>
                <span>prep steps</span>
              </div>
            )}
            {modules.length > 0 && (
              <div>
                <b>
                  {modules.filter((m) => m.done).length}/{modules.length}
                </b>
                <span>units</span>
              </div>
            )}
            {c.grade && (
              <div>
                <b>{c.grade}</b>
                <span>final grade</span>
              </div>
            )}
          </div>
          <p class="cr-foot">Counts only what you've added to Ariadne here. It isn't your grade or a measure of how you're doing.</p>
        </section>
      )}

      {missing.length > 0 && c && (
        <div class="cr-missing" aria-label="Details to fill in">
          <span>Still to fill in</span>
          {missing.map((m) => (
            <button type="button" class="cr-link ghost" onClick={m.go}>
              + {m.label}
            </button>
          ))}
        </div>
      )}

      {/* Deeper rooms, closed by default */}
      <details class="acc cr-acc" open={!!activeTimerForCourse}>
        <summary>
          <Icon name="timer" size={17} />
          <span class="acc-title">Study</span>
          <span class="faint small" style="margin-left:auto">
            {activeTimerForCourse ? fmtTimerClock(timer.elapsedSec) : `Timer · ${courseNotes.length} note${courseNotes.length === 1 ? '' : 's'}`}
          </span>
        </summary>
        <div class="acc-body">
          {activeTimerForCourse ? (
            <div class="timer-card" style={`--c:${color}`}>
              <div class="faint tiny">
                {timer.mode === 'pomodoro25' ? '25m Pomodoro' : timer.mode === 'pomodoro50' ? '50m Deep focus' : 'Open stopwatch'} · {code}
              </div>
              <div class="timer-clock">{fmtTimerClock(timer.mode !== 'stopwatch' ? (timer.remainingSec ?? 0) : timer.elapsedSec)}</div>
              <div class="row wrap" style="justify-content:center;gap:8px;margin-top:12px">
                <button type="button" class="btn sm" onClick={() => (timer.running ? pauseStudyTimer() : resumeStudyTimer())}>
                  <Icon name={timer.running ? 'pause' : 'play'} size={14} /> {timer.running ? 'Pause' : 'Resume'}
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
              <button type="button" class="btn primary sm" onClick={() => { haptic(); startStudyTimer('pomodoro25', code, c?.name ?? null) }}>
                <Icon name="play" size={14} /> 25m Pomodoro
              </button>
              <button type="button" class="btn sm" onClick={() => { haptic(); startStudyTimer('pomodoro50', code, c?.name ?? null) }}>
                <Icon name="play" size={14} /> 50m Deep Focus
              </button>
              <button type="button" class="btn ghost sm" onClick={() => { haptic(); startStudyTimer('stopwatch', code, c?.name ?? null) }}>
                <Icon name="timer" size={14} /> Stopwatch
              </button>
            </div>
          )}
          <div class="cr-sub">Notes &amp; study guides</div>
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
          {linkedBooks.length > 0 && (
            <>
              <div class="cr-sub">Reading shelf</div>
              <div class="chips">
                {linkedBooks.map((bk) => (
                  <a key={bk} class="chip small" href="#/reading">
                    <Icon name="book" size={13} /> {bk}
                  </a>
                ))}
              </div>
            </>
          )}
        </div>
      </details>

      {(modules.length > 0 || deliverables.length > 0 || prepList.length > 0) && (
        <details class="acc cr-acc">
          <summary>
            <Icon name="layers" size={17} />
            <span class="acc-title">Syllabus map</span>
            <span class="faint small" style="margin-left:auto">
              {[modules.length ? `${modules.length} units` : null, deliverables.length ? `${deliverables.length} deliverables` : null].filter(Boolean).join(' · ')}
            </span>
          </summary>
          <div class="acc-body">
            {modules.length > 0 && <div class="cr-sub">Units</div>}
            {modules.map((mod) => (
              <button type="button" class={`edu-check-row ${mod.done ? 'done' : ''}`} onClick={() => toggleModule(mod.id)}>
                <span class={`check ${mod.done ? 'on' : ''}`} aria-hidden="true">
                  <Icon name="check" size={13} stroke={3} />
                </span>
                <span class="small grow" style="text-align:left">{mod.title}</span>
                {mod.weeks && <span class="faint tiny">{mod.weeks}</span>}
              </button>
            ))}
            {deliverables.length > 0 && <div class="cr-sub">Deliverables &amp; exams</div>}
            {deliverables.map((d) => (
              <div key={d.id} class="edu-deliv-row">
                <span class="small grow" style="font-weight:500">{d.name}</span>
                {d.kind && <span class="pill" style={`--c:${color}`}>{d.kind}</span>}
                {d.due && <span class="faint tiny">{fmtShort(d.due)}</span>}
              </div>
            ))}
            {prepList.length > 0 && prepOpen === 0 && startsIn == null && (
              <>
                <div class="cr-sub">Preparation · all done</div>
                {prepList.map((item) => (
                  <button type="button" class="edu-check-row done" onClick={() => togglePrep(item.id)}>
                    <span class="check on" aria-hidden="true"><Icon name="check" size={13} stroke={3} /></span>
                    <span class="small grow" style="text-align:left">{item.text}</span>
                  </button>
                ))}
              </>
            )}
          </div>
        </details>
      )}

      <details class="acc cr-acc">
        <summary>
          <Icon name="tasks" size={17} />
          <span class="acc-title">All coursework</span>
          <span class="faint small" style="margin-left:auto">{allOpen.length} open{doneT.length ? ` · ${doneT.length} done` : ''}</span>
        </summary>
        <div class="acc-body">
          {openT.length > 0 ? (
            [...KINDS, { key: 'other', label: 'Other' }].map((k) => {
              const g = openT.filter((t) => kindOf(t) === k.key)
              return g.length ? (
                <div style="margin-bottom:10px">
                  <div class="cr-sub">{k.label} ({g.length})</div>
                  {g.map((t) => <TaskRow t={t} onOpen={setEdit} />)}
                </div>
              ) : null
            })
          ) : (
            <p class="muted small" style="margin:4px 0">Nothing open for {code}.</p>
          )}
          {strayT.length > 0 && (
            <div style="margin-bottom:10px">
              <div class="cr-sub">Dated outside this term ({strayT.length})</div>
              {strayT.map((t) => <TaskRow t={t} onOpen={setEdit} />)}
            </div>
          )}
          {doneT.length > 0 && (
            <>
              <div class="cr-sub">Completed</div>
              {doneT.slice(0, 15).map((t) => <TaskRow t={t} onOpen={setEdit} />)}
            </>
          )}
        </div>
      </details>

      <details class="acc cr-acc">
        <summary>
          <Icon name="mapPin" size={17} />
          <span class="acc-title">Schedule &amp; details</span>
          <span class="faint small" style="margin-left:auto">{room || shortMeets(c?.meets ?? null) || 'Details'}</span>
        </summary>
        <div class="acc-body">
          <dl class="cr-detail">
            {c?.instructor && <div><dt>Instructor</dt><dd>{c.instructor}</dd></div>}
            {meta.instructor_email && <div><dt>Email</dt><dd><a href={`mailto:${meta.instructor_email}`}>{meta.instructor_email}</a></dd></div>}
            {c?.meets && <div><dt>Meets</dt><dd>{c.meets}</dd></div>}
            {room && <div><dt>Room</dt><dd>{[meta.building, room].filter(Boolean).join(' · ')}</dd></div>}
            {meta.office_hours && <div><dt>Office hours</dt><dd>{meta.office_hours}</dd></div>}
            {(meta.section || meta.crn) && <div><dt>Section</dt><dd>{[meta.section ? `Sec ${meta.section}` : null, meta.crn ? `CRN ${meta.crn}` : null].filter(Boolean).join(' · ')}</dd></div>}
            {(c?.starts_on || c?.ends_on) && <div><dt>Term</dt><dd>{c.term} · {c.starts_on ? `${fmtShort(c.starts_on)} – ${c.ends_on ? fmtShort(c.ends_on) : '…'}` : ''}</dd></div>}
            {c?.credits != null && <div><dt>Credits</dt><dd>{c.credits}</dd></div>}
          </dl>
          {sessions.length > 0 && (
            <div class="edu-sessions" style="margin-top:10px">
              {sessions.map((s, idx) => (
                <div key={idx} class="edu-session-row">
                  <span class="edu-s-day">{s.day}</span>
                  <span class="edu-s-time">{fmtSessionTime(s.start)} – {fmtSessionTime(s.end)}</span>
                  <span class="edu-s-meta">{[s.type, s.room].filter(Boolean).join(' · ')}</span>
                </div>
              ))}
            </div>
          )}
          {(meta.campusNote || meta.whyItMatters) && (
            <div class="cr-notes">
              {meta.campusNote && <p><b>Logistics.</b> {meta.campusNote}</p>}
              {meta.whyItMatters && <p><b>Focus.</b> {meta.whyItMatters}</p>}
            </div>
          )}
          {c && (
            <div class="row" style="gap:8px;margin-top:12px">
              <button type="button" class="btn sm" onClick={() => setCustomizeCourse(c)}>Look, room &amp; links</button>
              <button type="button" class="btn ghost sm" onClick={() => setEditCourse(c)}>Course details</button>
            </div>
          )}
        </div>
      </details>

      <TaskSheet task={edit} onClose={() => setEdit(null)} />
      <CourseSheet value={editCourse} onClose={() => setEditCourse(null)} />
      <CourseMetaSheet course={customizeCourse} fallbackColor={color} onClose={() => setCustomizeCourse(null)} />
      <KeyDateSheet value={editDate} courses={courses ?? []} onClose={() => setEditDate(null)} />
    </div>
  )
}
