import test from 'node:test'
import assert from 'node:assert/strict'
import { build } from 'esbuild'
import { REPO_ROOT, installBrowserStubs, loadTs } from './helpers/load-ts.mjs'

async function bundleEngineAndStore(tag) {
  const result = await build({
    stdin: {
      contents: `export { CalligraphicEngine } from './src/thread/engine.ts'\nexport { setThreadBase, setThreadTasksTabX, setThreadPaused } from './src/thread/store.ts'\n`,
      resolveDir: REPO_ROOT,
      loader: 'ts',
    },
    bundle: true,
    format: 'esm',
    platform: 'node',
    target: 'node22',
    write: false,
    logLevel: 'silent',
    define: { 'import.meta.env': JSON.stringify({}), __BUILD__: JSON.stringify('test-build') },
  })
  const b64 = Buffer.from(`${result.outputFiles[0].text}\n//# sourceURL=dyn-${tag}.mjs\n`, 'utf8').toString('base64')
  return import(`data:text/javascript;base64,${b64}`)
}

test('dynamics: SecondOrderScalar converges, distinguishes under/overdamped & negative-r anticipation, and stays framerate-invariant & spike-safe', async () => {
  const dyn = await loadTs('src/thread/dynamics.ts', { cacheBust: 'dyn-scalar-1' })

  // Converges cleanly across every exported profile
  const profiles = [
    ...Object.values(dyn.RIBBON_PROFILES),
    dyn.WIDTH_PROFILE,
    dyn.HOME_PRESS_PROFILE,
    dyn.PLAYGROUND_HEAD_PROFILE,
    dyn.PLAYGROUND_TAIL_PROFILE,
  ]
  for (const profile of profiles) {
    const sc = new dyn.SecondOrderScalar(0)
    const target = profile.maxStepPx && profile.maxStepPx <= 1 ? 1 : 100
    let settled = false
    for (let i = 0; i < 400; i++) {
      settled = sc.step(1 / 60, target, profile, 0.02, 0.2)
      assert.ok(Number.isFinite(sc.y) && Number.isFinite(sc.yd))
      if (settled) break
    }
    assert.equal(settled, true, `expected profile f=${profile.f}, zeta=${profile.zeta} to settle within 400 frames`)
    assert.equal(sc.y, target)
    assert.equal(sc.yd, 0)
  }

  // Underdamped overshoots; overdamped does not
  const under = new dyn.SecondOrderScalar(0)
  let maxUnder = -Infinity
  for (let i = 0; i < 180; i++) {
    under.step(1 / 60, 100, { f: 2.5, zeta: 0.55, r: 0.4, maxStepPx: 200, maxVel: 2500 })
    if (under.y > maxUnder) maxUnder = under.y
  }
  assert.ok(maxUnder > 102, `expected underdamped overshoot > 102, got ${maxUnder}`)

  const over = new dyn.SecondOrderScalar(0)
  let maxOver = -Infinity
  for (let i = 0; i < 240; i++) {
    over.step(1 / 60, 100, { f: 2.5, zeta: 1.2, r: 0.0, maxStepPx: 200, maxVel: 2500 })
    if (over.y > maxOver) maxOver = over.y
  }
  assert.ok(maxOver <= 100.05, `expected overdamped max <= 100.05, got ${maxOver}`)

  // Negative response produces initial anticipation pull-back
  const antic = new dyn.SecondOrderScalar(0)
  let minY = Infinity
  for (let i = 0; i < 20; i++) {
    antic.step(1 / 60, 100, { f: 2.4, zeta: 0.7, r: -0.5, maxStepPx: 200, maxVel: 2500 })
    if (antic.y < minY) minY = antic.y
  }
  assert.ok(minY < -0.5, `expected negative-r anticipation dip < -0.5, got ${minY}`)

  // Framerate-invariant frame-1 derivative impulse (k3 * xd / k2 * dt = (k3/k2) * stepDx) across 60 Hz vs 120 Hz
  const p60r = new dyn.SecondOrderScalar(0)
  const p60z = new dyn.SecondOrderScalar(0)
  const p120r = new dyn.SecondOrderScalar(0)
  const p120z = new dyn.SecondOrderScalar(0)
  const profR = { f: 2.2, zeta: 0.65, r: 0.6, maxStepPx: 140, maxVel: 2500 }
  const profZ = { f: 2.2, zeta: 0.65, r: 0.0, maxStepPx: 140, maxVel: 2500 }
  p60r.step(1 / 60, 100, profR)
  p60z.step(1 / 60, 100, profZ)
  p120r.step(1 / 120, 100, profR)
  p120z.step(1 / 120, 100, profZ)
  const imp60 = p60r.yd - p60z.yd
  const imp120 = p120r.yd - p120z.yd
  assert.ok(
    Math.abs(imp60 - imp120) < 1e-6,
    `expected identical derivative impulse across 60Hz (${imp60}) and 120Hz (${imp120})`,
  )

  // Violent dt spikes (16ms -> 45ms -> 100ms) never yield NaN or Infinity
  const spike = new dyn.SecondOrderScalar(0)
  const dts = [0.016, 0.045, 0.1, 0.001, 0.08, 0.045, 0.016]
  for (let i = 0; i < 120; i++) {
    spike.step(dts[i % dts.length], i % 2 === 0 ? 150 : -150, dyn.RIBBON_PROFILES.flight)
    assert.ok(Number.isFinite(spike.y) && Number.isFinite(spike.yd))
  }
})

test('dynamics: SecondOrderRibbon converges exactly on 5 poses, cascades lead->tail, locks Atlas pivotU trunk, handles mid-flight redirect, clamps layer', async () => {
  const stubs = installBrowserStubs({
    document: {
      documentElement: { dataset: {} },
      getElementById: () => null,
      querySelector: () => null,
      querySelectorAll: () => [],
    },
  })
  try {
    const dyn = await loadTs('src/thread/dynamics.ts', { cacheBust: 'dyn-ribbon-1' })
    const poses = await loadTs('src/thread/poses.ts', { cacheBust: 'dyn-poses-1' })
    const fakeModal = {
      offsetWidth: 420,
      offsetHeight: 300,
      getBoundingClientRect: () => ({ left: 100, top: 100, right: 520, bottom: 400, width: 420, height: 300 }),
    }
    const targets = [
      poses.makeHomeAPose(1280, 800, false, 248),
      poses.makeMenuPose(1280, 800, false, 248, 360),
      poses.makeTasksPose(1280, 800, false, 248, 520),
      poses.makeFramePose(1280, 800, false, 248, fakeModal, 'Quick Hub'),
      poses.makeAtlasPathPose(1280, 800, false, 248, ['root', 'records']),
    ]

    const rib = new dyn.SecondOrderRibbon(168)
    rib.snap(targets[0].pts)

    for (let tIdx = 1; tIdx < targets.length; tIdx++) {
      const target = targets[tIdx].pts
      let settled = false
      for (let step = 0; step < 360; step++) {
        settled = rib.step(1 / 60, target, dyn.RIBBON_PROFILES.morph, 0, false)
        const pts = rib.getPoints()
        for (const p of pts) {
          assert.ok(Number.isFinite(p.x) && Number.isFinite(p.y))
          assert.ok(p.layer >= 0 && p.layer <= 1, `layer out of [0,1]: ${p.layer}`)
        }
        if (settled) break
      }
      assert.equal(settled, true, `expected ${targets[tIdx].key} to settle`)
      const out = rib.getPoints()
      for (let i = 0; i < 168; i++) {
        assert.equal(out[i].x, target[i].x)
        assert.equal(out[i].y, target[i].y)
        assert.equal(out[i].layer, Math.max(0, Math.min(1, target[i].layer)))
      }
    }

    // Lead end moves faster than trailing end (cascading wave)
    const startLine = Array.from({ length: 168 }, (_, i) => ({ x: i * 2, y: 0, layer: 0 }))
    const targetLine = Array.from({ length: 168 }, (_, i) => ({ x: i * 2, y: 100, layer: 1.5 }))
    const waveRib = new dyn.SecondOrderRibbon(168)
    waveRib.snap(startLine)
    for (let s = 0; s < 5; s++) {
      waveRib.step(1 / 60, targetLine, dyn.RIBBON_PROFILES.morph, 0, false)
    }
    const wavePts = waveRib.getPoints()
    assert.ok(
      wavePts[0].y > wavePts[167].y + 1,
      `expected leading tip (${wavePts[0].y}) ahead of trailing tip (${wavePts[167].y})`,
    )
    for (const p of wavePts) {
      assert.ok(p.layer >= 0 && p.layer <= 1, `expected clamped layer <= 1 even when target > 1, got ${p.layer}`)
    }

    // Atlas LCA pivotU keeps shared trunk tighter than branching tail
    const trunkTarget = Array.from({ length: 168 }, (_, i) => ({ x: i * 2, y: i < 84 ? 12 : 120, layer: 0 }))
    const pivotRib = new dyn.SecondOrderRibbon(168)
    pivotRib.snap(startLine)
    for (let s = 0; s < 8; s++) {
      pivotRib.step(1 / 60, trunkTarget, dyn.RIBBON_PROFILES.atlas, 0.5, false)
    }
    const pivotPts = pivotRib.getPoints()
    const trunkErr = Math.abs(pivotPts[20].y - 12)
    const branchErr = Math.abs(pivotPts[150].y - 120)
    const trunkFrac = Math.abs(pivotPts[20].y - 0) / 12
    const branchFrac = Math.abs(pivotPts[150].y - 0) / 120
    assert.ok(
      trunkFrac > branchFrac && Number.isFinite(trunkErr) && Number.isFinite(branchErr),
      `expected pivot trunk progress (${trunkFrac.toFixed(3)}) tighter/faster than branch (${branchFrac.toFixed(3)})`,
    )

    // Mid-flight redirect via syncPrevTargets keeps everything finite with live momentum
    const redirectTarget = targets[0].pts
    pivotRib.syncPrevTargets(pivotPts.map((p) => ({ ...p })))
    for (let s = 0; s < 10; s++) {
      pivotRib.step(0.045, redirectTarget, dyn.RIBBON_PROFILES.flight, 0, true)
    }
    for (const p of pivotRib.getPoints()) {
      assert.ok(Number.isFinite(p.x) && Number.isFinite(p.y) && p.layer >= 0 && p.layer <= 1)
    }
  } finally {
    stubs.restore()
  }
})

test('dynamics: Playground 300-step whip + dt spikes preserves link spacing, tube solidity, idle flourish transitions, and DE-APPLER reset', async () => {
  const stubs = installBrowserStubs()
  try {
    const pgMod = await loadTs('src/thread/playground.ts', { cacheBust: 'dyn-pg-1' })
    const W = 402
    const H = 874
    const skyH = Math.max(70, H * 0.14)
    const spacing = Math.max(7, Math.min(W, H) * 0.013)
    const pg = pgMod.createPlaygroundWorld()
    pgMod.initPlaygroundChain(pg, W, H)

    const wallTop = pgMod.getTubeWallBoxes(pg.tube).top
    const wallBot = pgMod.getTubeWallBoxes(pg.tube).bottom
    let clock = 0
    for (let step = 0; step < 300; step++) {
      const dt = step % 17 === 0 ? 0.045 : 1 / 60
      clock += dt
      // Rapid whip sweeping right across the crawl-tube walls and yard extremes
      const px = W * 0.5 + Math.sin(step * 0.42) * (W * 0.42)
      const py = pg.tube.y + Math.cos(step * 0.37) * 180
      pgMod.stepPlaygroundWorld(pg, dt, W, H, clock, { x: px, y: py, active: true, lastMoveTime: clock }, () => {})

      for (let i = 0; i < pg.nodes.length; i++) {
        const n = pg.nodes[i]
        assert.ok(Number.isFinite(n.x) && Number.isFinite(n.y) && Number.isFinite(n.vx) && Number.isFinite(n.vy))
        assert.ok(n.x >= 15.9 && n.x <= W - 15.9 && n.y >= skyH + 7.9 && n.y <= H - 15.9)
        if (i > 0) {
          const prev = pg.nodes[i - 1]
          const d = Math.hypot(n.x - prev.x, n.y - prev.y)
          assert.ok(d <= spacing + 2.5, `step ${step} link ${i} stretched: ${d.toFixed(2)} > ${(spacing + 2.5).toFixed(2)}`)
        }
        // Tube wall exclusion (allow tiny solver tolerance)
        for (const wall of [wallTop, wallBot]) {
          if (Math.abs(n.x - wall.x) < wall.w * 0.5 - 2) {
            const insideY =
              n.y > wall.y - wall.h * 0.5 - pgMod.TUBE_COLLISION_PAD + 1.5 &&
              n.y < wall.y + wall.h * 0.5 + pgMod.TUBE_COLLISION_PAD - 1.5
            assert.equal(insideY, false, `step ${step} node ${i} penetrated tube wall at y=${n.y.toFixed(1)}`)
          }
        }
      }
    }

    // Enter idle flourish (> 5s idle) and advance until blend > 0.85, then exit smoothly on pointer move
    const idleStart = clock
    for (let s = 0; s < 120; s++) {
      clock += 1 / 60
      pgMod.stepPlaygroundWorld(pg, 1 / 60, W, H, clock, { x: 200, y: 200, active: true, lastMoveTime: idleStart - 6 }, () => {})
    }
    assert.ok(pg.flourishBlend > 0.85, `expected idle flourishBlend > 0.85, got ${pg.flourishBlend}`)
    assert.equal(pgMod.getPlaygroundHudState(pg).idleFlourish, true)
    for (const n of pg.nodes) assert.ok(Number.isFinite(n.x) && Number.isFinite(n.y))

    // Wake up with pointer activity
    for (let s = 0; s < 90; s++) {
      clock += 1 / 60
      pgMod.stepPlaygroundWorld(pg, 1 / 60, W, H, clock, { x: 180, y: 300, active: true, lastMoveTime: clock }, () => {})
    }
    assert.ok(pg.flourishBlend < 0.05, `expected idle flourish to exit cleanly, got ${pg.flourishBlend}`)

    // DE-APPLER spit-out resets state and initializes finite px/s velocity + prevTx/prevTy
    pg.applesEaten = 2
    pg.rainbowMode = true
    pg.deAppler.state = 'swallowing'
    pg.deAppler.timer = 0.01
    pgMod.stepPlaygroundWorld(pg, 0.04, W, H, clock, { x: 200, y: 200, active: true, lastMoveTime: clock }, () => {})
    assert.equal(pg.applesEaten, 0)
    assert.equal(pg.rainbowMode, false)
    assert.equal(pg.nodes.length, pg.baseNodes)
    assert.ok(pg.nodes[0].vx < 0 && Math.hypot(pg.nodes[0].vx, pg.nodes[0].vy) <= 325)
    assert.equal(pg.nodes[0].prevTx, pg.nodes[0].x)
  } finally {
    stubs.restore()
  }
})

test('dynamics: CalligraphicEngine snaps statically when paused/reduced-motion and glides smoothly on refreshAnchors until settled', async () => {
  const prevMatchMedia = globalThis.matchMedia
  const prevRaf = globalThis.requestAnimationFrame
  const prevCaf = globalThis.cancelAnimationFrame
  let reduced = true
  let nextRafId = 1
  const rafQueue = new Map()
  let tasksTabX = 320

  const stubs = installBrowserStubs({
    document: {
      hidden: false,
      documentElement: { dataset: { theme: 'dark' } },
      getElementById: (id) => {
        if (id === 'ariadne-tasks-bar') {
          return {
            getBoundingClientRect: () => ({ left: 280, right: 980, top: 100, bottom: 148, width: 700, height: 48 }),
          }
        }
        return null
      },
      querySelector: (sel) => {
        if (sel === '.side') return { getBoundingClientRect: () => ({ width: 248 }) }
        if (sel === '.app') return { getBoundingClientRect: () => ({ left: 280, right: 1180, top: 0, width: 900 }) }
        return null
      },
      querySelectorAll: () => [],
    },
  })

  globalThis.matchMedia = () => ({ matches: reduced, addEventListener() {}, removeEventListener() {} })
  globalThis.requestAnimationFrame = (fn) => {
    const id = nextRafId++
    rafQueue.set(id, fn)
    return id
  }
  globalThis.cancelAnimationFrame = (id) => {
    rafQueue.delete(id)
  }

  const makeMockCtx = () => {
    const noop = () => {}
    return {
      setTransform: noop,
      clearRect: noop,
      beginPath: noop,
      moveTo: noop,
      lineTo: noop,
      closePath: noop,
      fill: noop,
      save: noop,
      restore: noop,
      translate: noop,
      clip: noop,
      fillRect: noop,
      drawImage: noop,
      createLinearGradient: () => ({ addColorStop: noop }),
      createRadialGradient: () => ({ addColorStop: noop }),
      fillStyle: '',
      globalAlpha: 1,
      globalCompositeOperation: 'source-over',
    }
  }
  const origCreateElement = globalThis.document.createElement
  globalThis.document.createElement = (tag) => {
    if (tag === 'canvas') {
      return { width: 1280, height: 800, getContext: () => makeMockCtx(), getBoundingClientRect: () => ({ width: 1280, height: 800 }) }
    }
    return origCreateElement?.(tag) ?? {}
  }

  try {
    const store = await bundleEngineAndStore('eng-1')
    const { CalligraphicEngine } = store
    const canvas = {
      width: 1280,
      height: 800,
      getContext: () => makeMockCtx(),
      getBoundingClientRect: () => ({ width: 1280, height: 800 }),
    }

    // 1. Static mode (reducedMotion = true) snaps immediately with rafId === null
    reduced = true
    store.setThreadBase({ role: 'tasks', key: 'tasks:stream' })
    store.setThreadTasksTabX(tasksTabX)
    const staticEng = new CalligraphicEngine(canvas)
    assert.equal(staticEng.rafId, null, 'static mode must not start a rAF loop')
    const staticPoseA = staticEng.currentPts.map((p) => ({ ...p }))
    tasksTabX = 880
    store.setThreadTasksTabX(tasksTabX)
    staticEng.refreshAnchors()
    assert.equal(staticEng.rafId, null, 'static refreshAnchors must remain stopped')
    assert.equal(staticEng.dynActive, false, 'static refreshAnchors must snap without dynActive')
    const diffStatic = Math.hypot(staticEng.currentPts[80].x - staticPoseA[80].x, staticEng.currentPts[80].y - staticPoseA[80].y)
    assert.ok(diffStatic > 0.5, 'static refreshAnchors should snap directly to updated anchor')
    staticEng.destroy()

    // 2. Dynamic mode glides smoothly on refreshAnchors() (does not hard-snap on frame 1) and settles to needsHighRefresh() === false
    reduced = false
    store.setThreadPaused(false)
    store.setThreadTasksTabX(300)
    const eng = new CalligraphicEngine(canvas)
    const beforePts = eng.currentPts.map((p) => ({ ...p }))
    store.setThreadTasksTabX(920)
    eng.refreshAnchors()
    assert.equal(eng.dynActive, true, 'dynamic refreshAnchors should activate Second-Order Dynamics')
    assert.equal(eng.needsHighRefresh(), true, 'needsHighRefresh should be true while gliding')

    // Step frame 1: semi-implicit Euler accelerates from rest without hard-snapping to goal
    eng.stepMotion(1 / 60)
    assert.ok(Math.hypot(eng.currentPts[50].x - eng.pose[50].x, eng.currentPts[50].y - eng.pose[50].y) > 0.5, 'frame 1 must not hard-snap')
    // Step frame 2: visibly mid-glide between beforePts and pose
    eng.stepMotion(1 / 60)
    const mid = eng.currentPts[50]
    const distFromStart = Math.hypot(mid.x - beforePts[50].x, mid.y - beforePts[50].y)
    const distFromGoal = Math.hypot(mid.x - eng.pose[50].x, mid.y - eng.pose[50].y)
    assert.ok(distFromStart > 0.05 && distFromGoal > 0.5, `expected mid-glide on frame 2 (fromStart=${distFromStart.toFixed(3)}, fromGoal=${distFromGoal.toFixed(3)})`)

    // Step until settled
    for (let i = 0; i < 360 && eng.needsHighRefresh(); i++) {
      eng.drawFrame(1 / 60)
    }
    assert.equal(eng.dynActive, false, 'expected dynActive to clear once settled')
    assert.equal(eng.needsHighRefresh(), false, 'expected needsHighRefresh() to return false once settled')
    assert.equal(eng.currentPts[50].x, eng.pose[50].x)
    assert.equal(eng.currentPts[50].y, eng.pose[50].y)
    eng.destroy()
  } finally {
    globalThis.matchMedia = prevMatchMedia
    globalThis.requestAnimationFrame = prevRaf
    globalThis.cancelAnimationFrame = prevCaf
    stubs.restore()
  }
})

test('dynamics: CalligraphicEngine paints frame 0 synchronously, skips redundant canvas buffer wipes on unchanged resize, and repaints on real resize while rAF is active', async () => {
  const prevMatchMedia = globalThis.matchMedia
  const prevRaf = globalThis.requestAnimationFrame
  const prevCaf = globalThis.cancelAnimationFrame
  const prevDpr = Object.getOwnPropertyDescriptor(globalThis, 'devicePixelRatio')
  let nextRafId = 1
  const rafQueue = new Map()
  let boxW = 390
  let boxH = 844
  let bufW = 0
  let bufH = 0
  let widthSets = 0
  let heightSets = 0
  let fillCalls = 0

  const stubs = installBrowserStubs({
    document: {
      hidden: false,
      documentElement: { dataset: { theme: 'dark' } },
      getElementById: () => null,
      querySelector: () => null,
      querySelectorAll: () => [],
    },
  })

  Object.defineProperty(globalThis, 'devicePixelRatio', { value: 2, configurable: true, writable: true })
  globalThis.matchMedia = () => ({ matches: false, addEventListener() {}, removeEventListener() {} })
  globalThis.requestAnimationFrame = (fn) => {
    const id = nextRafId++
    rafQueue.set(id, fn)
    return id
  }
  globalThis.cancelAnimationFrame = (id) => {
    rafQueue.delete(id)
  }

  const makeMockCtx = (countFills) => {
    const noop = () => {}
    return {
      setTransform: noop,
      clearRect: noop,
      beginPath: noop,
      moveTo: noop,
      lineTo: noop,
      closePath: noop,
      fill: () => {
        if (countFills) fillCalls++
      },
      save: noop,
      restore: noop,
      translate: noop,
      clip: noop,
      fillRect: noop,
      drawImage: noop,
      createLinearGradient: () => ({ addColorStop: noop }),
      createRadialGradient: () => ({ addColorStop: noop }),
      fillStyle: '',
      globalAlpha: 1,
      globalCompositeOperation: 'source-over',
    }
  }
  const origCreateElement = globalThis.document.createElement
  globalThis.document.createElement = (tag) => {
    if (tag === 'canvas') {
      return { width: 0, height: 0, getContext: () => makeMockCtx(false), getBoundingClientRect: () => ({ width: boxW, height: boxH }) }
    }
    return origCreateElement?.(tag) ?? {}
  }

  try {
    globalThis.window.devicePixelRatio = 2
    const { CalligraphicEngine, setThreadBase, setThreadPaused } = await bundleEngineAndStore('eng-resize-1')
    setThreadPaused(false)
    setThreadBase({ role: 'home', key: 'home' })

    const canvas = {
      get width() { return bufW },
      set width(v) { widthSets++; bufW = v },
      get height() { return bufH },
      set height(v) { heightSets++; bufH = v },
      getContext: () => makeMockCtx(true),
      getBoundingClientRect: () => ({ width: boxW, height: boxH }),
    }

    const eng = new CalligraphicEngine(canvas)
    // 1. Frame 0 must be painted synchronously before any rAF callback fires
    assert.ok(fillCalls > 0, 'expected synchronous initial paint before first rAF')
    assert.ok(eng.rafId != null, 'expected dynamic mode rAF loop to be scheduled')
    assert.equal(widthSets, 1)
    assert.equal(heightSets, 1)

    // 2. Unchanged resize must NOT reassign canvas.width / canvas.height (prevents blank wipe)
    eng.resize()
    assert.equal(widthSets, 1, 'unchanged resize must not reassign canvas.width')
    assert.equal(heightSets, 1, 'unchanged resize must not reassign canvas.height')

    // 3. Real resize while rAF is active MUST update buffer and repaint synchronously
    const fillsBeforeResize = fillCalls
    boxW = 430
    boxH = 932
    eng.resize()
    assert.equal(widthSets, 2, 'changed resize must update canvas.width')
    assert.equal(heightSets, 2, 'changed resize must update canvas.height')
    assert.equal(bufW, 860)
    assert.equal(bufH, 1864)
    assert.ok(fillCalls > fillsBeforeResize, 'real resize must repaint synchronously even while rAF is active')
    eng.destroy()
  } finally {
    if (prevDpr) Object.defineProperty(globalThis, 'devicePixelRatio', prevDpr)
    else delete globalThis.devicePixelRatio
    globalThis.matchMedia = prevMatchMedia
    globalThis.requestAnimationFrame = prevRaf
    globalThis.cancelAnimationFrame = prevCaf
    stubs.restore()
  }
})


test('Playground eases out of the crest and stays connected through idle and wake', async (t) => {
  let seedState = 47
  t.mock.method(Math, 'random', () => ((seedState = (seedState * 16807) % 2147483647) / 2147483647))
  const stubs = installBrowserStubs()
  try {
    const mod = await loadTs('src/thread/playground.ts', { cacheBust: 'pg-continuity' })
    const pg = mod.createPlaygroundWorld()
    const seed = Array.from({ length: pg.baseNodes }, (_, i) => ({ x: 190 + 70 * Math.cos(i / 5), y: 370 + 70 * Math.sin(i / 5) }))
    mod.initPlaygroundChain(pg, 390, 844, seed)
    for (let frame = 1; frame <= 600; frame++) {
      const time = frame / 60
      const awake = time > 9
      const { x, y } = pg.nodes[0]
      mod.stepPlaygroundWorld(pg, 1 / 60, 390, 844, time, {
        x: awake ? 30 : 260, y: awake ? 700 : 370, active: true, lastMoveTime: awake ? time : 0,
      }, () => {})
      const head = pg.nodes[0]
      if (frame === 1) assert.ok(Math.hypot(pg.nodes[1].x - head.x, pg.nodes[1].y - head.y) > 12)
      if (frame === 520) assert.ok(pg.flourishBlend > 0.95)
      if (time < 2) continue
      assert.ok(Math.hypot(head.x - x, head.y - y) <= 5.5, 'no sudden head jump')
      for (let i = 1; i < pg.nodes.length; i++) {
        const a = pg.nodes[i - 1], b = pg.nodes[i]
        assert.ok(Math.hypot(a.x - b.x, a.y - b.y) < 10, 'continuous links during idle and wake')
      }
    }
  } finally {
    stubs.restore()
  }
})
