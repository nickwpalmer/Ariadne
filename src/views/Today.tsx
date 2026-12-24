import { useState } from 'preact/hooks'
import { useStore, setState } from '../lib/store'
import { today, fmtLongDate, partOfDay, fmtTime, daysUntil, daysBetween, fmtDay, weekStart, dayKey, fromKey, fmtShort, checkinDay } from '../lib/dates'
import { eventDay } from '../lib/cal'
import { nextCommuteAlert } from '../lib/commute'
import { assessReadiness } from '../lib/readiness'
import { usePrefs, phaseNow, calRole } from '../lib/prefs'
import { Icon } from '../ui/icons'
import { ThemeToggle } from '../ui/kit'
import { TaskSheet, openTask } from './Tasks'
import { useRows } from '../lib/rows'
import type { Task } from '../lib/types'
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
    if (r.expires_on && daysUntil(r.expires_on) < 0 && daysUntil(r.expires_on) >= -90) {
      out.push({
        icon: 'layers',
        c: 'var(--danger)',
        href: '#/records',
        text: `${r.name} ${r.renews ? 'renewal overdue' : 'expired'} ${fmtShort(r.expires_on)}`,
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
    hours != null ? `${Math.floor(hours)}h ${Math.round((hours % 1) * 60)}m slept` : null
  const readyLabel = readiness?.recovery != null ? `${Math.round(readiness.recovery)}% ready` : null
  const text = [sleepLabel, readyLabel].filter(Boolean).join(' · ')

  if (!text) return null
  return (
    <a class="home-v5-sleep" href="#/health">
      <Icon name="moon" size={14} />
      <span>{text}</span>
    </a>
  )
}

function CheckinCard() {
  const prefs = usePrefs()
  const checkins = useStore((s) => s.checkins)
  const phase = phaseNow(prefs)
  const t = today()
  const nightDay = checkinDay('night')
  const morning = checkins.find((c) => c.kind === 'morning' && c.day === t)
  const night = checkins.find((c) => c.kind === 'night' && c.day === nightDay)

  if (phase === 'morning' && !morning) {
    return (
      <a class="home-v5-checkin" href="#/checkin/morning">
        <span class="hc-ico"><Icon name="sun" size={20} /></span>
        <div class="grow" style="min-width:0">
          <h2>Morning Check-In</h2>
          <p>Quick sleep glance and today’s focus.</p>
        </div>
        <span class="hc-arrow" aria-hidden="true">→</span>
      </a>
    )
  }
  if (phase === 'night' && !night) {
    return (
      <a class="home-v5-checkin" href="#/checkin/night">
        <span class="hc-ico"><Icon name="moon" size={20} /></span>
        <div class="grow" style="min-width:0">
          <h2>Nightly Check-In</h2>
          <p>A few taps, one win, and wind down.</p>
        </div>
        <span class="hc-arrow" aria-hidden="true">→</span>
      </a>
    )
  }
  if (morning?.intention) {
    return (
      <a class="home-v5-checkin" href="#/checkin/morning">
        <span class="hc-ico"><Icon name="check" size={20} /></span>
        <div class="grow" style="min-width:0">
          <h2>{morning.intention}</h2>
          <p>Today’s intention</p>
        </div>
        <span class="hc-arrow" aria-hidden="true">→</span>
      </a>
    )
  }
  return (
    <button type="button" class="home-v5-checkin" style="width:100%;text-align:left" onClick={() => setState({ feel: true })}>
      <span class="hc-ico"><Icon name="smile" size={20} /></span>
      <div class="grow" style="min-width:0">
        <h2>Log Mood</h2>
        <p>Quick pulse check.</p>
      </div>
      <span class="hc-arrow" aria-hidden="true">→</span>
    </button>
  )
}

export function Today() {
  const events = useStore((s) => s.events)
  const commute = useStore((s) => s.commute)
  const tasks = useStore((s) => s.tasks)
  const drive = useStore((s) => s.drive)
  const recs = useRows<Rec>('records')
  const prefs = usePrefs()
  const [editTask, setEditTask] = useState<Task | null>(null)

  const greet = { morning: 'Good morning', afternoon: 'Good afternoon', evening: 'Good evening', night: 'Good evening' }[partOfDay()]
  const t0 = today()
  const nowMs = Date.now()

  const schedule = events
    .filter((e) => (e.all_day ? eventDay(e) >= t0 : Date.parse(e.ends_at ?? e.starts_at) > nowMs) && daysUntil(eventDay(e)) <= 1 && calRole(prefs, e.calendar_name) !== 'assignments')
    .sort((a, b) => Date.parse(a.starts_at) - Date.parse(b.starts_at))
    .slice(0, 3)

  const commuteAlert = nextCommuteAlert(events, commute, prefs)

  const priorityTasks = tasks
    .filter((x) => openTask(x) && x.status !== 'inbox' && x.status !== 'waiting')
    .sort((a, b) => {
      const aDue = a.due_date && a.due_date <= t0 ? 0 : 1
      const bDue = b.due_date && b.due_date <= t0 ? 0 : 1
      if (aDue !== bDue) return aDue - bDue
      return (a.due_date ?? '9999').localeCompare(b.due_date ?? '9999') || b.priority - a.priority
    })
    .slice(0, 3)

  const expiringDoc = (recs ?? []).find((r) => r.expires_on && daysUntil(r.expires_on) <= 30 && daysUntil(r.expires_on) >= -90)
  const inboxCount = drive?.inbox_count ?? 0

  return (
    <div class="home-v5">
      <header class="home-v5-head">
        <div>
          <div class="home-v5-date">{fmtLongDate()}</div>
          <h1>{greet}</h1>
        </div>
        <div class="home-v5-tools">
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
          <ThemeToggle />
        </div>
      </header>

      {/* Open space where the single continuous calligraphic gold "A" sits (scrolls naturally on iPhone) */}
      <div id="ariadne-home-a-slot" class="home-a-slot" aria-hidden="true" />

      <CheckinCard />

      <div class="home-v5-grid">
        <section class="home-v5-card">
          <div class="home-v5-card-h">
            <span class="eyebrow">Schedule</span>
            {commuteAlert ? (
              <a class="home-v5-leave" href={commuteAlert.mapsHref} target="_blank" rel="noopener noreferrer">
                Leave by {commuteAlert.leaveLabel}
              </a>
            ) : (
              <a class="faint tiny" href="#/calendar" style="text-decoration:none">Calendar →</a>
            )}
          </div>
          {schedule.length > 0 ? (
            schedule.map((e) => (
              <a key={e.id} class="home-v5-row muted-row" href="#/calendar">
                <span class="row-title">{e.title}</span>
                <span class="row-meta">{eventDay(e) !== t0 ? 'Tmrw' : e.all_day ? 'All day' : fmtTime(e.starts_at)}</span>
              </a>
            ))
          ) : (
            <div class="home-v5-empty">Nothing else on the calendar.</div>
          )}
        </section>

        <section class="home-v5-card">
          <div class="home-v5-card-h">
            <span class="eyebrow">Priority</span>
            <a class="faint tiny" href="#/tasks" style="text-decoration:none">Tasks →</a>
          </div>
          {priorityTasks.map((t) => (
            <button key={t.id} type="button" class="home-v5-row" onClick={() => setEditTask(t)}>
              <span class="row-title">{t.title}</span>
              <span class="row-meta">
                {t.due_date ? (daysUntil(t.due_date) < 0 ? 'Late' : daysUntil(t.due_date) === 0 ? 'Today' : fmtShort(t.due_date)) : 'Open'}
              </span>
            </button>
          ))}
          {inboxCount > 0 && (
            <a class="home-v5-row" href="#/atlas">
              <span class="row-title">{inboxCount} file{inboxCount === 1 ? '' : 's'} in Inbox</span>
              <span class="row-meta">Review →</span>
            </a>
          )}
          {expiringDoc && (
            <a class="home-v5-row" href="#/records">
              <span class="row-title">{expiringDoc.name}</span>
              <span class="row-meta">
                {daysUntil(expiringDoc.expires_on!) < 0 ? 'Expired' : `${daysUntil(expiringDoc.expires_on!)}d`}
              </span>
            </a>
          )}
          {!priorityTasks.length && !inboxCount && !expiringDoc && (
            <div class="home-v5-empty">All clear for today.</div>
          )}
        </section>
      </div>

      <TaskSheet task={editTask} onClose={() => setEditTask(null)} />
    </div>
  )
}
