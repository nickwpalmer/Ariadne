import { useStore, getState } from './store'
import { saveProfile } from './db'
import { setThreadPaused } from '../thread/store'

/** Personal preferences, saved in Config (profiles.settings.prefs) so they follow you between devices. */
export type Prefs = {
  /** When each hero on Home starts, as HH:MM. Morning runs until log starts, log until night, night until morning. */
  windows: { morning: string; log: string; night: string }
  /** The three middle slots of the bottom bar. Home and More are always there. */
  tabs: string[]
  theme: 'dark' | 'light' | 'auto'
  logo: LogoKey
  /** WCAG 2.2.2 motion pause control for the living calligraphic gold stroke. */
  pauseMotion: boolean
  /** Calendar layers shown by default. */
  cal: { personal: boolean; work: boolean; classes: boolean; assignments: boolean; important: boolean }
  sleepDefault: number
  /** What each Google calendar is, by its name. Unlisted calendars are guessed from the name. */
  calRoles: Record<string, CalRole>
  /** Travel settings: fallback drive minutes, addresses for live Maps/weather routing, and walk/parking buffer. */
  commute: {
    school: number
    work: number
    home?: string
    schoolAddr?: string
    workAddr?: string
    bufferMin?: number
  }
  /** Echo Show 5 bedside dimming window (24h clock). */
  echo: { nightStart: number; nightEnd: number }
  /** Persistent quick-feedback bubble visibility. */
  feedbackBubble: boolean
  /** For the work pay estimate. Hourly rate and average tips per hour, before tax. */
  pay: { rate: number | null; tips: number | null }
}
export type CalRole = 'personal' | 'work' | 'classes' | 'assignments' | 'important'
export type LogoKey = 'classic' | 'rings' | 'bloom' | 'mono' | 'glass'

export const DEFAULT_PREFS: Prefs = {
  windows: { morning: '04:30', log: '09:00', night: '20:00' },
  tabs: ['tasks', 'atlas', 'journal'],
  theme: 'dark',
  logo: 'classic',
  pauseMotion: false,
  cal: { personal: true, work: true, classes: true, assignments: false, important: true },
  sleepDefault: 7,
  calRoles: {},
  commute: {
    school: 45,
    work: 40,
    home: '',
    schoolAddr: '',
    workAddr: '',
    bufferMin: 8,
  },
  echo: { nightStart: 22, nightEnd: 6 },
  feedbackBubble: true,
  pay: { rate: null, tips: null },
}

const VALID_TABS = new Set(['tasks', 'atlas', 'calendar', 'log', 'journal', 'school', 'health', 'habits', 'reading', 'goals', 'review', 'people', 'records', 'notes'])

const merge = (p: Partial<Prefs> | undefined): Prefs => {
  const cleanedTabs = (p?.tabs ?? []).filter((t) => VALID_TABS.has(t))
  return {
    ...DEFAULT_PREFS,
    ...p,
    logo: ['classic', 'rings', 'bloom', 'mono', 'glass'].includes(p?.logo ?? '') ? p!.logo! : 'classic',
    pauseMotion: !!p?.pauseMotion,
    windows: { ...DEFAULT_PREFS.windows, ...p?.windows },
    cal: { ...DEFAULT_PREFS.cal, ...p?.cal },
    calRoles: { ...p?.calRoles },
    commute: { ...DEFAULT_PREFS.commute, ...p?.commute },
    echo: { ...DEFAULT_PREFS.echo, ...p?.echo },
    feedbackBubble: p?.feedbackBubble !== false,
    pay: { ...DEFAULT_PREFS.pay, ...p?.pay },
    tabs: cleanedTabs.length === 3 ? cleanedTabs : DEFAULT_PREFS.tabs,
  }
}

export const getPrefs = () => merge(getState().profile?.settings?.prefs as Partial<Prefs> | undefined)
export const usePrefs = () => useStore((s) => merge(s.profile?.settings?.prefs as Partial<Prefs> | undefined))

export async function savePrefs(patch: Partial<Prefs>) {
  const next = { ...getPrefs(), ...patch }
  try {
    localStorage.setItem('life-theme', next.theme)
    localStorage.setItem('life-logo', next.logo)
    localStorage.setItem('life-pause-motion', next.pauseMotion ? '1' : '0')
  } catch {
    /* private mode */
  }
  applyTheme(next.theme)
  applyLogo(next.logo)
  setThreadPaused(next.pauseMotion)
  await saveProfile({ settings: { prefs: next } })
}

const mins = (hhmm: string) => {
  const [h, m] = hhmm.split(':').map(Number)
  return h * 60 + (m || 0)
}

/** Which hero Home shows right now. */
export function phaseNow(p: Prefs, d = new Date()): 'morning' | 'log' | 'night' {
  const t = d.getHours() * 60 + d.getMinutes()
  const m = mins(p.windows.morning)
  const l = mins(p.windows.log)
  const n = mins(p.windows.night)
  const inRange = (a: number, b: number) => (a <= b ? t >= a && t < b : t >= a || t < b)
  if (inRange(m, l)) return 'morning'
  if (inRange(l, n)) return 'log'
  return 'night'
}

let activeTheme: Prefs['theme'] = 'dark'
let mediaBound = false

export function applyTheme(theme: Prefs['theme']) {
  activeTheme = theme
  const mql = matchMedia('(prefers-color-scheme: light)')
  if (!mediaBound && typeof mql.addEventListener === 'function') {
    mediaBound = true
    mql.addEventListener('change', () => {
      if (activeTheme === 'auto') applyTheme('auto')
    })
  }
  const light = theme === 'light' || (theme === 'auto' && mql.matches)
  document.documentElement.dataset.theme = light ? 'light' : 'dark'
  document.querySelector('meta[name=theme-color]')?.setAttribute('content', light ? '#f6f1e7' : '#08101f')
  document.querySelector('meta[name=apple-mobile-web-app-status-bar-style]')?.setAttribute('content', light ? 'default' : 'black-translucent')
}

export const LOGOS: { key: LogoKey; name: string }[] = [
  { key: 'classic', name: 'Midnight' },
  { key: 'rings', name: 'Aegean Marble' },
  { key: 'glass', name: 'Liquid Glass' },
  { key: 'mono', name: 'Monochrome' },
  { key: 'bloom', name: 'Gold Ribbon' },
]
const known = (k: string | undefined): LogoKey => (LOGOS.some((l) => l.key === k) ? (k as LogoKey) : 'classic')
export const logoUrl = (k: LogoKey, size: 180 | 512 = 180) => `${import.meta.env.BASE_URL}logos/${known(k)}-${size}.png`

export function applyLogo(k: LogoKey) {
  document.querySelectorAll('link[rel=apple-touch-icon]').forEach((l) => l.setAttribute('href', logoUrl(k)))
}

/** Which layer a calendar belongs to: your choice first, then a guess from its name. */
export function calRole(p: Prefs, name: string | null): CalRole {
  const n = name ?? ''
  if (p.calRoles[n]) return p.calRoles[n]
  if (/canvas|assignment|homework/i.test(n)) return 'assignments'
  if (/class|school|course|lecture/i.test(n)) return 'classes'
  if (/connecteam|work|shift|job/i.test(n)) return 'work'
  if (/important|deadline|focus/i.test(n)) return 'important'
  return 'personal'
}
