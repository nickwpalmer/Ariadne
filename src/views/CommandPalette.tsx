import { createPortal } from 'preact/compat'
import { useEffect, useId, useMemo, useRef, useState } from 'preact/hooks'
import { useStore, setState, toast } from '../lib/store'
import { useRows } from '../lib/rows'
import { savePrefs } from '../lib/prefs'
import { syncGoogleTasks } from '../lib/sync'
import { today, dayKey, fmtShort } from '../lib/dates'
import type { Task } from '../lib/types'
import { Icon } from '../ui/icons'
import { haptic, lockBodyScroll, unlockBodyScroll } from '../ui/kit'
import { beginThreadLoading, endThreadLoading, popThreadModal, pushThreadModal, refreshThreadAnchors } from '../thread/store'
import { TaskSheet, openTask } from './Tasks'

type CmdItem = {
  id: string
  group: 'Actions' | 'Navigate' | 'Courses' | 'Tasks' | 'Notes & Journal' | 'People' | 'Goals' | 'Records' | 'Schedule'
  title: string
  sub?: string
  icon: string
  color?: string
  go: () => void
}

const codeSlug = (c: string) => c.trim().replace(/\s+/g, '-')

const FOCUSABLE = 'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])'

function CommandPaletteInner({ onClose, onOpenTask }: { onClose: () => void; onOpenTask: (t: Task) => void }) {
  const tasks = useStore((s) => s.tasks)
  const notes = useStore((s) => s.notes)
  const journal = useStore((s) => s.journal)
  const goals=useStore(s=>s.goals)
  const events=useStore(s=>s.events)
  const records=useRows<{id:string,name:string,category:string}>('records')
  const people = useStore((s) => s.people)
  const rawCourses = useRows<{ id: string; code: string; name: string | null; term: string; status: string }>('courses')
  const courses = rawCourses ?? []

  const [q, setQ] = useState(useStore(s=>s.seed)||'')
  const [sel, setSel] = useState(0)
  const inputRef = useRef<HTMLInputElement>(null)
  const dialogRef = useRef<HTMLDivElement>(null)
  const openerRef = useRef<HTMLElement | null>(null)
  const modalId = useId()

  useEffect(() => {
    openerRef.current = document.activeElement instanceof HTMLElement ? document.activeElement : null
    lockBodyScroll()
    const el = dialogRef.current
    if (el) {
      pushThreadModal({ id: modalId, key: 'search', el })
    }
    const raf = requestAnimationFrame(() => {
      inputRef.current?.focus()
      refreshThreadAnchors()
    })
    return () => {
      cancelAnimationFrame(raf)
      popThreadModal(modalId)
      unlockBodyScroll()
      const prev = openerRef.current
      openerRef.current = null
      if (prev && prev.isConnected) prev.focus()
    }
  }, [modalId])

  const onDialogKeyDown = (e: KeyboardEvent) => {
    if (e.key === 'Escape') {
      e.preventDefault()
      e.stopPropagation()
      onClose()
      return
    }
    if (e.key === 'Tab' && dialogRef.current) {
      const els = Array.from(dialogRef.current.querySelectorAll<HTMLElement>(FOCUSABLE)).filter((el) => el.offsetParent !== null)
      if (!els.length) return
      const first = els[0]!
      const last = els[els.length - 1]!
      if (e.shiftKey && document.activeElement === first) {
        e.preventDefault()
        last.focus()
      } else if (!e.shiftKey && document.activeElement === last) {
        e.preventDefault()
        first.focus()
      }
    }
  }

  const items = useMemo<CmdItem[]>(() => {
    const query = q.trim().toLowerCase()
    const match = (hay: string) => !query || query.split(/\s+/).every((tok) => hay.includes(tok))

    const nav: CmdItem[] = [
      { id: 'n-home', group: 'Navigate', title: 'Home', sub: 'Dashboard, Quick Hub, commute & readiness', icon: 'ariadneA', color: 'var(--gold-text)', go: () => (location.hash = '#/home') },
      { id: 'n-tasks', group: 'Navigate', title: 'Tasks', sub: 'Lists, Inbox & Waiting', icon: 'tasks', color: 'var(--gold-text)', go: () => (location.hash = '#/tasks') },
      { id: 'n-cal', group: 'Navigate', title: 'Calendar', sub: 'Timeline, events & study suggestions', icon: 'cal', color: 'var(--sky)', go: () => (location.hash = '#/calendar') },
      { id: 'n-school', group: 'Navigate', title: 'Education', sub: 'Courses, degree plan, aid', icon: 'school', color: 'var(--lilac)', go: () => (location.hash = '#/school') },
      { id: 'n-habits', group: 'Navigate', title: 'Habits', sub: 'Daily streaks & check-offs', icon: 'flame', color: 'var(--gold-text)', go: () => (location.hash = '#/habits') },
      { id: 'n-health', group: 'Navigate', title: 'Health & Ring', sub: 'Sleep, recovery & vitals', icon: 'heart', color: 'var(--mint)', go: () => (location.hash = '#/health') },
      { id: 'n-mind', group: 'Navigate', title: 'Mind & Breathing', sub: 'Mood, stress patterns & guided breath', icon: 'brain', color: 'var(--pink)', go: () => (location.hash = '#/health/mind') },
      { id: 'n-goals', group: 'Navigate', title: 'Goals', sub: 'Targets & milestones', icon: 'target', color: 'var(--gold-text)', go: () => (location.hash = '#/goals') },
      { id: 'n-review', group: 'Navigate', title: 'Weekly Review', sub: 'Weekly check-in & patterns', icon: 'layers', color: 'var(--gold-text)', go: () => (location.hash = '#/review') },
      { id: 'n-notes', group: 'Navigate', title: 'Notes', sub: 'Quick lists, cited facts & wiki-links', icon: 'note', color: 'var(--teal)', go: () => (location.hash = '#/notes') },
      { id: 'n-journal', group: 'Navigate', title: 'Journal', sub: 'Entries & reflections', icon: 'book', color: 'var(--mint)', go: () => (location.hash = '#/journal') },
      { id: 'n-records', group: 'Navigate', title: 'Documents & Records', sub: 'Insurance, IDs & permits', icon: 'layers', color: 'var(--peach)', go: () => (location.hash = '#/records') },
      { id: 'n-atlas', group: 'Navigate', title: 'Atlas', sub: 'Archive & Inbox', icon: 'folder', color: 'var(--gold-text)', go: () => (location.hash = '#/atlas') },
      { id: 'n-settings', group: 'Navigate', title: 'Settings', sub: 'Commute addresses, Echo, theme & sync', icon: 'gear', color: 'var(--muted)', go: () => (location.hash = '#/settings') },
    ]

    const actions: CmdItem[] = [
      {
        id: 'a-cap',
        group: 'Actions',
        title: 'Quick capture',
        sub: 'Add a task, feeling, journal entry or note',
        icon: 'plus',
        color: 'var(--gold-text)',
        go: () => setTimeout(() => setState({ capture: true }), 40),
      },
      {
        id: 'a-fb',
        group: 'Actions',
        title: 'Send feedback',
        sub: 'Report an issue or suggest an idea',
        icon: 'chat',
        color: 'var(--lilac)',
        go: () => setTimeout(() => setState({ feedbackOpen: true }), 40),
      },
      {
        id: 'a-theme',
        group: 'Actions',
        title: 'Toggle Daylight / Midnight Navy theme',
        sub: 'Switch color mode immediately',
        icon: 'moon',
        color: 'var(--gold-text)',
        go: () => {
          const isDark = document.documentElement.dataset.theme !== 'light'
          void savePrefs({ theme: isDark ? 'light' : 'dark' })
        },
      },
      {
        id: 'a-gtasks',
        group: 'Actions',
        title: 'Sync tasks',
        sub: 'Refresh task list',
        icon: 'history',
        color: 'var(--mint)',
        go: () => {
          beginThreadLoading()
          void syncGoogleTasks()
            .then(([, msg]) => {
              endThreadLoading(true)
              toast(msg)
            })
            .catch((e) => {
              endThreadLoading(false)
              toast((e as Error).message, 'error')
            })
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
        color: t.due_date && t.due_date < today() ? 'var(--coral)' : 'var(--gold-text)',
        go: () => setTimeout(() => onOpenTask(t), 40),
      }))

    const noteSnippet = (raw: string | null | undefined) =>
      (raw ?? '')
        .replace(/\[\[([^\]|]+)(?:\|([^\]]+))?\]\]/g, (_, target: string, alias?: string) => alias || target)
        .replace(/\s+/g, ' ')
        .trim()
        .slice(0, 60)

    const noteItems: CmdItem[] = [
      ...notes.map((n) => ({
        id: `nt-${n.id}`,
        group: 'Notes & Journal' as const,
        title: n.title || noteSnippet(n.body).slice(0, 48) || 'Note',
        sub: `Note · ${noteSnippet(n.body)}`,
        icon: 'note',
        color: 'var(--teal)',
        go: () => (location.hash = '#/notes'),
      })),
      ...journal.slice(0, 25).map((j) => ({
        id: `jn-${j.id}`,
        group: 'Notes & Journal' as const,
        title: j.title || j.body.slice(0, 48),
        sub: `Journal · ${fmtShort(dayKey(new Date(j.occurred_at)))}`,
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
      icon: 'users',
      color: 'var(--pink)',
      go: () => (location.hash = '#/people'),
    }))

    const context: CmdItem[] = [
      ...goals.map(g=>({id:'goal-'+g.id,group:'Goals' as const,title:g.title,sub:g.next_step||g.status,icon:'target',go:()=>location.hash='#/goals'})),
      ...(records||[]).map(r=>({id:'record-'+r.id,group:'Records' as const,title:r.name,sub:r.category,icon:'layers',go:()=>location.hash='#/records'})),
      ...events.filter(e=>Date.parse(e.ends_at||e.starts_at)>Date.now()).map(e=>({id:'event-'+e.id+e.starts_at,group:'Schedule' as const,title:e.title,sub:fmtShort(dayKey(new Date(e.starts_at))),icon:'cal',go:()=>location.hash='#/calendar'}))
    ]
    const all = query ? [...taskItems, ...courseItems, ...context, ...noteItems, ...pplItems, ...actions, ...nav] : [...actions, ...courseItems.slice(0, 4), ...nav.slice(0, 6)]
    return all
      .filter((x) => match(`${x.title} ${x.sub ?? ''} ${x.group}`.toLowerCase()))
      .slice(0, 16)
  }, [q, tasks, notes, journal, people, rawCourses,goals,records,events])

  useEffect(() => {
    setSel((s) => Math.min(s, Math.max(0, items.length - 1)))
  }, [items.length])

  function runItem(it?: CmdItem) {
    if (!it) return
    haptic()
    onClose()
    it.go()
  }

  return createPortal(
    <>
      <div class="cmd-scrim" onClick={onClose} />
      <div
        class="cmd-box"
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-label="Global search and command palette"
        onKeyDown={onDialogKeyDown}
      >
        <div class="cmd-top">
          <Icon name="search" size={18} />
          <input
            ref={inputRef}
            aria-label="Search tasks, classes, notes, or jump anywhere"
            placeholder="Search tasks, classes, notes, or jump anywhere…"
            value={q}
            onInput={(e) => {
              setQ((e.target as HTMLInputElement).value)
              setSel(0)
            }}
            onKeyDown={(e) => {
              if (e.key === 'ArrowDown') {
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
          <button type="button" class="btn ghost sm" onClick={onClose}>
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
                <span class="badge" style={`--c:${it.color ?? 'var(--gold-text)'};width:30px;height:30px;border-radius:10px`}>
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
            <p class="empty sm">No matches for “{q}”.</p>
          )}
        </div>
      </div>
    </>,
    document.body,
  )
}

export function CommandPalette() {
  const open = useStore((s) => s.searchOpen)
  const [editTask, setEditTask] = useState<Task | null>(null)
  const close = () => setState({ searchOpen: false,seed:undefined })
  return (
    <>
      {open && <CommandPaletteInner onClose={close} onOpenTask={setEditTask} />}
      {editTask && <TaskSheet task={editTask} onClose={() => setEditTask(null)} />}
    </>
  )
}
