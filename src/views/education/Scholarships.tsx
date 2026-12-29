import { useState } from "preact/hooks"
import { useStore } from "../../lib/store"
import { useRows, addRow, patchRow, dropRow } from "../../lib/rows"
import { daysUntil, fmtDay, fmtShort, today } from "../../lib/dates"
import { Icon } from "../../ui/icons"
import { Card, Sheet, Switch } from "../../ui/kit"
import { openTask } from "../Tasks"
import type { Scholarship } from "./types"

export const SCH: Record<Scholarship['status'], [string, string]> = {
  maybe: ['Maybe', 'var(--faint)'],
  to_apply: ['To apply', 'var(--gold)'],
  applied: ['Waiting to hear', 'var(--sky)'],
  awarded: ['Awarded', 'var(--mint)'],
  declined: ['Not this time', 'var(--faint)'],
  missed: ['Missed', 'var(--faint)'],
}
const money = (n: number) => `$${Math.round(n).toLocaleString()}`

export function Scholarships() {
  const rows = useRows<Scholarship>('scholarships')
  const tasks = useStore((s) => s.tasks)
  const [edit, setEdit] = useState<Partial<Scholarship> | null>(null)
  const [confirmDelSch, setConfirmDelSch] = useState(false)
  if (!rows) return <div class="skeleton" />
  const t0 = today()
  const sum = (f: (r: Scholarship) => boolean) => rows.filter(f).reduce((a, r) => a + Number(r.amount ?? 0), 0)
  const potential = sum((r) => ['maybe', 'to_apply', 'applied'].includes(r.status))
  const won = sum((r) => r.status === 'awarded')
  const renewWon = sum((r) => r.status === 'awarded' && !!r.renewable)
  const nextDeadline = rows
    .filter((r) => ['maybe', 'to_apply'].includes(r.status) && r.deadline && r.deadline >= t0)
    .sort((a, b) => a.deadline!.localeCompare(b.deadline!))[0]

  const schTasks = tasks.filter(
    (t) =>
      openTask(t) &&
      /(scholarship|fellowship|tuition|last mile|grant|fafsa)/i.test(`${t.title} ${t.notes ?? ''}`) &&
      !rows.some((r) => t.title.toLowerCase().includes(r.name.toLowerCase().slice(0, 10))),
  )

  const save = async () => {
    if (!edit?.name?.trim()) return
    const { id, ...rest } = edit
    const row = {
      ...rest,
      name: edit.name.trim(),
      amount: edit.amount ?? null,
      amount_note: edit.amount_note?.trim() || null,
      sponsor: edit.sponsor?.trim() || null,
      deadline: edit.deadline || null,
      decision_on: edit.decision_on || null,
      url: edit.url?.trim() || null,
      requirements: edit.requirements?.trim() || null,
      notes: edit.notes?.trim() || null,
      renewable: !!edit.renewable,
      status: edit.status ?? 'to_apply',
    }
    try {
      if (id) await patchRow('scholarships', id, row)
      else await addRow('scholarships', row)
      setEdit(null)
    } catch {
      /* toast shown */
    }
  }

  return (
    <>
      <div class="stats3">
        <div>
          <b>{rows.filter((r) => r.status === 'to_apply').length}</b>
          <span>to apply</span>
        </div>
        <div>
          <b>{rows.filter((r) => r.status === 'applied').length}</b>
          <span>waiting</span>
        </div>
        <div>
          <b style="color:var(--mint)">{money(won)}</b>
          <span>awarded{renewWon > 0 ? ` (${money(renewWon)} ren.)` : ''}</span>
        </div>
      </div>

      {(potential > 0 || nextDeadline) && (
        <div class="row between wrap" style="margin:-4px 4px 12px;gap:8px">
          {potential > 0 && <span class="muted small">{money(potential)} possible across open applications.</span>}
          {nextDeadline && (
            <span class="pill" style={`--c:${daysUntil(nextDeadline.deadline!) <= 14 ? 'var(--coral)' : 'var(--lilac)'}`}>
              Next deadline {fmtShort(nextDeadline.deadline!)} ({daysUntil(nextDeadline.deadline!)}d)
            </span>
          )}
        </div>
      )}

      {schTasks.length > 0 && (
        <Card title="From your tasks" icon="tasks" accent="var(--gold)">
          {schTasks.map((t) => (
            <div class="edu-row" style="gap:10px">
              <span class="grow" style="min-width:0">
                <div>{t.title}</div>
                <div class="faint tiny">{[t.due_date ? `due ${fmtDay(t.due_date)}` : null, t.notes].filter(Boolean).join(' · ')}</div>
              </span>
              <button
                type="button"
                class="btn sm"
                onClick={() =>
                  setEdit({
                    name: t.title,
                    deadline: t.due_date ?? null,
                    notes: t.notes ?? null,
                    status: 'to_apply',
                    renewable: false,
                  })
                }
              >
                Track
              </button>
            </div>
          ))}
        </Card>
      )}

      {(['to_apply', 'applied', 'maybe', 'awarded', 'declined', 'missed'] as const).map((st) => {
        const g = rows.filter((r) => r.status === st)
        return g.length ? (
          <Card title={SCH[st][0]} accent={SCH[st][1]}>
            {g.map((r) => {
              const dLeft = r.deadline ? daysUntil(r.deadline) : null
              const urgent = dLeft != null && dLeft >= 0 && dLeft <= 14 && (st === 'to_apply' || st === 'maybe')
              return (
                <div
                  class="req"
                  role="button"
                  tabIndex={0}
                  onClick={() => { setConfirmDelSch(false); setEdit(r) }}
                  onKeyDown={(e) => {
                    if (e.target !== e.currentTarget) return
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault()
                      setConfirmDelSch(false)
                      setEdit(r)
                    }
                  }}
                  style="cursor:pointer"
                >
                  <span class="grow" style="min-width:0">
                    <div class="row wrap" style="gap:6px">
                      <span>{r.name}</span>
                      {urgent && (
                        <span class="pill" style="--c:var(--coral);font-size:11px;padding:1px 7px">
                          Due in {dLeft}d
                        </span>
                      )}
                    </div>
                    <div class="faint small">
                      {[r.sponsor, r.deadline ? `due ${fmtDay(r.deadline)}` : null, r.decision_on ? `decision ${fmtDay(r.decision_on)}` : null, r.renewable ? 'renewable' : null]
                        .filter(Boolean)
                        .join(' · ')}
                    </div>
                    {(r.requirements || r.notes) && <div class="faint tiny ellipsis">{r.requirements || r.notes}</div>}
                  </span>
                  {r.url && (
                    <a
                      class="icon-btn sm"
                      href={r.url}
                      target="_blank"
                      rel="noopener noreferrer"
                      aria-label={`Open ${r.name} portal`}
                      onClick={(e) => e.stopPropagation()}
                    >
                      <Icon name="link" size={14} />
                    </a>
                  )}
                  <span class="small">{r.amount ? money(r.amount) : r.amount_note ?? '–'}</span>
                </div>
              )
            })}
          </Card>
        ) : null
      })}

      <button type="button" class="btn block" onClick={() => setEdit({ status: 'to_apply', renewable: false })}>
        <Icon name="plus" size={18} />
        Add a scholarship
      </button>

      <Sheet open={!!edit} onClose={() => setEdit(null)} title={edit?.id ? 'Scholarship' : 'New scholarship'}>
        {edit && (
          <>
            <label class="field">
              <span>Name</span>
              <input class="input" value={edit.name ?? ''} onInput={(e) => setEdit({ ...edit, name: (e.target as HTMLInputElement).value })} />
            </label>
            <div class="row">
              <label class="field grow">
                <span>Amount ($)</span>
                <input
                  class="input"
                  type="number"
                  inputMode="decimal"
                  value={edit.amount ?? ''}
                  onInput={(e) => setEdit({ ...edit, amount: (e.target as HTMLInputElement).value ? Number((e.target as HTMLInputElement).value) : null })}
                />
              </label>
              <label class="field grow">
                <span>Amount note</span>
                <input class="input" placeholder="$2,000/semester" value={edit.amount_note ?? ''} onInput={(e) => setEdit({ ...edit, amount_note: (e.target as HTMLInputElement).value || null })} />
              </label>
            </div>
            <div class="row">
              <label class="field grow">
                <span>Deadline</span>
                <input class="input" type="date" value={edit.deadline ?? ''} onInput={(e) => setEdit({ ...edit, deadline: (e.target as HTMLInputElement).value || null })} />
              </label>
              <label class="field grow">
                <span>Decision date</span>
                <input class="input" type="date" value={edit.decision_on ?? ''} onInput={(e) => setEdit({ ...edit, decision_on: (e.target as HTMLInputElement).value || null })} />
              </label>
            </div>
            <label class="field">
              <span>Sponsor</span>
              <input class="input" value={edit.sponsor ?? ''} onInput={(e) => setEdit({ ...edit, sponsor: (e.target as HTMLInputElement).value || null })} />
            </label>
            <label class="field">
              <span>Application URL</span>
              <input class="input" type="url" placeholder="https://…" value={edit.url ?? ''} onInput={(e) => setEdit({ ...edit, url: (e.target as HTMLInputElement).value || null })} />
            </label>
            <label class="field">
              <span>Requirements</span>
              <input class="input" placeholder="Essay, 2 letters, GPA 3.5+" value={edit.requirements ?? ''} onInput={(e) => setEdit({ ...edit, requirements: (e.target as HTMLInputElement).value || null })} />
            </label>
            <div class="field">
              <span>Status</span>
              <div class="chips">
                {(Object.keys(SCH) as Scholarship['status'][]).map((s) => (
                  <button type="button" class={`chip ${(edit.status ?? 'to_apply') === s ? 'on' : ''}`} style={`--c:${SCH[s][1]}`} onClick={() => setEdit({ ...edit, status: s })}>
                    {SCH[s][0]}
                  </button>
                ))}
              </div>
            </div>
            <div class="row between" style="margin:4px 2px 14px">
              <span>Renewable</span>
              <Switch label="Renewable" on={!!edit.renewable} onChange={(v) => setEdit({ ...edit, renewable: v })} />
            </div>
            <label class="field">
              <span>Notes</span>
              <textarea class="input" rows={2} value={edit.notes ?? ''} onInput={(e) => setEdit({ ...edit, notes: (e.target as HTMLTextAreaElement).value || null })} />
            </label>
            <button type="button" class="btn primary block" onClick={save}>
              Save
            </button>
            {edit.id && !confirmDelSch && (
              <button
                type="button"
                class="btn ghost danger block"
                style="margin-top:8px"
                onClick={() => setConfirmDelSch(true)}
              >
                <Icon name="trash" size={18} /> Delete
              </button>
            )}
            {edit.id && confirmDelSch && (
              <div class="card" style="margin-top:10px;padding:12px;border-color:var(--danger)">
                <p class="small" style="margin:0 0 10px">Delete this scholarship?</p>
                <div class="row" style="gap:8px;justify-content:flex-end">
                  <button type="button" class="btn ghost sm" onClick={() => setConfirmDelSch(false)}>Cancel</button>
                  <button
                    type="button"
                    class="btn primary sm"
                    style="background:var(--danger);color:var(--on-accent)"
                    onClick={async () => {
                      const id = edit.id!
                      setConfirmDelSch(false)
                      setEdit(null)
                      try {
                        await dropRow('scholarships', id)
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
