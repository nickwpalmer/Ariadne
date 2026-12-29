import { Inventories } from './Inventory'
import { AssetsStrip, VehicleSpecsSheet, deriveVehicleSpecs, type Asset } from './Assets'
import { DriveFilePickerSheet } from './Atlas'
import { useEffect, useRef, useState } from 'preact/hooks'
import { useRows, addRow, patchRow, dropRow, registerDemo } from '../lib/rows'
import { toast, useStore } from '../lib/store'
import { addTask } from '../lib/db'
import { inDays, today } from '../lib/dates'
import {
  RENEWAL_SOON_DAYS,
  isUpcomingEffective,
  needsRenewalAttention,
  normalizeUpcomingPolicy,
  planMissingRenewalTasks,
  promoteUpcomingPolicy,
  renewalState,
  renewalText,
  type RenewalState,
  type UpcomingPolicy,
} from '../lib/renewals'
import type { FileRedundancy } from '../lib/types'
import { Icon } from '../ui/icons'
import { Sheet, PageHead, Switch, haptic, type Hub } from '../ui/kit'

/**
 * Records: the documents and facts you need to find fast (insurance, permits, car, taxes, IDs, leases).
 * Overview cards stay glanceable (title, category/issuer, expiry/renewal, direct open/print links).
 * Secondary fields (details, notes, location, login hints, full URLs, upcoming policies) live in the detail drawer.
 */
export type Rec = {
  id: string; name: string; category: string; issuer: string | null; details: string | null; location: string | null
  link: string | null; copy_link?: string | null; login_hint: string | null; expires_on: string | null; renews: boolean
  auto_renew?: boolean; upcoming_policy?: UpcomingPolicy | null; notes: string | null; pinned: boolean
  asset_id?: string | null
  created_at?: string; updated_at?: string
}

export const CATS: { k: string; label: string; icon: string; c: string }[] = [
  { k: 'insurance', label: 'Insurance', icon: 'heart', c: 'var(--mint)' },
  { k: 'permit', label: 'Permits', icon: 'mapPin', c: 'var(--teal)' },
  { k: 'vehicle', label: 'Vehicle', icon: 'car', c: 'var(--sky)' },
  { k: 'taxes', label: 'Taxes', icon: 'money', c: 'var(--gold-text)' },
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

export const SOON_DAYS = RENEWAL_SOON_DAYS
export type ExpState = RenewalState
export function expState(r: Pick<Rec, 'expires_on' | 'auto_renew'>): ExpState {
  return renewalState(r)
}
export function expText(r: Pick<Rec, 'expires_on' | 'renews' | 'auto_renew'>): string {
  return renewalText(r)
}
export function expCss(st: ExpState): string {
  if (st === 'ok') return 'fine'
  if (st === 'auto_soon' || st === 'auto_recent') return 'auto'
  return st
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
  {
    id: 'r1', name: 'Health insurance', category: 'insurance', issuer: 'Sample Health Plan',
    details: 'Bronze HSA-eligible plan. Effective Jan 1.',
    location: 'Records / Health & Medical / Health Insurance',
    link: 'https://drive.google.com/drive/folders/demo-hins',
    copy_link: 'https://drive.google.com/file/d/demo-hins-card/view',
    login_hint: 'Member portal', expires_on: inDays(365), renews: true, auto_renew: false, upcoming_policy: null,
    notes: 'Plan summary PDF saved.', pinned: true,
  },
  {
    id: 'r2', name: 'Campus Parking Pass', category: 'permit', issuer: 'University Parking',
    details: 'Semester Structure Pass.',
    location: 'Records / Home & Auto / Vehicle',
    link: 'https://drive.google.com/file/d/demo-pass/view',
    copy_link: 'https://example.edu/printable-permit-demo',
    login_hint: 'Campus parking portal', expires_on: inDays(135), renews: false, auto_renew: false, upcoming_policy: null,
    notes: 'Receipt archived in Vehicle folder.', pinned: true, asset_id: 'as1',
  },
  {
    id: 'r3', name: 'Car insurance', category: 'insurance', issuer: 'Auto Mutual',
    details: '6-month auto policy.',
    location: 'Records / Home & Auto / Vehicle',
    link: 'https://drive.google.com/drive/folders/demo-veh',
    copy_link: 'https://drive.google.com/file/d/demo-auto-card/view',
    login_hint: null, expires_on: inDays(16), renews: true, auto_renew: true,
    upcoming_policy: {
      effective_on: inDays(16),
      expires_on: inDays(198),
      issuer: 'Auto Mutual',
      details: 'Renewal term confirmed — autopay scheduled.',
      copy_link: 'https://drive.google.com/file/d/demo-auto-next/view',
    },
    notes: 'Renews every 6 months.', pinned: false, asset_id: 'as1',
  },
  {
    id: 'r4', name: 'Renters insurance', category: 'insurance', issuer: 'Home Shield',
    details: 'Annual renters policy.',
    location: 'Records / Home & Auto / Housing / Renters Insurance',
    link: 'https://drive.google.com/drive/folders/demo-housing',
    copy_link: null,
    login_hint: null, expires_on: inDays(280), renews: true, auto_renew: true, upcoming_policy: null,
    notes: 'Annual renewal.', pinned: false, asset_id: 'as2',
  },
  {
    id: 'r5', name: 'Driver’s license', category: 'identity', issuer: 'State DMV',
    details: null,
    location: 'Records / Identity & Legal / Credentials',
    link: 'https://drive.google.com/drive/folders/demo-cred',
    copy_link: null,
    login_hint: null, expires_on: inDays(-3), renews: true, auto_renew: false, upcoming_policy: null,
    notes: null, pinned: false,
  },
] as never)

registerDemo('file_redundancies', () => [
  {
    id: 'dup-demo-1',
    logged_at: new Date().toISOString(),
    source_location: 'My Mac / Downloads',
    source_name: 'Payment Receipt.pdf',
    source_url: 'https://drive.google.com/file/d/demo-orig/view',
    copy_location: 'Records / Home & Auto / Vehicle',
    copy_name: 'Parking Pass Receipt.pdf',
    copy_url: 'https://drive.google.com/file/d/demo-pass/view',
    category: 'permit',
    status: 'pending_review',
    notes: 'Original kept untouched; filed copy linked in Records.',
  },
] as never)

const blank = (): Partial<Rec> => ({
  name: '', category: 'other', issuer: '', details: '', location: '', link: '', copy_link: '', login_hint: '',
  expires_on: null, renews: false, auto_renew: false, upcoming_policy: null, notes: '', pinned: false,
})
const clean = (s: string | null | undefined) => (s ?? '').trim() || null
const luhnValid = (digits: string) => {
  if (!/^\d{13,19}$/.test(digits)) return false
  let sum = 0
  let alt = false
  for (let i = digits.length - 1; i >= 0; i--) {
    let n = digits.charCodeAt(i) - 48
    if (alt) {
      n *= 2
      if (n > 9) n -= 9
    }
    sum += n
    alt = !alt
  }
  return sum % 10 === 0
}
const looksSecret = (s: string) => {
  if (/\b\d{3}-\d{2}-\d{4}\b/.test(s)) return true
  if (/\b(?:password|pwd)\s*[:=]/i.test(s)) return true
  if (/-----BEGIN (?:[A-Z0-9 ]+ )?PRIVATE KEY-----/.test(s)) return true
  if (/-----BEGIN PGP PRIVATE KEY BLOCK-----/.test(s)) return true
  if (/\b(?:sk-[A-Za-z0-9_-]{12,}|AIza[A-Za-z0-9_-]{20,}|AKfycb[A-Za-z0-9_-]{16,}|gh[pousr]_[A-Za-z0-9]{20,})\b/.test(s)) return true
  const cardMatches = s.match(/\b(?:\d[ -]*?){13,19}\b/g)
  if (cardMatches) {
    for (const m of cardMatches) {
      const digits = m.replace(/\D/g, '')
      if (luhnValid(digits)) return true
    }
  }
  return false
}

function validateHttps(raw: string | null | undefined): { ok: true; value: string | null } | { ok: false; error: string } {
  const c = clean(raw)
  if (!c) return { ok: true, value: null }
  if (!/^https:\/\//i.test(c)) {
    if (/^http:\/\//i.test(c) || /\s/.test(c)) return { ok: false, error: 'Links need to start with https://' }
    return { ok: true, value: `https://${c}` }
  }
  return { ok: true, value: c }
}

export function RecordEditor({ rec, onClose }: { rec: Rec | Partial<Rec> | null; onClose: () => void }) {
  const [f, setF] = useState<Partial<Rec>>(blank())
  const [up, setUp] = useState<Partial<UpcomingPolicy>>({})
  const [pickDrive, setPickDrive] = useState(false)
  const [confirmDelete, setConfirmDelete] = useState(false)
  useEffect(() => {
    if (rec) {
      const normalized = normalizeUpcomingPolicy(rec.upcoming_policy)
      setF({ ...blank(), ...rec, upcoming_policy: normalized })
      setUp(normalized ?? {})
      setConfirmDelete(false)
    }
  }, [rec])
  const isNew = !rec || !('id' in rec) || !rec.id
  const set = (k: keyof Rec, v: unknown) => setF({ ...f, [k]: v })
  const text = (k: keyof Rec, label: string, ph = '', type = 'text') => (
    <label class="field"><span>{label}</span><input class="input" type={type} placeholder={ph} value={(f[k] as string) ?? ''} onInput={(e) => set(k, (e.target as HTMLInputElement).value)} /></label>
  )
  async function save() {
    const name = f.name?.trim()
    if (!name) { toast('Give it a name', 'error'); return }
    const all = `${f.details ?? ''} ${f.notes ?? ''} ${f.login_hint ?? ''} ${up.details ?? ''} ${up.notes ?? ''}`
    if (looksSecret(all)) { toast('That looks like a secret (SSN, card number, API key, private key, or password). Leave those out.', 'error'); return }
    const l1 = validateHttps(f.link)
    if (!l1.ok) { toast(l1.error, 'error'); return }
    const l2 = validateHttps(f.copy_link)
    if (!l2.ok) { toast(l2.error, 'error'); return }
    let upcoming_policy: UpcomingPolicy | null = null
    if (up.effective_on?.trim()) {
      const ul = validateHttps(up.link)
      if (!ul.ok) { toast(ul.error, 'error'); return }
      const ucl = validateHttps(up.copy_link)
      if (!ucl.ok) { toast(ucl.error, 'error'); return }
      upcoming_policy = normalizeUpcomingPolicy({
        effective_on: up.effective_on,
        expires_on: up.expires_on || null,
        issuer: clean(up.issuer),
        details: clean(up.details),
        link: ul.value,
        copy_link: ucl.value,
        notes: clean(up.notes),
      })
    }
    const row = {
      name,
      category: f.category || 'other',
      issuer: clean(f.issuer),
      details: clean(f.details),
      location: clean(f.location),
      link: l1.value,
      copy_link: l2.value,
      login_hint: clean(f.login_hint),
      expires_on: f.expires_on || null,
      renews: !!(f.renews || f.auto_renew),
      auto_renew: !!f.auto_renew,
      upcoming_policy,
      notes: clean(f.notes),
      pinned: !!f.pinned,
      asset_id: f.asset_id ?? null,
    }
    haptic(); onClose()
    try { if (isNew) await addRow('records', row); else await patchRow('records', (rec as Rec).id, row); toast('Saved') } catch { /* toast shown */ }
  }
  async function del() {
    if (isNew) return
    setConfirmDelete(false)
    onClose()
    await dropRow('records', (rec as Rec).id).catch(() => {})
  }
  return (
    <>
      <Sheet open={!!rec} onClose={onClose} title={isNew ? 'New record' : 'Edit record'} wide>
        {isNew && !f.name && <div class="chips" style="margin-bottom:14px">{STARTERS.map(([n, c, r]) => <button class="chip" style={`--c:${catOf(c).c}`} onClick={() => setF({ ...f, name: n, category: c, renews: r })}>{n}</button>)}</div>}
        {text('name', 'Name', 'Health insurance, car registration…')}
        <div class="field"><span>Kind</span><div class="chips">{CATS.map((c) => <button class={`chip ${f.category === c.k ? 'on' : ''}`} style={`--c:${c.c}`} onClick={() => set('category', c.k)}>{c.label}</button>)}</div></div>
        {text('issuer', 'From', 'Insurer, university, state, employer…')}
        <label class="field"><span>Key details</span><textarea class="input" rows={3} placeholder="Plan, policy or receipt ID, what it covers, contact phone…" value={f.details ?? ''} onInput={(e) => set('details', (e.target as HTMLTextAreaElement).value)} /></label>
        <div class="row between" style="margin:2px 2px 6px">
          <span class="small w6">File link</span>
          <button type="button" class="btn ghost sm" onClick={() => setPickDrive(true)}>
            <Icon name="folder" size={14} /> Pick from Drive
          </button>
        </div>
        {text('location', 'Where the file lives', 'Folder or physical location')}
        {text('link', 'Folder / record link (optional)', 'https://drive.google.com/…', 'url')}
        {text('copy_link', 'View / Print copy link (optional)', 'https://… printable card, permit, or PDF', 'url')}
        {text('login_hint', 'Username / portal hint (optional)', 'Username or email, and which site or app')}
        <div class="row">
          <label class="field grow"><span>Expires / renews (optional)</span><input class="input" type="date" value={f.expires_on ?? ''} onInput={(e) => set('expires_on', (e.target as HTMLInputElement).value || null)} /></label>
          {f.expires_on && <button class="btn ghost sm" style="margin-top:8px" onClick={() => set('expires_on', null)}>Clear</button>}
        </div>
        {f.expires_on && (
          <>
            <div class="row between" style="margin:-4px 2px 10px"><span>Renews (registration, license, policy)</span><Switch label="Renews" on={!!f.renews} onChange={(v) => set('renews', v)} /></div>
            <div class="row between" style="margin:0 2px 14px"><span>Auto-renews (autopay active)</span><Switch label="Auto-renews" on={!!f.auto_renew} onChange={(v) => setF({ ...f, auto_renew: v, renews: v ? true : f.renews })} /></div>
          </>
        )}
        <details class="acc" style="margin:4px 0 14px" open={!!up.effective_on}>
          <summary>
            <Icon name="clock" size={14} />
            <span class="acc-title">Upcoming policy (optional)</span>
            {up.effective_on && <span class="faint tiny" style="margin-left:auto">{up.effective_on}</span>}
          </summary>
          <div class="acc-body" style="padding-top:10px">
            <div class="row">
              <label class="field grow"><span>Effective date</span><input class="input" type="date" value={up.effective_on ?? ''} onInput={(e) => setUp({ ...up, effective_on: (e.target as HTMLInputElement).value || undefined })} /></label>
              <label class="field grow"><span>New expiry</span><input class="input" type="date" value={up.expires_on ?? ''} onInput={(e) => setUp({ ...up, expires_on: (e.target as HTMLInputElement).value || undefined })} /></label>
            </div>
            <label class="field"><span>Issuer (if changed)</span><input class="input" value={up.issuer ?? ''} onInput={(e) => setUp({ ...up, issuer: (e.target as HTMLInputElement).value })} /></label>
            <label class="field"><span>Details</span><textarea class="input" rows={2} value={up.details ?? ''} onInput={(e) => setUp({ ...up, details: (e.target as HTMLTextAreaElement).value })} /></label>
            <label class="field"><span>Print / copy link</span><input class="input" type="url" placeholder="https://…" value={up.copy_link ?? ''} onInput={(e) => setUp({ ...up, copy_link: (e.target as HTMLInputElement).value })} /></label>
            <label class="field"><span>Notes</span><input class="input" value={up.notes ?? ''} onInput={(e) => setUp({ ...up, notes: (e.target as HTMLInputElement).value })} /></label>
            {up.effective_on && <button type="button" class="btn ghost sm" onClick={() => setUp({})}>Clear upcoming policy</button>}
          </div>
        </details>
        <label class="field"><span>Notes</span><textarea class="input" rows={2} value={f.notes ?? ''} onInput={(e) => set('notes', (e.target as HTMLTextAreaElement).value)} /></label>
        <div class="row between" style="margin:0 2px 16px"><span>Pin to top</span><Switch label="Pin" on={!!f.pinned} onChange={(v) => set('pinned', v)} /></div>
        <button class="btn primary block" onClick={save}>Save</button>
        {!isNew && !confirmDelete && <button type="button" class="btn ghost danger block" style="margin-top:8px" onClick={() => setConfirmDelete(true)}><Icon name="trash" size={18} /> Delete</button>}
        {!isNew && confirmDelete && (
          <div class="card" style="margin-top:10px;padding:12px;border-color:var(--danger)">
            <p class="small" style="margin:0 0 10px">Delete “{(rec as Rec).name}”?</p>
            <div class="row" style="gap:8px;justify-content:flex-end">
              <button type="button" class="btn ghost sm" onClick={() => setConfirmDelete(false)}>Cancel</button>
              <button type="button" class="btn primary sm" style="background:var(--danger);color:var(--on-accent)" onClick={del}>Delete</button>
            </div>
          </div>
        )}
      </Sheet>
      <DriveFilePickerSheet
        open={pickDrive}
        onClose={() => setPickDrive(false)}
        onPick={(picked) => {
          setF((cur) => ({
            ...cur,
            name: cur.name?.trim() ? cur.name : picked.name,
            category: cur.category && cur.category !== 'other' ? cur.category : (picked.category || 'other'),
            location: picked.location,
            link: picked.link,
          }))
          toast('File linked')
        }}
      />
    </>
  )
}

/** Progressive disclosure drawer: secondary fields, Current + Upcoming policy sections, and View / Print Copy action. */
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
  const cls = expCss(st)
  const upcoming = rec ? normalizeUpcomingPolicy(rec.upcoming_policy) : null
  const isDriveFolder = rec?.location && /(ariadne|google drive|life system|records \/)/i.test(rec.location)
  const copyHref = rec?.copy_link || rec?.link || null

  return (
    <Sheet open={!!rec} onClose={onClose} title={rec?.name ?? 'Record'} drawer>
      {rec && cat && (
        <div class="rec-detail">
          <div class="row wrap" style="gap:8px;margin-bottom:14px">
            <span class="rec-cat-pill" style={`--c:${cat.c}`}>
              <Icon name={cat.icon} size={13} />
              {cat.label}
            </span>
            {rec.auto_renew && (
              <span class="rec-cat-pill" style="--c:var(--sky)">
                <Icon name="repeat" size={12} /> Auto-renews
              </span>
            )}
            {upcoming && (
              <span class="rec-cat-pill" style="--c:var(--mint)">
                <Icon name="clock" size={12} /> Upcoming policy
              </span>
            )}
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

          <section class={upcoming ? 'rec-policy-sec' : ''}>
            {upcoming && <div class="rec-policy-h">Current policy</div>}
            {rec.issuer && (
              <div class="rec-detail-row">
                <span class="rec-detail-k">Issuer</span>
                <span class="rec-detail-v">{rec.issuer}</span>
              </div>
            )}

            {st !== 'none' && (
              <div class={`exp-pill ${cls}`} style="margin:2px 0 14px">
                <Icon name={st === 'expired' ? 'alert' : st === 'soon' ? 'clock' : st === 'auto_soon' || st === 'auto_recent' ? 'repeat' : 'check'} size={14} />
                {expText(rec)}
              </div>
            )}

            {rec.details && (
              <div class="rec-detail-block">
                <span class="rec-detail-k">Key details</span>
                <p class="rec-detail-p"><TextWithLinks text={rec.details} /></p>
              </div>
            )}
          </section>

          {upcoming && (
            <section class="rec-policy-sec upcoming">
              <div class="rec-policy-h">Upcoming policy</div>
              <div class="rec-detail-row">
                <span class="rec-detail-k">Effective</span>
                <span class="rec-detail-v">{upcoming.effective_on}</span>
              </div>
              {upcoming.expires_on && (
                <div class="rec-detail-row">
                  <span class="rec-detail-k">Expires</span>
                  <span class="rec-detail-v">{upcoming.expires_on}</span>
                </div>
              )}
              {upcoming.issuer && (
                <div class="rec-detail-row">
                  <span class="rec-detail-k">Issuer</span>
                  <span class="rec-detail-v">{upcoming.issuer}</span>
                </div>
              )}
              {upcoming.details && <p class="rec-detail-p" style="margin-top:6px"><TextWithLinks text={upcoming.details} /></p>}
              {upcoming.notes && <p class="faint small" style="margin-top:4px">{upcoming.notes}</p>}
              {(upcoming.copy_link || upcoming.link) && (
                <div class="row wrap" style="gap:8px;margin-top:10px">
                  {upcoming.copy_link && (
                    <a class="btn sm ghost" href={upcoming.copy_link} target="_blank" rel="noopener noreferrer">
                      <Icon name="file" size={14} /> View / Print Copy
                    </a>
                  )}
                  {upcoming.link && (
                    <a class="btn sm ghost" href={upcoming.link} target="_blank" rel="noopener noreferrer">
                      <Icon name="external" size={14} /> Open {linkLabel(upcoming.link)}
                    </a>
                  )}
                </div>
              )}
            </section>
          )}

          {(rec.location || rec.link || rec.copy_link) && (
            <div class="rec-detail-block">
              <span class="rec-detail-k">File &amp; location</span>
              {rec.location && (
                <div class="row" style="gap:7px;margin-top:4px;font-size:13.5px">
                  <Icon name={isDriveFolder ? 'folder' : 'mapPin'} size={15} />
                  <span>{rec.location}</span>
                </div>
              )}
              <div class="row wrap" style="gap:8px;margin-top:10px">
                {rec.copy_link && (
                  <a class="btn sm primary" href={rec.copy_link} target="_blank" rel="noopener noreferrer">
                    <Icon name="file" size={14} /> View / Print Copy
                  </a>
                )}
                {rec.link && (
                  <a class="btn sm ghost" href={rec.link} target="_blank" rel="noopener noreferrer">
                    <Icon name="external" size={14} /> Open {linkLabel(rec.link)}
                  </a>
                )}
              </div>
              {rec.link && <span class="faint tiny detail-raw-url" style="display:block;margin-top:6px">{rec.link}</span>}
            </div>
          )}

          {rec.login_hint && (
            <div class="rec-detail-block">
              <span class="rec-detail-k">Portal hint</span>
              <p class="rec-detail-p">{rec.login_hint}</p>
            </div>
          )}

          {rec.notes && (
            <div class="rec-detail-block">
              <span class="rec-detail-k">Notes</span>
              <p class="rec-detail-p"><TextWithLinks text={rec.notes} /></p>
            </div>
          )}

          {!rec.details && !rec.location && !rec.link && !rec.copy_link && !rec.login_hint && !rec.notes && !upcoming && (
            <p class="faint small" style="margin:8px 0 16px">No details saved yet.</p>
          )}

          <div class="row wrap" style="gap:8px;margin-top:18px;padding-top:14px;border-top:1px solid var(--line)">
            <button type="button" class="btn primary grow" onClick={() => onEdit(rec)}>
              <Icon name="edit" size={16} /> Edit record
            </button>
            {copyHref && (
              <a class="btn ghost" href={copyHref} target="_blank" rel="noopener noreferrer">
                <Icon name="file" size={15} /> {rec.copy_link ? 'Print copy' : 'Open'}
              </a>
            )}
          </div>
        </div>
      )}
    </Sheet>
  )
}

/** Glanceable overview card: title, category/issuer badge, calm auto-renew or expiry indicator, and quick copy/open links. */
export function RecCard({ r, onOpen, preview }: { r: Rec; onOpen?: () => void; preview?: string }) {
  const st = expState(r), cat = catOf(r.category)
  const cls = expCss(st)
  const upcoming = normalizeUpcomingPolicy(r.upcoming_policy)
  const isDrive = !!r.link && /drive\.google\.com|docs\.google\.com/i.test(r.link)
  const copyTarget = r.copy_link || r.link || null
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
        {upcoming && st !== 'expired' && <span class="rec-next-pill">Upcoming</span>}
      </header>

      <footer class="rec-foot">
        {st !== 'none' ? (
          <span class={`exp ${cls}`}>
            <Icon name={st === 'expired' ? 'alert' : st === 'soon' ? 'clock' : st === 'auto_soon' || st === 'auto_recent' ? 'repeat' : 'check'} size={13} />
            {expText(r)}
          </span>
        ) : (
          <span class="faint tiny">No expiry</span>
        )}
        <div class="rec-foot-actions">
          {copyTarget && (
            <a
              class="rec-open rec-copy"
              href={copyTarget}
              target="_blank"
              rel="noopener noreferrer"
              aria-label={`View or print copy of ${r.name}`}
              title="View / Print Copy"
            >
              <Icon name="file" size={13} />
              <span>Copy</span>
            </a>
          )}
          {r.link && r.link !== copyTarget && (
            <a
              class="rec-open"
              href={r.link}
              target="_blank"
              rel="noopener noreferrer"
              aria-label={`Open ${r.name} in ${isDrive ? 'Drive' : 'browser'}`}
            >
              <Icon name={isDrive ? 'folder' : 'external'} size={13} />
              <span>{isDrive ? 'Drive' : 'Open'}</span>
            </a>
          )}
        </div>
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
        <span class="rec-cat-pill" style={`--c:${isPending ? 'var(--gold-text)' : 'var(--mint)'}`}>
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
  const drive = useStore((s) => s.drive)
  const tasks = useStore((s) => s.tasks)
  const demo = useStore((s) => s.demo)
  const rows = useRows<Rec>('records')
  const assets = useRows<Asset>('assets')
  const redundancies = useRows<FileRedundancy>('file_redundancies')
  const [q, setQ] = useState('')
  const [cat, setCat] = useState<string | null>(null)
  const [viewing, setViewing] = useState<Rec | null>(null)
  const [edit, setEdit] = useState<Rec | Partial<Rec> | null>(null)
  const [dupOpen, setDupOpen] = useState(false)
  const [vehSheet, setVehSheet] = useState<Asset | null>(null)
  const syncedRef = useRef<Set<string>>(new Set())

  // Auto-promote effective upcoming_policy entries and ensure renewal check tasks within 30 days.
  useEffect(() => {
    if (!rows?.length) return
    const t0 = today()
    for (const r of rows) {
      if (!isUpcomingEffective(r, t0)) continue
      const guard = `promote:${r.id}:${normalizeUpcomingPolicy(r.upcoming_policy)?.effective_on ?? ''}`
      if (syncedRef.current.has(guard)) continue
      syncedRef.current.add(guard)
      const patch = promoteUpcomingPolicy(r)
      if (patch) {
        patchRow('records', r.id, patch)
          .then(() => toast(`Updated ${r.name} to upcoming policy`))
          .catch(() => { syncedRef.current.delete(guard) })
      }
    }
    if (demo) return
    const assetTags = new Map<string, string>()
    for (const a of assets ?? []) if (a.tag) assetTags.set(a.id, a.tag)
    const planned = planMissingRenewalTasks(rows, tasks, t0, assetTags)
    for (const p of planned) {
      if (syncedRef.current.has(p.external_id)) continue
      syncedRef.current.add(p.external_id)
      addTask(p).catch(() => { syncedRef.current.delete(p.external_id) })
    }
  }, [rows, assets, tasks.length, demo])

  const rank = (r: Rec) => ({ expired: 0, soon: 1, auto_recent: 2, auto_soon: 3, ok: 4, none: 5 })[expState(r)]
  const list = (rows ?? [])
    .filter((r) => !cat || r.category === cat)
    .filter((r) => !q || `${r.name} ${r.issuer ?? ''} ${r.details ?? ''} ${r.location ?? ''} ${r.notes ?? ''}`.toLowerCase().includes(q.toLowerCase()))
    .sort((a, b) => Number(b.pinned) - Number(a.pinned) || rank(a) - rank(b) || (a.expires_on ?? '9').localeCompare(b.expires_on ?? '9') || a.name.localeCompare(b.name))
  const used = CATS.filter((c) => rows?.some((r) => r.category === c.k))
  const attention = (rows ?? []).filter((r) => needsRenewalAttention(r)).length
  const pendingDups = (redundancies ?? []).filter((f) => f.status === 'pending_review')
  const primaryVehicle = (assets ?? []).find((a) => a.kind === 'vehicle') ?? null
  const vehSpecs = primaryVehicle ? deriveVehicleSpecs(primaryVehicle, rows) : null

  return (
    <div class="rec-page">
      <PageHead hub={hub} title="Documents" sub={attention ? `${attention} need attention` : undefined} back="#/more" icon="layers" color="var(--peach)"
        action={<button class="btn primary sm" onClick={() => setEdit(blank())}><Icon name="plus" size={16} />Add</button>} />

      {/* Archive & Atlas quick bar */}
      <div class="vault-strip" style="margin-bottom:14px">
        <span class="m-ico" style="--c:var(--orange)"><Icon name="branch" size={16} /></span>
        <div class="grow" style="min-width:0">
          <div class="small w6">Archive</div>
          <div class="faint tiny">
            {drive
              ? `${drive.inbox_count} in Inbox · ${drive.record_categories} folders`
              : 'Browse files and folders'}
          </div>
        </div>
        <div class="row wrap" style="gap:6px">
          <a class="btn sm primary" href="#/records/atlas">
            <Icon name="branch" size={13} /> Open Atlas
          </a>
          {drive?.records_url && (
            <a class="btn sm ghost" href={drive.records_url} target="_blank" rel="noopener noreferrer">
              <Icon name="external" size={13} /> Drive
            </a>
          )}
        </div>
      </div>

      {rows === null ? <div class="skeleton" /> : !rows.length ? (
        <div class="card soft"><p class="muted">No documents yet. Add insurance, IDs, permits, or receipts.</p></div>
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
      <PageHead hub={hub} title="Your things" back="#/more" icon="car" color="var(--sky)" />
      <AssetsStrip />
      <div style="height:14px" />
      <Inventories />
    </>
  )
}
