import { useEffect, useRef, useState } from 'preact/hooks'
import { CalligraphicEngine } from './engine'
import {
  getThreadSnapshot,
  setThreadBase,
  subscribeAtlasCamera,
  subscribeThread,
  subscribeThreadAnchors,
} from './store'
import type { ThreadRole } from './types'

/** Mounted once in the app shell. Draws the persistent Continuous Golden Ribbon across all rooms. */
export function ThreadCanvas() {
  const ref = useRef<HTMLCanvasElement>(null)
  const [snap, setSnap] = useState(getThreadSnapshot)
  const [atlasIntroActive, setAtlasIntroActive] = useState(false)

  useEffect(() => {
    const el = ref.current
    if (!el) return
    const engine = new CalligraphicEngine(el)
    const mql = matchMedia('(prefers-reduced-motion: reduce)')

    const unsub = subscribeThread(() => {
      const next = getThreadSnapshot()
      setSnap(next)
      document.body.classList.toggle('playground-open', !!next.playground && !next.modal)
      // A static canvas has no running animation loop to repaint on navigation.
      if (next.paused || mql.matches) engine.handleStateChange()
      else requestAnimationFrame(() => engine.handleStateChange())
    })

    const unsubAtlas = subscribeAtlasCamera((_cx, _cy, phase) => {
      setAtlasIntroActive(phase !== 'done')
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
      if (s.playground || s.modal || s.menuEngaged) return
      const role = s.base.role
      if (role !== 'ambient' && role !== 'header' && role !== 'horizon' && role !== 'tasks' && role !== 'atlas') return
      if (scrollRaf != null) return
      scrollRaf = requestAnimationFrame(() => {
        scrollRaf = null
        runAnchorRefresh()
      })
    }
    const onVis = () => engine.handleVisibilityChange()

    const sideEl = document.querySelector<HTMLElement>('.side')
    const rootObs =
      typeof ResizeObserver !== 'undefined'
        ? new ResizeObserver(() => {
            engine.resize()
          })
        : null
    rootObs?.observe(document.documentElement)
    if (sideEl && rootObs) rootObs.observe(sideEl)

    const themeObs = new MutationObserver(() => engine.syncTheme())
    themeObs.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] })

    const onMotion = () => engine.handleStateChange()
    mql.addEventListener?.('change', onMotion)

    window.addEventListener('resize', onResize, { passive: true })
    window.addEventListener('scroll', onScroll, { passive: true, capture: true })
    document.addEventListener('visibilitychange', onVis)

    return () => {
      if (scrollRaf != null) cancelAnimationFrame(scrollRaf)
      document.body.classList.remove('playground-open')
      unsub()
      unsubAtlas()
      unsubAnchors()
      rootObs?.disconnect()
      themeObs.disconnect()
      mql.removeEventListener?.('change', onMotion)
      window.removeEventListener('resize', onResize)
      window.removeEventListener('scroll', onScroll, true)
      document.removeEventListener('visibilitychange', onVis)
      engine.destroy()
    }
  }, [])

  const isModal = !!snap.modal
  const isPlayground = !!snap.playground && !isModal
  const isMenuEngaged = !isModal && !isPlayground && snap.menuEngaged
  const activeRole = isModal
    ? 'frame'
    : isPlayground
      ? 'playground'
      : isMenuEngaged
        ? 'menu'
        : snap.base.role

  return (
    <canvas
      ref={ref}
      class={`thread-canvas role-${activeRole} ${isModal ? 'is-modal' : ''} ${isPlayground ? 'is-playground' : ''} ${isMenuEngaged ? 'is-menu-engaged' : ''} ${atlasIntroActive && activeRole === 'atlas' ? 'is-atlas-intro' : ''}`.trim()}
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
