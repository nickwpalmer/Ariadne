import type { ThreadPoint } from './types'

export type CtrlPt = { x: number; y: number; l?: number }
export type Seg = [CtrlPt, CtrlPt, CtrlPt, CtrlPt]

export type ArcTable = {
  pts: ThreadPoint[]
  cum: number[]
  total: number
}

export type RibbonPolygon = {
  left: { x: number; y: number }[]
  right: { x: number; y: number }[]
}

export const RESAMPLE_COUNT = 168

export const LOCKED_CRAFT = {
  endStyle: 'pinched',
  nibProfile: 'hairline',
  texture: 'liquid',
  sheenStyle: 'dual',
  sheenIntensity: 0.45,
  sheenSpeed: 0.2,
  auraStyle: 'halo',
  auraIntensity: 0.6,
  idleMode: 'calm',
  transitionStyle: 'unspool',
  transitionSpeed: 700,
  pointerBreeze: 0,
} as const

export const NIGHT_STOPS = ['#FFF8DC', '#F9DF8B', '#E8B647', '#C28218', '#8F580A'] as const
export const DAY_STOPS = ['#FAE596', '#E8B642', '#CA8B1A', '#A86B0E', '#824F06'] as const
export const AURA_RGB = [235, 192, 82] as const

export function viewportWidthScale(W: number): number {
  if (W < 700) return 1.0
  if (W < 1200) return 1.55
  return 1.4
}

export function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t
}

export function hexToRgb(hex: string): [number, number, number] {
  const n = parseInt(hex.slice(1), 16)
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255]
}

export function rgbCss(rgb: readonly [number, number, number], a = 1): string {
  const r = Math.round(rgb[0])
  const g = Math.round(rgb[1])
  const b = Math.round(rgb[2])
  return a < 1 ? `rgba(${r},${g},${b},${a.toFixed(4)})` : `rgb(${r},${g},${b})`
}

export function lerpHex(lightHex: string, darkHex: string, darkMix: number): string {
  const d = hexToRgb(darkHex)
  const l = hexToRgb(lightHex)
  return rgbCss([lerp(l[0], d[0], darkMix), lerp(l[1], d[1], darkMix), lerp(l[2], d[2], darkMix)])
}

/** Calm cosine-linear ease (zero overshoot, zero abrupt ramp). */
export function smoothEase(x: number): number {
  const t = Math.max(0, Math.min(1, x))
  const s = 0.5 - 0.5 * Math.cos(Math.PI * t)
  return s * 0.78 + t * 0.22
}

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

export function sampleChain(segs: Seg[], perSeg = 26): ThreadPoint[] {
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

export function pathLength(pts: ThreadPoint[]): number {
  let total = 0
  for (let i = 1; i < pts.length; i++) {
    total += Math.hypot(pts[i]!.x - pts[i - 1]!.x, pts[i]!.y - pts[i - 1]!.y)
  }
  return total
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
  const sl = cum[hi]! - cum[lo]!
  const f = sl > 1e-6 ? (d - cum[lo]!) / sl : 0
  const a = pts[lo]!
  const b = pts[hi]!
  return {
    x: a.x + (b.x - a.x) * f,
    y: a.y + (b.y - a.y) * f,
    layer: a.layer + (b.layer - a.layer) * f,
  }
}

export function slicePathByDist(
  pts: ThreadPoint[],
  startDist: number,
  endDist: number,
  count = RESAMPLE_COUNT,
): ThreadPoint[] {
  if (!pts.length) return []
  if (pts.length === 1) return Array.from({ length: count }, () => ({ ...pts[0]! }))
  const tbl = buildArc(pts)
  const lo = Math.max(0, Math.min(tbl.total, startDist))
  const hi = Math.max(0, Math.min(tbl.total, endDist))
  const out: ThreadPoint[] = []
  const denom = Math.max(1, count - 1)
  for (let i = 0; i < count; i++) {
    out.push(sampleArc(tbl, lerp(lo, hi, i / denom)))
  }
  return out
}

function dedupePoints(raw: ThreadPoint[], minDist = 1e-4): ThreadPoint[] {
  const out: ThreadPoint[] = []
  for (let i = 0; i < raw.length; i++) {
    const p = raw[i]!
    if (!Number.isFinite(p.x) || !Number.isFinite(p.y)) continue
    const last = out[out.length - 1]
    if (!last || Math.hypot(p.x - last.x, p.y - last.y) >= minDist) {
      out.push({ x: p.x, y: p.y, layer: Number.isFinite(p.layer) ? p.layer : 0 })
    }
  }
  return out
}

/** Barry-Goldman centripetal Catmull-Rom interpolation (alpha = 0.5) between p1 and p2. */
function centripetalPoint(
  p0: ThreadPoint,
  p1: ThreadPoint,
  p2: ThreadPoint,
  p3: ThreadPoint,
  u: number,
): ThreadPoint {
  const knot = (a: ThreadPoint, b: ThreadPoint) => {
    const d = Math.hypot(b.x - a.x, b.y - a.y)
    return Math.max(1e-3, Math.sqrt(d))
  }
  const t0 = 0
  const t1 = t0 + knot(p0, p1)
  const t2 = t1 + knot(p1, p2)
  const t3 = t2 + knot(p2, p3)
  const t = t1 + (t2 - t1) * u

  const lerpPt = (a: ThreadPoint, b: ThreadPoint, ta: number, tb: number, tt: number): ThreadPoint => {
    const den = tb - ta
    const w = den > 1e-6 ? (tt - ta) / den : 0
    return {
      x: a.x + (b.x - a.x) * w,
      y: a.y + (b.y - a.y) * w,
      layer: a.layer + (b.layer - a.layer) * w,
    }
  }

  const a1 = lerpPt(p0, p1, t0, t1, t)
  const a2 = lerpPt(p1, p2, t1, t2, t)
  const a3 = lerpPt(p2, p3, t2, t3, t)
  const b1 = lerpPt(a1, a2, t0, t2, t)
  const b2 = lerpPt(a2, a3, t1, t3, t)
  return lerpPt(b1, b2, t1, t2, t)
}

function mirrorExtrapolate(a: ThreadPoint, b: ThreadPoint): ThreadPoint {
  return {
    x: 2 * a.x - b.x,
    y: 2 * a.y - b.y,
    layer: a.layer,
  }
}

/**
 * Resample an arbitrary polyline using true centripetal Catmull-Rom smoothing (alpha = 0.5)
 * and uniform arc-length sampling. Never produces cusps, overshoots, or NaN coordinates.
 */
export function resample(
  raw: ThreadPoint[],
  count = RESAMPLE_COUNT,
  closed = false,
): { pts: ThreadPoint[]; len: number } {
  const clean = dedupePoints(raw, 1e-4)
  if (clean.length === 0) {
    return { pts: [], len: 0 }
  }
  if (clean.length === 1) {
    const only = clean[0]!
    return { pts: Array.from({ length: count }, () => ({ ...only })), len: 0 }
  }

  // If closed and last point duplicates first, remove the duplicate for clean wrap-around indexing
  if (closed && clean.length > 2) {
    const first = clean[0]!
    const last = clean[clean.length - 1]!
    if (Math.hypot(last.x - first.x, last.y - first.y) < 1e-3) {
      clean.pop()
    }
  }

  const n = clean.length
  const segCount = closed ? n : n - 1
  const sub = n > 70 ? 2 : 5
  const dense: ThreadPoint[] = []

  for (let i = 0; i < segCount; i++) {
    const p1 = clean[i]!
    const p2 = clean[(i + 1) % n]!
    const p0 = i === 0 ? (closed ? clean[n - 1]! : mirrorExtrapolate(p1, p2)) : clean[i - 1]!
    const p3 =
      i + 2 >= n
        ? closed
          ? clean[(i + 2) % n]!
          : mirrorExtrapolate(p2, p1)
        : clean[i + 2]!

    for (let s = 0; s < sub; s++) {
      dense.push(centripetalPoint(p0, p1, p2, p3, s / sub))
    }
  }
  dense.push(closed ? { ...clean[0]! } : { ...clean[n - 1]! })

  const tbl = buildArc(dense)
  if (tbl.total < 1e-4) {
    const only = clean[0]!
    return { pts: Array.from({ length: count }, () => ({ ...only })), len: 0 }
  }

  const out: ThreadPoint[] = []
  const denom = Math.max(1, count - 1)
  for (let i = 0; i < count; i++) {
    out.push(sampleArc(tbl, (i / denom) * tbl.total))
  }
  return { pts: out, len: tbl.total }
}

/** Pinched calligraphic tip taper profile. */
export function computeEndTaper(u: number, closedBlend = 0): number {
  const d = Math.min(u, 1 - u)
  const openTaper = 0.1 + 0.9 * Math.pow(Math.min(1, d * 11), 0.72)
  return lerp(openTaper, 1.0, closedBlend)
}

/** Hairline calligraphic nib profile tied to stroke tangent angle. */
export function computeNibFactor(ang: number): number {
  return 0.44 + 0.56 * Math.abs(Math.sin(ang - 0.7))
}

export type RibbonCenterline = {
  pts: ThreadPoint[]
  normals: { x: number; y: number }[]
  halfWidths: number[]
  dThetas: number[]
  localRadii: number[]
}

/**
 * Precomputes 5-point smoothed tangent normals, curvature radii, nib factors, and end tapers
 * once per frame so halo aura layers, shadow, body, and crest can stamp polygons without redoing
 * trigonometry 7x every frame.
 */
export function prepareRibbonCenterline(
  pts: ThreadPoint[],
  baseWidth: number,
  closedBlend = 0,
): RibbonCenterline {
  const n = pts.length
  if (n < 2) {
    return { pts, normals: [], halfWidths: [], dThetas: [], localRadii: [] }
  }
  const isClosed = closedBlend > 0.98
  const rawNormals: { x: number; y: number }[] = new Array(n)
  const angles: number[] = new Array(n)

  for (let i = 0; i < n; i++) {
    const prev = pts[i === 0 ? (isClosed ? n - 2 : 0) : i - 1]!
    const next = pts[i === n - 1 ? (isClosed ? 1 : n - 1) : i + 1]!
    const dx = next.x - prev.x
    const dy = next.y - prev.y
    const len = Math.hypot(dx, dy) || 1
    rawNormals[i] = { x: -dy / len, y: dx / len }
    angles[i] = Math.atan2(dy, dx)
  }

  const normals: { x: number; y: number }[] = new Array(n)
  for (let i = 0; i < n; i++) {
    let sx = 0
    let sy = 0
    for (let k = -2; k <= 2; k++) {
      let idx = i + k
      if (isClosed) idx = ((idx % n) + n) % n
      else idx = Math.max(0, Math.min(n - 1, idx))
      sx += rawNormals[idx]!.x
      sy += rawNormals[idx]!.y
    }
    const sl = Math.hypot(sx, sy) || 1
    normals[i] = { x: sx / sl, y: sy / sl }
  }

  const halfWidths: number[] = new Array(n)
  const dThetas: number[] = new Array(n)
  const localRadii: number[] = new Array(n)
  const denom = Math.max(1, n - 1)

  for (let i = 0; i < n; i++) {
    const p = pts[i]!
    const pPrev = pts[Math.max(0, i - 1)]!
    const pNext = pts[Math.min(n - 1, i + 1)]!

    const v1x = p.x - pPrev.x
    const v1y = p.y - pPrev.y
    const v2x = pNext.x - p.x
    const v2y = pNext.y - p.y
    const l1 = Math.hypot(v1x, v1y) || 0.001
    const l2 = Math.hypot(v2x, v2y) || 0.001
    const dTheta = Math.atan2(v1x * v2y - v1y * v2x, v1x * v2x + v1y * v2y)
    const kappa = Math.abs(dTheta) / Math.max(0.5, 0.5 * (l1 + l2))
    dThetas[i] = dTheta
    localRadii[i] = kappa > 1e-4 ? 1 / kappa : 9999
    const u = i / denom
    halfWidths[i] = baseWidth * 0.5 * computeNibFactor(angles[i]!) * computeEndTaper(u, closedBlend)
  }

  return { pts, normals, halfWidths, dThetas, localRadii }
}

/** Stamps a curvature-clamped variable-width polygon from a precomputed RibbonCenterline. */
export function buildPolygonFromCenterline(
  cl: RibbonCenterline,
  baseWidth: number,
  widthMult = 1.0,
  offsetNormal = 0,
): RibbonPolygon {
  const n = cl.pts.length
  if (n < 2) return { left: [], right: [] }
  const left: { x: number; y: number }[] = new Array(n)
  const right: { x: number; y: number }[] = new Array(n)
  const off = offsetNormal * baseWidth

  for (let i = 0; i < n; i++) {
    const p = cl.pts[i]!
    const norm = cl.normals[i]!
    const hw = cl.halfWidths[i]! * widthMult
    const clampedInner = Math.min(hw, 0.82 * cl.localRadii[i]!)
    const dTheta = cl.dThetas[i]!
    const hwLeft = dTheta > 0 ? clampedInner : hw
    const hwRight = dTheta < 0 ? clampedInner : hw

    const cx = p.x + norm.x * off
    const cy = p.y + norm.y * off
    left[i] = { x: cx + norm.x * hwLeft, y: cy + norm.y * hwLeft }
    right[i] = { x: cx - norm.x * hwRight, y: cy - norm.y * hwRight }
  }

  return { left, right }
}

/**
 * Computes a continuous variable-width calligraphic ribbon polygon with:
 * - 5-point smoothed tangent normals
 * - curvature-aware inner-offset clamping (<= 0.82 * localRadius) preventing bowties/creases
 * - pinched ends & hairline thick/thin contrast
 */
export function buildSmoothRibbonPolygon(
  pts: ThreadPoint[],
  baseWidth: number,
  widthMult = 1.0,
  offsetNormal = 0,
  closedBlend = 0,
): RibbonPolygon {
  if (pts.length < 2) return { left: [], right: [] }
  return buildPolygonFromCenterline(prepareRibbonCenterline(pts, baseWidth, closedBlend), baseWidth, widthMult, offsetNormal)
}
