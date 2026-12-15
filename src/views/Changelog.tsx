import { useEffect } from 'preact/hooks'
import { useStore, setState } from '../lib/store'
import { APP_VERSION, CHANGELOG, shouldShowChangelog, markChangelogSeen } from '../lib/changelog'
import { useStudyTimer, pauseStudyTimer, resumeStudyTimer, stopAndLogStudyTimer, fmtTimerClock } from '../lib/timer'
import { Icon } from '../ui/icons'
import { haptic } from '../ui/kit'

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

  useEffect(() => {
    if (ready && !isDemo && shouldShowChangelog()) {
      setState({ changelogOpen: true })
    }
  }, [ready, isDemo])

  if (!open) return null

  const dismiss = () => {
    haptic()
    markChangelogSeen()
    setState({ changelogOpen: false })
  }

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
      <div class="cmd-box" style="max-width:560px;padding:20px">
        <div class="row between" style="margin-bottom:10px">
          <div class="row" style="gap:10px">
            <span class="badge" style="--c:var(--orange);width:36px;height:36px;border-radius:12px">
              <Icon name="sparkle" size={18} />
            </span>
            <div>
              <span class="pill" style="--c:var(--lilac)">
                Updated to {APP_VERSION}
              </span>
              <h2 style="margin:4px 0 0;font-size:20px">What’s new in Life System</h2>
            </div>
          </div>
          <button type="button" class="icon-btn sm" aria-label="Close" onClick={dismiss}>
            <Icon name="x" size={16} />
          </button>
        </div>

        <div class="cmd-results" style="max-height:58dvh;padding:4px 0 12px">
          {CHANGELOG.map((rel) => (
            <div style="margin-bottom:14px">
              <div class="row between" style="margin-bottom:6px">
                <b style="font-size:15px">
                  {rel.version} · {rel.headline}
                </b>
                <span class="faint tiny">{rel.date}</span>
              </div>
              {rel.sections.map((sec) => (
                <div style="margin-top:8px">
                  <div class="tiny faint" style="font-weight:700;text-transform:uppercase;letter-spacing:0.05em;margin:0 2px 4px">
                    {sec.title}
                  </div>
                  <div style="display:grid;gap:6px">
                    {sec.items.map((text) => (
                      <div class="row" style="align-items:flex-start;gap:8px;padding:8px 10px;border-radius:12px;background:var(--surface-2)">
                        <span class="dot" style="background:var(--orange);margin-top:6px;flex-shrink:0" />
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

        <button type="button" class="btn primary block" onClick={dismiss}>
          Got it — let’s go
        </button>
      </div>
    </div>
  )
}
