import { useEffect, useRef, useState } from 'preact/hooks'
import { useStore, toast } from '../lib/store'
import { setTaskDone, update } from '../lib/db'
import { alternative, windowSteps, oneHref, savedPlaces } from '../lib/guidance'
import { today, fmtDay } from '../lib/dates'
import { Sheet, haptic } from '../ui/kit'
import { TaskSheet } from './Tasks'
import { Icon } from '../ui/icons'
import { emitThreadShimmer, refreshThreadAnchors } from '../thread/store'
import type { Task } from '../lib/types'

export function PlaceEditor({ task, close, saved }: { task: Task; close: () => void; saved: (place: string) => void }) {
  const [text, write] = useState(task.resume || '')
  const [busy, setBusy] = useState(false)
  const place = text.trim()
  async function save(value: string) {
    if (busy) return
    setBusy(true)
    try {
      await update('tasks', task.id, { resume: value })
      saved(value)
    } catch {
      setBusy(false)
    }
  }
  return (
    <Sheet open onClose={close} title="Save your place">
      <form
        class="guide-stack"
        onSubmit={(e) => {
          e.preventDefault()
          if (place) void save(place)
        }}
      >
        <p>{task.title}</p>
        <label>
          Where would you like to pick up?
          <textarea rows={3} value={text} placeholder="Start with…" onInput={(e) => write(e.currentTarget.value)} />
        </label>
        <button class="btn primary" disabled={busy || !place}>
          Save place
        </button>
        {task.resume && (
          <button type="button" class="btn ghost" disabled={busy} onClick={() => save('')}>
            Clear saved place
          </button>
        )}
      </form>
    </Sheet>
  )
}

export function OneThing({ id, quiet, minutes }: { id: string | null; quiet: boolean; minutes: number }) {
  const tasks = useStore((s) => s.tasks)
  const goals = useStore((s) => s.goals)
  const { steps: moves, starting } = windowSteps(tasks, goals, today(), minutes)
  // Keep this choice steady even as sync, editing or a completion changes the order.
  const [choice, choose] = useState(() => id || (!minutes && savedPlaces(tasks)[0]?.id) || moves[0]?.id)
  // A direct link can mount before the first Workspace sync finishes.
  useEffect(() => {
    if (!choice && !quiet && moves.length) choose((!minutes && savedPlaces(tasks)[0]?.id) || moves[0].id)
  }, [choice, quiet, minutes, tasks, goals])
  const beforeDone = useRef<'doing' | 'open'>('open')
  const [details, showDetails] = useState(false)
  const [editing, edit] = useState(false)
  const [busy, setBusy] = useState(false)
  const [outcome, finish] = useState<'done' | 'saved' | null>(null)
  const slot = useRef<HTMLDivElement>(null)
  const task = tasks.find((t) => t.id === choice)
  const available = task && (task.status === 'doing' || task.status === 'open' || busy)
  const next = alternative(moves, choice)
  const small = moves.find((t) => t.estimate_min && t.estimate_min > 0 && t.estimate_min <= 10)
  const goal = goals.find((g) => g.id === task?.goal_id)
  const pose = quiet ? 'quiet' : outcome || (available ? 'loop' : 'rest')
  useEffect(() => {
    const frame = requestAnimationFrame(refreshThreadAnchors)
    const obs = new ResizeObserver(refreshThreadAnchors)
    if (slot.current) obs.observe(slot.current)
    return () => {
      cancelAnimationFrame(frame)
      obs.disconnect()
    }
  }, [pose, choice])
  async function complete(done: boolean) {
    if (!task || busy) return
    setBusy(true)
    try {
      if (done) beforeDone.current = task.status === 'doing' ? 'doing' : 'open'
      await setTaskDone(task.id, done, beforeDone.current)
      finish(done ? 'done' : null)
      if (done) {
        haptic()
        emitThreadShimmer(0.86, 'lift')
      }
    } catch {
      /* database already reports the failure */
    } finally {
      setBusy(false)
    }
  }
  return (
    <section class="one-view">
      <div class="one-top">
        <a class="btn ghost" href={minutes ? '#/plan?minutes=' + minutes : '#/plan'}>
          <Icon name="back" size={17} />
          Plan
        </a>
        {!quiet && available && !outcome && (
          <button disabled={busy} class="btn ghost" onClick={() => showDetails(true)}>
            Edit task
          </button>
        )}
        <a class="btn ghost" href="#/home">
          Home
        </a>
      </div>
      <div class="one-body">
        <div ref={slot} data-gesture={pose} class="one-gesture" aria-hidden="true" />
        {quiet ? (
          <>
            <div class="one-copy">
              <h1>Take your time.</h1>
              <p class="muted">Your place is here when you’re ready.</p>
            </div>
            <div class="one-actions">
              <a href="#/home" class="btn">
                Back home
              </a>
              {id && task && available ? (
                <a href={oneHref(task, minutes)} class="btn ghost">
                  Return to task
                </a>
              ) : (
                small && (
                  <a class="btn ghost" href={oneHref(small)}>
                    One small step
                  </a>
                )
              )}
            </div>
          </>
        ) : (
          <>
            <div aria-live="polite" class="one-copy">
              {task && (available || outcome) ? (
                <>
                  <span class="eyebrow">
                    {outcome === 'done'
                      ? 'Complete'
                      : outcome === 'saved'
                        ? 'Place saved'
                        : task.resume
                          ? 'Where you left off'
                          : 'One thing'}
                  </span>
                  <h1>{task.title}</h1>
                  {outcome !== 'done' && task.resume && <p class="one-note">{task.resume}</p>}
                  {!outcome && (
                    <p class="muted">
                      {[
                        goal?.title,
                        task.due_date && 'Due ' + fmtDay(task.due_date),
                        starting && !task.estimate_min && `Try ${minutes} min, then save your place`,
                        task.estimate_min && task.estimate_min + ' min',
                      ]
                        .filter(Boolean)
                        .join(' · ')}
                    </p>
                  )}
                  {outcome === 'saved' && <p class="muted">Ask “Where did I leave off?” when you come back.</p>}
                  {outcome === 'done' && <p class="muted">You can leave it there.</p>}
                </>
              ) : (
                <>
                  <span class="eyebrow">One thing</span>
                  <h1>{choice ? 'This step is no longer open.' : 'Nothing waiting here.'}</h1>
                </>
              )}
            </div>
            <div class="one-actions">
              {task && available && !outcome ? (
                <>
                  <button class="btn primary" disabled={busy} onClick={() => complete(true)}>
                    <Icon name="check" size={18} />
                    Done
                  </button>
                  <button class="btn" disabled={busy} onClick={() => edit(true)}>
                    {task.resume ? 'Edit saved place' : 'Save my place'}
                  </button>
                </>
              ) : (
                <a class="btn primary" href="#/home">
                  Back home
                </a>
              )}
              {outcome === 'done' && (
                <button class="btn ghost" disabled={busy} onClick={() => complete(false)}>
                  Undo
                </button>
              )}
              {outcome === 'saved' && (
                <button class="btn ghost" onClick={() => finish(null)}>
                  Resume
                </button>
              )}
            </div>
            <div class="one-links">
              {next && (
                <a class="one-other" href={oneHref(next, minutes)}>
                  {outcome ? 'Another step' : 'Something else'}
                </a>
              )}
              {!outcome && (
                <a
                  class="one-other"
                  href={task && available ? oneHref(task, minutes) + '&quiet=1' : '#/plan/one?quiet=1'}
                >
                  Take a moment
                </a>
              )}
            </div>
          </>
        )}
      </div>
      {details && task && <TaskSheet task={task} onClose={() => showDetails(false)} />}
      {task && editing && (
        <PlaceEditor
          task={task}
          close={() => edit(false)}
          saved={(place) => {
            edit(false)
            if (place) {
              finish('saved')
              emitThreadShimmer(0.55, 'settle')
            } else toast('Saved place cleared')
          }}
        />
      )}
    </section>
  )
}
