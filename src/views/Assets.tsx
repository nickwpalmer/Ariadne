import { useEffect, useState } from 'preact/hooks'
import { useRows, addRow, patchRow, dropRow, registerDemo } from '../lib/rows'
import { useStore, toast, areaByKey } from '../lib/store'
import { daysBetween, detroitYear, fmtDay, fmtShort, fromKey, today, inDays } from '../lib/dates'
import type { Task, VehicleSpecs } from '../lib/types'
import { RecCard, RecordDetailSheet, RecordEditor, expState, expText, type Rec } from './Records'
import { ListSheet, type Item as InvItem } from './Inventory'
import { TaskRow, TaskSheet, AddTask, openTask } from './Tasks'
import { Icon } from '../ui/icons'
import { Card, PageHead, Sheet, haptic } from '../ui/kit'

/**
 * Assets: the things you need to function, like your car and your apartment.
 * Each one has a page that pulls together its records (records.asset_id), its maintenance log (asset_logs),
 * its open tasks (tasks tagged with assets.tag) and, for a home, its inventory list (assets.inventory_list).
 * Vehicle quick-reference specs (VIN, plate, year/make/model, registration expiry) live optionally in `meta`.
 */
export type Asset = {
  id: string; name: string; kind: 'vehicle' | 'home' | 'other'; tag: string | null; details: string | null
  inventory_list: string | null; notes: string | null; sort: number; meta?: VehicleSpecs | null
}
export type Log = { id: string; asset_id: string; done_on: string; what: string; miles: number | null; cost: number | null; where_done: string | null; notes: string | null }

const KIND = {
  vehicle: { icon: 'car', c: 'var(--sky)', label: 'Vehicle', starters: [['Registration', 'vehicle', true], ['Car insurance', 'insurance', true], ['Parking pass', 'permit', true], ['Title', 'vehicle', false]] as [string, string, boolean][] },
  home: { icon: 'home', c: 'var(--peach)', label: 'Home', starters: [['Lease', 'housing', false], ['Renters insurance', 'insurance', true]] as [string, string, boolean][] },
  other: { icon: 'layers', c: 'var(--lilac)', label: 'Other', starters: [] as [string, string, boolean][] },
}

registerDemo('assets', () => [
  {
    id: 'as1',
    name: '2018 Compact Hybrid',
    kind: 'vehicle',
    tag: 'car',
    details: 'Commuter hatchback; keep routine oil & tire logs here.',
    inventory_list: null,
    notes: null,
    sort: 1,
    meta: { year: '2018', make: 'Sample', model: 'Hybrid', plate: 'ABC123', vin: '1SAMPLE0000000000', registration_expires: inDays(42), color: null, trim: null },
  },
  { id: 'as2', name: 'Main Apartment', kind: 'home', tag: 'apartment', details: '2BR apartment lease & utility records.', inventory_list: 'Apartment', notes: null, sort: 2, meta: null },
] as never)
registerDemo('asset_logs', () => [
  { id: 'al1', asset_id: 'as1', done_on: inDays(-60), what: 'Oil change', miles: 112400, cost: 54, where_done: 'Quick lube', notes: null },
  { id: 'al2', asset_id: 'as1', done_on: inDays(-220), what: 'New front tires', miles: 108200, cost: 260, where_done: null, notes: null },
] as never)

const findAsset = (list: Asset[] | null, ref: string) => list?.find((a) => a.id === ref || a.tag === ref)
const href = (a: Asset) => `#/records/${a.tag || a.id}`
const money = (n: number) => `$${Math.round(n).toLocaleString()}`

/** Read stored specs in assets.meta with non-breaking fallbacks from name and linked records. */
export function deriveVehicleSpecs(asset: Asset, recs: Rec[] | null): VehicleSpecs {
  const m = (asset.meta && typeof asset.meta === 'object' ? asset.meta : {}) as VehicleSpecs
  const nameMatch = asset.name.match(/^\s*(\d{4})\s+([A-Za-z-]+)\s+(.+?)\s*$/)
  const linked = (recs ?? []).filter((r) => r.asset_id === asset.id)
  let plateFromRec: string | null = null
  for (const r of linked) {
    const hit = `${r.details ?? ''} ${r.notes ?? ''}`.match(/\bplate(?:\s*(?:#|:|no\.?))?\s+([A-Z0-9-]{4,10})\b/i)
    if (hit?.[1]) { plateFromRec = hit[1].toUpperCase(); break }
  }
  const regRec = linked.find((r) => /registration/i.test(r.name) && r.expires_on)
  return {
    year: m.year?.trim() || nameMatch?.[1] || null,
    make: m.make?.trim() || nameMatch?.[2] || null,
    model: m.model?.trim() || nameMatch?.[3] || null,
    trim: m.trim?.trim() || null,
    color: m.color?.trim() || null,
    vin: m.vin?.trim() || null,
    plate: m.plate?.trim() || plateFromRec || null,
    registration_expires: m.registration_expires || regRec?.expires_on || null,
    photo_url: m.photo_url?.trim() || null,
  }
}

async function copyText(val: string, label: string) {
  try {
    await navigator.clipboard.writeText(val)
    haptic()
    toast(`Copied ${label}`)
  } catch {
    toast(`Couldn’t copy ${label}`, 'error')
  }
}

/** Focused modal/drawer editor for optional vehicle quick-reference fields saved in assets.meta. */
export function VehicleSpecsSheet({
  asset,
  recs,
  onClose,
}: {
  asset: Asset | null
  recs: Rec[] | null
  onClose: () => void
}) {
  const [f, setF] = useState<VehicleSpecs>({})
  useEffect(() => {
    if (asset) setF(deriveVehicleSpecs(asset, recs))
  }, [asset?.id])

  const set = (k: keyof VehicleSpecs, v: string) => setF({ ...f, [k]: v })
  const clean = (v: string | null | undefined) => (v ?? '').trim() || null

  async function save(e?: Event) {
    e?.preventDefault()
    if (!asset) return
    const rawPhoto = clean(f.photo_url)
    if (rawPhoto && !/^https:\/\//i.test(rawPhoto)) {
      toast('Photo link must start with https://', 'error')
      return
    }
    const meta: VehicleSpecs = {
      year: clean(f.year),
      make: clean(f.make),
      model: clean(f.model),
      trim: clean(f.trim),
      color: clean(f.color),
      vin: clean(f.vin)?.toUpperCase() ?? null,
      plate: clean(f.plate)?.toUpperCase() ?? null,
      registration_expires: clean(f.registration_expires),
      photo_url: rawPhoto,
    }
    haptic()
    onClose()
    try {
      await patchRow('assets', asset.id, { meta })
      toast('Vehicle info saved')
    } catch { /* toast shown */ }
  }

  return (
    <Sheet open={!!asset} onClose={onClose} title={asset ? `${asset.name} — Quick reference` : 'Vehicle info'} drawer>
      {asset && (
        <form onSubmit={save}>
          <div class="row" style="gap:10px">
            <label class="field" style="width:96px;flex:none">
              <span>Year</span>
              <input class="input" inputMode="numeric" placeholder="2020" value={f.year ?? ''} onInput={(e) => set('year', (e.target as HTMLInputElement).value)} />
            </label>
            <label class="field grow">
              <span>Make</span>
              <input class="input" placeholder="Toyota" value={f.make ?? ''} onInput={(e) => set('make', (e.target as HTMLInputElement).value)} />
            </label>
          </div>
          <div class="row" style="gap:10px">
            <label class="field grow">
              <span>Model</span>
              <input class="input" placeholder="Sedan" value={f.model ?? ''} onInput={(e) => set('model', (e.target as HTMLInputElement).value)} />
            </label>
            <label class="field" style="width:130px;flex:none">
              <span>Trim / Color</span>
              <input class="input" placeholder="Base, Gray…" value={f.trim ?? f.color ?? ''} onInput={(e) => set('trim', (e.target as HTMLInputElement).value)} />
            </label>
          </div>
          <div class="row" style="gap:10px">
            <label class="field grow">
              <span>License plate</span>
              <input
                class="input mono"
                placeholder="ABC123"
                value={f.plate ?? ''}
                onInput={(e) => set('plate', (e.target as HTMLInputElement).value.toUpperCase())}
              />
            </label>
            <label class="field grow">
              <span>Registration expires</span>
              <input
                class="input"
                type="date"
                value={f.registration_expires ?? ''}
                onInput={(e) => set('registration_expires', (e.target as HTMLInputElement).value)}
              />
            </label>
          </div>
          <label class="field">
            <span>VIN</span>
            <div class="row" style="gap:6px">
              <input
                class="input grow mono"
                placeholder="17-character VIN"
                value={f.vin ?? ''}
                onInput={(e) => set('vin', (e.target as HTMLInputElement).value.toUpperCase())}
              />
              {f.vin && (
                <button type="button" class="icon-btn sm" aria-label="Copy VIN" onClick={() => copyText(f.vin!, 'VIN')}>
                  <Icon name="copy" size={15} />
                </button>
              )}
            </div>
          </label>
          <label class="field">
            <span>Photo link (optional)</span>
            <input
              class="input"
              type="url"
              placeholder="https://drive.google.com/…"
              value={f.photo_url ?? ''}
              onInput={(e) => set('photo_url', (e.target as HTMLInputElement).value)}
            />
          </label>
          <div class="row" style="gap:8px;margin-top:8px">
            <button type="submit" class="btn primary grow">Save vehicle info</button>
            <a class="btn ghost" href={href(asset)} onClick={onClose}>Car page</a>
          </div>
        </form>
      )}
    </Sheet>
  )
}

/** Glanceable VIN / Plate / Make / Model / Registration card shown on a vehicle's asset page. */
export function VehicleSpecsCard({
  asset,
  recs,
  onEdit,
}: {
  asset: Asset
  recs: Rec[] | null
  onEdit: () => void
}) {
  const s = deriveVehicleSpecs(asset, recs)
  const ymm = [s.year, s.make, s.model].filter(Boolean).join(' ')
  const regState = s.registration_expires ? expState({ expires_on: s.registration_expires }) : 'none'
  const regCls = regState === 'ok' ? 'fine' : regState

  return (
    <Card
      title="Vehicle quick reference"
      icon="car"
      accent="var(--sky)"
      action={
        <button type="button" class="btn ghost sm" onClick={onEdit}>
          <Icon name="edit" size={15} />Edit
        </button>
      }
    >
      <div class="veh-grid">
        <div class="veh-cell">
          <span class="veh-k">Year / Make / Model</span>
          <span class="veh-v">{ymm || <span class="faint">Not set</span>}</span>
        </div>
        <div class="veh-cell">
          <span class="veh-k">License plate</span>
          <span class="veh-v row" style="gap:6px">
            <span class={s.plate ? 'mono' : 'faint'}>{s.plate || 'Not set'}</span>
            {s.plate && (
              <button type="button" class="icon-btn xs" aria-label="Copy license plate" title="Copy plate" onClick={() => copyText(s.plate!, 'plate')}>
                <Icon name="copy" size={13} />
              </button>
            )}
          </span>
        </div>
        <div class="veh-cell veh-span">
          <span class="veh-k">VIN</span>
          <span class="veh-v row" style="gap:6px">
            {s.vin ? (
              <>
                <span class="mono" style="letter-spacing:0.04em;overflow-wrap:anywhere">{s.vin}</span>
                <button type="button" class="icon-btn xs" aria-label="Copy VIN" title="Copy VIN" onClick={() => copyText(s.vin!, 'VIN')}>
                  <Icon name="copy" size={13} />
                </button>
              </>
            ) : (
              <button type="button" class="link-btn faint" onClick={onEdit}>+ Add VIN</button>
            )}
          </span>
        </div>
        <div class="veh-cell">
          <span class="veh-k">Registration</span>
          <span class="veh-v">
            {s.registration_expires ? (
              <span class={`exp-pill ${regCls}`}>
                <Icon name={regState === 'expired' ? 'alert' : regState === 'soon' ? 'clock' : 'check'} size={13} />
                {expText({ expires_on: s.registration_expires, renews: true })}
              </span>
            ) : (
              <button type="button" class="link-btn faint" onClick={onEdit}>+ Add expiry date</button>
            )}
          </span>
        </div>
        {(s.trim || s.color) && (
          <div class="veh-cell">
            <span class="veh-k">Trim / Color</span>
            <span class="veh-v">{[s.trim, s.color].filter(Boolean).join(' · ')}</span>
          </div>
        )}
      </div>
    </Card>
  )
}

/** The row of assets at the top of Your things. */
export function AssetsStrip() {
  const assets = useRows<Asset>('assets')
  const recs = useRows<Rec>('records')
  const tasks = useStore((s) => s.tasks)
  const [adding, setAdding] = useState(false)
  if (!assets) return null
  return (
    <section class="card">
      <div class="card-h"><h2>Cars and places</h2><button class="btn ghost sm" onClick={() => setAdding(true)}><Icon name="plus" size={16} />Add</button></div>
      {!assets.length && <p class="faint small">Add your car or your place to keep its papers, repairs and to-dos on one page.</p>}
      <div class="asset-grid">{assets.map((a) => {
        const k = KIND[a.kind] ?? KIND.other
        const open = a.tag ? tasks.filter((t) => openTask(t) && t.tags?.includes(a.tag!)).length : 0
        const warn = (recs ?? []).filter((r) => r.asset_id === a.id && (expState(r) === 'expired' || expState(r) === 'soon')).length
        const plate = a.kind === 'vehicle' ? deriveVehicleSpecs(a, recs).plate : null
        return (
          <a class="asset" href={href(a)} style={`--c:${k.c}`}>
            <span class="m-ico"><Icon name={k.icon} size={18} /></span>
            <span class="grow" style="min-width:0"><b class="ellipsis" style="display:block">{a.name}</b>
              <span class="faint tiny">{[plate ? `Plate ${plate}` : '', open ? `${open} to do` : 'Nothing to do', warn ? `${warn} record${warn === 1 ? '' : 's'} need a look` : ''].filter(Boolean).join(' · ')}</span></span>
            {warn > 0 && <span class="dot" style="background:var(--gold)" />}
            <Icon name="chev" size={18} />
          </a>
        )
      })}</div>
      <AssetSheet asset={adding ? {} : null} onClose={() => setAdding(false)} />
    </section>
  )
}

/** Normalize a Google Drive share link to a direct viewable image URL if a file ID is present, otherwise pass https URL through. */
function resolveDriveImageUrl(url: string | null | undefined): string | null {
  if (!url || !/^https:\/\//i.test(url)) return null
  const m = url.match(/drive\.google\.com\/file\/d\/([A-Za-z0-9_-]+)/)
  if (m?.[1]) return `https://drive.google.com/uc?export=view&id=${m[1]}`
  return url
}

/**
 * Sleek continuous single-stroke golden Thread silhouette of a 2015 Ford C-Max Hybrid 5-door hatchback.
 * Pure SVG with a single unbroken <path> and satin-gold linear gradient — zero external images or personal data.
 */
function VehicleSilhouetteSvg() {
  return (
    <svg
      class="veh-silhouette"
      viewBox="0 0 380 132"
      fill="none"
      role="img"
      aria-label="Hatchback silhouette"
    >
      <defs>
        <linearGradient id="cmax-thread-grad" x1="0%" y1="100%" x2="100%" y2="0%">
          <stop offset="0%" stop-color="var(--ring-lo, #824f06)" />
          <stop offset="45%" stop-color="var(--gold)" />
          <stop offset="80%" stop-color="var(--ring-hi, #fae596)" />
          <stop offset="100%" stop-color="var(--ring-hi, #fff8dc)" />
        </linearGradient>
      </defs>
      {/* Subtle ambient aureole pass */}
      <path
        d="M 18 96 L 62 96 A 22 22 0 1 1 106 96 A 22 22 0 1 1 62 96 M 62 96 L 106 96 L 260 96 A 22 22 0 1 1 304 96 A 22 22 0 1 1 260 96 L 304 96 L 344 96 C 354 96 359 90 356 80 L 349 62 C 345 53 335 49 321 47 L 274 42 C 254 24 226 16 184 16 C 142 16 108 21 82 28 C 68 32 59 42 52 57 L 44 69 C 34 73 27 80 28 89 C 29 94 38 96 52 96 L 362 96"
        stroke="var(--gold)"
        stroke-width="11"
        stroke-linecap="round"
        stroke-linejoin="round"
        opacity="0.14"
      />
      {/* Main continuous single-stroke golden Thread */}
      <path
        d="M 18 96 L 62 96 A 22 22 0 1 0 106 96 L 260 96 A 22 22 0 1 0 304 96 L 344 96 C 354 96 359 90 356 80 L 349 62 C 345 53 335 49 321 47 L 274 42 C 254 24 226 16 184 16 C 142 16 108 21 82 28 C 68 32 59 42 52 57 L 44 69 C 34 73 27 80 28 89 C 29 94 38 96 52 96"
        stroke="url(#cmax-thread-grad)"
        stroke-width="3.6"
        stroke-linecap="round"
        stroke-linejoin="round"
      />
      {/* Subtle wheel inner hubs & daylight greenhouse crease */}
      <path
        d="M 110 47 C 135 28 165 25 204 25 C 234 25 254 31 268 44 L 110 47"
        stroke="url(#cmax-thread-grad)"
        stroke-width="1.6"
        stroke-linecap="round"
        stroke-linejoin="round"
        opacity="0.45"
      />
      <circle cx="84" cy="96" r="10.5" stroke="url(#cmax-thread-grad)" stroke-width="2" opacity="0.65" />
      <circle cx="282" cy="96" r="10.5" stroke="url(#cmax-thread-grad)" stroke-width="2" opacity="0.65" />
    </svg>
  )
}

function VehicleHero({ asset, specs, latestMiles, annualSpend, logCount, onEdit }: {
  asset: Asset
  specs: VehicleSpecs
  latestMiles: number | null
  annualSpend: number
  logCount: number
  onEdit: () => void
}) {
  const [imgErr, setImgErr] = useState(false)
  const photo = !imgErr ? resolveDriveImageUrl(specs.photo_url) : null

  return (
    <section class="veh-hero card">
      <div class="veh-hero-visual">
        {photo ? (
          <img
            src={photo}
            alt={asset.name}
            class="veh-photo"
            loading="lazy"
            onError={() => setImgErr(true)}
          />
        ) : (
          <VehicleSilhouetteSvg />
        )}
      </div>
      <div class="veh-hero-meta">
        <div class="veh-stat-strip">
          <div class="veh-stat">
            <span class="veh-stat-k">Odometer</span>
            <b class="veh-stat-v">{latestMiles != null ? `${latestMiles.toLocaleString()} mi` : '—'}</b>
          </div>
          <div class="veh-stat">
            <span class="veh-stat-k">{detroitYear()} spend</span>
            <b class="veh-stat-v">{annualSpend > 0 ? money(annualSpend) : '$0'}</b>
          </div>
          <div class="veh-stat">
            <span class="veh-stat-k">Records</span>
            <b class="veh-stat-v">{logCount}</b>
          </div>
        </div>
        <button type="button" class="btn ghost sm veh-hero-photo-btn" onClick={onEdit}>
          <Icon name={photo ? 'edit' : 'plus'} size={14} /> {photo ? 'Specs / Photo' : 'Add photo / specs'}
        </button>
      </div>
    </section>
  )
}

type MaintPlanItem = {
  label: string
  match: RegExp
  intervalMiles?: number
  intervalMonths?: number
  logWhat: string
}

const MAINTENANCE_PLAN: MaintPlanItem[] = [
  { label: 'Oil & filter', match: /oil/i, intervalMiles: 10000, intervalMonths: 12, logWhat: 'Oil change + filter' },
  { label: 'Tire rotation', match: /rotat|new tires/i, intervalMiles: 10000, logWhat: 'Tire rotation' },
  { label: 'Cabin air filter', match: /cabin\s*air|cabin\s*filter/i, intervalMiles: 20000, intervalMonths: 12, logWhat: 'Cabin air filter' },
  { label: 'Engine air filter', match: /engine\s*air|air\s*filter/i, intervalMiles: 30000, logWhat: 'Engine air filter' },
  { label: 'Brake fluid flush', match: /brake\s*fluid/i, intervalMonths: 36, logWhat: 'Brake fluid flush' },
  { label: 'Coolant flush', match: /coolant|cooling\s*system|thermostat/i, intervalMonths: 36, logWhat: 'Coolant flush' },
  { label: 'Spark plugs', match: /spark\s*plug/i, intervalMiles: 100000, logWhat: 'Spark plugs' },
  { label: '12V battery', match: /battery/i, intervalMonths: 60, logWhat: '12V battery replacement' },
]

type MaintStatus = {
  item: MaintPlanItem
  state: 'due' | 'soon' | 'ok' | 'unknown'
  detail: string
  lastDate: string | null
}

function evaluateMaintenancePlan(logs: Log[], latestMiles: number | null): MaintStatus[] {
  const sorted = [...logs].sort((a, b) => b.done_on.localeCompare(a.done_on))
  const t0 = today()
  return MAINTENANCE_PLAN.map((item) => {
    const hit = sorted.find((l) => item.match.test(l.what))
    if (!hit) return { item, state: 'unknown', detail: 'Not logged yet', lastDate: null }
    const ageDays = daysBetween(hit.done_on, t0)
    const months = ageDays / 30.4375
    const milesSince = latestMiles != null && hit.miles != null ? latestMiles - hit.miles : null

    let state: MaintStatus['state'] = 'ok'
    const bits: string[] = []
    if (hit.miles != null && item.intervalMiles && milesSince != null) {
      const left = item.intervalMiles - milesSince
      if (left <= 0) state = 'due'
      else if (left <= Math.max(1500, item.intervalMiles * 0.15)) state = 'soon'
      bits.push(left <= 0 ? `${Math.abs(left).toLocaleString()} mi over` : `${left.toLocaleString()} mi left`)
    }
    if (item.intervalMonths) {
      const monthsLeft = item.intervalMonths - months
      if (monthsLeft <= 0) state = 'due'
      else if (monthsLeft <= 2 && state !== 'due') state = 'soon'
      if (!bits.length) {
        const dueLabel = monthsLeft <= 0
          ? `${Math.round(Math.abs(monthsLeft))}mo overdue`
          : monthsLeft < 2
            ? `${Math.max(1, Math.round(monthsLeft * 30))}d left`
            : `${Math.round(monthsLeft)}mo left`
        bits.push(dueLabel)
      }
    }
    const lastStr = fmtShort(hit.done_on) + (fromKey(hit.done_on).getFullYear() !== detroitYear() ? ` '${String(fromKey(hit.done_on).getFullYear()).slice(-2)}` : '')
    return {
      item,
      state,
      detail: [`Last ${lastStr}`, ...bits].join(' · '),
      lastDate: hit.done_on,
    }
  })
}

/** One asset's page: vehicle hero/silhouette, quick reference, records, maintenance timeline, tasks, inventory. */
export function AssetPage({ ref_ }: { ref_: string }) {
  const assets = useRows<Asset>('assets')
  const recs = useRows<Rec>('records')
  const logs = useRows<Log>('asset_logs')
  const inv = useRows<InvItem>('inventory_items')
  const tasks = useStore((s) => s.tasks)
  const [viewRec, setViewRec] = useState<Rec | null>(null)
  const [editRec, setEditRec] = useState<Rec | Partial<Rec> | null>(null)
  const [editTask, setEditTask] = useState<Task | null>(null)
  const [editLog, setEditLog] = useState<Partial<Log> | null>(null)
  const [editAsset, setEditAsset] = useState<Partial<Asset> | null>(null)
  const [editSpecs, setEditSpecs] = useState(false)
  const [invOpen, setInvOpen] = useState(false)
  const [allLogs, setAllLogs] = useState(false)
  if (!assets) return <div class="skeleton" />
  const a = findAsset(assets, ref_)
  if (!a) return <><PageHead title="Not found" back="#/records/things" /><div class="card"><p class="muted">That isn’t one of your things anymore.</p></div></>
  const k = KIND[a.kind] ?? KIND.other
  const rank = (r: Rec) => ({ expired: 0, soon: 1, auto_recent: 2, auto_soon: 3, ok: 4, none: 5 })[expState(r)]
  const mine = (recs ?? []).filter((r) => r.asset_id === a.id).sort((x, y) => rank(x) - rank(y))
  const missing = k.starters.filter(([n]) => !mine.some((r) => r.name.toLowerCase().includes(n.toLowerCase().replace(/^car /, ''))))
  const open = a.tag ? tasks.filter((t) => openTask(t) && t.tags?.includes(a.tag!)).sort((x, y) => (x.due_date ?? '9').localeCompare(y.due_date ?? '9')) : []
  const log = (logs ?? []).filter((l) => l.asset_id === a.id)
  const spent = log.filter((l) => l.done_on >= `${detroitYear()}-01-01`).reduce((s, l) => s + (l.cost ?? 0), 0)
  const items = a.inventory_list ? (inv ?? []).filter((i) => i.list === a.inventory_list) : []
  const home = areaByKey('home')
  const sortedLogs = [...log].sort((x, y) => y.done_on.localeCompare(x.done_on))
  const latestMiles = log.reduce<number | null>((max, l) => (l.miles != null && (max == null || l.miles > max) ? l.miles : max), null)
  const latestSvc = sortedLogs.find((l) => /oil|service|maint/i.test(l.what)) ?? sortedLogs[0]
  const staleSvc = a.kind === 'vehicle' && (!latestSvc || daysBetween(latestSvc.done_on, today()) >= 180)
  const specs = a.kind === 'vehicle' ? deriveVehicleSpecs(a, recs) : null
  const regSoon = specs?.registration_expires && daysBetween(today(), specs.registration_expires) <= 30
  const reminders = a.kind === 'vehicle' ? evaluateMaintenancePlan(log, latestMiles) : []
  return (
    <>
      <PageHead title={a.name} sub={a.kind === 'vehicle' && specs?.plate ? `${k.label} · Plate ${specs.plate}` : k.label} back="#/records/things" icon={k.icon} color={k.c}
        action={<button class="btn ghost sm" onClick={() => setEditAsset(a)}><Icon name="edit" size={16} />Edit</button>} />

      {a.kind === 'vehicle' && specs && (
        <VehicleHero
          asset={a}
          specs={specs}
          latestMiles={latestMiles}
          annualSpend={spent}
          logCount={log.length}
          onEdit={() => setEditSpecs(true)}
        />
      )}

      {staleSvc && (
        <div class="alert-banner">
          <Icon name="car" size={16} />
          <span class="grow">
            {latestSvc
              ? `Last ${latestSvc.what.toLowerCase()} was ${daysBetween(latestSvc.done_on, today())} days ago.`
              : 'No service logged yet.'}
          </span>
          <button type="button" class="btn sm primary" onClick={() => setEditLog({ asset_id: a.id, done_on: today(), what: 'Oil change + filter' })}>
            Log oil change
          </button>
        </div>
      )}
      {regSoon && specs?.registration_expires && (
        <div class="alert-banner warn">
          <Icon name="alert" size={16} />
          <span class="grow">
            Registration {daysBetween(today(), specs.registration_expires) < 0 ? 'expired' : `due ${fmtShort(specs.registration_expires)}`} ({fromKey(specs.registration_expires).getFullYear()}).
          </span>
          <button type="button" class="btn sm ghost" onClick={() => setEditSpecs(true)}>Update</button>
        </div>
      )}

      {a.kind === 'vehicle' && <VehicleSpecsCard asset={a} recs={recs} onEdit={() => setEditSpecs(true)} />}
      {(a.details || a.notes) && <div class="card soft">{a.details && <p>{a.details}</p>}{a.notes && <p class="muted small" style="margin-top:6px">{a.notes}</p>}</div>}

      <Card title="Records" icon="layers" accent={k.c}>
        {mine.length ? <div class="rec-grid rec-grid-2">{mine.map((r) => <RecCard r={r} onOpen={() => setViewRec(r)} />)}</div> : <p class="faint small">Nothing linked yet.</p>}
        <div class="chips" style="margin-top:10px">
          {missing.map(([n, c, renews]) => <button class="chip small" onClick={() => setEditRec({ name: n, category: c, renews, asset_id: a.id, issuer: '', details: '', location: '', link: '', copy_link: '', login_hint: '', expires_on: null, notes: '', pinned: false })}>+ {n}</button>)}
          <button class="chip small" onClick={() => setEditRec({ name: '', category: a.kind === 'home' ? 'housing' : a.kind === 'vehicle' ? 'vehicle' : 'other', asset_id: a.id, issuer: '', details: '', location: '', link: '', copy_link: '', login_hint: '', expires_on: null, renews: false, notes: '', pinned: false })}>+ Other</button>
        </div>
      </Card>

      {a.kind === 'vehicle' && reminders.length > 0 && (
        <Card title="Maintenance schedule" icon="clock" accent={k.c}>
          <div class="maint-plan">
            {reminders.map((m) => (
              <div class={`maint-row ${m.state}`} key={m.item.label}>
                <div class="grow" style="min-width:0">
                  <div class="row" style="gap:6px">
                    <b class="small">{m.item.label}</b>
                    <span class={`maint-pill ${m.state}`}>
                      {m.state === 'due' ? 'Due' : m.state === 'soon' ? 'Soon' : m.state === 'ok' ? 'Good' : 'Unlogged'}
                    </span>
                  </div>
                  <div class="faint tiny">{m.detail}</div>
                </div>
                <button
                  type="button"
                  class="btn ghost sm"
                  onClick={() => setEditLog({ asset_id: a.id, done_on: today(), what: m.item.logWhat, miles: latestMiles, cost: null, where_done: null, notes: null })}
                >
                  Log
                </button>
              </div>
            ))}
          </div>
        </Card>
      )}

      <Card title="To do" icon="tasks" accent={k.c}>
        <AddTask defaults={{ tags: a.tag ? [a.tag] : [], area_id: home?.id ?? null }} placeholder={`Add a ${a.kind === 'vehicle' ? 'car' : a.kind === 'home' ? 'home' : ''} task…`.replace('  ', ' ')} />
        {open.length ? open.map((t) => <TaskRow t={t} onOpen={setEditTask} />) : <p class="empty" style="padding:8px">Nothing open.</p>}
      </Card>

      <Card title={a.kind === 'home' ? 'Repairs and upkeep' : 'Service timeline'} icon="wrench" accent={k.c}
        action={<button class="btn ghost sm" onClick={() => setEditLog({ asset_id: a.id, done_on: today(), what: '', miles: latestMiles, cost: null, where_done: null, notes: null })}><Icon name="plus" size={16} />Log</button>}>
        {!log.length && <p class="faint small">{a.kind === 'vehicle' ? 'Nothing logged yet. Add oil changes, repairs and inspections with the mileage.' : 'Nothing logged yet. Add repairs, maintenance requests and fixes.'}</p>}
        {a.kind === 'vehicle' ? (
          <div class="svc-timeline">
            {sortedLogs.slice(0, allLogs ? 999 : 8).map((l) => (
              <button type="button" class="svc-tl-item" key={l.id} onClick={() => setEditLog(l)}>
                <span class={`svc-tl-dot ${/purchase/i.test(l.what) ? 'purchase' : /oil|tire|filter|fluid|spark/i.test(l.what) ? 'routine' : 'repair'}`} aria-hidden="true" />
                <div class="svc-tl-body">
                  <div class="svc-tl-top">
                    <span class="svc-tl-title">{l.what}</span>
                    {l.cost != null && <span class="svc-tl-cost">{money(l.cost)}</span>}
                  </div>
                  <div class="svc-tl-meta">
                    <span>{fmtDay(l.done_on).replace(/^\w+, /, '')}</span>
                    {l.miles != null && <span class="svc-tl-pill">{l.miles.toLocaleString()} mi</span>}
                    {l.where_done && <span class="svc-tl-shop">{l.where_done}</span>}
                  </div>
                  {l.notes && <div class="faint tiny svc-tl-notes">{l.notes}</div>}
                </div>
              </button>
            ))}
          </div>
        ) : (
          sortedLogs.slice(0, allLogs ? 999 : 6).map((l) => (
            <button class="inv-item" onClick={() => setEditLog(l)}>
              <span class="grow" style="min-width:0"><div class="ellipsis">{l.what}</div>
                <div class="faint tiny ellipsis">{[fmtDay(l.done_on).replace(/^\w+, /, ''), l.miles != null ? `${l.miles.toLocaleString()} mi` : '', l.where_done ?? '', l.notes ?? ''].filter(Boolean).join(' · ')}</div></span>
              {l.cost != null && <span class="faint small">{money(l.cost)}</span>}
            </button>
          ))
        )}
        {log.length > (a.kind === 'vehicle' ? 8 : 6) && (
          <button class="btn ghost sm block" style="margin-top:10px" onClick={() => setAllLogs(!allLogs)}>
            {allLogs ? 'Show less' : `Show all ${log.length} entries`}
          </button>
        )}
        {a.kind !== 'vehicle' && spent > 0 && <p class="faint tiny" style="margin-top:8px">{money(spent)} this year.</p>}
      </Card>

      {(a.kind === 'home' || a.inventory_list) && (
        <Card title="Inventory" icon="list" accent={k.c}>
          <button class="inv-list" onClick={() => { if (!a.inventory_list) patchRow('assets', a.id, { inventory_list: a.name }).catch(() => {}); setInvOpen(true) }}>
            <span class="grow"><b>{a.inventory_list ?? a.name}</b><div class="faint tiny">{items.length ? `${items.length} item${items.length === 1 ? '' : 's'}` : 'Nothing listed yet'}</div></span><Icon name="chev" />
          </button>
        </Card>
      )}

      <RecordDetailSheet
        rec={viewRec}
        onClose={() => setViewRec(null)}
        onEdit={(r) => { setViewRec(null); setEditRec(r) }}
      />
      <RecordEditor rec={editRec} onClose={() => setEditRec(null)} />
      <TaskSheet task={editTask} onClose={() => setEditTask(null)} />
      <LogSheet log={editLog} vehicle={a.kind === 'vehicle'} onClose={() => setEditLog(null)} />
      <AssetSheet asset={editAsset} onClose={() => setEditAsset(null)} />
      <VehicleSpecsSheet asset={editSpecs ? a : null} recs={recs} onClose={() => setEditSpecs(false)} />
      <ListSheet list={invOpen ? a.inventory_list ?? a.name : null} items={items} onClose={() => setInvOpen(false)} />
    </>
  )
}

function LogSheet({ log, vehicle, onClose }: { log: Partial<Log> | null; vehicle: boolean; onClose: () => void }) {
  const [f, setF] = useState<Partial<Log> | null>(null)
  const cur = f && f.id === log?.id && f.asset_id === log?.asset_id ? f : log
  const set = (p: Partial<Log>) => setF({ ...cur, ...p })
  const num = (v: string) => v === '' ? null : Number(v)
  const txt = (v: string) => v.trim() ? v : null
  async function save() {
    if (!cur?.what?.trim()) { toast('Say what was done', 'error'); return }
    const { id, ...rest } = cur as Log
    const body = { ...rest, what: rest.what.trim() }
    if (id) await patchRow('asset_logs', id, body).catch(() => {})
    else await addRow('asset_logs', body).catch(() => {})
    setF(null); onClose()
  }
  return (
    <Sheet open={!!log} onClose={() => { setF(null); onClose() }} title={log?.id ? 'Edit entry' : 'Log it'}>
      {cur && <>
        {!cur.id && !cur.what && <div class="chips" style="margin-bottom:12px">{(vehicle ? ['Oil change', 'Tire rotation', 'New battery', 'Inspection', 'Repair'] : ['Repair', 'Maintenance request', 'Filter change', 'Cleaning']).map((w) => <button class="chip small" onClick={() => set({ what: w })}>{w}</button>)}</div>}
        <label class="field"><span>What</span><input class="input" value={cur.what ?? ''} onInput={(e) => set({ what: (e.target as HTMLInputElement).value })} /></label>
        <div class="row">
          <label class="field grow"><span>When</span><input class="input" type="date" value={cur.done_on ?? ''} onInput={(e) => set({ done_on: (e.target as HTMLInputElement).value || today() })} /></label>
          {vehicle && <label class="field grow"><span>Miles</span><input class="input" type="number" inputMode="numeric" value={cur.miles ?? ''} onInput={(e) => set({ miles: num((e.target as HTMLInputElement).value) })} /></label>}
          <label class="field grow"><span>Cost ($)</span><input class="input" type="number" inputMode="decimal" value={cur.cost ?? ''} onInput={(e) => set({ cost: num((e.target as HTMLInputElement).value) })} /></label>
        </div>
        <label class="field"><span>Where</span><input class="input" placeholder={vehicle ? 'Shop, or yourself' : 'Office, or yourself'} value={cur.where_done ?? ''} onInput={(e) => set({ where_done: txt((e.target as HTMLInputElement).value) })} /></label>
        <label class="field"><span>Notes</span><input class="input" value={cur.notes ?? ''} onInput={(e) => set({ notes: txt((e.target as HTMLInputElement).value) })} /></label>
        <button class="btn primary block" onClick={save}>Save</button>
        {cur.id && <button class="btn ghost danger block" style="margin-top:8px" onClick={async () => { await dropRow('asset_logs', cur.id!).catch(() => {}); setF(null); onClose() }}><Icon name="trash" size={16} />Remove</button>}
      </>}
    </Sheet>
  )
}

function AssetSheet({ asset, onClose }: { asset: Partial<Asset> | null; onClose: () => void }) {
  const [f, setF] = useState<Partial<Asset> | null>(null)
  const cur = f && f.id === asset?.id ? f : asset
  const set = (p: Partial<Asset>) => setF({ ...cur, ...p })
  async function save() {
    const name = cur?.name?.trim()
    if (!name) { toast('Give it a name', 'error'); return }
    const kind = cur!.kind ?? 'other'
    const tag = (cur!.tag ?? '').trim().toLowerCase().replace(/[^a-z0-9-]+/g, '-') || (kind === 'vehicle' ? 'car' : kind === 'home' ? 'home' : name.toLowerCase().replace(/[^a-z0-9]+/g, '-'))
    const body = { name, kind, tag, details: cur!.details?.trim() || null, notes: cur!.notes?.trim() || null, inventory_list: cur!.inventory_list ?? null }
    if (cur!.id) await patchRow('assets', cur!.id, body).catch(() => {})
    else { await addRow('assets', { ...body, sort: Date.now() % 1e6 }).catch(() => {}); location.hash = `#/records/${tag}` }
    setF(null); onClose()
  }
  return (
    <Sheet open={!!asset} onClose={() => { setF(null); onClose() }} title={asset?.id ? 'Edit' : 'Add a thing you own'}>
      {cur && <>
        <label class="field"><span>Name</span><input class="input" placeholder="2020 Sedan, Oakridge Estates" value={cur.name ?? ''} onInput={(e) => set({ name: (e.target as HTMLInputElement).value })} /></label>
        <div class="chips" style="margin-bottom:10px">{(Object.keys(KIND) as Asset['kind'][]).map((x) => <button class={`chip small ${(cur.kind ?? 'other') === x ? 'on' : ''}`} onClick={() => set({ kind: x })}>{KIND[x].label}</button>)}</div>
        <label class="field"><span>Details</span><textarea class="input" rows={3} placeholder="Model, quirks, what to know" value={cur.details ?? ''} onInput={(e) => set({ details: (e.target as HTMLTextAreaElement).value })} /></label>
        <label class="field"><span>Task tag</span><input class="input" placeholder={cur.kind === 'vehicle' ? 'car' : 'home'} value={cur.tag ?? ''} onInput={(e) => set({ tag: (e.target as HTMLInputElement).value })} /></label>
        <p class="faint tiny" style="margin:-6px 2px 12px">Tasks with this tag show on its page.</p>
        <label class="field"><span>Notes</span><input class="input" value={cur.notes ?? ''} onInput={(e) => set({ notes: (e.target as HTMLInputElement).value })} /></label>
        <button class="btn primary block" onClick={save}>Save</button>
      </>}
    </Sheet>
  )
}
