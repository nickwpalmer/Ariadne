import { useEffect, useState } from "preact/hooks"
import { toast } from "../../lib/store"
import { useRows, addRow, patchRow, dropRow } from "../../lib/rows"
import { Icon } from "../../ui/icons"
import { Card, Sheet } from "../../ui/kit"
import { type Course, type School, type HistCourse, gpa } from "./types"

function SchoolEditSheet({ value, onClose }: { value: Partial<School> | null; onClose: () => void }) {
  const schools = useRows<School>('edu_schools') ?? []
  const [f, setF] = useState<Partial<School> | null>(null)
  useEffect(() => {
    setF(value ? { kind: 'university', ...value } : null)
  }, [value])
  if (!value || !f) return <Sheet open={false} onClose={onClose}>{null}</Sheet>

  async function save() {
    if (!f?.name?.trim()) return
    const payload = {
      name: f.name.trim(),
      kind: f.kind || 'university',
      started: f.started?.trim() || null,
      ended: f.ended?.trim() || null,
      credential: f.credential?.trim() || null,
      honors: f.honors?.trim() || null,
      gpa: f.gpa != null && f.gpa !== ('' as unknown) ? Number(f.gpa) : null,
      credits: f.credits != null && f.credits !== ('' as unknown) ? Number(f.credits) : null,
      notes: f.notes?.trim() || null,
      sort: f.sort ?? schools.length,
    }
    try {
      if (f.id) await patchRow('edu_schools', f.id, payload)
      else await addRow('edu_schools', payload)
      toast('School saved')
      onClose()
    } catch {
      /* toast shown */
    }
  }

  return (
    <Sheet open={!!value} onClose={onClose} title={f.id ? f.name || 'Edit school' : 'Add school'}>
      <label class="field">
        <span>School name</span>
        <input class="input" value={f.name ?? ''} onInput={(e) => setF({ ...f, name: (e.target as HTMLInputElement).value })} />
      </label>
      <div class="row">
        <label class="field grow">
          <span>Started</span>
          <input class="input" placeholder="Fall 2026" value={f.started ?? ''} onInput={(e) => setF({ ...f, started: (e.target as HTMLInputElement).value || null })} />
        </label>
        <label class="field grow">
          <span>Ended</span>
          <input class="input" placeholder="Current if blank" value={f.ended ?? ''} onInput={(e) => setF({ ...f, ended: (e.target as HTMLInputElement).value || null })} />
        </label>
      </div>
      <label class="field">
        <span>Degree / credential</span>
        <input class="input" value={f.credential ?? ''} onInput={(e) => setF({ ...f, credential: (e.target as HTMLInputElement).value || null })} />
      </label>
      <label class="field">
        <span>Honors</span>
        <input class="input" value={f.honors ?? ''} onInput={(e) => setF({ ...f, honors: (e.target as HTMLInputElement).value || null })} />
      </label>
      <div class="row">
        <label class="field grow">
          <span>GPA</span>
          <input
            class="input"
            type="number"
            step="0.01"
            inputMode="decimal"
            value={f.gpa ?? ''}
            onInput={(e) => setF({ ...f, gpa: (e.target as HTMLInputElement).value ? Number((e.target as HTMLInputElement).value) : null })}
          />
        </label>
        <label class="field grow">
          <span>Credits</span>
          <input
            class="input"
            type="number"
            step="0.5"
            inputMode="decimal"
            value={f.credits ?? ''}
            onInput={(e) => setF({ ...f, credits: (e.target as HTMLInputElement).value ? Number((e.target as HTMLInputElement).value) : null })}
          />
        </label>
      </div>
      <label class="field">
        <span>Notes</span>
        <textarea class="input" rows={2} value={f.notes ?? ''} onInput={(e) => setF({ ...f, notes: (e.target as HTMLTextAreaElement).value || null })} />
      </label>
      <button type="button" class="btn primary block" onClick={save}>
        Save
      </button>
    </Sheet>
  )
}

function HistCourseSheet({ value, schools, onClose }: { value: Partial<HistCourse> | null; schools: School[]; onClose: () => void }) {
  const [f, setF] = useState<Partial<HistCourse> | null>(null)
  const [confirmDelete, setConfirmDelete] = useState(false)
  useEffect(() => {
    setF(value ? { term_order: 10, credits: 3, ...value } : null)
    setConfirmDelete(false)
  }, [value])
  if (!value || !f) return <Sheet open={false} onClose={onClose}>{null}</Sheet>

  async function save() {
    if (!f?.title?.trim() || !f.school_id || !f.term?.trim()) return
    const payload = {
      school_id: f.school_id,
      term: f.term.trim(),
      term_order: Number(f.term_order ?? 10),
      code: f.code?.trim() || null,
      title: f.title.trim(),
      credits: f.credits != null && f.credits !== ('' as unknown) ? Number(f.credits) : null,
      grade: f.grade?.trim().toUpperCase() || null,
      note: f.note?.trim() || null,
    }
    try {
      if (f.id) await patchRow('edu_courses', f.id, payload)
      else await addRow('edu_courses', payload)
      toast('Transcript entry saved')
      onClose()
    } catch {
      /* toast shown */
    }
  }

  return (
    <Sheet open={!!value} onClose={onClose} title={f.id ? 'Edit past course' : 'Add past course'}>
      <label class="field">
        <span>School</span>
        <select class="input" value={f.school_id ?? ''} onChange={(e) => setF({ ...f, school_id: (e.target as HTMLSelectElement).value })}>
          {schools.map((s) => (
            <option value={s.id}>{s.name}</option>
          ))}
        </select>
      </label>
      <div class="row">
        <label class="field grow">
          <span>Term</span>
          <input class="input" placeholder="Summer 2026" value={f.term ?? ''} onInput={(e) => setF({ ...f, term: (e.target as HTMLInputElement).value })} />
        </label>
        <label class="field" style="width:28%">
          <span>Order</span>
          <input
            class="input"
            type="number"
            value={f.term_order ?? 10}
            onInput={(e) => setF({ ...f, term_order: Number((e.target as HTMLInputElement).value) || 0 })}
          />
        </label>
      </div>
      <div class="row">
        <label class="field" style="width:36%">
          <span>Code</span>
          <input class="input" placeholder="CHE 1510" value={f.code ?? ''} onInput={(e) => setF({ ...f, code: (e.target as HTMLInputElement).value || null })} />
        </label>
        <label class="field grow">
          <span>Course title</span>
          <input class="input" value={f.title ?? ''} onInput={(e) => setF({ ...f, title: (e.target as HTMLInputElement).value })} />
        </label>
      </div>
      <div class="row">
        <label class="field grow">
          <span>Credits</span>
          <input
            class="input"
            type="number"
            step="0.5"
            inputMode="decimal"
            value={f.credits ?? ''}
            onInput={(e) => setF({ ...f, credits: (e.target as HTMLInputElement).value ? Number((e.target as HTMLInputElement).value) : null })}
          />
        </label>
        <label class="field grow">
          <span>Grade</span>
          <input class="input" placeholder="A" value={f.grade ?? ''} onInput={(e) => setF({ ...f, grade: (e.target as HTMLInputElement).value || null })} />
        </label>
      </div>
      <button type="button" class="btn primary block" onClick={save}>
        Save
      </button>
      {f.id && !confirmDelete && (
        <button
          type="button"
          class="btn ghost danger block"
          style="margin-top:8px"
          onClick={() => setConfirmDelete(true)}
        >
          <Icon name="trash" size={18} /> Delete
        </button>
      )}
      {f.id && confirmDelete && (
        <div class="card" style="margin-top:10px;padding:12px;border-color:var(--danger)">
          <p class="small" style="margin:0 0 10px">Delete this transcript entry?</p>
          <div class="row" style="gap:8px;justify-content:flex-end">
            <button type="button" class="btn ghost sm" onClick={() => setConfirmDelete(false)}>Cancel</button>
            <button
              type="button"
              class="btn primary sm"
              style="background:var(--danger);color:var(--on-accent)"
              onClick={async () => {
                const id = f.id!
                setConfirmDelete(false)
                onClose()
                try {
                  await dropRow('edu_courses', id)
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
    </Sheet>
  )
}


export function History() {
  const schools = useRows<School>('edu_schools')
  const rows = useRows<HistCourse>('edu_courses')
  const courses = useRows<Course>('courses')
  const [open, setOpen] = useState<string | null>(null)
  const [editSchool, setEditSchool] = useState<Partial<School> | null>(null)
  const [editHist, setEditHist] = useState<Partial<HistCourse> | null>(null)

  if (!schools || !rows) return <div class="skeleton" />
  const COL: Record<string, string> = { high_school: 'var(--sky)', community_college: 'var(--orange)', university: 'var(--lilac)', other: 'var(--mint)' }
  const terms: { key: string; label: string; school: School; gpa: number | null; rows: HistCourse[]; editable: boolean }[] = []
  for (const s of schools) {
    const mine = rows.filter((r) => r.school_id === s.id)
    const ts = [...new Set(mine.sort((a, b) => a.term_order - b.term_order).map((r) => r.term))]
    for (const t of ts) {
      const rs = mine.filter((r) => r.term === t)
      terms.push({ key: `${s.id}:${t}`, label: t, school: s, gpa: gpa(rs), rows: rs, editable: true })
    }
    if (s.kind === 'university') {
      for (const t of [...new Set((courses ?? []).filter((c) => (c.status === 'done' || !!c.grade) && c.grade).map((c) => c.term))]) {
        const rs = (courses ?? [])
          .filter((c) => c.term === t && c.grade)
          .map((c) => ({ id: c.id, school_id: s.id, term: t, term_order: 0, code: c.code, title: c.name ?? c.code, credits: c.credits, grade: c.grade, note: null }))
        terms.push({ key: `${s.id}:${t}`, label: t, school: s, gpa: gpa(rs), rows: rs, editable: false })
      }
    }
  }
  const graded = terms.filter((t) => t.gpa != null)
  const recent = graded.slice(-3)
  const recentGpa = recent.length ? gpa(recent.flatMap((t) => t.rows)) : null
  const collegeIds = new Set(schools.filter((s) => s.kind !== 'high_school').map((s) => s.id))
  const collegeTerms = terms.filter((t) => collegeIds.has(t.school.id))
  const collegeRows = collegeTerms.flatMap((t) => t.rows)
  const collegeGpa = gpa(collegeRows)
  const collegeCredits = collegeRows.reduce((a, r) => a + Number(r.credits ?? 0), 0)
  const hsGpa = schools.find((s) => s.kind === 'high_school')?.gpa ?? null
  const delta = collegeGpa != null && hsGpa != null ? collegeGpa - Number(hsGpa) : null
  const selectedKey = open && terms.some((x) => x.key === open) ? open : graded[graded.length - 1]?.key ?? null

  return (
    <>
      {(collegeGpa != null || collegeCredits > 0) && (
        <div class="stats3">
          <div>
            <b style="color:var(--mint)">{collegeGpa != null ? collegeGpa.toFixed(2) : '–'}</b>
            <span>college GPA</span>
          </div>
          <div>
            <b>{Math.round(collegeCredits)}</b>
            <span>college credits</span>
          </div>
          <div>
            <b style={delta != null && delta > 0 ? 'color:var(--mint)' : undefined}>
              {delta != null ? `${delta > 0 ? '+' : ''}${delta.toFixed(2)}` : graded.length}
            </b>
            <span>{delta != null ? 'vs high school' : 'graded terms'}</span>
          </div>
        </div>
      )}

      <section class="card">
        <div class="card-h">
          <h2>Grades over time</h2>
          <button type="button" class="btn ghost sm" onClick={() => setEditHist({ school_id: schools[schools.length - 1]?.id ?? '' })}>
            <Icon name="plus" size={14} /> Course
          </button>
        </div>
        <div class="growth-wrap">
          <div class="gpa-guides" aria-hidden="true">
            <span style="bottom:100%">4.0</span>
            <span style="bottom:75%">3.0</span>
            <span style="bottom:50%">2.0</span>
          </div>
          <div class="growth">
            {graded.map((t) => (
              <button
                type="button"
                class={`gbar ${selectedKey === t.key ? 'on' : ''}`}
                style={`--c:${COL[t.school.kind]};--h:${Math.max(4, (t.gpa! / 4) * 100)}%`}
                title={`${t.label}: ${t.gpa!.toFixed(2)}`}
                aria-label={`${t.label}, ${t.school.name}, GPA ${t.gpa!.toFixed(2)}`}
                onClick={() => setOpen(t.key)}
              >
                <i />
              </button>
            ))}
          </div>
        </div>
        <div class="legend" style="margin-top:10px">
          {schools
            .filter((s) => graded.some((t) => t.school.id === s.id))
            .map((s) => (
              <span>
                <i class="dot" style={`background:${COL[s.kind]}`} />
                {s.name}
              </span>
            ))}
        </div>
        {recentGpa != null && (
          <p class="small" style="margin-top:12px">
            Your last {recent.length} graded terms average <b>{recentGpa.toFixed(2)}</b>.
          </p>
        )}
        {selectedKey &&
          (() => {
            const t = terms.find((x) => x.key === selectedKey)
            if (!t) return null
            return (
              <div class="termbox">
                <div class="row between" style="margin-bottom:6px">
                  <b>{t.label}</b>
                  <span class="faint small">
                    {t.school.name} · {t.gpa?.toFixed(2)}
                  </span>
                </div>
                {t.rows.map((r) => (
                  <div class="row between small" style="padding:4px 0">
                    <span class="ellipsis">
                      {r.code ? `${r.code} ` : ''}
                      {r.title}
                    </span>
                    <span class="faint">{r.grade}</span>
                  </div>
                ))}
              </div>
            )
          })()}
      </section>

      {[...schools].reverse().map((s) => {
        const mine = terms.filter((t) => t.school.id === s.id)
        const courseCount = mine.reduce((a, tm) => a + tm.rows.length, 0)
        return (
          <Card
            title={s.name}
            accent={COL[s.kind]}
            action={
              <div class="row" style="gap:8px">
                <span class="faint small">{[s.started, s.ended ?? 'now'].filter(Boolean).join(' to ')}</span>
                <button type="button" class="btn ghost sm" onClick={() => setEditSchool(s)}>
                  Edit
                </button>
              </div>
            }
          >
            {s.credential && <div>{s.credential}</div>}
            {s.honors && (
              <div class="small" style="color:var(--gold-text);margin-top:2px">
                {s.honors}
              </div>
            )}
            <div class="row wrap" style="gap:8px;margin-top:8px">
              {s.gpa != null && (
                <span class="pill" style={`--c:${COL[s.kind]}`}>
                  GPA {Number(s.gpa).toFixed(2)}
                </span>
              )}
              {s.credits != null && <span class="pill quiet">{s.credits} credits</span>}
              {mine.length > 0 && <span class="pill quiet">{mine.length} terms</span>}
            </div>
            {s.notes && (
              <p class="faint small" style="margin-top:8px">
                {s.notes}
              </p>
            )}
            {courseCount > 0 && (
              <details class="acc inline" style="margin-top:12px">
                <summary>
                  <span>Transcript</span>
                  <span class="faint small" style="margin-left:auto">
                    {courseCount} courses
                  </span>
                </summary>
                <div class="acc-body">
                  {mine.map((tm) => (
                    <div style="margin-bottom:10px">
                      <div class="row between faint tiny" style="padding:4px 0">
                        <span>{tm.label}</span>
                        <span>{tm.gpa != null ? `GPA ${tm.gpa.toFixed(2)}` : ''}</span>
                      </div>
                      {tm.rows.map((r) => (
                        <button
                          type="button"
                          class="edu-row tap small"
                          disabled={!tm.editable}
                          onClick={() => (tm.editable ? setEditHist(r) : null)}
                        >
                          <span class="grow ellipsis">
                            {r.code ? <b>{r.code} </b> : null}
                            {r.title}
                          </span>
                          <span class="faint">
                            {r.credits ? `${r.credits} cr · ` : ''}
                            <b>{r.grade}</b>
                          </span>
                        </button>
                      ))}
                    </div>
                  ))}
                </div>
              </details>
            )}
          </Card>
        )
      })}

      <SchoolEditSheet value={editSchool} onClose={() => setEditSchool(null)} />
      <HistCourseSheet value={editHist} schools={schools} onClose={() => setEditHist(null)} />
    </>
  )
}

