import { useState } from 'preact/hooks'
import { useStore, toast } from '../lib/store'
import { useRows, registerDemo, patchRow } from '../lib/rows'
import { today, daysUntil, dayKey, fmtShort, fmtWeekday, inDays } from '../lib/dates'
import { setTaskDone } from '../lib/db'
import { haptic } from '../lib/haptics'
import { Card } from '../ui/kit'
import { Icon } from '../ui/icons'

/** School: key dates Gemini keeps (key_dates), Canvas items and class meetings from the calendar. */
export type KeyDate = { id: string; day: string; title: string; course: string | null; kind: 'deadline' | 'exam' | 'term' | 'event'; area_key?: string | null; done: boolean }
type Due = { key: string; day: string; title: string; course: string | null; kind: KeyDate['kind']; from: 'canvas' | 'key' | 'task'; id?: string; done?: boolean; canvasDay?: string; onCanvas?: boolean }

registerDemo('key_dates', () => [
  { id: 'k1', day: inDays(3), title: 'Lab report', course: 'ENGR 110', kind: 'deadline', area_key: 'education', done: false },
  { id: 'k2', day: inDays(9), title: 'Test 3', course: 'MATH 101', kind: 'exam', area_key: 'education', done: false },
  { id: 'k3', day: inDays(20), title: 'Last day of classes', course: null, kind: 'term', area_key: 'education', done: false },
] as never)

export function useKeyDates() {
  const rows = useRows<KeyDate>('key_dates')
  const edu = rows ? rows.filter((r) => !r.area_key || r.area_key === 'education') : null
  return [edu] as const
}

const STOP = new Set(['assignment', 'homework', 'project', 'submission', 'submit', 'discussion', 'module', 'final', 'chapter', 'section', 'reading', 'review', 'class', 'due'])
const words = (s: string) => new Set((s.toLowerCase().match(/[a-z]{5,}/g) ?? []).filter((w) => !STOP.has(w)))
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

export function SchoolPanel() {
  const events = useStore((s) => s.events)
  const [kd] = useKeyDates()
  const [showAll, setShowAll] = useState(false)
  const t = today()

  const canvas: Due[] = events
    .filter((e) => e.calendar_name === 'Canvas' && !/^lesson\b/i.test(e.title))
    .map((e) => {
      const m = e.title.match(/\[([A-Z]+)_?(\d+)?[^\]]*\]\s*$/)
      return {
        key: e.id,
        day: localDay(e.starts_at, e.all_day),
        title: e.title.replace(/\s*\[[^\]]+\]\s*$/, '').replace(/^HW \| /, 'HW ').trim(),
        course: m ? `${m[1]}${m[2] ? ' ' + m[2] : ''}` : null,
        kind: (/test|exam|quiz|final/i.test(e.title) ? 'exam' : 'deadline') as Due['kind'],
        from: 'canvas' as const,
      }
    })
    .filter((d) => d.day >= t && daysUntil(d.day) <= 21)

  const eduId = useStore((s) => s.areas.find((a) => a.key === 'education')?.id)
  const tasks = useStore((s) => s.tasks)
  const schoolTasks: Due[] = tasks
    .filter((k) => k.area_id === eduId && k.due_date && k.status !== 'dropped' && !k.parent_id && (k.status !== 'done' || k.due_date >= t) && daysUntil(k.due_date) <= 45)
    .map((k) => ({
      key: k.id,
      id: k.id,
      day: k.due_date!,
      title: k.title,
      course: courseOf(k.title) ?? courseOf((k.tags ?? []).join(' ').toUpperCase()),
      kind: (/\b(test|exam|quiz)\b/i.test(k.title) ? 'exam' : 'deadline') as Due['kind'],
      from: 'task' as const,
      done: k.status === 'done',
    }))
  const keyRows: Due[] = (kd ?? [])
    .filter((k) => k.kind !== 'term' && k.day >= t)
    .map((k) => ({ key: k.id, id: k.id, day: k.day, title: k.title, course: k.course, kind: k.kind, from: 'key' as const, done: k.done }))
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
  const due = [...mine, ...canvasLeft].sort((a, b) => a.day.localeCompare(b.day) || (a.kind === 'exam' ? -1 : 1))
  const open = due.filter((d) => !d.done)
  const soon = open.filter((d) => daysUntil(d.day) <= 14)
  const exam = open.find((d) => d.kind === 'exam')
  const termEnd = (kd ?? []).filter((k) => k.kind === 'term' && /last day of classes/i.test(k.title) && k.day >= t)[0]

  const nextClass = new Map<string, string>()
  for (const e of events
    .filter((e) => e.calendar_name === 'Classes' && e.starts_at >= new Date().toISOString() && daysUntil(localDay(e.starts_at, e.all_day)) <= 7)
    .sort((a, b) => a.starts_at.localeCompare(b.starts_at))) {
    if (!nextClass.has(e.title)) nextClass.set(e.title, e.starts_at)
  }

  const toggle = async (d: Due) => {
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

  const shown = showAll ? due : due.filter((d) => daysUntil(d.day) <= 14 || d.kind === 'exam' || !!d.canvasDay).slice(0, 12)
  return (
    <>
      <div class="stat-row">
        <div class="stat" style="--c:var(--lilac)">
          <div class="s-val">{soon.length}</div>
          <div class="s-lbl">due in the next 2 weeks</div>
          {soon[0] && (
            <div class="s-date">
              next {daysUntil(soon[0].day) === 0 ? 'today' : daysUntil(soon[0].day) === 1 ? 'tomorrow' : `${fmtWeekday(soon[0].day)} ${fmtShort(soon[0].day)}`}
            </div>
          )}
        </div>
        <div class="stat" style="--c:var(--pink)">
          <div class="s-val">{exam ? daysUntil(exam.day) : '–'}</div>
          <div class="s-lbl">{exam ? `days to ${exam.course ? `${exam.course} exam` : exam.title}` : 'no exams set'}</div>
          {exam && <div class="s-date">{fmtWeekday(exam.day)} {fmtShort(exam.day)}</div>}
        </div>
        <div class="stat" style="--c:var(--mint)">
          <div class="s-val">{termEnd ? daysUntil(termEnd.day) : '–'}</div>
          <div class="s-lbl">days of class left</div>
          {termEnd && <div class="s-date">ends {fmtShort(termEnd.day)}</div>}
        </div>
      </div>
      <Card
        title="Due"
        icon="clock"
        accent="var(--lilac)"
        action={
          due.length > shown.length || showAll ? (
            <button type="button" class="link" onClick={() => setShowAll(!showAll)}>
              {showAll ? 'Less' : 'All'}
            </button>
          ) : undefined
        }
      >
        {shown.length ? (
          shown.map((d, i) => (
            <>
              {(i === 0 || shown[i - 1]!.day !== d.day) && (
                <div class="due-day faint tiny">
                  {daysUntil(d.day) === 0 ? 'Today' : daysUntil(d.day) === 1 ? 'Tomorrow' : `${fmtWeekday(d.day)} ${fmtShort(d.day)}`}
                </div>
              )}
              <div class={`due-row${d.done ? ' done' : ''}`}>
                {d.from !== 'canvas' ? (
                  <button type="button" class={`check sm${d.done ? ' on' : ''}`} aria-label={d.done ? 'Mark not done' : 'Mark done'} onClick={() => toggle(d)}>
                    {d.done && <Icon name="check" size={12} />}
                  </button>
                ) : (
                  <span class="due-src" title="From Canvas">
                    C
                  </span>
                )}
                <span class="grow">
                  <span>{d.title}</span>
                  {d.kind === 'exam' && (
                    <span class="chip small" style="--c:var(--pink);margin-left:6px">
                      Exam
                    </span>
                  )}
                  {d.onCanvas && (
                    <span class="due-src mini" title="Also on Canvas, same day">
                      C
                    </span>
                  )}
                  {d.canvasDay && (
                    <div class="tiny" style="color:var(--gold)">
                      Canvas says {fmtWeekday(d.canvasDay)} {fmtShort(d.canvasDay)}. Check which is right.
                    </div>
                  )}
                </span>
                {d.course && <span class="faint tiny">{d.course}</span>}
              </div>
            </>
          ))
        ) : (
          <p class="empty" style="padding:8px">
            Nothing due in the next two weeks.
          </p>
        )}
        {shown.some((d) => d.from === 'canvas') && (
          <p class="faint tiny" style="margin-top:8px">
            C items come from your Canvas feed, which isn’t always right about calc dates (WebAssign wins). The rest are your school tasks and exam and term dates.
          </p>
        )}
      </Card>
      {nextClass.size > 0 && (
        <Card title="Classes this week" icon="school">
          {[...nextClass].map(([title, at]) => (
            <div class="row between small fin-row">
              <span>{title}</span>
              <span class="faint">
                {fmtWeekday(dayKey(new Date(at)))} {clock(at)}
              </span>
            </div>
          ))}
        </Card>
      )}
    </>
  )
}
