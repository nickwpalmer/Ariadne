import { registerSW } from 'virtual:pwa-register'

/**
 * App updates via VitePWA service worker.
 * A new version reloads gently when available or when requested by Sync now.
 */
let pending = false
let waiting = false
let update: ((reload?: boolean) => Promise<void>) | null = null

function tryApply() {
  if (!pending) return
  pending = false
  if (waiting && update) update(true).catch(() => location.reload())
  else location.reload()
}

export function installUpdates() {
  const sw = navigator.serviceWorker
  if (sw?.controller) sw.addEventListener('controllerchange', () => { pending = true; setTimeout(tryApply, 400) })
  update = registerSW({
    immediate: true,
    onNeedRefresh() {
      waiting = true
      pending = true
      setTimeout(tryApply, 400)
    },
  })
}

/** Apply a waiting version now (Sync now uses this). */
export function applyUpdateSoon() {
  pending = true
  tryApply()
}
