import type { ThreadDescriptor } from './types'

export type ThreadModal = {
  key: string
  el: HTMLElement
} | null

export type ThreadPlaygroundTarget = {
  x: number
  y: number
} | null

export type ThreadSnapshot = {
  base: ThreadDescriptor
  modal: ThreadModal
  playground: ThreadPlaygroundTarget
  paused: boolean
  rev: number
}

/** Deterministic mapping from route base/sub to Ariadne v5.2 Thread spatial pose. */
export function roleForRoute(base: string, sub?: string): ThreadDescriptor {
  if (!base || base === 'home' || base === 'today') return { role: 'home', key: 'home' }
  if (base === 'tasks' || base === 'inbox') return { role: 'sidebar', key: 'tasks' }
  if (base === 'atlas' || (base === 'records' && sub === 'atlas')) {
    return { role: 'atlas', key: 'atlas:root', atlasPath: ['root'] }
  }
  if (base === 'log' || base === 'journal' || base === 'review' || base === 'checkin' || base === 'habits') {
    return { role: 'spine', key: `spine:${base}` }
  }
  if (base === 'calendar' || base === 'school' || base === 'goals' || base === 'area') {
    return { role: 'horizon', key: `hor:${base}` }
  }
  if (base === 'reading' || base === 'people' || base === 'notes' || base === 'more' || base === 'help') {
    return { role: 'ambient', key: `amb:${base}` }
  }
  return { role: 'header', key: `hdr:${base}` }
}

function readInitialPaused(): boolean {
  try {
    return localStorage.getItem('life-pause-motion') === '1'
  } catch {
    return false
  }
}

let state: ThreadSnapshot = {
  base: { role: 'home', key: 'home' },
  modal: null,
  playground: null,
  paused: readInitialPaused(),
  rev: 0,
}

const listeners = new Set<() => void>()

function emit() {
  for (const fn of listeners) fn()
}

export function getThreadSnapshot(): ThreadSnapshot {
  return state
}

export function subscribeThread(fn: () => void): () => void {
  listeners.add(fn)
  return () => {
    listeners.delete(fn)
  }
}

export function setThreadBase(desc: ThreadDescriptor) {
  const prev = state.base
  const sameAtlas =
    prev.atlasPath?.length === desc.atlasPath?.length &&
    (prev.atlasPath ?? []).every((v, i) => v === desc.atlasPath?.[i])
  if (prev.role === desc.role && prev.key === desc.key && sameAtlas) return
  state = { ...state, base: desc, rev: state.rev + 1 }
  emit()
}

export function setThreadModal(modal: ThreadModal) {
  if (state.modal?.key === modal?.key && state.modal?.el === modal?.el) return
  state = { ...state, modal, rev: state.rev + 1 }
  emit()
}

export function setThreadPlayground(playground: ThreadPlaygroundTarget) {
  const wasActive = !!state.playground
  const isActive = !!playground
  state = { ...state, playground, rev: isActive !== wasActive ? state.rev + 1 : state.rev }
  if (isActive !== wasActive) emit()
  else {
    for (const fn of playgroundListeners) fn(playground)
  }
}

export function setThreadPaused(paused: boolean) {
  if (state.paused === paused) return
  state = { ...state, paused, rev: state.rev + 1 }
  try {
    localStorage.setItem('life-pause-motion', paused ? '1' : '0')
  } catch {
    /* private mode */
  }
  emit()
}

export function bumpThreadLayout() {
  state = { ...state, rev: state.rev + 1 }
  emit()
}

const anchorListeners = new Set<() => void>()

export function subscribeThreadAnchors(fn: () => void): () => void {
  anchorListeners.add(fn)
  return () => {
    anchorListeners.delete(fn)
  }
}

export function refreshThreadAnchors(): void {
  for (const fn of anchorListeners) fn()
}

const playgroundListeners = new Set<(target: ThreadPlaygroundTarget) => void>()

export function subscribePlaygroundTarget(fn: (target: ThreadPlaygroundTarget) => void): () => void {
  playgroundListeners.add(fn)
  return () => {
    playgroundListeners.delete(fn)
  }
}

const tapListeners = new Set<(x: number, y: number) => void>()

export function subscribePlaygroundTap(fn: (x: number, y: number) => void): () => void {
  tapListeners.add(fn)
  return () => {
    tapListeners.delete(fn)
  }
}

export function emitPlaygroundTap(x: number, y: number): void {
  for (const fn of tapListeners) fn(x, y)
}

const shimmerListeners = new Set<(strength: number) => void>()

export function subscribeThreadShimmer(fn: (strength: number) => void): () => void {
  shimmerListeners.add(fn)
  return () => {
    shimmerListeners.delete(fn)
  }
}

/** Trigger a gentle satin-champagne shimmer along the Thread (completions & milestones). */
export function emitThreadShimmer(strength = 1): void {
  for (const fn of shimmerListeners) fn(strength)
}

