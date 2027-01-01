// Academic work layer. Every record here is synthetic.
import test from 'node:test'
import assert from 'node:assert/strict'
import { build } from 'esbuild'
import { REPO_ROOT, installBrowserStubs } from './helpers/load-ts.mjs'

installBrowserStubs()
globalThis.location = { search: '', hash: '', origin: 'https://example.test', pathname: '/' }

// One bundle, so the layer under test shares the same store and row cache we seed.
const bundled = await build({
  stdin: {
    contents: `
      export * from './src/views/education/work'
      export { setState, getState } from './src/lib/store'
      export { peekRows, loadRows, rowsFailure, addRow, clearRows } from './src/lib/rows'
    `,
    resolveDir: REPO_ROOT,
    loader: 'ts',
  },
  bundle: true,
  format: 'esm',
  platform: 'node',
  target: 'node22',
  write: false,
  logLevel: 'silent',
  define: { 'import.meta.env': '{}', __BUILD__: '"test"' },
  plugins: [
    {
      name: 'stub-virtual-pwa',
      setup(b) {
        b.onResolve({ filter: /^virtual:pwa-register$/ }, (a) => ({ path: a.path, namespace: 'stub' }))
        b.onLoad({ filter: /.*/, namespace: 'stub' }, () => ({ contents: 'export const registerSW = () => () => {}' }))
      },
    },
  ],
})
const w = await import(`data:text/javascript;base64,${Buffer.from(bundled.outputFiles[0].text).toString('base64')}`)

/** Noon on 2027-02-10 in Detroit. */
const NOW = new Date('2027-02-10T17:00:00Z')

const course = (code, extra = {}) => ({ id: `c-${code}`, code, term: 'Winter 2027', status: 'current', meta: null, ...extra })
const COURSES = [course('MATH 102'), course('PHYS 101')]
let n = 0
const task = (title, extra = {}) => ({
  id: `t${++n}`, area_id: 'edu', goal_id: null, title, notes: null, status: 'open', priority: 0, due_date: null,
  due_time: null, scheduled_for: null, estimate_min: null, completed_at: null, created_at: '2027-01-01T00:00:00Z', tags: [], ...extra,
})
const kd = (title, day, extra = {}) => ({ id: `k${++n}`, title, day, course: 'MATH 102', kind: 'deadline', done: false, ...extra })
const event = (title, starts_at, extra = {}) => ({ id: `e${++n}`, title, starts_at, ends_at: null, all_day: false, location: null, calendar_name: 'Canvas', ...extra })
const build_ = (input, now = NOW) =>
  w.buildWork({ tasks: [], keyDates: [], courses: COURSES, events: [], educationAreaId: 'edu', ...input }, now)
const OK = { tasks: 'ok', keyDates: 'ok', courses: 'ok', canvas: 'none' }

test('unfinished work stays overdue; only explicit completion counts', () => {
  const items = build_({
    tasks: [
      task('MATH 102 homework 1', { due_date: '2027-02-01' }),
      task('MATH 102 homework 2', { due_date: '2027-02-02', status: 'done', completed_at: '2027-02-02T20:00:00Z' }),
    ],
  })
  assert.deepEqual(items.map((i) => i.bucket), ['overdue', 'done'])
  assert.deepEqual(w.progressOf(items), { done: 1, total: 2, overdue: 1, ratio: 0.5 })
})

test('a past Canvas deadline is never counted as completed', () => {
  const events = [event('HW 1 [MATH 102]', '2027-01-20T17:00:00Z'), event('HW 2 [MATH 102]', '2027-02-20T17:00:00Z')]
  const s = w.courseTaskSummary('MATH 102', [], events)
  assert.deepEqual([s.done, s.total, s.canvas.length], [0, 0, 2])
  const items = build_({ events })
  assert.deepEqual(items.map((i) => [i.bucket, i.completable]), [['past', false], ['later', false]])
  assert.equal(w.progressOf(items).ratio, null)
})

test('useWork counts keep their old shape and matching', () => {
  const tasks = [
    task('Read chapter', { tags: ['MATH-102'] }),
    task('MATH102 worksheet', { status: 'done' }),
    task('MATH 1020 worksheet'),
    task('MATH 102 dropped', { status: 'dropped' }),
  ]
  const s = w.courseTaskSummary('MATH 102', tasks, [])
  assert.deepEqual([s.total, s.done, s.open.length, s.doneTasks.length], [2, 1, 1, 1])
})

test('due today, this week, later, and undated are separated', () => {
  const items = build_({
    tasks: [
      task('a today', { due_date: '2027-02-10' }),
      task('b week', { due_date: '2027-02-17' }),
      task('c later', { due_date: '2027-02-18' }),
      task('d undated'),
      task('e unreadable', { due_date: '2027-02-30' }),
    ],
  })
  assert.deepEqual(items.map((i) => i.bucket), ['today', 'week', 'later', 'undated', 'undated'])
})

test('days and times follow Detroit, not UTC', () => {
  const lateEvening = new Date('2027-02-11T04:30:00Z') // 11:30 PM on the 10th in Detroit
  const t = task('MATH 102 quiz prep', { due_date: '2027-02-10' })
  assert.equal(build_({ tasks: [t] }, lateEvening)[0].bucket, 'today')
  assert.equal(build_({ tasks: [{ ...t, due_time: '23:00' }] }, lateEvening)[0].bucket, 'overdue')
  assert.equal(build_({ tasks: [{ ...t, due_time: '23:59' }] }, lateEvening)[0].bucket, 'today')
  const [ev] = build_({ events: [event('HW [MATH 102]', '2027-02-11T04:59:00Z')] }, lateEvening)
  assert.deepEqual([ev.day, ev.time, ev.bucket], ['2027-02-10', '23:59', 'today'])
  const [allDay] = build_({ events: [event('HW [MATH 102]', '2027-02-10T00:00:00Z', { all_day: true })] }, lateEvening)
  assert.equal(allDay.day, '2027-02-10')
  // Across the spring DST change, next week is still seven calendar days.
  const march = new Date('2027-03-10T17:00:00Z')
  assert.equal(build_({ tasks: [task('x', { due_date: '2027-03-17' })] }, march)[0].daysAway, 7)
})

test('passed exams and term dates are past, not overdue, and stay out of progress', () => {
  const items = build_({
    keyDates: [
      kd('Exam 1', '2027-02-01', { kind: 'exam' }),
      kd('Exam 2', '2027-03-01', { kind: 'exam' }),
      kd('Winter break', '2027-03-06', { kind: 'term', course: null }),
      kd('Essay', '2027-02-01'),
    ],
  })
  const s = w.summarizeWork(items, OK)
  assert.deepEqual(s.groups.overdue.map((i) => i.title), ['Essay'])
  assert.deepEqual(s.exams.map((i) => i.title), ['Exam 2'])
  assert.deepEqual(s.dates.map((i) => [i.title, i.completable]), [['Winter break', false]])
  assert.equal(s.progress.total, 1)
})

test('a text "FALSE" key date is not done, and other areas are left out', () => {
  const items = build_({
    keyDates: [kd('Essay', '2027-02-01', { done: 'FALSE' }), kd('Car renewal', '2027-02-01', { course: null, area_key: 'home' })],
  })
  assert.deepEqual(items.map((i) => [i.title, i.bucket]), [['Essay', 'overdue']])
})

test('exact matches across sources merge; near matches stay separate and point at each other', () => {
  const same = build_({
    tasks: [task('MATH 102 Homework 3', { due_date: '2027-02-15' })],
    keyDates: [kd('Homework 3', '2027-02-15')],
    events: [event('Homework 3 [MATH 102]', '2027-02-16T04:59:00Z')],
  })
  assert.equal(same.length, 1)
  assert.deepEqual(same[0].refs.map((r) => r.source), ['task', 'key_date', 'calendar'])

  const moved = build_({ tasks: [task('MATH 102 Homework 3', { due_date: '2027-02-18' })], keyDates: [kd('Homework 3', '2027-02-15')] })
  assert.equal(moved.length, 2)
  assert.deepEqual(moved[0].similar, [moved[1].key])

  assert.equal(build_({ keyDates: [kd('Homework 1', '2027-02-15'), kd('Homework 10', '2027-02-15')] }).length, 2)
  const twoTasks = [task('MATH 102 Quiz', { due_date: '2027-02-15' }), task('MATH 102 Quiz', { due_date: '2027-02-15' })]
  assert.equal(build_({ tasks: twoTasks, keyDates: [kd('Quiz', '2027-02-15')] }).length, 3)
})

test('similarly named assignments in different courses stay distinct', () => {
  const items = build_({
    tasks: [task('MATH 102 Homework 1', { due_date: '2027-02-15' })],
    keyDates: [kd('Homework 1', '2027-02-15', { course: 'PHYS 101' }), kd('Homework 1', '2027-02-15', { course: null })],
  })
  assert.equal(items.length, 3)
  assert.ok(items.every((i) => i.similar.length === 0))
  assert.equal(w.workForCourse(items, COURSES[1]).length, 1)
})

test('rescheduling keeps one item; cancelled work leaves the lists', () => {
  const t = task('MATH 102 Lab', { due_date: '2027-02-01' })
  const [before] = build_({ tasks: [t] })
  const [after] = build_({ tasks: [{ ...t, due_date: '2027-02-12' }] })
  assert.deepEqual([before.key, before.bucket, after.bucket], [after.key, 'overdue', 'week'])
  const s = w.summarizeWork(build_({ tasks: [{ ...t, status: 'dropped' }] }), OK)
  assert.deepEqual([s.groups.cancelled.length, s.groups.overdue.length, s.progress.total], [1, 0, 0])
})

test('the task decides when a duplicate key date disagrees', () => {
  const [item] = build_({
    tasks: [task('MATH 102 Essay', { due_date: '2027-02-15' })],
    keyDates: [kd('Essay', '2027-02-15', { done: true })],
  })
  assert.equal(item.status, 'open')
})

test('an undated step under a parent assignment is not counted twice', () => {
  const parent = task('MATH 102 Project', { due_date: '2027-03-01' })
  const items = build_({ tasks: [parent, task('outline', { parent_id: parent.id }), task('draft', { parent_id: parent.id, due_date: '2027-02-12' })] })
  assert.deepEqual(items.map((i) => i.title), ['draft', 'MATH 102 Project'])
})

test('course deliverables: undated, completed, cancelled and finished-course work', () => {
  const meta = {
    deliverables: [
      { id: 'd1', name: 'Reading log', status: 'upcoming' },
      { id: 'd2', name: 'Lab 1', due: '2027-02-05', status: 'submitted' },
      { id: 'd3', name: 'Lab 2', due: '2027-02-05', status: 'canceled' },
      { id: 'd4', name: 'Midterm', kind: 'Exam' },
    ],
  }
  const items = build_({ courses: [course('MATH 102', { meta: JSON.stringify(meta) })] })
  assert.deepEqual(
    Object.fromEntries(items.map((i) => [i.title, i.bucket])),
    { 'Lab 1': 'done', 'Lab 2': 'cancelled', Midterm: 'undated', 'Reading log': 'undated' },
  )
  const old = build_({ courses: [course('MATH 102', { status: 'done', meta })] })
  assert.equal(old.filter((i) => i.bucket === 'undated').length, 0)
  assert.deepEqual(w.progressOf(old), { done: 1, total: 1, overdue: 0, ratio: 1 })
})

test('a repeated course code keeps each offering to its own dated work', () => {
  const courses = [
    course('MATH 102', { id: 'old', status: 'done', starts_on: '2026-08-31', ends_on: '2026-12-18' }),
    course('MATH 102', { id: 'new', starts_on: '2027-01-11', ends_on: '2027-05-04' }),
  ]
  const items = build_({
    courses,
    tasks: [task('MATH 102 old hw', { due_date: '2026-10-01' }), task('MATH 102 new hw', { due_date: '2027-02-15' }), task('MATH 102 someday')],
  })
  assert.deepEqual(w.workForCourse(items, courses[1]).map((i) => i.title), ['MATH 102 new hw', 'MATH 102 someday'])
})

test('missing feeds never read as "nothing to do" or as synced', () => {
  const s = w.summarizeWork([], { ...OK, keyDates: 'unavailable' })
  assert.deepEqual([s.complete, s.progress, s.sources.canvas], [false, null, 'none'])
  assert.equal(w.summarizeWork([], { ...OK, courses: 'loading' }).loading, true)
  const stale = w.summarizeWork([], { ...OK, courses: 'stale' })
  assert.deepEqual([stale.complete, stale.stale, stale.progress.ratio], [true, true, null])
})

test('a failed table load is reported as unavailable', async () => {
  w.setState({ demo: false })
  await w.loadRows('key_dates', true)
  assert.equal(w.rowsFailure('key_dates'), 'unavailable')
  await w.loadRows('key_dates', true)
  assert.equal(w.rowsFailure('key_dates'), 'unavailable')
  w.clearRows()
  assert.equal(w.rowsFailure('key_dates'), null)
})

test('completing and reopening writes every record and keeps other course details', async () => {
  w.setState({ demo: true, tasks: [] })
  const t = task('MATH 102 Essay', { due_date: '2027-02-15' })
  const k = kd('Essay', '2027-02-15')
  const meta = { room: 'Hall 1', prepChecklist: [{ id: 'p1', text: 'Notebook', done: true }], deliverables: [{ id: 'd1', name: 'Essay', due: '2027-02-15' }] }
  await w.addRow('key_dates', k)
  await w.addRow('courses', course('MATH 102', { meta }))
  w.setState({ tasks: [t] })
  const read = () => build_({ tasks: w.getState().tasks, keyDates: w.peekRows('key_dates'), courses: w.peekRows('courses') })

  let [item] = read()
  assert.equal(item.refs.length, 3)
  assert.equal(await w.setWorkDone(item, true), true)
  ;[item] = read()
  assert.equal(item.status, 'done')
  assert.ok(item.completedAt)
  assert.ok(item.refs.every((r) => r.done))

  await w.setWorkDone(item, false)
  ;[item] = read()
  assert.deepEqual([item.status, item.completedAt], ['open', null])
  assert.ok(item.refs.every((r) => !r.done))
  const saved = w.peekRows('courses')[0].meta
  assert.equal(saved.room, 'Hall 1')
  assert.deepEqual(saved.prepChecklist, meta.prepChecklist)

  const [ev] = build_({ events: [event('HW [MATH 102]', '2027-02-20T17:00:00Z')] })
  assert.equal(await w.setWorkDone(ev, true), false)
})

test('an old unchecked deadline stays overdue in a live course and only goes past when the course is done', () => {
  const keyDates = [kd('Problem set 1', '2026-09-01', { id: 'old' })]
  const live = build_({ keyDates })[0]
  assert.deepEqual([live.bucket, live.status], ['overdue', 'open'])
  const done = build_({ keyDates, courses: [course('MATH 102', { status: 'done' })] })[0]
  assert.deepEqual([done.bucket, done.status], ['past', 'open'])
})

test('only work more than 30 days late is bundled, and it stays overdue', () => {
  const [thirty, thirtyOne] = [
    build_({ tasks: [task('MATH 102 thirty', { due_date: '2027-01-11' })] })[0],
    build_({ tasks: [task('MATH 102 thirty-one', { due_date: '2027-01-10' })] })[0],
  ]
  assert.equal(w.isLongOverdue(thirty), false)
  assert.equal(w.isLongOverdue(thirtyOne), true)
  assert.equal(thirtyOne.bucket, 'overdue')
})
