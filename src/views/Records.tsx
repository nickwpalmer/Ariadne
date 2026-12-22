import { Inventories } from './Inventory'
import { AssetsStrip, VehicleSpecsSheet, deriveVehicleSpecs, type Asset } from './Assets'
import { useEffect, useState } from 'preact/hooks'
import { useRows, addRow, patchRow, dropRow, registerDemo } from '../lib/rows'
import { toast } from '../lib/store'
import { daysUntil, fmtShort, fromKey, inDays } from '../lib/dates'
import type { FileRedundancy } from '../lib/types'
import { Icon } from '../ui/icons'
import { Sheet, PageHead, Switch, haptic, type Hub } from '../ui/kit'

/**
 * Records: the documents and facts you need to find fast (insurance, permits, car, taxes, IDs, leases).
 * Overview cards stay glanceable (title, category/issuer, expiry/renewal, quick open link).
 * Secondary fields (details, notes, location, login hints, full URLs) live in the detail drawer.
 * Copy-never-move rule: leave originals where Nick expects them; copy into Google Drive › Life System / Records and link the copy.
 */
export type Rec = {
  id: string; name: string; category: string; issuer: string | null; details: string | null; location: string | null
  link: string | null; login_hint: string | null; expires_on: string | null; renews: boolean; notes: string | null; pinned: boolean
  asset_id?: string | null
  created_at?: string; updated_at?: string
}

export const CATS: { k: string; label: string; icon: string; c: string }[] = [
  { k: 'insurance', label: 'Insurance', icon: 'heart', c: 'var(--mint)' },
  { k: 'permit', label: 'Permits', icon: 'mapPin', c: 'var(--teal)' },
  { k: 'vehicle', label: 'Vehicle', icon: 'car', c: 'var(--sky)' },
  { k: 'taxes', label: 'Taxes', icon: 'money', c: 'var(--gold)' },
  { k: 'identity', label: 'IDs', icon: 'face', c: 'var(--lilac)' },
  { k: 'accounts', label: 'Accounts', icon: 'lock', c: 'var(--violet)' },
  { k: 'medical', label: 'Medical', icon: 'pulse', c: 'var(--pink)' },
  { k: 'housing', label: 'Housing', icon: 'home', c: 'var(--peach)' },
  { k: 'certs', label: 'Certifications', icon: 'degree', c: 'var(--teal)' },
  { k: 'school', label: 'School', icon: 'school', c: 'var(--lilac)' },
  { k: 'other', label: 'Other', icon: 'note', c: 'var(--muted)' },
]
export const catOf = (k: string) => CATS.find((c) => c.k === k) ?? CATS[CATS.length - 1]

/** Common things to add, so a new record starts with the right category. */
const STARTERS: [string, string, boolean][] = [
  ['Health insurance', 'insurance', false], ['Car registration', 'vehicle', true], ['Car insurance', 'insurance', true],
  ['Parking pass', 'permit', false], ['Driver’s license', 'identity', true], ['Passport', 'identity', false],
  ['Tax return', 'taxes', false], ['W-2', 'taxes', false], ['Lease', 'housing', false], ['Renters insurance', 'insurance', true],
]

export const SOON_DAYS = 30
export type ExpState = 'none' | 'ok' | 'soon' | 'expired'
export function expState(r: Pick<Rec, 'expires_on'>): ExpState {
  if (!r.expires_on) return 'none'
  const n = daysUntil(r.expires_on)
  return n < 0 ? 'expired' : n <= SOON_DAYS ? 'soon' : 'ok'
}
export function expText(r: Pick<Rec, 'expires_on' | 'renews'>): string {
  if (!r.expires_on) return ''
  const n = daysUntil(r.expires_on), d = fmtShort(r.expires_on)
  const yr = fromKey(r.expires_on).getFullYear() !== new Date().getFullYear() ? `, ${fromKey(r.expires_on).getFullYear()}` : ''
  if (n < 0) return `${r.renews ? 'Renewal overdue' : 'Expired'} · ${d}${yr}`
  if (n === 0) return 'Expires today'
  if (n === 1) return 'Expires tomorrow'
  if (n <= SOON_DAYS) return `Expires in ${n}d · ${d}`
  return `${r.renews ? 'Renews' : 'Good until'} ${d}${yr}`
}

function linkLabel(url: string): string {
  try {
    const u = new URL(url)
    if (u.hostname.includes('drive.google.com')) return 'Google Drive'
    if (u.hostname.includes('docs.google.com')) return 'Google Docs'
    return u.hostname.replace(/^www\./, '')
  } catch {
    return 'Link'
  }
}

/** Render plain text with clickable https:// links inside notes without unsafe HTML injection. */
function TextWithLinks({ text }: { text: string }) {
  const parts = text.split(/(https:\/\/[^\s|),]+)/g)
  return (
    <>
      {parts.map((part, i) =>
        /^https:\/\//i.test(part) ? (
          <a key={i} href={part} target="_blank" rel="noopener noreferrer" class="detail-url">
            {linkLabel(part)} <Icon name="external" size={12} />
          </a>
        ) : (
          <span key={i}>{part}</span>
        ),
      )}
    </>
  )
}

registerDemo('records', () => [
  { id: 'r1', name: 'Health insurance (2027)', category: 'insurance', issuer: 'Priority Health', details: 'MyPriority Essential Bronze (HMO, HSA-eligible, Plan ID: 29698MI0541258). $214.78/mo after $141/mo APTC. Deductible $9,000 / OOPM $12,000. Effective 2027-01-01. Phone: 1-800-528-8762.', location: 'member.priorityhealth.com / healthcare.gov', link: 'https://member.priorityhealth.com/login', login_hint: 'Member account setup once ID arrives', expires_on: inDays(374), renews: true, notes: 'Keep prior end-of-coverage letter on file. See Notes tab for 2027 income watchlist.', pinned: true },
  { id: 'r2', name: 'WSU Parking Pass (Winter 2027 — Structure 2)', category: 'permit', issuer: 'Wayne State University Parking & Transportation', details: 'Student Parking for Winter 2027 Non-Premium [DPONL18694]. Facility: P46-PS2-Structure 2. Vehicle: 2015 Ford (Plate 3NSG82). Paid $230.00 (CC Receipt #3521867).', location: 'Google Drive: Life System / Records', link: 'https://drive.google.com/file/d/example-ps2/view', login_hint: 'wayne.t2hosted.com (WSU AccessID)', expires_on: inDays(135), renews: false, notes: 'Printable permit: https://wayne.t2hosted.com/cmn/viewPrintablePermit.aspx | Service Center: (313) 577-2273', pinned: true, asset_id: 'as1' },
  { id: 'r3', name: 'Car insurance', category: 'insurance', issuer: 'Progressive', details: 'Michigan Auto policy (6-month lump sum ~$692). Current term Jul 14, 2026 to Jan 14, 2027.', location: 'Progressive app (declarations page)', link: null, login_hint: null, expires_on: inDays(23), renews: true, notes: 'Renews every 6 months.', pinned: false, asset_id: 'as1' },
  { id: 'r4', name: 'Renters insurance', category: 'insurance', issuer: 'Lemonade', details: 'Elizabeth Lake Estates apartment ($174/yr).', location: 'Lemonade app', link: null, login_hint: null, expires_on: inDays(280), renews: true, notes: 'Annual renewal.', pinned: false, asset_id: 'as2' },
  { id: 'r5', name: 'Dental membership plan (planned)', category: 'insurance', issuer: 'Fienman Dental PLLC (Clerri LLC)', details: 'Adult Complete (14+): $33/mo or $396/yr. Includes 2 cleanings, 2 exams, 2 fluoride, X-rays, and 15% off in-office procedures. NOT insurance.', location: 'member.clerri.com', link: 'https://member.clerri.com/?slug=KW9E', login_hint: 'Enroll ~June 2027 when booking next cleaning.', expires_on: null, renews: false, notes: 'Annual contract with auto-renewal.', pinned: false },
  { id: 'r6', name: 'Driver’s license', category: 'identity', issuer: 'Secretary of State', details: null, location: 'Wallet', link: null, login_hint: null, expires_on: inDays(-3), renews: true, notes: null, pinned: false },
] as never)

registerDemo('file_redundancies', () => [
  {
    id: 'dup-demo-1',
    logged_at: new Date().toISOString(),
    source_location: 'My Mac / Downloads (synced via Google Drive)',
    source_name: 'Wayne State University - Payment Receipt.pdf',
    source_url: 'https://drive.google.com/file/d/example-orig/view',
    copy_location: 'Google Drive: Life System / Records',
    copy_name: 'WSU Winter 2027 Parking Pass Receipt (PS2).pdf',
    copy_url: 'https://drive.google.com/file/d/example-ps2/view',
    category: 'permit',
    status: 'pending_review',
    notes: 'Original kept in Downloads; categorized copy is linked in Records.',
  },
] as never)

const blank = (): Partial<Rec> => ({ name: '', category: 'other', issuer: '', details: '', location: '', link: '', login_hint: '', expires_on: null, renews: false, notes: '', pinned: false })
const clean = (s: string | null | undefined) => (s ?? '').trim() || null
const looksSecret = (s: string) => /\b\d{3}-\d{2}-\d{4}\b|password\s*[:=]|pwd\s*[:=]/i.test(s)

export function RecordEditor({ rec, onClose }: { rec: Rec | Partial<Rec> | null; onClose: () => void }) {
  const [f, setF] = useState<Partial<Rec>>(blank())
  useEffect(() => { if (rec) setF({ ...blank(), ...rec }) }, [rec])
  const isNew = !rec || !('id' in rec) || !rec.id
  const set = (k: keyof Rec, v: unknown) => setF({ ...f, [k]: v })
  const text = (k: keyof Rec, label: string, ph = '', type = 'text') => (
    <label class="field"><span>{label}</span><input class="input" type={type} placeholder={ph} value={(f[k] as string) ?? ''} onInput={(e) => set(k, (e.target as HTMLInputElement).value)} /></label>
  )
  async function save() {
    const name = f.name?.trim()
    if (!name) { toast('Give it a name', 'error'); return }
    const all = `${f.details ?? ''} ${f.notes ?? ''} ${f.login_hint ?? ''}`
    if (looksSecret(all)) { toast('That looks like an SSN or a password. Leave those out.', 'error'); return }
    let link = clean(f.link)
    if (link && !/^https:\/\//i.test(link)) { if (/^http:\/\//i.test(link) || /\s/.test(link)) { toast('Links need to start with https://', 'error'); return } link = `https://${link}` }
    const row = { name, category: f.category || 'other', issuer: clean(f.issuer), details: clean(f.details), location: clean(f.location), link, login_hint: clean(f.login_hint), expires_on: f.expires_on || null, renews: !!f.renews, notes: clean(f.notes), pinned: !!f.pinned, asset_id: f.asset_id ?? null }
    haptic(); onClose()
    try { if (isNew) await addRow('records', row); else await patchRow('records', (rec as Rec).id, row); toast('Saved') } catch { /* toast shown */ }
  }
  async function del() {
    if (isNew || !confirm(`Delete “${(rec as Rec).name}”?`)) return
    onClose(); await dropRow('records', (rec as Rec).id).catch(() => {})
  }
  return (
    <Sheet open={!!rec} onClose={onClose} title={isNew ? 'New record' : 'Edit record'} wide>
      {isNew && !f.name && <div class="chips" style="margin-bottom:14px">{STARTERS.map(([n, c, r]) => <button class="chip" style={`--c:${catOf(c).c}`} onClick={() => setF({ ...f, name: n, category: c, renews: r })}>{n}</button>)}</div>}
      {text('name', 'Name', 'Health insurance, car registration…')}
      <div class="field"><span>Kind</span><div class="chips">{CATS.map((c) => <button class={`chip ${f.category === c.k ? 'on' : ''}`} style={`--c:${c.c}`} onClick={() => set('category', c.k)}>{c.label}</button>)}</div></div>
      {text('issuer', 'From', 'Insurer, university, state, employer…')}
      <label class="field"><span>Key details</span><textarea class="input" rows={3} placeholder="Plan, policy or receipt ID, what it covers, contact phone…" value={f.details ?? ''} onInput={(e) => set('details', (e.target as HTMLTextAreaElement).value)} /></label>
      {text('location', 'Where the copy lives', 'Google Drive: Life System / Records (or Glove box, Wallet…)')}
      {text('link', 'Google Drive or portal link (optional)', 'https://drive.google.com/…', 'url')}
      <p class="faint tiny" style="margin:-8px 2px 12px">Copy originals into <b>Google Drive › Life System / Records</b> rather than moving them, and link the copy here.</p>
      {text('login_hint', 'Username / portal hint (optional)', 'Username or email, and which site or app')}
      <div class="row">
        <label class="field grow"><span>Expires (optional)</span><input class="input" type="date" value={f.expires_on ?? ''} onInput={(e) => set('expires_on', (e.target as HTMLInputElement).value || null)} /></label>
        {f.expires_on && <button class="btn ghost sm" style="margin-top:8px" onClick={() => set('expires_on', null)}>Clear</button>}
      </div>
      {f.expires_on && <div class="row between" style="margin:-4px 2px 14px"><span>Renews (registration, license, policy)</span><Switch label="Renews" on={!!f.renews} onChange={(v) => set('renews', v)} /></div>}
      <label class="field"><span>Notes</span><textarea class="input" rows={2} value={f.notes ?? ''} onInput={(e) => set('notes', (e.target as HTMLTextAreaElement).value)} /></label>
      <div class="row between" style="margin:0 2px 16px"><span>Pin to top</span><Switch label="Pin" on={!!f.pinned} onChange={(v) => set('pinned', v)} /></div>
      <button class="btn primary block" onClick={save}>Save</button>
      {!isNew && <button class="btn ghost danger block" style="margin-top:8px" onClick={del}><Icon name="trash" size={18} /> Delete</button>}
    </Sheet>
  )
}

/** Progressive disclosure drawer: all secondary record fields live here instead of cluttering overview cards. */
export function RecordDetailSheet({
  rec,
  onClose,
  onEdit,
}: {
  rec: Rec | null
  onClose: () => void
  onEdit: (r: Rec) => void
}) {
  const assets = useRows<Asset>('assets')
  const asset = rec?.asset_id ? assets?.find((a) => a.id === rec.asset_id) : null
  const cat = rec ? catOf(rec.category) : null
  const st = rec ? expState(rec) : 'none'
  const cls = st === 'ok' ? 'fine' : st
  const isLifeSysFolder = rec?.location && /life system/i.test(rec.location)

  return (
    <Sheet open={!!rec} onClose={onClose} title={rec?.name ?? 'Record'} drawer>
      {rec && cat && (
        <div class="rec-detail">
          <div class="row wrap" style="gap:8px;margin-bottom:14px">
            <span class="rec-cat-pill" style={`--c:${cat.c}`}>
              <Icon name={cat.icon} size={13} />
              {cat.label}
            </span>
            {rec.pinned && (
              <span class="rec-cat-pill" style="--c:var(--orange)">
                <Icon name="pin" size={12} /> Pinned
              </span>
            )}
            {asset && (
              <a class="rec-cat-pill" style="--c:var(--sky);text-decoration:none" href={`#/records/${asset.tag || asset.id}`} onClick={onClose}>
                <Icon name={asset.kind === 'vehicle' ? 'car' : 'home'} size={12} />
                {asset.name}
              </a>
            )}
          </div>

          {rec.issuer && (
            <div class="rec-detail-row">
              <span class="rec-detail-k">Issuer</span>
              <span class="rec-detail-v">{rec.issuer}</span>
            </div>
          )}

          {st !== 'none' && (
            <div class={`exp-pill ${cls}`} style="margin:2px 0 14px">
              <Icon name={st === 'expired' ? 'alert' : st === 'soon' ? 'clock' : 'check'} size={14} />
              {expText(rec)}
            </div>
          )}

          {rec.details && (
            <div class="rec-detail-block">
              <span class="rec-detail-k">Key details</span>
              <p class="rec-detail-p"><TextWithLinks text={rec.details} /></p>
            </div>
          )}

          {(rec.location || rec.link) && (
            <div class="rec-detail-block">
              <span class="rec-detail-k">File &amp; location</span>
              {rec.location && (
                <div class="row" style="gap:7px;margin-top:4px;font-size:13.5px">
                  <Icon name={isLifeSysFolder ? 'folder' : 'mapPin'} size={15} />
                  <span>{rec.location}</span>
                </div>
              )}
              {rec.link && (
                <div class="rec-detail-link">
                  <a class="btn sm ghost" href={rec.link} target="_blank" rel="noopener noreferrer">
                    <Icon name="external" size={14} /> Open {linkLabel(rec.link)}
                  </a>
                  <span class="faint tiny detail-raw-url">{rec.link}</span>
                </div>
              )}
            </div>
          )}

          {rec.login_hint && (
            <div class="rec-detail-block">
              <span class="rec-detail-k">Login / portal hint</span>
              <p class="rec-detail-p">{rec.login_hint}</p>
            </div>
          )}

          {rec.notes && (
            <div class="rec-detail-block">
              <span class="rec-detail-k">Notes</span>
              <p class="rec-detail-p"><TextWithLinks text={rec.notes} /></p>
            </div>
          )}

          {!rec.details && !rec.location && !rec.link && !rec.login_hint && !rec.notes && (
            <p class="faint small" style="margin:8px 0 16px">No extra details saved yet. Tap Edit to add policy IDs, location, or a Google Drive copy link.</p>
          )}

          <div class="row" style="gap:8px;margin-top:18px;padding-top:14px;border-top:1px solid var(--line)">
            <button type="button" class="btn primary grow" onClick={() => onEdit(rec)}>
              <Icon name="edit" size={16} /> Edit record
            </button>
            {rec.link && (
              <a class="btn ghost" href={rec.link} target="_blank" rel="noopener noreferrer">
                <Icon name="external" size={15} /> Open
              </a>
            )}
          </div>
        </div>
      )}
    </Sheet>
  )
}

/** Glanceable overview card: title, category/issuer badge, expiration/renewal indicator, and quick open-link button only. */
export function RecCard({ r, onOpen, preview }: { r: Rec; onOpen?: () => void; preview?: string }) {
  const st = expState(r), cat = catOf(r.category)
  const cls = st === 'ok' ? 'fine' : st // .ok is a global style; don't pick it up here
  return (
    <article class={`rec ${cls}`} style={`--c:${cat.c}`}>
      {preview && <span class="rec-tag">{preview}</span>}
      <header class="rec-head">
        <span class="m-ico"><Icon name={cat.icon} size={17} /></span>
        <div class="rec-title-wrap">
          <h3 class="rec-title">
            {onOpen ? (
              <button type="button" class="rec-trigger" onClick={onOpen}>
                {r.pinned && <span class="rec-pin" aria-label="Pinned"><Icon name="pin" size={12} /></span>}
                <span>{r.name}</span>
              </button>
            ) : (
              <>
                {r.pinned && <span class="rec-pin" aria-label="Pinned"><Icon name="pin" size={12} /></span>}
                <span>{r.name}</span>
              </>
            )}
          </h3>
          <div class="rec-sub">
            <span class="rec-cat-label">{cat.label}</span>
            {r.issuer && <span class="rec-issuer ellipsis">{r.issuer}</span>}
          </div>
        </div>
        {st === 'expired' && <span class="stamp">{r.renews ? 'Overdue' : 'Expired'}</span>}
      </header>

      <footer class="rec-foot">
        {st !== 'none' ? (
          <span class={`exp ${cls}`}>
            <Icon name={st === 'expired' ? 'alert' : st === 'soon' ? 'clock' : 'check'} size={13} />
            {expText(r)}
          </span>
        ) : (
          <span class="faint tiny">No expiry</span>
        )}
        {r.link && (
          <a
            class="rec-open"
            href={r.link}
            target="_blank"
            rel="noopener noreferrer"
            aria-label={`Open ${r.name}`}
          >
            <Icon name="external" size={13} />
            <span>Open</span>
          </a>
        )}
      </footer>
    </article>
  )
}

function RedundanciesSheet({
  open,
  items,
  onClose,
}: {
  open: boolean
  items: FileRedundancy[]
  onClose: () => void
}) {
  const pending = items.filter((f) => f.status === 'pending_review')
  const done = items.filter((f) => f.status !== 'pending_review')

  const setStatus = async (f: FileRedundancy, status: 'kept_both' | 'reviewed') => {
    haptic()
    try {
      await patchRow('file_redundancies', f.id, { status })
      toast(status === 'kept_both' ? 'Marked keep both' : 'Marked reviewed')
    } catch { /* toast shown */ }
  }

  const renderRow = (f: FileRedundancy, isPending: boolean) => (
    <div class="dup-card" key={f.id}>
      <div class="row between" style="gap:8px;margin-bottom:8px">
        <span class="rec-cat-pill" style={`--c:${isPending ? 'var(--gold)' : 'var(--mint)'}`}>
          {isPending ? 'Pending review' : f.status === 'kept_both' ? 'Kept both' : 'Reviewed'}
        </span>
        {f.category && <span class="faint tiny">{f.category}</span>}
      </div>

      <div class="dup-pair">
        <div class="dup-side">
          <span class="rec-detail-k">Categorized copy (linked)</span>
          <div class="small w6">{f.copy_name || 'Copy'}</div>
          {f.copy_location && <div class="faint tiny">{f.copy_location}</div>}
          {f.copy_url && (
            <a class="dup-link" href={f.copy_url} target="_blank" rel="noopener noreferrer">
              <Icon name="external" size={12} /> Open copy
            </a>
          )}
        </div>
        <div class="dup-side">
          <span class="rec-detail-k">Original source (kept untouched)</span>
          <div class="small w6">{f.source_name || 'Original'}</div>
          {f.source_location && <div class="faint tiny">{f.source_location}</div>}
          {f.source_url && (
            <a class="dup-link" href={f.source_url} target="_blank" rel="noopener noreferrer">
              <Icon name="external" size={12} /> Open original
            </a>
          )}
        </div>
      </div>

      {f.notes && <p class="faint tiny" style="margin-top:8px;line-height:1.45">{f.notes}</p>}

      {isPending && (
        <div class="row" style="gap:8px;margin-top:10px">
          <button type="button" class="btn sm ghost" onClick={() => setStatus(f, 'kept_both')}>Keep both</button>
          <button type="button" class="btn sm primary" onClick={() => setStatus(f, 'reviewed')}>Mark reviewed</button>
        </div>
      )}
    </div>
  )

  return (
    <Sheet open={open} onClose={onClose} title="File duplicates review" drawer>
      <p class="faint small" style="margin:-4px 0 14px">
        Copy-never-move rule: originals are always left where you expect them and never deleted automatically. Review categorized copies inside <b>Life System / Records</b> here.
      </p>
      {pending.length > 0 ? (
        <div style="display:grid;gap:10px">{pending.map((f) => renderRow(f, true))}</div>
      ) : (
        <p class="muted small" style="margin:8px 0 14px">No pending duplicates to review.</p>
      )}
      {done.length > 0 && (
        <details class="acc" style="margin-top:16px">
          <summary>
            <Icon name="history" size={14} />
            <span class="acc-title">Reviewed</span>
            <span class="faint small" style="margin-left:auto">{done.length}</span>
          </summary>
          <div class="acc-body" style="display:grid;gap:10px;padding-top:8px">
            {done.map((f) => renderRow(f, false))}
          </div>
        </details>
      )}
    </Sheet>
  )
}

export function Records({ hub }: { hub?: Hub }) {
  const rows = useRows<Rec>('records')
  const assets = useRows<Asset>('assets')
  const redundancies = useRows<FileRedundancy>('file_redundancies')
  const [q, setQ] = useState('')
  const [cat, setCat] = useState<string | null>(null)
  const [viewing, setViewing] = useState<Rec | null>(null)
  const [edit, setEdit] = useState<Rec | Partial<Rec> | null>(null)
  const [dupOpen, setDupOpen] = useState(false)
  const [vehSheet, setVehSheet] = useState<Asset | null>(null)

  const rank = (r: Rec) => ({ expired: 0, soon: 1, ok: 2, none: 3 })[expState(r)]
  const list = (rows ?? [])
    .filter((r) => !cat || r.category === cat)
    .filter((r) => !q || `${r.name} ${r.issuer ?? ''} ${r.details ?? ''} ${r.location ?? ''} ${r.notes ?? ''}`.toLowerCase().includes(q.toLowerCase()))
    .sort((a, b) => Number(b.pinned) - Number(a.pinned) || rank(a) - rank(b) || (a.expires_on ?? '9').localeCompare(b.expires_on ?? '9') || a.name.localeCompare(b.name))
  const used = CATS.filter((c) => rows?.some((r) => r.category === c.k))
  const attention = (rows ?? []).filter((r) => expState(r) === 'expired' || expState(r) === 'soon').length
  const pendingDups = (redundancies ?? []).filter((f) => f.status === 'pending_review')
  const primaryVehicle = (assets ?? []).find((a) => a.kind === 'vehicle') ?? null
  const vehSpecs = primaryVehicle ? deriveVehicleSpecs(primaryVehicle, rows) : null

  return (
    <div class="rec-page">
      <PageHead hub={hub} title="Documents" sub={attention ? `${attention} need${attention === 1 ? 's' : ''} a look` : 'IDs, insurance, permits, and quick-find facts'} back="#/more" icon="layers" color="var(--peach)"
        action={<button class="btn primary sm" onClick={() => setEdit(blank())}><Icon name="plus" size={16} />Add</button>} />
      {rows === null ? <div class="skeleton" /> : !rows.length ? (
        <div class="card soft"><p class="muted">Add the things you’d hate to dig for: insurance, car registration, parking pass, tax returns, W-2s, your lease. Click any card for full details.</p></div>
      ) : (
        <>
          {attention > 0 && (
            <div class="alert-banner warn" style="margin-bottom:14px">
              <Icon name="flame" size={16} />
              <span class="grow">
                <b>{attention}</b> {attention === 1 ? 'document needs' : 'documents need'} renewal attention within 30 days.
              </span>
            </div>
          )}

          <div class="rec-toolbar">
            <input class="input rec-search" placeholder="Search documents, IDs, policy notes…" value={q} onInput={(e) => setQ((e.target as HTMLInputElement).value)} />
            {used.length > 1 && (
              <div class="chips scroll rec-chips">
                <button class={`chip ${!cat ? 'on' : ''}`} onClick={() => setCat(null)}>All</button>
                {used.map((c) => <button class={`chip ${cat === c.k ? 'on' : ''}`} style={`--c:${c.c}`} onClick={() => setCat(cat === c.k ? null : c.k)}>{c.label}</button>)}
              </div>
            )}
          </div>

          {primaryVehicle && vehSpecs && (
            <div class="veh-bar">
              <button type="button" class="veh-bar-btn" onClick={() => setVehSheet(primaryVehicle)}>
                <Icon name="car" size={15} />
                <span class="veh-bar-text">
                  <b>{primaryVehicle.name}</b>
                  <span class="veh-bar-meta">
                    {[vehSpecs.plate ? `Plate ${vehSpecs.plate}` : '', vehSpecs.vin ? 'VIN saved' : 'Add VIN / reg'].filter(Boolean).join(' · ')}
                  </span>
                </span>
              </button>
              <a class="faint tiny veh-bar-link" href={`#/records/${primaryVehicle.tag || primaryVehicle.id}`}>
                Car page <Icon name="chev" size={13} />
              </a>
            </div>
          )}

          {list.length ? (
            <div class="rec-grid">{list.map((r) => <RecCard r={r} onOpen={() => setViewing(r)} />)}</div>
          ) : (
            <div class="card"><p class="empty">Nothing matches.</p></div>
          )}

          {(redundancies?.length ?? 0) > 0 && (
            <div class="dup-bar">
              <button type="button" class="dup-btn" onClick={() => setDupOpen(true)}>
                <Icon name="folder" size={14} />
                <span>
                  {pendingDups.length > 0
                    ? `Review duplicates (${pendingDups.length} pending)`
                    : `File duplicates log (${redundancies!.length} reviewed)`}
                </span>
              </button>
              <span class="faint tiny">Originals stay untouched (copy-never-move)</span>
            </div>
          )}
        </>
      )}

      <RecordDetailSheet
        rec={viewing}
        onClose={() => setViewing(null)}
        onEdit={(r) => { setViewing(null); setEdit(r) }}
      />
      <RecordEditor rec={edit} onClose={() => setEdit(null)} />
      <VehicleSpecsSheet asset={vehSheet} recs={rows} onClose={() => setVehSheet(null)} />
      <RedundanciesSheet open={dupOpen} items={redundancies ?? []} onClose={() => setDupOpen(false)} />
    </div>
  )
}

/** Your things: the car, the apartment and anything else you own, plus inventories. */
export function Things({ hub }: { hub?: Hub }) {
  return (
    <>
      <PageHead hub={hub} title="Your things" sub="Car, apartment and what you own" back="#/more" icon="car" color="var(--sky)" />
      <AssetsStrip />
      <div style="height:14px" />
      <Inventories />
    </>
  )
}
