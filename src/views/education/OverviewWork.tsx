import { useState } from 'preact/hooks'
import { fmtDay } from '../../lib/dates'
import { KeyDateSheet, type KeyDate } from '../School'
import { TaskSheet } from '../Tasks'
import { codeSlug, fmtSessionTime, norm, parseMeta, type Course } from './types'
import { isLongOverdue, isOutstanding, useAcademicWork, type WorkItem } from './work'

export function OverviewWork({ courses, preparing }: {
  courses: Course[]
  preparing: boolean
}) {
  const work = useAcademicWork()
  const [edit, setEdit] = useState<WorkItem | null>(null)
  const [minutes, setMinutes] = useState(0)
  const [allPrep, setAllPrep] = useState(false)
  const [expanded, setExpanded] = useState(false)
  const [showOld, setShowOld] = useState(false)
  const codes = new Set(courses.map(c => norm(c.code)))
  const ids = new Set(courses.map(c => c.id))
  const soon = (i: WorkItem) => i.daysAway != null && i.daysAway >= 0 && i.daysAway <= 7
  const items = work.items.filter(i => {
    if (!isOutstanding(i) || i.keyDate?.kind === 'term') return false
    // Dates without a course matter here only when they are close.
    if (!i.courses.length) return soon(i)
    return i.courses.some(c => codes.has(norm(c))) && (!i.courseId || ids.has(i.courseId))
  })
  const old = items.filter(isLongOverdue)
  const current = items.filter(i => !isLongOverdue(i))
  const overdue = current.filter(i => i.bucket === 'overdue').length
  // Term and event dates are listed, but only work counts as due.
  const week = items.filter(i => i.kind !== 'date' && soon(i)).length
  // Prep leads before term, unless real work is already late or close.
  const prepFirst = preparing && !overdue && !week
  const visible = current
    .filter(i => !minutes || (i.task?.estimate_min && i.task.estimate_min > 0 && i.task.estimate_min <= minutes))
  const prep = courses.flatMap(c => (parseMeta(c.meta).prepChecklist ?? [])
    .filter(p => !p.done).map(p => ({ ...p, code: c.code })))
  const checklist = prep.length > 0 && (
    <section data-education-anchor="prep">
      <h3>Before class</h3>
      {prep.slice(0, allPrep ? undefined : 3).map(p => (
        <a key={p.code + p.id} class="folio-entry" href={`#/school/c-${codeSlug(p.code)}`}>
          <span>{p.text}</span><small>{p.code}</small>
        </a>
      ))}
      {prep.length > 3 && <button class="folio-link" onClick={() => setAllPrep(!allPrep)} aria-expanded={allPrep}>
        {allPrep ? 'Show less' : `Show all ${prep.length} steps`}
      </button>}
    </section>
  )
  const entry = (i: WorkItem) => {
    const duration = i.task?.estimate_min
    const course = i.courses.join(', ') || 'Key date'
    const content = <>
      <span>{i.title}<small>{course}{duration ? ` · ${duration} min` : ''}{i.similar.length ? ' · Check date' : ''}</small></span>
      <small class={i.bucket === 'overdue' ? 'folio-late' : ''}>
        {i.day ? fmtDay(i.day) : 'Undated'}
        {i.time && <small>{fmtSessionTime(i.time)}</small>}
      </small>
    </>
    return i.task || i.keyDate || !i.courses.length
      ? <button key={i.key} class="folio-entry" onClick={() => setEdit(i)}>{content}</button>
      : <a key={i.key} class="folio-entry" href={`#/school/c-${codeSlug(i.courses[0]!)}`}>{content}</a>
  }
  return (
    <div class="folio-work">
      {prepFirst && checklist}
      <section data-education-anchor="work">
        <div class="folio-heading">
          <h3>On my desk</h3>
          <select aria-label="Available study time" value={minutes} onChange={e => {
            setMinutes(Number(e.currentTarget.value))
            setExpanded(false)
          }}>
            <option value="0">Any time</option>
            {[15, 30, 60].map(m => <option key={m} value={m}>≤ {m} min</option>)}
          </select>
        </div>
        <small role="status">
          {overdue > 0 && <strong>{overdue} overdue · </strong>}
          {!work.complete
            ? work.loading ? 'Loading work…' : 'Work data incomplete'
            : items.length ? `${week} due in the next 7 days` : 'No linked work listed · Check sources'}
          {work.complete && work.stale && ' · May be out of date'}
        </small>
        {visible.slice(0, expanded ? undefined : 3).map(entry)}
        {minutes > 0 && !visible.length && <p class="muted small">No task with a matching estimate.</p>}
        {visible.length > 3 && <button class="folio-link" onClick={() => setExpanded(!expanded)} aria-expanded={expanded}>
          {expanded ? 'Show less' : `Show all ${visible.length} items`}
        </button>}
        {old.length > 0 && <button class="folio-link" onClick={() => setShowOld(!showOld)} aria-expanded={showOld}>
          {old.length} overdue more than a month
        </button>}
        {showOld && old.map(entry)}
      </section>
      {!prepFirst && checklist}
      <TaskSheet task={edit?.task ?? null} onClose={() => setEdit(null)} />
      <KeyDateSheet value={(!edit?.task && (edit?.keyDate as KeyDate | undefined)) || null} courses={courses} onClose={() => setEdit(null)} />
    </div>
  )
}
