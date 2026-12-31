import {
  PLAYGROUND_HEAD_PROFILE,
  PLAYGROUND_TAIL_PROFILE,
  stepSecondOrder2D,
} from './dynamics'
import { lerp, rgbCss } from './math'
import { AMBIENT_CURVE_COUNT, generateAmbientCurve } from './poses'
import type { PlaygroundHudState, ThreadPoint } from './types'

export type PgNode = { x: number; y: number; vx: number; vy: number; prevTx?: number; prevTy?: number }
export type PgTree = { x: number; y: number; r: number; isApple: boolean }
export type PgApple = { x: number; y: number; r: number; bob: number; isGolden: boolean }
export type PgRect = { x: number; y: number; w: number; h: number }
export type PgTube = PgRect & { wallThick: number }
export type PgPuff = { x: number; y: number; vx: number; vy: number; r: number; life: number }
export type PgDeAppler = PgRect & {
  state: 'idle' | 'swallowing'
  timer: number
  cooldown: number
  puffs: PgPuff[]
}

export type PlaygroundWorld = {
  nodes: PgNode[]
  baseNodes: number
  applesEaten: number
  maxApples: number
  rainbowMode: boolean
  apples: PgApple[]
  trees: PgTree[]
  tube: PgTube
  playStruct: PgRect
  sandbox: PgRect
  deAppler: PgDeAppler
  pinwheel: { x: number; y: number; ang: number; vel: number }
  blinkTimer: number
  blinkVal: number
  entryLinks: number[]
  entryTime: number
  idleSec: number
  flourishBlend: number
  flourishCurveIdx: number
  flourishPhase: number
  flourishCurveTimer: number
  flourishSpot: { x: number; y: number; scale: number }
  flourishTargetSpot: { x: number; y: number; scale: number }
  /** Where the head was when the pointer lifted, and how long ago, so it can drift rather than dart. */
  release?: { x: number; y: number; sec: number }
}

/** Seconds to ease from the release point back onto the wandering path. */
export const RELEASE_GLIDE_SEC = 1.8
/** Hardest the head may change velocity (px/s²), so a sharp reversal rounds into a turn. */
export const HEAD_MAX_ACCEL = 3600

export const TUBE_COLLISION_PAD = 10

export function createPlaygroundWorld(): PlaygroundWorld {
  return {
    nodes: [],
    baseNodes: 26,
    applesEaten: 0,
    maxApples: 4,
    rainbowMode: false,
    apples: [],
    trees: [],
    tube: { x: 0, y: 0, w: 204, h: 86, wallThick: 14 },
    playStruct: { x: 0, y: 0, w: 96, h: 68 },
    sandbox: { x: 0, y: 0, w: 94, h: 62 },
    deAppler: { x: 0, y: 0, w: 82, h: 70, state: 'idle', timer: 0, cooldown: 0, puffs: [] },
    pinwheel: { x: 0, y: 0, ang: 0, vel: 1.2 },
    blinkTimer: 2.4,
    blinkVal: 0,
    entryLinks: [],
    entryTime: 0,
    idleSec: 0,
    flourishBlend: 0,
    flourishCurveIdx: 0,
    flourishPhase: 0,
    flourishCurveTimer: 0,
    flourishSpot: { x: 400, y: 300, scale: 62 },
    flourishTargetSpot: { x: 400, y: 300, scale: 62 },
  }
}

export function layoutPlaygroundWorld(pg: PlaygroundWorld, W: number, H: number): void {
  const skyH = Math.max(70, H * 0.14)
  pg.trees = [
    { x: W * 0.12, y: skyH + 54, r: 34, isApple: true },
    { x: W * 0.88, y: skyH + 58, r: 35, isApple: true },
    { x: W * 0.13, y: H - 68, r: 32, isApple: true },
    { x: W * 0.50, y: skyH + 46, r: 28, isApple: false },
  ]
  pg.playStruct = { x: W * 0.72, y: skyH + 92, w: Math.min(92, W * 0.21), h: 66 }
  pg.sandbox = { x: W * 0.28, y: H - 84, w: Math.min(92, W * 0.21), h: 60 }
  // Enlarged grey corrugated metal crawl-tube with generous tunnel clearance
  pg.tube = {
    x: W * 0.50,
    y: H * 0.63,
    w: Math.min(232, Math.max(156, W * 0.42)),
    h: Math.min(96, Math.max(78, H * 0.13)),
    wallThick: 14,
  }
  pg.deAppler = {
    x: W * 0.84,
    y: H * 0.79,
    w: 82,
    h: 70,
    state: pg.deAppler.state,
    timer: pg.deAppler.timer,
    cooldown: pg.deAppler.cooldown,
    puffs: pg.deAppler.puffs,
  }
  pg.pinwheel = { x: W * 0.30, y: skyH + 66, ang: pg.pinwheel.ang, vel: pg.pinwheel.vel }
  ensureAppleConservation(pg, W, H)
}

export function ensureAppleConservation(pg: PlaygroundWorld, W: number, H: number, rng: () => number = Math.random): void {
  const skyH = Math.max(70, H * 0.14)
  const appleTrees = pg.trees.filter((t) => t.isApple)
  while (pg.apples.length + pg.applesEaten > pg.maxApples) pg.apples.pop()
  let guard = 0
  while (pg.apples.length + pg.applesEaten < pg.maxApples && guard++ < 28) {
    const tree = appleTrees[Math.floor(rng() * appleTrees.length)] ?? { x: W * 0.28, y: H * 0.42 }
    const ang = rng() * Math.PI * 2
    const dist = 50 + rng() * 56
    const ax = Math.max(36, Math.min(W - 36, tree.x + Math.cos(ang) * dist))
    const ay = Math.max(skyH + 36, Math.min(H - 42, tree.y + Math.sin(ang) * dist))
    const hasGolden = pg.apples.some((a) => a.isGolden) || pg.rainbowMode
    const isGolden = !hasGolden && rng() < 0.28
    pg.apples.push({ x: ax, y: ay, r: 9.5, bob: rng() * Math.PI * 2, isGolden })
  }
}

export function getPlaygroundHudState(pg: PlaygroundWorld): PlaygroundHudState {
  return {
    applesEaten: pg.applesEaten,
    maxApples: pg.maxApples,
    rainbowMode: pg.rainbowMode,
    idleFlourish: pg.idleSec >= 5.0,
    swallowing: pg.deAppler.state === 'swallowing',
  }
}

/** Find an obstacle-free center and safe flourish radius avoiding every yard fixture. */
export function findSafeFlourishSpot(
  pg: PlaygroundWorld,
  W: number,
  H: number,
  rng: () => number = Math.random,
): { x: number; y: number; scale: number; clearance: number } {
  const skyH = Math.max(70, H * 0.14)
  const obstacles = [
    ...pg.trees.map((t) => ({ x: t.x, y: t.y, r: t.r + 22 })),
    { x: pg.tube.x, y: pg.tube.y, r: Math.hypot(pg.tube.w * 0.5, pg.tube.h * 0.5) + 18 },
    { x: pg.playStruct.x, y: pg.playStruct.y, r: Math.max(pg.playStruct.w, pg.playStruct.h) * 0.68 + 16 },
    { x: pg.sandbox.x, y: pg.sandbox.y, r: Math.max(pg.sandbox.w, pg.sandbox.h) * 0.68 + 14 },
    { x: pg.pinwheel.x, y: pg.pinwheel.y, r: 44 },
    { x: pg.deAppler.x, y: pg.deAppler.y, r: 62 },
  ]

  let best = { x: W * 0.44, y: H * 0.40, scale: 42, clearance: -999 }
  for (let attempt = 0; attempt < 36; attempt++) {
    const cx = 64 + rng() * Math.max(40, W - 128)
    const cy = skyH + 56 + rng() * Math.max(40, H - skyH - 112)
    let minClear = Math.min(cx - 28, W - 28 - cx, cy - (skyH + 24), H - 28 - cy)
    for (const ob of obstacles) {
      minClear = Math.min(minClear, Math.hypot(cx - ob.x, cy - ob.y) - ob.r)
    }
    if (minClear > best.clearance) {
      const safeR = Math.max(38, Math.min(92, minClear * 0.78))
      best = { x: cx, y: cy, scale: safeR, clearance: minClear }
    }
  }
  return best
}

export function initPlaygroundChain(pg: PlaygroundWorld, W: number, H: number, seedPts?: ThreadPoint[]): void {
  layoutPlaygroundWorld(pg, W, H)
  const targetCount = pg.baseNodes + pg.applesEaten * 8
  const spacing = Math.max(7, Math.min(W, H) * 0.013)
  let seed: { x: number; y: number }[]
  if (seedPts && seedPts.length >= 2) {
    seed = []
    for (let i = 0; i < targetCount; i++) {
      const idx = Math.min(seedPts.length - 1, Math.round((i / Math.max(1, targetCount - 1)) * (seedPts.length - 1)))
      const p = seedPts[idx]!
      seed.push({ x: p.x, y: p.y })
    }
  } else {
    seed = Array.from({ length: targetCount }, (_, i) => ({
      x: W * 0.48 - i * spacing,
      y: H * 0.42,
    }))
  }
  pg.nodes = seed.map((p) => ({ x: p.x, y: p.y, vx: 0, vy: 0, prevTx: p.x, prevTy: p.y }))
  // The Home crest has much more arc length than the yard chain. Unfold
  // each link gradually, including the shorter links at the tight folds.
  pg.entryTime = 0
  pg.entryLinks = seedPts ? seed.map((p, i) => {
    const prev = seed[i - 1]
    return prev ? Math.hypot(p.x - prev.x, p.y - prev.y) : spacing
  }) : []
  pg.idleSec = 0
  pg.release = undefined
  pg.flourishBlend = 0
  pg.flourishCurveTimer = 0
  const sp = findSafeFlourishSpot(pg, W, H)
  pg.flourishSpot = { x: sp.x, y: sp.y, scale: sp.scale }
  pg.flourishTargetSpot = { x: sp.x, y: sp.y, scale: sp.scale }
}

/** Standard closest-point AABB pushout for a solid obstacle box. */
export function resolveRectCollision(
  pt: { x: number; y: number },
  rx: number,
  ry: number,
  rw: number,
  rh: number,
  pad = 8,
): void {
  const left = rx - rw * 0.5 - pad
  const right = rx + rw * 0.5 + pad
  const top = ry - rh * 0.5 - pad
  const bot = ry + rh * 0.5 + pad
  if (pt.x > left && pt.x < right && pt.y > top && pt.y < bot) {
    const dl = pt.x - left
    const dr = right - pt.x
    const dt = pt.y - top
    const db = bot - pt.y
    const m = Math.min(dl, dr, dt, db)
    if (m === dt) pt.y = top
    else if (m === db) pt.y = bot
    else if (m === dl) pt.x = left
    else pt.x = right
  }
}

export function getTubeWallBoxes(tube: PgTube): { top: PgRect; bottom: PgRect } {
  const halfH = tube.h * 0.44
  const wallH = Math.max(10, tube.wallThick)
  const w = tube.w * 0.96
  return {
    top: { x: tube.x, y: tube.y - halfH, w, h: wallH },
    bottom: { x: tube.x, y: tube.y + halfH, w, h: wallH },
  }
}

/**
 * Rigid solid top & bottom tube wall barrier with swept vertical crossing prevention
 * so fast drags never tunnel or phase through the galvanized crawl-tube walls.
 */
export function resolveTubeWalls(
  pt: { x: number; y: number },
  prevX: number,
  prevY: number,
  tube: PgTube,
  radius = TUBE_COLLISION_PAD,
): void {
  const { top, bottom } = getTubeWallBoxes(tube)
  const boxes = [top, bottom]

  for (const box of boxes) {
    const left = box.x - box.w * 0.5 - radius
    const right = box.x + box.w * 0.5 + radius
    const yTop = box.y - box.h * 0.5 - radius
    const yBot = box.y + box.h * 0.5 + radius

    // Swept crossing guard if moving fast vertically across the wall band
    if (pt.x > left && pt.x < right && prevX > left - 24 && prevX < right + 24) {
      if (prevY <= yTop && pt.y > yTop) pt.y = yTop
      else if (prevY >= yBot && pt.y < yBot) pt.y = yBot
    }

    resolveRectCollision(pt, box.x, box.y, box.w, box.h, radius)
  }
}

/**
 * Coupled 6-iteration Position-Based Dynamics solver:
 * - Enforces rigid non-stretching link distances across the full ribbon chain
 * - Enforces swept + AABB tube wall & play structure collision on every node AND segment midpoint
 */
export function solveChainConstraints(
  nodes: PgNode[],
  prevPositions: { x: number; y: number }[],
  spacing: number,
  tube: PgTube,
  playStruct: PgRect,
  W: number,
  H: number,
  skyH: number,
  radius = TUBE_COLLISION_PAD,
  lengths?: number[],
): void {
  const n = nodes.length
  if (!n) return
  const psW = playStruct.w * 0.82
  const psH = playStruct.h * 0.72

  for (let iter = 0; iter < 6; iter++) {
    // 1. Project every node against rigid walls & yard bounds
    for (let i = 0; i < n; i++) {
      const node = nodes[i]!
      const prev = prevPositions[i] ?? node
      resolveTubeWalls(node, prev.x, prev.y, tube, radius)
      resolveRectCollision(node, playStruct.x, playStruct.y, psW, psH, radius)
      node.x = Math.max(16, Math.min(W - 16, node.x))
      node.y = Math.max(skyH + 8, Math.min(H - 16, node.y))
    }

    // 2. Enforce exact non-stretching segment distance from head back to tail
    for (let i = 1; i < n; i++) {
      const prev = nodes[i - 1]!
      const cur = nodes[i]!
      const dx = cur.x - prev.x
      const dy = cur.y - prev.y
      const dist = Math.hypot(dx, dy) || 0.001
      const diff = dist - (lengths?.[i] ?? spacing)
      if (Math.abs(diff) > 0.001) {
        const nx = dx / dist
        const ny = dy / dist
        // Keep head anchored on first pass; distribute gently on tail nodes so links never stretch
        if (i === 1) {
          cur.x -= nx * diff
          cur.y -= ny * diff
        } else {
          cur.x -= nx * diff * 0.85
          cur.y -= ny * diff * 0.85
          prev.x += nx * diff * 0.15
          prev.y += ny * diff * 0.15
        }
      }

      // 3. Guard segment midpoint so no chord cuts diagonally across a tube wall corner
      const mid = { x: (prev.x + cur.x) * 0.5, y: (prev.y + cur.y) * 0.5 }
      const origMx = mid.x
      const origMy = mid.y
      const pMid = prevPositions[i] ?? mid
      resolveTubeWalls(mid, pMid.x, pMid.y, tube, radius)
      resolveRectCollision(mid, playStruct.x, playStruct.y, psW, psH, radius)
      const shiftX = mid.x - origMx
      const shiftY = mid.y - origMy
      if (shiftX !== 0 || shiftY !== 0) {
        prev.x += shiftX
        prev.y += shiftY
        cur.x += shiftX
        cur.y += shiftY
      }
    }
  }
}

export function stepPlaygroundWorld(
  pg: PlaygroundWorld,
  dt: number,
  W: number,
  H: number,
  clock: number,
  pointer: { x: number; y: number; active: boolean; lastMoveTime: number },
  onShimmer: (strength: number) => void,
): void {
  const nodes = pg.nodes
  if (!nodes.length) return
  const skyH = Math.max(70, H * 0.14)
  const spacing = Math.max(7, Math.min(W, H) * 0.013)

  // Steam puffs
  for (let i = pg.deAppler.puffs.length - 1; i >= 0; i--) {
    const pf = pg.deAppler.puffs[i]!
    pf.x += pf.vx * dt
    pf.y += pf.vy * dt
    pf.life -= dt
    if (pf.life <= 0) pg.deAppler.puffs.splice(i, 1)
  }

  // DE-APPLER swallow & spit-out
  const da = pg.deAppler
  if (da.cooldown > 0) da.cooldown -= dt
  if (da.state === 'swallowing') {
    da.timer -= dt
    for (const n of nodes) {
      n.x = lerp(n.x, da.x, Math.min(1, dt * 11))
      n.y = lerp(n.y, da.y, Math.min(1, dt * 11))
    }
    if (Math.random() < 0.35) {
      da.puffs.push({
        x: da.x + (Math.random() - 0.5) * 26,
        y: da.y - 34,
        vx: (Math.random() - 0.5) * 24,
        vy: -28 - Math.random() * 20,
        r: 5 + Math.random() * 5,
        life: 0.55,
      })
    }
    if (da.timer <= 0) {
      pg.entryLinks = []
      pg.applesEaten = 0
      pg.rainbowMode = false
      pg.nodes = Array.from({ length: pg.baseNodes }, (_, i) => {
        const nx = da.x - da.w * 0.65 - i * 4
        const ny = da.y
        return {
          x: nx,
          y: ny,
          vx: i === 0 ? -280 : 0,
          vy: i === 0 ? -140 : 0,
          prevTx: nx,
          prevTy: ny,
        }
      })
      da.state = 'idle'
      da.cooldown = 1.8
      onShimmer(1.0)
      ensureAppleConservation(pg, W, H)
    }
    return
  }

  // Length sync with apples eaten before target generation
  const desiredCount = pg.baseNodes + pg.applesEaten * 8
  while (nodes.length < desiredCount) {
    const tail = nodes[nodes.length - 1]!
    nodes.push({ x: tail.x, y: tail.y, vx: 0, vy: 0, prevTx: tail.x, prevTy: tail.y })
  }
  while (nodes.length > desiredCount) {
    nodes.pop()
  }

  const safeDt = Math.max(0.001, Math.min(0.05, dt))

  let lengths: number[] | undefined
  if (pg.entryLinks.length) {
    pg.entryTime += safeDt
    const t = Math.min(1, pg.entryTime / 1.25)
    lengths = pg.entryLinks.map(length => lerp(length, spacing, t * t * (3 - 2 * t)))
    if (t === 1) pg.entryLinks = []
  }

  // Continuously flowing, obstacle-aware 5-second idle flourish
  const wasIdle = pg.idleSec >= 5
  if (pointer.active) pg.idleSec = Math.max(0, clock - pointer.lastMoveTime)
  else pg.idleSec += safeDt

  const wantFlourish = pg.idleSec >= 5.0
  if (wantFlourish && !wasIdle) {
    const sp = findSafeFlourishSpot(pg, W, H)
    pg.flourishSpot = { x: sp.x, y: sp.y, scale: sp.scale }
    pg.flourishTargetSpot = { x: sp.x, y: sp.y, scale: sp.scale }
    pg.flourishCurveTimer = 0
  }
  pg.flourishBlend = lerp(pg.flourishBlend, wantFlourish ? 1 : 0, Math.min(1, safeDt * (wantFlourish ? 0.95 : 3.6)))

  let flourishTargets: { x: number; y: number }[] | null = null
  if (pg.flourishBlend > 0.02) {
    pg.flourishPhase += safeDt * 0.21
    pg.flourishCurveTimer += safeDt
    if (pg.flourishCurveTimer > 6.5) {
      pg.flourishCurveTimer = 0
      pg.flourishCurveIdx = (pg.flourishCurveIdx + 1) % AMBIENT_CURVE_COUNT
      const sp = findSafeFlourishSpot(pg, W, H)
      pg.flourishTargetSpot = { x: sp.x, y: sp.y, scale: sp.scale }
    }

    // Smoothly glide between obstacle-free yard spots and cross-morph curve shapes
    pg.flourishSpot.x = lerp(pg.flourishSpot.x, pg.flourishTargetSpot.x, Math.min(1, safeDt * 0.85))
    pg.flourishSpot.y = lerp(pg.flourishSpot.y, pg.flourishTargetSpot.y, Math.min(1, safeDt * 0.85))
    pg.flourishSpot.scale = lerp(pg.flourishSpot.scale, pg.flourishTargetSpot.scale, Math.min(1, safeDt * 0.85))

    const floatX = Math.cos(clock * 0.55) * 6
    const floatY = Math.sin(clock * 0.9) * 7
    const rot = clock * 0.09
    const sp = pg.flourishSpot
    const curCurve = generateAmbientCurve(pg.flourishCurveIdx, sp.x + floatX, sp.y + floatY, sp.scale, rot, nodes.length)
    const nextCurve = generateAmbientCurve(
      (pg.flourishCurveIdx + 1) % AMBIENT_CURVE_COUNT,
      sp.x + floatX,
      sp.y + floatY,
      sp.scale,
      rot,
      nodes.length,
    )
    const morphT = Math.min(1, Math.max(0, (pg.flourishCurveTimer - 4.2) / 2.3))
    const smoothM = 0.5 - 0.5 * Math.cos(Math.PI * morphT)

    flourishTargets = new Array(nodes.length)
    for (let i = 0; i < nodes.length; i++) {
      // Continuously stream the ribbon along the closed mathematical curve like floating silk
      const phaseShift = ((i / nodes.length + pg.flourishPhase * 0.22) % 1) * (nodes.length - 1)
      const k0 = Math.floor(phaseShift)
      const k1 = (k0 + 1) % nodes.length
      const f = phaseShift - k0
      const ax = lerp(curCurve[k0]!.x, curCurve[k1]!.x, f)
      const ay = lerp(curCurve[k0]!.y, curCurve[k1]!.y, f)
      const bx = lerp(nextCurve[k0]!.x, nextCurve[k1]!.x, f)
      const by = lerp(nextCurve[k0]!.y, nextCurve[k1]!.y, f)
      const wave = Math.sin(i * 0.45 - clock * 2.1) * 2.4
      flourishTargets[i] = {
        x: lerp(ax, bx, smoothM) + wave * Math.cos(rot + i * 0.2),
        y: lerp(ay, by, smoothM) + wave * Math.sin(rot + i * 0.2),
      }
    }

    // Keep collision and length constraints engaged even at full rest.
  }

  const prevPositions = nodes.map((n) => ({ x: n.x, y: n.y }))

  // Framerate-independent Second-Order Dynamics pointer following (px/s, gentle cap on mobile)
  let tx = pointer.x
  let ty = pointer.y
  if (!pointer.active) {
    const t = clock * 0.65
    tx = W * 0.45 + Math.sin(t) * Math.min(W * 0.18, 120)
    ty = H * 0.42 + Math.sin(t * 2) * Math.min(H * 0.1, 64)
    if (pg.release) {
      pg.release.sec += safeDt
      const u = Math.min(1, pg.release.sec / RELEASE_GLIDE_SEC)
      const ease = u * u * (3 - 2 * u)
      tx = lerp(pg.release.x, tx, ease)
      ty = lerp(pg.release.y, ty, ease)
      if (u === 1) pg.release = undefined
    }
  } else pg.release = { x: nodes[0]!.x, y: nodes[0]!.y, sec: 0 }

  const maxSpeed = W < 700 ? 325 : PLAYGROUND_HEAD_PROFILE.maxVel ?? 460
  const head = nodes[0]!
  const headTx = flourishTargets ? lerp(tx, flourishTargets[0]!.x, pg.flourishBlend) : tx
  const headTy = flourishTargets ? lerp(ty, flourishTargets[0]!.y, pg.flourishBlend) : ty
  const headVx = Number.isFinite(head.vx) ? head.vx : 0
  const headVy = Number.isFinite(head.vy) ? head.vy : 0
  stepSecondOrder2D(
    head,
    headTx,
    headTy,
    safeDt,
    PLAYGROUND_HEAD_PROFILE.f,
    PLAYGROUND_HEAD_PROFILE.zeta,
    PLAYGROUND_HEAD_PROFILE.r,
    PLAYGROUND_HEAD_PROFILE.maxStepPx,
    maxSpeed,
  )
  const turn = Math.hypot(head.vx - headVx, head.vy - headVy)
  if (turn > HEAD_MAX_ACCEL * safeDt) {
    const keep = (HEAD_MAX_ACCEL * safeDt) / turn
    head.vx = headVx + (head.vx - headVx) * keep
    head.vy = headVy + (head.vy - headVy) * keep
  }
  head.x = Math.max(16, Math.min(W - 16, head.x))
  head.y = Math.max(skyH + 8, Math.min(H - 16, head.y))

  // Cascading Second-Order Dynamics tail chain with subtle airy wave sway
  const denom = Math.max(1, nodes.length - 1)
  const tailLead = PLAYGROUND_TAIL_PROFILE.leadMult ?? 1.24
  const tailEnd = PLAYGROUND_TAIL_PROFILE.tailMult ?? 0.76
  for (let i = 1; i < nodes.length; i++) {
    const prev = nodes[i - 1]!
    const cur = nodes[i]!
    const dx = cur.x - prev.x
    const dy = cur.y - prev.y
    const d = Math.hypot(dx, dy) || 0.001
    let dirX = dx / d
    let dirY = dy / d
    const sway = Math.sin(clock * 1.9 - i * 0.35) * 0.05
    const sx = dirX - dirY * sway
    const sy = dirY + dirX * sway
    const sLen = Math.hypot(sx, sy) || 1
    dirX = sx / sLen
    dirY = sy / sLen

    const length = lengths?.[i] ?? spacing
    let slotX = prev.x + dirX * length
    let slotY = prev.y + dirY * length
    if (flourishTargets) {
      const ft = flourishTargets[i]!
      slotX = lerp(slotX, ft.x, pg.flourishBlend * 0.36)
      slotY = lerp(slotY, ft.y, pg.flourishBlend * 0.36)
    }

    const u = i / denom
    const freq = Math.max(1.25, PLAYGROUND_TAIL_PROFILE.f * lerp(tailLead, tailEnd, u))
    stepSecondOrder2D(
      cur,
      slotX,
      slotY,
      safeDt,
      freq,
      PLAYGROUND_TAIL_PROFILE.zeta,
      PLAYGROUND_TAIL_PROFILE.r,
      PLAYGROUND_TAIL_PROFILE.maxStepPx,
      Math.min(maxSpeed * 1.04, PLAYGROUND_TAIL_PROFILE.maxVel ?? 780),
    )
  }

  // Coupled rigid full-chain collision + non-stretching constraints
  solveChainConstraints(nodes, prevPositions, spacing, pg.tube, pg.playStruct, W, H, skyH, TUBE_COLLISION_PAD, lengths)

  // Reconcile ODE velocities after rigid constraint pushout so wall impacts damp naturally
  for (let i = 0; i < nodes.length; i++) {
    const node = nodes[i]!
    const prev = prevPositions[i]!
    const rvx = (node.x - prev.x) / safeDt
    const rvy = (node.y - prev.y) / safeDt
    node.vx = lerp(node.vx, rvx, 0.42)
    node.vy = lerp(node.vy, rvy, 0.42)
    const sp = Math.hypot(node.vx, node.vy)
    if (sp > maxSpeed) {
      node.vx = (node.vx / sp) * maxSpeed
      node.vy = (node.vy / sp) * maxSpeed
    }
  }

  // Eat apples + Golden Apple
  if (pg.applesEaten < pg.maxApples) {
    for (let i = pg.apples.length - 1; i >= 0; i--) {
      const a = pg.apples[i]!
      if (Math.hypot(head.x - a.x, head.y - a.y) < a.r + 17) {
        pg.apples.splice(i, 1)
        pg.applesEaten = Math.min(pg.maxApples, pg.applesEaten + 1)
        if (a.isGolden) pg.rainbowMode = true
        onShimmer(0.95)
      }
    }
  }

  // DE-APPLER trigger
  if (
    (pg.applesEaten > 0 || pg.rainbowMode) &&
    da.cooldown <= 0 &&
    Math.hypot(head.x - (da.x - da.w * 0.45), head.y - da.y) < 36
  ) {
    da.state = 'swallowing'
    da.timer = 1.1
  }

  // Pinwheel spin
  const pw = pg.pinwheel
  if (Math.hypot(head.x - pw.x, head.y - pw.y) < 58) pw.vel = Math.min(12, pw.vel + dt * 18)
  else pw.vel = lerp(pw.vel, 1.2, Math.min(1, dt * 1.4))
  pw.ang += pw.vel * dt

  // Always-on blinking eyes
  pg.blinkTimer -= dt
  if (pg.blinkTimer <= 0) {
    pg.blinkVal = 1
    pg.blinkTimer = 2.4 + Math.random() * 2.8
  } else if (pg.blinkVal > 0) {
    pg.blinkVal = Math.max(0, pg.blinkVal - dt * 7)
  }
}

function roundRectPath(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) {
  ctx.beginPath()
  if (typeof ctx.roundRect === 'function') {
    ctx.roundRect(x, y, w, h, r)
    return
  }
  const cr = Math.min(r, w * 0.5, h * 0.5)
  ctx.moveTo(x + cr, y)
  ctx.arcTo(x + w, y, x + w, y + h, cr)
  ctx.arcTo(x + w, y + h, x, y + h, cr)
  ctx.arcTo(x, y + h, x, y, cr)
  ctx.arcTo(x, y, x + w, y, cr)
  ctx.closePath()
}

export function drawBackyardBase(
  ctx: CanvasRenderingContext2D,
  pg: PlaygroundWorld,
  W: number,
  H: number,
  dm: number,
  clock: number,
): void {
  const skyH = Math.max(70, H * 0.14)

  // Sky
  const skyGrad = ctx.createLinearGradient(0, 0, 0, skyH)
  skyGrad.addColorStop(0, rgbCss([lerp(184, 12, dm), lerp(224, 22, dm), lerp(246, 50, dm)]))
  skyGrad.addColorStop(1, rgbCss([lerp(228, 22, dm), lerp(242, 34, dm), lerp(248, 66, dm)]))
  ctx.fillStyle = skyGrad
  ctx.fillRect(0, 0, W, skyH)

  // Sun / Moon
  ctx.fillStyle = dm < 0.55 ? `rgba(255,224,120,${((1 - dm) * 0.85).toFixed(3)})` : `rgba(244,236,200,${(dm * 0.88).toFixed(3)})`
  ctx.beginPath()
  ctx.arc(W - 54, 34, dm < 0.55 ? 17 : 13, 0, Math.PI * 2)
  ctx.fill()

  // Lawn
  const lawnGrad = ctx.createLinearGradient(0, skyH, 0, H)
  lawnGrad.addColorStop(0, rgbCss([lerp(166, 18, dm), lerp(206, 44, dm), lerp(140, 36, dm)]))
  lawnGrad.addColorStop(1, rgbCss([lerp(138, 12, dm), lerp(184, 32, dm), lerp(116, 26, dm)]))
  ctx.fillStyle = lawnGrad
  ctx.fillRect(0, skyH, W, H - skyH)

  // Picket Fence
  const fenceY = skyH - 22
  const fenceH = 38
  ctx.fillStyle = rgbCss([lerp(236, 62, dm), lerp(222, 54, dm), lerp(198, 48, dm)])
  ctx.fillRect(0, fenceY + 10, W, 6)
  ctx.fillRect(0, fenceY + 25, W, 6)
  for (let x = 8; x < W; x += 24) {
    ctx.beginPath()
    ctx.moveTo(x, fenceY + fenceH)
    ctx.lineTo(x, fenceY + 7)
    ctx.lineTo(x + 8, fenceY)
    ctx.lineTo(x + 16, fenceY + 7)
    ctx.lineTo(x + 16, fenceY + fenceH)
    ctx.closePath()
    ctx.fill()
  }

  // Sandbox
  const sb = pg.sandbox
  ctx.fillStyle = rgbCss([lerp(166, 64, dm), lerp(116, 46, dm), lerp(74, 32, dm)])
  roundRectPath(ctx, sb.x - sb.w * 0.5, sb.y - sb.h * 0.5, sb.w, sb.h, 8)
  ctx.fill()
  ctx.fillStyle = rgbCss([lerp(238, 96, dm), lerp(214, 84, dm), lerp(164, 62, dm)])
  roundRectPath(ctx, sb.x - sb.w * 0.5 + 7, sb.y - sb.h * 0.5 + 7, sb.w - 14, sb.h - 14, 4)
  ctx.fill()

  // Wooden Play Structure
  const ps = pg.playStruct
  ctx.fillStyle = 'rgba(20, 28, 20, 0.14)'
  roundRectPath(ctx, ps.x - ps.w * 0.45, ps.y - ps.h * 0.35 + 8, ps.w * 0.9, ps.h * 0.8, 10)
  ctx.fill()
  ctx.fillStyle = rgbCss([lerp(235, 148, dm), lerp(180, 106, dm), lerp(52, 34, dm)])
  roundRectPath(ctx, ps.x + ps.w * 0.25, ps.y - 10, 34, 18, 6)
  ctx.fill()
  ctx.fillStyle = rgbCss([lerp(156, 62, dm), lerp(104, 44, dm), lerp(64, 30, dm)])
  roundRectPath(ctx, ps.x - ps.w * 0.42, ps.y - ps.h * 0.42, ps.w * 0.72, ps.h * 0.78, 8)
  ctx.fill()
  ctx.fillStyle = rgbCss([lerp(214, 106, dm), lerp(82, 42, dm), lerp(72, 40, dm)])
  roundRectPath(ctx, ps.x - ps.w * 0.46, ps.y - ps.h * 0.48, ps.w * 0.8, ps.h * 0.42, 8)
  ctx.fill()

  // Enlarged Grey Metal Crawl-Tube — ground shadow & dark tunnel mouths (behind ribbon)
  const tb = pg.tube
  ctx.fillStyle = 'rgba(12, 16, 20, 0.24)'
  ctx.beginPath()
  ctx.ellipse(tb.x, tb.y + tb.h * 0.32, tb.w * 0.54, 24, 0, 0, Math.PI * 2)
  ctx.fill()
  ctx.fillStyle = rgbCss([lerp(30, 10, dm), lerp(34, 12, dm), lerp(42, 16, dm)])
  ctx.beginPath()
  ctx.ellipse(tb.x - tb.w * 0.48, tb.y, 16, tb.h * 0.44, 0, 0, Math.PI * 2)
  ctx.ellipse(tb.x + tb.w * 0.48, tb.y, 16, tb.h * 0.44, 0, 0, Math.PI * 2)
  ctx.fill()

  // 4 Well-Spaced Trees (Shade + Apple Trees)
  for (const tr of pg.trees) {
    ctx.fillStyle = rgbCss([lerp(116, 48, dm), lerp(78, 34, dm), lerp(48, 22, dm)])
    ctx.fillRect(tr.x - 6, tr.y + 6, 12, 24)
    ctx.fillStyle = rgbCss([lerp(82, 20, dm), lerp(142, 56, dm), lerp(78, 42, dm)])
    ctx.beginPath()
    ctx.arc(tr.x, tr.y, tr.r, 0, Math.PI * 2)
    ctx.arc(tr.x - 15, tr.y + 6, tr.r * 0.72, 0, Math.PI * 2)
    ctx.arc(tr.x + 15, tr.y + 6, tr.r * 0.72, 0, Math.PI * 2)
    ctx.fill()
    if (tr.isApple) {
      ctx.fillStyle = '#D9433B'
      ctx.beginPath()
      ctx.arc(tr.x - 10, tr.y - 6, 4, 0, Math.PI * 2)
      ctx.arc(tr.x + 11, tr.y + 2, 4, 0, Math.PI * 2)
      ctx.fill()
    }
  }

  // Apples (Red + Golden Apple)
  for (const a of pg.apples) {
    const bob = Math.sin(clock * 2.4 + a.bob) * 1.5
    ctx.fillStyle = 'rgba(20, 28, 20, 0.18)'
    ctx.beginPath()
    ctx.ellipse(a.x, a.y + 9, 8, 3.5, 0, 0, Math.PI * 2)
    ctx.fill()
    if (a.isGolden) {
      const hue = (clock * 90) % 360
      ctx.fillStyle = `hsla(${hue.toFixed(1)}, 95%, 68%, 0.28)`
      ctx.beginPath()
      ctx.arc(a.x, a.y + bob, a.r + 7, 0, Math.PI * 2)
      ctx.fill()
      ctx.fillStyle = '#FFD15C'
    } else {
      ctx.fillStyle = '#DC443A'
    }
    ctx.beginPath()
    ctx.arc(a.x, a.y + bob, a.r, 0, Math.PI * 2)
    ctx.fill()
    ctx.fillStyle = '#5FA848'
    ctx.beginPath()
    ctx.ellipse(a.x + 3, a.y - a.r + bob, 4.5, 2.2, -0.5, 0, Math.PI * 2)
    ctx.fill()
  }

  // Pinwheel
  const pw = pg.pinwheel
  ctx.strokeStyle = rgbCss([lerp(148, 84, dm), lerp(112, 72, dm), lerp(76, 56, dm)])
  ctx.lineWidth = 3
  ctx.beginPath()
  ctx.moveTo(pw.x, pw.y)
  ctx.lineTo(pw.x, pw.y + 32)
  ctx.stroke()
  ctx.save()
  ctx.translate(pw.x, pw.y)
  ctx.rotate(pw.ang)
  const bladeCols = ['#E8B647', '#E57A66', '#6AA6D8', '#78B97E']
  for (let b = 0; b < 4; b++) {
    ctx.rotate(Math.PI * 0.5)
    ctx.fillStyle = bladeCols[b]!
    ctx.beginPath()
    ctx.moveTo(0, 0)
    ctx.lineTo(14, -5)
    ctx.lineTo(16, 6)
    ctx.closePath()
    ctx.fill()
  }
  ctx.fillStyle = '#FFFDF9'
  ctx.beginPath()
  ctx.arc(0, 0, 3.5, 0, Math.PI * 2)
  ctx.fill()
  ctx.restore()

  // DE-APPLER Robot
  const da = pg.deAppler
  const shaking = da.state === 'swallowing'
  const buzz = shaking ? Math.sin(clock * 48) * 3.2 : 0
  ctx.save()
  ctx.translate(da.x + buzz, da.y)
  ctx.strokeStyle = rgbCss([lerp(90, 148, dm), lerp(102, 166, dm), lerp(118, 192, dm)])
  ctx.lineWidth = 2
  ctx.beginPath()
  ctx.moveTo(-14, -28)
  ctx.lineTo(-20, -42)
  ctx.moveTo(14, -28)
  ctx.lineTo(20, -42)
  ctx.stroke()
  ctx.fillStyle = shaking ? '#FF5E4D' : '#ECC058'
  ctx.beginPath()
  ctx.arc(-20, -43, 3.8, 0, Math.PI * 2)
  ctx.arc(20, -43, 3.8, 0, Math.PI * 2)
  ctx.fill()

  ctx.fillStyle = rgbCss([lerp(186, 46, dm), lerp(196, 62, dm), lerp(208, 86, dm)])
  ctx.strokeStyle = rgbCss([lerp(76, 138, dm), lerp(88, 160, dm), lerp(108, 192, dm)])
  ctx.lineWidth = 1.6
  roundRectPath(ctx, -da.w * 0.5, -da.h * 0.42, da.w, da.h * 0.84, 10)
  ctx.fill()
  ctx.stroke()

  ctx.fillStyle = rgbCss([lerp(120, 28, dm), lerp(132, 38, dm), lerp(146, 56, dm)])
  ctx.beginPath()
  ctx.moveTo(-da.w * 0.5, -12)
  ctx.lineTo(-da.w * 0.5 - 14, -18)
  ctx.lineTo(-da.w * 0.5 - 14, 18)
  ctx.lineTo(-da.w * 0.5, 12)
  ctx.closePath()
  ctx.fill()

  const blink = Math.sin(clock * (shaking ? 22 : 3.5)) > 0
  ctx.fillStyle = blink ? '#5CE08A' : '#ECC058'
  ctx.beginPath()
  ctx.arc(-15, -12, 4.2, 0, Math.PI * 2)
  ctx.fill()
  ctx.fillStyle = shaking ? '#FF5E4D' : '#6AA6D8'
  ctx.beginPath()
  ctx.arc(0, -12, 4.2, 0, Math.PI * 2)
  ctx.fill()
  ctx.fillStyle = '#FFFDF9'
  ctx.beginPath()
  ctx.arc(15, -12, 4.2, 0, Math.PI * 2)
  ctx.fill()

  ctx.fillStyle = rgbCss([lerp(20, 240, dm), lerp(28, 242, dm), lerp(45, 248, dm)])
  ctx.font = '700 8.5px Outfit, sans-serif'
  ctx.textAlign = 'center'
  ctx.fillText('DE-APPLER', 0, 12)
  ctx.restore()

  for (const pf of da.puffs) {
    ctx.fillStyle = `rgba(255, 252, 240, ${Math.min(1, pf.life * 1.4).toFixed(3)})`
    ctx.beginPath()
    ctx.arc(pf.x, pf.y, pf.r, 0, Math.PI * 2)
    ctx.fill()
  }

  // Night Fireflies
  if (dm > 0.3) {
    for (let i = 0; i < 16; i++) {
      const fx = W * (0.08 + ((i * 0.17) % 0.84)) + Math.sin(clock * 0.85 + i * 1.3) * 22
      const fy = skyH + 30 + (H - skyH - 60) * ((i * 0.29) % 0.86) + Math.cos(clock * 1.05 + i) * 16
      const glow = (0.35 + 0.65 * Math.sin(clock * 2.4 + i * 1.9)) * dm
      ctx.fillStyle = `rgba(255, 232, 126, ${(glow * 0.25).toFixed(3)})`
      ctx.beginPath()
      ctx.arc(fx, fy, 7.5, 0, Math.PI * 2)
      ctx.fill()
      ctx.fillStyle = `rgba(255, 244, 178, ${glow.toFixed(3)})`
      ctx.beginPath()
      ctx.arc(fx, fy, 2.4, 0, Math.PI * 2)
      ctx.fill()
    }
  }
}

/** Galvanized grey corrugated metal crawl-tube arch drawn ON TOP of the ribbon for tunnel occlusion. */
export function drawMetalCrawlTubeTop(ctx: CanvasRenderingContext2D, pg: PlaygroundWorld, dm: number): void {
  const tb = pg.tube
  ctx.save()
  const g = ctx.createLinearGradient(tb.x, tb.y - tb.h * 0.44, tb.x, tb.y + tb.h * 0.44)
  g.addColorStop(0.0, rgbCss([lerp(186, 86, dm), lerp(194, 94, dm), lerp(204, 108, dm)]))
  g.addColorStop(0.28, rgbCss([lerp(232, 134, dm), lerp(238, 144, dm), lerp(244, 158, dm)]))
  g.addColorStop(0.62, rgbCss([lerp(154, 72, dm), lerp(162, 80, dm), lerp(172, 92, dm)]))
  g.addColorStop(1.0, rgbCss([lerp(110, 48, dm), lerp(118, 54, dm), lerp(128, 66, dm)]))

  ctx.fillStyle = g
  roundRectPath(ctx, tb.x - tb.w * 0.48, tb.y - tb.h * 0.44, tb.w * 0.96, tb.h * 0.88, 12)
  ctx.fill()

  for (let rx = -tb.w * 0.41; rx <= tb.w * 0.41; rx += 14) {
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.28)'
    ctx.lineWidth = 2
    ctx.beginPath()
    ctx.moveTo(tb.x + rx, tb.y - tb.h * 0.41)
    ctx.lineTo(tb.x + rx, tb.y + tb.h * 0.41)
    ctx.stroke()

    ctx.strokeStyle = 'rgba(20, 28, 38, 0.22)'
    ctx.lineWidth = 1.5
    ctx.beginPath()
    ctx.moveTo(tb.x + rx + 2.5, tb.y - tb.h * 0.41)
    ctx.lineTo(tb.x + rx + 2.5, tb.y + tb.h * 0.41)
    ctx.stroke()
  }

  // Highlighted top/bottom rigid lip edges
  ctx.strokeStyle = rgbCss([lerp(96, 140, dm), lerp(104, 150, dm), lerp(116, 166, dm)], 0.62)
  ctx.lineWidth = 2
  roundRectPath(ctx, tb.x - tb.w * 0.48, tb.y - tb.h * 0.44, tb.w * 0.96, tb.h * 0.88, 12)
  ctx.stroke()
  ctx.restore()
}

/** Always-on blinking eyes tracking cursor/finger (or nearest apple when idle). */
export function drawCuteEyes(
  ctx: CanvasRenderingContext2D,
  pg: PlaygroundWorld,
  pts: ThreadPoint[],
  width: number,
  pointer: { x: number; y: number; active: boolean },
): void {
  if (pts.length < 4 || pg.deAppler.state === 'swallowing') return
  const head = pts[0]!
  const next = pts[3]!
  const tb = pg.tube
  // Hide eyes while head is inside the metal crawl-tube
  if (Math.abs(head.x - tb.x) < tb.w * 0.47 && Math.abs(head.y - tb.y) < tb.h * 0.44) return

  const ang = Math.atan2(head.y - next.y, head.x - next.x)
  const nx = -Math.sin(ang)
  const ny = Math.cos(ang)
  const sep = Math.max(5.5, width * 0.26)
  const eyeR = Math.max(4.4, width * 0.19)
  const blinkScale = 1 - Math.sin(pg.blinkVal * Math.PI) * 0.88

  let lookX = pointer.x
  let lookY = pointer.y
  if (!pointer.active && pg.apples.length) {
    let best = pg.apples[0]!
    let bestD = Infinity
    for (const a of pg.apples) {
      const d = Math.hypot(a.x - head.x, a.y - head.y)
      if (d < bestD) {
        bestD = d
        best = a
      }
    }
    lookX = best.x
    lookY = best.y
  }
  const lookAng = Math.atan2(lookY - head.y, lookX - head.x)

  for (const side of [-1, 1]) {
    const ex = head.x + nx * sep * side + Math.cos(ang) * 2.5
    const ey = head.y + ny * sep * side + Math.sin(ang) * 2.5
    ctx.save()
    ctx.translate(ex, ey)
    ctx.scale(1, blinkScale)
    ctx.fillStyle = '#FFFDF9'
    ctx.beginPath()
    ctx.arc(0, 0, eyeR, 0, Math.PI * 2)
    ctx.fill()
    ctx.strokeStyle = 'rgba(20, 28, 45, 0.24)'
    ctx.lineWidth = 1
    ctx.stroke()

    const px = Math.cos(lookAng) * eyeR * 0.34
    const py = Math.sin(lookAng) * eyeR * 0.34
    ctx.fillStyle = '#141C2D'
    ctx.beginPath()
    ctx.arc(px, py, eyeR * 0.52, 0, Math.PI * 2)
    ctx.fill()
    ctx.fillStyle = '#FFFFFF'
    ctx.beginPath()
    ctx.arc(px - eyeR * 0.16, py - eyeR * 0.18, eyeR * 0.18, 0, Math.PI * 2)
    ctx.fill()
    ctx.restore()
  }
}
