import test from 'node:test'
import assert from 'node:assert/strict'
import { installBrowserStubs, loadTs } from './helpers/load-ts.mjs'

test('One thing handles small windows, saved places and requests for quiet locally', async () => {
  const { answer, savedPlaces, alternative } = await loadTs('src/lib/guidance.ts')
  const a = { id: 'a', title: 'Draft', status: 'open', estimate_min: 60, priority: 3 }
  const b = {
    id: 'b&c?',
    title: 'Read',
    status: 'doing',
    estimate_min: 25,
    resume: 'Read page seven',
    updated_at: '2026-01-03',
  }
  const c = {
    id: 'c',
    title: 'Call',
    status: 'open',
    estimate_min: 10,
    resume: 'Find number',
    updated_at: '2026-01-01',
  }
  const tasks = [
    a,
    b,
    c,
    { ...b, id: 'd', status: 'done', updated_at: '2026-01-04' },
    { ...c, id: 'e', status: 'dropped' },
  ]
  assert.deepEqual(savedPlaces(tasks), [b, c])
  const ask = (q) => answer(q, tasks, [], [])
  assert.deepEqual(ask('Where did I leave off?').lines, [b.title, b.resume])
  assert.equal(ask('Resume').href, '#/plan/one?task=b%26c%3F')
  assert.deepEqual(ask('Give me one thing in 10 minutes').lines, [c.title, c.resume])
  assert.equal(ask('Give me one thing in 10 minutes').href, '#/plan/one?task=c&minutes=10')
  assert.equal(ask('Give me one thing for 2 minutes').href, '#/plan')
  assert.equal(answer('Where did I leave off?', [a], [], []).href, '#/plan')
  for (const q of ["I'm overwhelmed", 'I’m overwhelmed', 'I need a moment']) {
    const reply = ask(q)
    assert.equal(reply.href, '#/plan/one?quiet=1')
    assert.ok(!JSON.stringify(reply).includes(b.resume))
  }
  assert.equal(ask('I need a break from reading. What is on my calendar?').href, '#/calendar')
  assert.deepEqual(
    [a, b, c].map((t) => alternative([a, b, c], t.id)),
    [b, c, a],
  )
  assert.equal(alternative([a], a.id), undefined)
  assert.equal(alternative([], b.id), undefined)
})

test('Step poses stay inside the reserved space and match the one-thing route', async () => {
  const slot = {
    dataset: { gesture: 'loop' },
    getBoundingClientRect: () => ({ left: 11, top: 70, width: 280, height: 124 }),
  }
  const stubs = installBrowserStubs({ document: { querySelector: (s) => (s === '.one-gesture' ? slot : null) } })
  try {
    const store = await loadTs('src/thread/store.ts')
    assert.deepEqual(store.roleForRoute('plan', 'one'), { role: 'ambient', key: 'amb:one' })
    assert.equal(store.roleForRoute('plan').role, 'horizon')
    const { makeStepPose } = await loadTs('src/thread/poses.ts')
    for (const name of ['loop', 'saved', 'done', 'quiet', 'rest']) {
      slot.dataset.gesture = name
      const pose = makeStepPose(320, 568, 0)
      assert.equal(pose.key, 'amb:one:' + name)
      assert.equal(pose.pts.length, 168)
      assert.ok(pose.pts.every((p) => p.x > 11 && p.x < 291 && p.y > 70 && p.y < 194))
    }
    const events = []
    const off = store.subscribeThreadShimmer((_, name) => events.push(name))
    store.beginThreadLoading()
    store.endThreadLoading(false, 'gather')
    store.beginThreadLoading()
    store.endThreadLoading(true, 'gather')
    off()
    assert.deepEqual(events, ['gather'])
  } finally {
    stubs.restore()
  }
})

test('time windows distinguish a start from an estimated fit', async () => {
  const { answer, windowSteps } = await loadTs('src/lib/guidance.ts')
  const step = { id: 'a', status: 'open', title: 'Write', priority: 1 }
  const tasks = [step, { ...step, id: 'b', estimate_min: 50 }, { ...step, id: 'c', status: 'done' },
    { ...step, id: 'd', scheduled_for: '2999-12-12' }]
  assert.deepEqual(windowSteps(tasks, [], '2026-01-01', 10), { steps: [step], starting: true })
  assert.deepEqual(windowSteps(tasks, [], '2026-01-01', 60), { steps: [tasks[1]], starting: false })
  const result = answer('Give me one thing for 10 minutes', tasks, [], [])
  assert.equal(result.href, '#/plan/one?task=a&minutes=10')
  assert.equal(result.label, 'Start with 10 min')
  assert.equal(answer('I have 10 minutes', tasks, [], []).href, '#/plan?minutes=10')
})
