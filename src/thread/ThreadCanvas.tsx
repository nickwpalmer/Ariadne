import { useEffect, useRef, useState } from 'preact/hooks'
import { CalligraphicEngine } from './engine'
import { getThreadSnapshot, setThreadBase, subscribeThread, subscribeThreadAnchors } from './store'
import type { ThreadRole } from './types'

/** Mounted once in the app shell. Draws the persistent living calligraphic gold stroke across all rooms. */
export function ThreadCanvas() {
  const ref = useRef<HTMLCanvasElement>(null)
  const [snap, setSnap] = useState(getThreadSnapshot)

  useEffect(() => {
    const el = ref.current
    if (!el) return
    const engine = new CalligraphicEngine(el)

    const unsub = subscribeThread(() => {
      const next = getThreadSnapshot()
      setSnap(next)
      document.body.classList.toggle('playground-open', !!next.playground && !next.modal)
      requestAnimationFrame(() => engine.handleStateChange())
    })

    let lastAnchorRefreshAt = -1
    const runAnchorRefresh = () => {
      const now = performance.now()
      if (now - lastAnchorRefreshAt < 4) return
      lastAnchorRefreshAt = now
      engine.refreshAnchors()
    }
    const unsubAnchors = subscribeThreadAnchors(runAnchorRefresh)

    const onResize = () => engine.resize()
    let scrollRaf: number | null = null
    const onScroll = () => {
      const s = getThreadSnapshot()
      if (s.playground || s.modal) return
      const role = s.base.role
      const isMob = window.innerWidth < 700 || window.innerHeight < 500
      if (role !== 'header' && role !== 'horizon' && role !== 'atlas' && !(isMob && role === 'sidebar')) return
      if (scrollRaf != null) return
      scrollRaf = requestAnimationFrame(() => {
        scrollRaf = null
        runAnchorRefresh()
      })
    }
    const onMove = (e: PointerEvent) => engine.setPointer(e.clientX, e.clientY)
    const onLeave = () => engine.clearPointer()
    const onVis = () => engine.handleVisibilityChange()

    const sideEl = document.querySelector<HTMLElement>('.side')
    const sideObs =
      typeof ResizeObserver !== 'undefined' && sideEl
        ? new ResizeObserver(() => {
            engine.syncSidebarWidth()
            runAnchorRefresh()
          })
        : null
    if (sideEl && sideObs) sideObs.observe(sideEl)

    const themeObs = new MutationObserver(() => engine.syncTheme())
    themeObs.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] })

    const mql = matchMedia('(prefers-reduced-motion: reduce)')
    const onMotion = () => engine.handleStateChange()
    mql.addEventListener?.('change', onMotion)

    window.addEventListener('resize', onResize, { passive: true })
    window.addEventListener('scroll', onScroll, { passive: true, capture: true })
    window.addEventListener('pointermove', onMove, { passive: true })
    window.addEventListener('pointerleave', onLeave, { passive: true })
    document.addEventListener('visibilitychange', onVis)

    return () => {
      if (scrollRaf != null) cancelAnimationFrame(scrollRaf)
      document.body.classList.remove('playground-open')
      unsub()
      unsubAnchors()
      sideObs?.disconnect()
      themeObs.disconnect()
      mql.removeEventListener?.('change', onMotion)
      window.removeEventListener('resize', onResize)
      window.removeEventListener('scroll', onScroll, true)
      window.removeEventListener('pointermove', onMove)
      window.removeEventListener('pointerleave', onLeave)
      document.removeEventListener('visibilitychange', onVis)
      engine.destroy()
    }
  }, [])

  const isModal = !!snap.modal
  const isPlayground = !!snap.playground && !isModal
  const activeRole = isModal ? 'frame' : isPlayground ? 'playground' : snap.base.role

  return (
    <canvas
      ref={ref}
      class={`thread-canvas role-${activeRole} ${isModal ? 'is-modal' : ''} ${isPlayground ? 'is-playground' : ''}`}
      aria-hidden="true"
    />
  )
}

/** Views call this to declare what role the Thread plays while the view is active. */
export function useThreadBase(role: ThreadRole, key: string, atlasPath?: string[]) {
  const pathKey = atlasPath ? atlasPath.join('>') : ''
  useEffect(() => {
    setThreadBase({ role, key, atlasPath })
  }, [role, key, pathKey])
}
