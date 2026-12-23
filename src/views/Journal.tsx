import { useEffect, useState } from 'preact/hooks'
import { useStore, toast, areaById, getState } from '../lib/store'
import { insert, update, remove, restore } from '../lib/db'
import { fmtDay, dayKey, fmtTime } from '../lib/dates'
import type { JournalEntry } from '../lib/types'
import { Icon } from '../ui/icons'
import { Sheet, ScalePicker, PageHead } from '../ui/kit'

/** AI-written summaries (author gemini or legacy claude) get tinted and drop the prefix from the title. */
const isAi = (j: JournalEntry) => j.author === 'gemini' || j.author === 'claude'
const cleanTitle = (j: JournalEntry) => (j.title ?? '').replace(/^(Gemini|Claude)[’']s summary:?\s*/i, '').trim() || null

const PROMPTS = [
  'What’s taking up the most space in your head right now?',
  'What would make tomorrow feel like a win?',
  'What are you avoiding, and why?',
  'What did you learn about yourself this week?',
  'Who do you want to be a year from now?',
  'What drained you today, and what filled you back up?',
  'What would you do this week if you weren’t afraid of doing it badly?',
  'Where did your time go today, and is that where you want it to go?',
]

const DRAFT = 'journal-draft'

export function JournalEditor({ open, entry, onClose }: { open: boolean; entry: JournalEntry | null; onClose: () => void }) {
  const areas = useStore((s) => s.areas.filter((a) => !a.archived))
  const [f, setF] = useState<Partial<JournalEntry>>({})
  const [prompt, setPrompt] = useState('')
  const [hadDraft, setHadDraft] = useState(false)
  useEffect(() => {
    if (!open) return
    let draft: Partial<JournalEntry> | null = null
    if (!entry) {
      try {
        draft = JSON.parse(localStorage.getItem(DRAFT) ?? 'null')
      } catch {
        /* none */
      }
    }
    setF(entry ? { ...entry } : draft ?? { body: '', title: null, mood: null, area_id: null })
    setHadDraft(!!draft)
    setPrompt(PROMPTS[Math.floor(Math.random() * PROMPTS.length)])
  }, [open])

  function dismiss() {
    onClose()
    if (entry) return
    const has = f.body?.trim() || f.title
    try {
      if (has) {
        localStorage.setItem(DRAFT, JSON.stringify({ title: f.title ?? null, body: f.body ?? '', mood: f.mood ?? null, area_id: f.area_id ?? null }))
        toast('Kept as a draft')
      } else localStorage.removeItem(DRAFT)
    } catch {
      /* storage off */
    }
  }
  function discard() {
    try {
      localStorage.removeItem(DRAFT)
    } catch {
      /* */
    }
    setF({ body: '', title: null, mood: null, area_id: null })
    setHadDraft(false)
  }
  async function save() {
    const body = f.body?.trim() ?? ''
    onClose()
    if (!entry)
      try {
        localStorage.removeItem(DRAFT)
      } catch {
        /* */
      }
    if (!body) return
    try {
      if (entry) await update('journal_entries', entry.id, { title: f.title || null, body, mood: f.mood ?? null, area_id: f.area_id ?? null })
      else await insert('journal_entries', { title: f.title || null, body, mood: f.mood ?? null, area_id: f.area_id ?? null, tags: [], author: 'nick', occurred_at: new Date().toISOString() })
      toast('Saved')
    } catch {
      /* shown */
    }
  }
  async function del() {
    const row = getState().journal.find((j) => j.id === entry!.id)
    onClose()
    await remove('journal_entries', entry!.id).catch(() => {})
    if (row) toast('Entry deleted', () => restore('journal_entries', row as never))
  }
  return (
    <Sheet open={open} onClose={dismiss} wide title={entry ? 'Edit entry' : 'New entry'}>
      {!entry && hadDraft && (
        <div class="row between small" style="margin:-4px 0 8px">
          <span class="faint">Picked up your draft</span>
          <button type="button" class="faint small" onClick={discard}>
            Start fresh
          </button>
        </div>
      )}
      <input class="input title bare" placeholder="Title (optional)" value={f.title ?? ''} onInput={(e) => setF({ ...f, title: (e.target as HTMLInputElement).value || null })} />
      {!entry && !f.body && (
        <button type="button" class="faint small" style="margin:4px 2px 10px;text-align:left" onClick={() => setPrompt(PROMPTS[(PROMPTS.indexOf(prompt) + 1) % PROMPTS.length])}>
          {prompt} <span style="color:var(--lilac)">another</span>
        </button>
      )}
      {entry && isAi(entry) && <p class="by-ai-note small">Gemini wrote this summary from your notes. Edit anything that’s off.</p>}
      <textarea class="input tall" placeholder="Write freely…" value={f.body ?? ''} onInput={(e) => setF({ ...f, body: (e.target as HTMLTextAreaElement).value })} />
      <div class="field" style="margin-top:14px">
        <span>Mood (optional)</span>
        <ScalePicker value={f.mood ?? null} onChange={(v) => setF({ ...f, mood: f.mood === v ? null : v })} />
      </div>
      <div class="chips" style="margin-bottom:16px">
        {areas.map((a) => (
          <button type="button" class={`chip ${f.area_id === a.id ? 'on' : ''}`} style={`--c:${a.color}`} onClick={() => setF({ ...f, area_id: f.area_id === a.id ? null : a.id })}>
            <i class="dot" style={`background:${a.color}`} />
            {a.name}
          </button>
        ))}
      </div>
      <button type="button" class="btn primary block" onClick={save}>
        Save
      </button>
      {entry && (
        <button type="button" class="btn ghost danger block" style="margin-top:8px" onClick={del}>
          <Icon name="trash" size={18} /> Delete
        </button>
      )}
    </Sheet>
  )
}

import { fetchJournalDocInfo } from '../lib/drive'
import type { JournalDocInfo } from '../lib/types'

export function Journal() {
  const items = useStore((s) => [...s.journal].sort((a, b) => b.occurred_at.localeCompare(a.occurred_at)))
  const areas = useStore((s) => s.areas.filter((a) => !a.archived))
  const checkins = useStore((s) => s.checkins)
  const drive = useStore((s) => s.drive)
  const [docInfo, setDocInfo] = useState<JournalDocInfo | null>(null)
  const [q, setQ] = useState('')
  const [who, setWho] = useState<'all' | 'nick' | 'ai'>('all')
  const [areaId, setAreaId] = useState<string | null>(null)
  const [moodF, setMoodF] = useState<'all' | 'high' | 'low'>('all')
  const [edit, setEdit] = useState<{ open: boolean; entry: JournalEntry | null }>({ open: false, entry: null })

  useEffect(() => {
    fetchJournalDocInfo().then(setDocInfo).catch(() => {})
  }, [])

  const currentYear = docInfo?.year ?? drive?.journal_year ?? new Date().getFullYear()
  const docUrl = docInfo?.url ?? drive?.journal_url ?? null
  const both = items.some(isAi) && items.some((j) => !isAi(j))
  const shown = items
    .filter((j) => who === 'all' || (who === 'ai') === isAi(j))
    .filter((j) => !areaId || j.area_id === areaId)
    .filter((j) => moodF === 'all' || (j.mood != null && (moodF === 'high' ? j.mood >= 7 : j.mood <= 4)))
    .filter((j) => !q || `${j.title ?? ''} ${j.body}`.toLowerCase().includes(q.toLowerCase()))
  const reflections = checkins.filter((c) => c.kind === 'night' && (c.reflection || c.win)).sort((a, b) => b.day.localeCompare(a.day)).slice(0, 5)
  return (
    <>
      <PageHead
        title="Journal"
        sub={`Mirrors to Ariadne / Records / Journal / ${currentYear} Journal`}
        icon="book"
        color="var(--mint)"
        action={
          <div class="row" style="gap:6px">
            {docUrl && (
              <a class="btn ghost sm" href={docUrl} target="_blank" rel="noopener noreferrer" title={`Open ${currentYear} Journal in Google Docs`}>
                <Icon name="external" size={14} />
                <span class="hide-sm">{currentYear} Doc</span>
              </a>
            )}
            <button type="button" class="icon-btn" aria-label="New entry" onClick={() => setEdit({ open: true, entry: null })}>
              <Icon name="plus" />
            </button>
          </div>
        }
      />
      <div class="vault-strip" style="margin-bottom:12px">
        <span class="m-ico" style="--c:var(--mint)"><Icon name="book" size={16} /></span>
        <div class="grow" style="min-width:0">
          <div class="small w6">{currentYear} Journal</div>
          <div class="faint tiny">Ariadne / Records / Journal · Auto-rolls over to {currentYear + 1} Journal on Jan 1</div>
        </div>
        <div class="row wrap" style="gap:6px">
          {docInfo?.years && docInfo.years.length > 1 && docInfo.years.slice(1, 3).map((y) => (
            <a key={y.id} class="btn ghost sm" href={y.url} target="_blank" rel="noopener noreferrer">
              {y.year}
            </a>
          ))}
          {docUrl ? (
            <a class="btn sm ghost" href={docUrl} target="_blank" rel="noopener noreferrer">
              <Icon name="external" size={13} /> Open Doc
            </a>
          ) : (
            <a class="btn sm ghost" href="#/records/atlas">
              <Icon name="folder" size={13} /> Open Atlas
            </a>
          )}
        </div>
      </div>
      <button type="button" class="card soft prompt" style="width:100%;text-align:left" onClick={() => setEdit({ open: true, entry: null })}>
        <span class="orb">
          <Icon name="sparkle" size={22} />
        </span>
        <span class="grow">
          <h3>Write something</h3>
          <p class="muted small">No rules. A line counts — saves to Ariadne DB &amp; {currentYear} Journal.</p>
        </span>
      </button>
      <div class="grid-2">
        <section class="card">
          {both && (
            <div class="chips" style="margin-bottom:6px">
              {([['all', 'All'], ['nick', 'Mine'], ['ai', 'Gemini’s summaries']] as const).map(([k, l]) => (
                <button type="button" class={`chip ${who === k ? 'on' : ''}`} onClick={() => setWho(k)}>
                  {l}
                </button>
              ))}
            </div>
          )}
          <div class="chips scroll" style="margin-bottom:8px">
            <button type="button" class={`chip small ${moodF === 'high' ? 'on' : ''}`} style="--c:var(--mint)" onClick={() => setMoodF(moodF === 'high' ? 'all' : 'high')}>
              Good mood 7+
            </button>
            <button type="button" class={`chip small ${moodF === 'low' ? 'on' : ''}`} style="--c:var(--coral)" onClick={() => setMoodF(moodF === 'low' ? 'all' : 'low')}>
              Low mood ≤4
            </button>
            {areas.map((ar) => (
              <button type="button" class={`chip small ${areaId === ar.id ? 'on' : ''}`} style={`--c:${ar.color}`} onClick={() => setAreaId(areaId === ar.id ? null : ar.id)}>
                <i class="dot" style={`background:${ar.color}`} />
                {ar.name}
              </button>
            ))}
          </div>
          {items.length > 4 && <input class="input" style="margin-bottom:8px" placeholder="Search entries" value={q} onInput={(e) => setQ((e.target as HTMLInputElement).value)} />}
          {shown.length === 0 ? (
            <p class="empty">{q || who !== 'all' || areaId || moodF !== 'all' ? 'No entries match.' : 'Your entries will live here.'}</p>
          ) : (
            shown.map((j) => {
              const a = areaById(j.area_id)
              const ai = isAi(j)
              const t = ai ? cleanTitle(j) : j.title
              return (
                <div class={`entry ${ai ? 'by-ai' : 'by-me'}`} onClick={() => setEdit({ open: true, entry: j })}>
                  {ai && (
                    <span class="e-badge">
                      <Icon name="sparkle" size={12} /> Gemini’s summary
                    </span>
                  )}
                  {t && <div class="e-title">{t}</div>}
                  <div class="e-body">{j.body}</div>
                  <div class="e-meta">
                    {fmtDay(dayKey(new Date(j.occurred_at)))} · {fmtTime(j.occurred_at)}
                    {j.mood ? ` · mood ${j.mood}` : ''}
                    {a ? ` · ${a.name}` : ''}
                  </div>
                </div>
              )
            })
          )}
        </section>
        {reflections.length > 0 && (
          <section class="card" style="--accent:var(--violet)">
            <div class="card-h">
              <h2>From night check-ins</h2>
            </div>
            {reflections.map((c) => (
              <div class="entry" style="cursor:default">
                {c.win && <div class="e-title">Win: {c.win}</div>}
                {c.reflection && <div class="e-body">{c.reflection}</div>}
                {c.lesson && <div class="e-body">Lesson: {c.lesson}</div>}
                <div class="e-meta">{fmtDay(c.day)}</div>
              </div>
            ))}
          </section>
        )}
      </div>
      <JournalEditor open={edit.open} entry={edit.entry} onClose={() => setEdit({ open: false, entry: null })} />
    </>
  )
}
