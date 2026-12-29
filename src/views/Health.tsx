import { useMemo, useState } from 'preact/hooks'
import { useStore, areaByKey, setState } from '../lib/store'
import { useRows } from '../lib/rows'
import { setDaily } from '../lib/db'
import { lastNDays, today, fmtShort, fmtWeekday, dayKey, checkinDay } from '../lib/dates'
import { dailySeries, consistency, streak, fmtValue } from '../lib/metrics'
import type { Metric, Task } from '../lib/types'
import { healthHub } from '../lib/hubs'
import { Icon } from '../ui/icons'
import { PageHead, Card, ProgressRing, Ring, haptic } from '../ui/kit'
import { LineChart } from '../ui/charts'
import { LogRow, TimedLogSheet } from './DailyLog'
import { RingDashboard, type RingDay } from './Ring'
import { Breathe, type BreathMode } from './Area'
import { AddTask, TaskRow, TaskSheet, openTask } from './Tasks'
import { goalProgress } from './Goals'
import { computeInsights } from '../lib/insights'
import { ROOM_KEYS } from '../lib/daily'

const avg = (xs: (number | null)[]) => {
  const v = xs.filter((x): x is number => x != null)
  return v.length ? v.reduce((a, b) => a + b, 0) / v.length : null
}

/**
 * Health, in one place: Body (Ultrahuman Ring, sleep, quick vitals), Mind (emotional weather, ring links, guided breathing),
 * and Habits (ritual progress, quick increments, interactive 14-day matrix).
 */
export function Health({ tab }: { tab?: string }) {
  const on = tab === 'mind' || tab === 'habits' ? tab : 'body'
  // Habits moved to its own room; #/health/habits redirects there (see MOVED).
  if (on === 'mind') return <MindDashboard />
  if (on === 'habits') return <HabitsDashboard />
  return <BodyDashboard />
}

// ---------- Body ----------
function BodyDashboard() {
  const ringRows = useRows<RingDay>('ring_days')
  const area = useStore(() => areaByKey('health'))
  const tasks = useStore((s) => s.tasks)
  const goals = useStore((s) => s.goals)
  const metrics = useStore((s) => s.metrics)
  const logs = useStore((s) => s.logs)
  const [timed, setTimed] = useState<Metric | null>(null)
  const [editTask, setEditTask] = useState<Task | null>(null)

  const t = today()
  const latestSleep = ringRows?.find((r) => r.vals.sleep_hours != null || r.vals.recovery_index != null)
  const sub =
    latestSleep?.vals.recovery_index != null && latestSleep?.vals.sleep_hours != null
      ? `Recovery ${Math.round(latestSleep.vals.recovery_index)} · ${Math.floor(latestSleep.vals.sleep_hours)}h ${Math.round((latestSleep.vals.sleep_hours % 1) * 60)}m sleep (${fmtShort(latestSleep.day)})`
      : undefined

  const quickBodyKeys = ['energy', 'water', 'exercise']
  const quickMetrics = quickBodyKeys
    .map((k) => metrics.find((m) => m.key === k && m.active))
    .filter((m): m is Metric => !!m)
  const exerciseM = metrics.find((m) => m.key === 'exercise' && m.active)
  const exerciseCur = exerciseM ? dailySeries(exerciseM, logs, [t])[0] ?? 0 : 0

  const open = area ? tasks.filter((x) => openTask(x) && x.area_id === area.id).sort((a, b) => (a.due_date ?? '9').localeCompare(b.due_date ?? '9')) : []
  const gs = area ? goals.filter((g) => g.area_id === area.id && g.status === 'active') : []

  return (
    <>
      <PageHead
        hub={healthHub('body')}
        title="Health"
        sub={latestSleep?.vals.recovery_index != null ? sub : undefined}
        action={
          <button type="button" class="btn primary sm" onClick={() => setState({ feel: true })}>
            Log Mood
          </button>
        }
      />
      <RingDashboard />

      {quickMetrics.length > 0 && (
        <Card
          title="Today’s body check"
          icon="heart"
          accent="var(--mint)"
          action={
            <a class="link" href={`#/log/${t}`}>
              Full log
            </a>
          }
        >
          {quickMetrics.map((m) => (
            <LogRow m={m} day={t} onTimed={setTimed} />
          ))}
          {exerciseM && (
            <div class="quick-adds">
              <span class="faint tiny">Quick exercise:</span>
              {[15, 30, 45].map((mins) => (
                <button
                  type="button"
                  class="chip small"
                  onClick={() => {
                    haptic()
                    setDaily(exerciseM, t, exerciseCur + mins)
                  }}
                >
                  +{mins}m
                </button>
              ))}
            </div>
          )}
        </Card>
      )}

      {area && (
        <div class="grid-2">
          <Card title="Body tasks" icon="tasks" accent={area.color ?? 'var(--mint)'}>
            <AddTask defaults={{ area_id: area.id }} placeholder="Add a health task…" />
            {open.length ? open.map((x) => <TaskRow t={x} onOpen={setEditTask} />) : <p class="empty" style="padding:8px">Nothing open here.</p>}
          </Card>
          <Card title="Health goals" icon="target" accent="var(--gold)" action={<a class="link" href="#/goals">All</a>}>
            {gs.length ? (
              gs.map((g) => {
                const { p, label } = goalProgress(g)
                return (
                  <div class="row" style="padding:8px 0">
                    <Ring value={p} size={38} stroke={4} />
                    <span class="grow">
                      <div>{g.title}</div>
                      <div class="faint small">{g.next_step ? `Next: ${g.next_step}` : label}</div>
                    </span>
                  </div>
                )
              })
            ) : (
              <p class="muted small">
                No active health goals yet. <a href="#/goals">Add one</a>.
              </p>
            )}
          </Card>
        </div>
      )}

      <TimedLogSheet m={timed} day={t} onClose={() => setTimed(null)} />
      <TaskSheet task={editTask} onClose={() => setEditTask(null)} />
    </>
  )
}

// ---------- Mind ----------
const MIND_SERIES = [
  { key: 'mood', label: 'Mood', color: 'var(--chart-4)', on: true },
  { key: 'anxiety', label: 'Stress', color: 'var(--chart-2)', on: true },
  { key: 'focus', label: 'Focus', color: 'var(--chart-3)', on: false },
  { key: 'energy', label: 'Energy', color: 'var(--chart-1)', on: false },
] as const

function MindDashboard() {
  const { metrics, logs, checkins, journal, tasks, goals } = useStore((s) => s)
  const ringRows = useRows<RingDay>('ring_days')
  const area = useStore(() => areaByKey('mental'))
  const [range, setRange] = useState(30)
  const [activeLines, setActiveLines] = useState<Set<string>>(() => new Set(['mood', 'anxiety']))
  const [breatheOpen, setBreatheOpen] = useState(false)
  const [breathMode, setBreathMode] = useState<BreathMode>('box')
  const [editTask, setEditTask] = useState<Task | null>(null)

  const launchBreathe = (m: BreathMode) => {
    setBreathMode(m)
    setBreatheOpen(true)
  }

  const days = lastNDays(range)
  const t = today()
  const since = days[0]!
  const k = (key: string) => metrics.find((m) => m.key === key)
  const seriesFor = (key: string) => (k(key) ? dailySeries(k(key)!, logs, days) : days.map(() => null))

  const mood = seriesFor('mood')
  const anx = seriesFor('anxiety')
  const med = seriesFor('meditation')
  const moodAvg = avg(mood)
  const anxAvg = avg(anx)
  const medWeek = k('meditation') ? dailySeries(k('meditation')!, logs, lastNDays(7)).reduce<number>((a, v) => a + (v ?? 0), 0) : 0
  const medRange = med.reduce<number>((a, v) => a + (v ?? 0), 0)
  const jN = journal.filter((j) => dayKey(new Date(j.occurred_at)) >= since).length
  const ciN = checkins.filter((c) => c.day >= since).length

  // Today's latest emotional weather (sorted deterministically: latest day, night preferred over morning)
  const nightDay = checkinDay('night')
  const latestTodayCheckin = [...checkins]
    .filter((c) => (c.kind === 'morning' && c.day === t) || (c.kind === 'night' && c.day === nightDay))
    .sort((a, b) => b.day.localeCompare(a.day) || (a.kind === 'night' ? -1 : b.kind === 'night' ? 1 : 0))[0]
  const todayMetric = (key: string) => {
    const m = k(key)
    if (m) {
      const v = dailySeries(m, logs, [t])[0]
      if (v != null) return Math.round(v * 10) / 10
    }
    const val = latestTodayCheckin?.[key === 'anxiety' ? 'stress' : (key as 'mood' | 'focus')]
    return typeof val === 'number' ? val : null
  }
  const tMood = todayMetric('mood')
  const tStress = todayMetric('anxiety')
  const tFocus = todayMetric('focus')

  // Cross-metric patterns linking sleep, Ultrahuman HRV/recovery, meditation, exercise & study to mood/stress
  const computed = computeInsights({ metrics, logs, ringDays: ringRows ?? [], days })
  const patterns: { icon: string; color: string; text: string; sub?: string }[] = computed
    .slice(0, 4)
    .map((x) => ({ icon: x.icon, color: x.color, text: x.headline, sub: x.detail }))

  const recentWins = checkins
    .filter((c) => c.win || c.lesson || (c.gratitude?.length ?? 0) > 0)
    .sort((a, b) => b.day.localeCompare(a.day))
    .slice(0, 4)

  const toggleLine = (key: string) => {
    const next = new Set(activeLines)
    if (next.has(key) && next.size > 1) next.delete(key)
    else next.add(key)
    setActiveLines(next)
  }

  const shownSeries = MIND_SERIES.filter((l) => activeLines.has(l.key)).map((l) => ({
    label: l.label,
    color: l.color,
    values: seriesFor(l.key),
  }))

  const openMindTasks = area ? tasks.filter((x) => openTask(x) && x.area_id === area.id).sort((a, b) => (a.due_date ?? '9').localeCompare(b.due_date ?? '9')) : []
  const mindGoals = area ? goals.filter((g) => g.area_id === area.id && g.status === 'active') : []
  const sub = moodAvg != null ? `Avg mood ${moodAvg.toFixed(1)} (${range}d) · ${ciN} check-ins` : 'Mood, stress, breath & reflection'

  return (
    <>
      <PageHead
        hub={healthHub('mind')}
        title="Health"
        sub={moodAvg != null ? sub : undefined}
        action={
          <button type="button" class="btn primary sm" onClick={() => setState({ feel: true })}>
            Log Mood
          </button>
        }
      />

      <section class="card mind-hero" style="--accent:var(--pink)">
        <div class="row between wrap" style="gap:12px">
          <div>
            <div class="faint tiny">Today’s emotional weather</div>
            <h2>{tMood != null ? (tMood >= 7 ? 'Steady & grounded' : tMood >= 5 ? 'Balanced' : 'Carrying a heavier day') : 'How is your head right now?'}</h2>
          </div>
          <div class="row" style="gap:8px;flex-wrap:wrap">
            <button type="button" class="btn ghost sm" onClick={() => launchBreathe('box')}>
              <Icon name="brain" size={15} /> Breathe
            </button>
          </div>
        </div>
        <div class="stats3" style="margin:14px 0 0">
          <div>
            <b style="color:var(--pink)">{tMood ?? '–'}</b>
            <span>mood today</span>
          </div>
          <div>
            <b style="color:var(--sky)">{tStress ?? '–'}</b>
            <span>stress today</span>
          </div>
          <div>
            <b style="color:var(--mint)">{tFocus ?? '–'}</b>
            <span>focus today</span>
          </div>
        </div>
      </section>

      <div class="stat-row four">
        <div class="stat" style="--c:var(--pink)">
          <div class="s-val">{moodAvg?.toFixed(1) ?? '–'}</div>
          <div class="s-lbl">avg mood ({range}d)</div>
        </div>
        <div class="stat" style="--c:var(--sky)">
          <div class="s-val">{anxAvg?.toFixed(1) ?? '–'}</div>
          <div class="s-lbl">avg stress ({range}d)</div>
        </div>
        <div class="stat" style="--c:var(--mint)">
          <div class="s-val">{Math.round(medRange)}m</div>
          <div class="s-lbl">meditated ({range}d)</div>
        </div>
        <div class="stat" style="--c:var(--orange)">
          <div class="s-val">{jN}</div>
          <div class="s-lbl">journal entries</div>
        </div>
      </div>

      <Card title="Mood, stress & energy" icon="heart" accent="var(--pink)">
        <div class="row between wrap" style="gap:8px;margin-bottom:10px">
          <div class="chips scroll">
            {MIND_SERIES.map((l) => (
              <button
                type="button"
                class={`chip small ${activeLines.has(l.key) ? 'on' : ''}`}
                style={`--c:${l.color}`}
                onClick={() => toggleLine(l.key)}
              >
                <i class="dot" style={`background:${l.color}`} />
                {l.label}
              </button>
            ))}
          </div>
          <div class="chips">
            {[14, 30, 90].map((d) => (
              <button type="button" class={`chip small ${range === d ? 'on' : ''}`} onClick={() => setRange(d)}>
                {d}d
              </button>
            ))}
          </div>
        </div>
        <LineChart days={days} min={1} max={10} series={shownSeries} ariaLabel="Mood, stress, focus, and energy trends" />
        {patterns.length > 0 && (
          <div style="margin-top:12px;border-top:1px solid var(--line);padding-top:8px">
            {patterns.map((p) => (
              <div class="finding" style={`--c:${p.color};padding:8px 0`}>
                <span class="f-ico">
                  <Icon name={p.icon} size={15} />
                </span>
                <div class="grow">
                  <div class="small">{p.text}</div>
                  {p.sub && <div class="tiny faint" style="margin-top:2px">{p.sub}</div>}
                </div>
              </div>
            ))}
          </div>
        )}
      </Card>

      <Card title="Calm & guided reset" icon="brain" accent="var(--lilac)">
        <div class="tiles three" style="margin-bottom:10px">
          <button type="button" class="tile" style="--c:var(--sky)" onClick={() => launchBreathe('box')}>
            <div class="t-name">Box 4-4-4-4</div>
            <div class="t-sub">64s focus reset</div>
          </button>
          <button type="button" class="tile" style="--c:var(--lilac)" onClick={() => launchBreathe('478')}>
            <div class="t-name">4-7-8 Calm</div>
            <div class="t-sub">Slow exhale downshift</div>
          </button>
          <button type="button" class="tile" style="--c:var(--mint)" onClick={() => launchBreathe('timer')}>
            <div class="t-name">Meditation timer</div>
            <div class="t-sub">{medWeek > 0 ? `${Math.round(medWeek)}m this wk` : '3–15 min quiet timer'}</div>
          </button>
        </div>
        <div class="tiles" style="margin-bottom:0">
          <a class="tile" href="#/journal" style="--c:var(--mint)">
            <div class="t-name">Write in journal</div>
            <div class="t-sub">Unload what’s in your head</div>
          </a>
          <a class="tile" href="#/checkin/night" style="--c:var(--violet)">
            <div class="t-name">Night check-in</div>
            <div class="t-sub">Wind down & capture a win</div>
          </a>
        </div>
      </Card>

      {recentWins.length > 0 && (
        <Card title="Recent wins & gratitude" icon="sparkle" accent="var(--gold)">
          {recentWins.map((c) => (
            <div class="reflection-item">
              <div class="row between tiny faint" style="margin-bottom:3px">
                <span>{fmtShort(c.day)} · {c.kind}</span>
                {c.mood != null && <span>mood {c.mood}/10</span>}
              </div>
              {c.win && <div class="small"><b>Win:</b> {c.win}</div>}
              {c.lesson && <div class="small muted" style="margin-top:2px"><b>Lesson:</b> {c.lesson}</div>}
              {(c.gratitude?.length ?? 0) > 0 && (
                <div class="faint tiny" style="margin-top:3px">
                  Grateful for: {c.gratitude.join(', ')}
                </div>
              )}
            </div>
          ))}
        </Card>
      )}

      {area && (openMindTasks.length > 0 || mindGoals.length > 0) && (
        <div class="grid-2">
          <Card title="Mind tasks" icon="tasks" accent={area.color ?? 'var(--pink)'}>
            <AddTask defaults={{ area_id: area.id }} placeholder="Add a mind / rest task…" />
            {openMindTasks.map((x) => (
              <TaskRow t={x} onOpen={setEditTask} />
            ))}
          </Card>
          {mindGoals.length > 0 && (
            <Card title="Mind goals" icon="target" accent="var(--gold)" action={<a class="link" href="#/goals">All</a>}>
              {mindGoals.map((g) => {
                const { p, label } = goalProgress(g)
                return (
                  <div class="row" style="padding:8px 0">
                    <Ring value={p} size={38} stroke={4} />
                    <span class="grow">
                      <div>{g.title}</div>
                      <div class="faint small">{g.next_step ? `Next: ${g.next_step}` : label}</div>
                    </span>
                  </div>
                )
              })}
            </Card>
          )}
        </div>
      )}

      <p class="faint tiny" style="margin:4px 4px 16px">
        If it ever gets to be too much, you can call or text 988 any time.
      </p>

      <Breathe open={breatheOpen} onClose={() => setBreatheOpen(false)} initialMode={breathMode} />
      <TaskSheet task={editTask} onClose={() => setEditTask(null)} />
    </>
  )
}

// ---------- Habits ----------
function longestStreak(series: (number | null)[]) {
  let best = 0
  let cur = 0
  for (const v of series) {
    if (v != null && v > 0) {
      cur++
      if (cur > best) best = cur
    } else {
      cur = 0
    }
  }
  return best
}

/** Standalone Habits room (#/habits). Reading lives in #/reading, so it is not repeated here. */
export function HabitsDashboard() {
  const metrics = useStore((s) => s.metrics.filter((m) => m.active && m.role === 'habit' && !ROOM_KEYS.has(m.key)).sort((a, b) => a.sort - b.sort))
  const logs = useStore((s) => s.logs)
  const areas = useStore((s) => s.areas)
  const [timed, setTimed] = useState<Metric | null>(null)
  const t = today()
  const days = useMemo(() => lastNDays(14), [t])
  const days60 = useMemo(() => lastNDays(60), [t])
  const days7 = useMemo(() => lastNDays(7), [t])

  const habitStats = useMemo(() => {
    return new Map(
      metrics.map((m) => {
        const s14 = dailySeries(m, logs, days)
        const s60 = dailySeries(m, logs, days60)
        const s7 = dailySeries(m, logs, days7)
        const cur = s14[s14.length - 1] ?? 0
        const wkSum = s7.reduce<number>((a, v) => a + (v ?? 0), 0)
        const c = consistency(s14)
        const st = streak(s14)
        const best = longestStreak(s60)
        return [m.id, { s14, cur, wkSum, c, st, best }]
      }),
    )
  }, [metrics, logs, days, days60, days7])

  const doneToday = metrics.filter((m) => (habitStats.get(m.id)?.cur ?? 0) > 0).length
  const slipping = metrics.filter((m) => {
    const st = habitStats.get(m.id)
    return !!st && st.c.lastTwoMissed && st.cur === 0
  })
  const pct = metrics.length ? Math.round((doneToday / metrics.length) * 100) : 0

  const quickChips = (m: Metric): [number, string][] => {
    if (m.key === 'meditation') return [[5, '+5m'], [10, '+10m'], [20, '+20m']]
    if (m.kind === 'duration' && m.unit === 'min') return [[15, '+15m'], [30, '+30m'], [60, '+1h']]
    if (m.kind === 'count') return [[1, '+1'], [2, '+2']]
    return []
  }

  return (
    <>
      <PageHead
        title="Habits"
        icon="flame"
        color="var(--violet)"
        sub={metrics.length ? `${doneToday} of ${metrics.length} done today` : undefined}
        action={
          <button type="button" class="btn primary sm" onClick={() => setState({ feel: true })}>
            Log Mood
          </button>
        }
      />
      {!metrics.length ? (
        <div class="card soft">
          <p class="muted">No habits set up. Add one in Settings, under trackers.</p>
        </div>
      ) : (
        <>
          <section class="card edu-hero" style="--accent:var(--mint)">
            <div class="row" style="gap:16px;align-items:center">
              <ProgressRing
                value={doneToday}
                max={metrics.length}
                size={76}
                stroke={8}
                color="var(--mint)"
                label="Today’s habits"
                valueText={`${doneToday} of ${metrics.length} habits complete today`}
              >
                <b style="font-size:18px">{doneToday}/{metrics.length}</b>
              </ProgressRing>
              <div class="grow" style="min-width:0">
                <h2>{doneToday === metrics.length ? 'All habits done today' : `${pct}% through today’s habits`}</h2>
                <p class="muted small" style="margin-top:2px">
                  {slipping.length > 0
                    ? `Don’t miss twice: ${slipping.map((m) => m.name.toLowerCase()).join(', ')} missed yesterday.`
                    : doneToday === metrics.length
                      ? 'Clean sweep for today.'
                      : `${metrics.length - doneToday} left whenever you’re ready.`}
                </p>
              </div>
            </div>
          </section>

          <Card title="Today’s log" icon="check" accent="var(--mint)">
            {metrics.map((m) => {
              const hs = habitStats.get(m.id)!
              const chips = quickChips(m)
              return (
                <div key={m.id} class="habit-ctrl">
                  <div class="row between tiny faint" style="margin-bottom:-4px">
                    <span>{areas.find((a) => a.id === m.area_id)?.name ?? 'Habit'}</span>
                    <span>{hs.wkSum > 0 ? `${m.kind === 'boolean' ? `${hs.wkSum}/7 days` : fmtValue(m, hs.wkSum)} this week` : '0 this week'}</span>
                  </div>
                  <LogRow m={m} day={t} onTimed={setTimed} />
                  {chips.length > 0 && (
                    <div class="quick-adds" style="margin-top:2px">
                      {chips.map(([delta, lbl]) => (
                        <button
                          key={lbl}
                          type="button"
                          class="chip small"
                          onClick={() => {
                            haptic()
                            setDaily(m, t, hs.cur + delta)
                          }}
                        >
                          {lbl}
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              )
            })}
          </Card>

          <Card
            title="14-day rhythm"
            icon="flame"
            accent="var(--violet)"
            action={<span class="faint small">{fmtShort(days[0]!)} to today · tap any day to edit</span>}
          >
            <div class="hdots-days" aria-hidden="true">
              {days.map((d) => (
                <span key={d}>{fmtWeekday(d).slice(0, 1)}</span>
              ))}
            </div>
            {metrics.map((m) => {
              const { s14: s, c, st, best } = habitStats.get(m.id)!
              const hi = Math.max(m.target ?? 0, ...s.map((v) => v ?? 0), 1)
              const area = areas.find((a) => a.id === m.area_id)
              return (
                <div key={m.id} class="habit-line">
                  <div class="row between wrap" style="gap:6px">
                    <span class="row" style="gap:6px">
                      <i class="dot" style={`background:${area?.color ?? 'var(--violet)'}`} />
                      <b>{m.name}</b>
                    </span>
                    <span class="small faint">
                      {c.hit}/14 ({Math.round(c.pct * 100)}%)
                      {st > 1 ? ` · ${st}d streak` : ''}
                      {best > st && best > 2 ? ` · best ${best}d` : ''}
                    </span>
                  </div>
                  <div class="hdots">
                    {s.map((v, i) => {
                      const d = days[i]!
                      const on = v != null && v > 0
                      const alpha = on ? (m.kind === 'boolean' ? 1 : 0.45 + 0.55 * Math.min(1, v / hi)) : undefined
                      return (
                        <a
                          key={d}
                          href={`#/log/${d}`}
                          class={on ? 'on' : ''}
                          style={`${on ? `opacity:${alpha!.toFixed(2)};` : ''}${i === s.length - 1 ? 'outline:1.5px solid var(--text)' : ''}`}
                          aria-label={`${m.name} ${fmtShort(d)}: ${on ? fmtValue(m, v) : 'not logged'}`}
                          title={`${fmtShort(d)}: ${on ? fmtValue(m, v) : 'not logged'}`}
                        />
                      )
                    })}
                  </div>
                  {c.lastTwoMissed && c.hit > 0 && (
                    <div class="small" style="color:var(--peach)">
                      Missed yesterday. A tiny version today keeps the streak alive.
                    </div>
                  )}
                </div>
              )
            })}
          </Card>

          <p class="faint small" style="margin:0 4px 14px">
            Habits that never earn their place can come off. <a class="link" href="#/settings">Turn one off</a> and its history stays.
          </p>
        </>
      )}
      <TimedLogSheet m={timed} day={t} onClose={() => setTimed(null)} />
    </>
  )
}

