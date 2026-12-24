import { useState } from 'preact/hooks'
import { addTask, setTaskDone, update } from '../lib/db'
import { syncGoogleTasks } from '../lib/sync'
import { getState, toast, useStore } from '../lib/store'
import { fmtDay, inDays, today } from '../lib/dates'
import type { Task } from '../lib/types'
import { Icon } from '../ui/icons'
import { haptic } from '../ui/kit'

export type GtdFilter = {
  context: string | null
  quickWin: boolean
}

export const CONTEXTS = ['@campus', '@home', '@computer', '@errands', '@phone'] as const

/** Reads duration estimate in minutes from tags (`15m`, `~30m`, `1h`) or title. */
export function taskMinutes(t: Task): number | null {
  for (const tag of t.tags ?? []) {
    const m = tag.match(/^~?(\d+)\s*(m|min|h|hr)$/i)
    if (m) return m[2]!.toLowerCase().startsWith('h') ? Number(m[1]) * 60 : Number(m[1])
  }
  const tm = t.title.match(/\b~?(\d+)\s*(?:m|min)\b/i)
  return tm ? Number(tm[1]) : null
}

export function matchesGtdFilter(t: Task, f: GtdFilter): boolean {
  if (f.quickWin) {
    const mins = taskMinutes(t)
    const quickVerb = /\b(email|text|call|reply|ask|book|pay|submit|check|renew|confirm)\b/i.test(t.title)
    if (mins != null) {
      if (mins > 15) return false
    } else if (!quickVerb) {
      return false
    }
  }
  if (f.context) {
    const c = f.context.toLowerCase()
    const hasTag = (t.tags ?? []).some((x) => x.toLowerCase() === c || x.toLowerCase() === c.slice(1))
    if (!hasTag) {
      if (c === '@campus' && (t.tags ?? []).some((x) => /^[A-Z]{2,4}-?\d{3,4}$/i.test(x))) return true
      return false
    }
  }
  return true
}

/** GTD Context + <=15m Quick-Win filter chip bar. */
export function TaskFilterBar({
  filter,
  onChange,
}: {
  filter: GtdFilter
  onChange: (next: GtdFilter) => void
}) {
  return (
    <div class="chips scroll" style="margin-bottom:12px" role="group" aria-label="Task context and energy filters">
      <button
        type="button"
        class={`chip small ${!filter.context && !filter.quickWin ? 'on' : ''}`}
        onClick={() => onChange({ context: null, quickWin: false })}
      >
        All open
      </button>
      <button
        type="button"
        class={`chip small ${filter.quickWin ? 'on' : ''}`}
        style="--c:var(--mint)"
        onClick={() => onChange({ ...filter, quickWin: !filter.quickWin })}
      >
        ≤15m Quick win
      </button>
      {CONTEXTS.map((ctx) => (
        <button
          type="button"
          class={`chip small ${filter.context === ctx ? 'on' : ''}`}
          style="--c:var(--lilac)"
          onClick={() => onChange({ ...filter, context: filter.context === ctx ? null : ctx })}
        >
          {ctx}
        </button>
      ))}
    </div>
  )
}

/** 1-tap Snooze / Reschedule pills shown on overdue or due-today tasks. */
export function SnoozeBar({ t }: { t: Task }) {
  const t0 = today()
  const overdue = !!t.due_date && t.due_date < t0
  const isToday = t.due_date === t0
  if (!overdue && !isToday) return null

  const move = (e: Event, d: string, label: string) => {
    e.stopPropagation()
    haptic()
    void update('tasks', t.id, {
      due_date: d,
      status: t.status === 'inbox' ? 'open' : t.status,
    })
      .then(() => toast(`Moved to ${label}`))
      .catch(() => {})
  }

  return (
    <div class="snooze-bar" onClick={(e) => e.stopPropagation()}>
      {overdue && (
        <button type="button" class="snooze-btn" onClick={(e) => move(e, t0, 'Today')}>
          Today
        </button>
      )}
      <button type="button" class="snooze-btn" onClick={(e) => move(e, inDays(1), 'Tomorrow')}>
        Tmrw
      </button>
      <button type="button" class="snooze-btn" onClick={(e) => move(e, inDays(7), '+1 week')}>
        +1w
      </button>
    </div>
  )
}

/** Quick clarify buttons for GTD Inbox items. */
export function InboxClarifyBar({ t, onEdit }: { t: Task; onEdit: () => void }) {
  const move = (e: Event, patch: Partial<Task>, msg: string) => {
    e.stopPropagation()
    haptic()
    void update('tasks', t.id, patch)
      .then(() => toast(msg))
      .catch(() => {})
  }
  return (
    <div class="snooze-bar" onClick={(e) => e.stopPropagation()}>
      <button
        type="button"
        class="snooze-btn"
        style="border-color:var(--mint);color:var(--mint)"
        onClick={(e) => {
          e.stopPropagation()
          haptic()
          void setTaskDone(t.id, true)
            .then(() => toast('Done! (<2m win)'))
            .catch(() => {})
        }}
      >
        ✓ &lt;2m
      </button>
      <button type="button" class="snooze-btn" onClick={(e) => move(e, { status: 'open', due_date: today() }, 'Scheduled Today')}>
        Today
      </button>
      <button type="button" class="snooze-btn" onClick={(e) => move(e, { status: 'open', due_date: inDays(1) }, 'Scheduled Tomorrow')}>
        Tmrw
      </button>
      <button type="button" class="snooze-btn" onClick={(e) => move(e, { status: 'waiting' }, 'Moved to Waiting')}>
        Wait
      </button>
      <button
        type="button"
        class="snooze-btn"
        onClick={(e) => move(e, { status: 'open', tags: [...new Set([...(t.tags ?? []), 'someday'])] }, 'Moved to Someday')}
      >
        Someday
      </button>
      <button type="button" class="snooze-btn" onClick={() => onEdit()}>
        File…
      </button>
    </div>
  )
}

/** GTD Waiting-For view (tasks awaiting replies, grades, deliveries, appointments). */
export function WaitingView({ onOpen }: { onOpen: (t: Task) => void }) {
  const tasks = useStore((s) => s.tasks)
  const areas = useStore((s) => s.areas)
  const [title, setTitle] = useState('')
  const waiting = tasks
    .filter((t) => t.status === 'waiting')
    .sort((a, b) => (a.due_date ?? '9').localeCompare(b.due_date ?? '9'))

  async function addWaiting(e: Event) {
    e.preventDefault()
    const clean = title.trim()
    if (!clean) return
    setTitle('')
    haptic()
    try {
      await addTask({ title: clean, status: 'waiting' })
      toast('Added to Waiting')
    } catch {
      /* error toast already shown by db.ts */
    }
  }

  return (
    <>
      <form onSubmit={addWaiting} style="margin-bottom:14px">
        <div class="add-row">
          <input
            class="input"
            aria-label="Add waiting item"
            placeholder="Waiting on someone… (e.g. advisor reply, scholarship notice)"
            value={title}
            onInput={(e) => setTitle((e.target as HTMLInputElement).value)}
          />
          {title.trim() && (
            <button type="submit" class="icon-btn add-go" aria-label="Add waiting item">
              <Icon name="plus" stroke={2.6} />
            </button>
          )}
        </div>
      </form>

      <section class="card">
        <div class="card-h">
          <span class="dot" style="background:var(--gold)" />
          <h2>Waiting on others</h2>
          <span class="faint small" style="margin-left:auto">
            {waiting.length}
          </span>
        </div>
        {waiting.length ? (
          waiting.map((t) => {
            const area = areas.find((a) => a.id === t.area_id)
            return (
              <div key={t.id} class="task">
                <button
                  type="button"
                  class="check"
                  aria-label={`Complete ${t.title}`}
                  onClick={(e) => {
                    e.stopPropagation()
                    haptic()
                    void setTaskDone(t.id, true).catch(() => {})
                  }}
                >
                  <Icon name="check" size={15} stroke={3} />
                </button>
                <button
                  type="button"
                  class="grow"
                  style="min-width:0;text-align:left;display:block"
                  onClick={() => onOpen(t)}
                >
                  <div class="t-title">{t.title}</div>
                  <div class="t-meta">
                    {area && (
                      <span class="pill" style={`--c:${area.color}`}>
                        {area.name}
                      </span>
                    )}
                    {t.due_date && <span>Follow up {fmtDay(t.due_date)}</span>}
                    {t.tags?.map((tg) => (
                      <span key={tg}>{tg.startsWith('@') ? tg : `#${tg}`}</span>
                    ))}
                  </div>
                </button>
                <button
                  type="button"
                  class="btn ghost sm"
                  onClick={(e) => {
                    e.stopPropagation()
                    haptic()
                    void update('tasks', t.id, { status: 'open', due_date: today() })
                      .then(() => toast('Moved to Today'))
                      .catch(() => {})
                  }}
                >
                  Follow up
                </button>
              </div>
            )
          })
        ) : (
          <p class="empty">
            Nothing waiting on anyone right now. Prefix any task with <b>wf:</b> in Quick Capture to file it here.
          </p>
        )}
      </section>
    </>
  )
}

/** Header action button in Tasks to trigger two-way Google Tasks "Ariadne" phone widget sync. */
export function GoogleTasksSyncButton() {
  const [busy, setBusy] = useState(false)
  const run = async () => {
    if (busy) return
    if (getState().demo) {
      toast('Google Tasks “Ariadne” list synced (demo)')
      return
    }
    setBusy(true)
    try {
      const [, msg] = await syncGoogleTasks()
      toast(msg || 'Synced Google Tasks widget')
    } catch (e) {
      toast(`Tasks sync: ${(e as Error).message}`, 'error')
    } finally {
      setBusy(false)
    }
  }
  return (
    <button type="button" class={`btn ghost sm ${busy ? 'busy' : ''}`} onClick={run} disabled={busy} title="Sync two-way with Google Tasks “Ariadne” widget list">
      <Icon name="history" size={14} />
      <span>{busy ? 'Syncing…' : 'Sync widget'}</span>
    </button>
  )
}
