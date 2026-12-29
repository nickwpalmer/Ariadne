export type ThreadPoint = {
  x: number
  y: number
  layer: number
}

export type ThreadRole =
  | 'home'
  | 'frame'
  | 'sidebar'
  | 'spine'
  | 'atlas'
  | 'horizon'
  | 'ambient'
  | 'header'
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
