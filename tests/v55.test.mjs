import test from 'node:test'
import assert from 'node:assert/strict'
import { build } from 'esbuild'
import { REPO_ROOT, installBrowserStubs, loadTs } from './helpers/load-ts.mjs'

async function bundleVirtual(source, tag) {
  const virtualStubPlugin = {
    name: 'stub-virtual-pwa',
    setup(b) {
      b.onResolve({ filter: /^virtual:pwa-register$/ }, () => ({ path: 'virtual:pwa-register', namespace: 'stub' }))
      b.onLoad({ filter: /.*/, namespace: 'stub' }, () => ({
        contents: 'export function registerSW() { return () => Promise.resolve() }',
        loader: 'js',
      }))
    },
  }
  const result = await build({
    stdin: { contents: source, resolveDir: REPO_ROOT, loader: 'ts' },
    bundle: true,
    format: 'esm',
    platform: 'node',
    target: 'node22',
    write: false,
    logLevel: 'silent',
    plugins: [virtualStubPlugin],
    define: {
      'import.meta.env': JSON.stringify({ VITE_GAS_URL: '' }),
      'import.meta.env.VITE_GAS_URL': JSON.stringify(''),
      __BUILD__: JSON.stringify('test-build'),
    },
  })
  const code = result.outputFiles[0].text
  const b64 = Buffer.from(`${code}\n//# sourceURL=v55-${tag}.mjs\n`, 'utf8').toString('base64')
  return import(`data:text/javascript;base64,${b64}`)
}

test('v55 math: centripetal Catmull-Rom resamples cleanly to 168 pts and curvature-clamped polygon produces finite geometry', async () => {
  const math = await loadTs('src/thread/math.ts', { cacheBust: 'v55-math-1' })
  assert.equal(math.RESAMPLE_COUNT, 168)
  assert.equal(math.LOCKED_CRAFT.pointerBreeze, 0)
  assert.equal(math.LOCKED_CRAFT.transitionSpeed, 700)
  assert.equal(math.viewportWidthScale(1440), 1.4)
  assert.equal(math.viewportWidthScale(925), 1.55)
  assert.equal(math.viewportWidthScale(768), 1.55)
  assert.equal(math.viewportWidthScale(402), 1.0)

  // Include intentional duplicate points & a sharp hairpin turn
  const raw = [
    { x: 0, y: 0, layer: 0 },
    { x: 0, y: 0, layer: 0 },
    { x: 100, y: 0, layer: 0 },
    { x: 102, y: 12, layer: 0.5 },
    { x: 0, y: 14, layer: 1 },
  ]
  const res = math.resample(raw, math.RESAMPLE_COUNT, false)
  assert.equal(res.pts.length, 168)
  for (const p of res.pts) {
    assert.ok(Number.isFinite(p.x) && Number.isFinite(p.y) && Number.isFinite(p.layer))
  }

  const poly = math.buildSmoothRibbonPolygon(res.pts, 28, 1.0, 0, 0)
  assert.equal(poly.left.length, 168)
  assert.equal(poly.right.length, 168)
  for (let i = 0; i < 168; i++) {
    assert.ok(Number.isFinite(poly.left[i].x) && Number.isFinite(poly.left[i].y))
    assert.ok(Number.isFinite(poly.right[i].x) && Number.isFinite(poly.right[i].y))
  }
})

test('v55 poses: all 10 poses across 4 viewports are valid; frame oval is open; phone menu exits lower-left tail, desktop A floats; Atlas word is finite', async () => {
  const stubs = installBrowserStubs({
    document: {
      documentElement: { dataset: {} },
      getElementById: () => null,
      querySelector: () => null,
      querySelectorAll: () => [],
    },
  })
  try {
    const poses = await loadTs('src/thread/poses.ts', { cacheBust: 'v55-poses-1' })
    const vps = [
      [1440, 900, false, 248],
      [925, 791, false, 248],
      [768, 1024, false, 88],
      [402, 874, true, 0],
    ]

    for (const [W, H, mob, sideW] of vps) {
      const fakeModal = {
        offsetWidth: mob ? 310 : 420,
        offsetHeight: 300,
        getBoundingClientRect: () => ({ left: 100, top: 100, right: 520, bottom: 400, width: mob ? 310 : 420, height: 300 }),
      }

      const list = [
        poses.makeHomeAPose(W, H, mob, sideW),
        poses.makeMenuPose(W, H, mob, sideW, H * 0.45),
        poses.makeFramePose(W, H, mob, sideW, fakeModal, 'Quick Hub'),
        poses.makeTasksPose(W, H, mob, sideW, W * 0.45),
        poses.makeSpinePose(W, H, mob, sideW, 'journal', H * 0.4),
        poses.makeHorizonPose(W, H, mob, sideW, 'school', W * 0.52),
        poses.makeHeaderPose(W, H, mob, sideW, 'health'),
        poses.makeAmbientPose(W, H, mob, sideW, 'reading', 0),
        poses.makeAtlasPathPose(W, H, mob, sideW, ['root']),
      ]

      for (const pose of list) {
        assert.equal(pose.pts.length, 168, `${pose.key} should have 168 pts`)
        for (const p of pose.pts) {
          assert.ok(Number.isFinite(p.x) && Number.isFinite(p.y) && Number.isFinite(p.layer), `${pose.key} finite`)
        }
      }

      // Open Organic Oval must have a visible gap between start and end tips (NOT closed)
      const frame = list[2]
      const endGap = Math.hypot(frame.pts[167].x - frame.pts[0].x, frame.pts[167].y - frame.pts[0].y)
      assert.ok(endGap > 15, `expected open oval gap > 15px on ${W}x${H}, got ${endGap}`)

      // On phones Menu View exits down the left margin. On desktop and iPad the A floats with no tail.
      const menu = list[1]
      if (mob) {
        const tailEnd = menu.pts[167]
        assert.ok(tailEnd.y > H * 0.72, `menu tail must extend down the margin on ${W}x${H}, got y=${tailEnd.y}`)
        assert.ok(tailEnd.x < 80, `menu tail must stay along the left margin on ${W}x${H}, got x=${tailEnd.x}`)
      } else {
        const bottom = Math.max(...menu.pts.map((p) => p.y))
        assert.ok(bottom < 130, `menu A must float above the menu on ${W}x${H}, got bottom y=${bottom}`)
      }

      // Editorial Italic "Atlas" script
      const word = poses.generateEditorialAtlasWord(W, H)
      assert.equal(word.length, 168)
      for (const p of word) assert.ok(Number.isFinite(p.x) && Number.isFinite(p.y))
    }

    // Search command palette centers on the full viewport (.cmd-scrim has inset: 0), not shifted by sideW/2
    const searchPose = poses.makeFramePose(1440, 900, false, 248, null, 'search')
    const xs = searchPose.pts.map((p) => p.x)
    const searchCx = (Math.min(...xs) + Math.max(...xs)) * 0.5
    assert.ok(Math.abs(searchCx - 720) < 20, `expected search oval centered near 720, got ${searchCx}`)
  } finally {
    stubs.restore()
  }
})

test('v55 playground: rigid tube wall collision blocks fast drag tunneling, preserves length, conserves apples <= 4, DE-APPLER resets', async () => {
  const stubs = installBrowserStubs()
  try {
    const pgMod = await loadTs('src/thread/playground.ts', { cacheBust: 'v55-pg-1' })
    const pg = pgMod.createPlaygroundWorld()
    pgMod.initPlaygroundChain(pg, 402, 874)

    // Tube is enlarged and apples <= 4
    assert.ok(pg.tube.w >= 156 && pg.tube.h >= 78)
    assert.ok(pg.apples.length + pg.applesEaten <= 4)

    // Fast vertical drag attempt straight across the top wall of the crawl-tube
    const wall = pgMod.getTubeWallBoxes(pg.tube).top
    const spacing = Math.max(7, Math.min(402, 874) * 0.013)
    const prev = pg.nodes.map((n, i) => ({ x: pg.tube.x - i * 4, y: wall.y - wall.h * 0.5 - 30 }))
    pg.nodes.forEach((n, i) => {
      n.x = prev[i].x
      n.y = pg.tube.y // attempted jump straight through the solid metal wall!
    })

    pgMod.solveChainConstraints(pg.nodes, prev, spacing, pg.tube, pg.playStruct, 402, 874, Math.max(70, 874 * 0.14))

    for (let i = 0; i < pg.nodes.length; i++) {
      const n = pg.nodes[i]
      if (Math.abs(n.x - wall.x) < wall.w * 0.5) {
        assert.ok(
          n.y <= wall.y - wall.h * 0.5 - pgMod.TUBE_COLLISION_PAD + 0.5 || n.y >= wall.y + wall.h * 0.5 + pgMod.TUBE_COLLISION_PAD - 0.5,
          `node ${i} tunneled inside tube top wall: y=${n.y}`,
        )
      }
      if (i > 0) {
        const d = Math.hypot(n.x - pg.nodes[i - 1].x, n.y - pg.nodes[i - 1].y)
        assert.ok(d <= spacing + 2.5, `link ${i} stretched excessively: ${d} > ${spacing}`)
      }
    }

    // Safe idle flourish spot stays inside lawn bounds and keeps positive clearance from fixtures
    const spot = pgMod.findSafeFlourishSpot(pg, 925, 791, () => 0.5)
    assert.ok(spot.scale >= 38 && spot.scale <= 92)
    assert.ok(spot.x > 40 && spot.x < 885)
    assert.ok(spot.y > 100 && spot.y < 760)

    // DE-APPLER resets applesEaten and rainbowMode after 1.1s swallowing
    pg.applesEaten = 3
    pg.rainbowMode = true
    pg.deAppler.state = 'swallowing'
    pg.deAppler.timer = 0.01
    let shimmerFired = 0
    pgMod.stepPlaygroundWorld(pg, 0.05, 402, 874, 10, { x: 200, y: 200, active: true, lastMoveTime: 10 }, () => { shimmerFired++ })
    assert.equal(pg.applesEaten, 0)
    assert.equal(pg.rainbowMode, false)
    assert.equal(pg.deAppler.state, 'idle')
    assert.equal(pg.nodes.length, pg.baseNodes)
    assert.ok(shimmerFired >= 1)
    // 5-second idle flourish triggers immediately when clock - lastMoveTime >= 5.0 (no double-count delay)
    pgMod.stepPlaygroundWorld(pg, 0.05, 402, 874, 15.0, { x: 200, y: 200, active: true, lastMoveTime: 10 }, () => {})
    assert.equal(pgMod.getPlaygroundHudState(pg).idleFlourish, true)
  } finally {
    stubs.restore()
  }
})

test('v55 atlas: findActiveSemesterPath dynamically resolves active semester folder from synthetic tree', async () => {
  const stubs = installBrowserStubs()
  const prevLoc = Object.getOwnPropertyDescriptor(globalThis, 'location')
  Object.defineProperty(globalThis, 'location', {
    value: { hash: '', origin: 'https://example.test' },
    writable: true,
    configurable: true,
    enumerable: true,
  })
  try {
    const mod = await bundleVirtual(
      `export { findActiveSemesterPath } from './src/views/Atlas.tsx'\nexport { fetchDriveTree } from './src/lib/drive.ts'\nexport { setState } from './src/lib/store.ts'\n`,
      'atlas-semester',
    )
    mod.setState({ demo: true, connected: true })
    const tree = await mod.fetchDriveTree()

    const byPref = mod.findActiveSemesterPath(tree, 'Winter Semester', '2026-12-29')
    assert.equal(byPref.termNodeId, 'demo-win')
    assert.equal(byPref.ids[byPref.ids.length - 1], 'demo-win')

    const bySeason = mod.findActiveSemesterPath(tree, null, '2026-12-29')
    assert.equal(bySeason.termNodeId, 'demo-win')

    const byFall = mod.findActiveSemesterPath(tree, 'Fall Semester', '2026-10-01')
    assert.equal(byFall.termNodeId, 'demo-fall')
  } finally {
    if (prevLoc) Object.defineProperty(globalThis, 'location', prevLoc)
    else delete globalThis.location
    stubs.restore()
  }
})

test('v55 store: loading shimmer ref-counting fires global completion shimmer once count returns to 0', async () => {
  const stubs = installBrowserStubs()
  try {
    const store = await loadTs('src/thread/store.ts', { cacheBust: 'v55-load-1' })
    const loadEvents = []
    let shimmers = 0
    const u1 = store.subscribeThreadLoading((b) => loadEvents.push(b))
    const u2 = store.subscribeThreadShimmer(() => { shimmers++ })

    store.beginThreadLoading()
    store.beginThreadLoading()
    assert.equal(store.isThreadLoading(), true)
    assert.deepEqual(loadEvents, [true])

    store.endThreadLoading(true)
    assert.equal(store.isThreadLoading(), true)
    assert.equal(shimmers, 0)

    store.endThreadLoading(true)
    assert.equal(store.isThreadLoading(), false)
    assert.deepEqual(loadEvents, [true, false])
    assert.equal(shimmers, 1)

    // Failed action clears loading without firing completion shimmer
    store.beginThreadLoading()
    store.endThreadLoading(false)
    assert.equal(shimmers, 1)

    u1()
    u2()
  } finally {
    stubs.restore()
  }
})

test('v55 math: prepareRibbonCenterline + buildPolygonFromCenterline matches buildSmoothRibbonPolygon exactly', async () => {
  const math = await loadTs('src/thread/math.ts', { cacheBust: 'v55-cl-1' })
  const raw = [
    { x: 10, y: 20, layer: 0 },
    { x: 90, y: 40, layer: 0 },
    { x: 150, y: 120, layer: 0.5 },
    { x: 240, y: 60, layer: 1 },
    { x: 320, y: 140, layer: 1 },
  ]
  const pts = math.resample(raw, math.RESAMPLE_COUNT, false).pts
  const cl = math.prepareRibbonCenterline(pts, 26, 0)
  for (const mult of [1.0, 1.46, 0.16]) {
    const direct = math.buildSmoothRibbonPolygon(pts, 26, mult, mult === 0.16 ? -0.24 : 0, 0)
    const cached = math.buildPolygonFromCenterline(cl, 26, mult, mult === 0.16 ? -0.24 : 0)
    assert.deepEqual(cached, direct)
  }
})

test('v55 poses: dynamic anchoring clears .hub-seg (horizon), .page-title actions (ambient), and falls back cleanly (tasks/spine)', async () => {
  const titleRect = { left: 280, right: 1120, top: 24, bottom: 88, width: 840, height: 64 }
  const hubRect = { left: 280, right: 760, top: 96, bottom: 142, width: 480, height: 46 }
  const appRect = { left: 320, right: 1240, top: 0, bottom: 900, width: 920, height: 900 }
  const stubs = installBrowserStubs({
    document: {
      documentElement: { dataset: {} },
      getElementById: () => null,
      querySelector: (sel) => {
        if (sel === '.app') return { getBoundingClientRect: () => appRect }
        if (sel === '.page-title') return { getBoundingClientRect: () => titleRect }
        if (sel === '.hub-seg') return { getBoundingClientRect: () => hubRect }
        return null
      },
      querySelectorAll: () => [],
    },
  })
  try {
    const poses = await loadTs('src/thread/poses.ts', { cacheBust: 'v55-anchors-1' })

    const hor = poses.makeHorizonPose(1440, 900, false, 248, 'school')
    const horAvgY = hor.pts.reduce((s, p) => s + p.y, 0) / hor.pts.length
    assert.ok(horAvgY > hubRect.bottom, `horizon should sit below .hub-seg (${hubRect.bottom}), got avgY=${horAvgY}`)

    const amb = poses.makeAmbientPose(1440, 900, false, 248, 'reading', 0)
    const ambAvgY = amb.pts.reduce((s, p) => s + p.y, 0) / amb.pts.length
    assert.ok(ambAvgY > titleRect.bottom + 24, `ambient center should clear below .page-title actions, got avgY=${ambAvgY}`)

    const tasks = poses.makeTasksPose(1440, 900, false, 248, null)
    assert.equal(tasks.pts.length, 168)
    assert.ok(tasks.pts[0].y >= titleRect.bottom, `tasks fallback should anchor below .page-title, got y0=${tasks.pts[0].y}`)

    const spine = poses.makeSpinePose(1440, 900, false, 248, 'journal')
    const spineAvgX = spine.pts.reduce((s, p) => s + p.x, 0) / spine.pts.length
    assert.ok(spineAvgX < appRect.left, `desktop spine should breathe in left editorial gutter (< ${appRect.left}), got avgX=${spineAvgX}`)
  } finally {
    stubs.restore()
  }
})

