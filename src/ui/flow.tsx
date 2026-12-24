import { useEffect, useRef, useState } from 'preact/hooks'
import type { ComponentChildren } from 'preact'
import { Icon } from './icons'
import { burst } from './kit'

/**
 * A guided, one-question-at-a-time flow (check-ins, weekly review).
 * Taps on a scale move on by themselves; text steps have Next. You can step back, skip, or leave at any point.
 */
export type Step = {
  key: string
  q: ComponentChildren
  hint?: ComponentChildren
  /** The answer area. Call next() to move on (scales do it after a tap). */
  body: (next: () => void) => ComponentChildren
  /** Hide the Next button (the body moves on by itself), e.g. a scale. */
  auto?: boolean
}

export function Flow({ title, color, steps, onExit, onFinish, finishLabel = 'Done', start = 0, aside }: {
  title: string; color: string; steps: Step[]; onExit: () => void; onFinish: (btn: Element | null) => void | Promise<void>; finishLabel?: string; start?: number; aside?: ComponentChildren
}) {
  const [i, setI] = useState(start)
  const [dir, setDir] = useState<1 | -1>(1)
  const iRef = useRef(i)
  iRef.current = i
  const lenRef = useRef(steps.length)
  lenRef.current = steps.length
  const onExitRef = useRef(onExit)
  onExitRef.current = onExit
  const timerRef = useRef<number | undefined>(undefined)

  const clearTimer = () => {
    if (timerRef.current !== undefined) {
      window.clearTimeout(timerRef.current)
      timerRef.current = undefined
    }
  }

  const last = i === steps.length - 1
  const go = (n: number) => {
    clearTimer()
    const clamped = Math.max(0, Math.min(lenRef.current - 1, n))
    setDir(clamped >= iRef.current ? 1 : -1)
    iRef.current = clamped
    setI(clamped)
  }
  const next = () => {
    if (iRef.current >= lenRef.current - 1) return
    clearTimer()
    timerRef.current = window.setTimeout(() => {
      timerRef.current = undefined
      go(iRef.current + 1)
    }, 220)
  }
  useEffect(() => {
    const f = (e: KeyboardEvent) => { if (e.key === 'Escape') onExitRef.current() }
    addEventListener('keydown', f)
    return () => {
      removeEventListener('keydown', f)
      clearTimer()
    }
  }, [])
  const s = steps[i]
  return (
    <div class="flow" style={`--c:${color}`}>
      <div class="flow-top">
        <span class="flow-title grow">{title}</span>
        {aside}
        <button type="button" class="icon-btn" aria-label="Stop for now" onClick={() => onExitRef.current()}><Icon name="x" size={20} /></button>
      </div>
      <div class="flow-bar" role="group" aria-label="Steps">
        {steps.map((_, n) => (
          <button
            key={_.key}
            type="button"
            aria-label={`Step ${n + 1} of ${steps.length}`}
            aria-current={n === i ? 'step' : undefined}
            style="flex:1;display:flex;align-items:center;border:0;background:transparent;padding:12px 0;cursor:pointer"
            onClick={() => go(n)}
          >
            <i class={n < i ? 'done' : n === i ? 'on' : ''} style="width:100%" />
          </button>
        ))}
      </div>
      <div class={`flow-step ${dir > 0 ? 'fwd' : 'back'}`} key={s.key}>
        <h2 class="flow-q">{s.q}</h2>
        {s.hint && <p class="muted small flow-hint">{s.hint}</p>}
        <div class="flow-body">{s.body(next)}</div>
      </div>
      <div class="flow-nav">
        {i > 0 ? <button type="button" class="btn ghost" onClick={() => go(i - 1)}><Icon name="back" size={18} />Back</button> : <span />}
        {last
          ? <button type="button" class="btn primary grow" onClick={(e) => onFinish(e.currentTarget as Element)}>{finishLabel}</button>
          : <button type="button" class={`btn ${s.auto ? 'ghost' : 'primary'} grow`} onClick={() => go(i + 1)}>{s.auto ? 'Skip' : 'Next'}</button>}
      </div>
    </div>
  )
}

export { burst }
