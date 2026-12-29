import { useState } from 'preact/hooks'
import { useStore } from '../lib/store'
import { useRows } from '../lib/rows'
import { computeInsights, daySwing, sleepRegularity, ringVals } from '../lib/insights'
import { tempoLabel } from '../lib/daily'
import { breakStats, buildStreaks, consistencyScore, missedYesterdayCue, normalizeHabit, normalizeHabitLog } from '../lib/habits'
import { lastNDays, fmtShort, today } from '../lib/dates'
import { dailySeries } from '../lib/metrics'
import type { Review } from '../lib/types'
import { Icon } from '../ui/icons'
import { PageHead, Card, type Hub } from '../ui/kit'
import { LineChart, BarChart } from '../ui/charts'
import type { RingDay } from './Ring'

const avg = (xs: (number | null)[]) => {
  const v = xs.filter((x): x is number => x != null)
  return v.length ? v.reduce((a, b) => a + b, 0) / v.length : null
}

export function Insights({ hub }: { hub?: Hub }) {
  const metrics = useStore((s) => s.metrics.filter((m) => m.active && m.role !== 'vice'))
  const logs = useStore((s) => s.logs)
  const checkins = useStore((s) => s.checkins)
  const tasks = useStore((s) => s.tasks)
  const events = useStore((s) => s.events)
  const ringDays = useRows<RingDay>('ring_days') ?? []
  const rawHabits = useRows<Record<string, unknown>>('habits') ?? []
  const rawHabitLogs = useRows<Record<string, unknown>>('habit_logs') ?? []
  const habits = rawHabits.map(normalizeHabit).filter((h) => h.status === 'active').sort((a, b) => a.sort - b.sort)
  const habitLogs = rawHabitLogs.map(normalizeHabitLog)
  const [range, setRange] = useState(30)
  const days = lastNDays(range)
  const t = today()
  const k = (key: string) => metrics.find((m) => m.key === key)
  const S = (key: string) => (k(key) ? dailySeries(k(key)!, logs, days) : days.map(() => null))
  const mood = S('mood')
  const anx = S('anxiety')
  const energy = S('energy')
  const focus = S('focus')
  const tempo = S('tempo')
  const sleepLog = S('sleep_hours')
  const ringByDay = new Map(ringDays.map((r) => [r.day, ringVals(r).sleep_hours]))
  const sleep = days.map((d, i) => {
    const v = ringByDay.get(d)
    return typeof v === 'number' && Number.isFinite(v) ? v : sleepLog[i]
  })

  const findings = computeInsights({ metrics, logs, ringDays, days, tasks, events, habits, habitLogs })
  const rhythm = sleepRegularity(ringDays, t, Math.min(range, 14))
  const swing = daySwing(mood)
  const tempoVals = tempo.filter((v): v is number => v != null)
  const steadyShare = tempoVals.length >= 5 ? Math.round((tempoVals.filter((v) => Math.round(v) === 3).length / tempoVals.length) * 100) : null
  const commonTempo = tempoVals.length >= 5 ? tempoLabel([1, 2, 3, 4, 5].reduce((best, n) => (tempoVals.filter((v) => Math.round(v) === n).length > tempoVals.filter((v) => Math.round(v) === best).length ? n : best), 3)) : null
  const sources: [string, boolean][] = [
    ['Daily log', mood.some((v) => v != null) || energy.some((v) => v != null)],
    ['Habits', habitLogs.length > 0],
    ['Ring', ringDays.some((r) => days.includes(r.day))],
    ['Calendar', events.length > 0],
    ['Tasks', tasks.some((t) => t.status === 'done' && !!t.completed_at)],
    ['Context', !!k('context')],
  ]

  const ciDays = new Set(checkins.map((c) => c.day))
  const ciRate = days.filter((d) => ciDays.has(d)).length
  const anyData = mood.some((v) => v != null) || sleep.some((v) => v != null)

  const habitLine = (h: (typeof habits)[number]) => {
    if (h.mode === 'break') {
      const st = breakStats(h, habitLogs, t)
      return (
        <div key={h.id} class="metric-row">
          <div class="row between">
            <span>{h.name}</span>
            <span class="small faint">
              {st.daysSince}d since last · best {st.bestRun}d
            </span>
          </div>
          <div class="progress" style="margin:8px 0 4px">
            <i style={`width:${Math.round(st.milestone.pct * 100)}%`} />
          </div>
        </div>
      )
    }
    const c = consistencyScore(h, habitLogs, days)
    const st = buildStreaks(h, habitLogs, t)
    const cue = missedYesterdayCue(h, habitLogs, t)
    return (
      <div key={h.id} class="metric-row">
        <div class="row between">
          <span>{h.name}</span>
          <span class="small faint">
            {c.pct}%{st.current > 1 ? ` · ${st.current}d streak` : ''}
          </span>
        </div>
        <div class="progress" style="margin:8px 0 4px">
          <i style={`width:${c.pct}%`} />
        </div>
        {cue && <div class="small" style="color:var(--peach)">Missed yesterday. A tiny step today keeps the rhythm going.</div>}
      </div>
    )
  }

  return (
    <>
      <PageHead hub={hub} title="Insights" icon="chart" color="var(--teal)" />
      <div class="row between" style="margin:-4px 2px 12px">
        <span class="muted small">Patterns over time</span>
        <div class="chips" style="flex-wrap:nowrap">
          {[7, 30, 90].map((n) => (
            <button type="button" class={`chip ${range === n ? 'on' : ''}`} style="height:30px" onClick={() => setRange(n)}>
              {n} days
            </button>
          ))}
        </div>
      </div>
      <div class="stat-row four">
        <div class="stat" style="--c:var(--pink)"><div class="s-val">{avg(mood)?.toFixed(1) ?? '–'}</div><div class="s-lbl">avg mood</div></div>
        <div class="stat" style="--c:var(--sky)"><div class="s-val">{avg(sleep)?.toFixed(1) ?? '–'}</div><div class="s-lbl">avg sleep (h)</div></div>
        <div class="stat" style={`--c:${rhythm?.color ?? 'var(--orange)'}`}><div class="s-val" style="font-size:1.05em">{rhythm?.label ?? '–'}</div><div class="s-lbl">sleep rhythm</div></div>
        <div class="stat" style="--c:var(--violet)"><div class="s-val">{swing ? `±${swing.swing.toFixed(1)}` : '–'}</div><div class="s-lbl">day-to-day mood</div></div>
      </div>
      <div class="src-row" aria-label="Sources">
        {sources.map(([l, on]) => (
          <span class={on ? 'on' : ''}>{l}</span>
        ))}
      </div>
      {(steadyShare != null || rhythm) && (
        <div class="card soft flat small" style="padding:12px 14px">
          {steadyShare != null && (
            <span>
              Pace was steady on {steadyShare}% of logged days{commonTempo && commonTempo !== 'Steady' ? `, most often ${commonTempo.toLowerCase()}` : ''}.{' '}
            </span>
          )}
          {rhythm && <span>Sleep length varied about {rhythm.spread}h across {rhythm.nights} nights. </span>}
          {ciRate > 0 && <span>Checked in on {ciRate} of {range} days.</span>}
        </div>
      )}
      {!anyData && (
        <div class="card soft">
          <p class="small">Charts fill in as you log. A week of nightly logs is enough for the first patterns.</p>
        </div>
      )}
      <div class="grid-2">
        <div>
          <Card title="Mood, energy, focus, tension" icon="heart" accent="var(--pink)">
            <LineChart
              days={days}
              min={1}
              max={10}
              series={[
                { label: 'Mood', color: 'var(--chart-4)', values: mood },
                { label: 'Energy', color: 'var(--chart-1)', values: energy },
                { label: 'Focus', color: 'var(--chart-3)', values: focus },
                { label: 'Tension', color: 'var(--chart-2)', values: anx },
              ]}
            />
            <div class="legend">
              <span><i class="dot" style="background:var(--chart-4)" /> Mood</span>
              <span><i class="dot" style="background:var(--chart-1)" /> Energy</span>
              <span><i class="dot" style="background:var(--chart-3)" /> Focus</span>
              <span><i class="dot" style="background:var(--chart-2)" /> Tension</span>
            </div>
          </Card>
          <Card title="Sleep" icon="moon" accent="var(--sky)">
            <BarChart days={days} values={sleep} color="var(--chart-2)" target={k('sleep_hours')?.target ?? 8} />
          </Card>
          <Card title="What goes with what" icon="sparkle" accent="var(--teal)">
            {findings.length ? (
              [...findings].sort((a, b) => b.n - a.n).slice(0, 10).map((f) => (
                <div class="pattern" style={`--c:${f.color}`}>
                  <span class="p-ico">
                    <Icon name={f.icon} size={16} />
                  </span>
                  <div class="grow">
                    <div class="p-h">{f.headline}</div>
                    {f.detail && <div class="p-d">{f.detail}</div>}
                  </div>
                </div>
              ))
            ) : (
              <p class="muted small">Needs about a week of logs before patterns mean anything.</p>
            )}
            <p class="faint tiny" style="margin-top:8px">
              These are patterns in your own data, not proof of cause.
            </p>
          </Card>
        </div>
        <div>
          <Card title="Habits" icon="flame" accent="var(--violet)" action={<a class="link" href="#/habits">Open</a>}>
            {habits.length ? habits.map(habitLine) : <p class="muted small">No habits set up.</p>}
          </Card>
          <Reviews />
        </div>
      </div>
    </>
  )
}

function Reviews() {
  const reviews = useStore((s) => [...s.reviews].sort((a, b) => b.week_start.localeCompare(a.week_start)))
  const [open, setOpen] = useState<string | null>(null)
  if (!reviews.length) {
    return (
      <Card title="Weekly reviews" icon="review" accent="var(--lilac)">
        <p class="muted small">
          Your weekly reviews collect here, so you can see how the weeks add up. <a href="#/review">Do last week’s</a>.
        </p>
      </Card>
    )
  }
  const asc = [...reviews].reverse().slice(-12)
  return (
    <Card title="Weekly reviews" icon="review" accent="var(--lilac)" action={<a class="link" href="#/review">This week’s</a>}>
      {asc.length > 1 && (
        <>
          <BarChart days={asc.map((r) => r.week_start)} values={asc.map((r) => r.rating)} color="var(--chart-1)" target={7} />
          <p class="faint tiny" style="margin:4px 0 10px">
            How each week felt, out of 10.
          </p>
        </>
      )}
      {reviews.slice(0, 12).map((r: Review) => (
        <div class="faq">
          <button type="button" class="row between" onClick={() => setOpen(open === r.id ? null : r.id)}>
            <span>Week of {fmtShort(r.week_start)}</span>
            <span class="faint small">{r.rating ? `${r.rating}/10` : ''}</span>
          </button>
          {open === r.id && (
            <div class="small" style="padding:0 2px 12px;line-height:1.5">
              {r.focus?.length > 0 && <p><b>Focus:</b> {r.focus.join(', ')}</p>}
              {r.wins && <p style="margin-top:4px"><b>Went well:</b> {r.wins}</p>}
              {r.lessons && <p style="margin-top:4px"><b>Change:</b> {r.lessons}</p>}
            </div>
          )}
        </div>
      ))}
    </Card>
  )
}
