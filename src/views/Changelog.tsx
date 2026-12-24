import { useEffect, useRef } from 'preact/hooks'
import { useStore, setState } from '../lib/store'
import { APP_VERSION, CHANGELOG, shouldShowChangelog, markChangelogSeen } from '../lib/changelog'
import { useStudyTimer, pauseStudyTimer, resumeStudyTimer, stopAndLogStudyTimer, fmtTimerClock } from '../lib/timer'
import { Icon } from '../ui/icons'
import { haptic } from '../ui/kit'

const FOCUSABLE = 'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])'

export function FloatingStudyTimer() {
  const t = useStudyTimer()
  if (!t.active) return null
  const clock = fmtTimerClock(t.mode !== 'stopwatch' ? (t.remainingSec ?? 0) : t.elapsedSec)
  const slug = (t.courseCode ?? '').trim().replace(/\s+/g, '-')
  return (
    <div class="timer-pill" role="region" aria-label="Active study timer">
      <a href={slug ? `#/school/c-${slug}` : '#/school'} class="row" style="gap:6px;text-decoration:none;color:inherit">
        <Icon name="timer" size={14} />
        <b>{t.courseCode || 'Study'}</b>
        <span style="font-variant-numeric:tabular-nums">{clock}</span>
      </a>
      <button
        type="button"
        class="icon-btn sm"
        aria-label={t.running ? 'Pause timer' : 'Resume timer'}
        onClick={() => (t.running ? pauseStudyTimer() : resumeStudyTimer())}
      >
        <Icon name={t.running ? 'pause' : 'play'} size={13} />
      </button>
      <button
        type="button"
        class="icon-btn sm"
        aria-label="Finish and log study session"
        onClick={() => {
          haptic()
          void stopAndLogStudyTimer()
        }}
      >
        <Icon name="stop" size={13} />
      </button>
    </div>
  )
}

export function ChangelogModal({ ready }: { ready: boolean }) {
  const open = useStore((s) => s.changelogOpen)
  const isDemo = useStore((s) => s.demo)
  const boxRef = useRef<HTMLDivElement>(null)
  const ctaRef = useRef<HTMLButtonElement>(null)
  const openerRef = useRef<HTMLElement | null>(null)

  useEffect(() => {
    if (ready && !isDemo && shouldShowChangelog()) {
      setState({ changelogOpen: true })
    }
  }, [ready, isDemo])

  const dismiss = () => {
    haptic()
    markChangelogSeen()
    setState({ changelogOpen: false })
  }

  useEffect(() => {
    if (!open) return
    openerRef.current = document.activeElement instanceof HTMLElement ? document.activeElement : null
    const raf = requestAnimationFrame(() => ctaRef.current?.focus())
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault()
        e.stopPropagation()
        dismiss()
      } else if (e.key === 'Tab' && boxRef.current) {
        const els = Array.from(boxRef.current.querySelectorAll<HTMLElement>(FOCUSABLE)).filter((el) => el.offsetParent !== null)
        if (!els.length) return
        const first = els[0]!
        const last = els[els.length - 1]!
        if (e.shiftKey && document.activeElement === first) {
          e.preventDefault()
          last.focus()
        } else if (!e.shiftKey && document.activeElement === last) {
          e.preventDefault()
          first.focus()
        }
      }
    }
    window.addEventListener('keydown', onKey)
    return () => {
      cancelAnimationFrame(raf)
      window.removeEventListener('keydown', onKey)
      const prev = openerRef.current
      openerRef.current = null
      if (prev && prev.isConnected) prev.focus()
    }
  }, [open])

  if (!open) return null

  return (
    <div
      class="cmd-scrim"
      role="dialog"
      aria-modal="true"
      aria-label={`What is new in ${APP_VERSION}`}
      onClick={(e) => {
        if (e.target === e.currentTarget) dismiss()
      }}
    >
      <div class="cmd-box" ref={boxRef} style="max-width:560px;padding:20px">
        <div class="row between" style="margin-bottom:10px">
          <div class="row" style="gap:10px">
            <span class="badge" style="--c:var(--gold-text);width:36px;height:36px;border-radius:12px">
              <Icon name="sparkle" size={18} />
            </span>
            <div>
              <span class="pill" style="--c:var(--gold-text)">
                Updated to {APP_VERSION}
              </span>
              <h2 style="margin:4px 0 0;font-size:20px">What’s new in Ariadne</h2>
            </div>
          </div>
          <button type="button" class="icon-btn sm" aria-label="Close" onClick={dismiss}>
            <Icon name="x" size={16} />
          </button>
        </div>

        <div class="cmd-results" style="max-height:58dvh;padding:4px 0 12px">
          {CHANGELOG.map((rel) => (
            <div key={rel.version} style="margin-bottom:14px">
              <div class="row between" style="margin-bottom:6px">
                <b style="font-size:15px">
                  {rel.version} · {rel.headline}
                </b>
                <span class="faint tiny">{rel.date}</span>
              </div>
              {rel.sections.map((sec) => (
                <div key={sec.title} style="margin-top:8px">
                  <div class="tiny faint" style="font-weight:700;text-transform:uppercase;letter-spacing:0.05em;margin:0 2px 4px">
                    {sec.title}
                  </div>
                  <div style="display:grid;gap:6px">
                    {sec.items.map((text, idx) => (
                      <div key={idx} class="row" style="align-items:flex-start;gap:8px;padding:8px 10px;border-radius:12px;background:var(--surface-2)">
                        <span class="dot" style="background:var(--gold);margin-top:6px;flex-shrink:0" />
                        <span class="small" style="line-height:1.4">
                          {text}
                        </span>
                      </div>
                    ))}
                  </div>
                </div>
              ))}
            </div>
          ))}
        </div>

        <button ref={ctaRef} type="button" class="btn primary block" onClick={dismiss}>
          Got it — let’s go
        </button>
      </div>
    </div>
  )
}
