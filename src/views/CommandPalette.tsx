import { useEffect, useMemo, useRef, useState } from 'preact/hooks'
import { useStore, setState, toast } from '../lib/store'
import { useRows } from '../lib/rows'
import { getPrefs, savePrefs } from '../lib/prefs'
import { syncGoogleTasks } from '../lib/sync'
import { today, fmtShort } from '../lib/dates'
import type { Task } from '../lib/types'
import { Icon } from '../ui/icons'
import { haptic } from '../ui/kit'
import { TaskSheet, openTask } from './Tasks'

type CmdItem = {
  id: string
  group: 'Actions' | 'Navigate' | 'Courses' | 'Tasks' | 'Notes & Journal' | 'People'
  title: string
  sub?: string
  icon: string
  color?: string
  go: () => void
}

const codeSlug = (c: string) => c.trim().replace(/\s+/g, '-')

export function CommandPalette() {
  const open = useStore((s) => s.searchOpen)
  const tasks = useStore((s) => s.tasks)
  const notes = useStore((s) => s.notes)
  const journal = useStore((s) => s.journal)
  const people = useStore((s) => s.people)
  const courses = useRows<{ id: string; code: string; name: string | null; term: string; status: string }>('courses') ?? []

  const [q, setQ] = useState('')
  const [sel, setSel] = useState(0)
  const [editTask, setEditTask] = useState<Task | null>(null)
  const inputRef = useRef<HTMLInputElement>(null)

  useEffect(() => {
    if (open) {
      setQ('')
      setSel(0)
      requestAnimationFrame(() => inputRef.current?.focus())
    }
  }, [open])

  const close = () => setState({ searchOpen: false })

  const items = useMemo<CmdItem[]>(() => {
    const query = q.trim().toLowerCase()
    const match = (hay: string) => !query || query.split(/\s+/).every((tok) => hay.includes(tok))

    const nav: CmdItem[] = [
      { id: 'n-today', group: 'Navigate', title: 'Home', sub: 'Today overview, commute & readiness', icon: 'sun', color: 'var(--orange)', go: () => (location.hash = '#/today') },
      { id: 'n-tasks', group: 'Navigate', title: 'Tasks', sub: 'GTD lists, Inbox, Waiting & Google Tasks', icon: 'tasks', color: 'var(--violet)', go: () => (location.hash = '#/tasks') },
      { id: 'n-cal', group: 'Navigate', title: 'Calendar', sub: 'Timeline, events & study suggestions', icon: 'calendar', color: 'var(--sky)', go: () => (location.hash = '#/calendar') },
      { id: 'n-school', group: 'Navigate', title: 'Education', sub: 'WSU courses, degree plan, aid', icon: 'school', color: 'var(--lilac)', go: () => (location.hash = '#/school') },
      { id: 'n-health', group: 'Navigate', title: 'Health & Ring', sub: 'Ultrahuman recovery, HRV, vitals', icon: 'heart', color: 'var(--mint)', go: () => (location.hash = '#/health') },
      { id: 'n-mind', group: 'Navigate', title: 'Mind & Breathing', sub: 'Mood, stress patterns & guided breath', icon: 'brain', color: 'var(--pink)', go: () => (location.hash = '#/health/mind') },
      { id: 'n-goals', group: 'Navigate', title: 'Goals', sub: 'Targets & milestones', icon: 'target', color: 'var(--gold)', go: () => (location.hash = '#/goals') },
      { id: 'n-review', group: 'Navigate', title: 'Weekly Review', sub: 'Guided GTD weekly clarity pass', icon: 'layers', color: 'var(--orange)', go: () => (location.hash = '#/review') },
      { id: 'n-notes', group: 'Navigate', title: 'Notes', sub: 'Quick lists, cited facts & wiki-links', icon: 'note', color: 'var(--teal)', go: () => (location.hash = '#/notes') },
      { id: 'n-journal', group: 'Navigate', title: 'Journal', sub: 'Yearly Google Doc & reflections', icon: 'book', color: 'var(--mint)', go: () => (location.hash = '#/journal') },
      { id: 'n-records', group: 'Navigate', title: 'Documents & Records', sub: 'Insurance, IDs, permits & Drive links', icon: 'layers', color: 'var(--peach)', go: () => (location.hash = '#/records') },
      { id: 'n-atlas', group: 'Navigate', title: 'Atlas (Drive Archive)', sub: 'Nested mind-map, uploads & Inbox triage', icon: 'folder', color: 'var(--orange)', go: () => (location.hash = '#/records/atlas') },
      { id: 'n-settings', group: 'Navigate', title: 'Settings', sub: 'Commute addresses, Echo, theme & sync', icon: 'settings', color: 'var(--muted)', go: () => (location.hash = '#/settings') },
    ]

    const actions: CmdItem[] = [
      {
        id: 'a-cap',
        group: 'Actions',
        title: 'Quick capture',
        sub: 'Add a task, feeling, journal entry or note',
        icon: 'plus',
        color: 'var(--orange)',
        go: () => setTimeout(() => setState({ capture: true }), 40),
      },
      {
        id: 'a-fb',
        group: 'Actions',
        title: 'Request a change or report feedback',
        sub: 'Send context directly to Feedback queue',
        icon: 'chat',
        color: 'var(--lilac)',
        go: () => setTimeout(() => setState({ feedbackOpen: true }), 40),
      },
      {
        id: 'a-theme',
        group: 'Actions',
        title: 'Toggle Daylight / Plum Dark theme',
        sub: 'Switch color mode immediately',
        icon: 'moon',
        color: 'var(--gold)',
        go: () => {
          const next = getPrefs().theme === 'dark' ? 'light' : 'dark'
          void savePrefs({ theme: next })
        },
      },
      {
        id: 'a-gtasks',
        group: 'Actions',
        title: 'Sync Google Tasks widget',
        sub: 'Two-way sync with “Ariadne” task list',
        icon: 'history',
        color: 'var(--mint)',
        go: () => {
          void syncGoogleTasks()
            .then(([, msg]) => toast(msg))
            .catch((e) => toast((e as Error).message))
        },
      },
    ]

    const courseItems: CmdItem[] = courses
      .filter((c) => c.status !== 'dropped')
      .map((c) => ({
        id: `c-${c.id}`,
        group: 'Courses' as const,
        title: c.code,
        sub: [c.name, c.term].filter(Boolean).join(' · '),
        icon: 'school',
        color: 'var(--lilac)',
        go: () => (location.hash = `#/school/c-${codeSlug(c.code)}`),
      }))

    const taskItems: CmdItem[] = tasks
      .filter(openTask)
      .slice(0, 80)
      .map((t) => ({
        id: `t-${t.id}`,
        group: 'Tasks' as const,
        title: t.title,
        sub: [t.due_date ? (t.due_date < today() ? `Overdue · ${fmtShort(t.due_date)}` : fmtShort(t.due_date)) : t.status === 'waiting' ? 'Waiting' : 'No date', ...(t.tags ?? []).slice(0, 3)].join(' · '),
        icon: 'check',
        color: t.due_date && t.due_date < today() ? 'var(--coral)' : 'var(--orange)',
        go: () => setTimeout(() => setEditTask(t), 40),
      }))

    const noteItems: CmdItem[] = [
      ...notes.map((n) => ({
        id: `nt-${n.id}`,
        group: 'Notes & Journal' as const,
        title: n.title || (n.body ?? '').slice(0, 48) || 'Note',
        sub: `Note · ${(n.body ?? '').slice(0, 60)}`,
        icon: 'note',
        color: 'var(--teal)',
        go: () => (location.hash = '#/notes'),
      })),
      ...journal.slice(0, 25).map((j) => ({
        id: `jn-${j.id}`,
        group: 'Notes & Journal' as const,
        title: j.title || j.body.slice(0, 48),
        sub: `Journal · ${fmtShort(j.occurred_at.slice(0, 10))}`,
        icon: 'book',
        color: 'var(--mint)',
        go: () => (location.hash = '#/journal'),
      })),
    ]

    const pplItems: CmdItem[] = people.map((p) => ({
      id: `pp-${p.id}`,
      group: 'People' as const,
      title: p.name,
      sub: [p.relation, p.birthday].filter(Boolean).join(' · ') || 'Person',
      icon: 'user',
      color: 'var(--pink)',
      go: () => (location.hash = '#/people'),
    }))

    const all = query ? [...taskItems, ...courseItems, ...noteItems, ...pplItems, ...actions, ...nav] : [...actions, ...courseItems.slice(0, 4), ...nav.slice(0, 6)]
    return all
      .filter((x) => match(`${x.title} ${x.sub ?? ''} ${x.group}`.toLowerCase()))
      .slice(0, 16)
  }, [q, tasks, notes, journal, people, courses])

  useEffect(() => {
    setSel((s) => Math.min(s, Math.max(0, items.length - 1)))
  }, [items.length])

  function runItem(it?: CmdItem) {
    if (!it) return
    haptic()
    close()
    it.go()
  }

  return (
    <>
      {open && (
        <div
          class="cmd-scrim"
          role="dialog"
          aria-modal="true"
          aria-label="Global search and command palette"
          onClick={(e) => {
            if (e.target === e.currentTarget) close()
          }}
        >
          <div class="cmd-box">
            <div class="cmd-top">
              <Icon name="search" size={18} />
              <input
                ref={inputRef}
                placeholder="Search tasks, classes, notes, or jump anywhere…"
                value={q}
                onInput={(e) => {
                  setQ((e.target as HTMLInputElement).value)
                  setSel(0)
                }}
                onKeyDown={(e) => {
                  if (e.key === 'Escape') {
                    e.preventDefault()
                    close()
                  } else if (e.key === 'ArrowDown') {
                    e.preventDefault()
                    setSel((s) => (items.length ? (s + 1) % items.length : 0))
                  } else if (e.key === 'ArrowUp') {
                    e.preventDefault()
                    setSel((s) => (items.length ? (s - 1 + items.length) % items.length : 0))
                  } else if (e.key === 'Enter' && items[sel]) {
                    e.preventDefault()
                    runItem(items[sel])
                  }
                }}
              />
              <button type="button" class="btn ghost sm" onClick={close}>
                Esc
              </button>
            </div>
            <div class="cmd-results">
              {items.length ? (
                items.map((it, idx) => (
                  <button
                    key={it.id}
                    type="button"
                    class={`cmd-row ${idx === sel ? 'on' : ''}`}
                    onMouseEnter={() => setSel(idx)}
                    onClick={() => runItem(it)}
                  >
                    <span class="badge" style={`--c:${it.color ?? 'var(--orange)'};width:30px;height:30px;border-radius:10px`}>
                      <Icon name={it.icon} size={15} />
                    </span>
                    <div class="grow" style="min-width:0">
                      <div class="small ellipsis" style="font-weight:700">
                        {it.title}
                      </div>
                      {it.sub && <div class="tiny faint ellipsis">{it.sub}</div>}
                    </div>
                    <span class="cmd-k">{it.group}</span>
                  </button>
                ))
              ) : (
                <p class="empty" style="padding:20px">
                  No matches for “{q}”.
                </p>
              )}
            </div>
          </div>
        </div>
      )}
      <TaskSheet task={editTask} onClose={() => setEditTask(null)} />
    </>
  )
}
