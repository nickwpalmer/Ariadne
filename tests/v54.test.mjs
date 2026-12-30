import test from 'node:test'
import assert from 'node:assert/strict'
import { build } from 'esbuild'
import { REPO_ROOT, createMemoryStorage, installBrowserStubs, loadTs } from './helpers/load-ts.mjs'

function makeResponse(body) {
  return {
    ok: true,
    status: 200,
    async text() {
      return JSON.stringify(body)
    },
  }
}

function seedGasConfig(storage) {
  storage.setItem('life.gas_url', 'https://script.google.com/macros/s/test-deploy/exec')
  storage.setItem('life.gas_token', 'test-token-value')
}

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
    stdin: {
      contents: source,
      resolveDir: REPO_ROOT,
      loader: 'ts',
    },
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
  const b64 = Buffer.from(`${code}\n//# sourceURL=v54-${tag}.mjs\n`, 'utf8').toString('base64')
  return import(`data:text/javascript;base64,${b64}`)
}

test('v54 queue: concurrent enqueue during flushQueue preserves write B and delivers A then B', async () => {
  const storage = createMemoryStorage()
  seedGasConfig(storage)

  const calls = []
  let releaseFirst
  const firstGate = new Promise((resolve) => {
    releaseFirst = resolve
  })

  const env = installBrowserStubs({
    localStorage: storage,
    fetch: async (_url, init) => {
      const payload = JSON.parse(init.body)
      calls.push({ action: payload.action, id: payload.row?.id ?? payload.id })
      if (calls.length === 1) await firstGate
      return makeResponse({ ok: true, id: payload.row?.id ?? payload.id })
    },
  })

  try {
    const mod = await bundleVirtual(
      `export * from './src/lib/queue.ts'\nexport { setState, getState } from './src/lib/store.ts'\n`,
      'queue-race',
    )
    mod.setState({ demo: false, connected: true })

    // Queue write A while offline
    env.navigator.onLine = false
    const aRes = await mod.enqueueOrSend('insert', { table: 'tasks', row: { id: 'task-a', title: 'A' } })
    assert.equal(aRes.queued, true)
    assert.equal(mod.queueCount(), 1)

    // Come back online and start flushing write A
    env.navigator.onLine = true
    const flushPromise = mod.flushQueue(true)
    await new Promise((r) => setTimeout(r, 15))
    assert.equal(calls.length, 1)
    assert.equal(calls[0].id, 'task-a')

    // Enqueue write B directly while write A's network call is in flight
    const bRes = await mod.enqueueOrSend('insert', { table: 'tasks', row: { id: 'task-b', title: 'B' } })
    assert.equal(bRes.queued, true)
    assert.equal(mod.queueCount(), 2)

    // Release write A; flushQueue must keep write B and drain it next
    releaseFirst()
    const sent = await flushPromise
    assert.equal(sent, 2)
    assert.equal(mod.queueCount(), 0)
    assert.deepEqual(
      calls.map((c) => c.id),
      ['task-a', 'task-b'],
    )
  } finally {
    env.restore()
  }
})

test('v54 db.setDaily: clear then re-enter within debounce reuses server id and sends update', async () => {
  const storage = createMemoryStorage()
  seedGasConfig(storage)

  const sent = []
  const timers = new Map()
  let nextTimerId = 1

  const fakeWindow = {
    setTimeout(fn, _ms) {
      const id = nextTimerId++
      timers.set(id, fn)
      return id
    },
    clearTimeout(id) {
      timers.delete(id)
    },
    setInterval: globalThis.setInterval.bind(globalThis),
    clearInterval: globalThis.clearInterval.bind(globalThis),
    addEventListener() {},
    removeEventListener() {},
    location: { hash: '', origin: 'https://example.test' },
  }

  const env = installBrowserStubs({
    localStorage: storage,
    window: fakeWindow,
    fetch: async (_url, init) => {
      const payload = JSON.parse(init.body)
      sent.push(payload)
      return makeResponse({ ok: true })
    },
  })

  try {
    const mod = await bundleVirtual(
      `export { setDaily } from './src/lib/db.ts'\nexport { setState, getState } from './src/lib/store.ts'\n`,
      'setdaily-reuse',
    )

    const metric = {
      id: 'm-mood',
      area_id: null,
      key: 'mood',
      name: 'Mood',
      kind: 'scale',
      unit: null,
      role: 'tracker',
      target: null,
      target_period: null,
      higher_is_better: true,
      icon: null,
      sort: 0,
      active: true,
      show_today: true,
    }
    const existingLog = {
      id: 'srv-log-42',
      metric_id: 'm-mood',
      value_num: 6,
      value_text: null,
      occurred_at: '2026-12-29T17:00:00.000Z',
      note: null,
      source: 'daily',
    }

    mod.setState({ demo: false, connected: true, metrics: [metric], logs: [existingLog] })

    // Clear existing server row, then re-enter before the 600ms debounce timer fires
    mod.setDaily(metric, '2026-12-29', null)
    assert.equal(mod.getState().logs.length, 0)
    mod.setDaily(metric, '2026-12-29', 8)
    assert.equal(mod.getState().logs.length, 1)
    assert.equal(mod.getState().logs[0].id, 'srv-log-42')
    assert.equal(mod.getState().logs[0].value_num, 8)

    // Fire the active debounce timer(s)
    const pendingFns = [...timers.values()]
    timers.clear()
    for (const fn of pendingFns) await fn()
    await new Promise((r) => setTimeout(r, 15))

    assert.equal(sent.length, 1)
    assert.equal(sent[0].action, 'update')
    assert.equal(sent[0].table, 'logs')
    assert.equal(sent[0].id, 'srv-log-42')
    assert.equal(sent[0].patch.value_num, 8)
  } finally {
    env.restore()
  }
})

test('v54 education: selectDefaultTerm and sortTermNames prefer configured/upcoming Winter 2027 over ended Fall 2026', async () => {
  const env = installBrowserStubs()
  const prevLoc = Object.getOwnPropertyDescriptor(globalThis, 'location')
  Object.defineProperty(globalThis, 'location', {
    value: { hash: '', search: '', href: 'https://example.test/', origin: 'https://example.test' },
    writable: true,
    configurable: true,
  })
  try {
    const eduTypes = await bundleVirtual(
      `export { selectDefaultTerm, sortTermNames, fmtSessionTime } from './src/views/education/types.ts'\n`,
      'edu-terms',
    )
    const courses = [
      {
        id: 'c-fall',
        code: 'HIST 101',
        name: 'World History',
        term: 'Fall 2026',
        credits: 3,
        instructor: null,
        meets: null,
        status: 'current',
        grade: null,
        starts_on: '2026-08-26',
        ends_on: '2026-12-15',
        sort: 0,
        meta: null,
      },
      {
        id: 'c-win',
        code: 'MATH 102',
        name: 'Applied Calculus',
        term: 'Winter 2027',
        credits: 4,
        instructor: null,
        meets: null,
        status: 'upcoming',
        grade: null,
        starts_on: '2027-01-11',
        ends_on: '2027-05-04',
        sort: 1,
        meta: null,
      },
    ]

    assert.equal(eduTypes.selectDefaultTerm(courses, null, '2026-12-29'), 'Winter 2027')
    assert.equal(eduTypes.selectDefaultTerm(courses, 'Winter 2027', '2026-12-29'), 'Winter 2027')
    assert.equal(eduTypes.selectDefaultTerm(courses, 'Fall 2026', '2026-12-29'), 'Fall 2026')
    assert.deepEqual(eduTypes.sortTermNames(courses, 'Winter 2027'), ['Winter 2027', 'Fall 2026'])
    assert.equal(eduTypes.fmtSessionTime('09:30'), '9:30 AM')
    assert.equal(eduTypes.fmtSessionTime('13:00'), '1 PM')
  } finally {
    if (prevLoc) Object.defineProperty(globalThis, 'location', prevLoc)
    else delete globalThis.location
    env.restore()
  }
})

test('v54 thread store: pushThreadModal / popThreadModal restores outer Search modal after nested TaskSheet closes', async () => {
  const env = installBrowserStubs()
  try {
    const threadStore = await loadTs('src/thread/store.ts', { cacheBust: 'v54-thread-stack' })
    const searchEl = { tag: 'search' }
    const taskEl = { tag: 'task' }

    threadStore.pushThreadModal({ id: 'search', el: searchEl, key: 'Search' })
    assert.equal(threadStore.getThreadSnapshot().modal?.el, searchEl)
    assert.equal(threadStore.getThreadSnapshot().modal?.key, 'Search')

    threadStore.pushThreadModal({ id: 'task-sheet', el: taskEl, key: 'Edit task' })
    assert.equal(threadStore.getThreadSnapshot().modal?.el, taskEl)
    assert.equal(threadStore.getThreadSnapshot().modal?.key, 'Edit task')

    threadStore.popThreadModal('task-sheet')
    assert.equal(threadStore.getThreadSnapshot().modal?.el, searchEl)
    assert.equal(threadStore.getThreadSnapshot().modal?.key, 'Search')

    threadStore.popThreadModal('search')
    assert.equal(threadStore.getThreadSnapshot().modal, null)
  } finally {
    env.restore()
  }
})

test('v54 poses: makeFramePose tolerates mock modal elements without classList', async () => {
  const env = installBrowserStubs()
  try {
    const posesMod = await loadTs('src/thread/poses.ts', { cacheBust: 'v54-frame-pose' })
    const bareModal = {
      offsetWidth: 420,
      offsetHeight: 360,
      getBoundingClientRect: () => ({ left: 430, top: 220, right: 850, bottom: 580, width: 420, height: 360 }),
    }
    const pose = posesMod.makeFramePose(1280, 800, false, 248, bareModal, 'Search')
    assert.equal(pose.role, 'frame')
    assert.equal(pose.pts.length, posesMod.RESAMPLE_COUNT)
    for (const p of pose.pts) {
      assert.ok(Number.isFinite(p.x) && Number.isFinite(p.y) && Number.isFinite(p.layer))
    }
  } finally {
    env.restore()
  }
})

test('v54 rows: lazy demo tables do not cache [] when requested before registerDemo', async () => {
  const env = installBrowserStubs()
  try {
    const mod = await bundleVirtual(
      `export { loadRows, peekRows, registerDemo, clearRows } from './src/lib/rows.ts'\nexport { setState } from './src/lib/store.ts'\n`,
      'rows-demo-hydrate',
    )
    mod.clearRows()
    mod.setState({ demo: true, connected: true })

    // Simulate CommandPalette opening before Education lazy chunk registers demo courses
    await mod.loadRows('courses')
    assert.equal(mod.peekRows('courses'), undefined)

    // Now Education chunk loads and registers demo generator
    mod.registerDemo('courses', () => [{ id: 'c-1', code: 'MATH 102', sort: 0 }])
    const hydrated = mod.peekRows('courses')
    assert.ok(Array.isArray(hydrated) && hydrated.length === 1)
    assert.equal(hydrated[0].code, 'MATH 102')
  } finally {
    env.restore()
  }
})
