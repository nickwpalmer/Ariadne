import { createPortal } from 'preact/compat'
import { useEffect, useRef, useState } from 'preact/hooks'
import { useStore, setState } from '../lib/store'
import {
  today,
  fmtLongDate,
  partOfDay,
  fmtTime,
  daysUntil,
  daysBetween,
  fmtDay,
  weekStart,
  dayKey,
  fromKey,
  fmtShort,
  checkinDay,
} from '../lib/dates'
import { eventDay } from '../lib/cal'
import { nextCommuteAlert } from '../lib/commute'
import { assessReadiness } from '../lib/readiness'
import { normalizeHabit, normalizeHabitLog, summarizeHabits } from '../lib/habits'
import { usePrefs, phaseNow, calRole } from '../lib/prefs'
import { Icon } from '../ui/icons'
import { Sheet, ThemeToggle, haptic, lockBodyScroll, unlockBodyScroll } from '../ui/kit'
import { TaskSheet, openTask } from './Tasks'
import { useRows } from '../lib/rows'
import { renewalState, renewalText } from '../lib/renewals'
import {
  emitPlaygroundTap,
  getPlaygroundHud,
  setThreadHomePress,
  setThreadPlayground,
  subscribePlaygroundHud,
} from '../thread/store'
import type { FeedbackItem, Task } from '../lib/types'
import type { Rec } from './Records'
import type { RingDay } from './Ring'

/** Gaps worth knowing about: exported so secondary screens / checks stay intact. */
export function useGaps() {
  const logs = useStore((s) => s.logs)
  const checkins = useStore((s) => s.checkins)
  const tasks = useStore((s) => s.tasks)
  const reviews = useStore((s) => s.reviews)
  const drive = useStore((s) => s.drive)
  const recs = useRows<Rec>('records')
  const t = today()
  const out: { icon: string; text: string; href: string; c: string }[] = []
  if (drive && drive.inbox_count > 0) {
    out.push({
      icon: 'folder',
      c: 'var(--gold)',
      href: '#/atlas',
      text: `${drive.inbox_count} file${drive.inbox_count === 1 ? '' : 's'} in Inbox`,
    })
  }
  for (const r of recs ?? []) {
    if (!r.expires_on) continue
    const d = daysUntil(r.expires_on)
    if (d >= -90 && d < 0) {
      const st = renewalState(r)
      out.push({
        icon: 'layers',
        c: st === 'auto_recent' ? 'var(--sky)' : 'var(--danger)',
        href: '#/records',
        text: `${r.name} · ${renewalText(r)}`,
      })
    }
  }
  const logged = logs
    .filter((l) => l.source === 'daily' || l.source === 'app')
    .map((l) => dayKey(new Date(l.occurred_at)))
    .filter((d) => d < t)
    .sort()
    .pop()
  if (logged && daysBetween(logged, t) > 2) {
    out.push({ icon: 'sliders', c: 'var(--pink)', href: `#/log/${logged}`, text: `Daily log paused since ${fmtDay(logged)}` })
  }
  const ci = checkins.map((c) => c.day).sort().pop()
  if (ci && daysBetween(ci, t) > 2) {
    out.push({ icon: 'sun', c: 'var(--gold)', href: '#/checkin/morning', text: `Check-ins paused since ${fmtDay(ci)}` })
  }
  const stale = tasks.filter((x) => x.status === 'inbox' && x.created_at && daysBetween(dayKey(new Date(x.created_at)), t) > 3).length
  if (stale) {
    out.push({ icon: 'inbox', c: 'var(--gold)', href: '#/inbox', text: `${stale} inbox task${stale === 1 ? '' : 's'} waiting >3d` })
  }
  const lastWs = dayKey(weekStart(new Date(Date.now() - 7 * 864e5)))
  const wd = new Date().getDay()
  if (wd >= 1 && wd <= 3 && !reviews.some((r) => r.week_start === lastWs)) {
    out.push({
      icon: 'review',
      c: 'var(--lilac)',
      href: '#/review',
      text: `Weekly review (${fromKey(lastWs).toLocaleDateString([], { month: 'short', day: 'numeric' })})`,
    })
  }
  return out
}

function SleepPill() {
  const metrics = useStore((s) => s.metrics)
  const logs = useStore((s) => s.logs)
  const ringDays = useRows<RingDay>('ring_days')
  const readiness = assessReadiness(ringDays ?? [])

  const sleepId = metrics.find((m) => m.key === 'sleep_hours')?.id
  const latestSleepLog = sleepId
    ? logs
        .filter((l) => l.metric_id === sleepId && l.value_num != null)
        .sort((a, b) => b.occurred_at.localeCompare(a.occurred_at))[0]
    : null

  const hours = readiness?.sleepHours ?? (latestSleepLog ? latestSleepLog.value_num! : null)
  const sleepLabel =
    hours != null
      ? (() => {
          const totalMins = Math.round(hours * 60)
          return `${Math.floor(totalMins / 60)}h ${totalMins % 60}m`
        })()
      : null
  const readyLabel = readiness?.recovery != null ? `${Math.round(readiness.recovery)}%` : null
  const text = [sleepLabel, readyLabel].filter(Boolean).join(' · ')

  if (!text) return null
  return (
    <a class="home-v52-sleep" href="#/health" aria-label={`Sleep and readiness: ${text}`}>
      <Icon name="moon" size={14} />
      <span>{text}</span>
    </a>
  )
}

function HabitsPill() {
  const rawHabits = useRows<Record<string, unknown>>('habits')
  const rawLogs = useRows<Record<string, unknown>>('habit_logs')
  if (!rawHabits?.length) return null
  const habits = rawHabits.map(normalizeHabit)
  const logs = (rawLogs ?? []).map(normalizeHabitLog)
  const sum = summarizeHabits(habits, logs, today())
  if (!sum.buildDueToday) return null
  const label = `${sum.buildDoneToday}/${sum.buildDueToday}`
  return (
    <a class="home-v52-habits" href="#/habits" aria-label={`Habits today: ${sum.buildDoneToday} of ${sum.buildDueToday}`}>
      <Icon name="flame" size={13} />
      <span>{label}</span>
    </a>
  )
}

function RitualStrip() {
  const prefs = usePrefs()
  const checkins = useStore((s) => s.checkins)
  const phase = phaseNow(prefs)
  const t = today()
  const nightDay = checkinDay('night')
  const morning = checkins.find((c) => c.kind === 'morning' && c.day === t)
  const night = checkins.find((c) => c.kind === 'night' && c.day === nightDay)

  if (phase === 'morning' && !morning) {
    return (
      <div class="home-v52-ritual">
        <a class="home-v52-ritual-main" href="#/checkin/morning">
          <span class="hr-ico"><Icon name="sun" size={18} /></span>
          <span class="hr-text">
            <b>Morning Check-In</b>
            <span>Sleep glance &amp; focus</span>
          </span>
          <span class="hr-arrow" aria-hidden="true">→</span>
        </a>
        <button type="button" class="home-v52-mood-btn" onClick={() => setState({ feel: true })} aria-label="Log Mood">
          <Icon name="smile" size={17} />
          <span>Mood</span>
        </button>
      </div>
    )
  }
  if (phase === 'night' && !night) {
    return (
      <div class="home-v52-ritual">
        <a class="home-v52-ritual-main" href="#/checkin/night">
          <span class="hr-ico"><Icon name="moon" size={18} /></span>
          <span class="hr-text">
            <b>Nightly Check-In</b>
            <span>One win &amp; wind down</span>
          </span>
          <span class="hr-arrow" aria-hidden="true">→</span>
        </a>
        <button type="button" class="home-v52-mood-btn" onClick={() => setState({ feel: true })} aria-label="Log Mood">
          <Icon name="smile" size={17} />
          <span>Mood</span>
        </button>
      </div>
    )
  }
  if (morning?.intention) {
    return (
      <div class="home-v52-ritual">
        <a class="home-v52-ritual-main" href="#/checkin/morning">
          <span class="hr-ico"><Icon name="check" size={18} /></span>
          <span class="hr-text">
            <b>{morning.intention}</b>
            <span>Today’s intention</span>
          </span>
        </a>
        <button type="button" class="home-v52-mood-btn" onClick={() => setState({ feel: true })} aria-label="Log Mood">
          <Icon name="smile" size={17} />
          <span>Mood</span>
        </button>
      </div>
    )
  }
  return (
    <div class="home-v52-ritual">
      <button type="button" class="home-v52-ritual-main" onClick={() => setState({ feel: true })}>
        <span class="hr-ico"><Icon name="smile" size={18} /></span>
        <span class="hr-text">
          <b>Log Mood</b>
          <span>Quick pulse check</span>
        </span>
        <span class="hr-arrow" aria-hidden="true">→</span>
      </button>
    </div>
  )
}

const HUB_ROOMS: { r: string; label: string; icon: string; badge?: 'tasks' | 'atlas' }[] = [
  { r: 'tasks', label: 'Tasks', icon: 'tasks', badge: 'tasks' },
  { r: 'calendar', label: 'Calendar', icon: 'cal' },
  { r: 'atlas', label: 'Atlas', icon: 'branch', badge: 'atlas' },
  { r: 'log', label: 'Daily log', icon: 'sliders' },
  { r: 'journal', label: 'Journal', icon: 'book' },
  { r: 'health', label: 'Health', icon: 'heart' },
  { r: 'habits', label: 'Habits', icon: 'flame' },
  { r: 'school', label: 'Education', icon: 'school' },
  { r: 'goals', label: 'Goals', icon: 'target' },
  { r: 'review', label: 'Review', icon: 'review' },
  { r: 'reading', label: 'Reading', icon: 'books' },
  { r: 'people', label: 'People', icon: 'users' },
  { r: 'records', label: 'Records', icon: 'layers' },
  { r: 'notes', label: 'Notes', icon: 'note' },
  { r: 'settings', label: 'Settings', icon: 'gear' },
]

/** Thread-framed Quick Hub opened by tapping Home's calligraphic "A". Intentionally omits any playground chip. */
function QuickHub({ open, onClose }: { open: boolean; onClose: () => void }) {
  const prefs = usePrefs()
  const inbox = useStore((s) => s.tasks.filter((t) => t.status === 'inbox').length)
  const driveInbox = useStore((s) => s.drive?.inbox_count ?? 0)
  const phase = phaseNow(prefs)
  const checkinHref = phase === 'night' ? '#/checkin/night' : '#/checkin/morning'
  const checkinLabel = phase === 'night' ? 'Nightly Check-In' : 'Morning Check-In'
  const checkinIcon = phase === 'night' ? 'moon' : 'sun'

  const go = (fn: () => void) => {
    haptic()
    onClose()
    fn()
  }

  return (
    <Sheet open={open} onClose={onClose} title="Quick Hub" threadFlourish>
      <div class="qh-section">
        <div class="qh-label">Quick Log</div>
        <div class="quick-hub-log">
          <button type="button" class="qh-act" onClick={() => go(() => setState({ capture: 'task' }))}>
            <Icon name="tasks" size={18} />
            <span>Task</span>
          </button>
          <button type="button" class="qh-act" onClick={() => go(() => setState({ feel: true }))}>
            <Icon name="smile" size={18} />
            <span>Mood</span>
          </button>
          <button type="button" class="qh-act" onClick={() => go(() => setState({ capture: 'journal' }))}>
            <Icon name="book" size={18} />
            <span>Journal</span>
          </button>
          <button type="button" class="qh-act" onClick={() => go(() => setState({ capture: 'note' }))}>
            <Icon name="note" size={18} />
            <span>Note</span>
          </button>
        </div>
        <button type="button" class="qh-checkin" onClick={() => go(() => { location.hash = checkinHref })}>
          <Icon name={checkinIcon} size={17} />
          <span>{checkinLabel}</span>
          <span class="hr-arrow" aria-hidden="true">→</span>
        </button>
      </div>

      <div class="qh-section">
        <div class="qh-label">Rooms</div>
        <div class="quick-hub-rooms">
          {HUB_ROOMS.map((room) => {
            const count = room.badge === 'tasks' ? inbox : room.badge === 'atlas' ? driveInbox : 0
            return (
              <a
                key={room.r}
                href={`#/${room.r}`}
                class="qh-room"
                onClick={() => {
                  haptic()
                  onClose()
                }}
              >
                <Icon name={room.icon} size={17} />
                <span>{room.label}</span>
                {count > 0 && <i class="qh-badge">{count}</i>}
              </a>
            )
          })}
        </div>
      </div>
    </Sheet>
  )
}

/** Full-screen Backyard Playground entered by long-pressing Home's Signature "A". */
function ThreadPlayground({ active, onDone }: { active: boolean; onDone: () => void }) {
  const downAt = useRef<{ x: number; y: number; t: number } | null>(null)
  const doneRef = useRef<HTMLButtonElement>(null)
  const [hud, setHud] = useState(getPlaygroundHud)

  useEffect(() => {
    if (!active) return
    setHud(getPlaygroundHud())
    const unsub = subscribePlaygroundHud(setHud)
    lockBodyScroll()
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation()
        onDone()
      }
    }
    addEventListener('keydown', onKey)
    requestAnimationFrame(() => doneRef.current?.focus())
    return () => {
      unsub()
      removeEventListener('keydown', onKey)
      unlockBodyScroll()
    }
  }, [active, onDone])

  if (!active) return null

  return createPortal(
    <div
      class="thread-playground"
      role="dialog"
      aria-modal="true"
      aria-label="Thread Playground"
      onPointerDown={(e) => {
        if ((e.target as HTMLElement).closest('.playground-done, .pg-hud')) return
        downAt.current = { x: e.clientX, y: e.clientY, t: Date.now() }
        setThreadPlayground({ x: e.clientX, y: e.clientY })
      }}
      onPointerMove={(e) => {
        if ((e.target as HTMLElement).closest('.playground-done, .pg-hud')) return
        setThreadPlayground({ x: e.clientX, y: e.clientY })
      }}
      onPointerUp={(e) => {
        const d = downAt.current
        downAt.current = null
        if (!d) return
        if (Math.hypot(e.clientX - d.x, e.clientY - d.y) < 18 && Date.now() - d.t < 280) {
          haptic()
          emitPlaygroundTap(e.clientX, e.clientY)
        }
      }}
    >
      <div class="pg-hud" aria-live="polite">
        <div class="pg-pill">
          Apples: <strong>{hud.applesEaten} / {hud.maxApples}</strong>
          {hud.rainbowMode ? ' ✦' : ''}
        </div>
        {hud.idleFlourish && <div class="pg-pill">Idle Flourish</div>}
      </div>
      <button
        ref={doneRef}
        type="button"
        class="playground-done"
        onClick={(e) => {
          e.stopPropagation()
          haptic()
          onDone()
        }}
      >
        Done
      </button>
    </div>,
    document.body,
  )
}

export function Home() {
  const events = useStore((s) => s.events)
  const commute = useStore((s) => s.commute)
  const tasks = useStore((s) => s.tasks)
  const drive = useStore((s) => s.drive)
  const recs = useRows<Rec>('records')
  const fbRows = useRows<FeedbackItem>('feedback')
  const prefs = usePrefs()

  const [editTask, setEditTask] = useState<Task | null>(null)
  const [hubOpen, setHubOpen] = useState(false)
  const [playground, setPlayground] = useState(false)
  const [, setClockTick] = useState(0)

  const pressTimer = useRef<number | null>(null)
  const pressRaf = useRef<number | null>(null)
  const pressStartedAt = useRef(0)
  const pressOrigin = useRef<{ x: number; y: number } | null>(null)
  const longPressed = useRef(false)

  // Live minute tick (paused when hidden) so greeting, schedule, and commute leave-by stay fresh.
  useEffect(() => {
    const id = window.setInterval(() => {
      if (!document.hidden) setClockTick((n) => n + 1)
    }, 60_000)
    return () => window.clearInterval(id)
  }, [])

  const clearPress = () => {
    if (pressTimer.current != null) {
      window.clearTimeout(pressTimer.current)
      pressTimer.current = null
    }
    if (pressRaf.current != null) {
      cancelAnimationFrame(pressRaf.current)
      pressRaf.current = null
    }
    pressOrigin.current = null
    setThreadHomePress(0)
  }

  useEffect(() => {
    return () => {
      clearPress()
      setThreadPlayground(null)
    }
  }, [])

  const openPlayground = (x: number, y: number) => {
    longPressed.current = true
    setHubOpen(false)
    setPlayground(true)
    setThreadPlayground({ x, y })
    haptic()
  }

  const closePlayground = () => {
    setPlayground(false)
    setThreadPlayground(null)
  }

  const greet = { morning: 'Good morning', afternoon: 'Good afternoon', evening: 'Good evening', night: 'Good evening' }[partOfDay()]
  const t0 = today()
  const nowMs = Date.now()

  const schedule = events
    .filter(
      (e) =>
        (e.all_day ? eventDay(e) >= t0 : Date.parse(e.ends_at ?? e.starts_at) > nowMs) &&
        daysUntil(eventDay(e)) <= 1 &&
        calRole(prefs, e.calendar_name) !== 'assignments',
    )
    .sort((a, b) => Date.parse(a.starts_at) - Date.parse(b.starts_at))
    .slice(0, 2)

  const commuteAlert = nextCommuteAlert(events, commute, prefs)

  const priorityTasks = tasks
    .filter((x) => openTask(x) && x.status !== 'inbox' && x.status !== 'waiting')
    .sort((a, b) => {
      const aDue = a.due_date && a.due_date <= t0 ? 0 : 1
      const bDue = b.due_date && b.due_date <= t0 ? 0 : 1
      if (aDue !== bDue) return aDue - bDue
      return (a.due_date ?? '9999').localeCompare(b.due_date ?? '9999') || b.priority - a.priority
    })
    .slice(0, 2)

  const expiringDoc = (recs ?? []).find((r) => r.expires_on && daysUntil(r.expires_on) <= 30 && daysUntil(r.expires_on) >= -90)
  const inboxCount = drive?.inbox_count ?? 0
  const openFeedback = (fbRows ?? []).filter((r) => r.status !== 'done').length
  const extraPriority =
    priorityTasks.length < 2 && inboxCount > 0
      ? 'inbox'
      : priorityTasks.length < 2 && expiringDoc
        ? 'doc'
        : null

  return (
    <div class={`home-v52 ${playground ? 'is-playground-open' : ''}`}>
      <header class="home-v52-top">
        <div class="home-v52-heading">
          <div class="home-v52-date">{fmtLongDate()}</div>
          <h1>{greet}</h1>
        </div>
        <div class="home-v52-tools">
          <HabitsPill />
          <SleepPill />
          <button
            type="button"
            class="icon-btn sm"
            aria-label="Search"
            title="Search (⌘K)"
            onClick={() => setState({ searchOpen: true })}
          >
            <Icon name="search" size={16} />
          </button>
          {prefs.feedbackBubble !== false && (
            <button
              type="button"
              class="icon-btn sm home-fb-btn"
              aria-label={openFeedback > 0 ? `Feedback (${openFeedback} open)` : 'Feedback'}
              title="Feedback"
              onClick={() => {
                haptic()
                setState({ feedbackOpen: true })
              }}
            >
              <Icon name="chat" size={16} />
              {openFeedback > 0 && <span class="home-fb-dot" aria-hidden="true" />}
            </button>
          )}
          <ThemeToggle />
        </div>
      </header>

      {/* Stationary centerpiece stage where the calligraphic gold "A" rests */}
      <div id="ariadne-home-a-slot" class="home-v52-stage">
        <button
          type="button"
          class="home-a-hit"
          aria-label="Open menu or Quick Hub"
          aria-haspopup="dialog"
          aria-expanded={hubOpen}
          onContextMenu={(e) => e.preventDefault()}
          onPointerDown={(e) => {
            if (e.button !== 0 && e.pointerType === 'mouse') return
            clearPress()
            longPressed.current = false
            pressOrigin.current = { x: e.clientX, y: e.clientY }
            pressStartedAt.current = performance.now()
            const stepCharge = () => {
              if (!pressOrigin.current) return
              const lvl = Math.min(1, (performance.now() - pressStartedAt.current) / 420)
              setThreadHomePress(lvl)
              if (lvl < 1) pressRaf.current = requestAnimationFrame(stepCharge)
            }
            pressRaf.current = requestAnimationFrame(stepCharge)
            pressTimer.current = window.setTimeout(() => {
              const p = pressOrigin.current
              clearPress()
              if (p) openPlayground(p.x, p.y)
            }, 420)
          }}
          onPointerMove={(e) => {
            const p = pressOrigin.current
            if (!p) return
            if (Math.hypot(e.clientX - p.x, e.clientY - p.y) > 14) {
              clearPress()
            }
          }}
          onPointerUp={() => clearPress()}
          onPointerCancel={() => clearPress()}
          onPointerLeave={() => clearPress()}
          onClick={() => {
            if (longPressed.current) {
              longPressed.current = false
              return
            }
            haptic()
            if (window.innerWidth < 700 || window.innerHeight < 500) {
              location.hash = '#/menu'
            } else {
              setHubOpen(true)
            }
          }}
        />
        <span class="home-a-cue" aria-hidden="true">Tap for Menu</span>
      </div>

      <section class="home-v52-deck" aria-label="Today at a glance">
        <RitualStrip />

        <div class="home-v52-grid">
          <div class="home-v52-card">
            <div class="home-v52-card-h">
              <span class="eyebrow">Schedule</span>
              {commuteAlert ? (
                <a class="home-v52-leave" href={commuteAlert.mapsHref} target="_blank" rel="noopener noreferrer">
                  Leave {commuteAlert.leaveLabel}
                </a>
              ) : (
                <a class="home-v52-more" href="#/calendar">Calendar →</a>
              )}
            </div>
            {schedule.length > 0 ? (
              schedule.map((e) => (
                <a key={e.id} class="home-v52-row muted-row" href="#/calendar">
                  <span class="row-title">{e.title}</span>
                  <span class="row-meta">{eventDay(e) !== t0 ? 'Tmrw' : e.all_day ? 'All day' : fmtTime(e.starts_at)}</span>
                </a>
              ))
            ) : (
              <div class="home-v52-empty">Clear calendar ahead.</div>
            )}
          </div>

          <div class="home-v52-card">
            <div class="home-v52-card-h">
              <span class="eyebrow">Priority</span>
              <a class="home-v52-more" href="#/tasks">Tasks →</a>
            </div>
            {priorityTasks.map((t) => (
              <button key={t.id} type="button" class="home-v52-row" onClick={() => setEditTask(t)}>
                <span class="row-title">{t.title}</span>
                <span class="row-meta">
                  {t.due_date ? (daysUntil(t.due_date) < 0 ? 'Late' : daysUntil(t.due_date) === 0 ? 'Today' : fmtShort(t.due_date)) : 'Open'}
                </span>
              </button>
            ))}
            {extraPriority === 'inbox' && (
              <a class="home-v52-row" href="#/atlas">
                <span class="row-title">{inboxCount} in Drive Inbox</span>
                <span class="row-meta">Review →</span>
              </a>
            )}
            {extraPriority === 'doc' && expiringDoc && (
              <a class="home-v52-row" href="#/records">
                <span class="row-title">{expiringDoc.name}</span>
                <span class="row-meta">
                  {renewalState(expiringDoc) === 'auto_soon'
                    ? `Auto ${daysUntil(expiringDoc.expires_on!)}d`
                    : renewalState(expiringDoc) === 'auto_recent'
                      ? 'Auto-renewed'
                      : daysUntil(expiringDoc.expires_on!) < 0
                        ? 'Expired'
                        : `${daysUntil(expiringDoc.expires_on!)}d`}
                </span>
              </a>
            )}
            {!priorityTasks.length && !extraPriority && (
              <div class="home-v52-empty">All clear for today.</div>
            )}
          </div>
        </div>
      </section>

      <QuickHub open={hubOpen} onClose={() => setHubOpen(false)} />
      <ThreadPlayground active={playground} onDone={closePlayground} />
      <TaskSheet task={editTask} onClose={() => setEditTask(null)} />
    </div>
  )
}
