import { useState } from 'preact/hooks'
import { useStore, setState, toast } from '../lib/store'
import { saveProfile, setTaskDone, update } from '../lib/db'
import { ordered, type Rule } from '../lib/guidance'
import { fmtDay, fmtTime, dayKey, today } from '../lib/dates'
import { PageHead, Sheet } from '../ui/kit'
import { Icon } from '../ui/icons'
import { TaskSheet } from './Tasks'
import type { Task } from '../lib/types'
import { nextCommuteAlert } from '../lib/commute'
import { usePrefs } from '../lib/prefs'

function Rules() {
  const rules = useStore((s) => s.profile?.settings.captureRules as Rule[] | undefined) || []
  const areas = useStore((s) => s.areas),
    goals = useStore((s) => s.goals)
  const blank = { match: '', area: '', goal: '', minutes: 0 }
  const [rule, set] = useState(blank)
  const [busy, lock] = useState(false)
  async function save(next: Rule[]) {
    lock(true)
    try {
      await saveProfile({ settings: { captureRules: next } })
      set(blank)
      toast('Rules updated')
    } catch {
    } finally {
      lock(false)
    }
  }
  return (
    <div class="guide-stack">
      <p class="muted">
        The first matching rule files a new task when you save it in Capture. A time or area you enter takes priority.
      </p>
      {rules.map((r, i) => (
        <div class="guide-row">
          <span class="grow">
            <b>{r.match}</b>
            <br />
            {[
              areas.find((a) => a.id === r.area)?.name,
              goals.find((g) => g.id === r.goal)?.title,
              r.minutes ? r.minutes + ' min' : '',
            ]
              .filter(Boolean)
              .join(' · ')}
          </span>
          <button disabled={busy} class="btn ghost" onClick={() => save(rules.filter((_, j) => i !== j))}>
            Remove
          </button>
        </div>
      ))}
      <label>
        When the task contains
        <input
          placeholder="e.g. lab report"
          value={rule.match}
          onInput={(e) => set({ ...rule, match: e.currentTarget.value })}
        />
      </label>
      <label>
        File under
        <select value={rule.area} onChange={(e) => set({ ...rule, area: e.currentTarget.value })}>
          <option value="">No area</option>
          {areas
            .filter((a) => !a.archived)
            .map((a) => (
              <option value={a.id}>{a.name}</option>
            ))}
        </select>
      </label>
      <label>
        Connect to
        <select value={rule.goal} onChange={(e) => set({ ...rule, goal: e.currentTarget.value })}>
          <option value="">No goal</option>
          {goals
            .filter((g) => g.status === 'active')
            .map((g) => (
              <option value={g.id}>{g.title}</option>
            ))}
        </select>
      </label>
      <label>
        Default minutes
        <input
          type="number"
          min="1"
          max="1440"
          value={rule.minutes || ''}
          onInput={(e) => set({ ...rule, minutes: Number(e.currentTarget.value) })}
        />
      </label>
      <button
        class="btn primary"
        disabled={
          busy ||
          !rule.match.trim() ||
          (!rule.goal && !rule.area && !rule.minutes) ||
          rule.minutes < 0 ||
          rule.minutes > 1440 ||
          !Number.isInteger(rule.minutes) ||
          rules.some((r) => r.match.toLowerCase() === rule.match.trim().toLowerCase())
        }
        onClick={() => save([...rules, { ...rule, match: rule.match.trim() }])}
      >
        Add rule
      </button>
    </div>
  )
}
export function Plan() {
  const { events, tasks, goals, commute } = useStore((s) => s)
  const [minutes, filter] = useState(0),
    [edit, open] = useState<Task | null>(null),
    [rules, show] = useState(false)
  const [pause, hold] = useState<Task | null>(null),
    [note, write] = useState('')
  const moves = ordered(tasks, goals, today(), minutes || undefined)
  const upcoming = events
    .filter((e) => Date.parse(e.ends_at || e.starts_at) > Date.now() && !e.all_day)
    .sort((a, b) => a.starts_at.localeCompare(b.starts_at))
  const travel = nextCommuteAlert(events, commute, usePrefs())
  const active = goals.filter((g) => g.status === 'active')
  return (
    <>
      <PageHead
        title="Plan"
        icon="cal"
        action={
          <button class="btn ghost" onClick={() => show(true)}>
            Rules
          </button>
        }
      />
      <div class="plan-grid">
        <section class="guide-panel">
          <div class="guide-line">
            <a href="#/calendar">
              Coming up <Icon name="chev" size={16} />
            </a>
          </div>
          {upcoming.slice(0, 3).map((e) => (
            <a class="guide-row" href="#/calendar">
              <span class="plan-time">
                {fmtTime(e.starts_at)}
                <small>{fmtDay(dayKey(new Date(e.starts_at)))}</small>
              </span>
              <span>
                {e.title}
                <small>{e.location}</small>
                {travel?.event.id === e.id && <small class="plan-time">Leave {travel.leaveLabel}</small>}
              </span>
            </a>
          ))}
          {!upcoming.length && <p class="muted">No upcoming timed events.</p>}
          <div class="guide-line">
            <a href="#/goals">
              Goals <Icon name="chev" size={16} />
            </a>
          </div>
          {active.map((g) => (
            <a href="#/goals" class="guide-row">
              <Icon name="target" size={20} />
              <span>
                {g.title}
                <small>{g.next_step || g.why}</small>
              </span>
            </a>
          ))}
          {!active.length && (
            <a class="guide-row" href="#/goals">
              Choose a goal →
            </a>
          )}
        </section>
        <section class="guide-panel">
          <div class="guide-line">
            <a href="#/tasks">
              Next steps <Icon name="chev" size={16} />
            </a>
            <button aria-label="Capture a task" onClick={() => setState({ capture: 'task' })}>
              <Icon name="plus" size={20} />
            </button>
          </div>
          <div class="entry-modes">
            {[0, 10, 25, 60].map((n) => (
              <button aria-pressed={minutes === n} onClick={() => filter(n)}>
                {n ? n + ' min' : 'All'}
              </button>
            ))}
          </div>
          {moves.slice(0, 7).map((t) => (
            <div class="guide-row" key={t.id}>
              <button
                class="guide-check"
                aria-label={'Complete ' + t.title}
                onClick={() => setTaskDone(t.id, true).catch(() => {})}
              ></button>
              <button class="grow" onClick={() => open(t)}>
                {t.title}
                <small>
                  {[
                    t.resume || active.find((g) => g.id === t.goal_id)?.title,
                    t.due_date && fmtDay(t.due_date),
                    t.estimate_min && t.estimate_min + ' min',
                  ]
                    .filter(Boolean)
                    .join(' · ')}
                </small>
              </button>
              <button
                aria-label={'Save place in ' + t.title}
                onClick={() => {
                  hold(t)
                  write(t.resume || '')
                }}
              >
                {t.resume ? 'Resume' : 'Pause'}
              </button>
            </div>
          ))}
          {!moves.length && (
            <p class="muted">{minutes ? 'No estimated steps fit. Try a longer window.' : 'Nothing waiting here.'}</p>
          )}
          <a class="guide-row" href="#/tasks">
            All tasks →
          </a>
        </section>
      </div>
      <div class="entry-nav">
        {[
          ['school', 'Education'],
          ['review', 'Review'],
          ['habits', 'Habits'],
        ].map(([r, l]) => (
          <a href={'#/' + r}>{l}</a>
        ))}
      </div>
      <TaskSheet task={edit} onClose={() => open(null)} />
      <Sheet title="Capture rules" open={rules} onClose={() => show(false)}>
        <Rules />
      </Sheet>
      <Sheet title="Save your place" open={!!pause} onClose={() => hold(null)}>
        <div class="guide-stack">
          <p>{pause?.title}</p>
          <label>
            Where should you pick up?
            <textarea value={note} placeholder="Start with…" onInput={(e) => write(e.currentTarget.value)} />
          </label>
          <button
            class="btn primary"
            onClick={async () => {
              if (!pause) return
              try {
                await update('tasks', pause.id, { resume: note.trim(), status: note.trim() ? 'doing' : 'open' })
                hold(null)
              } catch {}
            }}
          >
            {note.trim() ? 'Save place' : 'Clear saved place'}
          </button>
        </div>
      </Sheet>
    </>
  )
}
