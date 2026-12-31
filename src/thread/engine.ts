import {
  HOME_PRESS_PROFILE,
  RIBBON_PROFILES,
  SecondOrderRibbon,
  SecondOrderScalar,
  WIDTH_PROFILE,
  type RibbonProfileKey,
} from './dynamics'
import {
  AURA_RGB,
  DAY_STOPS,
  LOCKED_CRAFT,
  NIGHT_STOPS,
  RESAMPLE_COUNT,
  buildPolygonFromCenterline,
  lerp,
  lerpHex,
  pathLength,
  prepareRibbonCenterline,
  resample,
  rgbCss,
  sampleChain,
  slicePathByDist,
  smoothEase,
  viewportWidthScale,
  type RibbonPolygon,
} from './math'
import {
  generateEditorialAtlasWord,
  makeAmbientPose,
  makeStepPose,
  makeAtlasPathPose,
  makeFramePose,
  makeHeaderPose,
  makeHomeAPose,
  makeHorizonPose,
  makeMenuPose,
  makeSpinePose,
  makeTasksPose,
} from './poses'
import {
  createPlaygroundWorld,
  drawBackyardBase,
  drawCuteEyes,
  drawMetalCrawlTubeTop,
  getPlaygroundHudState,
  initPlaygroundChain,
  layoutPlaygroundWorld,
  stepPlaygroundWorld,
  type PlaygroundWorld,
} from './playground'
import {
  emitAtlasCamera,
  emitPlaygroundHud,
  getThreadFocus,
  getThreadHomePress,
  getThreadMenuFocusY,
  getThreadSnapshot,
  getThreadTasksTabX,
  isThreadLoading,
  subscribeAtlasIntro,
  subscribePlaygroundTap,
  subscribePlaygroundTarget,
  subscribeThreadHomePress,
  subscribeThreadLoading,
  subscribeThreadShimmer,
  type Gesture,
} from './store'
import type { PoseResult, ThreadPoint } from './types'

type Crossing = { fi: number; bj: number; sinT: number }

const AURA_LAYERS = [
  { m: 2.45, a: 0.025 },
  { m: 2.05, a: 0.036 },
  { m: 1.72, a: 0.052 },
  { m: 1.46, a: 0.074 },
  { m: 1.24, a: 0.102 },
] as const

/**
 * Ariadne v5.5 Continuous Golden Ribbon — pure Canvas 2D renderer.
 * - Variable-width centripetal Catmull-Rom calligraphic polygon (pinched tips, hairline nib, curvature clamp).
 * - Zero ctx.filter, zero ctx.shadowBlur, zero pointer breeze outside Playground.
 * - 4-pass crisp-core layering: behind-core halo aura, lifted shadow + orbiting liquid gold body,
 *   clipped dual-wave sheen + loading comet + global completion swell, and crisp specular crest.
 * - 700ms tip-first/unspool transitions with continuous width interpolation (no pop-widen).
 * - Editorial Italic Atlas write-in -> camera pan, and Backyard Playground rigid tube physics.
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
  private rafId: number | null = null
  private destroyed = false
  private reducedMotion = matchMedia('(prefers-reduced-motion: reduce)')
  private isDark = true
  private darkMix = 1
  private darkMixStart = 1
  private darkMixTarget = 1
  private darkMixT = 1
  private themeInitialized = false

  private prevAtlasPath: string[] = []
  private pose: ThreadPoint[] = []
  private currentPts: ThreadPoint[] = []
  private poseKey = ''
  private poseRole = ''
  private width = 24
  private targetWidth = 24

  // Tip-first / unspool transition state
  private transActive = false
  private transT = 1
  private transDur = LOCKED_CRAFT.transitionSpeed / 1000
  private transToPts: ThreadPoint[] = []
  private transBridge: ThreadPoint[] = []
  private transFromLen = 1
  private transToLen = 1
  private transTotalLen = 1
  private transFromW = 24
  private transToW = 24

  // Second-Order Dynamics state (replaces linear morph/lerp easing)
  private ribbonDyn = new SecondOrderRibbon(RESAMPLE_COUNT)
  private widthDyn = new SecondOrderScalar(24)
  private homePressDyn = new SecondOrderScalar(0)
  private dynActive = false
  private dynProfile: RibbonProfileKey = 'morph'
  private dynPivotU = 0

  // Atlas Editorial Italic intro + camera flow
  private atlasPhase: 'write' | 'pan' | 'done' = 'done'
  private atlasPhaseT = 0
  private atlasIntroPending = false

  // Home "A" press charge
  private homePress = 0
  private homePressTarget = 0

  // Global Loading & Simultaneous Completion Shimmer state
  private loading = false
  private gesture: Gesture = 'glow'
  private compActive = false
  private compT = 0
  private compDur = 0.96
  private compStrength = 1

  // Backyard Playground state
  private inPlayground = false
  private pg: PlaygroundWorld = createPlaygroundWorld()
  private pgPointer = { x: 640, y: 400, smoothX: 640, smoothY: 400, active: false, lastMoveTime: 0 }

  private cachedCrossingsKey = ''
  private cachedCrossings: Crossing[] = []
  private crossingsDirty = true

  private unsubPgTarget: () => void
  private unsubPgTap: () => void
  private unsubShimmer: () => void
  private unsubLoading: () => void
  private unsubHomePress: () => void
  private unsubAtlasIntro: () => void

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
        this.pgPointer.x = t.x
        this.pgPointer.y = t.y
        this.pgPointer.active = true
        this.pgPointer.lastMoveTime = this.clock
      }
    })
    this.unsubPgTap = subscribePlaygroundTap((x, y) => {
      this.pgPointer.x = x
      this.pgPointer.y = y
      this.pgPointer.active = true
      this.pgPointer.lastMoveTime = this.clock
      this.triggerCompletionShimmer(0.7)
    })
    this.unsubShimmer = subscribeThreadShimmer((strength, gesture) => {
      this.triggerCompletionShimmer(strength, gesture)
    })
    this.loading = isThreadLoading()
    this.unsubLoading = subscribeThreadLoading((busy) => {
      this.loading = busy
      this.startOrRenderSingle()
    })
    this.homePressTarget = getThreadHomePress()
    this.unsubHomePress = subscribeThreadHomePress((level) => {
      this.homePressTarget = level
      this.startOrRenderSingle()
    })
    this.unsubAtlasIntro = subscribeAtlasIntro(() => {
      if (this.isStaticMode()) {
        this.setAtlasPhase('done', 0, 0)
        return
      }
      this.atlasIntroPending = true
      this.maybeStartAtlasIntro()
      this.startOrRenderSingle()
    })

    const nextDark = document.documentElement.dataset.theme !== 'light'
    this.isDark = nextDark
    this.darkMix = nextDark ? 1 : 0
    this.darkMixStart = this.darkMix
    this.darkMixTarget = this.darkMix
    this.darkMixT = 1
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
      this.darkMixStart = this.darkMix
      this.darkMixTarget = this.darkMix
      this.darkMixT = 1
    } else if (changed) {
      this.darkMixStart = this.darkMix
      this.darkMixTarget = nextDark ? 1 : 0
      this.darkMixT = 0
      this.triggerCompletionShimmer(0.4)
    }
    this.startOrRenderSingle()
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
    const nextBufW = Math.round(this.W * this.DPR)
    const nextBufH = Math.round(this.H * this.DPR)
    const bufferResized = this.canvas.width !== nextBufW || this.canvas.height !== nextBufH
    if (bufferResized) {
      this.canvas.width = nextBufW
      this.canvas.height = nextBufH
    }
    this.ctx.setTransform(this.DPR, 0, 0, this.DPR, 0, 0)
    this.syncSidebarWidth()
    this.crossingsDirty = true
    const paintIfNeeded = () => {
      if ((bufferResized || this.lastDrawAt === 0 || this.rafId == null) && !this.destroyed && !document.hidden) {
        const now = performance.now()
        this.lastTime = now
        this.lastDrawAt = now
        this.drawFrame(0.016)
      }
    }
    if (this.inPlayground) {
      layoutPlaygroundWorld(this.pg, this.W, this.H)
    } else if (this.atlasPhase !== 'done') {
      const isMob = this.isMobile()
      if (this.atlasPhase === 'write') {
        emitAtlasCamera(isMob ? 0 : -this.W, isMob ? -this.H : 0, 'write')
      } else {
        const e = smoothEase(this.atlasPhaseT)
        emitAtlasCamera(isMob ? 0 : lerp(-this.W, 0, e), isMob ? lerp(-this.H, 0, e) : 0, 'pan')
      }
      paintIfNeeded()
      return
    }
    this.syncPose(true)
    paintIfNeeded()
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
    this.maybeStartAtlasIntro()
    this.startOrRenderSingle()
  }

  /** Checks whether two pose arrays differ meaningfully (> eps px or layer jump). */
  private posesDiffer(a: ThreadPoint[], b: ThreadPoint[], eps = 0.25): boolean {
    if (a.length !== b.length) return true
    const epsSq = eps * eps
    for (let i = 0; i < a.length; i++) {
      const p = a[i]!
      const q = b[i]!
      const dx = p.x - q.x
      const dy = p.y - q.y
      if (dx * dx + dy * dy > epsSq || Math.abs(p.layer - q.layer) > 0.02) return true
    }
    return false
  }

  /** Synchronously update anchor geometry during scroll, resize, Atlas pan, or hover-focus changes. */
  public refreshAnchors() {
    if (this.inPlayground || this.atlasPhase !== 'done') return
    const next = this.computeDesiredPose()
    if (!next) {
      this.pose = []
      this.currentPts = []
      this.dynActive = false
      this.transActive = false
      this.crossingsDirty = true
      this.renderSingleIfStopped()
      return
    }
    if (next.key === this.poseKey) {
      if (this.isStaticMode()) {
        this.pose = next.pts
        this.currentPts = next.pts
        this.width = next.width
        this.targetWidth = next.width
        this.ribbonDyn.snap(next.pts)
        this.widthDyn.snap(next.width)
        this.dynActive = false
      } else if (!this.transActive) {
        if (this.posesDiffer(next.pts, this.pose) || Math.abs(next.width - this.targetWidth) > 0.1) {
          if (Math.abs(this.poseSpan(next.pts) - this.poseSpan(this.pose)) > 1) {
            this.crossingsDirty = true
          }
          this.pose = next.pts
          this.targetWidth = next.width
          // Preserve in-progress ambient/atlas/settle profile if one is already running
          if (!this.dynActive) {
            this.dynProfile = 'anchor'
            this.dynPivotU = 0
            this.dynActive = true
          }
        }
      } else if (
        next.role === 'menu' ||
        next.role === 'tasks' ||
        next.role === 'ambient' ||
        next.role === 'spine' ||
        next.role === 'horizon' ||
        next.role === 'atlas' ||
        next.role === 'frame'
      ) {
        this.pose = next.pts
        this.targetWidth = next.width
        this.transToPts = next.pts
        this.transToW = next.width
      }
    } else {
      this.syncPose(false)
    }
    this.lastDrawAt = 0
    this.startOrRenderSingle()
  }

  public destroy() {
    this.destroyed = true
    this.unsubPgTarget()
    this.unsubPgTap()
    this.unsubShimmer()
    this.unsubLoading()
    this.unsubHomePress()
    this.unsubAtlasIntro()
    this.stopLoop()
  }

  private triggerCompletionShimmer(strength = 1, gesture: Gesture = 'glow') {
    if (this.isStaticMode()) return
    this.compActive = true
    this.compT = 0
    this.gesture = gesture
    this.compDur = gesture === 'settle' ? 2.4 : gesture === 'gather' ? 1.85 : 0.96
    this.compStrength = Math.max(this.compStrength * 0.4, Math.min(1.25, Math.max(0.35, strength)))
    this.startOrRenderSingle()
  }

  private setAtlasPhase(phase: 'write' | 'pan' | 'done', camX: number, camY: number) {
    this.atlasPhase = phase
    emitAtlasCamera(camX, camY, phase)
  }

  private maybeStartAtlasIntro() {
    if (!this.atlasIntroPending) return
    const snap = getThreadSnapshot()
    if (snap.modal || snap.playground || snap.menuEngaged || snap.base.role !== 'atlas') return
    if (this.isStaticMode()) {
      this.atlasIntroPending = false
      this.setAtlasPhase('done', 0, 0)
      return
    }
    this.atlasIntroPending = false
    this.transActive = false
    this.dynActive = false
    this.poseRole = 'atlas'
    this.poseKey = 'atlas:intro'
    this.atlasPhaseT = 0
    const isMob = this.isMobile()
    this.setAtlasPhase('write', isMob ? 0 : -this.W, isMob ? -this.H : 0)
  }

  private poseSpan(pts: ThreadPoint[]): number {
    if (pts.length < 2) return 0
    const a = pts[0]!
    const b = pts[pts.length - 1]!
    return Math.hypot(b.x - a.x, b.y - a.y)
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
    const focus = getThreadFocus()

    if (snap.modal) {
      return makeFramePose(this.W, this.H, isMob, sideW, snap.modal.el, snap.modal.key)
    }
    if (!isMob && snap.menuEngaged) {
      return makeMenuPose(this.W, this.H, false, sideW, getThreadMenuFocusY())
    }
    if (snap.base.role === 'hidden') return null
    if (snap.base.role === 'home') return makeHomeAPose(this.W, this.H, isMob, sideW)
    if (snap.base.role === 'menu') return makeMenuPose(this.W, this.H, isMob, sideW, getThreadMenuFocusY())
    if (snap.base.role === 'tasks') return makeTasksPose(this.W, this.H, isMob, sideW, getThreadTasksTabX())
    if (snap.base.role === 'spine') return makeSpinePose(this.W, this.H, isMob, sideW, snap.base.key, focus.y)
    if (snap.base.role === 'horizon') return makeHorizonPose(this.W, this.H, isMob, sideW, snap.base.key, focus.x)
    if (snap.base.key === 'amb:one') return makeStepPose(this.W, this.H, sideW)
    if (snap.base.role === 'ambient') return makeAmbientPose(this.W, this.H, isMob, sideW, snap.base.key)
    if (snap.base.role === 'atlas') return makeAtlasPathPose(this.W, this.H, isMob, sideW, snap.base.atlasPath)
    return makeHeaderPose(this.W, this.H, isMob, sideW, snap.base.key)
  }

  private enterPlayground(target: { x: number; y: number }) {
    const seedPts = this.currentPts.length >= 4 ? this.currentPts : this.pose
    initPlaygroundChain(this.pg, this.W, this.H, seedPts.length >= 4 ? seedPts : undefined)
    this.pgPointer = {
      x: target.x,
      y: target.y,
      smoothX: target.x,
      smoothY: target.y,
      active: true,
      lastMoveTime: this.clock,
    }
    this.inPlayground = true
    this.transActive = false
    this.dynActive = false
    this.widthDyn.snap(this.width)
    if (this.atlasPhase !== 'done') this.setAtlasPhase('done', 0, 0)
    this.poseRole = 'playground'
    this.poseKey = 'playground'
    this.targetWidth = this.isMobile() ? 20 : Math.round(22 * viewportWidthScale(this.W))
    this.crossingsDirty = true
    emitPlaygroundHud(getPlaygroundHudState(this.pg))
  }

  private exitPlaygroundToCurrentPose() {
    const curPts = resample(
      this.pg.nodes.map((n) => ({ x: n.x, y: n.y, layer: 0 })),
      RESAMPLE_COUNT,
    ).pts
    this.inPlayground = false
    const next = this.computeDesiredPose()
    if (!next) {
      this.pose = []
      this.currentPts = []
      this.poseKey = 'hidden'
      this.poseRole = 'hidden'
      this.transActive = false
      this.dynActive = false
      return
    }
    this.poseKey = next.key
    this.poseRole = next.role
    this.pose = next.pts
    this.targetWidth = next.width
    this.crossingsDirty = true
    if (!this.isStaticMode() && curPts.length >= 4) {
      this.ribbonDyn.snap(curPts)
      this.widthDyn.snap(this.width)
      this.launchTipFirstTransition(curPts, next.pts, this.width, next.width, 0.7)
    } else {
      this.currentPts = next.pts
      this.width = next.width
      this.ribbonDyn.snap(next.pts)
      this.widthDyn.snap(next.width)
      this.transActive = false
      this.dynActive = false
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

    // Cancel any running Atlas intro if user opens modal/menu or navigates away
    if (this.atlasPhase !== 'done' && (snap.modal || snap.menuEngaged || snap.base.role !== 'atlas')) {
      this.setAtlasPhase('done', 0, 0)
    }

    const next = this.computeDesiredPose()
    if (!next) {
      this.pose = []
      this.currentPts = []
      this.poseKey = 'hidden'
      this.poseRole = 'hidden'
      this.transActive = false
      this.dynActive = false
      this.crossingsDirty = true
      return
    }

    if (instant || !this.currentPts.length || this.isStaticMode()) {
      this.pose = next.pts
      this.currentPts = next.pts
      this.poseKey = next.key
      this.poseRole = next.role
      this.width = next.width
      this.targetWidth = next.width
      this.ribbonDyn.snap(next.pts)
      this.widthDyn.snap(next.width)
      this.homePressDyn.snap(this.isStaticMode() ? 0 : this.homePressTarget)
      this.transActive = false
      this.dynActive = false
      this.crossingsDirty = true
      if (next.atlasPath) this.prevAtlasPath = next.atlasPath
      return
    }

    if (next.key === this.poseKey) {
      if (this.posesDiffer(next.pts, this.pose) || Math.abs(next.width - this.targetWidth) > 0.1) {
        if (Math.abs(this.poseSpan(next.pts) - this.poseSpan(this.pose)) > 1) {
          this.crossingsDirty = true
        }
        this.pose = next.pts
        this.targetWidth = next.width
        if (!this.transActive) {
          if (!this.dynActive) {
            this.dynProfile = 'anchor'
            this.dynPivotU = 0
            this.dynActive = true
          }
        } else {
          this.transToPts = next.pts
          this.transToW = next.width
        }
      }
      return
    }

    const prevKey = this.poseKey
    const curPts = this.currentPts.map((p) => ({ x: p.x, y: p.y, layer: p.layer }))
    const curW = this.width
    const wasAtlas = prevKey.startsWith('atlas:') && prevKey !== 'atlas:intro'
    const isAtlas = next.key.startsWith('atlas:')
    const sameMorphFamily =
      (prevKey.startsWith('hdr:') && next.key.startsWith('hdr:')) ||
      (prevKey.startsWith('spine:') && next.key.startsWith('spine:')) ||
      (prevKey.startsWith('hor:') && next.key.startsWith('hor:')) ||
      (prevKey.startsWith('frame:') && next.key.startsWith('frame:')) ||
      (prevKey.startsWith('tasks:') && next.key.startsWith('tasks:')) ||
      (prevKey.startsWith('menu:') && next.key.startsWith('menu:')) ||
      (prevKey.startsWith('amb:') && next.key.startsWith('amb:'))

    this.poseKey = next.key
    this.poseRole = next.role
    this.pose = next.pts
    this.targetWidth = next.width
    this.crossingsDirty = true

    if (sameMorphFamily) {
      this.transActive = false
      this.dynProfile = next.role === 'ambient' ? 'ambient' : 'morph'
      this.dynPivotU = 0
      this.dynActive = true
      return
    }

    if (wasAtlas && isAtlas) {
      const nextPath = next.atlasPath ?? []
      let shared = 0
      const maxShared = Math.min(this.prevAtlasPath.length, nextPath.length)
      while (shared < maxShared && this.prevAtlasPath[shared] === nextPath[shared]) shared++
      const denom = Math.max(1, Math.max(this.prevAtlasPath.length, nextPath.length) - 1)
      this.prevAtlasPath = nextPath

      this.transActive = false
      this.dynProfile = 'atlas'
      this.dynPivotU = Math.max(0, (shared - 1) / denom)
      this.dynActive = true
      return
    }

    if (next.atlasPath) this.prevAtlasPath = next.atlasPath
    this.launchTipFirstTransition(curPts, next.pts, curW, next.width, LOCKED_CRAFT.transitionSpeed / 1000)
  }

  private buildTipFirstBridge(fromPts: ThreadPoint[], toPts: ThreadPoint[]): ThreadPoint[] {
    const fEnd = fromPts[fromPts.length - 1]!
    const fPrev = fromPts[Math.max(0, fromPts.length - 5)]!
    const tStart = toPts[0]!
    const tNext = toPts[Math.min(toPts.length - 1, 5)]!
    const d = Math.hypot(tStart.x - fEnd.x, tStart.y - fEnd.y)
    const hLen = Math.min(180, Math.max(40, d * 0.42))
    const fAng = Math.atan2(fEnd.y - fPrev.y, fEnd.x - fPrev.x)
    const tAng = Math.atan2(tNext.y - tStart.y, tNext.x - tStart.x)
    const bridge = sampleChain(
      [
        [
          { x: fEnd.x, y: fEnd.y, l: fEnd.layer },
          { x: fEnd.x + Math.cos(fAng) * hLen, y: fEnd.y + Math.sin(fAng) * hLen, l: 0.5 },
          { x: tStart.x - Math.cos(tAng) * hLen, y: tStart.y - Math.sin(tAng) * hLen, l: 0.5 },
          { x: tStart.x, y: tStart.y, l: tStart.layer },
        ],
      ],
      28,
    )
    return [...fromPts, ...bridge.slice(1, -1), ...toPts]
  }

  private launchTipFirstTransition(
    oldPts: ThreadPoint[],
    newPts: ThreadPoint[],
    fromW: number,
    toW: number,
    durSec: number,
  ) {
    this.transToPts = newPts
    this.transBridge = this.buildTipFirstBridge(oldPts, newPts)
    this.transFromLen = pathLength(oldPts)
    this.transToLen = pathLength(newPts)
    this.transTotalLen = pathLength(this.transBridge)
    this.transFromW = fromW
    this.transToW = toW
    this.transT = 0
    this.transDur = Math.max(0.25, durSec)
    // Preserve momentum without introducing a frame-0 derivative spike on the bridge swap
    this.ribbonDyn.syncPrevTargets(oldPts)
    this.widthDyn.syncPrevTarget(fromW)
    this.transActive = true
    this.dynProfile = 'flight'
    this.dynPivotU = 0
    this.dynActive = true
  }

  private stepMotion(dt: number) {
    if (this.inPlayground) {
      if (!this.isStaticMode()) {
        this.pgPointer.smoothX = lerp(this.pgPointer.smoothX, this.pgPointer.x, 1 - Math.exp(-dt * 7))
        this.pgPointer.smoothY = lerp(this.pgPointer.smoothY, this.pgPointer.y, 1 - Math.exp(-dt * 7))
        stepPlaygroundWorld(
          this.pg,
          dt,
          this.W,
          this.H,
          this.clock,
          {
            x: this.pgPointer.smoothX,
            y: this.pgPointer.smoothY,
            active: this.pgPointer.active,
            lastMoveTime: this.pgPointer.lastMoveTime,
          },
          (strength) => this.triggerCompletionShimmer(strength),
        )
        emitPlaygroundHud(getPlaygroundHudState(this.pg))
      }
      this.currentPts = resample(
        this.pg.nodes.map((n) => ({ x: n.x, y: n.y, layer: 0 })),
        RESAMPLE_COUNT,
      ).pts
      if (this.isStaticMode()) {
        this.widthDyn.snap(this.targetWidth)
        this.width = this.targetWidth
      } else {
        this.widthDyn.step(dt, this.targetWidth, WIDTH_PROFILE, 0.05, 0.3)
        this.width = Math.max(2, this.widthDyn.y)
      }
      return
    }

    // Atlas Editorial Italic write-in (0.40x slender nib) -> camera pan (swell to 1.0x)
    if (this.atlasPhase !== 'done') {
      const isMob = this.isMobile()
      const fullW = Math.round((isMob ? 16 : 18) * viewportWidthScale(this.W))
      const slenderW = fullW * 0.4

      if (this.atlasPhase === 'write') {
        this.atlasPhaseT = Math.min(1, this.atlasPhaseT + dt / 1.15)
        const word = generateEditorialAtlasWord(this.W, this.H, 0, 0)
        const count = Math.max(2, Math.floor(smoothEase(this.atlasPhaseT) * word.length))
        this.currentPts = resample(word.slice(0, count), RESAMPLE_COUNT).pts
        this.width = lerp(this.width, slenderW, Math.min(1, dt * 16))
        this.widthDyn.snap(this.width)
        if (this.atlasPhaseT >= 1) {
          this.atlasPhaseT = 0
          this.setAtlasPhase('pan', isMob ? 0 : -this.W, isMob ? -this.H : 0)
          this.triggerCompletionShimmer(0.78)
        }
        return
      }

      if (this.atlasPhase === 'pan') {
        this.atlasPhaseT = Math.min(1, this.atlasPhaseT + dt / 0.86)
        const e = smoothEase(this.atlasPhaseT)
        const camX = isMob ? 0 : lerp(-this.W, 0, e)
        const camY = isMob ? lerp(-this.H, 0, e) : 0
        this.setAtlasPhase('pan', camX, camY)

        const wordInWorld = generateEditorialAtlasWord(this.W, this.H, isMob ? 0 : -this.W, isMob ? -this.H : 0)
        const targetTree = makeAtlasPathPose(this.W, this.H, isMob, this.getSidebarWidth(), getThreadSnapshot().base.atlasPath, camX, camY)
        const bridge = this.buildTipFirstBridge(wordInWorld, targetTree.pts)
        const lenA = pathLength(wordInWorld)
        const lenB = pathLength(targetTree.pts)
        const total = pathLength(bridge)
        const sliced = slicePathByDist(bridge, lerp(0, Math.max(0, total - lenB), e), lerp(lenA, total, e), RESAMPLE_COUNT)
        this.currentPts = sliced.map((p) => ({ x: p.x - camX, y: p.y - camY, layer: p.layer }))
        this.width = lerp(slenderW, targetTree.width, e)
        this.widthDyn.snap(this.width)

        if (this.atlasPhaseT >= 1) {
          const settled = makeAtlasPathPose(
            this.W,
            this.H,
            isMob,
            this.getSidebarWidth(),
            getThreadSnapshot().base.atlasPath,
            camX,
            camY,
          )
          this.transActive = false
          this.dynActive = false
          this.pose = settled.pts
          this.currentPts = settled.pts
          this.poseKey = settled.key
          this.width = settled.width
          this.targetWidth = settled.width
          this.ribbonDyn.snap(settled.pts)
          this.widthDyn.snap(settled.width)
          this.prevAtlasPath = settled.atlasPath ?? []
          this.setAtlasPhase('done', 0, 0)
        }
        return
      }
    }

    if (this.transActive) {
      this.transT = Math.min(1, this.transT + dt / this.transDur)
      const e = smoothEase(this.transT)
      const startD = lerp(0, Math.max(0, this.transTotalLen - this.transToLen), e)
      const endD = lerp(this.transFromLen, this.transTotalLen, Math.pow(e, 0.84))
      const slicePts = slicePathByDist(this.transBridge, startD, endD, RESAMPLE_COUNT)
      this.ribbonDyn.step(dt, slicePts, RIBBON_PROFILES.flight, 0, true)
      this.currentPts = this.ribbonDyn.getPoints()
      // Continuous width interpolation during unspool (zero post-arrival pop-widen)
      this.widthDyn.step(dt, lerp(this.transFromW, this.transToW, e), WIDTH_PROFILE, 0.05, 0.3)
      this.width = Math.max(2, this.widthDyn.y)
      if (this.transT >= 1) {
        this.transActive = false
        this.pose = this.transToPts
        this.targetWidth = this.transToW
        // Carry arrival momentum smoothly into a calligraphic settle
        this.dynProfile = 'settle'
        this.dynPivotU = 0
        this.dynActive = true
      }
      return
    }

    if (this.dynActive && this.pose.length === RESAMPLE_COUNT) {
      const settled = this.ribbonDyn.step(dt, this.pose, RIBBON_PROFILES[this.dynProfile], this.dynPivotU, false)
      this.widthDyn.step(dt, this.targetWidth, WIDTH_PROFILE, 0.05, 0.3)
      this.currentPts = this.ribbonDyn.getPoints()
      this.width = Math.max(2, this.widthDyn.y)
      if (settled) {
        this.dynActive = false
        this.currentPts = this.pose
        this.crossingsDirty = true
      }
      return
    }

    if (!this.widthDyn.isSettled(0.05, 0.3)) {
      this.widthDyn.step(dt, this.targetWidth, WIDTH_PROFILE, 0.05, 0.3)
    }
    this.width = Math.max(2, this.widthDyn.y)
    if (this.pose.length) this.currentPts = this.pose
  }

  /** Gentle scene-specific calm idle breathing (pointerBreeze = 0 everywhere outside Playground). */
  private applyCalmIdle(basePts: ThreadPoint[]): ThreadPoint[] {
    if (this.isStaticMode() || this.inPlayground || this.atlasPhase !== 'done' || basePts.length < 3) return basePts
    const isFrame = this.poseRole === 'frame'
    const isHome = this.poseRole === 'home'
    const pressTighten = isHome ? 1 - this.homePress * 0.45 : 1
    const active = this.compActive && !this.transActive
    const envelope = active ? Math.sin(this.compT * Math.PI) ** 2 : 0
    const tuck = this.gesture === 'gather' && isHome ? 0.065 * envelope : 0
    const exhale = this.gesture === 'settle' ? envelope : 0
    // A slow expansion and longer release. No timer or breathing target.
    const quiet = this.poseKey === 'amb:one:quiet' && !this.transActive
    const phase = (this.clock % 10) / 10
    const easeOut = quiet ? smoothEase(phase < 0.4 ? 1 - phase / 0.4 : (phase - 0.4) / 0.6) : 0
    const pressScale = (isHome && this.homePress > 0.005 ? 1 - this.homePress * 0.04 : 1) - tuck - easeOut * 0.24 - (isHome ? exhale * 0.045 : 0)
    const amp = (isFrame ? 1.8 : this.poseRole === 'ambient' ? 2.1 : 1.5) * pressTighten

    let cx = 0
    let cy = 0
    if (pressScale < 1) {
      for (const p of basePts) {
        cx += p.x
        cy += p.y
      }
      cx /= basePts.length
      cy /= basePts.length
    }

    const t = this.clock
    const n = basePts.length
    const out: ThreadPoint[] = new Array(n)
    for (let i = 0; i < n; i++) {
      const p = basePts[i]!
      const prev = basePts[Math.max(0, i - 1)]!
      const next = basePts[Math.min(n - 1, i + 1)]!
      const dx = next.x - prev.x
      const dy = next.y - prev.y
      const len = Math.hypot(dx, dy) || 1
      const nx = -dy / len
      const ny = dx / len
      const u = i / (n - 1)
      const env = isFrame ? 0.65 + 0.35 * Math.sin(u * Math.PI) : Math.sin(u * Math.PI)
      const sway = (Math.sin(u * 4.5 + t * 1.05) * 0.65 + Math.sin(u * 7.5 - t * 0.62) * 0.35) * amp * env * (1 - exhale)
      const lift = this.gesture === 'lift' ? 8 * envelope * Math.exp(-16 * (u - this.compT) ** 2) : 0
      const px = pressScale < 1 ? cx + (p.x - cx) * pressScale : p.x
      const py = pressScale < 1 ? cy + (p.y - cy) * pressScale : p.y
      out[i] = { x: px + nx * sway, y: py + ny * sway - lift + (isHome ? 8 * exhale + 80 * tuck : 0), layer: p.layer }
    }
    return out
  }

  private traceRibbonPoly(ctx: CanvasRenderingContext2D, poly: RibbonPolygon) {
    const { left, right } = poly
    const n = left.length
    if (n < 2) return
    ctx.beginPath()
    ctx.moveTo(left[0]!.x, left[0]!.y)
    for (let i = 1; i < n; i++) ctx.lineTo(left[i]!.x, left[i]!.y)
    for (let i = n - 1; i >= 0; i--) ctx.lineTo(right[i]!.x, right[i]!.y)
    ctx.closePath()
  }

  private buildRibbonGradient(ctx: CanvasRenderingContext2D, pts: ThreadPoint[]): CanvasGradient {
    let minX = Infinity
    let maxX = -Infinity
    let minY = Infinity
    let maxY = -Infinity
    for (const p of pts) {
      if (p.x < minX) minX = p.x
      if (p.x > maxX) maxX = p.x
      if (p.y < minY) minY = p.y
      if (p.y > maxY) maxY = p.y
    }
    const cx = (minX + maxX) * 0.5
    const cy = (minY + maxY) * 0.5
    const rad = Math.max(90, Math.hypot(maxX - minX, maxY - minY) * 0.56)
    const ang = this.isStaticMode() ? 0.45 : this.clock * 0.28
    const g = ctx.createLinearGradient(
      cx + Math.cos(ang) * rad,
      cy + Math.sin(ang) * rad,
      cx - Math.cos(ang) * rad,
      cy - Math.sin(ang) * rad,
    )

    if (this.inPlayground && this.pg.rainbowMode) {
      const baseHue = (this.clock * 75) % 360
      g.addColorStop(0.0, `hsl(${baseHue % 360}, 92%, 68%)`)
      g.addColorStop(0.25, `hsl(${(baseHue + 65) % 360}, 90%, 64%)`)
      g.addColorStop(0.5, `hsl(${(baseHue + 140) % 360}, 88%, 62%)`)
      g.addColorStop(0.75, `hsl(${(baseHue + 215) % 360}, 92%, 66%)`)
      g.addColorStop(1.0, `hsl(${(baseHue + 290) % 360}, 90%, 64%)`)
      return g
    }

    const stops = [0, 0.25, 0.52, 0.78, 1]
    for (let i = 0; i < 5; i++) {
      g.addColorStop(stops[i]!, lerpHex(DAY_STOPS[i]!, NIGHT_STOPS[i]!, this.darkMix))
    }
    return g
  }

  private findCrossings(pts: ThreadPoint[]): Crossing[] {
    const M = pts.length
    const hits: Crossing[] = []
    for (let i = 1; i < M - 2; i++) {
      if (pts[i]!.layer < 0.5) continue
      const a = pts[i]!
      const b = pts[i + 1]!
      const aMinX = Math.min(a.x, b.x)
      const aMaxX = Math.max(a.x, b.x)
      const aMinY = Math.min(a.y, b.y)
      const aMaxY = Math.max(a.y, b.y)
      const r1x = b.x - a.x
      const r1y = b.y - a.y
      for (let j = 1; j < M - 2; j++) {
        if (pts[j]!.layer >= 0.5 || Math.abs(i - j) < 10) continue
        const c = pts[j]!
        const d = pts[j + 1]!
        if (Math.max(c.x, d.x) < aMinX || Math.min(c.x, d.x) > aMaxX) continue
        if (Math.max(c.y, d.y) < aMinY || Math.min(c.y, d.y) > aMaxY) continue
        const r2x = d.x - c.x
        const r2y = d.y - c.y
        const den = r1x * r2y - r1y * r2x
        if (Math.abs(den) < 1e-9) continue
        const qx = c.x - a.x
        const qy = c.y - a.y
        const t = (qx * r2y - qy * r2x) / den
        const u = (qx * r1y - qy * r1x) / den
        if (t < 0 || t > 1 || u < 0 || u > 1) continue
        if (hits.some((h) => Math.abs(h.fi - i) < 8 && Math.abs(h.bj - j) < 8)) continue
        const sinT = Math.abs(den) / ((Math.hypot(r1x, r1y) * Math.hypot(r2x, r2y)) || 1)
        hits.push({ fi: i, bj: j, sinT })
      }
    }
    return hits
  }

  private drawCrossingDepth(
    pts: ThreadPoint[],
    lw: number,
    bodyGrad: CanvasGradient,
    bodyPoly: RibbonPolygon,
    crestPoly: RibbonPolygon,
  ) {
    const cacheKey = `${this.poseKey}:${this.W}x${this.H}:${pts.length}`
    let hits: Crossing[]
    if (this.transActive || this.dynActive || this.crossingsDirty || this.cachedCrossingsKey !== cacheKey) {
      hits = this.findCrossings(pts)
      if (!this.transActive && !this.dynActive) {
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
    octx.clearRect(0, 0, this.occ.width, this.occ.height)
    octx.setTransform(this.DPR, 0, 0, this.DPR, 0, 0)

    const slicePoly = (poly: RibbonPolygon, idx: number, radius: number): RibbonPolygon => {
      const s = Math.max(0, idx - radius)
      const e = Math.min(poly.left.length - 1, idx + radius)
      return {
        left: poly.left.slice(s, e + 1),
        right: poly.right.slice(s, e + 1),
      }
    }

    const dm = this.darkMix
    const shRgb = dm >= 0.5 ? '2, 6, 16' : '92, 58, 8'

    for (const h of hits) {
      const fPoly = slicePoly(bodyPoly, h.fi, 6)
      const bPoly = slicePoly(bodyPoly, h.bj, 9)
      if (fPoly.left.length < 3 || bPoly.left.length < 3) continue

      // Soft contact shadow masked strictly to the under-strand polygon
      octx.save()
      octx.globalCompositeOperation = 'source-over'
      octx.translate(0, lw * 0.14)
      octx.fillStyle = `rgba(${shRgb}, ${lerp(0.16, 0.34, dm).toFixed(3)})`
      this.traceRibbonPoly(octx, fPoly)
      octx.fill()
      octx.restore()

      octx.globalCompositeOperation = 'destination-in'
      octx.fillStyle = '#000'
      this.traceRibbonPoly(octx, bPoly)
      octx.fill()
      octx.globalCompositeOperation = 'source-over'
    }

    const ctx = this.ctx
    ctx.save()
    ctx.setTransform(1, 0, 0, 1, 0, 0)
    ctx.drawImage(this.occ, 0, 0)
    ctx.restore()

    // Re-ink over-strand crisp body & specular ridge cleanly over the contact shadow
    for (const h of hits) {
      const fPoly = slicePoly(bodyPoly, h.fi, 6)
      const fCrest = slicePoly(crestPoly, h.fi, 6)
      if (fPoly.left.length < 3 || fCrest.left.length < 3) continue
      ctx.save()
      ctx.fillStyle = bodyGrad
      this.traceRibbonPoly(ctx, fPoly)
      ctx.fill()
      ctx.fillStyle = 'rgba(255, 254, 244, 0.28)'
      this.traceRibbonPoly(ctx, fCrest)
      ctx.fill()
      ctx.restore()
    }
  }

  private drawGoldenRibbon(pts: ThreadPoint[], width: number) {
    if (pts.length < 3) return
    const ctx = this.ctx
    const isBackdrop =
      this.poseRole === 'tasks' ||
      this.poseRole === 'spine' ||
      this.poseRole === 'horizon' ||
      this.poseRole === 'header'
    const alpha = isBackdrop ? lerp(0.92, 0.89, this.darkMix) : 1.0
    const isAmbient = this.poseRole === 'ambient'
    const ambientBoost = isAmbient ? 1.24 : 1.0

    const staticMode = this.isStaticMode()
    const compWave = this.compActive ? Math.sin(this.compT * Math.PI) * this.compStrength : 0
    const loadingBreath = this.loading && !staticMode ? 0.45 + 0.35 * Math.sin(this.clock * 4.2) : 0
    const pressBoost = this.poseRole === 'home' ? this.homePress * 0.72 : 0
    const breath = staticMode ? 1 : 0.84 + 0.16 * Math.sin(this.clock * 1.1)
    const auraScale = LOCKED_CRAFT.auraIntensity * ambientBoost * (breath + loadingBreath * 0.65 + compWave * 0.95 + pressBoost)

    ctx.save()

    const cl = prepareRibbonCenterline(pts, width, 0)

    // PASS 1: Concentric Halo Aura strictly BEHIND the crisp ribbon core
    for (const L of AURA_LAYERS) {
      ctx.fillStyle = rgbCss(AURA_RGB, Math.min(0.42, L.a * auraScale * alpha))
      this.traceRibbonPoly(ctx, buildPolygonFromCenterline(cl, width, L.m, 0))
      ctx.fill()
    }

    // PASS 2: Offset lifted drop shadow + orbiting 5-stop liquid-gold body polygon
    const bodyPoly = buildPolygonFromCenterline(cl, width, 1.0, 0)
    const crestPoly = buildPolygonFromCenterline(cl, width, 0.16, -0.24)
    const shAlpha = lerp(0.075, 0.18, this.darkMix) * alpha
    for (const s of [
      { dy: width * 0.14, a: shAlpha * 0.5 },
      { dy: width * 0.06, a: shAlpha },
    ]) {
      ctx.save()
      ctx.translate(0, s.dy)
      ctx.fillStyle = `rgba(12, 10, 8, ${s.a.toFixed(4)})`
      this.traceRibbonPoly(ctx, bodyPoly)
      ctx.fill()
      ctx.restore()
    }

    const bodyGrad = this.buildRibbonGradient(ctx, pts)
    ctx.save()
    ctx.globalAlpha = alpha
    ctx.fillStyle = bodyGrad
    this.traceRibbonPoly(ctx, bodyPoly)
    ctx.fill()
    ctx.restore()

    // PASS 3: Clipped Organic Dual-Wave Sheen + Loading Comet + Global Simultaneous Completion Swell
    ctx.save()
    this.traceRibbonPoly(ctx, bodyPoly)
    ctx.clip()

    const drawLuminousWave = (uPos: number, radMult: number, a: number, rgb: readonly [number, number, number] = [255, 252, 236]) => {
      const wrapU = ((uPos % 1) + 1) % 1
      const idx = Math.max(0, Math.min(pts.length - 1, Math.floor(wrapU * (pts.length - 1))))
      const c = pts[idx]!
      const r = Math.max(66, width * radMult)
      const rg = ctx.createRadialGradient(c.x, c.y, 0, c.x, c.y, r)
      rg.addColorStop(0, rgbCss(rgb, Math.min(0.92, a)))
      rg.addColorStop(0.55, rgbCss(rgb, a * 0.42))
      rg.addColorStop(1, rgbCss(rgb, 0))
      ctx.fillStyle = rg
      ctx.fillRect(c.x - r, c.y - r, r * 2, r * 2)
    }

    const sheenBoost = isAmbient ? 1.32 : 1.0
    if (!staticMode) {
      const u1 = 0.5 + 0.46 * Math.sin(this.clock * LOCKED_CRAFT.sheenSpeed * 1.15)
      const u2 = 0.5 + 0.46 * Math.cos(this.clock * LOCKED_CRAFT.sheenSpeed * 0.8 + 1.1)
      drawLuminousWave(u1, 4.0, LOCKED_CRAFT.sheenIntensity * 0.65 * sheenBoost * alpha)
      drawLuminousWave(u2, 3.6, LOCKED_CRAFT.sheenIntensity * 0.5 * sheenBoost * alpha)
    } else {
      drawLuminousWave(0.42, 4.2, LOCKED_CRAFT.sheenIntensity * 0.5 * alpha)
    }

    // Loading Shimmer: calm traveling golden pulse while syncing/saving/fetching
    if (this.loading && !staticMode) {
      const cometU = (this.clock * 0.85) % 1
      drawLuminousWave(cometU, 5.2, 0.9, [255, 254, 246])
      drawLuminousWave(cometU - 0.09, 3.8, 0.5, [255, 236, 170])
    }

    if (compWave > 0 && this.gesture === 'gather') {
      // Both ends meet in the middle when a capture is safely filed.
      const u = 0.5 * smoothEase(this.compT)
      drawLuminousWave(u, 4, compWave * 0.86)
      drawLuminousWave(1 - u, 4, compWave * 0.86)
    }
    // Global Completion Shimmer: simultaneous luminous swell across the ENTIRE ribbon
    if (compWave > 0.005) {
      ctx.fillStyle = `rgba(255, 252, 234, ${Math.min(0.72, compWave * 0.54 * alpha).toFixed(4)})`
      ctx.fillRect(0, 0, this.W, this.H)
    }

    // PASS 4: Crisp Specular Crest along the ribbon ridge
    ctx.fillStyle = `rgba(255, 254, 244, ${Math.min(0.65, (0.28 + compWave * 0.24) * alpha).toFixed(3)})`
    this.traceRibbonPoly(ctx, crestPoly)
    ctx.fill()

    ctx.restore()

    // Over/under crossing contact depth for opaque self-crossings (Home & Menu Signature A)
    if (alpha >= 0.995 && !this.inPlayground && (this.poseRole === 'home' || this.poseRole === 'menu')) {
      this.drawCrossingDepth(pts, width, bodyGrad, bodyPoly, crestPoly)
    }

    if (this.inPlayground && this.pg.deAppler.state !== 'swallowing') {
      drawCuteEyes(ctx, this.pg, pts, width, {
        x: this.pgPointer.smoothX,
        y: this.pgPointer.smoothY,
        active: this.pgPointer.active,
      })
    }

    ctx.restore()
  }

  private drawFrame(dt: number) {
    if (this.destroyed || document.hidden) return
    const ctx = this.ctx
    ctx.clearRect(0, 0, this.W, this.H)

    // Smooth 280ms liquid theme interpolation
    if (this.isStaticMode()) {
      this.darkMix = this.isDark ? 1 : 0
      this.darkMixT = 1
    } else if (this.darkMixT < 1) {
      this.darkMixT = Math.min(1, this.darkMixT + dt / 0.28)
      this.darkMix = lerp(this.darkMixStart, this.darkMixTarget, smoothEase(this.darkMixT))
    }

    // Home A press-charge second-order smoothing
    if (this.isStaticMode()) {
      this.homePress = 0
      this.homePressDyn.snap(0)
    } else {
      this.homePressDyn.step(dt, this.homePressTarget, HOME_PRESS_PROFILE, 0.002, 0.01)
      this.homePress = Math.max(0, Math.min(1.08, this.homePressDyn.y))
    }

    // Global Completion Shimmer decay
    if (this.isStaticMode()) this.compActive = false
    if (this.compActive) {
      this.compT += dt / this.compDur
      if (this.compT >= 1) {
        this.compActive = false
        this.compT = 0
        this.compStrength = 1
      }
    }

    this.stepMotion(dt)
    const renderPts = this.applyCalmIdle(this.currentPts)

    if (this.inPlayground) {
      drawBackyardBase(ctx, this.pg, this.W, this.H, this.darkMix, this.clock)
      if (this.pg.deAppler.state !== 'swallowing' && renderPts.length >= 3) {
        this.drawGoldenRibbon(renderPts, this.width)
      }
      drawMetalCrawlTubeTop(ctx, this.pg, this.darkMix)
      return
    }

    if (renderPts.length >= 3) {
      this.drawGoldenRibbon(renderPts, this.width)
    }
  }

  private needsHighRefresh(): boolean {
    if (this.transActive || this.dynActive || this.inPlayground || this.atlasPhase !== 'done') return true
    if (!this.widthDyn.isSettled(0.05, 0.3) || !this.homePressDyn.isSettled(0.002, 0.01)) return true
    if (this.loading || this.compActive || this.homePress > 0.01 || this.homePressTarget > 0.01) return true
    if (this.darkMixT < 1) return true
    return false
  }

  private tick = (now: number) => {
    if (this.destroyed || document.hidden) {
      this.rafId = null
      return
    }
    if (!this.isStaticMode() && !this.needsHighRefresh() && now - this.lastDrawAt < 32) {
      this.rafId = requestAnimationFrame(this.tick)
      return
    }
    const dt = Math.min(0.045, Math.max(0.001, (now - this.lastTime) / 1000))
    this.lastTime = now
    this.lastDrawAt = now
    if (!this.isStaticMode()) {
      this.clock += dt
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
