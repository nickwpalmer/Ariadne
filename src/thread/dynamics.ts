import { lerp } from './math'
import type { ThreadPoint } from './types'

export type SecondOrderProfile = {
  /** Natural response frequency in Hz (higher = snappier). */
  f: number
  /** Damping ratio (<1 underdamped bounce, 1 critical, >1 overdamped calm settle). */
  zeta: number
  /** Initial velocity response (negative = anticipation pull-back, >0 = brisk/overshoot). */
  r: number
  /** Optional frequency multiplier at the leading end of a ribbon (u = 0). */
  leadMult?: number
  /** Optional frequency multiplier at the trailing end of a ribbon (u = 1). */
  tailMult?: number
  /** Maximum target step delta per frame (px or units) used for the derivative term. */
  maxStepPx?: number
  /** Hard velocity cap (px/s or units/s) preventing extreme spikes. */
  maxVel?: number
}

/** Curated second-order ODE personalities for Ariadne's Continuous Golden Ribbon. */
export const RIBBON_PROFILES = {
  /** Tracks the tip-first unspool bridge closely while building natural arrival momentum. */
  flight: { f: 4.2, zeta: 0.74, r: 0.65, leadMult: 1.14, tailMult: 0.86, maxStepPx: 140, maxVel: 2800 },
  /** Soft follow-through cushion immediately after a cross-room unspool completes. */
  settle: { f: 2.6, zeta: 0.74, r: 0.35, leadMult: 1.14, tailMult: 0.86, maxStepPx: 140, maxVel: 2400 },
  /** Same-family room morphs (e.g., header -> header, spine -> spine). */
  morph: { f: 2.35, zeta: 0.68, r: 0.55, leadMult: 1.18, tailMult: 0.82, maxStepPx: 140, maxVel: 2200 },
  /** Live anchor glides (Tasks tabs, Menu hover, scroll, and modal frame resizes). */
  anchor: { f: 2.75, zeta: 0.7, r: 0.45, leadMult: 1.15, tailMult: 0.85, maxStepPx: 120, maxVel: 2200 },
  /** Atlas LCA morphs with a poised shared trunk and expressive branching tail. */
  atlas: { f: 2.5, zeta: 0.68, r: 0.55, leadMult: 1.16, tailMult: 0.84, maxStepPx: 130, maxVel: 2200 },
  /** Slow floating morphs between Ambient mathematical curves. */
  ambient: { f: 1.1, zeta: 0.76, r: 0.25, leadMult: 1.15, tailMult: 0.85, maxStepPx: 140, maxVel: 1400 },
} as const satisfies Record<string, SecondOrderProfile>

export type RibbonProfileKey = keyof typeof RIBBON_PROFILES

export const WIDTH_PROFILE: SecondOrderProfile = { f: 2.8, zeta: 0.85, r: 0.2, maxStepPx: 24, maxVel: 240 }
export const HOME_PRESS_PROFILE: SecondOrderProfile = { f: 3.2, zeta: 0.66, r: 0.5, maxStepPx: 1, maxVel: 12 }
export const PLAYGROUND_HEAD_PROFILE: SecondOrderProfile = { f: 2.2, zeta: 0.62, r: 0.65, maxStepPx: 140, maxVel: 750 }
export const PLAYGROUND_TAIL_PROFILE: SecondOrderProfile = {
  f: 2.75,
  zeta: 0.62,
  r: 0.65,
  leadMult: 1.24,
  tailMult: 0.76,
  maxStepPx: 120,
  maxVel: 780,
}
export const PLAYGROUND_FLOURISH_PROFILE: SecondOrderProfile = {
  f: 2.4,
  zeta: 0.66,
  r: 0.45,
  leadMult: 1.16,
  tailMult: 0.84,
  maxStepPx: 140,
  maxVel: 820,
}

function clamp(v: number, lo: number, hi: number): number {
  return v < lo ? lo : v > hi ? hi : v
}

export type SecondOrderCoeffs = {
  k1: number
  k2: number
  k3: number
  k2Stable: number
  safeDt: number
}

/**
 * Computes t3ssel8r (2022) pole-clamped Second-Order Dynamics coefficients for
 * y + k1 * y' + k2 * y'' = x + k3 * x'.
 * Clamping k2 keeps semi-implicit Euler unconditionally stable on frame spikes.
 */
export function computeSecondOrderCoeffs(
  fRaw: number,
  zetaRaw: number,
  rRaw: number,
  dt: number,
): SecondOrderCoeffs {
  const f = Math.max(0.25, Number.isFinite(fRaw) ? fRaw : 2.0)
  const zeta = Math.max(0.15, Number.isFinite(zetaRaw) ? zetaRaw : 0.75)
  const r = clamp(Number.isFinite(rRaw) ? rRaw : 0, -2, 3)
  const safeDt = clamp(Number.isFinite(dt) ? dt : 0.016, 0.001, 0.05)
  const w = 2 * Math.PI * f
  const k1 = zeta / (Math.PI * f)
  const k2 = 1 / (w * w)
  const k3 = (r * zeta) / w
  const k2Stable = Math.max(k2, (safeDt * safeDt) / 2 + (safeDt * k1) / 2, safeDt * k1)
  return { k1, k2, k3, k2Stable, safeDt }
}

export type SecondOrderNode2D = {
  x: number
  y: number
  vx: number
  vy: number
  prevTx?: number
  prevTy?: number
}

/**
 * Advances a 2D point via pole-clamped semi-implicit Euler with framerate-invariant
 * target-step clamping (`step / dt`, so the frame-1 derivative impulse matches across 60/120 Hz).
 */
export function stepSecondOrder2D(
  node: SecondOrderNode2D,
  tx: number,
  ty: number,
  dt: number,
  f: number,
  zeta: number,
  r: number,
  maxStepPx = 140,
  maxVel = 2200,
): void {
  if (!Number.isFinite(tx) || !Number.isFinite(ty)) return
  const { k1, k3, k2Stable, safeDt } = computeSecondOrderCoeffs(f, zeta, r, dt)

  const prevTx = Number.isFinite(node.prevTx) ? node.prevTx! : tx
  const prevTy = Number.isFinite(node.prevTy) ? node.prevTy! : ty
  const stepX = clamp(tx - prevTx, -maxStepPx, maxStepPx)
  const stepY = clamp(ty - prevTy, -maxStepPx, maxStepPx)
  const tVx = stepX / safeDt
  const tVy = stepY / safeDt
  node.prevTx = tx
  node.prevTy = ty

  if (!Number.isFinite(node.x) || !Number.isFinite(node.vx)) {
    node.x = tx
    node.vx = 0
  }
  if (!Number.isFinite(node.y) || !Number.isFinite(node.vy)) {
    node.y = ty
    node.vy = 0
  }

  node.x += safeDt * node.vx
  node.y += safeDt * node.vy
  const ax = (tx + k3 * tVx - node.x - k1 * node.vx) / k2Stable
  const ay = (ty + k3 * tVy - node.y - k1 * node.vy) / k2Stable
  node.vx = clamp(node.vx + safeDt * ax, -maxVel, maxVel)
  node.vy = clamp(node.vy + safeDt * ay, -maxVel, maxVel)

  if (!Number.isFinite(node.x) || !Number.isFinite(node.vx)) {
    node.x = tx
    node.vx = 0
  }
  if (!Number.isFinite(node.y) || !Number.isFinite(node.vy)) {
    node.y = ty
    node.vy = 0
  }
}

/** Single-channel pole-clamped Second-Order Dynamics tracker (used for ribbon width and home press). */
export class SecondOrderScalar {
  public y: number
  public yd = 0
  public xp: number
  public target: number
  public settled = true

  constructor(initial = 0) {
    const v = Number.isFinite(initial) ? initial : 0
    this.y = v
    this.xp = v
    this.target = v
  }

  public snap(v: number): void {
    const safe = Number.isFinite(v) ? v : this.y
    this.y = safe
    this.yd = 0
    this.xp = safe
    this.target = safe
    this.settled = true
  }

  public syncPrevTarget(v: number): void {
    if (Number.isFinite(v)) this.xp = v
  }

  public isSettled(posEps = 0.02, velEps = 0.2): boolean {
    return (
      this.settled ||
      (Math.abs(this.y - this.target) <= posEps && Math.abs(this.yd) <= velEps)
    )
  }

  public step(
    dt: number,
    target: number,
    profile: SecondOrderProfile,
    posEps = 0.02,
    velEps = 0.2,
  ): boolean {
    if (!Number.isFinite(target)) return this.settled
    this.target = target
    const { k1, k3, k2Stable, safeDt } = computeSecondOrderCoeffs(profile.f, profile.zeta, profile.r, dt)
    const maxStep = profile.maxStepPx ?? 140
    const maxVel = profile.maxVel ?? 2200

    const stepDx = clamp(target - this.xp, -maxStep, maxStep)
    const xd = stepDx / safeDt
    this.xp = target

    this.y += safeDt * this.yd
    const ydd = (target + k3 * xd - this.y - k1 * this.yd) / k2Stable
    this.yd = clamp(this.yd + safeDt * ydd, -maxVel, maxVel)

    if (!Number.isFinite(this.y) || !Number.isFinite(this.yd)) {
      this.snap(target)
      return true
    }

    if (Math.abs(this.y - target) <= posEps && Math.abs(this.yd) <= velEps) {
      this.y = target
      this.yd = 0
      this.settled = true
      return true
    }

    this.settled = false
    return false
  }
}

/**
 * Vectorized Second-Order Dynamics solver over a fixed-count ribbon polyline.
 * Uses pre-allocated Float64Arrays and output ThreadPoint objects to stay GC-friendly at 60/120 Hz.
 */
export class SecondOrderRibbon {
  private count: number
  private x: Float64Array
  private y: Float64Array
  private vx: Float64Array
  private vy: Float64Array
  private prevTx: Float64Array
  private prevTy: Float64Array
  private layer: Float64Array
  private out: ThreadPoint[]
  private initialized = false
  private settled = true

  constructor(count: number) {
    this.count = Math.max(2, count)
    this.x = new Float64Array(this.count)
    this.y = new Float64Array(this.count)
    this.vx = new Float64Array(this.count)
    this.vy = new Float64Array(this.count)
    this.prevTx = new Float64Array(this.count)
    this.prevTy = new Float64Array(this.count)
    this.layer = new Float64Array(this.count)
    this.out = Array.from({ length: this.count }, () => ({ x: 0, y: 0, layer: 0 }))
  }

  private resize(nextCount: number): void {
    this.count = Math.max(2, nextCount)
    this.x = new Float64Array(this.count)
    this.y = new Float64Array(this.count)
    this.vx = new Float64Array(this.count)
    this.vy = new Float64Array(this.count)
    this.prevTx = new Float64Array(this.count)
    this.prevTy = new Float64Array(this.count)
    this.layer = new Float64Array(this.count)
    this.out = Array.from({ length: this.count }, () => ({ x: 0, y: 0, layer: 0 }))
  }

  public snap(pts: ThreadPoint[]): void {
    if (!pts.length) return
    if (pts.length !== this.count) this.resize(pts.length)
    for (let i = 0; i < this.count; i++) {
      const p = pts[i]!
      const px = Number.isFinite(p.x) ? p.x : 0
      const py = Number.isFinite(p.y) ? p.y : 0
      const pl = clamp(Number.isFinite(p.layer) ? p.layer : 0, 0, 1)
      this.x[i] = px
      this.y[i] = py
      this.vx[i] = 0
      this.vy[i] = 0
      this.prevTx[i] = px
      this.prevTy[i] = py
      this.layer[i] = pl
      const o = this.out[i]!
      o.x = px
      o.y = py
      o.layer = pl
    }
    this.initialized = true
    this.settled = true
  }

  /** Syncs previous target slots without zeroing velocities (avoids derivative spikes on bridge swaps). */
  public syncPrevTargets(pts: ThreadPoint[]): void {
    if (!this.initialized || pts.length !== this.count) return
    for (let i = 0; i < this.count; i++) {
      const p = pts[i]!
      if (Number.isFinite(p.x)) this.prevTx[i] = p.x
      if (Number.isFinite(p.y)) this.prevTy[i] = p.y
    }
  }

  public step(
    dt: number,
    targetPts: ThreadPoint[],
    profile: SecondOrderProfile,
    pivotU = 0,
    isMovingTarget = false,
  ): boolean {
    if (!targetPts.length) return true
    if (!this.initialized || targetPts.length !== this.count) {
      this.snap(targetPts)
      return true
    }

    const n = this.count
    const denom = Math.max(1, n - 1)
    const safeDt = clamp(Number.isFinite(dt) ? dt : 0.016, 0.001, 0.05)
    const leadMult = profile.leadMult ?? 1.15
    const tailMult = profile.tailMult ?? 0.85
    const maxStepPx = profile.maxStepPx ?? 140
    const maxVel = profile.maxVel ?? 2200
    const layerBlend = Math.min(1, safeDt * 14)
    const usePivot = pivotU > 0.001

    let maxErrSq = 0
    let maxVelSq = 0

    for (let i = 0; i < n; i++) {
      const t = targetPts[i]!
      const tx = Number.isFinite(t.x) ? t.x : this.x[i]!
      const ty = Number.isFinite(t.y) ? t.y : this.y[i]!
      const tl = clamp(Number.isFinite(t.layer) ? t.layer : 0, 0, 1)
      const u = i / denom

      let f: number
      let zeta: number
      let r: number
      if (usePivot && u <= pivotU) {
        // Keep shared Atlas trunk poised and tightly locked while its branching tail glides
        f = profile.f * 1.45
        zeta = Math.max(0.92, profile.zeta)
        r = Math.min(0.25, profile.r)
      } else {
        const localU = usePivot ? (u - pivotU) / Math.max(0.1, 1 - pivotU) : u
        f = profile.f * lerp(leadMult, tailMult, localU)
        zeta = profile.zeta
        r = profile.r
      }

      const { k1, k3, k2Stable } = computeSecondOrderCoeffs(f, zeta, r, safeDt)
      const stepX = clamp(tx - this.prevTx[i]!, -maxStepPx, maxStepPx)
      const stepY = clamp(ty - this.prevTy[i]!, -maxStepPx, maxStepPx)
      const tVx = stepX / safeDt
      const tVy = stepY / safeDt
      this.prevTx[i] = tx
      this.prevTy[i] = ty

      let px = this.x[i]! + safeDt * this.vx[i]!
      let py = this.y[i]! + safeDt * this.vy[i]!
      const ax = (tx + k3 * tVx - px - k1 * this.vx[i]!) / k2Stable
      const ay = (ty + k3 * tVy - py - k1 * this.vy[i]!) / k2Stable
      let vx = clamp(this.vx[i]! + safeDt * ax, -maxVel, maxVel)
      let vy = clamp(this.vy[i]! + safeDt * ay, -maxVel, maxVel)

      if (!Number.isFinite(px) || !Number.isFinite(vx)) {
        px = tx
        vx = 0
      }
      if (!Number.isFinite(py) || !Number.isFinite(vy)) {
        py = ty
        vy = 0
      }

      this.x[i] = px
      this.y[i] = py
      this.vx[i] = vx
      this.vy[i] = vy
      const nextL = clamp(lerp(this.layer[i]!, tl, layerBlend), 0, 1)
      this.layer[i] = nextL

      const ex = tx - px
      const ey = ty - py
      const errSq = ex * ex + ey * ey
      const velSq = vx * vx + vy * vy
      if (errSq > maxErrSq) maxErrSq = errSq
      if (velSq > maxVelSq) maxVelSq = velSq
    }

    if (!isMovingTarget && maxErrSq < 0.04 && maxVelSq < 2.25) {
      for (let i = 0; i < n; i++) {
        const t = targetPts[i]!
        const tx = Number.isFinite(t.x) ? t.x : this.x[i]!
        const ty = Number.isFinite(t.y) ? t.y : this.y[i]!
        const tl = clamp(Number.isFinite(t.layer) ? t.layer : 0, 0, 1)
        this.x[i] = tx
        this.y[i] = ty
        this.vx[i] = 0
        this.vy[i] = 0
        this.prevTx[i] = tx
        this.prevTy[i] = ty
        this.layer[i] = tl
        const o = this.out[i]!
        o.x = tx
        o.y = ty
        o.layer = tl
      }
      this.settled = true
      return true
    }

    for (let i = 0; i < n; i++) {
      const o = this.out[i]!
      o.x = this.x[i]!
      o.y = this.y[i]!
      o.layer = this.layer[i]!
    }
    this.settled = false
    return false
  }

  public getPoints(): ThreadPoint[] {
    return this.out
  }

  public isSettled(): boolean {
    return this.settled
  }
}
