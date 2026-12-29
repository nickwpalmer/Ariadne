import { useState } from 'preact/hooks'
import { useStore, areaByKey, setState } from '../lib/store'
import { useRows } from '../lib/rows'
import { setDaily } from '../lib/db'
import { lastNDays, today, fmtShort, dayKey, checkinDay } from '../lib/dates'
import { dailySeries } from '../lib/metrics'
import type { Metric, Task } from '../lib/types'
import { healthHub } from '../lib/hubs'
import { Icon } from '../ui/icons'
import { PageHead, Card, Ring, haptic } from '../ui/kit'
import { LineChart } from '../ui/charts'
import { LogRow, TimedLogSheet } from './DailyLog'
import { RingDashboard, type RingDay } from './Ring'
import { Breathe, type BreathMode } from './Area'
import { AddTask, TaskRow, TaskSheet, openTask } from './Tasks'
import { goalProgress } from './Goals'
import { computeInsights } from '../lib/insights'

const avg = (xs: (number | null)[]) => {
  const v = xs.filter((x): x is number => x != null)
  return v.length ? v.reduce((a, b) => a + b, 0) / v.length : null
}

/**
 * Health, in one place: Body (Ultrahuman Ring, sleep, quick vitals) and Mind (emotional weather, ring links, guided breathing).
 */
export function Health({ tab }: { tab?: string }) {
  const on = tab === 'mind' ? 'mind' : 'body'
  if (on === 'mind') return <MindDashboard />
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
