import type { PlaygroundHudState, ThreadDescriptor } from './types'

export type ThreadModalEntry = {
  id: string
  key: string
  el: HTMLElement
}

export type ThreadModal = {
  key: string
  el: HTMLElement
} | null

export type ThreadPlaygroundTarget = {
  x: number
  y: number
} | null

export type AtlasCamPhase = 'write' | 'pan' | 'done'

export type ThreadSnapshot = {
  base: ThreadDescriptor
  modal: ThreadModal
  playground: ThreadPlaygroundTarget
  menuEngaged: boolean
  paused: boolean
  rev: number
}

/** Deterministic mapping from route base/sub to Ariadne v5.5 Continuous Golden Ribbon roles. */
export function roleForRoute(base: string, sub?: string): ThreadDescriptor {
  if (!base || base === 'home' || base === 'today') return { role: 'home', key: 'home' }
  if (base === 'plan' && sub === 'one') return { role: 'ambient', key: 'amb:one' }
  if (base === 'menu') return { role: 'menu', key: 'menu' }
  if (base === 'tasks' || base === 'inbox') return { role: 'tasks', key: 'tasks:stream' }
  if (base === 'atlas' || (base === 'records' && sub === 'atlas')) {
    return { role: 'atlas', key: 'atlas:root', atlasPath: ['root'] }
  }
  if (base === 'log' || base === 'journal' || base === 'review' || base === 'checkin' || base === 'habits') {
    return { role: 'spine', key: `spine:${base}` }
  }
  if (base === 'plan' || base === 'calendar' || base === 'school' || base === 'goals' || base === 'area') {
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

let modalStack: ThreadModalEntry[] = []
let homePressLevel = 0
let menuFocusY: number | null = null
let tasksTabX: number | null = null
let focusPoint: { x: number | null; y: number | null } = { x: null, y: null }
let loadingCount = 0
let lastHud: PlaygroundHudState = {
  applesEaten: 0,
  maxApples: 4,
  rainbowMode: false,
  idleFlourish: false,
  swallowing: false,
}

let state: ThreadSnapshot = {
  base: { role: 'home', key: 'home' },
  modal: null,
  playground: null,
  menuEngaged: false,
  paused: readInitialPaused(),
  rev: 0,
}

const listeners = new Set<() => void>()

function emit() {
  for (const fn of listeners) fn()
}

function topModal(): ThreadModal {
  const top = modalStack[modalStack.length - 1]
  return top ? { key: top.key, el: top.el } : null
}

function syncModalTop() {
  const next = topModal()
  if (state.modal?.key === next?.key && state.modal?.el === next?.el) return
  state = { ...state, modal: next, rev: state.rev + 1 }
  emit()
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

/** Engage/disengage the living ribbon inside the Desktop/iPad persistent left rail. */
export function setThreadMenuEngaged(engaged: boolean) {
  if (state.menuEngaged === engaged) return
  state = { ...state, menuEngaged: engaged, rev: state.rev + 1 }
  emit()
}

/** Push (or update) a modal on the Thread frame stack so nested modals restore the parent frame on close. */
export function pushThreadModal(entry: ThreadModalEntry) {
  const filtered = modalStack.filter((m) => m.id !== entry.id)
  modalStack = [...filtered, entry]
  syncModalTop()
}

/** Remove a modal from the Thread frame stack by id. */
export function popThreadModal(id: string) {
  const next = modalStack.filter((m) => m.id !== id)
  if (next.length === modalStack.length) return
  modalStack = next
  syncModalTop()
}

/** Backwards-compatible wrapper for single-modal callers. */
export function setThreadModal(modal: ThreadModal) {
  if (!modal) {
    popThreadModal('__legacy__')
    return
  }
  pushThreadModal({ id: '__legacy__', key: modal.key, el: modal.el })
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

export function getThreadHomePress(): number {
  return homePressLevel
}

export function setThreadHomePress(level: number): void {
  const clamped = Math.max(0, Math.min(1, level))
  if (Math.abs(clamped - homePressLevel) < 0.005) return
  homePressLevel = clamped
  for (const fn of homePressListeners) fn(clamped)
}

const homePressListeners = new Set<(level: number) => void>()

export function subscribeThreadHomePress(fn: (level: number) => void): () => void {
  homePressListeners.add(fn)
  return () => {
    homePressListeners.delete(fn)
  }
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

export function setThreadMenuFocusY(y: number | null): void {
  if (menuFocusY === y) return
  menuFocusY = y
  refreshThreadAnchors()
}

export function getThreadMenuFocusY(): number | null {
  return menuFocusY
}

export function setThreadTasksTabX(x: number | null): void {
  if (tasksTabX === x) return
  tasksTabX = x
  refreshThreadAnchors()
}

export function getThreadTasksTabX(): number | null {
  return tasksTabX
}

export function setThreadFocus(pt: { x?: number | null; y?: number | null } | null): void {
  const nx = pt?.x ?? null
  const ny = pt?.y ?? null
  if (focusPoint.x === nx && focusPoint.y === ny) return
  focusPoint = { x: nx, y: ny }
  refreshThreadAnchors()
}

export function getThreadFocus(): { x: number | null; y: number | null } {
  return focusPoint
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

const hudListeners = new Set<(hud: PlaygroundHudState) => void>()

export function getPlaygroundHud(): PlaygroundHudState {
  return lastHud
}

export function emitPlaygroundHud(hud: PlaygroundHudState): void {
  if (
    lastHud.applesEaten === hud.applesEaten &&
    lastHud.maxApples === hud.maxApples &&
    lastHud.rainbowMode === hud.rainbowMode &&
    lastHud.idleFlourish === hud.idleFlourish &&
    lastHud.swallowing === hud.swallowing
  ) {
    return
  }
  lastHud = hud
  for (const fn of hudListeners) fn(hud)
}

export function subscribePlaygroundHud(fn: (hud: PlaygroundHudState) => void): () => void {
  hudListeners.add(fn)
  return () => {
    hudListeners.delete(fn)
  }
}

export type Gesture = 'glow' | 'gather' | 'lift' | 'settle'
type ShimmerListener = (strength: number, gesture: Gesture) => void
const shimmerListeners = new Set<ShimmerListener>()

export function subscribeThreadShimmer(fn: ShimmerListener): () => void {
  shimmerListeners.add(fn)
  return () => {
    shimmerListeners.delete(fn)
  }
}

/** Trigger a simultaneous global satin-champagne shimmer swell across the entire Thread. */
export function emitThreadShimmer(strength = 1, gesture: Gesture = 'glow'): void {
  for (const fn of shimmerListeners) fn(strength, gesture)
}

const loadingListeners = new Set<(loading: boolean) => void>()

export function isThreadLoading(): boolean {
  return loadingCount > 0
}

export function beginThreadLoading(): void {
  const was = loadingCount > 0
  loadingCount++
  if (!was) {
    for (const fn of loadingListeners) fn(true)
  }
}

export function endThreadLoading(completed = true, gesture: Gesture = 'glow'): void {
  if (loadingCount <= 0) return
  loadingCount--
  if (loadingCount === 0) {
    for (const fn of loadingListeners) fn(false)
    if (completed) emitThreadShimmer(gesture === 'gather' ? 0.62 : 1, gesture)
  }
}

export function subscribeThreadLoading(fn: (loading: boolean) => void): () => void {
  loadingListeners.add(fn)
  return () => {
    loadingListeners.delete(fn)
  }
}

const atlasIntroListeners = new Set<() => void>()

export function requestAtlasIntro(): void {
  for (const fn of atlasIntroListeners) fn()
}

export function subscribeAtlasIntro(fn: () => void): () => void {
  atlasIntroListeners.add(fn)
  return () => {
    atlasIntroListeners.delete(fn)
  }
}

const atlasCameraListeners = new Set<(camX: number, camY: number, phase: AtlasCamPhase) => void>()

export function emitAtlasCamera(camX: number, camY: number, phase: AtlasCamPhase): void {
  for (const fn of atlasCameraListeners) fn(camX, camY, phase)
}

export function subscribeAtlasCamera(fn: (camX: number, camY: number, phase: AtlasCamPhase) => void): () => void {
  atlasCameraListeners.add(fn)
  return () => {
    atlasCameraListeners.delete(fn)
  }
}
