import { useState } from 'preact/hooks'
import { useRows, registerDemo } from '../lib/rows'
import { syncRing } from '../lib/sync'
import { getState, toast, useStore } from '../lib/store'
import { Icon } from '../ui/icons'
import { lastNDays, addDays, fromKey, dayKey, inDays, fmtShort, relTime, fmtWeekday } from '../lib/dates'
import { LineChart, BarChart } from '../ui/charts'
import { Card, ProgressRing, Sheet } from '../ui/kit'
import { dailySeries } from '../lib/metrics'
import { assessReadiness } from '../lib/readiness'

/**
 * Ultrahuman ring metrics: Apps Script pulls them via sync_ring into Ring_Days + Logs.
 */
export type RingVals = Partial<
  Record<
    | 'sleep_hours'
    | 'sleep_score'
    | 'hrv'
    | 'resting_hr'
    | 'steps'
    | 'deep_h'
    | 'rem_h'
    | 'light_h'
    | 'time_in_bed_h'
    | 'sleep_efficiency'
    | 'recovery_index'
    | 'movement_index'
    | 'vo2_max'
    | 'temp_deviation'
    | 'spo2'
    | 'active_minutes'
    | 'sleep_hr'
    | 'hr_avg',
    number
  >
>
export type RingDay = { id: string; day: string; vals: RingVals; fetched_at: string }

registerDemo('ring_days', () =>
  Array.from({ length: 30 }, (_, i) => {
    const w = Math.sin(i / 2.6)
    const sl = +(7.2 + w * 0.9).toFixed(2)
    return {
      id: `rd${i}`,
      day: inDays(-i),
      fetched_at: new Date(Date.now() - i * 3600e3).toISOString(),
      vals: {
        sleep_hours: sl,
        time_in_bed_h: +(sl + 0.55).toFixed(2),
        sleep_score: 79 + Math.round(w * 9),
        hrv: 124 + Math.round(w * 12),
        resting_hr: 53 - Math.round(w * 3),
        sleep_hr: 61 - Math.round(w * 2),
        hr_avg: 69 + Math.round(w * 4),
        steps: 5200 + Math.round(Math.cos(i) * 1900),
        active_minutes: Math.max(0, 12 + Math.round(Math.cos(i) * 12)),
        recovery_index: 76 + Math.round(w * 12),
        movement_index: 66 + Math.round(Math.cos(i) * 12),
        vo2_max: 53,
        deep_h: +(1.35 + w * 0.2).toFixed(2),
        rem_h: +(1.7 + w * 0.25).toFixed(2),
        light_h: +Math.max(1.8, sl - 3.05).toFixed(2),
        sleep_efficiency: 90 + Math.round(w * 4),
        temp_deviation: Math.round(w * 30) / 100,
        spo2: 96,
      },
    }
  }) as never,
)

export function SyncRing() {
  const [busy, setBusy] = useState(false)
  const go = async () => {
    if (busy) return
    if (getState().demo) {
      toast('Ring synced (demo)')
      return
    }
    setBusy(true)
    try {
      const [st, msg] = await syncRing()
      toast(msg)
      if (st === 'off') location.hash = '#/help/ring'
    } catch (e) {
      toast(`Couldn’t reach the ring sync: ${(e as Error).message}`, 'error')
    } finally {
      setBusy(false)
    }
  }
  return (
    <button type="button" class={`btn ghost sm ${busy ? 'busy' : ''}`} onClick={go} disabled={busy} aria-label="Sync ring now">
      <Icon name="history" size={15} />
      {busy ? 'Syncing…' : 'Sync'}
    </button>
  )
}

const hm = (h?: number | null) => (h == null ? '–' : `${Math.floor(h)}h ${Math.round((h % 1) * 60)}m`)
const n0 = (x?: number | null) => (x == null ? '–' : `${Math.round(x)}`)
const avg = (xs: (number | null | undefined)[]) => {
  const v = xs.filter((x): x is number => x != null && Number.isFinite(x))
  return v.length ? v.reduce((a, b) => a + b, 0) / v.length : null
}

type TrendMode = 'scores' | 'sleep' | 'vitals' | 'activity'

export function RingDashboard() {
  const rows = useRows<RingDay>('ring_days')
  const metrics = useStore((s) => s.metrics)
  const [nightIdx, setNightIdx] = useState(0)
  const [mode, setMode] = useState<TrendMode>('scores')
  const [range, setRange] = useState(30)
  const [big, setBig] = useState(false)

  if (rows === null) return <div class="skeleton" />
  if (!rows.length) {
    return (
      <Card title="Ultrahuman Ring" icon="pulse" accent="var(--mint)" action={<SyncRing />}>
        <p class="muted small">
          Nothing from your ring yet. Open the Ultrahuman app so the ring uploads, then tap Sync. If it keeps coming up empty, <a href="#/help/ring">Help</a> has how to reconnect it.
        </p>
      </Card>
    )
  }

  const byDayMap = new Map<string, RingDay>()
  ;[...rows]
    .sort((a, b) => String(a.fetched_at || '').localeCompare(String(b.fetched_at || '')))
    .forEach((r) => byDayMap.set(r.day, r))
  const sorted = [...byDayMap.values()].sort((a, b) => b.day.localeCompare(a.day))
  const sleepNights = sorted.filter((r) => r.vals.sleep_hours != null || r.vals.recovery_index != null)
  const nights = sleepNights.length ? sleepNights : sorted
  const idx = Math.min(nightIdx, nights.length - 1)
  const latest = nights[idx]!
  const v = latest.vals

  const byDay = new Map(sorted.map((r) => [r.day, r.vals]))
  const baseDays = Array.from({ length: 14 }, (_, k) => dayKey(addDays(fromKey(latest.day), k - 13)))
  const baseOf = (k: keyof RingVals) => avg(baseDays.map((d) => byDay.get(d)?.[k]))
  const baseSleep = baseOf('sleep_hours')
  const baseHrv = baseOf('hrv')
  const baseRhr = baseOf('resting_hr')

  const readiness = assessReadiness(nights.slice(idx))
  const rec = v.recovery_index
  const recColor =
    readiness?.level === 'high'
      ? 'var(--mint)'
      : readiness?.level === 'steady'
        ? 'var(--sky)'
        : readiness?.level === 'low'
          ? 'var(--coral)'
          : rec == null
            ? 'var(--mint)'
            : rec >= 75
              ? 'var(--mint)'
              : rec >= 55
                ? 'var(--gold)'
                : 'var(--coral)'
  const recMsg = readiness?.headline ?? (rec == null ? 'Awaiting recovery score' : 'Based on 14-day baseline')

  const sleepTarget = metrics.find((m) => m.key === 'sleep_hours')?.target ?? 8
  const deep = v.deep_h ?? 0
  const rem = v.rem_h ?? 0
  const light = v.light_h ?? 0
  const awake = v.time_in_bed_h != null && v.sleep_hours != null ? Math.max(0, v.time_in_bed_h - v.sleep_hours) : 0
  const archSum = deep + rem + light + awake

  const stripDays = Array.from({ length: 7 }, (_, i) => dayKey(addDays(fromKey(nights[0]!.day), i - 6)))
  const stripVals = stripDays.map((d) => byDay.get(d)?.sleep_hours ?? null)
  const stripAvg = avg(stripVals)
  const hit7 = stripVals.filter((x) => x != null && x >= 7).length

  const days = lastNDays(range)
  const seriesOf = (k: keyof RingVals) => days.map((d) => byDay.get(d)?.[k] ?? null)
  const todayStepsRow = sorted[0]
  const stepsTodayDiffers = todayStepsRow && todayStepsRow.day !== latest.day && todayStepsRow.vals.steps != null

  const deltaLabel = (cur: number | undefined, base: number | null, unit: string, fmt?: (d: number) => string) => {
    if (cur == null || base == null) return null
    const d = cur - base
    if (Math.abs(d) < 0.05) return `right on 14d avg`
    const s = fmt ? fmt(Math.abs(d)) : `${Math.round(Math.abs(d))}${unit}`
    return `${d > 0 ? '+' : '-'}${s} vs avg`
  }

  return (
    <>
      <section class="card health-hero" style={`--accent:${recColor}`}>
        <div class="row between wrap" style="gap:8px;margin-bottom:12px">
          <div class="row" style="gap:6px">
            <button
              type="button"
              class="icon-btn sm"
              disabled={idx >= nights.length - 1}
              aria-label="Previous night"
              onClick={() => setNightIdx(Math.min(nights.length - 1, idx + 1))}
            >
              <Icon name="back" size={16} />
            </button>
            <div>
              <b>{fmtShort(latest.day)}</b>
              <span class="faint tiny" style="margin-left:6px">
                pulled {relTime(latest.fetched_at)}
              </span>
            </div>
            <button
              type="button"
              class="icon-btn sm"
              disabled={idx <= 0}
              aria-label="Next night"
              onClick={() => setNightIdx(Math.max(0, idx - 1))}
            >
              <Icon name="chev" size={16} />
            </button>
          </div>
          <SyncRing />
        </div>

        <div class="hero-body">
          <div class="hero-ring-col">
            <ProgressRing
              value={rec ?? 0}
              max={100}
              size={94}
              stroke={9}
              color={recColor}
              label="Ultrahuman recovery score"
              valueText={rec != null ? `Recovery ${Math.round(rec)} out of 100` : 'No recovery score'}
            >
              <b style="font-size:24px;line-height:1">{n0(rec)}</b>
              <span class="faint tiny">Recovery</span>
            </ProgressRing>
            <div class="muted small" style="text-align:center;max-width:155px">
              {recMsg}
            </div>
          </div>

          <div class="vital-trio">
            <div class="vtile" style="--c:var(--lilac)">
              <span class="faint tiny">Sleep</span>
              <b>{hm(v.sleep_hours)}</b>
              <span class="tiny faint">
                {deltaLabel(v.sleep_hours, baseSleep, 'h', (d) => `${Math.round(d * 60)}m`) ?? '14d baseline'}
              </span>
            </div>
            <div class="vtile" style="--c:var(--sky)">
              <span class="faint tiny">HRV</span>
              <b>{v.hrv != null ? `${n0(v.hrv)} ms` : '–'}</b>
              <span class="tiny faint">
                {baseHrv != null ? `14d avg ${n0(baseHrv)} ms` : 'Heart variability'}
              </span>
            </div>
            <div class="vtile" style="--c:var(--coral)">
              <span class="faint tiny">Resting HR</span>
              <b>{v.resting_hr != null ? `${n0(v.resting_hr)} bpm` : '–'}</b>
              <span class="tiny faint">
                {baseRhr != null ? `14d avg ${n0(baseRhr)} bpm` : 'Lowest sleep HR'}
              </span>
            </div>
          </div>
        </div>

        {readiness && (
          <div class={`readiness-card ${readiness.level}`} style="margin-top:14px;margin-bottom:0">
            <div class="row between wrap" style="gap:6px">
              <span class="pill" style={`--c:${recColor === 'var(--gold)' ? 'var(--gold-text)' : recColor}`}>{readiness.badge}</span>
              <span class="faint tiny">vs 14-day physiology baseline</span>
            </div>
            <div class="small" style="margin-top:6px;line-height:1.45">{readiness.actionTip}</div>
            {readiness.pills.length > 0 && (
              <div class="readiness-pills">
                {readiness.pills.map((p) => (
                  <div class="rpill">
                    <b style={p.tone !== 'neutral' ? `color:var(--${p.tone})` : undefined}>{p.value}</b>
                    <span>
                      {p.label}
                      {p.delta ? ` · ${p.delta}` : ''}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        {archSum > 0 && (
          <div style="margin-top:16px">
            <div class="row between tiny faint" style="margin-bottom:6px">
              <span>Sleep stages</span>
              <span>
                {[v.sleep_efficiency != null ? `${n0(v.sleep_efficiency)}% efficiency` : null, v.time_in_bed_h != null ? `${hm(v.time_in_bed_h)} in bed` : null]
                  .filter(Boolean)
                  .join(' · ')}
              </span>
            </div>
            <div class="sleep-bar" role="img" aria-label={`Deep ${hm(deep)}, REM ${hm(rem)}, Light ${hm(light)}`}>
              {deep > 0 && <i style={`width:${(deep / archSum) * 100}%;background:var(--chart-1)`} title={`Deep ${hm(deep)}`} />}
              {rem > 0 && <i style={`width:${(rem / archSum) * 100}%;background:var(--chart-2)`} title={`REM ${hm(rem)}`} />}
              {light > 0 && <i style={`width:${(light / archSum) * 100}%;background:var(--chart-5)`} title={`Light ${hm(light)}`} />}
              {awake > 0 && <i style={`width:${(awake / archSum) * 100}%;background:var(--surface-3)`} title={`Awake ${hm(awake)}`} />}
            </div>
            <div class="legend" style="margin-top:7px;gap:12px">
              {deep > 0 && <span><i class="dot" style="background:var(--chart-1)" />Deep {hm(deep)}</span>}
              {rem > 0 && <span><i class="dot" style="background:var(--chart-2)" />REM {hm(rem)}</span>}
              {light > 0 && <span><i class="dot" style="background:var(--chart-5)" />Light {hm(light)}</span>}
            </div>
          </div>
        )}

        <div style="margin-top:16px;padding-top:14px;border-top:1px solid var(--line)">
          <div class="row between tiny faint" style="margin-bottom:8px">
            <span>Last 7 nights · tap a night to inspect</span>
            <span>
              {stripAvg != null ? `avg ${hm(stripAvg)} · ` : ''}
              {hit7}/7 hit 7h+
            </span>
          </div>
          <div class="nights7">
            {stripDays.map((d) => {
              const sl = byDay.get(d)?.sleep_hours
              const foundIdx = nights.findIndex((n) => n.day === d)
              const active = d === latest.day
              const barColor = sl == null ? 'var(--surface-3)' : sl >= 7.5 ? 'var(--mint)' : sl >= 6.5 ? 'var(--sky)' : 'var(--coral)'
              const pct = sl != null ? Math.min(100, Math.max(12, (sl / Math.max(sleepTarget, 9)) * 100)) : 8
              return (
                <button
                  type="button"
                  class={`night-col ${active ? 'on' : ''}`}
                  disabled={foundIdx < 0}
                  aria-label={`${fmtShort(d)}: ${hm(sl)}`}
                  onClick={() => foundIdx >= 0 && setNightIdx(foundIdx)}
                >
                  <span class="night-bar-track">
                    <i style={`height:${pct}%;background:${barColor}`} />
                  </span>
                  <span class="tiny">{fmtWeekday(d).slice(0, 1)}</span>
                </button>
              )
            })}
          </div>
        </div>

        <details class="acc inline" style="margin-top:12px">
          <summary>
            <span>All ring vitals ({fmtShort(latest.day)})</span>
            <span class="faint small" style="margin-left:auto">
              {[v.vo2_max != null ? `VO2 ${n0(v.vo2_max)}` : null, v.spo2 != null ? `SpO2 ${n0(v.spo2)}%` : null].filter(Boolean).join(' · ')}
            </span>
          </summary>
          <div class="acc-body">
            <div class="vital-grid">
              <div><span class="faint tiny">Sleep score</span><b>{n0(v.sleep_score)}</b></div>
              <div><span class="faint tiny">Movement</span><b>{n0(v.movement_index)}</b></div>
              <div><span class="faint tiny">VO2 max</span><b>{n0(v.vo2_max)}</b></div>
              <div><span class="faint tiny">SpO2</span><b>{v.spo2 != null ? `${n0(v.spo2)}%` : '–'}</b></div>
              <div><span class="faint tiny">Skin temp</span><b>{v.temp_deviation != null ? `${v.temp_deviation > 0 ? '+' : ''}${v.temp_deviation.toFixed(1)}°C` : '–'}</b></div>
              <div><span class="faint tiny">Sleep HR</span><b>{v.sleep_hr != null ? `${n0(v.sleep_hr)} bpm` : '–'}</b></div>
              <div><span class="faint tiny">Avg HR</span><b>{v.hr_avg != null ? `${n0(v.hr_avg)} bpm` : '–'}</b></div>
              <div><span class="faint tiny">Steps</span><b>{v.steps != null ? Math.round(v.steps).toLocaleString() : '–'}</b></div>
              <div><span class="faint tiny">Active mins</span><b>{v.active_minutes != null ? `${n0(v.active_minutes)} min` : '–'}</b></div>
            </div>
          </div>
        </details>
      </section>

      <Card
        title="Body trends"
        icon="chart"
        accent="var(--sky)"
        action={
          <button type="button" class="link" onClick={() => setBig(true)}>
            Compare with mood
          </button>
        }
      >
        <div class="row between wrap" style="gap:8px;margin-bottom:12px">
          <div class="chips scroll">
            {([
              ['scores', 'Scores'],
              ['sleep', 'Sleep'],
              ['vitals', 'HRV & RHR'],
              ['activity', 'Steps'],
            ] as const).map(([k, lbl]) => (
              <button type="button" class={`chip small ${mode === k ? 'on' : ''}`} onClick={() => setMode(k)}>
                {lbl}
              </button>
            ))}
          </div>
          <div class="chips">
            {[14, 30, 60].map((d) => (
              <button type="button" class={`chip small ${range === d ? 'on' : ''}`} onClick={() => setRange(d)}>
                {d}d
              </button>
            ))}
          </div>
        </div>

        {mode === 'scores' && (
          <>
            <LineChart
              days={days}
              min={0}
              max={100}
              ariaLabel="Recovery, sleep score, and movement over time"
              series={[
                { label: 'Recovery', color: 'var(--chart-3)', values: seriesOf('recovery_index') },
                { label: 'Sleep score', color: 'var(--chart-2)', values: seriesOf('sleep_score') },
                { label: 'Movement', color: 'var(--chart-7)', values: seriesOf('movement_index') },
              ]}
            />
            <div class="legend">
              <span><i class="dot" style="background:var(--chart-3)" /> Recovery</span>
              <span><i class="dot" style="background:var(--chart-2)" /> Sleep score</span>
              <span><i class="dot" style="background:var(--chart-7)" /> Movement</span>
            </div>
          </>
        )}

        {mode === 'sleep' && (
          <>
            <BarChart
              days={days}
              values={seriesOf('sleep_hours')}
              color="var(--chart-2)"
              target={sleepTarget}
              targetLabel={`${sleepTarget}h goal`}
              formatValue={(x) => hm(x)}
              ariaLabel="Sleep duration over time"
            />
            <p class="faint tiny" style="margin-top:6px">
              {range}-day average: <b>{hm(avg(seriesOf('sleep_hours')))}</b>
            </p>
          </>
        )}

        {mode === 'vitals' && (
          <div style="display:grid;gap:14px">
            <div>
              <div class="row between small" style="margin-bottom:4px">
                <span>HRV (ms)</span>
                <span class="faint">avg {n0(avg(seriesOf('hrv')))} ms</span>
              </div>
              <LineChart
                days={days}
                min="auto"
                formatValue={(x) => `${Math.round(x)} ms`}
                ariaLabel="Heart rate variability trend"
                series={[{ label: 'HRV', color: 'var(--chart-5)', values: seriesOf('hrv') }]}
              />
            </div>
            <div>
              <div class="row between small" style="margin-bottom:4px">
                <span>Resting HR (bpm)</span>
                <span class="faint">avg {n0(avg(seriesOf('resting_hr')))} bpm</span>
              </div>
              <LineChart
                days={days}
                min="auto"
                formatValue={(x) => `${Math.round(x)} bpm`}
                ariaLabel="Resting heart rate trend"
                series={[{ label: 'Resting HR', color: 'var(--chart-6)', values: seriesOf('resting_hr') }]}
              />
            </div>
          </div>
        )}

        {mode === 'activity' && (
          <>
            <BarChart
              days={days}
              values={seriesOf('steps')}
              color="var(--chart-3)"
              target={6000}
              targetLabel="6k"
              formatValue={(x) => `${Math.round(x).toLocaleString()} steps`}
              ariaLabel="Daily steps over time"
            />
            <p class="faint tiny" style="margin-top:6px">
              {range}-day average: <b>{avg(seriesOf('steps')) != null ? `${Math.round(avg(seriesOf('steps'))!).toLocaleString()} steps` : '–'}</b>
              {stepsTodayDiffers ? ` · today so far: ${Math.round(todayStepsRow.vals.steps!).toLocaleString()}` : ''}
            </p>
          </>
        )}
      </Card>

      <RingExplore open={big} onClose={() => setBig(false)} rows={rows} />
    </>
  )
}

export function RingPanel() {
  return <RingDashboard />
}

const LINES: { k: string; label: string; color: string; from: 'ring' | 'log'; unit?: string; on?: boolean }[] = [
  { k: 'recovery_index', label: 'Recovery', color: 'var(--chart-3)', from: 'ring', on: true },
  { k: 'sleep_score', label: 'Sleep score', color: 'var(--chart-1)', from: 'ring' },
  { k: 'sleep_hours', label: 'Sleep', color: 'var(--chart-2)', from: 'ring', unit: 'h' },
  { k: 'hrv', label: 'HRV', color: 'var(--chart-5)', from: 'ring', unit: 'ms' },
  { k: 'resting_hr', label: 'Resting HR', color: 'var(--chart-6)', from: 'ring', unit: 'bpm' },
  { k: 'mood', label: 'Mood', color: 'var(--chart-4)', from: 'log', on: true },
  { k: 'anxiety', label: 'Stress', color: 'var(--chart-8)', from: 'log' },
  { k: 'energy', label: 'Energy', color: 'var(--chart-7)', from: 'log' },
  { k: 'focus', label: 'Focus', color: 'var(--chart-3)', from: 'log' },
]

function RingExplore({ open, onClose, rows }: { open: boolean; onClose: () => void; rows: RingDay[] }) {
  const [n, setN] = useState(30)
  const [on, setOn] = useState(() => new Set(LINES.filter((l) => l.on).map((l) => l.k)))
  const logs = useStore((st) => st.logs)
  const metrics = useStore((st) => st.metrics)
  if (!open) return <Sheet open={false} onClose={onClose}>{null}</Sheet>
  const days = lastNDays(n)
  const byDay = new Map(rows.map((r) => [r.day, r.vals]))
  const raw = (l: (typeof LINES)[number]) => {
    if (l.from === 'ring') return days.map((d) => (byDay.get(d)?.[l.k as keyof RingVals] as number | undefined) ?? null)
    const m = metrics.find((x) => x.key === l.k)
    return m ? dailySeries(m, logs, days) : days.map(() => null)
  }
  const scaled = (vals: (number | null)[]) => {
    const v = vals.filter((x): x is number => x != null)
    if (!v.length) return vals
    const lo = Math.min(...v)
    const hi = Math.max(...v)
    return vals.map((x) => (x == null ? null : hi === lo ? 50 : 8 + ((x - lo) / (hi - lo)) * 84))
  }
  const shown = LINES.filter((l) => on.has(l.k))
  const raws = shown.map(raw)
  const series = shown.map((l, idx) => ({ label: l.label, color: l.color, values: scaled(raws[idx]!) }))
  const toggle = (k: string) => {
    const x = new Set(on)
    if (x.has(k)) x.delete(k)
    else x.add(k)
    setOn(x)
  }
  return (
    <Sheet open={open} onClose={onClose} title="Ring and how you felt" wide>
      <div class="seg" style="margin-bottom:12px">
        {[14, 30, 90].map((d) => (
          <button type="button" class={n === d ? 'on' : ''} onClick={() => setN(d)}>
            {d} days
          </button>
        ))}
      </div>
      <div class="big-chart">
        <LineChart
          days={days}
          min={0}
          max={100}
          series={series}
          rawValues={raws}
          formatValue={(val, si) => {
            const line = shown[si]
            if (!line) return String(val)
            if (line.k === 'sleep_hours') return hm(val)
            return `${Math.round(val * 10) / 10}${line.unit ? ` ${line.unit}` : ''}`
          }}
          hideAxis
        />
      </div>
      <div class="chips" style="margin-top:14px">
        {LINES.map((l) => (
          <button type="button" class={`chip small ${on.has(l.k) ? 'on' : ''}`} style={`--c:${l.color}`} onClick={() => toggle(l.k)}>
            <i class="dot" style={`background:${l.color}`} />
            {l.label}
          </button>
        ))}
      </div>
      <p class="faint tiny" style="margin-top:10px">
        Lines are normalized visually so patterns line up cleanly; tapping any day shows the true values.
      </p>
    </Sheet>
  )
}

