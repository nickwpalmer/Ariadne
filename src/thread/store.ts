import type { ThreadDescriptor } from './types'

export type ThreadModal = {
  key: string
  el: HTMLElement
} | null

export type ThreadSnapshot = {
  base: ThreadDescriptor
  modal: ThreadModal
  paused: boolean
  rev: number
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
