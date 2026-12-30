import { useEffect, useState } from 'preact/hooks'
import { useStore, setState, toast } from '../lib/store'
import { useRows, addRow, registerDemo } from '../lib/rows'
import { usePrefs } from '../lib/prefs'
import { dayKey, fmtShort } from '../lib/dates'
import type { FeedbackItem } from '../lib/types'
import { Icon } from '../ui/icons'
import { Sheet, haptic } from '../ui/kit'
import { beginThreadLoading, endThreadLoading } from '../thread/store'

registerDemo('feedback', () => [
  {
    id: 'fb-demo-open',
    status: 'open',
    kind: 'polish',
    route: '#/home',
    context: { page: 'Home', device: 'iPhone', pwa: true, theme: 'dark' },
    message: 'Tighten card spacing slightly on compact phone screens.',
    resolution: null,
    created_at: new Date(Date.now() - 86400e3).toISOString(),
    updated_at: new Date(Date.now() - 86400e3).toISOString(),
  },
  {
    id: 'fb-demo-1',
    status: 'done',
    kind: 'feature',
    route: '#/calendar',
    context: { page: 'Calendar', mode: 'Week timeline' },
    message: 'Show drive time buffers before campus classes on the Timeline view.',
    resolution: 'Added weather-adjusted drive buffer blocks.',
    created_at: new Date(Date.now() - 86400e3 * 2).toISOString(),
    updated_at: new Date().toISOString(),
  },
])

const isOpenFeedback = (r: FeedbackItem) => r.status !== 'done'

function detectDeviceAndOs(): { device: string; os: string } {
  if (typeof navigator === 'undefined') return { device: 'Unknown', os: 'Unknown' }
  const ua = navigator.userAgent || ''
  const platform = navigator.platform || ''
  const touchPoints = navigator.maxTouchPoints || 0

  let device = 'Unknown'
  if (/iPhone/i.test(ua)) device = 'iPhone'
  else if (/iPad/i.test(ua) || (platform === 'MacIntel' && touchPoints > 1)) device = 'iPad'
  else if (/Android/i.test(ua)) device = /Mobile/i.test(ua) ? 'Android phone' : 'Android tablet'
  else if (/Macintosh|Mac OS X/i.test(ua) || /Mac/i.test(platform)) device = 'Mac'
  else if (/Windows/i.test(ua) || /Win/i.test(platform)) device = 'Windows'
  else if (/Linux/i.test(ua) || /Linux/i.test(platform)) device = 'Linux'

  let os = 'Unknown'
  const iosMatch = ua.match(/OS (\d+[_.]\d+(?:[_.]\d+)?)/i)
  const androidMatch = ua.match(/Android\s+(\d+(?:\.\d+)?)/i)
  const macMatch = ua.match(/Mac OS X (\d+[_.]\d+(?:[_.]\d+)?)/i)
  const winMatch = ua.match(/Windows NT (\d+\.\d+)/i)
  if (device === 'iPhone' && iosMatch) os = `iOS ${iosMatch[1]!.replace(/_/g, '.')}`
  else if (device === 'iPad') os = iosMatch ? `iPadOS ${iosMatch[1]!.replace(/_/g, '.')}` : 'iPadOS'
  else if (androidMatch) os = `Android ${androidMatch[1]}`
  else if (macMatch) os = `macOS ${macMatch[1]!.replace(/_/g, '.')}`
  else if (winMatch) os = `Windows ${winMatch[1]}`
  else if (/Linux/i.test(ua)) os = 'Linux'

  return { device, os }
}

function collectFeedbackContext(pageTitle: string, themePref: string): Record<string, unknown> {
  if (typeof window === 'undefined') {
    return { page: pageTitle || null, theme_pref: themePref }
  }
  const { device, os } = detectDeviceAndOs()
  const nav = navigator as Navigator & { standalone?: boolean }
  const pwa = Boolean(window.matchMedia?.('(display-mode: standalone)').matches || nav.standalone === true)
  const theme = document.documentElement.dataset.theme === 'light' ? 'light' : 'dark'
  return {
    page: pageTitle || null,
    viewport: `${window.innerWidth}x${window.innerHeight}`,
    dpr: window.devicePixelRatio || 1,
    device,
    os,
    pwa,
    display_mode: pwa ? 'standalone' : 'browser',
    theme,
    theme_pref: themePref,
    touch: window.matchMedia?.('(pointer: coarse)').matches ?? false,
    reduced_motion: window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false,
  }
}

const KINDS: { key: FeedbackItem['kind']; label: string; color: string }[] = [
  { key: 'feature', label: 'Idea / Feature', color: 'var(--orange)' },
  { key: 'polish', label: 'Design / UI', color: 'var(--lilac)' },
  { key: 'bug', label: 'Something off', color: 'var(--coral)' },
]

export function FeedbackBubble({ hidden }: { hidden?: boolean }) {
  const prefs = usePrefs()
  const rows = useRows<FeedbackItem>('feedback')
  if (hidden || prefs.feedbackBubble === false) return null
  const openCount = (rows ?? []).filter(isOpenFeedback).length
  return (
    <button
      type="button"
      class="fb-bubble"
      aria-label={openCount > 0 ? `Feedback (${openCount} open)` : 'Feedback'}
      title="Feedback"
      onClick={() => {
        haptic()
        setState({ feedbackOpen: true })
      }}
    >
      <Icon name="chat" size={18} />
      <span class="hide-sm">Feedback</span>
      {openCount > 0 && <span class="fb-dot" aria-hidden="true" />}
    </button>
  )
}

export function FeedbackSheet() {
  const open = useStore((s) => s.feedbackOpen)
  const isDemo = useStore((s) => s.demo)
  const prefs = usePrefs()
  const rows = useRows<FeedbackItem>('feedback') ?? []
  const [kind, setKind] = useState<FeedbackItem['kind']>('feature')
  const [statusFilter, setStatusFilter] = useState<'open' | 'done' | 'all'>('all')
  const [msg, setMsg] = useState('')
  const [busy, setBusy] = useState(false)

  const route = typeof location !== 'undefined' ? location.hash || '#/home' : '#/home'
  const pageTitle = typeof document !== 'undefined' ? document.querySelector('h1')?.textContent?.trim() || '' : ''

  useEffect(() => {
    if (open) setMsg('')
  }, [open])

  const close = () => setState({ feedbackOpen: false })

  async function submit(e: Event) {
    e.preventDefault()
    if (!msg.trim() || busy) return
    setBusy(true)
    beginThreadLoading()
    const now = new Date().toISOString()
    let ok = false
    try {
      await addRow('feedback', {
        status: 'open',
        kind,
        route,
        context: collectFeedbackContext(pageTitle, prefs.theme),
        message: msg.trim(),
        resolution: null,
        created_at: now,
        updated_at: now,
      })
      if (isDemo) await new Promise((r) => setTimeout(r, 420))
      ok = true
      haptic()
      toast(isDemo ? 'Feedback queued (demo)' : 'Feedback saved')
      setMsg('')
      close()
    } catch {
      /* toast shown */
    } finally {
      endThreadLoading(ok)
      setBusy(false)
    }
  }

  const allRows = [...rows].sort((a, b) => (b.created_at ?? '').localeCompare(a.created_at ?? ''))
  const openCount = allRows.filter(isOpenFeedback).length
  const doneCount = allRows.length - openCount
  const totalCount = allRows.length
  const filtered =
    statusFilter === 'open'
      ? allRows.filter(isOpenFeedback)
      : statusFilter === 'done'
        ? allRows.filter((r) => r.status === 'done')
        : allRows

  return (
    <Sheet open={open} onClose={close} title="Suggest a change" threadFlourish>
      <div class="row wrap" style="gap:6px;margin-bottom:12px">
        <span class="pill" style="--c:var(--lilac)">
          Page: {route}
        </span>
        {pageTitle && (
          <span class="pill" style="--c:var(--orange)">
            {pageTitle}
          </span>
        )}
      </div>

      <form onSubmit={submit}>
        <div class="chips" style="margin-bottom:10px">
          {KINDS.map((k) => (
            <button
              type="button"
              class={`chip small ${kind === k.key ? 'on' : ''}`}
              style={`--c:${k.color}`}
              aria-pressed={kind === k.key}
              onClick={() => setKind(k.key)}
            >
              {k.label}
            </button>
          ))}
        </div>

        <textarea
          class="input"
          aria-label="Feedback message"
          rows={4}
          placeholder="Describe an issue or idea…"
          value={msg}
          onInput={(e) => setMsg((e.target as HTMLTextAreaElement).value)}
        />

        <button type="submit" class="btn primary block" style="margin-top:12px" disabled={!msg.trim() || busy}>
          <Icon name="send" size={16} /> {busy ? 'Sending…' : 'Send feedback'}
        </button>
      </form>

      {totalCount > 0 && (
        <details class="acc" style="margin-top:16px">
          <summary>
            <Icon name="history" size={15} />
            <span class="acc-title">Requests</span>
            <span class="faint small" style="margin-left:auto">
              {openCount > 0 ? `${openCount} open · ${totalCount} total` : `${totalCount} total`}
            </span>
          </summary>
          <div class="acc-body" style="padding-top:6px">
            <div class="chips" role="group" aria-label="Filter feedback" style="margin-bottom:10px">
              <button
                type="button"
                class={`chip small ${statusFilter === 'open' ? 'on' : ''}`}
                style="--c:var(--orange)"
                aria-pressed={statusFilter === 'open'}
                onClick={() => setStatusFilter('open')}
              >
                Open ({openCount})
              </button>
              <button
                type="button"
                class={`chip small ${statusFilter === 'done' ? 'on' : ''}`}
                style="--c:var(--mint)"
                aria-pressed={statusFilter === 'done'}
                onClick={() => setStatusFilter('done')}
              >
                Done ({doneCount})
              </button>
              <button
                type="button"
                class={`chip small ${statusFilter === 'all' ? 'on' : ''}`}
                aria-pressed={statusFilter === 'all'}
                onClick={() => setStatusFilter('all')}
              >
                All ({totalCount})
              </button>
            </div>
            {filtered.length === 0 ? (
              <p class="muted small" style="margin:6px 2px">No matching requests.</p>
            ) : (
              filtered.map((r) => (
                <div key={r.id} class="reflection-item">
                  <div class="row between tiny faint" style="margin-bottom:3px">
                    <span>
                      {r.route} · {r.kind}
                    </span>
                    <span
                      class="pill"
                      style={`--c:${r.status === 'done' ? 'var(--mint)' : r.status === 'in_progress' ? 'var(--sky)' : 'var(--orange)'}`}
                    >
                      {r.status}
                    </span>
                  </div>
                  <div class="small">{r.message}</div>
                  {r.resolution && (
                    <div class="tiny muted" style="margin-top:4px">
                      <b>Resolution:</b> {r.resolution}
                    </div>
                  )}
                  {r.created_at && <div class="tiny faint" style="margin-top:2px">{fmtShort(dayKey(new Date(r.created_at)))}</div>}
                </div>
              ))
            )}
          </div>
        </details>
      )}
    </Sheet>
  )
}
