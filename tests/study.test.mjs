// "I have 25 minutes before class" (#12). Every record here is synthetic.
import test from 'node:test'
import assert from 'node:assert/strict'
import { installBrowserStubs, loadTs } from './helpers/load-ts.mjs'
import { ask, relevant } from '../server/ask.mjs'

installBrowserStubs()
globalThis.location = { search: '', hash: '', origin: 'https://example.test', pathname: '/' }
const { studyAdvice, isStudyQuestion } = await loadTs('src/lib/study.ts')

const Q = 'I have 25 minutes before class. What should I start and why?'
const NOW = new Date('2027-02-10T17:00:00Z') // Wednesday noon in Detroit
const item = (title, extra = {}) => ({
  title, status: 'open', completable: true, kind: 'assignment', bucket: 'week', day: '2027-02-12', courses: ['MATH 102'],
  task: { id: title, title, status: 'open', estimate_min: 20 }, ...extra,
})
const meeting = (extra = {}) => ({ course: { code: 'MATH 102' }, day: '2027-02-10', start: '12:30', ongoing: false, confirmed: true, ...extra })
const advise = (work, extra = {}) => studyAdvice(Q, { work, courseCodes: [], complete: true, tasks: [], goals: [], meeting: meeting(), now: NOW, ...extra })

test('the scenario question is recognised and ordinary schedule questions are not', () => {
  for (const q of [Q, 'What should I study?', 'What can I work on before lab?']) assert.ok(isStudyQuestion(q), q)
  for (const q of ['What is on my calendar tomorrow?', 'When is my next class?', 'What’s due today?']) assert.ok(!isStudyQuestion(q), q)
})

test('picks estimated work that fits, says why, and links to it', () => {
  const a = advise([item('Long report', { task: { id: 'l', status: 'open', estimate_min: 90 }, day: '2027-02-11' }), item('Problem set 4')])
  assert.equal(a.lines[0], 'Problem set 4 · MATH 102')
  assert.match(a.lines.join(' '), /nearest deadline that fits.*estimate is 20 min, inside the 25/)
  assert.equal(a.href, '#/plan/one?task=Problem%20set%204&minutes=25')
})

test('the real gap before class shortens the time asked for', () => {
  const a = advise([item('Problem set 4')], { meeting: meeting({ start: '12:10' }) })
  assert.equal(a.label, 'Start this · 10 min')
  assert.doesNotMatch(a.lines.join(' '), /Problem set 4/)
})

test('nearer unestimated work is offered as a first step without inventing a duration', () => {
  const a = advise([item('Essay draft', { task: { id: 'e', status: 'open', estimate_min: null }, bucket: 'today', day: '2027-02-10' }), item('Problem set 4')])
  assert.match(a.lines.join(' '), /Essay draft.*due today.*no estimate/i)
})

test('completed work is never suggested', () => {
  assert.equal(advise([item('Old', { status: 'done' })]).lines[0], 'No open work is recorded.')
})

test('says when class time is only scheduled, unknown, or coursework is missing', () => {
  assert.match(advise([], { meeting: meeting({ confirmed: false }) }).lines.join(' '), /not confirmed/)
  assert.match(advise([], { meeting: undefined }).lines.join(' '), /No class time is recorded/)
  assert.match(advise([], { complete: false }).lines.join(' '), /hasn't loaded/)
})

const scoped = (code, work, extra = {}) => studyAdvice(`I have 25 minutes. What should I study for ${code} and why?`, {
  work, courseCodes: ['MATH 102', 'PHYS 101', 'PHYS 1010'], complete: true, goals: [],
  tasks: [{ id: 'other', title: 'Unrelated task', status: 'open', estimate_min: 5 }], now: NOW, ...extra,
})

test('a named class beats earlier work in another class, with exact code boundaries', () => {
  const work = [
    item('Integrals', { bucket: 'today', day: '2027-02-10' }),
    item('Other lab', { courses: ['PHYS 1010'], bucket: 'overdue' }),
    item('Vectors', { courses: ['PHYS-101'] }),
  ]
  for (const code of ['PHYS 101', 'phys-101', 'Phys101']) {
    const answer = scoped(code, work)
    assert.equal(answer.lines[0], 'Vectors · PHYS 101')
    assert.equal(answer.href, '#/plan/one?task=Vectors&minutes=25')
  }
})

test('missing, finished or too-long work stays in the requested class', () => {
  const physics = { courses: ['PHYS 101'] }
  for (const work of [[], [item('Finished', { ...physics, status: 'done' })],
    [item('Long lab', { ...physics, task: { status: 'open', estimate_min: 50 } })]]) {
    const a = scoped('PHYS 101', [item('Integrals'), ...work])
    assert.equal(a.href, '#/school/c-PHYS-101')
    assert.match(a.lines[0], /PHYS 101/)
    assert.doesNotMatch(a.lines.join(' '), /Integrals|Unrelated task|Long lab|Finished/)
  }
})

test('cross-listed key dates link to the code the student asked for', () => {
  const a = scoped('PHYS 101', [item('Joint report', { task: null, courses: ['MATH 102', 'PHYS 101'] })])
  assert.equal(a.href, '#/school/c-PHYS-101')
  assert.equal(a.lines[0], 'Joint report · PHYS 101')
})

const data = {
  tasks: [
    { title: 'Problem set 4', status: 'open', due_date: '2027-02-12', estimate_min: 20, notes: 'private note' },
    { title: 'Finished lab', status: 'done', due_date: '2027-02-09' },
  ],
  key_dates: [{ title: 'Exam 1', day: '2027-02-15', course: 'MATH 102', done: false }],
  events: [{ title: 'MATH 102 Lecture', starts_at: '2027-02-10T17:30:00Z', ends_at: '2027-02-10T19:00:00Z', location: 'Hall 201' }],
  goals: [{ title: 'Unrelated goal', status: 'active' }],
  records: [{ name: 'Passport', expires_on: '2030-01-01' }],
  books: [{ title: 'Novel' }],
}
const db = { query: async (_, args) => ({ rows: (data[args[0]] || []).map((d) => ({ data: d })) }) }

test('the provider gets open work and the next meetings, and unrelated records stay local', () => {
  const rows = relevant(Q, data, NOW)
  assert.deepEqual(rows.map((r) => r.title), ['Problem set 4', 'Exam 1', 'MATH 102 Lecture'])
  assert.ok(!JSON.stringify(rows).includes('private note'))
})

for (const [provider, keyName, model] of [['gemini', 'GEMINI_API_KEY'], ['anthropic', 'ANTHROPIC_API_KEY', 'm'], ['openai', 'OPENAI_API_KEY', 'm']]) {
  test(`${provider} adapter sends only the allowed study fields (mocked)`, async () => {
    let sent = ''
    const env = { ASK_PROVIDER: provider, ASK_MODEL: model, [keyName]: 'test-key' }
    const text = 'Start Problem set 4 [1]'
    const reply = { candidates: [{ content: { parts: [{ text }] } }], content: [{ text }], output: [{ type: 'message', content: [{ text }] }] }
    const res = await ask(Q, db, env, async (url, opts) => {
      sent = opts.body
      assert.ok(!url.includes('test-key') && !opts.body.includes('test-key'))
      return { ok: true, json: async () => reply }
    })
    assert.equal(res.text, text)
    assert.match(sent, /Problem set 4/)
    assert.doesNotMatch(sent, /Passport|Novel|Unrelated goal|private note|Finished lab/)
  })
}

test('missing credentials stay offline and a provider timeout surfaces as an error', async () => {
  assert.equal((await ask(Q, db, {})).offline, true)
  await assert.rejects(
    ask(Q, db, { GEMINI_API_KEY: 'test-key' }, async () => { throw new DOMException('timed out', 'TimeoutError') }),
    /timed out/,
  )
})

test('time given in hours is honoured, and a class starting this minute leaves no room', () => {
  const work = [item('Long report', { task: { id: 'l', status: 'open', estimate_min: 90 } })]
  const hour = studyAdvice('I have an hour before class. What should I start?', { work, courseCodes: [], complete: true, tasks: [], goals: [], now: NOW })
  assert.equal(hour.label, 'Start this · 60 min')
  assert.doesNotMatch(hour.lines.join(' '), /Long report/)
  const two = studyAdvice('What should I study for 2 hours?', { work, courseCodes: [], complete: true, tasks: [], goals: [], now: NOW })
  assert.match(two.lines[0], /Long report/)
  assert.equal(advise(work, { meeting: meeting({ start: '12:00' }) }).label, 'Start this · 1 min')
})

test('the server treats the same questions as study questions', () => {
  for (const q of [Q, 'What should I tackle and why?', 'What can I work on before lab?']) {
    assert.ok(isStudyQuestion(q), q)
    assert.ok(relevant(q, data, NOW).some((r) => r.title === 'Problem set 4'), q)
  }
})
