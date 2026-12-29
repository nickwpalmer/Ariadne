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

function getAppRect(W: number, H: number, isMobile: boolean, sideW: number) {
  if (typeof document !== 'undefined') {
    const el = document.querySelector<HTMLElement>('.app')
    if (el) {
      const r = el.getBoundingClientRect()
      if (r.width > 120) return { left: r.left, right: r.right, top: r.top, width: r.width }
    }
  }
  const left = isMobile ? 16 : sideW + Math.max(36, (W - sideW - 1120) * 0.5)
  const width = isMobile ? W - 32 : Math.min(1120, W - sideW - 72)
  return { left, right: left + width, top: 0, width }
}

/** Stationary centered calligraphic "A" anchored to #ariadne-home-a-slot inside the 100dvh Home dashboard. */
export function makeHomeAPose(W: number, H: number, isMobile: boolean, sideW: number): PoseResult {
  const slot = typeof document !== 'undefined' ? document.getElementById('ariadne-home-a-slot') : null
  let cx = isMobile ? W * 0.5 : sideW + (W - sideW) * 0.5
  let cy = H * 0.42
  let s = isMobile ? 0.96 : 1.12

  if (slot) {
    const r = slot.getBoundingClientRect()
    if (r.width > 40 && r.height > 40) {
      cx = r.left + r.width * 0.5
      cy = r.top + r.height * 0.5
      s = isMobile
        ? Math.max(0.52, Math.min(r.width / 210, r.height / 165, 1.24))
        : Math.max(0.72, Math.min(r.width / 220, r.height / 172, 1.56))
    }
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

  const width = Math.round((isMobile ? 25 : 24) * Math.max(0.84, Math.min(1.24, s)))

  return {
    ...resample(sampleChain(segs, 30), RESAMPLE_COUNT),
    width,
    key: `home:${isMobile ? 'm' : 'd'}`,
    role: 'home',
  }
}

/** Tasks sidebar vertical band on desktop, or horizontal wave behind sub-pills on mobile. */
export function makeSidebarPose(W: number, H: number, isMobile: boolean, sideW: number): PoseResult {
  if (isMobile) {
    const bar = typeof document !== 'undefined' ? document.getElementById('ariadne-tasks-bar') : null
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
      role: 'sidebar',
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
    role: 'sidebar',
  }
}

/** Vertical chronological/reflective calligraphic S-spine for DailyLog, Journal, Review, and Check-In. */
export function makeSpinePose(W: number, H: number, isMobile: boolean, sideW: number, roomKey = 'journal'): PoseResult {
  const app = getAppRect(W, H, isMobile, sideW)
  const baseKey = roomKey.replace(/^spine:/, '')
  const sway = baseKey === 'journal' ? 14 : baseKey === 'review' ? -12 : baseKey === 'checkin' ? 18 : 10
  const xBase = isMobile ? 16 : Math.max(sideW + 22, app.left + 8)
  const y0 = isMobile ? 64 : 74
  const y1 = Math.max(y0 + 220, H - (isMobile ? 94 : 42))
  const span = y1 - y0

  const segs: Seg[] = [
    [
      { x: xBase - sway * 0.35, y: y0, l: 0 },
      { x: xBase + sway, y: y0 + span * 0.18, l: 0 },
      { x: xBase - sway * 0.8, y: y0 + span * 0.36, l: 0 },
      { x: xBase + sway * 0.15, y: y0 + span * 0.52, l: 0 },
    ],
    [
      { x: xBase + sway * 0.15, y: y0 + span * 0.52, l: 0 },
      { x: xBase + sway * 1.1, y: y0 + span * 0.68, l: 0 },
      { x: xBase - sway * 0.9, y: y0 + span * 0.86, l: 0 },
      { x: xBase + sway * 0.25, y: y1, l: 0 },
    ],
  ]

  return {
    ...resample(sampleChain(segs, 36), RESAMPLE_COUNT),
    width: isMobile ? 20 : 28,
    key: `spine:${baseKey}:${isMobile ? 'm' : 'd'}`,
    role: 'spine',
  }
}

/** Sweeping upper-mid horizon arc for Calendar, Education, Goals, and Area. */
export function makeHorizonPose(W: number, H: number, isMobile: boolean, sideW: number, roomKey = 'calendar'): PoseResult {
  const baseKey = roomKey.replace(/^hor:/, '')
  let yAnchor = isMobile ? 118 : 132
  if (typeof document !== 'undefined') {
    const title = document.querySelector<HTMLElement>('.page-title')
    if (title) {
      const r = title.getBoundingClientRect()
      if (r.height > 16) yAnchor = Math.min(H * 0.35, r.bottom + (isMobile ? 24 : 38))
    }
  }
  const left = isMobile ? -18 : Math.max(0, sideW - 10)
  const right = W + 18
  const span = right - left
  const apexFrac = baseKey === 'goals' ? 0.6 : baseKey === 'school' ? 0.52 : baseKey === 'area' ? 0.46 : 0.42
  const arch = isMobile ? 14 : 20
  const dip = isMobile ? 8 : 12
  const ax = left + span * apexFrac

  const segs: Seg[] = [
    [
      { x: left, y: yAnchor + dip, l: 0 },
      { x: left + span * (apexFrac * 0.48), y: yAnchor - arch * 0.85, l: 0 },
      { x: ax - span * 0.14, y: yAnchor - arch, l: 0 },
      { x: ax, y: yAnchor - arch * 0.68, l: 0 },
    ],
    [
      { x: ax, y: yAnchor - arch * 0.68, l: 0 },
      { x: ax + span * 0.16, y: yAnchor - arch * 0.35, l: 0 },
      { x: right - span * 0.18, y: yAnchor + dip * 0.8, l: 0 },
      { x: right, y: yAnchor - dip * 0.45, l: 0 },
    ],
  ]

  return {
    ...resample(sampleChain(segs, 36), RESAMPLE_COUNT),
    width: isMobile ? 30 : 36,
    key: `hor:${baseKey}:${isMobile ? 'm' : 'd'}`,
    role: 'horizon',
  }
}

/** Open-loop calligraphic spiral / flourish for Reading, People, Notes, More, and Help. */
export function makeAmbientPose(W: number, H: number, isMobile: boolean, sideW: number, roomKey = 'more'): PoseResult {
  const baseKey = roomKey.replace(/^amb:/, '')
  const app = getAppRect(W, H, isMobile, sideW)
  const rBase = isMobile ? 56 : 96
  const maxCx = W - rBase - 16
  const minCx = isMobile ? W * 0.56 : sideW + rBase + 140
  const cx = Math.max(minCx, Math.min(maxCx, app.right - (isMobile ? 58 : 118)))
  const cy = Math.max(rBase + 22, Math.min(H - rBase - (isMobile ? 96 : 48), isMobile ? 168 : 184))

  const flip = baseKey === 'people' || baseKey === 'help' ? -1 : 1
  const rot = baseKey === 'notes' ? 0.38 : baseKey === 'reading' ? -0.22 : baseKey === 'more' ? 0.14 : 0
  const cos = Math.cos(rot)
  const sin = Math.sin(rot)
  const pt = (dx: number, dy: number, l: number): CtrlPt => {
    const rx = dx * rBase * flip
    const ry = dy * rBase
    return {
      x: cx + rx * cos - ry * sin,
      y: cy + rx * sin + ry * cos,
      l,
    }
  }

  const segs: Seg[] = [
    [pt(-0.88, -0.34, 0), pt(-0.34, -1.04, 0), pt(0.84, -0.92, 0), pt(0.86, 0.08, 0)],
    [pt(0.86, 0.08, 0), pt(0.88, 0.94, 0.25), pt(-0.24, 1.02, 0.65), pt(-0.48, 0.22, 1)],
    [pt(-0.48, 0.22, 1), pt(-0.62, -0.26, 1), pt(-0.08, -0.58, 1), pt(0.46, -0.18, 1)],
  ]

  return {
    ...resample(sampleChain(segs, 32), RESAMPLE_COUNT),
    width: isMobile ? 20 : 24,
    key: `amb:${baseKey}:${isMobile ? 'm' : 'd'}`,
    role: 'ambient',
  }
}

/** Integrated horizontal calligraphic header wave anchored behind title + primary CTA (Health, Records, Settings). */
export function makeHeaderPose(W: number, H: number, isMobile: boolean, sideW: number, keySuffix = 'default'): PoseResult {
  const hdr = typeof document !== 'undefined' ? document.querySelector<HTMLElement>('[data-thread-header]') : null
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
  const cleanKey = keySuffix.replace(/^hdr:/, '')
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
    key: `hdr:${cleanKey}:${isMobile ? 'm' : 'd'}`,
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
  if (typeof document !== 'undefined') {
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
      const col = typeof document !== 'undefined' ? document.querySelector<HTMLElement>('.atlas-col') : null
      const scroller = typeof document !== 'undefined' && !col ? document.querySelector<HTMLElement>('.atlas-columns-scroll') : null
      const view = typeof document !== 'undefined' && !col && !scroller ? document.querySelector<HTMLElement>('.atlas-v5') : null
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

/**
 * Calligraphic rounded-rectangle border frame around Quick Hub & flourish modals.
 * Uses offsetWidth/offsetHeight centered on the stage so CSS entrance scale never shrinks the border.
 */
export function makeFramePose(
  W: number,
  H: number,
  isMobile: boolean,
  sideW: number,
  modalEl: HTMLElement | null | undefined,
  modalKey: string,
): PoseResult {
  const width = isMobile ? 14 : 16
  const pad = 2
  const edge = Math.ceil(width * 0.5 + 3)

  let cw = Math.min(W - 48, 480)
  let ch = Math.min(H - 120, 420)
  let cx = isMobile ? W * 0.5 : sideW + (W - sideW) * 0.5
  let cy = H * 0.5

  const isCenteredSheet = !!modalEl?.classList?.contains?.('thread-flourish')
  if (isCenteredSheet && modalEl && modalEl.offsetWidth > 80 && modalEl.offsetHeight > 80) {
    // Use final CSS layout center rather than mid-keyframe transform rect so the frame never snaps on open.
    cw = modalEl.offsetWidth
    ch = modalEl.offsetHeight
    cx = isMobile ? W * 0.5 : sideW + (W - sideW) * 0.5
    cy = H * 0.5
  } else if (modalEl && modalEl.offsetWidth > 80 && modalEl.offsetHeight > 80) {
    cw = modalEl.offsetWidth
    ch = modalEl.offsetHeight
    const r = modalEl.getBoundingClientRect()
    if (r.width > 40 && r.height > 40) {
      cx = r.left + r.width * 0.5
      cy = r.top + r.height * 0.5
    }
  } else if (modalEl) {
    const r = modalEl.getBoundingClientRect()
    if (r.width > 80 && r.height > 80) {
      cw = r.width
      ch = r.height
      cx = r.left + r.width * 0.5
      cy = r.top + r.height * 0.5
    }
  }

  const left = Math.max(edge, cx - cw * 0.5 - pad)
  const right = Math.min(W - edge, cx + cw * 0.5 + pad)
  const top = Math.max(edge, cy - ch * 0.5 - pad)
  const bottom = Math.min(H - edge, cy + ch * 0.5 + pad)
  const bw = Math.max(120, right - left)
  const bh = Math.max(100, bottom - top)
  const cr = Math.min(30, bw * 0.14, bh * 0.14)
  const k = cr * 0.5523
  const knot = isMobile ? 14 : 20

  // Continuous clockwise perimeter starting slightly before top-left corner and ending with a subtle over-crossing lap.
  const segs: Seg[] = [
    // Top edge into top-right corner
    [
      { x: left + cr, y: top, l: 0 },
      { x: left + bw * 0.35, y: top - 2, l: 0 },
      { x: right - bw * 0.35, y: top + 2, l: 0 },
      { x: right - cr, y: top, l: 0 },
    ],
    // Top-right corner
    [
      { x: right - cr, y: top, l: 0 },
      { x: right - cr + k, y: top, l: 0 },
      { x: right, y: top + cr - k, l: 0 },
      { x: right, y: top + cr, l: 0 },
    ],
    // Right edge
    [
      { x: right, y: top + cr, l: 0 },
      { x: right + 2, y: top + bh * 0.38, l: 0 },
      { x: right - 2, y: bottom - bh * 0.38, l: 0 },
      { x: right, y: bottom - cr, l: 0 },
    ],
    // Bottom-right corner
    [
      { x: right, y: bottom - cr, l: 0 },
      { x: right, y: bottom - cr + k, l: 0 },
      { x: right - cr + k, y: bottom, l: 0 },
      { x: right - cr, y: bottom, l: 0 },
    ],
    // Bottom edge
    [
      { x: right - cr, y: bottom, l: 0 },
      { x: right - bw * 0.35, y: bottom + 2, l: 0 },
      { x: left + bw * 0.35, y: bottom - 2, l: 0 },
      { x: left + cr, y: bottom, l: 0 },
    ],
    // Bottom-left corner
    [
      { x: left + cr, y: bottom, l: 0 },
      { x: left + cr - k, y: bottom, l: 0 },
      { x: left, y: bottom - cr + k, l: 0 },
      { x: left, y: bottom - cr, l: 0 },
    ],
    // Left edge (transitions to layer 1 near top-left so over/under knot renders cleanly)
    [
      { x: left, y: bottom - cr, l: 0 },
      { x: left - 2, y: bottom - bh * 0.38, l: 0.1 },
      { x: left + 2, y: top + bh * 0.38, l: 0.65 },
      { x: left, y: top + cr, l: 1 },
    ],
    // Top-left corner lap + subtle calligraphic flick across start
    [
      { x: left, y: top + cr, l: 1 },
      { x: left, y: top + cr - k, l: 1 },
      { x: left + cr - k, y: top, l: 1 },
      { x: Math.min(right - cr, left + cr + knot), y: top - 1, l: 1 },
    ],
  ]

  return {
    ...resample(sampleChain(segs, 18), RESAMPLE_COUNT),
    width,
    key: `frame:${modalKey}:${isMobile ? 'm' : 'd'}`,
    role: 'frame',
  }
}

/** Backwards-compatible alias kept for any external callers referencing the old modal flourish name. */
export const makeModalFlourishPose = makeFramePose
