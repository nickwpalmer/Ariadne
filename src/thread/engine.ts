import {
  RESAMPLE_COUNT,
  buildArc,
  makeAtlasPathPose,
  makeHeaderPose,
  makeHomeAPose,
  makeModalFlourishPose,
  makeSidebarPose,
  sampleArc,
  sampleChain,
  smoothEase,
  type ArcTable,
} from './poses'
import { getThreadSnapshot } from './store'
import type { PoseResult, ThreadPoint } from './types'

type Crossing = { fi: number; bj: number; sinT: number }

/**
 * Ariadne v5.1 framework-free 2D Calligraphic Gold renderer.
 * Preserves both approved v5.1 fixes:
 *  1) Single continuous path inked once + masked crossing patches (no broken "A" seam).
 *  2) Tip-first flight stays sleek when moving to a much wider role, unfurling AFTER arrival.
 */
export class CalligraphicEngine {
  private canvas: HTMLCanvasElement
  private ctx: CanvasRenderingContext2D
  private occ: HTMLCanvasElement
  private octx: CanvasRenderingContext2D

  private W = 1280
  private H = 800
  private DPR = 1
  private clock = 0
  private lastTime = performance.now()
  private rafId: number | null = null
  private destroyed = false
  private reducedMotion = matchMedia('(prefers-reduced-motion: reduce)')
  private isDark = true

  private pointer = { x: 0.45, y: 0.35, inSidebar: false, sideY: 0.35 }
  private prevAtlasPath: string[] = []

  private pose: ThreadPoint[] = []
  private poseKey = ''
  private poseRole = ''
  private width = 24
  private targetWidth = 24

  private flying = false
  private track: ArcTable | null = null
  private oldLen = 0
  private newLen = 0
  private totalLen = 0
  private flightT = 0
  private flightDur = 0.84
  private flightFromW = 24
  private travelW = 24
  private unfurlPending = false
  private unfurling = false
  private unfurlT = 0
  private unfurlDur = 0.6
  private unfurlFrom = 24

  private morphing = false
  private morphFrom: ThreadPoint[] = []
  private morphTo: ThreadPoint[] = []
  private morphPivotU = 0
  private morphT = 0
  private morphDur = 0.52

  private hoverRipple = 0
  private hoverY = 0.35

  private cachedCrossingsKey = ''
  private cachedCrossings: Crossing[] = []
  private crossingsDirty = true

  constructor(canvas: HTMLCanvasElement) {
    this.canvas = canvas
    const ctx = canvas.getContext('2d')
    if (!ctx) throw new Error('2D canvas unavailable')
    this.ctx = ctx
    this.occ = document.createElement('canvas')
    const octx = this.occ.getContext('2d')
    if (!octx) throw new Error('Offscreen 2D canvas unavailable')
    this.octx = octx

    this.syncTheme()
    this.resize()
    this.syncPose(true)
    this.startOrRenderSingle()
  }

  public syncTheme() {
    this.isDark = document.documentElement.dataset.theme !== 'light'
    this.renderSingleIfStopped()
  }

  public resize() {
    const r = this.canvas.getBoundingClientRect()
    this.W = Math.max(280, r.width || window.innerWidth)
    this.H = Math.max(320, r.height || window.innerHeight)
    this.DPR = Math.min(window.devicePixelRatio || 1, 2)
    this.canvas.width = Math.round(this.W * this.DPR)
    this.canvas.height = Math.round(this.H * this.DPR)
    this.ctx.setTransform(this.DPR, 0, 0, this.DPR, 0, 0)
    this.crossingsDirty = true
    this.syncPose(true)
    this.renderSingleIfStopped()
  }

  public setPointer(clientX: number, clientY: number) {
    this.pointer.x = Math.max(0, Math.min(1, clientX / Math.max(1, this.W)))
    this.pointer.y = Math.max(0, Math.min(1, clientY / Math.max(1, this.H)))
    const sideW = this.getSidebarWidth()
    this.pointer.inSidebar = !this.isMobile() && clientX < sideW + 12
    if (this.pointer.inSidebar) this.pointer.sideY = this.pointer.y
    this.renderSingleIfStopped()
  }

  public clearPointer() {
    this.pointer.inSidebar = false
  }

  public handleVisibilityChange() {
    if (document.hidden) {
      this.stopLoop()
    } else {
      this.lastTime = performance.now()
      this.startOrRenderSingle()
    }
  }

  public handleStateChange() {
    this.syncPose(false)
    this.startOrRenderSingle()
  }

  /** Updates anchor geometry (e.g., during Home scroll or Atlas horizontal pan) without re-triggering flight. */
  public refreshAnchors() {
    const next = this.computeDesiredPose()
    if (!next) {
      this.pose = []
      this.crossingsDirty = true
      this.renderSingleIfStopped()
      return
    }
    if (next.key === this.poseKey && !this.flying && !this.morphing) {
      if (Math.abs(this.poseSpan(next.pts) - this.poseSpan(this.pose)) > 1) {
        this.crossingsDirty = true
      }
      this.pose = next.pts
      this.targetWidth = next.width
    } else if (next.key !== this.poseKey) {
      // Never launch a tip-first flight animation mid-scroll/pan; snap anchor geometry cleanly.
      this.syncPose(true)
    }
    this.renderSingleIfStopped()
  }

  private poseSpan(pts: ThreadPoint[]): number {
    if (pts.length < 2) return 0
    const a = pts[0]!
    const b = pts[pts.length - 1]!
    return Math.hypot(b.x - a.x, b.y - a.y)
  }

  public destroy() {
    this.destroyed = true
    this.stopLoop()
  }

  private isMobile(): boolean {
    return this.W < 700 || this.H < 500
  }

  private getSidebarWidth(): number {
    if (this.isMobile()) return 0
    const side = document.querySelector<HTMLElement>('.side')
    if (side) {
      const w = side.getBoundingClientRect().width
      if (w > 20) return w
    }
    return 248
  }

  private isStaticMode(): boolean {
    return this.reducedMotion.matches || getThreadSnapshot().paused
  }

  private computeDesiredPose(): PoseResult | null {
    const snap = getThreadSnapshot()
    const isMob = this.isMobile()
    const sideW = this.getSidebarWidth()

    if (snap.modal) {
      return makeModalFlourishPose(this.W, this.H, isMob, snap.modal.el, snap.modal.key)
    }
    if (snap.base.role === 'hidden') return null
    if (snap.base.role === 'home') return makeHomeAPose(this.W, this.H, isMob, sideW)
    if (snap.base.role === 'tasks') return makeSidebarPose(this.W, this.H, isMob, sideW)
    if (snap.base.role === 'atlas') return makeAtlasPathPose(this.W, this.H, isMob, sideW, snap.base.atlasPath)
    return makeHeaderPose(this.W, this.H, isMob, sideW, snap.base.key)
  }

  private syncPose(instant: boolean) {
    const next = this.computeDesiredPose()
    if (!next) {
      this.pose = []
      this.poseKey = 'hidden'
      this.poseRole = 'hidden'
      this.crossingsDirty = true
      return
    }

    if (instant || !this.pose.length || this.isStaticMode()) {
      this.pose = next.pts
      this.poseKey = next.key
      this.poseRole = next.role
      this.width = next.width
      this.targetWidth = next.width
      this.flying = false
      this.morphing = false
      this.unfurling = false
      this.unfurlPending = false
      this.crossingsDirty = true
      if (next.atlasPath) this.prevAtlasPath = next.atlasPath
      return
    }

    if (next.key === this.poseKey) {
      if (Math.abs(this.poseSpan(next.pts) - this.poseSpan(this.pose)) > 1) {
        this.crossingsDirty = true
      }
      this.pose = next.pts
      this.targetWidth = next.width
      return
    }

    const curPts = this.getCurrentPoints()
    const wasHdr = this.poseKey.startsWith('hdr:')
    const isHdr = next.key.startsWith('hdr:')
    const wasAtlas = this.poseKey.startsWith('atlas:')
    const isAtlas = next.key.startsWith('atlas:')

    this.poseKey = next.key
    this.poseRole = next.role
    this.pose = next.pts
    this.targetWidth = next.width
    this.crossingsDirty = true

    if (wasHdr && isHdr) {
      this.flying = false
      this.unfurling = false
      this.unfurlPending = false
      this.morphing = true
      this.morphFrom = curPts
      this.morphTo = next.pts
      this.morphPivotU = 0
      this.morphT = 0
      this.morphDur = 0.5
      return
    }

    if (wasAtlas && isAtlas) {
      const nextPath = next.atlasPath ?? []
      let shared = 0
      const maxShared = Math.min(this.prevAtlasPath.length, nextPath.length)
      while (shared < maxShared && this.prevAtlasPath[shared] === nextPath[shared]) shared++
      const denom = Math.max(1, Math.max(this.prevAtlasPath.length, nextPath.length) - 1)
      this.prevAtlasPath = nextPath

      this.flying = false
      this.unfurling = false
      this.unfurlPending = false
      this.morphing = true
      this.morphFrom = curPts
      this.morphTo = next.pts
      this.morphPivotU = Math.max(0, (shared - 1) / denom)
      this.morphT = 0
      this.morphDur = 0.52
      return
    }

    if (next.atlasPath) this.prevAtlasPath = next.atlasPath
    this.launchTipFirstFlight(curPts, next.pts)
  }

  private launchTipFirstFlight(oldPts: ThreadPoint[], newPts: ThreadPoint[]) {
    const oldEnd = oldPts[oldPts.length - 1]!
    const oldPrev = oldPts[Math.max(0, oldPts.length - 3)]!
    const newStart = newPts[0]!
    const newNext = newPts[Math.min(newPts.length - 1, 2)]!

    const outDx = oldEnd.x - oldPrev.x
    const outDy = oldEnd.y - oldPrev.y
    const outL = Math.hypot(outDx, outDy) || 1
    const inDx = newNext.x - newStart.x
    const inDy = newNext.y - newStart.y
    const inL = Math.hypot(inDx, inDy) || 1

    const dist = Math.hypot(newStart.x - oldEnd.x, newStart.y - oldEnd.y)
    const handle = Math.min(200, Math.max(65, dist * 0.42))
    const perpX = -(newStart.y - oldEnd.y) / (dist || 1)
    const perpY = (newStart.x - oldEnd.x) / (dist || 1)
    const lift = Math.min(68, dist * 0.14)

    const bridgeRaw = sampleChain(
      [
        [
          { x: oldEnd.x, y: oldEnd.y, l: oldEnd.layer },
          { x: oldEnd.x + (outDx / outL) * handle + perpX * lift, y: oldEnd.y + (outDy / outL) * handle + perpY * lift, l: 0.5 },
          { x: newStart.x - (inDx / inL) * handle - perpX * lift * 0.35, y: newStart.y - (inDy / inL) * handle - perpY * lift * 0.35, l: 0.5 },
          { x: newStart.x, y: newStart.y, l: newStart.layer },
        ],
      ],
      30,
    )

    const combined: ThreadPoint[] = [
      ...oldPts.map((p) => ({ x: p.x, y: p.y, layer: p.layer })),
      ...bridgeRaw.slice(1, -1).map((p) => ({ x: p.x, y: p.y, layer: p.layer })),
      ...newPts.map((p) => ({ x: p.x, y: p.y, layer: p.layer })),
    ]

    this.track = buildArc(combined)
    this.oldLen = buildArc(oldPts).total
    this.newLen = buildArc(newPts).total
    this.totalLen = this.track.total
    this.flying = true
    this.morphing = false
    this.flightT = 0
    // v5.1: travel sleek when transitioning to a much wider band, then unfurl AFTER landing.
    this.flightFromW = this.width
    this.unfurling = false
    this.unfurlPending = this.targetWidth > this.width * 1.6
    this.travelW = Math.min(this.width, this.targetWidth) * 1.1
    this.flightDur = this.unfurlPending ? 0.98 : 0.84
  }

  private getCurrentPoints(): ThreadPoint[] {
    if (this.flying && this.track) {
      const p = smoothEase(this.flightT / this.flightDur)
      const len = this.oldLen + (this.newLen - this.oldLen) * p
      const head = this.oldLen + (this.totalLen - this.oldLen) * p
      const tail = Math.max(0, head - len)
      const out: ThreadPoint[] = []
      for (let i = 0; i < RESAMPLE_COUNT; i++) {
        out.push(sampleArc(this.track, tail + (i / (RESAMPLE_COUNT - 1)) * (head - tail)))
      }
      return out
    }
    if (this.morphing && this.morphFrom.length === RESAMPLE_COUNT && this.morphTo.length === RESAMPLE_COUNT) {
      const baseP = smoothEase(this.morphT / this.morphDur)
      const out: ThreadPoint[] = []
      for (let i = 0; i < RESAMPLE_COUNT; i++) {
        const u = i / (RESAMPLE_COUNT - 1)
        const lag = Math.max(0, (u - this.morphPivotU) * 0.2)
        const p = smoothEase(Math.min(1, Math.max(0, (baseP - lag) / Math.max(0.25, 1 - lag))))
        const a = this.morphFrom[i]!
        const b = this.morphTo[i]!
        out.push({
          x: a.x + (b.x - a.x) * p,
          y: a.y + (b.y - a.y) * p,
          layer: a.layer + (b.layer - a.layer) * p,
        })
      }
      return out
    }

    const isSide = this.poseKey.startsWith('side:')
    const isMob = this.isMobile()
    const amp = this.isStaticMode() ? 0 : isSide ? 4.2 : 1.7
    return this.pose.map((pt, i) => {
      const u = i / Math.max(1, this.pose.length - 1)
      const distFromMouse = isSide && !isMob ? Math.exp(-Math.pow((u - this.hoverY) / 0.18, 2)) : 0
      const hoverPushX = distFromMouse * this.hoverRipple * 22
      const bx = isSide ? Math.sin(u * 4.4 - this.clock * 1.1) * amp + hoverPushX : Math.cos(u * 3.0 - this.clock * 0.7) * (amp * 0.45)
      const by = isSide ? 0 : Math.sin(u * 4.0 - this.clock * 0.95) * amp
      return { x: pt.x + bx, y: pt.y + by, layer: pt.layer }
    })
  }

  private traceSmoothPath(c: CanvasRenderingContext2D, pts: ThreadPoint[], startIdx: number, endIdx: number) {
    c.beginPath()
    c.moveTo(pts[startIdx]!.x, pts[startIdx]!.y)
    for (let i = startIdx + 1; i < endIdx; i++) {
      const xc = (pts[i]!.x + pts[i + 1]!.x) * 0.5
      const yc = (pts[i]!.y + pts[i + 1]!.y) * 0.5
      c.quadraticCurveTo(pts[i]!.x, pts[i]!.y, xc, yc)
    }
    c.lineTo(pts[endIdx]!.x, pts[endIdx]!.y)
  }

  private traceWindow(c: CanvasRenderingContext2D, pts: ThreadPoint[], s: number, e: number, begin = true) {
    if (begin) c.beginPath()
    c.moveTo((pts[s]!.x + pts[s + 1]!.x) * 0.5, (pts[s]!.y + pts[s + 1]!.y) * 0.5)
    for (let i = s + 1; i < e; i++) {
      c.quadraticCurveTo(pts[i]!.x, pts[i]!.y, (pts[i]!.x + pts[i + 1]!.x) * 0.5, (pts[i]!.y + pts[i + 1]!.y) * 0.5)
    }
  }

  private makeInks() {
    const isDark = this.isDark
    const gx0 = this.W * (0.12 + this.pointer.x * 0.24)
    const gy0 = this.H * (0.08 + this.pointer.y * 0.22)
    const gx1 = this.W * (0.88 - this.pointer.x * 0.16)
    const gy1 = this.H * (0.92 - this.pointer.y * 0.16)

    const g = this.ctx.createLinearGradient(gx0, gy0, gx1, gy1)
    g.addColorStop(0.0, isDark ? '#fff3c4' : '#f7dc84')
    g.addColorStop(0.28, isDark ? '#f2c85b' : '#e0aa32')
    g.addColorStop(0.62, isDark ? '#d99e28' : '#c68618')
    g.addColorStop(1.0, isDark ? '#a86c10' : '#9c620b')

    const shine = this.ctx.createLinearGradient(gx0, gy0, gx1, gy1)
    shine.addColorStop(0.0, 'rgba(255, 252, 234, 0.88)')
    shine.addColorStop(0.45, 'rgba(255, 244, 200, 0.52)')
    shine.addColorStop(0.75, 'rgba(255, 250, 224, 0.82)')
    shine.addColorStop(1.0, 'rgba(255, 236, 174, 0.36)')
    return { isDark, g, shine }
  }

  private inkHighlights(
    pts: ThreadPoint[],
    s: number,
    e: number,
    lw: number,
    shine: CanvasGradient,
    cap: CanvasLineCap,
    windowed: boolean,
    opacity = 1,
  ) {
    const ctx = this.ctx
    ctx.save()
    ctx.lineCap = cap
    ctx.lineJoin = 'round'
    ctx.globalAlpha = 0.52 * opacity
    ctx.strokeStyle = shine
    ctx.lineWidth = Math.max(3, lw * 0.26)
    if (windowed) this.traceWindow(ctx, pts, s, e)
    else this.traceSmoothPath(ctx, pts, s, e)
    ctx.stroke()

    ctx.globalAlpha = 0.42 * opacity
    ctx.strokeStyle = '#fffdf0'
    ctx.lineWidth = Math.max(1.5, lw * 0.085)
    if (windowed) this.traceWindow(ctx, pts, s, e)
    else this.traceSmoothPath(ctx, pts, s, e)
    ctx.stroke()
    ctx.restore()
  }

  private findCrossings(pts: ThreadPoint[]): Crossing[] {
    const M = pts.length
    const hits: Crossing[] = []
    for (let i = 1; i < M - 2; i++) {
      if (pts[i]!.layer < 0.5) continue
      const a = pts[i]!
      const b = pts[i + 1]!
      for (let j = 1; j < M - 2; j++) {
        if (pts[j]!.layer >= 0.5 || Math.abs(i - j) < 8) continue
        const c = pts[j]!
        const d = pts[j + 1]!
        const r1x = b.x - a.x
        const r1y = b.y - a.y
        const r2x = d.x - c.x
        const r2y = d.y - c.y
        const den = r1x * r2y - r1y * r2x
        if (Math.abs(den) < 1e-9) continue
        const qx = c.x - a.x
        const qy = c.y - a.y
        const t = (qx * r2y - qy * r2x) / den
        const u = (qx * r1y - qy * r1x) / den
        if (t < 0 || t > 1 || u < 0 || u > 1) continue
        if (hits.some((h) => Math.abs(h.fi - i) < 6 && Math.abs(h.bj - j) < 6)) continue
        const sinT = Math.abs(den) / ((Math.hypot(r1x, r1y) * Math.hypot(r2x, r2y)) || 1)
        hits.push({ fi: i, bj: j, sinT })
      }
    }
    return hits
  }

  private windowAround(pts: ThreadPoint[], idx: number, reach: number): [number, number] {
    const M = pts.length
    let s = idx
    let acc = 0
    while (s > 1 && acc < reach) {
      acc += Math.hypot(pts[s]!.x - pts[s - 1]!.x, pts[s]!.y - pts[s - 1]!.y)
      s--
    }
    let e = idx + 1
    acc = 0
    while (e < M - 1 && acc < reach) {
      acc += Math.hypot(pts[e + 1]!.x - pts[e]!.x, pts[e + 1]!.y - pts[e]!.y)
      e++
    }
    return [Math.max(1, Math.min(s, M - 3)), Math.min(M - 1, Math.max(e, s + 2))]
  }

  private drawCrossingPatches(pts: ThreadPoint[], lw: number, inks: { isDark: boolean; g: CanvasGradient; shine: CanvasGradient }) {
    const cacheKey = `${this.poseKey}:${this.W}x${this.H}:${pts.length}`
    let hits: Crossing[]
    if (this.flying || this.morphing || this.crossingsDirty || this.cachedCrossingsKey !== cacheKey) {
      hits = this.findCrossings(pts)
      if (!this.flying && !this.morphing) {
        this.cachedCrossings = hits
        this.cachedCrossingsKey = cacheKey
        this.crossingsDirty = false
      }
    } else {
      hits = this.cachedCrossings
    }
    if (!hits.length) return

    if (this.occ.width !== this.canvas.width || this.occ.height !== this.canvas.height) {
      this.occ.width = this.canvas.width
      this.occ.height = this.canvas.height
    }
    const octx = this.octx
    octx.setTransform(1, 0, 0, 1, 0, 0)
    octx.globalCompositeOperation = 'source-over'
    octx.clearRect(0, 0, this.occ.width, this.occ.height)
    octx.setTransform(this.DPR, 0, 0, this.DPR, 0, 0)

    const fronts: [number, number][] = []
    const backs: [number, number][] = []
    for (const h of hits) {
      backs.push(this.windowAround(pts, h.bj, lw * 2.4))
      const reach = (lw * 0.5) / Math.max(0.3, h.sinT) + lw * 0.75
      fronts.push(this.windowAround(pts, h.fi, reach))
    }

    // Layered soft contact shadow (universal Safari/WKWebView/Silk replacement for ctx.filter blur)
    const shadowLayers: [number, number][] = inks.isDark
      ? [
          [1.48, 0.16],
          [1.24, 0.24],
          [1.06, 0.34],
          [0.9, 0.26],
        ]
      : [
          [1.48, 0.09],
          [1.24, 0.14],
          [1.06, 0.2],
          [0.9, 0.16],
        ]
    octx.save()
    octx.translate(0, lw * 0.16)
    octx.lineCap = 'round'
    octx.lineJoin = 'round'
    octx.beginPath()
    for (const [fs, fe] of fronts) this.traceWindow(octx, pts, fs, fe, false)
    for (const [scale, a] of shadowLayers) {
      octx.strokeStyle = inks.isDark ? `rgba(2, 6, 16, ${a})` : `rgba(92, 58, 8, ${a})`
      octx.lineWidth = lw * scale
      octx.stroke()
    }
    octx.restore()

    // Clip the layered soft shadow strictly to the under-strand silhouette
    octx.globalCompositeOperation = 'destination-in'
    octx.lineCap = 'butt'
    octx.lineJoin = 'round'
    octx.strokeStyle = '#000'
    octx.lineWidth = lw
    octx.beginPath()
    for (const [bs, be] of backs) this.traceWindow(octx, pts, bs, be, false)
    octx.stroke()
    octx.globalCompositeOperation = 'source-over'

    const ctx = this.ctx
    ctx.save()
    ctx.setTransform(1, 0, 0, 1, 0, 0)
    ctx.globalAlpha = 1
    ctx.drawImage(this.occ, 0, 0)
    ctx.restore()

    fronts.sort((a, b) => a[0] - b[0])
    const merged: [number, number][] = []
    for (const w of fronts) {
      const lastW = merged[merged.length - 1]
      if (lastW && w[0] <= lastW[1]) lastW[1] = Math.max(lastW[1], w[1])
      else merged.push([w[0], w[1]])
    }
    for (const [fs, fe] of merged) {
      ctx.save()
      ctx.globalAlpha = 1
      ctx.lineCap = 'butt'
      ctx.lineJoin = 'round'
      ctx.strokeStyle = inks.g
      ctx.lineWidth = lw
      this.traceWindow(ctx, pts, fs, fe)
      ctx.stroke()
      ctx.restore()
      this.inkHighlights(pts, fs, fe, lw, inks.shine, 'butt', true)
    }
  }

  private drawFrame(dt: number) {
    if (this.destroyed || document.hidden) return
    const ctx = this.ctx
    ctx.clearRect(0, 0, this.W, this.H)
    if (!this.pose.length) return

    if (this.flying) {
      this.flightT += dt
      if (this.flightT >= this.flightDur) {
        this.flying = false
        if (this.unfurlPending) {
          this.unfurlPending = false
          this.unfurling = true
          this.unfurlT = 0
          this.unfurlFrom = this.width
        }
      }
    }
    if (this.morphing) {
      this.morphT += dt
      if (this.morphT >= this.morphDur) this.morphing = false
    }

    if (this.flying && this.unfurlPending) {
      const p = Math.min(1, this.flightT / this.flightDur)
      this.width = this.flightFromW + (this.travelW - this.flightFromW) * smoothEase(Math.min(1, p / 0.3))
    } else if (this.unfurling) {
      this.unfurlT += dt
      const q = Math.min(1, this.unfurlT / this.unfurlDur)
      const e = 0.5 - 0.5 * Math.cos(Math.PI * q)
      this.width = this.unfurlFrom + (this.targetWidth - this.unfurlFrom) * e
      if (q >= 1) this.unfurling = false
    } else {
      this.width += (this.targetWidth - this.width) * Math.min(1, dt * 6.5)
    }

    const targetRipple = this.pointer.inSidebar && this.poseRole === 'tasks' && !getThreadSnapshot().modal ? 1 : 0
    this.hoverRipple += (targetRipple - this.hoverRipple) * Math.min(1, dt * 6.0)
    this.hoverY += (this.pointer.sideY - this.hoverY) * Math.min(1, dt * 8.0)

    const pts = this.getCurrentPoints()
    if (pts.length < 4) return

    const inks = this.makeInks()
    const isBackdrop = this.poseKey.startsWith('side:') || this.poseKey.startsWith('hdr:')
    const alpha = isBackdrop ? (inks.isDark ? 0.84 : 0.86) : 1.0
    const last = pts.length - 1

    // Pass 1: Soft warm ambient glow via concentric semi-transparent strokes (universal Safari/WKWebView/Silk replacement for ctx.filter blur)
    ctx.save()
    const glowBase = inks.isDark ? 0.25 : 0.16
    ctx.lineCap = 'round'
    ctx.lineJoin = 'round'
    ctx.strokeStyle = '#ebc052'
    this.traceSmoothPath(ctx, pts, 0, last)
    ctx.globalAlpha = glowBase * 0.18
    ctx.lineWidth = this.width * 2.08
    ctx.stroke()
    ctx.globalAlpha = glowBase * 0.28
    ctx.lineWidth = this.width * 1.76
    ctx.stroke()
    ctx.globalAlpha = glowBase * 0.36
    ctx.lineWidth = this.width * 1.5
    ctx.stroke()
    ctx.globalAlpha = glowBase * 0.42
    ctx.lineWidth = this.width * 1.28
    ctx.stroke()
    ctx.restore()

    // Pass 2: Bold primary calligraphic gold body
    ctx.save()
    ctx.globalAlpha = alpha
    ctx.lineCap = 'round'
    ctx.lineJoin = 'round'
    ctx.shadowColor = inks.isDark ? 'rgba(2, 6, 16, 0.58)' : 'rgba(98, 64, 12, 0.26)'
    ctx.shadowBlur = 18
    ctx.shadowOffsetY = 8
    ctx.strokeStyle = inks.g
    ctx.lineWidth = this.width
    this.traceSmoothPath(ctx, pts, 0, last)
    ctx.stroke()
    ctx.restore()

    // Passes 3 & 4: Champagne satin inner band + crisp specular crest (scaled by backdrop alpha)
    this.inkHighlights(pts, 0, last, this.width, inks.shine, 'round', false, alpha)

    // Seamless depth at self-crossings (opaque foreground poses like Home "A" and modal flourish)
    if (alpha >= 0.995) this.drawCrossingPatches(pts, this.width, inks)
  }

  private tick = (now: number) => {
    if (this.destroyed || document.hidden) {
      this.rafId = null
      return
    }
    const dt = Math.min(0.04, Math.max(0.001, (now - this.lastTime) / 1000))
    this.lastTime = now
    if (!this.isStaticMode()) this.clock += dt
    this.drawFrame(dt)
    if (this.isStaticMode()) {
      this.rafId = null
      return
    }
    this.rafId = requestAnimationFrame(this.tick)
  }

  private startOrRenderSingle() {
    if (this.destroyed) return
    if (document.hidden) {
      this.stopLoop()
      return
    }
    if (this.isStaticMode()) {
      this.stopLoop()
      this.drawFrame(0.016)
      return
    }
    if (this.rafId == null) {
      this.lastTime = performance.now()
      this.rafId = requestAnimationFrame(this.tick)
    }
  }

  private renderSingleIfStopped() {
    if (this.rafId == null && !this.destroyed && !document.hidden) {
      this.drawFrame(0.016)
    }
  }

  private stopLoop() {
    if (this.rafId != null) {
      cancelAnimationFrame(this.rafId)
      this.rafId = null
    }
  }
}
