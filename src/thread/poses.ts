import {
  RESAMPLE_COUNT,
  buildArc,
  cubic2,
  resample,
  sampleArc,
  sampleChain,
  smoothEase,
  viewportWidthScale,
  type ArcTable,
  type CtrlPt,
  type Seg,
} from './math'
import type { PoseResult, ThreadPoint } from './types'

export { RESAMPLE_COUNT, buildArc, cubic2, resample, sampleArc, sampleChain, smoothEase, type ArcTable }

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

/**
 * Refined Soft Crest Signature "A" (v9 Sign-Off):
 * - G1-smooth collinear tangents across the top crest and lower-right teardrop loop into the crossbar.
 * - Zero pinching or thickness jumps; clean layer ramp (0 -> 1) for crossing contact shading.
 * - When `forMenuTail` is true, reverses direction to start at the left crossbar tip and end
 *   flowing downward out of the lower-left leg into Menu View's vertical rail.
 */
export function generateSoftCrestRaw(cx: number, cy: number, s: number, forMenuTail = false): ThreadPoint[] {
  const P = (x: number, y: number, l = 0): CtrlPt => ({ x: cx + x * s, y: cy + y * s, l })

  const segs: Seg[] = [
    // Leftward entry hook -> rising left leg (G1 continuous into upstroke)
    [P(-0.90, 0.60, 0), P(-0.82, 0.88, 0), P(-0.60, 0.84, 0), P(-0.49, 0.44, 0)],
    // Rising left leg -> refined rounded Soft Crest apex
    [P(-0.49, 0.44, 0), P(-0.39, 0.08, 0), P(-0.18, -0.82, 0), P(0.06, -0.84, 0)],
    // Apex -> descending right leg
    [P(0.06, -0.84, 0), P(0.28, -0.86, 0), P(0.34, 0.06, 0), P(0.44, 0.56, 0)],
    // Lower-right teardrop loop bottom (collinear tangent from right leg)
    [P(0.44, 0.56, 0), P(0.49, 0.805, 0.18), P(0.76, 0.82, 0.58), P(0.81, 0.52, 0.88)],
    // Outer right cheek curving gracefully into crossbar (collinear tangent from loop bottom)
    [P(0.81, 0.52, 0.88), P(0.84, 0.34, 0.96), P(0.72, 0.10, 1), P(0.46, 0.13, 1)],
    // Sweeping horizontal crossbar across both legs (layer 1 over layer 0)
    [P(0.46, 0.13, 1), P(0.14, 0.17, 1), P(-0.28, 0.14, 1), P(-0.82, 0.18, 1)],
  ]

  if (!forMenuTail) {
    return sampleChain(segs, 26)
  }

  // Menu variant: trace crossbar -> loop -> right leg -> apex -> left leg flowing downward cleanly
  const menuSegs: Seg[] = [
    [P(-0.82, 0.18, 1), P(-0.28, 0.14, 1), P(0.14, 0.17, 1), P(0.46, 0.13, 1)],
    [P(0.46, 0.13, 1), P(0.72, 0.10, 1), P(0.84, 0.34, 0.96), P(0.81, 0.52, 0.88)],
    [P(0.81, 0.52, 0.88), P(0.76, 0.82, 0.58), P(0.49, 0.805, 0.18), P(0.44, 0.56, 0)],
    [P(0.44, 0.56, 0), P(0.34, 0.06, 0), P(0.28, -0.86, 0), P(0.06, -0.84, 0)],
    [P(0.06, -0.84, 0), P(-0.18, -0.82, 0), P(-0.39, 0.08, 0), P(-0.49, 0.44, 0)],
    // Continue gracefully down-left out of the lower-left leg (collinear entry into vertical menu rail)
    [P(-0.49, 0.44, 0), P(-0.56, 0.72, 0), P(-0.66, 0.84, 0), P(-0.82, 0.90, 0)],
  ]
  return sampleChain(menuSegs, 22)
}

/** Stationary centered Soft Crest "A" anchored to #ariadne-home-a-slot inside the 100dvh Home dashboard. */
export function makeHomeAPose(W: number, H: number, isMobile: boolean, sideW: number): PoseResult {
  const slot = typeof document !== 'undefined' ? document.getElementById('ariadne-home-a-slot') : null
  let cx = isMobile ? W * 0.5 : sideW + (W - sideW) * 0.5
  let cy = H * 0.43
  let s = Math.min(W, H) * (isMobile ? 0.24 : 0.21)

  if (slot) {
    const r = slot.getBoundingClientRect()
    if (r.width > 40 && r.height > 40) {
      cx = r.left + r.width * 0.5
      cy = r.top + r.height * 0.493
      s = isMobile
        ? Math.max(38, Math.min(r.width * 0.253, r.height * 0.25, 132))
        : Math.max(44, Math.min(r.width * 0.253, r.height * 0.25, 158))
    }
  }

  const base = 24
  const width = Math.round(base * viewportWidthScale(W) * Math.max(0.34, Math.min(1.08, s / 119)))

  return {
    ...resample(generateSoftCrestRaw(cx, cy, s, false), RESAMPLE_COUNT),
    width,
    key: `home:${isMobile ? 'm' : 'd'}`,
    role: 'home',
  }
}

/**
 * Menu View pose (replaces old Tasks sidebar band):
 * Enlarged, legible Soft Crest A at top (no "Ariadne" caption) seamlessly extending downward
 * from its lower-left tail into an organic vertical gesture beside right-balanced nav pills.
 */
export function makeMenuPose(
  W: number,
  H: number,
  isMobile: boolean,
  sideW: number,
  focusY: number | null = null,
): PoseResult {
  const slot = typeof document !== 'undefined' ? document.getElementById('ariadne-menu-a-slot') : null
  const effSide = isMobile ? W : Math.max(200, sideW || 248)
  let cx = isMobile ? W * 0.5 : Math.min(effSide * 0.48, 118)
  let cy = isMobile ? 96 : 66
  let s = isMobile ? Math.min(64, Math.max(52, W * 0.155)) : Math.min(46, Math.max(36, effSide * 0.18))

  if (slot) {
    const r = slot.getBoundingClientRect()
    if (r.width > 24 && r.height > 24) {
      cx = r.left + r.width * 0.5
      cy = r.top + r.height * 0.52
      s = isMobile
        ? Math.max(54, Math.min(r.height * 0.44, r.width * 0.30, 68))
        : Math.max(36, Math.min(r.height * 0.46, r.width * 0.28, 48))
    }
  }

  const aRaw = generateSoftCrestRaw(cx, cy, s, true)
  const tailStart = aRaw[aRaw.length - 1]!
  const tailPrev = aRaw[Math.max(0, aRaw.length - 2)]!
  const tdx = tailStart.x - tailPrev.x
  const tdy = tailStart.y - tailPrev.y
  const tLen = Math.hypot(tdx, tdy) || 1
  const ux = tdx / tLen
  const uy = tdy / tLen

  const isFullMenuView =
    !isMobile && typeof document !== 'undefined' && !!document.querySelector('.menu-view')
  const menuBody = isFullMenuView ? document.querySelector<HTMLElement>('.menu-view') : null
  const menuRect = menuBody?.getBoundingClientRect()
  const railX = isMobile
    ? 22
    : isFullMenuView && menuRect && menuRect.width > 120
      ? Math.max(sideW + 26, menuRect.left + 16)
      : 26
  const fy = focusY != null ? Math.max(cy + s + 52, Math.min(H - 84, focusY)) : Math.max(cy + s + 90, H * 0.44)
  const endY = Math.max(fy + 80, H - (isMobile ? 42 : 28))

  const handle = isMobile
    ? Math.min(78, Math.max(40, (tailStart.x - railX) * 0.62))
    : Math.min(58, Math.max(26, (tailStart.x - railX) * 0.68))
  const pull = focusY != null ? 11 : 5
  const tailSpan = endY - fy
  const tailSegs: Seg[] = [
    [
      { x: tailStart.x, y: tailStart.y, l: 0 },
      { x: tailStart.x + ux * handle, y: tailStart.y + uy * handle, l: 0 },
      { x: railX - 6, y: Math.max(tailStart.y + 44, fy - tailSpan * 0.42), l: 0 },
      { x: railX + pull, y: fy, l: 0 },
    ],
    [
      { x: railX + pull, y: fy, l: 0 },
      { x: railX + pull + 16, y: fy + tailSpan * 0.31, l: 0 },
      { x: railX - 11, y: fy + tailSpan * 0.70, l: 0 },
      { x: railX + 5, y: endY, l: 0 },
    ],
  ]

  // Allocate 96 pts to the intricate A and 73 pts (72 unique) to the vertical tail -> 168 total
  const aRes = resample(aRaw, 96, false)
  const tRes = resample(sampleChain(tailSegs, 28), 73, false)
  const width = Math.round(
    Math.min(isMobile ? 16 : 19, Math.max(12, s * 0.22)) * (isMobile ? 1.0 : Math.min(1.22, viewportWidthScale(W))),
  )
  return {
    pts: [...aRes.pts, ...tRes.pts.slice(1)],
    len: aRes.len + tRes.len,
    width,
    key: `menu:${isMobile ? 'm' : 'd'}`,
    role: 'menu',
  }
}

/** Backwards-compatible alias for legacy callers. */
export const makeSidebarPose = makeMenuPose

/**
 * Dedicated Tasks "Stream" pose:
 * Sweeps behind the top Tasks view pills (Today / Inbox / Upcoming) with subtle inflection toward
 * the active tab, then curves organically down beside Quick Add and the priority task queue.
 */
export function makeTasksPose(
  W: number,
  H: number,
  isMobile: boolean,
  sideW: number,
  activeTabX: number | null = null,
): PoseResult {
  const app = getAppRect(W, H, isMobile, sideW)
  let topY = isMobile ? 128 : 138
  let barLeft = isMobile ? 12 : app.left - 8
  let barRight = isMobile ? W - 12 : app.right + 8

  if (typeof document !== 'undefined') {
    const bar = document.getElementById('ariadne-tasks-bar')
    if (bar) {
      const r = bar.getBoundingClientRect()
      if (r.height > 16) {
        topY = r.top + r.height * 0.5
        barLeft = isMobile ? -12 : Math.max(sideW + 4, r.left - 24)
        barRight = Math.min(W + 18, r.right + 28)
      }
    } else {
      const title = document.querySelector<HTMLElement>('.page-title')
      if (title) {
        const r = title.getBoundingClientRect()
        if (r.height > 16) {
          topY = Math.min(H * 0.34, r.bottom + (isMobile ? 22 : 28))
          barLeft = isMobile ? -12 : Math.max(sideW + 4, r.left - 24)
          barRight = Math.min(W + 18, r.right + 28)
        }
      }
    }
  }

  const span = Math.max(200, barRight - barLeft)
  const focus = activeTabX != null ? Math.max(barLeft + 36, Math.min(barRight - 36, activeTabX)) : barLeft + span * 0.34
  const dip = isMobile ? 14 : 19
  const marginX = isMobile ? 16 : Math.max(sideW + 18, app.left - 22)
  const streamEndY = Math.min(H - (isMobile ? 108 : 54), topY + (isMobile ? 268 : 368))

  const segs: Seg[] = isMobile
    ? [
        [
          { x: barRight, y: topY - 12, l: 0 },
          { x: focus + span * 0.22, y: topY + dip * 0.95, l: 0 },
          { x: focus - span * 0.16, y: topY - dip * 0.72, l: 0 },
          { x: marginX + 12, y: topY + 34, l: 0 },
        ],
        [
          { x: marginX + 12, y: topY + 34, l: 0 },
          { x: marginX + 2, y: topY + 76, l: 0 },
          { x: marginX - 4, y: topY + 158, l: 0 },
          { x: marginX + 8, y: streamEndY, l: 0 },
        ],
      ]
    : [
        [
          { x: barRight, y: topY - 12, l: 0 },
          { x: Math.min(barRight - 28, focus + span * 0.24), y: topY + dip * 1.18, l: 0 },
          { x: Math.max(marginX + 64, focus - span * 0.16), y: topY - dip * 0.92, l: 0 },
          { x: marginX + 46, y: topY + 16, l: 0 },
        ],
        [
          { x: marginX + 46, y: topY + 16, l: 0 },
          { x: marginX - 8, y: topY + 32, l: 0 },
          { x: marginX - 18, y: topY + 152, l: 0 },
          { x: marginX + 15, y: topY + 228, l: 0 },
        ],
        [
          { x: marginX + 15, y: topY + 228, l: 0 },
          { x: marginX + 36, y: topY + 278, l: 0 },
          { x: marginX - 10, y: streamEndY - 46, l: 0 },
          { x: marginX + 9, y: streamEndY, l: 0 },
        ],
      ]

  const width = Math.round((isMobile ? 20 : 22) * viewportWidthScale(W))
  return {
    ...resample(sampleChain(segs, 26), RESAMPLE_COUNT),
    width,
    key: `tasks:stream:${isMobile ? 'm' : 'd'}`,
    role: 'tasks',
  }
}

/** Artist-drawn vertical calligraphic S-spine along the left editorial margin (no awkward top fold). */
export function makeSpinePose(
  W: number,
  H: number,
  isMobile: boolean,
  sideW: number,
  roomKey = 'journal',
  focusY: number | null = null,
): PoseResult {
  const app = getAppRect(W, H, isMobile, sideW)
  const baseKey = roomKey.replace(/^spine:/, '')
  const sway =
    baseKey === 'journal'
      ? 24
      : baseKey === 'review'
        ? -20
        : baseKey === 'checkin'
          ? 22
          : baseKey === 'habits'
            ? 20
            : 17

  // Pair desktop S-spine closely with the actual editorial card edge rather than hugging the sidebar
  let anchorLeft = app.left
  if (!isMobile && typeof document !== 'undefined') {
    const col = document.querySelector<HTMLElement>('.view .card, .view .compose, .view .page-title')
    if (col) {
      const cr = col.getBoundingClientRect()
      if (cr.width > 120 && cr.left > sideW + 36) {
        anchorLeft = cr.left
      }
    }
  }
  const xBase = isMobile ? 16 : anchorLeft - sideW > 56 ? anchorLeft - 28 : Math.max(sideW + 22, anchorLeft - 10)
  const y0 = isMobile ? 62 : baseKey === 'journal' ? 72 : 76
  const y1 = Math.max(y0 + 220, H - (isMobile ? 96 : baseKey === 'review' ? 56 : 42))
  const span = y1 - y0
  const bias = baseKey === 'habits' ? 0.38 : baseKey === 'checkin' ? 0.56 : baseKey === 'review' ? 0.65 : 0.49
  const fPull = focusY != null ? Math.max(y0 + 48, Math.min(y1 - 48, focusY)) : y0 + span * bias
  const fOffset = focusY != null ? 10 : baseKey === 'journal' ? 4 : -2

  // Strictly G1-collinear join tangent around (jx, fPull) eliminates any mid-height pinch
  const jx = xBase + fOffset
  const hY = Math.min(110, Math.max(58, span * 0.16))
  const hX = sway * 0.58

  const segs: Seg[] = [
    [
      { x: xBase - sway * 0.35, y: y0, l: 0 },
      { x: xBase + sway * 1.15, y: y0 + (fPull - y0) * 0.38, l: 0 },
      { x: jx - hX, y: fPull - hY, l: 0 },
      { x: jx, y: fPull, l: 0 },
    ],
    [
      { x: jx, y: fPull, l: 0 },
      { x: jx + hX, y: fPull + hY, l: 0 },
      { x: xBase - sway * 1.05, y: y1 - (y1 - fPull) * 0.30, l: 0 },
      { x: xBase + sway * 0.32, y: y1, l: 0 },
    ],
  ]

  const width = Math.round((isMobile ? 16 : 18) * viewportWidthScale(W))
  return {
    ...resample(sampleChain(segs, 32), RESAMPLE_COUNT),
    width,
    key: `spine:${baseKey}:${isMobile ? 'm' : 'd'}`,
    role: 'spine',
  }
}

/**
 * A nearly flat run of the ribbon through a gap the page leaves for it, scrolling with the page.
 * It is not clamped to the top of the screen, so it never parks over later content.
 */
function makeSeparatorPose(slot: DOMRect, W: number, isMobile: boolean, sideW: number): PoseResult {
  const y = Math.max(-120, slot.top + slot.height / 2)
  const left = isMobile ? -16 : Math.max(0, sideW - 6)
  const right = W + 16
  const mid = (left + right) / 2
  const sway = 5
  const segs: Seg[] = [
    [
      { x: left, y: y + sway, l: 0 },
      { x: left + (mid - left) * 0.4, y: y - sway, l: 0 },
      { x: mid - (mid - left) * 0.3, y, l: 0 },
      { x: mid, y, l: 0 },
    ],
    [
      { x: mid, y, l: 0 },
      { x: mid + (right - mid) * 0.3, y, l: 0 },
      { x: right - (right - mid) * 0.4, y: y + sway, l: 0 },
      { x: right, y: y - sway, l: 0 },
    ],
  ]
  return {
    ...resample(sampleChain(segs, 32), RESAMPLE_COUNT),
    width: Math.round((isMobile ? 8 : 10) * viewportWidthScale(W)),
    key: `hor:school:slot:${isMobile ? 'm' : 'd'}`,
    role: 'horizon',
  }
}

/** Sweeping unobstructed horizontal calligraphic gesture for Calendar, Education, Goals, and Area. */
export function makeHorizonPose(
  W: number,
  H: number,
  isMobile: boolean,
  sideW: number,
  roomKey = 'calendar',
  focusX: number | null = null,
): PoseResult {
  const baseKey = roomKey.replace(/^hor:/, '')
  const slot = baseKey === 'school' && typeof document !== 'undefined'
    ? document.querySelector<HTMLElement>('[data-thread-slot="school"]')
    : null
  if (slot) return makeSeparatorPose(slot.getBoundingClientRect(), W, isMobile, sideW)
  let yAnchor = isMobile ? 122 : 138
  if (typeof document !== 'undefined') {
    const hub = document.querySelector<HTMLElement>('.hub-seg')
    const title = document.querySelector<HTMLElement>('.page-title')
    const hasHub = !!hub && hub.getBoundingClientRect().height > 16
    const anchorEl = hasHub ? hub : title
    if (anchorEl) {
      const r = anchorEl.getBoundingClientRect()
      if (r.height > 16) yAnchor = Math.min(H * 0.36, r.bottom + (hasHub ? 17 : isMobile ? 22 : 30))
    }
  }
  const left = isMobile ? -16 : Math.max(0, sideW - 6)
  const right = W + 16
  const span = right - left
  const defaultApex = baseKey === 'calendar' ? 0.5 : baseKey === 'goals' ? 0.65 : baseKey === 'school' ? 0.48 : baseKey === 'area' ? 0.44 : 0.39
  const ax = focusX != null ? Math.max(left + span * 0.2, Math.min(right - span * 0.2, focusX)) : left + span * defaultApex
  const lift = baseKey === 'goals' ? 1.25 : baseKey === 'calendar' ? 0.56 : baseKey === 'school' ? 0.8 : 1
  const arch = (isMobile ? 18 : 27) * lift
  const dip = isMobile ? 10 : 15

  const segs: Seg[] = [
    [
      { x: left, y: yAnchor + dip * 1.15, l: 0 },
      { x: left + (ax - left) * 0.42, y: yAnchor - arch * 1.05, l: 0 },
      { x: ax - span * 0.15, y: yAnchor - arch * 0.92, l: 0 },
      { x: ax, y: yAnchor - arch * 0.48, l: 0 },
    ],
    [
      { x: ax, y: yAnchor - arch * 0.48, l: 0 },
      { x: ax + span * 0.17, y: yAnchor - arch * 0.04, l: 0 },
      { x: right - (right - ax) * 0.38, y: yAnchor + dip * 1.12, l: 0 },
      { x: right, y: yAnchor - dip * 0.72, l: 0 },
    ],
  ]

  const width = Math.round((isMobile ? 18 : 20) * viewportWidthScale(W))
  return {
    ...resample(sampleChain(segs, 32), RESAMPLE_COUNT),
    width,
    key: `hor:${baseKey}:${isMobile ? 'm' : 'd'}`,
    role: 'horizon',
  }
}

/** Smooth mathematical curves for Ambient Flourish & Playground 5s Idle Flourish. */
export const AMBIENT_CURVE_COUNT = 5

export function generateAmbientCurve(
  idx: number,
  cx: number,
  cy: number,
  R: number,
  rot = 0,
  count = RESAMPLE_COUNT,
): ThreadPoint[] {
  const raw: ThreadPoint[] = []
  const N = 160
  const cosR = Math.cos(rot)
  const sinR = Math.sin(rot)
  const kind = ((idx % AMBIENT_CURVE_COUNT) + AMBIENT_CURVE_COUNT) % AMBIENT_CURVE_COUNT

  for (let i = 0; i <= N; i++) {
    const a = (i / N) * Math.PI * 2
    let x = 0
    let y = 0
    if (kind === 0) {
      // Rose Curve (3-petal smooth)
      const r = R * (0.28 + 0.72 * Math.cos(3 * a))
      x = Math.cos(a) * r
      y = Math.sin(a) * r
    } else if (kind === 1) {
      // Lemniscate of Bernoulli
      const d = 1 + Math.sin(a) * Math.sin(a)
      x = (Math.cos(a) / d) * R * 1.25
      y = ((Math.sin(a) * Math.cos(a)) / d) * R * 1.25
    } else if (kind === 2) {
      // Smooth Cardioid (dimpled limacon, strictly smooth)
      const t = a - Math.PI * 0.5
      const r = R * 0.54 * (1.28 - 0.72 * Math.sin(t))
      x = Math.cos(t) * r * 1.04
      y = Math.sin(t) * r * 1.04 + R * 0.22
    } else if (kind === 3) {
      // Epitrochoid
      x = (3 * Math.cos(a) - Math.cos(4 * a)) * R * 0.26
      y = (3 * Math.sin(a) - Math.sin(4 * a)) * R * 0.26
    } else {
      // Lissajous 3:2
      x = Math.sin(3 * a + Math.PI * 0.25) * R * 1.08
      y = Math.sin(2 * a) * R * 0.82
    }
    raw.push({
      x: cx + x * cosR - y * sinR,
      y: cy + x * sinR + y * cosR,
      layer: 0,
    })
  }
  return resample(raw, count, true).pts
}

// One stroke in each state. Shared start and end direction keeps the folds
// continuous as the loose loop becomes a bookmark or opens into a check.
export function makeStepPose(W: number, H: number, sideW: number): PoseResult {
  const slot = typeof document === 'undefined' ? null : document.querySelector<HTMLElement>('.one-gesture')
  const rect = slot?.getBoundingClientRect()
  const state = slot?.dataset.gesture || 'loop'
  const x = rect ? rect.left + rect.width / 2 : sideW + (W - sideW) / 2
  const y = rect ? Math.max(-100, rect.top + rect.height / 2) : H * 0.27
  const scale = Math.min((rect?.width ?? W) / 3.6, (rect?.height ?? 140) / 2.25)
  const P = (a: number, b: number) => ({ x: x + a * scale, y: y + b * scale, l: 0 })
  let strokes: Seg[]
  if (state === 'done') {
    strokes = [
      [P(-1.29, -0.05), P(-0.72, -0.48), P(-0.64, 0.66), P(-0.33, 0.67)],
      [P(-0.33, 0.67), P(-0.06, 0.67), P(0.39, -0.75), P(1.32, -0.8)],
    ]
  } else if (state === 'saved') {
    strokes = [
      [P(-1.32, 0.39), P(-0.7, 0.64), P(0.63, -0.82), P(0.05, -0.87)],
      [P(0.05, -0.87), P(-0.66, -0.93), P(-0.39, 0.21), P(-0.45, 0.79)],
      [P(-0.45, 0.79), P(-0.19, 0.63), P(-0.02, 0.42), P(0.04, 0.43)],
      [P(0.04, 0.43), P(0.16, 0.44), P(0.29, 0.65), P(0.49, 0.76)],
      [P(0.49, 0.76), P(0.29, -0.56), P(0.81, -0.47), P(1.24, -0.38)],
    ]
  } else if (state === 'quiet') {
    strokes = [
      [P(-1.53, 0.06), P(-0.72, 0.94), P(0.29, 0.12), P(0.04, -0.35)],
      [P(0.04, -0.35), P(-0.28, -0.9), P(-0.79, 0.99), P(1.53, -0.1)],
    ]
  } else if (state === 'rest') {
    strokes = [[P(-1.47, 0), P(-0.35, -0.48), P(0.1, 0.65), P(1.47, -0.05)]]
  } else {
    strokes = [
      [P(-1.53, 0.52), P(-0.69, 0.71), P(1.02, -0.75), P(0.14, -0.77)],
      [P(0.14, -0.77), P(-0.85, -0.79), P(-0.52, 1.17), P(0.44, 0.34)],
      [P(0.44, 0.34), P(0.88, -0.04), P(1.12, -0.29), P(1.54, -0.13)],
    ]
  }
  const pts = resample(sampleChain(strokes), RESAMPLE_COUNT).pts
  return { pts, width: Math.max(6, scale * 0.235), key: 'amb:one:' + state, role: 'ambient', len: buildArc(pts).total }
}

/** Ambient flourish pose floating freely in unobstructed negative space (never hidden behind cards). */
export function makeAmbientPose(
  W: number,
  H: number,
  isMobile: boolean,
  sideW: number,
  roomKey = 'more',
  curveIdx = 0,
): PoseResult {
  const baseKey = roomKey.replace(/^amb:/, '')
  const app = getAppRect(W, H, isMobile, sideW)
  const rightGutter = W - app.right
  const hasOpenRightMargin = !isMobile && rightGutter >= 110
  const rBase = isMobile ? 36 : hasOpenRightMargin ? Math.min(72, Math.max(46, rightGutter * 0.38)) : 62
  const maxCx = W - rBase - 18
  const minCx = isMobile ? W * 0.58 : sideW + rBase + 140
  const cx = hasOpenRightMargin
    ? Math.max(minCx, Math.min(maxCx, app.right + rightGutter * 0.48))
    : Math.max(minCx, Math.min(maxCx, app.right - (isMobile ? 42 : 76)))

  let cyBase = hasOpenRightMargin ? H * 0.24 : isMobile ? 104 : 158
  if (typeof document !== 'undefined') {
    const title = document.querySelector<HTMLElement>('.page-title')
    if (title) {
      const r = title.getBoundingClientRect()
      if (r.height > 16) {
        cyBase = hasOpenRightMargin
          ? Math.max(r.bottom + rBase * 0.85, H * 0.24)
          : isMobile
            ? Math.max(rBase + 18, r.top + r.height * 0.52)
            : r.bottom + rBase * 0.72 + 16
      }
    }
  }
  const cy = Math.max(rBase + 20, Math.min(H - rBase - (isMobile ? 104 : 52), cyBase))
  // Reserve the title icon's place so the thread never tangles with actions.
  const slot = typeof document === 'undefined' ? null : document.querySelector('.room-gesture')?.getBoundingClientRect()
  const x = slot ? slot.left + slot.width / 2 : cx
  const y = slot ? Math.max(-48, slot.top + slot.height / 2) : cy
  const r = slot ? 16 : rBase
  const P = (u: number, v: number) => ({ x: x + u * r, y: y + v * r, l: 0 })
  const gestures: Record<string, Seg[]> = {
    // Open pages, with a dip at the binding.
    reading: [
      [P(-1.15, -0.58), P(-0.75, -0.84), P(-0.24, -0.57), P(0, -0.27)],
      [P(0, -0.27), P(0.24, -0.57), P(0.75, -0.84), P(1.15, -0.58)],
      [P(1.15, -0.58), P(1.11, -0.18), P(1.06, 0.15), P(1.01, 0.49)],
      [P(1.01, 0.49), P(0.67, 0.34), P(0.29, 0.45), P(0, 0.78)],
      [P(0, 0.78), P(-0.29, 0.45), P(-0.67, 0.34), P(-1.01, 0.49)],
      [P(-1.01, 0.49), P(-1.06, 0.15), P(-1.11, -0.18), P(-1.15, -0.58)],
    ],
    // A single stroke like the end of a handwritten signature.
    notes: [
      [P(-1.24, 0.64), P(-0.64, 0.45), P(0.69, -0.89), P(0.06, -0.97)],
      [P(0.06, -0.97), P(-0.52, -1.06), P(-0.82, 1.35), P(0.07, 0.49)],
      [P(0.07, 0.49), P(0.98, -0.36), P(0.09, 0.94), P(1.26, 0.32)],
    ],
  }
  const stroke = gestures[baseKey]
  const shape = baseKey === 'people' ? 1 : baseKey === 'help' ? 3 : curveIdx
  const pts = stroke ? resample(sampleChain(stroke), RESAMPLE_COUNT).pts
    : generateAmbientCurve(shape, x, y, r, baseKey === 'people' ? -0.16 : -0.52, RESAMPLE_COUNT)
  const width = slot ? 5 : Math.round((isMobile ? 14 : 17) * viewportWidthScale(W))

  return {
    pts,
    len: buildArc(pts).total,
    width,
    key: `amb:${baseKey}:${isMobile ? 'm' : 'd'}`,
    role: 'ambient',
  }
}

/**
 * Upgraded grand calligraphic Header pose (Health, Records, Settings):
 * Asymmetric sweeping double-crest wave arcing visibly above, behind, and below the rigid frosted
 * title pill + CTA so the liquid-gold ribbon and shimmer feel hand-flourished and never buried.
 */
export function makeHeaderPose(W: number, H: number, isMobile: boolean, sideW: number, keySuffix = 'default'): PoseResult {
  const hdr = typeof document !== 'undefined' ? document.querySelector<HTMLElement>('[data-thread-header]') : null
  let y = isMobile ? 74 : 84
  let left = isMobile ? -12 : Math.max(0, sideW)
  let right = W + 12

  if (hdr) {
    const r = hdr.getBoundingClientRect()
    if (r.height > 16) {
      y = r.top + r.height * 0.5
      if (!isMobile) {
        left = Math.max(sideW, r.left - 48)
        right = Math.min(W + 14, r.right + 48)
      }
    }
  } else {
    void H
  }

  const span = Math.max(220, right - left)
  const cleanKey = keySuffix.replace(/^hdr:/, '')
  const amp = (isMobile ? 25 : 32) * (cleanKey === 'health' ? -0.68 : cleanKey === 'settings' ? 0.35 : 0.74)

  const segs: Seg[] = [
    [
      { x: left, y: y + amp * 0.62, l: 0 },
      { x: left + span * 0.15, y: y - amp * 1.24, l: 0 },
      { x: left + span * 0.35, y: y - amp * 0.88, l: 0 },
      { x: left + span * 0.52, y: y + amp * 0.28, l: 0 },
    ],
    [
      { x: left + span * 0.52, y: y + amp * 0.28, l: 0 },
      { x: left + span * 0.68, y: y + amp * 0.96, l: 0 },
      { x: left + span * 0.86, y: y - amp * 0.78, l: 0 },
      { x: right, y: y - amp * 0.10, l: 0 },
    ],
  ]

  const width = Math.round((isMobile ? 24 : 28) * viewportWidthScale(W))
  return {
    ...resample(sampleChain(segs, 32), RESAMPLE_COUNT),
    width,
    key: `hdr:${cleanKey}:${isMobile ? 'm' : 'd'}`,
    role: 'header',
  }
}

/**
 * Refined Editorial Italic single-stroke cursive "Atlas" script (v9 Sign-Off):
 * Consistent typographic baseline, clear character definition for A-t-l-a-s, even kerning,
 * and a flowing rightward exit tail ready to unspool directly into the Atlas tree.
 */
export function generateEditorialAtlasWord(W: number, H: number, offsetX = 0, offsetY = 0): ThreadPoint[] {
  const cx = W * 0.5 + offsetX
  const cy = H * 0.5 + offsetY
  const baseS = Math.min(W * 0.088, 76)
  const slant = 0.1
  const xScale = 0.96
  const yScale = 1.16

  const P = (x: number, y: number, l = 0): CtrlPt => ({
    x: cx + (x * xScale - y * slant) * baseS,
    y: cy + y * yScale * baseS,
    l,
  })

  const segs: Seg[] = [
    // Capital 'A' — crisp entry, rounded editorial apex, downstem, sweeping crossbar exit to 't'
    [P(-2.62, 0.46), P(-2.40, -0.06), P(-2.14, -0.78), P(-1.92, -0.84)],
    [P(-1.92, -0.84), P(-1.76, -0.86), P(-1.64, -0.08), P(-1.52, 0.46)],
    [P(-1.52, 0.46), P(-1.46, 0.62), P(-1.30, 0.24), P(-1.44, 0.08)],
    [P(-1.44, 0.08), P(-1.78, 0.02), P(-2.22, 0.16), P(-1.98, 0.16)],
    [P(-1.98, 0.16), P(-1.58, 0.16), P(-1.26, 0.44), P(-1.04, 0.44)],

    // Lowercase 't' — tall stem with clean loop + clear horizontal crossbar sweep into 'l'
    [P(-1.04, 0.44), P(-0.88, 0.22), P(-0.82, -0.70), P(-0.76, -0.76)],
    [P(-0.76, -0.76), P(-0.70, -0.78), P(-0.76, 0.34), P(-0.58, 0.48)],
    // Return gently upward along crossbar flourish so the 't' bar reads unmistakably
    [P(-0.58, 0.48), P(-0.44, 0.50), P(-0.98, -0.14), P(-0.54, -0.16)],
    [P(-0.54, -0.16), P(-0.34, -0.18), P(-0.24, -0.14), P(-0.14, -0.22)],

    // Lowercase 'l' — crisp open tall ascender loop descending cleanly to baseline
    [P(-0.14, -0.22), P(-0.02, -0.58), P(0.08, -0.84), P(0.16, -0.80)],
    [P(0.16, -0.80), P(0.24, -0.74), P(-0.04, 0.40), P(0.22, 0.48)],

    // Lowercase 'a' — clear oval counter bowl + clean right downstem
    [P(0.22, 0.48), P(0.42, 0.48), P(0.62, -0.12), P(0.84, -0.12)],
    [P(0.84, -0.12), P(0.98, -0.12), P(0.66, -0.18), P(0.52, 0.06)],
    [P(0.52, 0.06), P(0.40, 0.28), P(0.52, 0.50), P(0.76, 0.42)],
    [P(0.76, 0.42), P(0.90, 0.36), P(0.94, -0.10), P(0.92, -0.04)],
    [P(0.92, -0.04), P(0.90, 0.20), P(0.94, 0.48), P(1.16, 0.48)],

    // Lowercase 's' — distinct peak, rounded belly, flowing exit tail toward the Atlas tree
    [P(1.16, 0.48), P(1.36, 0.44), P(1.48, -0.08), P(1.60, -0.14)],
    [P(1.60, -0.14), P(1.82, -0.02), P(1.88, 0.46), P(1.56, 0.50)],
    [P(1.56, 0.50), P(1.38, 0.50), P(1.40, 0.34), P(1.56, 0.36)],
    [P(1.56, 0.36), P(1.86, 0.40), P(2.22, 0.22), P(2.60, 0.08)],
  ]

  return resample(sampleChain(segs, 10), RESAMPLE_COUNT).pts
}

/**
 * Atlas progressive mind-map path:
 * - Desktop/iPad: horizontal organic S-curves left -> right across visible [data-atlas-node] centers.
 * - iPhone: vertical organic S-curves top -> bottom.
 */
export function makeAtlasPathPose(
  W: number,
  H: number,
  isMobile: boolean,
  sideW: number,
  atlasPath: string[] = [],
  worldOffsetX = 0,
  worldOffsetY = 0,
): PoseResult {
  const anchors: { x: number; y: number }[] = []
  if (typeof document !== 'undefined') {
    for (const id of atlasPath) {
      const safeId = typeof CSS !== 'undefined' && CSS.escape ? CSS.escape(id) : id.replace(/"/g, '')
      const el = document.querySelector<HTMLElement>(`[data-atlas-node="${safeId}"]`)
      if (el) {
        const er = el.getBoundingClientRect()
        if (er.width > 10 && er.height > 10) {
          anchors.push({
            x: er.left + worldOffsetX + er.width * 0.5,
            y: er.top + worldOffsetY + er.height * 0.5,
          })
        }
      }
    }
  }
  const width = Math.round((isMobile ? 16 : 18) * viewportWidthScale(W))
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
        x0 = colRect.left + worldOffsetX + 20
        x1 = Math.min(W - 14, Math.max(colRect.right + worldOffsetX - 16, x0 + span))
        y = colRect.top + worldOffsetY + Math.min(colRect.height * 0.35, 88)
      } else if (scrollRect && scrollRect.width > 40) {
        x0 = scrollRect.left + worldOffsetX + 20
        x1 = Math.min(W - 14, x0 + span)
        y = scrollRect.top + worldOffsetY + 78
      } else if (viewRect && viewRect.width > 40) {
        x0 = viewRect.left + worldOffsetX + 20
        x1 = Math.min(W - 14, x0 + span)
        y = viewRect.top + worldOffsetY + (isMobile ? 172 : 188)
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
        { x: x0 + dx * 0.30, y: y + 13, l: 0 },
        { x: x0 + dx * 0.68, y: y - 12, l: 0 },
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
    if (isMobile) {
      const dy = (b.y - a.y) * 0.48
      segs.push([
        { x: a.x, y: a.y, l: 0 },
        { x: a.x + (i % 2 ? -10 : 10), y: a.y + dy, l: 0 },
        { x: b.x + (i % 2 ? 10 : -10), y: b.y - dy, l: 0 },
        { x: b.x, y: b.y, l: 0 },
      ])
    } else {
      const dx = (b.x - a.x) * 0.48
      segs.push([
        { x: a.x, y: a.y, l: 0 },
        { x: a.x + dx, y: a.y + (i % 2 ? -12 : 12), l: 0 },
        { x: b.x - dx, y: b.y + (i % 2 ? 12 : -12), l: 0 },
        { x: b.x, y: b.y, l: 0 },
      ])
    }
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
 * Open Organic Oval frame (v9 Sign-Off):
 * Single open calligraphic circle/oval with natural pinched tips (NO closed loop seam hack)
 * floating around borderless Quick Hub, Search, Feedback, Capture, and Mood modals.
 */
export function makeFramePose(
  W: number,
  H: number,
  isMobile: boolean,
  sideW: number,
  modalEl: HTMLElement | null | undefined,
  modalKey: string,
): PoseResult {
  const width = Math.round((isMobile ? 14 : 16) * viewportWidthScale(W))
  const edge = Math.ceil(width * 0.72 + 8)

  let cw = Math.min(W - 64, 420)
  let ch = Math.min(H - 150, 320)
  let cx = isMobile ? W * 0.5 : sideW + (W - sideW) * 0.5
  let cy = H * 0.49

  const isCenteredSheet = !!modalEl?.classList?.contains?.('thread-flourish')
  const liveRect = modalEl?.getBoundingClientRect?.()
  const useLiveRect =
    !!liveRect &&
    liveRect.width > 40 &&
    liveRect.height > 40 &&
    liveRect.top >= 0 &&
    liveRect.left >= 0 &&
    liveRect.left + liveRect.width <= W + 4

  if (modalKey === 'search') {
    if (useLiveRect) {
      cw = liveRect!.width
      ch = liveRect!.height
      cx = liveRect!.left + liveRect!.width * 0.5
      cy = liveRect!.top + liveRect!.height * 0.5
    } else {
      // Stable oval around Search/Command Palette matching full-viewport .cmd-scrim centering.
      cw = Math.min(W - 44, isMobile ? 346 : 460)
      ch = isMobile ? 340 : 370
      cx = W * 0.5
      cy = H * 0.5
    }
  } else if (useLiveRect) {
    cw = liveRect!.width
    ch = liveRect!.height
    cx = liveRect!.left + liveRect!.width * 0.5
    cy = liveRect!.top + liveRect!.height * 0.5
  } else if (isCenteredSheet && modalEl && modalEl.offsetWidth > 80 && modalEl.offsetHeight > 80) {
    cw = modalEl.offsetWidth
    ch = modalEl.offsetHeight
    cx = isMobile ? W * 0.5 : sideW + (W - sideW) * 0.5
    cy = H * 0.5
  } else if (modalEl && modalEl.offsetWidth > 80 && modalEl.offsetHeight > 80) {
    cw = modalEl.offsetWidth
    ch = modalEl.offsetHeight
    if (liveRect && liveRect.width > 40 && liveRect.height > 40) {
      cx = liveRect.left + liveRect.width * 0.5
      cy = liveRect.top + liveRect.height * 0.5
    }
  } else if (liveRect && liveRect.width > 80 && liveRect.height > 80) {
    cw = liveRect.width
    ch = liveRect.height
    cx = liveRect.left + liveRect.width * 0.5
    cy = liveRect.top + liveRect.height * 0.5
  }

  const maxRx = Math.max(120, Math.min(cx - edge, W - edge - cx))
  const maxRy = Math.max(110, Math.min(cy - edge, H - edge - cy))
  const padX = isMobile ? 16 : 28
  const padY = isMobile ? 18 : 28
  const rx =
    modalKey === 'search'
      ? Math.min(maxRx, Math.max(isMobile ? 164 : 220, cw * 0.5 + padX))
      : Math.min(maxRx, Math.max(isMobile ? 156 : 204, cw * 0.5 + padX))
  const ry =
    modalKey === 'search'
      ? Math.min(maxRy, Math.max(isMobile ? 158 : 196, ch * 0.5 + padY))
      : Math.min(maxRy, Math.max(isMobile ? 150 : 176, ch * 0.5 + padY))

  // Open artful oval spanning ~338° (1.88 * PI) leaving a ~22° natural breathing gap centered near top.
  const startAng = -0.45 * Math.PI
  const sweepAng = 1.88 * Math.PI
  const raw: ThreadPoint[] = []
  const N = 136
  for (let i = 0; i <= N; i++) {
    const a = startAng + (i / N) * sweepAng
    const dx = Math.cos(a) * rx + Math.sin(2 * a) * 6.5
    const dy = Math.sin(a) * ry + Math.cos(3 * a) * 5.2
    raw.push({ x: cx + dx, y: cy + dy, layer: 0 })
  }

  return {
    ...resample(raw, RESAMPLE_COUNT, false),
    width,
    key: `frame:${modalKey}:${isMobile ? 'm' : 'd'}`,
    role: 'frame',
  }
}

/** Backwards-compatible alias kept for any external callers referencing the old modal flourish name. */
export const makeModalFlourishPose = makeFramePose
