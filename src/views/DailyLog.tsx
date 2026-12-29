import { useEffect, useState } from 'preact/hooks'
import { useStore, toast } from '../lib/store'
import { useRows } from '../lib/rows'
import { setDaily, dayEntries, addTimedLog, remove, ensureMetric } from '../lib/db'
import { dayKey, addDays, fromKey, fmtDay, today, fmtTime } from '../lib/dates'
import { dailySeries, fmtValue, LOG_GROUPS, groupOf } from '../lib/metrics'
import { CORE_KEYS, CONTEXT_DEF, CONTEXT_TAGS, TEMPO_DEF, TEMPO_LABELS, belongsElsewhere, fromStep5, isSyncedMetric, joinTags, parseTags, tempoLabel, toStep5, toggleTag } from '../lib/daily'
import { ringVals, sleepRegularity } from '../lib/insights'
import type { Metric } from '../lib/types'
import { Icon } from '../ui/icons'
import { Sheet, ScalePicker, SpectrumScale, StepBlocks, TagToggles, TempoPicker, Stepper, PageHead, haptic } from '../ui/kit'
import type { RingDay, RingVals } from './Ring'

const stepFor = (m: Metric) => (m.unit === 'h' ? 0.5 : m.kind === 'duration' ? (m.key === 'meditation' ? 5 : 15) : 1)
const scaleLabels: Record<string, [string, string, 'warm' | 'cool' | 'rev']> = {
  mood: ['Low', 'Great', 'warm'],
  energy: ['Drained', 'Charged', 'cool'],
  anxiety: ['Calm', 'Very anxious', 'rev'],
}

/** Scale control for a known tracker key, sharing the Daily Log's tactile controls (stored values stay 1–10). */
function ScaleFor({ m, v, day }: { m: Metric; v: number | null; day: string }) {
  if (m.key === 'mood') return <SpectrumScale value={v == null ? null : Math.round(v)} onChange={(n) => setDaily(m, day, n)} />
  if (m.key === 'tempo') return <TempoPicker labels={TEMPO_LABELS} value={v == null ? null : Math.round(v)} onChange={(n) => setDaily(m, day, n)} />
  if (m.key === 'anxiety' || m.key === 'energy' || m.key === 'focus') {
    const hue = m.key === 'anxiety' ? 'tension' : m.key
    const [lo, hi] = m.key === 'anxiety' ? ['Loose', 'Tight'] : m.key === 'energy' ? ['Low', 'Full'] : ['Scattered', 'Locked in']
    return <StepBlocks label={m.name} hue={hue} low={lo} high={hi} value={toStep5(v)} onChange={(s) => setDaily(m, day, s == null ? null : fromStep5(s))} />
  }
  const [lo, hi, tone] = scaleLabels[m.key] ?? ['Low', 'High', 'warm']
  return <ScalePicker value={v == null ? null : Math.round(v)} onChange={(n) => setDaily(m, day, v != null && Math.round(v) === n ? null : n)} low={lo} high={hi} tone={tone} />
}

/** One row per tracker: set the day's total. The clock adds a timed entry if the time matters. */
export function LogRow({ m, day, onTimed }: { m: Metric; day: string; onTimed: (m: Metric) => void }) {
  const logs = useStore((s) => s.logs)
  const v = dailySeries(m, logs, [day])[0]
  const { timed } = dayEntries(m.id, day)
  const c = LOG_GROUPS.find((g) => g.key === groupOf(m))!.color
  const sub = [m.target ? `goal ${fmtValue(m, m.target)}` : '', timed.length ? `${timed.length} timed` : ''].filter(Boolean).join(' · ')
  const clock = (
    <button type="button" class="l-time" aria-label={`Add ${m.name} at a time`} onClick={() => onTimed(m)}>
      <Icon name="clock" size={17} />
    </button>
  )

  if (m.kind === 'scale') {
    const shown = m.key === 'tempo' ? tempoLabel(v) : v == null ? null : Math.round(v * 10) / 10
    return (
      <div class="log-row full" style={`--c:${c}`}>
        <div class="row between">
          <div class="l-name">{m.name}</div>
          <div class="row" style="gap:4px">
            <span class={`l-val ${shown == null ? 'none' : ''}`}>{shown ?? '–'}</span>
            {clock}
          </div>
        </div>
        <ScaleFor m={m} v={v} day={day} />
      </div>
    )
  }
  let ctrl
  if (m.kind === 'boolean') {
    ctrl = (
      <button
        type="button"
        class={`tog ${v ? 'on' : ''}`}
        aria-pressed={!!v}
        aria-label={m.name}
        onClick={() => {
          haptic()
          setDaily(m, day, v ? null : 1)
        }}
      >
        <Icon name="check" size={20} stroke={2.6} />
      </button>
    )
  } else if ((m.kind === 'count' && m.role !== 'health') || (m.kind === 'duration' && m.unit !== 'h')) {
    ctrl = (
      <>
        <span class={`l-val ${v == null ? 'none' : ''}`}>{v == null ? '–' : fmtValue(m, v)}</span>
        <Stepper label={m.name} value={v} step={stepFor(m)} onChange={(n) => setDaily(m, day, n)} />
      </>
    )
  } else if (m.kind === 'text') {
    ctrl = (
      <input
        class="input num-in"
        style="width:150px !important;text-align:left"
        key={day}
        defaultValue={dayEntries(m.id, day).daily?.value_text ?? ''}
        onChange={(e) => setDaily(m, day, null, (e.target as HTMLInputElement).value || null)}
      />
    )
  } else {
    ctrl = (
      <>
        <input
          class="input num-in"
          type="number"
          inputMode="decimal"
          placeholder="–"
          key={`${day}:${timed.length}`}
          defaultValue={v == null ? '' : String(Math.round(v * 100) / 100)}
          onInput={(e) => {
            const s = (e.target as HTMLInputElement).value
            setDaily(m, day, s === '' ? null : Number(s))
          }}
        />
        {m.unit && <span class="faint small">{m.unit}</span>}
      </>
    )
  }
  return (
    <div class="log-row" style={`--c:${c}`}>
      <div style="min-width:0">
        <div class="l-name">{m.name}</div>
        {sub && <div class="l-sub">{sub}</div>}
      </div>
      <div class="ctrl">
        {ctrl}
        {clock}
      </div>
    </div>
  )
}

export function TimedLogSheet({ m, day, onClose }: { m: Metric | null; day: string; onClose: () => void }) {
  const logs = useStore((s) => s.logs)
  const [val, setVal] = useState('')
  const [time, setTime] = useState('')
  const [note, setNote] = useState('')
  useEffect(() => {
    if (!m) return
    const d = new Date()
    setTime(`${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`)
    setVal(m.kind === 'boolean' || m.kind === 'count' ? '1' : '')
    setNote('')
  }, [m?.id])
  if (!m) return <Sheet open={false} onClose={onClose}>{null}</Sheet>
  const timed = logs.filter((l) => l.metric_id === m.id && l.source !== 'daily' && dayKey(new Date(l.occurred_at)) === day)
  async function save() {
    const [h, mi] = time.split(':').map(Number)
    const at = fromKey(day)
    at.setHours(h || 0, mi || 0, 0, 0)
    const n = m!.kind === 'text' ? null : Number(val)
    if (m!.kind !== 'text' && !isFinite(n!)) return
    try {
      await addTimedLog(m!.id, n, m!.kind === 'text' ? val : null, note || null, at.toISOString())
      toast(`${m!.name} logged at ${fmtTime(at.toISOString())}`)
      onClose()
    } catch {
      /* toast shown */
    }
  }
  return (
    <Sheet open={!!m} onClose={onClose} title={`${m.name} at a time`}>
      <div class="row">
        <label class="field grow">
          <span>{m.unit ? `Amount (${m.unit})` : 'Amount'}</span>
          {m.kind === 'scale' ? (
            <ScalePicker value={val ? Number(val) : null} onChange={(n) => setVal(String(n))} />
          ) : (
            <input class="input" type={m.kind === 'text' ? 'text' : 'number'} inputMode="decimal" value={val} onInput={(e) => setVal((e.target as HTMLInputElement).value)} />
          )}
        </label>
        {m.kind !== 'scale' && (
          <label class="field" style="width:140px">
            <span>Time</span>
            <input class="input" type="time" value={time} onInput={(e) => setTime((e.target as HTMLInputElement).value)} />
          </label>
        )}
      </div>
      {m.kind === 'scale' && (
        <label class="field">
          <span>Time</span>
          <input class="input" type="time" value={time} onInput={(e) => setTime((e.target as HTMLInputElement).value)} />
        </label>
      )}
      <label class="field">
        <span>Note (optional)</span>
        <input class="input" value={note} onInput={(e) => setNote((e.target as HTMLInputElement).value)} />
      </label>
      <button type="button" class="btn primary block" onClick={save}>
        Add
      </button>
      {timed.length > 0 && (
        <div style="margin-top:16px">
          <div class="group-h">Timed entries {fmtDay(day).toLowerCase()}</div>
          {timed
            .sort((a, b) => a.occurred_at.localeCompare(b.occurred_at))
            .map((l) => (
              <div class="row between" style="padding:8px 2px;border-bottom:1px solid var(--line)">
                <span>
                  {fmtTime(l.occurred_at)} · {l.value_text ?? fmtValue(m, l.value_num)}
                  {l.note ? <span class="faint"> · {l.note}</span> : null}
                </span>
                <button type="button" class="faint" aria-label="Remove" onClick={() => remove('logs', l.id)}>
                  <Icon name="x" size={16} />
                </button>
              </div>
            ))}
        </div>
      )}
    </Sheet>
  )
}

export const isSynced = isSyncedMetric

const VITALS: [keyof RingVals, string, (v: number) => string][] = [
  ['sleep_hours', 'Sleep', (v) => `${Math.floor(v)}h ${Math.round((v % 1) * 60)}m`],
  ['sleep_score', 'Sleep score', (v) => String(Math.round(v))],
  ['recovery_index', 'Recovery', (v) => String(Math.round(v))],
  ['hrv', 'HRV', (v) => `${Math.round(v)} ms`],
  ['resting_hr', 'Resting HR', (v) => `${Math.round(v)} bpm`],
  ['steps', 'Steps', (v) => Math.round(v).toLocaleString()],
]

/** Ring-synced vitals fill themselves in; a quiet toggle allows a manual fix. */
function Vitals({ day, ringDays, onTimed }: { day: string; ringDays: RingDay[]; onTimed: (m: Metric) => void }) {
  const metrics = useStore((s) => s.metrics)
  const logs = useStore((s) => s.logs)
  const [edit, setEdit] = useState(false)
  const rv = ringVals(ringDays.find((r) => r.day === day))
  const fromLog = (k: string) => {
    const m = metrics.find((x) => x.key === k)
    return m ? dailySeries(m, logs, [day])[0] : null
  }
  const shown = VITALS.map(([k, label, fmt]) => {
    const raw = rv[k] ?? fromLog(k)
    const v = typeof raw === 'number' && Number.isFinite(raw) ? raw : null
    return { k, label, text: v == null ? null : fmt(v) }
  }).filter((x) => x.text != null || x.k === 'sleep_hours')
  const rhythm = sleepRegularity(ringDays, day)
  const synced = metrics.filter((m) => m.active && isSyncedMetric(m))
  if (!shown.some((x) => x.text != null) && !rhythm && !synced.length) return null
  return (
    <section class="card dl-card">
      <div class="dl-q">
        <h3>From the ring</h3>
        {rhythm && (
          <span class="rhythm-pill" style={`--rc:${rhythm.color}`} title={`Sleep length varied about ${rhythm.spread}h over ${rhythm.nights} nights`}>
            <i aria-hidden="true" />
            Sleep rhythm · {rhythm.label}
          </span>
        )}
      </div>
      <div class="vitals">
        {shown.map((x) => (
          <div class="vital">
            <b class={x.text == null ? 'none' : ''}>{x.text ?? '–'}</b>
            <span>{x.label}</span>
          </div>
        ))}
      </div>
      {synced.length > 0 && (
        <div class="row tiny faint" style="margin-top:8px;justify-content:flex-end">
          <button type="button" class="faint tiny" onClick={() => setEdit(!edit)}>
            {edit ? 'Done' : 'Fix a number'}
          </button>
        </div>
      )}
      {edit && synced.map((m) => <LogRow m={m} day={day} onTimed={onTimed} />)}
    </section>
  )
}

/** A single soft line when the day's signals point somewhere worth noticing. Never clinical, never a score. */
function steadyingNote(tempo: number | null, mood: number | null, tension: number | null, lastSleep: number | null, tags: string[]): string | null {
  if (tempo != null && tempo >= 4 && ((lastSleep != null && lastSleep < 6.5) || tags.includes('Late caffeine') || tags.includes('Late screen'))) {
    return 'A quick day on a short night. An unhurried wind-down tonight helps tomorrow stay even.'
  }
  if (tempo === 5 && tension != null && tension >= 8) return 'Lots of speed and tension today. Something slow and familiar this evening can bring it down a notch.'
  if (tempo != null && tempo <= 2 && mood != null && mood <= 4) return 'A slow, heavy day. Daylight, a short walk, or one small finished thing all count.'
  if (tags.includes('Stretched thin') && tags.includes('Creative spark')) return 'Big spark, thin reserves. Writing the idea down and picking it up tomorrow keeps both.'
  return null
}

export function LogGroups({ day, only, compact }: { day: string; only?: string[]; compact?: boolean }) {
  const metrics = useStore((s) => s.metrics.filter((m) => m.active && m.role !== 'vice').sort((a, b) => a.sort - b.sort))
  const [timed, setTimed] = useState<Metric | null>(null)
  const groups = LOG_GROUPS.filter((g) => !only || only.includes(g.key))
  return (
    <>
      {groups.map((g) => {
        const ms = metrics.filter((m) => groupOf(m) === g.key && !isSyncedMetric(m))
        if (!ms.length) return null
        return (
          <div class="log-group">
            {!compact && <div class="group-h row" style={`color:${g.color}`}>{g.label}</div>}
            {ms.map((m) => (
              <LogRow m={m} day={day} onTimed={setTimed} />
            ))}
          </div>
        )
      })}
      <TimedLogSheet m={timed} day={day} onClose={() => setTimed(null)} />
    </>
  )
}

export function DailyLog({ day }: { day: string }) {
  const metrics = useStore((s) => s.metrics)
  const logs = useStore((s) => s.logs)
  const ringDays = useRows<RingDay>('ring_days') ?? []
  const [timed, setTimed] = useState<Metric | null>(null)
  const isToday = day === today()
  const go = (n: number) => {
    location.hash = `#/log/${dayKey(addDays(fromKey(day), n))}`
  }
  const byKey = (k: string) => metrics.find((m) => m.key === k)
  const shownKey = (k: string) => byKey(k)?.active !== false
  const val = (k: string) => {
    const m = byKey(k)
    return m ? dailySeries(m, logs, [day])[0] : null
  }

  const mood = byKey('mood')
  const tension = byKey('anxiety')
  const energy = byKey('energy')
  const focus = byKey('focus')
  const tempoM = byKey('tempo')
  const ctxM = byKey('context')
  const tags = ctxM ? parseTags(dayEntries(ctxM.id, day).daily?.value_text) : []

  async function setTempo(step: number | null) {
    try {
      const m = tempoM ?? (await ensureMetric({ ...TEMPO_DEF }))
      setDaily(m, day, step)
    } catch {
      /* toast shown */
    }
  }
  async function flipTag(tag: string) {
    try {
      const m = ctxM ?? (await ensureMetric({ ...CONTEXT_DEF }))
      const cur = parseTags(dayEntries(m.id, day).daily?.value_text)
      setDaily(m, day, null, joinTags(toggleTag(cur, tag)))
    } catch {
      /* toast shown */
    }
  }

  const coreVals = [mood && val('mood'), val('tempo'), tension && val('anxiety'), energy && val('energy'), focus && val('focus')]
  const noted = coreVals.filter((v) => v != null).length + (tags.length ? 1 : 0)
  const lastSleepRaw = ringVals(ringDays.find((r) => r.day === day)).sleep_hours ?? val('sleep_hours')
  const lastSleep = typeof lastSleepRaw === 'number' && Number.isFinite(lastSleepRaw) ? lastSleepRaw : null
  const note = steadyingNote(val('tempo'), val('mood'), val('anxiety'), lastSleep, tags)
  const extras = metrics.filter((m) => m.active && !belongsElsewhere(m) && !CORE_KEYS.has(m.key)).sort((a, b) => a.sort - b.sort)
  const tempoV = val('tempo')

  return (
    <>
      <PageHead title="Daily log" icon="sliders" color="var(--pink)" />
      <div class="daybar">
        <button type="button" class="icon-btn" aria-label="Previous day" onClick={() => go(-1)}>
          <Icon name="back" size={20} />
        </button>
        <div class="d-label">
          <b>{fmtDay(day)}</b>
          <span class="faint small">
            {fromKey(day).toLocaleDateString([], { month: 'long', day: 'numeric' })}
            {noted > 0 ? ` · ${noted} noted` : ''}
          </span>
        </div>
        <button type="button" class="icon-btn" aria-label="Next day" disabled={isToday} style={isToday ? 'opacity:.3' : ''} onClick={() => go(1)}>
          <Icon name="chev" size={20} />
        </button>
      </div>

      <div class="grid-2">
        <div>
          <section class="card dl-card">
            {mood && shownKey('mood') && (
              <div class="dl-sec">
                <div class="dl-q">
                  <h3>Mood</h3>
                  <span class="dl-v">{val('mood') == null ? '' : `${Math.round(val('mood')!)} / 10`}</span>
                </div>
                <SpectrumScale value={val('mood') == null ? null : Math.round(val('mood')!)} onChange={(n) => setDaily(mood, day, n)} />
              </div>
            )}
            {shownKey('tempo') && (
              <div class="dl-sec">
                <div class="dl-q">
                  <h3>Pace</h3>
                  <span class="dl-v">{tempoLabel(tempoV) ?? ''}</span>
                </div>
                <TempoPicker label="Pace" labels={TEMPO_LABELS} value={tempoV == null ? null : Math.round(tempoV)} onChange={setTempo} />
              </div>
            )}
            {tension && shownKey('anxiety') && (
              <div class="dl-sec">
                <div class="dl-q">
                  <h3>Tension</h3>
                </div>
                <StepBlocks label="Tension" hue="tension" low="Loose" high="Tight" value={toStep5(val('anxiety'))} onChange={(s) => setDaily(tension, day, s == null ? null : fromStep5(s))} />
              </div>
            )}
            {(energy || focus) && (
              <div class="dl-sec dl-quick">
                {energy && shownKey('energy') && (
                  <div>
                    <div class="dl-q"><h3>Energy</h3></div>
                    <StepBlocks compact label="Energy" hue="energy" low="Low" high="Full" value={toStep5(val('energy'))} onChange={(s) => setDaily(energy, day, s == null ? null : fromStep5(s))} />
                  </div>
                )}
                {focus && shownKey('focus') && (
                  <div>
                    <div class="dl-q"><h3>Focus</h3></div>
                    <StepBlocks compact label="Focus" hue="focus" low="Scattered" high="Locked in" value={toStep5(val('focus'))} onChange={(s) => setDaily(focus, day, s == null ? null : fromStep5(s))} />
                  </div>
                )}
              </div>
            )}
          </section>

          {shownKey('context') && (
            <section class="card dl-card">
              <div class="dl-q">
                <h3>Today had</h3>
                <span class="dl-v">optional</span>
              </div>
              <TagToggles tags={CONTEXT_TAGS} selected={tags} onToggle={flipTag} />
            </section>
          )}

          {note && (
            <div class="card soft flat small" style="padding:12px 14px">
              {note}
            </div>
          )}
        </div>

        <div>
          <Vitals day={day} ringDays={ringDays} onTimed={setTimed} />

          {extras.length > 0 && (
            <details class="card dl-card dl-more">
              <summary>
                <span>Other trackers</span>
                <Icon name="chev" size={18} />
              </summary>
              {extras.map((m) => (
                <LogRow m={m} day={day} onTimed={setTimed} />
              ))}
            </details>
          )}

          <nav class="dl-links" aria-label="Related rooms">
            <a class="chip" href="#/habits"><Icon name="flame" size={14} /> Habits</a>
            <a class="chip" href="#/reading"><Icon name="books" size={14} /> Reading</a>
            <a class="chip" href="#/journal"><Icon name="book" size={14} /> Journal</a>
            <a class="chip" href="#/review/patterns"><Icon name="chart" size={14} /> Patterns</a>
          </nav>
        </div>
      </div>
      <TimedLogSheet m={timed} day={day} onClose={() => setTimed(null)} />
    </>
  )
}
