import { useEffect, useState } from 'preact/hooks'
import { useStore, toast } from '../lib/store'
import { useRows, registerDemo, addRow, patchRow, dropRow } from '../lib/rows'
import { today, daysUntil, dayKey, fmtShort, fmtWeekday, inDays, fmtDay } from '../lib/dates'
import { setTaskDone } from '../lib/db'
import type { Task } from '../lib/types'
import { haptic, Card, Sheet, Switch } from '../ui/kit'
import { Icon } from '../ui/icons'
import { TaskSheet, openTask } from './Tasks'
import { LONG_OVERDUE_DAYS } from './education/work'

/** School: key dates (key_dates), Canvas items and class meetings from the calendar, plus overdue & upcoming school tasks. */
export type KeyDate = {
  id: string
  day: string
  title: string
  course: string | null
  kind: 'deadline' | 'exam' | 'term' | 'event'
  area_key?: string | null
  source?: string | null
  done: boolean
}
type CourseRef = { id: string; code: string; name: string | null; status: string; ends_on: string | null }
type Due = {
  key: string
  day: string
  title: string
  course: string | null
  kind: KeyDate['kind']
  from: 'canvas' | 'key' | 'task'
  id?: string
  done?: boolean
  overdue?: boolean
  task?: Task
  keyDate?: KeyDate
  canvasDay?: string
  onCanvas?: boolean
}

registerDemo('key_dates', () => [
  { id: 'k1', day: inDays(2), title: 'Lab report', course: 'ENGR 110', kind: 'deadline', area_key: 'education', done: false },
  { id: 'k2', day: inDays(6), title: 'Common final, 10:15 AM', course: 'MATH 101', kind: 'exam', area_key: 'education', done: false },
  { id: 'k3', day: inDays(1), title: 'Last day of classes', course: null, kind: 'term', area_key: 'education', done: false },
  { id: 'k4', day: inDays(3), title: 'Finals start', course: null, kind: 'term', area_key: 'education', done: false },
  { id: 'k5', day: inDays(9), title: 'Finals end', course: null, kind: 'term', area_key: 'education', done: false },
  { id: 'k6', day: inDays(28), title: 'Winter classes start', course: null, kind: 'term', area_key: 'education', done: false },
] as never)

export function useKeyDates() {
  const rows = useRows<KeyDate>('key_dates')
  const edu = rows ? rows.filter((r) => !r.area_key || r.area_key === 'education') : null
  return [edu] as const
}

const STOP = new Set(['assignment', 'homework', 'project', 'submission', 'submit', 'discussion', 'module', 'final', 'chapter', 'section', 'reading', 'review', 'class', 'due'])
const words = (s: string) => new Set((s.toLowerCase().match(/[a-z]{5,}/g) ?? []).filter((w) => !STOP.has(w)))
export const canvasCourseOf = (title: string) => {
  const m = title.match(/\[([A-Za-z]{2,5})[ _-]?(\d{3,4})[^\]]*\]\s*$/)
  return m ? `${m[1].toUpperCase()} ${m[2]}` : null
}
const courseOf = (s: string) => {
  const m = s.match(/\b([A-Z]{2,4})[ _-]?(\d{3,4})\b/)
  return m ? `${m[1]} ${m[2]}` : null
}
const overlaps = (a: string, b: string) => {
  const w = words(b)
  return [...words(a)].some((x) => w.has(x))
}
const localDay = (iso: string, allDay: boolean) => (allDay ? iso.slice(0, 10) : dayKey(new Date(iso)))
const clock = (iso: string) => new Date(iso).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })
const codeSlug = (code: string) => code.replace(/\s+/g, '-')

const KD_KINDS: [KeyDate['kind'], string, string][] = [
  ['exam', 'Exam', 'var(--pink)'],
  ['deadline', 'Deadline', 'var(--lilac)'],
  ['event', 'Event', 'var(--sky)'],
  ['term', 'Term date', 'var(--mint)'],
]

export function KeyDateSheet({
  value,
  courses = [],
  onClose,
}: {
  value: Partial<KeyDate> | null
  courses?: { code: string; name?: string | null }[]
  onClose: () => void
}) {
  const [f, setF] = useState<Partial<KeyDate> | null>(null)
  const [confirmDelete, setConfirmDelete] = useState(false)
  useEffect(() => {
    setF(value ? { kind: 'deadline', day: today(), done: false, ...value } : null)
    setConfirmDelete(false)
  }, [value])

  if (!value || !f) return <Sheet open={false} onClose={onClose}>{null}</Sheet>

  const knownCodes = [...new Set([...courses.map((c) => c.code), ...(f.course ? [f.course] : [])])]

  async function save() {
    if (!f?.title?.trim() || !f.day) return
    const payload = {
      title: f.title.trim(),
      day: f.day,
      course: f.course?.trim() || null,
      kind: f.kind ?? 'deadline',
      area_key: 'education',
      source: f.source ?? 'app',
      done: !!f.done,
    }
    try {
      if (f.id) await patchRow('key_dates', f.id, payload)
      else await addRow('key_dates', payload)
      toast(f.id ? 'Date updated' : 'Date added')
      onClose()
    } catch {
      /* toast shown */
    }
  }

  return (
    <Sheet open={!!value} onClose={onClose} title={f.id ? 'Edit date' : 'Add key date'}>
      <label class="field">
        <span>Title</span>
        <input
          class="input"
          placeholder="Calc II Midterm, Essay due…"
          value={f.title ?? ''}
          onInput={(e) => setF({ ...f, title: (e.target as HTMLInputElement).value })}
        />
      </label>
      <div class="row">
        <label class="field grow">
          <span>Date</span>
          <input
            class="input"
            type="date"
            value={f.day ?? ''}
            onInput={(e) => setF({ ...f, day: (e.target as HTMLInputElement).value })}
          />
        </label>
        <label class="field grow">
          <span>Course</span>
          <select
            class="input"
            value={f.course ?? ''}
            onChange={(e) => setF({ ...f, course: (e.target as HTMLSelectElement).value || null })}
          >
            <option value="">General / All</option>
            {knownCodes.map((code) => (
              <option value={code}>{code}</option>
            ))}
          </select>
        </label>
      </div>
      <div class="field">
        <span>Type</span>
        <div class="chips">
          {KD_KINDS.map(([k, lbl, col]) => (
            <button
              type="button"
              class={`chip ${(f.kind ?? 'deadline') === k ? 'on' : ''}`}
              style={`--c:${col}`}
              onClick={() => setF({ ...f, kind: k })}
            >
              {lbl}
            </button>
          ))}
        </div>
      </div>
      {f.id && (
        <div class="row between" style="margin:4px 2px 14px">
          <span>Completed</span>
          <Switch label="Completed" on={!!f.done} onChange={(v) => setF({ ...f, done: v })} />
        </div>
      )}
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
          <p class="small" style="margin:0 0 10px">Delete this key date?</p>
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
                  await dropRow('key_dates', id)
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

export function SchoolPanel() {
  const events = useStore((s) => s.events)
  const courses = useRows<CourseRef>('courses') ?? []
  const [kd] = useKeyDates()
  const [showAll, setShowAll] = useState(false)
  const [showOld, setShowOld] = useState(false)
  const [editTask, setEditTask] = useState<Task | null>(null)
  const [editDate, setEditDate] = useState<Partial<KeyDate> | null>(null)
  const t = today()

  const canvas: Due[] = events
    .filter((e) => e.calendar_name === 'Canvas' && !/^lesson\b/i.test(e.title))
    .map((e) => ({
      key: e.id,
      day: localDay(e.starts_at, e.all_day),
      title: e.title.replace(/\s*\[[^\]]+\]\s*$/, '').replace(/^HW \| /, 'HW ').trim(),
      course: canvasCourseOf(e.title),
      kind: (/test|exam|quiz|final/i.test(e.title) ? 'exam' : 'deadline') as Due['kind'],
      from: 'canvas' as const,
    }))
    .filter((d) => d.day >= t && daysUntil(d.day) <= 21)

  const eduId = useStore((s) => s.areas.find((a) => a.key === 'education')?.id)
  const tasks = useStore((s) => s.tasks)
  const schoolTasks: Due[] = tasks
    .filter((k) => k.area_id === eduId && k.due_date && k.status !== 'dropped' && !k.parent_id && (openTask(k) || k.due_date >= t) && daysUntil(k.due_date) <= 45)
    .map((k) => ({
      key: k.id,
      id: k.id,
      day: k.due_date!,
      title: k.title,
      course: courseOf(k.title) ?? courseOf((k.tags ?? []).join(' ').toUpperCase()),
      kind: (/\b(test|exam|quiz)\b/i.test(k.title) ? 'exam' : 'deadline') as Due['kind'],
      from: 'task' as const,
      done: !openTask(k),
      overdue: openTask(k) && k.due_date! < t,
      task: k,
    }))
  const keyRows: Due[] = (kd ?? [])
    .filter((k) => k.kind !== 'term' && (k.day >= t || (!k.done && daysUntil(k.day) >= -14)))
    .map((k) => ({
      key: k.id,
      id: k.id,
      day: k.day,
      title: k.title,
      course: k.course,
      kind: k.kind,
      from: 'key' as const,
      done: k.done,
      overdue: !k.done && k.day < t,
      keyDate: k,
    }))
  const mine = [...schoolTasks, ...keyRows]

  const same = (m: Due, c: Due) => (!m.course || !c.course || m.course === c.course) && overlaps(m.title, c.title) && Math.abs(daysUntil(m.day) - daysUntil(c.day)) <= 14
  const canvasLeft: Due[] = []
  for (const c of canvas) {
    const score = (x: Due) =>
      (x.course && x.course === c.course ? 100 : 0) +
      [...words(x.title)].filter((w) => words(c.title).has(w)).length * 10 -
      Math.abs(daysUntil(x.day) - daysUntil(c.day))
    const m = mine.filter((x) => same(x, c)).sort((a, b) => score(b) - score(a))[0]
    if (!m) {
      canvasLeft.push(c)
      continue
    }
    if (m.day === c.day) m.onCanvas = true
    else m.canvasDay = c.day
  }
  const due = [...mine, ...canvasLeft].sort((a, b) => {
    if (!!a.overdue !== !!b.overdue) return a.overdue ? -1 : 1
    return a.day.localeCompare(b.day) || (a.kind === 'exam' ? -1 : 1)
  })
  const isOld = (d: Due) => !!d.overdue && daysUntil(d.day) < -LONG_OVERDUE_DAYS
  const old = due.filter(isOld)
  const open = due.filter((d) => !d.done && !isOld(d))
  const soon = open.filter((d) => daysUntil(d.day) <= 14)
  const lateCount = open.filter((d) => d.overdue).length
  const exam = open.find((d) => d.kind === 'exam' && d.day >= t)

  const upcomingTerms = (kd ?? []).filter((k) => k.kind === 'term' && k.day >= t).sort((a, b) => a.day.localeCompare(b.day))
  const nearClassEnd = upcomingTerms.find((k) => /last day of/i.test(k.title) && daysUntil(k.day) <= 60)
  const nearFinalsEnd = upcomingTerms.find((k) => /finals end/i.test(k.title) && daysUntil(k.day) <= 30)
  const activeEnds = courses.filter((c) => c.status === 'current' && c.ends_on && c.ends_on >= t).sort((a, b) => a.ends_on!.localeCompare(b.ends_on!))[0]?.ends_on
  const termStat: { days: number; lbl: string; date: string } | null = nearClassEnd
    ? { days: daysUntil(nearClassEnd.day), lbl: 'days of class left', date: `ends ${fmtShort(nearClassEnd.day)}` }
    : nearFinalsEnd
      ? { days: daysUntil(nearFinalsEnd.day), lbl: 'days until finals end', date: `ends ${fmtShort(nearFinalsEnd.day)}` }
      : activeEnds
        ? { days: daysUntil(activeEnds), lbl: 'days left in term', date: `ends ${fmtShort(activeEnds)}` }
        : upcomingTerms[0]
          ? { days: daysUntil(upcomingTerms[0].day), lbl: upcomingTerms[0].title.toLowerCase(), date: fmtShort(upcomingTerms[0].day) }
          : null

  const nextClass = new Map<string, string>()
  const nowMs = Date.now()
  for (const e of events
    .filter((e) => e.calendar_name === 'Classes' && Date.parse(e.starts_at) >= nowMs && daysUntil(localDay(e.starts_at, e.all_day)) <= 7)
    .sort((a, b) => Date.parse(a.starts_at) - Date.parse(b.starts_at))) {
    if (!nextClass.has(e.title)) nextClass.set(e.title, e.starts_at)
  }

  const toggle = async (d: Due, ev: Event) => {
    ev.stopPropagation()
    if (!d.id) return
    const v = !d.done
    haptic()
    if (d.from === 'task') {
      setTaskDone(d.id, v).catch(() => {})
      if (v) toast(`Done: ${d.title}`)
      return
    }
    await patchRow('key_dates', d.id, { done: v }).catch(() => {})
    if (v) toast(`Done: ${d.title}`)
  }

  const recent = due.filter((d) => !isOld(d))
  const listed = showAll ? recent : recent.filter((d) => d.overdue || daysUntil(d.day) <= 14 || d.kind === 'exam' || !!d.canvasDay).slice(0, 14)
  // Old items sit behind one row, at the end of the list.
  const shown = showOld ? [...listed, ...old] : listed

  return (
    <>
      <div class="stat-row">
        <div class="stat" style={`--c:${lateCount ? 'var(--coral)' : 'var(--lilac)'}`}>
          <div class="s-val">{soon.length}</div>
          <div class="s-lbl">due in the next 2 weeks{lateCount ? ` (${lateCount} late)` : ''}</div>
          {soon[0] && (
            <div class="s-date" style={soon[0].overdue ? 'color:var(--coral)' : undefined}>
              {soon[0].overdue
                ? `${Math.abs(daysUntil(soon[0].day))}d late`
                : `next ${daysUntil(soon[0].day) === 0 ? 'today' : daysUntil(soon[0].day) === 1 ? 'tomorrow' : `${fmtWeekday(soon[0].day)} ${fmtShort(soon[0].day)}`}`}
            </div>
          )}
        </div>
        <div class="stat" style="--c:var(--pink)">
          <div class="s-val">{exam ? daysUntil(exam.day) : '–'}</div>
          <div class="s-lbl">{exam ? `days to ${exam.course ? `${exam.course} exam` : exam.title}` : 'no exams set'}</div>
          {exam && <div class="s-date">{fmtWeekday(exam.day)} {fmtShort(exam.day)}</div>}
        </div>
        <div class="stat" style="--c:var(--mint)">
          <div class="s-val">{termStat ? termStat.days : '–'}</div>
          <div class="s-lbl">{termStat ? termStat.lbl : 'no term dates'}</div>
          {termStat && <div class="s-date">{termStat.date}</div>}
        </div>
      </div>

      <Card
        title="Due & exams"
        icon="clock"
        accent="var(--lilac)"
        action={
          <div class="row" style="gap:8px">
            <button type="button" class="btn ghost sm" onClick={() => setEditDate({ kind: 'exam', day: t })}>
              <Icon name="plus" size={14} /> Date
            </button>
            {(recent.length > listed.length || showAll) && (
              <button type="button" class="link" onClick={() => setShowAll(!showAll)}>
                {showAll ? 'Less' : 'All'}
              </button>
            )}
          </div>
        }
      >
        {shown.length ? (
          shown.map((d, i) => {
            const prev = shown[i - 1]
            const showGroup =
              i === 0 ||
              !!prev?.overdue !== !!d.overdue ||
              (!d.overdue && prev?.day !== d.day)
            const editable = d.from === 'task' || d.from === 'key'
            return (
              <>
                {showGroup && (
                  <div class={`due-day tiny ${d.overdue ? 'overdue' : 'faint'}`}>
                    {d.overdue
                      ? 'Overdue'
                      : daysUntil(d.day) === 0
                        ? 'Today'
                        : daysUntil(d.day) === 1
                          ? 'Tomorrow'
                          : `${fmtWeekday(d.day)} ${fmtShort(d.day)}`}
                  </div>
                )}
                <div
                  class={`due-row${d.done ? ' done' : ''}${editable ? ' tap' : ''}`}
                  onClick={editable ? () => (d.task ? setEditTask(d.task) : d.keyDate ? setEditDate(d.keyDate) : null) : undefined}
                >
                  {d.from !== 'canvas' ? (
                    <button
                      type="button"
                      class={`check sm${d.done ? ' on' : ''}`}
                      aria-label={d.done ? 'Mark not done' : 'Mark done'}
                      onClick={(ev) => toggle(d, ev)}
                    >
                      {d.done && <Icon name="check" size={12} />}
                    </button>
                  ) : (
                    <span class="due-src" title="From Canvas">
                      C
                    </span>
                  )}
                  <span class="grow" style="min-width:0">
                    <span>{d.title}</span>
                    {d.kind === 'exam' && (
                      <span class="chip small" style="--c:var(--pink);margin-left:6px">
                        Exam
                      </span>
                    )}
                    {d.overdue && (
                      <span class="tiny" style="color:var(--coral);margin-left:6px">
                        {fmtDay(d.day)}
                      </span>
                    )}
                    {d.onCanvas && (
                      <span class="due-src mini" title="Also on Canvas, same day">
                        C
                      </span>
                    )}
                    {d.canvasDay && (
                      <div class="tiny" style="color:var(--gold-text)">
                        Canvas says {fmtWeekday(d.canvasDay)} {fmtShort(d.canvasDay)}. Check which is right.
                      </div>
                    )}
                  </span>
                  {d.course && <span class="faint tiny">{d.course}</span>}
                </div>
              </>
            )
          })
        ) : (
          <p class="empty" style="padding:8px">
            Nothing due in the next two weeks.
          </p>
        )}
        {old.length > 0 && (
          <button type="button" class="link" aria-expanded={showOld} style="min-height:44px" onClick={() => setShowOld(!showOld)}>
            {old.length} overdue more than a month
          </button>
        )}
        {shown.some((d) => d.from === 'canvas') && (
          <p class="faint tiny" style="margin-top:8px">
            C items come from Canvas. Syllabus or WebAssign dates take priority if they conflict.
          </p>
        )}
      </Card>

      {upcomingTerms.length > 0 && (
        <details class="acc">
          <summary>
            <span class="acc-title">Academic calendar</span>
            <span class="faint small" style="margin-left:auto">
              Next: {upcomingTerms[0].title} · {fmtShort(upcomingTerms[0].day)}
            </span>
          </summary>
          <div class="acc-body">
            {upcomingTerms.slice(0, 8).map((k) => (
              <button type="button" class="edu-row tap" onClick={() => setEditDate(k)}>
                <span class="grow">{k.title}</span>
                <span class="faint small">
                  {fmtShort(k.day)} · {daysUntil(k.day) === 0 ? 'today' : `in ${daysUntil(k.day)}d`}
                </span>
              </button>
            ))}
          </div>
        </details>
      )}

      {nextClass.size > 0 && (
        <Card title="Classes this week" icon="school">
          {[...nextClass].map(([title, at]) => {
            const matchCode = courseOf(title.toUpperCase())
            const matchCourse = matchCode ? courses.find((c) => c.code.toUpperCase() === matchCode) : null
            const content = (
              <>
                <span class="grow ellipsis">{title}</span>
                <span class="faint small">
                  {fmtWeekday(dayKey(new Date(at)))} {clock(at)}
                </span>
              </>
            )
            return matchCourse ? (
              <a class="edu-row" href={`#/school/c-${codeSlug(matchCourse.code)}`}>
                {content}
              </a>
            ) : (
              <div class="edu-row">{content}</div>
            )
          })}
        </Card>
      )}

      <TaskSheet task={editTask} onClose={() => setEditTask(null)} />
      <KeyDateSheet value={editDate} courses={courses} onClose={() => setEditDate(null)} />
    </>
  )
}

