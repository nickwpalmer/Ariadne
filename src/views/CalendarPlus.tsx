import { useEffect, useMemo, useState } from 'preact/hooks'
import { createCalEvent, deleteCalEvent, updateCalEvent } from '../lib/db'
import { calColor, eventDay } from '../lib/cal'
import { commuteMinutesFor } from '../lib/commute'
import type { Prefs } from '../lib/prefs'
import { addDays, dayKey, fmtShort, fmtTime, fmtWeekday, fromKey, today } from '../lib/dates'
import { getState, toast, useStore } from '../lib/store'
import type { CalEvent, CommuteBundle, Task } from '../lib/types'
import { Icon } from '../ui/icons'
import { Sheet, Switch, haptic } from '../ui/kit'

const WRITABLE_CALS = ['Main', 'Classes'] as const

const eventHour = (iso: string) => {
  const d = new Date(iso)
  return d.getHours() + d.getMinutes() / 60
}

const eventMinutes = (e: CalEvent) =>
  e.ends_at ? Math.max(15, Math.round((new Date(e.ends_at).getTime() - new Date(e.starts_at).getTime()) / 60000)) : 60

const isBlockedEvent = (e: CalEvent) => e.calendar_name !== 'Canvas'

function toIsoLocal(day: string, time: string): string {
  const d = new Date(`${day}T${time.length === 5 ? time : `${time}:00`}`)
  return Number.isNaN(d.getTime()) ? `${day}T${time}:00` : d.toISOString()
}

function localTimeStr(iso: string): string {
  const d = new Date(iso)
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`
}

export type DraftCalEvent = Partial<CalEvent> & { _date?: string; _start?: string; _end?: string }

/** Create / Edit / Delete Google Calendar event sheet (or read-only inspector for work shifts). */
export function EventSheet({
  event,
  onClose,
}: {
  event: DraftCalEvent | null
  onClose: () => void
}) {
  const [title, setTitle] = useState('')
  const [calendar, setCalendar] = useState('Main')
  const [allDay, setAllDay] = useState(false)
  const [day, setDay] = useState(today())
  const [startTime, setStartTime] = useState('12:00')
  const [endTime, setEndTime] = useState('13:00')
  const [location, setLocation] = useState('')
  const [desc, setDesc] = useState('')
  const [busy, setBusy] = useState(false)
  const [confirmDelete, setConfirmDelete] = useState(false)

  const readOnly = !!(event?.id && event.writable === false)

  useEffect(() => {
    if (!event) return
    setTitle(event.title ?? '')
    setCalendar(event.calendar_name && (WRITABLE_CALS as readonly string[]).includes(event.calendar_name) ? event.calendar_name : 'Main')
    setAllDay(!!event.all_day)
    const d = event._date || (event.starts_at ? eventDay(event as CalEvent) : today())
    setDay(d)
    setStartTime(event._start || (event.starts_at && !event.all_day ? localTimeStr(event.starts_at) : '12:00'))
    setEndTime(event._end || (event.ends_at && !event.all_day ? localTimeStr(event.ends_at) : '13:00'))
    setLocation(event.location ?? '')
    setDesc(event.description ?? '')
    setConfirmDelete(false)
  }, [event])

  if (!event) return <Sheet open={false} onClose={onClose}>{null}</Sheet>

  async function save(e: Event) {
    e.preventDefault()
    if (!title.trim() || busy || readOnly) return
    setBusy(true)
    try {
      if (getState().demo) {
        toast(event?.id ? 'Updated (demo)' : 'Created event (demo)')
        onClose()
        return
      }
      const starts_at = allDay ? day : toIsoLocal(day, startTime)
      const ends_at = allDay ? dayKey(addDays(fromKey(day), 1)) : toIsoLocal(day, endTime)
      if (event?.id) {
        await updateCalEvent(event.id, calendar, {
          title: title.trim(),
          starts_at,
          ends_at,
          location: location.trim() || null,
          description: desc.trim() || null,
        })
        toast('Event updated in Google Calendar')
      } else {
        await createCalEvent({
          calendar,
          title: title.trim(),
          all_day: allDay,
          starts_at,
          ends_at,
          location: location.trim() || undefined,
          description: desc.trim() || undefined,
        })
        toast('Added to Google Calendar')
      }
      haptic()
      onClose()
    } catch {
      /* toast handled by api helper */
    } finally {
      setBusy(false)
    }
  }

  async function del() {
    if (!event?.id || busy || readOnly) return
    setConfirmDelete(false)
    setBusy(true)
    try {
      await deleteCalEvent(event.id, event.calendar_name || calendar)
      toast('Deleted from Google Calendar')
      onClose()
    } catch {
      /* toast handled */
    } finally {
      setBusy(false)
    }
  }

  return (
    <Sheet open={!!event} onClose={onClose} title={readOnly ? event.calendar_name || 'Event' : event.id ? 'Edit event' : 'New calendar event'}>
      {readOnly ? (
        <div style="display:grid;gap:10px">
          <div class="row" style="gap:8px">
            <span class="pill" style={`--c:${calColor(event.calendar_name || '')}`}>
              {event.calendar_name} (read-only)
            </span>
          </div>
          <h2 style="margin:0;font-size:20px">{event.title}</h2>
          <div class="muted small">
            {fmtWeekday(eventDay(event as CalEvent))} {fmtShort(eventDay(event as CalEvent))}
            {!event.all_day && event.starts_at && ` · ${fmtTime(event.starts_at)}${event.ends_at ? ` – ${fmtTime(event.ends_at)}` : ''}`}
          </div>
          {event.location && (
            <div class="small">
              <b>Location:</b> {event.location}
            </div>
          )}
          {event.description && (
            <div class="small muted" style="white-space:pre-wrap;background:var(--surface-2);padding:10px 12px;border-radius:12px">
              {event.description}
            </div>
          )}
          <p class="tiny faint" style="margin:4px 0 0">
            Synced automatically from {event.calendar_name}. Edit or drop it directly in the source calendar.
          </p>
        </div>
      ) : (
        <form onSubmit={save}>
          <label class="field">
            <span>Title</span>
            <input class="input" placeholder="Advisor meeting, lab prep, car inspection…" value={title} onInput={(e) => setTitle((e.target as HTMLInputElement).value)} />
          </label>
          {!event.id && (
            <div class="field">
              <span>Calendar</span>
              <div class="chips">
                {WRITABLE_CALS.map((c) => (
                  <button type="button" class={`chip small ${calendar === c ? 'on' : ''}`} style={`--c:${calColor(c)}`} onClick={() => setCalendar(c)}>
                    {c}
                  </button>
                ))}
              </div>
            </div>
          )}
          <div class="row between" style="margin:4px 2px 12px">
            <span>All-day event</span>
            <Switch label="All day" on={allDay} onChange={setAllDay} />
          </div>
          <div class="row">
            <label class="field grow">
              <span>Date</span>
              <input class="input" type="date" value={day} onInput={(e) => setDay((e.target as HTMLInputElement).value)} />
            </label>
            {!allDay && (
              <>
                <label class="field" style="width:28%">
                  <span>Start</span>
                  <input class="input" type="time" value={startTime} onInput={(e) => setStartTime((e.target as HTMLInputElement).value)} />
                </label>
                <label class="field" style="width:28%">
                  <span>End</span>
                  <input class="input" type="time" value={endTime} onInput={(e) => setEndTime((e.target as HTMLInputElement).value)} />
                </label>
              </>
            )}
          </div>
          <label class="field">
            <span>Location</span>
            <input class="input" placeholder="Room 201, Campus, Zoom…" value={location} onInput={(e) => setLocation((e.target as HTMLInputElement).value)} />
          </label>
          <label class="field">
            <span>Notes</span>
            <textarea class="input" rows={2} value={desc} onInput={(e) => setDesc((e.target as HTMLTextAreaElement).value)} />
          </label>
          <button type="submit" class="btn primary block" disabled={!title.trim() || busy}>
            {busy ? 'Saving…' : event.id ? 'Update Google Calendar' : 'Create event'}
          </button>
          {event.id && !confirmDelete && (
            <button type="button" class="btn ghost danger block" style="margin-top:8px" onClick={() => setConfirmDelete(true)} disabled={busy}>
              <Icon name="trash" size={16} /> Delete event
            </button>
          )}
          {event.id && confirmDelete && (
            <div class="card" style="margin-top:10px;padding:12px;border-color:var(--danger)">
              <p class="small" style="margin:0 0 10px">Delete “{event.title}” from Google Calendar?</p>
              <div class="row" style="gap:8px;justify-content:flex-end">
                <button type="button" class="btn ghost sm" onClick={() => setConfirmDelete(false)}>Cancel</button>
                <button type="button" class="btn primary sm" style="background:var(--danger);color:var(--on-accent)" onClick={del} disabled={busy}>Delete</button>
              </div>
            </div>
          )}
        </form>
      )}
    </Sheet>
  )
}

const TL_START_HR = 6
const TL_END_HR = 23
const HOUR_PX = 36

/** 6 AM - 11 PM visual daily timeline (612px height) with weather/traffic commute buffers before class & work trips. */
export function WeekTimelineView({
  weekDays,
  events,
  commute,
  prefs,
  onSelectEvent,
  onAddAt,
}: {
  weekDays: string[]
  events: CalEvent[]
  commute: CommuteBundle | null
  prefs: Prefs
  onSelectEvent: (ev: CalEvent) => void
  onAddAt: (day: string, startTime: string, endTime: string) => void
}) {
  const t0 = today()
  const [selectedDay, setSelectedDay] = useState(weekDays.includes(t0) ? t0 : weekDays[0]!)
  const activeDay = weekDays.includes(selectedDay) ? selectedDay : weekDays[0]!

  const dayEvents = events.filter((e) => eventDay(e) === activeDay)
  const allDayEvents = dayEvents.filter((e) => e.all_day)
  const timedEvents = dayEvents.filter((e) => !e.all_day).sort((a, b) => a.starts_at.localeCompare(b.starts_at))

  const classDrive = commuteMinutesFor('classes', commute, prefs)
  const workDrive = commuteMinutesFor('work', commute, prefs)
  const hours = Array.from({ length: TL_END_HR - TL_START_HR }, (_, i) => TL_START_HR + i)

  const now = new Date()
  const nowHour = now.getHours() + now.getMinutes() / 60
  const showNowLine = activeDay === t0 && nowHour >= TL_START_HR && nowHour <= TL_END_HR
  const nowTop = (nowHour - TL_START_HR) * HOUR_PX

  const bufBlocks: { key: string; top: number; height: number; label: string }[] = []
  let lastEnd: Record<'classes' | 'work', number | null> = { classes: null, work: null }
  for (const ev of timedEvents) {
    const cal = ev.calendar_name
    const kind = cal === 'Classes' ? 'classes' : (cal === 'Connecteam' || cal === 'Work') ? 'work' : null
    if (!kind) continue
    const drive = kind === 'work' ? workDrive : classDrive
    const stH = eventHour(ev.starts_at)
    const enH = stH + eventMinutes(ev) / 60
    const prevEnd = lastEnd[kind]
    lastEnd[kind] = enH
    if (prevEnd != null && stH - prevEnd < 2) continue
    const startPx = (stH - TL_START_HR) * HOUR_PX
    const hPx = Math.max(18, (drive / 60) * HOUR_PX)
    if (startPx > 0) {
      const weatherExtra = (commute?.weather?.snowfall ?? 0) > 0 || (commute?.weather?.precip ?? 0) >= 2
      bufBlocks.push({
        key: `buf-${ev.id}`,
        top: Math.max(0, startPx - hPx),
        height: Math.min(hPx, startPx),
        label: `Drive ${drive}m${weatherExtra ? ' · weather buffer' : ''}`,
      })
    }
  }

  function handleDayClick(e: MouseEvent) {
    const rect = (e.currentTarget as HTMLElement).getBoundingClientRect()
    const y = e.clientY - rect.top
    const hr = Math.max(TL_START_HR, Math.min(TL_END_HR - 1, Math.floor(y / HOUR_PX) + TL_START_HR))
    onAddAt(activeDay, `${String(hr).padStart(2, '0')}:00`, `${String(hr + 1).padStart(2, '0')}:00`)
  }

  return (
    <div class="tl-wrap">
      <div class="chips scroll" style="margin-bottom:10px">
        {weekDays.map((d) => {
          const cnt = events.filter((e) => eventDay(e) === d).length
          return (
            <button type="button" class={`chip small ${activeDay === d ? 'on' : ''}`} onClick={() => setSelectedDay(d)}>
              {d === t0 ? 'Today' : `${fmtWeekday(d)} ${d.slice(8)}`}
              {cnt > 0 && <span style="opacity:.65"> · {cnt}</span>}
            </button>
          )
        })}
      </div>

      {allDayEvents.length > 0 && (
        <div class="tl-allday">
          {allDayEvents.map((ev) => (
            <button type="button" class="chip small on" style={`--c:${calColor(ev.calendar_name)}`} onClick={() => onSelectEvent(ev)}>
              {ev.title}
            </button>
          ))}
        </div>
      )}

      <div class="tl-grid">
        <div class="tl-hours">
          {hours.map((h) => {
            const top = (h - TL_START_HR) * HOUR_PX
            const label = h === 12 ? '12p' : h > 12 ? `${h - 12}p` : `${h}a`
            return (
              <span key={h} class="tl-hour" style={`top:${top + 10}px`}>
                {label}
              </span>
            )
          })}
        </div>

        <div class="tl-day" onClick={handleDayClick}>
          {showNowLine && <div class="tl-now" style={`top:${nowTop}px`} />}

          {bufBlocks.map((b) => (
            <div key={b.key} class="tl-buf" style={`top:${b.top}px;height:${b.height}px`}>
              {b.label}
            </div>
          ))}

          {timedEvents.map((ev) => {
            const stH = eventHour(ev.starts_at)
            const mins = eventMinutes(ev)
            const top = Math.max(0, (stH - TL_START_HR) * HOUR_PX)
            const height = Math.max(22, (mins / 60) * HOUR_PX)
            const col = calColor(ev.calendar_name)
            return (
              <button
                key={ev.id}
                type="button"
                class="tl-slot"
                style={`top:${top}px;height:${height}px;--c:${col}`}
                onClick={(e) => {
                  e.stopPropagation()
                  onSelectEvent(ev)
                }}
              >
                <b>{ev.title}</b>
                <span>
                  {fmtTime(ev.starts_at)}
                  {ev.location ? ` · ${ev.location}` : ''}
                </span>
              </button>
            )
          })}
        </div>
      </div>

      <p class="tiny faint" style="margin:8px 2px 0">
        Tap any open hour row to manually add an event. Striped blocks show weather-adjusted drive buffers.
      </p>
    </div>
  )
}

/**
 * Strictly Opt-In Study / Work Block Suggestions (#5):
 * Never creates or modifies calendar events automatically. Scans heavy tasks & Canvas exams
 * due in the next 5 days and offers one-tap buttons if you choose to block an hour.
 */
export function StudySuggestionsCard({
  events,
  tasks,
  onCreated,
}: {
  events: CalEvent[]
  tasks: Task[]
  onCreated?: () => void
}) {
  const [dismissed, setDismissed] = useState<string[]>([])
  const [busyId, setBusyId] = useState<string | null>(null)
  const isDemo = useStore((s) => s.demo)

  const suggestions = useMemo(() => {
    const t0 = today()
    const in5 = dayKey(addDays(fromKey(t0), 5))
    const heavyTasks = tasks
      .filter(
        (t) =>
          (t.status === 'open' || t.status === 'doing') &&
          !t.tags?.includes('someday') &&
          t.due_date &&
          t.due_date >= t0 &&
          t.due_date <= in5 &&
          (t.priority >= 2 || /\b(exam|midterm|final|lab|paper|project|report|study|quiz)\b/i.test(t.title)),
      )
      .slice(0, 4)

    const out: { key: string; title: string; due: string; day: string; startHr: number; endHr: number; label: string }[] = []
    const candidateDays = [t0, dayKey(addDays(fromKey(t0), 1)), dayKey(addDays(fromKey(t0), 2))]
    const usedSlots = new Set<string>()

    for (const t of heavyTasks) {
      if (dismissed.includes(t.id)) continue
      for (const d of candidateDays) {
        if (d > t.due_date!) continue
        const blocked = events.filter((e) => isBlockedEvent(e) && !e.all_day && eventDay(e) === d)
        const nowHr = d === t0 ? new Date().getHours() + 1 : 9
        for (const hr of [9, 10, 11, 13, 14, 15, 16, 18, 19]) {
          if (hr < nowHr) continue
          const slotKey = `${d}-${hr}`
          if (usedSlots.has(slotKey)) continue
          const clashes = blocked.some((e) => {
            const s = eventHour(e.starts_at)
            const end = e.ends_at ? eventHour(e.ends_at) : s + eventMinutes(e) / 60
            return hr < end && hr + 1 > s
          })
          if (!clashes) {
            usedSlots.add(slotKey)
            const hrFmt = hr === 12 ? '12:00 PM' : hr > 12 ? `${hr - 12}:00 PM` : `${hr}:00 AM`
            out.push({
              key: t.id,
              title: t.title,
              due: t.due_date!,
              day: d,
              startHr: hr,
              endHr: hr + 1,
              label: `${d === t0 ? 'Today' : fmtWeekday(d)} ${hrFmt}`,
            })
            break
          }
        }
        if (out.some((x) => x.key === t.id)) break
      }
      if (out.length >= 3) break
    }
    return out
  }, [events, tasks, dismissed])

  if (!suggestions.length) return null

  async function accept(s: (typeof suggestions)[number]) {
    setBusyId(s.key)
    try {
      if (isDemo) {
        toast(`Blocked ${s.label} for ${s.title} (demo)`)
        setDismissed((x) => [...x, s.key])
        return
      }
      const st = `${String(s.startHr).padStart(2, '0')}:00`
      const en = `${String(s.endHr).padStart(2, '0')}:00`
      await createCalEvent({
        calendar: 'Main',
        title: `Focus: ${s.title}`,
        starts_at: toIsoLocal(s.day, st),
        ends_at: toIsoLocal(s.day, en),
        description: 'Added by choice from Calendar focus suggestions.',
      })
      haptic()
      toast(`Blocked ${s.label}`)
      setDismissed((x) => [...x, s.key])
      onCreated?.()
    } catch {
      /* toast handled */
    } finally {
      setBusyId(null)
    }
  }

  return (
    <section class="card soft" style="margin-bottom:14px">
      <div class="card-h">
        <span class="dot" style="background:var(--lilac)" />
        <h2>Optional focus windows</h2>
        <span class="faint tiny" style="margin-left:auto">
          Opt-in only
        </span>
      </div>
      <p class="faint tiny" style="margin:0 0 10px">
        Open gaps before upcoming deadlines — tap only if blocking helps you protect the hour.
      </p>
      <div style="display:grid;gap:8px">
        {suggestions.map((s) => (
          <div key={s.key} class="suggest-card">
            <div style="min-width:0;flex:1">
              <div class="small ellipsis" style="font-weight:700">
                {s.title}
              </div>
              <div class="tiny faint">
                Suggest {s.label} (60m) · due {fmtShort(s.due)}
              </div>
            </div>
            <div class="row" style="gap:6px">
              <button type="button" class="btn ghost sm" onClick={() => setDismissed((x) => [...x, s.key])}>
                Skip
              </button>
              <button type="button" class="btn primary sm" disabled={busyId === s.key} onClick={() => accept(s)}>
                {busyId === s.key ? 'Blocking…' : 'Block 1h'}
              </button>
            </div>
          </div>
        ))}
      </div>
    </section>
  )
}
