import type { PoseResult, ThreadPoint } from './types'

type CtrlPt = { x: number; y: number; l?: number }
type Seg = [CtrlPt, CtrlPt, CtrlPt, CtrlPt]

export type ArcTable = {
  pts: ThreadPoint[]
  cum: number[]
  total: number
}

export const RESAMPLE_COUNT = 112

export function cubic2(p0: CtrlPt, p1: CtrlPt, p2: CtrlPt, p3: CtrlPt, t: number): ThreadPoint {
  const mt = 1 - t
  const a = mt * mt * mt
  const b = 3 * mt * mt * t
  const c = 3 * mt * t * t
  const d = t * t * t
  return {
    x: a * p0.x + b * p1.x + c * p2.x + d * p3.x,
    y: a * p0.y + b * p1.y + c * p2.y + d * p3.y,
    layer: a * (p0.l || 0) + b * (p1.l || 0) + c * (p2.l || 0) + d * (p3.l || 0),
  }
}

export function sampleChain(segs: Seg[], perSeg = 30): ThreadPoint[] {
  const raw: ThreadPoint[] = []
  for (let s = 0; s < segs.length; s++) {
    const seg = segs[s]!
    const start = s === 0 ? 0 : 1
    for (let i = start; i <= perSeg; i++) {
      raw.push(cubic2(seg[0], seg[1], seg[2], seg[3], i / perSeg))
    }
  }
  return raw
}

export function buildArc(raw: ThreadPoint[]): ArcTable {
  const cum = [0]
  for (let i = 1; i < raw.length; i++) {
    cum.push(cum[i - 1]! + Math.hypot(raw[i]!.x - raw[i - 1]!.x, raw[i]!.y - raw[i - 1]!.y))
  }
  return { pts: raw, cum, total: cum[cum.length - 1] || 1 }
}

export function sampleArc(tbl: ArcTable, dist: number): ThreadPoint {
  const { pts, cum, total } = tbl
  const d = Math.max(0, Math.min(total, dist))
  let lo = 0
  let hi = cum.length - 1
  while (lo < hi - 1) {
    const m = (lo + hi) >> 1
    if (cum[m]! <= d) lo = m
    else hi = m
  }
  const f = (d - cum[lo]!) / ((cum[hi]! - cum[lo]!) || 1)
  const a = pts[lo]!
  const b = pts[hi]!
  return {
    x: a.x + (b.x - a.x) * f,
    y: a.y + (b.y - a.y) * f,
    layer: a.layer + (b.layer - a.layer) * f,
  }
}

export function resample(raw: ThreadPoint[], count = RESAMPLE_COUNT): { pts: ThreadPoint[]; len: number } {
  const tbl = buildArc(raw)
  const out: ThreadPoint[] = []
  for (let i = 0; i < count; i++) {
    out.push(sampleArc(tbl, (i / (count - 1)) * tbl.total))
  }
  return { pts: out, len: tbl.total }
}

/** Calm, smooth calligraphic travel ease (no bounce, no sudden ramp). */
export function smoothEase(x: number): number {
  const t = Math.max(0, Math.min(1, x))
  const s = 0.5 - 0.5 * Math.cos(Math.PI * t)
  return s * 0.78 + t * 0.22
}

/** Centered calligraphic "A" anchored to #ariadne-home-a-slot so it scrolls naturally on iPhone. */
export function makeHomeAPose(W: number, H: number, isMobile: boolean, sideW: number): PoseResult {
  const slot = document.getElementById('ariadne-home-a-slot')
  let cx = isMobile ? W * 0.5 : sideW + (W - sideW) * 0.5
  let cy = isMobile ? 220 : 210
  let s = isMobile ? 0.92 : 0.86

  if (slot) {
    const r = slot.getBoundingClientRect()
    if (r.width > 40 && r.height > 40) {
      cx = r.left + r.width * 0.5
      cy = r.top + r.height * 0.5
      s = Math.max(0.68, Math.min(r.width / 220, r.height / 168, isMobile ? 0.96 : 0.92))
    }
  } else {
    void H
  }

  const segs: Seg[] = [
    [
      { x: cx - 80 * s, y: cy + 54 * s, l: 0 },
      { x: cx - 48 * s, y: cy + 58 * s, l: 0 },
      { x: cx - 30 * s, y: cy - 6 * s, l: 0 },
      { x: cx - 3 * s, y: cy - 62 * s, l: 0 },
    ],
    [
      { x: cx - 3 * s, y: cy - 62 * s, l: 0 },
      { x: cx + 7 * s, y: cy - 66 * s, l: 0 },
      { x: cx + 22 * s, y: cy - 2 * s, l: 0 },
      { x: cx + 48 * s, y: cy + 54 * s, l: 0 },
    ],
    [
      { x: cx + 48 * s, y: cy + 54 * s, l: 0 },
      { x: cx + 78 * s, y: cy + 58 * s, l: 0.5 },
      { x: cx + 82 * s, y: cy - 10 * s, l: 1 },
      { x: cx + 46 * s, y: cy - 4 * s, l: 1 },
    ],
    [
      { x: cx + 46 * s, y: cy - 4 * s, l: 1 },
      { x: cx + 8 * s, y: cy + 12 * s, l: 1 },
      { x: cx - 36 * s, y: cy - 14 * s, l: 1 },
      { x: cx - 72 * s, y: cy + 12 * s, l: 1 },
    ],
  ]

  return {
    ...resample(sampleChain(segs, 30), RESAMPLE_COUNT),
    width: isMobile ? 25 : 24,
    key: `home:${isMobile ? 'm' : 'd'}`,
    role: 'home',
  }
}

/** Tasks sidebar vertical band on desktop, or horizontal wave behind sub-pills on mobile. */
export function makeSidebarPose(W: number, H: number, isMobile: boolean, sideW: number): PoseResult {
  if (isMobile) {
    const bar = document.getElementById('ariadne-tasks-bar')
    let y = 132
    if (bar) {
      const r = bar.getBoundingClientRect()
      if (r.height > 12) y = r.top + r.height * 0.5
    }
    const segs: Seg[] = [
      [
        { x: -16, y: y + 10, l: 0 },
        { x: W * 0.34, y: y - 14, l: 0 },
        { x: W * 0.68, y: y + 14, l: 0 },
        { x: W + 16, y: y - 8, l: 0 },
      ],
    ]
    return {
      ...resample(sampleChain(segs, 44), RESAMPLE_COUNT),
      width: 56,
      key: 'side:tasks:m',
      role: 'tasks',
    }
  }

  const effectiveSide = Math.max(88, sideW || 248)
  const cx = effectiveSide * 0.5
  const segs: Seg[] = [
    [
      { x: cx - 18, y: -32, l: 0 },
      { x: cx + 32, y: H * 0.28, l: 0 },
      { x: cx - 28, y: H * 0.66, l: 0 },
      { x: cx + 16, y: H + 32, l: 0 },
    ],
  ]
  return {
    ...resample(sampleChain(segs, 48), RESAMPLE_COUNT),
    width: Math.min(170, Math.max(84, effectiveSide * 0.68)),
    key: 'side:tasks:d',
    role: 'tasks',
  }
}

/** Integrated horizontal calligraphic header wave anchored behind title + primary CTA. */
export function makeHeaderPose(W: number, H: number, isMobile: boolean, sideW: number, keySuffix = 'default'): PoseResult {
  const hdr = document.querySelector<HTMLElement>('[data-thread-header]')
  let y = isMobile ? 56 : 62
  if (hdr) {
    const r = hdr.getBoundingClientRect()
    if (r.height > 16) y = r.top + r.height * 0.5
  } else {
    void H
  }
  const left = isMobile ? -14 : Math.max(0, sideW)
  const right = W + 14
  const span = right - left
  const segs: Seg[] = [
    [
      { x: left, y: y + 9, l: 0 },
      { x: left + span * 0.33, y: y - 11, l: 0 },
      { x: left + span * 0.67, y: y + 11, l: 0 },
      { x: right, y: y - 7, l: 0 },
    ],
  ]
  return {
    ...resample(sampleChain(segs, 44), RESAMPLE_COUNT),
    width: isMobile ? 62 : 72,
    key: `hdr:${keySuffix}:${isMobile ? 'm' : 'd'}`,
    role: 'header',
  }
}

/** Atlas progressive mind-map path routed between visible [data-atlas-node] centers. */
export function makeAtlasPathPose(
  W: number,
  H: number,
  isMobile: boolean,
  sideW: number,
  atlasPath: string[] = [],
): PoseResult {
  const anchors: { x: number; y: number }[] = []
  for (const id of atlasPath) {
    const safeId = typeof CSS !== 'undefined' && CSS.escape ? CSS.escape(id) : id.replace(/"/g, '')
    const el = document.querySelector<HTMLElement>(`[data-atlas-node="${safeId}"]`)
    if (el) {
      const er = el.getBoundingClientRect()
      if (er.width > 10 && er.height > 10) {
        anchors.push({ x: er.left + er.width * 0.5, y: er.top + er.height * 0.5 })
      }
    }
  }
  const width = isMobile ? 20 : 24
  const key = `atlas:${atlasPath.join('>')}:${isMobile ? 'm' : 'd'}`

  if (anchors.length < 2) {
    const span = isMobile ? 116 : 148
    let x0: number
    let x1: number
    let y: number

    if (anchors.length === 1) {
      const a = anchors[0]!
      x0 = Math.max(isMobile ? 14 : sideW + 14, a.x - 20)
      x1 = Math.min(W - 14, x0 + span)
      y = a.y
    } else {
      const col = document.querySelector<HTMLElement>('.atlas-col')
      const scroller = !col ? document.querySelector<HTMLElement>('.atlas-columns-scroll') : null
      const view = !col && !scroller ? document.querySelector<HTMLElement>('.atlas-v5') : null
      const colRect = col?.getBoundingClientRect()
      const scrollRect = scroller?.getBoundingClientRect()
      const viewRect = view?.getBoundingClientRect()

      if (colRect && colRect.width > 40 && colRect.height > 20) {
        x0 = colRect.left + 20
        x1 = Math.min(W - 14, Math.max(colRect.right - 16, x0 + span))
        y = colRect.top + Math.min(colRect.height * 0.35, 88)
      } else if (scrollRect && scrollRect.width > 40) {
        x0 = scrollRect.left + 20
        x1 = Math.min(W - 14, x0 + span)
        y = scrollRect.top + 78
      } else if (viewRect && viewRect.width > 40) {
        x0 = viewRect.left + 20
        x1 = Math.min(W - 14, x0 + span)
        y = viewRect.top + (isMobile ? 172 : 188)
      } else {
        x0 = isMobile ? 24 : Math.max(24, sideW + 36)
        x1 = Math.min(W - 14, x0 + span)
        y = isMobile ? 200 : 212
      }
      y = Math.max(110, Math.min(H - 80, y))
    }

    const dx = Math.max(48, x1 - x0)
    const stemSegs: Seg[] = [
      [
        { x: x0, y, l: 0 },
        { x: x0 + dx * 0.35, y: y + 9, l: 0 },
        { x: x0 + dx * 0.68, y: y - 9, l: 0 },
        { x: x0 + dx, y, l: 0 },
      ],
    ]
    return {
      ...resample(sampleChain(stemSegs, 26), RESAMPLE_COUNT),
      width,
      key,
      role: 'atlas',
      atlasPath: [...atlasPath],
    }
  }

  const segs: Seg[] = []
  for (let i = 0; i < anchors.length - 1; i++) {
    const a = anchors[i]!
    const b = anchors[i + 1]!
    const dx = b.x - a.x
    segs.push([
      { x: a.x, y: a.y, l: 0 },
      { x: a.x + dx * 0.5, y: a.y + (i % 2 ? -12 : 12), l: 0 },
      { x: a.x + dx * 0.5, y: b.y + (i % 2 ? 12 : -12), l: 0 },
      { x: b.x, y: b.y, l: 0 },
    ])
  }
  return {
    ...resample(sampleChain(segs, 26), RESAMPLE_COUNT),
    width,
    key,
    role: 'atlas',
    atlasPath: [...atlasPath],
  }
}

/** Bounded asymmetric S-flourish strictly inside viewport edges around an open dialog card. */
export function makeModalFlourishPose(
  W: number,
  H: number,
  isMobile: boolean,
  modalEl: HTMLElement | null | undefined,
  modalKey: string,
): PoseResult {
  const r = modalEl?.getBoundingClientRect()
  const valid = r && r.width > 80 && r.height > 80
  const cw = valid ? r.width : Math.min(W - 48, 420)
  const ch = valid ? r.height : 280
  const cx = valid ? r.left + cw * 0.5 : W * 0.5
  const cy = valid ? r.top + ch * 0.5 : H * 0.5

  const padX = isMobile ? 22 : 44
  const padY = 34
  const maxRx = Math.max(80, Math.min(cx - padX, W - cx - padX))
  const maxRy = Math.max(80, Math.min(cy - padY, H - cy - padY))
  const rx = Math.min(cw * 0.5 + (isMobile ? 16 : 62), maxRx)
  const ry = Math.min(ch * 0.5 + (isMobile ? 42 : 52), maxRy)

  const segs: Seg[] = [
    [
      { x: cx - rx * 0.92, y: cy - ry * 0.58, l: 0 },
      { x: cx - rx * 0.36, y: cy - ry * 1.1, l: 0 },
      { x: cx + rx * 0.56, y: cy - ry * 1.04, l: 0 },
      { x: cx + rx * 0.92, y: cy - ry * 0.28, l: 0 },
    ],
    [
      { x: cx + rx * 0.92, y: cy - ry * 0.28, l: 0 },
      { x: cx + rx * 0.42, y: cy + ry * 0.26, l: 0.4 },
      { x: cx - rx * 0.52, y: cy - ry * 0.14, l: 0.7 },
      { x: cx - rx * 0.92, y: cy + ry * 0.4, l: 1 },
    ],
    [
      { x: cx - rx * 0.92, y: cy + ry * 0.4, l: 1 },
      { x: cx - rx * 0.36, y: cy + ry * 1.08, l: 1 },
      { x: cx + rx * 0.42, y: cy + ry * 1.04, l: 1 },
      { x: cx + rx * 0.92, y: cy + ry * 0.58, l: 1 },
    ],
  ]

  return {
    ...resample(sampleChain(segs, 30), RESAMPLE_COUNT),
    width: isMobile ? 28 : 38,
    key: `modal:${modalKey}:${isMobile ? 'm' : 'd'}`,
    role: 'modal',
  }
}
