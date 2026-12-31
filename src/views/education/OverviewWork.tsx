import { useState } from 'preact/hooks'
import { useStore } from '../../lib/store'
import type { Task } from '../../lib/types'
import { dayKey, detroitHHMM, fmtDay, inDays, today } from '../../lib/dates'
import { canvasCourseOf, KeyDateSheet, type KeyDate } from '../School'
import { courseOf, openTask, TaskSheet } from '../Tasks'
import { codeSlug, fmtSessionTime, norm, parseMeta, type Course } from './types'

type Entry = {
  id: string
  title: string
  course: string
  day: string
  time?: string | null
  task?: Task
  date?: KeyDate
}

export function OverviewWork({ courses, dates, preparing }: {
  courses: Course[]
  dates: KeyDate[] | null
  preparing: boolean
}) {
  const tasks = useStore(s => s.tasks)
  const events = useStore(s => s.events)
  const available = useStore(s => s.loaded || s.demo)
  const [edit, setEdit] = useState<Entry | null>(null)
  const [minutes, setMinutes] = useState(0)
  const [allPrep, setAllPrep] = useState(false)
  const [expanded, setExpanded] = useState(false)
  const codes = new Set(courses.map(c => norm(c.code)))
  const linked = (code: string | null) => !!code && codes.has(norm(code))
  const day = today()
  const clock = detroitHHMM()
  const end = inDays(6)
  const items: Entry[] = []
  for (const task of tasks) {
    const course = courseOf(task)
    if (course && linked(course) && openTask(task)) {
      items.push({ id: 't' + task.id, task, title: task.title, course, day: task.due_date || '', time: task.due_time })
    }
  }
  for (const date of dates ?? []) {
    if (date.done || date.kind === 'term' || !date.day) continue
    if (date.course ? !date.course.split(/[,/]/).some(linked) : date.day < day || date.day > end) continue
    items.push({ id: 'd' + date.id, date, title: date.title, course: date.course || 'Key date', day: date.day })
  }
  // A past calendar entry alone doesn't establish that work is overdue or complete.
  for (const event of events) {
    const course = canvasCourseOf(event.title)
    if (event.calendar_name !== 'Canvas' || !course || !linked(course) || /^lesson\b/i.test(event.title)) continue
    const start = new Date(event.starts_at)
    if (!Number.isFinite(+start)) continue
    const due = event.all_day ? event.starts_at.slice(0, 10) : dayKey(start)
    if (due < day || (!event.all_day && +start < Date.now()) || due > end) continue
    const title = event.title.replace(/\s*\[[^\]]+\]\s*$/, '')
    if (items.some(i => i.day === due && norm(i.course) === norm(course) && norm(i.title) === norm(title))) continue
    items.push({ id: 'e' + event.id, title, course, day: due, time: event.all_day ? null : detroitHHMM(start) })
  }
  const late = (i: Entry) => !!i.day && (i.day < day || (i.day === day && !!i.time && i.time < clock))
  const due = items.filter(i => i.day && i.day <= end)
  const overdue = due.filter(late).length
  const visible = items.filter(i => !minutes || (i.task?.estimate_min && i.task.estimate_min > 0 && i.task.estimate_min <= minutes))
    .sort((a, b) => (a.day || '9999').localeCompare(b.day || '9999') || (a.time || '24').localeCompare(b.time || '24'))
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
  return (
    <div class="folio-work">
      {preparing && !overdue && checklist}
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
          {available && dates && (dates.length || items.length) ? `${due.length - overdue} due in the next 7 days` : available && dates ? 'No linked work listed · Check sources' : 'Work data incomplete'}
        </small>
        {visible.slice(0, expanded ? undefined : 3).map(i => {
          const duration = i.task?.estimate_min
          const content = <>
            <span>{i.title}<small>{i.course}{duration ? ` · ${duration} min` : ''}</small></span>
            <small class={late(i) ? 'folio-late' : ''}>
              {i.day ? fmtDay(i.day) : 'Undated'}
              {i.time && <small>{fmtSessionTime(i.time)}</small>}
            </small>
          </>
          return i.task || i.date
            ? <button key={i.id} class="folio-entry" onClick={() => setEdit(i)}>{content}</button>
            : <a key={i.id} class="folio-entry" href={`#/school/c-${codeSlug(i.course)}`}>{content}</a>
        })}
        {minutes > 0 && !visible.length && <p class="muted small">No task with a matching estimate.</p>}
        {visible.length > 3 && <button class="folio-link" onClick={() => setExpanded(!expanded)} aria-expanded={expanded}>
          {expanded ? 'Show less' : `Show all ${visible.length} items`}
        </button>}
      </section>
      {(!preparing || !!overdue) && checklist}
      <TaskSheet task={edit?.task ?? null} onClose={() => setEdit(null)} />
      <KeyDateSheet value={edit?.date ?? null} courses={courses} onClose={() => setEdit(null)} />
    </div>
  )
}
