import { useMemo, useState } from 'preact/hooks'
import { useStore, toast } from '../lib/store'
import { useRows, addRow, patchRow, dropRow, registerDemo } from '../lib/rows'
import {
  DEFAULT_MILESTONES,
  TRIGGER_TAGS,
  WEEKDAY_SHORT,
  breakStats,
  buildStreaks,
  cadenceLabel,
  consistencyScore,
  demoHabitLogs,
  demoHabits,
  isScheduledDay,
  logsByDayMap,
  missedYesterdayCue,
  normalizeHabit,
  normalizeHabitLog,
  parseNumList,
  summarizeHabits,
  type Habit,
  type HabitCadence,
  type HabitLogStatus,
  type HabitMode,
  type HabitStatus,
} from '../lib/habits'
import { fmtShort, fmtWeekday, lastNDays, today } from '../lib/dates'
import { emitThreadShimmer } from '../thread/store'
import { Icon } from '../ui/icons'
import { Card, PageHead, ProgressRing, Sheet, haptic } from '../ui/kit'

registerDemo('habits', () => demoHabits() as unknown as ({ id: string } & Record<string, unknown>)[])
registerDemo('habit_logs', () => demoHabitLogs() as unknown as ({ id: string } & Record<string, unknown>)[])

type HabitDraft = {
  id?: string
  name: string
  mode: HabitMode
  area_id: string
  cadence: HabitCadence
  target_per_week: number
  days_of_week: number[]
  tiny_version: string
  milestones_text: string
  notes: string
  status: HabitStatus
}

const emptyDraft = (mode: HabitMode = 'build'): HabitDraft => ({
  name: '',
  mode,
  area_id: '',
  cadence: 'daily',
  target_per_week: 3,
  days_of_week: [1, 3, 5],
  tiny_version: '',
  milestones_text: DEFAULT_MILESTONES.join(', '),
  notes: '',
  status: 'active',
})

function draftFromHabit(h: Habit): HabitDraft {
  return {
    id: h.id,
    name: h.name,
    mode: h.mode,
    area_id: h.area_id ?? '',
    cadence: h.cadence,
    target_per_week: h.target_per_week ?? 3,
    days_of_week: [...h.days_of_week],
    tiny_version: h.tiny_version ?? '',
    milestones_text: (h.milestones.length ? h.milestones : [...DEFAULT_MILESTONES]).join(', '),
    notes: h.notes ?? '',
    status: h.status,
  }
}

export function Habits() {
  const rawHabits = useRows<Record<string, unknown>>('habits')
  const rawLogs = useRows<Record<string, unknown>>('habit_logs')
  const areas = useStore((s) => s.areas.filter((a) => !a.archived))

  const [editOpen, setEditOpen] = useState(false)
  const [draft, setDraft] = useState<HabitDraft>(() => emptyDraft('build'))
  const [slipTarget, setSlipTarget] = useState<Habit | null>(null)
  const [slipTag, setSlipTag] = useState<string | null>(null)
  const [slipNote, setSlipNote] = useState('')
  const [slipDay, setSlipDay] = useState(() => today())
  const [confirmRemove, setConfirmRemove] = useState(false)

  const t = today()
  const days14 = useMemo(() => lastNDays(14), [t])
  const days30 = useMemo(() => lastNDays(30), [t])

  const habits = useMemo(
    () => (rawHabits ?? []).map(normalizeHabit).sort((a, b) => a.sort - b.sort || a.name.localeCompare(b.name)),
    [rawHabits],
  )
  const logs = useMemo(() => (rawLogs ?? []).map(normalizeHabitLog), [rawLogs])

  const activeBuild = useMemo(() => habits.filter((h) => h.status === 'active' && h.mode === 'build'), [habits])
  const activeBreak = useMemo(() => habits.filter((h) => h.status === 'active' && h.mode === 'break'), [habits])
  const inactive = useMemo(() => habits.filter((h) => h.status !== 'active'), [habits])
  const summary = useMemo(() => summarizeHabits(habits, logs, t), [habits, logs, t])
  const areaByIdMap = useMemo(() => new Map(areas.map((a) => [a.id, a])), [areas])

  async function setBuildDayStatus(h: Habit, day: string, nextStatus: HabitLogStatus | null) {
    haptic()
    const existing = logs.find((l) => l.habit_id === h.id && l.day === day)
    if (nextStatus === null) {
      if (!existing) return
      const snapshot = { ...existing }
      await dropRow('habit_logs', existing.id)
      toast(`Cleared ${h.name}`, () => {
        void addRow('habit_logs', snapshot)
      })
      return
    }
    if (existing) {
      const prevStatus = existing.status
      await patchRow('habit_logs', existing.id, { status: nextStatus, value: nextStatus === 'done' ? 1 : null })
      if (nextStatus === 'done') emitThreadShimmer(day === t ? 1 : 0.6, 'lift')
      toast(nextStatus === 'done' ? `${h.name} done` : `Skipped ${h.name}`, () => {
        void patchRow('habit_logs', existing.id, { status: prevStatus, value: prevStatus === 'done' ? 1 : null })
      })
      return
    }
    const nowIso = new Date().toISOString()
    const row = await addRow('habit_logs', {
      habit_id: h.id,
      day,
      status: nextStatus,
      value: nextStatus === 'done' ? 1 : null,
      trigger_tag: null,
      note: null,
      occurred_at: nowIso,
      created_at: nowIso,
    })
    if (nextStatus === 'done') emitThreadShimmer(day === t ? 1 : 0.6, 'lift')
    toast(nextStatus === 'done' ? `${h.name} done` : `Skipped ${h.name}`, () => {
      void dropRow('habit_logs', row.id)
    })
  }

  function cycleDotDay(h: Habit, day: string) {
    const existing = logsByDayMap(h.id, logs).get(day)
    if (!existing) void setBuildDayStatus(h, day, 'done')
    else if (existing.status === 'done') void setBuildDayStatus(h, day, 'skip')
    else void setBuildDayStatus(h, day, null)
  }

  function openNew(mode: HabitMode = 'build') {
    setDraft(emptyDraft(mode))
    setConfirmRemove(false)
    setEditOpen(true)
  }

  function openEdit(h: Habit) {
    setDraft(draftFromHabit(h))
    setConfirmRemove(false)
    setEditOpen(true)
  }

  async function saveHabit(e: Event) {
    e.preventDefault()
    const name = draft.name.trim()
    if (!name) return
    const parsedMilestones = parseNumList(draft.milestones_text, [...DEFAULT_MILESTONES])
      .filter((n) => n > 0)
      .map((n) => Math.round(n))
    const milestones = parsedMilestones.length ? [...new Set(parsedMilestones)].sort((a, b) => a - b) : [...DEFAULT_MILESTONES]
    const nowIso = new Date().toISOString()
    const payload = {
      name,
      mode: draft.mode,
      area_id: draft.area_id || null,
      cadence: draft.mode === 'break' ? 'daily' : draft.cadence,
      target_per_week: draft.mode === 'build' && draft.cadence === 'weekly' ? draft.target_per_week : null,
      days_of_week: draft.mode === 'build' && draft.cadence === 'days' ? draft.days_of_week : [],
      tiny_version: draft.mode === 'build' ? draft.tiny_version.trim() || null : null,
      milestones,
      status: draft.status,
      notes: draft.notes.trim() || null,
      updated_at: nowIso,
    }
    try {
      if (draft.id) {
        await patchRow('habits', draft.id, payload)
        toast('Habit saved')
      } else {
        const maxSort = habits.reduce((m, x) => Math.max(m, x.sort), 0)
        await addRow('habits', { ...payload, sort: maxSort + 1, created_at: nowIso })
        toast('Habit added')
      }
      setEditOpen(false)
    } catch {
      /* error toast shown by rows.ts */
    }
  }

  async function moveHabit(list: Habit[], index: number, dir: -1 | 1) {
    const target = index + dir
    if (target < 0 || target >= list.length) return
    haptic()
    const a = list[index]!
    const b = list[target]!
    const sortA = a.sort
    const sortB = b.sort === a.sort ? a.sort + dir : b.sort
    await Promise.all([
      patchRow('habits', a.id, { sort: sortB, updated_at: new Date().toISOString() }),
      patchRow('habits', b.id, { sort: sortA, updated_at: new Date().toISOString() }),
    ])
  }

  async function setHabitStatus(h: Habit, next: HabitStatus) {
    haptic()
    const prev = h.status
    await patchRow('habits', h.id, { status: next, updated_at: new Date().toISOString() })
    const label = next === 'paused' ? 'Paused' : next === 'archived' ? 'Archived' : 'Restored'
    toast(`${label} ${h.name}`, () => {
      void patchRow('habits', h.id, { status: prev, updated_at: new Date().toISOString() })
    })
    if (editOpen && draft.id === h.id) setEditOpen(false)
  }

  async function removeHabit(h: Habit) {
    haptic()
    await dropRow('habits', h.id)
    setConfirmRemove(false)
    setEditOpen(false)
    toast(`Removed ${h.name}`)
  }

  function openSlip(h: Habit) {
    setSlipTarget(h)
    setSlipTag(null)
    setSlipNote('')
    setSlipDay(t)
  }

  async function confirmSlip(e: Event) {
    e.preventDefault()
    if (!slipTarget) return
    haptic()
    const h = slipTarget
    const nowIso = new Date().toISOString()
    const row = await addRow('habit_logs', {
      habit_id: h.id,
      day: slipDay || t,
      status: 'slip',
      value: 1,
      trigger_tag: slipTag,
      note: slipNote.trim() || null,
      occurred_at: nowIso,
      created_at: nowIso,
    })
    setSlipTarget(null)
    toast(`Logged reset for ${h.name}`, () => {
      void dropRow('habit_logs', row.id)
    })
  }

  const loading = rawHabits === null || rawLogs === null
  const totalActive = activeBuild.length + activeBreak.length

  return (
    <>
      <PageHead
        title="Habits"
        sub={
          totalActive
            ? [
                summary.buildDueToday ? `${summary.buildDoneToday} of ${summary.buildDueToday} due today` : null,
                summary.breakTotal ? `${summary.breakTotal} break` : null,
              ]
                .filter(Boolean)
                .join(' · ')
            : undefined
        }
        action={
          <button type="button" class="btn primary sm" onClick={() => openNew('build')}>
            <Icon name="plus" size={16} /> New habit
          </button>
        }
      />

      {loading ? (
        <div class="card soft">
          <div class="skeleton" style="width:45%;height:24px" />
          <div class="skeleton" />
        </div>
      ) : totalActive === 0 && inactive.length === 0 ? (
        <section class="card soft habit-empty">
          <h2>Start small</h2>
          <p class="muted small">Track daily rhythms you want to build, or count days since habits you are stepping away from.</p>
          <div class="row" style="gap:10px;margin-top:12px;flex-wrap:wrap">
            <button type="button" class="btn primary" onClick={() => openNew('build')}>
              Build a habit
            </button>
            <button type="button" class="btn ghost" onClick={() => openNew('break')}>
              Break a habit
            </button>
          </div>
        </section>
      ) : (
        <>
          {totalActive > 0 && (
            <section class="card habit-hero">
              <div class="row" style="gap:16px;align-items:center">
                {summary.buildDueToday > 0 && (
                  <ProgressRing
                    value={summary.buildDoneToday}
                    max={summary.buildDueToday}
                    size={70}
                    stroke={7}
                    color="var(--gold)"
                    label="Today’s build habits"
                    valueText={`${summary.buildDoneToday} of ${summary.buildDueToday} done today`}
                  >
                    <b style="font-size:16px">{summary.buildDoneToday}/{summary.buildDueToday}</b>
                  </ProgressRing>
                )}
                <div class="grow" style="min-width:0">
                  <div class="habit-hero-title">
                    {summary.buildDueToday > 0 && summary.buildDoneToday === summary.buildDueToday
                      ? 'All set for today'
                      : summary.buildDueToday > 0
                        ? `${summary.overallPct}% through today`
                        : `${summary.breakTotal} break habit${summary.breakTotal === 1 ? '' : 's'} active`}
                  </div>
                  {summary.milestonesToday.length > 0 ? (
                    <div class="habit-cue gold">
                      Milestone today: {summary.milestonesToday.map((m) => `${m.habit.name} (${m.day}d)`).join(', ')}.
                    </div>
                  ) : summary.neverMissTwice.length > 0 ? (
                    <div class="habit-cue">
                      Never miss twice: {summary.neverMissTwice.map((h) => h.name).join(', ')}.
                    </div>
                  ) : summary.buildDueToday > 0 ? (
                    <div class="muted small">
                      {summary.buildDueToday - summary.buildDoneToday === 0
                        ? 'Quietly done.'
                        : `${summary.buildDueToday - summary.buildDoneToday} left whenever you’re ready.`}
                    </div>
                  ) : null}
                </div>
              </div>
            </section>
          )}

          {activeBuild.length > 0 && (
            <section class="habit-section" aria-label="Build habits">
              <div class="habit-section-h">
                <span>Build</span>
                <button type="button" class="link small" onClick={() => openNew('build')}>+ Add</button>
              </div>
              {activeBuild.map((h, idx) => {
                const byDay = logsByDayMap(h.id, logs)
                const tLog = byDay.get(t)
                const isDone = tLog?.status === 'done'
                const isSkip = tLog?.status === 'skip'
                const { current, best } = buildStreaks(h, logs, t)
                const cons = consistencyScore(h, logs, days14)
                const cue = missedYesterdayCue(h, logs, t)
                const area = h.area_id ? areaByIdMap.get(h.area_id) : undefined
                return (
                  <article key={h.id} class={`card habit-card ${isDone ? 'is-done' : ''}`}>
                    <div class="habit-head">
                      <button
                        type="button"
                        class={`habit-check ${isDone ? 'on' : isSkip ? 'skip' : ''}`}
                        aria-label={isDone ? `Undo ${h.name}` : `Mark ${h.name} done`}
                        aria-pressed={isDone}
                        onClick={() => void setBuildDayStatus(h, t, isDone ? null : 'done')}
                      >
                        <Icon name={isSkip ? 'minus' : 'check'} size={20} stroke={2.5} />
                      </button>
                      <div class="grow" style="min-width:0">
                        <div class="row" style="gap:8px;align-items:center;flex-wrap:wrap">
                          <b class="habit-name">{h.name}</b>
                          {area && <span class="habit-tag" style={`--tc:${area.color ?? 'var(--gold)'}`}>{area.name}</span>}
                        </div>
                        <div class="habit-meta">
                          <span>{cadenceLabel(h)}</span>
                          <span>·</span>
                          <span>{current}d streak</span>
                          {best > 0 && <span>· best {best}d</span>}
                          <span>· {cons.pct}% (14d)</span>
                        </div>
                        {h.tiny_version && !isDone && (
                          <div class="habit-tiny">Tiny version: {h.tiny_version}</div>
                        )}
                      </div>
                      <div class="habit-actions">
                        <button
                          type="button"
                          class={`btn ghost sm habit-skip ${isSkip ? 'on' : ''}`}
                          onClick={() => void setBuildDayStatus(h, t, isSkip ? null : 'skip')}
                          aria-label={isSkip ? `Undo skip for ${h.name}` : `Rest day for ${h.name}`}
                          title="Rest / skip day"
                        >
                          {isSkip ? 'Skipped' : 'Skip'}
                        </button>
                        <div class="habit-reorder">
                          <button type="button" class="icon-btn sm" disabled={idx === 0} aria-label={`Move ${h.name} up`} onClick={() => void moveHabit(activeBuild, idx, -1)}>
                            ↑
                          </button>
                          <button type="button" class="icon-btn sm" disabled={idx === activeBuild.length - 1} aria-label={`Move ${h.name} down`} onClick={() => void moveHabit(activeBuild, idx, 1)}>
                            ↓
                          </button>
                        </div>
                        <button type="button" class="icon-btn sm" aria-label={`Edit ${h.name}`} onClick={() => openEdit(h)}>
                          <Icon name="edit" size={16} />
                        </button>
                      </div>
                    </div>

                    {cue && (
                      <div class="habit-cue">
                        Missed yesterday. A tiny step today keeps the rhythm going.
                      </div>
                    )}

                    <div class="habit-dot-wrap">
                      <div class="habit-dot-days" aria-hidden="true">
                        {days14.map((d) => (
                          <span key={d}>{fmtWeekday(d).slice(0, 1)}</span>
                        ))}
                      </div>
                      <div class="habit-dot-grid cols-14" role="group" aria-label={`${h.name} 14-day history`}>
                        {days14.map((d) => {
                          const entry = byDay.get(d)
                          const scheduled = h.cadence !== 'days' || h.days_of_week.length === 0 || isScheduledDay(h, d)
                          const cls = [
                            'hdot',
                            entry?.status === 'done' ? 'done' : entry?.status === 'skip' ? 'skip' : scheduled ? 'miss' : 'off',
                            d === t ? 'today' : '',
                          ]
                            .filter(Boolean)
                            .join(' ')
                          const stateLabel = entry?.status === 'done' ? 'done' : entry?.status === 'skip' ? 'skipped' : scheduled ? 'not logged' : 'rest day'
                          return (
                            <button
                              key={d}
                              type="button"
                              class={cls}
                              title={`${fmtShort(d)}: ${stateLabel}`}
                              aria-label={`${h.name} ${fmtShort(d)}: ${stateLabel}`}
                              onClick={() => cycleDotDay(h, d)}
                            />
                          )
                        })}
                      </div>
                    </div>
                  </article>
                )
              })}
            </section>
          )}

          {activeBreak.length > 0 && (
            <section class="habit-section" aria-label="Break habits">
              <div class="habit-section-h">
                <span>Break</span>
                <button type="button" class="link small" onClick={() => openNew('break')}>+ Add</button>
              </div>
              {activeBreak.map((h, idx) => {
                const st = breakStats(h, logs, t)
                const slipDaysSet = new Set(logs.filter((l) => l.habit_id === h.id && l.status === 'slip').map((l) => l.day))
                const area = h.area_id ? areaByIdMap.get(h.area_id) : undefined
                return (
                  <article key={h.id} class={`card habit-card break ${st.milestone.hitToday ? 'is-milestone' : ''}`}>
                    <div class="habit-head">
                      <div class="habit-break-count">
                        <b>{st.daysSince}</b>
                        <span>day{st.daysSince === 1 ? '' : 's'}</span>
                      </div>
                      <div class="grow" style="min-width:0">
                        <div class="row" style="gap:8px;align-items:center;flex-wrap:wrap">
                          <b class="habit-name">{h.name}</b>
                          {area && <span class="habit-tag" style={`--tc:${area.color ?? 'var(--gold)'}`}>{area.name}</span>}
                        </div>
                        <div class="habit-meta">
                          <span>Best {st.bestRun}d</span>
                          {st.avgInterval != null && <span>· avg interval {st.avgInterval}d</span>}
                          {st.slipCount > 0 && <span>· {st.slipCount} reset{st.slipCount === 1 ? '' : 's'}</span>}
                        </div>
                        {st.topTriggers.length > 0 && (
                          <div class="habit-triggers">
                            Top trigger: {st.topTriggers.slice(0, 2).map((x) => `${x.tag} (${x.count})`).join(', ')}
                          </div>
                        )}
                      </div>
                      <div class="habit-actions">
                        <button type="button" class="btn ghost sm" onClick={() => openSlip(h)}>
                          Log slip
                        </button>
                        <div class="habit-reorder">
                          <button type="button" class="icon-btn sm" disabled={idx === 0} aria-label={`Move ${h.name} up`} onClick={() => void moveHabit(activeBreak, idx, -1)}>
                            ↑
                          </button>
                          <button type="button" class="icon-btn sm" disabled={idx === activeBreak.length - 1} aria-label={`Move ${h.name} down`} onClick={() => void moveHabit(activeBreak, idx, 1)}>
                            ↓
                          </button>
                        </div>
                        <button type="button" class="icon-btn sm" aria-label={`Edit ${h.name}`} onClick={() => openEdit(h)}>
                          <Icon name="edit" size={16} />
                        </button>
                      </div>
                    </div>

                    <div class="habit-milestones">
                      <div class="habit-ms-track" aria-hidden="true">
                        <i style={`width:${Math.round(st.milestone.pct * 100)}%`} />
                      </div>
                      <div class="habit-ms-pills">
                        {h.milestones.map((m) => (
                          <span key={m} class={st.daysSince >= m ? 'reached' : st.milestone.next === m ? 'next' : ''}>
                            {m}d
                          </span>
                        ))}
                      </div>
                    </div>

                    <div class="habit-dot-grid cols-30" role="group" aria-label={`${h.name} 30-day history`}>
                      {days30.map((d) => {
                        const slipped = slipDaysSet.has(d)
                        const cls = ['hdot', slipped ? 'slip' : 'clean', d === t ? 'today' : ''].filter(Boolean).join(' ')
                        return (
                          <span
                            key={d}
                            class={cls}
                            title={`${fmtShort(d)}: ${slipped ? 'slip logged' : 'clean'}`}
                            aria-label={`${h.name} ${fmtShort(d)}: ${slipped ? 'slip logged' : 'clean'}`}
                          />
                        )
                      })}
                    </div>
                  </article>
                )
              })}
            </section>
          )}

          {inactive.length > 0 && (
            <details class="card soft habit-inactive">
              <summary>
                <span>Paused &amp; archived ({inactive.length})</span>
                <Icon name="chev" size={17} />
              </summary>
              <div class="habit-inactive-list">
                {inactive.map((h) => (
                  <div key={h.id} class="row between" style="padding:8px 0;border-bottom:1px solid var(--line)">
                    <div>
                      <b>{h.name}</b>
                      <div class="faint tiny">{h.mode} · {h.status}</div>
                    </div>
                    <div class="row" style="gap:8px">
                      <button type="button" class="btn ghost sm" onClick={() => void setHabitStatus(h, 'active')}>
                        Restore
                      </button>
                      <button type="button" class="icon-btn sm" aria-label={`Edit ${h.name}`} onClick={() => openEdit(h)}>
                        <Icon name="edit" size={15} />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            </details>
          )}
        </>
      )}

      {/* Add / Edit habit sheet */}
      <Sheet open={editOpen} onClose={() => setEditOpen(false)} title={draft.id ? 'Edit habit' : 'New habit'}>
        <form class="habit-form" onSubmit={(e) => void saveHabit(e)}>
          <label class="field">
            <span>Name</span>
            <input
              class="input"
              required
              placeholder={draft.mode === 'break' ? 'e.g. Late scrolling' : 'e.g. Morning walk'}
              value={draft.name}
              onInput={(e) => setDraft({ ...draft, name: (e.target as HTMLInputElement).value })}
            />
          </label>

          <div class="field">
            <span>Mode</span>
            <div class="chips">
              <button type="button" class={`chip ${draft.mode === 'build' ? 'on' : ''}`} onClick={() => setDraft({ ...draft, mode: 'build' })}>
                Build
              </button>
              <button type="button" class={`chip ${draft.mode === 'break' ? 'on' : ''}`} onClick={() => setDraft({ ...draft, mode: 'break' })}>
                Break
              </button>
            </div>
          </div>

          <label class="field">
            <span>Area (optional)</span>
            <select
              class="input"
              value={draft.area_id}
              onChange={(e) => setDraft({ ...draft, area_id: (e.target as HTMLSelectElement).value })}
            >
              <option value="">None</option>
              {areas.map((a) => (
                <option key={a.id} value={a.id}>{a.name}</option>
              ))}
            </select>
          </label>

          {draft.mode === 'build' ? (
            <>
              <div class="field">
                <span>Cadence</span>
                <div class="chips">
                  {(['daily', 'weekly', 'days'] as HabitCadence[]).map((c) => (
                    <button key={c} type="button" class={`chip ${draft.cadence === c ? 'on' : ''}`} onClick={() => setDraft({ ...draft, cadence: c })}>
                      {c === 'daily' ? 'Daily' : c === 'weekly' ? 'X / week' : 'Specific days'}
                    </button>
                  ))}
                </div>
              </div>

              {draft.cadence === 'weekly' && (
                <label class="field">
                  <span>Times per week</span>
                  <input
                    class="input"
                    type="number"
                    min={1}
                    max={7}
                    value={draft.target_per_week}
                    onInput={(e) => setDraft({ ...draft, target_per_week: Math.max(1, Math.min(7, Number((e.target as HTMLInputElement).value) || 3)) })}
                  />
                </label>
              )}

              {draft.cadence === 'days' && (
                <div class="field">
                  <span>Days</span>
                  <div class="habit-weekdays">
                    {WEEKDAY_SHORT.map((lbl, d) => {
                      const on = draft.days_of_week.includes(d)
                      return (
                        <button
                          key={d}
                          type="button"
                          class={`chip small ${on ? 'on' : ''}`}
                          aria-pressed={on}
                          onClick={() => {
                            const next = on ? draft.days_of_week.filter((x) => x !== d) : [...draft.days_of_week, d].sort((a, b) => a - b)
                            setDraft({ ...draft, days_of_week: next })
                          }}
                        >
                          {lbl}
                        </button>
                      )
                    })}
                  </div>
                </div>
              )}

              <label class="field">
                <span>Tiny version (optional)</span>
                <input
                  class="input"
                  placeholder="e.g. 2 minutes, one paragraph"
                  value={draft.tiny_version}
                  onInput={(e) => setDraft({ ...draft, tiny_version: (e.target as HTMLInputElement).value })}
                />
              </label>
            </>
          ) : (
            <label class="field">
              <span>Milestone markers (days)</span>
              <input
                class="input"
                placeholder="3, 7, 14, 30, 90"
                value={draft.milestones_text}
                onInput={(e) => setDraft({ ...draft, milestones_text: (e.target as HTMLInputElement).value })}
              />
            </label>
          )}

          <label class="field">
            <span>Notes (optional)</span>
            <textarea
              class="input"
              style="min-height:64px"
              value={draft.notes}
              onInput={(e) => setDraft({ ...draft, notes: (e.target as HTMLTextAreaElement).value })}
            />
          </label>

          <button type="submit" class="btn primary block">
            {draft.id ? 'Save changes' : 'Add habit'}
          </button>

          {draft.id && (
            <div class="row between wrap" style="gap:8px;margin-top:12px;padding-top:12px;border-top:1px solid var(--line)">
              <div class="row" style="gap:8px">
                {draft.status === 'active' ? (
                  <>
                    <button
                      type="button"
                      class="btn ghost sm"
                      onClick={() => {
                        const h = habits.find((x) => x.id === draft.id)
                        if (h) void setHabitStatus(h, 'paused')
                      }}
                    >
                      Pause
                    </button>
                    <button
                      type="button"
                      class="btn ghost sm"
                      onClick={() => {
                        const h = habits.find((x) => x.id === draft.id)
                        if (h) void setHabitStatus(h, 'archived')
                      }}
                    >
                      Archive
                    </button>
                  </>
                ) : (
                  <button
                    type="button"
                    class="btn ghost sm"
                    onClick={() => {
                      const h = habits.find((x) => x.id === draft.id)
                      if (h) void setHabitStatus(h, 'active')
                    }}
                  >
                    Restore
                  </button>
                )}
              </div>
              <button
                type="button"
                class="btn ghost sm"
                style="color:var(--danger)"
                onClick={() => {
                  const h = habits.find((x) => x.id === draft.id)
                  if (!h) return
                  if (!confirmRemove) {
                    setConfirmRemove(true)
                    return
                  }
                  void removeHabit(h)
                }}
              >
                {confirmRemove ? 'Confirm remove' : 'Remove'}
              </button>
            </div>
          )}
        </form>
      </Sheet>

      {/* Non-destructive slip log sheet */}
      <Sheet open={!!slipTarget} onClose={() => setSlipTarget(null)} title={slipTarget ? `Log reset: ${slipTarget.name}` : 'Log reset'}>
        <form class="habit-form" onSubmit={(e) => void confirmSlip(e)}>
          <label class="field">
            <span>Day</span>
            <input
              class="input"
              type="date"
              max={t}
              value={slipDay}
              onInput={(e) => setSlipDay((e.target as HTMLInputElement).value)}
            />
          </label>
          <div class="field">
            <span>Trigger tag (optional)</span>
            <div class="chips">
              {TRIGGER_TAGS.map((tag) => (
                <button
                  key={tag}
                  type="button"
                  class={`chip small ${slipTag === tag ? 'on' : ''}`}
                  onClick={() => setSlipTag(slipTag === tag ? null : tag)}
                >
                  {tag}
                </button>
              ))}
            </div>
          </div>
          <label class="field">
            <span>Note (optional)</span>
            <input
              class="input"
              placeholder="What happened?"
              value={slipNote}
              onInput={(e) => setSlipNote((e.target as HTMLInputElement).value)}
            />
          </label>
          <button type="submit" class="btn primary block">
            Save reset
          </button>
        </form>
      </Sheet>
    </>
  )
}

export { Card }
