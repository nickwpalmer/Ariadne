export type ThreadPoint = {
  x: number
  y: number
  layer: number
}

export type ThreadRole =
  | 'home'
  | 'menu'
  | 'frame'
  | 'tasks'
  | 'spine'
  | 'horizon'
  | 'atlas'
  | 'header'
  | 'ambient'
  | 'playground'
  | 'hidden'

export type ThreadDescriptor = {
  role: ThreadRole
  key: string
  atlasPath?: string[]
  modalEl?: HTMLElement | null
}

export type PoseResult = {
  pts: ThreadPoint[]
  len: number
  width: number
  key: string
  role: ThreadRole
  atlasPath?: string[]
}

export type PlaygroundHudState = {
  applesEaten: number
  maxApples: number
  rainbowMode: boolean
  idleFlourish: boolean
  swallowing: boolean
}
