// Little taps under your finger.
// Android and other browsers: navigator.vibrate.
// iPhone (iOS 18 and later): Safari has no vibrate, but toggling a hidden
// <input type="checkbox" switch> plays the system's switch tick. That only works
// inside a real tap, which is why haptic() is called from click handlers.

let label: HTMLLabelElement | null = null
let proxyInput: HTMLInputElement | null = null
let last = 0
let firing = false
let installed = false
let on = true
try { on = localStorage.getItem('life-haptics') !== 'off' } catch { /* private mode */ }

const TEXT_INPUT_TYPES = new Set(['text', 'search', 'email', 'url', 'tel', 'password', 'number', ''])

function isEditableTextEl(el: Element | null): boolean {
  if (!el || !(el instanceof HTMLElement)) return false
  if (el.dataset.hapticProxy === 'true') return false
  if (el.isContentEditable) return true
  if (el.tagName === 'TEXTAREA') return !(el as HTMLTextAreaElement).readOnly && !(el as HTMLTextAreaElement).disabled
  if (el.tagName === 'INPUT') {
    const inp = el as HTMLInputElement
    if (inp.readOnly || inp.disabled) return false
    return TEXT_INPUT_TYPES.has((inp.getAttribute('type') || inp.type || '').toLowerCase())
  }
  return false
}

export const hapticsOn = () => on
export function setHaptics(v: boolean) { on = v; try { localStorage.setItem('life-haptics', v ? 'on' : 'off') } catch { /* private mode */ } }

function ensure() {
  if (label && proxyInput) return label
  label = document.createElement('label')
  label.setAttribute('aria-hidden', 'true')
  label.dataset.hapticProxy = 'true'
  label.style.cssText = 'position:fixed;left:-200px;top:0;width:1px;height:1px;opacity:0;pointer-events:none;overflow:hidden'
  const input = document.createElement('input')
  input.type = 'checkbox'
  input.setAttribute('switch', '')
  input.setAttribute('aria-hidden', 'true')
  input.dataset.hapticProxy = 'true'
  input.tabIndex = -1
  label.appendChild(input)
  document.body.appendChild(label)
  proxyInput = input
  return label
}

export function haptic(kind: 'tap' | 'success' | 'warn' = 'tap') {
  if (!on || firing) return
  const now = Date.now()
  if (now - last < 60) return
  last = now
  firing = true
  try {
    if (typeof navigator.vibrate === 'function') { navigator.vibrate(kind === 'success' ? [8, 50, 12] : kind === 'warn' ? [14, 40, 14] : 8); return }
    // Never steal focus or dismiss the iOS keyboard while typing in a text field.
    const prev = document.activeElement
    // WebKit also moves focus from keyboard-operated links and buttons to the switch.
    if (isEditableTextEl(prev) || prev?.matches(':focus-visible')) return
    const l = ensure()
    l.click()
    if (proxyInput && document.activeElement === proxyInput) {
      proxyInput.blur()
    }
    if (proxyInput && document.activeElement === l) {
      l.blur?.()
    }
  } catch { /* no haptics here */ } finally {
    firing = false
  }
}

/** One listener for the whole app: buttons, links, chips and switches tick when tapped. */
export function installHaptics() {
  if (installed) return
  installed = true
  const TAPPABLE = 'button, a[href], .chip, [role="button"], [role="switch"], .note, .tog, label.check, input[type="checkbox"], select'
  document.addEventListener('click', (e) => {
    const t = e.target as Element | null
    if (!t || (label && label.contains(t)) || t.closest('[data-haptic-proxy="true"], .lockscreen')) return // nothing extra while Face ID runs
    const el = t.closest(TAPPABLE)
    if (!el || (el as HTMLButtonElement).disabled) return
    haptic()
  }, true)
}
