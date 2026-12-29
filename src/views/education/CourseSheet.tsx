import { useEffect, useState } from 'preact/hooks'
import { toast } from '../../lib/store'
import { useRows, addRow, patchRow, dropRow } from '../../lib/rows'
import { Icon } from '../../ui/icons'
import { Sheet } from '../../ui/kit'
import { type Course, type CourseStatus, parseMeta } from './types'

/** Course editor sheet (create / edit / delete matching Google Sheet Courses columns). */
export function CourseSheet({ value, onClose }: { value: Partial<Course> | null; onClose: () => void }) {
  const courses = useRows<Course>('courses') ?? []
  const [f, setF] = useState<Partial<Course> | null>(null)
  const [confirmDelete, setConfirmDelete] = useState(false)
  useEffect(() => {
    setF(value ? { status: 'upcoming', ...value } : null)
    setConfirmDelete(false)
  }, [value])

  if (!value || !f) return <Sheet open={false} onClose={onClose}>{null}</Sheet>

  async function save() {
    if (!f?.code?.trim() || !f.term?.trim()) return
    const parsedMeta = f.meta ? parseMeta(f.meta) : null
    const payload = {
      code: f.code.trim().toUpperCase(),
      name: f.name?.trim() || null,
      term: f.term.trim(),
      credits: f.credits != null && f.credits !== ('' as unknown) ? Number(f.credits) : null,
      instructor: f.instructor?.trim() || null,
      meets: f.meets?.trim() || null,
      starts_on: f.starts_on || null,
      ends_on: f.ends_on || null,
      status: f.status ?? 'upcoming',
      grade: f.grade?.trim() || null,
      sort: f.sort ?? courses.length + 1,
      meta: parsedMeta && Object.keys(parsedMeta).length ? parsedMeta : null,
    }
    try {
      if (f.id) await patchRow('courses', f.id, payload)
      else await addRow('courses', payload)
      toast(f.id ? 'Course updated' : 'Course added')
      onClose()
    } catch {
      /* toast shown */
    }
  }

  return (
    <Sheet open={!!value} onClose={onClose} title={f.id ? f.code || 'Edit course' : 'Add course'}>
      <div class="row">
        <label class="field" style="width:42%">
          <span>Code</span>
          <input class="input" placeholder="MATH 102" value={f.code ?? ''} onInput={(e) => setF({ ...f, code: (e.target as HTMLInputElement).value })} />
        </label>
        <label class="field grow">
          <span>Term</span>
          <input class="input" placeholder="Winter 2027" value={f.term ?? ''} onInput={(e) => setF({ ...f, term: (e.target as HTMLInputElement).value })} />
        </label>
      </div>
      <label class="field">
        <span>Course title</span>
        <input class="input" placeholder="Calculus II" value={f.name ?? ''} onInput={(e) => setF({ ...f, name: (e.target as HTMLInputElement).value || null })} />
      </label>
      <div class="row">
        <label class="field" style="width:32%">
          <span>Credits</span>
          <input
            class="input"
            type="number"
            inputMode="decimal"
            value={f.credits ?? ''}
            onInput={(e) => setF({ ...f, credits: (e.target as HTMLInputElement).value ? Number((e.target as HTMLInputElement).value) : null })}
          />
        </label>
        <label class="field grow">
          <span>Instructor</span>
          <input class="input" placeholder="Prof. Smith" value={f.instructor ?? ''} onInput={(e) => setF({ ...f, instructor: (e.target as HTMLInputElement).value || null })} />
        </label>
      </div>
      <label class="field">
        <span>Schedule & room</span>
        <input class="input" placeholder="Mon/Wed 12:30-2:10 PM · Hall 201" value={f.meets ?? ''} onInput={(e) => setF({ ...f, meets: (e.target as HTMLInputElement).value || null })} />
      </label>
      <div class="row">
        <label class="field grow">
          <span>Starts</span>
          <input class="input" type="date" value={f.starts_on ?? ''} onInput={(e) => setF({ ...f, starts_on: (e.target as HTMLInputElement).value || null })} />
        </label>
        <label class="field grow">
          <span>Ends</span>
          <input class="input" type="date" value={f.ends_on ?? ''} onInput={(e) => setF({ ...f, ends_on: (e.target as HTMLInputElement).value || null })} />
        </label>
        <label class="field" style="width:24%">
          <span>Grade</span>
          <input class="input" placeholder="A" value={f.grade ?? ''} onInput={(e) => setF({ ...f, grade: (e.target as HTMLInputElement).value || null })} />
        </label>
      </div>
      <div class="field">
        <span>Status</span>
        <div class="chips">
          {([
            ['current', 'Current', 'var(--gold)'],
            ['upcoming', 'Upcoming', 'var(--sky)'],
            ['planned', 'Planned', 'var(--teal)'],
            ['done', 'Completed', 'var(--mint)'],
            ['dropped', 'Dropped', 'var(--faint)'],
          ] as [CourseStatus, string, string][]).map(([st, lbl, col]) => (
            <button type="button" class={`chip ${f.status === st ? 'on' : ''}`} style={`--c:${col}`} onClick={() => setF({ ...f, status: st })}>
              {lbl}
            </button>
          ))}
        </div>
      </div>
      <button type="button" class="btn primary block" onClick={save}>
        Save
      </button>
      {f.id && !confirmDelete && (
        <button type="button" class="btn ghost danger block" style="margin-top:8px" onClick={() => setConfirmDelete(true)}>
          <Icon name="trash" size={18} /> Delete
        </button>
      )}
      {f.id && confirmDelete && (
        <div class="card" style="margin-top:10px;padding:12px;border-color:var(--danger)">
          <p class="small" style="margin:0 0 10px">Delete {f.code}?</p>
          <div class="row" style="gap:8px;justify-content:flex-end">
            <button type="button" class="btn ghost sm" onClick={() => setConfirmDelete(false)}>Cancel</button>
            <button
              type="button"
              class="btn primary sm"
              style="background:var(--danger);color:var(--on-accent)"
              onClick={async () => {
                setConfirmDelete(false)
                try {
                  await dropRow('courses', f.id!)
                  onClose()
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
