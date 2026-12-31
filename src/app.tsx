import { Component, type ComponentChildren } from 'preact'
import { lazy, Suspense } from 'preact/compat'
import { useEffect, useRef, useState } from 'preact/hooks'
import { hydrateFromCache } from './lib/db'
import { installQueueFlush } from './lib/queue'
import { QueuePill } from './ui/kit'
import { CommandPalette } from './views/CommandPalette'
import { FeedbackBubble, FeedbackSheet } from './views/Feedback'
import { ChangelogModal, FloatingStudyTimer } from './views/Changelog'
import { clearGasConfig, isConfigured } from './lib/gas'
import { getState, setState, useStore, toast } from './lib/store'
import { bootstrap, installRefresh } from './lib/db'
import { today, relTime } from './lib/dates'
import { Icon } from './ui/icons'
import { Toast, Spinner, haptic } from './ui/kit'
import { AuthScreen } from './views/Auth'
import { Plan } from './views/Plan'
import { Home } from './views/Home'
import { Tasks } from './views/Tasks'
import { FeelSheet } from './views/Feel'
import { GlobalPersonSheet, People } from './views/People'
import { Capture } from './views/Capture'
import { usePrefs, applyTheme, applyLogo } from './lib/prefs'
import { syncAll } from './lib/sync'
import { MOVED, reviewHub, recordsHub } from './lib/hubs'
import { track, setTabs, tabTap, onTabReset, installEdgeSwipe } from './lib/nav'
import { installHaptics } from './lib/haptics'
import { applyUpdateSoon, dismissUpdateBanner, onUpdateAvailable } from './lib/update'
import { ThreadCanvas } from './thread/ThreadCanvas'
import {
  getThreadSnapshot,
  roleForRoute,
  setThreadBase,
  setThreadMenuEngaged,
  setThreadMenuFocusY,
  setThreadPaused,
  setThreadFocus,
  subscribeThread,
} from './thread/store'

// Route-level code splitting keeps Home and core shell fast on iPhone cold boot.
const MenuView = lazy(() => import('./views/MenuView').then((m) => ({ default: m.MenuView })))
const DailyLog = lazy(() => import('./views/DailyLog').then((m) => ({ default: m.DailyLog })))
const Journal = lazy(() => import('./views/Journal').then((m) => ({ default: m.Journal })))
const Insights = lazy(() => import('./views/Insights').then((m) => ({ default: m.Insights })))
const Notes = lazy(() => import('./views/Notes').then((m) => ({ default: m.Notes })))
const Records = lazy(() => import('./views/Records').then((m) => ({ default: m.Records })))
const Things = lazy(() => import('./views/Records').then((m) => ({ default: m.Things })))
const Atlas = lazy(() => import('./views/Atlas').then((m) => ({ default: m.Atlas })))
const Reading = lazy(() => import('./views/Reading').then((m) => ({ default: m.Reading })))
const AssetPage = lazy(() => import('./views/Assets').then((m) => ({ default: m.AssetPage })))
const Calendar = lazy(() => import('./views/Calendar').then((m) => ({ default: m.Calendar })))
const Settings = lazy(() => import('./views/Settings').then((m) => ({ default: m.Settings })))
const CheckinView = lazy(() => import('./views/Checkin').then((m) => ({ default: m.CheckinView })))
const Goals = lazy(() => import('./views/Goals').then((m) => ({ default: m.Goals })))
const WeeklyReview = lazy(() => import('./views/Review').then((m) => ({ default: m.WeeklyReview })))
const AreaView = lazy(() => import('./views/Area').then((m) => ({ default: m.AreaView })))
const Health = lazy(() => import('./views/Health').then((m) => ({ default: m.Health })))
const Habits = lazy(() => import('./views/Habits').then((m) => ({ default: m.Habits })))
const Education = lazy(() => import('./views/Education').then((m) => ({ default: m.Education })))
const Help = lazy(() => import('./views/Help').then((m) => ({ default: m.Help })))

class ErrorBoundary extends Component<{ children: ComponentChildren }, { error: Error | null }> {
  state: { error: Error | null } = { error: null }
  static getDerivedStateFromError(error: Error) {
    return { error }
  }
  componentDidCatch(error: Error) {
    console.error('View error:', error)
  }
  render() {
    if (this.state.error) {
      return (
        <section class="card" role="alert" style="max-width:480px;margin:24px auto;text-align:center">
          <h2 style="margin-bottom:8px">Something went wrong</h2>
          <p class="muted small" style="margin-bottom:16px">{this.state.error.message || 'This view ran into an unexpected error.'}</p>
          <div class="row" style="justify-content:center;gap:10px">
            <button type="button" class="btn primary" onClick={() => this.setState({ error: null })}>Try again</button>
            <button type="button" class="btn ghost" onClick={() => location.reload()}>Reload</button>
          </div>
        </section>
      )
    }
    return this.props.children
  }
}

/** Pull down at the top of any screen to sync. The panel shows each source as it checks in. */
function PullToSync() {
  const [pull, setPull] = useState(0)
  useEffect(() => {
    let y0: number | null = null
    let x0 = 0
    let d = 0
    const start = (e: TouchEvent) => {
      if (e.touches.length !== 1) {
        y0 = null
        return
      }
      const target = e.target as HTMLElement | null
      if (target?.closest('.thread-playground, .atlas-v5, .cmd-scrim, .sheet, .fan-back, .menu-view')) {
        y0 = null
        return
      }
      y0 = window.scrollY <= 0 && !document.querySelector('.sheet, .fan-back, .cmd-scrim, .thread-playground, .menu-view') ? e.touches[0].clientY : null
      x0 = e.touches[0].clientX
      d = 0
    }
    const move = (e: TouchEvent) => {
      if (y0 === null || e.touches.length !== 1) return
      const dy = e.touches[0].clientY - y0
      const dx = e.touches[0].clientX - x0
      if (Math.abs(dx) > Math.abs(dy) && Math.abs(dx) > 10) {
        y0 = null
        d = 0
        setPull(0)
        return
      }
      d = Math.max(0, dy)
      if (d > 10) setPull(Math.min(d, 110))
    }
    const end = () => {
      if (y0 !== null && d > 80) syncAll()
      y0 = null
      d = 0
      setPull(0)
    }
    addEventListener('touchstart', start, { passive: true })
    addEventListener('touchmove', move, { passive: true })
    addEventListener('touchend', end)
    return () => {
      removeEventListener('touchstart', start)
      removeEventListener('touchmove', move)
      removeEventListener('touchend', end)
    }
  }, [])
  if (!pull) return null
  return (
    <div class={`ptr ${pull > 80 ? 'ready' : ''}`} style={`transform:translate(-50%, ${pull * 0.4}px)`}>
      <Icon name="history" size={18} />
      {pull > 80 ? 'Release to sync' : 'Pull to sync'}
    </div>
  )
}

/** What a sync touched, one dot per source, filling in as each answers. */
function SyncPanel() {
  const items = useStore((s) => s.sync)
  if (!items) return null
  const done = items.every((i) => i.state !== 'wait')
  return (
    <div class="sync-panel" role="status" onClick={() => setState({ sync: null })}>
      <div class="row between" style="margin-bottom:6px">
        <b>{done ? 'Synced' : 'Syncing…'}</b>
        <span class="faint tiny">{done ? 'Tap to close' : ''}</span>
      </div>
      {items.map((i) => (
        <div class="sync-row">
          <i class={`sdot ${i.state}`} />
          <span class="grow">
            <span>{i.label}</span>
            <span class="faint tiny">{i.detail}</span>
          </span>
        </div>
      ))}
    </div>
  )
}

/** The + button. Tap: a fan of what you can log. On desktop, the sidebar button and N open capture directly. */
const FAN: { k: string; icon: string; label: string; c: string; go: () => void }[] = [
  { k: 'feel', icon: 'smile', label: 'Feeling', c: 'var(--pink)', go: () => setState({ feel: true }) },
  { k: 'task', icon: 'tasks', label: 'Task', c: 'var(--violet)', go: () => setState({ capture: 'task' }) },
  { k: 'journal', icon: 'book', label: 'Journal', c: 'var(--mint)', go: () => setState({ capture: 'journal' }) },
  { k: 'note', icon: 'note', label: 'Note or idea', c: 'var(--peach)', go: () => setState({ capture: 'note' }) },
]
function Fab() {
  const [open, setOpen] = useState(false)
  useEffect(() => {
    if (!open) return
    const f = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false)
    }
    const g = () => setOpen(false)
    addEventListener('keydown', f)
    addEventListener('hashchange', g)
    return () => {
      removeEventListener('keydown', f)
      removeEventListener('hashchange', g)
    }
  }, [open])
  return (
    <>
      {open && <div class="fan-back" onClick={() => setOpen(false)} />}
      <div class={`fan ${open ? 'open' : ''}`} aria-hidden={!open}>
        {FAN.map((f, i) => (
          <button
            class="fan-item"
            style={`--c:${f.c};--d:${i * 24}ms`}
            tabIndex={open ? 0 : -1}
            onClick={() => {
              haptic()
              setOpen(false)
              f.go()
            }}
            aria-label={f.label}
          >
            <span class="fan-label">{f.label}</span>
            <span class="fan-ico">
              <Icon name={f.icon} size={20} />
            </span>
          </button>
        ))}
      </div>
      <button
        class={`fab ${open ? 'open' : ''}`}
        aria-label={open ? 'Close' : 'Log something'}
        aria-expanded={open}
        onClick={() => {
          haptic()
          setOpen(!open)
        }}
      >
        <Icon name="plus" size={26} stroke={2.4} />
      </button>
    </>
  )
}

function useRoute() {
  const get = () => {
    const r = location.hash.replace(/^#\/?/, '') || 'home'
    const [p, q] = r.split('?')
    const to = p === 'more' ? 'menu' : (MOVED[p!] ?? (p!.startsWith('substances') ? 'health' : null))
    if (to) {
      history.replaceState(null, '', `${location.pathname}${location.search}#/${to}${q ? `?${q}` : ''}`)
      return to
    }
    return r
  }
  const [route, setRoute] = useState(get())
  useEffect(() => {
    const f = () => {
      const r = get()
      track(r)
      setRoute(r)
      window.scrollTo({ top: 0 })
    }
    addEventListener('hashchange', f)
    return () => removeEventListener('hashchange', f)
  }, [])
  return route
}

const isDemo = /[?&]demo\b/.test(location.search)
if (!isDemo && !location.hash) history.replaceState(null, '', location.pathname + location.search + '#/home')

export type NavItem = { r: string; icon: string; label: string; c: string; group: 'main' | 'life' | 'plan' | 'ref' | 'system'; sub?: string }
export const NAV: NavItem[] = [
  { r: 'home', icon: 'ariadneA', label: 'Home', c: 'var(--gold)', group: 'main' },
  { r: 'plan', icon:'compass',label:'Plan',c:'var(--gold)',group:'main',sub:'Today, goals and rules' },
  { r: 'tasks', icon: 'tasks', label: 'Tasks', c: 'var(--gold)', group: 'main', sub: 'Capture, sort, do' },
  { r: 'atlas', icon: 'branch', label: 'Atlas', c: 'var(--gold)', group: 'main', sub: 'Drive archive mind map' },
  { r: 'calendar', icon: 'cal', label: 'Calendar', c: 'var(--sky)', group: 'main', sub: 'Month, week, free time' },
  { r: 'log', icon: 'sliders', label: 'Daily log', c: 'var(--pink)', group: 'main', sub: 'Today’s numbers' },
  { r: 'journal', icon: 'book', label: 'Journal', c: 'var(--mint)', group: 'main', sub: 'Write it down' },
  { r: 'school', icon: 'school', label: 'Education', c: 'var(--lilac)', group: 'life', sub: 'Classes, degree, history' },
  { r: 'health', icon: 'heart', label: 'Health', c: 'var(--mint)', group: 'life', sub: 'Body and mind' },
  { r: 'habits', icon: 'flame', label: 'Habits', c: 'var(--violet)', group: 'life', sub: 'Small things, most days' },
  { r: 'reading', icon: 'books', label: 'Reading', c: 'var(--sky)', group: 'life', sub: 'Books and where you are' },
  { r: 'goals', icon: 'target', label: 'Goals', c: 'var(--gold)', group: 'plan', sub: 'What you’re building' },
  { r: 'review', icon: 'review', label: 'Review', c: 'var(--lilac)', group: 'plan', sub: 'Weekly review and patterns' },
  { r: 'people', icon: 'users', label: 'People', c: 'var(--coral)', group: 'ref', sub: 'Birthdays, keeping in touch' },
  { r: 'records', icon: 'layers', label: 'Records', c: 'var(--peach)', group: 'ref', sub: 'Documents and things' },
  { r: 'notes', icon: 'note', label: 'Notes', c: 'var(--gold)', group: 'ref', sub: 'Lists, how-tos, cited facts, ideas' },
  { r: 'settings', icon: 'gear', label: 'Settings', c: 'var(--muted)', group: 'system', sub: 'Preferences and connections' },
  { r: 'help', icon: 'help', label: 'Help', c: 'var(--sky)', group: 'system', sub: 'How things work' },
]
export const navItem = (r: string) => NAV.find((n) => n.r === (MOVED[r]?.split('/')[0] ?? r))
export const tabPicks = (t: string[]) => {
  const valid = [...new Set(t.map((r) => MOVED[r]?.split('/')[0] ?? r))].filter((r) => !!navItem(r) && !['home', 'today', 'menu', 'more', 'settings', 'help'].includes(r))
  return valid.length === 3 ? valid : ['tasks', 'atlas', 'journal']
}

function Sidebar({ base }: { base: string }) {
  const inbox = useStore((s) => s.tasks.filter((t) => t.status === 'inbox').length)
  const driveInbox = useStore((s) => s.drive?.inbox_count ?? 0)
  const synced = useStore((s) => s.synced_at)
  const syncing = useStore((s) => !!s.sync && s.sync.some((i) => i.state === 'wait'))

  const hoverTimer = useRef<number | null>(null)
  const [engaged, setEngaged] = useState(() => getThreadSnapshot().menuEngaged)
  const [mini, setMini] = useState(() => {
    try {
      const saved = localStorage.getItem('life-side-mini')
      if (saved === '1') return true
      if (saved === '0') return false
      return window.innerWidth >= 700 && window.innerWidth < 1024
    } catch {
      return false
    }
  })

  useEffect(() => {
    document.documentElement.classList.toggle('side-mini', mini)
    try {
      localStorage.setItem('life-side-mini', mini ? '1' : '0')
    } catch {
      /* private mode */
    }
  }, [mini])

  useEffect(() => {
    const unsub = subscribeThread(() => setEngaged(getThreadSnapshot().menuEngaged))
    return () => {
      unsub()
      if (hoverTimer.current != null) window.clearTimeout(hoverTimer.current)
    }
  }, [])

  const clearHover = () => {
    if (hoverTimer.current != null) {
      window.clearTimeout(hoverTimer.current)
      hoverTimer.current = null
    }
  }

  const disengage = () => {
    clearHover()
    setThreadMenuEngaged(false)
    setThreadMenuFocusY(null)
  }

  const handleRailEnter = (e: PointerEvent) => {
    if (e.pointerType === 'touch' || mini || base === 'menu' || window.innerWidth < 700 || window.innerHeight < 500) return
    clearHover()
    hoverTimer.current = window.setTimeout(() => {
      hoverTimer.current = null
      setThreadMenuEngaged(true)
    }, 180)
  }

  const focusItem = (el: EventTarget | null) => {
    if (!(el instanceof HTMLElement)) return
    const r = el.getBoundingClientRect()
    if (r.height > 8) setThreadMenuFocusY(r.top + r.height * 0.5)
  }

  const a = (n: NavItem) => (
    <a
      class={`s-item ${base === n.r || (base === 'inbox' && n.r === 'tasks') ? 'on' : ''}`}
      href={`#/${n.r}`}
      style={`--c:${n.c}`}
      title={mini ? n.label : undefined}
      aria-label={n.label}
      aria-current={base === n.r ? 'page' : undefined}
      onPointerEnter={(e) => focusItem(e.currentTarget)}
      onFocus={(e) => focusItem(e.currentTarget)}
      onClick={disengage}
    >
      <span class="s-ico">
        <Icon name={n.icon} size={19} />
      </span>
      <span class="s-txt">{n.label}</span>
      {n.r === 'tasks' && inbox > 0 && <span class="badge">{inbox}</span>}
      {n.r === 'atlas' && driveInbox > 0 && <span class="badge" title={`${driveInbox} in Drive Inbox`}>{driveInbox}</span>}
    </a>
  )
  const group = (g: NavItem['group'], label?: string) => (
    <>
      {label && (
        <div class="s-label">
          <span class="s-txt">{label}</span>
        </div>
      )}
      {NAV.filter((n) => n.group === g && n.r !== 'home').map(a)}
    </>
  )
  return (
    <aside
      class={`side ${engaged || base === 'menu' ? 'menu-engaged' : ''}`}
      aria-label="Main"
      onPointerEnter={handleRailEnter}
      onPointerLeave={disengage}
    >
      <div class="brand-row side-a-row" style="gap:8px;padding:0 0 8px">
        <a
          id={base !== 'menu' ? 'ariadne-menu-a-slot' : undefined}
          href="#/home"
          class={`side-sig-a ${base === 'home' ? 'on' : ''}`}
          aria-label={base === 'home' ? 'Home' : 'Return home'}
          aria-current={base === 'home' ? 'page' : undefined}
          title={mini ? 'Home' : undefined}
          onClick={disengage}
        >
          <span class="side-sig-mark" aria-hidden="true">
            <Icon name="ariadneA" size={mini ? 24 : 38} stroke={2.4} />
          </span>
        </a>
        <button
          class="icon-btn sm side-toggle"
          onClick={() => {
            disengage()
            setMini(!mini)
          }}
          aria-label={mini ? 'Show the sidebar' : 'Hide the sidebar'}
          title={mini ? 'Show the sidebar' : 'Hide the sidebar'}
        >
          <Icon name="sidebar" size={17} />
        </button>
      </div>
      <div class="brand-row" style="gap:8px;padding:0 0 10px">
        <button
          class="btn primary new grow"
          style="margin:0"
          onClick={() => {
            disengage()
            setState({ capture: true })
          }}
          title="Capture (N)"
        >
          <Icon name="plus" size={18} />
          <span class="s-txt">Capture</span>
          <span class="s-txt kbd">N</span>
        </button>
      </div>
      <button
        type="button"
        class="s-item"
        onClick={() => {
          disengage()
          setState({ searchOpen: true })
        }}
        title="Search (⌘K)"
        style="margin-bottom:6px"
      >
        <span class="s-ico">
          <Icon name="search" size={18} />
        </span>
        <span class="s-txt">Search</span>
        <span class="s-txt kbd" style="margin-left:auto">⌘K</span>
      </button>
      <nav class="s-nav">
        {['plan','atlas','journal'].map(key=>a(navItem(key)!))}
        <a href="#/menu" class="s-item" aria-label="All rooms">
          <span class="s-ico"><Icon name="list" size={19}/></span><span class="s-txt">All rooms</span>
        </a>
        <div class="s-gap" />
        {group('system')}
      </nav>
      <button class="s-sync" onClick={() => syncAll()} title="Sync now" aria-label="Sync now">
        <span class={`s-ico ${syncing ? 'spin' : ''}`}>
          <Icon name="history" size={17} />
        </span>
        <span class="s-txt">
          {syncing ? 'Syncing…' : 'Sync now'}
          <span class="faint tiny">{synced ? `Synced ${relTime(synced)}` : 'Not synced yet'}</span>
        </span>
      </button>
    </aside>
  )
}

function TabBar({ base }: { base: string }) {
  const inbox = useStore((s) => s.tasks.some((t) => t.status === 'inbox'))
  const driveInbox = useStore((s) => s.drive?.inbox_count ?? 0)
  const prefs = usePrefs()
  const picks = tabPicks(prefs.tabs)
  const picksKey = picks.join(',')
  useEffect(() => {
    setTabs(picksKey.split(',').filter(Boolean))
  }, [picksKey])
  const tabs = [navItem('home')!, ...picks.map(navItem).filter((n): n is NavItem => !!n)]
  const onTab = tabs.some((t) => t.r === base || (base === 'inbox' && t.r === 'tasks'))
  return (
    <nav class="nav" aria-label="Main">
      {tabs.map((n) => (
        <a
          href={`#/${n.r}`}
          class={`${n.r === 'home' ? 'nav-medallion' : ''} ${base === n.r || (base === 'inbox' && n.r === 'tasks') ? 'on' : ''}`}
          aria-label={n.r === 'home' && base !== 'home' ? 'Return home' : n.label}
          aria-current={base === n.r ? 'page' : undefined}
          onClick={(e) => tabTap(n.r, e)}
        >
          {n.r === 'home' ? (
            <span class="nm-ring">
              <Icon name="ariadneA" size={17} stroke={2.4} />
            </span>
          ) : (
            <Icon name={n.icon} size={20} />
          )}
          <span>{n.label}</span>
          {((n.r === 'tasks' && inbox) || (n.r === 'atlas' && driveInbox > 0)) && <i class="nb" />}
        </a>
      ))}
      <a href="#/menu" class={!onTab || base === 'menu' ? 'on' : ''} aria-label="Menu" onClick={(e) => tabTap('menu', e)}>
        <Icon name="grid" size={20} />
        <span>Menu</span>
      </a>
    </nav>
  )
}

function useShortcuts() {
  useEffect(() => {
    const f = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement
      if (e.metaKey || e.ctrlKey || e.altKey || /INPUT|TEXTAREA|SELECT/.test(t.tagName) || t.isContentEditable) return
      if (document.querySelector('.sheet')) return
      if (e.key === 'n' || e.key === 'c') {
        e.preventDefault()
        setState({ capture: true })
      }
      const map: Record<string, string> = {
        '1': 'home',
        '2': 'tasks',
        '3': 'atlas',
        '4': 'calendar',
        '5': 'school',
        '6': 'log',
        '7': 'journal',
      }
      if (map[e.key]) location.hash = `#/${map[e.key]}`
    }
    addEventListener('keydown', f)
    return () => removeEventListener('keydown', f)
  }, [])
}

const TEXT_INPUT_TYPES = new Set(['text', 'search', 'email', 'url', 'tel', 'password', 'number', ''])

function isKeyboardTextElement(el: Element | null): boolean {
  if (!el || !(el instanceof HTMLElement)) return false
  if (el.dataset.hapticProxy === 'true' || el.getAttribute('aria-hidden') === 'true') return false
  if (el.closest('[data-haptic-proxy="true"], [aria-hidden="true"]')) return false
  if (el.getClientRects().length === 0) return false
  if (el.isContentEditable) return true
  if (el.tagName === 'TEXTAREA') {
    const ta = el as HTMLTextAreaElement
    return !ta.readOnly && !ta.disabled
  }
  if (el.tagName === 'INPUT') {
    const inp = el as HTMLInputElement
    if (inp.readOnly || inp.disabled) return false
    const t = (inp.getAttribute('type') || inp.type || '').toLowerCase()
    return TEXT_INPUT_TYPES.has(t)
  }
  return false
}

function UpdateBanner() {
  const [avail, setAvail] = useState(false)
  useEffect(() => onUpdateAvailable(setAvail), [])
  if (!avail) return null
  return (
    <div class="update-banner" role="status" aria-live="polite">
      <span>Update available</span>
      <div class="row" style="gap:6px">
        <button type="button" class="btn primary sm" onClick={() => applyUpdateSoon()}>
          Update
        </button>
        <button type="button" class="btn ghost sm" onClick={() => dismissUpdateBanner()}>
          Later
        </button>
      </div>
    </div>
  )
}

export function App() {
  const connected = useStore((s) => s.connected)
  const ready = useStore((s) => s.ready)
  const loaded = useStore((s) => s.loaded)
  const route = useRoute()
  const [resetN, setResetN] = useState(0)
  const { theme, logo, pauseMotion, tabs: prefTabs } = usePrefs()
  const picksKey = tabPicks(prefTabs).join(',')
  useEffect(() => {
    setTabs(picksKey.split(',').filter(Boolean))
  }, [picksKey])
  useEffect(() => onTabReset(() => setResetN((n) => n + 1)), [])
  useShortcuts()
  useEffect(() => {
    setThreadPaused(pauseMotion)
  }, [pauseMotion])
  useEffect(() => {
    if (!loaded) return
    applyTheme(theme)
    applyLogo(logo)
    try {
      localStorage.setItem('life-theme', theme)
      localStorage.setItem('life-logo', logo)
    } catch {
      /* private mode */
    }
  }, [theme, logo, loaded])

  const [path] = route.split('?')
  const [base, sub] = path.split('/')

  useEffect(() => {
    if (!connected || !loaded) return
    setThreadMenuEngaged(false)
    const next = roleForRoute(base, sub)
    const prev = getThreadSnapshot().base
    if (next.role === 'atlas' && prev.role === 'atlas' && prev.key !== 'atlas:root') return
    setThreadBase(next)
    if (next.role !== 'spine' && next.role !== 'horizon') return
    // Follow deliberate choices, never chase the cursor across the page.
    const attend = (e: Event) => {
      const el = e.target instanceof Element && e.target.closest('#main-content :is(button,input,select,textarea,[contenteditable=true],[role=tab])')
      if (!el) return
      const rect = el.getBoundingClientRect()
      setThreadFocus(next.role === 'spine' ? { y: rect.top + rect.height / 2 } : { x: rect.left + rect.width / 2 })
    }
    const release = () => setThreadFocus(null)
    document.addEventListener('focusin', attend)
    document.addEventListener('click', attend)
    window.addEventListener('scroll', release, true)
    return () => {
      document.removeEventListener('focusin', attend)
      document.removeEventListener('click', attend)
      window.removeEventListener('scroll', release, true)
      release()
    }
  }, [connected, loaded, base, sub])

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault()
        setState({ searchOpen: !getState().searchOpen })
      }
    }
    const onPreloadError = (e: Event) => {
      try {
        const key = 'ariadne:chunk-reload-ts'
        const last = Number(sessionStorage.getItem(key) || '0')
        if (Date.now() - last > 30_000) {
          sessionStorage.setItem(key, String(Date.now()))
          e.preventDefault()
          location.reload()
        }
      } catch {
        /* private mode — ErrorBoundary fallback remains available */
      }
    }
    window.addEventListener('keydown', onKey)
    window.addEventListener('vite:preloadError', onPreloadError)
    installHaptics()
    installEdgeSwipe()
    if (isDemo) {
      Promise.all([import('./lib/demo'), import('./lib/demo-rows')]).then(([{ demoData }, { registerAllDemoRows }]) => {
        registerAllDemoRows()
        setState({ ...demoData(), demo: true, loaded: true, ready: true, connected: true })
      })
      return () => {
        window.removeEventListener('keydown', onKey)
        window.removeEventListener('vite:preloadError', onPreloadError)
      }
    }
    installRefresh()
    installQueueFlush()
    if (isConfigured()) {
      hydrateFromCache()
      setState({ connected: true, ready: true })
      bootstrap(true).catch((e) => {
        const msg = (e as Error).message || 'Could not sync with Apps Script'
        if (/unauthorized|token/i.test(msg)) {
          clearGasConfig()
          setState({ connected: false, loaded: false })
        } else {
          setState({ loaded: true })
        }
        toast(msg, 'error')
      })
    } else {
      setState({ connected: false, ready: true })
    }
    return () => {
      window.removeEventListener('keydown', onKey)
      window.removeEventListener('vite:preloadError', onPreloadError)
    }
  }, [])

  // Track visualViewport (--vv-h, --vv-top) and detect soft keyboard reliably on iOS Safari.
  useEffect(() => {
    let kbTimer: number | null = null
    const root = document.documentElement
    const syncKb = () => {
      const vv = window.visualViewport
      const vvH = Math.round(vv ? vv.height : window.innerHeight)
      const vvTop = Math.round(vv ? vv.offsetTop : 0)
      root.style.setProperty('--vv-h', `${vvH}px`)
      root.style.setProperty('--vv-top', `${vvTop}px`)
      const editable = isKeyboardTextElement(document.activeElement)
      const narrow = window.innerWidth < 700
      const vvShrink = vv ? window.innerHeight - vv.height > 120 : false
      root.classList.toggle('kb-open', narrow && (editable || vvShrink))
    }
    const onFocusOut = () => {
      if (kbTimer != null) window.clearTimeout(kbTimer)
      kbTimer = window.setTimeout(() => {
        kbTimer = null
        syncKb()
      }, 60)
    }
    syncKb()
    document.addEventListener('focusin', syncKb)
    document.addEventListener('focusout', onFocusOut)
    window.addEventListener('resize', syncKb)
    window.visualViewport?.addEventListener('resize', syncKb)
    window.visualViewport?.addEventListener('scroll', syncKb)
    return () => {
      if (kbTimer != null) window.clearTimeout(kbTimer)
      document.removeEventListener('focusin', syncKb)
      document.removeEventListener('focusout', onFocusOut)
      window.removeEventListener('resize', syncKb)
      window.visualViewport?.removeEventListener('resize', syncKb)
      window.visualViewport?.removeEventListener('scroll', syncKb)
      root.classList.remove('kb-open')
    }
  }, [])

  if (!ready)
    return (
      <div class="center">
        <Spinner />
      </div>
    )
  if (!connected)
    return (
      <>
        <AuthScreen />
        <Toast />
      </>
    )

  const params = new URLSearchParams(route.split('?')[1])
  const initialTaskView = params.get('view') || undefined
  let view
  if (!loaded)
    view = (
      <>
        <div class="skeleton" style="width:40%;height:30px" />
        <div class="skeleton" />
        <div class="skeleton" style="width:70%" />
      </>
    )
  else
    switch (base) {
      case 'menu':
        view = <MenuView />
        break
      case 'plan':
        view = <Plan one={sub === 'one'} params={params} />
        break
      case 'tasks':
        view = <Tasks areaKey={sub} initial={initialTaskView} />
        break
      case 'atlas':
        view = <Atlas />
        break
      case 'school':
        view = <Education tab={sub} />
        break
      case 'health':
        view = <Health tab={sub} />
        break
      case 'help':
        view = <Help section={sub} />
        break
      case 'inbox':
        view = <Tasks initial="inbox" />
        break
      case 'log':
        view = <DailyLog day={sub || today()} />
        break
      case 'habits':
        view = <Habits />
        break
      case 'journal':
        view = <Journal />
        break
      case 'more':
        view = <MenuView />
        break
      case 'notes':
        view = <Notes />
        break
      case 'records':
        view =
          sub === 'atlas' ? (
            <Atlas hub={recordsHub('atlas')} />
          ) : sub === 'things' ? (
            <Things hub={recordsHub('things')} />
          ) : sub ? (
            <AssetPage key={sub} ref_={sub} />
          ) : (
            <Records hub={recordsHub('docs')} />
          )
        break
      case 'reading':
        view = <Reading />
        break
      case 'calendar':
        view = <Calendar mode={sub} />
        break
      case 'settings':
        view = <Settings />
        break
      case 'goals':
        view = <Goals />
        break
      case 'review':
        view = sub === 'patterns' ? <Insights hub={reviewHub('patterns')} /> : <WeeklyReview hub={reviewHub('week')} />
        break
      case 'people':
        view = <People />
        break
      case 'area':
        view = <AreaView areaKey={sub} />
        break
      case 'checkin':
        view = <CheckinView kind={sub === 'night' ? 'night' : 'morning'} />
        break
      default:
        view = <Home />
    }

  const isHome = !base || base === 'home'
  const isMenu = base === 'menu'
  const isFlow = base === 'checkin' || (base === 'review' && sub !== 'patterns')
  const isEditorial = ['log', 'journal', 'habits', 'notes', 'settings'].includes(base)
  return (
    <>
      <a
        class="skip-link"
        href="#main-content"
        onClick={(e) => {
          e.preventDefault()
          const m = document.getElementById('main-content')
          m?.focus()
          m?.scrollIntoView({ block: 'start' })
        }}
      >
        Skip to main content
      </a>
      {isDemo && <span class="demo-banner">Demo data</span>}
      <ThreadCanvas />
      <QueuePill />
      <FloatingStudyTimer />
      <div class="shell">
        <Sidebar base={base} />
        <main id="main-content" class={`app ${isHome ? 'is-home' : ''} ${isMenu ? 'is-menu' : ''} ${isEditorial ? 'is-editorial' : ''}`.trim()} tabIndex={-1}>
          <ErrorBoundary key={`${path}#${resetN}`}>
            <div class="view">
              <Suspense
                fallback={
                  <>
                    <div class="skeleton" style="width:42%;height:28px" />
                    <div class="skeleton" />
                    <div class="skeleton" style="width:72%" />
                  </>
                }
              >
                {view}
              </Suspense>
            </div>
          </ErrorBoundary>
        </main>
      </div>
      {!isFlow && !isHome && !isMenu && base!=='plan' && <Fab />}
      <FeedbackBubble hidden={isFlow || isHome || isMenu || base==='plan'} />
      {!isHome && !(base === 'plan' && sub === 'one') && <TabBar base={base} />}
      <Capture />
      <FeelSheet />
      <GlobalPersonSheet />
      <CommandPalette />
      <FeedbackSheet />
      <ChangelogModal ready={ready} />
      <PullToSync />
      <SyncPanel />
      <UpdateBanner />
      <Toast />
    </>
  )
}
