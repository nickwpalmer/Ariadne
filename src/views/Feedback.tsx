import { useEffect, useState } from 'preact/hooks'
import { useStore, setState, toast } from '../lib/store'
import { useRows, addRow, registerDemo } from '../lib/rows'
import { usePrefs } from '../lib/prefs'
import { fmtShort } from '../lib/dates'
import type { FeedbackItem } from '../lib/types'
import { Icon } from '../ui/icons'
import { Sheet, haptic } from '../ui/kit'

registerDemo('feedback', () => [
  {
    id: 'fb-demo-1',
    status: 'done',
    kind: 'feature',
    route: '#/calendar',
    context: { page: 'Calendar', mode: 'Week timeline' },
    message: 'Show drive time buffers before campus classes on the Timeline view.',
    resolution: 'Added weather-adjusted .tl-buf commute buffer blocks in v3.0.',
    created_at: new Date(Date.now() - 86400e3 * 2).toISOString(),
    updated_at: new Date().toISOString(),
  },
])

const KINDS: { key: FeedbackItem['kind']; label: string; color: string }[] = [
  { key: 'feature', label: 'Idea / Feature', color: 'var(--orange)' },
  { key: 'polish', label: 'Design / UI', color: 'var(--lilac)' },
  { key: 'bug', label: 'Something off', color: 'var(--coral)' },
]

export function FeedbackBubble({ hidden }: { hidden?: boolean }) {
  const prefs = usePrefs()
  const rows = useRows<FeedbackItem>('feedback')
  if (hidden || prefs.feedbackBubble === false) return null
  const openCount = (rows ?? []).filter((r) => r.status === 'open').length
  return (
    <button
      type="button"
      class="fb-bubble"
      aria-label="Send improvement request or feedback"
      title="Suggest a change for this page"
      onClick={() => {
        haptic()
        setState({ feedbackOpen: true })
      }}
    >
      <Icon name="chat" size={18} />
      <span class="hide-sm">Feedback</span>
      {openCount > 0 && <span class="fb-dot" aria-label={`${openCount} pending`} />}
    </button>
  )
}

export function FeedbackSheet() {
  const open = useStore((s) => s.feedbackOpen)
  const isDemo = useStore((s) => s.demo)
  const rows = useRows<FeedbackItem>('feedback') ?? []
  const [kind, setKind] = useState<FeedbackItem['kind']>('feature')
  const [msg, setMsg] = useState('')
  const [busy, setBusy] = useState(false)

  const route = typeof location !== 'undefined' ? location.hash || '#/today' : '#/today'
  const pageTitle = typeof document !== 'undefined' ? document.querySelector('h1')?.textContent?.trim() || '' : ''

  useEffect(() => {
    if (open) setMsg('')
  }, [open])

  const close = () => setState({ feedbackOpen: false })

  async function submit(e: Event) {
    e.preventDefault()
    if (!msg.trim() || busy) return
    setBusy(true)
    const now = new Date().toISOString()
    try {
      await addRow('feedback', {
        status: 'open',
        kind,
        route,
        context: {
          page: pageTitle || null,
          viewport: typeof window !== 'undefined' ? `${window.innerWidth}x${window.innerHeight}` : null,
        },
        message: msg.trim(),
        resolution: null,
        created_at: now,
        updated_at: now,
      })
      haptic()
      toast(isDemo ? 'Feedback queued (demo)' : 'Saved to Feedback queue for automated triage')
      setMsg('')
      close()
    } catch {
      /* toast shown */
    } finally {
      setBusy(false)
    }
  }

  const recent = [...rows].sort((a, b) => (b.created_at ?? '').localeCompare(a.created_at ?? '')).slice(0, 6)

  return (
    <Sheet open={open} onClose={close} title="Suggest a change">
      <p class="muted small" style="margin-top:0">
        Captures where you are in the app so future automated passes can inspect and implement it directly.
      </p>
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
              onClick={() => setKind(k.key)}
            >
              {k.label}
            </button>
          ))}
        </div>

        <textarea
          class="input"
          rows={4}
          placeholder="What would make this page more helpful, cleaner, or faster?"
          value={msg}
          onInput={(e) => setMsg((e.target as HTMLTextAreaElement).value)}
        />

        <button type="submit" class="btn primary block" style="margin-top:12px" disabled={!msg.trim() || busy}>
          <Icon name="send" size={16} /> {busy ? 'Sending…' : 'Send to Feedback queue'}
        </button>
      </form>

      {recent.length > 0 && (
        <details class="acc" style="margin-top:16px">
          <summary>
            <Icon name="history" size={15} />
            <span class="acc-title">Recent requests</span>
            <span class="faint small" style="margin-left:auto">
              {recent.length}
            </span>
          </summary>
          <div class="acc-body" style="padding-top:6px">
            {recent.map((r) => (
              <div class="reflection-item">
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
                {r.created_at && <div class="tiny faint" style="margin-top:2px">{fmtShort(r.created_at.slice(0, 10))}</div>}
              </div>
            ))}
          </div>
        </details>
      )}
    </Sheet>
  )
}
