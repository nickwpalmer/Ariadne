import test from 'node:test'
import assert from 'node:assert/strict'
import { installBrowserStubs, loadTs } from './helpers/load-ts.mjs'

const datesMod = await loadTs('src/lib/dates.ts')
const parseMod = await loadTs('src/lib/parse.ts')
const repeatMod = await loadTs('src/lib/repeat.ts')
const citeMod = await loadTs('src/lib/cite.ts')
const readinessMod = await loadTs('src/lib/readiness.ts')
const insightsMod = await loadTs('src/lib/insights.ts')
const commuteMod = await loadTs('src/lib/commute.ts')
const calMod = await loadTs('src/lib/cal.ts')
const demoMod = await loadTs('src/lib/demo.ts')

// ==================== dates.ts ====================

test('dates: constants and America/Detroit day/hour/year rollover', () => {
  assert.equal(datesMod.DETROIT_TZ, 'America/Detroit')
  assert.equal(datesMod.CHECKIN_ROLLOVER_HOUR, 4)

  // 2027-01-01T04:30:00Z is 2026-12-31 23:30 EST in America/Detroit
  const nyeLate = new Date('2027-01-01T04:30:00Z')
  assert.equal(datesMod.dayKey(nyeLate), '2026-12-31')
  assert.equal(datesMod.detroitYear(nyeLate), 2026)
  assert.equal(datesMod.detroitHour(nyeLate), 23)
  assert.equal(datesMod.detroitHHMM(nyeLate), '23:30')

  // 2027-01-01T05:00:00Z is 2027-01-01 00:00 EST in America/Detroit
  const nyMidnight = new Date('2027-01-01T05:00:00Z')
  assert.equal(datesMod.dayKey(nyMidnight), '2027-01-01')
  assert.equal(datesMod.detroitYear(nyMidnight), 2027)
  assert.equal(datesMod.detroitHour(nyMidnight), 0)
  assert.equal(datesMod.detroitHHMM(nyMidnight), '00:00')
})

test('dates: 4 AM check-in kind and previous-day night rollover', () => {
  // 2026-06-15 in EDT (UTC-4)
  const at0359 = new Date('2026-06-15T07:59:00Z') // 03:59 EDT
  const at0400 = new Date('2026-06-15T08:00:00Z') // 04:00 EDT
  const at1500 = new Date('2026-06-15T19:00:00Z') // 15:00 EDT
  const at1800 = new Date('2026-06-15T22:00:00Z') // 18:00 EDT

  assert.equal(datesMod.checkinKindNow(at0359), 'night')
  assert.equal(datesMod.checkinDay('night', at0359), '2026-06-14')

  assert.equal(datesMod.checkinKindNow(at0400), 'morning')
  assert.equal(datesMod.checkinDay('morning', at0400), '2026-06-15')
  assert.equal(datesMod.checkinDay('night', at0400), '2026-06-15')

  assert.equal(datesMod.checkinKindNow(at1500), null)
  assert.equal(datesMod.checkinKindNow(at1800), 'night')
  assert.equal(datesMod.checkinDay('night', at1800), '2026-06-15')
})

test('dates: daysBetween and weekStart stay accurate across DST transitions', () => {
  // US DST spring-forward (2026-03-08) and fall-back (2026-11-01)
  assert.equal(datesMod.daysBetween('2026-03-07', '2026-03-09'), 2)
  assert.equal(datesMod.daysBetween('2026-10-31', '2026-11-02'), 2)
  assert.equal(datesMod.daysBetween('2026-03-08', '2026-03-08'), 0)

  // Sunday evening in EDT (still Monday morning in UTC): weekStart must stay on Monday 2026-06-08
  const sunEveEdt = new Date('2026-06-15T02:30:00Z') // Sun 2026-06-14 22:30 EDT
  assert.equal(datesMod.dayKey(datesMod.weekStart(sunEveEdt)), '2026-06-08')
  const monMorningEdt = new Date('2026-06-15T12:00:00Z') // Mon 2026-06-15 08:00 EDT
  assert.equal(datesMod.dayKey(datesMod.weekStart(monMorningEdt)), '2026-06-15')
})

// ==================== parse.ts ====================

test('parseQuick: extracts priority, waiting prefix, estimate, contexts, and course alias', () => {
  const areas = [
    { id: 'a-edu', key: 'education', name: 'Education' },
    { id: 'a-work', key: 'work', name: 'Work' },
  ]
  const courses = [{ code: 'MATH 101', name: 'Calculus I' }]

  const p1 = parseMod.parseQuick('MATH 101 hw 9 fri 5pm ~45m @campus !!', areas, [], courses)
  assert.equal(p1.priority, 3)
  assert.equal(p1.estimate_min, 45)
  assert.equal(p1.due_time, '17:00')
  assert.ok(p1.due_date && /^\d{4}-\d{2}-\d{2}$/.test(p1.due_date))
  assert.ok(p1.tags.includes('campus'))
  assert.equal(p1.course_tag, 'MATH-101')
  assert.equal(p1.status_hint, null)

  const p2 = parseMod.parseQuick('wf: Dr. Smith reply about Maker Club ~1.5h @email !', areas, [], courses)
  assert.equal(p2.status_hint, 'waiting')
  assert.equal(p2.priority, 2)
  assert.equal(p2.estimate_min, 90)
  assert.ok(p2.tags.includes('email'))
  assert.match(p2.title, /Dr\. Smith reply about Maker Club/)

  const p3 = parseMod.parseQuick('calc practice problems tomorrow #edu', areas, [], courses)
  assert.equal(p3.course_tag, 'MATH-101')
  assert.equal(p3.area_id, 'a-edu')
  assert.ok(p3.due_date && p3.due_date > datesMod.today())

  // Hyphenated course code matches directly
  const pHyphen = parseMod.parseQuick('MATH-101 hw', areas, [], [{ code: 'MATH-101' }])
  assert.equal(pHyphen.course_tag, 'MATH-101')
  assert.equal(pHyphen.area_id, 'a-edu')

  // Regex metacharacters in course code never throw SyntaxError
  const pMeta = parseMod.parseQuick('C++ 101 lab', areas, [], [{ code: 'C++ 101' }])
  assert.equal(pMeta.course_tag, 'C++-101')
  assert.equal(pMeta.area_id, 'a-edu')

  // Timezone-invariant futureDate (never shifts -1 day in UTC / Pacific/Kiritimati)
  const expectedYearFor = (mm, dd) => {
    const t = datesMod.today()
    const base = datesMod.fromKey(t)
    const y = base.getUTCFullYear()
    const cand = `${y}-${String(mm).padStart(2, '0')}-${String(dd).padStart(2, '0')}`
    const yesterday = datesMod.inDays(-1)
    return cand < yesterday ? y + 1 : y
  }
  const pDentist = parseMod.parseQuick('Dentist 6/15', [])
  assert.equal(pDentist.due_date, `${expectedYearFor(6, 15)}-06-15`)
  const pTax = parseMod.parseQuick('Tax 4/15', [])
  assert.equal(pTax.due_date, `${expectedYearFor(4, 15)}-04-15`)
  const pFri = parseMod.parseQuick('Meeting fri', [])
  assert.ok(pFri.due_date && datesMod.fromKey(pFri.due_date).getUTCDay() === 5)
})

// ==================== repeat.ts ====================

test('repeat: labels, checklist reset, and timezone-invariant nextDue rules', () => {
  assert.equal(repeatMod.repeatLabel('daily'), 'Every day')
  assert.equal(repeatMod.repeatLabel('unknown'), null)
  assert.equal(repeatMod.resetChecklist('- [x] One\n- [X] Two\n- [ ] Three'), '- [ ] One\n- [ ] Two\n- [ ] Three')
  assert.equal(repeatMod.resetChecklist(null), null)

  const t = datesMod.today()
  const tomorrow = datesMod.inDays(1)
  const nextYr = datesMod.detroitYear() + 1

  // Overdue dates always advance strictly past today (including >1000-day overdue daily)
  assert.equal(repeatMod.nextDue('daily', '2020-01-01'), tomorrow)
  assert.equal(repeatMod.nextDue('unknown_rule', '2020-01-01'), tomorrow)
  assert.equal(repeatMod.nextDue('daily', null), tomorrow)
  assert.ok(repeatMod.nextDue('daily', datesMod.inDays(-10)) > t)
  assert.ok(repeatMod.nextDue('weekly', '2020-01-01') > t)
  assert.ok(repeatMod.nextDue('biweekly', '2020-01-01') > t)
  assert.ok(repeatMod.nextDue('monthly', '2020-01-31') > t)
  assert.ok(repeatMod.nextDue('yearly', '2020-05-01') > t)

  // Cross-TZ exact dates (no -1 day shift in UTC or Pacific/Kiritimati)
  const isLeap = (y) => (y % 4 === 0 && (y % 100 !== 0 || y % 400 === 0))
  assert.equal(repeatMod.nextDue('monthly', `${nextYr}-01-31`), `${nextYr}-02-${isLeap(nextYr) ? '29' : '28'}`)
  assert.equal(repeatMod.nextDue('monthly', `${nextYr}-06-15`), `${nextYr}-07-15`)
  assert.equal(repeatMod.nextDue('yearly', `${nextYr}-05-10`), `${nextYr + 1}-05-10`)

  // Leap-day Feb 29 clamps to Feb 28 in non-leap year
  let leapYr = nextYr
  while (!isLeap(leapYr)) leapYr++
  assert.equal(repeatMod.nextDue('yearly', `${leapYr}-02-29`), `${leapYr + 1}-02-28`)

  // Weekdays from Friday lands on Monday (never Sunday in UTC+14)
  let offset = 1
  while (datesMod.fromKey(datesMod.inDays(offset)).getUTCDay() !== 5) offset++
  const fri = datesMod.inDays(offset)
  assert.equal(repeatMod.nextDue('weekdays', fri), datesMod.inDays(offset + 3))

  const wdNext = repeatMod.nextDue('weekdays', t)
  assert.ok(wdNext > t)
  const dow = datesMod.fromKey(wdNext).getUTCDay()
  assert.ok(dow >= 1 && dow <= 5, `weekdays rule returned weekend day ${wdNext} (dow=${dow})`)
})

// ==================== cite.ts ====================

test('cite: describe, legacy conversion, round-trip join/parse, and splitCites', () => {
  assert.equal(citeMod.describe(1, 'https://www.example.org/docs/guide').kind, 'web')
  assert.equal(citeMod.describe(1, 'https://www.example.org/docs/guide').label, 'example.org/docs/guide')
  assert.equal(citeMod.describe(2, 'Record: Auto insurance').kind, 'record')
  assert.equal(citeMod.describe(3, 'Person: Sam').kind, 'person')
  assert.equal(citeMod.describe(4, 'Note: Study plan').kind, 'note')
  assert.equal(citeMod.describe(5, 'Email from Sam, 2026-11-12').kind, 'email')
  assert.equal(citeMod.describe(6, 'Sam said, 2026-11-12').kind, 'said')
  assert.equal(citeMod.describe(7, 'Textbook chapter 4').kind, 'other')

  const legacy = '- Fact one. — https://example.org/a.pdf ; Email from Sam\n- Fact two. — same PDF as above'
  const converted = citeMod.fromLegacy(legacy)
  assert.ok(converted && converted.includes('[1][2]') && converted.includes('Fact two. [1]'))
  assert.equal(citeMod.countSources(legacy), 2)

  const joined = citeMod.joinCited('Summary line.\n- Detail [1]', [{ n: 1, text: 'https://example.org/ref' }])
  const parsed = citeMod.parseCited(joined)
  assert.equal(parsed.text, 'Summary line.\n- Detail [1]')
  assert.equal(parsed.sources.length, 1)
  assert.equal(parsed.sources[0].url, 'https://example.org/ref')

  assert.deepEqual(citeMod.splitCites('A fact [1][2].'), ['A fact ', 1, 2, '.'])
})

// ==================== readiness.ts ====================

test('readiness: fmtHM and baseline classification', () => {
  assert.equal(readinessMod.fmtHM(null), '–')
  assert.equal(readinessMod.fmtHM(NaN), '–')
  assert.equal(readinessMod.fmtHM(Infinity), '–')
  assert.equal(readinessMod.fmtHM(-1.5), '–')
  assert.equal(readinessMod.fmtHM(7.5), '7h 30m')
  assert.equal(readinessMod.fmtHM(7.999), '8h 0m')
  assert.equal(readinessMod.assessReadiness([]), null)

  const makeDay = (i, vals) => ({
    id: `r${i}`,
    day: datesMod.inDays(-i),
    source: 'ultrahuman',
    vals,
    fetched_at: new Date().toISOString(),
  })

  const baseline = Array.from({ length: 10 }, (_, idx) =>
    makeDay(idx + 1, { sleep_hours: 7.5, hrv: 60, resting_hr: 54, recovery_index: 72 }),
  )

  const high = readinessMod.assessReadiness([
    makeDay(0, { sleep_hours: 8.2, hrv: 72, resting_hr: 51, recovery_index: 86, deep_h: 1.5, rem_h: 1.8 }),
    ...baseline,
  ])
  assert.equal(high?.level, 'high')
  assert.equal(high?.deepRemH, 3.3)

  const low = readinessMod.assessReadiness([
    makeDay(0, { sleep_hours: 5.5, hrv: 45, resting_hr: 61, recovery_index: 44 }),
    ...baseline,
  ])
  assert.equal(low?.level, 'low')
  assert.equal(low?.badge, 'Recovery debt')

  const steady = readinessMod.assessReadiness([
    makeDay(0, { sleep_hours: 7.4, hrv: 61, resting_hr: 54, recovery_index: 70 }),
    ...baseline,
  ])
  assert.equal(steady?.level, 'steady')

  // Non-finite latest vals never leak NaN or Infinity into rendered strings
  const bad = readinessMod.assessReadiness([
    makeDay(0, { sleep_hours: NaN, hrv: Infinity, resting_hr: NaN, recovery_index: 70 }),
    ...baseline,
  ])
  const serializedBad = JSON.stringify(bad)
  assert.ok(!/NaN|Infinity/.test(serializedBad), `unexpected non-finite token in readiness: ${serializedBad}`)
})

// ==================== insights.ts ====================

test('insights: pearsonR minimum n=7 and computeInsights bucket threshold', () => {
  assert.equal(insightsMod.pearsonR([1, 2, 3], [1, 2, 3]).r, null)
  const pos = insightsMod.pearsonR([1, 2, 3, 4, 5, 6, 7], [2, 4, 6, 8, 10, 12, 14])
  assert.equal(pos.n, 7)
  assert.ok(pos.r !== null && Math.abs(pos.r - 1) < 1e-9)

  const neg = insightsMod.pearsonR([1, 2, 3, 4, 5, 6, 7], [14, 12, 10, 8, 6, 4, 2])
  assert.ok(neg.r !== null && Math.abs(neg.r + 1) < 1e-9)

  const days = Array.from({ length: 10 }, (_, i) => `2026-06-${String(i + 1).padStart(2, '0')}`)
  const metrics = [
    { id: 'm-mood', key: 'mood', name: 'Mood', kind: 'scale', role: 'check' },
    { id: 'm-focus', key: 'focus', name: 'Focus', kind: 'scale', role: 'check' },
  ]
  const ringDays = days.map((day, i) => ({
    id: `rd-${i}`,
    day,
    source: 'uh',
    vals: { sleep_hours: i < 5 ? 8.0 : 5.5 },
    fetched_at: new Date().toISOString(),
  }))
  const logs = days.map((day, i) => ({
    id: `l-${i}`,
    metric_id: 'm-mood',
    value_num: i < 5 ? 8 : 5,
    value_text: null,
    occurred_at: `${day}T16:00:00Z`,
    note: null,
    source: 'daily',
  }))

  const findings = insightsMod.computeInsights({ metrics, logs, ringDays, days })
  assert.ok(findings.some((f) => f.id === 'sleep-mood'), 'expected sleep-mood finding for 5v5 split')

  // Non-finite log/ring values never leak NaN or Infinity into insight strings
  const badLogs = logs.map((l, i) => (i === 0 ? { ...l, value_num: Infinity } : i === 1 ? { ...l, value_num: NaN } : l))
  const badRing = ringDays.map((r, i) => (i === 2 ? { ...r, vals: { sleep_hours: Infinity } } : r))
  const badFindings = insightsMod.computeInsights({ metrics, logs: badLogs, ringDays: badRing, days })
  assert.ok(!/NaN|Infinity/.test(JSON.stringify(badFindings)))

  // Fewer than 4 in one bucket must not produce a noisy finding
  const smallLogs = logs.slice(0, 6) // 5 hi, 1 lo
  const smallFindings = insightsMod.computeInsights({ metrics, logs: smallLogs, ringDays, days })
  assert.equal(smallFindings.length, 0)
})

// ==================== queue.ts ====================

test('queue: isTransientError, retryBackoffMs, quarantine, and retryFailedWrite', async () => {
  const stubs = installBrowserStubs()
  try {
    const queueMod = await loadTs('src/lib/queue.ts', { cacheBust: 'queue-test-1' })

    // Transient cases
    for (const msg of [
      'HTTP 429 Too Many Requests',
      'Service invoked too many times for one day',
      'BUSY: retry shortly',
      'Could not acquire lock',
      'Exceeded maximum execution time',
      'Request timed out — please retry.',
      'Failed to fetch',
      'HTTP 503',
      'Unexpected response from server',
    ]) {
      assert.equal(queueMod.isTransientError(new Error(msg)), true, `expected transient: ${msg}`)
    }
    const abortErr = new Error('aborted')
    abortErr.name = 'AbortError'
    assert.equal(queueMod.isTransientError(abortErr), true)

    // Permanent cases (including mixed messages that contain transient keywords)
    for (const msg of [
      'Unauthorized',
      'Unauthorized: account busy',
      'Title required to lock task',
      'HTTP 401 token timeout',
      'Unknown table: bogus',
      'HTTP 400 Bad Request',
      'HTTP 401',
      'HTTP 403',
      'HTTP 404',
    ]) {
      assert.equal(queueMod.isTransientError(new Error(msg)), false, `expected permanent: ${msg}`)
    }

    // Backoff curve capped at 5 min (300_000 ms)
    assert.equal(queueMod.retryBackoffMs(1), 2000)
    assert.equal(queueMod.retryBackoffMs(2), 4000)
    assert.equal(queueMod.retryBackoffMs(3), 8000)
    assert.equal(queueMod.retryBackoffMs(20), 300_000)

    // Offline enqueue
    stubs.navigator.onLine = false
    const queuedRes = await queueMod.enqueueOrSend('insert', { table: 'tasks', row: { id: 't1' } })
    assert.equal(queuedRes.queued, true)
    assert.equal(queueMod.queueCount(), 1)
    queueMod.clearQueue()
    stubs.navigator.onLine = true

    // Quarantine permanent error in flushQueue without wedging the next item
    let allowBadTable = false
    const actions = []
    stubs.localStorage.setItem('life.gas_url', 'https://script.google.com/macros/s/test-deployment-placeholder/exec')
    stubs.localStorage.setItem('life.gas_token', 'test-token-value')
    globalThis.fetch = async (_url, init) => {
      const body = JSON.parse(init.body)
      actions.push(body.action)
      if (body.table === 'bad_table' && !allowBadTable) {
        return { ok: true, status: 200, text: async () => JSON.stringify({ ok: false, error: 'Unknown table: bad_table' }) }
      }
      if (body.action === 'bootstrap') {
        return { ok: true, status: 200, text: async () => JSON.stringify({ ok: true, tasks: [], areas: [], metrics: [] }) }
      }
      return { ok: true, status: 200, text: async () => JSON.stringify({ ok: true }) }
    }

    const qMod2 = await loadTs('src/lib/queue.ts', { cacheBust: 'queue-test-2' })
    stubs.localStorage.setItem(
      'life_v3_queue',
      JSON.stringify([
        { id: 'q-bad', action: 'insert', payload: { table: 'bad_table' }, created_at: new Date().toISOString(), tries: 0 },
        { id: 'q-ok', action: 'insert', payload: { table: 'tasks', row: { id: 't2' } }, created_at: new Date().toISOString(), tries: 0 },
      ]),
    )
    const sent = await qMod2.flushQueue(true)
    assert.equal(sent, 1)
    assert.equal(actions.filter((a) => a === 'insert').length, 2)
    assert.equal(qMod2.queueCount(), 0)
    const failed = qMod2.getFailedWrites()
    assert.equal(failed.length, 1)
    assert.equal(failed[0].id, 'q-bad')

    // retryFailedWrite re-enqueues quarantined item and sends it once resolved
    allowBadTable = true
    const retried = await qMod2.retryFailedWrite('q-bad')
    assert.equal(retried, 1)
    assert.equal(qMod2.getFailedWrites().length, 0)
    assert.equal(qMod2.queueCount(), 0)

    qMod2.clearFailedWrites()
    assert.equal(qMod2.getFailedWrites().length, 0)
  } finally {
    stubs.restore()
  }
})

// ==================== gas.ts ====================

test('gas: validateGasUrl, URL precedence, body-only token, and AbortError timeout', async () => {
  const stubs = installBrowserStubs()
  try {
    const gasMod = await loadTs('src/lib/gas.ts', {
      env: { VITE_GAS_URL: 'https://script.google.com/macros/s/env-placeholder/exec' },
      cacheBust: 'gas-test-1',
    })

    assert.equal(gasMod.validateGasUrl('').ok, false)
    assert.equal(gasMod.validateGasUrl('not-a-url').ok, false)
    assert.equal(gasMod.validateGasUrl('http://script.google.com/macros/s/abc/exec').ok, false)
    assert.equal(gasMod.validateGasUrl('https://user:pass@script.google.com/macros/s/abc/exec').ok, false)
    assert.equal(gasMod.validateGasUrl('https://token@script.google.com/macros/s/abc/exec').ok, false)

    const valid = gasMod.validateGasUrl('https://script.google.com/macros/s/example-id-123/exec')
    assert.equal(valid.ok, true)
    assert.equal(valid.warning, undefined)

    const wrongPath = gasMod.validateGasUrl('https://script.google.com/macros/s/example-id-123/dev')
    assert.equal(wrongPath.ok, true)
    assert.ok(wrongPath.warning)

    const otherHost = gasMod.validateGasUrl('https://proxy.example.org/gas')
    assert.equal(otherHost.ok, true)
    assert.ok(otherHost.warning)

    // Precedence: VITE_GAS_URL when no localStorage override
    assert.equal(gasMod.getGasUrl(), 'https://script.google.com/macros/s/env-placeholder/exec')
    assert.throws(() => gasMod.saveGasConfig('tok', 'http://example.org/exec'), /https:\/\//)
    gasMod.saveGasConfig('tok-123', 'https://script.google.com/macros/s/custom-override/exec')
    assert.equal(gasMod.getGasUrl(), 'https://script.google.com/macros/s/custom-override/exec')

    // Body-only token, no query string token, and timeout stays active through res.text()
    let seenUrl = ''
    let seenBody = null
    let clearedCount = 0
    let clearedBeforeBodyRead = null
    const origClearTimeout = globalThis.window.clearTimeout
    globalThis.window.clearTimeout = (id) => {
      clearedCount++
      return origClearTimeout ? origClearTimeout(id) : undefined
    }
    globalThis.fetch = async (url, init) => {
      seenUrl = String(url)
      seenBody = JSON.parse(init.body)
      return {
        ok: true,
        status: 200,
        text: async () => {
          clearedBeforeBodyRead = clearedCount
          return JSON.stringify({ ok: true, pong: true })
        },
      }
    }
    const out = await gasMod.gasCall('health')
    globalThis.window.clearTimeout = origClearTimeout
    assert.equal(out.pong, true)
    assert.equal(clearedBeforeBodyRead, 0, 'AbortController timer must remain active during res.text()')
    assert.equal(clearedCount, 1, 'AbortController timer must clear after res.text() finishes')
    assert.ok(!seenUrl.includes('token='))
    assert.equal(seenBody.token, 'tok-123')
    assert.equal(seenBody.action, 'health')

    // AbortError mapped cleanly
    globalThis.fetch = async () => {
      const e = new Error('signal aborted')
      e.name = 'AbortError'
      throw e
    }
    await assert.rejects(() => gasMod.gasCall('bootstrap'), /timed out/i)

    // Empty env & no localStorage returns ''
    stubs.localStorage.clear()
    const gasEmpty = await loadTs('src/lib/gas.ts', { env: { VITE_GAS_URL: '' }, cacheBust: 'gas-test-2' })
    assert.equal(gasEmpty.getGasUrl(), '')
    assert.equal(gasEmpty.isConfigured(), false)
  } finally {
    stubs.restore()
  }
})

// ==================== db.ts ====================

test('db: normalizers and insert() forwarding for doc_synced/doc_error/deduped + rollback', async () => {
  const stubs = installBrowserStubs()
  try {
    let fetchHandler = async () => ({
      ok: true,
      status: 200,
      text: async () => JSON.stringify({ ok: true, row: { id: 'x' }, doc_synced: true }),
    })
    globalThis.fetch = (...args) => fetchHandler(...args)
    stubs.localStorage.setItem('life.gas_url', 'https://script.google.com/macros/s/db-test-placeholder/exec')
    stubs.localStorage.setItem('life.gas_token', 'tok-db-test')

    const dbMod = await loadTs('src/lib/db.ts', { cacheBust: 'db-test-1' })

    // Normalizers
    assert.equal(dbMod.dateOnly('2026-06-15T12:00:00Z'), '2026-06-15')
    assert.equal(dbMod.dateOnly(''), null)
    assert.equal(dbMod.timeOnly('9:05'), '09:05')
    assert.equal(dbMod.timeOnly('14:30:00'), '14:30')
    assert.equal(dbMod.timeOnly(''), null)
    // Modern EST (UTC-5) and EDT (UTC-4) resolve to exact '14:00'; 1899-12-30 uses IANA Detroit LMT (UTC-05:32:11 -> '13:27')
    assert.equal(dbMod.timeOnly('2026-01-15T19:00:00.000Z'), '14:00')
    assert.equal(dbMod.timeOnly('2026-06-15T18:00:00.000Z'), '14:00')
    assert.equal(dbMod.timeOnly('1899-12-30T19:00:00.000Z'), '13:27')
    assert.equal(dbMod.birthdayOnly('07-19'), '07-19')
    assert.equal(dbMod.birthdayOnly('2000-07-19T00:00:00Z'), '2000-07-19')
    assert.deepEqual(dbMod.strArr('["a","b"]'), ['a', 'b'])
    assert.deepEqual(dbMod.strArr('x, y'), ['x', 'y'])
    assert.deepEqual(dbMod.jsonObj('{"k":1}'), { k: 1 })

    // 1. Journal insert forwards doc_synced: true
    const r1 = await dbMod.insert('journal_entries', { body: 'Hello', author: 'nick' })
    assert.equal(r1.doc_synced, true)

    // 2. Journal insert forwards doc_synced: false, doc_error, warning, deduped
    fetchHandler = async () => ({
      ok: true,
      status: 200,
      text: async () =>
        JSON.stringify({
          ok: true,
          row: { id: 'j2' },
          deduped: true,
          doc_synced: false,
          doc_deduped: false,
          doc_error: 'Drive quota exceeded',
          warning: 'Possible secret detected',
        }),
    })
    const r2 = await dbMod.insert('journal_entries', { body: 'Second', author: 'nick' })
    assert.equal(r2.deduped, true)
    assert.equal(r2.doc_synced, false)
    assert.equal(r2.doc_deduped, false)
    assert.equal(r2.doc_error, 'Drive quota exceeded')
    assert.equal(r2.warning, 'Possible secret detected')

    // 3. Offline queued fallback returns row cleanly without doc_synced
    stubs.navigator.onLine = false
    const r3 = await dbMod.insert('journal_entries', { body: 'Offline entry', author: 'nick' })
    assert.ok(r3.id)
    assert.equal(r3.doc_synced, undefined)
    stubs.navigator.onLine = true
    stubs.localStorage.removeItem('life_v3_queue')

    // 4. Permanent server error rolls back optimistic insert and rethrows
    fetchHandler = async () => ({
      ok: true,
      status: 200,
      text: async () => JSON.stringify({ ok: false, error: 'Unauthorized' }),
    })
    await assert.rejects(() => dbMod.insert('tasks', { title: 'Should rollback' }), /Unauthorized/)
  } finally {
    stubs.restore()
  }
})

// ==================== commute.ts & demo.ts ====================

test('commute and demo: zero PII defaults and safe null handling without addresses', () => {
  const demo = demoMod.demoData()
  assert.ok(demo.tasks.length > 0)
  assert.ok(demo.areas.length > 0)
  assert.equal(demo.profile?.settings?.commute, undefined)

  // No unconfigured commute alert when destination addresses and event location are blank
  const now = new Date('2026-06-15T12:00:00Z')
  const prefsNoAddr = {
    commute: { home: '', schoolAddr: '', workAddr: '', school: 45, work: 40, bufferMin: 8 },
    calRoles: { Classes: 'classes', Work: 'work' },
  }
  const eventsNoLoc = [
    { id: 'e1', title: 'Lecture', starts_at: '2026-06-15T14:00:00Z', ends_at: '2026-06-15T15:00:00Z', all_day: false, location: null, calendar_name: 'Classes' },
  ]
  assert.equal(commuteMod.nextCommuteAlert(eventsNoLoc, null, prefsNoAddr, now), null)

  // With explicit event location, returns a valid Google Maps directions link
  const eventsWithLoc = [
    { id: 'e2', title: 'Lab', starts_at: '2026-06-15T14:00:00Z', ends_at: '2026-06-15T15:00:00Z', all_day: false, location: 'Science Hall 201', calendar_name: 'Classes' },
  ]
  const alert = commuteMod.nextCommuteAlert(eventsWithLoc, null, prefsNoAddr, now)
  assert.ok(alert)
  assert.ok(alert.mapsHref.startsWith('https://www.google.com/maps/dir/'))
  assert.ok(alert.mapsHref.includes('Science%20Hall%20201'))

  // Ensure serialized demo snapshot contains no obvious email/phone/live URL leaks
  const raw = JSON.stringify(demo)
  assert.ok(!/script\.google\.com\/macros\/s\//.test(raw))
  assert.ok(!/@(wayne\.edu|gmail\.com)/i.test(raw))
})

// ==================== Wave 2: Drive SWR caching + Atlas Thread pose + zero-render anchors ====================

test('cache + drive: localStorage SWR caching, LRU cap, and clearDriveCache', async () => {
  const stubs = installBrowserStubs({
    fetch: async (_url, init) => {
      const body = JSON.parse(init.body)
      if (body.action === 'drive_tree') {
        return {
          ok: true,
          status: 200,
          text: async () =>
            JSON.stringify({
              ok: true,
              tree: {
                id: 'root-1',
                name: 'Ariadne',
                path: 'Ariadne',
                url: 'https://drive.google.com/drive/folders/root-1',
                depth: 0,
                direct_files: 0,
                total_files: 2,
                total_folders: 1,
                children: [
                  {
                    id: 'rec-1',
                    name: 'Records',
                    path: 'Ariadne / Records',
                    url: 'https://drive.google.com/drive/folders/rec-1',
                    depth: 1,
                    direct_files: 2,
                    total_files: 2,
                    total_folders: 0,
                    children: [],
                  },
                ],
              },
              root_files: [],
              inbox_files: [],
              total_inbox_count: 0,
              index: null,
              built_at: '2026-12-28T00:00:00.000Z',
            }),
        }
      }
      if (body.action === 'drive_folder') {
        return {
          ok: true,
          status: 200,
          text: async () =>
            JSON.stringify({
              ok: true,
              folder: { id: body.folder_id, name: 'Records', path: 'Ariadne / Records', url: `https://drive.google.com/drive/folders/${body.folder_id}` },
              folders: [],
              files: [{ id: 'f-1', name: 'Doc.pdf', mimeType: 'application/pdf', kind: 'pdf', url: 'https://drive.google.com/file/d/f-1/view', size: 1200, updated_at: '2026-12-28T00:00:00.000Z', path: 'Ariadne / Records' }],
            }),
        }
      }
      return { ok: true, status: 200, text: async () => JSON.stringify({ ok: true }) }
    },
  })

  try {
    stubs.localStorage.setItem('life.gas_url', 'https://script.google.com/macros/s/test/exec')
    stubs.localStorage.setItem('life.gas_token', 'tok')

    const cacheMod = await loadTs('src/lib/cache.ts', { cacheBust: 'w2-cache-1' })
    const driveMod = await loadTs('src/lib/drive.ts', { cacheBust: 'w2-drive-1' })

    // Pre-populate localStorage to simulate cold boot with warm SWR cache
    const seededTree = {
      tree: { id: 'root-seed', name: 'Ariadne', path: 'Ariadne', url: 'https://drive.google.com/drive/folders/root-seed', depth: 0, direct_files: 0, total_files: 1, total_folders: 0, children: [] },
      root_files: [],
      inbox_files: [],
      total_inbox_count: 0,
      index: null,
      built_at: '2026-12-27T00:00:00.000Z',
    }
    const seededFolder = {
      folder: { id: 'rec-seed', name: 'Records', path: 'Ariadne / Records', url: 'https://drive.google.com/drive/folders/rec-seed' },
      folders: [],
      files: [],
    }
    cacheMod.cacheDriveTree(seededTree)
    cacheMod.cacheDriveFolder('rec-seed', seededFolder)

    // peek hydrates synchronously from localStorage
    assert.equal(driveMod.peekDriveTree().tree.id, 'root-seed')
    assert.equal(driveMod.peekDriveFolder('rec-seed').folder.id, 'rec-seed')

    // fetchDriveTree still refreshes because hydrated localStorage data is stale until fetched this session
    const liveTree = await driveMod.fetchDriveTree(false)
    assert.equal(liveTree.tree.id, 'root-1')
    assert.equal(cacheMod.readCachedDriveTree().tree.id, 'root-1')

    const liveFolder = await driveMod.fetchDriveFolder('rec-1')
    assert.equal(liveFolder.folder.id, 'rec-1')
    assert.equal(liveFolder.files.length, 1)
    assert.equal(cacheMod.readCachedDriveFolder('rec-1').files.length, 1)

    // LRU cap keeps at most 40 cached folder entries
    for (let i = 0; i < 45; i++) {
      cacheMod.cacheDriveFolder(`lru-${i}`, { folder: { id: `lru-${i}` }, folders: [], files: [] })
    }
    let folderKeyCount = 0
    for (let i = 0; i < stubs.localStorage.length; i++) {
      if (stubs.localStorage.key(i)?.startsWith('life_v3_drive_folder_')) folderKeyCount++
    }
    assert.equal(folderKeyCount, 40)

    driveMod.clearDriveCache()
    assert.equal(driveMod.peekDriveTree(), null)
    assert.equal(driveMod.peekDriveFolder('rec-1'), null)
  } finally {
    stubs.restore()
  }
})

test('thread poses: makeAtlasPathPose uses sleek 24px/20px stem anchored to first column instead of 72px header fallback', async () => {
  const mkRect = (left, top, width, height) => ({ left, top, width, height, right: left + width, bottom: top + height })
  let mockEls = {}
  const stubs = installBrowserStubs({
    document: {
      visibilityState: 'visible',
      addEventListener: () => {},
      removeEventListener: () => {},
      getElementById: () => null,
      querySelector: (sel) => mockEls[sel] ?? null,
    },
  })

  try {
    const posesMod = await loadTs('src/thread/poses.ts', { cacheBust: 'w2-poses-1' })

    // 0 anchors, first .atlas-col present
    mockEls = { '.atlas-col': { getBoundingClientRect: () => mkRect(272, 160, 210, 280) } }
    const stem0Desktop = posesMod.makeAtlasPathPose(1280, 800, false, 248, ['root'])
    assert.equal(stem0Desktop.role, 'atlas')
    assert.equal(stem0Desktop.width, 25)
    assert.ok(stem0Desktop.pts[0].x >= 272 && stem0Desktop.pts[0].y >= 160, '0-anchor stem must anchor to first .atlas-col')

    // 0 anchors on mobile
    mockEls = { '.atlas-col': { getBoundingClientRect: () => mkRect(16, 170, 170, 220) } }
    const stem0Mobile = posesMod.makeAtlasPathPose(390, 844, true, 0, ['root'])
    assert.equal(stem0Mobile.role, 'atlas')
    assert.equal(stem0Mobile.width, 16)

    // 1 anchor present
    mockEls = { '[data-atlas-node="rec-1"]': { getBoundingClientRect: () => mkRect(280, 210, 180, 44) } }
    const stem1 = posesMod.makeAtlasPathPose(1280, 800, false, 248, ['rec-1'])
    assert.equal(stem1.role, 'atlas')
    assert.equal(stem1.width, 25)
    assert.ok(Math.abs(stem1.pts[0].y - 232) < 1, '1-anchor stem must start at active node center y')

    // 2+ anchors present
    mockEls = {
      '[data-atlas-node="rec-1"]': { getBoundingClientRect: () => mkRect(280, 210, 180, 44) },
      '[data-atlas-node="edu-1"]': { getBoundingClientRect: () => mkRect(510, 260, 180, 44) },
    }
    const multi = posesMod.makeAtlasPathPose(1280, 800, false, 248, ['rec-1', 'edu-1'])
    assert.equal(multi.role, 'atlas')
    assert.equal(multi.width, 25)
    assert.ok(multi.pts[multi.pts.length - 1].x > multi.pts[0].x)
  } finally {
    stubs.restore()
  }
})

test('thread store: refreshThreadAnchors notifies anchor subscribers without bumping rev or re-rendering ThreadCanvas', async () => {
  const stubs = installBrowserStubs()
  try {
    const storeMod = await loadTs('src/thread/store.ts', { cacheBust: 'w2-tstore-1' })
    const revBefore = storeMod.getThreadSnapshot().rev
    let stateCalls = 0
    let anchorCalls = 0
    const unsubState = storeMod.subscribeThread(() => { stateCalls++ })
    const unsubAnchor = storeMod.subscribeThreadAnchors(() => { anchorCalls++ })

    storeMod.refreshThreadAnchors()
    storeMod.refreshThreadAnchors()

    assert.equal(anchorCalls, 2)
    assert.equal(stateCalls, 0)
    assert.equal(storeMod.getThreadSnapshot().rev, revBefore)

    unsubState()
    unsubAnchor()
  } finally {
    stubs.restore()
  }
})

// ==================== Wave 3 (v5.2) ====================

test('hubs: #/today and #/money redirect to #/home', async () => {
  const hubsMod = await loadTs('src/lib/hubs.ts', { cacheBust: 'w3-hubs-1' })
  assert.equal(hubsMod.MOVED.today, 'home')
  assert.equal(hubsMod.MOVED.money, 'home')
})

test('thread store: roleForRoute assigns distinct spatial pose families across all rooms', async () => {
  const stubs = installBrowserStubs()
  try {
    const storeMod = await loadTs('src/thread/store.ts', { cacheBust: 'w3-rolemap-1' })
    assert.equal(storeMod.roleForRoute('').role, 'home')
    assert.equal(storeMod.roleForRoute('home').role, 'home')
    assert.equal(storeMod.roleForRoute('today').role, 'home')
    assert.equal(storeMod.roleForRoute('menu').role, 'menu')
    assert.equal(storeMod.roleForRoute('tasks').role, 'tasks')
    assert.equal(storeMod.roleForRoute('inbox').role, 'tasks')
    assert.equal(storeMod.roleForRoute('atlas').role, 'atlas')
    assert.equal(storeMod.roleForRoute('records', 'atlas').role, 'atlas')

    for (const r of ['log', 'journal', 'review', 'checkin', 'habits']) {
      assert.equal(storeMod.roleForRoute(r).role, 'spine', `${r} should map to spine`)
    }
    for (const r of ['calendar', 'school', 'goals', 'area']) {
      assert.equal(storeMod.roleForRoute(r).role, 'horizon', `${r} should map to horizon`)
    }
    for (const r of ['reading', 'people', 'notes', 'more', 'help']) {
      assert.equal(storeMod.roleForRoute(r).role, 'ambient', `${r} should map to ambient`)
    }
    for (const r of ['health', 'records', 'settings']) {
      assert.equal(storeMod.roleForRoute(r).role, 'header', `${r} should map to header`)
    }
  } finally {
    stubs.restore()
  }
})

test('thread poses: all 9 spatial poses return 168 finite points within viewport bounds', async () => {
  const stubs = installBrowserStubs({
    document: {
      documentElement: { dataset: {} },
      getElementById: () => null,
      querySelector: () => null,
      querySelectorAll: () => [],
    },
  })
  try {
    const posesMod = await loadTs('src/thread/poses.ts', { cacheBust: 'w3-poses-1' })
    const assertValid = (pose, W, H, checkBounds = false) => {
      assert.equal(pose.pts.length, posesMod.RESAMPLE_COUNT)
      for (const p of pose.pts) {
        assert.ok(Number.isFinite(p.x) && Number.isFinite(p.y) && Number.isFinite(p.layer))
        if (checkBounds) {
          assert.ok(p.x >= 0 && p.x <= W, `${pose.key} x out of bounds: ${p.x}`)
          assert.ok(p.y >= 0 && p.y <= H, `${pose.key} y out of bounds: ${p.y}`)
        }
      }
    }

    for (const [W, H, mob, sideW] of [
      [1280, 800, false, 248],
      [390, 844, true, 0],
    ]) {
      const mw = mob ? 330 : 420
      const mh = 360
      const mLeft = (W - mw) * 0.5
      const mTop = (H - mh) * 0.5
      const fakeModal = {
        offsetWidth: mw,
        offsetHeight: mh,
        getBoundingClientRect: () => ({ left: mLeft, top: mTop, right: mLeft + mw, bottom: mTop + mh, width: mw, height: mh }),
      }

      const home = posesMod.makeHomeAPose(W, H, mob, sideW)
      assert.equal(home.role, 'home')
      assertValid(home, W, H, true)
      assert.ok(home.pts.some((p) => p.layer < 0.1) && home.pts.some((p) => p.layer > 0.9))

      const frame = posesMod.makeFramePose(W, H, mob, sideW, fakeModal, 'Quick Hub')
      assert.equal(frame.role, 'frame')
      assertValid(frame, W, H, true)

      const menu = posesMod.makeSidebarPose(W, H, mob, sideW)
      assert.equal(menu.role, 'menu')
      assertValid(menu, W, H)

      const tasks = posesMod.makeTasksPose(W, H, mob, sideW)
      assert.equal(tasks.role, 'tasks')
      assertValid(tasks, W, H)

      const spine = posesMod.makeSpinePose(W, H, mob, sideW, 'journal')
      assert.equal(spine.role, 'spine')
      assertValid(spine, W, H, true)

      const atlas = posesMod.makeAtlasPathPose(W, H, mob, sideW, ['root'])
      assert.equal(atlas.role, 'atlas')
      assertValid(atlas, W, H, true)

      const horizon = posesMod.makeHorizonPose(W, H, mob, sideW, 'calendar')
      assert.equal(horizon.role, 'horizon')
      assertValid(horizon, W, H)

      const ambient = posesMod.makeAmbientPose(W, H, mob, sideW, 'reading')
      assert.equal(ambient.role, 'ambient')
      assertValid(ambient, W, H, true)

      const header = posesMod.makeHeaderPose(W, H, mob, sideW, 'health')
      assert.equal(header.role, 'header')
      assertValid(header, W, H)
    }
  } finally {
    stubs.restore()
  }
})

test('habits: build streaks, skip preservation, consistency score, and never-miss-twice cue', async () => {
  const habits = await loadTs('src/lib/habits.ts')
  const h = habits.normalizeHabit({
    id: 'h1',
    name: 'Morning walk',
    mode: 'build',
    cadence: 'daily',
    status: 'active',
    sort: 1,
    created_at: '2026-12-01T12:00:00Z',
  })
  const logs = [
    { id: 'l1', habit_id: 'h1', day: '2026-12-10', status: 'done', value: 1, trigger_tag: null, note: null, occurred_at: '2026-12-10T12:00:00Z', created_at: '2026-12-10T12:00:00Z' },
    { id: 'l2', habit_id: 'h1', day: '2026-12-11', status: 'skip', value: null, trigger_tag: null, note: null, occurred_at: '2026-12-11T12:00:00Z', created_at: '2026-12-11T12:00:00Z' },
    { id: 'l3', habit_id: 'h1', day: '2026-12-12', status: 'done', value: 1, trigger_tag: null, note: null, occurred_at: '2026-12-12T12:00:00Z', created_at: '2026-12-12T12:00:00Z' },
    { id: 'l4', habit_id: 'h1', day: '2026-12-13', status: 'done', value: 1, trigger_tag: null, note: null, occurred_at: '2026-12-13T12:00:00Z', created_at: '2026-12-13T12:00:00Z' },
  ]
  const st = habits.buildStreaks(h, logs, '2026-12-14')
  assert.equal(st.current, 3)
  assert.equal(st.best, 3)

  const cons = habits.consistencyScore(h, logs, ['2026-12-10', '2026-12-11', '2026-12-12', '2026-12-13', '2026-12-14'])
  assert.equal(cons.done, 3)
  assert.equal(cons.skipped, 1)
  assert.equal(cons.expected, 4)
  assert.equal(cons.pct, 75)

  assert.equal(habits.missedYesterdayCue(h, logs, '2026-12-14'), false)
  assert.equal(habits.missedYesterdayCue(h, logs, '2026-12-15'), true)
})

test('habits: break stats, milestones, best run, avg interval, and summary', async () => {
  const habits = await loadTs('src/lib/habits.ts')
  const h = habits.normalizeHabit({
    id: 'b1',
    name: 'No late scrolling',
    mode: 'break',
    milestones: '[3, 7, 14, 30]',
    status: 'active',
    sort: 1,
    created_at: '2026-11-01T12:00:00Z',
  })
  assert.deepEqual(h.milestones, [3, 7, 14, 30])
  const logs = [
    { id: 's1', habit_id: 'b1', day: '2026-11-11', status: 'slip', value: 1, trigger_tag: 'Stress', note: null, occurred_at: '2026-11-11T12:00:00Z', created_at: '2026-11-11T12:00:00Z' },
    { id: 's2', habit_id: 'b1', day: '2026-11-21', status: 'slip', value: 1, trigger_tag: 'Stress', note: null, occurred_at: '2026-11-21T12:00:00Z', created_at: '2026-11-21T12:00:00Z' },
    { id: 's3', habit_id: 'b1', day: '2026-11-27', status: 'slip', value: 1, trigger_tag: 'Tired', note: null, occurred_at: '2026-11-27T12:00:00Z', created_at: '2026-11-27T12:00:00Z' },
  ]
  const st = habits.breakStats(h, logs, '2026-12-04')
  assert.equal(st.daysSince, 7)
  assert.equal(st.bestRun, 10)
  assert.equal(st.avgInterval, 8)
  assert.equal(st.milestone.reached, 7)
  assert.equal(st.milestone.next, 14)
  assert.equal(st.milestone.hitToday, true)
  assert.equal(st.topTriggers[0].tag, 'Stress')

  const sum = habits.summarizeHabits([h], logs, '2026-12-04')
  assert.equal(sum.breakTotal, 1)
  assert.equal(sum.milestonesToday.length, 1)
})

test('thread store: habits maps to spine role', async () => {
  const store = await loadTs('src/thread/store.ts')
  assert.deepEqual(store.roleForRoute('habits'), { role: 'spine', key: 'spine:habits' })
})



test('parseQuick: a named course level never files under a different course', async () => {
  const parseMod = await loadTs('src/lib/parse.ts')
  const areas = [{ id: 'edu', key: 'education', name: 'Education' }]
  const courses = [{ code: 'MATH 101', name: 'Calculus I' }, { code: 'MATH 102', name: 'Calculus II' }]
  const tag = (text, list = courses) => parseMod.parseQuick(text, areas, [], list).course_tag
  assert.equal(tag('Calculus II problem set fri'), 'MATH-102')
  assert.equal(tag('calc 2 problem set'), 'MATH-102')
  assert.equal(tag('calc ii review'), 'MATH-102')
  assert.equal(tag('Calculus I review'), 'MATH-101')
  // No course carries that level: leave it for the person to file.
  assert.equal(tag('calc 3 reading'), null)
  // A bare subject with two candidates keeps the earlier single-course behaviour only when unambiguous.
  assert.equal(tag('calc practice', [courses[0]]), 'MATH-101')
  assert.equal(tag('calc practice'), null)
})

test('parseQuick: finished courses still match by code or name, but not by nickname', async () => {
  const parseMod = await loadTs('src/lib/parse.ts')
  const courses = [{ code: 'MATH 101', name: 'Calculus I', status: 'done' }, { code: 'MATH 102', name: 'Calculus II', status: 'upcoming' }]
  const tag = (text) => parseMod.parseQuick(text, [], [], courses).course_tag
  assert.equal(tag('MATH 101 grade appeal'), 'MATH-101')
  assert.equal(tag('Calculus I grade appeal'), 'MATH-101')
  assert.equal(tag('calc practice'), 'MATH-102')
})

// ==================== cal.ts ====================

test('cal: Google Calendar opens the app on iPhone and iPad, and the website elsewhere', () => {
  const mac = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15'
  assert.equal(calMod.googleCalendarLink('Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X)', 5).href, 'googlecalendar://')
  assert.equal(calMod.googleCalendarLink(mac, 5).href, 'googlecalendar://') // iPadOS
  const web = calMod.googleCalendarLink(mac, 0)
  assert.equal(web.href, 'https://calendar.google.com/calendar/')
  assert.equal(web.target, '_blank')
})
