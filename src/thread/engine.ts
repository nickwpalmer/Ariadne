import {
  RESAMPLE_COUNT,
  buildArc,
  makeAmbientPose,
  makeAtlasPathPose,
  makeFramePose,
  makeHeaderPose,
  makeHomeAPose,
  makeHorizonPose,
  makeSidebarPose,
  makeSpinePose,
  resample,
  sampleArc,
  sampleChain,
  smoothEase,
  type ArcTable,
} from './poses'
import {
  getThreadHomePress,
  getThreadSnapshot,
  subscribePlaygroundTap,
  subscribePlaygroundTarget,
  subscribeThreadHomePress,
  subscribeThreadShimmer,
} from './store'
import type { PoseResult, ThreadPoint } from './types'

type Crossing = { fi: number; bj: number; sinT: number }
type PgNode = { x: number; y: number; vx: number; vy: number }

const PG_NODES = 48

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t
}

function lerpHex(darkHex: string, lightHex: string, darkMix: number): string {
  const parse = (h: string) => {
    const n = parseInt(h.slice(1), 16)
    return [(n >> 16) & 255, (n >> 8) & 255, n & 255]
  }
  const [dr, dg, db] = parse(darkHex)
  const [lr, lg, lb] = parse(lightHex)
  const r = Math.round(lerp(lr, dr, darkMix))
  const g = Math.round(lerp(lg, dg, darkMix))
  const b = Math.round(lerp(lb, db, darkMix))
  return `rgb(${r},${g},${b})`
}

/**
 * Ariadne v5.4 framework-free 2D Luminous Calligraphic Gold renderer.
 * - Single continuous Path2D inked cleanly + dirty-rect masked crossing patches.
 * - Zero ctx.filter or ctx.shadowBlur (2-pass offset shadow + concentric aureole).
 * - Tip-first flight stays sleek when moving to a much wider role, unfurling AFTER arrival.
 * - Liquid Daylight/Night ink interpolation, Home "A" press charge, & idle frame pacing.
 */
export class CalligraphicEngine {
  private canvas: HTMLCanvasElement
  private ctx: CanvasRenderingContext2D
  private occ: HTMLCanvasElement
  private octx: CanvasRenderingContext2D

  private W = 1280
  private H = 800
  private DPR = 1
  private sideW = 248
  private clock = 0
  private lastTime = performance.now()
  private lastDrawAt = 0
  private lastPtrMoveAt = 0
  private rafId: number | null = null
  private destroyed = false
  private reducedMotion = matchMedia('(prefers-reduced-motion: reduce)')
  private isDark = true
  private darkMix = 1
  private themeInitialized = false

  private pointer = { x: 0.45, y: 0.35, px: 576, py: 280, inSidebar: false, sideY: 0.35, active: false }
  private smoothPtr = { x: 0.45, y: 0.35, px: 576, py: 280, influence: 0 }
  private prevAtlasPath: string[] = []

  private pose: ThreadPoint[] = []
  private workPts: ThreadPoint[] = Array.from({ length: RESAMPLE_COUNT }, () => ({ x: 0, y: 0, layer: 0 }))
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
  private homePress = 0
  private homePressTarget = 0

  // Playground / pet mode state
  private inPlayground = false
  private pgNodes: PgNode[] = []
  private pgTarget = { x: 640, y: 400 }
  private pgRestClock = 0
  private pgTapPulse = 0
  private pgTapOrigin = 0
  private unsubPgTarget: () => void
  private unsubPgTap: () => void
  private unsubShimmer: () => void
  private unsubHomePress: () => void
  private shimmerPulse = 0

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

    this.unsubPgTarget = subscribePlaygroundTarget((t) => {
      if (t) {
        this.pgTarget.x = t.x
        this.pgTarget.y = t.y
        this.pgRestClock = 0
        this.lastPtrMoveAt = performance.now()
      }
    })
    this.unsubPgTap = subscribePlaygroundTap((x, y) => {
      this.pgTarget.x = x
      this.pgTarget.y = y
      this.pgTapPulse = 1
      this.pgTapOrigin = this.clock
      this.pgRestClock = 0
      this.lastPtrMoveAt = performance.now()
    })
    this.unsubShimmer = subscribeThreadShimmer((strength) => {
      if (this.isStaticMode()) return
      this.shimmerPulse = Math.max(this.shimmerPulse, Math.min(1.4, Math.max(0.4, strength)))
    })
    this.homePressTarget = getThreadHomePress()
    this.unsubHomePress = subscribeThreadHomePress((level) => {
      this.homePressTarget = level
      this.renderSingleIfStopped()
    })

    this.syncTheme()
    this.themeInitialized = true
    this.resize()
    this.syncPose(true)
    this.startOrRenderSingle()
  }

  public syncTheme() {
    const nextDark = document.documentElement.dataset.theme !== 'light'
    const changed = this.themeInitialized && nextDark !== this.isDark
    this.isDark = nextDark
    if (!this.themeInitialized || this.isStaticMode()) {
      this.darkMix = nextDark ? 1 : 0
    } else if (changed) {
      this.shimmerPulse = Math.max(this.shimmerPulse, 0.38)
    }
    this.renderSingleIfStopped()
  }

  public syncSidebarWidth() {
    if (this.isMobile()) {
      this.sideW = 0
      return
    }
    const side = document.querySelector<HTMLElement>('.side')
    if (side) {
      const w = side.getBoundingClientRect().width
      if (w > 20) {
        this.sideW = w
        return
      }
    }
    this.sideW = 248
  }

  public resize() {
    const r = this.canvas.getBoundingClientRect()
    this.W = Math.max(280, r.width || window.innerWidth)
    this.H = Math.max(320, r.height || window.innerHeight)
    this.DPR = Math.min(window.devicePixelRatio || 1, 2)
    this.canvas.width = Math.round(this.W * this.DPR)
    this.canvas.height = Math.round(this.H * this.DPR)
    this.ctx.setTransform(this.DPR, 0, 0, this.DPR, 0, 0)
    this.syncSidebarWidth()
    this.crossingsDirty = true
    this.syncPose(true)
    this.renderSingleIfStopped()
  }

  public setPointer(clientX: number, clientY: number) {
    this.pointer.px = clientX
    this.pointer.py = clientY
    this.pointer.x = Math.max(0, Math.min(1, clientX / Math.max(1, this.W)))
    this.pointer.y = Math.max(0, Math.min(1, clientY / Math.max(1, this.H)))
    this.pointer.active = true
    this.lastPtrMoveAt = performance.now()
    this.pointer.inSidebar = !this.isMobile() && clientX < this.sideW + 12
    if (this.pointer.inSidebar) this.pointer.sideY = this.pointer.y
    this.renderSingleIfStopped()
  }

  public clearPointer() {
    this.pointer.inSidebar = false
    this.pointer.active = false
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

  /** Updates anchor geometry (e.g., during scroll, resize, or Atlas pan / Search filter height change). */
  public refreshAnchors() {
    if (this.inPlayground) return
    const next = this.computeDesiredPose()
    if (!next) {
      this.pose = []
      this.crossingsDirty = true
      this.renderSingleIfStopped()
      return
    }
    if (next.key === this.poseKey) {
      if (!this.flying && !this.morphing) {
        if (Math.abs(this.poseSpan(next.pts) - this.poseSpan(this.pose)) > 1) {
          this.crossingsDirty = true
        }
        this.pose = next.pts
        this.targetWidth = next.width
      } else if (next.role === 'frame') {
        // Dynamically follow Search / modal height changes even during open flight or morph.
        this.pose = next.pts
        this.targetWidth = next.width
        if (this.morphing) this.morphTo = next.pts
        this.crossingsDirty = true
      }
    } else if (next.key !== this.poseKey) {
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
    this.unsubPgTarget()
    this.unsubPgTap()
    this.unsubShimmer()
    this.unsubHomePress()
    this.stopLoop()
  }

  private isMobile(): boolean {
    return this.W < 700 || this.H < 500
  }

  private getSidebarWidth(): number {
    return this.isMobile() ? 0 : this.sideW
  }

  private isStaticMode(): boolean {
    return this.reducedMotion.matches || getThreadSnapshot().paused
  }

  private computeDesiredPose(): PoseResult | null {
    const snap = getThreadSnapshot()
    const isMob = this.isMobile()
    const sideW = this.getSidebarWidth()

    if (snap.modal) {
      return makeFramePose(this.W, this.H, isMob, sideW, snap.modal.el, snap.modal.key)
    }
    if (snap.base.role === 'hidden') return null
    if (snap.base.role === 'home') return makeHomeAPose(this.W, this.H, isMob, sideW)
    if (snap.base.role === 'sidebar') return makeSidebarPose(this.W, this.H, isMob, sideW)
    if (snap.base.role === 'spine') return makeSpinePose(this.W, this.H, isMob, sideW, snap.base.key)
    if (snap.base.role === 'horizon') return makeHorizonPose(this.W, this.H, isMob, sideW, snap.base.key)
    if (snap.base.role === 'ambient') return makeAmbientPose(this.W, this.H, isMob, sideW, snap.base.key)
    if (snap.base.role === 'atlas') return makeAtlasPathPose(this.W, this.H, isMob, sideW, snap.base.atlasPath)
    return makeHeaderPose(this.W, this.H, isMob, sideW, snap.base.key)
  }

  private enterPlayground(target: { x: number; y: number }) {
    const seedPts = this.pose.length >= 4 ? this.getCurrentPoints() : makeHomeAPose(this.W, this.H, this.isMobile(), this.getSidebarWidth()).pts
    const sampled = resample(seedPts, PG_NODES).pts
    this.pgNodes = sampled.map((p) => ({ x: p.x, y: p.y, vx: 0, vy: 0 }))
    this.pgTarget.x = target.x
    this.pgTarget.y = target.y
    this.pgRestClock = 0
    this.pgTapPulse = 0.65
    this.pgTapOrigin = this.clock
    this.inPlayground = true
    this.flying = false
    this.morphing = false
    this.unfurling = false
    this.unfurlPending = false
    this.poseRole = 'playground'
    this.poseKey = 'playground'
    this.targetWidth = 26
    this.crossingsDirty = true
  }

  private exitPlaygroundToCurrentPose() {
    const curPts = this.buildPlaygroundPoints()
    this.inPlayground = false
    const next = this.computeDesiredPose()
    if (!next) {
      this.pose = []
      this.poseKey = 'hidden'
      this.poseRole = 'hidden'
      return
    }
    this.poseKey = next.key
    this.poseRole = next.role
    this.pose = next.pts
    this.targetWidth = next.width
    this.crossingsDirty = true
    if (!this.isStaticMode() && curPts.length >= 4) {
      this.launchTipFirstFlight(curPts, next.pts, 0.72)
    } else {
      this.width = next.width
    }
  }

  private syncPose(instant: boolean) {
    const snap = getThreadSnapshot()

    if (snap.playground && !snap.modal) {
      if (!this.inPlayground) this.enterPlayground(snap.playground)
      return
    }
    if (this.inPlayground && (!snap.playground || snap.modal)) {
      this.exitPlaygroundToCurrentPose()
      if (!snap.modal) return
    }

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

    const prevKey = this.poseKey
    const prevRole = this.poseRole
    const curPts = this.getCurrentPoints().map((p) => ({ x: p.x, y: p.y, layer: p.layer }))
    const wasAtlas = prevKey.startsWith('atlas:')
    const isAtlas = next.key.startsWith('atlas:')
    const sameMorphFamily =
      (prevKey.startsWith('hdr:') && next.key.startsWith('hdr:')) ||
      (prevKey.startsWith('spine:') && next.key.startsWith('spine:')) ||
      (prevKey.startsWith('hor:') && next.key.startsWith('hor:')) ||
      (prevKey.startsWith('frame:') && next.key.startsWith('frame:')) ||
      (prevKey.startsWith('amb:') && next.key.startsWith('amb:'))

    this.poseKey = next.key
    this.poseRole = next.role
    this.pose = next.pts
    this.targetWidth = next.width
    this.crossingsDirty = true

    if (sameMorphFamily) {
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
    const isFramePair =
      (prevRole === 'home' && next.role === 'frame') || (prevRole === 'frame' && next.role === 'home')
    this.launchTipFirstFlight(curPts, next.pts, isFramePair ? 0.56 : undefined)
  }

  private launchTipFirstFlight(oldPts: ThreadPoint[], newPts: ThreadPoint[], durationOverride?: number) {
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
    // Keep stroke sleek when transitioning to a much wider band, then unfurl AFTER landing.
    this.flightFromW = this.width
    this.unfurling = false
    this.unfurlPending = this.targetWidth > this.width * 1.6
    this.travelW = Math.min(this.width, this.targetWidth) * 1.1
    this.flightDur = durationOverride ?? (this.unfurlPending ? 0.98 : 0.84)
  }

  private stepPlayground(dt: number) {
    if (!this.pgNodes.length) return
    this.pgRestClock += dt
    this.pgTapPulse = Math.max(0, this.pgTapPulse - dt * 1.4)

    // Gentle living figure-8 drift when finger/cursor pauses so the ribbon feels alive and playful.
    const restFade = Math.min(1, Math.max(0, (this.pgRestClock - 0.65) / 1.4))
    const driftX = Math.sin(this.clock * 1.65) * 44 * restFade
    const driftY = Math.sin(this.clock * 3.3) * 20 * restFade
    const tx = Math.max(36, Math.min(this.W - 36, this.pgTarget.x + driftX))
    const ty = Math.max(36, Math.min(this.H - 72, this.pgTarget.y + driftY))

    const head = this.pgNodes[this.pgNodes.length - 1]!
    const stiffness = 140
    const damping = 16.5
    head.vx += (tx - head.x) * stiffness * dt
    head.vy += (ty - head.y) * stiffness * dt
    const damp = Math.exp(-damping * dt)
    head.vx *= damp
    head.vy *= damp
    head.x += head.vx * dt
    head.y += head.vy * dt

    // Smooth spring-follow distance constraint down the ribbon tail
    const targetSeg = Math.max(9, Math.min(16, Math.min(this.W, this.H) * 0.022))
    for (let i = this.pgNodes.length - 2; i >= 0; i--) {
      const prev = this.pgNodes[i + 1]!
      const cur = this.pgNodes[i]!
      const dx = prev.x - cur.x
      const dy = prev.y - cur.y
      const dist = Math.hypot(dx, dy) || 0.001
      const stretch = dist - targetSeg
      const nx = dx / dist
      const ny = dy / dist
      if (stretch > 0) {
        const pull = stretch * 0.72
        cur.x += nx * pull
        cur.y += ny * pull
      }
      // Subtle sinusoidal silk wave propagating back toward the tail
      const u = i / (this.pgNodes.length - 1)
      const waveAmp = (1 - u) * (1.2 + this.pgTapPulse * 5.2)
      const wavePhase = (1 - u) * 7.5 - (this.clock - this.pgTapOrigin) * 6.0
      const w = Math.sin(wavePhase) * waveAmp * Math.min(1, dt * 16)
      cur.x += -ny * w
      cur.y += nx * w
    }
  }

  private buildPlaygroundPoints(): ThreadPoint[] {
    if (this.pgNodes.length < 4) return []
    const raw: ThreadPoint[] = this.pgNodes.map((n, i) => ({
      x: n.x,
      y: n.y,
      layer: i / (this.pgNodes.length - 1),
    }))
    return resample(raw, RESAMPLE_COUNT).pts
  }

  private getCurrentPoints(): ThreadPoint[] {
    if (this.inPlayground) {
      return this.buildPlaygroundPoints()
    }
    if (this.flying && this.track) {
      const p = smoothEase(this.flightT / this.flightDur)
      const len = this.oldLen + (this.newLen - this.oldLen) * p
      const head = this.oldLen + (this.totalLen - this.oldLen) * p
      const tail = Math.max(0, head - len)
      for (let i = 0; i < RESAMPLE_COUNT; i++) {
        const pt = sampleArc(this.track, tail + (i / (RESAMPLE_COUNT - 1)) * (head - tail))
        const dst = this.workPts[i]!
        dst.x = pt.x
        dst.y = pt.y
        dst.layer = pt.layer
      }
      return this.workPts
    }
    if (this.morphing && this.morphFrom.length === RESAMPLE_COUNT && this.morphTo.length === RESAMPLE_COUNT) {
      const baseP = smoothEase(this.morphT / this.morphDur)
      for (let i = 0; i < RESAMPLE_COUNT; i++) {
        const u = i / (RESAMPLE_COUNT - 1)
        const lag = Math.max(0, (u - this.morphPivotU) * 0.2)
        const p = smoothEase(Math.min(1, Math.max(0, (baseP - lag) / Math.max(0.25, 1 - lag))))
        const a = this.morphFrom[i]!
        const b = this.morphTo[i]!
        const dst = this.workPts[i]!
        dst.x = a.x + (b.x - a.x) * p
        dst.y = a.y + (b.y - a.y) * p
        dst.layer = a.layer + (b.layer - a.layer) * p
      }
      return this.workPts
    }

    if (this.isStaticMode()) {
      return this.pose
    }

    const role = this.poseRole
    const isSide = role === 'sidebar'
    const isSpine = role === 'spine'
    const isFrame = role === 'frame'
    const isHome = role === 'home'
    const isAmbient = role === 'ambient'
    const isAtlas = role === 'atlas'
    const isMob = this.isMobile()

    // Dual-harmonic fluid undulation amplitudes tuned per role (mesmerizing without distracting)
    const pressTighten = isHome ? 1 - this.homePress * 0.45 : 1
    const primaryAmp = (isSide ? 4.8 : isSpine ? 3.2 : isAmbient ? 3.4 : isFrame ? 0.9 : isHome ? 2.1 : isAtlas ? 1.2 : 2.3) * pressTighten
    const secondaryAmp = primaryAmp * 0.42
    const ptrStrength = isFrame ? 1.8 : isAtlas ? 3.5 : isHome ? 10 : isAmbient ? 12 : isSpine ? 9 : 7
    const ptrRadiusSq = 185 * 185
    const n = this.pose.length
    const usePool = n === RESAMPLE_COUNT

    let homeCx = 0
    let homeCy = 0
    const pressScale = isHome && this.homePress > 0.005 ? 1 - this.homePress * 0.045 : 1
    if (pressScale < 1) {
      for (let i = 0; i < n; i++) {
        homeCx += this.pose[i]!.x
        homeCy += this.pose[i]!.y
      }
      homeCx /= n
      homeCy /= n
    }

    const out = usePool ? this.workPts : new Array<ThreadPoint>(n)
    const denom = Math.max(1, n - 1)
    for (let i = 0; i < n; i++) {
      const pt = this.pose[i]!
      const u = i / denom
      const wave1 = Math.sin(u * 4.6 - this.clock * 1.18) * primaryAmp
      const wave2 = Math.sin(u * 9.2 + this.clock * 0.82) * secondaryAmp
      const floatY = Math.sin(this.clock * 0.74 + u * 1.6) * (isFrame ? 0.4 : isAtlas ? 0.4 : 1.35) * pressTighten

      let bx = 0
      let by = 0
      if (isSide && !isMob) {
        const distFromMouse = Math.exp(-Math.pow((u - this.hoverY) / 0.18, 2))
        bx = wave1 + wave2 * 0.65 + distFromMouse * this.hoverRipple * 22
        by = floatY * 0.5
      } else if (isSpine) {
        bx = wave1 + wave2 * 0.6
        by = Math.cos(u * 3.4 - this.clock * 0.72) * 1.1
      } else if (isFrame) {
        bx = Math.cos(u * Math.PI * 2 - this.clock * 0.8) * (wave1 * 0.55)
        by = Math.sin(u * Math.PI * 2 - this.clock * 0.8) * (wave1 * 0.55)
      } else {
        bx = Math.cos(u * 3.2 - this.clock * 0.78) * (primaryAmp * 0.48) + wave2 * 0.5
        by = wave1 + wave2 * 0.4 + floatY
      }

      if (this.smoothPtr.influence > 0.01 && !isMob) {
        const dx = pt.x - this.smoothPtr.px
        const dy = pt.y - this.smoothPtr.py
        const d2 = dx * dx + dy * dy
        if (d2 < ptrRadiusSq * 2.2) {
          const falloff = Math.exp(-d2 / ptrRadiusSq) * this.smoothPtr.influence
          const d = Math.sqrt(d2) || 1
          const nudge = falloff * ptrStrength
          bx += (dx / d) * nudge
          by += (dy / d) * nudge
        }
      }

      const px = pressScale < 1 ? homeCx + (pt.x - homeCx) * pressScale + bx : pt.x + bx
      const py = pressScale < 1 ? homeCy + (pt.y - homeCy) * pressScale + by : pt.y + by
      if (usePool) {
        const dst = out[i]!
        dst.x = px
        dst.y = py
        dst.layer = pt.layer
      } else {
        out[i] = { x: px, y: py, layer: pt.layer }
      }
    }
    return out
  }

  private buildSmoothPath(pts: ThreadPoint[], startIdx: number, endIdx: number): Path2D {
    const p = new Path2D()
    p.moveTo(pts[startIdx]!.x, pts[startIdx]!.y)
    for (let i = startIdx + 1; i < endIdx; i++) {
      const xc = (pts[i]!.x + pts[i + 1]!.x) * 0.5
      const yc = (pts[i]!.y + pts[i + 1]!.y) * 0.5
      p.quadraticCurveTo(pts[i]!.x, pts[i]!.y, xc, yc)
    }
    p.lineTo(pts[endIdx]!.x, pts[endIdx]!.y)
    return p
  }

  private traceWindow(c: CanvasRenderingContext2D, pts: ThreadPoint[], s: number, e: number, begin = true) {
    if (begin) c.beginPath()
    c.moveTo((pts[s]!.x + pts[s + 1]!.x) * 0.5, (pts[s]!.y + pts[s + 1]!.y) * 0.5)
    for (let i = s + 1; i < e; i++) {
      c.quadraticCurveTo(pts[i]!.x, pts[i]!.y, (pts[i]!.x + pts[i + 1]!.x) * 0.5, (pts[i]!.y + pts[i + 1]!.y) * 0.5)
    }
  }

  private makeInks() {
    const dm = this.darkMix
    const staticMode = this.isStaticMode()
    const orbitX = staticMode ? 0 : Math.sin(this.clock * 0.31) * 0.11
    const orbitY = staticMode ? 0 : Math.cos(this.clock * 0.24) * 0.09
    const px = this.smoothPtr.x
    const py = this.smoothPtr.y

    const gx0 = this.W * (0.1 + px * 0.22 + orbitX)
    const gy0 = this.H * (0.06 + py * 0.2 + orbitY)
    const gx1 = this.W * (0.9 - px * 0.16 - orbitX)
    const gy1 = this.H * (0.94 - py * 0.16 - orbitY)

    // 5-stop luminous liquid-gold body gradient smoothly interpolated across Daylight <-> Night
    const g = this.ctx.createLinearGradient(gx0, gy0, gx1, gy1)
    if (dm >= 0.995) {
      g.addColorStop(0.0, '#fff8dc')
      g.addColorStop(0.22, '#f9df8b')
      g.addColorStop(0.5, '#e8b647')
      g.addColorStop(0.78, '#c28218')
      g.addColorStop(1.0, '#8f580a')
    } else if (dm <= 0.005) {
      g.addColorStop(0.0, '#fae596')
      g.addColorStop(0.24, '#e8b642')
      g.addColorStop(0.52, '#ca8b1a')
      g.addColorStop(0.8, '#a86b0e')
      g.addColorStop(1.0, '#824f06')
    } else {
      g.addColorStop(0.0, lerpHex('#fff8dc', '#fae596', dm))
      g.addColorStop(0.23, lerpHex('#f9df8b', '#e8b642', dm))
      g.addColorStop(0.51, lerpHex('#e8b647', '#ca8b1a', dm))
      g.addColorStop(0.79, lerpHex('#c28218', '#a86b0e', dm))
      g.addColorStop(1.0, lerpHex('#8f580a', '#824f06', dm))
    }

    // Traveling satin-champagne sheen band sweeping smoothly along the stroke
    const sheenCenter = staticMode ? 0.45 : 0.5 + 0.36 * Math.sin(this.clock * 0.68)
    const sLo = Math.max(0.04, sheenCenter - 0.18)
    const sHi = Math.min(0.96, sheenCenter + 0.18)
    const peakA = lerp(0.92, 0.96, dm).toFixed(2)
    const shine = this.ctx.createLinearGradient(gx0, gy0, gx1, gy1)
    shine.addColorStop(0.0, 'rgba(255, 250, 224, 0.28)')
    shine.addColorStop(sLo, 'rgba(255, 244, 198, 0.44)')
    shine.addColorStop(sheenCenter, `rgba(255, 253, 238, ${peakA})`)
    shine.addColorStop(sHi, 'rgba(255, 244, 198, 0.46)')
    shine.addColorStop(1.0, 'rgba(255, 236, 174, 0.26)')

    return { dm, g, shine }
  }

  private inkHighlightsPath(path: Path2D, lw: number, shine: CanvasGradient, cap: CanvasLineCap, opacity = 1) {
    const ctx = this.ctx
    ctx.save()
    ctx.lineCap = cap
    ctx.lineJoin = 'round'
    ctx.globalAlpha = 0.62 * opacity
    ctx.strokeStyle = shine
    ctx.lineWidth = Math.max(3, lw * 0.28)
    ctx.stroke(path)

    ctx.globalAlpha = 0.5 * opacity
    ctx.strokeStyle = '#fffef4'
    ctx.lineWidth = Math.max(1.5, lw * 0.088)
    ctx.stroke(path)
    ctx.restore()
  }

  private inkHighlightsWindow(pts: ThreadPoint[], s: number, e: number, lw: number, shine: CanvasGradient, cap: CanvasLineCap, opacity = 1) {
    const ctx = this.ctx
    ctx.save()
    ctx.lineCap = cap
    ctx.lineJoin = 'round'
    ctx.globalAlpha = 0.62 * opacity
    ctx.strokeStyle = shine
    ctx.lineWidth = Math.max(3, lw * 0.28)
    this.traceWindow(ctx, pts, s, e)
    ctx.stroke()

    ctx.globalAlpha = 0.5 * opacity
    ctx.strokeStyle = '#fffef4'
    ctx.lineWidth = Math.max(1.5, lw * 0.088)
    this.traceWindow(ctx, pts, s, e)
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
      const aMinX = a.x < b.x ? a.x : b.x
      const aMaxX = a.x > b.x ? a.x : b.x
      const aMinY = a.y < b.y ? a.y : b.y
      const aMaxY = a.y > b.y ? a.y : b.y
      const r1x = b.x - a.x
      const r1y = b.y - a.y
      for (let j = 1; j < M - 2; j++) {
        if (pts[j]!.layer >= 0.5 || Math.abs(i - j) < 8) continue
        const c = pts[j]!
        const d = pts[j + 1]!
        // Fast AABB rejection skips >95% of segment pairs before cross-product math.
        const cMaxX = c.x > d.x ? c.x : d.x
        if (cMaxX < aMinX) continue
        const cMinX = c.x < d.x ? c.x : d.x
        if (cMinX > aMaxX) continue
        const cMaxY = c.y > d.y ? c.y : d.y
        if (cMaxY < aMinY) continue
        const cMinY = c.y < d.y ? c.y : d.y
        if (cMinY > aMaxY) continue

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

  private drawCrossingPatches(pts: ThreadPoint[], lw: number, inks: { dm: number; g: CanvasGradient; shine: CanvasGradient }) {
    const cacheKey = `${this.poseKey}:${this.W}x${this.H}:${pts.length}`
    let hits: Crossing[]
    if (this.inPlayground || this.flying || this.morphing || this.crossingsDirty || this.cachedCrossingsKey !== cacheKey) {
      hits = this.findCrossings(pts)
      if (!this.inPlayground && !this.flying && !this.morphing) {
        this.cachedCrossings = hits
        this.cachedCrossingsKey = cacheKey
        this.crossingsDirty = false
      }
    } else {
      hits = this.cachedCrossings
    }
    if (!hits.length) return

    const fronts: [number, number][] = []
    const backs: [number, number][] = []
    let minX = Infinity
    let minY = Infinity
    let maxX = -Infinity
    let maxY = -Infinity
    for (const h of hits) {
      const bWin = this.windowAround(pts, h.bj, lw * 2.4)
      const reach = (lw * 0.5) / Math.max(0.3, h.sinT) + lw * 0.75
      const fWin = this.windowAround(pts, h.fi, reach)
      backs.push(bWin)
      fronts.push(fWin)
      for (let i = bWin[0]; i <= bWin[1]; i++) {
        const p = pts[i]!
        if (p.x < minX) minX = p.x
        if (p.y < minY) minY = p.y
        if (p.x > maxX) maxX = p.x
        if (p.y > maxY) maxY = p.y
      }
      for (let i = fWin[0]; i <= fWin[1]; i++) {
        const p = pts[i]!
        if (p.x < minX) minX = p.x
        if (p.y < minY) minY = p.y
        if (p.x > maxX) maxX = p.x
        if (p.y > maxY) maxY = p.y
      }
    }

    const pad = lw * 1.65
    const rx = Math.max(0, Math.floor(minX - pad))
    const ry = Math.max(0, Math.floor(minY - pad))
    const rx2 = Math.min(this.W, Math.ceil(maxX + pad))
    const ry2 = Math.min(this.H, Math.ceil(maxY + pad))
    const rw = rx2 - rx
    const rh = ry2 - ry
    if (rw <= 2 || rh <= 2) return

    if (this.occ.width !== this.canvas.width || this.occ.height !== this.canvas.height) {
      this.occ.width = this.canvas.width
      this.occ.height = this.canvas.height
    }
    const octx = this.octx
    octx.setTransform(1, 0, 0, 1, 0, 0)
    octx.globalCompositeOperation = 'source-over'
    const sx = Math.floor(rx * this.DPR)
    const sy = Math.floor(ry * this.DPR)
    const sw = Math.min(this.occ.width - sx, Math.ceil(rw * this.DPR))
    const sh = Math.min(this.occ.height - sy, Math.ceil(rh * this.DPR))
    if (sw <= 0 || sh <= 0) return
    octx.clearRect(sx, sy, sw, sh)
    octx.setTransform(this.DPR, 0, 0, this.DPR, 0, 0)

    // Layered soft contact shadow (universal Safari/WKWebView/Silk replacement for ctx.filter blur)
    const dm = inks.dm
    const shadowRgb = dm >= 0.5 ? '2, 6, 16' : '92, 58, 8'
    const shadowLayers: [number, number][] = [
      [1.48, lerp(0.09, 0.16, dm)],
      [1.24, lerp(0.14, 0.24, dm)],
      [1.06, lerp(0.2, 0.34, dm)],
      [0.9, lerp(0.16, 0.26, dm)],
    ]
    octx.save()
    octx.translate(0, lw * 0.16)
    octx.lineCap = 'round'
    octx.lineJoin = 'round'
    octx.beginPath()
    for (const [fs, fe] of fronts) this.traceWindow(octx, pts, fs, fe, false)
    for (const [scale, a] of shadowLayers) {
      octx.strokeStyle = `rgba(${shadowRgb}, ${a.toFixed(3)})`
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

    // Blit strictly the dirty crossing bounding rect onto the main canvas
    const ctx = this.ctx
    ctx.save()
    ctx.setTransform(1, 0, 0, 1, 0, 0)
    ctx.globalAlpha = 1
    ctx.drawImage(this.occ, sx, sy, sw, sh, sx, sy, sw, sh)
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
      this.inkHighlightsWindow(pts, fs, fe, lw, inks.shine, 'butt')
    }
  }

  private drawFrame(dt: number) {
    if (this.destroyed || document.hidden) return
    const ctx = this.ctx
    ctx.clearRect(0, 0, this.W, this.H)

    // Smooth liquid theme interpolation (~280ms)
    const targetDark = this.isDark ? 1 : 0
    if (this.isStaticMode()) this.darkMix = targetDark
    else if (Math.abs(this.darkMix - targetDark) > 0.002) {
      this.darkMix += (targetDark - this.darkMix) * Math.min(1, dt * 11)
    } else {
      this.darkMix = targetDark
    }

    // Smooth Home "A" hold-charge feedback before Playground unties
    if (this.isStaticMode()) this.homePress = 0
    else if (Math.abs(this.homePress - this.homePressTarget) > 0.002) {
      this.homePress += (this.homePressTarget - this.homePress) * Math.min(1, dt * 14)
    } else {
      this.homePress = this.homePressTarget
    }

    // Smooth pointer parallax & magnetic influence
    const ptrFollow = Math.min(1, dt * 6.5)
    this.smoothPtr.x += (this.pointer.x - this.smoothPtr.x) * ptrFollow
    this.smoothPtr.y += (this.pointer.y - this.smoothPtr.y) * ptrFollow
    this.smoothPtr.px += (this.pointer.px - this.smoothPtr.px) * ptrFollow
    this.smoothPtr.py += (this.pointer.py - this.smoothPtr.py) * ptrFollow
    const targetInf = this.pointer.active && !this.isStaticMode() ? 1 : 0
    this.smoothPtr.influence += (targetInf - this.smoothPtr.influence) * Math.min(1, dt * 4.5)

    if (this.inPlayground) {
      this.stepPlayground(dt)
    } else {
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

    const targetRipple = this.pointer.inSidebar && this.poseRole === 'sidebar' && !getThreadSnapshot().modal ? 1 : 0
    this.hoverRipple += (targetRipple - this.hoverRipple) * Math.min(1, dt * 6.0)
    this.hoverY += (this.pointer.sideY - this.hoverY) * Math.min(1, dt * 8.0)

    const pts = this.getCurrentPoints()
    if (pts.length < 4) return

    const inks = this.makeInks()
    const isBackdrop =
      this.poseRole === 'sidebar' ||
      this.poseRole === 'header' ||
      this.poseRole === 'spine' ||
      this.poseRole === 'horizon'
    const alpha = isBackdrop ? lerp(0.86, 0.84, inks.dm) : 1.0
    const mainPath = this.buildSmoothPath(pts, 0, pts.length - 1)

    // Pass 1: Breathing warm ambient aureole via concentric semi-transparent strokes (no ctx.filter blur)
    ctx.save()
    const shimmer = this.isStaticMode() ? 0 : this.shimmerPulse
    const pressBoost = this.poseRole === 'home' ? this.homePress * 0.85 : 0
    const breathe = this.isStaticMode() ? 1 : 1 + 0.14 * Math.sin(this.clock * 1.1) + 0.42 * shimmer + pressBoost
    const glowBase = lerp(0.19, 0.32, inks.dm) * breathe
    ctx.lineCap = 'round'
    ctx.lineJoin = 'round'
    ctx.strokeStyle = lerpHex('#f2cb64', '#e5b23e', inks.dm)
    ctx.globalAlpha = glowBase * 0.14
    ctx.lineWidth = this.width * (2.45 + pressBoost * 0.25)
    ctx.stroke(mainPath)
    ctx.globalAlpha = glowBase * 0.22
    ctx.lineWidth = this.width * (1.98 + pressBoost * 0.18)
    ctx.stroke(mainPath)
    ctx.globalAlpha = glowBase * 0.34
    ctx.lineWidth = this.width * 1.62
    ctx.stroke(mainPath)
    ctx.globalAlpha = glowBase * 0.44
    ctx.lineWidth = this.width * 1.32
    ctx.stroke(mainPath)
    ctx.restore()

    // Pass 2a: Soft lifted drop shadow via offset low-alpha strokes (zero ctx.shadowBlur GPU cost)
    const shRgb = inks.dm >= 0.5 ? '2, 6, 16' : '98, 64, 12'
    ctx.save()
    ctx.lineCap = 'round'
    ctx.lineJoin = 'round'
    ctx.translate(0, 6)
    ctx.strokeStyle = `rgba(${shRgb}, ${(lerp(0.08, 0.18, inks.dm) * alpha).toFixed(3)})`
    ctx.lineWidth = this.width * 1.12
    ctx.stroke(mainPath)
    ctx.translate(0, -3)
    ctx.strokeStyle = `rgba(${shRgb}, ${(lerp(0.12, 0.26, inks.dm) * alpha).toFixed(3)})`
    ctx.lineWidth = this.width * 1.02
    ctx.stroke(mainPath)
    ctx.restore()

    // Pass 2b: Bold primary calligraphic gold body
    ctx.save()
    ctx.globalAlpha = alpha
    ctx.lineCap = 'round'
    ctx.lineJoin = 'round'
    ctx.strokeStyle = inks.g
    ctx.lineWidth = this.width
    ctx.stroke(mainPath)
    ctx.restore()

    // Passes 3 & 4: Traveling satin-champagne sheen band + crisp specular crest
    this.inkHighlightsPath(mainPath, this.width, inks.shine, 'round', alpha)

    // Seamless depth at self-crossings (opaque foreground poses: Home "A", Frame, Ambient, Atlas, Playground)
    if (alpha >= 0.995) this.drawCrossingPatches(pts, this.width, inks)
  }

  private needsHighRefresh(now: number): boolean {
    if (this.flying || this.morphing || this.unfurling || this.inPlayground) return true
    if (this.shimmerPulse > 0.01 || this.homePress > 0.01 || this.homePressTarget > 0.01) return true
    if (Math.abs(this.darkMix - (this.isDark ? 1 : 0)) > 0.005) return true
    if (now - this.lastPtrMoveAt < 350) return true
    return false
  }

  private tick = (now: number) => {
    if (this.destroyed || document.hidden) {
      this.rafId = null
      return
    }
    // Pace calm ambient breathing to ~30fps on ProMotion displays to save battery; 60-120fps when active.
    if (!this.isStaticMode() && !this.needsHighRefresh(now) && now - this.lastDrawAt < 32) {
      this.rafId = requestAnimationFrame(this.tick)
      return
    }
    const dt = Math.min(0.04, Math.max(0.001, (now - this.lastTime) / 1000))
    this.lastTime = now
    this.lastDrawAt = now
    if (!this.isStaticMode()) {
      this.clock += dt
      if (this.shimmerPulse > 0) this.shimmerPulse = Math.max(0, this.shimmerPulse - dt * 1.18)
    }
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
