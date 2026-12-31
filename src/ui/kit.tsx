import { createPortal } from 'preact/compat'
import type { ComponentChildren } from 'preact'
import { useEffect, useId, useState, useRef } from 'preact/hooks'
import { useStore, setState } from '../lib/store'
import { Icon } from './icons'
import { goBack, isTabRoot, parentOf, replaceRoute } from '../lib/nav'
import { haptic } from '../lib/haptics'
import { emitThreadShimmer, popThreadModal, pushThreadModal, refreshThreadAnchors, roleForRoute } from '../thread/store'

const FOCUSABLE = 'a[href], button:not([disabled]), textarea:not([disabled]), input:not([disabled]), select:not([disabled]), [tabindex]:not([tabindex="-1"])'

let scrollLockCount = 0
export function lockBodyScroll() {
  scrollLockCount++
  document.body.classList.add('noscroll')
}
export function unlockBodyScroll() {
  scrollLockCount = Math.max(0, scrollLockCount - 1)
  if (scrollLockCount === 0) document.body.classList.remove('noscroll')
}

/** Bottom sheet on phones, centered card on wide screens. Esc closes, Tab trapped inside, focus restored on close. */
export function Sheet({ open, onClose, children, title, wide, drawer, threadFlourish }: { open: boolean; onClose: () => void; children: ComponentChildren; title?: string; wide?: boolean; drawer?: boolean; threadFlourish?: boolean }) {
  const [shown, setShown] = useState(open)
  const [leaving, setLeaving] = useState(false)
  const sheetRef = useRef<HTMLDivElement>(null)
  const prevFocusRef = useRef<HTMLElement | null>(null)
  const onCloseRef = useRef(onClose)
  onCloseRef.current = onClose
  const modalId = useId()
  const modalKey = title || 'modal'
  const framed = Boolean(threadFlourish)
  useEffect(() => {
    if (open) {
      prevFocusRef.current = document.activeElement instanceof HTMLElement ? document.activeElement : null
      setShown(true)
      setLeaving(false)
    } else if (shown) {
      setLeaving(true)
      const t = setTimeout(() => {
        setShown(false)
        setLeaving(false)
        const prev = prevFocusRef.current
        prevFocusRef.current = null
        if (prev && prev.isConnected) prev.focus?.()
      }, 200)
      return () => clearTimeout(t)
    }
  }, [open])
  useEffect(() => {
    if (!open || !framed || !shown) return
    const el = sheetRef.current
    if (!el) return
    pushThreadModal({ id: modalId, key: modalKey, el })
    const onSync = () => refreshThreadAnchors()
    el.addEventListener('animationend', onSync)
    const ro = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(onSync) : null
    ro?.observe(el)
    return () => {
      el.removeEventListener('animationend', onSync)
      ro?.disconnect()
      popThreadModal(modalId)
    }
  }, [open, framed, shown, modalId, modalKey])
  useEffect(() => {
    if (!open || !shown) return
    const raf = requestAnimationFrame(() => {
      const root = sheetRef.current
      if (!root) return
      if (root.contains(document.activeElement)) return
      const target =
        root.querySelector<HTMLElement>('[autofocus]') ||
        root.querySelector<HTMLElement>(FOCUSABLE) ||
        root
      target.focus()
    })
    return () => cancelAnimationFrame(raf)
  }, [open, shown])
  useEffect(() => {
    if (!open) return
    const f = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation()
        onCloseRef.current()
        return
      }
      if (e.key === 'Tab') {
        const root = sheetRef.current
        if (!root) return
        const items = [...root.querySelectorAll<HTMLElement>(FOCUSABLE)].filter((el) => el.offsetParent !== null)
        if (!items.length) {
          e.preventDefault()
          root.focus()
          return
        }
        const first = items[0]
        const last = items[items.length - 1]
        const active = document.activeElement as HTMLElement | null
        if (e.shiftKey) {
          if (!active || !root.contains(active) || active === first) {
            e.preventDefault()
            last.focus()
          }
        } else if (!active || !root.contains(active) || active === last) {
          e.preventDefault()
          first.focus()
        }
      }
    }
    addEventListener('keydown', f)
    lockBodyScroll()
    return () => {
      removeEventListener('keydown', f)
      unlockBodyScroll()
    }
  }, [open])
  // Swipe down from the top of unframed bottom sheets on phones only (never overwrite centered desktop/iPad transforms).
  const drag = useRef<{ y: number; dy: number; el: HTMLElement } | null>(null)
  const onTouchStart = (e: TouchEvent) => {
    if (framed || drawer || window.innerWidth >= 700) return
    const el = e.currentTarget as HTMLElement
    const t = e.target as HTMLElement
    if (el.scrollTop > 0 || (t.closest('textarea, input[type=range], .no-swipe') && !t.closest('.grabber, .sheet-h'))) return
    drag.current = { y: e.touches[0].clientY, dy: 0, el }
  }
  const onTouchMove = (e: TouchEvent) => {
    const d = drag.current; if (!d) return
    d.dy = Math.max(0, e.touches[0].clientY - d.y)
    d.el.style.transition = 'none'; d.el.style.transform = `translateY(${d.dy}px)`
  }
  const onTouchEnd = () => {
    const d = drag.current; drag.current = null; if (!d) return
    d.el.style.transition = ''; d.el.style.transform = ''
    if (d.dy > 110) onCloseRef.current()
  }
  if (!shown) return null
  // Portal to <body>: an animated ancestor (the page-enter transform) would otherwise trap position:fixed.
  return createPortal(
    <>
      <div class={`scrim ${leaving ? 'out' : ''}`} onClick={() => onCloseRef.current()} />
      <div ref={sheetRef} tabIndex={-1} class={`sheet ${wide ? 'wide' : ''} ${drawer ? 'drawer' : ''} ${framed ? 'thread-flourish' : ''} ${leaving ? 'out' : ''}`} role="dialog" aria-modal="true" aria-label={title || 'Dialog'} onTouchStart={onTouchStart} onTouchMove={onTouchMove} onTouchEnd={onTouchEnd}>
        <div class="grabber" />
        {title && <div class="sheet-h"><h2>{title}</h2><button type="button" class="icon-btn sm" aria-label="Close" onClick={() => onCloseRef.current()}><Icon name="x" size={18} /></button></div>}
        {children}
      </div>
    </>,
    document.body,
  )
}

export function ScalePicker({ value, onChange, low = 'Low', high = 'High', tone = 'warm' }: { value: number | null; onChange: (v: number) => void; low?: string; high?: string; tone?: 'warm' | 'cool' | 'rev' }) {
  return (
    <div>
      <div class={`scale ${tone}`} role="group" aria-label={`${low} to ${high}`}>
        {Array.from({ length: 10 }, (_, i) => i + 1).map((n) => (
          <button type="button" aria-pressed={value === n} class={value === n ? 'on' : value != null && n < value ? 'under' : ''} style={`--i:${n}`} onClick={() => { haptic(); onChange(n) }}>{n}</button>
        ))}
      </div>
      <div class="scale-labels"><span>{low}</span><span>{high}</span></div>
    </div>
  )
}

/**
 * Centered two-sided spectrum (1–10, same stored values as ScalePicker). Low side cools toward slate blue,
 * the middle rests on sand, the high side warms toward amber, so the middle reads as "even" rather than "average".
 */
export function SpectrumScale({ value, onChange, low = 'Heavy', mid = 'Even', high = 'Bright', label = 'Mood' }: { value: number | null; onChange: (v: number | null) => void; low?: string; mid?: string; high?: string; label?: string }) {
  const sel = value == null ? null : Math.round(value)
  return (
    <div class="spectrum-wrap">
      <div class="spectrum" role="radiogroup" aria-label={`${label}: ${low} to ${high}`}>
        {Array.from({ length: 10 }, (_, i) => i + 1).map((n) => (
          <button
            type="button"
            role="radio"
            aria-checked={sel === n}
            aria-label={`${label} ${n} of 10`}
            class={`sp-${n} ${sel === n ? 'on' : ''} ${n === 6 ? 'mid-gap' : ''}`}
            onClick={() => { haptic(); onChange(sel === n ? null : n) }}
          >
            {sel === n ? n : ''}
          </button>
        ))}
      </div>
      <div class="spectrum-labels"><span>{low}</span><span>{mid}</span><span>{high}</span></div>
    </div>
  )
}

/** Tactile segmented pills, one per step. `value` is the step (1..n). Tapping the active step clears it. */
export function TempoPicker({ value, onChange, labels, label = 'Tempo' }: { value: number | null; onChange: (v: number | null) => void; labels: readonly string[]; label?: string }) {
  const sel = value == null ? null : Math.round(value)
  return (
    <div class="tempo" role="radiogroup" aria-label={label} style={`--n:${labels.length}`}>
      {labels.map((l, i) => (
        <button type="button" role="radio" aria-checked={sel === i + 1} class={`tp-${i + 1} ${sel === i + 1 ? 'on' : ''}`} onClick={() => { haptic(); onChange(sel === i + 1 ? null : i + 1) }}>
          <i aria-hidden="true" />
          <span>{l}</span>
        </button>
      ))}
    </div>
  )
}

/** Compact rising blocks (1..steps). `hue` picks a calm palette: tension (teal → coral), energy (sage → gold), focus (mist → sky). */
export function StepBlocks({ value, onChange, steps = 5, low, high, label, hue = 'tension', compact }: { value: number | null; onChange: (v: number | null) => void; steps?: number; low?: string; high?: string; label: string; hue?: 'tension' | 'energy' | 'focus'; compact?: boolean }) {
  const sel = value == null ? null : Math.round(value)
  return (
    <div class={`blocks-wrap ${compact ? 'compact' : ''}`}>
      <div class={`blocks ${hue}`} role="radiogroup" aria-label={low && high ? `${label}: ${low} to ${high}` : label} style={`--n:${steps}`}>
        {Array.from({ length: steps }, (_, i) => i + 1).map((n) => (
          <button
            type="button"
            role="radio"
            aria-checked={sel === n}
            aria-label={`${label} ${n} of ${steps}`}
            class={`${sel === n ? 'on' : ''} ${sel != null && n < sel ? 'under' : ''}`}
            style={`--i:${n};--h:${(n / steps).toFixed(2)}`}
            onClick={() => { haptic(); onChange(sel === n ? null : n) }}
          />
        ))}
      </div>
      {(low || high) && <div class="scale-labels"><span>{low}</span><span>{high}</span></div>}
    </div>
  )
}

/** Optional 1-tap context pills. */
export function TagToggles({ tags, selected, onToggle, label = 'Context' }: { tags: readonly string[]; selected: string[]; onToggle: (tag: string) => void; label?: string }) {
  return (
    <div class="ctx-tags" role="group" aria-label={label}>
      {tags.map((t, i) => {
        const on = selected.includes(t)
        return (
          <button type="button" aria-pressed={on} class={`ctx ctx-${i % 8} ${on ? 'on' : ''}`} onClick={() => { haptic(); onToggle(t) }}>
            {on && <Icon name="check" size={13} stroke={2.6} />}
            {t}
          </button>
        )
      })}
    </div>
  )
}

export function Switch({ on, onChange, label }: { on: boolean; onChange: (v: boolean) => void; label: string }) {
  return <button type="button" role="switch" aria-checked={on} aria-label={label} class={`switch ${on ? 'on' : ''}`} onClick={() => onChange(!on)} />
}

export function Stepper({ value, onChange, step = 1, min = 0, label }: { value: number | null; onChange: (v: number | null) => void; step?: number; min?: number; label: string }) {
  const v = value ?? 0
  return (
    <div class="stepper" role="group" aria-label={label}>
      <button type="button" class="step" aria-label={`Less ${label}`} disabled={!value} onClick={() => { haptic(); const n = Math.max(min, v - step); onChange(n === 0 ? null : n) }}><Icon name="minus" size={18} stroke={2.4} /></button>
      <button type="button" class="step plus" aria-label={`More ${label}`} onClick={() => { haptic(); onChange(v + step) }}><Icon name="plus" size={18} stroke={2.4} /></button>
    </div>
  )
}

/** Progress ring, 0..1. */
export function Ring({ value, size = 44, stroke = 5, color, children }: { value: number; size?: number; stroke?: number; color?: string; children?: ComponentChildren }) {
  const gradId = `ringgrad-${useId().replace(/[^a-zA-Z0-9_-]/g, '')}`
  const r = (size - stroke) / 2, c = 2 * Math.PI * r
  const strokeColor = color ?? `url(#${gradId})`
  return (
    <span class="ring" style={`width:${size}px;height:${size}px`}>
      <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`}>
        <defs><linearGradient id={gradId} x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="var(--ring-hi, #fae596)" /><stop offset=".5" stop-color="var(--gold)" /><stop offset="1" stop-color="var(--ring-lo, #824f06)" /></linearGradient></defs>
        <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke="var(--surface-3)" stroke-width={stroke} />
        <circle class="ring-fg" cx={size / 2} cy={size / 2} r={r} fill="none" stroke={strokeColor} stroke-width={stroke} stroke-linecap="round"
          stroke-dasharray={c} stroke-dashoffset={c * (1 - Math.max(0, Math.min(1, value)))} transform={`rotate(-90 ${size / 2} ${size / 2})`} />
      </svg>
      {children && <span class="ring-c">{children}</span>}
    </span>
  )
}

/** Semantic circular progress indicator built on native <progress>. */
export function ProgressRing({
  value,
  max = 100,
  size = 76,
  stroke = 8,
  color = 'var(--mint)',
  label,
  valueText,
  children,
}: {
  value: number
  max?: number
  size?: number
  stroke?: number
  color?: string
  label: string
  valueText?: string
  children?: ComponentChildren
}) {
  const pct = max > 0 ? Math.max(0, Math.min(100, (value / max) * 100)) : 0
  return (
    <div class="pring-wrap" style={`--size:${size}px;--thick:${stroke}px;--fill:${color};--p:${pct.toFixed(1)}`}>
      <progress class="pring" value={Math.round(pct)} max={100} aria-label={label} aria-valuetext={valueText} />
      {children && <div class="pring-center" aria-hidden="true">{children}</div>}
    </div>
  )
}

export function Toast() {
  const t = useStore((s) => s.toast)
  if (!t) return null
  const isErr = t.tone === 'error'
  return (
    <div class={`toast ${isErr ? 'is-error' : ''}`} key={t.id} role={isErr ? 'alert' : 'status'} aria-live={isErr ? 'assertive' : 'polite'}>
      {isErr ? <Icon name="alert" size={16} /> : !t.undo && <Icon name="check" size={16} />}
      <span>{t.text}</span>
      {t.undo && <button type="button" onClick={() => { t.undo!(); setState({ toast: null }) }}>Undo</button>}
      {isErr && !t.undo && (
        <button type="button" class="toast-x" aria-label="Dismiss" onClick={() => setState({ toast: null })}>
          <Icon name="x" size={14} />
        </button>
      )}
    </div>
  )
}

export function Spinner() { return <div class="row" style="justify-content:center;padding:30px"><div class="spinner" /></div> }

export { haptic }

/** Celebratory luminous shimmer along the Thread (replaces DOM confetti particles). */
export function burst(_el: Element | null, n = 14) {
  emitThreadShimmer(n >= 20 ? 1.2 : 0.95)
}

export function ListInputs({ values, onChange, placeholder, count = 3 }: { values: string[]; onChange: (v: string[]) => void; placeholder: string; count?: number }) {
  const vals = Array.from({ length: count }, (_, i) => values[i] ?? '')
  return (
    <div class="list-inputs">
      {vals.map((v, i) => (
        <input key={i} class="input" value={v} aria-label={`${placeholder} ${i + 1}`} placeholder={`${placeholder} ${i + 1}`}
          onInput={(e) => { const next = [...vals]; next[i] = (e.target as HTMLInputElement).value; onChange(next) }} />
      ))}
    </div>
  )
}

/** Page header. On phones a back arrow shows on every page that isn't a bottom-bar tab; it goes back the way you came. The sidebar handles it on desktop. */
/**
 * A page made of a few views that belong together (Health, Review, Records). The title stays put and a
 * segmented control under it switches views, the way Apple's apps do it, so merged pages still read as one place.
 */
export type Hub = { title: string; icon: string; color: string; on: string; items: [key: string, label: string, href: string][] }
export function HubTabs({ hub }: { hub: Hub }) {
  const ref = useRef<HTMLElement>(null)
  useEffect(() => {
    ref.current?.querySelector<HTMLElement>('.on')?.scrollIntoView({ inline: 'nearest', block: 'nearest' })
  }, [hub.on])
  return <nav ref={ref} class="seg hub-seg" aria-label={hub.title}>{hub.items.map(([k, l, h]) => <a class={hub.on === k ? 'on' : ''} href={h} aria-current={hub.on === k ? 'page' : undefined} onClick={(e) => { e.preventDefault(); if (hub.on !== k) { haptic(); replaceRoute(h) } }}>{l}</a>)}</nav>
}

export function PageHead({ title, sub, back, action, icon, color, hub, threadHeader }: { title: ComponentChildren; sub?: ComponentChildren; back?: string; action?: ComponentChildren; icon?: string; color?: string; hub?: Hub; threadHeader?: boolean }) {
  const p = location.hash.replace(/^#\/?/, '').split('?')[0] || 'home'
  const [routeBase, routeSub] = p.split('/')
  const role = roleForRoute(routeBase || 'home', routeSub).role
  const useThreadHeader = threadHeader ?? role === 'header'
  useEffect(() => {
    const frame = requestAnimationFrame(refreshThreadAnchors)
    return () => cancelAnimationFrame(frame)
  }, [p])
  // A merged page is one place: its views are siblings, so Back leaves the page rather than stepping through them.
  if (hub) { title = hub.title; icon = hub.icon; color = hub.color; back = '#/menu' }
  const showBack = hub ? !isTabRoot(p.split('/')[0]) : back || !isTabRoot()
  // With a sidebar, top-level pages need no back arrow; pages a level down (a car, a day) keep one.
  const deep = !hub && p.includes('/') && !/^(health|review|records\/things|school|calendar|help)/.test(p)
  if (useThreadHeader) {
    return (
      <>
        <div class="thread-hdr" data-thread-header="1">
          <div class="thread-hdr-left">
            {showBack && <a class={`icon-btn sm back ${deep ? 'deep' : ''}`} href={parentOf(undefined, back)} aria-label="Back" onClick={(e) => { e.preventDefault(); goBack(back) }}><Icon name="back" size={18} /></a>}
            {icon && !showBack && <span style={`color:${color || 'var(--gold)'};display:grid;flex:none`}><Icon name={icon} size={18} /></span>}
            <div style="min-width:0">
              <h1>{title}</h1>
              {sub && <p>{sub}</p>}
            </div>
          </div>
          {action && <div class="thread-hdr-actions">{action}</div>}
        </div>
        {hub && <HubTabs hub={hub} />}
      </>
    )
  }
  return (<>
    <div class="page-title">
      <div class="row" style="min-width:0">
        {showBack && <a class={`icon-btn back ${deep ? 'deep' : ''}`} href={parentOf(undefined, back)} aria-label="Back" onClick={(e) => { e.preventDefault(); goBack(back) }}><Icon name="back" size={20} /></a>}
        {role === 'ambient' ? <span aria-hidden="true" class="room-gesture" /> : icon && <span class="title-ico" style={color ? `--c:${color}` : ''}><Icon name={icon} size={20} /></span>}
        <div style="min-width:0"><h1>{title}</h1>{sub && <p class="muted small">{sub}</p>}</div>
      </div>
      {action}
    </div>
    {hub && <HubTabs hub={hub} />}
  </>)
}

/** Kept for older screens. */
export function BackHeader({ title, href = '#/menu', action }: { title: string; href?: string; action?: ComponentChildren }) {
  return <PageHead title={title} back={href} action={action} />
}

export function Card({ title, action, children, class: cls = '', accent, icon }: { title?: ComponentChildren; action?: ComponentChildren; children: ComponentChildren; class?: string; accent?: string; icon?: string }) {
  return (
    <section class={`card ${cls}`} style={accent ? `--accent:${accent}` : ''}>
      {(title || action) && (
        <div class="card-h">
          <h2 class="row" style="gap:8px">{icon && <span class="h-ico"><Icon name={icon} size={15} stroke={2.2} /></span>}{title}</h2>
          {action}
        </div>
      )}
      {children}
    </section>
  )
}

export function AreaDot({ color }: { color: string | null | undefined }) {
  return <i class="dot" style={`background:${color ?? 'var(--faint)'}`} />
}

/** A small "sort by" button that cycles through options. The choice is remembered per list on this device. */
export function useSort<K extends string>(id: string, first: K): [K, (k: K) => void] {
  const [k, setK] = useState<K>(() => { try { return (localStorage.getItem(`sort-${id}`) as K) || first } catch { return first } })
  return [k, (n: K) => { setK(n); try { localStorage.setItem(`sort-${id}`, n) } catch { /* private mode */ } }]
}
export function SortBtn<K extends string>({ value, options, onChange }: { value: K; options: [K, string][]; onChange: (k: K) => void }) {
  const i = Math.max(0, options.findIndex(([k]) => k === value))
  return (
    <button class="sortbtn" onClick={() => onChange(options[(i + 1) % options.length][0])} aria-label="Change sort order">
      <Icon name="sort" size={14} />{options[i][1]}
    </button>
  )
}

export function ThemeToggle() {
  const cur = useStore((s) => (s.profile?.settings?.prefs as { theme?: string } | undefined)?.theme)
  const isLight = typeof document !== 'undefined' && document.documentElement.dataset.theme === 'light'
  const flip = () => {
    haptic()
    const next = isLight ? 'dark' : 'light'
    import('../lib/prefs').then(({ savePrefs }) => savePrefs({ theme: next }))
  }
  const label = cur === 'auto' ? `Switch to ${isLight ? 'dark' : 'light'} theme` : isLight ? 'Switch to dark theme' : 'Switch to bright theme'
  return (
    <button type="button" class="icon-btn sm theme-toggle" aria-label={label} title={label} onClick={flip}>
      <Icon name={isLight ? 'moon' : 'sun'} size={17} />
    </button>
  )
}

export function QueuePill() {
  const status = useStore((s) => s.writeStatus)
  const count = useStore((s) => s.pendingWrites)
  if (status === 'idle' && count === 0) return null
  const isQuarantined = status === 'error' && count === 0
  return (
    <button
      type="button"
      class={`sync-pill ${status}`}
      onClick={() => {
        if (isQuarantined) location.hash = '#/settings'
        else import('../lib/queue').then((m) => m.flushQueue())
      }}
      title={count > 0 ? `${count} pending change${count === 1 ? '' : 's'} queued offline · tap to retry` : isQuarantined ? 'View sync issue in Settings' : 'Saving…'}
    >
      <Icon name={status === 'queued' ? 'wifiOff' : isQuarantined ? 'alert' : 'history'} size={13} />
      <span>{count > 0 ? `${count} queued` : isQuarantined ? 'Sync issue' : 'Saving…'}</span>
    </button>
  )
}

