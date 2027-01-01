import { useEffect, useRef, useState } from 'preact/hooks'
import { allTags, useStore, setState, toast, getState } from '../lib/store'
import { loadRows, peekRows } from '../lib/rows'
import { addTask, insert } from '../lib/db'
import {ruleFor, type Rule} from '../lib/guidance'
import { parseQuick, type CourseHint } from '../lib/parse'
import { repeatLabel } from '../lib/repeat'
import { fmtDay, fmtClock } from '../lib/dates'
import { Sheet, haptic } from '../ui/kit'
import { Icon } from '../ui/icons'
import { beginThreadLoading, endThreadLoading } from '../thread/store'
import { canSort, readSortDraft, sortNote, writeSortDraft, type SortDraft } from '../lib/assistant'
import { SortNote } from './SortNote'

type Mode = 'task' | 'journal' | 'note'

const courseKey = (code: string) => code.replace(/[^a-z0-9]/gi, '').toUpperCase()

/** The class whose page Capture was opened from, if any. */
function classInView(courses: CourseHint[]): string | undefined {
  const slug = location.hash.match(/^#\/school\/c-([^/?]+)/)?.[1]
  return slug ? courses.find((c) => courseKey(c.code) === courseKey(decodeURIComponent(slug)))?.code : undefined
}


/**
 * One place to get anything out of your head (GTD "capture").
 * Plain text lands in the Inbox to sort later. Add a date, course, @context, ~duration, wf:, #area, or #tag and it's filed straight away.
 */
export function Capture() {
  const open = useStore((s) => s.capture)
  const areas = useStore((s) => s.areas)
  const [text, setText] = useState('')
  const [mode, setMode] = useState<Mode>('task')
  const [idea, setIdea] = useState(false)
  const ref = useRef<HTMLTextAreaElement>(null)
  const [context, setContext] = useState<string>()
  const [draft, setDraft] = useState<SortDraft | null>(null)
  const [sorting, setSorting] = useState(false)
  const [problem, setProblem] = useState('')
  const request = useRef(0)
  const readCourses = () => peekRows<CourseHint>('courses') ?? []
  useEffect(() => {
    if (open) {
      setContext(classInView(readCourses()))
      // Warm the course list so names and nicknames can file from any screen.
      void Promise.resolve(loadRows('courses')).then(() => setContext((c) => c ?? classInView(readCourses())))
      // Suggestions left from last time come back, unless Capture was opened with new text.
      const seed = getState().seed || ''
      const left = seed ? null : readSortDraft()
      setDraft(left)
      setText(left?.text ?? seed)
      setState({seed:undefined})
      setProblem('')
      setIdea(false)
      const m = typeof open === 'string' && open !== 'mood' ? open : 'task'
      setMode(m)
      if (matchMedia('(pointer: fine)').matches) setTimeout(() => ref.current?.focus(), 60)
    }
  }, [open])
  const close = () => {
    request.current++ // a reply that arrives after closing is ignored
    setSorting(false)
    setState({ capture: false })
  }
  const courses = readCourses()
  // A course named in the text wins; otherwise the class on screen, until removed.
  const fromPage = (course_tag: string | null) => (!course_tag && context ? context.trim().replace(/\s+/g, '-') : null)
  const p = parseQuick(text, areas, allTags(), courses)
  const rules=useStore(s=>s.profile?.settings.captureRules as Rule[] | undefined)
  const applied=ruleFor(text,rules||[])
  const pageTag = mode === 'task' ? fromPage(p.course_tag) : null
  const filed = !!(applied || pageTag || p.due_date || p.area_id || p.tags.length || p.status_hint || p.estimate_min)

  async function save(again = false) {
    const t = text.trim()
    if (!t || sorting) return
    haptic()
    beginThreadLoading()
    let ok = false
    try {
      if (mode === 'task') {
        const lines = t.split('\n').map((s) => s.trim()).filter(Boolean)
        for (const line of lines) {
          const q = parseQuick(line, getState().areas, allTags(), courses)
          const rule = ruleFor(line, (getState().profile?.settings.captureRules as Rule[]) || [])
          const tagSet = new Set(q.tags)
          const here = fromPage(q.course_tag)
          if (here) tagSet.add(here)
          const eduId = here ? getState().areas.find((a) => a.key === 'education')?.id : null
          if (q.estimate_min && ![...tagSet].some((tg) => /^\d+m$/i.test(tg))) tagSet.add(`${q.estimate_min}m`)
          const tags = [...tagSet]
          await addTask({
            title: q.title || line,
            due_date: q.due_date,
            due_time: q.due_time,
            priority: q.priority,
            area_id: q.area_id || eduId || rule?.area || null,
            goal_id: rule?.goal || null,
            estimate_min: q.estimate_min || rule?.minutes || null,
            recurrence: q.recurrence,
            tags,
            status: q.status_hint === 'waiting' ? 'waiting' : q.due_date || q.area_id || tags.length || rule ? 'open' : 'inbox',
          })
        }
        toast(
          lines.length > 1
            ? `${lines.length} tasks captured`
            : p.status_hint === 'waiting'
              ? 'Added to Waiting'
              : filed
                ? `Added${p.due_date ? ` for ${/^(Today|Tomorrow)$/.test(fmtDay(p.due_date)) ? fmtDay(p.due_date).toLowerCase() : fmtDay(p.due_date)}` : ''}`
                : 'In your inbox',
        )
      } else if (mode === 'journal') {
        await insert('journal_entries', {
          body: t,
          title: null,
          mood: null,
          area_id: null,
          tags: [],
          author: 'nick',
          occurred_at: new Date().toISOString(),
        })
        toast('Saved to journal')
      } else {
        const [first, ...rest] = t.split('\n')
        await insert('notes', {
          title: first.slice(0, 120),
          body: rest.join('\n').trim() || null,
          pinned: false,
          tags: idea ? ['idea'] : [],
          area_id: null,
        })
        toast(idea ? 'Saved to your ideas' : 'Saved to notes')
      }
      ok = true
      setText('')
      if (!again) close()
      else ref.current?.focus()
    } catch {
      /* toast already shown */
    } finally {
      endThreadLoading(ok, 'gather')
    }
  }

  async function sort() {
    const t = text.trim()
    if (!t || sorting) return
    const id = ++request.current
    haptic()
    setProblem('')
    setSorting(true)
    beginThreadLoading()
    let ok = false
    try {
      const res = await sortNote(t)
      if (id !== request.current) return
      if (res.items?.length) {
        const next = { text: t, items: res.items, notice: res.notice ?? null }
        writeSortDraft(next)
        setDraft(next)
        ok = true
      } else setProblem(res.message ?? 'The assistant didn’t answer. Your note is still here.')
    } catch {
      if (id === request.current) setProblem('The assistant didn’t answer. Your note is still here.')
    } finally {
      endThreadLoading(ok, 'gather')
      if (id === request.current) setSorting(false)
    }
  }

  const area = areas.find((a) => a.id === p.area_id)
  if (draft) {
    return (
      <Sheet open={!!open} onClose={close} title="Capture" threadFlourish>
        <SortNote
          draft={draft}
          onChange={setDraft}
          onBack={() => {
            writeSortDraft(null)
            setDraft(null)
          }}
          onDone={(n) => {
            setDraft(null)
            setText('')
            close()
            toast(n ? `${n} added` : 'Nothing added')
          }}
        />
      </Sheet>
    )
  }
  return (
    <Sheet open={!!open} onClose={close} title="Capture" threadFlourish>
      <div class="chips" style="margin:4px 0 12px">
        {(
          [
            ['task', 'Task', 'tasks', 'var(--violet)'],
            ['journal', 'Journal', 'book', 'var(--mint)'],
            ['note', 'Note or idea', 'note', 'var(--peach)'],
          ] as const
        ).map(([m, l, ic, c]) => (
          <button
            type="button"
            class={`chip ${mode === m ? 'on' : ''}`}
            style={`--c:${c}`}
            onClick={() => {
              setMode(m)
              setTimeout(() => ref.current?.focus(), 30)
            }}
          >
            <Icon name={ic} size={16} />
            {l}
          </button>
        ))}
        <button type="button" class="chip" style="--c:var(--pink)" onClick={() => setState({ capture: false, feel: true })}>
          <Icon name="smile" size={16} />
          Feeling
        </button>
      </div>
      {mode==="task" && applied && <p class="small">Matching rule · {applied.match}</p>}
      <textarea
        ref={ref}
        class="input"
        aria-label={mode === 'task' ? 'New task' : mode === 'journal' ? 'Journal entry' : 'Note text'}
        rows={mode === 'task' ? 2 : 5}
        style="min-height:0"
        placeholder={mode === 'task' ? 'What’s on your mind?' : mode === 'journal' ? 'Write freely…' : 'Title on the first line, details below'}
        value={text}
        readOnly={sorting}
        onInput={(e) => setText((e.target as HTMLTextAreaElement).value)}
        onKeyDown={(e) => {
          if (e.key === 'Enter' && (mode === 'task' ? !e.shiftKey : e.metaKey || e.ctrlKey)) {
            e.preventDefault()
            save(e.altKey)
          }
        }}
      />
      {pageTag && (
        <button type="button" class="chip on" style="--c:var(--gold);margin-top:8px" onClick={() => setContext(undefined)}>
          Filing under {context}
          <Icon name="x" size={12} />
        </button>
      )}
      <p class="hint">
        {mode !== 'task' ? (
          mode === 'journal' ? (
            'Saves with today’s date and time.'
          ) : (
            <>
              Shows up in Notes.{' '}
              <button type="button" class="linkish" onClick={() => setIdea(!idea)}>
                {idea ? '✓ It’s an idea' : 'Mark as an idea'}
              </button>
            </>
          )
        ) : !text.trim() ? (
          'Goes to your inbox. Try “MATH 101 ch 4 fri 5pm ~30m @campus !!” or “wf: email advisor”.'
        ) : (
          <>
            {p.status_hint === 'waiting' && (
              <>
                <b>Waiting</b> ·{' '}
              </>
            )}
            {p.recurrence && (
              <>
                <b>{repeatLabel(p.recurrence)}</b>
                {p.due_date ? <> from <b>{fmtDay(p.due_date)}</b></> : null}
                {p.due_time ? <> at <b>{fmtClock(p.due_time)}</b></> : null} ·{' '}
              </>
            )}
            {!p.recurrence && p.due_date && (
              <>
                <b>{fmtDay(p.due_date)}</b>
                {p.due_time ? <> at <b>{fmtClock(p.due_time)}</b></> : null} ·{' '}
              </>
            )}
            {area && (
              <>
                <b>{area.name}</b> ·{' '}
              </>
            )}
            {p.estimate_min && (
              <>
                <b>~{p.estimate_min}m</b> ·{' '}
              </>
            )}
            {p.tags.map((tag) => (
              <>
                <b>{tag.startsWith('@') ? tag : `#${tag}`}</b> ·{' '}
              </>
            ))}
            {p.priority ? (
              <>
                <b>{p.priority === 3 ? 'high' : p.priority === 2 ? 'medium' : 'low'} priority</b> ·{' '}
              </>
            ) : null}
            {p.status_hint === 'waiting' ? 'to waiting' : filed ? 'filed' : 'to inbox'}
          </>
        )}
      </p>
      <div class="row" style="margin-top:12px">
        <button type="button" class="btn primary grow" disabled={!text.trim() || sorting} onClick={() => save()}>
          Save
        </button>
        <button type="button" class="btn" disabled={!text.trim() || sorting} onClick={() => save(true)} title="Save and add another">
          + Another
        </button>
      </div>
      {canSort() && (
        <>
          <button type="button" class="btn ghost block" style="margin-top:8px" disabled={!text.trim() || sorting} onClick={sort}>
            <Icon name="sparkle" size={16} />
            {sorting ? 'Sorting…' : 'Sort with AI'}
          </button>
          <p class="hint" role="status">{problem || 'For a messy note. You approve each item before it’s saved.'}</p>
        </>
      )}
    </Sheet>
  )
}
