import {AssistantGuide, AssistantCard} from './AssistantGuide'
import { useEffect, useState } from 'preact/hooks'
import type { ComponentChildren } from 'preact'
import { PRIVATE,STAGE,clearGasConfig, DEFAULT_GAS_URL, gasCall, gasCallWith, getGasToken, getGasUrl, saveGasConfig, validateGasUrl } from '../lib/gas'
import { useStore, setState, toast } from '../lib/store'
import { saveMetric, saveArea, saveProfile, clearData, hydrateBootstrap } from '../lib/db'
import { clearRows } from '../lib/rows'
import { ROLE_LABEL } from '../lib/metrics'
import type { Area, Metric, MetricKind, MetricRole } from '../lib/types'
import { Icon } from '../ui/icons'
import { Sheet, Switch, PageHead } from '../ui/kit'
import { syncAll } from '../lib/sync'
import { relTime } from '../lib/dates'
import { SyncStatus } from './SyncStatus'
import { usePrefs, savePrefs, LOGOS, logoUrl, type Prefs } from '../lib/prefs'
import { haptic, hapticsOn, setHaptics } from '../lib/haptics'
import { APP_VERSION } from '../lib/changelog'
import { encodeQrMatrix, qrSvgPath } from '../lib/qr'
import { NAV } from '../app'

export const VERSION = APP_VERSION

const savePrefsSafe = (patch: Partial<Prefs>) =>
  savePrefs(patch).catch((err) => toast((err as Error).message || 'Could not save setting', 'error'))

function MetricEditor({ open, metric, onClose }: { open: boolean; metric: Metric | null; onClose: () => void }) {
  const areas = useStore((s) => s.areas)
  const [f, setF] = useState<Partial<Metric>>({})
  useEffect(() => {
    if (open) setF(metric ? { ...metric } : { name: '', kind: 'count', role: 'habit', active: true, show_today: true, higher_is_better: true })
  }, [open, metric?.id])
  const kinds: [MetricKind, string][] = [
    ['count', 'Count'],
    ['boolean', 'Yes / no'],
    ['duration', 'Time'],
    ['scale', '1 to 10'],
    ['number', 'Number'],
    ['text', 'Text'],
  ]
  async function save() {
    if (!f.name?.trim()) return
    const { id, name, kind, unit, role, target, target_period, higher_is_better, area_id, active, show_today } = f
    try {
      await saveMetric({
        id,
        name: name.trim(),
        kind,
        unit: unit || null,
        role,
        target: target ?? null,
        target_period: target ? target_period ?? 'day' : null,
        higher_is_better,
        area_id: area_id ?? null,
        active,
        show_today,
      })
      onClose()
    } catch (e) {
      toast((e as Error).message, 'error')
    }
  }
  return (
    <Sheet open={open} onClose={onClose} title={metric ? 'Edit tracker' : 'New tracker'}>
      <label class="field">
        <span>Name</span>
        <input class="input" value={f.name ?? ''} onInput={(e) => setF({ ...f, name: (e.target as HTMLInputElement).value })} />
      </label>
      <div class="field">
        <span>Type</span>
        <div class="chips">
          {kinds.map(([k, l]) => (
            <button type="button" class={`chip ${f.kind === k ? 'on' : ''}`} onClick={() => setF({ ...f, kind: k })}>
              {l}
            </button>
          ))}
        </div>
      </div>
      <div class="field">
        <span>Kind</span>
        <div class="chips">
          {(['habit', 'health', 'track'] as MetricRole[]).map((r) => (
            <button type="button" class={`chip ${f.role === r ? 'on' : ''}`} onClick={() => setF({ ...f, role: r, higher_is_better: true })}>
              {ROLE_LABEL[r]}
            </button>
          ))}
        </div>
      </div>
      <div class="row">
        <label class="field grow">
          <span>Unit</span>
          <input class="input" placeholder="min, h, glass…" value={f.unit ?? ''} onInput={(e) => setF({ ...f, unit: (e.target as HTMLInputElement).value })} />
        </label>
        <label class="field grow">
          <span>Daily goal</span>
          <input
            class="input"
            type="number"
            inputMode="decimal"
            value={f.target ?? ''}
            onInput={(e) => setF({ ...f, target: (e.target as HTMLInputElement).value ? Number((e.target as HTMLInputElement).value) : null })}
          />
        </label>
      </div>
      <div class="field">
        <span>Area</span>
        <div class="chips">
          {areas
            .filter((a) => !a.archived)
            .map((a) => (
              <button type="button" class={`chip ${f.area_id === a.id ? 'on' : ''}`} onClick={() => setF({ ...f, area_id: a.id })}>
                <i class="dot" style={`background:${a.color}`} />
                {a.name}
              </button>
            ))}
        </div>
      </div>
      <div class="row between" style="margin:6px 2px 12px">
        <span>Show on Today</span>
        <Switch label="Show on Today" on={!!f.show_today} onChange={(v) => setF({ ...f, show_today: v })} />
      </div>
      <div class="row between" style="margin:6px 2px 18px">
        <span>Active</span>
        <Switch label="Active" on={f.active !== false} onChange={(v) => setF({ ...f, active: v })} />
      </div>
      <button type="button" class="btn primary block" onClick={save}>
        Save
      </button>
    </Sheet>
  )
}

const PALETTE: [string, string][] = [
  ['var(--gold)', 'Gold'],
  ['var(--sky)', 'Sky'],
  ['var(--mint)', 'Mint'],
  ['var(--pink)', 'Rose'],
  ['var(--teal)', 'Teal'],
  ['var(--danger)', 'Crimson'],
  ['var(--muted)', 'Slate'],
]

function AreaEditor({ open, area, onClose }: { open: boolean; area: Area | null; onClose: () => void }) {
  const [f, setF] = useState<Partial<Area>>({})
  useEffect(() => {
    if (open) setF(area ? { ...area } : { name: '', color: PALETTE[0][0], archived: false })
  }, [open, area?.id])
  async function save() {
    if (!f.name?.trim()) return
    try {
      await saveArea({ id: f.id, name: f.name.trim(), color: f.color ?? null, archived: !!f.archived })
      onClose()
    } catch (e) {
      toast((e as Error).message, 'error')
    }
  }
  return (
    <Sheet open={open} onClose={onClose} title={area ? 'Edit area' : 'New area'}>
      <label class="field">
        <span>Name</span>
        <input class="input" value={f.name ?? ''} onInput={(e) => setF({ ...f, name: (e.target as HTMLInputElement).value })} />
      </label>
      <div class="field">
        <span>Color</span>
        <div class="chips">
          {PALETTE.map(([c, label]) => (
            <button type="button" aria-label={label} aria-pressed={f.color === c} class={`chip ${f.color === c ? 'on' : ''}`} style="width:44px;min-height:44px;padding:0;justify-content:center" onClick={() => setF({ ...f, color: c })}>
              <i class="dot" style={`background:${c};width:16px;height:16px`} />
            </button>
          ))}
        </div>
      </div>
      {area && (
        <div class="row between" style="margin:6px 2px 18px">
          <span>Archived</span>
          <Switch label="Archived" on={!!f.archived} onChange={(v) => setF({ ...f, archived: v })} />
        </div>
      )}
      <button type="button" class="btn primary block" onClick={save}>
        Save
      </button>
    </Sheet>
  )
}

function Appearance() {
  const p = usePrefs()
  const [hap, setHap] = useState(hapticsOn())
  return (
    <section class="card">
      <div class="card-h">
        <h2>Look</h2>
      </div>
      <div class="field">
        <span>Theme</span>
        <div class="seg">
          {(['dark', 'light', 'auto'] as const).map((t) => (
            <button type="button" class={p.theme === t ? 'on' : ''} onClick={() => savePrefsSafe({ theme: t })}>
              {t === 'auto' ? 'Match phone' : t[0].toUpperCase() + t.slice(1)}
            </button>
          ))}
        </div>
      </div>
      <div class="field">
        <span>App icon</span>
        <div class="logos">
          {LOGOS.map((l) => (
            <button type="button" class={p.logo === l.key ? 'on' : ''} onClick={() => savePrefsSafe({ logo: l.key })} aria-label={l.name}>
              <img src={logoUrl(l.key)} alt="" />
              <span>{l.name}</span>
            </button>
          ))}
        </div>
      </div>
      <p class="faint small">A new icon shows on your Home Screen once you remove Ariadne from it and add it again from Safari. Your data stays put.</p>
      <div class="row between" style="margin:14px 2px 0">
        <span>
          Pause ribbon motion
          <br />
          <small class="faint">Keep the gold stroke still</small>
        </span>
        <Switch
          label="Pause ribbon motion"
          on={p.pauseMotion}
          onChange={(v) => savePrefsSafe({ pauseMotion: v })}
        />
      </div>
      <div class="row between" style="margin:14px 2px 0">
        <span>
          Tap feel (haptics)
          <br />
          <small class="faint">On iPhone this needs iOS 18 or later</small>
        </span>
        <Switch
          label="Haptics"
          on={hap}
          onChange={(v) => {
            setHaptics(v)
            setHap(v)
            if (v) haptic('success')
          }}
        />
      </div>
    </section>
  )
}

function AboutYou() {
  const p = usePrefs()
  const profile = useStore((s) => s.profile)
  const [name, setName] = useState(profile?.display_name ?? '')
  const [homeAddr, setHomeAddr] = useState(p.commute.home ?? '')
  const [schoolAddr, setSchoolAddr] = useState(p.commute.schoolAddr ?? '')
  const [workAddr, setWorkAddr] = useState(p.commute.workAddr ?? '')
  useEffect(() => { setName(profile?.display_name ?? '') }, [profile?.display_name])
  useEffect(() => { setHomeAddr(p.commute.home ?? '') }, [p.commute.home])
  useEffect(() => { setSchoolAddr(p.commute.schoolAddr ?? '') }, [p.commute.schoolAddr])
  useEffect(() => { setWorkAddr(p.commute.workAddr ?? '') }, [p.commute.workAddr])
  const set = (k: keyof typeof p.windows, v: string) => {
    if (v) savePrefsSafe({ windows: { ...p.windows, [k]: v } })
  }
  const n = (v: string) => (v === '' ? null : Number(v))
  return (
    <section class="card">
      <div class="card-h">
        <h2>About you</h2>
      </div>
      <label class="field">
        <span>Name</span>
        <input
          class="input"
          value={name}
          onInput={(e) => setName((e.target as HTMLInputElement).value)}
          onBlur={() => {
            const trimmed = name.trim()
            if (trimmed !== (profile?.display_name ?? '')) {
              saveProfile({ display_name: trimmed || undefined })
                .then(() => toast('Saved'))
                .catch((err) => toast((err as Error).message || 'Could not save name', 'error'))
            }
          }}
        />
      </label>
      <div class="field">
        <span>Your day</span>
        <div class="row">
          <label class="field grow mini">
            <span>Mornings from</span>
            <input class="input" type="time" value={p.windows.morning} onChange={(e) => set('morning', (e.target as HTMLInputElement).value)} />
          </label>
          <label class="field grow mini">
            <span>Day from</span>
            <input class="input" type="time" value={p.windows.log} onChange={(e) => set('log', (e.target as HTMLInputElement).value)} />
          </label>
          <label class="field grow mini">
            <span>Night from</span>
            <input class="input" type="time" value={p.windows.night} onChange={(e) => set('night', (e.target as HTMLInputElement).value)} />
          </label>
        </div>
        <p class="faint tiny">When Home offers the morning check-in, daytime quick log, and night check-in.</p>
      </div>
      <div class="field">
        <span>Drive time, each way</span>
        <div class="row">
          <label class="field grow mini">
            <span>To school (min)</span>
            <input
              class="input"
              type="number"
              inputMode="numeric"
              value={p.commute.school || ''}
              onChange={(e) => savePrefsSafe({ commute: { ...p.commute, school: n((e.target as HTMLInputElement).value) ?? 0 } })}
            />
          </label>
          <label class="field grow mini">
            <span>To work (min)</span>
            <input
              class="input"
              type="number"
              inputMode="numeric"
              value={p.commute.work || ''}
              onChange={(e) => savePrefsSafe({ commute: { ...p.commute, work: n((e.target as HTMLInputElement).value) ?? 0 } })}
            />
          </label>
        </div>
        <p class="faint tiny">Added around class days and shifts when the calendar counts free time.</p>
      </div>
      <div class="field">
        <span>Pay</span>
        <div class="row">
          <label class="field grow mini">
            <span>Hourly ($)</span>
            <input class="input" type="number" inputMode="decimal" value={p.pay.rate ?? ''} onChange={(e) => savePrefsSafe({ pay: { ...p.pay, rate: n((e.target as HTMLInputElement).value) } })} />
          </label>
          <label class="field grow mini">
            <span>Tips per hour ($)</span>
            <input class="input" type="number" inputMode="decimal" value={p.pay.tips ?? ''} onChange={(e) => savePrefsSafe({ pay: { ...p.pay, tips: n((e.target as HTMLInputElement).value) } })} />
          </label>
        </div>
      </div>

      <details class="acc" style="margin:12px 0 0">
        <summary>
          <Icon name="mapPin" size={16} />
          <span class="acc-title">Commute routing, Echo Show &amp; Feedback</span>
          <span class="faint small" style="margin-left:auto">Configure</span>
        </summary>
        <div class="acc-body" style="padding-top:10px">
          <label class="field">
            <span>Home address (for Google Maps &amp; weather)</span>
            <input
              class="input"
              placeholder="Anytown, MI 48000"
              value={homeAddr}
              onInput={(e) => setHomeAddr((e.target as HTMLInputElement).value)}
              onBlur={() => {
                const v = homeAddr.trim()
                if (v !== (p.commute.home ?? '')) savePrefsSafe({ commute: { ...p.commute, home: v } })
              }}
            />
          </label>
          <label class="field">
            <span>Campus address</span>
            <input
              class="input"
              placeholder="State University, City, ST"
              value={schoolAddr}
              onInput={(e) => setSchoolAddr((e.target as HTMLInputElement).value)}
              onBlur={() => {
                const v = schoolAddr.trim()
                if (v !== (p.commute.schoolAddr ?? '')) savePrefsSafe({ commute: { ...p.commute, schoolAddr: v } })
              }}
            />
          </label>
          <div class="row">
            <label class="field grow">
              <span>Work address</span>
              <input
                class="input"
                placeholder="Workplace / Clinic Address"
                value={workAddr}
                onInput={(e) => setWorkAddr((e.target as HTMLInputElement).value)}
                onBlur={() => {
                  const v = workAddr.trim()
                  if (v !== (p.commute.workAddr ?? '')) savePrefsSafe({ commute: { ...p.commute, workAddr: v } })
                }}
              />
            </label>
            <label class="field" style="width:28%">
              <span>Buffer (min)</span>
              <input
                class="input"
                type="number"
                inputMode="numeric"
                value={p.commute.bufferMin ?? 8}
                onChange={(e) => savePrefsSafe({ commute: { ...p.commute, bufferMin: Math.max(0, Number((e.target as HTMLInputElement).value) || 0) } })}
              />
            </label>
          </div>
          <div class="row">
            <label class="field grow mini">
              <span>Echo dim from (hr 0–23)</span>
              <input
                class="input"
                type="number"
                min="18"
                max="23"
                value={p.echo.nightStart}
                onChange={(e) => savePrefsSafe({ echo: { ...p.echo, nightStart: Number((e.target as HTMLInputElement).value) || 22 } })}
              />
            </label>
            <label class="field grow mini">
              <span>Echo wake at (hr 0–11)</span>
              <input
                class="input"
                type="number"
                min="4"
                max="11"
                value={p.echo.nightEnd}
                onChange={(e) => savePrefsSafe({ echo: { ...p.echo, nightEnd: Number((e.target as HTMLInputElement).value) || 6 } })}
              />
            </label>
          </div>
          <div class="row between" style="margin-top:6px">
            <span>Show floating Feedback bubble</span>
            <Switch label="Feedback bubble" on={p.feedbackBubble !== false} onChange={(v) => savePrefsSafe({ feedbackBubble: v })} />
          </div>
        </div>
      </details>
    </section>
  )
}

function TabPicker() {
  const p = usePrefs()
  const [slot, setSlot] = useState(0)
  const opts = NAV.filter((n) => !['home', 'today', 'settings', 'help', 'more', 'menu'].includes(n.r))
  const put = (r: string) => {
    const tabs = [...p.tabs]
    const at = tabs.indexOf(r)
    if (at === slot) return
    if (at >= 0) tabs[at] = tabs[slot]
    tabs[slot] = r
    savePrefsSafe({ tabs })
    setSlot((slot + 1) % 3)
  }
  return (
    <section class="card">
      <div class="card-h">
        <h2>Bottom bar</h2>
      </div>
      <p class="faint small" style="margin-bottom:10px">
        Tap a spot in the middle, then pick what goes there. Home and Menu stay put.
      </p>
      <div class="tabbar-preview pick">
        <span class="fixed">
          <Icon name="ariadneA" size={18} />
          Home
        </span>
        {p.tabs.map((r, i) => {
          const n = NAV.find((x) => x.r === r)
          return (
            <button type="button" class={slot === i ? 'on' : ''} onClick={() => setSlot(i)} aria-label={`Spot ${i + 1}: ${n?.label}`}>
              <Icon name={n?.icon ?? 'grid'} size={18} />
              {n?.label ?? r}
            </button>
          )
        })}
        <span class="fixed">
          <Icon name="grid" size={18} />
          Menu
        </span>
      </div>
      <div class="chips" style="margin-top:12px">
        {opts.map((n) => (
          <button type="button" class={`chip ${p.tabs[slot] === n.r ? 'on' : ''}`} style={`--c:${n.c}`} onClick={() => put(n.r)}>
            {n.label}
          </button>
        ))}
      </div>
    </section>
  )
}

type CState = 'ok' | 'warn' | 'off' | 'info'
function Conn({ name, icon, sub, state, children }: { name: string; icon: string; sub: string; state: CState; children?: ComponentChildren }) {
  const [open, setOpen] = useState(false)
  return (
    <div class={`conn-wrap ${open ? 'open' : ''}`}>
      <button type="button" class="conn" onClick={() => children && setOpen(!open)} aria-expanded={children ? open : undefined}>
        <span class="m-ico">
          <Icon name={icon} size={18} />
        </span>
        <span class="grow">
          <div>{name}</div>
          <div class="faint tiny">{sub}</div>
        </span>
        <i
          class={`cstat ${state}`}
          style={state === 'info' ? 'background:var(--sky)' : undefined}
          aria-label={state === 'ok' ? 'Working' : state === 'warn' ? 'Behind' : state === 'info' ? 'Demo' : 'Not set up'}
        />
      </button>
      {open && children}
    </div>
  )
}

function clearLocalDrafts() {
  try {
    localStorage.removeItem('journal-draft')
    localStorage.removeItem('ariadne-sorted-note')
    const rm: string[] = []
    for (let i = 0; i < localStorage.length; i++) {
      const k = localStorage.key(i)
      if (k && k.startsWith('review-draft-')) rm.push(k)
    }
    rm.forEach((k) => localStorage.removeItem(k))
  } catch {
    /* private mode */
  }
}

function EchoShowPairing({ demo }: { demo: boolean }) {
  const [showQr, setShowQr] = useState(false)
  const [qrErr, setQrErr] = useState('')
  const [pair,setPair] = useState<{url:string,display:string}|null>(null)
  const gasUrl = PRIVATE ? pair?.url : getGasUrl()
  const gasTok = getGasToken()
  const bedsideBase = PRIVATE ? pair?.display : typeof location !== 'undefined'
    ? `${location.origin}${import.meta.env.BASE_URL}bedside.html`
    : 'bedside.html'
  const canPair = !demo && (PRIVATE || (!!gasUrl && !!gasTok))
  const [code, setCode] = useState('')
  const [busy, setBusy] = useState(false)
  useEffect(() => {
    if (!code) return
    const timer = setTimeout(() => setCode(''), 300000)
    return () => clearTimeout(timer)
  }, [code])
  async function manage(revoke: boolean) {
    setBusy(true)
    setCode('')
    setQrErr('')
    try {
      if (revoke) {
        await gasCall('echo_revoke')
        toast('Display disconnected')
      } else {
        const key = Array.from(crypto.getRandomValues(new Uint8Array(32)), b => b.toString(16).padStart(2,'0')).join('')
        setPair(await gasCall<{url:string,display:string}>('echo_pair', {code:key}))
        setCode(key)
        setShowQr(true)
      }
    } catch (err) {
      const message = (err as Error).message
      toast(/Unknown POST action/i.test(message)
        ? 'Update the Apps Script web app to v5.7 or later to manage this display.'
        : message, 'error')
    }
    finally { setBusy(false) }
  }
  const setupUrl = canPair && code && gasUrl && bedsideBase
    ? `${bedsideBase}#url=${encodeURIComponent(gasUrl)}&pair=${code}`
    : ''

  let qrMatrix: boolean[][] | null = null
  if (showQr && code && canPair && !qrErr) {
    try {
      qrMatrix = encodeQrMatrix(setupUrl)
    } catch (e) {
      setQrErr((e as Error).message || 'Link is too long for QR')
    }
  }

  async function copySetupLink() {
    if (!setupUrl) return
    try {
      await navigator.clipboard.writeText(setupUrl)
      haptic()
      toast('Echo Show setup link copied')
    } catch {
      toast('Couldn’t copy setup link', 'error')
    }
  }

  return (
    <Conn
      name="Echo Show 5"
      icon="moon"
      state={demo ? 'info' : canPair ? 'ok' : 'off'}
      sub={demo ? 'Demo mode' : canPair ? 'One-time setup link & QR' : 'Connect this device first'}
    >
      <div class="conn-body">
        <div class="row wrap" style="gap:8px">
          <a class="btn ghost sm" href={`${import.meta.env.BASE_URL}bedside.html${demo ? '?demo=awake' : ''}`} target="_blank" rel="noopener noreferrer">
            <Icon name="external" size={14} /> Open bedside
          </a>
          {canPair && (
            <>
              <button class="btn primary sm" disabled={busy} onClick={() => manage(false)}>Pair display</button>
              <button class="btn ghost sm" disabled={busy} onClick={() => manage(true)}>Revoke access</button>
              {code && <><button type="button" class="btn primary sm" onClick={copySetupLink}>
                <Icon name="copy" size={14} /> Copy setup link
              </button>
              <button type="button" class="btn ghost sm" onClick={() => { setQrErr(''); setShowQr(!showQr) }}>
                {showQr ? 'Hide QR' : 'Show QR code'}
              </button></>}
            </>
          )}
        </div>
        {showQr && code && canPair && (
          <div class="qr-box">
            {qrMatrix ? (
              <svg
                width="200"
                height="200"
                viewBox={`-4 -4 ${qrMatrix.length + 8} ${qrMatrix.length + 8}`}
                role="img"
                aria-label="Echo Show setup QR code"
                shape-rendering="crispEdges"
              >
                <rect x="-4" y="-4" width={qrMatrix.length + 8} height={qrMatrix.length + 8} fill="#FFFFFF" />
                <path d={qrSvgPath(qrMatrix)} fill="#08101F" />
              </svg>
            ) : (
              <p class="small danger" style="margin:0">{qrErr || 'Could not generate QR code.'}</p>
            )}
          </div>
        )}
        <p class="faint tiny" style="margin-top:8px">
          Open the link on your display within five minutes. Pairing replaces the previous display. Only times and travel minutes are shared.
        </p>
      </div>
    </Conn>
  )
}

function Connections() {
  const demo = useStore((s) => s.demo)
  const synced = useStore((s) => s.synced_at)
  const drive = useStore((s) => s.drive)
  const [editing, setEditing] = useState(false)
  const [token, setToken] = useState(() => getGasToken())
  const [url, setUrl] = useState(() => getGasUrl())
  const [showTok, setShowTok] = useState(false)
  const [busy, setBusy] = useState(false)
  const [snapBusy, setSnapBusy] = useState(false)
  const [disconnectOpen, setDisconnectOpen] = useState(false)

  async function updateConn(e: Event) {
    e.preventDefault()
    if (busy) return
    const t = token.trim()
    const rawUrl = url.trim() || DEFAULT_GAS_URL
    if (!t) {
      toast('Enter an API token', 'error')
      return
    }
    const check = validateGasUrl(rawUrl)
    if (!check.ok) {
      toast(check.error || 'Enter a valid https:// Apps Script Web App URL.', 'error')
      return
    }
    if (check.warning) {
      toast(check.warning, 'info')
    }
    setBusy(true)
    try {
      const data = await gasCallWith<Record<string, unknown>>(check.url, t, 'bootstrap')
      saveGasConfig(t, url.trim())
      hydrateBootstrap(data)
      setEditing(false)
      toast('Connection updated')
    } catch (err) {
      toast((err as Error).message, 'error')
    } finally {
      setBusy(false)
    }
  }

  async function saveSnapshot() {
    if (demo || snapBusy) return
    setSnapBusy(true)
    try {
      const res = await gasCall<{ name?: string; tab_count?: number; total_rows?: number }>('backup_snapshot', {})
      const detail = res.name ? ` (${res.name})` : ''
      toast(`Snapshot saved to System & Admin / Backups/${detail}`, 'ok')
    } catch (err) {
      toast((err as Error).message || 'Could not save DB snapshot', 'error')
    } finally {
      setSnapBusy(false)
    }
  }

  function confirmDisconnect() {
    setDisconnectOpen(false)
    clearGasConfig()
    clearRows()
    clearData(true)
    clearLocalDrafts()
    setState({ connected: false })
  }

  return (
    <section class="card">
      <div class="card-h">
        <h2>Connections</h2>
      </div>
      <Conn name="This device" icon="key" state={demo ? 'info' : 'ok'} sub={demo ? `Demo mode · ${VERSION}` : `Connected · ${VERSION}`}>
        <div class="conn-body">
          <div class="row wrap" style="gap:8px">
            <button type="button" class="btn ghost sm" onClick={() => syncAll()}>
              <Icon name="history" size={16} />
              Sync now
            </button>
            <button type="button" class="btn ghost sm" disabled={demo || snapBusy} onClick={saveSnapshot}>
              <Icon name="layers" size={16} />
              {snapBusy ? 'Saving snapshot…' : 'Save DB Snapshot'}
            </button>
            {!demo && (
              <>
                <button type="button" class="btn ghost sm" onClick={() => setEditing(!editing)}>
                  {editing ? 'Cancel' : 'Update token / URL'}
                </button>
                <button type="button" class="btn ghost sm danger" onClick={() => setDisconnectOpen(true)}>
                  <Icon name="out" size={16} />
                  Disconnect
                </button>
              </>
            )}
          </div>
          {editing && (
            <form onSubmit={updateConn} style="margin-top:12px">
              <div class="field">
                <label htmlFor="cfg-token">API token</label>
                <div class="input-wrap">
                  <input
                    id="cfg-token"
                    name="token"
                    class="input"
                    type={showTok ? 'text' : 'password'}
                    autoComplete="current-password"
                    autoCorrect="off"
                    autoCapitalize="none"
                    spellcheck={false}
                    value={token}
                    onInput={(e) => setToken((e.target as HTMLInputElement).value)}
                  />
                  <button type="button" class="input-eye" aria-pressed={showTok} aria-label={showTok ? 'Hide token' : 'Show token'} onClick={() => setShowTok(!showTok)}>
                    <Icon name={showTok ? 'eyeOff' : 'eye'} size={18} />
                  </button>
                </div>
              </div>
              <div class="field">
                <label htmlFor="cfg-url">Apps Script Web App URL</label>
                <input
                  id="cfg-url"
                  name="url"
                  class="input"
                  type="url"
                  placeholder="https://script.google.com/macros/s/…/exec"
                  autoCorrect="off"
                  autoCapitalize="none"
                  spellcheck={false}
                  value={url}
                  onInput={(e) => setUrl((e.target as HTMLInputElement).value)}
                />
              </div>
              <button type="submit" class="btn primary sm" disabled={busy}>
                {busy ? 'Testing…' : 'Save & test'}
              </button>
            </form>
          )}
          <p class="faint tiny" style="margin-top:10px">
            Updates install automatically on reload. Snapshots save to System &amp; Admin / Backups/. Built {new Date(__BUILD__).toLocaleString([], { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })}.
          </p>
        </div>
      </Conn>
      <Conn name="Google Calendar" icon="cal" state={demo ? 'info' : synced ? 'ok' : 'off'} sub={demo ? 'Demo mode' : synced ? `Refreshed ${relTime(synced)}` : 'Not refreshed yet'} />
      <Conn
        name="Google Drive"
        icon="folder"
        state={demo ? 'info' : drive?.index_updated_at ? 'ok' : drive ? 'warn' : 'off'}
        sub={demo ? 'Demo mode' : drive ? `${drive.inbox_count} in Inbox${drive.index_updated_at ? ` · Index ${relTime(drive.index_updated_at)}` : ''}` : 'Not synced yet'}
      >
        {drive?.root_url ? (
          <div class="conn-body">
            <a class="btn ghost sm" href={drive.root_url} target="_blank" rel="noopener noreferrer">
              <Icon name="external" size={14} /> Open Drive
            </a>
          </div>
        ) : undefined}
      </Conn>
      <Conn name="Google Sheets" icon="layers" state={demo ? 'info' : 'ok'} sub={demo ? 'Demo mode' : 'Connected'} />
      <EchoShowPairing demo={demo} />
      <Conn name="GitHub Pages" icon="link" state="ok" sub="Hosts Ariadne and your Echo Show 5 bedside display">
        <div class="conn-body">
          <div class="row wrap" style="gap:8px">
            <a class="btn ghost sm" href="https://github.com/nickwpalmer/Ariadne" target="_blank" rel="noopener noreferrer">
              Open repository
            </a>
            <a class="btn ghost sm" href={`${import.meta.env.BASE_URL}bedside.html`} target="_blank" rel="noopener noreferrer">
              Bedside display
            </a>
          </div>
        </div>
      </Conn>
      <Sheet open={disconnectOpen} onClose={() => setDisconnectOpen(false)} title="Disconnect this device?">
        <p class="muted small" style="margin:0 0 16px">
          Your API token, cached records, queued writes, and local drafts will be removed from this browser. Your Google Workspace data stays untouched.
        </p>
        <div class="row" style="gap:8px;justify-content:flex-end">
          <button type="button" class="btn ghost" onClick={() => setDisconnectOpen(false)}>
            Cancel
          </button>
          <button type="button" class="btn primary" style="background:var(--danger);color:var(--on-accent)" onClick={confirmDisconnect}>
            Disconnect
          </button>
        </div>
      </Sheet>
    </section>
  )
}

export function Settings() {
  const metrics = useStore((s) => s.metrics)
  const areas = useStore((s) => s.areas)
  const [mEdit, setMEdit] = useState<{ open: boolean; m: Metric | null }>({ open: false, m: null })
  const [aEdit, setAEdit] = useState<{ open: boolean; a: Area | null }>({ open: false, a: null })
  const [adv, setAdv] = useState(false)
  const [trackersOpen, setTrackersOpen] = useState(false)
  const on = metrics.filter((m) => m.active && m.role !== 'vice')
  return (
    <>
      <PageHead title="Settings" back="#/more" icon="gear" color="var(--muted)" />
      <SyncStatus />
      <AboutYou />
      <Appearance />
      <TabPicker />

      <section class="card">
        <div class="card-h">
          <h2>Areas of life</h2>
          <button type="button" class="btn ghost sm" onClick={() => setAEdit({ open: true, a: null })}>
            <Icon name="plus" size={16} />
            Add
          </button>
        </div>
        <p class="faint small" style="margin:-4px 0 6px">
          Your categories for tasks, goals and the calendar.
        </p>
        {areas.map((a) => (
          <button type="button" class="row between area-row" style={a.archived ? 'opacity:.45' : ''} onClick={() => setAEdit({ open: true, a })}>
            <span class="row">
              <i class="dot" style={`background:${a.color};box-shadow:0 0 10px -2px ${a.color}`} />
              {a.name}
            </span>
          </button>
        ))}
      </section>

      {PRIVATE ? <section class="card"><h2>{STAGE?'Private preview':'Private database'}</h2>
       <p>{STAGE?'Sample records only. Calendar and Drive are simulated.':'Google Calendar and Drive are connected through the server.'}</p>
       <AssistantGuide/>
       <a class="btn ghost" href="#/plan">Capture rules</a>
       </section> : <><Connections /><AssistantCard /></>}
      {PRIVATE && !STAGE && <EchoShowPairing demo={false}/>}

      <button type="button" class="card prompt" style="--accent:var(--gold);width:100%;text-align:left" onClick={() => setState({ changelogOpen: true })}>
        <span class="orb">
          <Icon name="sparkle" size={20} />
        </span>
        <span class="grow">
          <h3>What’s new in {VERSION}</h3>
          <p class="muted small">View the latest upgrades, features, and shortcuts</p>
        </span>
        <Icon name="chev" />
      </button>

      <a class="card prompt" href="#/help" style="--accent:var(--sky)">
        <span class="orb">
          <Icon name="help" size={20} />
        </span>
        <span class="grow">
          <h3>Help</h3>
          <p class="muted small">The ring, Atlas archive, updates, undoing a check-in</p>
        </span>
        <Icon name="chev" />
      </a>

      <button type="button" class="row between adv-toggle" onClick={() => setAdv(!adv)} aria-expanded={adv}>
        <span class="faint small">{adv ? 'Hide advanced' : 'Advanced'}</span>
      </button>
      {adv && (
        <button type="button" class="card prompt" style="--accent:var(--gold);width:100%;text-align:left" onClick={() => setTrackersOpen(true)}>
          <span class="orb">
            <Icon name="sliders" size={20} />
          </span>
          <span class="grow">
            <h3>Trackers</h3>
            <p class="muted small">{on.length} on · what the daily log asks about</p>
          </span>
          <Icon name="chev" />
        </button>
      )}
      <Sheet open={trackersOpen} onClose={() => setTrackersOpen(false)} title="Trackers">
        <button type="button" class="btn ghost sm" style="margin-bottom:6px" onClick={() => setMEdit({ open: true, m: null })}>
          <Icon name="plus" size={16} />
          Add a tracker
        </button>
        {(['habit', 'health', 'track'] as const).map((r) => (
          <div>
            <div class="faint small" style="margin:12px 2px 2px">
              {ROLE_LABEL[r]}
            </div>
            {metrics
              .filter((m) => m.role === r)
              .map((m) => (
                <button
                  type="button"
                  class="row between"
                  style={`width:100%;text-align:left;background:none;border:0;border-bottom:1px solid var(--line);color:inherit;font:inherit;min-height:44px;padding:10px 2px;cursor:pointer;${m.active ? '' : 'opacity:.45'}`}
                  onClick={() => setMEdit({ open: true, m })}
                >
                  <span>
                    {m.name}
                    {m.unit ? <span class="faint small"> · {m.unit}</span> : null}
                  </span>
                  <span class="faint small row">
                    {m.show_today && m.active ? 'on Home' : m.active ? '' : 'off'}
                    <Icon name="chev" size={16} />
                  </span>
                </button>
              ))}
          </div>
        ))}
      </Sheet>
      <p class="faint small" style="text-align:center;margin-top:16px">
        Ariadne {VERSION}
      </p>

      <MetricEditor open={mEdit.open} metric={mEdit.m} onClose={() => setMEdit({ open: false, m: null })} />
      <AreaEditor open={aEdit.open} area={aEdit.a} onClose={() => setAEdit({ open: false, a: null })} />
    </>
  )
}
