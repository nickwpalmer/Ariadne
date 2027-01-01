import { useState } from 'preact/hooks'
import { toast } from '../lib/store'
import { describe, saveSuggestion, writeSortDraft, type SortDraft, type Suggestion } from '../lib/assistant'
import { haptic } from '../ui/kit'
import { Icon } from '../ui/icons'

const LABEL: Record<Suggestion['type'], [string, string, string]> = {
  task: ['New task', 'tasks', 'var(--violet)'],
  change: ['Change a task', 'edit', 'var(--orange)'],
  event: ['Calendar', 'cal', 'var(--sky)'],
  log: ['Service log', 'car', 'var(--gold)'],
  journal: ['Journal', 'book', 'var(--mint)'],
  note: ['Note', 'note', 'var(--peach)'],
}

const titleOf = (s: Suggestion) => (s.type === 'journal' ? s.data.body : s.type === 'log' ? s.data.what : s.data.title)

/** Fields worth correcting before saving. Empty dates and numbers save as "not given". */
function EditFields({ s, onChange }: { s: Suggestion; onChange: (s: Suggestion) => void }) {
  const set = (patch: Record<string, unknown>) => onChange({ ...s, data: { ...s.data, ...patch } } as Suggestion)
  const field = (label: string, type: string, value: string | number | null | undefined, on: (v: string) => void) => (
    <label class="field">
      <span>{label}</span>
      <input class="input" type={type} min={type === 'number' ? 0 : undefined} step={type === 'number' ? 'any' : undefined} value={value ?? ''} onInput={(e) => on(e.currentTarget.value)} />
    </label>
  )
  const num = (v: string) => (v === '' || !Number.isFinite(Number(v)) ? null : Number(v))
  if (s.type === 'journal') {
    return (
      <label class="field">
        <span>Entry</span>
        <textarea class="input" rows={3} value={s.data.body} onInput={(e) => set({ body: e.currentTarget.value })} />
      </label>
    )
  }
  if (s.type === 'change') {
    const patch = (p: Record<string, string>) => {
      const next = { ...s.data.patch, ...p }
      set({ patch: Object.fromEntries(Object.entries(next).filter(([, v]) => v)) })
    }
    return (
      <div class="sort-fields">
        {field('New date', 'date', s.data.patch.due_date, (v) => patch({ due_date: v }))}
        {field('Time', 'time', s.data.patch.due_time, (v) => patch({ due_time: v }))}
      </div>
    )
  }
  return (
    <>
      {s.type === 'log' ? field('What was done', 'text', s.data.what, (v) => set({ what: v })) : field('Title', 'text', s.data.title, (v) => set({ title: v }))}
      {s.type === 'note' && (
        <label class="field">
          <span>Details</span>
          <textarea class="input" rows={3} value={s.data.body ?? ''} onInput={(e) => set({ body: e.currentTarget.value || null })} />
        </label>
      )}
      <div class="sort-fields">
        {s.type === 'task' && (
          <>
            {field('Due', 'date', s.data.due_date, (v) => set({ due_date: v || null }))}
            {field('Time', 'time', s.data.due_time, (v) => set({ due_time: v || null }))}
          </>
        )}
        {s.type === 'event' && (
          <>
            {field('Day', 'date', s.data.day, (v) => set({ day: v }))}
            {field('Starts', 'time', s.data.start, (v) => set({ start: v }))}
            {field('Ends', 'time', s.data.end, (v) => set({ end: v || null }))}
          </>
        )}
        {s.type === 'log' && (
          <>
            {field('Date', 'date', s.data.done_on, (v) => set({ done_on: v }))}
            {field('Miles', 'number', s.data.miles, (v) => set({ miles: num(v) }))}
            {field('Cost', 'number', s.data.cost, (v) => set({ cost: num(v) }))}
          </>
        )}
      </div>
    </>
  )
}

/** What still has to be filled in before a suggestion can be saved. */
function missing(s: Suggestion): string | null {
  if (!titleOf(s).trim()) return 'Add a title first.'
  if (s.type === 'event' && (!s.data.day || !s.data.start)) return 'Add a day and start time first.'
  if (s.type === 'event' && s.data.end && s.data.end <= s.data.start) return 'The end time is before the start.'
  if (s.type === 'log' && !s.data.done_on) return 'Add the date first.'
  if (s.type === 'change' && !s.data.done && !Object.keys(s.data.patch).length) return 'Pick a new date or time first.'
  return null
}

/** The assistant's suggestions. Each is saved only when it is added here. */
export function SortNote({ draft, onChange, onBack, onDone }: {
  draft: SortDraft
  onChange: (d: SortDraft) => void
  onBack: () => void
  onDone: (added: number) => void
}) {
  const [editing, setEditing] = useState<number | null>(null)
  const [busy, setBusy] = useState(false)
  const [added, setAdded] = useState(0)

  function keep(items: Suggestion[], count = added) {
    const next = { ...draft, items }
    writeSortDraft(next)
    setEditing(null)
    setAdded(count)
    if (items.length) onChange(next)
    else onDone(count)
  }

  /** Saves in order and stops at the first failure, leaving that one and the rest on screen. */
  async function add(list: Suggestion[]) {
    if (busy) return
    const gap = list.map(missing).find(Boolean)
    if (gap) {
      toast(gap, 'error')
      return
    }
    haptic()
    setBusy(true)
    let left = draft.items
    let count = added
    try {
      for (const s of list) {
        await saveSuggestion(s)
        left = left.filter((x) => x !== s)
        count++
        writeSortDraft({ ...draft, items: left })
      }
    } catch (e) {
      toast((e as Error).message || 'That one didn’t save.', 'error')
    } finally {
      setBusy(false)
      keep(left, count)
    }
  }

  return (
    <div class="sort-note">
      <p class="small muted" role="status">
        {draft.items.length === 1 ? 'One suggestion.' : `${draft.items.length} suggestions.`} Nothing is saved until you add it.
      </p>
      {draft.notice && <p class="small sort-notice">{draft.notice}</p>}
      {draft.items.map((s, i) => {
        const [label, icon, color] = LABEL[s.type]
        const line = describe(s)
        return (
          <section class="sort-card" style={`--c:${color}`} aria-label={`${label}: ${titleOf(s)}`}>
            <span class="sort-kind">
              <Icon name={icon} size={14} />
              {label}
            </span>
            {editing === i ? (
              <EditFields s={s} onChange={(n) => onChange({ ...draft, items: draft.items.map((x, j) => (j === i ? n : x)) })} />
            ) : (
              <>
                <b class="sort-title">{titleOf(s)}</b>
                {line && <span class="small muted">{line}</span>}
                {s.warning && <span class="small sort-notice">{s.warning}</span>}
              </>
            )}
            <div class="row sort-actions">
              <button type="button" class="btn grow" disabled={busy} onClick={() => add([s])}>
                <Icon name="check" size={16} />
                Add
              </button>
              <button type="button" class="btn ghost" disabled={busy} onClick={() => setEditing(editing === i ? null : i)}>
                {editing === i ? 'Done' : 'Edit'}
              </button>
              <button type="button" class="btn ghost" disabled={busy} onClick={() => keep(draft.items.filter((x) => x !== s))}>
                Skip
              </button>
            </div>
          </section>
        )
      })}
      <div class="row" style="margin-top:12px">
        {draft.items.length > 1 && (
          <button type="button" class="btn primary grow" disabled={busy} onClick={() => add(draft.items)}>
            {busy ? 'Adding…' : `Add all ${draft.items.length}`}
          </button>
        )}
        <button type="button" class="btn ghost" disabled={busy} onClick={onBack}>
          Back to note
        </button>
      </div>
    </div>
  )
}
