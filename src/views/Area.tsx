import { useEffect, useState } from 'preact/hooks'
import { useStore, areaByKey, metricByKey, toast } from '../lib/store'
import { addTimedLog } from '../lib/db'
import { lastNDays, fmtDay, dayKey, today } from '../lib/dates'
import { dailySeries, fmtValue, consistency } from '../lib/metrics'
import type { Task, Metric } from '../lib/types'
import { PageHead, Card, Ring, Sheet, haptic, type Hub } from '../ui/kit'
import { LineChart, BarChart } from '../ui/charts'
import { TaskRow, TaskSheet, AddTask, openTask } from './Tasks'
import { goalProgress } from './Goals'
import { SchoolPanel } from './School'
import { RingPanel } from './Ring'

const avg = (xs: (number | null)[]) => {
  const v = xs.filter((x): x is number => x != null)
  return v.length ? v.reduce((a, b) => a + b, 0) / v.length : null
}

function MetricMini({ m }: { m: Metric }) {
  const logs = useStore((s) => s.logs)
  const days = lastNDays(30)
  const s = dailySeries(m, logs, days)
  const c = consistency(s.slice(-14))
  const a = avg(s)
  return (
    <div class="metric-row">
      <div class="row between small">
        <span>{m.name}</span>
        <span class="faint">{m.role === 'habit' ? `${c.hit}/14 days` : a != null ? `avg ${fmtValue(m, a)}` : 'nothing logged yet'}</span>
      </div>
      {s.some((x) => x != null) && <BarChart days={days} values={s} color="var(--accent, var(--gold))" target={m.target} />}
    </div>
  )
}

function Education({ tasks }: { tasks: Task[] }) {
  const courses = new Map<string, Task[]>()
  for (const t of tasks) for (const tag of t.tags ?? []) if (/^[A-Z]{2,4}-?\d{3,4}/.test(tag)) courses.set(tag, [...(courses.get(tag) ?? []), t])
  return (
    <>
      {courses.size > 0 && (
        <div class="tiles">
          {[...courses].map(([c, ts]) => {
            const next = ts.filter((t) => t.due_date).sort((a, b) => a.due_date!.localeCompare(b.due_date!))[0]
            return (
              <div class="tile" style="--c:var(--lilac)">
                <div class="t-name">{c}</div>
                <div class="t-sub">
                  {ts.length} open{next ? (next.due_date! < today() ? ' · overdue' : ` · next ${fmtDay(next.due_date!).toLowerCase()}`) : ''}
                </div>
              </div>
            )
          })}
        </div>
      )}
    </>
  )
}

export type BreathMode = 'box' | '478' | 'timer'

/** Guided breathing (Box 4-4-4-4 or 4-7-8 Calm) + optional quiet Meditation Timer with 1-tap metric logging. */
export function Breathe({ open, onClose, initialMode = 'box' }: { open: boolean; onClose: () => void; initialMode?: BreathMode }) {
  const [mode, setMode] = useState<BreathMode>(initialMode)
  const [mins, setMins] = useState(5)
  const [running, setRunning] = useState(false)
  const [t, setT] = useState(0)
  const [logged, setLogged] = useState(false)

  useEffect(() => {
    if (!open) {
      setT(0)
      setRunning(false)
      setLogged(false)
      return
    }
    setMode(initialMode)
    setT(0)
    setLogged(false)
    setRunning(initialMode !== 'timer')
  }, [open, initialMode])

  useEffect(() => {
    if (!open || !running) return
    const id = window.setInterval(() => setT((n) => n + 1), 1000)
    return () => window.clearInterval(id)
  }, [open, running])

  const reset = (nextMode?: BreathMode) => {
    if (nextMode) setMode(nextMode)
    setT(0)
    setLogged(false)
    setRunning(nextMode !== 'timer')
  }

  async function logMeditation(minutes: number) {
    const m = metricByKey('meditation')
    if (!m) {
      toast('Meditation tracker is off in Settings')
      return
    }
    const val = Math.max(1, Math.round(minutes))
    try {
      await addTimedLog(m.id, val, null, mode === 'timer' ? 'Meditation timer' : 'Guided breathing', new Date().toISOString())
      haptic()
      setLogged(true)
      toast(`Logged ${val} min meditation`)
    } catch {
      /* toast shown */
    }
  }

  useEffect(() => {
    if (!open || logged) return
    const finished =
      (mode === 'box' && t >= 64) ||
      (mode === '478' && t >= 76) ||
      (mode === 'timer' && t >= mins * 60)
    if (finished && metricByKey('meditation')) {
      void logMeditation(mode === 'timer' ? mins : 1)
    }
  }, [open, logged, mode, t, mins])

  let circleLabel = ''
  let circleCount = ''
  let circleCls = 'b-circle'
  let hintText = ''
  let done = false

  if (mode === 'box') {
    const phases = ['Breathe in', 'Hold', 'Breathe out', 'Hold'] as const
    done = t >= 64
    const pIdx = Math.floor(t / 4) % 4
    circleCls = `b-circle p${pIdx}${done ? ' still' : ''}`
    circleLabel = done ? 'Nice.' : phases[pIdx]!
    circleCount = done ? '' : String(4 - (t % 4))
    hintText = done ? 'Four rounds done. Notice one thing that feels calmer.' : `Round ${Math.floor(t / 16) + 1} of 4 · In through the nose, out slow.`
  } else if (mode === '478') {
    // 19s per cycle (4s in, 7s hold, 8s out), 4 rounds = 76s
    done = t >= 76
    const pos = t % 19
    let pIdx = 0
    let rem = 4 - pos
    let phase = 'Breathe in'
    if (pos >= 4 && pos < 11) {
      pIdx = 1
      phase = 'Hold'
      rem = 11 - pos
    } else if (pos >= 11) {
      pIdx = 2
      phase = 'Exhale slow'
      rem = 19 - pos
    }
    circleCls = `b-circle p${pIdx}${done ? ' still' : ''}`
    circleLabel = done ? 'Settled.' : phase
    circleCount = done ? '' : String(rem)
    hintText = done ? 'Four rounds complete.' : `Round ${Math.floor(t / 19) + 1} of 4 · 4-7-8 calm exhale.`
  } else {
    const totalSec = mins * 60
    const left = Math.max(0, totalSec - t)
    done = t >= totalSec
    const mm = Math.floor(left / 60)
    const ss = left % 60
    circleLabel = done ? 'Complete' : `${mm}:${String(ss).padStart(2, '0')}`
    circleCount = ''
    hintText = done ? `${mins} minutes done.` : running ? 'Eyes soft, notice your breath.' : 'Pick a duration and tap Start.'
  }

  return (
    <Sheet open={open} onClose={onClose} title="Guided breathing & meditation">
      <div class="chips" style="justify-content:center;margin-bottom:14px">
        <button type="button" class={`chip small ${mode === 'box' ? 'on' : ''}`} style="--c:var(--sky)" onClick={() => reset('box')}>
          Box 4-4-4-4
        </button>
        <button type="button" class={`chip small ${mode === '478' ? 'on' : ''}`} style="--c:var(--lilac)" onClick={() => reset('478')}>
          4-7-8 Calm
        </button>
        <button type="button" class={`chip small ${mode === 'timer' ? 'on' : ''}`} style="--c:var(--mint)" onClick={() => reset('timer')}>
          Meditation timer
        </button>
      </div>

      {mode === 'timer' && !running && t === 0 && (
        <div class="chips" style="justify-content:center;margin-bottom:12px">
          {[3, 5, 10, 15].map((m) => (
            <button type="button" class={`chip small ${mins === m ? 'on' : ''}`} onClick={() => setMins(m)}>
              {m} min
            </button>
          ))}
        </div>
      )}

      <div class="breathe">
        {mode === 'timer' ? (
          <div class={`med-ring ${running && !done ? 'pulse' : ''}`}>
            <span class="med-timer" style="margin:0;color:var(--text)">{circleLabel}</span>
          </div>
        ) : (
          <div class={circleCls}>
            <span>{circleLabel}</span>
            {circleCount && <b>{circleCount}</b>}
          </div>
        )}
        <p class="muted small" style="text-align:center;margin:18px 0 14px">
          {hintText}
        </p>

        <div class="row" style="width:100%;gap:8px">
          {mode === 'timer' && !done && (
            <button type="button" class="btn primary grow" onClick={() => setRunning(!running)}>
              {running ? 'Pause' : t > 0 ? 'Resume' : 'Start'}
            </button>
          )}
          {(done || (mode === 'timer' && t >= 60)) && !logged && (
            <button type="button" class="btn primary grow" onClick={() => logMeditation(mode === 'timer' ? Math.max(1, Math.round(t / 60)) : 1)}>
              Log {mode === 'timer' ? `${Math.max(1, Math.round(t / 60))} min` : '1 min'}
            </button>
          )}
          <button
            type="button"
            class={`btn ${mode !== 'timer' && done ? 'grow' : ''}`}
            onClick={() => {
              if (done) onClose()
              else reset(mode)
            }}
          >
            {done ? 'Done' : 'Reset'}
          </button>
        </div>
      </div>
    </Sheet>
  )
}

function Mental() {
  const { metrics, logs, checkins, journal } = useStore((s) => s)
  const days = lastNDays(30)
  const k = (key: string) => metrics.find((m) => m.key === key)
  const mood = k('mood') ? dailySeries(k('mood')!, logs, days) : []
  const anx = k('anxiety') ? dailySeries(k('anxiety')!, logs, days) : []
  const med = k('meditation') ? dailySeries(k('meditation')!, logs, days) : []
  const since = days[0]
  const jN = journal.filter((j) => dayKey(new Date(j.occurred_at)) >= since).length
  const ciN = checkins.filter((c) => c.day >= since).length
  const [breathe, setBreathe] = useState(false)
  const sl = k('sleep_hours') ? dailySeries(k('sleep_hours')!, logs, days) : []
  const goodSleep = avg(mood.filter((_, i) => (sl[i] ?? 0) >= 7))
  const shortSleep = avg(mood.filter((v, i) => v != null && sl[i] != null && sl[i]! < 7))
  const sleepNote =
    goodSleep != null && shortSleep != null && mood.filter((v) => v != null).length >= 10 && Math.abs(goodSleep - shortSleep) >= 0.5
      ? `After 7+ hours of sleep your mood averaged ${goodSleep.toFixed(1)}, vs ${shortSleep.toFixed(1)} after shorter nights.`
      : null
  const withMed = avg(mood.filter((_, i) => (med[i] ?? 0) > 0))
  const without = avg(mood.filter((v, i) => v != null && !((med[i] ?? 0) > 0)))
  return (
    <>
      <div class="stat-row">
        <div class="stat" style="--c:var(--pink)"><div class="s-val">{avg(mood)?.toFixed(1) ?? '–'}</div><div class="s-lbl">avg mood, 30d</div></div>
        <div class="stat" style="--c:var(--mint)"><div class="s-val">{jN}</div><div class="s-lbl">journal entries</div></div>
        <div class="stat" style="--c:var(--orange)"><div class="s-val">{ciN}</div><div class="s-lbl">check-ins</div></div>
      </div>
      <Card title="Mood and anxiety" icon="heart" accent="var(--pink)">
        <LineChart
          days={days}
          min={1}
          max={10}
          series={[
            { label: 'Mood', color: 'var(--pink)', values: mood },
            { label: 'Anxiety', color: 'var(--sky)', values: anx },
          ]}
        />
        <div class="legend">
          <span><i class="dot" style="background:var(--pink)" /> Mood</span>
          <span><i class="dot" style="background:var(--sky)" /> Anxiety</span>
        </div>
        {withMed != null && without != null && Math.abs(withMed - without) >= 0.3 && mood.filter((v) => v != null).length >= 10 && (
          <p class="small" style="margin-top:10px">
            On days you meditated, mood averaged <b>{withMed.toFixed(1)}</b> vs <b>{without.toFixed(1)}</b> on days you didn’t.
          </p>
        )}
      </Card>
      <div class="tiles three">
        <button type="button" class="tile" style="--c:var(--sky)" onClick={() => setBreathe(true)}>
          <div class="t-name">Breathe & meditate</div>
          <div class="t-sub">Guided or timer</div>
        </button>
        <a class="tile" href="#/journal" style="--c:var(--mint)">
          <div class="t-name">Write</div>
          <div class="t-sub">Get it out of your head</div>
        </a>
        <a class="tile" href="#/checkin/night" style="--c:var(--violet)">
          <div class="t-name">Night check-in</div>
          <div class="t-sub">Wind down</div>
        </a>
      </div>
      {sleepNote && <p class="small muted" style="margin:-4px 0 14px">{sleepNote}</p>}
      <p class="faint tiny" style="margin-bottom:14px">
        If it ever gets to be too much, you can call or text 988 any time.
      </p>
      <Breathe open={breathe} onClose={() => setBreathe(false)} />
    </>
  )
}

export function AreaView({ areaKey, hub }: { areaKey: string; hub?: Hub }) {
  const a = useStore(() => areaByKey(areaKey))
  const tasks = useStore((s) => s.tasks)
  const goals = useStore((s) => s.goals)
  const metrics = useStore((s) => s.metrics)
  const [edit, setEdit] = useState<Task | null>(null)
  if (!a) return <p class="empty">That area doesn’t exist.</p>
  const open = tasks.filter((t) => openTask(t) && t.area_id === a.id)
  const gs = goals.filter((g) => g.area_id === a.id && g.status === 'active')
  const ms = metrics.filter(
    (m) =>
      m.active &&
      m.role !== 'vice' &&
      m.area_id === a.id &&
      !(a.key === 'mental' && ['mood', 'anxiety'].includes(m.key)) &&
      !(hub && m.role === 'habit') &&
      !(hub && ['sleep_score', 'hrv', 'resting_hr'].includes(m.key)),
  )
  const doneWeek = tasks.filter((t) => t.area_id === a.id && t.status === 'done' && t.completed_at && Date.now() - new Date(t.completed_at).getTime() < 7 * 864e5).length
  return (
    <div style={`--accent:${a.color}`}>
      <PageHead
        hub={hub}
        title={a.name}
        back="#/more"
        sub={`${open.length} open · ${doneWeek} done this week`}
        icon={a.key === 'education' ? 'school' : a.key === 'mental' ? 'brain' : 'layers'}
        color={a.color ?? undefined}
      />
      {a.key === 'mental' && <Mental />}
      {a.key === 'education' && <SchoolPanel />}
      {a.key === 'health' && <RingPanel />}
      <div class="grid-2">
        <div>
          {a.key === 'education' && <Education tasks={open} />}
          <Card title="Tasks" icon="tasks" accent={a.color ?? undefined}>
            <AddTask defaults={{ area_id: a.id }} placeholder={`Add to ${a.name.toLowerCase()}…`} />
            {open.length ? open.sort((x, y) => (x.due_date ?? '9').localeCompare(y.due_date ?? '9')).map((t) => <TaskRow t={t} onOpen={setEdit} />) : <p class="empty" style="padding:8px">Nothing open here.</p>}
          </Card>
        </div>
        <div>
          <Card title="Goals" icon="target" accent="var(--gold)" action={<a class="link" href="#/goals">All</a>}>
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
                No goals for {a.name.toLowerCase()} yet. <a href="#/goals">Add one</a>.
              </p>
            )}
          </Card>
          {ms.length > 0 && <Card title="Trackers" icon="sliders">{ms.map((m) => <MetricMini m={m} />)}</Card>}
        </div>
      </div>
      <TaskSheet task={edit} onClose={() => setEdit(null)} />
    </div>
  )
}
