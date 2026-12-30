import { registerSW } from 'virtual:pwa-register'

/**
 * App updates via VitePWA service worker.
 * Never force-reloads mid-session: notifies the UI so the user chooses when to refresh.
 */
let waiting = false
let available = false
let installed = false
let update: ((reload?: boolean) => Promise<void>) | null = null
const listeners = new Set<(ready: boolean) => void>()

function emit(ready: boolean) {
  available = ready
  listeners.forEach((fn) => fn(ready))
}

export const hasWaitingUpdate = () => available

export function onUpdateAvailable(fn: (ready: boolean) => void): () => void {
  listeners.add(fn)
  fn(available)
  return () => { listeners.delete(fn) }
}

export function notifyUpdateAvailable() {
  if (!available) emit(true)
}

export function dismissUpdateBanner() {
  emit(false)
}

export function installUpdates() {
  if (installed) return
  installed = true
  update = registerSW({
    immediate: true,
    onNeedRefresh() {
      waiting = true
      emit(true)
    },
  })
}

/** Apply a waiting version now — call only on explicit user action. */
export function applyUpdateSoon() {
  emit(false)
  if (waiting && update) {
    update(true).catch(() => location.reload())
  } else {
    location.reload()
  }
}
