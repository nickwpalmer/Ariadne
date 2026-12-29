import { useState } from 'preact/hooks'
import { useStore, toast } from '../lib/store'
import { useRows } from '../lib/rows'
import { saveWeeklyReview, update } from '../lib/db'
import { computeInsights } from '../lib/insights'
import { weekStart, dayKey, addDays, fromKey, fmtShort, fmtDay, today, lastNDays, daysUntil } from '../lib/dates'
import { dailySeries, fmtValue } from '../lib/metrics'
import { breakStats, consistencyScore, normalizeHabit, normalizeHabitLog } from '../lib/habits'
import { eventsOn } from '../lib/cal'
import type { Review, Task } from '../lib/types'
import { Icon } from '../ui/icons'
import { PageHead, Card, ScalePicker, ListInputs, burst, HubTabs, type Hub } from '../ui/kit'
import { Flow, type Step } from '../ui/flow'
import { TaskRow, TaskSheet, openTask } from './Tasks'
import { goalProgress } from './Goals'
import type { RingDay } from './Ring'
import type { Rec } from './Records'

function targetWeek() {
  return new Date().getDay() === 0 ? dayKey(weekStart()) : dayKey(addDays(weekStart(), -7))
}

export function ReviewSummary({ r, onEdit }: { r: Review; onEdit?: () => void }) {
  const d = (r.data ?? {}) as Record<string, number | null>
  return (
    <>
      <div class="stats3">
        <div><b>{r.rating ?? '–'}<span class="faint small">/10</span></b><span>the week</span></div>
        <div><b>{d.tasks_done ?? '–'}</b><span>tasks done</span></div>
        <div><b>{d.mood_avg != null ? Number(d.mood_avg).toFixed(1) : '–'}</b><span>avg mood</span></div>
      </div>
      {r.focus?.length > 0 && (
        <Card title="Focus for the next week" icon="target" accent="var(--lilac)">
          {r.focus.map((x, i) => (
            <div class="row" style="padding:5px 0">
              <span class="pill quiet">{i + 1}</span>
              {x}
            </div>
          ))}
        </Card>
      )}
      {r.wins && (
        <Card title="What went well" icon="sparkle" accent="var(--gold)">
          <p style="white-space:pre-wrap">{r.wins}</p>
        </Card>
      )}
      {r.lessons && (
        <Card title="What you’ll change" icon="bolt" accent="var(--coral)">
          <p style="white-space:pre-wrap">{r.lessons}</p>
        </Card>
      )}
      {onEdit && (
        <div class="row" style="margin:4px 0 16px">
          <button type="button" class="btn grow" onClick={onEdit}>
            <Icon name="edit" size={17} />
            Edit this review
          </button>
          <a class="btn grow" href="#/review/patterns">
            All reviews
          </a>
        </div>
      )}
    </>
  )
}

const avg = (xs: (number | null)[]) => {
  const v = xs.filter((x): x is number => x != null)
  return v.length ? v.reduce((a, b) => a + b, 0) / v.length : null
}

export function WeeklyReview({ hub }: { hub?: Hub }) {
  const reviews = useStore((s) => s.reviews)
  const ringDays = useRows<RingDay>('ring_days') ?? []
  const records = useRows<Rec>('records') ?? []
  const [ws] = useState(() => targetWeek())
  const existing = reviews.find((r) => r.week_start === ws)
  const [editing, setEditing] = useState(false)
  const [f, setF] = useState(() => {
    const base = { wins: existing?.wins ?? '', lessons: existing?.lessons ?? '', focus: existing?.focus ?? [], rating: existing?.rating ?? (null as number | null) }
    try {
      const d = localStorage.getItem(`review-draft-${ws}`)
      if (d && !existing) return { ...base, ...JSON.parse(d) }
    } catch {
      /* private mode */
    }
    return base
  })
  const [edit, setEdit] = useState<Task | null>(null)
  const { tasks, metrics, logs, checkins, journal, goals, events } = useStore((s) => s)
  const days = Array.from({ length: 7 }, (_, i) => dayKey(addDays(fromKey(ws), i)))
  const end = days[6]
  const nextDays = Array.from({ length: 7 }, (_, i) => dayKey(addDays(fromKey(end), i + 1)))

  const doneN = tasks.filter((t) => t.status === 'done' && t.completed_at && days.includes(dayKey(new Date(t.completed_at)))).length
  const ciN = checkins.filter((c) => days.includes(c.day)).length
  const jN = journal.filter((j) => days.includes(dayKey(new Date(j.occurred_at)))).length
  const m = (k: string) => metrics.find((x) => x.key === k)
  const mood = m('mood') ? avg(dailySeries(m('mood')!, logs, days)) : null
  const sleep = m('sleep_hours') ? avg(dailySeries(m('sleep_hours')!, logs, days)) : null
  const rawHabits = useRows<Record<string, unknown>>('habits') ?? []
  const rawHabitLogs = useRows<Record<string, unknown>>('habit_logs') ?? []
  const habitItems = rawHabits.map(normalizeHabit).filter((h) => h.status === 'active').sort((a, b) => a.sort - b.sort)
  const habitLogItems = rawHabitLogs.map(normalizeHabitLog)
  const t = today()
  const elapsed = days.filter((d) => d <= t)
  const buildHabits = habitItems.filter((h) => h.mode === 'build').map((h) => ({ h, c: consistencyScore(h, habitLogItems, elapsed) }))
  const breakHabits = habitItems.filter((h) => h.mode === 'break').map((h) => ({ h, st: breakStats(h, habitLogItems, t) }))
  const nightWins = checkins.filter((c) => days.includes(c.day) && c.win).map((c) => c.win!)

  const ringWeek = ringDays.filter((r) => days.includes(r.day))
  const ringRecAvg = avg(ringWeek.map((r) => r.vals.recovery_index ?? null))
  const ringHrvAvg = avg(ringWeek.map((r) => r.vals.hrv ?? null))
  const topInsights = computeInsights({ metrics, logs, ringDays, days: lastNDays(21), habits: habitItems, habitLogs: habitLogItems }).slice(0, 2)

  const inbox = tasks.filter((t) => t.status === 'inbox')
  const waiting = tasks.filter((t) => t.status === 'waiting')
  const overdue = tasks.filter((t) => openTask(t) && t.status !== 'inbox' && t.status !== 'waiting' && t.due_date && t.due_date < today())
  const activeGoals = goals.filter((g) => g.status === 'active')
  const stalledGoals = activeGoals.filter((g) => !g.next_step && !tasks.some((t) => t.goal_id === g.id && openTask(t)))
  const expiringDocs = records.filter((r) => r.expires_on && daysUntil(r.expires_on) <= 30)
  const ahead = tasks.filter((t) => openTask(t) && t.due_date && nextDays.includes(t.due_date)).sort((a, b) => a.due_date!.localeCompare(b.due_date!))
  const aheadEv = nextDays.flatMap((d) => eventsOn(events, d).map((e) => ({ d, e })))

  async function save(btn: Element | null) {
    const data = {
      tasks_done: doneN,
      checkins: ciN,
      journal: jN,
      mood_avg: mood,
      sleep_avg: sleep,
      habits_v2: {
        build: Object.fromEntries(buildHabits.map(({ h, c }) => [h.id, c.pct])),
        break_days: Object.fromEntries(breakHabits.map(({ h, st }) => [h.id, st.daysSince])),
      },
    }
    const row = { wins: f.wins || null, lessons: f.lessons || null, focus: f.focus.filter(Boolean), rating: f.rating, data }
    try {
      await saveWeeklyReview(ws, row)
      burst(btn, 26)
      toast('Week reviewed. Nice work.')
      try {
        localStorage.removeItem(`review-draft-${ws}`)
      } catch {
        /* private mode */
      }
      setEditing(false)
      window.scrollTo({ top: 0 })
    } catch {
      /* shown */
    }
  }

  if (existing && !editing) {
    return (
      <>
        <PageHead hub={hub} title="Weekly review" sub={`${fmtShort(ws)} to ${fmtShort(end)} · done`} icon="review" color="var(--lilac)" />
        <ReviewSummary
          r={existing}
          onEdit={() => {
            setF({ wins: existing.wins ?? '', lessons: existing.lessons ?? '', focus: existing.focus ?? [], rating: existing.rating ?? null })
            setEditing(true)
          }}
        />
      </>
    )
  }

  const dirtySet = (p: Partial<typeof f>) => {
    const n = { ...f, ...p }
    setF(n)
    try {
      localStorage.setItem(`review-draft-${ws}`, JSON.stringify(n))
    } catch {
      /* private mode */
    }
  }

  const steps: Step[] = [
    {
      key: 'numbers',
      q: 'Your week in numbers',
      hint: `${fmtShort(ws)} to ${fmtShort(end)}`,
      body: () => (
        <>
          <div class="stat-row four">
            <div class="stat" style="--c:var(--violet)"><div class="s-val">{doneN}</div><div class="s-lbl">tasks done</div></div>
            <div class="stat" style="--c:var(--orange)"><div class="s-val">{ciN}<span class="faint small">/{elapsed.length * 2}</span></div><div class="s-lbl">check-ins</div></div>
            <div class="stat" style="--c:var(--pink)"><div class="s-val">{mood != null ? mood.toFixed(1) : '–'}</div><div class="s-lbl">avg mood</div></div>
            <div class="stat" style="--c:var(--sky)"><div class="s-val">{sleep != null ? sleep.toFixed(1) : '–'}</div><div class="s-lbl">avg sleep (h)</div></div>
          </div>
          {(ringRecAvg != null || ringHrvAvg != null) && (
            <div class="row wrap faint small" style="gap:8px;margin-bottom:10px">
              {ringRecAvg != null && <span class="pill" style="--c:var(--mint)">Avg Ring recovery {Math.round(ringRecAvg)}</span>}
              {ringHrvAvg != null && <span class="pill" style="--c:var(--sky)">Avg HRV {Math.round(ringHrvAvg)} ms</span>}
            </div>
          )}
          {(buildHabits.length > 0 || breakHabits.length > 0) && (
            <Card title="Habits" icon="flame" accent="var(--gold)" action={<a class="link" href="#/habits">Open</a>}>
              {buildHabits.map(({ h, c }) => (
                <div key={h.id} style="padding:7px 0">
                  <div class="row between small"><span>{h.name}</span><span class="faint">{c.done}/{c.expected} · {c.pct}%</span></div>
                  <div class="progress" style="margin-top:6px"><i style={`width:${c.pct}%`} /></div>
                </div>
              ))}
              {breakHabits.map(({ h, st }) => (
                <div key={h.id} style="padding:7px 0">
                  <div class="row between small"><span>{h.name}</span><span class="faint">{st.daysSince}d since last · best {st.bestRun}d</span></div>
                </div>
              ))}
            </Card>
          )}
          {topInsights.length > 0 && (
            <Card title="Signals from your data" icon="sparkle" accent="var(--teal)">
              {topInsights.map((ins) => (
                <div class="finding" style={`--c:${ins.color}`}>
                  <span class="f-ico"><Icon name={ins.icon} size={15} /></span>
                  <div class="grow">
                    <div class="small" style="font-weight:600">{ins.headline}</div>
                    {ins.detail && <div class="tiny faint">{ins.detail}</div>}
                  </div>
                </div>
              ))}
            </Card>
          )}
          {sleep != null && (
            <p class="faint small">
              Average sleep {fmtValue(m('sleep_hours')!, sleep)}. {jN} journal entr{jN === 1 ? 'y' : 'ies'}.
            </p>
          )}
        </>
      ),
    },
    {
      key: 'rating',
      q: 'How was this week overall?',
      auto: true,
      body: (next) => (
        <ScalePicker
          value={f.rating}
          onChange={(v) => {
            dirtySet({ rating: v })
            next()
          }}
          low="Rough"
          high="Great"
        />
      ),
    },
    {
      key: 'reflect',
      q: 'Wins & lessons',
      hint: nightWins.length ? <>From night check-ins: {nightWins.join(' · ')}</> : undefined,
      body: () => (
        <>
          <label class="field">
            <span>What went well?</span>
            <textarea class="input" style="min-height:90px" autoFocus value={f.wins} onInput={(e) => dirtySet({ wins: (e.target as HTMLTextAreaElement).value })} />
          </label>
          <label class="field" style="margin-bottom:0">
            <span>What didn’t, and what will you adjust?</span>
            <textarea class="input" style="min-height:90px" value={f.lessons} onInput={(e) => dirtySet({ lessons: (e.target as HTMLTextAreaElement).value })} />
          </label>
        </>
      ),
    },
    {
      key: 'triage',
      q: inbox.length || overdue.length || waiting.length ? `Triage (${inbox.length} inbox · ${overdue.length} overdue${waiting.length ? ` · ${waiting.length} waiting` : ''})` : 'Tasks are clear',
      hint: inbox.length || overdue.length || waiting.length ? 'Clarify inbox items, reschedule overdue tasks, or nudge waiting items.' : 'Inbox zero, nothing overdue.',
      body: () => (
        <>
          {inbox.length > 0 && (
            <Card title="Inbox" icon="inbox" accent="var(--violet)">
              {inbox.map((t) => <TaskRow t={t} onOpen={setEdit} process />)}
            </Card>
          )}
          {overdue.length > 0 && (
            <Card title="Overdue" icon="clock" accent="var(--coral)">
              {overdue.map((t) => <TaskRow t={t} onOpen={setEdit} process />)}
            </Card>
          )}
          {waiting.length > 0 && (
            <Card title="Waiting on someone" icon="users" accent="var(--gold)">
              {waiting.map((t) => <TaskRow t={t} onOpen={setEdit} />)}
            </Card>
          )}
        </>
      ),
    },
    {
      key: 'goals',
      q: 'Goals: next steps',
      hint: stalledGoals.length ? `${stalledGoals.length} active goal${stalledGoals.length === 1 ? '' : 's'} need a next physical action.` : undefined,
      body: () =>
        activeGoals.length ? (
          activeGoals.map((g) => {
            const { p, label } = goalProgress(g)
            const stalled = stalledGoals.some((s) => s.id === g.id)
            return (
              <div class="goal">
                <div class="row between">
                  <div class="row" style="gap:8px;min-width:0">
                    <div class="g-title">{g.title}</div>
                    {stalled && <span class="pill" style="--c:var(--gold-text)">Stalled</span>}
                  </div>
                  <span class="faint small">{label}</span>
                </div>
                <div class="progress" style="margin:8px 0">
                  <i style={`width:${p * 100}%`} />
                </div>
                <input
                  class="input"
                  aria-label={`Next step for ${g.title}`}
                  placeholder="The very next step"
                  defaultValue={g.next_step ?? ''}
                  onChange={(e) => update('goals', g.id, { next_step: (e.target as HTMLInputElement).value || null })}
                />
              </div>
            )
          })
        ) : (
          <p class="muted">
            No goals yet. <a href="#/goals">Add one</a> when you’re ready.
          </p>
        ),
    },
    {
      key: 'focus',
      q: 'Next week & top 3 focus',
      body: () => (
        <>
          {expiringDocs.length > 0 && (
            <div class="alert-banner" style="margin-bottom:12px">
              <Icon name="layers" size={16} />
              <span class="grow">
                <b>{expiringDocs.length}</b> document{expiringDocs.length === 1 ? '' : 's'} expiring within 30 days ({expiringDocs.slice(0, 2).map((r) => r.name).join(', ')}).
              </span>
              <a href="#/records" class="btn ghost sm">Check</a>
            </div>
          )}
          {(aheadEv.length > 0 || ahead.length > 0) && (
            <Card title="Coming up next week" icon="cal" accent="var(--sky)">
              {aheadEv.slice(0, 6).map(({ d, e }) => (
                <div class="row small" style="padding:4px 0">
                  <span class="faint" style="width:76px;flex:none">{fmtDay(d)}</span>
                  <span class="grow ellipsis">{e.title}</span>
                </div>
              ))}
              {ahead.length > 0 && (
                <>
                  <div class="group-h">Due</div>
                  {ahead.slice(0, 6).map((t) => <TaskRow t={t} onOpen={setEdit} />)}
                </>
              )}
            </Card>
          )}
          <div class="field" style="margin-bottom:0">
            <span>Three things that would make next week a success</span>
            <ListInputs values={f.focus} onChange={(v) => dirtySet({ focus: v })} placeholder="Focus" />
          </div>
        </>
      ),
    },
  ]

  return (
    <>
      {hub && <HubTabs hub={hub} />}
      <Flow
        title="Weekly review"
        color="var(--lilac)"
        steps={steps}
        finishLabel={existing ? 'Update review' : 'Finish review'}
        onExit={() => {
          if (existing) setEditing(false)
          else location.hash = '#/home'
        }}
        onFinish={(b) => save(b)}
      />
      <TaskSheet task={edit} onClose={() => setEdit(null)} />
    </>
  )
}
