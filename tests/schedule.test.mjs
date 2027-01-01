// Meeting and term resolution (#15). Every record here is synthetic.
import test from 'node:test'
import assert from 'node:assert/strict'
import { installBrowserStubs, loadTs } from './helpers/load-ts.mjs'

installBrowserStubs()
globalThis.location = { search: '', hash: '', origin: 'https://example.test', pathname: '/' }
const s = await loadTs('src/views/education/schedule.ts')

// 2027-01-11 is a Monday. Detroit is UTC-5 in January, so 12:30 local is 17:30Z.
const course = (extra = {}) => ({
  id: 'c1', code: 'MATH 102', name: 'Calculus II', term: 'Winter 2027', status: 'upcoming',
  starts_on: '2027-01-11', ends_on: '2027-04-28', meets: null,
  meta: { sessions: [
    { day: 'Mon', start: '12:30', end: '14:10', type: 'Lecture', room: 'Hall 201' },
    { day: 'Wed', start: '12:30', end: '14:10', type: 'Lecture', room: 'Hall 201' },
  ] },
  ...extra,
})
const ev = (starts_at, extra = {}) => ({
  id: starts_at, title: 'MATH 102 Lecture', starts_at, ends_at: new Date(Date.parse(starts_at) + 100 * 60000).toISOString(),
  all_day: false, location: null, calendar_name: 'Classes', ...extra,
})
const allDay = (title, from, to) => ({
  id: title + from, title, starts_at: `${from}T00:00:00Z`, ends_at: `${to}T00:00:00Z`, all_day: true, location: null, calendar_name: 'Classes',
})
const at = (iso) => new Date(iso)
const next = (now, events = [], courses = [course()]) => s.nextMeeting(courses, events, at(now))

test('the week before term points at the first meeting and calls it scheduled', () => {
  const m = next('2027-01-05T15:00:00Z')
  assert.deepEqual([m.day, m.start, m.room, m.confirmed, m.ongoing], ['2027-01-11', '12:30', 'Hall 201', false, false])
})

test('the first morning, then in session, then the following meeting', () => {
  assert.equal(next('2027-01-11T13:00:00Z').day, '2027-01-11')
  assert.equal(next('2027-01-11T18:00:00Z').ongoing, true)
  assert.equal(next('2027-01-11T19:10:00Z').day, '2027-01-13')
})

test('a changed room on the calendar wins over the timetable', () => {
  const m = next('2027-01-11T13:00:00Z', [ev('2027-01-11T17:30:00Z', { location: 'Hall 9' })])
  assert.deepEqual([m.room, m.confirmed, m.type], ['Hall 9', true, 'Lecture'])
})

test('a moved time replaces the only slot that day instead of adding a phantom one', () => {
  const moved = [ev('2027-01-11T20:00:00Z')]
  assert.equal(next('2027-01-11T13:00:00Z', moved).start, '15:00')
  assert.equal(next('2027-01-11T19:00:00Z', moved).start, '15:00')
  assert.equal(next('2027-01-11T22:00:00Z', moved).day, '2027-01-13')
})

test('a lab missing from the calendar stays when only the lecture is listed', () => {
  const both = course({ meta: { sessions: [
    { day: 'Mon', start: '09:00', end: '10:50', type: 'Lab', room: 'Lab 1' },
    { day: 'Mon', start: '12:30', end: '14:10', type: 'Lecture', room: 'Hall 201' },
  ] } })
  const m = next('2027-01-11T12:00:00Z', [ev('2027-01-11T17:30:00Z')], [both])
  assert.deepEqual([m.start, m.type, m.confirmed], ['09:00', 'Lab', false])
})

test('a weekend looks to the next weekday', () => {
  assert.equal(next('2027-01-16T17:00:00Z').day, '2027-01-18')
})

test('a missing occurrence is not treated as a cancellation', () => {
  const m = next('2027-01-13T13:00:00Z', [ev('2027-01-11T17:30:00Z'), ev('2027-01-18T17:30:00Z')])
  assert.deepEqual([m.day, m.confirmed], ['2027-01-13', false])
})

test('an explicit break or cancelled title removes meetings', () => {
  const brk = [allDay('Winter break', '2027-01-18', '2027-01-23')]
  assert.equal(next('2027-01-15T17:00:00Z', brk).day, '2027-01-25')
  const off = [ev('2027-01-11T17:30:00Z', { title: 'MATH 102 cancelled' })]
  assert.equal(next('2027-01-11T13:00:00Z', off).day, '2027-01-13')
  // Another course's cancellation leaves this one alone.
  assert.equal(next('2027-01-11T13:00:00Z', [allDay('PHYS 101 no class', '2027-01-11', '2027-01-12')]).day, '2027-01-11')
})

test('a confirmed event beyond the backend window is not required', () => {
  assert.equal(next('2027-03-20T17:00:00Z').day, '2027-03-22')
})

test('the last day, then nothing after term', () => {
  assert.equal(next('2027-04-28T13:00:00Z').day, '2027-04-28')
  assert.equal(next('2027-04-28T20:00:00Z'), undefined)
  assert.equal(next('2027-05-03T13:00:00Z'), undefined)
})

test('free-text meets is used when there are no structured sessions', () => {
  const m = next('2027-01-11T13:00:00Z', [], [course({ meta: null, meets: 'Mon/Wed 12:30-2:10 PM · Hall 201' })])
  assert.deepEqual([m.start, m.end, m.room], ['12:30', '14:10', 'Hall 201'])
  assert.equal(next('2027-01-11T13:00:00Z', [], [course({ meta: null, meets: 'Online, arranged' })]), undefined)
})

test('done and dropped courses never supply a meeting', () => {
  assert.equal(next('2027-01-11T13:00:00Z', [], [course({ status: 'done' }), course({ status: 'dropped' })]), undefined)
})

test('a stale saved term preference does not stick to a finished term', () => {
  const old = course({ id: 'old', term: 'Fall 2026', status: 'current', starts_on: '2026-08-31', ends_on: '2026-12-18' })
  const list = [old, course()]
  assert.equal(s.activeTermName(list, 'Fall 2026', null, '2027-01-05'), 'Winter 2027')
  assert.equal(s.activeTermName(list, 'Fall 2026', 'Fall 2026', '2027-01-05'), 'Fall 2026')
  assert.equal(s.activeTermName(list, 'Fall 2026', 'Gone 1999', '2027-01-05'), 'Winter 2027')
})

test('a repeated code opens the live offering even if an old one still says current', () => {
  const old = course({ id: 'old', term: 'Fall 2026', status: 'current', starts_on: '2026-08-31', ends_on: '2026-12-18' })
  assert.equal(s.offeringsFor([old, course()], 'math-102', '2027-01-05')[0].id, 'c1')
})

test('course names match exactly, so Calculus I never takes a Calculus II event', () => {
  const one = course({ id: 'one', code: 'MATH 101', name: 'Calculus I', meta: null })
  const two = [ev('2027-01-11T17:30:00Z', { title: 'Calculus II Lecture' })]
  assert.equal(next('2027-01-11T13:00:00Z', two, [one]), undefined)
  assert.equal(next('2027-01-11T13:00:00Z', two, [course({ meta: null })]).confirmed, true)
})

test('office hours or a review at another time never hide the lecture', () => {
  const hours = [ev('2027-01-11T21:00:00Z', { title: 'MATH 102 office hours' })]
  assert.deepEqual([next('2027-01-11T13:00:00Z', hours).start, next('2027-01-11T22:00:00Z', hours).day], ['12:30', '2027-01-13'])
  const review = [ev('2027-01-11T21:00:00Z', { title: 'MATH 102 exam review' })]
  assert.equal(next('2027-01-11T13:00:00Z', review).start, '12:30')
  assert.equal(next('2027-01-11T20:00:00Z', review).start, '16:00')
})
