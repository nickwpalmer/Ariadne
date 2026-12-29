import { Component, type ComponentChildren } from 'preact'
import { useEffect, useState } from 'preact/hooks'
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
import { Home } from './views/Home'
import { Tasks } from './views/Tasks'
import { DailyLog } from './views/DailyLog'
import { Journal } from './views/Journal'
import { Insights } from './views/Insights'
import { More } from './views/More'
import { Notes } from './views/Notes'
import { Records, Things } from './views/Records'
import { Atlas } from './views/Atlas'
import { Reading } from './views/Reading'
import { FeelSheet } from './views/Feel'
import { AssetPage } from './views/Assets'
import { Calendar } from './views/Calendar'
import { Settings } from './views/Settings'
import { CheckinView } from './views/Checkin'
import { Goals } from './views/Goals'
import { WeeklyReview } from './views/Review'
import { AreaView } from './views/Area'
import { People, GlobalPersonSheet } from './views/People'
import { Capture } from './views/Capture'
import { Health } from './views/Health'
import { Habits } from './views/Habits'
import { Education } from './views/Education'
import { Help } from './views/Help'
import { usePrefs, applyTheme, applyLogo } from './lib/prefs'
import { syncAll } from './lib/sync'
import { MOVED, reviewHub, recordsHub } from './lib/hubs'
import { track, setTabs, tabTap, onTabReset, installEdgeSwipe } from './lib/nav'
import { installHaptics } from './lib/haptics'
import { ThreadCanvas } from './thread/ThreadCanvas'
import { getThreadSnapshot, roleForRoute, setThreadBase, setThreadPaused } from './thread/store'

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
    let d = 0
    const start = (e: TouchEvent) => {
      y0 = window.scrollY <= 0 && !document.querySelector('.sheet, .fan-back') ? e.touches[0].clientY : null
      d = 0
    }
    const move = (e: TouchEvent) => {
      if (y0 === null) return
      d = Math.max(0, e.touches[0].clientY - y0)
      setPull(Math.min(d, 110))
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
    const to = MOVED[p!] ?? (p!.startsWith('substances') ? 'health' : null)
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
  const valid = [...new Set(t.map((r) => MOVED[r]?.split('/')[0] ?? r))].filter((r) => !!navItem(r) && !['home', 'today', 'more', 'settings', 'help'].includes(r))
  return valid.length === 3 ? valid : ['tasks', 'atlas', 'journal']
}

const TASKS_SUB: [string, string][] = [
  ['today', 'Today'],
  ['inbox', 'Inbox'],
  ['upcoming', 'Upcoming'],
  ['waiting', 'Waiting'],
  ['someday', 'Someday'],
  ['done', 'Done'],
]

function Sidebar({ base, route }: { base: string; route: string }) {
  const inbox = useStore((s) => s.tasks.filter((t) => t.status === 'inbox').length)
  const driveInbox = useStore((s) => s.drive?.inbox_count ?? 0)
  const synced = useStore((s) => s.synced_at)
  const syncing = useStore((s) => !!s.sync && s.sync.some((i) => i.state === 'wait'))
  const [mini, setMini] = useState(() => {
    try {
      return localStorage.getItem('life-side-mini') === '1'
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

  const tasksThread = base === 'tasks' || base === 'inbox'
  const activeTaskView = base === 'inbox' ? 'inbox' : new URLSearchParams(route.split('?')[1] || '').get('view') || 'today'

  const a = (n: NavItem) => (
    <a
      class={`s-item ${base === n.r || (base === 'inbox' && n.r === 'tasks') ? 'on' : ''}`}
      href={`#/${n.r}`}
      style={`--c:${n.c}`}
      title={mini ? n.label : undefined}
      aria-label={n.label}
      aria-current={base === n.r ? 'page' : undefined}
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
    <aside class={`side ${tasksThread ? 'thread-active' : ''}`} aria-label="Main">
      <div class="brand-row" style="gap:8px;padding:0 0 10px">
        <a
          href="#/home"
          class={`home-medallion ${base === 'home' ? 'on' : ''}`}
          aria-label={base === 'home' ? 'Home' : 'Return home'}
          aria-current={base === 'home' ? 'page' : undefined}
          title={mini ? (base === 'home' ? 'Home' : 'Return home') : undefined}
        >
          <span class="hm-ring">
            <Icon name="ariadneA" size={18} stroke={2.4} />
          </span>
          <span class="s-txt hm-copy">
            <b>Home</b>
            {base !== 'home' && <span class="hm-sub">Return thread</span>}
          </span>
        </a>
        <button
          class="icon-btn sm side-toggle"
          onClick={() => setMini(!mini)}
          aria-label={mini ? 'Show the sidebar' : 'Hide the sidebar'}
          title={mini ? 'Show the sidebar' : 'Hide the sidebar'}
        >
          <Icon name="sidebar" size={17} />
        </button>
      </div>
      <div class="brand-row" style="gap:8px;padding:0 0 10px">
        <button class="btn primary new grow" style="margin:0" onClick={() => setState({ capture: true })} title="Capture (N)">
          <Icon name="plus" size={18} />
          <span class="s-txt">Capture</span>
          <span class="s-txt kbd">N</span>
        </button>
      </div>
      <button type="button" class="s-item" onClick={() => setState({ searchOpen: true })} title="Search (⌘K)" style="margin-bottom:6px">
        <span class="s-ico">
          <Icon name="search" size={18} />
        </span>
        <span class="s-txt">Search</span>
        <span class="s-txt kbd" style="margin-left:auto">⌘K</span>
      </button>
      <nav class="s-nav">
        {group('main')}
        {tasksThread && (
          <div class="side-subfilters" aria-label="Task views">
            {TASKS_SUB.map(([k, label]) => (
              <button
                key={k}
                type="button"
                class={activeTaskView === k ? 'on' : ''}
                onClick={() => {
                  location.hash = `#/tasks?view=${k}`
                }}
              >
                <span>{label}</span>
                {k === 'inbox' && inbox > 0 && <span class="cnt">{inbox}</span>}
              </button>
            ))}
          </div>
        )}
        {group('life', 'Areas')}
        {group('plan', 'Plan and look back')}
        {group('ref', 'Reference')}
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
      <a href="#/more" class={!onTab ? 'on' : ''} aria-label="More" onClick={(e) => tabTap('more', e)}>
        <Icon name="grid" size={20} />
        <span>More</span>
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
    const next = roleForRoute(base, sub)
    if (next.role === 'atlas' && getThreadSnapshot().base.role === 'atlas') return
    setThreadBase(next)
  }, [connected, loaded, base, sub])

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault()
        setState({ searchOpen: !getState().searchOpen })
      }
    }
    window.addEventListener('keydown', onKey)
    if (isDemo) {
      import('./lib/demo').then(({ demoData }) => {
        setState({ ...demoData(), demo: true, loaded: true, ready: true, connected: true })
      })
      return () => window.removeEventListener('keydown', onKey)
    }
    installRefresh()
    installHaptics()
    installEdgeSwipe()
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
    return () => window.removeEventListener('keydown', onKey)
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

  const initialTaskView = new URLSearchParams(route.split('?')[1] || '').get('view') || undefined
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
        view = <More />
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
  return (
    <>
      <a class="skip-link" href="#main-content">Skip to main content</a>
      {isDemo && <span class="demo-banner">Demo data</span>}
      <ThreadCanvas />
      <QueuePill />
      <FloatingStudyTimer />
      <div class="shell">
        <Sidebar base={base} route={route} />
        <main id="main-content" class={`app ${isHome ? 'is-home' : ''}`} tabIndex={-1}>
          <ErrorBoundary key={`${path}#${resetN}`}>
            <div class="view">
              {view}
            </div>
          </ErrorBoundary>
        </main>
      </div>
      {base !== 'checkin' && !isHome && <Fab />}
      <FeedbackBubble hidden={base === 'checkin' || isHome} />
      <TabBar base={base} />
      <Capture />
      <FeelSheet />
      <GlobalPersonSheet />
      <CommandPalette />
      <FeedbackSheet />
      <ChangelogModal ready={ready} />
      <PullToSync />
      <SyncPanel />
      <Toast />
    </>
  )
}
