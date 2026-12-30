import { useState } from "preact/hooks"
import { toast } from "../../lib/store"
import { useRows, addRow, patchRow, dropRow } from "../../lib/rows"
import { Icon } from "../../ui/icons"
import { Card, Sheet, ProgressRing, haptic } from "../../ui/kit"
import { type HistCourse, type Req, type School, gpa, norm, termRank } from "./types"

const ST: Record<Req['status'], [string, string]> = {
  done: ['Done', 'var(--mint)'],
  waived: ['Waived', 'var(--mint)'],
  in_progress: ['In progress', 'var(--sky)'],
  planned: ['Planned', 'var(--lilac)'],
  needed: ['Still needed', 'var(--faint)'],
  pending: ['Not on audit yet', 'var(--gold)'],
  open: ['To sort out', 'var(--gold)'],
}

export function Journey({ reqs }: { reqs: Req[] }) {
  const schools = useRows<School>('edu_schools')
  const hist = useRows<HistCourse>('edu_courses')
  const items = reqs.filter((r) => r.grp !== 'Open items')
  const sum = (f: (r: Req) => boolean) => items.filter(f).reduce((a, r) => a + Number(r.credits ?? 0), 0)
  const done = sum((r) => r.status === 'done' || r.status === 'waived')
  const now = sum((r) => r.status === 'in_progress')
  const later = sum((r) => r.status === 'planned' || r.status === 'pending')
  const need = sum((r) => r.status === 'needed')
  const total = done + now + later + need
  if (!total) return null
  const college = (schools ?? []).filter((s) => s.kind !== 'high_school')
  const past = (hist ?? []).filter((h) => college.some((s) => s.id === h.school_id))
  const g = gpa(past)
  const seg = (v: number, c: string) => <i style={`width:${(v / total) * 100}%;background:${c}`} />
  return (
    <section class="card">
      <div class="row between">
        <h2>{Math.round(((done + now) / total) * 100)}% of the way</h2>
        <a class="faint small" href="#/school/history">
          History
        </a>
      </div>
      <div class="stackbar" style="margin:12px 0 8px">
        {seg(done, 'var(--mint)')}
        {seg(now, 'var(--sky)')}
        {seg(later, 'var(--lilac)')}
      </div>
      <div class="legend">
        <span><i class="dot" style="background:var(--mint)" />{done} done</span>
        <span><i class="dot" style="background:var(--sky)" />{now} this term</span>
        <span><i class="dot" style="background:var(--lilac)" />{later} planned</span>
        <span><i class="dot" style="background:var(--faint)" />{need} to go</span>
      </div>
      {(past.length > 0 || g != null) && (
        <p class="faint small" style="margin-top:8px">
          {past.length} college courses behind you{g != null ? `, ${g.toFixed(2)} GPA across them` : ''}.
        </p>
      )}
    </section>
  )
}

// ---------- one class ----------

export function Degree() {
  const reqs = useRows<Req>('degree_reqs')
  const initialProg = (() => {
    const q = location.hash.split('?')[1]
    return q ? new URLSearchParams(q).get('prog') : null
  })()
  const [pick, setProg] = useState<string | null>(initialProg)
  const [by, setBy] = useState<'group' | 'term'>('group')
  const [filterSt, setFilterSt] = useState<'all' | 'remaining' | 'in_progress' | 'planned' | 'done'>('all')
  const [q, setQ] = useState('')
  const [open, setOpen] = useState<Partial<Req> | null>(null)
  const [confirmDelReq, setConfirmDelReq] = useState(false)

  if (!reqs) return <div class="skeleton" />

  const programs = [...new Set(reqs.map((r) => r.program).filter(Boolean))]
  const prog = pick && programs.includes(pick) ? pick : programs[0] ?? 'B.S. Engineering'

  // Detect course codes shared across multiple programs (e.g. ENGR 330, MATH 215)
  const codeProgs = new Map<string, Set<string>>()
  for (const r of reqs) {
    if (!r.code) continue
    const k = norm(r.code.split('/')[0])
    if (!k) continue
    const set = codeProgs.get(k) ?? new Set()
    set.add(r.program)
    codeProgs.set(k, set)
  }

  const progStats = (p: string) => {
    const list = reqs.filter((r) => r.program === p && r.grp !== 'Open items')
    const d = list.filter((r) => r.status === 'done' || r.status === 'waived').reduce((a, r) => a + Number(r.credits ?? 0), 0)
    const tot = list.reduce((a, r) => a + Number(r.credits ?? 0), 0)
    return { done: d, total: tot }
  }

  const rows = reqs.filter((r) => r.program === prog)
  const items = rows.filter((r) => r.grp !== 'Open items')
  const todo = rows.filter((r) => r.grp === 'Open items' && r.status !== 'done')
  const sum = (f: (r: Req) => boolean) => items.filter(f).reduce((a, r) => a + Number(r.credits ?? 0), 0)
  const done = sum((r) => r.status === 'done' || r.status === 'waived')
  const inprog = sum((r) => r.status === 'in_progress')
  const plan = sum((r) => r.status === 'planned' || r.status === 'pending')
  const need = sum((r) => r.status === 'needed')
  const total = done + inprog + plan + need || 1
  const pct = Math.round(((done + inprog) / total) * 100)

  const scheduledTerms = [...new Set(items.filter((r) => r.term && r.status !== 'done' && r.status !== 'waived').map((r) => r.term!))].sort((a, b) =>
    termRank(a).localeCompare(termRank(b)),
  )
  const projectedFinish = scheduledTerms.length ? scheduledTerms[scheduledTerms.length - 1] : null

  const matchesFilter = (r: Req) => {
    if (filterSt === 'done' && r.status !== 'done' && r.status !== 'waived') return false
    if (filterSt === 'in_progress' && r.status !== 'in_progress') return false
    if (filterSt === 'planned' && r.status !== 'planned' && r.status !== 'pending') return false
    if (filterSt === 'remaining' && (r.status === 'done' || r.status === 'waived')) return false
    const query = q.trim().toLowerCase()
    if (!query) return true
    return [r.code, r.title, r.grp, r.term, r.notes].some((x) => x?.toLowerCase().includes(query))
  }

  const keyOf = (r: Req) => (by === 'group' ? r.grp : r.status === 'done' || r.status === 'waived' ? 'Done' : r.term ?? 'Not scheduled')
  const order = (k: string) => (k === 'Done' ? '0' : k === 'Not scheduled' ? '99999' : termRank(k))

  const groups = new Map<string, Req[]>()
  for (const r of items.filter(matchesFilter)) groups.set(keyOf(r), [...(groups.get(keyOf(r)) ?? []), r])
  const keys = [...groups.keys()]
  if (by === 'term') keys.sort((a, b) => order(a).localeCompare(order(b)))

  const termLoads = by === 'term'
    ? scheduledTerms.map((tm) => ({
        term: tm,
        cr: items.filter((r) => r.term === tm && r.status !== 'done' && r.status !== 'waived').reduce((a, r) => a + Number(r.credits ?? 0), 0),
      }))
    : []
  const maxTermCr = Math.max(18, ...termLoads.map((x) => x.cr))

  async function saveReq() {
    if (!open?.title?.trim()) return
    const payload = {
      program: open.program || prog || 'B.S. Engineering',
      grp: open.grp?.trim() || 'Major core',
      code: open.code?.trim() || null,
      title: open.title.trim(),
      credits: open.credits ?? null,
      status: open.status ?? 'needed',
      term: open.term?.trim() || null,
      grade: open.grade?.trim() || null,
      notes: open.notes?.trim() || null,
      sort: open.sort ?? reqs!.length + 1,
    }
    if (open.id) await patchRow('degree_reqs', open.id, payload).catch(() => {})
    else await addRow('degree_reqs', payload).catch(() => {})
    setOpen(null)
  }

  return (
    <>
      {programs.length > 1 && (
        <div class="chips" style="margin-bottom:12px">
          {programs.map((p) => {
            const st = progStats(p)
            return (
              <button type="button" class={`chip ${prog === p ? 'on' : ''}`} onClick={() => setProg(p)}>
                {p} · {st.done}/{st.total} cr
              </button>
            )
          })}
        </div>
      )}

      <section class="card edu-hero">
        <div class="row" style="gap:16px;align-items:center">
          <ProgressRing
            value={done + inprog}
            max={total}
            size={84}
            stroke={8}
            color="var(--mint)"
            label={`${prog} progress`}
            valueText={`${done} of ${total} credits done, ${inprog} in progress`}
          >
            <b style="font-size:18px">{pct}%</b>
            <span class="faint tiny">incl. term</span>
          </ProgressRing>
          <div class="grow" style="min-width:0">
            <h2>{done} of {total} credits</h2>
            <p class="muted small" style="margin-top:2px">
              {total - done} cr left{projectedFinish ? ` · target finish ${projectedFinish}` : ''}
            </p>
            <div class="sbar stackbar" style="margin:10px 0 8px">
              {[
                [done, 'var(--mint)'],
                [inprog, 'var(--sky)'],
                [plan, 'var(--lilac)'],
                [need, 'var(--surface-3)'],
              ].map(([v, c]) => (
                <i style={`width:${(Number(v) / total) * 100}%;background:${c}`} />
              ))}
            </div>
            <div class="legend" style="margin-top:4px;gap:10px">
              {[
                ['Done', done, 'var(--mint)'],
                ['In progress', inprog, 'var(--sky)'],
                ['Planned', plan, 'var(--lilac)'],
                ['Needed', need, 'var(--faint)'],
              ].map(([l, v, c]) => (
                <span>
                  <i class="dot" style={`background:${c}`} />
                  {l} {v}
                </span>
              ))}
            </div>
          </div>
        </div>
      </section>

      {todo.length > 0 && (
        <Card title="To sort out" icon="bolt" accent="var(--gold)">
          {todo.map((r) => (
            <div
              class="req tap"
              role="button"
              tabIndex={0}
              onClick={() => { setConfirmDelReq(false); setOpen(r) }}
              onKeyDown={(e) => {
                if (e.target !== e.currentTarget) return
                if (e.key === 'Enter' || e.key === ' ') {
                  e.preventDefault()
                  setConfirmDelReq(false)
                  setOpen(r)
                }
              }}
            >
              <button
                type="button"
                class="check sm"
                aria-label={`Mark ${r.title} sorted`}
                onClick={(e) => {
                  e.stopPropagation()
                  haptic()
                  patchRow('degree_reqs', r.id, { status: 'done' })
                    .then(() => toast(`Sorted: ${r.title}`))
                    .catch(() => {})
                }}
              />
              <span class="grow" style="min-width:0">
                <div>{r.title}</div>
                {r.notes && <div class="faint small">{r.notes}</div>}
              </span>
              <Icon name="chev" size={16} />
            </div>
          ))}
        </Card>
      )}

      <div class="row between wrap" style="margin:4px 0 10px;gap:8px">
        <div class="chips">
          <button type="button" class={`chip ${by === 'group' ? 'on' : ''}`} onClick={() => setBy('group')}>
            By requirement
          </button>
          <button type="button" class={`chip ${by === 'term' ? 'on' : ''}`} onClick={() => setBy('term')}>
            By term
          </button>
        </div>
        <button
          type="button"
          class="btn ghost sm"
          onClick={() => { setConfirmDelReq(false); setOpen({ program: prog || 'B.S. Engineering', grp: 'Major core', status: 'needed', credits: 3 }) }}
        >
          <Icon name="plus" size={15} /> Add
        </button>
      </div>

      <div class="row wrap" style="gap:8px;margin-bottom:12px">
        <input
          class="input grow"
          type="search"
          placeholder="Filter course code, title, or notes…"
          value={q}
          onInput={(e) => setQ((e.target as HTMLInputElement).value)}
          style="min-width:180px;padding:9px 12px"
        />
        <div class="chips" style="flex-wrap:wrap">
          {([
            ['all', 'All'],
            ['remaining', 'Remaining'],
            ['in_progress', 'In progress'],
            ['planned', 'Planned'],
            ['done', 'Done'],
          ] as const).map(([k, lbl]) => (
            <button type="button" class={`chip small ${filterSt === k ? 'on' : ''}`} onClick={() => setFilterSt(k)}>
              {lbl}
            </button>
          ))}
        </div>
      </div>

      {by === 'term' && termLoads.length > 0 && (
        <section class="card" style="padding:12px 14px">
          <div class="faint tiny" style="margin-bottom:8px">
            Credits per upcoming term (flagging 16+ cr loads)
          </div>
          <div class="term-bars">
            {termLoads.map((tl) => {
              const heavy = tl.cr >= 16
              return (
                <div class="term-bar-row">
                  <span class="small muted">{tl.term}</span>
                  <span class="progress grow">
                    <i style={`width:${Math.min(100, (tl.cr / maxTermCr) * 100)}%;background:${heavy ? 'var(--gold)' : 'var(--lilac)'}`} />
                  </span>
                  <span class="small" style={heavy ? 'color:var(--gold-text);font-weight:650' : undefined}>
                    {tl.cr} cr
                  </span>
                </div>
              )
            })}
          </div>
        </section>
      )}

      {keys.map((k) => {
        const g = groups.get(k)!
        const cr = g.reduce((a, r) => a + Number(r.credits ?? 0), 0)
        const gDone = g.filter((r) => r.status === 'done' || r.status === 'waived').reduce((a, r) => a + Number(r.credits ?? 0), 0)
        const allDone = g.every((r) => r.status === 'done' || r.status === 'waived')
        const shouldOpen = !allDone || !!q.trim() || filterSt === 'done'
        return (
          <details class="acc" open={shouldOpen}>
            <summary>
              <span class="acc-title">{k}</span>
              <span class="faint small" style="margin-left:auto">
                {allDone ? `✓ ${cr} cr` : `${gDone}/${cr} cr`}
              </span>
            </summary>
            <div class="acc-body">
              {g.map((r) => {
                const isShared = r.code ? (codeProgs.get(norm(r.code.split('/')[0]))?.size ?? 0) > 1 : false
                return (
                  <button type="button" class="req" onClick={() => setOpen(r)}>
                    <i class="dot" style={`background:${ST[r.status][1]}`} />
                    <span class="grow" style="min-width:0">
                      <div>
                        {r.code ? <b>{r.code} </b> : null}
                        <span class={r.status === 'done' || r.status === 'waived' ? 'faint' : 'muted'}>{r.title}</span>
                        {isShared && <span class="pill quiet" style="margin-left:6px;padding:1px 6px;font-size:10.5px">Shared</span>}
                      </div>
                      {(by === 'group' && r.term && r.status !== 'done') || r.grade || r.notes ? (
                        <div class="faint tiny ellipsis">
                          {[by === 'group' && r.status !== 'done' ? r.term : null, r.grade ? `Grade ${r.grade}` : null, r.notes].filter(Boolean).join(' · ')}
                        </div>
                      ) : null}
                    </span>
                    <span class="faint small">{r.credits ? `${r.credits}` : ''}</span>
                  </button>
                )
              })}
            </div>
          </details>
        )
      })}

      {!keys.length && (
        <div class="card soft">
          <p class="muted small">No requirements match that filter.</p>
        </div>
      )}

      <p class="faint tiny" style="margin:4px 6px 16px">
        Built from your degree plan ({programs.join(' + ')}). Tap a row to update status, term, or grade.
      </p>

      <Sheet open={!!open} onClose={() => setOpen(null)} title={open?.id ? open?.code || 'Requirement' : 'Add requirement'}>
        {open && (
          <>
            <label class="field">
              <span>Program</span>
              <input class="input" value={open.program ?? ''} onInput={(e) => setOpen({ ...open, program: (e.target as HTMLInputElement).value })} />
            </label>
            <div class="row">
              <label class="field" style="width:38%">
                <span>Code</span>
                <input class="input" placeholder="ECE 3300" value={open.code ?? ''} onInput={(e) => setOpen({ ...open, code: (e.target as HTMLInputElement).value || null })} />
              </label>
              <label class="field grow">
                <span>Group</span>
                <input class="input" placeholder="Major core" value={open.grp ?? ''} onInput={(e) => setOpen({ ...open, grp: (e.target as HTMLInputElement).value })} />
              </label>
            </div>
            <label class="field">
              <span>Title</span>
              <input class="input" value={open.title ?? ''} onInput={(e) => setOpen({ ...open, title: (e.target as HTMLInputElement).value })} />
            </label>
            <div class="row">
              <label class="field grow">
                <span>Credits</span>
                <input
                  class="input"
                  type="number"
                  inputMode="decimal"
                  value={open.credits ?? ''}
                  onInput={(e) => setOpen({ ...open, credits: (e.target as HTMLInputElement).value ? Number((e.target as HTMLInputElement).value) : null })}
                />
              </label>
              <label class="field grow">
                <span>Term</span>
                <input class="input" placeholder="Fall 2027" value={open.term ?? ''} onInput={(e) => setOpen({ ...open, term: (e.target as HTMLInputElement).value || null })} />
              </label>
              <label class="field" style="width:24%">
                <span>Grade</span>
                <input class="input" placeholder="A" value={open.grade ?? ''} onInput={(e) => setOpen({ ...open, grade: (e.target as HTMLInputElement).value || null })} />
              </label>
            </div>
            <div class="field">
              <span>Status</span>
              <div class="chips">
                {(Object.keys(ST) as Req['status'][])
                  .filter((s) => (open.grp === 'Open items' ? s === 'open' || s === 'done' : s !== 'open'))
                  .map((s) => (
                    <button type="button" class={`chip ${open.status === s ? 'on' : ''}`} style={`--c:${ST[s][1]}`} onClick={() => setOpen({ ...open, status: s })}>
                      {s === 'done' && open.grp === 'Open items' ? 'Sorted' : ST[s][0]}
                    </button>
                  ))}
              </div>
            </div>
            <label class="field">
              <span>Notes</span>
              <textarea class="input" rows={2} value={open.notes ?? ''} onInput={(e) => setOpen({ ...open, notes: (e.target as HTMLTextAreaElement).value || null })} />
            </label>
            <button type="button" class="btn primary block" onClick={saveReq}>
              Save
            </button>
            {open.id && !confirmDelReq && (
              <button
                type="button"
                class="btn ghost danger block"
                style="margin-top:8px"
                onClick={() => setConfirmDelReq(true)}
              >
                <Icon name="trash" size={18} /> Delete
              </button>
            )}
            {open.id && confirmDelReq && (
              <div class="card" style="margin-top:10px;padding:12px;border-color:var(--danger)">
                <p class="small" style="margin:0 0 10px">Delete this requirement?</p>
                <div class="row" style="gap:8px;justify-content:flex-end">
                  <button type="button" class="btn ghost sm" onClick={() => setConfirmDelReq(false)}>Cancel</button>
                  <button
                    type="button"
                    class="btn primary sm"
                    style="background:var(--danger);color:var(--on-accent)"
                    onClick={async () => {
                      const id = open.id!
                      setConfirmDelReq(false)
                      setOpen(null)
                      try {
                        await dropRow('degree_reqs', id)
                      } catch {
                        /* toast shown */
                      }
                    }}
                  >
                    Delete
                  </button>
                </div>
              </div>
            )}
          </>
        )}
      </Sheet>
    </>
  )
}

// ---------- history ----------
